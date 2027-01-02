import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./onlineApi";
import { mansaoImg, mapaImg, detetiveImg } from "./assets";
import { MansionBoardArt, MAP_ASPECT, roomDefsOrDefault } from "./boardArt";
import {
  LayoutEditor, loadLayout, saveLayout, normalizeLayout,
  layoutStyle, layoutClasses, DEFAULT_LAYOUT,
} from "./layoutEditor";
import {
  playSceneClip, SCENE_CLIP_LABELS, speakWelcome, WELCOME_LINES, speakIntervention, splitPhrases,
  subscribeNarration, subscribePresentation, skipNarration, playDiceSound, unlockDiceAudio,
  speakDetectiveAnnounce, speakDetectiveProofQuestion,
  enqueuePresentation, isPresentationBusy, isPresentationPaused, getPresentationState,
  pausePresentation, resumePresentation, skipPresentationTask,
  clearPresentationQueue, setNarrationMuted,
  speakDiceResultInline, speakMatchPresentationInline, speakProofFoundInline, speakDiscussionInline,
  speakEventRecordedInline,
  speakFinalCharacterInline, speakDetectiveFinalStoryInline,
  playSceneClipInline,
  type SceneClipKey
} from "./sceneAudio";
import { proofArt, finalArt } from "./assets";
import { noirMusic, duckMusicForSpeech, resetSpeechDuck } from "./noirMusic";
import { AnimatedTitle, SceneOverlay, CharacterCorner, CharacterFace, DetectivePhrases, ChatTabs, ConfrontoActors, VotingScene } from "./scenes";

// Limites dos campos da tela.
const FIELDS = {
  createRoom: { name: { maxLength: 24, required: true } },
  joinRoom: { code: { maxLength: 8, required: true } },
  act: { text: { maxLength: 400 }, reason: { maxLength: 280 } },
};

/* eslint-disable @typescript-eslint/no-explicit-any */
type S = any;

const PHASE_LABEL: Record<string, string> = {
  lobby: "Mesa aberta", direcao: "Quem começa escolhe o sentido", evento: "Carta de Evento",
  turnos: "Investigação — vez de agir", discussao: "Discussão da mesa",
  interrogacao: "Interrogação com o Detetive", descarte: "Renovar a mão",
  votacaoEvento: "Evento da votação final", votacao: "Votação final", fim: "Caso encerrado",
};
const ROLE_LABEL: Record<string, string> = {
  detetive: "🕵️ Detetive (mestre da mesa)", assassino: "🔪 Assassino", inocente: "🕯️ Inocente",
};

// A physical board piece: chess-pawn figurine standing on a square
// base, in the player's colour, with a soft shadow on the board.
function PawnFigure({ color, letter, className, style }: S) {
  return (
    <svg viewBox="0 0 40 48" aria-hidden className={`pawn-figure ${className ?? ""}`} style={style}
      filter="drop-shadow(0 2px 2px rgba(0,0,0,.55))">
      <ellipse cx="20" cy="44.5" rx="13" ry="3.2" fill="rgba(0,0,0,.45)" />
      <polygon points="7,38 33,38 29,33.5 11,33.5" fill={color} stroke="#efe3c8" strokeWidth="1.1" />
      <polygon points="7,38 33,38 29,33.5 11,33.5" fill="rgba(255,255,255,.28)" />
      <rect x="7" y="38" width="26" height="6" rx="1.4" fill={color} stroke="#efe3c8" strokeWidth="1.1" />
      <rect x="7" y="41.5" width="26" height="2.5" fill="rgba(0,0,0,.28)" />
      <path d="M15.5,33.5 L24.5,33.5 L22.6,24 L17.4,24 Z" fill={color} stroke="#efe3c8" strokeWidth="1.1" />
      <path d="M20,33.5 L24.5,33.5 L22.6,24 L20,24 Z" fill="rgba(0,0,0,.22)" />
      <rect x="13.2" y="20.6" width="13.6" height="4.2" rx="2.1" fill={color} stroke="#efe3c8" strokeWidth="1.1" />
      <circle cx="20" cy="13.5" r="7.6" fill={color} stroke="#efe3c8" strokeWidth="1.2" />
      <circle cx="17" cy="10.6" r="2.3" fill="rgba(255,255,255,.6)" />
      {letter && (
        <text x="20" y="43.1" textAnchor="middle" fontSize="5.6" fontWeight="900" fill="#fff"
          style={{ paintOrder: "stroke", stroke: "rgba(0,0,0,.55)", strokeWidth: 1.6 }}>{letter}</text>
      )}
    </svg>
  );
}
// Gênero na tela (teste 31/12: "Camila foi atingido"): nome de
// robô manda; gente segue a personalidade ("A Herdeira" = ela).
const FEMALE_BOT_NAMES = new Set(["Helena", "Camila", "Marina", "Lívia"]);
const isFemale = (name?: string | null, personality?: string | null) =>
  FEMALE_BOT_NAMES.has(String(name ?? ""))
  || String(personality ?? "").startsWith("A ");
const adj = (name: string | null | undefined, personality: string | null | undefined, masc: string, fem: string) =>
  (isFemale(name, personality) ? fem : masc);
const personalityLabel = (p: S) =>
  p?.personality ? `${p.personalityInfo?.icon ? `${p.personalityInfo.icon} ` : ""}${p.personality}` : "";
// Empate ganha (Yuri): regra única da tela — só atinge se o
// Detetive tirar MAIOR que o interrogado. 5x5 escapa.
const interrogationHit = (targetRoll: number, detectiveRoll: number) =>
  detectiveRoll > targetRoll;
const proofOriginLabel = (p: S) => {
  if (!p) return "";
  if (p.fake || p.def === "pista_falsa") return p.forgedByName ? `Pista Falsa plantada por ${p.forgedByName}` : "Pista Falsa";
  if (p.acquiredFromName) return `veio de ${p.acquiredFromName} — pode incriminar só essa pessoa`;
  if (p.originType === "evento") return "veio de Evento — só entregar";
  if (p.originType === "jogador") return "veio de outro jogador";
  return "achada no cômodo — só entregar";
};
const speechHooks = {
  onStart: () => duckMusicForSpeech(true),
  onEnd: () => duckMusicForSpeech(false),
};

// On (re)joining a room mid-match, only an Event still awaiting its
// confirmation pops up. An old Event from an earlier round must not
// reopen over the current phase (it trapped the phone behind a stale
// card while the game had already moved on to the interrogation).
const initialSeenEventSeq = (st: S) => {
  const pending = (st.phase === "evento" && st.eventDrawn) || (st.phase === "votacaoEvento" && st.voteEvent);
  return pending ? 0 : (st.lastEvent?.seq ?? 0);
};

// Cenas em ordem (Yuri: robô contra robô organizado, um passo de
// cada vez): dado, título de rodada e carta de Evento aparecem na
// ordem em que aconteceram — dados de quem começa, "RODADA 1 —
// Rafael puxa a carta de Evento", e só então a carta que ele puxou.
// Nada pula na frente do que ainda não foi visto.
function nextOverlay(st: S, seenEventSeq: number, seenDiceSeq: number, seenSceneSeq: number): "event" | "dice" | "scene" | null {
  if (st.phase === "lobby") return null;
  const queue: { kind: "event" | "dice" | "scene"; seq: number }[] = [];
  if (st.lastEvent && st.lastEvent.seq > seenEventSeq) queue.push({ kind: "event", seq: st.lastEvent.seq });
  // Dado rolado resolvendo o Evento mora dentro da carta dele.
  const eventDice = st.lastEvent && st.lastEvent.seq > seenEventSeq
    && st.lastDice && st.lastEvent.diceSeq === st.lastDice.seq;
  if (st.lastDice && st.lastDice.seq > seenDiceSeq && !eventDice) queue.push({ kind: "dice", seq: st.lastDice.seq });
  if (st.lastScene && st.lastScene.seq > seenSceneSeq) queue.push({ kind: "scene", seq: st.lastScene.seq });
  queue.sort((a, b) => a.seq - b.seq);
  return queue[0]?.kind ?? null;
}


// Link direto da sala: o endereço deste jogo online com o código da
// mesa em ?sala=. Quem abrir cai direto na entrada desta mesa — é só
// escrever o nome. Um link só: quem cria e quem entra pelo link caem
// na mesma sala, pela internet.
const PUBLIC_GAME_URL = "https://pepjey.github.io/misterio-na-mansao/";
const roomLink = (code: string) => `${PUBLIC_GAME_URL}?sala=${encodeURIComponent(code)}`;
// Link da TV como mesa: abrir na TV cai direto na tela pública da
// mesa (mapa, peões, Evento, conversa) — sem cartas nem identidades.
const tvLink = (code: string) => `${PUBLIC_GAME_URL}?tv=${encodeURIComponent(code)}`;
const inviteTextFor = (code: string) =>
  `Vem jogar Mistério na Mansão comigo! 🕵️ Entra pelo link da sala: ${roomLink(code)} ` +
  `— é só escrever seu nome e entrar (código da mesa: ${code}). Sem cadastro. ` +
  `Um de nós é o Assassino secreto... e o Detetive prende quem tiver menos credibilidade!`;
function invitedRoomCode(): string {
  try {
    const sala = new URLSearchParams(window.location.search).get("sala") ?? "";
    return sala.trim().toUpperCase().slice(0, 8);
  } catch { return ""; }
}
function invitedTvCode(): string {
  try {
    const tv = new URLSearchParams(window.location.search).get("tv") ?? "";
    return tv.trim().toUpperCase().slice(0, 8);
  } catch { return ""; }
}
async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; }
  catch { return false; }
}
const isRoomNotFound = (msg?: string | null) =>
  !!msg && /não encontrada|nao encontrada|não achei essa mesa/i.test(msg);

// SÓ VERSÃO PC (Yuri, 27/12: "excluir essa versão do Android e
// deixa só a de pc" + abrir no telefone SEM colocar modo PC nas
// configurações do Chrome — versão PC direto no modo normal).
// A versão Android/telefone foi apagada do código: resta o palco
// fixo 1280x720 do PC escalando como uma peça só em qualquer
// tela, no modo normal do telefone.
// O jogo inteiro é desenhado uma vez em 1280x720; a casca só
// escala esse palco para caber na tela e gira 90° quando o
// telefone está em pé. Nenhuma regra de layout muda por tamanho
// de tela: PC, telefone virado e telefone em pé veem o mesmo
// desenho, só maior ou menor.
const STAGE_W = 1280;
const STAGE_H = 720;
// A casca mede somente a CAIXA REAL onde o palco mora
// (.stage-viewport, fixed inset-0) com ResizeObserver. Girar ou
// não vem da proporção dessa caixa (altura maior que largura),
// nunca de screen.orientation/visualViewport nem de modo do
// navegador: no telefone em modo NORMAL do Chrome (sem modo
// computador) a caixa é a tela real do aparelho; em pé ela é
// mais alta que larga, então o desenho do PC gira e escala para
// caber; deitado ou no computador/TV não gira. A conta é uma só
// para tela maior ou menor: contain de 1280x720, sem regra por
// largura, sem distorcer e sem versão separada de telefone.
function useStage(boxRef: { current: HTMLDivElement | null }) {
  const [vp, setVp] = useState(() => {
    const w = typeof window !== "undefined" ? window.innerWidth : STAGE_W;
    const h = typeof window !== "undefined" ? window.innerHeight : STAGE_H;
    return { w, h, portrait: h > w };
  });
  useEffect(() => {
    const update = () => {
      const box = boxRef.current;
      const w = Math.max(1, Math.round(box?.clientWidth || window.innerWidth));
      const h = Math.max(1, Math.round(box?.clientHeight || window.innerHeight));
      const portrait = h > w;
      setVp((v) => (v.w === w && v.h === h && v.portrait === portrait
        ? v : { w, h, portrait }));
    };
    update();
    const ro = typeof ResizeObserver !== "undefined" && boxRef.current
      ? new ResizeObserver(update) : null;
    if (ro && boxRef.current) ro.observe(boxRef.current);
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
    };
  }, [boxRef]);
  const { w, h, portrait } = vp;
  const scale = portrait
    ? Math.min(h / STAGE_W, w / STAGE_H)
    : Math.min(w / STAGE_W, h / STAGE_H);
  return { w, h, portrait, scale: scale > 0 ? scale : 1 };
}

// "Sala não encontrada" never ends in a dry error: explain in plain
// Portuguese what probably happened (room created in the other copy,
// wrong code, old room) and give an exit on the spot — create a new
// table right here, open the public link (inside Muse), or go back.
function RoomNotFound({ code, name, setName, onCreate, onBack, creating, onRetry }: S) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75" role="dialog" aria-modal="true" aria-label="Sala não encontrada">
      <div data-lb="paineis:naoencontrada" className="max-h-[676.8px] w-full overflow-y-auto max-w-md rounded-3xl border-2 border-[var(--accent)] bg-[var(--surface)] p-5 pb-5 text-[var(--text)]">
        <h2 className="font-display text-3xl font-black">🕯️ Sala não encontrada</h2>
        <p className="mt-3 text-[18px] leading-snug">
          Não achei a mesa{" "}
          <strong className="font-display tracking-[.2em] text-[var(--accent)]">{code}</strong>{" "}
          aqui. Isso acontece quando:
        </p>
        <ul className="mt-2 list-disc space-y-1.5 pl-6 text-[17px] leading-snug">
          <li>quem criou a mesa <strong>fechou o jogo</strong> — a sala fica online no aparelho de quem criou, enquanto ele estiver com o jogo aberto;</li>
          <li>o <strong>código foi digitado errado</strong>;</li>
          <li>ou a mesa é antiga e não existe mais.</li>
        </ul>
        <p className="mt-3 text-[18px] leading-snug">
          Sem problema: <strong>crie uma mesa nova aqui</strong> e mande o link novo para as pessoas —
          ou volte e confira o código.
        </p>
        <label className="mt-4 block">
          <span className="font-display text-sm font-bold tracking-wider text-[var(--accent)]">SEU NOME NA MESA</span>
          <input aria-label="Seu nome na mesa" value={name} onChange={(e) => setName(e.target.value)} {...FIELDS.createRoom.name}
            placeholder="Ex.: Yuri" className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 py-3 text-lg" />
        </label>
        {!name.trim() && (
          <p role="alert" className="mt-2 rounded-lg bg-[#3a1512] px-3 py-2 text-[#f0b8b0]">
            Escreva seu nome para criar a mesa.
          </p>
        )}
        <div className="mt-4 space-y-2">
          <button type="button" onClick={onCreate} disabled={creating}
            className="w-full rounded-2xl bg-[var(--accent)] px-4 py-5 font-display text-2xl font-black text-[var(--on-accent)] disabled:opacity-50">
            {creating ? "🏰 Criando a mesa…" : "🏰 Criar uma mesa nova aqui"}
          </button>
          {onRetry && (
            <button type="button" onClick={onRetry}
              className="w-full rounded-xl border-2 border-[var(--emerald)] bg-[#12291d] px-4 py-3.5 font-display text-lg font-black text-[#7fc8a4]">
              🔁 Tentar entrar de novo
            </button>
          )}
          <button type="button" onClick={onBack}
            className="w-full rounded-xl border-2 border-[var(--accent)] bg-[#241a08] px-4 py-3.5 font-display text-lg font-black text-[var(--accent)]">
            ← Voltar
          </button>
        </div>
      </div>
    </div>
  );
}

// "← Voltar" + "Sair" em TODAS as abas e painéis (pedido do Yuri):
// Voltar retorna à tela anterior sem perder a partida; Sair sai da mesa
// (com confirmação) e dá para voltar depois com o código + mesmo nome,
// retomando personagem, cartas e credibilidade.
function BackExitRow({ onBack, onExit, backLabel = "← Voltar" }: S) {
  return (
    <div className="flex gap-2">
      <button type="button" onClick={onBack}
        className="flex-1 rounded-xl border-2 border-[var(--accent)] bg-[#241a08] px-4 py-3 font-display text-lg font-black text-[var(--accent)]">
        {backLabel}
      </button>
      {onExit && (
        <button type="button" onClick={onExit} aria-label="Sair da mesa"
          className="flex-1 rounded-xl border-2 border-[var(--blood)] bg-[#2c1714] px-4 py-3 font-display text-lg font-black text-[#f0b8b0]">
          Sair
        </button>
      )}
    </div>
  );
}
function ExitConfirm({ code, onCancel, onConfirm }: S) {
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 px-3 pt-3 pb-3"
      role="dialog" aria-modal="true" aria-label="Sair da sala?" onClick={onCancel}>
      <div data-lb="paineis:sair" className="w-full max-w-md rounded-3xl border-2 border-[var(--blood)] bg-[var(--surface)] p-5 text-[var(--text)]"
        onClick={(e) => e.stopPropagation()}>
        <h2 className="font-display text-2xl font-black">Quer sair da sala?</h2>
        <p className="mt-2 text-[18px] leading-snug">
          Voltar para a tela inicial sai da sala{" "}
          <strong className="font-display tracking-[.2em] text-[var(--accent)]">{code}</strong>.
          Você pode voltar para a mesa neste aparelho, com o botão{" "}
          <strong>“↩️ Voltar para a mesa”</strong> da tela inicial —
          seu personagem, suas cartas e sua credibilidade ficam guardados do jeito que estão,
          e a partida continua para os outros.
        </p>
        <div className="mt-4 space-y-2">
          <button type="button" onClick={onCancel}
            className="w-full rounded-xl bg-[var(--accent)] px-4 py-3.5 font-display text-lg font-black text-[var(--on-accent)]">
            Não, continuar jogando
          </button>
          <button type="button" onClick={onConfirm}
            className="w-full rounded-xl border-2 border-[var(--blood)] bg-[#2c1714] px-4 py-3.5 font-display text-lg font-black text-[#f0b8b0]">
            Sim, sair da sala
          </button>
        </div>
      </div>
    </div>
  );
}

// "Transmitir tabuleiro na TV" — always visible, never buried in a menu:
// home screen, lobby and during the match. The panel shows the room
// code huge plus the short steps. There is no public link/QR for the
// table screen (the game lives inside Muse), and no cast button is
// promised that the device may not support — code + steps is the path.
function TransmitPanel({ code, onClose, onOpenTv, onExit }: S) {
  const [tvCopied, setTvCopied] = useState(false);
  const [tvCopyError, setTvCopyError] = useState("");
  const copyTvLink = async () => {
    setTvCopyError("");
    if (code && await copyText(tvLink(code))) { setTvCopied(true); return; }
    const el = document.getElementById("tv-link") as HTMLInputElement | null;
    if (el) { el.focus(); el.select(); }
    setTvCopyError("Não consegui copiar sozinho — o link da TV ficou selecionado: segure o dedo nele e toque em Copiar.");
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-40 flex items-end bg-black/70" role="dialog" aria-label="Transmitir tabuleiro na TV" onClick={onClose}>
      <div data-lb="paineis:transmitir" className="max-h-[662.4px] w-full overflow-y-auto rounded-t-3xl border-t-2 border-[var(--accent)] bg-[var(--surface)] p-4 pb-4 text-[var(--text)]"
        onClick={(e) => e.stopPropagation()}>
        <div className="mb-2 flex items-center gap-2">
          <h2 className="font-display text-xl font-black">📺 Transmitir tabuleiro na TV</h2>
          <span className="flex-1" />
          <button type="button" aria-label="Fechar painel de transmissão" onClick={onClose}
            className="h-10 w-10 rounded-full border border-[var(--border)] text-xl">×</button>
        </div>

        {code ? (
          <div className="rounded-2xl border border-[var(--accent)] bg-[var(--bg)] px-4 py-3 text-center">
            <p className="font-display text-sm font-bold tracking-[.25em] text-[var(--dim)]">CÓDIGO DA MESA</p>
            <p className="font-display text-6xl font-black tracking-[.25em] text-[var(--accent)]" aria-label={`Código da mesa ${code}`}>{code}</p>
            <p className="text-base italic text-[var(--dim)]">É esse código que você digita na TV — ou abra o link da TV direto nela.</p>
          </div>
        ) : (
          <p className="rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-4 py-3 text-[17px] leading-snug">
            Primeiro <strong>crie uma mesa</strong> (ou entre numa) para receber o <strong>código da sala</strong>.
            Com o código na mão, é só seguir os passos abaixo na TV.
          </p>
        )}

        {code && (<>
          <label className="mt-3 block">
            <span className="font-display text-sm font-bold tracking-wider text-[var(--accent)]">📺 LINK DA TV COMO MESA</span>
            <input id="tv-link" aria-label="Link da TV como mesa" readOnly value={tvLink(code)}
              onFocus={(e) => e.target.select()}
              className="mt-1 w-full rounded-xl border border-[var(--accent)] bg-[var(--bg)] px-3 py-2.5 text-[15px] leading-snug text-[var(--accent)]" />
          </label>
          {tvCopied && <p role="status" className="mt-2 rounded-lg border border-[var(--emerald)] bg-[#12291d] px-3 py-2 text-[16px]">✅ Link da TV copiado! Abra ele no navegador da TV e a mesa aparece.</p>}
          {tvCopyError && <p role="alert" className="mt-2 rounded-lg bg-[#3a1512] px-3 py-2 text-[16px] text-[#f0b8b0]">{tvCopyError}</p>}
          <button type="button" onClick={copyTvLink}
            className="mt-2 w-full rounded-xl bg-[var(--accent)] px-4 py-3.5 font-display text-lg font-black text-[var(--on-accent)]">
            📺 Copiar link da TV
          </button>
        </>)}
        <ol className="mt-4 list-decimal space-y-2 pl-6 text-[18px] leading-snug">
          <li>Na <strong>TV</strong>, abra o <strong>link da TV</strong> acima no navegador — a mesa já aparece, sem digitar nada.</li>
          <li>Sem o link: abra o jogo na TV, escolha <strong>“📺 Tela da mesa na TV”</strong> e digite o <strong>código da mesa</strong>{code ? <> — <strong className="font-display tracking-[.2em] text-[var(--accent)]">{code}</strong></> : ""}.</li>
        </ol>
        <p className="mt-3 text-[17px] leading-snug">
          Pronto: a TV vira o tabuleiro da mesa — mapa com os peões, Evento, dados, credibilidade e conversa,
          atualizando sozinha enquanto vocês jogam pelo celular.
        </p>

        <div className="mt-4 space-y-2">
          <p className="rounded-xl border border-[var(--emerald)] bg-[#12291d] px-3 py-2.5 text-[17px] leading-snug">
            ✅ <strong>Tela da mesa na TV:</strong> só aparece o que é público. <strong>As cartas e a identidade de cada um ficam só no celular.</strong>
          </p>
          <p className="rounded-xl border border-[var(--blood)] bg-[#2c1714] px-3 py-2.5 text-[17px] leading-snug">
            ⚠️ <strong>Espelhar a tela do seu celular</strong> (Smart View / Transmitir) mostra <strong>tudo</strong> que está na sua tela —
            inclusive <strong>suas cartas e sua identidade secreta</strong> — para todo mundo ver. Para jogar, prefira a Tela da mesa com o código.
          </p>
        </div>

        <div className="sticky bottom-0 -mx-4 mt-4 bg-[var(--surface)] px-4 pb-1 pt-2">
          {code && onOpenTv && (
            <button type="button" onClick={onOpenTv}
              className="mb-2 w-full rounded-xl bg-[var(--accent)] px-4 py-3.5 font-display text-lg font-bold text-[var(--on-accent)]">
              📺 Abrir a tela da mesa neste aparelho
            </button>
          )}
          <BackExitRow onBack={onClose} onExit={onExit} backLabel="← Voltar ao jogo" />
        </div>
      </div>
    </div>
  );
}

// "Convidar pessoas para jogar" — organized invite panel: direct room
// link (code embedded) to copy or send on WhatsApp, room code huge,
// how many are at the table and how many are missing for the minimum
// of 4. Whoever opens the link lands on this table's entry and only
// types a name — no signup.
function InvitePanel({ code, playerCount, onClose, onExit }: S) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const missing = Math.max(0, 4 - (playerCount ?? 0));
  const inviteText = inviteTextFor(code);
  const link = roomLink(code);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const [linkCopied, setLinkCopied] = useState(false);
  const [tvLinkCopied, setTvLinkCopied] = useState(false);
  const copyTvLink = async () => {
    setCopyError("");
    if (await copyText(tvLink(code))) { setTvLinkCopied(true); return; }
    const el = document.getElementById("invite-tv-link") as HTMLTextAreaElement | null;
    if (el) { el.focus(); el.select(); }
    setCopyError("Não consegui copiar sozinho — o link da TV ficou selecionado: segure o dedo nele e toque em Copiar.");
  };
  const copyLink = async () => {
    setCopyError("");
    if (await copyText(link)) { setLinkCopied(true); return; }
    const el = document.getElementById("room-link") as HTMLTextAreaElement | null;
    if (el) { el.focus(); el.select(); }
    setCopyError("Não consegui copiar sozinho — o link ficou selecionado: segure o dedo nele e toque em Copiar.");
  };
  const copyInvite = async () => {
    setCopyError("");
    if (await copyText(inviteText)) {
      setCopied(true);
    } else {
      // Clipboard blocked (older webview): select the text so a long
      // press can copy it by hand.
      const el = document.getElementById("invite-text") as HTMLTextAreaElement | null;
      if (el) { el.focus(); el.select(); }
      setCopyError("Não consegui copiar sozinho — o texto ficou selecionado: segure o dedo nele e toque em Copiar.");
    }
  };
  const shareInvite = async () => {
    try {
      await navigator.share({ title: "Mistério na Mansão", text: inviteText });
    } catch { /* user closed the share sheet — nothing to do */ }
  };
  return (
    <div className="invite-dialog fixed inset-0 z-40 flex items-end bg-black/70" role="dialog" aria-label="Convidar pessoas para jogar" onClick={onClose}>
      <div data-lb="paineis:convite" className="invite-panel max-h-[662.4px] w-full overflow-y-auto rounded-t-3xl border-t-2 border-[var(--accent)] bg-[var(--surface)] p-4 pb-4 text-[var(--text)]"
        onClick={(e) => e.stopPropagation()}>
        <div className="mb-2 flex items-center gap-2">
          <h2 className="font-display text-xl font-black">✉️ Convidar pessoas para jogar</h2>
          <span className="flex-1" />
          <button type="button" aria-label="Fechar painel de convite" onClick={onClose}
            className="h-10 w-10 rounded-full border border-[var(--border)] text-xl">×</button>
        </div>

        {!code ? (
          <>
            <p className="rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-4 py-3 text-[17px] leading-snug">
              Primeiro <strong>crie uma mesa</strong> para receber o <strong>código da sala</strong> —
              ou digite o código de uma mesa já aberta aqui na tela inicial.
              Com o código, este painel monta o convite pronto para mandar aos amigos.
              A partida precisa de <strong>pelo menos 4 jogadores</strong> para começar.
            </p>
            <div className="mt-3"><BackExitRow onBack={onClose} onExit={onExit} backLabel="← Voltar" /></div>
          </>
        ) : (<>
        <div className="invite-grid">
        <div className="invite-col">
        <div className="rounded-2xl border border-[var(--accent)] bg-[var(--bg)] px-4 py-3 text-center">
          <p className="font-display text-sm font-bold tracking-[.25em] text-[var(--dim)]">CÓDIGO DA MESA</p>
          <p className="invite-code font-display text-6xl font-black tracking-[.25em] text-[var(--accent)]" aria-label={`Código da mesa ${code}`}>{code}</p>
          <p className="text-[17px] leading-snug" role="status">
            <strong>{playerCount} na mesa</strong>
            {missing > 0
              ? <> — <strong className="text-[#f0b8b0]">faltam {missing} para começar</strong> (mínimo 4 jogadores)</>
              : <> — <strong className="text-[#7fc8a4]">já dá para começar a partida!</strong></>}
          </p>
        </div>

        <p className="mt-4 text-[17px] leading-snug">
          Mande o <strong>link da sala</strong> para as pessoas: quem abrir cai direto nesta mesa,
          só escreve o nome e entra — sem cadastro.
        </p>
        <p className="mt-2 rounded-xl border border-[var(--accent)] bg-[#241a08] px-3 py-2.5 text-[16px] leading-snug">
          📱 <strong>Mantenha o jogo aberto neste aparelho</strong> enquanto jogam: a mesa fica online por aqui.
          Se fechar, é só abrir de novo que a mesma mesa volta, com o mesmo código.
        </p>
        <label className="mt-2 block">
          <span className="font-display text-sm font-bold tracking-wider text-[var(--accent)]">LINK DA SALA</span>
          <textarea id="room-link" aria-label="Link da sala" readOnly value={link} rows={2}
            onFocus={(e) => e.target.select()}
            className="invite-link-field mt-1 w-full rounded-xl border border-[var(--accent)] bg-[var(--bg)] px-3 py-2.5 text-[15px] leading-snug text-[var(--accent)]" />
        </label>
        {linkCopied && <p role="status" className="mt-2 rounded-lg border border-[var(--emerald)] bg-[#12291d] px-3 py-2 text-[16px]">✅ Link da sala copiado! Agora é só colar onde quiser mandar.</p>}
        <label className="mt-3 block">
          <span className="font-display text-sm font-bold tracking-wider text-[var(--accent)]">📺 LINK DA TV COMO MESA</span>
          <textarea id="invite-tv-link" aria-label="Link da TV como mesa" readOnly value={tvLink(code)} rows={2}
            onFocus={(e) => e.target.select()}
            className="invite-link-field mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-[15px] leading-snug text-[var(--accent)]" />
        </label>
        <p className="mt-1 text-[15px] italic text-[var(--dim)]">Abrir esse link na TV mostra só a mesa pública — mapa, peões, Evento e conversa. Cartas e identidades ficam no celular.</p>
        {tvLinkCopied && <p role="status" className="mt-2 rounded-lg border border-[var(--emerald)] bg-[#12291d] px-3 py-2 text-[16px]">✅ Link da TV copiado! Abra ele no navegador da TV.</p>}
        </div>
        <div className="invite-col">
        <label className="mt-2 block">
          <span className="font-display text-sm font-bold tracking-wider text-[var(--accent)]">TEXTO DO CONVITE</span>
          <textarea id="invite-text" aria-label="Texto do convite" readOnly value={inviteText} rows={3}
            className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-[16px] leading-snug" />
        </label>
        {copied && <p role="status" className="mt-2 rounded-lg border border-[var(--emerald)] bg-[#12291d] px-3 py-2 text-[16px]">✅ Convite copiado! Agora é só colar onde quiser mandar.</p>}
        {copyError && <p role="alert" className="mt-2 rounded-lg bg-[#3a1512] px-3 py-2 text-[16px] text-[#f0b8b0]">{copyError}</p>}

        <div className="invite-actions mt-3 space-y-2">
          <button type="button" onClick={copyLink}
            className="w-full rounded-xl bg-[var(--accent)] px-4 py-3.5 font-display text-lg font-black text-[var(--on-accent)] disabled:opacity-40">
            🔗 Copiar link da sala
          </button>
          <button type="button" onClick={copyTvLink}
            className="w-full rounded-xl border-2 border-[var(--accent)] bg-[#241a08] px-4 py-3.5 font-display text-lg font-black text-[var(--accent)] disabled:opacity-40">
            📺 Copiar link da TV
          </button>
          <button type="button" onClick={copyInvite}
            className="w-full rounded-xl border-2 border-[var(--accent)] bg-[#241a08] px-4 py-3.5 font-display text-lg font-black text-[var(--accent)] disabled:opacity-40">
            📋 Copiar convite
          </button>
          {canShare && (
            <button type="button" onClick={shareInvite}
              className="w-full rounded-xl border-2 border-[var(--accent)] bg-[#241a08] px-4 py-3.5 font-display text-lg font-black text-[var(--accent)] disabled:opacity-40">
              📤 Compartilhar convite
            </button>
          )}
          <a href={`https://wa.me/?text=${encodeURIComponent(inviteText)}`} target="_blank" rel="noreferrer"
            className="block w-full rounded-xl border border-[var(--emerald)] bg-[#12291d] px-4 py-3.5 text-center font-display text-lg font-black text-[#7fc8a4]">
            💬 Mandar convite no WhatsApp
          </a>
          <BackExitRow onBack={onClose} onExit={onExit} backLabel="← Voltar à mesa" />
        </div>
        </div>
        </div>
        </>)}
      </div>
    </div>
  );
}

function loadLastTable(): { code: string; name: string; token?: string } | null {
  try {
    const raw = localStorage.getItem("mansao-ultima-mesa-v2");
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

// O jogo inteiro mora no palco fixo 1280x720: só o desenho do
// computador, em qualquer tela, escalado como uma peça só e
// girado quando a caixa é mais alta que larga (ver useStage).
// Dentro do palco o layout é sempre o do PC (.pc-layout,
// --pc-h = 720px); a versão Android foi excluída.
export function App() {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const stage = useStage(boxRef);
  useEffect(() => {
    // Primeiro toque/clique/tecla libera o barulho dos dados
    // (WebAudio suspenso não toca; teste oficial 1s).
    const unlock = () => unlockDiceAudio();
    window.addEventListener("pointerdown", unlock, { capture: true });
    window.addEventListener("keydown", unlock, { capture: true });
    return () => {
      window.removeEventListener("pointerdown", unlock, { capture: true });
      window.removeEventListener("keydown", unlock, { capture: true });
    };
  }, []);
  const [savedLayout, setSavedLayout] = useState(loadLayout);
  const [draftLayout, setDraftLayout] = useState<S>(null);
  const [layoutToast, setLayoutToast] = useState("");
  useEffect(() => {
    if (!layoutToast) return;
    const t = setTimeout(() => setLayoutToast(""), 5000);
    return () => clearTimeout(t);
  }, [layoutToast]);
  const layout = draftLayout ?? savedLayout;
  const transform =
    `translate(${stage.w / 2}px, ${stage.h / 2}px)` +
    (stage.portrait ? " rotate(90deg)" : "") +
    ` scale(${stage.scale}) translate(${-STAGE_W / 2}px, ${-STAGE_H / 2}px)`;
  return (
    <div className="stage-viewport" ref={boxRef}>
      {/* Faixas fora do palco (telefone em pé): mansão desfocada
          em vez de preto puro sobrando (Yuri). */}
      <img className="stage-backdrop" src={mansaoImg} alt="" aria-hidden />
      <div className={`stage pc-layout ${layoutClasses(layout)}`}
        style={{ ...layoutStyle(layout), transform }}
        data-stage-version="teste-pre-oficial-1"
        data-stage-box={`${stage.w}x${stage.h}`}
        data-stage-scale={stage.scale.toFixed(4)}
        data-stage-portrait={stage.portrait ? "1" : "0"}>
        <AppScreens layout={layout} savedLayout={savedLayout}
          onEditLayout={() => setDraftLayout(normalizeLayout(savedLayout))} />
        {draftLayout && (
          <LayoutEditor cfg={draftLayout}
            images={{ mansao: mansaoImg, mapa: mapaImg, detetive: detetiveImg }}
            onChange={setDraftLayout}
            onClose={() => { setDraftLayout(null); setSavedLayout(loadLayout()); }}
            onSave={() => {
              const clean = normalizeLayout(draftLayout);
              const saved = saveLayout(clean);
              setSavedLayout(clean);
              setDraftLayout(null);
              setLayoutToast(saved
                ? "✅ Layout salvo neste aparelho — vale igual no celular e no computador, mesmo desenho só escalando. Para outro aparelho, exporte no editor e importe lá."
                : "⚠️ Não consegui gravar o layout neste aparelho (sem espaço?). Ele vale nesta abertura; exporte no editor para não perder.");
            }} />
        )}
        {layoutToast && (
          <p role="status" className="layout-saved-toast">{layoutToast}</p>
        )}
      </div>
    </div>
  );
}

function AppScreens({ layout, savedLayout, onEditLayout }: S) {
  const queryClient = useQueryClient();
  const [invitedCode, setInvitedCode] = useState(invitedRoomCode);
  const [lastTable, setLastTable] = useState(loadLastTable);
  const [atHome, setAtHome] = useState(false);
  const [homeExitConfirm, setHomeExitConfirm] = useState(false);
  // Fechar o jogo sai da sala (Yuri): reabrir cai na tela inicial,
  // sem retomar a sessão sozinho. A última mesa fica guardada só
  // para o botão "↩️ Voltar para a mesa" retomar o personagem.
  const [session, setSession] = useState<S>(null);
  useEffect(() => {
    try { localStorage.removeItem("mansao-session-v2"); } catch { /* ignore */ }
    const onClose = () => {
      try { localStorage.removeItem("mansao-session-v2"); } catch { /* ignore */ }
      // Fechar a página fecha a presença na sala (Yuri).
      void api.leaveRoom();
    };
    window.addEventListener("pagehide", onClose);
    return () => window.removeEventListener("pagehide", onClose);
  }, []);
  const [name, setName] = useState(loadLastTable()?.name ?? "");
  const [joinCode, setJoinCode] = useState(invitedCode || loadLastTable()?.code || "");
  const [homeError, setHomeError] = useState("");
  const [notice, setNotice] = useState("");
  const [tvCode, setTvCode] = useState<string | null>(() => invitedTvCode() || null);
  const [homeMode, setHomeMode] = useState<"jogar" | "tv">("jogar");
  // Boas-vindas automáticas SÓ na primeira vez neste aparelho
  // (Yuri, 01/01): no primeiro toque a voz alegre recebe e o
  // narrador explica o mecanismo. Depois de ouvidas, não tocam
  // sozinhas de novo; o botão 🔊 repete quando quiser.
  const [welcomeHeard, setWelcomeHeard] = useState(() => {
    try { return localStorage.getItem("mansao-boas-vindas-ouvidas-v1") === "1"; }
    catch { return false; }
  });
  const welcomeDone = useRef(welcomeHeard);
  // Boas-vindas também ESCRITAS na tela (teste 31/12: no teste
  // elas não apareceram — só existiam como voz, e voz bloqueada
  // ou sem voz no aparelho sumia sem deixar rastro). A frase que
  // está sendo falada aparece embaixo do botão, frase por frase;
  // antes do primeiro toque, o convite fica visível.
  const [welcomeLine, setWelcomeLine] = useState("");
  const [welcomeSpeaking, setWelcomeSpeaking] = useState(false);
  const playWelcome = (force = false) => {
    if (welcomeSpeaking) return;
    if (welcomeDone.current && !force) return;
    welcomeDone.current = true;
    setWelcomeSpeaking(true);
    setWelcomeLine("Seja bem-vindo a Mistério da Mansão!");
    let voiceStarted = false;
    const started = speakWelcome({
      onStart: () => {
        voiceStarted = true;
        duckMusicForSpeech(true);
        try { localStorage.setItem("mansao-boas-vindas-ouvidas-v1", "1"); } catch { /* ignore */ }
        setWelcomeHeard(true);
      },
      onPhrase: (_i: number, phrase: string) => setWelcomeLine(phrase),
      onEnd: () => {
        duckMusicForSpeech(false);
        if (voiceStarted) {
          setWelcomeSpeaking(false);
          setTimeout(() => setWelcomeLine(""), 4000);
          return;
        }
        // Voz não saiu neste aparelho (reteste 31/12): as boas-
        // vindas correm ESCRITAS frase por frase, e o botão pode
        // tentar a voz de novo no próximo toque.
        welcomeDone.current = false;
        let i = 0;
        setWelcomeLine(WELCOME_LINES[0] as string);
        const timer = setInterval(() => {
          i += 1;
          if (i >= WELCOME_LINES.length) {
            clearInterval(timer);
            setWelcomeSpeaking(false);
            setTimeout(() => setWelcomeLine(""), 4000);
          } else setWelcomeLine(WELCOME_LINES[i] as string);
        }, 2800);
      },
    });
    if (!started) {
      // Aparelho sem voz: a frase escrita fica, e o botão pode
      // tentar de novo (não marca como feito para sempre).
      welcomeDone.current = false;
      setWelcomeSpeaking(false);
    }
  };
  useEffect(() => {
    if (session || tvCode) return;
    let audioOff = false;
    try { audioOff = localStorage.getItem("mansao-audios-cenas") === "0"; } catch { /* ignore */ }
    if (audioOff || welcomeDone.current || welcomeHeard) return;
    // Primeira vez neste aparelho (decisão do Yuri, 01/01): as
    // boas-vindas falam SOZINHAS no primeiro toque — é o gesto
    // que o navegador exige para liberar o áudio. Não é "uma vez
    // só" no ouvinte: se a voz não sair nesse toque (bloqueio do
    // aparelho), o próximo toque tenta de novo, até falar de
    // verdade e só então marcar como ouvidas. Depois disso nunca
    // mais sozinhas; o botão 🔊 repete quando ele quiser.
    const onFirstTap = () => { if (!welcomeDone.current) playWelcome(); };
    window.addEventListener("pointerdown", onFirstTap, { capture: true });
    window.addEventListener("click", onFirstTap, { capture: true });
    window.addEventListener("keydown", onFirstTap);
    return () => {
      window.removeEventListener("pointerdown", onFirstTap, { capture: true });
      window.removeEventListener("click", onFirstTap, { capture: true });
      window.removeEventListener("keydown", onFirstTap);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, tvCode, welcomeHeard]);
  const [transmitOpen, setTransmitOpen] = useState(false);
  const [homeBusy, setHomeBusy] = useState(false);
  const [notFound, setNotFound] = useState<string | null>(null);
  const [howOpen, setHowOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [entering, setEntering] = useState(false);
  const tvQuery = useQuery({
    queryKey: ["mansao-tv", tvCode],
    queryFn: () => api.watchRoom({ code: tvCode! }),
    enabled: !!tvCode,
    refetchInterval: 5000,
  });

  const stateQuery = useQuery({
    queryKey: ["mansao", session?.code, session?.token],
    queryFn: () => api.getState({ code: session!.code, token: session!.token }),
    enabled: !!session,
    // A atualização de verdade chega na hora pelo aviso abaixo;
    // esta consulta é só a rede de segurança, espaçada para não
    // redesenhar a partida inteira a cada 2,5s no celular.
    refetchInterval: 5000,
  });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    api.setStateListener(() => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        queryClient.invalidateQueries({ queryKey: ["mansao"] });
        queryClient.invalidateQueries({ queryKey: ["mansao-tv"] });
      }, 250);
    });
    return () => { api.setStateListener(null); if (timer) clearTimeout(timer); };
  }, [queryClient]);
  const st: S = stateQuery.data?.state ?? null;

  // Vigia anti-travamento: se uma ação demorar demais (rede caiu,
  // aparelho do anfitrião dormiu), os botões NÃO ficam presos para
  // sempre — em 6s a tela libera, avisa e busca o estado de novo.
  // A mesa continua guardada; nada se perde.
  const [actStuck, setActStuck] = useState(false);
  const actTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearActTimer = () => {
    if (actTimer.current) clearTimeout(actTimer.current);
    actTimer.current = null;
    setActStuck(false);
  };
  const act = useMutation({
    mutationFn: (args: S) => api.act({ code: session!.code, token: session!.token, ...args }),
    onSuccess: (res) => {
      clearActTimer();
      if (!res.ok && res.error) setNotice(res.error);
      else setNotice("");
      // Apply the returned state at once (robot added, match started)
      // instead of waiting for the next poll.
      if (session) queryClient.setQueryData(["mansao", session.code, session.token], res);
      queryClient.invalidateQueries({ queryKey: ["mansao"] });
    },
    onError: (e) => { clearActTimer(); setNotice(`Não deu para fazer isso agora: ${String(e)}`); },
  });
  const doAct = (type: string, extra: S = {}) => {
    clearActTimer();
    actTimer.current = setTimeout(() => {
      setActStuck(true);
      queryClient.invalidateQueries({ queryKey: ["mansao"] });
    }, 6000);
    act.mutate({ type, ...extra });
  };

  const adoptSession = (res: S, playerName: string) => {
    const s = { code: res.code, token: res.token, name: playerName };
    localStorage.setItem("mansao-session-v2", JSON.stringify(s));
    localStorage.setItem("mansao-ultima-mesa-v2", JSON.stringify({ code: res.code, name: playerName, token: res.token }));
    setLastTable({ code: res.code, name: playerName, token: res.token });
    setJoinCode(res.code);
    setAtHome(false);
    // Show the returned state at once (lobby for the invite, match
    // already started with robots) instead of a loading screen.
    if (res.state) queryClient.setQueryData(["mansao", res.code, res.token], res);
    clearPresentationQueue();
    setSession(s);
  };
  // Mecânica simples (Yuri): nome + Criar mesa → sala de espera com o
  // link da sala para mandar. Quem abre o link só escreve o nome e
  // entra na mesma mesa. Robôs são opcionais, dentro da sala.
  const createTable = async () => {
    setHomeError("");
    if (!name.trim()) { setHomeError("Escreva seu nome primeiro, aqui em cima."); return; }
    if (homeBusy) return;
    setHomeBusy(true);
    try {
      const res = await api.createRoom({ name: name.trim() });
      if (!res.ok || !res.token) { setHomeError(res.error ?? "Não deu para criar a mesa. Tente de novo."); return; }
      adoptSession(res, name.trim());
    } catch (e) {
      setHomeError(`Não deu para criar a mesa agora: ${String(e)}`);
    } finally { setHomeBusy(false); }
  };
  const enter = async () => {
    setHomeError("");
    if (!name.trim()) { setHomeError("Escreva seu nome para sentar à mesa."); return; }
    if (!joinCode.trim()) { setHomeError("Escreva o código da mesa do convite."); return; }
    if (entering) return;
    // Já estou nesta mesa neste aparelho: continuar na hora,
    // sem procurar de novo nem ficar sem resposta (pancada 1o).
    if (session && session.code === joinCode.trim().toUpperCase()) {
      setAtHome(false);
      return;
    }
    setEntering(true);
    try {
      const last = loadLastTable();
      const resumeToken = last && last.code === joinCode.trim().toUpperCase()
        && last.name.toLowerCase() === name.trim().toLowerCase() ? last.token : undefined;
      const res = await api.joinRoom({ code: joinCode.trim().toUpperCase(), name: name.trim(), token: resumeToken });
      if (!res.ok || !res.token) {
        if (isRoomNotFound(res.error)) setNotFound(joinCode.trim().toUpperCase());
        else setHomeError(res.error ?? "Não deu para entrar.");
        return;
      }
      adoptSession(res, name.trim());
    } catch (e) {
      setHomeError(`Não deu para entrar agora: ${String(e)}`);
    } finally { setEntering(false); }
  };
  // Exit from "sala não encontrada": create a fresh table right here,
  // in this copy of the game, with the name already on screen.
  const createHere = async () => {
    if (!name.trim()) { setHomeError("Escreva seu nome para criar a mesa."); return; }
    setCreating(true);
    try {
      const res = await api.createRoom({ name: name.trim() });
      if (!res.ok || !res.token) { setHomeError(res.error ?? "Não deu para criar a mesa."); return; }
      const s = { code: res.code, token: res.token, name: name.trim() };
      localStorage.setItem("mansao-session-v2", JSON.stringify(s));
      localStorage.setItem("mansao-ultima-mesa-v2", JSON.stringify({ code: res.code, name: name.trim(), token: res.token }));
      setLastTable({ code: res.code, name: name.trim(), token: res.token });
      setNotFound(null);
      setInvitedCode("");
      setTvCode(null);
      setHomeError("");
      setAtHome(false);
      clearPresentationQueue();
      setSession(s);
    } catch (e) {
      setHomeError(`Não deu para criar a mesa agora: ${String(e)}`);
    } finally { setCreating(false); }
  };
  // Voltar para a mesma mesa depois de sair: código + mesmo nome retomam
  // o personagem (cartas, credibilidade) onde estava — o servidor
  // reconhece o nome e devolve o mesmo jogador, mesmo no meio da partida.
  const resumeLastTable = async () => {
    if (!lastTable) return;
    setHomeError("");
    try {
      const res = await api.joinRoom({ code: lastTable.code, name: lastTable.name, token: lastTable.token });
      if (!res.ok || !res.token) {
        if (isRoomNotFound(res.error)) setNotFound(lastTable.code);
        else setHomeError(res.error ?? "Não deu para voltar à mesa.");
        return;
      }
      const s = { code: res.code, token: res.token, name: lastTable.name };
      localStorage.setItem("mansao-session-v2", JSON.stringify(s));
      setName(lastTable.name);
      setJoinCode(res.code);
      setAtHome(false);
      clearPresentationQueue();
      setSession(s);
    } catch (e) {
      setHomeError(`Não deu para voltar à mesa agora: ${String(e)}`);
    }
  };
  const leave = () => {
    if (session) void api.leaveRoom(session.code);
    if (session) {
      const last = { code: session.code, name: session.name, token: session.token };
      try { localStorage.setItem("mansao-ultima-mesa-v2", JSON.stringify(last)); } catch { /* ignore */ }
      setLastTable(last);
      setName(session.name);
      setJoinCode(session.code);
    }
    localStorage.removeItem("mansao-session-v2");
    setHomeExitConfirm(false);
    setAtHome(false);
    clearPresentationQueue();
    setSession(null);
  };

  if (tvCode) {
    const tvSt: S = tvQuery.data?.state ?? null;
    if (tvQuery.data && !tvQuery.data.ok) {
      return (
        <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
          <RoomNotFound code={tvCode} name={name} setName={setName} creating={creating}
            onCreate={createHere} onBack={() => setTvCode(null)} />
        </div>
      );
    }
    if (!tvSt) return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[var(--bg)] px-6 text-center text-[var(--text)]">
        <p className="font-display text-2xl">🕯️ Abrindo a tela da mesa…</p>
        <button type="button" onClick={() => setTvCode(null)} className="rounded-xl border-2 border-[var(--accent)] bg-[#241a08] px-6 py-3 font-display text-lg font-black text-[var(--accent)]">← Voltar</button>
      </div>
    );
    return <TvScreen st={tvSt} code={tvCode} leave={() => { clearPresentationQueue(); setTvCode(null); }}
        onSpectatorChat={async (name: string, text: string) => {
          const res = await api.spectatorChat({ code: tvCode, name, text });
          queryClient.invalidateQueries({ queryKey: ["mansao-tv"] });
          return res;
        }} />;
  }

  if (!session || atHome) {
    return (
      <div className="home-screen min-h-screen bg-[var(--bg)] text-[var(--text)]">
        {/* Carimbo fora do formulário: nunca some por rolagem,
            mesa salva ou modo do navegador. Fica preso ao palco,
            no mesmo lugar e proporção em qualquer tela. */}
        <p className="home-version-badge">
          teste pré-oficial 1 · um intervém por cena, 5 frases universais, preso investigado com credibilidade congelada, +1/−2 só de quem mudou, bolinhas dos outros (prévia)
        </p>
        <main className="home-main mx-auto max-w-md px-4 pb-10">
          <div data-lb="inicial:arte" className="home-hero relative -mx-4 overflow-hidden">
            <img src={mansaoImg} alt="Salão gótico da mansão à luz de velas, com escadaria e mesa de investigação" className="h-44 w-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-[var(--bg)] via-transparent to-transparent" />
            <div className="absolute inset-x-0 bottom-2 text-center">
              <p className="candle text-2xl" aria-hidden>🕯️</p>
              <h1 className="layout-title font-display font-black tracking-wide text-[#efe3c8] drop-shadow">{layout.texts.title || DEFAULT_LAYOUT.texts.title}</h1>
              <p className="text-base italic text-[var(--dim)]">{layout.texts.subtitle || DEFAULT_LAYOUT.texts.subtitle}</p>
              <button type="button" onClick={() => playWelcome(true)}
                aria-label="Ouvir as boas-vindas: voz alegre e depois o narrador"
                aria-pressed={welcomeSpeaking}
                className="mt-1.5 rounded-full border border-[var(--accent)] bg-black/60 px-4 py-1.5 font-display text-sm font-black text-[var(--accent)]">
                {welcomeSpeaking ? "🎙️ Boas-vindas…" : "🔊 Boas-vindas"}
              </button>
              <p className="welcome-line" role="status" aria-live="polite"
                aria-label={welcomeLine ? `Boas-vindas: ${welcomeLine}` : "Boas-vindas: toque na tela para ouvir"}>
                {welcomeLine || (welcomeHeard
                  ? "🎙️ Boas-vindas já ouvidas neste aparelho — toque em 🔊 Boas-vindas para ouvir de novo."
                  : "🎙️ Seja bem-vindo a Mistério da Mansão! Primeira vez neste aparelho: toque em qualquer lugar e as boas-vindas falam sozinhas.")}
              </p>
            </div>
          </div>

          {invitedCode ? (
          /* Link da sala: só o nome e já está no jogo (Yuri).
             Sem código, sem cadastro, sem tela extra no meio. */
          <form aria-label="Entrar no jogo" className="mt-4 space-y-4"
            onSubmit={(e) => { e.preventDefault(); void enter(); }}>
            <div className="rounded-2xl border-2 border-[var(--accent)] bg-[#241a08] px-4 py-4 text-center">
              <p className="font-display text-2xl font-black leading-tight">🕵️ Você foi convidado para jogar</p>
              <p className="mt-1 text-base italic text-[var(--dim)]">Coloca seu nome e já está no jogo, na mesa de quem te convidou.</p>
            </div>
            <label className="block">
              <span className="font-display text-sm font-bold tracking-wider text-[var(--accent)]">SEU NOME</span>
              <input aria-label="Seu nome" value={name} onChange={(e) => setName(e.target.value)} {...FIELDS.createRoom.name}
                autoFocus autoComplete="name" enterKeyHint="go"
                placeholder="Ex.: Maria" className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-4 text-xl" />
            </label>
            <button type="submit" disabled={entering}
              className="w-full rounded-2xl bg-[var(--accent)] px-4 py-5 font-display text-2xl font-black text-[var(--on-accent)] disabled:opacity-60">
              {entering ? "🕯️ Entrando na mesa…" : "▶️ Entrar no jogo"}
            </button>
            <p className="text-center text-[15px] italic text-[var(--dim)]">
              Saiu e voltou? Entre com o <strong>mesmo nome</strong> que seu bonequinho continua lá.
            </p>
            <button type="button" onClick={() => setInvitedCode("")}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 font-display text-base font-bold">
              ← Voltar
            </button>
            {entering && (
              <p role="status" className="text-center text-[15px] italic text-[var(--dim)]">
                Procurando a mesa de quem te convidou… mantenha esta tela aberta.
              </p>
            )}
            {homeError && <p role="alert" className="rounded-lg bg-[#3a1512] px-3 py-2 text-[#f0b8b0]">{homeError}</p>}
          </form>
          ) : homeMode === "tv" ? (
            <section aria-label="Tela da mesa na TV" className="mt-4 space-y-4">
              <p className="text-[17px] leading-snug">
                Digite o código da mesa. Na TV só aparece o público — <strong>as cartas ficam no celular</strong>.
              </p>
              <div className="flex gap-2">
                <input aria-label="Código da sala para a TV" value={joinCode} onChange={(e) => setJoinCode(e.target.value.toUpperCase())} {...FIELDS.joinRoom.code}
                  placeholder="CÓDIGO" className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-center font-display text-lg font-bold tracking-[.3em]" />
                <button type="button" onClick={() => { if (joinCode.trim()) { clearPresentationQueue(); setTvCode(joinCode.trim().toUpperCase()); } else setHomeError("Escreva o código da mesa."); }}
                  className="rounded-xl bg-[var(--accent)] px-5 py-3 font-display font-bold text-[var(--on-accent)]">
                  Abrir na TV
                </button>
              </div>
              {homeError && <p role="alert" className="rounded-lg bg-[#3a1512] px-3 py-2 text-[#f0b8b0]">{homeError}</p>}
              <button type="button" onClick={() => setHomeMode("jogar")}
                className="w-full rounded-xl border-2 border-[var(--accent)] bg-[#241a08] px-4 py-3 font-display text-lg font-black text-[var(--accent)]">
                ← Voltar
              </button>
            </section>
          ) : (
          <section aria-label="Jogar" className="mt-3">
            <div data-lb="inicial:formulario">
            <label className="block">
              <span className="font-display text-sm font-bold tracking-wider text-[var(--accent)]">SEU NOME</span>
              <input aria-label="Seu nome na mesa" value={name} onChange={(e) => setName(e.target.value)} {...FIELDS.createRoom.name}
                placeholder="Ex.: Yuri" className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5 text-lg" />
            </label>

            <button type="button" onClick={createTable} disabled={homeBusy}
              className="mt-3 w-full rounded-xl bg-[var(--accent)] px-4 py-3.5 font-display text-xl font-black text-[var(--on-accent)] disabled:opacity-60">
              {homeBusy ? "🏰 Criando a mesa…" : (layout.texts.create || DEFAULT_LAYOUT.texts.create)}
            </button>
            </div>
            <div data-lb="inicial:botoes">

            {homeError && (
              <p role="alert" className="mt-3 rounded-xl bg-[#3a1512] px-3 py-2.5 text-center text-[#f0b8b0]">{homeError}</p>
            )}

            {/* Embaixo, pequeno: quem recebeu convite entra com o
                código; voltar para a mesa, TV e Como jogar. */}
            <div className="mt-7 flex items-center gap-3 text-[14px] text-[var(--dim)]">
              <span className="h-px flex-1 bg-[var(--border)]" />recebeu um convite?<span className="h-px flex-1 bg-[var(--border)]" />
            </div>
            <div className="mt-2.5 flex gap-2">
              <input aria-label="Código da sala" value={joinCode} onChange={(e) => setJoinCode(e.target.value.toUpperCase())} {...FIELDS.joinRoom.code}
                placeholder="CÓDIGO" className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-center font-display text-base font-bold tracking-[.3em]" />
              <button type="button" onClick={enter} disabled={entering}
                aria-label={entering ? `Procurando a mesa ${joinCode.trim().toUpperCase()}` : undefined}
                className="rounded-xl border border-[var(--accent)] bg-[#241a08] px-5 py-2.5 font-display text-base font-black text-[var(--accent)] disabled:opacity-60">
                {entering ? "🕯️ Procurando…" : (layout.texts.enter || DEFAULT_LAYOUT.texts.enter)}
              </button>
            </div>
            {entering && (
              <p role="status" className="mt-2 text-center text-[15px] italic text-[var(--dim)]">
                Procurando a mesa <strong className="font-display tracking-[.2em] text-[var(--accent)]">{joinCode.trim().toUpperCase()}</strong>…
                quem criou precisa estar com o jogo aberto. Se não achar, aviso aqui em poucos segundos.
              </p>
            )}

            {session && atHome && (
              <div className="mt-3 flex gap-2">
                <button type="button" onClick={() => setAtHome(false)}
                  className="flex-1 rounded-xl border border-[var(--accent)] bg-[#241a08] px-3 py-2.5 font-display text-sm font-black text-[var(--accent)]">
                  ▶️ Continuar na mesa {session.code}
                </button>
                <button type="button" onClick={() => setHomeExitConfirm(true)}
                  className="rounded-xl border border-[var(--blood)] bg-[#2c1714] px-4 py-2.5 font-display text-sm font-black text-[#f0b8b0]">
                  Sair
                </button>
              </div>
            )}
            {!session && lastTable && (
              <button type="button" onClick={resumeLastTable}
                className="mt-3 w-full rounded-xl border border-[var(--accent)] bg-[#241a08] px-3 py-2.5 font-display text-sm font-black text-[var(--accent)]">
                ↩️ Voltar para a mesa {lastTable.code} como {lastTable.name}
              </button>
            )}

            <div className="mt-3 grid grid-cols-3 gap-2">
              <button type="button" onClick={() => setTransmitOpen(true)}
                className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2 py-2.5 font-display text-sm font-bold">
                📺 Transmitir na TV
              </button>
              <button type="button" onClick={() => setHowOpen(true)}
                className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2 py-2.5 font-display text-sm font-bold">
                ❓ Como jogar
              </button>
              <button type="button" onClick={onEditLayout}
                className="rounded-xl border-2 border-[var(--accent)] bg-[var(--surface)] px-2 py-2.5 font-display text-sm font-black text-[var(--accent)]">
                🛠️ Modo Desenvolvedor Visual
              </button>
            </div>
            <button type="button" onClick={() => setHomeMode("tv")}
              className="mt-2 w-full text-center text-[14px] text-[var(--dim)] underline">
              Abrir a tela da mesa na TV neste aparelho
            </button>
            </div>
          </section>
          )}

        </main>
        {howOpen && (
          <div className="fixed inset-0 z-40 flex items-end bg-black/70" role="dialog" aria-label="Como jogar" onClick={() => setHowOpen(false)}>
            <div data-lb="paineis:regras" className="max-h-[662.4px] w-full overflow-y-auto rounded-t-3xl border-t-2 border-[var(--accent)] bg-[var(--surface)] p-4 pb-4 text-[var(--text)]"
              onClick={(e) => e.stopPropagation()}>
              <div className="mb-2 flex items-center gap-2">
                <h2 className="font-display text-xl font-black">❓ Como jogar</h2>
                <span className="flex-1" />
                <button type="button" aria-label="Fechar como jogar" onClick={() => setHowOpen(false)}
                  className="h-10 w-10 rounded-full border border-[var(--border)] text-xl">×</button>
              </div>
              <ol className="list-decimal space-y-1.5 pl-6 text-[17px] leading-snug">
                <li>Um é o <strong>Detetive</strong>. Entre os outros, um é o <strong>Assassino</strong> secreto.</li>
                <li>Ande pela mansão, ache <strong>provas</strong>, esconda ou entregue ao Detetive.</li>
                <li>Converse, blefe e use suas <strong>cartas</strong>.</li>
                <li>No fim, a mesa vota — mas o Detetive prende quem tiver <strong>menos credibilidade ⭐</strong>.</li>
                <li>Para jogar com pessoas: <strong>crie a mesa</strong> e mande o <strong>link da sala</strong> — quem abrir só escreve o nome e entra. Faltou gente? Na sala de espera dá para <strong>adicionar robôs</strong>.</li>
              </ol>
              <div className="mt-4"><RulesText /></div>
              <div className="mt-3"><BackExitRow onBack={() => setHowOpen(false)} backLabel="← Voltar" /></div>
            </div>
          </div>
        )}
        {notFound && (
          <RoomNotFound code={notFound} name={name} setName={setName} creating={creating}
            onCreate={createHere} onBack={() => setNotFound(null)}
            onRetry={() => { setNotFound(null); void enter(); }} />
        )}
        {transmitOpen && (
          <TransmitPanel
            code={joinCode.trim() ? joinCode.trim().toUpperCase() : null}
            onClose={() => setTransmitOpen(false)}
            onOpenTv={joinCode.trim() ? () => { setTransmitOpen(false); clearPresentationQueue(); setTvCode(joinCode.trim().toUpperCase()); } : null}
            onExit={session ? () => { setTransmitOpen(false); setHomeExitConfirm(true); } : undefined}
          />
        )}
        {homeExitConfirm && session && (
          <ExitConfirm code={session.code} onCancel={() => setHomeExitConfirm(false)} onConfirm={leave} />
        )}
      </div>
    );
  }

  if (stateQuery.isPending || !st) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[var(--bg)] px-6 text-center text-[var(--text)]">
        <p className="font-display text-lg">🕯️ Abrindo a mansão…</p>
        <div className="w-full max-w-sm">
          <BackExitRow onBack={() => setHomeExitConfirm(true)} onExit={() => setHomeExitConfirm(true)} backLabel="← Voltar" />
        </div>
        {homeExitConfirm && session && (
          <ExitConfirm code={session.code} onCancel={() => setHomeExitConfirm(false)} onConfirm={leave} />
        )}
      </div>
    );
  }
  if (stateQuery.data && !stateQuery.data.ok) {
    if (isRoomNotFound(stateQuery.data.error)) {
      return (
        <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
          <RoomNotFound code={session.code} name={name} setName={setName} creating={creating}
            onCreate={createHere} onBack={leave} />
        </div>
      );
    }
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[var(--bg)] px-6 text-center text-[var(--text)]">
        <p className="text-lg">{stateQuery.data.error}</p>
        <button type="button" onClick={leave} className="rounded-xl bg-[var(--accent)] px-5 py-3 font-display font-bold text-[var(--on-accent)]">← Voltar ao início</button>
      </div>
    );
  }

  return (
    <>
    <Game key={session.code} st={st} code={session.code} doAct={doAct} busy={act.isPending && !actStuck}
      layout={layout} savedLayout={savedLayout} onEditLayout={onEditLayout}
      notice={actStuck ? "Demorou mais que o normal — a mesa continua guardada e o jogo se recupera sozinho. Se nada mudar, toque de novo." : notice}
      leave={leave} onBack={() => setHomeExitConfirm(true)}
      initialInviteOpen={false}
      onInviteClosed={() => {}} />
    {homeExitConfirm && (
      <ExitConfirm code={session.code} onCancel={() => setHomeExitConfirm(false)} onConfirm={leave} />
    )}
    </>
  );
}


// ------------------------------------------------------------------ fila única de apresentação
// Fila única (Yuri, 02/01): cena aparece → narração fala →
// narração termina → animação/resultado → só então a próxima
// cena/etapa/botão. Nada de dois carros lado a lado: fala não
// entra sobre fala, peão não anda, carta não abre, dado não
// rola, robô não joga e botão da próxima etapa não libera
// enquanto a etapa atual não terminar. As falas de cada etapa
// tocam DENTRO da etapa dela (dado, Evento, carta, discussão,
// final), nunca soltas na chegada do estado atropelando a cena
// anterior. Intervir pausa a fila, a intervenção entra na
// frente e a etapa interrompida continua depois, sem perder
// nada. Nenhuma narração foi cortada: só a sequência mudou.
function useNarrationBusy(): boolean {
  const [busy, setBusy] = useState(() => isPresentationBusy());
  useEffect(() => subscribeNarration(setBusy), []);
  return busy;
}
// Uma etapa visual (dado/Evento/carta/discussão/pista/final) só
// ABRE quando a fila está livre — ou, sendo a etapa da
// intervenção, quando a fila principal está pausada esperando
// ela. Uma vez aberta, fica até terminar (congelada embaixo do
// seletor de intervenção, sem desmontar nem repetir).
//
// CORREÇÃO 2c (reteste oficial 2b: Evento lido sem carta na
// tela): a abertura era calculada a cada desenho ("fila livre
// agora?"). A carta abria, a narração dela entrava na fila e
// ocupava a fila — no desenho seguinte a conta dava "não está
// livre", a carta DESMONTAVA no meio da própria leitura e a
// voz seguia tocando sem carta nenhuma na tela (só a faixa do
// canto). Agora a abertura TRAVA na chave: viu a fila livre
// para esta etapa, ela está aberta e não fecha mais até a
// etapa terminar e a chave sair — a própria narração ocupando
// a fila nunca desmonta a cena que está falando.
function useStageStart(key: string | null, priority = false): boolean {
  const [startedKey, setStartedKey] = useState("");
  const stateNow = getPresentationState();
  const freeNow = !!key && ((!stateNow.busy && !stateNow.paused)
    || (priority && stateNow.paused && !stateNow.priorityBusy));
  // Trava síncrona no próprio desenho em que a fila está livre:
  // sem isto, o efeito da cena filha enfileira a narração antes
  // de o efeito daqui assinar a fila, e a abertura se perdia.
  if (key && freeNow && startedKey !== key) setStartedKey(key);
  useEffect(() => {
    if (!key || startedKey === key) return;
    const tryStart = (state: S) => {
      const free = !state.busy && !state.paused;
      const priorityFree = priority && state.paused && !state.priorityBusy;
      if (free || priorityFree) setStartedKey(key);
    };
    const off = subscribePresentation(tryStart);
    return off;
  }, [key, startedKey, priority]);
  return !!key && (startedKey === key || freeNow);
}
// Se a narração passar do tempo esperado dela, botão pular
// discreto no canto (Yuri) — pula só a etapa atual e a fila
// anda para a próxima, sem descartar etapa legítima.
function NarrationSkip() {
  const [show, setShow] = useState(false);
  const [label, setLabel] = useState("");
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = subscribePresentation((state) => {
      if (timer) clearTimeout(timer);
      timer = null;
      setShow(false);
      if (!state.busy || state.paused || !state.currentKey || !state.expectedMs) return;
      setLabel(state.currentLabel ?? "narração");
      const elapsed = state.startedAt ? Date.now() - state.startedAt : 0;
      const wait = Math.max(0, state.expectedMs - elapsed);
      timer = setTimeout(() => setShow(true), wait);
    });
    return () => { off(); if (timer) clearTimeout(timer); };
  }, []);
  if (!show) return null;
  return (
    <button type="button" className="narration-skip"
      aria-label={`Pular a etapa atual da fila: ${label}`}
      onClick={() => skipNarration()}>
      pular narração ›
    </button>
  );
}
// Intervir congela a fila (Yuri): apertou durante cena/fala, a
// etapa atual pausa onde está, o Detetive anuncia, as 3 cartas
// grandes aparecem; colocou a carta, a cena dela (e o rebate,
// se houver) entra na frente e só depois a etapa interrompida
// continua. Voltou sem intervir, retoma na hora. Só um
// intervém por cena e nunca na investigação (motor do jogo).
function useInterventionPresentation(st: S, audioOn: boolean, seenSceneSeq: number, pendingOverlaySeq: number): boolean {
  const holdSeqRef = useRef(0);
  const pauseActiveRef = useRef(false);
  const placedSceneSeqRef = useRef(0);
  const safetyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [interventionPaused, setInterventionPaused] = useState(false);
  const hold = st?.interveneHold ?? null;
  useEffect(() => {
    if (hold && hold.seq !== holdSeqRef.current) {
      holdSeqRef.current = hold.seq;
      placedSceneSeqRef.current = 0;
      pauseActiveRef.current = true;
      setInterventionPaused(true);
      pausePresentation();
      if (audioOn) {
        speakIntervention(null, {
          ...speechHooks,
          key: `intervencao-anuncio:${hold.seq}`,
          label: "alguém está intervindo",
        });
      }
      return;
    }
    if (hold || !pauseActiveRef.current) return;
    const scene = st?.lastScene;
    if (scene?.interventionPhrase && scene.seq > holdSeqRef.current)
      placedSceneSeqRef.current = scene.seq;
    const placedSeq = placedSceneSeqRef.current;
    const chainDone = !placedSeq
      || (seenSceneSeq >= placedSeq && !st?.rebate && pendingOverlaySeq <= placedSeq);
    if (chainDone) {
      pauseActiveRef.current = false;
      setInterventionPaused(false);
      if (safetyTimerRef.current) clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
      resumePresentation();
      return;
    }
    // Vigia: se a cadeia da intervenção não fechar (cena já
    // vista, estado repetido), a fila retoma sozinha em 25s —
    // nunca trava para sempre.
    if (!safetyTimerRef.current) {
      safetyTimerRef.current = setTimeout(() => {
        safetyTimerRef.current = null;
        pauseActiveRef.current = false;
        setInterventionPaused(false);
        resumePresentation();
      }, 25000);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hold?.seq, st?.lastScene?.seq, st?.rebate?.seq, seenSceneSeq, pendingOverlaySeq, audioOn]);
  return interventionPaused;
}
// Detetive anuncia a carta da investigação: entra na fila na
// ordem (atrás da cena/dado anterior) e os botões de responder
// só liberam quando a fila esvazia. Entrar no meio não repete
// o passado (quem entra atrasado não recebe enxurrada antiga).
function useRecordedVoices(st: S, audioOn: boolean) {
  const spokenRef = useRef<Set<string> | null>(null);
  if (spokenRef.current === null) {
    spokenRef.current = new Set([
      st?.interrogation ? `inter:${st.interrogation.seq}` : "",
    ].filter(Boolean));
  }
  const openingSpokenRef = useRef(false);
  useEffect(() => {
    const inter = st?.interrogation;
    if (!inter || inter.step !== "dado") return;
    const key = `inter:${inter.seq}`;
    const spoken = spokenRef.current as Set<string>;
    if (spoken.has(key)) return;
    spoken.add(key);
    if (!audioOn) return;
    const opening = !!inter.openingPhrase && !openingSpokenRef.current;
    if (opening) openingSpokenRef.current = true;
    speakDetectiveAnnounce({
      opening,
      cardDefs: (inter.cards ?? []).map((c: S) => c.def).filter(Boolean),
    }, {
      ...speechHooks,
      key: `detetive-anuncia:${inter.seq}`,
      label: "Detetive anuncia a carta",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st?.interrogation?.seq, st?.interrogation?.step, audioOn]);
}

// Abertura do encontro (reteste 1y): o painel do encontro aparece
// e a narração de abertura entra na fila única e toca até
// terminar — só então "Rolar os dados do encontro" (ou escolher
// quem confrontar) libera, para humano e robô. Antes o botão já
// estava liberado sem narração prévia nenhuma. A trava vale de
// forma síncrona (pending já no primeiro desenho do encontro,
// antes mesmo de a etapa entrar na fila), para o botão nunca
// aparecer liberado nem por um instante. A narração é o áudio
// de confronto que já existia — ele saiu de depois dos dados e
// veio para a abertura, sem cortar narração nenhuma.
function useEncounterPresentation(st: S): boolean {
  const info = st?.phase === "turnos" ? st.encounterInfo : null;
  const seq = info
    ? (info.seq ?? `${st.round}|${info.entrantId}|${info.withId ?? ""}|${info.room}`)
    : null;
  const [doneKey, setDoneKey] = useState("");
  const pending = seq !== null && doneKey !== String(seq);
  const roomName = info?.roomName ?? "";
  useEffect(() => {
    if (seq === null) return;
    let alive = true;
    void enqueuePresentation({
      key: `encontro-abertura:${seq}`,
      label: `encontro em ${roomName}: narração de abertura`,
      kind: "cena",
      expectedMs: 11000,
      run: async (ctl) => {
        const t0 = Date.now();
        if (!ctl.muted) await playSceneClipInline("confrontoEmocao", ctl, speechHooks);
        // Painel do encontro fica o tempo de ler o que está
        // valendo, mesmo se o áudio falhar ou estiver silenciado.
        const rest = 5200 - (Date.now() - t0);
        if (rest > 0) await ctl.sleep(rest);
        return true;
      },
    }).then(() => { if (alive) setDoneKey(String(seq)); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seq]);
  return pending;
}

function useSceneAudio(st: S) {
  void st;
  const [on, setOn] = useState(() => {
    try {
      // Tem que ter narrador (Yuri): ligado por padrão, só desliga
      // se ele desligar no botão.
      return localStorage.getItem("mansao-audios-cenas") !== "0";
    } catch { return true; }
  });
  useEffect(() => { setNarrationMuted(!on); }, [on]);
  const toggle = () => {
    const next = !on;
    setOn(next);
    try {
      localStorage.setItem("mansao-audios-cenas", next ? "1" : "0");
      localStorage.removeItem("mansao-narracao");
      localStorage.removeItem("mansao-voz-narrador");
    } catch { /* ignore */ }
    setNarrationMuted(!next);
    if (!next) {
      resetSpeechDuck();
    } else if (!isPresentationBusy()) {
      // Ao ligar com a fila livre, toca só o áudio curto de
      // início — sem repetir cena antiga nem furar a fila.
      void playSceneClip("inicioRodada", speechHooks);
    }
  };
  const testClip = () => {
    if (isPresentationBusy()) return;
    void playSceneClip("confrontoEmocao", speechHooks);
  };
  return { on, toggle, testClip };
}

// Detective-noir background music (original, generated in-game).
// Starts only after a player tap; if it was left on, the first tap
// anywhere resumes it. Tension lifts at the Event, interrogation and
// the final vote, without fighting the table's conversation.
function useMusic(st: S) {
  const [on, setOn] = useState(() => {
    try { return localStorage.getItem("mansao-musica") === "1"; } catch { return false; }
  });
  const [volume, setVolume] = useState(() => {
    try {
      const v = Number(localStorage.getItem("mansao-musica-volume"));
      return Number.isFinite(v) && v > 0 ? Math.min(1, v) : 0.35;
    } catch { return 0.35; }
  });
  useEffect(() => { noirMusic.setVolume(volume); }, [volume]);
  useEffect(() => {
    const phase = st?.phase;
    const tension = phase === "votacao" || phase === "votacaoEvento" ? 0.9
      : phase === "interrogacao" ? 0.7
      : phase === "evento" ? 0.55
      : phase === "fim" ? 0.35
      : 0.25;
    noirMusic.setTension(tension);
  }, [st?.phase]);
  useEffect(() => {
    if (!on || noirMusic.playing) return;
    const resume = () => { noirMusic.start(); };
    window.addEventListener("pointerdown", resume, { once: true });
    return () => window.removeEventListener("pointerdown", resume);
  }, [on]);
  const toggle = () => {
    const next = !on;
    setOn(next);
    try { localStorage.setItem("mansao-musica", next ? "1" : "0"); } catch { /* ignore */ }
    if (next) noirMusic.start();
    else noirMusic.stop();
  };
  const changeVolume = (v: number) => {
    setVolume(v);
    try { localStorage.setItem("mansao-musica-volume", String(v)); } catch { /* ignore */ }
  };
  return { on, toggle, volume, changeVolume };
}

function SceneAudioControls({ sceneAudio, music, onExit }: S) {
  const [panelOpen, setPanelOpen] = useState(false);
  const { on, toggle, testClip } = sceneAudio;
  return (
    <>
      <button type="button" aria-pressed={on} onClick={toggle}
        aria-label={on ? "Desligar os áudios das cenas" : "Ligar os áudios das cenas com emoção"}
        className={`rounded-lg px-2.5 py-1 font-display text-[13px] font-bold ${on ? "bg-[var(--accent)] text-[var(--on-accent)]" : "border border-[var(--border)] bg-[var(--surface)]"}`}>
        {on ? "🔊 Áudios" : "🔇 Áudios"}
      </button>
      <button type="button" onClick={() => setPanelOpen(true)}
        aria-label="Abrir configurações dos áudios das cenas e da música"
        className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 font-display text-[13px] font-bold">
        🎙️
      </button>
      <button type="button" aria-pressed={music.on} onClick={music.toggle}
        aria-label={music.on ? "Desligar a música de fundo de detetive" : "Ligar a música de fundo de detetive"}
        className={`rounded-lg px-2.5 py-1 font-display text-[13px] font-bold ${music.on ? "bg-[var(--accent)] text-[var(--on-accent)]" : "border border-[var(--border)] bg-[var(--surface)]"}`}>
        {music.on ? "🎵 Música" : "🔕 Música"}
      </button>
      {panelOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-3 pt-3 pb-3" role="dialog" aria-modal="true" aria-label="Áudios das cenas">
          <div className="max-h-[633.6px] w-full max-w-md overflow-y-auto rounded-2xl border-2 border-[var(--accent)] bg-[var(--surface)] p-4 text-[var(--text)]">
            <h2 className="font-display text-xl font-black">🎙️ Áudios das cenas</h2>
            <p className="mt-1 text-[15px] italic text-[var(--dim)]">
              Vozes <strong>gravadas no jogo</strong>: narrador, Detetive,
              personagem homem e personagem mulher. O narrador chama os dados,
              anuncia todo resultado e lê a carta fixa de Evento; resultado
              dinâmico e frase livre ficam como legenda, sem voz robótica.
              Boas-vindas automáticas só na primeira vez neste aparelho.
            </p>
            <p className="mt-3 rounded-xl bg-[var(--surface2)] px-3 py-2 text-[16px]" role="status">
              Narração e áudios: <strong>{on ? "ligados para todos" : "silenciados neste aparelho"}</strong>
            </p>
            <button type="button" onClick={toggle} aria-pressed={!on}
              aria-label={on ? "Silenciar a narração e os áudios neste aparelho" : "Ligar a narração e os áudios neste aparelho"}
              className="mt-2 w-full rounded-xl border-2 border-[var(--accent)] bg-[var(--bg)] px-4 py-3 font-display text-[16px] font-black text-[var(--accent)]">
              {on ? "🔇 Silenciar narração neste aparelho" : "🔊 Ligar narração neste aparelho"}
            </button>
            <p className="mt-2 text-[14px] italic text-[var(--dim)]">
              A narração vem programada para todos; quem quiser silencia aqui.
              O dado libera quando a fala acaba; se a voz bugar, o botão
              discreto “pular narração” aparece cedo e a fila anda sozinha.
            </p>
            <p className="mt-3 rounded-xl bg-[var(--surface2)] px-3 py-2 text-[15px] leading-snug">
              🎴 <strong>Evento lido em voz alta</strong> — na carta aparece o botão
              “🔊 Ouvir o Evento” para ouvir de novo quando quiser.
            </p>
            <ul className="mt-3 space-y-1 text-[15px] leading-snug">
              {(Object.keys(SCENE_CLIP_LABELS) as SceneClipKey[]).map((key) => (
                <li key={key} className="rounded-lg bg-[var(--surface2)] px-3 py-1.5">🎧 {SCENE_CLIP_LABELS[key]}</li>
              ))}
            </ul>
            <div className="mt-4 border-t border-[var(--border)] pt-3">
              <div className="flex items-center gap-2">
                <h3 className="flex-1 font-display text-[16px] font-black">🎵 Música de detetive</h3>
                <button type="button" aria-pressed={music.on} onClick={music.toggle}
                  aria-label={music.on ? "Desligar a música de detetive no painel" : "Ligar a música de detetive no painel"}
                  className={`rounded-lg px-3 py-1.5 font-display text-sm font-bold ${music.on ? "bg-[var(--accent)] text-[var(--on-accent)]" : "border border-[var(--border)]"}`}>
                  {music.on ? "Ligada" : "Desligada"}
                </button>
              </div>
              <p className="mt-1 text-[14px] italic text-[var(--dim)]">
                Piano noir baixinha por baixo dos áudios e da conversa. Sobe um pouco
                no Evento, na prisão e na votação final.
              </p>
              <label className="mt-2 block text-[15px] font-semibold" htmlFor="musica-volume">
                Volume da música
              </label>
              <input id="musica-volume" type="range" min={0} max={100} step={1}
                aria-label="Volume da música de fundo"
                className="w-full accent-[#c9a227]"
                value={Math.round(music.volume * 100)}
                onChange={(e) => music.changeVolume(Number(e.target.value) / 100)} />
            </div>
            <button type="button" onClick={testClip}
              aria-label="Testar o áudio de confronto com emoção"
              className="mt-4 w-full rounded-xl bg-[var(--accent)] px-4 py-3 font-display text-[16px] font-black text-[var(--on-accent)]">
              ▶ Testar confronto com emoção
            </button>
            {!on && (
              <p className="mt-2 text-center text-[14px] italic text-[var(--dim)]">
                Ligue os áudios para eles tocarem sozinhos nas cenas.
              </p>
            )}
            <div className="mt-2">
              <BackExitRow onBack={() => setPanelOpen(false)} onExit={onExit ? () => { setPanelOpen(false); onExit(); } : undefined} backLabel="← Voltar" />
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// ------------------------------------------------------------------ dice
function Die({ value, rolling, size = 64 }: { value: number; rolling?: boolean; size?: number }) {
  const pips: Record<number, number[]> = {
    1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8],
  };
  return (
    <div aria-label={rolling ? "Dado girando" : value >= 1 ? `Dado: ${value}` : "Dado aguardando lançamento"} className={rolling ? "dice-rolling" : ""}
      style={{ width: `calc(${size}px * var(--die-scale, 1))`, height: `calc(${size}px * var(--die-scale, 1))` }}
      >
      <div className="layout-die grid h-full w-full grid-cols-3 grid-rows-3 p-[12%]">
        {Array.from({ length: 9 }, (_, i) => (
          <span key={i} className="flex items-center justify-center">
            {(pips[value] ?? []).includes(i) && <span className="layout-die-pip h-[78%] w-[78%]" />}
          </span>
        ))}
      </div>
    </div>
  );
}
// Arte da pista grande ao tocar no selo (teste oficial 1s:
// "Pegada Suspeita" era só selo de texto e clicar não abria nada).
function ProofArtDialog({ proof, onClose, kicker, stage = false }: { proof: S; onClose: () => void; kicker?: string; stage?: boolean }) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const stageKey = stage && proof ? `pista:${proof.id}` : null;
  useEffect(() => {
    if (!stageKey) return;
    // Pista que chegou é etapa da fila única: robôs e botões
    // esperam o OK. Vigia de 30s fecha sozinho — nunca trava.
    void enqueuePresentation({
      key: stageKey,
      label: `arte da pista ${proof.name}`,
      kind: "pista",
      expectedMs: 30000,
      run: async (ctl) => { await ctl.sleep(30000); return true; },
    }).then(() => closeRef.current());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stageKey]);
  if (!proof) return null;
  const close = () => {
    if (stageKey) skipPresentationTask(stageKey);
    onClose();
  };
  return (
    <div className="proof-art-dialog" role="dialog" aria-modal="true"
      aria-label={`Arte da pista ${proof.name}`} onClick={close}>
      <div className="proof-art-dialog-card" onClick={(e) => e.stopPropagation()}>
        <p className="proof-art-dialog-kicker">{kicker ?? "🔎 PISTA"}</p>
        {proof.def && proofArt[proof.def] && (
          <img src={proofArt[proof.def]} alt={`Arte da pista ${proof.name}`} />
        )}
        <h3>{proof.name}</h3>
        {proof.req && <p>Para desbloquear: {proof.req}.</p>}
        <p>{proofOriginLabel(proof)}</p>
        <button type="button" className="proof-art-dialog-ok"
          aria-label={`Fechar a arte da pista ${proof.name}`} onClick={close}>
          OK
        </button>
      </div>
    </div>
  );
}
function ProofChip({ proof, delivered, className = "" }: S) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        aria-label={`Ver a arte da pista ${proof.name}${delivered ? ", com o Detetive" : ""}`}
        title={`${proofOriginLabel(proof)} — toque para ver a arte`}
        className={`proof-chip proof-chip-button ${delivered ? "proof-chip-delivered" : "proof-chip-lit"} ${className}`}>
        {proof.def && proofArt[proof.def] && <img src={proofArt[proof.def]} alt="" aria-hidden className="proof-chip-art" />}
        {delivered ? "🎩 " : "✨ "}{proof.name}
        {!delivered && <small> · {proofOriginLabel(proof)}</small>}
        {delivered && className.includes("proofs-only") && <small> com o Detetive</small>}
      </button>
      {open && <ProofArtDialog proof={proof} onClose={() => setOpen(false)} />}
    </>
  );
}
function DiceOverlay({ dice, onClose, onExit, audioOn = true, players = [], priority = false }: { dice: S; onClose: (seq: number) => void; onExit?: () => void; player?: S; players?: S[]; audioOn?: boolean; priority?: boolean }) {
  // Cena dos dados em 2 partes (Yuri): a tela escurece, animação
  // dos dados sendo jogados, os dois lado a lado com nome e
  // número; depois o perdedor some com animação e fica só quem
  // ganhou, dado grande, com a frase do resultado. Nas pistas, a
  // mesma cena mostra a pista desbloqueada (só para quem achou).
  // Fila única: barulho no giro → números → fala do resultado →
  // pista/confronto → fecha → só então peão/próxima etapa.
  const presentation = dice.kind === "inicio" ? dice.presentation : null;
  const [stage, setStage] = useState<"apresentacao" | "jogando" | "dois" | "vencedor">(
    presentation ? "apresentacao" : "jogando");
  // Blindagem (print do Yuri, 02/01: "DADOS DA MESA" gigante
  // travado cobrindo o jogo, sem botão): se a cena passar do
  // tempo dela, aparece Continuar discreto; e um vigia duro
  // fecha a cena sozinho — nunca espera infinita por narração
  // ou animação. Intervir congelado não conta (fila pausada).
  const [overtime, setOvertime] = useState(false);
  const [faces, setFaces] = useState<number[]>(() => dice.rolls.map(() => 1 + Math.floor(Math.random() * 6)));
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const taskKey = `dados:${dice.seq}`;
  useEffect(() => {
    const t1 = setTimeout(() => setOvertime(true), 9000);
    const t2 = setInterval(() => {
      if (!isPresentationPaused()) {
        skipPresentationTask(taskKey);
        closeRef.current(dice.seq);
      }
    }, 24000);
    return () => { clearTimeout(t1); clearInterval(t2); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dice.seq]);
  useEffect(() => {
    const seq = dice.seq;
    let spin: ReturnType<typeof setInterval> | null = null;
    const startSpin = () => {
      if (spin) return;
      spin = setInterval(() =>
        setFaces(dice.rolls.map(() => 1 + Math.floor(Math.random() * 6))), 95);
    };
    const stopSpin = () => { if (spin) clearInterval(spin); spin = null; };
    void enqueuePresentation({
      key: taskKey,
      label: `dados: ${dice.label}`,
      kind: "dados",
      priority,
      expectedMs: dice.kind === "pista" ? 17000 : presentation ? 30000 : 13000,
      run: async (ctl) => {
        // Apresentação inicial da partida (reteste oficial 2c:
        // não foi capturada falada, só o dado de ordem): antes
        // de girar, a mesa é apresentada na tela e o narrador
        // fala cada personagem uma vez, na fila única. Só
        // depois vêm barulho, dados de ordem e resultado.
        if (presentation) {
          setStage("apresentacao");
          if (audioOn && !ctl.muted) {
            await playSceneClipInline("inicioRodada", ctl, speechHooks);
            if (!ctl.skipped) {
              await speakMatchPresentationInline({
                personalities: (presentation.suspects ?? []).map((p: S) => p.personality),
                seq: dice.seq,
              }, ctl, speechHooks);
            }
          } else {
            await ctl.sleep(5200);
          }
          if (ctl.skipped) return false;
          await ctl.sleep(900);
          if (ctl.skipped) return false;
        }
        setStage("jogando");
        startSpin();
        ctl.onCancel(stopSpin);
        ctl.onPause(stopSpin);
        ctl.onResume(() => { if (!ctl.skipped) startSpin(); });
        // Barulho audível no momento visual da rolagem (1x,
        // confirmado pelo Yuri no aparelho): a fala do
        // resultado só entra depois do barulho, sem engolir.
        if (audioOn) playDiceSound(seq);
        await ctl.sleep(1600);
        stopSpin();
        if (ctl.skipped) return false;
        setStage("dois");
        await ctl.sleep(650);
        if (ctl.skipped) return false;
        setStage("vencedor");
        if (audioOn && !ctl.muted) {
          const roll = dice.rolls[0];
          if (roll) {
            const idx = players.findIndex((x: S) =>
              x.name === roll.name || String(roll.name).startsWith(x.name));
            const who = idx >= 0 ? players[idx] : null;
            await speakDiceResultInline({
              personality: who?.personality ?? null,
              playerIndex: idx >= 0 ? idx + 1 : 1,
              value: roll.value,
              callFirst: dice.kind === "movimento",
              seq: dice.seq,
            }, ctl, speechHooks);
          }
          if (!ctl.skipped && dice.proof?.unlocked) {
            await speakProofFoundInline({
              def: dice.proof.def ?? null,
              roomIndex: dice.proof.roomIndex ?? null,
              known: !!dice.proof.name,
            }, ctl, speechHooks);
          }
          // O áudio de confronto virou a narração de ABERTURA do
          // encontro (antes do botão de rolar, reteste 1y) — aqui
          // ele não repete: mesma narração, só mudou de lugar na
          // fila, um atrás do outro sem atropelar.
        }
        if (ctl.skipped) return false;
        await ctl.sleep(dice.kind === "pista" ? 2600 : 1100);
        return true;
      },
    }).then(() => closeRef.current(seq));
    return () => stopSpin();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dice.seq]);
  const maxValue = Math.max(...dice.rolls.map((r: S) => r.value));
  const isWinner = (r: S) => dice.rolls.length === 1
    || (dice.winnerName ? String(r.name).startsWith(dice.winnerName) : r.value === maxValue);
  const proof = dice.proof;
  // Empate ganha na tela também: o veredito sai dos números
  // (5x5 nunca é "atingida"), mesmo com estado antigo.
  const diceHit = dice.kind === "interrogacao" && dice.rolls?.length >= 2
    ? interrogationHit(dice.rolls[0].value, dice.rolls[1].value)
    : !!dice.hit;
  return (
    <div className={`dice-scene dice-scene-${dice.kind}${proof?.unlocked && proof?.name ? " dice-scene-proof-unlocked" : ""} fixed inset-0 z-40 flex flex-col px-5 pt-3`} role="dialog" aria-label={stage === "apresentacao" && presentation
      ? `Apresentação da partida: ${presentation.detectiveName} é o Detetive. O crime aconteceu em ${presentation.crimeRoom}. São ${presentation.totalRounds} rodadas e ${presentation.proofs} provas escondidas. Na mesa: ${(presentation.suspects ?? []).map((p: S) => `${p.name}, ${p.personality}`).join("; ")}. Depois, os dados de ordem.`
      : stage === "jogando" ? `Dados girando: ${dice.label}` : `Dados: ${dice.label}. ${dice.text}${proof?.unlocked && proof?.name ? `. Pista desbloqueada: ${proof.name}` : ""}`}>
      <p className="shrink-0 text-center font-display text-base font-black tracking-[.3em] text-[var(--accent)]">
        {stage === "apresentacao"
          ? <>🕯️ <AnimatedTitle text="A MANSÃO FECHA AS PORTAS" /></>
          : <>🎲 <AnimatedTitle text={String(dice.label).toUpperCase()} /></>}
      </p>
      <div className="relative min-h-0 flex-1 overflow-y-auto">
        <div className="dice-scene-inner flex min-h-full flex-col items-center justify-center gap-4 py-3">
          {stage === "apresentacao" && presentation ? (
            <div className="match-presentation" role="status">
              <p className="match-presentation-lead">
                🕵️ <strong>{presentation.detectiveName}</strong> é o Detetive.
                O crime aconteceu em <strong>{presentation.crimeRoom}</strong>.
                São <strong>{presentation.totalRounds} rodadas</strong> e{" "}
                <strong>{presentation.proofs} provas</strong> escondidas — um de vocês é o Assassino.
              </p>
              <ul className="match-presentation-people">
                {(presentation.suspects ?? []).map((p: S) => (
                  <li key={p.name} style={{ borderColor: p.color }}>
                    <strong style={{ color: p.color }}>{p.name}</strong>
                    <span>{p.personality}</span>
                  </li>
                ))}
              </ul>
              <p className="match-presentation-next">🎙️ O narrador apresenta a mesa… depois, os dados de ordem.</p>
            </div>
          ) : (<>
          {dice.kind === "confronto" && <ConfrontoActors actors={dice.actors} small />}
          <span data-lb="dado:dados" className="dice-scene-row flex flex-wrap items-end justify-center">
            {dice.rolls.map((r: S, i: number) => {
              const winner = isWinner(r);
              const gone = stage === "vencedor" && !winner;
              const big = stage === "vencedor" && winner;
              return (
                <span key={i}
                  className={`dice-roll-slot flex flex-col items-center gap-2 ${gone ? "dice-loser-out" : ""} ${big ? "dice-winner-in" : ""}`}
                  aria-hidden={gone}>
                  <Die value={stage === "jogando" ? (faces[i] ?? r.value) : r.value}
                    rolling={stage === "jogando"}
                    size={proof?.unlocked && proof?.name ? (big ? 104 : 88)
                      : dice.rolls.length >= 4 ? (big ? 120 : 84)
                      : dice.rolls.length === 3 ? (big ? 148 : 104)
                      : big ? 196 : 144} />
                  <span className={`dice-roll-name text-center leading-tight text-[#efe3c8] ${big ? "dice-roll-name-big font-display font-black" : ""}`}>
                    {r.name}{stage === "jogando" ? "" : `: ${r.value}`}
                  </span>
                  {big && dice.rolls.length > 1 && (
                    <span className="font-display text-sm font-black tracking-[.25em] text-[var(--accent)]">🏆 MAIOR DADO</span>
                  )}
                </span>
              );
            })}
          </span>
          {stage !== "jogando" && (
            <span data-lb="dado:texto" className="dice-result text-center italic leading-snug text-[#efe3c8]">{dice.text}</span>
          )}
          {stage === "vencedor" && dice.kind === "interrogacao" && (
            <div className={`interrogation-dice-verdict ${diceHit ? "verdict-hit" : "verdict-safe"}`} role="status"
              aria-label={diceHit ? `${dice.targetName} foi ${adj(dice.targetName, dice.targetPersonality, "atingido", "atingida")}, conversa negativa` : `${dice.targetName} não foi ${adj(dice.targetName, dice.targetPersonality, "atingido", "atingida")}, conversa positiva`}>
              <strong>{diceHit ? `💥 ${adj(dice.targetName, dice.targetPersonality, "ATINGIDO", "ATINGIDA")} — CONVERSA NEGATIVA` : `🛡️ NÃO ${adj(dice.targetName, dice.targetPersonality, "ATINGIDO", "ATINGIDA")} — CONVERSA POSITIVA`}</strong>
              <span>{diceHit
                ? `A carta ${dice.cardNames?.join(" + ") || "verde"} vai valer para ${dice.targetName}.`
                : `${dice.targetName} escapou da carta ${dice.cardNames?.join(" + ") || "verde"}${dice.rolls?.length >= 2 && dice.rolls[0].value === dice.rolls[1].value ? " — empate ganha" : ""}.`}
                {" "}Agora o Detetive conta a história por trás da carta…</span>
            </div>
          )}
          {stage !== "jogando" && proof && (
            proof.unlocked ? (
              <div className="proof-unlocked card-flip-in w-full text-center shadow-xl" role="status">
                <p className="font-display text-[12px] font-black tracking-[.25em] text-[#7be495]">🔎 PISTA DESBLOQUEADA</p>
                {proof.name ? (
                  <>
                    {proof.def && proofArt[proof.def] && (
                      <img src={proofArt[proof.def]} alt={`Arte da pista ${proof.name}`}
                        className="proof-art-img" />
                    )}
                    <h3 className="mt-1 font-display text-2xl font-black leading-tight">{proof.name}</h3>
                    <p className="mt-1 text-[16px] leading-snug">
                      Estava escondida em <strong>{proof.room}</strong>
                      {proof.req ? <> — precisava {proof.req}</> : null}. Agora ela está com você, escondida:
                      entregue ao Detetive na interrogação por +1 ⭐ ou esconda de novo.
                    </p>
                  </>
                ) : (
                  <p className="mt-1 text-[16px] leading-snug">
                    Uma pista foi desbloqueada em <strong>{proof.room}</strong> — o que ela é
                    fica só com quem achou, até entregar ao Detetive.
                  </p>
                )}
              </div>
            ) : (
              <p className="dice-proof-miss text-center italic leading-snug text-[#f0b8b0]" role="status">
                🔎 A pista continua escondida em {proof.room}
                {proof.req ? <> — precisava {proof.req}</> : null}. Tente de novo numa próxima vez.
              </p>
            )
          )}
          </>)}
        </div>
      </div>
      {/* OK visível assim que os dados param (reteste 31/12:
          diálogo de pista sem botão visível por muito tempo);
          sair discreto. */}
      <div data-lb="dado:acoes" className="card-scene-actions shrink-0 pb-4">
        {((stage !== "jogando" && stage !== "apresentacao") || overtime) && (
          <>
            <button type="button" aria-label="Fechar dados e continuar" onClick={() => { skipPresentationTask(taskKey); closeRef.current(dice.seq); }}
              className="card-scene-ok">
              {stage === "jogando" ? "Continuar ›" : "OK"}
            </button>
            {onExit && (
              <button type="button" onClick={onExit} aria-label="Sair da mesa"
                className="card-scene-exit">
                sair
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ board
// Official map: the brown squares are the spaces. After rolling, tapping
// your own pawn lights every reachable house in all directions within
// the die; each shows its step cost, tapping one previews the path and
// confirming walks the pawn house by house.
function Board({ st, onMove, tv, holdPawnAnim, presentationPriority = false }: { st: S; onMove: (tile: number) => void; tv?: boolean; holdPawnAnim?: boolean; presentationPriority?: boolean }) {
  const presentationBusy = useNarrationBusy();
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [showMoves, setShowMoves] = useState(false);
  const [selected, setSelected] = useState<S>(null);
  const [animTile, setAnimTile] = useState<number | null>(null);
  // Destino confirmado e peão andando: o aviso "toque num destino"
  // some na hora (reteste 31/12: ele continuava depois de andar).
  const [walkingTo, setWalkingTo] = useState<string | null>(null);
  const [otherAnim, setOtherAnim] = useState<Record<string, number>>({});
  const pawnTileOf = (pl: S) => (st.me && pl.id === st.me.id && animTile !== null
    ? animTile : (otherAnim[pl.id] ?? pl.tile));
  const [follow, setFollow] = useState(() => {
    // Padrão igual ao desenho: campo inteiro visível. A câmera só
    // aproxima no Focar, no Seguindo ligado ou na vez de outro.
    try { return localStorage.getItem("mansao-seguir-personagem") === "1"; } catch { return false; }
  });
  // Vista do mapa escolhida persiste (reteste: "Mapa todo" não
  // persistia — trocava a vez e a câmera aproximava de novo).
  // auto = câmera da mesa; todo/foco/manual = escolha do jogador,
  // guardada no aparelho e respeitada em toda troca de vez/fase
  // e ao remontar o mapa (interrogação, TV, voltar à mesa).
  const [viewMode, setViewModeState] = useState<string>(() => {
    try { return localStorage.getItem("mansao-mapa-vista") || "auto"; } catch { return "auto"; }
  });
  const viewModeRef = useRef(viewMode); viewModeRef.current = viewMode;
  const setViewMode = (m: string) => {
    setViewModeState(m); viewModeRef.current = m;
    try { localStorage.setItem("mansao-mapa-vista", m); } catch { /* ignore */ }
  };
  const pendingMove = useRef<{ tile: number; sent: boolean } | null>(null);
  const drag = useRef<{ x: number; y: number; panX: number; panY: number; moved: boolean } | null>(null);
  const pinch = useRef<{ dist: number; scale: number } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  // O mapa cobre TODA a área dele (Yuri: "mapa que vc poderia cobrir
  // toda aquela area", sem o pequeno retângulo com preto em volta).
  // A folha do mapa é dimensionada para cobrir a moldura (cover):
  // deitado, ela enche a largura e a altura da área esquerda e o
  // resto da mansão aparece arrastando; o botão ⌂ afasta até a
  // mansão inteira caber. Em pé a moldura tem a proporção do mapa,
  // então nada muda.
  const [frameSize, setFrameSize] = useState({ w: 360, h: 509 });
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      // offsetWidth/Height são o tamanho do layout, sem o giro da
      // tela: com o jogo deitado na tela (telefone em pé), o
      // retângulo visível troca largura e altura e a folha do mapa
      // ficaria dimensionada errada.
      if (el.offsetWidth > 0 && el.offsetHeight > 0) {
        // Só muda o estado se o tamanho mudou de verdade: redesenho
        // à toa a cada aviso do observador pesa no celular.
        setFrameSize((prev) =>
          Math.abs(prev.w - el.offsetWidth) > 1 || Math.abs(prev.h - el.offsetHeight) > 1
            ? { w: el.offsetWidth, h: el.offsetHeight } : prev);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Campo deitado da arte do Yuri, cômodos separados peça por
  // peça: grade 24 x 15 casas na proporção da arte (sem esticar),
  // quadrados marrons exatamente nas casas jogáveis. A folha abre
  // mostrando a mansão inteira (contain); pinça/+/Focar aproximam.
  const planeW = Math.max(frameSize.w, frameSize.h * MAP_ASPECT);
  // Quadriculado alinhado: cada casa é 1/24 da largura da folha.
  // Destaque, casas acesas, pinos e peão são medidos por essa casa
  // — nunca maiores que ela — e borda/brilho/fonte encolhem com o
  // zoom para não engordar quando aproxima.
  const CELL_W = 100 / 24;
  const cellPx = (planeW * CELL_W) / 100;
  const thin = (px: number) => Math.max(0.7, Math.min(3, px / Math.max(scale, 0.4)));
  // Texto dentro da folha escalada: o tamanho final na tela é o que
  // importa (nome do cômodo legível no telefone, sem engordar no zoom).
  const labelPx = (ratio: number, min: number, max: number) =>
    Math.max(min, Math.min(max, cellPx * scale * ratio)) / Math.max(scale, 0.4);
  const planeH = planeW / MAP_ASPECT;
  // Escala 1 = cobrindo a área; a menor escala mostra a mansão toda.
  const containScale = Math.min(frameSize.w, frameSize.h * MAP_ASPECT) / planeW;
  // Câmera no outro jogador aproxima só um pouco (Yuri: mapa cortado
  // e pequeno no telefone) — dá para ver para onde ele vai sem
  // perder a mansão de vista.
  const focusScale = Math.max(1.02, Math.min(1.55, 1.7 * containScale));

  const myTurnDestino = !!st.me && st.phase === "turnos" && st.turnStep === "destino" && st.actorId === st.me.id;
  // Depois do dado, as casas alcançáveis acendem SOZINHAS (Yuri não
  // entendeu que tinha que tocar no peão e achou que não dava para
  // acessar os cômodos). Tocar no peão só apaga/acende de novo.
  useEffect(() => {
    setSelected(null);
    if (!(st.phase === "turnos" && st.turnStep === "destino")) { pendingMove.current = null; setWalkingTo(null); }
    setShowMoves(!!st.me && st.phase === "turnos" && st.turnStep === "destino" && st.actorId === st.me.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.moveRoll, st.actorId, st.turnStep, st.phase]);
  const myRoom = st.me ? st.players.find((x: S) => x.id === st.me.id)?.room : null;

  const tiles: S[] = st.tiles ?? [];
  const reach: S[] = myTurnDestino && showMoves ? (st.reachableTiles ?? []) : [];
  const reachByTile = new Map(reach.map((r: S) => [r.tile, r]));
  const roomCenters = useMemo(() => {
    const map = new Map<number, { x: number; y: number }>();
    for (const t of tiles) {
      const c = map.get(t.room) ?? { x: 0, y: 0, n: 0 } as S;
      c.x += t.x; c.y += t.y; c.n += 1;
      map.set(t.room, c);
    }
    for (const c of map.values()) { const v = c as S; v.x /= v.n; v.y /= v.n; }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.tiles]);
  const roomCenter = (room: number) => roomCenters.get(room) ?? { x: 50, y: 50 };

  const clampPan = (x: number, y: number, sc: number) => {
    const mx = Math.max(0, (planeW * sc - frameSize.w) / 2);
    const my = Math.max(0, (planeH * sc - frameSize.h) / 2);
    return {
      x: Math.max(-mx - (mx > 0 ? 24 : 0), Math.min(mx + (mx > 0 ? 24 : 0), x)),
      y: Math.max(-my - (my > 0 ? 24 : 0), Math.min(my + (my > 0 ? 24 : 0), y)),
    };
  };
  const zoomTo = (sc: number, px = 50, py = 50, mode?: string) => {
    if (mode) setViewMode(mode);
    const ns = Math.max(containScale, Math.min(3.2, sc));
    setScale(ns);
    if (ns <= containScale + 0.001) { setPan({ x: 0, y: 0 }); return; }
    setPan(clampPan((0.5 - px / 100) * planeW * ns, (0.5 - py / 100) * planeH * ns, ns));
  };
  // +/− e pinça mantêm o ponto que já está no centro da tela.
  const zoomStep = (factor: number) => {
    setViewMode("manual");
    setFocusedRoom(null);
    const ns = Math.max(containScale, Math.min(3.2, scale * factor));
    setScale(ns);
    setPan((p) => clampPan(p.x * (ns / scale), p.y * (ns / scale), ns));
  };

  const focusPlayer = st.me
    ? st.players.find((x: S) => x.id === st.me.id)
    : st.players.find((x: S) => x.id === st.actorId);
  // Focar = zoom no cômodo onde a pessoa está (Yuri: "focar
  // deixaria zoom no cômodo do jogo que ela está"): a câmera
  // enquadra o cômodo inteiro, com uma beirinha para ver as
  // passagens; tocar de novo volta e mostra o mapa todo.
  const [focusedRoom, setFocusedRoom] = useState<number | null>(null);
  // Cômodo pelo tile MOSTRADO (animação incluída), nunca pelo
  // room velho do estado — texto do cômodo errado no reteste.
  const focusRoomNow = focusPlayer
    ? (tiles[pawnTileOf(focusPlayer)]?.room ?? focusPlayer.room)
    : null;
  const zoomToRoom = () => {
    if (!focusPlayer || focusRoomNow === null) return;
    const def = roomDefsOrDefault(st.roomDefs)[focusRoomNow];
    if (!def) return;
    // Respiro de 3 casas em volta do cômodo (reteste 2b: o
    // Focar cortava peão na borda) — cômodo inteiro, peões
    // inteiros e etiqueta VOCÊ dentro do quadro.
    const roomW = (planeW * (def.w + 3)) / 24;
    const roomH = (planeH * (def.h + 3)) / 15;
    const sc = Math.min(frameSize.w / roomW, frameSize.h / roomH);
    zoomTo(sc, ((def.x + def.w / 2) / 24) * 100, ((def.y + def.h / 2) / 15) * 100, "foco");
    setFocusedRoom(focusRoomNow);
  };
  const focusOnCharacter = () => {
    if (focusedRoom !== null && focusedRoom === focusRoomNow) {
      setFocusedRoom(null);
      zoomTo(containScale, 50, 50, "todo");
      return;
    }
    zoomToRoom();
  };
  const toggleFollow = () => {
    const next = !follow;
    setFollow(next);
    try { localStorage.setItem("mansao-seguir-personagem", next ? "1" : "0"); } catch { /* ignore */ }
    if (next) zoomToRoom();
  };
  // Follow mode: when my turn arrives (and while my pawn walks), the
  // camera glides to my character. Manual zoom/drag still works and
  // is not fought until the turn or my house changes again.
  const myTileNow = st.me ? st.players.find((x: S) => x.id === st.me.id)?.tile : null;
  const focusScaleRef = useRef(focusScale);
  focusScaleRef.current = focusScale;
  useEffect(() => {
    if (!follow || !st.me || st.actorId !== st.me.id) return;
    const t = tiles[animTile ?? myTileNow];
    if (t) zoomTo(focusScaleRef.current, t.x, t.y);
    // Sem focusScale nas dependências: mudar o tamanho da moldura
    // não pode disparar zoom/redesenho em cascata.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [follow, st.actorId, myTileNow, animTile]);
  // Câmera no outro jogador (Yuri: "quando for a vez de outro
  // jogador deve focar a câmera nele, para onde ele vai, depois
  // volta a câmera normal"): na vez de outro, a câmera aproxima
  // nele e acompanha cada casa que ele anda; quando a vez dele
  // acaba, volta para a vista que estava antes (o normal). Na TV
  // vale para quem está jogando. Arrastar/zoom manual manda até
  // ele andar de novo.
  const actor = st.players.find((x: S) => x.id === st.actorId);
  const otherTurn = (st.phase === "turnos" || st.phase === "discussao" || st.phase === "descarte") && !!actor && (!st.me || actor.id !== st.me.id);
  const actorTile = actor ? (otherAnim[actor.id] ?? actor.tile) : undefined;
  const scaleRef = useRef(scale); scaleRef.current = scale;
  const panRef = useRef(pan); panRef.current = pan;
  const savedCamRef = useRef<{ scale: number; pan: { x: number; y: number } } | null>(null);
  const wasOtherRef = useRef(false);
  const [camOnOther, setCamOnOther] = useState(false);
  useEffect(() => {
    if (viewModeRef.current === "todo" || viewModeRef.current === "manual") {
      setCamOnOther(false); wasOtherRef.current = otherTurn; return;
    }
    if (otherTurn && actor) {
      if (!wasOtherRef.current) {
        // A vista "normal" para onde a câmera volta é a mansão
        // inteira (reteste 31/12: o zoom do Focar persistia pelos
        // turnos seguintes, com rótulos cortados nas bordas).
        savedCamRef.current = { scale: containScale, pan: { x: 0, y: 0 } };
        setFocusedRoom(null);
      }
      const t = tiles[actorTile];
      if (t) {
        zoomTo(Math.max(focusScaleRef.current, Math.min(scaleRef.current, 2.2)), t.x, t.y);
        setCamOnOther(true);
      }
    } else if (wasOtherRef.current) {
      setCamOnOther(false);
      // Voltou a minha vez e o "Seguindo" está ligado: a câmera
      // normal é no meu personagem (efeito acima cuida disso).
      const myTurnNow = !!st.me && st.actorId === st.me.id && st.phase === "turnos";
      if (!(myTurnNow && follow) && savedCamRef.current) {
        setScale(savedCamRef.current.scale);
        setPan(savedCamRef.current.pan);
      }
      savedCamRef.current = null;
    }
    wasOtherRef.current = otherTurn;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [otherTurn, st.actorId, actorTile, frameSize.w, frameSize.h]);
  // Na minha vez de escolher a casa, a câmera volta para a mansão
  // inteira (print do Yuri: mapa cortado na vez dele) — só o
  // "Seguindo" ligado mantém a aproximação no meu personagem.
  useEffect(() => {
    if (myTurnDestino && !follow && viewModeRef.current !== "manual" && viewModeRef.current !== "foco") { setScale(containScale); setPan({ x: 0, y: 0 }); setFocusedRoom(null); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myTurnDestino, follow, containScale]);
  // Zoom manual/Focar vale só na cena atual: trocou a vez, a fase
  // ou a rodada, a câmera volta para a mansão inteira (só o
  // "Seguindo" ligado mantém a aproximação; na vez de outro quem
  // manda é a câmera nele, acima, e ela também volta ao normal).
  useEffect(() => {
    if (follow || otherTurn) return;
    if (viewModeRef.current !== "auto") return;
    setScale(containScale); setPan({ x: 0, y: 0 }); setFocusedRoom(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.actorId, st.phase, st.round, follow, otherTurn]);
  const boardInitRef = useRef(false);
  useEffect(() => {
    if (boardInitRef.current) return;
    if (frameSize.w === 360 && frameSize.h === 509) return;
    boardInitRef.current = true;
    if (viewModeRef.current === "manual") {
      try {
        const saved = JSON.parse(localStorage.getItem("mansao-mapa-manual") || "null");
        if (saved && typeof saved.scale === "number") {
          const ns = Math.max(containScale, Math.min(3.2, saved.scale));
          setScale(ns); setPan(clampPan(saved.x || 0, saved.y || 0, ns)); return;
        }
      } catch { /* ignore */ }
    }
    if (viewModeRef.current === "foco") { zoomToRoom(); return; }
    setScale(containScale);
    setPan({ x: 0, y: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frameSize]);
  useEffect(() => {
    if (viewMode !== "manual") return;
    try { localStorage.setItem("mansao-mapa-manual", JSON.stringify({ scale, x: pan.x, y: pan.y })); } catch { /* ignore */ }
  }, [viewMode, scale, pan]);
  // Virar o telefone muda a área do mapa: nunca deixar a folha menor
  // que a moldura com preto em volta sem o jogador pedir (⌂).
  useEffect(() => {
    if (scale < containScale - 0.001) { setScale(containScale); setPan({ x: 0, y: 0 }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [containScale]);

  // Andar nunca pode travar a partida: a animação do peão tem
  // prazo e vigia. Se o celular dormir, a tela trocar ou um
  // temporizador atrasar, o movimento é enviado do mesmo jeito —
  // e se a mesa não confirmar, as casas acendem de novo para tocar.
  const moveTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const flushMove = () => {
    const pending = pendingMove.current;
    if (!pending || pending.sent) return;
    pending.sent = true;
    moveTimers.current.forEach(clearTimeout);
    moveTimers.current = [];
    // O peão FICA na casa de destino esperando a mesa confirmar:
    // apagar a animação aqui fazia ele voltar ao lugar antigo e
    // andar de novo quando a confirmação chegava (Yuri).
    setAnimTile(pending.tile);
    onMove(pending.tile);
  };
  const flushMoveRef = useRef(flushMove);
  flushMoveRef.current = flushMove;
  useEffect(() => () => { flushMoveRef.current(); }, []);
  // Mesa confirmou a casa nova: a animação acaba ali, uma vez só,
  // sem voltar e sem andar de novo.
  useEffect(() => {
    const pending = pendingMove.current;
    if (pending?.sent && myTileNow === pending.tile) {
      pendingMove.current = null;
      setAnimTile(null);
    }
  }, [myTileNow]);
  const confirmMove = () => {
    if (!selected || isPresentationBusy() || st.presentationHold) return;
    const path: number[] = selected.path ?? [selected.tile];
    const dest = selected.tile;
    setWalkingTo(st.rooms[tiles[dest]?.room] ?? null);
    setSelected(null); setShowMoves(false);
    pendingMove.current = { tile: dest, sent: false };
    // Andar casa a casa é etapa da fila única: nenhum botão,
    // robô ou fala entra no meio do caminho; a confirmação do
    // movimento só sai quando o peão chega.
    void enqueuePresentation({
      key: `peao-meu:${dest}:${Date.now()}`,
      label: "seu peão andando casa a casa",
      kind: "peao",
      expectedMs: path.length * 330 + 1200,
      run: async (ctl) => {
        setAnimTile(path[0] ?? dest);
        for (let i = 1; i < path.length; i++) {
          await ctl.sleep(330);
          if (ctl.skipped) break;
          setAnimTile(path[i] ?? dest);
        }
        setAnimTile(dest);
        flushMove();
        await ctl.sleep(250);
        return true;
      },
    });
    // Se depois disso ainda é minha vez de escolher casa (a mesa
    // não confirmou), as casas voltam a acender sozinhas.
    moveTimers.current.push(setTimeout(() => {
      if (pendingMove.current?.tile === dest && pendingMove.current && !pendingMove.current.sent) setShowMoves(true);
      else if (pendingMove.current?.tile === dest && myTileNow !== dest) {
        // A mesa não confirmou: libera para escolher de novo.
        pendingMove.current = null;
        setAnimTile(null);
        setWalkingTo(null);
        setShowMoves(true);
      }
    }, path.length * 330 + 4000));
  };

  // Peão dos outros andando casa a casa (Yuri): primeiro o dado
  // é mostrado (holdPawnAnim segura o peão onde estava enquanto
  // a cena do dado/Evento/carta está na tela), depois a peça se
  // move visível pelo caminho, com a câmera acompanhando, e só
  // então vem o próximo jogador. Nada de teleportar atrás do dado.
  const shownTilesRef = useRef<Record<string, number>>({});
  const otherAnimTimers = useRef<Record<string, ReturnType<typeof setTimeout>[]>>({});
  const otherAnimTarget = useRef<Record<string, number>>({});
  const tilesKey = tiles.map((t: S) => `${t.c},${t.r},${t.off ? 1 : 0}`).join(";");
  const playersTileKey = st.players.map((p: S) => `${p.id}:${p.tile}`).join(";");
  useEffect(() => {
    const shown = shownTilesRef.current;
    for (const p of st.players) {
      if (shown[p.id] === undefined) shown[p.id] = p.tile;
    }
    if (holdPawnAnim) return;
    const byCell = new Map(tiles.filter((t: S) => !t.off).map((t: S) => [`${t.c},${t.r}`, t.id]));
    const pathBetween = (from: number, to: number): number[] | null => {
      if (from === to) return [from];
      const prev = new Map<number, number | null>([[from, null]]);
      const queue = [from];
      while (queue.length) {
        const cur = queue.shift() as number;
        if (cur === to) break;
        const cell = tiles[cur];
        if (!cell) continue;
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const n = byCell.get(`${cell.c + (dc ?? 0)},${cell.r + (dr ?? 0)}`);
          if (n !== undefined && !prev.has(n)) { prev.set(n, cur); queue.push(n); }
        }
      }
      if (!prev.has(to)) return null;
      const path: number[] = [];
      let cur: number | null = to;
      while (cur !== null) { path.unshift(cur); cur = prev.get(cur) ?? null; }
      return path;
    };
    for (const p of st.players) {
      const mine = !!st.me && p.id === st.me.id;
      // Meu peão já anda uma vez só, casa a casa, na confirmação do
      // movimento (animTile). Sem isto, quando a mesa confirmava a
      // casa nova, este efeito animava o caminho DE NOVO como se
      // fosse outro jogador (Yuri: personagens se movendo duas
      // vezes, caminho repetindo a animação).
      if (mine) { shown[p.id] = p.tile; continue; }
      const from = shown[p.id] ?? p.tile;
      if (from === p.tile) { delete otherAnimTarget.current[p.id]; continue; }
      // Já andando para esta casa: não reinicia o caminho (a cena
      // do dado/carta abre e fecha no meio e disparava de novo).
      if (otherAnimTarget.current[p.id] === p.tile) continue;
      otherAnimTarget.current[p.id] = p.tile;
      (otherAnimTimers.current[p.id] ?? []).forEach(clearTimeout);
      const path = pathBetween(from, p.tile);
      if (!path || path.length < 2) {
        shown[p.id] = p.tile;
        setOtherAnim((prev) => ({ ...prev, [p.id]: p.tile }));
        continue;
      }
      // Casa a casa, uma de cada vez, para todo mundo ver para
      // onde ele foi — como etapa da fila única: se uma fala ou
      // cena está na frente, o peão espera a vez dele.
      const walkPath = path;
      const walkDest = p.tile;
      void enqueuePresentation({
        key: `peao:${p.id}:${from}->${walkDest}:${st.seq ?? 0}`,
        label: `peão de ${p.name} andando casa a casa`,
        kind: "peao",
        priority: presentationPriority,
        expectedMs: walkPath.length * 420 + 1000,
        run: async (ctl) => {
          ctl.onCancel(() => {
            shownTilesRef.current[p.id] = walkDest;
            setOtherAnim((prev) => ({ ...prev, [p.id]: walkDest }));
          });
          for (const tileId of walkPath.slice(1)) {
            await ctl.sleep(420);
            if (ctl.skipped) break;
            shownTilesRef.current[p.id] = tileId;
            setOtherAnim((prev) => ({ ...prev, [p.id]: tileId }));
          }
          return true;
        },
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playersTileKey, holdPawnAnim, tilesKey]);
  useEffect(() => () => {
    Object.values(otherAnimTimers.current).flat().forEach(clearTimeout);
  }, []);
  const pawnTile = (p: S) => (st.me && p.id === st.me.id && animTile !== null
    ? animTile
    : (otherAnim[p.id] ?? p.tile));
  // Peões do MESMO cômodo lado a lado (reteste oficial 2b: dois
  // no Hall afastados na diagonal, um sobre a área de outro
  // cômodo; Helena/Rafael longe no Pátio). Parados no mesmo
  // cômodo, eles se juntam em casas marrons VIZINHAS dentro do
  // cômodo certo — mesma fileira quando cabe — sem mudar a casa
  // de verdade de ninguém no motor (dado continua exato). Quem
  // está andando casa a casa, e o grupo de quem está escolhendo
  // destino, ficam nas casas reais até parar.
  const displayTileById = (() => {
    const map = new Map<string, number>();
    for (const p of st.players) map.set(p.id, pawnTile(p));
    const byRoom = new Map<number, S[]>();
    for (const p of st.players) {
      const t = tiles[pawnTile(p)];
      if (!t) continue;
      const list = byRoom.get(t.room) ?? [];
      list.push(p);
      byRoom.set(t.room, list);
    }
    for (const [room, group] of byRoom) {
      if (group.length < 2) continue;
      const walking = group.some((p: S) => pawnTile(p) !== p.tile);
      const choosing = st.phase === "turnos" && st.turnStep === "destino"
        && group.some((p: S) => p.id === st.actorId);
      if (walking || choosing) continue;
      const roomTiles = tiles.filter((t: S) => t.room === room && !t.off);
      if (roomTiles.length < 2) continue;
      const cx = group.reduce((n: number, p: S) => n + (tiles[pawnTile(p)]?.c ?? 0), 0) / group.length;
      const cy = group.reduce((n: number, p: S) => n + (tiles[pawnTile(p)]?.r ?? 0), 0) / group.length;
      // Fileira contínua de casas marrons do cômodo, a mais
      // perto de onde o grupo já está.
      const rows = new Map<number, S[]>();
      for (const t of roomTiles) {
        const list = rows.get(t.r) ?? [];
        list.push(t);
        rows.set(t.r, list);
      }
      let bestRun: S[] | null = null;
      let bestScore = Infinity;
      for (const [r, list] of rows) {
        const sorted = [...list].sort((a: S, b: S) => a.c - b.c);
        for (let i = 0; i < sorted.length; i++) {
          const run = [sorted[i]];
          for (let j = i + 1; j < sorted.length && run.length < group.length; j++) {
            if (sorted[j].c === run[run.length - 1].c + 1) run.push(sorted[j]);
            else break;
          }
          if (run.length < Math.min(group.length, sorted.length)) continue;
          const mid = run.reduce((n: number, t: S) => n + t.c, 0) / run.length;
          const score = Math.abs(mid - cx) + Math.abs(r - cy) * 2.2
            + (group.length - run.length) * 6;
          if (score < bestScore) { bestScore = score; bestRun = run; }
        }
      }
      let spots: S[] = bestRun ?? [];
      if (spots.length < group.length) {
        const used = new Set(spots.map((t: S) => t.id));
        const rest = roomTiles
          .filter((t: S) => !used.has(t.id))
          .sort((a: S, b: S) =>
            (Math.abs(a.c - cx) + Math.abs(a.r - cy) * 2.2)
            - (Math.abs(b.c - cx) + Math.abs(b.r - cy) * 2.2));
        spots = [...spots, ...rest].slice(0, group.length);
      }
      const orderedGroup = [...group].sort((a: S, b: S) =>
        ((tiles[pawnTile(a)]?.c ?? 0) - (tiles[pawnTile(b)]?.c ?? 0))
        || String(a.name).localeCompare(String(b.name)));
      const orderedSpots = [...spots].sort((a: S, b: S) => (a.r - b.r) || (a.c - b.c));
      orderedGroup.forEach((p: S, i: number) => {
        const spot = orderedSpots[i];
        if (spot) map.set(p.id, spot.id);
      });
    }
    return map;
  })();
  const displayTile = (p: S) => displayTileById.get(p.id) ?? pawnTile(p);
  // The pawn whose brown house blinks: mine on the phone, the current
  // player's on the TV (same public markings on both).
  const markerPlayer = st.me
    ? st.players.find((x: S) => x.id === st.me.id)
    : st.players.find((x: S) => x.id === st.actorId);
  const markerTile = markerPlayer ? tiles[displayTile(markerPlayer)] : null;
  // Referência de foco (Yuri fica perdido): onde estou, quem está
  // perto (mesmo cômodo) e para quais cômodos o dado alcança.
  const focusRoomName = focusRoomNow !== null ? st.rooms[focusRoomNow] : null;
  const nearby = focusPlayer
    ? st.players.filter((x: S) => x.id !== focusPlayer.id
        && (tiles[pawnTile(x)]?.room ?? x.room) === focusRoomNow)
    : [];
  const reachRooms = myTurnDestino
    ? [...new Set(reach.map((r: S) => tiles[r.tile]?.room).filter((r: S) => r !== undefined && r !== myRoom))]
        .map((r: S) => st.rooms[r as number])
    : [];
  const viewRect = {
    left: (0.5 + (-frameSize.w / 2 - pan.x) / (planeW * scale)) * 100,
    top: (0.5 + (-frameSize.h / 2 - pan.y) / (planeH * scale)) * 100,
    width: (frameSize.w / (planeW * scale)) * 100,
    height: (frameSize.h / (planeH * scale)) * 100,
  };

  return (
    <section aria-label="Mapa da mansão — casas marrons" className="board-section relative flex min-h-0 flex-col">
      <div ref={wrapRef} className={`board-frame relative mx-auto aspect-[209/100] ${tv ? "w-[min(100%,calc(676.8px*209/100))]" : "w-[min(100%,calc(518.4px*209/100))]"} touch-none select-none overflow-hidden border-2 bg-[#23401c] shadow-[inset_0_0_60px_rgba(0,0,0,.5)]`}
        onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y, moved: false }; }}
        onPointerMove={(e) => {
          if (pinch.current) return;
          const d = drag.current;
          if (!d) return;
          const sx = e.clientX - d.x, sy = e.clientY - d.y;
          // Jogo deitado na tela (telefone em pé): o dedo anda nos
          // eixos da tela, o mapa anda nos eixos dele, girados 90°.
          // Sem converter, arrastar para um lado moveria para outro.
          const stageEl = wrapRef.current?.closest(".stage") as HTMLElement | null;
          const rotated = stageEl?.dataset.stagePortrait === "1";
          const stageScale = Number(stageEl?.dataset.stageScale) || 1;
          const dx = (rotated ? sy : sx) / stageScale, dy = (rotated ? -sx : sy) / stageScale;
          if (scale > containScale + 0.001 && Math.abs(sx) + Math.abs(sy) > 16) d.moved = true;
          if (d.moved && scale > containScale + 0.001) { if (viewModeRef.current !== "manual") setViewMode("manual"); setPan(clampPan(d.panX + dx, d.panY + dy, scale)); }
        }}
        onPointerUp={() => { setTimeout(() => { drag.current = null; }, 0); }}
        onTouchMove={(e) => {
          if (e.touches.length === 2) {
            const [a, b] = [e.touches[0]!, e.touches[1]!];
            const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
            if (!pinch.current) pinch.current = { dist, scale };
            else zoomStep((pinch.current.scale * (dist / pinch.current.dist)) / scale);
          }
        }}
        onTouchEnd={() => { pinch.current = null; }}
      >
        {/* Fundo da moldura: a própria mansão desfocada e escurecida
            preenche a área inteira do mapa (desenho do Yuri) — a
            folha jogável por cima mostra a mansão toda, sem faixa
            preta/verde dos lados. */}
        <MansionBoardArt slice rooms={st.roomDefs} className="board-backdrop pointer-events-none absolute inset-0" />
        <div className="board-plane absolute left-1/2 top-1/2" style={{
          width: planeW, height: planeH, marginLeft: -planeW / 2, marginTop: -planeH / 2,
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})`,
          transition: drag.current ? "none" : "transform .65s cubic-bezier(.22,.8,.3,1)",
        }}>
          <div role="img" aria-label="Campo da mansão vista de cima: cômodos mobiliados, hall com escada, pátio com fonte e o caminho de quadrados marrons que são as casas do tabuleiro"
            className="absolute inset-0">
            <MansionBoardArt tiles={tiles} rooms={st.roomDefs} className="h-full w-full" />
          </div>
          {/* room labels + crime + proofs + secret doors */}
          {st.rooms.map((roomName: string, room: number) => {
            // Placa do cômodo colada no topo da peça, pequena
            // (reteste 31/12: peão da Sala de Estar/Banheiro em
            // cima do rótulo, com a casa marrom parecendo vazia):
            // a placa fica acima da fileira de cima das casas e
            // nunca embaixo do peão. Cômodo removido não tem placa.
            const def = roomDefsOrDefault(st.roomDefs)[room];
            if (!def || def.removed) return null;
            const c = { x: ((def.x + def.w / 2) / 24) * 100, y: ((def.y + 0.27) / 15) * 100 };
            const proofs = st.proofsOnBoard.filter((pr: S) => pr.room === room);
            // Entrar no cômodo pelo nome: se alguma casa acesa fica
            // dentro dele, tocar no nome escolhe a casa mais perto.
            const enterHere = myTurnDestino && showMoves && room !== myRoom
              ? reach.filter((r: S) => tiles[r.tile]?.room === room).sort((a: S, b: S) => a.dist - b.dist)[0]
              : null;
            return (
              <span key={room} className="absolute z-10 -translate-x-1/2 -translate-y-1/2 text-center" style={{ left: `${c.x}%`, top: `${c.y}%` }}>
                {enterHere ? (
                  <button type="button" onClick={() => { if (!drag.current?.moved) setSelected(enterHere); }}
                    aria-label={`Entrar em ${roomName}: ${enterHere.dist} passo(s) pelas casas marrons`}
                    className="room-label block min-h-0 whitespace-nowrap rounded-md border-2 border-[#7be495] bg-[#0a1f10]/90 px-1.5 py-0.5 font-display font-black uppercase leading-tight tracking-widest text-[#c8ffd8]"
                    style={{ fontSize: labelPx(0.42, 7, 10.5), borderWidth: thin(2) }}>
                    {roomName}
                  </button>
                ) : (
                  <span className="room-label pointer-events-none block whitespace-nowrap rounded-md border border-[#c9a227]/70 bg-[#120b05]/85 px-1.5 py-0.5 font-display font-black uppercase leading-tight tracking-widest text-[#f3e5c3] shadow-[0_2px_8px_rgba(0,0,0,.8)]" style={{ fontSize: labelPx(0.42, 7, 10.5) }}>
                    {st.crimeRoom === room ? "🩸 " : ""}{roomName}
                  </span>
                )}
                {proofs.map((pr: S) => (
                  <span key={pr.id} className="minimap-dot-pulse mt-0.5 block rounded border border-[#c9a227] bg-[#241a08]/90 px-1 font-bold leading-tight text-[#ffd94d]" style={{ fontSize: labelPx(0.42, 7, 10.5), borderWidth: thin(1.5) }}>
                    🔎 pista
                  </span>
                ))}
              </span>
            );
          })}
          {/* clue markers: a gently pulsing pin where a hidden proof
              waits — shows only that there is a clue to investigate,
              never which proof it is or its dice value. The pin leaves
              the board as soon as the proof is found/carried/delivered
              (proofsOnBoard only carries hidden proofs). */}
          {st.proofsOnBoard.map((pr: S) => {
            const c = roomCenter(pr.room);
            const sameRoom = st.proofsOnBoard.filter((x: S) => x.room === pr.room);
            const idx = sameRoom.findIndex((x: S) => x.id === pr.id);
            return (
              <span key={pr.id} role="img"
                aria-label={`Pista escondida em ${st.rooms[pr.room]} — investigue`}
                className="layout-clue clue-pulse pointer-events-none absolute z-20 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 bg-transparent"
                style={{ left: `${c.x + 3.4 + idx * 3.2}%`, top: `${c.y - 1.6}%`, width: `${CELL_W}%`, aspectRatio: "1.305", fontSize: labelPx(0.62, 10, 18), borderWidth: thin(2), ["--pulse-glow" as S]: "0px" }}>
                🔎
              </span>
            );
          })}
          <svg className="pointer-events-none absolute inset-0 z-10 h-full w-full" viewBox="0 0 100 62.5" preserveAspectRatio="none" aria-hidden>
            {selected?.path?.length > 1 && (
              <polyline fill="none" stroke="#ffd94d" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round"
                points={selected.path.map((t: number) => `${tiles[t]?.x},${(tiles[t]?.y ?? 0) * 0.625}`).join(" ")} />
            )}
          </svg>
          {/* my pawn's brown house, blinking in my colour (the current
              player's house on the TV), under the figurine so it never
              hides the pawn or blocks its tap. */}
          {markerPlayer && markerTile && (
            <span aria-hidden
              className="tile-blink pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-1/2 rounded-[14%] border-solid bg-transparent"
              style={{
                left: `${markerTile.x}%`, top: `${markerTile.y}%`, width: `${CELL_W}%`, aspectRatio: "1.305",
                borderColor: markerPlayer.color, borderWidth: thin(2.6),
                ["--blink" as S]: markerPlayer.color,
                ["--blink-spread" as S]: "0px",
                ["--blink-glow" as S]: "0px",
              }} />
          )}
          {/* brown houses */}
          {tiles.map((t: S) => {
            const r = reachByTile.get(t.id);
            const isSel = selected?.tile === t.id;
            if (!r && !isSel) return null;
            // Só contorno (Yuri): quadrado transparente para enxergar
            // o mapa. Contorno verde = casa dentro de outro cômodo,
            // caminho livre pelos quadrados de dentro.
            const entersRoom = myRoom !== null && myRoom !== undefined && t.room !== myRoom;
            return (
              <button key={t.id} type="button"
                aria-label={entersRoom
                  ? `Destino a exatamente ${r?.dist ?? 0} casa(s) do dado, entrar em ${st.rooms[t.room]}`
                  : `Destino a exatamente ${r?.dist ?? 0} casa(s) do dado, em ${st.rooms[t.room]}`}
                onClick={() => { if (!drag.current?.moved) setSelected(r); }}
                className={`layout-house absolute z-[20] flex min-h-0 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-[14%] border-solid bg-transparent font-display font-black ${isSel ? "layout-house-sel" : entersRoom ? "layout-house-room" : ""}`}
                style={{ left: `${t.x}%`, top: `${t.y}%`, width: `${CELL_W}%`, aspectRatio: "1.305", fontSize: labelPx(0.58, 10, 17), borderWidth: `calc(${thin(isSel ? 3.4 : 2.2)}px * var(--house-width, 2.2) / 2.2)`, textShadow: "0 1px 3px rgba(0,0,0,.95), 0 0 6px rgba(0,0,0,.8)" }}>
                {r?.dist === 0 ? "•" : r?.dist}
              </button>
            );
          })}
          {/* Só o número final do dado nos destinos (Yuri):
              nada de 1, 2, 3, 4, 5 pelo caminho. */}
          {/* pawns */}
          {st.players.map((p: S, idx: number) => {
            const t = tiles[displayTile(p)];
            if (!t) return null;
            const sameTile = st.players.filter((x: S) => displayTile(x) === displayTile(p));
            const pos = sameTile.findIndex((x: S) => x.id === p.id);
            const mine = !!st.me && p.id === st.me.id;
            // Peão EXATAMENTE em cima da casa marrom (Yuri: às
            // vezes ficava pra fora, bugado; reteste 31/12: dois
            // na mesma casa, nenhum centrado). Sozinho, o peão fica
            // no centro exato do quadrado. Dividindo a casa, o
            // GRUPO fica centrado no quadrado marrom: os peões se
            // juntam em volta do centro (par lado a lado, trio em
            // triângulo, quatro nos cantos do quadrado), cada
            // figura inteira dentro da casa — ninguém encosta na
            // borda nem fica jogado para fora, em nenhum cômodo.
            // Reteste 31/12 (4 na mesma casa): só um se distinguia
            // e o clique ficava coberto — cada botão era a casa
            // INTEIRA com área de toque gigante por cima dos
            // outros. Agora cada peão tem só o seu quadrante da
            // casa (toque não cobre o vizinho), a figura é maior,
            // com contorno claro e selo com a letra na cor dele:
            // dá para contar e reconhecer todos na mesma casa.
            const cellH = 100 / 15;
            const n = sameTile.length;
            const cols = n <= 1 ? 1 : n <= 4 ? 2 : Math.ceil(Math.sqrt(n));
            const rows = n <= 2 ? 1 : n <= 4 ? 2 : Math.ceil(n / cols);
            // Posições em fração da casa, a partir do centro dela.
            const spots: [number, number][] =
              n <= 1 ? [[0, 0]]
              : n === 2 ? [[-0.24, 0], [0.24, 0]]
              : n === 3 ? [[-0.25, -0.24], [0.25, -0.24], [0, 0.25]]
              : n === 4 ? [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]]
              : Array.from({ length: n }, (_, i) => [
                  ((i % cols) - (cols - 1) / 2) * (0.76 / cols),
                  (Math.floor(i / cols) - (rows - 1) / 2) * (0.76 / rows),
                ] as [number, number]);
            const [fx = 0, fy = 0] = spots[pos] ?? [0, 0];
            const offX = fx * CELL_W;
            const offY = fy * cellH;
            // Altura da figura (% da casa): sozinho quase enche o
            // quadrado marrom; dividindo, continua grande o
            // bastante para reconhecer cor e letra, sem sair da
            // casa (4 peões: figura de metade da casa, encostando
            // no vizinho sem cobrir a cabeça dele).
            // Cluster em casas vizinhas sem zoom (reteste 31/12:
            // peões/rótulos se sobrepunham e não dava para
            // distinguir): vizinho a 1 casa = figura menor, selo
            // de letra grande na base e VOCÊ dentro da própria
            // casa, sem invadir a casa de cima.
            const nearCluster = st.players.some((x: S) => {
              if (x.id === p.id) return false;
              const xt = tiles[displayTile(x)];
              return !!xt && Math.abs(xt.c - t.c) <= 1 && Math.abs(xt.r - t.r) <= 1;
            });
            const figBase = n <= 1 ? 82 : n === 2 ? 68 : n === 3 ? 50 : n === 4 ? 50 : n <= 6 ? 42 : 34;
            const figPct = nearCluster && n <= 1 ? Math.min(figBase, 62) : mine && n <= 1 ? Math.min(figBase, 70) : figBase;
            // Botão = só o quadrante do peão na casa dividida
            // (sozinho, a casa inteira): nenhum toque cobre o
            // peão do lado, e o meu fica por cima para o toque
            // de ver as direções nunca ficar escondido.
            const subW = CELL_W / cols;
            const subH = cellH / rows;
            const crowded = n >= 2;
            return (
              <button key={p.id} type="button"
                aria-label={mine && myTurnDestino ? `Seu peão em ${st.rooms[t.room ?? p.room]} — toque para ver todas as direções do dado ${st.moveRoll}` : `Peão de ${p.name}${p.personality ? `, ${p.personality},` : ""} em ${st.rooms[t.room ?? p.room]}`}
                data-pawn-name={p.name} data-pawn-room={st.rooms[t.room ?? p.room]}
                data-pawn-cell={`${t.c},${t.r}`}
                onClick={() => { if (mine && myTurnDestino && !drag.current?.moved) { setShowMoves(!showMoves); setSelected(null); } }}
                className="absolute flex min-h-0 -translate-x-1/2 -translate-y-1/2 items-center justify-center bg-transparent"
                style={{
                  left: `${t.x + offX}%`, top: `${t.y + offY}%`,
                  width: `${subW}%`, height: `${subH}%`,
                  // Peão SEMPRE na frente: rótulo do cômodo (z-10),
                  // pista/contorno/casa acesa (z-20) nunca cobrem
                  // a figura (teste 02/01: peões atrás dos rótulos
                  // e uns atrás dos outros no mapa inteiro).
                  zIndex: 70 + idx + (mine ? 12 : 0),
                  transition: "left .32s ease, top .32s ease, width .32s ease, height .32s ease",
                }}>
                {!crowded && <span aria-hidden className="pointer-events-none absolute -inset-[12%]" />}
                <span className="relative block"
                  style={{
                    // Na casa dividida a altura é medida na casa
                    // inteira (o botão é só o quadrante).
                    height: crowded
                      ? `min(${Math.min(figPct * rows, 100)}%, calc(${Math.min(figPct * rows, 100)}% * var(--layout-pawn-scale, 1)))`
                      : `min(${figPct}%, calc(${figPct}% * var(--layout-pawn-scale, 1)))`,
                    filter: crowded ? "drop-shadow(0 0 1.6px rgba(255,248,225,.95)) drop-shadow(0 2px 2px rgba(0,0,0,.6))" : undefined,
                  }}>
                  {/* Uma inicial só (reteste: selo + letra na base
                      confundiam no peão lotado): com selo, a base
                      fica limpa. */}
                  <PawnFigure color={p.color}
                    className="relative mx-auto block h-full w-auto" style={{ transform: "none" }} />
                  {/* Selo com a letra SEMPRE (teste 02/01: Helena
                      virou peão genérico verde sem letra quando
                      estava sozinha longe dos outros). */}
                  {true && (
                    <span aria-hidden className="pawn-letter-badge"
                      style={{
                        background: p.color,
                        fontSize: labelPx(0.4, 8.5, 14),
                        borderWidth: thin(1.6),
                      }}>
                      {p.name.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  {p.jailed && <span aria-hidden className="absolute right-0 top-0 text-[9px] leading-none">⛓</span>}
                  {mine && (
                    // Etiqueta ACIMA da figura, sem cobrir a cabeça
                    // do peão (reteste 31/12: no mapa inteiro o
                    // VOCÊ escondia o peão próprio — o deslocamento
                    // em px não acompanhava o zoom da folha).
                    <span aria-hidden className={`board-you-label ${crowded && fy < 0 ? "board-you-label-below" : ""}`}
                      style={{ fontSize: labelPx(0.34, 7.5, 10), ["--you-shift" as S]: t.x < 9 ? "-18%" : t.x > 91 ? "-82%" : "-50%" }}>
                      {crowded && fy < 0 ? "▲ VOCÊ" : "VOCÊ ▼"}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
        {/* Minimapa só quando a câmera aproxima (reteste 31/12:
            com a mansão inteira na tela ele cobria a Cozinha à
            toa). Aproximou, ele aparece pequeno no canto para
            saber onde está e tocar para pular. */}
        {scale > containScale + 0.02 && (
        <div aria-label="Mini mapa da mansão" className="board-minimap board-minimap-zoomed absolute bottom-2 left-2 z-40 overflow-hidden rounded-lg border-2 border-[#c9a227] bg-black/60 shadow-lg">
          <div className="relative aspect-[209/100] w-full">
            <MansionBoardArt tiles={tiles} rooms={st.roomDefs} className="absolute inset-0 h-full w-full" />
            {reach.map((r: S) => {
              const t = tiles[r.tile];
              return t ? <span key={r.tile} aria-hidden className="absolute h-[7px] w-[7px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#ffd94d] shadow-[0_0_5px_#ffd94d]" style={{ left: `${t.x}%`, top: `${t.y}%` }} /> : null;
            })}
            {/* minimap markings: clues, secret doors, my blinking house */}
            {st.proofsOnBoard.map((pr: S) => {
              const c = roomCenter(pr.room);
              return <span key={pr.id} aria-hidden className="minimap-dot-pulse absolute h-[8px] w-[8px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#241a08] bg-[#ffd94d] shadow-[0_0_6px_#ffd94d]" style={{ left: `${c.x}%`, top: `${c.y}%` }} />;
            })}
            {st.players.map((p: S) => {
              const t = tiles[displayTile(p)];
              const isMarker = !!markerPlayer && p.id === markerPlayer.id;
              return t ? (
                <span key={p.id} aria-hidden className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-[2px] border ${isMarker ? "minimap-blink z-10 h-[8px] w-[8px] border-2 border-[#ffd94d]" : "h-[6px] w-[6px] border-white/80"}`} style={{ left: `${t.x}%`, top: `${t.y}%`, background: p.color }} />
              ) : null;
            })}
            <span aria-hidden className="board-minimap-view" style={{
              left: `${Math.max(0, viewRect.left)}%`, top: `${Math.max(0, viewRect.top)}%`,
              width: `${Math.min(100, viewRect.width)}%`, height: `${Math.min(100, viewRect.height)}%`,
            }} />
            <button type="button" aria-label="Mini mapa: tocar para aproximar nesse ponto do mapa"
              className="absolute inset-0 h-full w-full"
              onClick={(e) => {
                const rect = (e.currentTarget as HTMLButtonElement).getBoundingClientRect();
                // Com o jogo girado na tela, o retângulo visível tem
                // os eixos trocados: converter o toque para os eixos
                // do mapa, senão o zoom pula para o canto errado.
                const rotated = (wrapRef.current?.closest(".stage") as HTMLElement | null)?.dataset.stagePortrait === "1";
                const px = rotated
                  ? ((e.clientY - rect.top) / rect.height) * 100
                  : ((e.clientX - rect.left) / rect.width) * 100;
                const py = rotated
                  ? ((rect.right - e.clientX) / rect.width) * 100
                  : ((e.clientY - rect.top) / rect.height) * 100;
                setFocusedRoom(null);
                zoomTo(Math.max(1.4, focusScale), px, py, "manual");
              }} />
          </div>
        </div>
        )}
      </div>
      {/* Barra embaixo do mapa (reteste 31/12): onde estou, aviso
          do dado/destino, Focar/Mapa todo, Seguir e zoom ficam
          FORA do mapa — nada cobre Biblioteca, Cozinha, destino,
          peão nem a fileira de baixo das casas. Na TV a barra
          some (o mapa é a tela). */}
      {!tv && (
      <div className={`board-footer ${selected ? "board-footer-selected" : ""}`}>
        <div role="status" className="board-focus-chip">
          {camOnOther && actor
            ? <>🎥 Vez de <strong>{actor.name}</strong> em {st.rooms[tiles[pawnTile(actor)]?.room ?? actor.room]}</>
            : focusPlayer && focusRoomName
              ? <>📍 {st.me && focusPlayer.id === st.me.id ? "Você está" : `${focusPlayer.name} está`} em <strong>{focusRoomName}</strong>
                  {nearby.length > 0 && !myTurnDestino && <> · perto: {nearby.map((x: S) => x.name).join(", ")}</>}
                  {myTurnDestino && reachRooms.length > 0 && <> · alcança: <span className="board-focus-reach">{reachRooms.join(", ")}</span></>}
                </>
              : <>📍 Mapa da mansão</>}
        </div>
        <div className="board-footer-mid">
          {selected ? (
            <div className="board-selected-bar">
              <p role="status">
                🎯 Destino: <strong>{st.rooms[tiles[selected.tile]?.room]}</strong>
                {" "}· número final do dado: <strong>{selected.dist}</strong> casa(s), um sentido só
              </p>
              <button type="button" onClick={confirmMove} disabled={presentationBusy || !!st.presentationHold} className="board-andar-btn"
                aria-label={`Confirmar: andar até ${st.rooms[tiles[selected.tile]?.room]}`}>
                {tiles[selected.tile]?.room !== myRoom ? "Entrar e andar" : "Andar"}
              </button>
              <button type="button" onClick={() => setSelected(null)} className="board-voltar-btn">
                ← Voltar
              </button>
            </div>
          ) : walkingTo ? (
            <p className="board-dice-status" role="status">
              🚶 Andando para <strong>{walkingTo}</strong>…
            </p>
          ) : myTurnDestino ? (
            <p className="board-dice-status" role="status">
              🎲 Tirou {st.moveRoll}: toque num destino aceso e confirme em <strong>Andar</strong>.
            </p>
          ) : (
            <p className="board-legend">
              Contorno piscando = onde {st.me ? "você está" : "está quem joga"} · 🔎 = pista · arraste ou pinça para zoom
            </p>
          )}
        </div>
        <div className="board-controls">
          <button type="button" aria-label="Afastar o mapa" onClick={() => zoomStep(1 / 1.4)}
            className="board-zoom-btn">−</button>
          <button type="button" aria-label="Aproximar o mapa" onClick={() => zoomStep(1.4)}
            className="board-zoom-btn">+</button>
          <button type="button" disabled={!focusPlayer}
            onClick={() => {
              // Rótulo pelo zoom real (pancada 1o: "Mapa todo"
              // marcado com o mapa ampliado confundia): ampliado
              // por Focar, Seguir ou +/-, o botão volta ao mapa
              // todo; no mapa todo, ele foca no cômodo.
              if (scale > containScale + 0.02) {
                setFocusedRoom(null);
                zoomTo(containScale, 50, 50, "todo");
              } else focusOnCharacter();
            }}
            aria-label={scale > containScale + 0.02
              ? "Voltar: mostrar o mapa todo"
              : `Focar: zoom no cômodo onde ${st.me ? "você está" : "quem joga está"}${focusRoomNow !== null ? ` (${st.rooms[focusRoomNow]})` : ""}`}
            className="board-focus-btn">
            {scale > containScale + 0.02 ? "⌂ Mapa todo" : "🎯 Focar"}
          </button>
          {st.me && (
            <button type="button" onClick={toggleFollow} aria-pressed={follow}
              aria-label={follow ? "Desligar seguir meu personagem na minha vez" : "Ligar seguir meu personagem na minha vez"}
              className={`board-follow-btn ${follow ? "board-follow-on" : ""}`}>
              {follow ? "👁️ Seguindo" : "👁️ Seguir"}
            </button>
          )}
        </div>
      </div>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ game
// Acontecendo agora (Yuri: "colocar o jogador por dentro do que
// está acontecendo, acompanhar início/dados/transições, menos
// solitário sozinho"): faixa viva sobre o mapa com quem está
// jogando (foto e cor dele), a fase e o último acontecimento da
// mesa, deslizando a cada novidade. Tocar abre a história.
function HappeningNow({ st, actor, onOpenStory }: S) {
  const latest = [...(st.biography ?? [])].reverse()
    .find((b: S) => b.kind !== "fala") ?? st.biography?.[st.biography.length - 1];
  const nextId = st.phase === "turnos" && Array.isArray(st.turnOrder)
    ? st.turnOrder[(st.turnIndex ?? 0) + 1]
    : st.phase === "discussao" ? st.discussionQueue?.[1]
    : st.phase === "interrogacao" ? st.interrogationQueue?.[0]
    : null;
  const next = nextId ? st.players.find((x: S) => x.id === nextId) : null;
  const actorText = st.phase === "fim"
    ? (st.winner === "detetive" ? "🕵️ O Detetive venceu o caso" : "🔪 O Assassino escapou")
    : actor
      ? `${actor.id === st.me?.id ? "👉 Sua vez" : `Vez de ${actor.name}`}${actor.personality ? ` · ${actor.personality}` : ""}`
      : PHASE_LABEL[st.phase] ?? "";
  return (
    <button type="button" onClick={onOpenStory}
      className="happening-now"
      style={{ borderLeftColor: actor?.color ?? "#c9a227" }}
      aria-label={`Acontecendo agora: ${actorText}. ${latest?.text ?? ""} Tocar para abrir a história da mesa.`}>
      <span key={`${latest?.seq ?? 0}-${actor?.id ?? ""}-${st.phase}`} className="happening-now-inner">
        {actor && (
          <span className="happening-now-face" style={{ borderColor: actor.color }}>
            <CharacterFace player={actor} size={52}
              mood={actor.jailed ? "preso" : actor.id === st.me?.id ? "confiante" : "neutro"} />
          </span>
        )}
        <span className="happening-now-text">
          <span className="happening-now-kicker">
            🎬 ACONTECENDO AGORA · RODADA {st.round}/{st.totalRounds} · {String(PHASE_LABEL[st.phase] ?? "").toUpperCase()}
          </span>
          <strong className="happening-now-actor" style={{ color: actor?.color ?? "#ffd94d" }}>
            {actorText}
            {next && next.id !== actor?.id && (
              <span className="happening-now-next"> · depois: {next.name}</span>
            )}
          </strong>
          {latest?.text && <span className="happening-now-latest">{latest.text}</span>}
        </span>
      </span>
    </button>
  );
}

// "SUA VEZ!" grande e rápido (Yuri): aparece no meio por
// 1–2s e some sozinho, sem cobrir mapa/cartas/botões.
function YourTurnSplash({ active, turnKey }: S) {
  const [showKey, setShowKey] = useState("");
  const seenRef = useRef("");
  useEffect(() => {
    if (!active || !turnKey || seenRef.current === turnKey) return;
    seenRef.current = turnKey;
    setShowKey(turnKey);
    const t = setTimeout(() => setShowKey(""), 1600);
    return () => clearTimeout(t);
  }, [active, turnKey]);
  if (!showKey) return null;
  return (
    <div className="your-turn-splash" role="status" aria-label="Sua vez">
      SUA VEZ!
    </div>
  );
}

// Relógio da vez (Yuri): 2 minutos, aviso faltando 30 segundos.
// Fila única (reteste 1y: caiu de 1:39 para 0:17 durante as
// narrações da investigação): enquanto cena/fala/animação
// apresenta ou o Intervir está congelado, o relógio fica PARADO
// no número em que estava — ele só corre no tempo de decisão do
// jogador, com os botões liberados, e o aviso de 30s também só
// aparece nesse tempo. O anfitrião empurra o prazo pelo tempo
// da apresentação (onlineApi); aqui o número congela na tela.
function TurnClock({ st, doAct }: S) {
  const presentationBusy = useNarrationBusy();
  const paused = presentationBusy || !!st.presentationHold || !!st.interveneHold;
  const [, setTick] = useState(0);
  const firedRef = useRef(0);
  const frozenRef = useRef<{ key: string; remainingMs: number } | null>(null);
  useEffect(() => {
    if (!st.turnDeadlineAt) return;
    const check = () => {
      setTick((x) => x + 1);
      // Apresentando/congelado: nunca pede o tick — ninguém perde
      // a vez por causa da narração.
      if (paused) return;
      // Zerou o relógio na tela: pede o tick na hora (não depende
      // só do heartbeat do anfitrião, que o aparelho pode segurar
      // com a aba escondida).
      if (Date.now() >= st.turnDeadlineAt && firedRef.current !== st.turnDeadlineAt) {
        firedRef.current = st.turnDeadlineAt;
        doAct?.("tick");
      }
    };
    const t = setInterval(check, 500);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.turnDeadlineAt, paused]);
  if (!st.turnDeadlineAt || !st.turnActorId) return null;
  const actor = st.players.find((p: S) => p.id === st.turnActorId);
  if (!actor || actor.bot) return null;
  const mine = st.me?.id === actor.id;
  if (paused) {
    const key = `${actor.id}|${st.phase}|${st.round}`;
    if (!frozenRef.current || frozenRef.current.key !== key) {
      frozenRef.current = {
        key,
        remainingMs: Math.max(0, Math.min(120000, st.turnDeadlineAt - Date.now())),
      };
    }
    const frozenSeconds = Math.ceil(frozenRef.current.remainingMs / 1000);
    const fmm = Math.floor(frozenSeconds / 60);
    const fss = String(frozenSeconds % 60).padStart(2, "0");
    return (
      <p className="turn-clock" role="status"
        aria-label={`Relógio da vez parado em ${fmm}:${fss} enquanto a cena e a narração terminam`}>
        ⏸️ Relógio parado em <strong>{fmm}:{fss}</strong> — esperando a cena/narração terminar (fila única).
      </p>
    );
  }
  frozenRef.current = null;
  const remainingMs = Math.max(0, st.turnDeadlineAt - Date.now());
  const seconds = Math.ceil(remainingMs / 1000);
  const mm = Math.floor(seconds / 60);
  const ss = String(seconds % 60).padStart(2, "0");
  const warning = remainingMs <= 30000;
  return (
    <p className={`turn-clock ${warning ? "turn-clock-warning" : ""}`} role="status"
      aria-label={mine
        ? `Sua vez: faltam ${seconds} segundos para passar a vez`
        : `Vez de ${actor.name}: faltam ${seconds} segundos para passar a vez`}>
      ⏳ {mine ? "Sua vez" : `Vez de ${actor.name}`}: <strong>{mm}:{ss}</strong>
      {warning ? " — faltam 30 segundos ou menos, a vez vai passar!" : " para passar a vez (limite de 2 minutos)"}
    </p>
  );
}

// Cena de discussão (Yuri): "O clima esquentou", fotinhas de
// quem responde agora e de quem vem depois, frente a frente.
function DiscussionScene({ st, blocked = false, audioOn = true }: S) {
  const disc = st.lastDiscussion;
  // Cena determinística pelo estado (teste oficial 1s: a discussão
  // apareceu sem a cena/fotinhas — ela nascia "já vista" ou o
  // relógio dela corria atrás de dado/Evento e ela sumia antes de
  // ser vista). Fila única: ela espera a etapa anterior terminar,
  // abre, a fala toca DENTRO dela e só depois os botões de
  // responder/passar liberam. Continuar pula só esta etapa.
  const [dismissedSeq, setDismissedSeq] = useState(0);
  const candidate = !!disc && st.phase === "discussao" && !blocked && dismissedSeq !== disc.seq;
  const started = useStageStart(candidate ? `discussao:${disc.seq}` : null);
  const visible = candidate && started;
  useEffect(() => {
    if (!visible || !disc) return;
    const seq = disc.seq;
    void enqueuePresentation({
      key: `discussao:${seq}`,
      label: "discussão: o clima esquentou",
      kind: "discussao",
      expectedMs: 12000,
      run: async (ctl) => {
        const t0 = Date.now();
        if (audioOn) await speakDiscussionInline(ctl, speechHooks);
        const rest = 9000 - (Date.now() - t0);
        if (rest > 0) await ctl.sleep(rest);
        return true;
      },
    }).then(() => setDismissedSeq(seq));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, disc?.seq]);
  if (!visible) return null;
  const actor = st.players.find((p: S) => p.id === (st.discussionQueue?.[0] ?? disc.actorId));
  const next = st.players.find((p: S) => p.id === (st.discussionQueue?.[1] ?? disc.nextId));
  if (!actor) return null;
  return (
    <div className="discussion-scene" role="dialog" aria-modal="true"
      aria-label={`O clima esquentou. Discussão na mesa: ${actor.name} responde agora${next ? `, depois ${next.name}` : ""}.`}>
      <p className="discussion-scene-kicker">🔥 DISCUSSÃO NA MESA</p>
      <h2>O CLIMA ESQUENTOU</h2>
      <div className="discussion-faces">
        <span className="discussion-face" style={{ borderColor: actor.color }}>
          <CharacterFace player={actor} size={150} mood="nervoso" />
          <strong style={{ color: actor.color }}>{actor.name}</strong>
          <small>{actor.personality ?? ""} · responde agora</small>
        </span>
        <span className="discussion-vs" aria-hidden>⚔️</span>
        {next ? (
          <span className="discussion-face" style={{ borderColor: next.color }}>
            <CharacterFace player={next} size={150} mood="neutro" />
            <strong style={{ color: next.color }}>{next.name}</strong>
            <small>{next.personality ?? ""} · próximo da fila</small>
          </span>
        ) : (
          <span className="discussion-face discussion-face-empty">
            <strong>A mesa toda</strong>
            <small>olhando a discussão</small>
          </span>
        )}
      </div>
      <p>Use 1 carta de Resposta ou passe. Depois vem a investigação com o Detetive.</p>
      <button type="button" className="discussion-continue"
        aria-label="Continuar para a discussão"
        onClick={() => skipPresentationTask(`discussao:${disc.seq}`)}>
        Continuar
      </button>
    </div>
  );
}

function DiscussionPanel({ st }: S) {
  if (st.phase !== "discussao") return null;
  const actor = st.players.find((p: S) => p.id === st.discussionQueue?.[0]);
  const next = st.players.find((p: S) => p.id === st.discussionQueue?.[1]);
  if (!actor) return null;
  return (
    <section className="discussion-panel" role="status"
      aria-label={`O clima esquentou: discussão, ${actor.name} responde agora${next ? `, depois ${next.name}` : ""}`}>
      <strong>🔥 O clima esquentou</strong>
      <span className="discussion-panel-faces">
        <span className="discussion-panel-person" style={{ borderColor: actor.color }}>
          <CharacterFace player={actor} size={54} mood="nervoso" />
          <span className="discussion-panel-name"><b>{actor.name}</b><small>responde agora</small></span>
        </span>
        {next && (
          <span className="discussion-panel-person" style={{ borderColor: next.color }}>
            <CharacterFace player={next} size={54} mood="neutro" />
            <span className="discussion-panel-name"><b>{next.name}</b><small>vem depois</small></span>
          </span>
        )}
      </span>
    </section>
  );
}

function Game({ st, code, doAct: rawDoAct, busy, notice, leave, onBack, initialInviteOpen, onInviteClosed, layout, savedLayout, onEditLayout }: S) {
  const [drawer, setDrawer] = useState<null | "menu" | "mesa" | "biografia" | "regras">(null);
  const [queueNotice, setQueueNotice] = useState("");
  // Mesa na TV (Yuri): o tabuleiro público já está na TV, então no
  // telefone fica só a minha mão e o meu peão/controle. O mapa volta
  // sozinho na hora de escolher a casa e na interrogação.
  const [tvMode, setTvMode] = useState(() => {
    try { return localStorage.getItem("mansao-modo-tv") === "1"; } catch { return false; }
  });
  const toggleTvMode = () => {
    const next = !tvMode;
    setTvMode(next);
    try { localStorage.setItem("mansao-modo-tv", next ? "1" : "0"); } catch { /* ignore */ }
  };
  const [selCardIdx, setSelCardIdx] = useState(0);
  const [targetId, setTargetId] = useState("");
  const [target2Id, setTarget2Id] = useState("");
  const [hideRoom, setHideRoom] = useState(4);
  // Votação final na tela grande (Yuri): abre sozinha quando a
  // votação começa; dá para fechar para ver mesa/cartas e reabrir.
  const [voteSceneOpen, setVoteSceneOpen] = useState(false);
  const votingPhase = st.phase === "votacaoEvento" || st.phase === "votacao";
  useEffect(() => { if (votingPhase) setVoteSceneOpen(true); }, [votingPhase]);
  const [identityOpen, setIdentityOpen] = useState(false);
  // Segredo lido sai da frente (reteste: avisos secretos cobertos
  // pelo overlay e presos na coluna para sempre): "entendi"
  // esconde os atuais; segredo novo volta a aparecer inteiro,
  // por cima de qualquer overlay (theme.css).
  const [secretDismissedKey, setSecretDismissedKey] = useState("");
  const [transmitOpen, setTransmitOpen] = useState(false);
  // Arriving from the home "Convidar pessoas" button: the invite is
  // already open over the lobby, link ready to copy/send.
  const [inviteOpen, setInviteOpen] = useState(!!initialInviteOpen);
  const [exitConfirm, setExitConfirm] = useState(false);
  const requestExit = () => setExitConfirm(true);
  const [seenEventSeq, setSeenEventSeq] = useState(() => initialSeenEventSeq(st));
  const [seenDiceSeq, setSeenDiceSeq] = useState(() => st.lastDice?.seq ?? 0);
  const [seenSceneSeq, setSeenSceneSeq] = useState(() => st.lastScene?.seq ?? 0);
  const [credGiveAll, setCredGiveAll] = useState(true);
  // INTERVIR (Yuri): apertou o botão grande piscando, o jogo
  // PARA para todo mundo e as 3 cartas dele aparecem grandes
  // (IntervenePicker) até ele colocar uma ou voltar.
  const [interveneDismissedKey, setInterveneDismissedKey] = useState("");
  // "Agora não" vale a RODADA toda e voltar sem intervir esconde
  // o convite naquela cena (reteste 31/12: o convite reaparecia
  // ao voltar, cobrindo o mapa de novo e de novo). Intervir pelo
  // painel verde continua valendo a qualquer momento.
  const [interveneDismissedRound, setInterveneDismissedRound] = useState(-1);
  // Apertou INTERVIR, congela NA HORA nesta tela (reteste 31/12:
  // clicar não congelava e o jogo seguia enquanto a ação viajava):
  // as 3 cartas grandes abrem no clique, cena/dado/Evento param
  // embaixo e o botão some — a confirmação da mesa só destrava
  // colocar a carta. Se a mesa recusar, o aviso aparece e volta.
  const [intervenePending, setIntervenePending] = useState(false);
  const intervenePendingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Prévia das bolinhas: só vira definitivo com o toque do Yuri.
  const [ballsDecision, setBallsDecision] = useState<string>(() => {
    try {
      const saved = localStorage.getItem("mansao-bolinhas-credibilidade");
      return saved === "approved" || saved === "rejected" ? saved : "preview";
    } catch { return "preview"; }
  });
  const decideBalls = (decision: string) => {
    setBallsDecision(decision);
    try {
      if (decision === "preview") localStorage.removeItem("mansao-bolinhas-credibilidade");
      else localStorage.setItem("mansao-bolinhas-credibilidade", decision);
    } catch { /* ignore */ }
  };

  const me = st.me;
  // Aberturas narradas do próprio jogador (reteste 1y): encontro
  // e investigação aparecem, a narração de abertura toca até
  // terminar e só então o botão da próxima etapa libera. A
  // pendência é síncrona: vale já no desenho em que a cena
  // aparece, antes de a etapa entrar na fila.
  const encounterOpeningPending = useEncounterPresentation(st);
  const investigationOpeningPending = st.phase === "interrogacao"
    && !st.interrogation
    && st.lastScene?.kind === "interrogacao"
    && seenSceneSeq < (st.lastScene?.seq ?? 0);
  // Fila única nos botões: ação que avança o jogo só sai com a
  // fila livre (nesta tela e na do anfitrião). Intervir/voltar,
  // colocar a carta da intervenção, rebate, chat, sair e ações
  // do sistema nunca esperam.
  const doAct = (type: string, extra: S = {}) => {
    const exempt = ["holdIntervene", "cancelIntervene", "chat", "leave",
      "credChoice", "setHouses", "tick", "despertar", "ackEvent", "move"].includes(type)
      || (type === "playCard" && st.interveneHold?.byId === me.id)
      || ((type === "playCard" || type === "passRebate") && st.rebate?.toId === me.id);
    if (!exempt && (isPresentationBusy() || st.presentationHold
      || ((type === "rollEncounter" || type === "chooseEncounter") && encounterOpeningPending)
      || (type === "interrogate" && investigationOpeningPending))) {
      setQueueNotice("⏸️ Esperando a cena/narração terminar — um atrás do outro, sem atropelar.");
      return;
    }
    setQueueNotice("");
    rawDoAct(type, extra);
  };
  // Credibilidade mudou: +1/−2 bem grande no meio da tela (Yuri).
  const prevMyCred = useRef<number | null>(null);
  const [credSplash, setCredSplash] = useState<S>(null);
  useEffect(() => {
    const cred = me.cred;
    if (cred === null || cred === undefined) { prevMyCred.current = null; return; }
    const prev = prevMyCred.current;
    prevMyCred.current = cred;
    if (prev === null || prev === cred || st.phase === "lobby") return;
    setCredSplash({ delta: cred - prev, cred, key: Date.now() });
    const t = setTimeout(() => setCredSplash(null), 2600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me.cred]);
  // Arte grande de TODA pista que chega ao jogador (reteste 1u:
  // "Vestígio de DNA" passou ao Detetive sem mostrar a arte).
  // Pista nova na minha mão (achou, roubou, confronto, Evento,
  // troca) e pista nova entregue a mim como Detetive entram numa
  // fila de diálogos com OK, um por vez. A do desbloqueio pelos
  // dados já aparece na cena dos dados, então não duplica.
  const [proofArtQueue, setProofArtQueue] = useState<S[]>([]);
  const prevVisibleProofIdsRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    const mine: S[] = (me.proofs ?? []).map((p: S) => ({ ...p, artKicker: "🔎 PISTA COM VOCÊ" }));
    const delivered: S[] = me.id === st.detectiveId
      ? (st.proofsDelivered ?? []).map((p: S) => ({ ...p, artKicker: "🎩 PISTA ENTREGUE AO DETETIVE" }))
      : [];
    const visible = [...mine, ...delivered].filter((p: S) => p.id && p.name);
    const ids = new Set(visible.map((p: S) => String(p.id)));
    if (prevVisibleProofIdsRef.current === null) {
      prevVisibleProofIdsRef.current = ids;
      return;
    }
    const prev = prevVisibleProofIdsRef.current;
    prevVisibleProofIdsRef.current = ids;
    const fresh = visible.filter((p: S) => !prev.has(String(p.id)))
      .filter((p: S) => !(st.lastDice?.proof?.unlocked
        && st.lastDice.proof.id === p.id && st.lastDice.proof.forId === me.id));
    if (fresh.length) setProofArtQueue((q) => [...q, ...fresh]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me.proofs, st.proofsDelivered, me.id, st.detectiveId]);
  const sceneAudio = useSceneAudio(st);
  const music = useMusic(st);
  const narrationBusy = useNarrationBusy() || !!st.presentationHold;
  const myTurn = st.actorId === me.id;
  const actor = st.players.find((p: S) => p.id === st.actorId);
  const detectiveP = st.players.find((p: S) => p.id === st.detectiveId);
  const overlay = nextOverlay(st, seenEventSeq, seenDiceSeq, seenSceneSeq);
  const overlaySeq = overlay === "event" ? (st.lastEvent?.seq ?? 0)
    : overlay === "dice" ? (st.lastDice?.seq ?? 0)
    : overlay === "scene" ? (st.lastScene?.seq ?? 0) : 0;
  // Apertou INTERVIR: a fila pausa, o Detetive anuncia, a carta
  // entra na frente e a etapa interrompida continua depois.
  const interventionPaused = useInterventionPresentation(st, sceneAudio.on, seenSceneSeq, overlaySeq);
  useRecordedVoices(st, sceneAudio.on);
  const overlayStarted = useStageStart(
    overlay ? `overlay:${overlay}:${overlaySeq}` : null, interventionPaused);
  // Apertou INTERVIR, o jogo PARA (Yuri): a cena atual congela
  // onde está (não fecha, não some, não avança) enquanto ele
  // escolhe entre as 3 cartas grandes; colocou a carta, ela
  // entra como a próxima etapa da fila e a cena continua.
  const interveneHold = st.interveneHold ?? null;
  const iHoldIntervene = interveneHold?.byId === me.id;
  useEffect(() => {
    if (iHoldIntervene) {
      setIntervenePending(false);
      if (intervenePendingTimer.current) clearTimeout(intervenePendingTimer.current);
    }
  }, [iHoldIntervene]);
  const interveneFrozen = !!interveneHold || intervenePending;
  // Overlay só ABRE na vez dele na fila e fica montado congelado
  // embaixo do seletor de intervenção (não desmonta, não repete,
  // não perde a etapa interrompida).
  const eventOpen = overlay === "event" && overlayStarted;
  const diceOpen = overlay === "dice" && overlayStarted;
  const sceneOpen = overlay === "scene" && overlayStarted;


  // Vigia anti-travamento: vez de robô parada por mais de 12s
  // (a sequência organizada do robô pode esperar a explicação do
  // encontro, a carta limpa e o dado antes do passo seguinte)
  // (mesa reaberta, rede caiu no meio, anfitrião dormiu) acorda a
  // mesa sozinha, sem perder nada e sem botão escondido. Em jogo
  // normal o robô age na hora e este vigia nunca dispara.
  const actorIsBot = !!actor?.bot && st.phase !== "lobby" && st.phase !== "fim";
  useEffect(() => {
    if (!actorIsBot || busy) return;
    const t = setTimeout(() => doAct("despertar"), 12000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actorIsBot, st.actorId, st.phase, st.turnStep, st.round, busy, st.lastDice?.seq, st.lastScene?.seq, st.biography?.length]);

  // Editor de casas + editor de cômodos: salvou no Modo
  // Desenvolvedor Visual e ainda está na sala de espera como
  // anfitrião? Casas e cômodos novos entram nesta mesa na hora,
  // para todos os jogadores e para a TV.
  const savedHousesSig = JSON.stringify(savedLayout?.houses ?? null);
  const savedRoomsSig = JSON.stringify(savedLayout?.rooms ?? null);
  const boardHousesSig = JSON.stringify((st.tiles ?? []).map((t: S) => t.off ? { c: t.c, r: t.r, off: true } : { c: t.c, r: t.r }));
  const boardRoomsSig = JSON.stringify(st.roomDefs ?? null);
  useEffect(() => {
    if (!me.host || st.phase !== "lobby") return;
    const savedHouses = savedLayout?.houses ?? null;
    const savedRooms = savedLayout?.rooms ?? null;
    if (!savedHouses && !savedRooms && !st.housesEdited && !st.roomsEdited) return;
    const housesSame = !savedHouses || JSON.stringify(savedHouses) === boardHousesSig;
    if (housesSame && savedRoomsSig === boardRoomsSig) return;
    doAct("setHouses", { houses: savedHouses, rooms: savedRooms });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedHousesSig, savedRoomsSig, st.phase, me.host, st.housesEdited, st.roomsEdited, boardHousesSig, boardRoomsSig]);

  const onMove = (tile: number) => doAct("move", { tile });
  const instruction = useMemo(() => {
    if (st.phase === "lobby") return me.host ? "Mande o link ou adicione robôs. Com 4, inicie." : "Aguardando começar…";
    if (st.phase === "fim") return st.winner === "detetive" ? "O Detetive venceu o caso!" : "O Assassino venceu — outro foi preso no lugar dele.";
    if (st.phase === "direcao") return myTurn ? "Você tirou o maior dado! Escolha o sentido da mesa." : `${actor?.name} tirou o maior dado e escolhe o sentido.`;
    if (st.phase === "evento") {
      if (!st.eventDrawn) return myTurn ? `👉 Rodada ${st.round}: você, ${actor?.name}, puxa a carta de Evento.` : `🎴 Rodada ${st.round}: ${actor?.name} puxa a carta de Evento.`;
      return myTurn ? `👉 ${st.lastEvent?.byName} puxou o Evento — leia e continue.` : `🎴 ${st.lastEvent?.byName} puxou a carta de Evento: ${st.lastEvent?.name}.`;
    }
    if (st.phase === "turnos") {
      if (st.intervention) return `⏸️ Pausa ${st.intervention.reason}: alguém vai usar alguma carta?`;
      if (st.rebate) {
        const to = st.players.find((x: S) => x.id === st.rebate.toId);
        return st.rebate.toId === me.id
          ? "⚔️ Confronto no mesmo cômodo! Rebata com uma carta de Resposta ou passe."
          : `⚔️ Confronto: aguardando ${to?.name} rebater ou passar.`;
      }
      if (st.turnStep === "escolherEncontro" && st.encounterInfo)
        return myTurn ? `⚔️ Você entrou em ${st.encounterInfo.roomName} ocupado — escolha um para confrontar.` : `⚔️ ${actor?.name} entrou em ${st.encounterInfo.roomName} ocupado e escolhe um para confrontar.`;
      if (st.turnStep === "encontro" && st.encounterInfo)
        return `⚔️ Encontro em ${st.encounterInfo.roomName}: rolem os dados e veremos o que acontece.`;
      if (!myTurn) return `Vez de ${actor?.name}.`;
      if (st.turnStep === "mover") return "👉 Sua vez: role o dado.";
      // Sem repetir o "tirou N" aqui (reteste 31/12: o aviso
      // persistia durante a confirmação do destino, duplicando a
      // barra do mapa): o número fica na barra embaixo do mapa e
      // a confirmação mostra só destino + Andar/Voltar.
      if (st.turnStep === "destino") return "👉 Escolha o destino no mapa e confirme em Andar — contorno verde fica em outro cômodo.";
      if (st.turnStep === "investigar") return "👉 Prova escondida aqui! Investigue.";
      return "👉 Use 1 carta da mão ou encerre a vez.";
    }
    if (st.phase === "discussao") return myTurn ? "👉 Use 1 carta de Resposta ou passe." : `Discussão — vez de ${actor?.name}.`;
    if (st.phase === "interrogacao") {
      if (!st.interrogation) return me.id === st.detectiveId ? "Interrogação um por um: escolha quem senta agora — para cada jogador, uma carta nova do topo do baralho embaralhado." : `${detectiveP?.name}, o Detetive, interroga um por um e vai chamar o próximo.`;
      if (st.interrogation.step === "dado")
        return myTurn ? "🎲 Carta anunciada! Jogue seu dado contra o Detetive: empate ganha e você escapa; só perde se ele tirar maior." : `🎲 ${actor?.name} joga os dados contra o Detetive — empate ganha.`;
      return myTurn ? "📖 O Detetive contou a história da carta: responda no botão grande, entregue uma prova por +1, ou esconda." : `${actor?.name} está diante do Detetive, respondendo à pergunta.`;
    }
    if (st.phase === "descarte") return myTurn ? "👉 Escolha a carta embaixo e descarte na carta inteira." : `${actor?.name} descarta uma carta.`;
    if (st.phase === "votacaoEvento") {
      if (!st.voteEvent) return me.id === st.detectiveId ? "Detetive, puxe e leia o Evento da votação final." : "O Detetive puxa o Evento da votação final.";
      return myTurn ? "Você decide: o Evento da votação vale ou não?" : `${actor?.name} decide se o Evento da votação vale.`;
    }
    if (st.phase === "votacao") {
      if (st.arrestTie?.length) return me.id === st.detectiveId ? "Empate na menor credibilidade: Detetive, escolha quem prender." : "O Detetive escolhe quem prender entre os empatados.";
      return st.votes[me.id] ? "Voto dado. Aguardando a mesa." : "👉 Vote clicando num jogador na tela grande.";
    }
    return "";
  }, [st, me.id, myTurn, actor, detectiveP]);

  // Ação da vez NO MEIO DA TELA (Yuri, desenho verde/vermelho):
  // grande e visível, só no momento certo de cada um — sua vez,
  // puxar o Evento, encerrar a vez, escolher, passar. Nada fica
  // apertado no canto direito. Rolar dados NÃO entra no meio:
  // quem rola é o dado grande embaixo (toque nele). Exceção: na
  // interrogação não há dado grande embaixo (só provas), então
  // jogar os dados contra o Detetive aparece no meio.
  // Aviso "SUA VEZ" (rolar no dado grande) some sozinho em
  // poucos segundos — não fica fixo tampando o mapa.
  const overlayOpen = eventOpen || diceOpen || sceneOpen;
  const frontCtas: { label: string; aria: string; act?: string; args?: S; ghost?: boolean; blink?: boolean; onClick?: () => void }[] = [];
  const iAmWaitingIntervention = !!st.intervention?.waitingIds?.includes(me.id);
  // Botão "Você quer intervir?" na tela (Yuri): aparece quando dá
  // para intervir, aperta na hora que quiser — sem o jogo pausar
  // perguntando toda hora. Some na investigação, sem carta
  // jogável, já tendo intervindo na rodada, ou se ele dispensar
  // (volta na próxima rodada ou num encontro).
  const myPlayerNow = st.players.find((x: S) => x.id === me.id);
  const investigatingNow = st.phase === "interrogacao"
    || (st.phase === "turnos" && st.turnStep === "investigar");
  const canInterveneNow = !interveneFrozen && !investigatingNow && st.rebate?.toId !== me.id
    && st.suspendedId !== me.id
    && !st.intervenedThisScene
    && ["turnos", "evento", "discussao", "descarte", "votacaoEvento"].includes(st.phase)
    && !me.jailed && !myPlayerNow?.usedAction && !myPlayerNow?.noAction
    && (me.hand ?? []).some((c: S) => !me.canPlay?.[c.uid])
    && !(st.phase === "turnos" && myTurn && st.turnStep === "acao");
  const choosingInterveneCard = iHoldIntervene || intervenePending;
  // Cena = vez de quem está jogando nesta fase/rodada. Sem seq de
  // dado/cena na chave: o dado fechar sozinho (auto-resolve) não
  // faz o convite de intervir renascer na mesma cena (reteste
  // 31/12: voltar sem intervir repetia dado + convite, confuso).
  const interveneDismissKey = `${st.round}|${st.phase}|${st.actorId ?? ""}`;
  const cancelInterveneBack = () => {
    setIntervenePending(false);
    if (intervenePendingTimer.current) clearTimeout(intervenePendingTimer.current);
    // Voltou sem intervir: a cena/fala interrompida CONTINUA de
    // onde parou (fila única, nenhuma etapa se perde) e o
    // convite some pelo resto desta cena.
    resumePresentation();
    setInterveneDismissedKey(interveneDismissKey);
    doAct("cancelIntervene");
  };
  const chooseIntervene = () => {
    // Apertou INTERVIR: o jogo para na hora, para todo mundo e
    // para os robôs. A cena atual fica congelada embaixo e as
    // minhas 3 cartas aparecem grandes para eu escolher sem
    // pressa; colocando a carta, ela entra como a próxima etapa
    // da fila (a antiga 2 vira 3, a 3 vira 4 — nenhuma se perde)
    // e a cena continua de onde parou.
    const idx = (me.hand ?? []).findIndex((c: S) => !me.canPlay?.[c.uid]);
    if (idx >= 0) { setSelCardIdx(idx); setTargetId(""); setTarget2Id(""); }
    setIntervenePending(true);
    pausePresentation();
    if (intervenePendingTimer.current) clearTimeout(intervenePendingTimer.current);
    intervenePendingTimer.current = setTimeout(() => {
      setIntervenePending(false);
      // A mesa não confirmou a pausa: a fila retoma sozinha.
      if (!st.interveneHold) resumePresentation();
    }, 6000);
    doAct("holdIntervene");
  };
  let frontTitle = "";
  let frontHint = "";
  let frontBannerOnly = false;
  if (!overlay && !drawer && !st.rebate && st.phase !== "lobby" && st.phase !== "fim") {
    if (false) {
      // Pausa perguntando aposentada (Yuri): o botão flutuante
      // "Você quer intervir?" fica na tela, sem parar o jogo.
    } else if (st.phase === "interrogacao" && st.interrogation?.step === "dado" && st.interrogation.targetId === me.id) {
      frontTitle = "🎴 CARTA ANUNCIADA PARA VOCÊ";
      frontHint = `Agora os dados contra o Detetive: empate ganha e você escapa; só é conversa NEGATIVA se ele tirar maior que você.`;
      frontCtas.push({ label: "🎲 JOGAR DADOS CONTRA O DETETIVE", aria: "Jogar dados contra o Detetive", act: "rollInterrogationDice", args: {} });
    } else if (st.phase === "turnos" && myTurn && !st.intervention) {
      if (st.turnStep === "mover") {
        frontTitle = "👉 SUA VEZ";
        frontHint = "Toque no dado grande embaixo para rolar — e ande exatamente o número que sair.";
        frontBannerOnly = true;
      } else if (st.turnStep === "encontro") {
        frontTitle = "⚔️ ENCONTRO NO CÔMODO";
        frontHint = "Toque no dado grande embaixo para rolar os dados do encontro.";
        frontBannerOnly = true;
      } else if (st.turnStep === "investigar") {
        frontTitle = "🔎 PROVA ESCONDIDA AQUI";
        frontHint = "Toque no dado grande embaixo para tentar pegar a prova.";
        frontCtas.push({ label: "Não investigar", aria: "Não investigar a prova", act: "investigate", args: { skip: true }, ghost: true });
      } else if (st.turnStep === "escolherEncontro") {
        frontTitle = "⚔️ CÔMODO OCUPADO";
        frontHint = "Você entrou num cômodo ocupado: escolha um para confrontar.";
        for (const id of st.encounterChoices ?? []) {
          const x = st.players.find((p: S) => p.id === id);
          if (x) frontCtas.push({ label: `⚔️ Confrontar ${x.name}`, aria: `Confrontar ${x.name}`, act: "chooseEncounter", args: { targetId: x.id } });
        }
      } else if (st.turnStep === "acao") {
        frontTitle = "👉 SUA VEZ";
        frontHint = "Use 1 carta da sua mão no painel verde — ou encerre a vez aqui.";
        frontCtas.push({ label: "⏭️ ENCERRAR A VEZ", aria: "Encerrar a vez", act: "endTurn" });
      }
    } else if (st.phase === "evento" && myTurn) {
      if (!st.eventDrawn) {
        frontTitle = `🎴 RODADA ${st.round} — SUA VEZ`;
        frontHint = "Você puxa a carta de Evento desta rodada.";
        frontCtas.push({ label: "🎴 PUXAR CARTA DE EVENTO", aria: "Puxar a carta de Evento", act: "drawEvent" });
      } else {
        frontTitle = "🎴 EVENTO LIDO";
        frontHint = "Todos viram o Evento: continue para os turnos.";
        frontCtas.push({ label: "▶️ CONTINUAR", aria: "Continuar depois do Evento", act: "ackEvent" });
      }
    } else if (st.phase === "direcao" && myTurn) {
      frontTitle = "🎲 MAIOR DADO É SEU";
      frontHint = "Você tirou o maior dado! Escolha o sentido da mesa.";
      frontCtas.push({ label: "↻ Sentido horário", aria: "Escolher sentido horário", act: "direction", args: { direction: 1 } });
      frontCtas.push({ label: "↺ Anti-horário", aria: "Escolher sentido anti-horário", act: "direction", args: { direction: -1 } });
    } else if (st.phase === "discussao" && myTurn) {
      frontTitle = "💬 DISCUSSÃO — SUA VEZ";
      frontHint = "Use 1 carta de Resposta no painel verde — ou passe aqui.";
      frontCtas.push({ label: "▶️ PASSAR A DISCUSSÃO", aria: "Passar a discussão", act: "passDiscussion" });
    } else if (st.phase === "votacaoEvento" && !st.voteEvent && me.id === st.detectiveId) {
      frontTitle = "🗳️ VOTAÇÃO FINAL";
      frontHint = "Detetive, puxe e leia o Evento da votação final.";
      frontCtas.push({ label: "🎴 PUXAR O EVENTO DA VOTAÇÃO", aria: "Puxar o Evento da votação", act: "drawEvent" });
    } else if (st.phase === "votacaoEvento" && st.voteEvent?.step === "decisao" && myTurn) {
      frontTitle = "🗳️ EVENTO DA VOTAÇÃO";
      frontHint = "Você decide: o Evento da votação vale ou não?";
      frontCtas.push({ label: "✅ O Evento vale!", aria: "O Evento da votação vale", act: "voteEventDecision", args: { apply: true } });
      frontCtas.push({ label: "🚫 Não vale", aria: "O Evento da votação não vale", act: "voteEventDecision", args: { apply: false }, ghost: true });
    }
  }
  const frontKey = `${st.phase}|${st.turnStep ?? ""}|${st.round}|${st.actorId ?? ""}|${st.eventDrawn ? 1 : 0}|${frontTitle}`;
  const [hiddenBannerKey, setHiddenBannerKey] = useState("");
  useEffect(() => {
    if (!frontBannerOnly) return;
    const t = setTimeout(() => setHiddenBannerKey(frontKey), 3400);
    return () => clearTimeout(t);
  }, [frontBannerOnly, frontKey]);
  // Botão da próxima etapa só libera com a fila livre — sem
  // teto de tempo furando a narração (fila única, Yuri).
  const frontVisible = !!frontTitle && !narrationBusy && !st.presentationHold
    && !encounterOpeningPending && !investigationOpeningPending
    && !interveneFrozen && !(frontBannerOnly && hiddenBannerKey === frontKey);
  // Ordem das cenas (teste 31/12): o botão de intervir NÃO entra
  // sobre o diálogo de abertura da rodada nem antes de a carta
  // do Evento abrir — primeiro o diálogo, depois a carta, e só
  // então intervir. Mas sobre a cena da carta/dado do robô ele
  // FICA visível (Yuri: apertar intervir enquanto o outro lê a
  // carta; reteste 31/12: escondido nas cenas, a janela passava
  // na vez do robô sem chance de responder).
  const pendingEventCard = !!st.lastEvent && st.lastEvent.seq > seenEventSeq;
  const eventNotOpenedYet = pendingEventCard && !eventOpen;
  // Reteste 31/12 (1k): o banner de intervir não fica na tela na
  // própria vez (cobria a Biblioteca o tempo todo) — na sua vez
  // quem manda é o SUA VEZ e a carta verde; o banner volta na vez
  // dos outros, ancorado na coluna direita (theme.css), fora do
  // mapa. Esperando intervenção ele fica, para poder continuar.
  const showInterveneFloat = canInterveneNow && !choosingInterveneCard
    && !(votingPhase && voteSceneOpen)
    // Reteste oficial 2c: convite da rodada anterior ainda
    // visível ATRÁS do anúncio da rodada seguinte. Anúncio de
    // cena/rodada na frente (ou a caminho) esconde o convite
    // velho; quando o anúncio fecha, o convite da cena nova
    // aparece limpo — nunca atrás de anúncio nenhum.
    && overlay !== "scene" && !sceneOpen
    && !eventNotOpenedYet && !eventOpen
    && !drawer && !frontVisible
    && (!myTurn || iAmWaitingIntervention)
    && (iAmWaitingIntervention
      || (interveneDismissedKey !== interveneDismissKey
        && interveneDismissedRound !== st.round));
  // Pista que chegou, votação e rebate também são etapas da
  // fila: só abrem quando a etapa anterior termina.
  const proofCandidate = proofArtQueue.length > 0 && !overlay && !drawer && !interveneFrozen;
  const proofStarted = useStageStart(
    proofCandidate ? `pista:${proofArtQueue[0].id}` : null, interventionPaused);
  const voteCandidate = votingPhase && voteSceneOpen && !overlay;
  const voteStarted = useStageStart(
    voteCandidate ? `votacao:${st.round}:${st.phase}` : null);
  const rebateCandidate = !overlay && !interveneFrozen && st.rebate?.toId === me.id;
  const rebateStarted = useStageStart(
    rebateCandidate ? `rebate:${st.rebate.seq}` : null, interventionPaused);

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      {/* Telefone deitado = jeito de jogar (Yuri): mapa grande de um
          lado, o essencial do outro, uma tela só. Em pé, coluna
          limpa com aviso para virar — sem travar quem não virar. */}
      <main className={`game-main mx-auto max-w-2xl px-3 pb-10 ${st.phase === "lobby" ? "game-main-lobby" : ""}`}>
        {st.phase === "lobby" && (
        <header className="game-header flex flex-wrap items-center gap-2 py-2.5">
          <span className="rounded-lg border border-[var(--accent)] px-2.5 py-1 font-display text-sm font-bold tracking-[.2em] text-[var(--accent)]" aria-label={`Código da sala ${code}`}>{code}</span>
          {st.phase !== "lobby" && st.phase !== "fim" && (
            <span className="round-chip rounded-lg bg-[var(--surface)] px-2 py-1 text-[13px]">
              Rodada {st.round}/{st.totalRounds}{st.extraRound ? " (extra)" : ""} · 🔎 {st.proofsFound}/{st.proofsTotal}
            </span>
          )}
          <span className="flex-1" />
          <button type="button" onClick={onEditLayout} aria-label="Modo Desenvolvedor Visual"
            className="rounded-lg border-2 border-[var(--accent)] bg-[var(--surface)] px-3 py-1.5 font-display text-sm font-black text-[var(--accent)]">🛠️<span > Modo Desenvolvedor Visual</span></button>
          {st.phase !== "lobby" && (
            <button type="button" onClick={() => setDrawer("mesa")} aria-label="Abrir o bate-papo da história e o menu da mesa"
              className="rounded-full bg-[var(--accent)] px-4 py-1.5 font-display text-sm font-black text-[var(--on-accent)]">📖<span className="keep-label"> História/Menu</span></button>
          )}
          {st.phase !== "lobby" && (
            <button type="button" onClick={() => setDrawer("menu")} aria-label="Abrir o menu da mesa"
              className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 font-display text-sm font-black">☰<span > Menu</span></button>
          )}
          <button type="button" onClick={onBack}
            className="rounded-lg border-2 border-[var(--accent)] bg-[#241a08] px-3 py-1.5 font-display text-sm font-black text-[var(--accent)]">← Voltar</button>
          <button type="button" onClick={requestExit} aria-label="Sair da mesa"
            className="rounded-lg border-2 border-[var(--blood)] bg-[#2c1714] px-3 py-1.5 font-display text-sm font-black text-[#f0b8b0]">Sair</button>
        </header>
        )}

        {st.phase === "lobby" ? (
          <Lobby st={st} code={code} doAct={doAct} busy={busy} onTransmit={() => setTransmitOpen(true)} onInvite={() => setInviteOpen(true)} />
        ) : (
          <>
            {/* Layout idêntico ao desenho do Yuri: mapa em cima à
                esquerda, credibilidade/discussão à direita em
                cima, personagem redondo + provas + minhas cartas
                embaixo do mapa, carta inteira com setas à direita
                embaixo. */}
            <div className={`game-grid game-phase-${st.phase} ${st.phase === "interrogacao" ? "game-grid-interrogating" : tvMode && !(st.phase === "turnos" && st.turnStep === "destino" && myTurn) ? "game-grid-tv" : ""}`}>
              <div data-lb={st.phase === "interrogacao" ? undefined : "partida:board"} className="area-board">
                {st.phase === "interrogacao" && (
                  <InterrogationScene st={st} doAct={doAct} busy={busy} myTurn={myTurn}
                    hideRoom={hideRoom} setHideRoom={setHideRoom}
                    overlayPending={!!overlay || investigationOpeningPending}
                    />
                )}
                {/* Interrogação: a cena ocupa a área inteira — o mapa
                    NÃO renderiza embaixo dela (reteste: retrato do
                    Detetive cortado e duplicado com o tabuleiro). */}
                {st.phase !== "interrogacao" && (!tvMode || (st.phase === "turnos" && st.turnStep === "destino" && myTurn)) && (
                  <Board st={st} onMove={onMove} holdPawnAnim={!!overlay} presentationPriority={interventionPaused} />
                )}
              </div>
              <div data-lb={st.phase === "interrogacao" ? undefined : "partida:action"} className="area-right">
                <header data-lb={st.phase === "interrogacao" ? undefined : "partida:header"} className="game-topbar" aria-label="Botões da mesa">
                  <button type="button" onClick={onEditLayout} aria-label="Modo Desenvolvedor Visual"
                    className="rounded-lg border-2 border-[var(--accent)] bg-[var(--surface)] px-3 py-1.5 font-display text-sm font-black text-[var(--accent)]">🛠️</button>
                  <button type="button" onClick={() => setDrawer("mesa")} aria-label="Abrir o bate-papo da história e o menu da mesa"
                    className="rounded-full bg-[var(--accent)] px-4 py-1.5 font-display text-sm font-black text-[var(--on-accent)]">📖 História</button>
                  <button type="button" onClick={() => setDrawer("menu")} aria-label="Abrir o menu da mesa"
                    className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 font-display text-sm font-black">☰</button>
                  <span className="flex-1" />
                  <button type="button" onClick={onBack} aria-label="Voltar ao início"
                    className="rounded-lg border-2 border-[var(--accent)] bg-[#241a08] px-3 py-1.5 font-display text-sm font-black text-[var(--accent)]">←</button>
                  <button type="button" onClick={requestExit} aria-label="Sair da mesa"
                    className="rounded-lg border-2 border-[var(--blood)] bg-[#2c1714] px-3 py-1.5 font-display text-sm font-black text-[#f0b8b0]">Sair</button>
                </header>
                {notice && <p role="alert" className="mb-2 rounded-lg bg-[#3a1512] px-3 py-2 text-[#f0b8b0]">{notice}</p>}
                {queueNotice && <p role="status" className="mb-2 rounded-lg bg-[#241a08] px-3 py-2 text-[#efe3c8]">{queueNotice}</p>}
                <div className={`instruction-box ${myTurn || st.phase === "votacao" ? "instruction-mine" : "instruction-waiting"}`}>
                  <p className="font-display text-[11px] font-bold tracking-[.2em] text-[var(--accent)]">
                    {st.phase !== "fim" ? `Rodada ${st.round}/${st.totalRounds}${st.extraRound ? " (extra)" : ""} · 🔎 ${st.proofsFound}/${st.proofsTotal} · ` : ""}{PHASE_LABEL[st.phase]?.toUpperCase()}
                  </p>
                  <p className="text-lg font-bold leading-snug" role="status">{instruction}</p>
                  <TurnClock st={st} doAct={doAct} />
                </div>
                <DiscussionPanel st={st} />
                {me.notices?.length > 0 && secretDismissedKey !== me.notices.join("|") && (
                  <div className="secret-notice mt-2 rounded-lg border border-[var(--accent)] bg-[#241a08] px-3 py-2 text-[14px]" role="status" aria-label="Avisos secretos, só você sabe">
                    {me.notices.slice(-3).map((n: string, i: number) => <p key={i}>🤫 Só você sabe: {n}</p>)}
                    <button type="button" className="secret-notice-ok"
                      aria-label="Entendi o aviso secreto, esconder"
                      onClick={() => setSecretDismissedKey(me.notices.join("|"))}>
                      Entendi ✓
                    </button>
                  </div>
                )}
                {/* Ação da vez NO FLUXO da coluna direita (reteste
                    1u: o painel flutuante cobria o "Entendi" do
                    segredo e as bolinhas/botões). Aqui ela empurra
                    o resto para baixo e nunca fica sobre nada. */}
                {frontVisible && (
                  <div className={`front-cta ${frontBannerOnly ? "front-cta-banner-only" : ""}`} role="region" aria-label="Ação da vez">
                    <div data-lb="partida:frente" className="front-cta-panel">
                      <p className="front-cta-title" role="status">{frontTitle}</p>
                      {frontHint && <p className="front-cta-hint">{frontHint}</p>}
                      {frontCtas.length > 0 && (
                        <div className="front-cta-btns">
                          {frontCtas.map((c) => (
                            <button key={c.aria} type="button"
                              className={`front-cta-btn ${c.ghost ? "front-cta-btn-ghost" : ""} ${c.blink ? "front-cta-btn-blink" : ""}`} disabled={busy}
                              aria-label={c.aria} onClick={() => (c.onClick ? c.onClick() : doAct(c.act as string, c.args))}>
                              {busy ? "⏳ Um instante…" : c.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
                {st.intervenedThisScene && !interveneHold && (
                  <p className="mt-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[14px]" role="status">
                    ⚔️ Nesta cena já interveio <strong>{st.intervenedThisScene.byName}</strong> — só um intervém por cena. Na próxima cena libera.
                  </p>
                )}
                {tvMode && (
                  <div className="tv-hand-mode mt-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2" role="status"
                    aria-label="Modo mão: a mesa está na TV com o mesmo código da sala; aqui só suas cartas e o mini mapa do seu personagem">
                    <p className="flex items-center gap-2 text-[14px]">
                      <span className="flex-1">📺 Mesa na TV (mesmo código <strong>{code}</strong>) — telefone em <strong>modo mão</strong>: só suas cartas e o mini mapa do seu personagem.</span>
                      <button type="button" onClick={toggleTvMode} className="shrink-0 font-display text-[13px] font-black text-[var(--accent)] underline">mostrar mapa</button>
                    </p>
                    <MiniMapMine st={st} />
                  </div>
                )}
                <ActionPanel st={st} doAct={doAct} busy={busy} myTurn={myTurn && !st.intervention}
                  hideRoom={hideRoom} setHideRoom={setHideRoom}
                  onOpenVoting={() => setVoteSceneOpen(true)}
                  credGiveAll={credGiveAll} setCredGiveAll={setCredGiveAll} />
                {/* Um painel de credibilidade por vez (teste 31/12):
                    com as bolinhas na tela (prévia ou aprovadas), o
                    painel antigo sai — nada de dois ao mesmo tempo.
                    Na interrogação as bolinhas somem e a fileira
                    volta (é nela que o Detetive escolhe quem senta);
                    se ele rejeitar as bolinhas, o painel antigo volta. */}
                {!tvMode && (st.phase === "interrogacao" || ballsDecision === "rejected") && <div data-lb={st.phase === "interrogacao" ? undefined : "partida:credibilidade"}><PlayersStrip st={st} layout={layout} doAct={doAct} busy={busy} presentationPending={!!overlay || investigationOpeningPending} /></div>}
                {st.phase === "fim" && <Finale st={st} doAct={doAct} busy={busy} onBack={onBack} onExit={requestExit} onOpenChat={() => setDrawer("mesa")} />}
              </div>
              <div data-lb={st.phase === "interrogacao" ? undefined : "partida:bottom"} className="area-bottom">
                {st.phase === "interrogacao" ? <ProofsOnlyPanel st={st} /> : (
                <BottomStrip st={st} layout={layout} selIdx={Math.min(selCardIdx, Math.max(0, me.hand.length - 1))}
                  identityOpen={identityOpen} setIdentityOpen={setIdentityOpen}
                  doAct={doAct} busy={busy} diceSceneOpen={diceOpen} narrationBusy={narrationBusy || encounterOpeningPending}
                  showCharacter={!eventOpen && !diceOpen && !sceneOpen}
                  onSelect={(i: number) => { setSelCardIdx(i); setTargetId(""); setTarget2Id(""); }} />)}
              </div>
              <div className="area-cardfull">
                {st.phase !== "interrogacao" && ballsDecision !== "rejected" && (
                  <div data-lb="partida:bolinhas" className="cred-balls-slot">
                    <CredibilityBalls st={st} decision={ballsDecision} onDecide={decideBalls} />
                  </div>
                )}
                {st.phase !== "interrogacao" && (
                <div data-lb="partida:cardfull" className="cardfull-slot">
                {/* Congelado intervir: a carta de trás sai da tela
                    (pancada 1o: "Próxima carta" coberta pelo diálogo
                    e ainda clicável na árvore de acessibilidade). */}
                {!interveneFrozen && <CardFullPanel st={st} selIdx={selCardIdx}
                  onSelect={(i: number) => { setSelCardIdx(i); setTargetId(""); setTarget2Id(""); }}
                  targetId={targetId} setTargetId={setTargetId}
                  target2Id={target2Id} setTarget2Id={setTarget2Id}
                  choosingIntervene={choosingInterveneCard}
                  onBackToPause={cancelInterveneBack}
                  doAct={doAct} />}
                </div>)}
              </div>
            </div>
          </>
        )}
      </main>
      <NarrationSkip />
      <YourTurnSplash
        active={myTurn && !overlay && !narrationBusy && !drawer && !interveneFrozen && proofArtQueue.length === 0 && !["lobby", "fim"].includes(st.phase)}
        turnKey={`${st.phase}|${st.round}|${st.actorId ?? ""}|${st.turnStep ?? ""}|${st.discussionQueue?.[0] ?? ""}|${st.interrogation?.seq ?? ""}|${st.interrogation?.step ?? ""}`} />
      <DiscussionScene st={st} audioOn={sceneAudio.on}
        blocked={!!overlay || !!drawer || proofArtQueue.length > 0} />
      {proofCandidate && proofStarted && (
        <ProofArtDialog proof={proofArtQueue[0]} kicker={proofArtQueue[0].artKicker} stage
          onClose={() => setProofArtQueue((q) => q.slice(1))} />
      )}
      <FinalScenes st={st} audioOn={sceneAudio.on} blocked={!!overlay || interveneFrozen} />
      {(iHoldIntervene || intervenePending) && (
        <IntervenePicker key={interveneHold?.seq ?? "pending"} st={st}
          busy={busy || !iHoldIntervene} pending={!iHoldIntervene}
          doAct={(type: string, extra: S = {}) => {
            if (type === "cancelIntervene") { cancelInterveneBack(); return; }
            doAct(type, extra);
          }} />
      )}
      {interveneHold && !iHoldIntervene && (
        <div className="intervene-hold-banner" role="status"
          aria-label={`Jogo parado: ${interveneHold.byName} apertou intervir e está escolhendo a carta`}>
          ⏸️ <strong>JOGO PARADO</strong> — {interveneHold.byName} apertou INTERVIR e está
          escolhendo a carta; a cena continua quando ela entrar.
        </div>
      )}
      {credSplash && (
        <div key={credSplash.key} className={`cred-splash ${credSplash.delta > 0 ? "cred-splash-up" : "cred-splash-down"}`}
          role="status" aria-label={`Sua credibilidade ${credSplash.delta > 0 ? "subiu" : "caiu"} ${Math.abs(credSplash.delta)}: agora é ${credSplash.cred}`}>
          <span className="cred-splash-delta">{credSplash.delta > 0 ? `+${credSplash.delta}` : credSplash.delta} ⭐</span>
          <span className="cred-splash-sub">sua credibilidade agora é {credSplash.cred}</span>
        </div>
      )}
      {/* Acontecendo agora fora da área do mapa (ela corta o que
          passa dela): ancorado na coluna direita, compacto. */}
      {st.phase !== "lobby" && st.phase !== "interrogacao" && !overlayOpen && !pendingEventCard && !frontVisible && !drawer && !showInterveneFloat
        && !(votingPhase && voteSceneOpen)
        && !(me.notices?.length > 0 && secretDismissedKey !== me.notices.join("|"))
        && !(st.phase === "turnos" && st.turnStep === "destino" && myTurn) && (
        <HappeningNow st={st} actor={actor} onOpenStory={() => setDrawer("mesa")} />
      )}
      {showInterveneFloat && (
        <div className={`intervene-float ${sceneOpen || diceOpen ? "intervene-float-over-dialog" : ""}`} style={{ zIndex: 90 }} role="region" aria-label="Intervir com carta de Ação quando quiser">
          <button type="button" className="intervene-float-btn"
            aria-label="Você quer intervir? Intervir agora com uma carta de Ação"
            onClick={chooseIntervene}>
            ⚔️ Você quer intervir?
          </button>
          {iAmWaitingIntervention ? (
            <button type="button" className="intervene-float-pass" disabled={busy}
              aria-label="Não vou intervir, continuar o jogo"
              onClick={() => doAct("passIntervention")}>
              ▶️ Continuar
            </button>
          ) : (
            <button type="button" className="intervene-float-dismiss"
              aria-label="Agora não: esconder o convite de intervir pelo resto desta rodada"
              onClick={() => { setInterveneDismissedKey(interveneDismissKey); setInterveneDismissedRound(st.round); }}>
              agora não ✕
            </button>
          )}
        </div>
      )}
      {eventOpen && (
        <EventOverlay st={st} audioOn={sceneAudio.on} priority={interventionPaused}
          onClose={(seq: number) => { setSeenEventSeq((prev: number) => Math.max(prev, seq)); if (st.lastDice) setSeenDiceSeq((prev: number) => Math.max(prev, st.lastDice.seq)); }}
          canAck={st.phase === "evento" && st.eventDrawn && myTurn} onExit={requestExit}
          onAck={(seq: number) => { setSeenEventSeq((prev: number) => Math.max(prev, seq)); if (st.lastDice) setSeenDiceSeq((prev: number) => Math.max(prev, st.lastDice.seq)); doAct("ackEvent"); }} />
      )}
      {diceOpen && <DiceOverlay dice={st.lastDice} audioOn={sceneAudio.on} players={st.players} priority={interventionPaused} onClose={(seq: number) => setSeenDiceSeq((prev: number) => Math.max(prev, seq))} onExit={requestExit} />}
      {sceneOpen && <SceneOverlay scene={st.lastScene} audioOn={sceneAudio.on} priority={interventionPaused} onClose={(seq: number) => setSeenSceneSeq((prev: number) => Math.max(prev, seq))} />}
      {voteCandidate && voteStarted && (
        <VotingScene st={st} me={me} doAct={doAct} busy={busy}
          onClose={() => setVoteSceneOpen(false)} />
      )}
      {rebateCandidate && rebateStarted && (
        <RebatePrompt key={st.rebate.seq} st={st} doAct={doAct} busy={busy} />
      )}
      {drawer && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/60" role="dialog" aria-label={drawer === "menu" ? "Menu da mesa" : drawer === "mesa" ? "Bate-papo da história" : drawer === "biografia" ? "Biografia da partida" : "Regras"}
          onClick={() => setDrawer(null)}>
          <div className="drawer-panel mx-auto flex max-h-[662.4px] w-full max-w-2xl flex-col rounded-t-3xl border-t-2 border-[var(--accent)] bg-[var(--surface)] p-4 pb-4"
            onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 flex items-center gap-2">
              <h2 className="font-display text-lg font-bold">
                {drawer === "menu" ? "☰ Menu da mesa" : drawer === "mesa" ? "📖 Bate-papo da história" : drawer === "biografia" ? "📖 Biografia" : "❓ Como jogar"}
              </h2>
              <span className="flex-1" />
              <button type="button" aria-label="Fechar painel" onClick={() => setDrawer(null)} className="h-10 w-10 rounded-full border border-[var(--border)] text-xl">×</button>
            </div>
            {drawer === "menu" && (
              <div data-lb="conversa:menu" className="drawer-menu grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setDrawer("mesa")}
                  className="rounded-xl bg-[var(--emerald)] px-3 py-3.5 font-display text-base font-black text-white">📖 Bate-papo da história</button>
                <button type="button" onClick={() => setDrawer("biografia")}
                  className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-3.5 font-display text-base font-black">📖 Biografia</button>
                <button type="button" onClick={() => setDrawer("regras")}
                  className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-3.5 font-display text-base font-black">❓ Como jogar</button>
                <button type="button" onClick={() => { setDrawer(null); setTransmitOpen(true); }}
                  className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-3.5 font-display text-base font-black">📺 Transmitir na TV</button>
                <button type="button" onClick={() => { setDrawer(null); setInviteOpen(true); }}
                  className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-3.5 font-display text-base font-black">✉️ Convidar pessoas</button>
                <button type="button" onClick={() => { setDrawer(null); onEditLayout(); }}
                  className="rounded-xl border-2 border-[var(--accent)] bg-[var(--bg)] px-3 py-3.5 font-display text-base font-black text-[var(--accent)]">🛠️ Modo Desenvolvedor Visual</button>
                <button type="button" onClick={() => { decideBalls("preview"); setDrawer(null); }}
                  aria-label="Ver a prévia das bolinhas dos personagens com o número da credibilidade"
                  className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-3.5 font-display text-base font-black">👀 Prévia das bolinhas ⭐</button>
                {!["lobby", "fim", "votacao", "votacaoEvento"].includes(st.phase) && (
                  <button type="button" disabled={busy}
                    onClick={() => { setDrawer(null); doAct("requestVote"); }}
                    className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--bg)] px-3 py-3.5 font-display text-base font-black disabled:opacity-40">
                    {st.wantsVote[me.id] ? "✓ Votação pedida — retirar" : "🗳️ Pedir votação final"}
                  </button>
                )}
                <button type="button" aria-pressed={tvMode}
                  onClick={() => { toggleTvMode(); setDrawer(null); }}
                  className={`col-span-2 rounded-xl border-2 px-3 py-3.5 font-display text-base font-black ${tvMode ? "border-[var(--accent)] bg-[#241a08] text-[var(--accent)]" : "border-[var(--border)] bg-[var(--bg)]"}`}>
                  {tvMode ? "📺 Mesa na TV ligada — mostrar mapa no telefone" : "📺 Mesa na TV — telefone vira modo mão (cartas + mini mapa)"}
                </button>
                <div className="col-span-2 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5">
                  <span className="font-display text-sm font-bold text-[var(--dim)]">Som:</span>
                  <SceneAudioControls sceneAudio={sceneAudio} music={music} onExit={requestExit} />
                </div>
              </div>
            )}
            {drawer === "mesa" && (
              <>
                <div data-lb="conversa:conversa" className="flex min-h-0 flex-1 flex-col">
                <ChatTabs st={st} mode="player" busy={busy}
                  onSendPlayer={(msg: S) => doAct("chat", { text: msg.text, replyToSeq: msg.replyToSeq })} />
                <p className="drawer-chat-note mt-1 shrink-0 text-sm italic text-[var(--dim)]">Cada carta jogada vira uma cena aqui, com fala da personalidade e reação do alvo. Responda interpretando seu personagem — continua sendo um RPG. Quem assiste pela TV conversa na aba 👀.</p>
                </div>
              </>
            )}
            {drawer === "biografia" && (
              <div data-lb="paineis:biografia" className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
                <p className="biography-story-count" role="status">
                  📖 {st.storySceneCount ?? 0} cena(s) da história escritas pelas cartas e pela mesa.
                </p>
                {st.biography.map((b: S) => (
                  <p key={b.seq} className={`rounded-lg px-3 py-1.5 text-[16px] leading-snug ${b.kind === "historia" ? "biography-historia" : b.kind === "event" ? "bg-[#241a08] font-semibold" : b.kind === "bad" ? "bg-[#2c1714]" : b.kind === "good" ? "bg-[#17301f]" : b.kind === "fala" ? "italic text-[var(--dim)]" : "bg-[var(--surface2)]"}`}>
                    <span className="mr-2 text-sm text-[var(--dim)]">R{b.round}</span>{b.text}
                  </p>
                ))}
              </div>
            )}
            {drawer === "regras" && <div data-lb="paineis:regras" className="flex min-h-0 flex-1"><RulesText /></div>}
            <div className="mt-3 shrink-0">
              <BackExitRow onBack={() => setDrawer(null)} onExit={requestExit} backLabel="← Voltar ao jogo" />
            </div>
          </div>
        </div>
      )}
      {transmitOpen && <TransmitPanel code={code} onClose={() => setTransmitOpen(false)} onExit={requestExit} />}
      {inviteOpen && <InvitePanel code={code} playerCount={st.players.length} onClose={() => { setInviteOpen(false); onInviteClosed?.(); }} onExit={requestExit} />}

      {exitConfirm && (
        <ExitConfirm code={code} onCancel={() => setExitConfirm(false)}
          onConfirm={() => { setExitConfirm(false); leave(); }} />
      )}
    </div>
  );
}

function Lobby({ st, code, doAct, busy, onTransmit, onInvite }: S) {
  const me = st.me;
  const count = st.players.length;
  const missing = Math.max(0, 4 - count);
  const [linkCopied, setLinkCopied] = useState(false);
  const [tvCopied, setTvCopied] = useState(false);
  const [copyError, setCopyError] = useState("");
  const link = roomLink(code);
  const copyRoomLink = async () => {
    setCopyError("");
    if (await copyText(link)) { setLinkCopied(true); return; }
    setCopyError(`Não consegui copiar sozinho — o link da sala é: ${link}`);
  };
  const copyTvLink = async () => {
    setCopyError("");
    if (await copyText(tvLink(code))) { setTvCopied(true); return; }
    setCopyError(`Não consegui copiar sozinho — o link da TV é: ${tvLink(code)}`);
  };
  return (
    <section aria-label="Sala de espera" className="lobby-section">
     <div className="lobby-col-main">
      <div data-lb="sala:codigo">
      <div className="lobby-banner relative overflow-hidden rounded-2xl border border-[var(--border)]">
        <MansionBoardArt slice rooms={st.roomDefs} className="h-24 w-full" />
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/45 text-center">
          <p className="font-display text-sm font-bold tracking-[.25em] text-[#efe3c8]">CÓDIGO DA MESA</p>
          <p className="lobby-code font-display text-6xl font-black tracking-[.25em] text-[var(--accent)]">{code}</p>
        </div>
      </div>

      <p className="lobby-status mt-2.5 text-center text-lg leading-snug" role="status">
        <strong>{count} na mesa</strong>
        {missing > 0
          ? <> — <strong className="text-[#f0b8b0]">faltam {missing} para começar</strong> (mínimo 4)</>
          : <> — <strong className="text-[#7fc8a4]">já dá para iniciar a partida!</strong></>}
      </p>
      </div>
      <div data-lb="sala:acoes">

      {/* Three big, clear things, no scrolling needed: room link for
          people to join, add robot, start the match. */}
      <div className="lobby-link-actions mt-2 grid grid-cols-2 gap-2">
        <button type="button" onClick={copyRoomLink}
          className="rounded-xl bg-[var(--accent)] px-3 py-4 font-display text-lg font-black text-[var(--on-accent)] disabled:opacity-40">
          🔗 Copiar link da sala
        </button>
        <a href={`https://wa.me/?text=${encodeURIComponent(inviteTextFor(code))}`} target="_blank" rel="noreferrer"
          className="rounded-xl border border-[var(--emerald)] bg-[#12291d] px-3 py-4 text-center font-display text-lg font-black text-[#7fc8a4]">
          💬 Mandar convite no WhatsApp
        </a>
      </div>
      {linkCopied && <p role="status" className="mt-1.5 rounded-lg border border-[var(--emerald)] bg-[#12291d] px-3 py-2 text-center text-[16px]">✅ Link da sala copiado!</p>}
      <button type="button" onClick={copyTvLink}
        className="lobby-tv-btn mt-2 w-full rounded-xl border-2 border-[var(--accent)] bg-[#241a08] px-3 py-3.5 font-display text-lg font-black text-[var(--accent)] disabled:opacity-40">
        📺 Copiar link da TV como mesa
      </button>
      {tvCopied && <p role="status" className="mt-1.5 rounded-lg border border-[var(--emerald)] bg-[#12291d] px-3 py-2 text-center text-[16px]">✅ Link da TV copiado! Abra ele no navegador da TV e a mesa aparece — sem cartas, só o público.</p>}
      {copyError && <p role="alert" className="mt-1.5 break-all rounded-lg bg-[#3a1512] px-3 py-2 text-[15px] text-[#f0b8b0]">{copyError}</p>}

      {me.host ? (
        <div className="lobby-host-actions mt-2 space-y-2">
          <button type="button" onClick={() => doAct("addBot")} disabled={busy || count >= 8}
            className="w-full rounded-xl border-2 border-[var(--emerald)] bg-[#12291d] px-4 py-4 font-display text-xl font-black text-[#7fc8a4] disabled:opacity-40">
            🤖 Adicionar robô
          </button>
          <button type="button" onClick={() => doAct("start")} disabled={busy || missing > 0}
            className="w-full rounded-xl bg-[var(--accent)] px-4 py-4 font-display text-xl font-black text-[var(--on-accent)] disabled:opacity-50">
            {busy ? "▶️ Iniciando…" : missing > 0
              ? `▶️ Iniciar partida — faltam ${missing} ${missing === 1 ? "jogador" : "jogadores"}`
              : "▶️ Iniciar partida"}
          </button>
          {missing > 0 && (
            <button type="button" onClick={() => doAct("fillAndStart")} disabled={busy}
              className="w-full rounded-xl border-2 border-[var(--accent)] bg-[#241a08] px-4 py-4 font-display text-lg font-black text-[var(--accent)] disabled:opacity-40">
              🤖 Completar com robôs e começar
            </button>
          )}
        </div>
      ) : (
        <p className="mt-2 text-center text-lg italic text-[var(--dim)]">
          {missing > 0
            ? `Faltam ${missing} para começar — mande o link da sala.`
            : "Aguardando iniciar a partida…"}
        </p>
      )}

      <div className="lobby-more-actions mt-2 grid grid-cols-2 gap-2">
        <button type="button" onClick={onInvite}
          className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 font-display text-sm font-bold">
          ✉️ Convidar pessoas
        </button>
        <button type="button" onClick={onTransmit}
          className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 font-display text-sm font-bold">
          📺 Transmitir na TV
        </button>
      </div>
      </div>
     </div>
     <div data-lb="sala:jogadores" className="lobby-col-side">
      <h2 className="lobby-players-title mt-4 font-display text-base font-bold tracking-wider text-[var(--accent)]">
        NA MESA ({count}/8) — mínimo 4
      </h2>
      <ul className="lobby-players mt-2 space-y-2">
        {st.players.map((p: S) => (
          <li key={p.id} className="flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
            <PawnFigure color={p.color} letter={p.name.slice(0, 1).toUpperCase()} className="h-11 shrink-0" />
            <span className="flex-1 text-lg">
              {p.name} {p.bot ? <span className="text-sm text-[var(--dim)]">(robô)</span>
                : <span className={`presence-badge ${p.online === false ? "presence-off" : "presence-on"}`}>{p.online === false ? "● saiu/offline" : "● online"}</span>}
              {p.host && <span className="text-sm text-[var(--accent)]"> · abriu a mesa</span>}
              {st.detectiveChoice === p.id && <span className="block text-sm">🕵️ será o Detetive (mestre da mesa)</span>}
            </span>
            {me.host && st.detectiveChoice !== p.id && (
              <button type="button" onClick={() => doAct("setDetective", { targetId: p.id })} disabled={busy}
                className="rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-sm">Fazer Detetive</button>
            )}
            {me.host && p.bot && (
              <button type="button" aria-label={`Remover ${p.name}`} onClick={() => doAct("removeBot", { targetId: p.id })} disabled={busy}
                className="rounded-lg px-2 py-1.5 text-[var(--dim)] underline">remover</button>
            )}
          </li>
        ))}
      </ul>

      {me.host && count >= 4 && (
        <p className="lobby-note mt-3 text-center text-[15px] italic text-[var(--dim)]">
          {count} jogadores = {count - 1} rodadas e {count - 1} provas.
        </p>
      )}
     </div>
    </section>
  );
}

// Bolinhas dos OUTROS personagens (Yuri): foto circular de cada
// um que está na sala com o número da credibilidade dele — eu
// não entro, a minha fica no meu retrato. PRÉVIA para ele ver o
// visual antes de valer: só vira definitivo com o "Gostei" dele.
// Sem selo +1/−2 aqui: o +1/−2 grande aparece só na tela de
// quem mudou (decisão do Yuri).
function CredibilityBalls({ st, decision, onDecide }: S) {
  const suspects = st.players.filter((p: S) => p.cred !== null && p.cred !== undefined && p.id !== st.me?.id)
    .slice().sort((a: S, b: S) => b.cred - a.cred);
  const detectiveP = st.players.find((p: S) => (p.cred === null || p.cred === undefined) && p.id !== st.me?.id);
  const lowest = suspects.length > 1 ? suspects[suspects.length - 1].cred : null;
  const preview = decision === "preview";
  const ball = (p: S, isDetective: boolean) => {
    const isLowest = !isDetective && p.cred === lowest;
    const isActor = st.actorId === p.id;
    const isMe = st.me?.id === p.id;
    return (
      <li key={p.id}
        className={`cred-ball ${isLowest ? "cred-ball-lowest" : ""} ${isActor ? "cred-ball-actor" : ""}`}
        aria-label={isDetective
          ? `${p.name}, o Detetive, fora do ranking, sem credibilidade`
          : `${p.name}, ${p.personality ?? ""}, credibilidade ${p.cred}${isLowest ? ", menor credibilidade, risco de prisão no final" : ""}${p.jailed ? `, ${adj(p.name, p.personality, "preso", "presa")}` : ""}${isMe ? ", você" : ""}`}>
        <span className="cred-ball-face" style={{ borderColor: isLowest ? "#e0524a" : p.color }}>
          <CharacterFace player={p} size={64}
            mood={p.jailed ? "preso" : isDetective ? "confiante" : isLowest ? "nervoso" : p.cred >= 8 ? "alegre" : p.cred >= 6 ? "confiante" : "neutro"} />
          <span className={`cred-ball-num ${isLowest ? "cred-ball-num-lowest" : ""}`} aria-hidden>
            {isDetective ? "🎩" : p.cred}
          </span>
          {p.jailed && <span className="cred-ball-jailed" aria-hidden>⛓</span>}
        </span>
        <span className="cred-ball-name" style={{ color: p.color }}>
          {p.name}{isMe ? " (você)" : ""}{!p.bot && p.online === false ? " · saiu" : ""}
        </span>
      </li>
    );
  };
  return (
    <section aria-label={preview
      ? "Prévia das bolinhas dos personagens com o número da credibilidade, para aprovação"
      : "Bolinhas dos personagens com o número da credibilidade"}
      className={`cred-balls ${preview ? "cred-balls-preview" : ""}`}>
      <p className="cred-balls-title">
        ⭐ CREDIBILIDADE DOS OUTROS
        {preview && <span className="cred-balls-badge">PRÉVIA — vê se gostou</span>}
      </p>
      <ul className={`cred-balls-row ${suspects.length + (detectiveP ? 1 : 0) > 5 ? "cred-balls-many" : ""}`}>
        {suspects.map((p: S) => ball(p, false))}
        {/* Detetive fora do ranking (reteste): sem credibilidade,
            ele vem depois de todos, nunca no topo. */}
        {detectiveP && ball(detectiveP, true)}
      </ul>
      {preview && (
        <div className="cred-balls-actions">
          <button type="button" className="cred-balls-approve"
            aria-label="Gostei das bolinhas de credibilidade, deixar assim de vez"
            onClick={() => onDecide("approved")}>
            ✅ Gostei — deixar assim
          </button>
          <button type="button" className="cred-balls-reject"
            aria-label="Não deixar as bolinhas de credibilidade, tirar a prévia"
            onClick={() => onDecide("rejected")}>
            ✕ Não deixar
          </button>
        </div>
      )}
    </section>
  );
}

function PlayersStrip({ st, layout, doAct, busy, presentationPending = false }: S) {
  const presentationBusy = useNarrationBusy() || !!st.presentationHold || presentationPending;
  // Sem selo +1/−2 dos outros aqui: o +1/−2 grande é só na tela
  // de quem mudou (Yuri). O número atual continua público.
  const suspects = st.players.filter((p: S) => p.cred !== null)
    .slice().sort((a: S, b: S) => b.cred - a.cred);
  const detectiveP = st.players.find((p: S) => p.cred === null);
  const highest = suspects[0]?.cred;
  const lowest = suspects[suspects.length - 1]?.cred;
  // Na interrogação os personagens ficam um do lado do outro, em
  // fileira horizontal com rolagem lateral se não couberem (Yuri:
  // "adicionar um scroll ou deixar um personagem do lado do outro"
  // — as colunas altas e estreitas ocupavam metade da tela).
  const interrogating = st.phase === "interrogacao";
  return (
    <section aria-label="Painel de credibilidade, do maior para o menor">
      <p className="mb-1 flex flex-wrap items-baseline gap-x-2 font-display text-[11px] font-bold tracking-[.18em] text-[var(--accent)]">
        {layout?.texts?.credTitle || DEFAULT_LAYOUT.texts.credTitle}
        <span className="font-body text-[12px] font-normal normal-case tracking-normal text-[#f0b8b0]">vermelho = risco de prisão no final</span>
        {interrogating && <span className="cred-row-hint font-body text-[12px] font-normal normal-case tracking-normal text-[var(--dim)]">personagens lado a lado — arraste para o lado se não couberem →</span>}
      </p>
      <ul className={`cred-list ${interrogating ? "cred-row" : ""}`}
        aria-label={interrogating ? "Personagens um do lado do outro, com foto, nome, personalidade e credibilidade" : undefined}>
        {suspects.map((p: S) => {
          const isLowest = p.cred === lowest && suspects.length > 1;
          const isHighest = p.cred === highest && !isLowest;
          // Na fileira da interrogação, quem ainda vai sentar é
          // tocável para o Detetive escolher (Yuri: um do lado
          // do outro, com scroll, tocável para interrogar).
          const canPick = interrogating && !st.interrogation && st.me?.id === st.detectiveId
            && (st.interrogationQueue ?? []).includes(p.id);
          const sittingNow = interrogating && st.interrogation?.targetId === p.id;
          const alreadyDone = interrogating && !sittingNow && (st.interrogatedIds ?? []).includes(p.id);
          const Tag: S = canPick ? "button" : "li";
          return (
            <Tag key={p.id}
              {...(canPick ? {
                type: "button", disabled: busy || presentationBusy,
                "aria-label": `Interrogar ${p.name} pela fileira de credibilidade, ${p.personality}, credibilidade ${p.cred}${presentationBusy ? " — aguardando a narração de abertura do Detetive terminar" : ""}`,
                onClick: () => doAct("interrogate", { targetId: p.id }),
              } : {})}
              className={`relative flex items-center gap-2 rounded-xl border-2 px-2 py-1 transition-all duration-500 ${isLowest ? "border-[#e0524a] bg-[#3a1512]" : isHighest ? "border-[var(--accent)] bg-[#241a08]" : "border-[var(--border)] bg-[var(--surface)]"} ${st.actorId === p.id ? "ring-2 ring-[#ffd94d]" : ""}`}>
              <span className="cred-rank w-5 shrink-0 text-center text-[11px] font-bold text-[var(--dim)]" aria-label={`posição ${suspects.filter((x: S) => x.cred > p.cred).length + 1} no ranking`}>{suspects.filter((x: S) => x.cred > p.cred).length + 1}º</span>
              {/* Lupinha da pista no ícone (Yuri): só aparece para
                  quem sabe — eu mesmo, ou quem viu no confronto.
                  TV e espectadores nunca veem. */}
              <span className="cred-photo relative shrink-0">
                {interrogating
                  ? <CharacterFace player={p} mood={isLowest ? "nervoso" : "neutro"} size={68} />
                  : <PawnFigure color={p.color} letter={p.name.slice(0, 1).toUpperCase()} className="h-8" />}
                {p.proofKnown && (
                  <span className="proof-known-badge" role="img"
                    aria-label={`${p.name} carrega uma prova (só você sabe)`} title="Carrega uma prova — só você sabe">🔎</span>
                )}
              </span>
              <span className="min-w-0 flex-1 leading-tight">
                <span className="cred-name block text-[14px] font-bold">{p.name}</span>
                <span className="cred-sub block text-[12px] italic text-[var(--dim)]">
                  {personalityLabel(p)} · {isLowest ? "⚠️ risco de prisão" : st.rooms[p.room]}
                  {!p.bot && p.online === false ? " · saiu/offline" : ""}
                  {p.jailed ? " · ⛓" : ""}{p.silenced ? " · 🤐" : ""}
                </span>
              </span>
              <span className={`cred-num shrink-0 font-display text-[26px] font-black leading-none ${isLowest ? "text-[#ff8a80]" : isHighest ? "text-[#ffd94d]" : ""}`}
                aria-label={`credibilidade ${p.cred}`}>
                {p.cred}
              </span>
              {canPick && <span className="cred-pick" aria-hidden>{presentationBusy ? "⏸️ Aguardando a narração…" : "🪑 Toque para interrogar"}</span>}
              {sittingNow && <span className="cred-done">🪑 {adj(p.name, p.personality, "sentado", "sentada")} agora</span>}
              {alreadyDone && <span className="cred-done">✓ já {adj(p.name, p.personality, "interrogado", "interrogada")}</span>}
            </Tag>
          );
        })}
        {detectiveP && (
          <li className="flex items-center gap-2 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-2 py-1">
            <span className="cred-photo relative shrink-0">
              {interrogating
                ? <CharacterFace player={detectiveP} mood="neutro" size={68} />
                : <PawnFigure color={detectiveP.color} letter={detectiveP.name.slice(0, 1).toUpperCase()} className="h-8 shrink-0" />}
            </span>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="cred-name block text-[14px] font-bold">{detectiveP.name}</span>
              <span className="cred-sub block text-[12px] italic text-[var(--dim)]">🕵️ O Detetive · fora do ranking · {st.rooms[detectiveP.room]}</span>
            </span>
            <span aria-hidden className="cred-det-hat text-lg">🎩</span>
          </li>
        )}
      </ul>
    </section>
  );
}

// ------------------------------------------------------- interrogation
// RPG table scene: the Detective drawn front-on, looking the suspect
// in the eye under the lamp, asking the question in a speech bubble.
// For EACH interrogated player he draws ONE fresh card from the top
// of the shuffled Detective deck — flipped in front of the table and
// applied to that player. No choosing, no reusing the same card.
function DetectiveFigure({ color, className, falseDetective }: S) {
  // Realistic noir portrait (generated for the game, owned bytes in
  // assets/detetive.webp): fedora, trench coat, interrogation lamp,
  // direct serious gaze at the suspect across the table.
  return (
    <span className={`relative block overflow-hidden rounded-2xl shadow-[0_10px_30px_rgba(0,0,0,.65)] ${className ?? ""}`}
      style={{ border: `2px solid ${color ?? "#c9a227"}` }}>
      <img src={detetiveImg}
        alt="Detetive realista de chapéu e sobretudo, sob a luz da luminária de interrogatório, olhando sério e direto para quem está diante dele"
        className="block aspect-[4/5] w-full object-cover object-[50%_8%]" />
      <span aria-hidden className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent" />
      {falseDetective && (
        <span className="absolute inset-x-0 bottom-0 bg-[#9e2b25]/90 px-1 py-0.5 text-center font-display text-[10px] font-black tracking-[.14em] text-white">
          FALSO DETETIVE
        </span>
      )}
    </span>
  );
}

// Cartas verdes duras deixam o Detetive mais agressivo na cena,
// além da rodada (Yuri: apontando/batendo conforme rodada e carta).
const HARSH_DETECTIVE_CARDS = new Set([
  "pressao_policial", "mentira_exposta", "verdade_consequencia", "jogo_psicologico",
]);

function InterrogationScene({ st, doAct, busy, myTurn, hideRoom, setHideRoom, tv, overlayPending = false }: S) {
  // Fila única também para o jogador humano (reteste 1y): cena
  // de investigação aparece, narração de abertura toca até
  // terminar, só então Interrogar/dado/resposta liberam.
  const presentationBusy = useNarrationBusy() || !!st.presentationHold || overlayPending;
  const me = st.me;
  const det = st.players.find((p: S) => p.id === st.detectiveId);
  const inter = st.interrogation;
  const target = inter ? st.players.find((p: S) => p.id === inter.targetId) : null;
  const queue: S[] = (st.interrogationQueue ?? [])
    .map((id: string) => st.players.find((p: S) => p.id === id)).filter(Boolean);
  const done = inter?.done ?? (st.interrogatedIds?.length ?? 0);
  const total = inter?.total ?? done + queue.length;
  // Quem está sentado ainda não terminou: concluídos são os de
  // antes dele (pancada 1o: contador adiantado e "já interrogado"
  // antes do dado).
  const completed = Math.max(0, done - (inter ? 1 : 0));
  const falseDet = st.detectiveId !== st.originalDetectiveId;
  const [answer, setAnswer] = useState("");
  const [incriminateIds, setIncriminateIds] = useState<string[]>([]);
  const [hideProofId, setHideProofId] = useState("");
  const [openProof, setOpenProof] = useState<S>(null);
  const proofQuestionSeq = useRef(0);
  useEffect(() => {
    setAnswer("");
    setIncriminateIds([]);
    setHideProofId("");
  }, [inter?.seq]);
  useEffect(() => {
    if (!inter || inter.step !== "resposta" || tv || !myTurn || !(me?.proofs?.length)) return;
    if (proofQuestionSeq.current === inter.seq) return;
    // Fila única: a pergunta só entra depois da cena dos dados
    // da investigação (carta → dados → história → resultado).
    const trySpeak = () => {
      if (overlayPending || isPresentationBusy()) return false;
      proofQuestionSeq.current = inter.seq;
      let audioOn = true;
      try { audioOn = localStorage.getItem("mansao-audios-cenas") !== "0"; } catch { /* ignore */ }
      if (audioOn) speakDetectiveProofQuestion({
        ...speechHooks,
        key: `detetive-pista:${inter.seq}`,
        label: "Detetive pergunta da pista",
      });
      return true;
    };
    if (trySpeak()) return;
    const t = setInterval(() => { if (trySpeak()) clearInterval(t); }, 400);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inter?.seq, inter?.step, myTurn, tv, overlayPending]);
  // Agressividade da rodada + carta verde dura: calmo apontando,
  // firme apontando rápido, reta final batendo na mesa. A animação
  // existe desde a rodada 1 (antes só aparecia da 2 em diante e o
  // Yuri perguntou onde ela estava).
  const roundAggression = inter?.aggression
    ?? Math.min(4, Math.max(st.round, st.round >= st.totalRounds && st.totalRounds >= 3 ? 4 : st.round));
  const harshCard = (inter?.cards ?? []).some((c: S) => HARSH_DETECTIVE_CARDS.has(c.def));
  const aggression = Math.min(4, roundAggression + (harshCard && inter ? 1 : 0));
  const aggressionLabel = aggression >= 4 ? "clima pesado, encarando"
    : aggression === 3 ? "de pé, luz no rosto, batendo na mesa"
    : aggression === 2 ? "mais perto, mão na mesa, voz firme"
    : `calmo, apontando o dedo`;
  const phrases: string[] = inter?.phrases ?? (inter ? [inter.question] : []);
  const answerWith = (choice: string, extra: S = {}) =>
    doAct("interrogationAnswer", { choice, text: answer.trim() || undefined, ...extra });
  const greenCards: S[] = inter?.cards ?? (!inter ? (st.lastInterrogation?.cards ?? []) : []);
  // Ordem do Yuri: carta anunciada → dados contra o Detetive
  // (conversa negativa ou positiva) → história por trás da carta
  // + resposta → segue o resultado → some e próximo.
  const step = inter?.step ?? null;
  const rawDiceResult = inter?.dice ?? null;
  // Empate ganha: veredito pelos números, nunca bandeira antiga.
  const diceResult = rawDiceResult
    ? { ...rawDiceResult, hit: interrogationHit(rawDiceResult.targetRoll, rawDiceResult.detectiveRoll) }
    : null;
  // Fileira de personagens um do lado do outro, com rolagem
  // lateral e setas quando não cabem todos (Yuri).
  const queueRef = useRef<HTMLDivElement>(null);
  const scrollQueue = (dir: number) =>
    queueRef.current?.scrollBy({ left: dir * 480, behavior: "smooth" });

  return (
    <section aria-label="Cena de interrogação"
      className={`interrogation-scene interrogation-aggro-${aggression} ${tv ? "interrogation-tv" : ""} ${!inter && !tv && me?.id === st.detectiveId ? "interrogation-choosing" : ""}`}>
      <div className="interrogation-head">
        <h2>🕵️ SALA DE INTERROGAÇÃO</h2>
        <span className="interrogation-chip">
          {completed} de {total} já responderam{inter && target ? ` · agora: ${target.name}` : queue.length ? ` · faltam ${queue.length}` : ""} · um por um
        </span>
        <span className="interrogation-chip interrogation-aggro-chip" role="status">
          Rodada {st.round}: Detetive {aggressionLabel}{harshCard ? " (carta dura!)" : ""}
        </span>
        <span className="interrogation-chip" aria-label={`Baralho do Detetive embaralhado: ${st.decks.detective} carta(s) viradas para baixo`}>
          🎴 Baralho: {st.decks.detective} carta(s) · 1 nova do topo para cada um
        </span>
        <span className="interrogation-chip interrogation-steps-chip" role="status">
          {inter
            ? step === "dado" ? "1️⃣ Carta anunciada → 2️⃣ 🎲 dados contra o Detetive"
              : `3️⃣ História da carta + resposta → 4️⃣ ${diceResult?.hit ? `💥 negativa: ${target ? adj(target.name, target.personality, "atingido", "atingida") : "atingido"}` : "🛡️ positiva: escapou"}`
            : "Carta anunciada → 🎲 dados → história → resultado → próximo"}
        </span>
      </div>

      <div className="interrogation-body">
        <div data-lb="interrogacao:detetive" className={`detective-portrait-wrap detective-aggro-${aggression}`}>
          <DetectiveFigure color={det?.color} falseDetective={falseDet} className="detective-portrait" />
          <span aria-hidden className="detective-point">{aggression >= 4 ? "👀" : aggression === 3 ? "💡" : aggression === 2 ? "✋" : "👉"}</span>
          {aggression >= 3 && <span aria-hidden className="detective-bang">💥</span>}
          <span className="detective-aggro-badge" role="status">
            {aggression >= 4 ? "🌑 clima pesado" : aggression === 3 ? "💡 luz no rosto" : aggression === 2 ? "✋ mão na mesa" : "👉 calmo"}
          </span>
          <p className="detective-name" style={{ color: det?.color }}>{det?.name}</p>
          <p className="detective-role">
            {falseDet ? `${det?.personalityInfo?.icon ?? ""} ${det?.personality} — falso Detetive (Ordem do Coronel)` : "🕵️ O Detetive"}
          </p>
        </div>

        <div className="interrogation-side">
          <div data-lb="interrogacao:balao" className="interrogation-bubble">
            <span aria-hidden className="interrogation-bubble-tail" />
            {inter && target ? (
              <>
                <p className="interrogation-bubble-kicker">
                  {step === "dado"
                    ? `🎴 CARTA ANUNCIADA PARA ${String(target.name).toUpperCase()} · AGORA OS DADOS`
                    : `📖 HISTÓRIA POR TRÁS DA CARTA · OLHANDO PARA ${String(target.name).toUpperCase()}`}
                </p>
                <DetectivePhrases phrases={phrases} aggression={aggression} tv={tv} speakKey={inter.seq} />
              </>
            ) : (
              <>
                <p className="interrogation-bubble-kicker">UM POR UM</p>
                <DetectivePhrases tv={tv} aggression={aggression} speakKey={`fila-${st.round}-${done}`}
                  phrases={aggression >= 3
                    ? ["Chega de brincadeira!", "Quem senta diante de mim agora? Para cada um, uma carta nova do meu baralho."]
                    : ["Quem senta diante de mim agora? Para cada um de vocês, eu puxo uma carta nova do topo do meu baralho embaralhado."]} />
              </>
            )}
          </div>


          {!inter && st.lastInterrogation && (
            <p className="interrogation-last" role="status">
              Última pessoa interrogada: <strong>{st.lastInterrogation.answerName}</strong>
              {st.lastInterrogation.dice && (
                <> · 🎲 {st.lastInterrogation.dice.targetRoll} contra {st.lastInterrogation.dice.detectiveRoll} do Detetive — {interrogationHit(st.lastInterrogation.dice.targetRoll, st.lastInterrogation.dice.detectiveRoll) ? `💥 conversa negativa, foi ${adj(st.lastInterrogation.answerName, null, "atingido", "atingida")}` : "🛡️ conversa positiva, escapou"}</>
              )}
              {st.lastInterrogation.answer && <> · Resposta: “{st.lastInterrogation.answer}”</>}
            </p>
          )}

          {greenCards.length > 0 && (
            <div data-lb="interrogacao:cartaVerde" className="interrogation-green">
              {inter?.reshuffled && (
                <p className="interrogation-reshuffled" role="status">
                  🎴 O baralho acabou: o descarte foi reembaralhado e virou um baralho novo.
                </p>
              )}
              {greenCards.map((c: S) => (
                <div key={c.uid} className="layout-detective-card detective-green-card card-flip-in interrogation-green-card">
                  <p className="interrogation-green-kicker">
                    🟩 {inter
                      ? step === "dado" ? "CARTA PUXADA E ANUNCIADA — AGUARDANDO OS DADOS"
                        : diceResult?.hit ? `💥 DADOS: CONVERSA NEGATIVA — ${target ? adj(target.name, target.personality, "ATINGIDO", "ATINGIDA") : "ATINGIDO"}, A CARTA VAI VALER`
                        : `🛡️ DADOS: CONVERSA POSITIVA — NÃO ${target ? adj(target.name, target.personality, "ATINGIDO", "ATINGIDA") : "ATINGIDO"}, ESCAPOU`
                      : st.lastInterrogation?.dice?.hit ? `VALEU — FOI ${adj(st.lastInterrogation.answerName, null, "ATINGIDO", "ATINGIDA")}` : "NÃO VALEU — ESCAPOU"}
                    {" "}· PARA {String((inter ? target?.name : st.lastInterrogation?.answerName) ?? "").toUpperCase()}{c.bonus ? " · CARTA EXTRA" : ""}
                  </p>
                  <h3>{c.name}</h3>
                  <p>{c.text}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        {inter && target && (
          <aside className="interrogation-talk-portrait" style={{ borderColor: target.color }}
            aria-label={`Retrato de quem está conversando com o Detetive: ${target.name}, ${target.personality}, credibilidade ${target.cred}`}>
            <p className="talk-portrait-kicker">🎯 CONVERSANDO COM O DETETIVE</p>
            <CharacterFace player={target} mood={aggression >= 4 ? "assustado" : step === "dado" || aggression >= 3 ? "nervoso" : diceResult?.hit ? "assustado" : "confiante"} size={tv ? 200 : 172} />
            <p className="talk-portrait-name" style={{ color: target.color }}>{target.name}</p>
            <p className="talk-portrait-personality">{personalityLabel(target)}</p>
            <p className="talk-portrait-meta">⭐ {target.cred} de credibilidade{target.jailed ? ` · ⛓ ${adj(target.name, target.personality, "preso", "presa")}` : ""}<br />📍 {st.rooms[target.room]}</p>
            {inter.targetQuote && <p className="talk-portrait-quote">“{inter.targetQuote}”</p>}
            {step === "resposta" && diceResult && (
              <p className={`talk-portrait-dice ${diceResult.hit ? "talk-dice-hit" : "talk-dice-safe"}`} role="status">
                🎲 {diceResult.targetRoll} × {diceResult.detectiveRoll} do Detetive<br />
                {diceResult.hit ? `💥 NEGATIVA — ${adj(target.name, target.personality, "atingido", "atingida")}` : "🛡️ POSITIVA — escapou"}
              </p>
            )}
          </aside>
        )}
      </div>

      {/* Resposta sempre visível e tocável no rodapé da cena (Yuri
          não conseguiu responder: os botões ficavam no fim de uma
          rolagem escondida). Nada aqui depende de rolar a cena. */}
      <div data-lb="interrogacao:resposta" className="interrogation-actions">
        {!inter && !tv && me?.id === st.detectiveId && (
          <>
            <p className="interrogation-action-text">
              {presentationBusy
                ? <>🎙️ <strong>Aguardando a narração de abertura do Detetive terminar</strong> — os botões de interrogar liberam em seguida, um atrás do outro.</>
                : <>🎩 Toque em quem senta agora — você puxa <strong>1 carta nova do topo do baralho embaralhado</strong> para esse jogador, sem escolher qual vem.</>}
            </p>
            <div className="interrogation-queue-wrap">
              {queue.length > 3 && (
                <button type="button" className="interrogation-queue-arrow"
                  aria-label="Ver personagens anteriores da fileira"
                  onClick={() => scrollQueue(-1)}>‹</button>
              )}
              <div ref={queueRef} className="interrogation-queue"
                aria-label="Personagens para interrogar, um do lado do outro">
                {queue.map((p: S) => (
                  <button key={p.id} type="button" disabled={busy || presentationBusy}
                    aria-label={`Interrogar ${p.name}, ${p.personality}, credibilidade ${p.cred}${p.jailed ? `, ${adj(p.name, p.personality, "preso", "presa")}, mas senta para a investigação` : ""}${presentationBusy ? " — aguardando a narração de abertura do Detetive terminar" : ""}`}
                    onClick={() => doAct("interrogate", { targetId: p.id })}
                    className="interrogation-queue-btn" style={{ borderColor: p.color }}>
                    <CharacterFace player={p} mood="neutro" size={68} />
                    <span className="interrogation-queue-text">
                      <strong>{p.name}</strong>
                      <small className="queue-personality">{personalityLabel(p)}</small>
                      <small className="queue-cred-room">
                        <span className="queue-cred">⭐ {p.cred}</span> · {st.rooms[p.room]}
                        {p.jailed ? ` · ⛓ ${adj(p.name, p.personality, "preso", "presa")} — senta na investigação` : ""}
                        {p.interrogateNext ? ` · pediu para ser ${adj(p.name, p.personality, "interrogado", "interrogada")}` : ""}
                      </small>
                      <span className="queue-cta" aria-hidden>{presentationBusy ? "⏸️ Aguardando a narração…" : "🪑 Interrogar"}</span>
                    </span>
                  </button>
                ))}
              </div>
              {queue.length > 3 && (
                <button type="button" className="interrogation-queue-arrow"
                  aria-label="Ver mais personagens da fileira"
                  onClick={() => scrollQueue(1)}>›</button>
              )}
            </div>
            {queue.length > 2 && (
              <p className="interrogation-queue-hint">Personagens um do lado do outro — arraste para o lado{queue.length > 3 ? " ou toque nas setas" : ""} para ver todos →</p>
            )}
          </>
        )}
        {!inter && (tv || me?.id !== st.detectiveId) && (
          <p className="interrogation-action-text" role="status">
            {det?.name}, {falseDet ? "o falso Detetive" : "o Detetive"}, vai chamar o próximo.
            {queue.length > 0 && <> Ainda faltam: <strong>{queue.map((p: S) => p.name).join(", ")}</strong>.</>}
          </p>
        )}

        {inter && target && step === "dado" && !tv && myTurn && (
          <div className="interrogation-dice-step">
            <p className="interrogation-action-text">
              🎲 <strong>{target.name}, jogue os dados contra o Detetive agora</strong> — antes da história por trás da carta.
              <strong>Empate ganha:</strong> empatou ou você tirou maior, conversa <strong>positiva</strong> e você escapa da carta.
              Só se ele tirar maior a conversa é <strong>negativa</strong>.
            </p>
            <button type="button" className="interrogation-roll-btn" disabled={busy || presentationBusy}
              aria-label={`Jogar meu dado contra o Detetive para saber se a conversa vai ser negativa ou positiva`}
              onClick={() => doAct("rollInterrogationDice", {})}>
              🎲 JOGAR MEU DADO CONTRA O DETETIVE
            </button>
          </div>
        )}
        {inter && target && step === "resposta" && !tv && myTurn && (
          <div className="interrogation-answer">
            <p className="interrogation-action-text">
              👉 <strong>Sua vez de responder ao Detetive.</strong>
              {diceResult && (diceResult.hit
                ? <> Os dados deram conversa <strong>negativa</strong> ({diceResult.targetRoll} × {diceResult.detectiveRoll}): depois da resposta, a carta vale.</>
                : <> Os dados deram conversa <strong>positiva</strong> ({diceResult.targetRoll} × {diceResult.detectiveRoll}): você escapou da carta.</>)}
              {me.proofs.length
                ? <> Você carrega <strong>{me.proofs.length} pista(s)</strong>. O Detetive pergunta: <strong>“Você quer me contar mais alguma coisa sobre essa pista?”</strong> Entregue todas de uma vez (+1 ⭐ por pista verdadeira), incrimine só quem você roubou/adquiriu, esconda uma, ou só responda.</>
                : <> Escreva sua resposta (se quiser) e toque em responder.</>}
            </p>
            {me.proofs.length > 0 && (
              <div className="interrogation-proofs" aria-label="Pistas que você carrega, com arte e origem">
                {me.proofs.map((proof: S) => {
                  const canIncriminate = !!proof.acquiredFromId;
                  const chosen = incriminateIds.includes(proof.id);
                  return (
                    <div key={proof.id} className={`interrogation-proof-card ${proof.fake ? "is-fake" : ""}`}>
                      {proof.def && proofArt[proof.def] && (
                        <button type="button" className="interrogation-proof-art-btn"
                          aria-label={`Ver a arte da pista ${proof.name} grande`}
                          onClick={() => setOpenProof(proof)}>
                          <img src={proofArt[proof.def]} alt={`Arte da pista ${proof.name}`} />
                        </button>
                      )}
                      <span>
                        <strong>{proof.name}</strong>
                        <small>{proofOriginLabel(proof)}</small>
                        {proof.fake && <small>⚠️ Se entregar, o Detetive examina: pista falsa não dá +1 e quem forjou perde 1.</small>}
                      </span>
                      {canIncriminate && (
                        <button type="button" aria-pressed={chosen}
                          aria-label={`${chosen ? "Não incriminar" : "Incriminar"} ${proof.acquiredFromName} com a pista ${proof.name}`}
                          className={`incriminate-toggle ${chosen ? "is-on" : ""}`}
                          onClick={() => setIncriminateIds((cur) =>
                            cur.includes(proof.id) ? cur.filter((id) => id !== proof.id) : [...cur, proof.id])}>
                          {chosen ? "✓ Incriminando" : `👉 Incriminar ${proof.acquiredFromName}`}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {me.silenced ? (
              <p className="interrogation-silenced">🤐 Silêncio Forçado: você não pode responder falando nesta rodada — mas ainda decide a prova abaixo.</p>
            ) : (
              <textarea aria-label="Sua resposta ao Detetive" value={answer} onChange={(e) => setAnswer(e.target.value)}
                {...FIELDS.act.text} rows={2}
                placeholder={`Responda como ${me.personality ?? "seu personagem"}… (entra na conversa e na biografia; frase livre fica como legenda)`}
                className="interrogation-answer-input" />
            )}
            <div className={`interrogation-btns ${me.proofs.length ? "interrogation-btns-3" : ""}`}>
              {me.proofs.length > 0 && (
                <button type="button" className="interrogation-btn interrogation-btn-deliver" disabled={busy || presentationBusy}
                  aria-label={`Responder e entregar todas as ${me.proofs.length} pistas ao Detetive${incriminateIds.length ? `, incriminando ${incriminateIds.length} pessoa(s)` : ""}`}
                  onClick={() => answerWith("entregar", {
                    proofIds: me.proofs.map((proof: S) => proof.id),
                    incriminateProofIds: incriminateIds,
                  })}>
                  ✅ Entregar todas ({me.proofs.length}) ao Detetive (+{me.proofs.filter((proof: S) => !proof.fake).length} ⭐)
                  {incriminateIds.length ? ` · incriminar ${incriminateIds.length}` : ""}
                </button>
              )}
              {me.proofs.length > 0 && (
                <span className="interrogation-hide">
                  <select aria-label="Pista para esconder" value={hideProofId || me.proofs[0]?.id || ""}
                    onChange={(e) => setHideProofId(e.target.value)}>
                    {me.proofs.map((proof: S) => (
                      <option key={proof.id} value={proof.id}>Esconder: {proof.name}</option>
                    ))}
                  </select>
                  <select aria-label="Cômodo para esconder a prova" value={hideRoom} onChange={(e) => setHideRoom(Number(e.target.value))}>
                    {st.rooms.map((r: string, i: number) => roomDefsOrDefault(st.roomDefs)[i]?.removed ? null : <option key={i} value={i}>Esconder em: {r}</option>)}
                  </select>
                  <button type="button" className="interrogation-btn" disabled={busy || presentationBusy}
                    aria-label="Responder e esconder a pista escolhida no cômodo escolhido"
                    onClick={() => answerWith("esconder", { room: hideRoom, proofId: hideProofId || me.proofs[0]?.id })}>
                    🙈 Esconder pista escolhida
                  </button>
                </span>
              )}
              <button type="button" className="interrogation-btn interrogation-btn-respond" disabled={busy || presentationBusy}
                aria-label={me.proofs.length ? "Responder ao Detetive sem entregar prova" : "Responder ao Detetive agora"}
                onClick={() => answerWith("nada")}>
                💬 RESPONDER AO DETETIVE{me.proofs.length ? " (sem entregar)" : " AGORA"}
              </button>
            </div>
          </div>
        )}
        {inter && target && (tv || !myTurn) && (
          <p className="interrogation-action-text" role="status">
            {step === "dado"
              ? <>🎲 <strong>{target.name}</strong> ({target.personality}) vai jogar os dados contra o Detetive: empate ganha e escapa; só perde se o Detetive tirar maior.</>
              : <>📖 O Detetive contou a história por trás da carta e <strong>{target.name}</strong> ({target.personality}) responde — {diceResult?.hit ? `conversa negativa, foi ${adj(target.name, target.personality, "atingido", "atingida")}` : "conversa positiva, escapou"}.</>}
            {queue.length > 0 && <> Depois, próximo: {queue.map((p: S) => p.name).join(", ")}.</>}
          </p>
        )}
      </div>
      {openProof && <ProofArtDialog proof={openProof} onClose={() => setOpenProof(null)} />}
    </section>
  );
}

// Encontro explicado antes de rolar (Yuri): quem entrou, quem já
// estava, o cômodo e o que está valendo — se um dos dois carrega a
// prova do crime, pode ser pego; rolem os dados e veremos o que
// acontece. Sem revelar quem carrega prova. Se entrou num cômodo
// com vários, escolhe UM para confrontar. Vale para robô contra
// robô também: o painel fica na tela enquanto o robô espera a vez
// de rolar, um passo de cada vez.
function EncounterPanel({ st, myTurn, tv }: S) {
  const presentationBusy = useNarrationBusy() || !!st.presentationHold;
  const info = st.encounterInfo;
  if (!info || st.phase !== "turnos") return null;
  const entrant = st.players.find((x: S) => x.id === info.entrantId);
  const other = info.withId ? st.players.find((x: S) => x.id === info.withId) : null;
  const actorOf = (x: S) => x ? { name: x.name, personality: x.personality, color: x.color } : null;
  return (
    <section aria-label={`Encontro em ${info.roomName}`} role="status"
      className="encounter-panel space-y-2 rounded-2xl border-2 border-[#9e2b25] bg-[#2c1714] p-3">
      <p className="text-center font-display text-[13px] font-black tracking-[.25em] text-[#f0b8b0]">
        ⚔️ ENCONTRO EM {String(info.roomName).toUpperCase()}
      </p>
      {tv && other && <ConfrontoActors small actors={[actorOf(entrant), actorOf(other)]} />}
      <p className={`${tv ? "text-xl" : "text-[15px]"} leading-snug`}>{info.text}</p>
      {presentationBusy && (
        <p className="text-center text-sm font-bold text-[#f0b8b0]" role="status">
          🎙️ Narração de abertura do encontro tocando — o botão de rolar libera quando ela terminar.
        </p>
      )}
      {!tv && !myTurn && (
        <p className="text-center text-sm italic text-[var(--dim)]">
          {st.turnStep === "escolherEncontro"
            ? `${entrant?.name} escolhe um para confrontar…`
            : `${entrant?.name} rola os dados do encontro…`}
        </p>
      )}
    </section>
  );
}

// Pausa de intervenção (Yuri): o jogo para e pergunta para todos
// se alguém vai querer usar alguma carta antes de continuar.
// Quem pode intervir usa a carta de Ação no painel da carta
// inteira (1 por pessoa por rodada) ou passa aqui; quando todos
// responderam, o jogo continua sozinho.
function InterventionPanel({ st, tv }: S) {
  const pause = st.intervention;
  if (!pause) return null;
  const waiting = (pause.waitingIds ?? [])
    .map((id: string) => st.players.find((x: S) => x.id === id)).filter(Boolean);
  const iWait = !tv && st.me && pause.waitingIds.includes(st.me.id);
  return (
    <section aria-label="Pausa de intervenção" role="status"
      className="intervention-panel space-y-2 rounded-2xl border-2 border-[var(--accent)] bg-[#241a08] p-3">
      <p className="text-center font-display text-[13px] font-black tracking-[.25em] text-[var(--accent)]">
        ⏸️ PAUSA — INTERVENÇÃO
      </p>
      <p className={`${tv ? "text-xl" : "text-[15px]"} leading-snug`}>
        Alguém vai usar carta de Ação {pause.reason}? 1 por pessoa por rodada.
        Quem não for intervir, passa.
      </p>
      <p className="pause-waiting text-sm italic text-[var(--dim)]">
        Esperando responder: {waiting.map((x: S) => x.name).join(", ") || "ninguém"}.
      </p>
      {iWait && (
        <p className="pause-hint text-center text-sm italic text-[var(--dim)]">
          Toque no botão <strong>⚔️ Você quer intervir?</strong> na tela e escolha a carta no painel verde — ou toque em continuar.
        </p>
      )}
    </section>
  );
}

function ActionPanel({ st, doAct, busy: _busy, myTurn, hideRoom: _hideRoom, setHideRoom: _setHideRoom, onOpenVoting, credGiveAll, setCredGiveAll }: S) {
  const me = st.me;
  const btn = "rounded-xl bg-[var(--accent)] px-4 py-3 font-display font-bold text-[var(--on-accent)] disabled:opacity-40";

  return (
    <section aria-label="Suas ações" className="mt-2 space-y-2">
      <InterventionPanel st={st} />
      <EncounterPanel st={st} myTurn={myTurn && !st.intervention} />
      {st.phase === "evento" && !st.eventDrawn && myTurn && (
        <>
          {me.cred === null && (
            <label className="flex items-center gap-2 rounded-xl bg-[var(--surface)] px-3 py-2.5 text-[16px]">
              <input type="checkbox" checked={credGiveAll} onChange={(e) => { setCredGiveAll(e.target.checked); doAct("credChoice", { giveAll: e.target.checked }); }} className="h-5 w-5" />
              Credibilidade para todos (Detetive escolhe)
            </label>
          )}
        </>
      )}
      {(st.phase === "votacao" || st.phase === "votacaoEvento") && (
        <div className="space-y-2 rounded-2xl border border-[var(--accent)] bg-[var(--surface)] p-3">
          <p className="font-display font-bold text-[var(--accent)]">🗳️ VOTAÇÃO FINAL NA TELA GRANDE</p>
          <p className="text-[15px] leading-snug">
            {st.phase === "votacaoEvento"
              ? "Todos enfileirados diante do Detetive de costas: primeiro o Evento da votação."
              : st.arrestTie?.length
                ? me.id === st.detectiveId
                  ? "Empate na menor credibilidade: clique num empatado na tela grande para prender."
                  : "O Detetive escolhe quem prender entre os empatados de menor credibilidade."
                : st.votes[me.id]
                  ? "Voto dado na tela grande. Aguardando a mesa."
                  : me.silenced
                    ? "🤐 Silêncio Forçado: você não pode votar, porque não pode falar o porquê."
                    : "Clique num jogador da fileira para votar nele — e fale o porquê."}
          </p>
          <button type="button" className={`${btn} w-full py-4 text-lg`} onClick={onOpenVoting}>
            🗳️ Abrir a votação na tela grande
          </button>
          <p className="text-sm italic text-[var(--dim)]">A mesa vota livre, mas o Detetive prende quem tiver menos credibilidade.</p>
        </div>
      )}

    </section>
  );
}

// Layout desenhado pelo Yuri (print anotado, "quero exatamente isso
// aqui idêntico"): mapa em cima à esquerda; credibilidade e
// discussão à direita em cima; embaixo do mapa o personagem
// redondo no canto, a faixa das provas ao lado e as "minhas
// cartas" curtas em fileira (selecionada com contorno verde);
// à direita embaixo a carta selecionada inteira, o que ela faz,
// com setas < > para trocar de carta.
function IdentityStrip({ st, identityOpen, setIdentityOpen }: S) {
  const me = st.me;
  return (
    <button type="button" aria-label={identityOpen ? "Esconder minha identidade" : "Ver minha identidade secreta"}
      onClick={() => setIdentityOpen(!identityOpen)}
      data-lb="conversa:identidade" className="layout-identity-card identity-strip w-full px-3 py-1.5 text-left">
      <span className="block font-display text-[10px] font-bold tracking-[.2em] text-[var(--accent)]">SUA IDENTIDADE SECRETA {identityOpen ? "(toque para esconder)" : "(toque para ver — só você)"}</span>
      <span className="block text-[15px] font-bold leading-tight">
        {identityOpen ? `${ROLE_LABEL[me.role] ?? me.role}${me.accomplice && me.role !== "assassino" ? " + 🤝 Cúmplice" : me.accomplice ? " (também Cúmplice)" : ""}` : "🎭 Identidade"}
      </span>
    </button>
  );
}

// Na interrogação não usamos cartas do jogador, só a do Detetive
// (Yuri): a mão e a carta inteira saem da tela e ficam somente as
// provas, usando o espaço para retrato, conversa e responder.
function ProofsOnlyPanel({ st }: S) {
  const me = st.me;
  const missing = Math.max(0, (st.proofsTotal ?? 0) - me.proofs.length - st.proofsDelivered.length);
  return (
    <section aria-label="Somente provas durante a interrogação" className="proofs-only-panel">
      <p className="proofs-only-title">🔎 PROVAS <span>— na interrogação, só provas (sem cartas do jogador)</span></p>
      <div className="proofs-only-items" role="status"
        aria-label={`Provas: ${me.proofs.length} com você, ${st.proofsDelivered.length} com o Detetive, ${missing} faltando`}>
        {me.proofs.map((p: S) => (
          <ProofChip key={p.id ?? p.name} proof={p} className="proofs-only-chip" />
        ))}
        {st.proofsDelivered.map((p: S) => (
          <ProofChip key={p.id ?? p.name} proof={p} delivered className="proofs-only-chip" />
        ))}
        {Array.from({ length: missing }).map((_, i) => (
          <span key={`falta-${i}`} className="proof-chip proof-chip-dark proofs-only-chip" aria-hidden>🔎 ? <small>escondida</small></span>
        ))}
        {(st.proofsTotal ?? 0) === 0 && me.proofs.length === 0 && (
          <span className="proofs-strip-empty">nenhuma prova ainda</span>
        )}
      </div>
    </section>
  );
}

// Mini mapa do meu personagem no modo mão (Yuri): a mesa/campo
// está na TV, no telefone fica só a mão e onde o meu peão está.
function MiniMapMine({ st }: S) {
  const me = st.me;
  return (
    <div className="mini-map-mine" role="img"
      aria-label={`Mini mapa do seu personagem: você está em ${st.rooms[me.room] ?? "mansão"}`}>
      {/* Mesmo campo do tabuleiro (casas marrons nas mesmas
          coordenadas): o peão cai exatamente na casa dele. A
          foto antiga do mapa era cortada (cover) e o ponto
          ficava fora da casa. */}
      <MansionBoardArt tiles={st.tiles} rooms={st.roomDefs} className="absolute inset-0 h-full w-full" />
      {/* Todos os peões com a letra (teste 02/01: a tirinha era
          quase ilegível) — o meu maior, piscando, com VOCÊ. */}
      {(st.players ?? []).map((p: S) => {
        const t = (st.tiles ?? [])[p.tile];
        if (!t) return null;
        const mine = p.id === me.id;
        return (
          <span key={p.id} aria-hidden
            className={mine ? "mini-map-mine-pawn" : "mini-map-other-pawn"}
            style={{ left: `${t.x}%`, top: `${t.y}%`, background: p.color }}>
            {String(p.name ?? "?").slice(0, 1).toUpperCase()}
          </span>
        );
      })}
      <span className="mini-map-mine-label">
        📍 VOCÊ · {me.name} · {st.rooms[me.room] ?? ""}
      </span>
    </div>
  );
}

function BottomStrip({ st, layout: _layout, selIdx, onSelect, showCharacter, identityOpen, setIdentityOpen, doAct, busy, diceSceneOpen: _diceSceneOpen, narrationBusy }: S) {
  const me = st.me;
  const discarding = st.phase === "descarte" && st.actorId === me.id;
  const myPlayer = st.players.find((x: S) => x.id === me.id);
  // Dado grande da faixa de baixo (desenho do Yuri): último
  // lançamento, nome e número, "força do lançamento do dado".
  const diceRolls: S[] = st.lastDice?.rolls ?? [];
  const diceRoll = diceRolls.length
    ? diceRolls.reduce((a: S, b: S) => (b.value > a.value ? b : a))
    : null;
  // Rolar também no dado grande de baixo (Yuri): quando é a minha
  // vez de rolar — movimento, encontro ou investigar a prova — o
  // dado grande vira botão tocável e gira ali mesmo. Quando a cena
  // dos dados fecha, ele gira de novo embaixo e para no resultado.
  const myRollTurn = st.phase === "turnos" && st.actorId === me.id && !st.intervention;
  const rollAction = !myRollTurn ? null
    : st.turnStep === "mover"
      ? { act: "rollMove", args: undefined as S, label: "Rolar o dado", hint: "toque no dado grande" }
      : st.turnStep === "encontro"
        ? { act: "rollEncounter", args: undefined as S, label: "Rolar os dados do encontro", hint: "toque no dado grande" }
        : st.turnStep === "investigar"
          ? { act: "investigate", args: {} as S, label: "Investigar a prova", hint: "toque no dado para rolar" }
          : null;
  const [rollingFace, setRollingFace] = useState<number | null>(null);
  const rollTimers = useRef<{ interval?: ReturnType<typeof setInterval>; timeout?: ReturnType<typeof setTimeout> }>({});
  const spinBottomDie = () => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    clearInterval(rollTimers.current.interval);
    clearTimeout(rollTimers.current.timeout);
    setRollingFace(1 + Math.floor(Math.random() * 6));
    rollTimers.current.interval = setInterval(
      () => setRollingFace(1 + Math.floor(Math.random() * 6)), 95);
    rollTimers.current.timeout = setTimeout(() => {
      clearInterval(rollTimers.current.interval);
      setRollingFace(null);
    }, 3000);
  };
  useEffect(() => () => {
    clearInterval(rollTimers.current.interval);
    clearTimeout(rollTimers.current.timeout);
  }, []);
  // Anti-travamento do dado grande (Yuri: "o botão de rolar os
  // dados parou de funcionar"): o giro nunca pode ficar preso
  // desabilitando o botão — em pouco mais de 1s ele sempre para
  // e o dado volta a responder ao toque.
  useEffect(() => {
    if (rollingFace === null) return;
    const t = setTimeout(() => {
      clearInterval(rollTimers.current.interval);
      setRollingFace(null);
    }, 3200);
    return () => clearTimeout(t);
  }, [rollingFace !== null]);
  // Sem girar de novo quando a cena fecha (reteste: face do dado
  // de baixo mudava depois do resultado): fechou, a face fica no
  // número que saiu.
  // Resultado chegou: o giro para NA face que saiu.
  const lastDiceSeqRef = useRef(st.lastDice?.seq ?? 0);
  useEffect(() => {
    const seq = st.lastDice?.seq ?? 0;
    if (seq !== lastDiceSeqRef.current) {
      lastDiceSeqRef.current = seq;
      clearInterval(rollTimers.current.interval);
      clearTimeout(rollTimers.current.timeout);
      setRollingFace(null);
    }
  }, [st.lastDice?.seq]);
  const waitingNarration = narrationBusy || !!st.presentationHold;
  const rollFromBottomDie = () => {
    // Rolar o dado espera a fala terminar (caso decidido com o
    // Yuri): narrador falando, dado segurando — com o pular
    // discreto se a narração bugar. Vale também para a narração
    // de abertura do encontro (reteste 1y).
    if (!rollAction || busy || rollingFace !== null || waitingNarration) return;
    spinBottomDie();
    doAct(rollAction.act, rollAction.args);
  };
  return (
    <section aria-label="Personagem, provas e minhas cartas" className="bottom-strip">
      <div className="bottom-character">
        <div data-lb="partida:personagem" className="bottom-character-portrait">
        {showCharacter && myPlayer
          ? <CharacterCorner st={st} player={myPlayer} inline />
          : myPlayer && <CharacterFace player={myPlayer} mood="neutro" size={84} />}
        {me.cred !== null && me.cred !== undefined && (
          <span className="my-cred-badge" role="status"
            aria-label={`Sua credibilidade: ${me.cred}`}>
            ⭐ {me.cred}
          </span>
        )}
        </div>
        <p className="bottom-character-name">
          <strong style={{ color: me.color }}>{me.name}</strong>
          <span>{me.personality ?? ""}{me.cred !== null ? ` · ⭐ ${me.cred}` : " · Detetive"}</span>
        </p>
        <IdentityStrip st={st} identityOpen={identityOpen} setIdentityOpen={setIdentityOpen} />
      </div>
      <div className="bottom-main">
        {/* Provas (Yuri): as que peguei ficam acesas, as que
            faltam ficam escuras. Com quem cada prova está é
            segredo — só aparece no confronto, no mesmo cômodo. */}
        <div className="proofs-strip" role="status"
          aria-label={`Provas: ${me.proofs.length} com você, ${st.proofsDelivered.length} com o Detetive, ${Math.max(0, (st.proofsTotal ?? 0) - me.proofs.length - st.proofsDelivered.length)} faltando`}>
          <span className="proofs-strip-label">🔎 Provas</span>
          <span className="proofs-strip-items">
            {me.proofs.map((p: S) => (
              <ProofChip key={p.id ?? p.name} proof={p} />
            ))}
            {st.proofsDelivered.map((p: S) => (
              <ProofChip key={p.id ?? p.name} proof={p} delivered />
            ))}
            {Array.from({ length: Math.max(0, (st.proofsTotal ?? 0) - me.proofs.length - st.proofsDelivered.length) }).map((_, i) => (
              <span key={`falta-${i}`} className="proof-chip proof-chip-dark" aria-hidden>🔎 ?</span>
            ))}
            {(st.proofsTotal ?? 0) === 0 && me.proofs.length === 0 && (
              <span className="proofs-strip-empty">nenhuma ainda</span>
            )}
          </span>
        </div>
        <div className="my-cards" role="listbox" aria-label={discarding ? "Minhas cartas — escolha a que vai descartar" : "Minhas cartas"}>
          {me.hand.map((card: S, i: number) => (
            <button key={card.uid} type="button" role="option" aria-selected={i === selIdx}
              aria-label={`Carta ${card.name}: ${card.text}${i === selIdx ? " (selecionada)" : ""}`}
              onClick={() => onSelect(i)}
              className={`layout-card my-card ${i === selIdx ? "my-card-selected" : ""} ${card.def === "cumplice" ? "layout-card-dark" : ""}`}>
              <span className="my-card-name">{card.name}</span>
              {/* Descrição na própria carta da mão (reteste 31/12:
                  mão sem descrição, metade vazia). */}
              <span className="my-card-text">{card.text}</span>
              <span className="my-card-kind">
                {card.kind === "acao-resposta" ? "⚔️🛡️ Ação ou Resposta" : "⚔️ Carta de Ação"}
                {card.role ? ` · só ${card.role}` : ""}
              </span>
            </button>
          ))}
          {me.hand.length === 0 && (
            <p className="my-cards-empty">Mão vazia — você compra no fim da rodada.</p>
          )}
        </div>
      </div>
      {rollAction ? (
        <button type="button" onClick={rollFromBottomDie}
          disabled={busy || rollingFace !== null || waitingNarration}
          aria-label={waitingNarration ? `${rollAction.label} — esperando o narrador terminar de falar` : `${rollAction.label} — no dado grande embaixo`}
          className="bottom-dice bottom-dice-button bottom-dice-rollable">
          <Die value={rollingFace ?? diceRoll?.value ?? 0} rolling={rollingFace !== null} size={110} />
          <p>
            <strong>{rollingFace !== null ? "Rolando…" : waitingNarration ? "🎙️ Esperando o narrador…" : `🎲 ${rollAction.label}`}</strong>
            <span>{rollingFace !== null ? "o dado está girando" : waitingNarration ? "o dado libera quando a fala acabar" : rollAction.hint}</span>
          </p>
        </button>
      ) : (
        <div className={`bottom-dice ${diceRoll ? "" : "bottom-dice-waiting"}`} role="status"
          aria-label={rollingFace !== null ? "Dado girando" : diceRoll ? `Dado: ${diceRoll.name} tirou ${diceRoll.value}, força do lançamento do dado` : "Dado: aguardando o lançamento"}>
          <Die value={rollingFace ?? diceRoll?.value ?? 0} rolling={rollingFace !== null} size={110} />
          <p>
            <strong>{rollingFace !== null ? "Rolando…" : diceRoll ? `${diceRoll.name}: ${diceRoll.value}` : "Dado"}</strong>
            <span>{rollingFace !== null ? "o dado está girando" : diceRoll ? "força do lançamento do dado" : "aguardando lançamento"}</span>
          </p>
        </div>
      )}
    </section>
  );
}

// Alvo da carta por botões com nome (reteste 31/12: o dropdown
// de alvo não selecionava no telefone — a lista nativa abre fora
// do palco girado/escalado e o toque se perde). Tocar no nome
// escolhe na hora, escolhido fica aceso; tocar de novo desmarca.
function TargetPicker({ label, pool, value, onPick, excludeId }: S) {
  return (
    <div className="target-picker" role="group" aria-label={label}>
      <p className="target-picker-label">{label}</p>
      <div className="target-picker-row">
        {pool.map((p: S) => {
          const chosen = value === p.id;
          const excluded = excludeId && excludeId === p.id;
          return (
            <button key={p.id} type="button" disabled={!!excluded}
              aria-pressed={chosen}
              aria-label={`${label}: ${p.name}${p.personality ? `, ${p.personality}` : ""}${p.cred !== null && p.cred !== undefined ? `, credibilidade ${p.cred}` : ""}${chosen ? " (escolhido)" : ""}`}
              onClick={() => onPick(chosen ? "" : p.id)}
              className={`target-chip ${chosen ? "target-chip-chosen" : ""}`}
              style={{ borderColor: p.color }}>
              <span className="target-chip-dot" style={{ background: p.color }} aria-hidden />
              {p.name}{p.cred !== null && p.cred !== undefined ? ` ⭐${p.cred}` : ""}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function RoomPicker({ st, value, onPick, label }: S) {
  const defs = roomDefsOrDefault(st.roomDefs);
  return (
    <div className="target-picker room-picker" role="group" aria-label={label}>
      <p className="target-picker-label">{label}</p>
      <div className="target-picker-row room-picker-row">
        {st.rooms.map((room: string, i: number) => defs[i]?.removed ? null : (
          <button key={i} type="button" aria-pressed={value === i}
            aria-label={`${label}: ${room}${value === i ? " (escolhido)" : ""}`}
            onClick={() => onPick(i)}
            className={`target-chip ${value === i ? "target-chip-chosen" : ""}`}>
            🚪 {room}
          </button>
        ))}
      </div>
    </div>
  );
}

function CardFullPanel({ st, selIdx, onSelect, targetId, setTargetId, target2Id, setTarget2Id, doAct, choosingIntervene, onBackToPause }: S) {
  const me = st.me;
  const hand: S[] = me.hand ?? [];
  const idx = hand.length ? Math.min(Math.max(selIdx, 0), hand.length - 1) : 0;
  const card = hand[idx];
  const [roomChoice, setRoomChoice] = useState<number | null>(null);
  useEffect(() => { setRoomChoice(me.room ?? null); }, [card?.uid, me.room]);
  const discarding = st.phase === "descarte" && st.actorId === me.id;
  const step = (d: number) => {
    if (!hand.length) return;
    onSelect((idx + d + hand.length) % hand.length);
  };
  if (!card) {
    return (
      <section aria-label="Carta inteira" className="card-full-panel">
        <p className="card-full-empty">Sem cartas na mão.</p>
      </section>
    );
  }
  const blocked = me.canPlay[card.uid];
  const others = st.players.filter((p: S) => p.id !== me.id);
  const suspects = others.filter((p: S) => p.cred !== null);
  const pool = card.target === "suspeito" ? suspects : others;
  const needTarget = card.target === "outro" || card.target === "suspeito";
  const needTwo = card.target === "dois";
  const needRoom = card.target === "comodo";
  const mePlayer = st.players.find((p: S) => p.id === me.id);
  // Intervenção (Yuri): carta de Ação a qualquer momento, menos
  // na hora da investigação — 1 por pessoa por rodada.
  const investigating = st.phase === "interrogacao"
    || (st.phase === "turnos" && st.turnStep === "investigar");
  const intervening = !(st.phase === "turnos" && st.actorId === me.id && st.turnStep === "acao");
  const canAcao = !blocked && st.rebate?.toId !== me.id && !investigating
    && !["lobby", "fim", "direcao"].includes(st.phase)
    && !(intervening && st.intervenedThisScene)
    && !mePlayer?.usedAction && !mePlayer?.noAction && !me.jailed;
  const canResposta = !blocked && card.kind === "acao-resposta" && ((st.phase === "discussao" && st.actorId === me.id) || st.phase === "votacao");
  const targetOk = (!needTarget || targetId) && (!needTwo || (targetId && target2Id && targetId !== target2Id))
    && (!needRoom || roomChoice !== null);
  return (
    <section aria-label={`Carta inteira: ${card.name}`} className={`card-full-panel ${choosingIntervene ? "card-full-intervening" : ""}`}>
      <button type="button" aria-label="Carta anterior" onClick={() => step(-1)}
        className="card-full-arrow" disabled={hand.length < 2}>‹</button>
      <div className="card-full-body">
        <div className={`layout-card card-full-card ${card.def === "cumplice" ? "layout-card-dark" : ""}`}>
          <p className="card-full-kind" aria-hidden>{card.kind === "acao-resposta" ? "⚔️🛡️" : "⚔️"}</p>
          <h3 className="card-full-name">{card.name}</h3>
          <p className="card-full-text">{card.text}</p>
          <p className="card-full-tag">
            {card.kind === "acao-resposta" ? "⚔️🛡️ Ação ou Resposta" : "⚔️ Carta de Ação"}{card.role ? ` · só ${card.role}` : ""}
            {hand.length > 1 ? ` · ${idx + 1}/${hand.length}` : ""}
          </p>
        </div>
        {choosingIntervene && (
          <p className="card-full-intervene-hint" role="status">
            ⏸️ <strong>Jogo parado:</strong> escolha uma das suas cartas grandes e coloque — a cena continua depois dela.
            <button type="button" className="card-full-back-pause" onClick={onBackToPause}
              aria-label="Voltar sem intervir agora">← voltar</button>
          </p>
        )}
        {blocked && <p className="card-full-blocked">{blocked}</p>}
        {needRoom && !blocked && (canAcao || canResposta) && (
          <div className="card-full-targets">
            <RoomPicker st={st} value={roomChoice} onPick={setRoomChoice}
              label={card.def === "passagem_secreta" ? "Passagem Secreta: aparecer em qual cômodo?" : "Forjar Prova: plantar a Pista Falsa em qual cômodo?"} />
          </div>
        )}
        {(needTarget || needTwo) && !blocked && (canAcao || canResposta) && (
          <div className="card-full-targets">
            <TargetPicker label={needTwo ? "Primeiro jogador" : "Em quem usar?"} pool={pool}
              value={targetId} onPick={setTargetId} excludeId={needTwo ? target2Id : ""} />
            {needTwo && (
              <TargetPicker label="Segundo jogador" pool={suspects}
                value={target2Id} onPick={setTarget2Id} excludeId={targetId} />
            )}
          </div>
        )}
        <div className="card-full-actions">
          {discarding ? (
            <button type="button" onClick={() => doAct("discard", { uid: card.uid })}
              className="card-full-use">
              Descartar esta carta
            </button>
          ) : (
            <>
              <button type="button" disabled={!canAcao || !targetOk}
                onClick={() => doAct("playCard", { uid: card.uid, mode: "acao", targetId: targetId || undefined, target2Id: target2Id || undefined, room: needRoom ? roomChoice ?? undefined : undefined })}
                className={`card-full-use ${choosingIntervene ? "card-full-use-blink" : ""}`}
                aria-label={choosingIntervene ? `Intervir agora com a carta ${card.name}` : `Usar a carta ${card.name} como Ação`}>
                {choosingIntervene ? "⚔️ INTERVIR COM ESTA CARTA" : intervening ? "⚔️ Intervir" : "⚔️ Como Ação"}
              </button>
              {card.kind === "acao-resposta" && (
                <button type="button" disabled={!canResposta || !targetOk}
                  onClick={() => doAct("playCard", { uid: card.uid, mode: "resposta", targetId: targetId || undefined, target2Id: target2Id || undefined, room: needRoom ? roomChoice ?? undefined : undefined })}
                  className="card-full-use card-full-use-response"
                  aria-label={`Usar a carta ${card.name} como Resposta`}>
                  🛡️ Resposta
                </button>
              )}
            </>
          )}
        </div>
        {!discarding && !canAcao && !canResposta && !blocked && (
          <p className="card-full-hint">{st.rebate?.toId === me.id
            ? "⚔️ Rebata no painel do confronto."
            : investigating
              ? "Na hora da investigação ninguém intervém."
              : mePlayer?.usedAction
                ? "Você já usou sua carta de Ação nesta rodada — 1 por pessoa por rodada."
                : "Intervenha a qualquer momento, menos na investigação — 1 carta de Ação por rodada."}</p>
        )}
      </div>
      <button type="button" aria-label="Próxima carta" onClick={() => step(1)}
        className="card-full-arrow" disabled={hand.length < 2}>›</button>
    </section>
  );
}

// Apertou INTERVIR, o jogo parou (Yuri): as 3 cartas da mão
// GRANDES na tela, sem pressa nenhuma — a cena atual está
// congelada embaixo. Escolheu, colocou: a carta entra como a
// próxima etapa da fila e a cena continua. Voltar sem intervir
// destrava e a cena segue de onde parou.
function IntervenePicker({ st, busy, doAct, pending }: S) {
  const me = st.me;
  const hand: S[] = me.hand ?? [];
  const firstPlayable = hand.find((c: S) => !me.canPlay?.[c.uid]);
  const [selUid, setSelUid] = useState<string>(firstPlayable?.uid ?? hand[0]?.uid ?? "");
  const [targetId, setTargetId] = useState("");
  const [target2Id, setTarget2Id] = useState("");
  const [roomChoice, setRoomChoice] = useState<number | null>(me.room ?? null);
  const card = hand.find((c: S) => c.uid === selUid) ?? null;
  const others = st.players.filter((p: S) => p.id !== me.id);
  const suspects = others.filter((p: S) => p.cred !== null);
  const pool = card?.target === "suspeito" ? suspects : others;
  const needTarget = card?.target === "outro" || card?.target === "suspeito";
  const needTwo = card?.target === "dois";
  const needRoom = card?.target === "comodo";
  const targetOk = (!needTarget || targetId) && (!needTwo || (targetId && target2Id && targetId !== target2Id))
    && (!needRoom || roomChoice !== null);
  return (
    <div className="intervene-picker" style={{ zIndex: 100 }} role="dialog" aria-modal="true"
      aria-label="Jogo parado: você apertou intervir. Escolha uma das suas três cartas grandes para colocar.">
      <p className="intervene-picker-title" role="status">{pending ? "⏸️ PARANDO O JOGO — VOCÊ VAI INTERVIR" : "⏸️ JOGO PARADO — VOCÊ VAI INTERVIR"}</p>
      <p className="intervene-picker-protest" role="status">
        ✋ “Eu protesto!”
        <span>{me.name}{me.personality ? ` · ${me.personality}` : ""} — sua frase entra conforme a carta que você colocar</span>
      </p>
      <p className="intervene-picker-hint">
        A cena parou onde estava, sem pressa. Escolha uma das suas 3 cartas:
        ela entra como a próxima etapa e a cena continua depois dela.
      </p>
      <div className="intervene-picker-cards">
        {hand.map((c: S) => {
          const cBlocked = me.canPlay?.[c.uid];
          const selected = c.uid === selUid;
          return (
            <div key={c.uid}
              className={`layout-card intervene-big-card ${c.def === "cumplice" ? "layout-card-dark" : ""} ${selected ? "intervene-big-card-selected" : ""} ${cBlocked ? "intervene-big-card-blocked" : ""}`}>
              <button type="button" disabled={!!cBlocked}
                aria-label={`Escolher a carta ${c.name} para intervir${selected ? " (escolhida)" : ""}`}
                aria-pressed={selected}
                onClick={() => { setSelUid(c.uid); setTargetId(""); setTarget2Id(""); setRoomChoice(me.room ?? null); }}
                className="intervene-big-card-main">
                <span className="intervene-big-kind" aria-hidden>{c.kind === "acao-resposta" ? "⚔️🛡️" : "⚔️"}</span>
                <span className="intervene-big-name">{c.name}</span>
                <span className="intervene-big-text">{c.text}</span>
                <span className="intervene-big-tag">
                  {c.kind === "acao-resposta" ? "⚔️🛡️ Ação ou Resposta" : "⚔️ Carta de Ação"}{c.role ? ` · só ${c.role}` : ""}
                </span>
                {cBlocked && <span className="intervene-big-blocked">{cBlocked}</span>}
              </button>
              {selected && !cBlocked && needRoom && (
                <div className="intervene-big-targets">
                  <RoomPicker st={st} value={roomChoice} onPick={setRoomChoice}
                    label={c.def === "passagem_secreta" ? "Passagem Secreta: aparecer em qual cômodo?" : "Forjar Prova: plantar a Pista Falsa em qual cômodo?"} />
                </div>
              )}
              {selected && !cBlocked && (needTarget || needTwo) && (
                <div className="intervene-big-targets">
                  <TargetPicker label={needTwo ? "Primeiro jogador" : "Em quem usar?"} pool={pool}
                    value={targetId} onPick={setTargetId} excludeId={needTwo ? target2Id : ""} />
                  {needTwo && (
                    <TargetPicker label="Segundo jogador" pool={suspects}
                      value={target2Id} onPick={setTarget2Id} excludeId={targetId} />
                  )}
                </div>
              )}
              {selected && !cBlocked && (
                <button type="button" disabled={busy || !targetOk}
                  aria-label={`Colocar a carta ${c.name} e continuar a cena`}
                  onClick={() => doAct("playCard", { uid: c.uid, mode: "acao", targetId: targetId || undefined, target2Id: target2Id || undefined, room: needRoom ? roomChoice ?? undefined : undefined })}
                  className="intervene-place-btn">
                  {busy ? "⏳ Colocando…" : needRoom && !targetOk ? "Escolha o cômodo ↑" : needTarget && !targetOk ? "Escolha em quem usar ↑" : "⚔️ COLOCAR ESTA CARTA"}
                </button>
              )}
            </div>
          );
        })}
        {hand.length === 0 && <p className="intervene-picker-hint">Mão vazia — volte e o jogo continua.</p>}
      </div>
      <button type="button" disabled={busy} className="intervene-cancel-btn"
        aria-label="Voltar sem intervir: o jogo continua da cena onde parou"
        onClick={() => doAct("cancelIntervene")}>
        ← Voltar sem intervir (o jogo continua)
      </button>
    </div>
  );
}

// Painel do rebate (Yuri): carta jogada em você no mesmo cômodo
// abre o confronto — você rebate com 1 carta de Resposta ou
// passa. A prévia já mostra as duas lado a lado; confirmando, a
// cena mostra as duas lado a lado para a mesa toda.
function RebatePrompt({ st, doAct, busy }: S) {
  const me = st.me;
  const rebate = st.rebate;
  const from = st.players.find((p: S) => p.id === rebate.fromId);
  const myPlayer = st.players.find((p: S) => p.id === me.id);
  const playable = (me.hand ?? []).filter((c: S) =>
    c.kind === "acao-resposta" && !me.canPlay[c.uid]);
  const [selUid, setSelUid] = useState<string>(playable[0]?.uid ?? "");
  const [targetId, setTargetId] = useState<string>(rebate.fromId);
  const [target2Id, setTarget2Id] = useState("");
  const [roomChoice, setRoomChoice] = useState<number | null>(me.room ?? null);
  const card = playable.find((c: S) => c.uid === selUid) ?? null;
  const others = st.players.filter((p: S) => p.id !== me.id);
  const suspects = others.filter((p: S) => p.cred !== null);
  const pool = card?.target === "suspeito" ? suspects : others;
  const needTarget = card?.target === "outro" || card?.target === "suspeito";
  const needTwo = card?.target === "dois";
  const needRoom = card?.target === "comodo";
  const targetOk = (!needTarget || targetId) && (!needTwo || (targetId && target2Id && targetId !== target2Id))
    && (!needRoom || roomChoice !== null);
  const canRebate = !!card && !myPlayer?.usedResponse && targetOk && !busy;
  const mini = (name: string, text: string, who: string) => (
    <div className="layout-event-card rebate-mini min-w-0 flex-1 rounded-2xl text-center">
      <p className="card-scene-kind">{who}</p>
      <h3 className="rebate-mini-name font-display font-black leading-tight">{name}</h3>
      <p className="rebate-mini-text mt-1 italic leading-snug">{text}</p>
    </div>
  );
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 px-3 py-4"
      role="dialog" aria-modal="true"
      aria-label={`Confronto em ${st.rooms[rebate.room]}: ${from?.name} jogou ${rebate.card.name} em você. Rebata ou passe.`}>
      <div data-lb="cena:rebate" className="rebate-panel max-h-[662.4px] w-full overflow-y-auto rounded-3xl border-2 border-[var(--accent)] bg-[var(--surface)] pb-4">
        <p className="text-center font-display text-sm font-black tracking-[.25em] text-[var(--accent)]">
          ⚔️ CONFRONTO EM {String(st.rooms[rebate.room] ?? "cômodo").toUpperCase()}
        </p>
        <div className="mt-2 flex justify-center">
          <ConfrontoActors small actors={[
            { name: from?.name, personality: from?.personality, color: from?.color },
            { name: myPlayer?.name, personality: myPlayer?.personality, color: myPlayer?.color },
          ]} />
        </div>
        <div className="mt-3 flex items-stretch gap-2">
          {mini(rebate.card.name, rebate.card.text, `${from?.name} jogou em você`)}
          <span className="scene-vs" aria-hidden>⚔️</span>
          {card
            ? mini(card.name, card.text, "seu rebate")
            : (
              <div className="flex min-w-0 flex-1 items-center justify-center rounded-2xl border-2 border-dashed border-[var(--border)] p-3 text-center text-[15px] italic text-[var(--dim)]">
                sua carta de rebate aqui
              </div>
            )}
        </div>
        <p className="mt-3 text-center text-[16px] leading-snug">
          Rebata com <strong>1 carta de Resposta</strong> — vale o efeito dela
          (não apaga a primeira carta) e gasta sua Resposta da rodada — ou passe.
        </p>
        {myPlayer?.usedResponse ? (
          <p className="mt-3 rounded-xl bg-[var(--bg)] px-3 py-2.5 text-center text-[15px]" role="status">
            Você já usou sua carta de Resposta nesta rodada — só resta passar.
          </p>
        ) : playable.length === 0 ? (
          <p className="mt-3 rounded-xl bg-[var(--bg)] px-3 py-2.5 text-center text-[15px]" role="status">
            Nenhuma carta de Resposta utilizável na sua mão — só resta passar.
          </p>
        ) : (
          <div className="mt-3 flex flex-wrap justify-center gap-2" role="listbox" aria-label="Cartas de Resposta para rebater">
            {playable.map((c: S) => (
              <button key={c.uid} type="button" role="option" aria-selected={c.uid === selUid}
                aria-label={`Carta de rebate: ${c.name}`}
                onClick={() => setSelUid(c.uid)}
                className={`layout-card rounded-xl px-3 py-2.5 font-display text-[15px] font-black ${c.uid === selUid ? "my-card-selected" : ""}`}>
                🛡️ {c.name}
              </button>
            ))}
          </div>
        )}
        {card && needRoom && !myPlayer?.usedResponse && (
          <div className="mt-3">
            <RoomPicker st={st} value={roomChoice} onPick={setRoomChoice}
              label={card.def === "passagem_secreta" ? "Passagem Secreta: aparecer em qual cômodo?" : "Forjar Prova: plantar a Pista Falsa em qual cômodo?"} />
          </div>
        )}
        {card && (needTarget || needTwo) && !myPlayer?.usedResponse && (
          <div className="mt-3 flex flex-col gap-2">
            <TargetPicker label={needTwo ? "Primeiro jogador" : "Em quem usar?"} pool={pool}
              value={targetId} onPick={setTargetId} excludeId={needTwo ? target2Id : ""} />
            {needTwo && (
              <TargetPicker label="Segundo jogador" pool={suspects}
                value={target2Id} onPick={setTarget2Id} excludeId={targetId} />
            )}
          </div>
        )}
        <div className="rebate-actions mt-4 flex gap-2">
          <button type="button" disabled={!canRebate}
            onClick={() => doAct("playCard", { uid: card.uid, mode: "rebate", targetId: targetId || undefined, target2Id: target2Id || undefined, room: needRoom ? roomChoice ?? undefined : undefined })}
            className="rebate-blink-btn flex-[1.4] rounded-xl bg-[var(--accent)] px-4 py-3.5 font-display text-base font-black text-[var(--on-accent)] disabled:opacity-40">
            🛡️ Rebater com esta carta
          </button>
          <button type="button" disabled={busy} onClick={() => doAct("passRebate")}
            className="flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 py-3.5 font-display text-base font-black disabled:opacity-40">
            Não rebater
          </button>
        </div>
      </div>
    </div>
  );
}

function EventOverlay({ st, onClose, canAck, onAck, onExit, audioOn, priority = false }: S) {
  const ev = st.lastEvent;
  // Cena de RPG do Evento (Yuri, 30/12): puxou, mostra a carta E
  // a cena na tela — arte da mansão de fundo, a carta, a história
  // se formando e a LEGENDA correndo embaixo, frase por frase,
  // junto com o narrador de voz grossa. Fila única: carta →
  // barulho do dado do Evento (se houver) → legenda+voz → OK →
  // prossegue 2s depois da leitura. Nada anda por baixo.
  const [stage, setStage] = useState<"carta" | "cena" | "ok">("carta");
  const [phraseIdx, setPhraseIdx] = useState(-1);
  const [reading, setReading] = useState(false);
  const [proceeding, setProceeding] = useState(false);
  const dice = ev.diceSeq && st.lastDice?.seq === ev.diceSeq ? st.lastDice : null;
  const story = [...(st.chat ?? [])].reverse().find((m: S) =>
    m.kind === "historia" && m.mode === "evento" && m.card?.name === ev.name && m.round === st.round);
  // Efeito UMA vez só (reteste 31/12: efeito duplicado e ~40s
  // sem continuar, parecendo travado): a cena da história repete
  // o texto da carta dentro dela, então a narração usa o texto
  // da carta uma vez, só a abertura da cena (sem repetir quem
  // puxou nem o efeito) e o resultado sem frases repetidas.
  const normText = (t: string) => t.toLowerCase().replace(/\s+/g, " ").trim();
  const storyBeat = story?.text
    ? String(story.text).split(/\s*Quem puxou foi\s/)[0]?.trim() ?? ""
    : "";
  const outcomeSentences = String(story?.outcome ?? "")
    .split(/(?<=[.!?…])\s+/).map((x) => x.trim()).filter(Boolean);
  const seenOutcome = new Set<string>();
  const outcomeShown = outcomeSentences.filter((sentence) => {
    const key = normText(sentence);
    if (!key || seenOutcome.has(key)) return false;
    seenOutcome.add(key);
    return !normText(String(ev.text ?? "")).includes(key)
      && !normText(storyBeat).includes(key);
  }).join(" ");
  const narrationParts = [
    ev.forVoting ? "Evento da votação final." : `Carta de Evento. ${ev.byName} puxou a carta.`,
    `${ev.name}.`,
    String(ev.text ?? ""),
    ev.credCards?.length ? `Antes dela: ${ev.credCards.map((c: S) => c.label).join(", ")}.` : "",
    dice ? `Dados: ${dice.rolls.map((r: S) => `${r.name} tirou ${r.value}`).join(", ")}.` : "",
    storyBeat && !normText(String(ev.text ?? "")).includes(normText(storyBeat)) ? storyBeat : "",
    outcomeShown ? `Resultado: ${outcomeShown}` : "",
  ].filter(Boolean);
  const phrases = splitPhrases(narrationParts.join(" "));
  const credDefs = (ev.credCards ?? []).map((c: S) =>
    c.delta > 0 ? `credmais${Math.abs(c.delta)}` : `credmenos${Math.abs(c.delta)}`);
  const voiceDefs = [...credDefs, ev.def].filter(Boolean);
  const taskKey = `evento:${ev.seq}`;
  const proceedRef = useRef<() => void>(() => {});
  const proceededRef = useRef(false);
  const replayRef = useRef(false);
  const unmountedRef = useRef(false);
  proceedRef.current = () => {
    if (proceededRef.current || unmountedRef.current) return;
    proceededRef.current = true;
    if (canAck) onAck(ev.seq);
    else onClose(ev.seq);
  };
  const proceedNow = () => {
    skipPresentationTask(taskKey);
    proceedRef.current();
  };
  const replayNarration = () => {
    if (stage !== "ok" || reading) return;
    replayRef.current = true;
    setProceeding(false);
    skipPresentationTask(taskKey);
    // Ouvir de novo entra na fila como fala própria, sem
    // atropelar legenda nem outra etapa.
    setNarrationMuted(false);
    setReading(true);
    duckMusicForSpeech(true);
    void (async () => {
      for (const def of voiceDefs) {
        await enqueuePresentation({
          key: `evento-replay:${ev.seq}:${def}:${Date.now()}`,
          label: `Evento de novo: ${ev.name}`,
          kind: "fala",
          expectedMs: 14000,
          run: (ctl) => speakEventRecordedInline(def, ctl, speechHooks),
        });
      }
      setReading(false);
      duckMusicForSpeech(false);
      if (!audioOn) setNarrationMuted(true);
    })();
  };
  useEffect(() => {
    unmountedRef.current = false;
    const perPhraseMs = Math.min(1800, Math.max(700,
      Math.floor(9000 / Math.max(1, phrases.length))));
    const captionMs = perPhraseMs * Math.max(1, phrases.length);
    void enqueuePresentation({
      key: taskKey,
      label: `Evento: ${ev.name}`,
      kind: "evento",
      priority,
      expectedMs: 1600 + Math.max(captionMs, voiceDefs.length * 10000) + 2000,
      run: async (ctl) => {
        setStage("carta");
        setPhraseIdx(-1);
        setProceeding(false);
        // Rolagem que resolve o Evento mora dentro da carta:
        // barulho no momento visual, fala depois dele.
        if (audioOn && dice) playDiceSound(dice.seq);
        await ctl.sleep(1600);
        if (ctl.skipped) return false;
        setStage("cena");
        const captions = (async () => {
          for (let i = 0; i < phrases.length; i++) {
            if (ctl.skipped) return;
            setPhraseIdx(i);
            await ctl.sleep(perPhraseMs);
          }
        })();
        const voice = (async () => {
          if (!audioOn || ctl.muted) return;
          for (const def of voiceDefs) {
            if (ctl.skipped || ctl.muted) break;
            await speakEventRecordedInline(def, ctl, {
              onStart: () => { setReading(true); duckMusicForSpeech(true); },
              onEnd: () => { setReading(false); duckMusicForSpeech(false); },
            });
          }
        })();
        await Promise.all([captions, voice]);
        setReading(false);
        duckMusicForSpeech(false);
        if (ctl.skipped) return false;
        setPhraseIdx(phrases.length - 1);
        setStage("ok");
        setProceeding(true);
        await ctl.sleep(2000);
        if (ctl.skipped) return false;
        proceedRef.current();
        return true;
      },
    }).then(() => {
      // Pulou a etapa (botão discreto): mostra o OK e prossegue,
      // sem descartar a próxima etapa da fila.
      if (unmountedRef.current || proceededRef.current || replayRef.current) return;
      setReading(false);
      duckMusicForSpeech(false);
      setPhraseIdx(phrases.length - 1);
      setStage("ok");
      setProceeding(true);
      setTimeout(() => proceedRef.current(), 400);
    });
    return () => { unmountedRef.current = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ev.seq]);
  const caption = phraseIdx >= 0 ? phrases[phraseIdx] : null;
  return (
    <div className="event-rpg-scene fixed inset-0 z-40" role="dialog" aria-modal="true"
      data-event-stage={stage} data-event-seq={ev.seq}
      aria-label={`Evento: ${ev.name}. ${ev.text}`}>
      <img src={mansaoImg} alt="" aria-hidden className="event-rpg-art" />
      <div className="event-rpg-shade" aria-hidden />
      <div className="event-rpg-center">
        {stage === "carta" ? (
          /* Animação de PUXAR a carta (teste 02/01: ela tinha
             sumido — o Evento era lido sem carta visível): a
             carta sai do baralho virada, gira e só então revela
             a frente, sozinha na tela, sem nada por cima. */
          <div className="event-draw" role="status"
            aria-label={`${ev.byName} puxa a carta de Evento do baralho`}>
            <div className="event-draw-deck" aria-hidden>
              <span className="event-draw-card event-draw-card-back">🎴</span>
              <span className="event-draw-card event-draw-card-pulled">🂠</span>
            </div>
            <p className="event-draw-text">
              {ev.forVoting ? "O Detetive puxa o Evento da votação…" : `${ev.byName} puxa a carta de Evento…`}
            </p>
          </div>
        ) : (
        <div data-lb="evento:carta" className="layout-event-card card-scene-card card-flip-in">
          {/* Arte da mansão DENTRO da carta (reteste 2b: carta
              grande na frente com quem puxou, nome, arte e o
              efeito inteiro durante toda a leitura +2s). */}
          <img src={mansaoImg} alt="" aria-hidden className="event-card-art" />
          <p className="card-scene-kind">
            {ev.forVoting ? "🎩 Evento da votação" : `🎴 Evento · puxado por ${ev.byName}`}
          </p>
          <h2 className="card-scene-name">{ev.name}</h2>
          {/* Descrição visível desde que a carta abre (reteste
              31/12: descrição invisível na cena). */}
          <div className="card-scene-explain is-shown">
            <p className="card-scene-text">{ev.text}</p>
            {ev.credCards?.length > 0 && (
              <p className="card-scene-note">
                Antes: {ev.credCards.map((c: S) => c.label).join(" · ")}
              </p>
            )}
            {dice && (
              <p className="card-scene-note">
                🎲 {dice.rolls.map((r: S) => `${r.name}: ${r.value}`).join(" · ")}
              </p>
            )}
            {story?.title && <p className="card-scene-note">📖 {story.title}</p>}
            {story?.actor?.quote && (
              <p className="card-scene-note">
                <strong style={{ color: story.actor.color }}>{story.actor.name}</strong>
                {story.actor.personality ? ` · ${story.actor.personality}` : ""}: “{story.actor.quote}”
              </p>
            )}
            {outcomeShown && <p className="card-scene-note">Resultado: {outcomeShown}</p>}
          </div>
        </div>
        )}
        <div data-lb="evento:botoes" className="card-scene-actions">
          {stage !== "carta" && (
            <button type="button" onClick={replayNarration} disabled={stage !== "ok" || reading}
              aria-label={reading ? "O narrador está lendo o Evento" : "Ouvir o narrador ler o Evento de novo"}
              aria-pressed={reading}
              className={`card-scene-listen ${reading ? "is-reading" : ""}`}>
              {reading ? "🎙️ Narrador lendo…" : "🔊 Ouvir o narrador"}
            </button>
          )}
          {stage === "ok" && (
            <>
              <button type="button" onClick={proceedNow}
                aria-label={proceeding ? "Narração acabou: prosseguindo em 2 segundos, tocar para ir agora" : undefined}
                className={`card-scene-ok ${proceeding ? "card-scene-ok-proceeding" : ""}`}>
                {proceeding ? "▶️ Prosseguindo em 2s…" : canAck ? "OK — todos viram" : "OK"}
              </button>
              {onExit && (
                <button type="button" onClick={onExit} aria-label="Sair da mesa"
                  className="card-scene-exit">
                  sair
                </button>
              )}
            </>
          )}
        </div>
      </div>
      {/* Legenda correndo embaixo, junto com a voz do narrador. */}
      <div className="event-rpg-caption" role="status"
        aria-label={caption ? `Legenda da narração: ${caption}` : "Legenda da narração"}>
        <span className="event-rpg-caption-who">🎙️ Narrador</span>
        <span key={phraseIdx} className="event-rpg-caption-text">
          {caption ?? (stage === "carta" ? `${ev.byName} puxou uma carta de Evento…` : "…")}
        </span>
        {phrases.length > 1 && phraseIdx >= 0 && (
          <span className="event-rpg-caption-progress" aria-hidden>
            {phrases.map((_: string, i: number) => (
              <span key={i} className={i <= phraseIdx ? "is-on" : ""} />
            ))}
          </span>
        )}
      </div>
    </div>
  );
}

function TvScreen({ st, code, leave, onSpectatorChat }: S) {
  // TV de mesa (print do Yuri): mapa grande à esquerda; à direita
  // rodada/provas/vez, credibilidade de todos, carta de Evento
  // grande e os lugares dos jogadores — só informação pública.
  // Chat com opção jogadores ou quem está assistindo: quem abre o
  // link da TV assiste e conversa sem entrar na partida.
  // Na interrogação: detetive grande à esquerda com as frases,
  // faixa do mapa no meio, tela da mesa à direita.
  const sceneAudio = useSceneAudio(st);
  const music = useMusic(st);
  // TV é o campo (Yuri): toca e mostra tudo do jogo em geral e da
  // história — anúncio de intervenção, frase do personagem,
  // Evento lido — e nada pessoal de cada personagem.
  const actor = st.players.find((p: S) => p.id === st.actorId);
  const [seenEventSeq, setSeenEventSeq] = useState(() => initialSeenEventSeq(st));
  const [seenDiceSeq, setSeenDiceSeq] = useState(() => st.lastDice?.seq ?? 0);
  const [seenSceneSeq, setSeenSceneSeq] = useState(() => st.lastScene?.seq ?? 0);
  const overlay = nextOverlay(st, seenEventSeq, seenDiceSeq, seenSceneSeq);
  const overlaySeq = overlay === "event" ? (st.lastEvent?.seq ?? 0)
    : overlay === "dice" ? (st.lastDice?.seq ?? 0)
    : overlay === "scene" ? (st.lastScene?.seq ?? 0) : 0;
  // TV na mesma fila única, mesma ordem dos telefones.
  const interventionPaused = useInterventionPresentation(st, sceneAudio.on, seenSceneSeq, overlaySeq);
  useRecordedVoices(st, sceneAudio.on);
  useEncounterPresentation(st);
  const overlayStarted = useStageStart(
    overlay ? `overlay:${overlay}:${overlaySeq}` : null, interventionPaused);
  const eventOpen = overlay === "event" && overlayStarted;
  const diceOpen = overlay === "dice" && overlayStarted;
  const sceneOpen = overlay === "scene" && overlayStarted;
  const interrogating = st.phase === "interrogacao";
  const suspects = st.players.filter((p: S) => p.cred !== null)
    .slice().sort((a: S, b: S) => b.cred - a.cred);
  const lowest = suspects.length ? suspects[suspects.length - 1].cred : null;
  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <main className={`tv-main mx-auto grid max-w-[1600px] gap-4 px-4 pb-6 pt-3 ${interrogating ? "tv-main-interrogating" : ""}`}>
        <div data-lb="tv:mapa" className="tv-board-col">
          {st.phase === "lobby" ? (
            <div className="tv-lobby relative overflow-hidden rounded-2xl border border-[var(--border)]">
              <MansionBoardArt slice rooms={st.roomDefs} className="max-h-[576px] w-full" />
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/50 text-center">
                <p className="font-display text-xl font-bold tracking-[.25em] text-[#efe3c8]">CÓDIGO DA MESA</p>
                <p className="font-display text-8xl font-black tracking-[.25em] text-[var(--accent)]">{code}</p>
                <p className="px-4 text-2xl italic text-[#efe3c8]">Entrem pelo celular com esse código. As cartas ficam só no celular de cada um. Quem quiser só assistir, fica nesta tela e conversa na arquibancada.</p>
              </div>
            </div>
          ) : st.phase === "votacao" || st.phase === "votacaoEvento" ? (
            <VotingScene st={st} me={null} doAct={() => {}} busy={false} tv embedded />
          ) : interrogating ? (
            <InterrogationScene st={st} doAct={() => {}} busy={false} myTurn={false}
              hideRoom={0} setHideRoom={() => {}} tv />
          ) : (
            <Board st={st} onMove={() => {}} tv holdPawnAnim={!!overlay} presentationPriority={interventionPaused} />
          )}
        </div>
        {/* Sem faixa de mapa duplicada na interrogação da TV:
            a cena do Detetive ocupa a área, sem corte. */}
        <aside data-lb="tv:painel" className="tv-aside space-y-3">
          <header className="tv-header flex flex-wrap items-center gap-2">
            <span className="font-display text-xl font-black tracking-wide">📺 TELA DA MESA · {code}</span>
            <SceneAudioControls sceneAudio={sceneAudio} music={music} onExit={leave} />
            <span className="flex-1" />
            <button type="button" onClick={leave}
              className="rounded-lg border-2 border-[var(--accent)] bg-[#241a08] px-3 py-1.5 font-display text-base font-black text-[var(--accent)]">← Voltar</button>
            <button type="button" onClick={leave} aria-label="Sair da tela da mesa"
              className="rounded-lg border-2 border-[var(--blood)] bg-[#2c1714] px-3 py-1.5 font-display text-base font-black text-[#f0b8b0]">Sair</button>
          </header>
          {st.phase !== "lobby" && st.phase !== "fim" && (
            <p className="rounded-2xl bg-[var(--surface)] px-4 py-2.5 text-2xl leading-snug" role="status">
              Rodada {st.round}/{st.totalRounds} · 🔎 {st.proofsFound}/{st.proofsTotal} provas<br />
              <strong>{PHASE_LABEL[st.phase]}</strong>
              {actor && <> — vez de <strong style={{ color: actor.color }}>{actor.name}</strong>{actor.personality ? ` (${actor.personality})` : ""}</>}
            </p>
          )}
          {st.phase === "fim" && (
            <p className="rounded-2xl border-2 border-[var(--accent)] bg-[var(--surface)] px-4 py-3 text-2xl leading-snug">
              {st.winner === "detetive" ? "🕵️🏆 O Detetive venceu!" : "🔪🌙 O Assassino venceu!"}<br />
              <span className="text-xl italic">{st.finalStory}</span>
            </p>
          )}
          {!(st.phase === "votacao" || st.phase === "votacaoEvento") && (<ul aria-label="Credibilidade de todos" className="space-y-1.5">
            {st.players.slice().sort((a: S, b: S) => (b.cred ?? -1) - (a.cred ?? -1)).map((p: S) => (
              <li key={p.id} className={`flex items-center gap-3 rounded-2xl border-2 px-3 py-1.5 text-xl ${
                p.cred !== null && p.cred === lowest && suspects.length > 1
                  ? "border-[#e0524a] bg-[#3a1512]"
                  : st.actorId === p.id ? "border-[var(--accent)] bg-[#241a08]" : "border-[var(--border)] bg-[var(--surface)]"}`}>
                <CharacterFace player={p} size={44}
                  mood={p.jailed ? "preso" : p.cred === null ? "confiante" : p.cred <= 3 ? "nervoso" : p.cred >= 8 ? "alegre" : "neutro"} />
                <span className="min-w-0 flex-1 leading-tight">
                  <strong className="block">{p.name}</strong>
                  <span className="block text-base italic text-[var(--dim)]">
                    {p.isDetective ? "🕵️ O Detetive · fora do ranking" : personalityLabel(p)} · {st.rooms[p.room]}{!p.bot && p.online === false ? " · saiu/offline" : ""}
                    {p.jailed ? ` · ⛓ ${adj(p.name, p.personality, "preso", "presa")}` : ""}{p.silenced ? " · 🤐 silêncio" : ""}
                    {p.cred !== null && p.cred === lowest && suspects.length > 1 ? " · ⚠️ risco de prisão" : ""}
                  </span>
                </span>
                <span className="font-display text-3xl font-black">{p.cred === null ? "🎩" : p.cred}</span>
              </li>
            ))}
          </ul>)}
          <InterventionPanel st={st} tv />
          <EncounterPanel st={st} myTurn={false} tv />
          {st.lastEvent && !(st.phase === "votacao" || st.phase === "votacaoEvento") && (
            <section aria-label="Carta de Evento" className="layout-event-card tv-event-card p-4 text-center">
              <p className="font-display text-sm font-black tracking-[.3em] text-[var(--accent)]">
                🎴 EVENTO PUXADO POR {String(st.lastEvent.byName).toUpperCase()}
              </p>
              <h2 className="font-display text-4xl font-black leading-tight">{st.lastEvent.name}</h2>
              <p className="text-xl italic text-[var(--dim)]">{st.lastEvent.text}</p>
              <p className="mt-1 text-sm italic text-[var(--dim)]">Cartas e identidades ficam só no celular de cada jogador.</p>
            </section>
          )}
          {!(st.phase === "votacao" || st.phase === "votacaoEvento") && (<section aria-label="Lugares dos jogadores" className="tv-seats">
            {st.players.map((p: S) => (
              <div key={p.id} className={`tv-seat ${st.actorId === p.id ? "tv-seat-turn" : ""}`}
                style={{ borderColor: p.color }}>
                <PawnFigure color={p.color} letter={p.name.slice(0, 1).toUpperCase()} className="h-12" />
                <strong className="block text-[15px] leading-tight">{p.name}</strong>
                <span className="block text-[12px] italic leading-tight text-[var(--dim)]">
                  {p.isDetective ? "🕵️ Detetive" : p.personality ?? ""}{!p.bot && p.online === false ? " · saiu" : ""}
                </span>
                <span className="font-display text-lg font-black leading-tight">
                  {p.cred === null ? "🎩" : `⭐ ${p.cred}`}
                </span>
              </div>
            ))}
          </section>)}
          <section aria-label="Som da TV" className="flex flex-wrap items-center gap-2 rounded-2xl bg-[var(--surface)] p-3">
            <span className="font-display text-sm font-bold text-[var(--dim)]">Som:</span>
            <SceneAudioControls sceneAudio={sceneAudio} music={music} onExit={leave} />
          </section>
          <section aria-label="História e conversa: jogadores ou quem está assistindo" className="rounded-2xl bg-[var(--surface)] p-3">
            <ChatTabs st={st} mode="tv" onSendSpectator={onSpectatorChat} />
          </section>
          <section aria-label="Biografia da partida" className="rounded-2xl bg-[var(--surface)] p-4">
            <h2 className="font-display text-lg font-bold text-[var(--accent)]">📖 BIOGRAFIA</h2>
            <p className="mt-1 text-base italic text-[var(--dim)]">📖 {st.storySceneCount ?? 0} cena(s) escritas pelas cartas no bate-papo.</p>
            <div className="mt-2 space-y-1.5">
              {st.biography.slice(-6).map((b: S) => (
                <p key={b.seq} className={`text-lg leading-snug ${b.kind === "historia" ? "biography-historia rounded-lg px-2 py-1" : ""}`}><span className="mr-2 text-sm text-[var(--dim)]">R{b.round}</span>{b.text}</p>
              ))}
            </div>
          </section>
          <p className="text-center text-base italic text-[var(--dim)]">Tela pública: cartas, identidades e provas escondidas ficam só no celular de cada jogador.</p>
        </aside>
      </main>
      {st.phase !== "lobby" && actor && !eventOpen && !diceOpen && !sceneOpen && (
        <CharacterCorner st={st} player={actor} tv />
      )}
      <NarrationSkip />
      <DiscussionScene st={st} audioOn={sceneAudio.on} blocked={!!overlay} />
      <FinalScenes st={st} audioOn={sceneAudio.on} blocked={!!overlay} />
      {eventOpen && (
        <EventOverlay st={st} audioOn={sceneAudio.on} priority={interventionPaused}
          onClose={(seq: number) => { setSeenEventSeq((prev: number) => Math.max(prev, seq)); if (st.lastDice) setSeenDiceSeq((prev: number) => Math.max(prev, st.lastDice.seq)); }}
          canAck={false} onAck={() => {}} onExit={leave} />
      )}
      {diceOpen && <DiceOverlay dice={st.lastDice} audioOn={sceneAudio.on} players={st.players} priority={interventionPaused} onClose={(seq: number) => setSeenDiceSeq((prev: number) => Math.max(prev, seq))} onExit={leave} />}
      {sceneOpen && <SceneOverlay scene={st.lastScene} audioOn={sceneAudio.on} priority={interventionPaused} onClose={(seq: number) => setSeenSceneSeq((prev: number) => Math.max(prev, seq))} />}
    </div>
  );
}

// Cenas finais estáticas por personagem (Yuri, 01/01): fundo
// novo + retrato de quem era o Assassino/preso + frase e voz
// gravada homem/mulher. Animação fica guardada para depois que
// o jogo estiver certinho — aqui é cena de história, sem zoom.
function FinalScenes({ st, audioOn, blocked = false }: S) {
  const assassin = st.players.find((p: S) => p.role === "assassino");
  const arrested = st.players.find((p: S) => p.id === st.arrestedId);
  const detectiveP = st.players.find((p: S) => p.id === st.originalDetectiveId)
    ?? st.players.find((p: S) => p.isDetective);
  const key = st.phase === "fim" && st.winner
    ? `${st.round}-${st.winner}-${st.arrestedId ?? ""}-${assassin?.id ?? ""}` : "";
  const [openKey, setOpenKey] = useState("");
  const [index, setIndex] = useState(0);
  const seenRef = useRef("");
  const scenes: S[] = !key || !assassin ? [] : st.winner === "assassino" ? [
    {
      kind: "escapou", art: finalArt.escapou, person: assassin, badge: "🕶️🧳",
      title: `${assassin.name} escapou`,
      caption: "Mais uma noite tranquila nesta mansão. Ninguém viu nada.",
      note: `${assassin.name}, ${assassin.personality ?? "o Assassino"}, de óculos e maleta na mão, entra no carro em frente à mansão. Era o Assassino.`,
    },
    {
      kind: "inocente-preso", art: finalArt.retrovisor, person: assassin, inset: arrested, badge: "🪞",
      title: "No retrovisor, o inocente preso",
      caption: "Prenderam a pessoa errada. Eu vou embora sem olhar para trás.",
      note: `A mão arruma o retrovisor e, no reflexo, ${arrested?.name ?? "o inocente"} é ${arrested ? adj(arrested.name, arrested.personality, "preso", "presa") : "preso"} no lugar do Assassino.`,
    },
    {
      kind: "historia", art: finalArt.historia, person: detectiveP, badge: "🎩",
      title: "O Detetive conta a história final",
      caption: st.finalStory,
      note: "A biografia da partida vira a história final — tudo entrou, sem exceção.",
    },
  ] : [
    {
      kind: "preso", art: finalArt.preso, person: arrested ?? assassin, inset: detectiveP, badge: "⛓️",
      title: `${(arrested ?? assassin).name} foi ${adj((arrested ?? assassin).name, (arrested ?? assassin).personality, "preso", "presa")}`,
      caption: "Não era para terminar assim. Eu quase consegui.",
      note: `O Detetive prende ${(arrested ?? assassin).name} com algema na escadaria da mansão. Era o Assassino.`,
    },
    {
      kind: "historia", art: finalArt.historia, person: detectiveP, badge: "🎩",
      title: "O Detetive conta a história final",
      caption: st.finalStory,
      note: "A biografia da partida vira a história final — tudo entrou, sem exceção.",
    },
  ];
  useEffect(() => {
    if (!key || seenRef.current === key) return;
    seenRef.current = key;
    // Voltar a uma mesa já encerrada mostra só o resultado/
    // revanche — não reabre a cena final 1/3 (teste 02/01).
    // A cena só abre na primeira vez neste aparelho para esta
    // partida encerrada (mesma chave + mesmo seq final).
    const storageKey = `mansao-cena-final-vista:${key}:${st.seq ?? ""}`;
    try {
      if (localStorage.getItem(storageKey) === "1") return;
      localStorage.setItem(storageKey, "1");
    } catch { /* ignore */ }
    setIndex(0);
    setOpenKey(key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const scene = scenes[index];
  // Fila única: final só abre depois da cena da prisão e cada
  // cena fala dentro da etapa dela; Próxima/fechar pula só a
  // fala atual.
  const candidate = !!key && openKey === key && !!scene && !blocked;
  const stageKey = candidate ? `final:${key}:${index}` : null;
  const started = useStageStart(stageKey);
  const visible = candidate && started;
  useEffect(() => {
    if (!visible || !scene || !stageKey) return;
    void enqueuePresentation({
      key: stageKey,
      label: `cena final: ${scene.title}`,
      kind: "final",
      expectedMs: scene.kind === "historia" ? 18000 : 13000,
      run: async (ctl) => {
        if (audioOn && !ctl.muted) {
          if (scene.kind === "historia") await speakDetectiveFinalStoryInline(ctl, speechHooks);
          else await speakFinalCharacterInline(scene.person?.personality, scene.kind, ctl, speechHooks);
          await ctl.sleep(2200);
        } else {
          await ctl.sleep(5000);
        }
        return true;
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, stageKey]);
  if (!visible || !scene) return null;
  const last = index >= scenes.length - 1;
  return (
    <div className="final-scenes" role="dialog" aria-modal="true"
      aria-label={`Cena final ${index + 1} de ${scenes.length}: ${scene.title}. ${scene.caption ?? ""}`}>
      <img src={scene.art} alt="" aria-hidden className="final-scenes-art" />
      <div className="final-scenes-shade" aria-hidden />
      <div className="final-scenes-card">
        <p className="final-scenes-kicker">🎬 CENA FINAL {index + 1}/{scenes.length}</p>
        <h2>{scene.title}</h2>
        <div className="final-scenes-people">
          {scene.person && (
            <span className="final-scenes-person" style={{ borderColor: scene.person.color }}>
              <CharacterFace player={scene.person} size={170}
                mood={scene.kind === "preso" ? "preso" : scene.kind === "historia" ? "confiante" : "confiante"} />
              <span className="final-scenes-badge" aria-hidden>{scene.badge}</span>
              <strong style={{ color: scene.person.color }}>{scene.person.name}</strong>
              <small>{scene.person.personality ?? ""}</small>
            </span>
          )}
          {scene.inset && (
            <span className="final-scenes-person final-scenes-inset" style={{ borderColor: scene.inset.color }}>
              <CharacterFace player={scene.inset} size={118}
                mood={scene.kind === "inocente-preso" ? "preso" : "confiante"} />
              <strong style={{ color: scene.inset.color }}>{scene.inset.name}</strong>
              <small>{scene.kind === "inocente-preso" ? `no reflexo, ${adj(scene.inset.name, scene.inset.personality, "preso", "presa")} no lugar` : "o Detetive"}</small>
            </span>
          )}
        </div>
        {scene.caption && <p className="final-scenes-caption">“{scene.caption}”</p>}
        <p className="final-scenes-note">{scene.note}</p>
        {scene.kind === "historia" && (
          <div className="final-scenes-bio" aria-label="Biografia da partida">
            {(st.biography ?? []).slice(-8).map((b: S) => (
              <p key={b.seq}><span>R{b.round}</span> {b.text}</p>
            ))}
          </div>
        )}
        <div className="final-scenes-actions">
          {!last ? (
            <button type="button" className="final-scenes-next"
              aria-label="Próxima cena final" onClick={() => { if (stageKey) skipPresentationTask(stageKey); setIndex(index + 1); }}>
              Próxima cena ›
            </button>
          ) : (
            <button type="button" className="final-scenes-next"
              aria-label="Fechar as cenas finais e ver o resultado"
              onClick={() => { if (stageKey) skipPresentationTask(stageKey); setOpenKey(""); }}>
              Ver resultado
            </button>
          )}
          {!last && (
            <button type="button" className="final-scenes-skip"
              aria-label="Fechar as cenas finais"
              onClick={() => { if (stageKey) skipPresentationTask(stageKey); setOpenKey(""); }}>
              fechar
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function Finale({ st, doAct, busy, onBack, onExit, onOpenChat }: S) {
  return (
    <section data-lb="fim:painel" aria-label="História final" className="finale-panel mt-4 rounded-2xl border-2 border-[var(--accent)] bg-[var(--surface)] p-4">
      <p className="text-center text-4xl" aria-hidden>{st.winner === "detetive" ? "🕵️🏆" : "🔪🌙"}</p>
      <h2 className="text-center font-display text-2xl font-black">
        {st.winner === "detetive" ? "O Detetive venceu!" : "O Assassino venceu!"}
      </h2>
      <p className="mt-2 text-[18px] italic leading-snug">🎩 O Detetive conta a história final: {st.finalStory}</p>
      <button type="button" onClick={onOpenChat}
        aria-label="Ler a história que as cartas criaram no bate-papo"
        className="mt-3 w-full rounded-xl border-2 border-[var(--accent)] bg-[#241a08] px-4 py-3 font-display text-base font-black text-[var(--accent)]">
        📖 Ler a história no bate-papo ({st.storySceneCount ?? 0} cena(s))
      </button>
      <ul className="mt-3 space-y-1.5">
        {st.players.map((p: S) => (
          <li key={p.id} className="flex items-center gap-2 rounded-lg bg-[var(--surface2)] px-3 py-2 text-[16px]">
            <PawnFigure color={p.color} letter={p.name.slice(0, 1).toUpperCase()} className="h-8 shrink-0" />
            <span><strong>{p.name}</strong>{p.personality ? <span className="italic text-[var(--dim)]"> · {personalityLabel(p)}</span> : ""} era {ROLE_LABEL[p.role] ?? p.role}{p.accomplice ? " e 🤝 Cúmplice" : ""}</span>
            {p.cred !== null && <span className="text-[var(--dim)]">· ⭐ {p.cred}</span>}
            {st.arrestedId === p.id && <span>⛓ {adj(p.name, p.personality, "preso", "presa")}</span>}
          </li>
        ))}
      </ul>
      {st.me.host ? (
        <button type="button" disabled={busy} onClick={() => doAct("rematch")}
          className="mt-4 w-full rounded-xl bg-[var(--accent)] px-4 py-3.5 font-display text-lg font-black text-[var(--on-accent)] disabled:opacity-40">
          🕯️ Revanche na mesma mesa
        </button>
      ) : (
        <p className="mt-3 text-center italic text-[var(--dim)]">Quem abriu a mesa pode pedir revanche. A história completa está no bate-papo 📖.</p>
      )}
      <div className="mt-4"><BackExitRow onBack={onBack} onExit={onExit} backLabel="← Voltar" /></div>
    </section>
  );
}

function RulesText() {
  return (
    <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1 text-[16px] leading-snug">
      <p><strong>O Detetive é o mestre da mesa:</strong> conduz, interroga, lê os Eventos e conta a história final. Ele não tem credibilidade.</p>
      <p><strong>📖 História viva no bate-papo:</strong> conforme as cartas são jogadas, cada uma vira uma cena escrita na aba do bate-papo — quem usou, em quem foi usada, o que aconteceu, a fala com a personalidade de quem jogou e a reação do alvo. Evento, confronto, pista, interrogação e votação também entram como cenas. Toque em <strong>🎭 Interpretar esta cena</strong> e responda como seu personagem: acusando, defendendo-se ou provocando. Continua sendo um RPG. <strong>Tudo entra na história, sem exceção</strong> — até a Fuga Estratégica, que é carta de Ação (não habilidade) e entra como cena de distração: caiu um copo, todos distraídos, o personagem aproveitou e correu.</p>
      <p><strong>🎙️ Vozes gravadas no jogo:</strong> narrador, Detetive, personagem homem e personagem mulher já vêm gravados. Em toda rolagem o narrador chama <strong>“Rolem os dados, pessoal”</strong>, o dado faz <strong>barulho na mesa</strong> e o resultado é anunciado pelo personagem (sem voz gravada para ele, fala só o número e o nome fica escrito na cena) A carta de Evento fixa é lida pela voz gravada; resultado dinâmico e frase livre digitada ficam como legenda, sem voz robótica. Ligue ou desligue no botão 🔊 Áudios.</p>
      <p><strong>Papéis secretos:</strong> um Assassino entre os suspeitos. A carta do Cúmplice está no baralho de Ação — quem puxar vira Cúmplice, ela ocupa 1 dos 3 lugares da mão e nunca pode ser descartada.</p>
      <p><strong>Personalidades:</strong> ao começar, cada suspeito recebe uma carta de personalidade (a Viúva Elegante, o Mordomo Fiel, a Jornalista Curiosa, o Herdeiro Arrogante…) com traço e frase para interpretar na mesa. É pública, aparece na ficha, no painel e na conversa — e não revela o papel secreto de ninguém.</p>
      <p><strong>Credibilidade</strong> inicial é o número do dado, na cartela junto da personalidade. Zerou: voz de prisão, uma rodada sem jogar — <strong>mas preso também senta para a investigação com o Detetive</strong>, responde e joga os dados como todo mundo. Na saída, dado contra o Detetive e fica com a diferença (empatou/perdeu, volta com 1), protegido na rodada do retorno e na seguinte.</p>
      <p><strong>Rodadas e provas = jogadores menos o Detetive.</strong> Quem tira maior dado começa e escolhe o sentido; a cada rodada o começo anda, e quem começa puxa o Evento no início — cada suspeito puxa um Evento na partida.</p>
      <p><strong>Cartas de Credibilidade</strong> (+1/−1/+2/−2) moram no baralho de Evento: saiu uma, aplica em quem puxou e puxa outra até sair Evento de verdade. Se o Detetive puxar, ele escolhe dar para todos ou não.</p>
      <p><strong>Mão de 3 cartas e intervenção sem pausa:</strong> o botão <strong>⚔️ Você quer intervir?</strong> fica na tela, piscando, e cada um aperta <strong>na hora que quiser</strong> — <strong>apertou, o jogo para</strong>: a cena congela, suas <strong>3 cartas aparecem grandes</strong> para escolher sem pressa, e colocando a carta ela entra como a <strong>próxima etapa da fila</strong> (a antiga etapa 2 vira 3, a 3 vira 4, nenhuma se perde) e a cena continua de onde parou. Jogador pode <strong>intervir a qualquer momento</strong> com a carta de Ação — na vez dos outros, no Evento, na discussão — <strong>menos na hora da investigação</strong> (interrogação e investigar a prova), quando não tem intervenção. Continua <strong>1 carta de Ação por pessoa por rodada</strong>: intervir gasta a sua; quem não for intervir passa na pausa, e quando todos responderam o jogo continua. A carta jogada aparece limpa na tela <strong>dizendo quem usou e em quem foi usada</strong> (carta sem jogador alvo diz isso também), na tela, na cena da história do bate-papo e na biografia; se foi em quem está no mesmo cômodo, abre o rebate e as duas aparecem lado a lado, cada uma com seu alvo. Além da Ação, por rodada cabe 1 carta como Resposta (na discussão ou rebatendo). Depois compra o que falta para 3; se não usou nenhuma, descarta 1 obrigatoriamente.</p>
      <p><strong>Movimento no campo:</strong> os quadrados marrons desenhados na mansão são as casas, e cada jogador é uma estatueta/peão de xadrez de base quadrada na sua cor. O botão <strong>🎯 Focar</strong> dá zoom no cômodo onde você está — tocar de novo (<strong>⌂ Mapa todo</strong>) mostra a mansão inteira — e <strong>Seguir na minha vez</strong> acompanha você automaticamente. As casas são poucas, mas o caminho é todo ligado: onde faltar ligação entre cômodos vizinhos, entram só as casas de passagem do caminho mais curto, sem casa ilhada. <strong>Casas = dado:</strong> tirou 5, anda exatamente 5 casas (4=4, 3=3, 2=2, 1=1, 6=6) — não anda menos. O peão anda <strong>um sentido só</strong> na jogada, sem avançar e voltar e sem passar duas vezes pela mesma casa. Os destinos acendem só com o <strong>número final do dado</strong> — tirou 6, aparece só o 6 onde pode parar, sem 1, 2, 3, 4, 5 pelo caminho. O destaque é só o contorno do quadrado, sem tampar o mapa: contorno dourado anda dentro do cômodo; contorno verde — ou tocar no nome verde do cômodo — fica dentro de outro cômodo. Não há porta para abrir: caminho livre pelos quadrados de dentro, é só parar numa casa do cômodo. Toque numa casa para ver o caminho e confirme em Andar/Entrar e andar — o peão anda casa a casa, uma vez só, sem voltar ao lugar e andar de novo. O cômodo onde ele parar é onde ele está para prova, encontro e votação.</p>
      <p><strong>Pistas/provas:</strong> cada pista tem <strong>arte própria</strong> e, ao desbloquear, o narrador anuncia qual foi achada e onde — mas <strong>só quem achou vê o que ela é</strong>; os outros e a TV veem só que uma pista foi desbloqueada e em qual cômodo. Cada pista guarda <strong>de quem ela veio</strong>: achou no cômodo ou veio de Evento, só entrega; roubou, ganhou no confronto ou trocou, veio daquela pessoa. Na investigação, entregue <strong>todas de uma vez, +1 ⭐ por pista verdadeira</strong>. O Detetive pergunta “Você quer me contar mais alguma coisa sobre essa pista?” e você escolhe só entregar ou <strong>incriminar só quem você roubou/adquiriu</strong> — o incriminado perde 1 na entrega. Pista sozinha não é negativa; negativa só para quem for incriminado com ela. <strong>Forjar Prova</strong> é carta curinga “Pista Falsa”: jogou, escolhe um cômodo e a carta escrita <strong>Pista Falsa</strong> entra naquele cômodo para ser achada e investigada.</p>
      <p><strong>Encontro e confronto — só contam os cômodos:</strong> entrada (Hall da Escada) e jardim (Pátio da Fonte) não contam. O encontro acontece <strong>só quando alguém entra num cômodo ocupado — 1 vez</strong>: se na próxima rodada os dois ainda estiverem juntos no mesmo cômodo, <strong>não confronta de novo</strong>; só se alguém novo aparecer (entrar) é que tem encontro, e quem entrou <strong>escolhe um</strong> dos que já estavam lá para confrontar. Antes de rolar, a tela explica o que está valendo: se um dos dois estiver carregando a prova do crime, pode ser pego — rolem os dados e veremos o que acontece. Maior dado fica com a prova se o outro carregar; empate, os dois veem se o outro carrega; só os dois sabem o resultado sobre a prova. Robô contra robô segue a mesma ordem, um passo de cada vez: entra, explica, rola, e só então o próximo joga. Carta de Ação jogada em quem está no mesmo cômodo aparece limpa na tela e abre o <strong>rebate</strong>: o alvo pode rebater com 1 carta de Resposta (vale o efeito dela, gasta a Resposta da rodada) ou passar — rebatendo, as <strong>duas cartas aparecem lado a lado</strong> na tela de todos. No confronto aparecem <strong>quem está confrontando</strong>: os dois personagens como <strong>hologramas</strong>, as duas fotos projetadas frente a frente, com nome e personalidade — são <strong>10 personagens</strong>, um de cada personalidade, e o seu reage no canto com as expressões (alegre/confiante com credibilidade alta, nervoso roendo as unhas com credibilidade baixa, confronto, dado, evento, prisão e vitória).</p>
      <p><strong>Cena do crime:</strong> quem começa nela perde 3; ninguém acessa o local do assassinato mais de uma vez.</p>
      <p><strong>Interrogação</strong> após cada rodada: o Detetive interroga <strong>um por um</strong>, com o retrato grande de quem está conversando com ele. Para <strong>cada jogador</strong>, ele puxa <strong>1 carta nova do topo do baralho do Detetive embaralhado e anuncia a carta que puxou</strong> — sem escolher qual vem. A frase <strong>“Senta. Olha nos meus olhos.”</strong> é só na abertura da investigação, uma vez — para cada pessoa ele anuncia a carta que puxou. Aí <strong>jogamos os dados contra o Detetive</strong>: <strong>empate ganha</strong> e a pessoa escapa; só se ele tirar maior a conversa é <strong>negativa</strong>. A investigação esquenta a cada rodada: calmo apontando, mão na mesa, de pé com luz no rosto batendo na mesa, e depois clima pesado encarando. Depois o Detetive <strong>conta a história por trás da carta</strong>, faz a pergunta, a pessoa responde no botão grande (entregar prova por +1, esconder, ou só responder) e <strong>seguimos com o resultado dos dados</strong>: negativa, a carta vale; positiva, não vale. Aí some e vai para o próximo. Quando o baralho acaba, o descarte é reembaralhado. Se quem interroga é o falso Detetive da Ordem do Coronel, é ele quem aparece na cena; o Detetive suspenso fica fora e não interroga ninguém.</p>
      <p><strong>Votação final na tela grande:</strong> depois da última rodada, ou antes se unânime, ou se todas as provas originais forem achadas. Todos no mesmo cômodo — senão, uma rodada extra com apenas 1 carta. A votação acontece na <strong>tela grande</strong>: arte com <strong>todos os jogadores enfileirados</strong> no palco e o <strong>Detetive de costas olhando</strong> para eles — no telefone de cada um e na TV. O Detetive puxa um Evento; maior e menor credibilidade rolam dado e quem tirar maior decide se vale (empate, o Detetive decide). <strong>Vota clicando no jogador</strong> da fileira, falando o porquê e escrevendo a justificativa; os votos e os porquês aparecem na tela de todos. Silêncio Forçado não vota. A mesa vota livre, mas o Detetive prende a menor credibilidade — marcada em vermelho na fileira (empate, ele escolhe clicando num dos empatados).</p>
      <p><strong>Ordem do Coronel:</strong> quem puxou assume o caso como falso Detetive, mas mantém a credibilidade normal na conta e pode ser preso no final. O Detetive suspenso fica fora do jogo por duas rodadas.</p>
      <p><strong>🔥 Discussão e SUA VEZ:</strong> quando chega sua vez, <strong>“SUA VEZ!”</strong> aparece bem grande no meio por 1–2 segundos e some sem cobrir o jogo. Na discussão abre a cena <strong>“O clima esquentou”</strong>, com as fotinhas de quem responde agora e de quem vem depois, frente a frente; o narrador chama a discussão e depois abrem as cartas de Resposta/passar.</p>
      <p><strong>⏳ Tempo da vez e presença:</strong> quem demorar mais de <strong>2 minutos</strong> decidindo na vez perde a vez, com aviso faltando 30 segundos — mas o relógio fica <strong>parado durante cena, narração e Intervir congelado</strong>: ele só corre quando os botões estão liberados para você decidir. Encontro e abertura da investigação têm narração própria na fila única: a cena aparece, a fala toca até terminar e só então o botão de rolar/interrogar libera. <strong>Sair ou fechar a página fecha a presença</strong> na sala — os outros veem “saiu/offline”, sem apagar personagem, cartas ou credibilidade. As boas-vindas automáticas tocam <strong>só na primeira vez neste aparelho</strong>; o botão 🔊 repete quando quiser.</p>
      <p><strong>🚪 Passagem Secreta ×3:</strong> há 3 cartas de Passagem Secreta no baralho de Ação. Jogou, escolhe <strong>qualquer cômodo</strong> e o peão aparece lá, com cena do personagem achando a passagem e entrada na história/biografia.</p>
      <p><strong>🛠️ Editor de casas/cômodos:</strong> no Modo Desenvolvedor Visual, as <strong>flechas mostram a ligação/ordem entre casas vizinhas</strong> e tocar numa casa destaca as ligações dela. Cada mexida nas casas/cômodos <strong>salva na hora, separada do layout, para sempre neste aparelho</strong> — atualizar o jogo não apaga sua edição.</p>
      <p><strong>Efeito da rodada:</strong> a investigação faz parte da mesma rodada, não é rodada nova. Carta de efeito da rodada, como “não perde credibilidade”, continua valendo <strong>até acabar a investigação</strong>, mesmo se jogada pelo último jogador.</p>
      <p><strong>Vitória e cenas finais:</strong> preso era o Assassino, Detetive vence — cena do Detetive prendendo com algema. Preso foi outro, Assassino vence — cena dele de óculos e maleta entrando no carro, depois olhando o retrovisor e vendo no reflexo o inocente preso no lugar dele. No fim, o Detetive conta a história final com a biografia da partida. Tudo entra, sem exceção.</p>
      <p><strong>⚔️ Intervir:</strong> o botão “Você quer intervir?” fica visível sem pausar o jogo; apertou, o jogo para e suas 3 cartas aparecem grandes para escolher sem pressa. <strong>Só um intervém por cena</strong> e ninguém intervém na investigação. A frase do personagem é uma de <strong>5 frases universais</strong>, sorteada conforme a carta usada e a história, com a voz da personalidade dele. Silenciar alguém cancela a resposta dele na hora — ele diz “Prefiro ficar em silêncio.” O robô também intervém, mas por estratégia: baixar quem está com credibilidade muito alta, se salvar ou fazer aliança — não toda hora.</p>
      <p><strong>⛓️ Preso:</strong> quem está preso senta na investigação com o Detetive, responde e joga os dados — mas a <strong>credibilidade dele fica congelada</strong>: nenhuma carta ou ação aumenta nem diminui enquanto preso. O <strong>+1/−2 grande aparece só na tela de quem mudou</strong>; nas bolinhas dos outros personagens só fica o número atual.</p>
      <p><strong>🎙️ Narração e botões:</strong> a narração vem programada para todos e quem quiser silencia nas configurações do som. O dado libera quando a fala acaba; se a voz bugar, aparece cedo o botão discreto <strong>“pular narração”</strong> e a fila anda sozinha — nunca trava esperando o narrador. INTERVIR, rebate e voltar/sair não esperam a fala.</p>
      <p><strong>📺 TV e modo mão:</strong> a TV usa o <strong>mesmo código da sala</strong> e mostra/toca só o campo e a história em geral, nada pessoal. Ativando “Mesa na TV” no telefone, ele vira <strong>modo mão</strong>: só suas cartas e o mini mapa do seu personagem.</p>
      <p><strong>Sair e voltar:</strong> <strong>fechar o jogo sai da sala</strong> — reabrir cai na tela inicial. <strong>Voltar para a tela inicial pergunta antes</strong> se quer sair da sala; confirmando, sai. Quem saiu volta neste aparelho pelo botão <strong>↩️ Voltar para a mesa</strong> e retoma personagem, cartas e credibilidade onde estavam — sair não apaga o jogador nem trava a partida, e ninguém entra no seu lugar só sabendo seu nome.</p>
    </div>
  );
}
