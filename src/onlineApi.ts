// Camada online do Mistério na Mansão — um link só, salas de verdade.
//
// Como funciona, sem conta nova e sem servidor pago:
// - Quem toca em "Convidar pessoas" cria a mesa e o aparelho dele vira
//   o anfitrião: roda o motor de regras (engine.ts), guarda a partida
//   e responde às ações dos outros jogadores.
// - Quem abre o link da sala entra na MESMA mesa pela internet: as
//   mensagens viajam por servidores públicos gratuitos de mensagens
//   (mqtt.ts, vários ao mesmo tempo para não depender de um só).
// - Cada jogador tem uma chave própria (ECDH + AES-GCM no navegador):
//   o anfitrião manda para cada um só a visão dele do jogo — cartas,
//   identidade e provas dos outros nunca são enviadas, e o que viaja
//   vai criptografado, ilegível para quem só observa o canal.
// - A tela da TV recebe só a visão pública da mesa.
// - A mesa existe enquanto o anfitrião estiver com o jogo aberto
//   (o estado fica salvo no aparelho dele: fechar e reabrir retoma a
//   mesma mesa, com o mesmo código).
//
// A interface é a mesma das ações do servidor da versão do Muse
// (createRoom/joinRoom/getState/watchRoom/act), então a tela do jogo
// (App.tsx) é a mesma nas duas versões.

import {
  freshLobby, startMatch, addRobot, botStep, viewFor, spectatorView, currentActor,
  joinState, actState, addSpectatorChat, log, playerById, tilesFor,
  markPresence, refreshTurnClock, enforceTurnTimeout,
} from "./engine";
import { MqttPool, type MqttMsg } from "./mqtt";
import {
  getPresentationState, subscribePresentation, waitPresentationIdle,
} from "./sceneAudio";

/* eslint-disable @typescript-eslint/no-explicit-any */
type S = any;

export type Resp = {
  ok: boolean;
  error: string | null;
  code: string;
  token: string | null;
  state: S | null;
};

type StorageLike = {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
};

const STORE_KEY = "mansao-online-v1";
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const topic = (code: string, part: string) => `mm1/${code}/${part}`;
const NOT_FOUND =
  "Sala não encontrada. Confira o código — e quem criou a mesa precisa estar com o jogo aberto neste link para a sala existir.";

