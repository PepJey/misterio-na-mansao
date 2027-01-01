import { audioClips, voiceClips, diceSound } from "./assets";

/* eslint-disable @typescript-eslint/no-explicit-any */
type S = any;

// Narração organizada (Yuri, 30/12): UMA fila só para tudo que
// fala — áudios gravados das cenas, narrador lendo o Evento e as
// boas-vindas. Nada sobrepõe nada: cada fala espera a anterior
// terminar, a próxima etapa só entra depois, e os botões da tela
// aparecem/ativam junto com o momento certo da narração.
export type SceneClipKey = keyof typeof audioClips;

export const SCENE_CLIP_LABELS: Record<SceneClipKey, string> = {
  inicioRodada: "início da rodada",
  votacaoFinal: "votação final",
  prisao: "voz de prisão",
  pistaEncontrada: "pista encontrada",
  intervencao: "pausa de intervenção",
  vitoriaDetetive: "vitória do Detetive",
  vitoriaAssassino: "vitória do Assassino",
  confrontoEmocao: "confronto com emoção",
  interrogacaoEmocao: "interrogação com emoção",
  eventoEmocao: "Evento com emoção (reserva, se o aparelho não tiver voz)",
  boasVindasAlegre: "boas-vindas (voz alegre)",
  boasVindasNarrador1: "boas-vindas (narrador, parte 1)",
  boasVindasNarrador2: "boas-vindas (narrador, parte 2)",
  boasVindasNarrador3: "boas-vindas (narrador, parte 3)",
  alguemIntervindo: "alguém está intervindo",
};

// Ritmo pausado (Yuri: estava rápido e confuso): os áudios com
// emoção tocam na velocidade natural, sem acelerar.
export const SCENE_CLIP_RATE = 1;

let current: HTMLAudioElement | null = null;
let queue: Promise<boolean> = Promise.resolve(true);
let generation = 0;
// Janela em que o barulho dos dados manda no volume: narração
// que JÁ está tocando abaixa, e narração que COMEÇA durante a
// rolagem também nasce baixa (reteste oficial 1w: só a primeira
// rolagem foi ouvida — nas seguintes, a fala do resultado
// começava por cima do barulho em volume cheio e engolia o dado).
let diceDuckUntil = 0;
const narrationVolumeNow = () => (Date.now() < diceDuckUntil ? 0.16 : 1);

// Narração programada para todos (Yuri): a tela sabe QUANDO a
// fala começa e quando termina de verdade (fim do áudio/da voz,
// não timer fixo) — botão sincronizado espera esse fim. Se a
// narração bugar e passar do tempo dela, aparece o botão pular
// discreto, que chama skipNarration e destrava a fila na hora.
let activeTasks = 0;
let activeExpectedMs = 0;
let currentFinish: (() => void) | null = null;
const narrationListeners = new Set<(busy: boolean, expectedMs: number) => void>();
function notifyNarration() {
  const busy = activeTasks > 0;
  narrationListeners.forEach((cb) => { try { cb(busy, activeExpectedMs); } catch { /* ignore */ } });
}
export function subscribeNarration(cb: (busy: boolean, expectedMs: number) => void): () => void {
  narrationListeners.add(cb);
  cb(activeTasks > 0, activeExpectedMs);
  return () => { narrationListeners.delete(cb); };
}
// Tempo esperado da fala pelo tamanho do texto (voz pausada):
// o botão pular só aparece depois desse tempo, se ainda falar.
export function expectedSpeechMs(text: string): number {
  return Math.min(60000, 2500 + text.length * 82);
}
export function isNarrating(): boolean { return activeTasks > 0; }
export function skipNarration() {
  generation += 1;
  stopEventSpeech();
  if (current) {
    try { current.pause(); current.currentTime = 0; } catch { /* ignore */ }
    current = null;
  }
  const finish = currentFinish;
  currentFinish = null;
  finish?.();
}

function enqueue(task: (gen: number) => Promise<boolean>, expectedMs = 14000): Promise<boolean> {
  const gen = generation;
  activeTasks += 1;
  activeExpectedMs += expectedMs;
  notifyNarration();
  const run = async (): Promise<boolean> => {
    try {
      if (gen !== generation) return false;
      return await task(gen);
    } catch { return false; } finally {
      activeTasks = Math.max(0, activeTasks - 1);
      activeExpectedMs = activeTasks > 0 ? Math.max(0, activeExpectedMs - expectedMs) : 0;
      notifyNarration();
    }
  };
  queue = queue.then(run, run);
  return queue;
}

export function stopSceneClips() {
  generation += 1;
  if (current) {
    try { current.pause(); current.currentTime = 0; } catch { /* ignore */ }
    current = null;
  }
  const finish = currentFinish;
  currentFinish = null;
  finish?.();
  queue = Promise.resolve(false);
  stopEventSpeech();
}

// Um arquivo de áudio gravado, tocado até o fim (ou até pular).
// Resolve false se o aparelho bloquear/falhar — quem chamou pode
// cair para a voz do aparelho ou para a legenda escrita.
function playAudioSrc(src: string, gen: number, hooks?: { onStart?: () => void; onEnd?: () => void }): Promise<boolean> {
  if (!src || typeof Audio === "undefined") return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    const audio = new Audio(src);
    current = audio;
    audio.preload = "auto";
    audio.volume = narrationVolumeNow();
    audio.playbackRate = SCENE_CLIP_RATE;
    (audio as S).preservesPitch = true;
    let done = false;
    let watchdog: ReturnType<typeof setTimeout> | null = null;
    const armWatchdog = (ms: number) => {
      if (watchdog) clearTimeout(watchdog);
      watchdog = setTimeout(() => {
        try { audio.pause(); } catch { /* ignore */ }
        finish(false);
      }, ms);
    };
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      if (watchdog) clearTimeout(watchdog);
      if (current === audio) current = null;
      if (currentFinish === skipFinish) currentFinish = null;
      hooks?.onEnd?.();
      resolve(ok && gen === generation);
    };
    const skipFinish = () => finish(false);
    currentFinish = skipFinish;
    audio.onended = () => finish(true);
    audio.onerror = () => finish(false);
    audio.onloadedmetadata = () => {
      const dur = Number.isFinite(audio.duration) ? audio.duration * 1000 : 12000;
      armWatchdog(Math.min(45000, Math.max(5000, dur + 4000)));
    };
    // Nunca travar esperando o narrador (Yuri): se o arquivo não
    // começar em 3s, desiste e a fila anda; o botão pular discreto
    // aparece na tela nesse meio-tempo.
    armWatchdog(3000);
    // onStart só quando o aparelho LIBERA o som de verdade
    // (reteste 31/12: avisar antes fazia a tela achar que a voz
    // saiu quando o navegador tinha bloqueado em silêncio).
    audio.play().then(() => {
      if (gen !== generation) {
        try { audio.pause(); } catch { /* ignore */ }
        finish(false);
        return;
      }
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration * 1000 : 12000;
      armWatchdog(Math.min(45000, Math.max(5000, dur + 4000)));
      hooks?.onStart?.();
    }).catch(() => finish(false));
  });
}

export function playSceneClip(
  key: SceneClipKey,
  hooks?: { onStart?: () => void; onEnd?: () => void },
): Promise<boolean> {
  const src = audioClips[key];
  if (!src || typeof Audio === "undefined") return Promise.resolve(false);
  return enqueue((gen) => playAudioSrc(src, gen, hooks), 9000);
}