function randomHex(bytes: number): string {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function newCode(): string {
  return Array.from({ length: 5 }, () =>
    CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]).join("");
}
const b64 = (buf: ArrayBuffer | Uint8Array) => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
};
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// ------------------------------------------------------------- crypto
type PubJwk = { x: string; y: string };
async function genKeys(): Promise<{ priv: CryptoKey; pubJwk: PubJwk; privJwk: JsonWebKey }> {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey"]);
  const pub = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const privJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  return { priv: pair.privateKey, pubJwk: { x: pub.x as string, y: pub.y as string }, privJwk };
}
async function importPriv(jwk: JsonWebKey): Promise<CryptoKey> {
  return crypto.subtle.importKey("jwk", jwk, { name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey"]);
}
async function sharedKey(priv: CryptoKey, pubJwk: PubJwk): Promise<CryptoKey> {
  const pub = await crypto.subtle.importKey(
    "jwk", { kty: "EC", crv: "P-256", x: pubJwk.x, y: pubJwk.y },
    { name: "ECDH", namedCurve: "P-256" }, false, []);
  return crypto.subtle.deriveKey(
    { name: "ECDH", public: pub }, priv,
    { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function encryptJson(key: CryptoKey, obj: S): Promise<{ iv: string; ct: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(obj)));
  return { iv: b64(iv), ct: b64(ct) };
}
async function decryptJson(key: CryptoKey, iv: string, ct: string): Promise<S> {
  const pt = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: unb64(iv) }, key, unb64(ct));
  return JSON.parse(new TextDecoder().decode(pt));
}

type Session = {
  role: "host" | "guest";
  code: string;
  pid: string;
  token: string;
  name: string;
  privJwk: JsonWebKey;
  pubJwk: PubJwk;
  hostPubJwk: PubJwk;
  hostState?: S;
  version?: number;
  guestPubs?: Record<string, PubJwk>;
};

export function createOnlineApi(storage: StorageLike, wsFactory?: (url: string) => S) {
  const pool = new MqttPool(wsFactory);
  let session: Session | null = null;
  let priv: CryptoKey | null = null;
  let hostSt: S = null; // estado completo (só no anfitrião)
  let version = 0;
  const guestKeys = new Map<string, CryptoKey>(); // pid -> chave (anfitrião)
  const processed = new Map<string, string>(); // reqId -> resposta (anfitrião)
  const processing = new Set<string>(); // reqIds em andamento (anfitrião)
  let myKey: CryptoKey | null = null; // chave com o anfitrião (convidado)
  let latestState: S = null;
  let latestVersion = -1;
  let hostMsgCode = "";
  const hostMsgs = new Map<string, S>(); // código -> último anúncio ouvido
  let lastFindReplyAt = 0;
  let lastGuestSyncAt = 0;
  let lastTvFindAt = 0;
  let lastSpecChatAt = 0;
  let republishTimer: ReturnType<typeof setTimeout> | null = null;
  let tvCode = "";
  let tvState: S = null;
  let tvVersion = -1;
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let presenceTimer: ReturnType<typeof setInterval> | null = null;
  let hostClosed = false;
  let started = false;
  const pendingRes = new Map<string, (v: S) => void>();
  const waiters = new Set<() => void>();
  // A tela assina aqui para atualizar NA HORA quando algo muda
  // (convidado entrou, robô jogou, estado novo chegou), em vez de
  // depender só da consulta periódica — menos espera e menos
  // redesenho à toa no celular.
  let stateListener: (() => void) | null = null;
  const notify = () => {
    for (const w of [...waiters]) w();
    try { stateListener?.(); } catch { /* tela trocando */ }
  };

  function waitUntil<T>(check: () => T | null, timeoutMs: number): Promise<T | null> {
    const now = check();
    if (now !== null && now !== undefined) return Promise.resolve(now);
    return new Promise((resolve) => {
      const timer = setTimeout(() => { waiters.delete(onNotify); resolve(check()); }, timeoutMs);
      const onNotify = () => {
        const v = check();
        if (v !== null && v !== undefined) {
          clearTimeout(timer);
          waiters.delete(onNotify);
          resolve(v);
        }
      };
      waiters.add(onNotify);
    });
  }

  function save() {
    if (!session) return;
    try { storage.setItem(STORE_KEY, JSON.stringify(session)); } catch { /* cheio: segue sem salvar */ }
  }
  function load(): Session | null {
    try {
      const raw = storage.getItem(STORE_KEY);
      return raw ? (JSON.parse(raw) as Session) : null;
    } catch { return null; }
  }

  // ---------------------------------------------------------- anfitrião
  async function keyForGuest(pid: string): Promise<CryptoKey | null> {
    const cached = guestKeys.get(pid);
    if (cached) return cached;
    const pub = session?.guestPubs?.[pid];
    if (!pub || !priv) return null;
    const key = await sharedKey(priv, pub);
    guestKeys.set(pid, key);
    return key;
  }

  // Fila única no anfitrião: enquanto cena/narração apresenta
  // (ou o Intervir está congelado), robô não joga, ação que
  // avança espera e o relógio de 2 minutos fica PARADO — ele só
  // corre no tempo de decisão do jogador, com botões liberados.
  // Reteste 1y: o relógio caiu de 1:39 para 0:17 durante as
  // narrações da investigação. Causas: o prazo só era empurrado
  // nas chamadas feitas COM a fila ocupada (a cauda até o fim da
  // fala se perdia), o heartbeat empurrava sem publicar (a tela
  // via o prazo velho correndo) e voltar a escolher quem senta
  // repetia a chave da abertura. Correção: contabilidade
  // contínua a cada 250ms — todo o tempo em que a fila esteve
  // ocupada/congelada empurra o prazo, inclusive a cauda — e
  // publicar na virada (começou/parou de apresentar) para a mesa
  // inteira ver o relógio parado e depois o prazo já empurrado.
  let lastPresentationSyncAt = 0;
  let presentationHolding = false;
  let lastPublishedHold = false;
  function applyPresentationClock(): boolean {
    if (!session || session.role !== "host" || !hostSt) return false;
    const now = Date.now();
    const state = getPresentationState();
    const hold = state.busy || !!hostSt.interveneHold;
    let changed = false;
    if (presentationHolding && lastPresentationSyncAt) {
      const elapsed = now - lastPresentationSyncAt;
      if (elapsed > 0) {
        if (hostSt.turnDeadlineAt) {
          hostSt.turnDeadlineAt += elapsed;
          changed = true;
        }
        if ((hostSt.botIntervenePendingUntil ?? 0) > lastPresentationSyncAt)
          hostSt.botIntervenePendingUntil += elapsed;
      }
    }
    if (!!hostSt.presentationHold !== hold) {
      hostSt.presentationHold = hold;
      changed = true;
    }
    hostSt.presentationLabel = hold
      ? (state.currentLabel ?? (hostSt.interveneHold ? "intervenção congelada" : null))
      : null;
    presentationHolding = hold;
    lastPresentationSyncAt = now;
    return changed;
  }
  subscribePresentation(() => {
    if (!session || session.role !== "host" || !hostSt) return;
    applyPresentationClock();
    const hold = !!hostSt.presentationHold;
    if (hold !== lastPublishedHold) {
      lastPublishedHold = hold;
      void publishAll();
    }
    if (!getPresentationState().busy) scheduleBots();
  });
  // Vigia do relógio: sincroniza a contabilidade 4x por segundo
  // mesmo sem evento da fila (fala longa não gera evento no meio)
  // e publica só na virada — sem tempestade de publicação.
  setInterval(() => {
    if (!session || session.role !== "host" || !hostSt) return;
    applyPresentationClock();
    const hold = !!hostSt.presentationHold;
    if (hold !== lastPublishedHold) {
      lastPublishedHold = hold;
      void publishAll();
    }
  }, 250);
  async function hostAct(me: S, args: S): Promise<string | null> {
    applyPresentationClock();
    const type = String(args?.type ?? "");
    if (type === "despertar" && getPresentationState().busy) {
      scheduleBots();
      return null;
    }
    const exempt = ["holdIntervene", "cancelIntervene", "chat", "leave",
      "credChoice", "setHouses", "tick", "ackEvent", "move"].includes(type)
      || (type === "playCard" && hostSt.interveneHold?.byId === me.id)
      || ((type === "playCard" || type === "passRebate") && hostSt.rebate?.toId === me.id);
    if (!exempt && getPresentationState().busy) {
      const idle = await waitPresentationIdle(6000);
      if (!idle) return "Esperando a cena/narração terminar — um atrás do outro. Tente de novo já já.";
    }
    applyPresentationClock();
    return actState(hostSt, me, args, { paceBots: true });
  }

  function publishHostMsg() {
    if (!session || session.role !== "host" || !hostSt) return;
    pool.publish(topic(session.code, "host"), JSON.stringify({
      v: version, ts: Date.now(), pub: session.pubJwk,
      phase: hostSt.phase, players: hostSt.players.length,
    }), true);
  }

  // Publicar é agrupado: várias mudanças seguidas (servidores
  // reconectando, sincronizações, ações rápidas) viram uma
  // publicação só a cada ~0,7s, em vez de uma tempestade de
  // criptografia + envios grandes segurando o celular do anfitrião.
  let lastPublishAt = 0;
  let publishTimer: ReturnType<typeof setTimeout> | null = null;
  async function publishAll() {
    if (!session || session.role !== "host" || !hostSt) return;
    const wait = 700 - (Date.now() - lastPublishAt);
    if (wait > 0) {
      if (!publishTimer) {
        publishTimer = setTimeout(() => { publishTimer = null; void publishAllNow(); }, wait);
      }
      return;
    }
    await publishAllNow();
  }
  async function publishAllNow() {
    if (!session || session.role !== "host" || !hostSt) return;
    applyPresentationClock();
    lastPublishAt = Date.now();
    // Mesa reaberta/sincronizada com a vez de um robô: ele joga
    // agora, um passo de cada vez (scheduleBots). Sem isso a
    // partida ficava parada esperando um robô que ninguém chamou
    // — o "travou" sem botão para apertar.
    scheduleBots();
    version += 1;
    session.version = version;
    session.hostState = hostSt;
    save();
    publishHostMsg();
    pool.publish(topic(session.code, "tv"),
      JSON.stringify({ v: version, state: spectatorView(hostSt) }));
    for (const p of hostSt.players) {
      if (p.bot || p.id === session.pid) continue;
      const key = await keyForGuest(p.id);
      if (!key) continue;
      const sealed = await encryptJson(key, viewFor(hostSt, p));
      pool.publish(topic(session.code, `st/${p.id}`),
        JSON.stringify({ v: version, ...sealed }), true);
    }
    notify();
  }

  // Robôs com ritmo (Yuri: na vez de outro jogador a câmera foca
  // nele e acompanha para onde ele vai): um passo de robô a cada
  // ~1,9s, publicando a cada passo, para todo mundo ver o peão
  // andando casa a casa em vez de a rodada inteira acontecer num
  // piscar atrás da cena dos dados. Mesma trava anti-loop do
  // runBots: assinatura parada 8 vezes ou 300 passos, para.
  let botTimer: ReturnType<typeof setTimeout> | null = null;
  let nextBotDelay = 2800;
  // Carta limpa na tela antes do rebate (Yuri): o robô só rebate
  // depois que a carta jogada foi vista e explicada — aí as duas
  // aparecem lado a lado. Mesmo tempo da cena da carta na tela.
  const rebateDelay = () => {
    const cards: S[] = hostSt?.lastScene?.cards ?? [];
    const readMs = Math.min(9000, 3600
      + cards.reduce((n: number, c: S) => n + String(c.text ?? "").length, 0) * 52);
    return 1800 + readMs + 2200;
  };
  let botSteps = 0;
  let botLastSig = "";
  let botSame = 0;
  let scheduledRebateSeq = 0;
  let scheduledCardSeq = 0;
  // O timer pendente foi agendado esperando a janela de
  // prioridade do jogador (ator humano)? Se a vez virar do robô
  // (turno/rebate dele), esse timer longo não pode segurar a
  // resposta dele (reteste 31/12: janela expirava e a vez do
  // robô ficava sem resposta).
  let scheduledWaitingWindow = false;
  function scheduleBots() {
    if (!session || session.role !== "host" || !hostSt) return;
    // Apertou INTERVIR, o jogo PARA (Yuri): robô nenhum anda
    // enquanto ele escolhe a carta. Colocou (ou voltou), a
    // publicação seguinte chama scheduleBots e a fila continua
    // da etapa onde parou — nenhuma etapa se perde.
    if (hostSt.interveneHold) {
      if (botTimer) { clearTimeout(botTimer); botTimer = null; }
      return;
    }
    // Intervenção no meio da vez do robô: a carta limpa (e o
    // rebate, quando houver) entra na fila antes do próximo passo
    // do robô — ele espera a cena, um passo de cada vez.
    const rebateSeq = hostSt.rebate?.seq ?? 0;
    const cardSeq = hostSt.lastScene?.cards?.length ? hostSt.lastScene.seq : 0;
    const actorIsBotNow = !!currentActor(hostSt)?.bot;
    if (botTimer) {
      const fresh = (rebateSeq && rebateSeq !== scheduledRebateSeq)
        || (cardSeq && cardSeq !== scheduledCardSeq);
      // Vez do robô chegou enquanto o timer da janela de
      // prioridade ainda contava: cancela a espera longa e
      // reagenda no ritmo normal — robô responde na vez dele.
      const windowHoldingBotTurn = actorIsBotNow && scheduledWaitingWindow;
      if (!fresh && !windowHoldingBotTurn) return;
      clearTimeout(botTimer);
      botTimer = null;
      scheduledWaitingWindow = false;
      nextBotDelay = fresh ? rebateDelay() : 2800;
    }
    const freshCard = !!cardSeq && cardSeq !== scheduledCardSeq;
    scheduledRebateSeq = rebateSeq;
    scheduledCardSeq = cardSeq;
    const delay = hostSt.rebate || freshCard ? Math.max(nextBotDelay, rebateDelay())
      : hostSt.turnStep === "encontro" ? Math.max(nextBotDelay, 8500)
      : nextBotDelay;
    nextBotDelay = 2800;
    scheduledWaitingWindow = !actorIsBotNow
      && (hostSt.botIntervenePendingUntil ?? 0) > Date.now();
    botTimer = setTimeout(() => {
      botTimer = null;
      scheduledWaitingWindow = false;
      if (!session || session.role !== "host" || !hostSt) return;
      // Fila única: robô espera a cena/narração terminar, como
      // qualquer jogador — nunca joga por baixo da fala.
      const presentation = getPresentationState();
      const botRebateChain = presentation.paused && !presentation.priorityBusy
        && hostSt.rebate
        && hostSt.players.find((p: S) => p.id === hostSt.rebate.toId)?.bot;
      if (presentation.busy && !botRebateChain) {
        botTimer = setTimeout(() => {
          botTimer = null;
          nextBotDelay = 350;
          scheduleBots();
        }, 400);
        return;
      }
      // Ordem certa (Yuri): dado mostrado primeiro, depois a
      // peça andando casa a casa visível, depois o próximo.
      // O robô espera cada cena antes do passo seguinte: nada
      // anda atrás da cena do dado escondendo o caminho.
      const prevDiceSeq = hostSt.lastDice?.seq ?? 0;
      const prevSceneSeq = hostSt.lastScene?.seq ?? 0;
      const prevTiles = new Map(hostSt.players.map((p: S) => [p.id, p.tile]));
      let did = false;
      try { did = botStep(hostSt); } catch { did = false; }
      if (!did) {
        // Janela de prioridade do jogador (reteste 31/12): o robô
        // está esperando os 12s do botão "Você quer intervir?" —
        // agenda a reavaliação para o fim da janela, sem travar.
        const pendingUntil = hostSt.botIntervenePendingUntil ?? 0;
        if (pendingUntil > Date.now() && !hostSt.interveneHold) {
          nextBotDelay = Math.min(13000, pendingUntil - Date.now() + 400);
          scheduleBots();
          return;
        }
        botSteps = 0; botSame = 0; botLastSig = ""; return;
      }
      if (hostSt.rebate) {
        nextBotDelay = rebateDelay();
      } else if (hostSt.turnStep === "encontro") {
        // Robô contra robô organizado (Yuri): entrou no cômodo
        // ocupado, a explicação do encontro fica na tela (peão
        // entrando + o que está valendo) e só depois ele rola.
        // Se investigou a prova antes, espera a cena da pista
        // terminar também — nada de dado por cima de dado.
        const pistaNova = (hostSt.lastDice?.seq ?? 0) !== prevDiceSeq
          && hostSt.lastDice?.kind === "pista";
        nextBotDelay = pistaNova ? 12500 : 8500;
      } else if ((hostSt.lastScene?.seq ?? 0) !== prevSceneSeq && hostSt.lastScene?.cards?.length) {
        // Carta do robô limpa na tela (ou rebate lado a lado)
        // antes do próximo passo.
        nextBotDelay = rebateDelay();
      } else if ((hostSt.lastDice?.seq ?? 0) !== prevDiceSeq) {
        const kind = hostSt.lastDice?.kind;
        nextBotDelay = kind === "pista" ? 8500 : kind === "movimento" ? 6000 : 7500;
      } else if ((hostSt.lastScene?.seq ?? 0) !== prevSceneSeq) {
        nextBotDelay = 7500;
      } else {
        const tiles = tilesFor(hostSt);
        let moved = 0;
        for (const p of hostSt.players) {
          const from = tiles[prevTiles.get(p.id) ?? p.tile];
          const to = tiles[p.tile];
          if (from && to && from.id !== to.id)
            moved = Math.max(moved, Math.abs(from.c - to.c) + Math.abs(from.r - to.r));
        }
        if (moved) nextBotDelay = Math.min(7500, 1600 + moved * 650);
      }
      botSteps += 1;
      const sig = [hostSt.phase, hostSt.turnStep, hostSt.currentId,
        hostSt.round, hostSt.seq, hostSt.discussionQueue?.length,
        hostSt.discardQueue?.length, hostSt.interrogation?.targetId,
        hostSt.interrogation?.step].join("|");
      if (sig === botLastSig) { botSame += 1; } else { botSame = 0; botLastSig = sig; }
      void publishAll();
      if (botSteps < 300 && botSame < 8) scheduleBots();
      else { botSteps = 0; botSame = 0; botLastSig = ""; }
    }, delay);
    // Rebate de robô espera a carta do confronto ser vista limpa
    // na tela (ritmo pausado) antes de as duas aparecerem lado
    // a lado.
  }

  function startHeartbeat() {
    if (heartbeat) clearInterval(heartbeat);
    heartbeat = setInterval(() => {
      if (!session || session.role !== "host" || !hostSt || hostClosed) return;
      const me = playerById(hostSt, session.pid);
      if (me) markPresence(hostSt, me, true);
      applyPresentationClock();
      const timedOut = enforceTurnTimeout(hostSt);
      const clockChanged = refreshTurnClock(hostSt);
      publishHostMsg();
      if (timedOut || clockChanged) void publishAll();
    }, 5000);
  }
  function startPresenceTimer() {
    if (presenceTimer) clearInterval(presenceTimer);
    presenceTimer = setInterval(() => {
      if (session?.role === "guest") void guestSync();
    }, 20000);
  }
  function stopPresenceTimers() {
    if (heartbeat) clearInterval(heartbeat);
    heartbeat = null;
    if (presenceTimer) clearInterval(presenceTimer);
    presenceTimer = null;
  }

  async function hostReply(reqId: string, key: CryptoKey, payload: S) {
    const sealed = await encryptJson(key, payload);
    const wire = JSON.stringify({ k: "res", reqId, ...sealed });
    processed.set(reqId, wire);
    if (processed.size > 300) {
      const first = processed.keys().next().value as string;
      processed.delete(first);
    }
    pool.publish(topic(session?.code ?? "", `res/${reqId}`), wire);
  }

  async function onHostRequest(env: S) {
    if (!session || session.role !== "host" || !hostSt || !priv) return;
    // Descoberta da sala: quem abre o link pergunta "cadê o
    // anfitrião desta sala?" e o anfitrião responde na hora com o
    // anúncio (chave pública). NÃO dá para depender de mensagem
    // retida: o servidor público principal aceita publicar retido
    // mas não entrega o retido para quem assina depois — era isso
    // que gerava "sala não encontrada" para a segunda pessoa.
    // Chat de quem assiste (TV): público e separado do chat dos
    // jogadores. Não entra na partida, não recebe segredo nenhum —
    // o anfitrião só anota na arquibancada e republica a mesa.
    if (env.k === "specchat") {
      const now = Date.now();
      if (now - lastSpecChatAt < 350) return;
      lastSpecChatAt = now;
      const error = addSpectatorChat(hostSt, String(env.name ?? ""), String(env.text ?? ""));
      if (!error) void publishAll();
      return;
    }
    if (env.k === "find" || env.k === "tvfind") {
      const now = Date.now();
      if (now - lastFindReplyAt < 700) return;
      lastFindReplyAt = now;
      publishHostMsg();
      pool.publish(topic(session.code, "tv"),
        JSON.stringify({ v: version, state: spectatorView(hostSt) }));
      return;
    }
    const reqId = String(env.reqId ?? "");
    if (!reqId) return;
    const dup = processed.get(reqId);
    if (dup) { pool.publish(topic(session.code, `res/${reqId}`), dup); return; }
    // O mesmo pedido chega por vários servidores ao mesmo tempo.
    // Sem esta trava, duas cópias passam juntas: a primeira cria o
    // jogador e a segunda recusa ("nome já está na mesa") — e a
    // recusa pode chegar primeiro a quem entrou pelo link.
    if (processing.has(reqId)) return;
    processing.add(reqId);
    try {
      if (env.k === "join") {
        const pub = env.pub as PubJwk;
        const key = await sharedKey(priv, pub);
        const body = await decryptJson(key, env.iv, env.ct);
        const name = String(body.name ?? "").trim().slice(0, 24);
        if (!name) {
          await hostReply(reqId, key, { ok: false, error: "Escreva seu nome para sentar à mesa.", version });
          return;
        }
        // Nome que já está na mesa NUNCA entra só pelo nome: retomar
        // um jogador exige a chave privada guardada no aparelho dele
        // (token). Sem ela, é recusado — ninguém recebe a visão
        // privada (identidade, cartas, provas) de outro jogador.
        const existing = hostSt.players.find(
          (p: S) => !p.bot && p.name.toLowerCase() === name.toLowerCase());
        if (existing && (!body.token || String(body.token) !== existing.token)) {
          await hostReply(reqId, key, {
            ok: false, version,
            error: "Esse nome já está na mesa. Para voltar ao seu personagem, use o aparelho em que você estava jogando, pelo botão “↩️ Voltar para a mesa”.",
          });
          return;
        }
        const joined = joinState(hostSt, name, body.token ? String(body.token) : undefined);
        if (!joined.ok || !joined.player) {
          await hostReply(reqId, key, { ok: false, error: joined.error, version });
          return;
        }
        const p = joined.player;
        const isNew = !session.guestPubs?.[p.id];
        if (isNew && !body.token) p.token = randomHex(18);
        session.guestPubs = { ...(session.guestPubs ?? {}), [p.id]: pub };
        guestKeys.set(p.id, key);
        await Promise.race([publishAll(), new Promise((res) => setTimeout(res, 2500))]);
        await hostReply(reqId, key, {
          ok: true, error: null, version, pid: p.id, token: p.token,
          state: viewFor(hostSt, p),
        });
        return;
      }
      if (env.k === "act" || env.k === "sync") {
        const pid = String(env.pid ?? "");
        const key = await keyForGuest(pid);
        const me = playerById(hostSt, pid);
        if (!key || !me) return;
        const body = await decryptJson(key, env.iv, env.ct);
        if (body.token !== me.token) return;
        if (env.k === "sync") {
          markPresence(hostSt, me, true);
          applyPresentationClock();
          enforceTurnTimeout(hostSt);
          refreshTurnClock(hostSt);
          await Promise.race([publishAll(), new Promise((res) => setTimeout(res, 2500))]);
          await hostReply(reqId, key, { ok: true, error: null, version });
          return;
        }
        const error = await hostAct(me, body.args ?? {});
        if (!error) await Promise.race([publishAll(), new Promise((res) => setTimeout(res, 2500))]);
        await hostReply(reqId, key, { ok: !error, error, version });
      }
    } catch { /* mensagem ilegível/forjada: ignora */ }
    finally { processing.delete(reqId); }
  }

  // ---------------------------------------------------------- mensagens
  pool.onMessage = (m: MqttMsg) => { void onMessage(m); };
  async function onMessage(m: MqttMsg) {
    const parts = m.topic.split("/");
    if (parts[0] !== "mm1" || parts.length < 3) return;
    const code = parts[1] as string;
    const part = parts.slice(2).join("/");
    let env: S;
    try { env = JSON.parse(m.payload); } catch { return; }
    if (part === "host") {
      if (env && env.pub) hostMsgs.set(code, env);
      if (code === hostMsgCode) { notify(); }
      return;
    }
    if (part === "tv") {
      if (code === tvCode && typeof env.v === "number" && env.v > tvVersion) {
        tvVersion = env.v;
        tvState = env.state;
        notify();
      }
      return;
    }
    if (part === "req") {
      if (session?.role === "host" && code === session.code) await onHostRequest(env);
      return;
    }
    if (part.startsWith("res/")) {
      const reqId = part.slice(4);
      const resolve = pendingRes.get(reqId);
      if (resolve) { pendingRes.delete(reqId); resolve(env); }
      return;
    }
    if (part.startsWith("st/")) {
      if (session?.role !== "guest" || code !== session.code) return;
      if (part !== `st/${session.pid}`) return;
      if (typeof env.v !== "number" || env.v <= latestVersion) return;
      if (!myKey) return;
      try {
        const state = await decryptJson(myKey, env.iv, env.ct);
        if (env.v > latestVersion) {
          latestVersion = env.v;
          latestState = state;
          notify();
        }
      } catch { /* ignora */ }
    }
  }

  // Procura o anfitrião de uma sala perguntando ao vivo no canal
  // da sala (e ouvindo o anúncio), repetindo até achar ou desistir.
  async function findHost(code: string, timeoutMs: number): Promise<S | null> {
    hostMsgCode = code;
    pool.subscribe(topic(code, "host"));
    const fresh = () => {
      const m = hostMsgs.get(code);
      return m && m.pub && Date.now() - (m.ts ?? 0) < 90000 ? m : null;
    };
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const found = fresh();
      if (found) return found;
      pool.publish(topic(code, "req"),
        JSON.stringify({ k: "find", reqId: randomHex(8) }));
      const remaining = deadline - Date.now();
      if (remaining <= 0) return fresh();
      const got = await waitUntil(fresh, Math.min(1200, remaining));
      if (got) return got;
    }
  }

  // Servidor novo (re)conectou: republica anúncio/estado nele e
  // quem é convidado/TV pede sincronização de novo. Agrupado para
  // os vários servidores que conectam quase juntos virarem um só.
  pool.onBrokerConnect = () => {
    if (republishTimer) return;
    republishTimer = setTimeout(() => {
      republishTimer = null;
      if (session?.role === "host" && hostSt) { void publishAll(); return; }
      if (session?.role === "guest") { void guestSync(); return; }
      if (tvCode) {
        pool.publish(topic(tvCode, "req"),
          JSON.stringify({ k: "tvfind", reqId: randomHex(8) }));
      }
    }, 600);
  };

  let lastWakeAt = 0;
  wakeOnline = () => {
    // Foco/online/visibilidade disparam juntos e repetidos no
    // celular: acordar no máximo a cada 4s, sem tempestade.
    if (Date.now() - lastWakeAt < 4000) return;
    lastWakeAt = Date.now();
    pool.wake();
    if (session?.role === "host" && hostSt) {
      publishHostMsg();
      void publishAll();
    } else if (session?.role === "guest") {
      void guestSync();
    }
  };

  // ---------------------------------------------------------- arranque
  async function ensureStarted() {
    if (started) return;
    started = true;
    session = load();
    if (session) {
      try { priv = await importPriv(session.privJwk); } catch { priv = null; }
      if (session.role === "host" && session.hostState && priv) {
        hostSt = session.hostState;
        version = session.version ?? 0;
        hostClosed = false;
        const me = playerById(hostSt, session.pid);
        if (me) markPresence(hostSt, me, true);
        applyPresentationClock();
        enforceTurnTimeout(hostSt);
        refreshTurnClock(hostSt);
        void pool.start();
        pool.subscribe(topic(session.code, "req"));
        publishHostMsg();
        void publishAll();
        startHeartbeat();
        return;
      }
      if (session.role === "guest" && priv) {
        myKey = await sharedKey(priv, session.hostPubJwk);
        void pool.start();
        pool.subscribe(topic(session.code, `st/${session.pid}`));
        startPresenceTimer();
        void guestSync();
        return;
      }
      session = null;
    }
    void pool.start();
  }

  async function guestSend(kind: string, body: S, extra: S = {}): Promise<S | null> {
    if (!session || !myKey) return null;
    const reqId = randomHex(16);
    const sealed = await encryptJson(myKey, body);
    const wire = JSON.stringify({ k: kind, reqId, pid: session.pid, ...extra, ...sealed });
    pool.subscribe(topic(session.code, `res/${reqId}`));
    const answer = new Promise<S | null>((resolve) => {
      pendingRes.set(reqId, resolve);
      // Prazo curto de propósito: botão travado por 25s parece
      // jogo congelado. Em 9s sem resposta, a tela libera, avisa
      // e a mesa continua guardada para tentar de novo.
      setTimeout(() => { if (pendingRes.delete(reqId)) resolve(null); }, 9000);
    });
    pool.publish(topic(session.code, "req"), wire);
    const resend = setInterval(() => {
      if (pendingRes.has(reqId)) pool.publish(topic(session!.code, "req"), wire);
    }, 1200);
    const env = await answer;
    clearInterval(resend);
    pool.unsubscribe(topic(session.code, `res/${reqId}`));
    if (!env) return null;
    try { return await decryptJson(myKey, env.iv, env.ct); } catch { return null; }
  }

  async function guestSync() {
    if (!session) return;
    if (Date.now() - lastGuestSyncAt < 3000) return;
    lastGuestSyncAt = Date.now();
    await guestSend("sync", { token: session.token });
  }

  function abandonOldRoom() {
    if (!session) return;
    // Apaga os anúncios retidos da mesa antiga para ninguém cair nela.
    pool.publish(topic(session.code, "host"), "", true);
    pool.publish(topic(session.code, "tv"), "", true);
    stopPresenceTimers();
    if (publishTimer) clearTimeout(publishTimer);
    publishTimer = null;
    lastPublishAt = 0;
    hostSt = null;
    latestState = null;
    latestVersion = -1;
    myKey = null;
    guestKeys.clear();
    processed.clear();
  }

  // ---------------------------------------------------------- interface
  async function createRoom(args: { name: string; withRobots?: boolean }): Promise<Resp> {
    await ensureStarted();
    const name = args.name.trim().slice(0, 24);
    if (!name) return { ok: false, error: "Escreva seu nome primeiro, aqui em cima.", code: "", token: null, state: null };
    // Código livre: procura um código sem anfitrião ativo anunciando.
    let code = newCode();
    // Só confere colisão de código se já houver servidor conectado;
    // sem rede a mesa abre na hora mesmo assim (código aleatório de
    // 5 letras, colisão é raríssima) e o anúncio sai ao conectar.
    if (pool.connectedCount > 0) {
      for (let attempt = 0; attempt < 6; attempt++) {
        if (session?.role === "host" && session.code === code) { code = newCode(); continue; }
        const found = await findHost(code, 900);
        if (!found) break;
        code = newCode();
      }
    }
    abandonOldRoom();
    const keys = await genKeys();
    priv = keys.priv;
    // Editor de casas + editor de cômodos: casas e cômodos salvos
    // no Modo Desenvolvedor Visual (neste aparelho) valem na mesa
    // nova, para todos os jogadores e para a TV. Sem edição,
    // campo da arte deitada.
    let savedHouses: S = null;
    let savedRooms: S = null;
    try {
      // Campo salvo separado (casas + cômodos) manda: edição do
      // Yuri não se perde quando o jogo/layout atualiza.
      const rawField = storage.getItem("mansao-campo-salvo-v1");
      if (rawField) {
        const parsed = JSON.parse(rawField);
        if (parsed && typeof parsed === "object" && "houses" in parsed && "rooms" in parsed) {
          savedHouses = Number(parsed?.version) >= 2 ? (parsed?.houses ?? null) : null;
          savedRooms = parsed?.rooms ?? null;
        }
      }
      if (!rawField) {
        const rawLayout = storage.getItem("mansao-layout-v1");
        if (rawLayout) {
          const parsed = JSON.parse(rawLayout);
          // Casas da grade antiga (layout v1) não valem nos cômodos novos.
          savedHouses = Number(parsed?.version) >= 2 ? (parsed?.houses ?? null) : null;
          savedRooms = parsed?.rooms ?? null;
        }
      }
    } catch { savedHouses = null; savedRooms = null; }
    const st = freshLobby(name, savedHouses, savedRooms);
    st.chat = [];
    const host = st.players[0] as S;
    host.token = randomHex(18);
    log(st, `${name} abriu a mesa na mansão. Compartilhe o código ${code} com os amigos.`);
    if (args.withRobots) {
      while (st.players.length < 4) addRobot(st);
      startMatch(st);
    }
    hostSt = st;
    version = 0;
    session = {
      role: "host", code, pid: host.id, token: host.token, name,
      privJwk: keys.privJwk, pubJwk: keys.pubJwk, hostPubJwk: keys.pubJwk,
      hostState: st, version: 0, guestPubs: {},
    };
    hostClosed = false;
    save();
    pool.subscribe(topic(code, "req"));
    void publishAll();
    startHeartbeat();
    return { ok: true, error: null, code, token: host.token, state: viewFor(st, host) };
  }

  async function joinRoom(args: { code: string; name: string; token?: string }): Promise<Resp> {
    await ensureStarted();
    const code = args.code.trim().toUpperCase();
    const name = args.name.trim().slice(0, 24);
    if (!name) return { ok: false, error: "Escreva seu nome para sentar à mesa.", code, token: null, state: null };
    if (session?.role === "host" && session.code === code) {
      hostClosed = false;
      const me = playerById(hostSt, session.pid);
      if (me) markPresence(hostSt, me, true);
      applyPresentationClock();
      enforceTurnTimeout(hostSt);
      refreshTurnClock(hostSt);
      pool.subscribe(topic(code, "req"));
      publishHostMsg();
      void publishAll();
      startHeartbeat();
      return { ok: true, error: null, code, token: session.token, state: viewFor(hostSt, me) };
    }
    // Voltando à mesma mesa deste aparelho: retoma a sessão guardada.
    if (session?.role === "guest" && session.code === code
      && session.name.toLowerCase() === name.toLowerCase()
      && (!args.token || args.token === session.token)) {
      pool.subscribe(topic(code, `st/${session.pid}`));
      void guestSync();
      const state = await waitUntil(() => latestState, 6000);
      if (state) return { ok: true, error: null, code, token: session.token, state };
      // Sem resposta: tenta entrar de novo pelo caminho normal abaixo.
    }
    // Acha o anfitrião da sala perguntando ao vivo no canal dela;
    // ele responde com a chave pública. Prazo curto com aviso na
    // tela (pancada 1o: código errado só avisava ~1 min depois,
    // sobre outra tela): 12s procurando + 8s de resposta.
    const found = await findHost(code, 12000);
    if (!found?.pub) {
      return { ok: false, error: NOT_FOUND, code, token: null, state: null };
    }
    const keys = await genKeys();
    const key = await sharedKey(keys.priv, found.pub as PubJwk);
    const reqId = randomHex(16);
    const sealed = await encryptJson(key, { name, token: args.token ?? null });
    const wire = JSON.stringify({ k: "join", reqId, pub: keys.pubJwk, ...sealed });
    pool.subscribe(topic(code, `res/${reqId}`));
    const answer = new Promise<S | null>((resolve) => {
      pendingRes.set(reqId, resolve);
      setTimeout(() => { if (pendingRes.delete(reqId)) resolve(null); }, 8000);
    });
    pool.publish(topic(code, "req"), wire);
    const resend = setInterval(() => {
      if (pendingRes.has(reqId)) pool.publish(topic(code, "req"), wire);
    }, 1500);
    const env = await answer;
    clearInterval(resend);
    pool.unsubscribe(topic(code, `res/${reqId}`));
    if (!env) return { ok: false, error: NOT_FOUND, code, token: null, state: null };
    let res: S;
    try { res = await decryptJson(key, env.iv, env.ct); } catch {
      return { ok: false, error: NOT_FOUND, code, token: null, state: null };
    }
    if (!res.ok) return { ok: false, error: res.error ?? "Não deu para entrar.", code, token: null, state: null };
    abandonOldRoom();
    priv = keys.priv;
    myKey = key;
    session = {
      role: "guest", code, pid: res.pid, token: res.token, name,
      privJwk: keys.privJwk, pubJwk: keys.pubJwk, hostPubJwk: found.pub as PubJwk,
    };
    latestState = res.state;
    latestVersion = res.version ?? 0;
    save();
    pool.subscribe(topic(code, `st/${res.pid}`));
    startPresenceTimer();
    return { ok: true, error: null, code, token: res.token, state: res.state };
  }

  async function getState(args: { code: string; token: string }): Promise<Resp> {
    await ensureStarted();
    const code = args.code.trim().toUpperCase();
    if (!session || session.code !== code || session.token !== args.token) {
      return { ok: false, error: "Você não está nesta sala. Entre de novo com o código.", code, token: null, state: null };
    }
    if (session.role === "host") {
      const me = playerById(hostSt, session.pid);
      if (!hostClosed && me) markPresence(hostSt, me, true);
      applyPresentationClock();
      const timedOut = enforceTurnTimeout(hostSt);
      const clockChanged = refreshTurnClock(hostSt);
      if (timedOut || clockChanged) void publishAll();
      return { ok: true, error: null, code, token: session.token, state: viewFor(hostSt, me) };
    }
    if (latestState) {
      // Se alguma atualização se perdeu (servidor caiu no meio),
      // pede o estado de novo de tempos em tempos, sem travar a tela.
      if (Date.now() - lastGuestSyncAt > 18000) void guestSync();
      return { ok: true, error: null, code, token: session.token, state: latestState };
    }
    pool.subscribe(topic(code, `st/${session.pid}`));
    void guestSync();
    const state = await waitUntil(() => latestState, 4000);
    if (state) return { ok: true, error: null, code, token: session.token, state };
    return { ok: false, error: NOT_FOUND, code, token: null, state: null };
  }

  async function watchRoom(args: { code: string }): Promise<Resp> {
    await ensureStarted();
    const code = args.code.trim().toUpperCase();
    if (session?.role === "host" && session.code === code && hostSt) {
      applyPresentationClock();
      const timedOut = enforceTurnTimeout(hostSt);
      const clockChanged = refreshTurnClock(hostSt);
      if (timedOut || clockChanged) void publishAll();
      return { ok: true, error: null, code, token: null, state: spectatorView(hostSt) };
    }
    if (tvCode !== code) { tvCode = code; tvState = null; tvVersion = -1; }
    pool.subscribe(topic(code, "tv"));
    if (tvState) {
      if (Date.now() - lastTvFindAt > 10000) {
        lastTvFindAt = Date.now();
        pool.publish(topic(code, "req"),
          JSON.stringify({ k: "tvfind", reqId: randomHex(8) }));
      }
      return { ok: true, error: null, code, token: null, state: tvState };
    }
    const deadline = Date.now() + 25000;
    for (;;) {
      lastTvFindAt = Date.now();
      pool.publish(topic(code, "req"),
        JSON.stringify({ k: "tvfind", reqId: randomHex(8) }));
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      const state = await waitUntil(() => tvState, Math.min(1200, remaining));
      if (state) return { ok: true, error: null, code, token: null, state };
    }
    return { ok: false, error: NOT_FOUND, code, token: null, state: null };
  }

  async function spectatorChat(args: { code: string; name: string; text: string }): Promise<Resp> {
    await ensureStarted();
    const code = args.code.trim().toUpperCase();
    const name = args.name.trim().slice(0, 24);
    const text = args.text.trim().slice(0, 400);
    if (!name) return { ok: false, error: "Escreva seu nome para conversar assistindo.", code, token: null, state: tvState };
    if (!text) return { ok: false, error: "Escreva alguma coisa para a arquibancada.", code, token: null, state: tvState };
    if (session?.role === "host" && session.code === code && hostSt) {
      const error = addSpectatorChat(hostSt, name, text);
      if (!error) void publishAll();
      return { ok: !error, error, code, token: null, state: spectatorView(hostSt) };
    }
    pool.publish(topic(code, "req"),
      JSON.stringify({ k: "specchat", reqId: randomHex(8), name, text }));
    // A mensagem volta na próxima publicação da mesa (TV); espera um
    // instante para a tela já mostrar a conversa atualizada.
    await new Promise((res) => setTimeout(res, 900));
    pool.publish(topic(code, "req"),
      JSON.stringify({ k: "tvfind", reqId: randomHex(8) }));
    return { ok: true, error: null, code, token: null, state: tvState };
  }

  async function act(args: S): Promise<Resp> {
    await ensureStarted();
    const code = String(args.code ?? "").trim().toUpperCase();
    if (!session || session.code !== code || session.token !== args.token) {
      return { ok: false, error: "Você não está nesta sala.", code, token: null, state: latestState };
    }
    const { code: _c, token: _t, ...action } = args;
    if (session.role === "host") {
      const me = playerById(hostSt, session.pid);
      const error = await hostAct(me, action);
      // Não segura o botão esperando criptografia/envio: a ação já
      // valeu na mesa e a publicação sai em seguida, agrupada.
      if (!error) void publishAll();
      return { ok: !error, error, code, token: session.token, state: viewFor(hostSt, me) };
    }
    const res = await guestSend("act", { token: session.token, args: action });
    if (!res) {
      return {
        ok: false, code, token: session.token, state: latestState,
        error: "A mesa não respondeu. Confira se quem criou a mesa está com o jogo aberto e tente de novo.",
      };
    }
    if (res.ok && typeof res.version === "number" && latestVersion < res.version) {
      await waitUntil(() => (latestVersion >= res.version ? latestState : null), 1500);
    }
    return { ok: !!res.ok, error: res.error ?? null, code, token: session.token, state: latestState };
  }

  async function leaveRoom(expectedCode?: string): Promise<void> {
    await ensureStarted();
    if (!session) return;
    if (expectedCode && session.code !== expectedCode) return;
    if (session.role === "host" && hostSt) {
      const me = playerById(hostSt, session.pid);
      if (me) actState(hostSt, me, { type: "leave" }, { paceBots: true });
      hostClosed = true;
      stopPresenceTimers();
      // Publica a saída e limpa os anúncios retidos: ninguém vê o
      // anfitrião como se ainda estivesse dentro.
      await publishAllNow();
      pool.publish(topic(session.code, "host"), "", true);
      pool.publish(topic(session.code, "tv"), "", true);
      return;
    }
    if (session.role === "guest" && myKey) {
      stopPresenceTimers();
      // Melhor esforço, sem esperar resposta (fechar a página não
      // pode travar): a presença também cai por falta de sinal.
      try {
        const reqId = randomHex(16);
        const sealed = await encryptJson(myKey, { token: session.token, args: { type: "leave" } });
        pool.publish(topic(session.code, "req"),
          JSON.stringify({ k: "act", reqId, pid: session.pid, ...sealed }));
      } catch { /* presença cai pelo silêncio */ }
    }
  }

  return {
    createRoom, joinRoom, getState, watchRoom, act, spectatorChat, leaveRoom,
    setStateListener: (fn: (() => void) | null) => { stateListener = fn; },
  };
}

// Aba voltou a ficar visível (celular desbloqueado): reconecta os
// servidores na hora e o anfitrião republica a mesa, para quem
// está esperando entrar não ficar preso numa conexão morta.
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") wakeOnline();
  });
}
if (typeof window !== "undefined") {
  window.addEventListener("online", () => wakeOnline());
  window.addEventListener("focus", () => wakeOnline());
}
let wakeOnline: () => void = () => {};

// Instância do navegador (localStorage do aparelho).
export const api = createOnlineApi(
  typeof localStorage !== "undefined"
    ? localStorage
    : { getItem: () => null, setItem: () => {}, removeItem: () => {} },
);