// ---------------------------------------------------------------
// Vozes gravadas dos 15 itens: narrador, Detetive, personagem
// homem e personagem mulher, em trechos curtos montados em
// sequência na mesma fila única. Nome do jogador nunca é falado:
// personagem quando dá, senão “Jogador 1”, “Jogador 2”…
export type VoiceSegment = { key: string; text?: string };
export function playRecordedSequence(segments: VoiceSegment[], hooks?: NarrationHooks): boolean {
  const usable = segments.filter((seg) => !!voiceClips[seg.key]);
  if (!usable.length || typeof Audio === "undefined") return false;
  const expected = usable.reduce((n, seg) => n + Math.max(900, (seg.text ?? "").length * 72), 0);
  void enqueue(async (gen) => {
    let started = false;
    for (let i = 0; i < usable.length; i++) {
      if (gen !== generation) return false;
      const seg = usable[i] as VoiceSegment;
      if (seg.text) hooks?.onPhrase?.(i, seg.text, usable.length);
      const ok = await playAudioSrc(voiceClips[seg.key] as string, gen, {
        onStart: () => { if (!started) { started = true; hooks?.onStart?.(); } },
      });
      if (!ok && gen !== generation) return false;
      // Um trecho falhou: segue para o próximo, nunca trava.
    }
    hooks?.onEnd?.();
    return started;
  }, expected);
  return true;
}
const PERSONALITY_ORDER = [
  "A Viúva Elegante", "O Mordomo Fiel", "A Jornalista Curiosa", "O Médico da Família",
  "O Herdeiro Arrogante", "A Governanta Silenciosa", "O Padre Visitante", "A Atriz Famosa",
  "A Herdeira Rebelde", "O Sobrinho Ambicioso",
];
const PROOF_ORDER = ["objeto", "pegada", "anotacao", "testemunha", "dna", "fragmento", "chave", "item", "pista_falsa"];
const DETECTIVE_CARD_ORDER = [
  "testemunha_ocular", "dedo_duro", "mentira_exposta", "falsas_pistas", "jogo_psicologico",
  "pressao_policial", "duvida_razoavel", "infiltrado", "teste_confianca",
  "investigacao_reaberta", "verdade_consequencia", "prova_irrefutavel",
];
export function speakDiceCall(hooks?: NarrationHooks): boolean {
  return playRecordedSequence([{ key: "narrador-role-dados", text: "Rolem os dados, pessoal." }], hooks);
}
export function speakDiceResult(
  opts: { personality?: string | null; playerIndex?: number; value: number; callFirst?: boolean },
  hooks?: NarrationHooks,
): boolean {
  const idx = opts.personality ? PERSONALITY_ORDER.indexOf(opts.personality) : -1;
  const who: VoiceSegment = idx >= 0
    ? { key: `narrador-personagem-${idx}`, text: opts.personality ?? "" }
    : { key: `narrador-jogador-${Math.min(8, Math.max(1, opts.playerIndex ?? 1))}`, text: `Jogador ${Math.min(8, Math.max(1, opts.playerIndex ?? 1))}` };
  return playRecordedSequence([
    ...(opts.callFirst ? [{ key: "narrador-role-dados", text: "Rolem os dados, pessoal." }] : []),
    who,
    { key: "narrador-tirou", text: "tirou" },
    { key: `narrador-numero-${Math.min(6, Math.max(1, opts.value))}`, text: String(opts.value) },
  ], hooks);
}
export function speakProofFound(
  opts: { def?: string | null; roomIndex?: number | null; known?: boolean },
  hooks?: NarrationHooks,
): boolean {
  const proofIdx = opts.def ? PROOF_ORDER.indexOf(opts.def) : -1;
  const segments: VoiceSegment[] = [{ key: "narrador-pista-encontrada", text: "Pista encontrada" }];
  if (opts.known && proofIdx >= 0) segments.push({ key: `narrador-pista-${proofIdx}` });
  if (typeof opts.roomIndex === "number" && opts.roomIndex >= 0 && opts.roomIndex < 12)
    segments.push({ key: `narrador-comodo-${opts.roomIndex}` });
  return playRecordedSequence(segments, hooks);
}
export function speakDetectiveAnnounce(
  opts: { opening?: boolean; cardDefs?: string[] },
  hooks?: NarrationHooks,
): boolean {
  const segments: VoiceSegment[] = [];
  if (opts.opening) segments.push({ key: "detetive-senta-olhos", text: "Senta. Olha nos meus olhos." });
  segments.push({ key: "detetive-puxei-carta", text: "Puxei esta carta para você:" });
  for (const def of opts.cardDefs ?? []) {
    const idx = DETECTIVE_CARD_ORDER.indexOf(def);
    if (idx >= 0) segments.push({ key: `detetive-carta-${idx}` });
  }
  return playRecordedSequence(segments, hooks);
}
export function speakDetectiveProofQuestion(hooks?: NarrationHooks): boolean {
  return playRecordedSequence([
    { key: "detetive-contar-pista", text: "Você quer me contar mais alguma coisa sobre essa pista?" },
  ], hooks);
}
export function speakDiscussionScene(hooks?: NarrationHooks): boolean {
  return playRecordedSequence([
    { key: "narrador-clima-esquentou", text: "O clima esquentou." },
    { key: "narrador-discussao", text: "Discussão na mesa." },
  ], hooks);
}
export function speakEventRecorded(def: string, hooks?: NarrationHooks): boolean {
  return playRecordedSequence([{ key: `narrador-evento-${def}` }], hooks);
}
export function speakSecretPassage(hooks?: NarrationHooks): boolean {
  return playRecordedSequence([{ key: "narrador-passagem-secreta", text: "Passagem secreta encontrada." }], hooks);
}
// Barulho de dado na mesa, sempre que o dado rola (Yuri): cliques
// curtos de madeira gerados na hora, sem arquivo pesado.
let diceAudioCtx: AudioContext | null = null;
function diceContext(): AudioContext | null {
  try {
    const Ctx = window.AudioContext || (window as S).webkitAudioContext;
    if (!Ctx) return null;
    diceAudioCtx = diceAudioCtx ?? new Ctx();
    return diceAudioCtx;
  } catch { return null; }
}
// Causa do silêncio no reteste oficial 1u: o destravamento rodava
// em TODO toque sobre o MESMO elemento reutilizado dos dados. Ele
// começava um play() mudo no pointerdown; quando a rolagem chegava
// logo depois e mandava tocar de verdade nesse elemento, a
// promessa antiga do destravamento resolvia em seguida e pausava
// o barulho recém-começado. A narração era ouvida porque cada
// fala usa um elemento novo. Correção: destravamento uma vez só,
// num elemento descartável que nunca é o dos dados; e cada
// rolagem toca num elemento NOVO, volume máximo, fora da fila.
//
// Reteste oficial 1w (só a 1ª rolagem ouvida; movimento da rodada
// 2 e interrogatórios mudos, narração normal): duas causas juntas.
// (1) O som tocava na CHEGADA do estado, atrás da cena/narração
// que ainda estava na tela, e a trava de 10s por seq impedia
// tocar de novo quando a cena dos dados finalmente abria girando
// — o barulho acontecia fora do momento visual e era engolido.
// (2) O abaixamento da narração só valia para a fala que já
// estava tocando; a fala do resultado, que começa logo depois da
// rolagem, nascia em volume cheio por cima do barulho.
// Correção 1x: a trava virou janela curta (1,5s) — chegada do
// estado e cena visual juntas tocam uma vez; cena visual atrasada
// toca de novo no momento em que os dados giram na tela. A
// narração abaixa durante TODA a janela da rolagem, inclusive
// fala que começa no meio dela. E a reprodução principal virou
// WebAudio com o arquivo decodificado uma vez: cada rolagem cria
// uma fonte nova, que nenhum destravamento, troca de cena, fila
// de narração ou rolagem anterior consegue pausar; elemento de
// áudio e cliques gerados entram como reforço/reserva.
let diceUnlocked = false;
let diceUnlocking = false;
let diceBuffer: AudioBuffer | null = null;
let diceBufferPromise: Promise<AudioBuffer | null> | null = null;
let diceGain: GainNode | null = null;
const lastDicePlayBySeq = new Map<number, number>();
export type DiceAudioState = {
  seq: number | null; started: boolean; paused: boolean;
  currentTime: number; duration: number; volume: number;
  muted: boolean; readyState: number; error: string | null;
  fallback: boolean; updatedAt: number;
  method: string; plays: number; ctxState: string;
};
const diceAudioState: DiceAudioState = {
  seq: null, started: false, paused: true, currentTime: 0,
  duration: 0, volume: 1, muted: false, readyState: 0,
  error: null, fallback: false, updatedAt: 0,
  method: "", plays: 0, ctxState: "",
};
export type DicePlayRecord = {
  seq: number | null; at: number; method: string;
  started: boolean; ended: boolean; error: string | null;
  ctxState: string; synth: boolean;
};
const dicePlayHistory: DicePlayRecord[] = [];
function publishDiceAudioState(el: HTMLAudioElement | null, patch: Partial<DiceAudioState> = {}) {
  Object.assign(diceAudioState, patch, {
    paused: el ? el.paused : diceAudioState.paused,
    currentTime: el ? el.currentTime : diceAudioState.currentTime,
    duration: el && Number.isFinite(el.duration) ? el.duration : diceAudioState.duration,
    volume: el ? el.volume : 1,
    muted: el ? el.muted : false,
    readyState: el ? el.readyState : diceAudioState.readyState,
    ctxState: diceAudioCtx?.state ?? "",
    updatedAt: Date.now(),
  });
  try {
    (window as S).__mansaoDiceAudio = diceAudioState;
    (window as S).__mansaoDiceAudioHistory = dicePlayHistory;
  } catch { /* ignore */ }
}
export function getDiceAudioState(): DiceAudioState { return { ...diceAudioState }; }
export function getDicePlayHistory(): DicePlayRecord[] {
  return dicePlayHistory.map((r) => ({ ...r }));
}
function loadDiceBuffer(): Promise<AudioBuffer | null> {
  if (diceBuffer) return Promise.resolve(diceBuffer);
  if (diceBufferPromise) return diceBufferPromise;
  const ctx = diceContext();
  if (!ctx || !diceSound || typeof fetch === "undefined") return Promise.resolve(null);
  diceBufferPromise = fetch(diceSound)
    .then((res) => res.arrayBuffer())
    .then((bytes) => ctx.decodeAudioData(bytes))
    .then((buffer) => { diceBuffer = buffer; return buffer; })
    .catch(() => { diceBufferPromise = null; return null; });
  return diceBufferPromise;
}
export function unlockDiceAudio() {
  const ctx = diceContext();
  if (ctx && ctx.state === "suspended") void ctx.resume().catch(() => {});
  void loadDiceBuffer();
  if (diceUnlocked || diceUnlocking || !diceSound || typeof Audio === "undefined") return;
  diceUnlocking = true;
  // Elemento descartável, só para o gesto liberar o áudio da
  // página: ele nunca toca uma rolagem e nunca pausa os dados.
  const probe = new Audio(diceSound);
  probe.preload = "auto";
  probe.volume = 0;
  probe.muted = true;
  void probe.play().then(() => {
    diceUnlocked = true;
    try { probe.pause(); probe.removeAttribute("src"); probe.load(); } catch { /* ignore */ }
  }).catch(() => { /* próximo gesto tenta de novo */ })
    .finally(() => { diceUnlocking = false; });
}
function duckNarrationForDice() {
  diceDuckUntil = Date.now() + 2100;
  if (current) { try { current.volume = 0.16; } catch { /* ignore */ } }
  setTimeout(() => {
    if (Date.now() >= diceDuckUntil && current) {
      try { current.volume = 1; } catch { /* ignore */ }
    }
  }, 2150);
}
export function playDiceSound(seq?: number) {
  // Janela curta por seq: o aviso do estado e a cena visual da
  // MESMA rolagem chegando juntos tocam uma vez só; se a cena
  // visual abrir atrasada (atrás de cena/narração/intervenção),
  // toca de novo no momento em que os dados giram na tela.
  const now = Date.now();
  if (typeof seq === "number") {
    const last = lastDicePlayBySeq.get(seq) ?? 0;
    if (now - last < 1500) return;
    lastDicePlayBySeq.set(seq, now);
    if (lastDicePlayBySeq.size > 60) {
      const oldest = lastDicePlayBySeq.keys().next().value;
      if (typeof oldest === "number") lastDicePlayBySeq.delete(oldest);
    }
  }
  duckNarrationForDice();
  const record: DicePlayRecord = {
    seq: seq ?? null, at: now, method: "", started: false,
    ended: false, error: null, ctxState: diceAudioCtx?.state ?? "",
    synth: false,
  };
  dicePlayHistory.push(record);
  if (dicePlayHistory.length > 40) dicePlayHistory.shift();
  // Cliques gerados SEMPRE junto, como reforço que corta a
  // narração — nunca só de reserva depois que já ficou mudo.
  record.synth = true;
  playDiceSynth();
  const ctx = diceContext();
  const playBuffer = (buffer: AudioBuffer): boolean => {
    if (!ctx) return false;
    try {
      if (!diceGain) {
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -12;
        comp.connect(ctx.destination);
        diceGain = ctx.createGain();
        diceGain.gain.value = 1.6;
        diceGain.connect(comp);
      }
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(diceGain);
      src.onended = () => {
        record.ended = true;
        publishDiceAudioState(null, { started: true, paused: true });
      };
      const start = () => {
        try {
          src.start();
          record.method = "webaudio-buffer";
          record.started = true;
          record.ctxState = ctx.state;
          publishDiceAudioState(null, {
            seq: seq ?? null, started: true, paused: false,
            duration: buffer.duration, error: null, fallback: false,
            method: record.method, plays: diceAudioState.plays + 1,
          });
        } catch (err) {
          record.error = String((err as S)?.name ?? err ?? "buffer recusado");
          playDiceElement(seq, record);
        }
      };
      if (ctx.state === "suspended") {
        void ctx.resume().then(start).catch(() => playDiceElement(seq, record));
      } else start();
      return true;
    } catch { return false; }
  };
  if (diceBuffer && playBuffer(diceBuffer)) return;
  // Arquivo ainda decodificando (primeira rolagem): toca pelo
  // elemento agora e deixa o buffer pronto para as próximas.
  void loadDiceBuffer();
  playDiceElement(seq, record);
}
function playDiceElement(seq: number | undefined, record: DicePlayRecord) {
  if (!diceSound || typeof Audio === "undefined") {
    record.method = "synth";
    record.started = true;
    publishDiceAudioState(null, {
      seq: seq ?? null, started: true, fallback: true,
      method: "synth", plays: diceAudioState.plays + 1,
    });
    return;
  }
  try {
    // Elemento NOVO a cada rolagem e ninguém pausa o anterior:
    // rolagem nova pode soar por cima da cauda da antiga, nunca
    // cancela nem é cancelada por ela.
    const el = new Audio(diceSound);
    el.preload = "auto";
    el.volume = 1;
    el.muted = false;
    el.playbackRate = 1;
    record.method = "audio-element";
    publishDiceAudioState(el, {
      seq: seq ?? null, started: false, error: null, fallback: false,
      method: record.method, plays: diceAudioState.plays + 1,
    });
    el.addEventListener("playing", () => {
      record.started = true;
      publishDiceAudioState(el, { started: true, paused: false });
    });
    el.addEventListener("timeupdate", () => {
      if (el.currentTime > 0) record.started = true;
      publishDiceAudioState(el, { started: el.currentTime > 0 });
    });
    el.addEventListener("ended", () => {
      record.ended = true;
      publishDiceAudioState(el, { started: true, paused: true });
    });
    el.addEventListener("error", () => {
      record.error = el.error?.message ?? "erro de áudio";
      publishDiceAudioState(el, { error: record.error, fallback: true });
    });
    void el.play().then(() => {
      record.started = true;
      publishDiceAudioState(el, { started: true, paused: false });
    }).catch((err: S) => {
      record.error = String(err?.name ?? err ?? "play recusado");
      publishDiceAudioState(el, { error: record.error, fallback: true });
    });
  } catch {
    record.error = "exceção ao tocar";
    publishDiceAudioState(null, {
      seq: seq ?? null, error: record.error, fallback: true, method: "synth",
    });
  }
}
function playDiceSynth() {
  const ctx = diceContext();
  if (!ctx) return;
  const schedule = () => {
    try {
      const startAt = ctx.currentTime + 0.02;
      const clicks = 9;
      for (let i = 0; i < clicks; i++) {
        const t = startAt + i * 0.12 + Math.random() * 0.035;
        const dur = 0.07;
        const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let j = 0; j < data.length; j++)
          data[j] = (Math.random() * 2 - 1) * Math.pow(1 - j / data.length, 1.7);
        const src = ctx.createBufferSource(); src.buffer = buffer;
        const filter = ctx.createBiquadFilter(); filter.type = "bandpass";
        filter.frequency.value = 1100 + Math.random() * 1500; filter.Q.value = 0.9;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(Math.max(0.22, 0.6 - i * 0.045), t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
        src.connect(filter); filter.connect(gain); gain.connect(ctx.destination);
        src.start(t);
        // Batida grave da madeira junto do clique: é o que faz o
        // dado ser ouvido mesmo com a narração por cima.
        const osc = ctx.createOscillator(); osc.type = "triangle";
        osc.frequency.setValueAtTime(190 + Math.random() * 90, t);
        osc.frequency.exponentialRampToValueAtTime(85, t + 0.09);
        const oscGain = ctx.createGain();
        oscGain.gain.setValueAtTime(Math.max(0.1, 0.28 - i * 0.02), t);
        oscGain.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
        osc.connect(oscGain); oscGain.connect(ctx.destination);
        osc.start(t); osc.stop(t + 0.11);
      }
    } catch { /* sem som de dado neste aparelho: segue o jogo */ }
  };
  // Agenda só DEPOIS de o contexto retomar: agendar suspenso era
  // o motivo de não ouvir nada.
  if (ctx.state === "suspended") void ctx.resume().then(schedule).catch(() => {});
  else schedule();
}

// ------------------------------------------------------------------
// Vozes faladas: o NARRADOR (voz grossa, calma — lê o Evento e
// conta a história) e a voz ALEGRE das boas-vindas. Mesma fila
// dos áudios gravados: uma fala de cada vez, frase por frase, e
// cada frase avisa a tela (legenda correndo embaixo, sincronizada
// com o que está sendo dito).
export function eventSpeechSupported(): boolean {
  return typeof window !== "undefined"
    && "speechSynthesis" in window
    && typeof SpeechSynthesisUtterance !== "undefined";
}

const MALE_VOICE_HINTS = [
  "daniel", "felipe", "ricardo", "antonio", "antônio", "carlos",
  "paulo", "marcos", "lucas", "rafael", "thiago", "bruno", "diego",
  "male", "masculin", "homem",
];
const FEMALE_VOICE_HINTS = [
  "maria", "ana", "francisca", "camila", "fernanda", "juliana",
  "luciana", "patricia", "patrícia", "female", "feminin", "mulher",
  "google português do brasil",
];
function pickVoice(kind: "narrador" | "alegre"): SpeechSynthesisVoice | null {
  try {
    const voices = window.speechSynthesis.getVoices();
    const pt = voices.filter((v) => /^pt([-_]|$)/i.test(v.lang));
    const pool = pt.length ? pt : voices;
    if (!pool.length) return null;
    const nameOf = (v: SpeechSynthesisVoice) => v.name.toLowerCase();
    if (kind === "alegre") {
      return pool.find((v) => FEMALE_VOICE_HINTS.some((h) => nameOf(v).includes(h)))
        ?? pool[0] ?? null;
    }
    return pool.find((v) => MALE_VOICE_HINTS.some((h) => nameOf(v).includes(h)))
      ?? pool.find((v) => !FEMALE_VOICE_HINTS.some((h) => nameOf(v).includes(h)))
      ?? pool[0]
      ?? null;
  } catch { return null; }
}

let speechGeneration = 0;
export function stopEventSpeech() {
  speechGeneration += 1;
  if (!eventSpeechSupported()) return;
  try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
}

export function splitPhrases(text: string): string[] {
  // Frase longa demais estourava a legenda do Evento (reteste
  // 31/12: legenda truncada). Além do ponto final, quebra nas
  // vírgulas/ponto e vírgula e, se ainda passar de ~95 letras,
  // nos espaços — legenda e voz andam em pedaços que cabem.
  const sentences = text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?…])\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const out: string[] = [];
  for (const sentence of sentences) {
    if (sentence.length <= 95) { out.push(sentence); continue; }
    const parts = sentence.split(/(?<=[,;:])\s+/).map((p) => p.trim()).filter(Boolean);
    let buf = "";
    for (const part of parts) {
      if (part.length > 95) {
        if (buf) { out.push(buf); buf = ""; }
        let rest = part;
        while (rest.length > 95) {
          const cut = rest.lastIndexOf(" ", 95);
          const at = cut > 40 ? cut : 95;
          out.push(rest.slice(0, at).trim());
          rest = rest.slice(at).trim();
        }
        if (rest) buf = rest;
      } else if (!buf) buf = part;
      else if ((buf + " " + part).length <= 95) buf += " " + part;
      else { out.push(buf); buf = part; }
    }
    if (buf) out.push(buf);
  }
  return out;
}

export type NarrationHooks = {
  onStart?: () => void;
  onPhrase?: (index: number, phrase: string, total: number) => void;
  onEnd?: () => void;
};

function speakPhrases(
  phrases: string[],
  kind: "narrador" | "alegre",
  gen: number,
  hooks?: NarrationHooks,
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    if (!phrases.length) { resolve(false); return; }
    const speechGen = speechGeneration;
    let i = 0;
    let started = false;
    let settled = false;
    let retried = false;
    let watchdog: ReturnType<typeof setTimeout> | null = null;
    const settle = (ok: boolean) => {
      if (settled) return;
      settled = true;
      if (watchdog) clearTimeout(watchdog);
      if (currentFinish === skipFinish) currentFinish = null;
      resolve(ok);
    };
    const skipFinish = () => settle(false);
    currentFinish = skipFinish;
    const next = () => {
      if (settled) return;
      if (gen !== generation || speechGen !== speechGeneration) { settle(false); return; }
      if (i >= phrases.length) { hooks?.onEnd?.(); settle(true); return; }
      const phrase = phrases[i] as string;
      const utter = new SpeechSynthesisUtterance(phrase);
      const voice = pickVoice(kind);
      utter.lang = voice?.lang || "pt-BR";
      if (voice) utter.voice = voice;
      // Narrador: voz grossa e pausada. Alegre: leve e animada.
      utter.rate = kind === "narrador" ? 0.92 : 1.0;
      utter.pitch = kind === "narrador" ? 0.72 : 1.3;
      utter.volume = narrationVolumeNow();
      utter.onstart = () => {
        if (!started) { started = true; hooks?.onStart?.(); }
        // Vigia da frase: passou do tempo dela + 4s sem terminar,
        // cancela e segue — nunca trava esperando o narrador.
        if (watchdog) clearTimeout(watchdog);
        watchdog = setTimeout(() => {
          if (settled) return;
          try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
          i += 1; next();
        }, expectedSpeechMs(phrase) + 4000);
      };
      utter.onend = () => { if (watchdog) clearTimeout(watchdog); i += 1; next(); };
      utter.onerror = (e) => {
        if (watchdog) clearTimeout(watchdog);
        // Voz bloqueada/sem voz logo na primeira frase: para e
        // avisa (quem chamou mostra a legenda correndo sozinha e
        // o botão 🔊 tenta de novo no toque).
        if (!started && e.error !== "interrupted" && e.error !== "canceled") {
          settle(false);
          return;
        }
        i += 1; next();
      };
      // Legenda já na hora de falar, sem esperar o onstart (que
      // em alguns aparelhos demora ou nem vem).
      hooks?.onPhrase?.(i, phrase, phrases.length);
      try {
        window.speechSynthesis.resume();
        window.speechSynthesis.speak(utter);
      } catch { settle(false); return; }
      // Vigia (reteste 31/12: boas-vindas não tocaram no clique):
      // se a voz não começar em 2,5s, cancela e tenta UMA vez de
      // novo; se ainda assim não sair, desiste avisando — nunca
      // fica "falando" em silêncio para sempre.
      if (watchdog) clearTimeout(watchdog);
      watchdog = setTimeout(() => {
        if (settled || started) return;
        try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
        if (!retried) { retried = true; next(); }
        else settle(false);
      }, 2500);
    };
    // Fala NA HORA, dentro do gesto do clique (reteste 31/12):
    // esperar a lista de vozes carregarem jogava a fala para fora
    // do toque e o navegador bloqueava em silêncio. Sem voz na
    // lista ainda, o aparelho usa a voz padrão pt-BR.
    next();
  });
}

export function speakNarration(
  text: string,
  kind: "narrador" | "alegre" = "narrador",
  hooks?: NarrationHooks,
): boolean {
  if (!eventSpeechSupported() || !text.trim()) return false;
  const phrases = splitPhrases(text);
  if (!phrases.length) return false;
  void enqueue((gen) => speakPhrases(phrases, kind, gen, hooks), expectedSpeechMs(text));
  return true;
}

// Carta de Evento lida pelo narrador (quem puxou, nome, efeito,
// cena e resultado), frase por frase com a legenda acompanhando.
export function speakEventCard(text: string, hooks?: NarrationHooks): boolean {
  return speakNarration(text, "narrador", hooks);
}

// Boas-vindas TODA vez que abre o jogo (Yuri): voz alegre
// "Seja bem-vindo a Mistério da Mansão!", depois o narrador de
// voz grossa explica o mecanismo do jogo e chama: "chame seus
// amigos e jogue esse RPG incrível, comece clicando em criar
// mesa". Uma fala só, na fila — a segunda voz só entra quando a
// primeira termina. Quem quiser silencia nas configurações.
export const WELCOME_LINES = [
  "Seja bem-vindo a Mistério da Mansão!",
  "Eu sou o narrador. Aqui, um de vocês é o Assassino, um é o Detetive, e todos escondem segredos.",
  "Vocês andam pela mansão, acham provas, usam cartas de Ação e de Resposta, são interrogados pelo Detetive e, no final, votam em quem vai preso.",
  "Chame seus amigos e jogue esse RPG incrível. Comece clicando em criar mesa.",
];
const WELCOME_CLIPS: SceneClipKey[] = [
  "boasVindasAlegre", "boasVindasNarrador1", "boasVindasNarrador2", "boasVindasNarrador3",
];
export function speakWelcome(hooks?: NarrationHooks): boolean {
  // Boas-vindas GRAVADAS dentro do jogo (reteste 31/12: a voz do
  // aparelho não tocava/não era capturada no teste): voz alegre e
  // narrador em arquivos próprios, frase escrita acompanhando.
  // Se o aparelho bloquear o arquivo, cai para a voz dele; se nem
  // isso, quem chamou mostra as frases escritas.
  const hasClips = WELCOME_CLIPS.every((k) => !!audioClips[k]);
  if (!hasClips && !eventSpeechSupported()) return false;
  void enqueue(async (gen) => {
    if (hasClips) {
      let started = false;
      for (let i = 0; i < WELCOME_CLIPS.length; i++) {
        if (gen !== generation) return false;
        hooks?.onPhrase?.(i, WELCOME_LINES[i] as string, WELCOME_LINES.length);
        const ok = await playAudioSrc(audioClips[WELCOME_CLIPS[i] as SceneClipKey], gen, {
          onStart: () => { if (!started) { started = true; hooks?.onStart?.(); } },
        });
        if (!ok && !started) break; // bloqueou logo de cara: tenta a voz
        if (!ok) { hooks?.onEnd?.(); return false; }
      }
      if (started) { hooks?.onEnd?.(); return true; }
    }
    if (!eventSpeechSupported()) { hooks?.onEnd?.(); return false; }
    const okAlegre = await speakPhrases(
      [WELCOME_LINES[0] as string], "alegre", gen,
      {
        onStart: hooks?.onStart,
        onPhrase: (i, phrase) => hooks?.onPhrase?.(i, phrase, WELCOME_LINES.length),
      },
    );
    if (gen !== generation) return false;
    const okNarrador = await speakPhrases(
      WELCOME_LINES.slice(1),
      "narrador", gen,
      {
        onPhrase: (i, phrase) => hooks?.onPhrase?.(i + 1, phrase, WELCOME_LINES.length),
      },
    );
    hooks?.onEnd?.();
    return okAlegre && okNarrador;
  }, expectedSpeechMs(WELCOME_LINES.join(" ")));
  return true;
}

// Apertou INTERVIR (Yuri): o Detetive anuncia "Alguém está
// intervindo!" e o jogo para. A frase do personagem é uma das
// CINCO frases universais, sorteada conforme a carta usada e a
// história (motor do jogo) — falada com a VOZ da personalidade
// dele, tipo casamento: "Eu protesto!" no meio do jogo.
export const INTERVENTION_PHRASES = [
  "Eu protesto! Olhem bem para essa pessoa: essa história não fecha.",
  "Eu protesto! Não vou deixar o meu nome cair nesta mesa.",
  "Eu protesto! Chega de conversa: agora a cena muda.",
  "Eu protesto! Antes que a cena feche, eu mudo o rumo dela.",
  "Eu protesto! Tem prova nesta história que ninguém está vendo.",
];
export const PERSONALITY_VOICES: Record<string, { pitch: number; rate: number; female: boolean }> = {
  "A Viúva Elegante": { pitch: 1.05, rate: 0.9, female: true },
  "O Mordomo Fiel": { pitch: 0.85, rate: 0.92, female: false },
  "A Jornalista Curiosa": { pitch: 1.25, rate: 1.05, female: true },
  "O Médico da Família": { pitch: 0.8, rate: 0.9, female: false },
  "O Herdeiro Arrogante": { pitch: 0.95, rate: 1.0, female: false },
  "A Governanta Silenciosa": { pitch: 0.95, rate: 0.85, female: true },
  "O Padre Visitante": { pitch: 0.75, rate: 0.88, female: false },
  "A Atriz Famosa": { pitch: 1.35, rate: 1.02, female: true },
  "A Herdeira Rebelde": { pitch: 1.2, rate: 1.05, female: true },
  "O Sobrinho Ambicioso": { pitch: 1.0, rate: 1.02, female: false },
  "O Detetive": { pitch: 0.7, rate: 0.9, female: false },
  "A Detetive": { pitch: 0.85, rate: 0.9, female: true },
};

// Apertou o botão: só o anúncio do Detetive (a frase vem depois,
// conforme a carta que ele colocar).
export function speakIntervention(
  _personality?: string | null | undefined,
  hooks?: NarrationHooks,
): boolean {
  // Anúncio gravado dentro do jogo (mesma razão das boas-vindas);
  // voz do aparelho só de reserva se o arquivo for bloqueado.
  const clip = audioClips.alguemIntervindo;
  if (!clip && !eventSpeechSupported()) return false;
  void enqueue(async (gen) => {
    if (clip) {
      const ok = await playAudioSrc(clip, gen, { onStart: hooks?.onStart });
      if (ok || gen !== generation) { hooks?.onEnd?.(); return ok; }
    }
    if (!eventSpeechSupported()) { hooks?.onEnd?.(); return false; }
    const ok = await speakPhrases(["Alguém está intervindo!"], "narrador", gen,
      { onStart: hooks?.onStart });
    hooks?.onEnd?.();
    return ok;
  }, expectedSpeechMs("Alguém está intervindo!"));
  return true;
}

// Colocou a carta: o personagem fala a frase universal daquela
// carta/história com a voz da personalidade dele. Vale também
// para o "Prefiro ficar em silêncio." de quem foi silenciado.
const CHARACTER_PHRASE_KEYS: Record<string, string> = {
  [INTERVENTION_PHRASES[0] as string]: "intervencao-0",
  [INTERVENTION_PHRASES[1] as string]: "intervencao-1",
  [INTERVENTION_PHRASES[2] as string]: "intervencao-2",
  [INTERVENTION_PHRASES[3] as string]: "intervencao-3",
  [INTERVENTION_PHRASES[4] as string]: "intervencao-4",
  "Prefiro ficar em silêncio.": "silencio",
  "Mais uma noite tranquila nesta mansão. Ninguém viu nada.": "final-escapou",
  "Não era para terminar assim. Eu quase consegui.": "final-preso",
  "Prenderam a pessoa errada. Eu vou embora sem olhar para trás.": "final-inocente-preso",
};
export function characterVoiceKind(personality: string | null | undefined): "homem" | "mulher" {
  const spec = personality ? PERSONALITY_VOICES[personality] : null;
  if (spec) return spec.female ? "mulher" : "homem";
  return String(personality ?? "").startsWith("A ") ? "mulher" : "homem";
}
export function speakCharacterPhrase(
  personality: string | null | undefined,
  phrase: string,
  hooks?: NarrationHooks,
): boolean {
  // Voz do personagem gravada (homem/mulher) para as frases
  // fixas. Frase livre/digitada não volta para voz robótica:
  // fica como legenda escrita na tela.
  const key = CHARACTER_PHRASE_KEYS[phrase.trim()];
  if (!key) return false;
  return playRecordedSequence(
    [{ key: `${characterVoiceKind(personality)}-${key}`, text: phrase }], hooks);
}
export function speakFinalCharacter(
  personality: string | null | undefined,
  kind: "escapou" | "preso" | "inocente-preso",
  hooks?: NarrationHooks,
): boolean {
  const text = kind === "escapou"
    ? "Mais uma noite tranquila nesta mansão. Ninguém viu nada."
    : kind === "preso"
      ? "Não era para terminar assim. Eu quase consegui."
      : "Prenderam a pessoa errada. Eu vou embora sem olhar para trás.";
  return playRecordedSequence(
    [{ key: `${characterVoiceKind(personality)}-final-${kind}`, text }], hooks);
}
export function speakDetectiveFinalStory(hooks?: NarrationHooks): boolean {
  return playRecordedSequence([
    { key: "detetive-historia-final", text: "Agora eu conto como tudo aconteceu." },
  ], hooks);
}
