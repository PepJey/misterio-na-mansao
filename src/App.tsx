import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { mansaoImg, mapaImg, detetiveImg } from "./assets";
import { api } from "./onlineApi";
import { MansionBoardArt, MAP_ASPECT, roomDefsOrDefault } from "./boardArt";
import {
  LayoutEditor, loadLayout, saveLayout, normalizeLayout,
  layoutStyle, layoutClasses, DEFAULT_LAYOUT,
} from "./layoutEditor";

// Limites dos campos da tela.
const FIELDS = {
  createRoom: { name: { maxLength: 24, required: true } },
  joinRoom: { code: { maxLength: 8, required: true } },
  act: { text: { maxLength: 400 }, reason: { maxLength: 280 } },
};
import {
  playSceneClip, stopSceneClips, SCENE_CLIP_LABELS, SCENE_CLIP_RATE,
  type SceneClipKey,
} from "./sceneAudio";
import { noirMusic, duckMusicForSpeech, resetSpeechDuck } from "./noirMusic";
import { AnimatedTitle, SceneOverlay, CharacterCorner, CharacterFace, DetectivePhrases, ChatTabs, ConfrontoActors, VotingScene } from "./scenes";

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
const personalityLabel = (p: S) =>
  p?.personality ? `${p.personalityInfo?.icon ? `${p.personalityInfo.icon} ` : ""}${p.personality}` : "";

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

function loadSession(): { code: string; token: string; name: string } | null {
  try {
    const raw = localStorage.getItem("mansao-session-v2");
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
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

// Horizontal já na tela, sem o celular precisar mexer (Yuri:
// "Deixe o jogo já na horizontal sem que o celular precise mexer").
// Com o telefone em pé, o jogo inteiro nasce DEITADO na tela
// (layout horizontal girado 90° pela classe .forced-landscape-shell
// no theme.css), pronto para segurar o telefone deitado e jogar —
// sem depender de trava de orientação, tela cheia ou de virar o
// aparelho para o layout mudar (era isso que bugava e ficava preto).
// Travado deitado (Yuri: "Deixe travado"): mexer o celular não
// muda nada — em pé o layout girado fica, virando de verdade o
// layout deitado normal assume na mesma posição, e nunca volta
// para vertical sozinho. Só o botão "🔄 Voltar ao normal" desfaz o
// giro, e só até fechar: ao abrir de novo, já nasce travado
// deitado. Nada aqui pede tela cheia nem trava do aparelho: tocar
// nunca apaga a tela.
function useHorizontalMode() {
  const mq = (q: string) => {
    try { return window.matchMedia(q).matches; } catch { return false; }
  };
  const realLandscapeNow = () => mq("(orientation: landscape)");
  // Aparelho de toque em pé (telefone ou tablet): é aí que o jogo
  // fica travado deitado na tela. No computador/TV a janela já é
  // larga e nada gira.
  const portraitPhoneNow = () =>
    mq("(orientation: portrait)") && (mq("(max-width: 820px)") || mq("(pointer: coarse)"));
  const [realLandscape, setRealLandscape] = useState(realLandscapeNow);
  const [portraitPhone, setPortraitPhone] = useState(portraitPhoneNow);
  // Tamanho real da janela, medido em px: a casca girada usa estes
  // números (não só 100dvh/100dvw), então ela enche a tela exata do
  // aparelho — sem metade preta e sem arrastar para os lados, mesmo
  // com a barra do navegador aparecendo/sumindo (print do Yuri:
  // sala de espera cortada, metade preta, arrastando pra lá e pra cá).
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== "undefined" ? window.innerWidth : 0,
    h: typeof window !== "undefined" ? window.innerHeight : 0,
  }));
  // "Voltar ao normal" vale só nesta abertura: não fica guardado,
  // para o jogo sempre nascer travado deitado.
  const [off, setOff] = useState(false);
  const [notice, setNotice] = useState("");
  // Deitado na tela mesmo com o telefone em pé.
  const forced = portraitPhone && !off;
  const isLandscape = realLandscape || forced;
  // Deitado com pouca altura (telefone girado ou girado na tela):
  // todas as telas usam o desenho compacto que cabe numa tela só.
  const compact = forced || (realLandscape && viewport.h > 0 && viewport.h <= 620);

  useEffect(() => {
    const update = () => {
      setRealLandscape(realLandscapeNow());
      setPortraitPhone(portraitPhoneNow());
      const vv = window.visualViewport;
      const w = Math.round(vv?.width ?? window.innerWidth);
      const h = Math.round(vv?.height ?? window.innerHeight);
      setViewport((v) => (v.w === w && v.h === h ? v : { w, h }));
      document.documentElement.style.setProperty("--vp-w", `${w}px`);
      document.documentElement.style.setProperty("--vp-h", `${h}px`);
    };
    update();
    const queries = [
      window.matchMedia("(orientation: landscape)"),
      window.matchMedia("(orientation: portrait)"),
      window.matchMedia("(max-width: 820px)"),
      window.matchMedia("(pointer: coarse)"),
    ];
    queries.forEach((q) => q.addEventListener?.("change", update));
    window.addEventListener("orientationchange", update);
    window.addEventListener("resize", update);
    window.visualViewport?.addEventListener("resize", update);
    // Barra do navegador aparecendo/sumindo no telefone muda a
    // altura útil sem sempre disparar resize: remede no scroll da
    // janela visual para a casca girada continuar enchendo a tela.
    window.visualViewport?.addEventListener("scroll", update);
    return () => {
      queries.forEach((q) => q.removeEventListener?.("change", update));
      window.removeEventListener("orientationchange", update);
      window.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("scroll", update);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Com o jogo girado, a página atrás não rola nem sobra preto:
  // quem rola é só a tela girada do jogo.
  useEffect(() => {
    document.documentElement.classList.toggle("forced-landscape-active", forced);
    return () => document.documentElement.classList.remove("forced-landscape-active");
  }, [forced]);

  // Já deitado (girado ou com o telefone virado): o aviso some.
  useEffect(() => { if (isLandscape) setNotice(""); }, [isLandscape]);

  const toggle = () => {
    setNotice("");
    if (forced) {
      // Voltar ao normal: desfaz o giro na hora, jogo em pé.
      setOff(true);
      return;
    }
    if (portraitPhone) {
      // Mudar para horizontal: gira o layout na tela, sem trava.
      setOff(false);
      return;
    }
    if (realLandscape) {
      // Telefone virado de verdade (ou tela larga): nesta abertura
      // não gira ao voltar para em pé, e avisa o caminho.
      setOff(true);
      if (mq("(max-width: 1024px)")) {
        setNotice("Vire o telefone em pé com a mão 📱 — o jogo volta ao normal nesta abertura.");
      }
      return;
    }
    setOff(false);
  };

  // Criar/entrar na mesa não precisa mais "tentar virar": o jogo já
  // está deitado na tela desde a tela inicial. Quem voltou ao normal
  // na mão não é forçado de novo.
  const tryAutoLandscape = (_force = false) => { /* já deitado */ };

  return {
    isLandscape, forced, compact, isFullscreen: false, notice, setNotice,
    busy: false, toggle, tryAutoLandscape,
  };
}

function HorizontalButton({ horizontal, className, full }: S) {
  const { isLandscape, busy, toggle } = horizontal;
  const label = busy ? "Aguarde…" : isLandscape ? "Voltar ao normal" : "Mudar para horizontal";
  return (
    <button type="button" onClick={() => void toggle()} disabled={busy}
      aria-label={label} aria-pressed={isLandscape} className={className}>
      {full ? `🔄 ${label}` : (
        <>🔄 <span className="horizontal-label-full">{label}</span>
        <span className="horizontal-label-short">{busy ? "…" : isLandscape ? "Voltar" : "Horizontal"}</span></>
      )}
    </button>
  );
}

// "Sala não encontrada" never ends in a dry error: explain in plain
// Portuguese what probably happened (room created in the other copy,
// wrong code, old room) and give an exit on the spot — create a new
// table right here, open the public link (inside Muse), or go back.
function RoomNotFound({ code, name, setName, onCreate, onBack, creating, onRetry }: S) {
  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/75 sm:items-center sm:justify-center" role="dialog" aria-modal="true" aria-label="Sala não encontrada">
      <div className="max-h-[94dvh] w-full overflow-y-auto rounded-t-3xl border-t-2 border-[var(--accent)] bg-[var(--surface)] p-5 pb-safe-offset-5 text-[var(--text)] sm:max-w-md sm:rounded-3xl sm:border-2">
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
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/75 px-3 pt-3 pb-safe-offset-3 sm:items-center"
      role="dialog" aria-modal="true" aria-label="Sair da sala?" onClick={onCancel}>
      <div className="w-full max-w-md rounded-3xl border-2 border-[var(--blood)] bg-[var(--surface)] p-5 text-[var(--text)]"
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
      <div className="max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl border-t-2 border-[var(--accent)] bg-[var(--surface)] p-4 pb-safe-offset-4 text-[var(--text)]"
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
    const el = document.getElementById("invite-tv-link") as HTMLInputElement | null;
    if (el) { el.focus(); el.select(); }
    setCopyError("Não consegui copiar sozinho — o link da TV ficou selecionado: segure o dedo nele e toque em Copiar.");
  };
  const copyLink = async () => {
    setCopyError("");
    if (await copyText(link)) { setLinkCopied(true); return; }
    const el = document.getElementById("room-link") as HTMLInputElement | null;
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
    <div className="fixed inset-0 z-40 flex items-end bg-black/70" role="dialog" aria-label="Convidar pessoas para jogar" onClick={onClose}>
      <div className="max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl border-t-2 border-[var(--accent)] bg-[var(--surface)] p-4 pb-safe-offset-4 text-[var(--text)]"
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
        <div className="rounded-2xl border border-[var(--accent)] bg-[var(--bg)] px-4 py-3 text-center">
          <p className="font-display text-sm font-bold tracking-[.25em] text-[var(--dim)]">CÓDIGO DA MESA</p>
          <p className="font-display text-6xl font-black tracking-[.25em] text-[var(--accent)]" aria-label={`Código da mesa ${code}`}>{code}</p>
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
          <input id="room-link" aria-label="Link da sala" readOnly value={link}
            onFocus={(e) => e.target.select()}
            className="mt-1 w-full rounded-xl border border-[var(--accent)] bg-[var(--bg)] px-3 py-2.5 text-[15px] leading-snug text-[var(--accent)]" />
        </label>
        {linkCopied && <p role="status" className="mt-2 rounded-lg border border-[var(--emerald)] bg-[#12291d] px-3 py-2 text-[16px]">✅ Link da sala copiado! Agora é só colar onde quiser mandar.</p>}
        <label className="mt-3 block">
          <span className="font-display text-sm font-bold tracking-wider text-[var(--accent)]">📺 LINK DA TV COMO MESA</span>
          <input id="invite-tv-link" aria-label="Link da TV como mesa" readOnly value={tvLink(code)}
            onFocus={(e) => e.target.select()}
            className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-[15px] leading-snug text-[var(--accent)]" />
        </label>
        <p className="mt-1 text-[15px] italic text-[var(--dim)]">Abrir esse link na TV mostra só a mesa pública — mapa, peões, Evento e conversa. Cartas e identidades ficam no celular.</p>
        {tvLinkCopied && <p role="status" className="mt-2 rounded-lg border border-[var(--emerald)] bg-[#12291d] px-3 py-2 text-[16px]">✅ Link da TV copiado! Abra ele no navegador da TV.</p>}
        <label className="mt-2 block">
          <span className="font-display text-sm font-bold tracking-wider text-[var(--accent)]">TEXTO DO CONVITE</span>
          <textarea id="invite-text" aria-label="Texto do convite" readOnly value={inviteText} rows={4}
            className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-[16px] leading-snug" />
        </label>
        {copied && <p role="status" className="mt-2 rounded-lg border border-[var(--emerald)] bg-[#12291d] px-3 py-2 text-[16px]">✅ Convite copiado! Agora é só colar onde quiser mandar.</p>}
        {copyError && <p role="alert" className="mt-2 rounded-lg bg-[#3a1512] px-3 py-2 text-[16px] text-[#f0b8b0]">{copyError}</p>}

        <div className="mt-3 space-y-2">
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

// O jogo inteiro mora dentro desta casca: com o telefone em pé ela
// gira o layout 90° e o jogo já aparece deitado na tela, sem o
// celular precisar mexer (Yuri). Virando o telefone de verdade, o
// giro sai e o layout deitado normal assume na mesma posição.
export function App() {
  const horizontal = useHorizontalMode();
  // Editor visual (Yuri): a configuração guardada vale no jogo
  // todo; abrindo o editor, o rascunho vira prévia ao vivo na
  // casca inteira e só grava ao tocar em Salvar layout.
  const [savedLayout, setSavedLayout] = useState(loadLayout);
  const [draftLayout, setDraftLayout] = useState<S>(null);
  const layout = draftLayout ?? savedLayout;
  // Horizontal no jogo TODO (Yuri): toda tela — inicial, sala de
  // espera, partida, Evento, dado, interrogação, votação, conversa,
  // biografia, regras, menu e TV — usa o desenho deitado quando o
  // jogo está deitado (girado na tela ou telefone virado), cabendo
  // na tela sem arrastar para os lados.
  const shellClass = [
    horizontal.forced ? "forced-landscape-shell" : "",
    horizontal.isLandscape ? "landscape-layout" : "",
    horizontal.compact ? "landscape-compact" : "",
    layoutClasses(layout),
  ].filter(Boolean).join(" ");
  return (
    <div className={shellClass || undefined} style={layoutStyle(layout)}>
      <AppScreens horizontal={horizontal} layout={layout} savedLayout={savedLayout}
        onEditLayout={() => setDraftLayout(normalizeLayout(savedLayout))} />
      {draftLayout && (
        <LayoutEditor cfg={draftLayout}
          images={{ mansao: mansaoImg, mapa: mapaImg, detetive: detetiveImg }}
          onChange={setDraftLayout}
          onClose={() => setDraftLayout(null)}
          onSave={() => {
            const clean = normalizeLayout(draftLayout);
            saveLayout(clean);
            setSavedLayout(clean);
            setDraftLayout(null);
          }} />
      )}
    </div>
  );
}

function AppScreens({ horizontal, layout, savedLayout, onEditLayout }: S) {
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
    setSession(s);
  };
  // Mecânica simples (Yuri): nome + Criar mesa → sala de espera com o
  // link da sala para mandar. Quem abre o link só escreve o nome e
  // entra na mesma mesa. Robôs são opcionais, dentro da sala.
  const createTable = async () => {
    setHomeError("");
    if (!name.trim()) { setHomeError("Escreva seu nome primeiro, aqui em cima."); return; }
    if (homeBusy) return;
    horizontal.tryAutoLandscape(true); // já deitado na tela (Yuri)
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
    horizontal.tryAutoLandscape(true); // já deitado na tela (Yuri)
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
    horizontal.tryAutoLandscape(true);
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
    horizontal.tryAutoLandscape(true);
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
      setSession(s);
    } catch (e) {
      setHomeError(`Não deu para voltar à mesa agora: ${String(e)}`);
    }
  };
  const leave = () => {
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
    return <TvScreen st={tvSt} code={tvCode} leave={() => setTvCode(null)}
        onSpectatorChat={async (name: string, text: string) => {
          const res = await api.spectatorChat({ code: tvCode, name, text });
          queryClient.invalidateQueries({ queryKey: ["mansao-tv"] });
          return res;
        }} />;
  }

  if (!session || atHome) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
        <SafeAreaTopScrim backgroundColor="var(--bg)" />
        <main className="home-main mx-auto max-w-md px-4 pb-safe-offset-10">
          <div data-lb="inicial:arte" className="home-hero relative -mx-4 overflow-hidden">
            <img src={mansaoImg} alt="Salão gótico da mansão à luz de velas, com escadaria e mesa de investigação" className="h-44 w-full object-cover" />
            <HorizontalButton horizontal={horizontal}
              className="horizontal-btn home-horizontal-btn absolute left-2 top-2 rounded-lg bg-[var(--accent)] px-3 py-1.5 font-display text-sm font-black text-[var(--on-accent)] shadow disabled:opacity-50" />
            <div className="absolute inset-0 bg-gradient-to-t from-[var(--bg)] via-transparent to-transparent" />
            <div className="absolute inset-x-0 bottom-2 text-center">
              <p className="candle text-2xl" aria-hidden>🕯️</p>
              <h1 className="layout-title font-display font-black tracking-wide text-[#efe3c8] drop-shadow">{layout.texts.title || DEFAULT_LAYOUT.texts.title}</h1>
              <p className="text-base italic text-[var(--dim)]">{layout.texts.subtitle || DEFAULT_LAYOUT.texts.subtitle}</p>
              <p className="home-hint text-[13px] font-semibold text-[var(--accent)]">
                {horizontal.isLandscape
                  ? "📱↔️ O jogo já está deitado — segure o telefone deitado para jogar."
                  : "📱↔️ Toque em 🔄 Horizontal para o jogo ficar deitado na tela."}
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
                <button type="button" onClick={() => { if (joinCode.trim()) setTvCode(joinCode.trim().toUpperCase()); else setHomeError("Escreva o código da mesa."); }}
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
              <button type="button" onClick={enter}
                className="rounded-xl border border-[var(--accent)] bg-[#241a08] px-5 py-2.5 font-display text-base font-black text-[var(--accent)]">
                {layout.texts.enter || DEFAULT_LAYOUT.texts.enter}
              </button>
            </div>

            {session && atHome && (
              <div className="mt-3 flex gap-2">
                <button type="button" onClick={() => { horizontal.tryAutoLandscape(true); setAtHome(false); }}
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
        {horizontal.notice && (
          <p role="status" className="fixed inset-x-3 bottom-safe-offset-4 z-40 mx-auto flex max-w-md items-center gap-2 rounded-xl border border-[var(--accent)] bg-[#241a08] px-3 py-2.5 text-[15px] font-semibold leading-snug shadow-lg">
            <span className="flex-1">{horizontal.notice}</span>
            <button type="button" aria-label="Fechar aviso" onClick={() => horizontal.setNotice("")}
              className="h-9 w-9 shrink-0 rounded-full border border-[var(--border)] text-lg">×</button>
          </p>
        )}
        {howOpen && (
          <div className="fixed inset-0 z-40 flex items-end bg-black/70" role="dialog" aria-label="Como jogar" onClick={() => setHowOpen(false)}>
            <div className="max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl border-t-2 border-[var(--accent)] bg-[var(--surface)] p-4 pb-safe-offset-4 text-[var(--text)]"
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
            onOpenTv={joinCode.trim() ? () => { setTransmitOpen(false); setTvCode(joinCode.trim().toUpperCase()); } : null}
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
      horizontal={horizontal}
      leave={leave} onBack={() => setHomeExitConfirm(true)}
      initialInviteOpen={false}
      onInviteClosed={() => {}} />
    {homeExitConfirm && (
      <ExitConfirm code={session.code} onCancel={() => setHomeExitConfirm(false)} onConfirm={leave} />
    )}
    </>
  );
}


// ------------------------------------------------------------------ áudios das cenas
// Áudios gravados aprovados pelo Yuri (2026-12-26): as versões com
// emoção entram um pouco mais rápidas (SCENE_CLIP_RATE) e as antigas
// saíram — não existe mais narração por voz do aparelho/TTS. Cada
// cena nova da história no bate-papo dispara o áudio daquela cena,
// em fila, sem sobrepor e sem repetir o que já tinha acontecido
// antes de abrir a mesa.
function clipForStoryScene(scene: S): SceneClipKey | null {
  if (!scene || scene.kind !== "historia") return null;
  if (scene.mode === "final") return "prisao";
  if (scene.mode === "votacao" && /Votação final/i.test(scene.title)) return "votacaoFinal";
  if (scene.mode === "interrogacao" && /Acabou a brincadeira/i.test(scene.title)) return "interrogacaoEmocao";
  if (scene.mode === "evento") return "eventoEmocao";
  if (scene.confronto || scene.mode === "rebate") return "confrontoEmocao";
  if (scene.mode === "pista" && /encontrou|descobriu|desbloqueou/i.test(`${scene.title} ${scene.outcome}`)) return "pistaEncontrada";
  if (/^Rodada \d+/i.test(scene.title)) return "inicioRodada";
  return null;
}
function useSceneAudio(st: S) {
  const [on, setOn] = useState(() => {
    try {
      const saved = localStorage.getItem("mansao-audios-cenas");
      if (saved !== null) return saved === "1";
      return localStorage.getItem("mansao-narracao") === "1";
    } catch { return false; }
  });
  const seenStorySeq = useRef<number | null>(null);
  const seenPauseKey = useRef<string>("");
  const seenFinalKey = useRef<string>("");
  const play = (key: SceneClipKey) => {
    void playSceneClip(key, {
      onStart: () => duckMusicForSpeech(true),
      onEnd: () => duckMusicForSpeech(false),
    });
  };
  useEffect(() => {
    const scenes: S[] = (st?.chat ?? []).filter((m: S) => m.kind === "historia");
    const maxSeq = scenes.length ? scenes[scenes.length - 1].seq : 0;
    const pause = st?.intervention;
    const pauseKey = pause ? `${st.round}-${pause.reason}-${pause.resumeStep}-${(pause.waitingIds ?? []).join(",")}` : "";
    const finalKey = st?.phase === "fim" && st?.winner ? `${st.round}-${st.winner}-${st.arrestedId ?? ""}` : "";
    if (seenStorySeq.current === null) {
      seenStorySeq.current = maxSeq;
      seenPauseKey.current = pauseKey;
      seenFinalKey.current = finalKey;
      return;
    }
    const fresh = scenes.filter((m: S) => m.seq > (seenStorySeq.current ?? 0));
    seenStorySeq.current = maxSeq;
    const pauseIsNew = !!pauseKey && pauseKey !== seenPauseKey.current;
    seenPauseKey.current = pauseKey;
    const finalIsNew = !!finalKey && finalKey !== seenFinalKey.current;
    seenFinalKey.current = finalKey;
    if (!on) return;
    for (const scene of fresh) {
      const clip = clipForStoryScene(scene);
      if (clip) play(clip);
      if (scene.mode === "final" && st?.winner) {
        play(st.winner === "detetive" ? "vitoriaDetetive" : "vitoriaAssassino");
      }
    }
    if (pauseIsNew) play("intervencao");
    if (finalIsNew && !fresh.some((m: S) => m.mode === "final")) {
      play("prisao");
      play(st.winner === "detetive" ? "vitoriaDetetive" : "vitoriaAssassino");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st?.chat, st?.intervention, st?.phase, st?.winner, on]);
  const toggle = () => {
    const next = !on;
    setOn(next);
    try {
      localStorage.setItem("mansao-audios-cenas", next ? "1" : "0");
      localStorage.removeItem("mansao-narracao");
      localStorage.removeItem("mansao-voz-narrador");
    } catch { /* ignore */ }
    if (!next) {
      stopSceneClips();
      resetSpeechDuck();
    } else {
      // Ao ligar, toca só o áudio curto de início — sem repetir cena antiga.
      play("inicioRodada");
    }
  };
  const testClip = () => {
    stopSceneClips();
    play("confrontoEmocao");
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
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 px-3 pt-3 pb-safe-offset-3 sm:items-center" role="dialog" aria-modal="true" aria-label="Áudios das cenas">
          <div className="max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-2xl border-2 border-[var(--accent)] bg-[var(--surface)] p-4 text-[var(--text)]">
            <h2 className="font-display text-xl font-black">🎙️ Áudios das cenas</h2>
            <p className="mt-1 text-[15px] italic text-[var(--dim)]">
              São os áudios novos com emoção, tocando um pouco mais rápidos
              ({String(SCENE_CLIP_RATE).replace(".", ",")}×). As narrações antigas saíram do jogo.
            </p>
            <p className="mt-3 rounded-xl bg-[var(--surface2)] px-3 py-2 text-[16px]" role="status">
              Áudios das cenas: <strong>{on ? "ligados" : "desligados"}</strong>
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
    <div aria-label={`Dado: ${value}`} className={rolling ? "dice-rolling" : ""}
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
function DiceOverlay({ dice, onClose, onExit }: { dice: S; onClose: () => void; onExit?: () => void; player?: S }) {
  // Cena dos dados em 2 partes (Yuri): a tela escurece, animação
  // dos dados sendo jogados, os dois lado a lado com nome e
  // número; depois o perdedor some com animação e fica só quem
  // ganhou, dado grande, com a frase do resultado. Nas pistas, a
  // mesma cena mostra a pista desbloqueada (só para quem achou).
  const [stage, setStage] = useState<"jogando" | "dois" | "vencedor">("jogando");
  const [faces, setFaces] = useState<number[]>(() => dice.rolls.map(() => 1 + Math.floor(Math.random() * 6)));
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    setStage("jogando");
    const spin = setInterval(() =>
      setFaces(dice.rolls.map(() => 1 + Math.floor(Math.random() * 6))), 95);
    // Ordem certa (Yuri): primeiro o dado é jogado e mostrado,
    // depois a peça se move casa a casa visível — nada de dado
    // e movimento ao mesmo tempo escondendo o caminho. Dado de
    // movimento é curto: mostra, fecha e o peão anda na tela.
    const spinMs = dice.kind === "movimento" ? 900 : 1100;
    const winnerMs = dice.kind === "movimento" ? 1750 : dice.kind === "confronto" ? 2200 : 2550;
    const closeMs = dice.kind === "pista" ? 9000
      : dice.kind === "movimento" ? 3500
      : dice.kind === "interrogacao" ? 5600
      : dice.kind === "confronto" ? 4400 : 6200;
    const t1 = setTimeout(() => { clearInterval(spin); setStage("dois"); }, spinMs);
    const t2 = setTimeout(() => setStage("vencedor"), winnerMs);
    const t3 = setTimeout(() => closeRef.current(), closeMs);
    return () => { clearInterval(spin); clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dice.seq]);
  const maxValue = Math.max(...dice.rolls.map((r: S) => r.value));
  const isWinner = (r: S) => dice.rolls.length === 1
    || (dice.winnerName ? String(r.name).startsWith(dice.winnerName) : r.value === maxValue);
  const proof = dice.proof;
  return (
    <div className="dice-scene fixed inset-0 z-40 flex flex-col px-5 pt-safe-offset-3" role="dialog" aria-label={`Dados: ${dice.label}. ${dice.text}`}>
      <p className="shrink-0 text-center font-display text-base font-black tracking-[.3em] text-[var(--accent)]">
        🎲 <AnimatedTitle text={String(dice.label).toUpperCase()} />
      </p>
      <div className="relative min-h-0 flex-1 overflow-y-auto">
        <div className="flex min-h-full flex-col items-center justify-center gap-4 py-3">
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
                    size={big ? 132 : dice.rolls.length > 3 ? 62 : 92} />
                  <span className={`max-w-32 text-center leading-tight text-[#efe3c8] ${big ? "font-display text-2xl font-black" : "text-lg"}`}>
                    {r.name}{stage === "jogando" ? "…" : `: ${r.value}`}
                  </span>
                  {big && dice.rolls.length > 1 && (
                    <span className="font-display text-sm font-black tracking-[.25em] text-[var(--accent)]">🏆 MAIOR DADO</span>
                  )}
                </span>
              );
            })}
          </span>
          {stage !== "jogando" && (
            <span data-lb="dado:texto" className="dice-result max-w-md text-center text-xl italic leading-snug text-[#efe3c8]">{dice.text}</span>
          )}
          {stage === "vencedor" && dice.kind === "interrogacao" && (
            <div className={`interrogation-dice-verdict ${dice.hit ? "verdict-hit" : "verdict-safe"}`} role="status"
              aria-label={dice.hit ? `${dice.targetName} foi atingido, conversa negativa` : `${dice.targetName} não foi atingido, conversa positiva`}>
              <strong>{dice.hit ? "💥 ATINGIDO — CONVERSA NEGATIVA" : "🛡️ NÃO ATINGIDO — CONVERSA POSITIVA"}</strong>
              <span>{dice.hit
                ? `A carta ${dice.cardNames?.join(" + ") || "verde"} vai valer para ${dice.targetName}.`
                : `${dice.targetName} escapou da carta ${dice.cardNames?.join(" + ") || "verde"}.`}
                {" "}Agora o Detetive conta a história por trás da carta…</span>
            </div>
          )}
          {stage === "vencedor" && proof && (
            proof.unlocked ? (
              <div className="proof-unlocked card-flip-in w-full max-w-sm p-4 text-center shadow-xl" role="status">
                <p className="font-display text-[12px] font-black tracking-[.25em] text-[#7be495]">🔎 PISTA DESBLOQUEADA</p>
                {proof.name ? (
                  <>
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
              <p className="max-w-md text-center text-[17px] italic leading-snug text-[#f0b8b0]" role="status">
                🔎 A pista continua escondida em {proof.room}
                {proof.req ? <> — precisava {proof.req}</> : null}. Tente de novo numa próxima vez.
              </p>
            )
          )}
        </div>
      </div>
      {/* OK pequeno só depois do resultado; sair discreto. */}
      <div data-lb="dado:acoes" className="card-scene-actions shrink-0 pb-safe-offset-4">
        {stage === "vencedor" && (
          <>
            <button type="button" aria-label="Fechar dados" onClick={onClose}
              className="card-scene-ok">
              OK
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
function Board({ st, onMove, tv, holdPawnAnim }: { st: S; onMove: (tile: number) => void; tv?: boolean; holdPawnAnim?: boolean }) {
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [showMoves, setShowMoves] = useState(false);
  const [selected, setSelected] = useState<S>(null);
  const [animTile, setAnimTile] = useState<number | null>(null);
  const [otherAnim, setOtherAnim] = useState<Record<string, number>>({});
  const [follow, setFollow] = useState(() => {
    // Padrão igual ao desenho: campo inteiro visível. A câmera só
    // aproxima no Focar, no Seguindo ligado ou na vez de outro.
    try { return localStorage.getItem("mansao-seguir-personagem") === "1"; } catch { return false; }
  });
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
    if (!(st.phase === "turnos" && st.turnStep === "destino")) pendingMove.current = null;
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
  const zoomTo = (sc: number, px = 50, py = 50) => {
    const ns = Math.max(containScale, Math.min(3.2, sc));
    setScale(ns);
    if (ns <= containScale + 0.001) { setPan({ x: 0, y: 0 }); return; }
    setPan(clampPan((0.5 - px / 100) * planeW * ns, (0.5 - py / 100) * planeH * ns, ns));
  };
  // +/− e pinça mantêm o ponto que já está no centro da tela.
  const zoomStep = (factor: number) => {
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
  const focusRoomNow = focusPlayer
    ? (st.me && focusPlayer.id === st.me.id && animTile !== null
      ? (tiles[animTile]?.room ?? focusPlayer.room) : focusPlayer.room)
    : null;
  const zoomToRoom = () => {
    if (!focusPlayer || focusRoomNow === null) return;
    const def = roomDefsOrDefault(st.roomDefs)[focusRoomNow];
    if (!def) return;
    const roomW = (planeW * (def.w + 1.4)) / 24;
    const roomH = (planeH * (def.h + 1.4)) / 15;
    const sc = Math.min(frameSize.w / roomW, frameSize.h / roomH);
    zoomTo(sc, ((def.x + def.w / 2) / 24) * 100, ((def.y + def.h / 2) / 15) * 100);
    setFocusedRoom(focusRoomNow);
  };
  const focusOnCharacter = () => {
    if (focusedRoom !== null && focusedRoom === focusRoomNow) {
      setFocusedRoom(null);
      zoomTo(containScale);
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
    if (otherTurn && actor) {
      if (!wasOtherRef.current) {
        savedCamRef.current = { scale: scaleRef.current, pan: panRef.current };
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
    if (myTurnDestino && !follow) { setScale(containScale); setPan({ x: 0, y: 0 }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myTurnDestino, follow, containScale]);
  const boardInitRef = useRef(false);
  useEffect(() => {
    if (boardInitRef.current) return;
    if (frameSize.w === 360 && frameSize.h === 509) return;
    boardInitRef.current = true;
    setScale(containScale);
    setPan({ x: 0, y: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frameSize]);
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
    if (!selected) return;
    const path: number[] = selected.path ?? [selected.tile];
    const dest = selected.tile;
    setSelected(null); setShowMoves(false);
    pendingMove.current = { tile: dest, sent: false };
    let i = 0;
    setAnimTile(path[0] ?? dest);
    const step = () => {
      i += 1;
      if (i < path.length) { setAnimTile(path[i] ?? dest); moveTimers.current.push(setTimeout(step, 330)); }
      else flushMove();
    };
    if (path.length > 1) moveTimers.current.push(setTimeout(step, 330));
    else flushMove();
    // Vigia: no máximo o tempo da animação + 1,5s, e envia.
    moveTimers.current.push(setTimeout(() => flushMove(), path.length * 330 + 1500));
    // Se depois disso ainda é minha vez de escolher casa (a mesa
    // não confirmou), as casas voltam a acender sozinhas.
    moveTimers.current.push(setTimeout(() => {
      if (pendingMove.current?.tile === dest && pendingMove.current && !pendingMove.current.sent) setShowMoves(true);
      else if (pendingMove.current?.tile === dest && myTileNow !== dest) {
        // A mesa não confirmou: libera para escolher de novo.
        pendingMove.current = null;
        setAnimTile(null);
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
      // Meu peão já anda uma vez só na confirmação (animTile).
      // Sem isto, quando a mesa confirmava a casa nova, este
      // efeito animava o caminho DE NOVO (Yuri: anda, volta ao
      // lugar e anda de novo).
      if (mine) { shown[p.id] = p.tile; continue; }
      const from = shown[p.id] ?? p.tile;
      if (from === p.tile) { delete otherAnimTarget.current[p.id]; continue; }
      // Já andando para esta casa: não reinicia o caminho.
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
      // onde ele foi.
      otherAnimTimers.current[p.id] = path.slice(1).map((tileId, i) =>
        setTimeout(() => {
          shownTilesRef.current[p.id] = tileId;
          setOtherAnim((prev) => ({ ...prev, [p.id]: tileId }));
        }, 420 * (i + 1)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playersTileKey, holdPawnAnim, tilesKey]);
  useEffect(() => () => {
    Object.values(otherAnimTimers.current).flat().forEach(clearTimeout);
  }, []);
  const pawnTile = (p: S) => (st.me && p.id === st.me.id && animTile !== null
    ? animTile
    : (otherAnim[p.id] ?? p.tile));
  // The pawn whose brown house blinks: mine on the phone, the current
  // player's on the TV (same public markings on both).
  const markerPlayer = st.me
    ? st.players.find((x: S) => x.id === st.me.id)
    : st.players.find((x: S) => x.id === st.actorId);
  const markerTile = markerPlayer ? tiles[pawnTile(markerPlayer)] : null;

  return (
    <section aria-label="Mapa da mansão — casas marrons" className="board-section relative flex min-h-0 flex-col">
      <div ref={wrapRef} className={`board-frame relative mx-auto aspect-[209/100] ${tv ? "w-[min(100%,calc(94vh*209/100))]" : "w-[min(100%,calc(72vh*209/100))]"} touch-none select-none overflow-hidden border-2 bg-[#23401c] shadow-[inset_0_0_60px_rgba(0,0,0,.5)]`}
        onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y, moved: false }; }}
        onPointerMove={(e) => {
          if (pinch.current) return;
          const d = drag.current;
          if (!d) return;
          const sx = e.clientX - d.x, sy = e.clientY - d.y;
          // Jogo deitado na tela (telefone em pé): o dedo anda nos
          // eixos da tela, o mapa anda nos eixos dele, girados 90°.
          // Sem converter, arrastar para um lado moveria para outro.
          const rotated = !!wrapRef.current?.closest(".forced-landscape-shell");
          const dx = rotated ? sy : sx, dy = rotated ? -sx : sy;
          if (Math.abs(sx) + Math.abs(sy) > 6) d.moved = true;
          if (d.moved && scale > containScale + 0.001) setPan(clampPan(d.panX + dx, d.panY + dy, scale));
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
            // Placa do cômodo no topo da peça (nome legível sem
            // cobrir os móveis); cômodo removido não tem placa.
            const def = roomDefsOrDefault(st.roomDefs)[room];
            if (!def || def.removed) return null;
            const c = { x: ((def.x + def.w / 2) / 24) * 100, y: ((def.y + 0.36) / 15) * 100 };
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
                    style={{ fontSize: labelPx(0.5, 8, 12), borderWidth: thin(2) }}>
                    {roomName}
                  </button>
                ) : (
                  <span className="room-label pointer-events-none block whitespace-nowrap rounded-md border border-[#c9a227]/70 bg-[#120b05]/85 px-1.5 py-0.5 font-display font-black uppercase leading-tight tracking-widest text-[#f3e5c3] shadow-[0_2px_8px_rgba(0,0,0,.8)]" style={{ fontSize: labelPx(0.5, 8, 12) }}>
                    {st.crimeRoom === room ? "🩸 " : ""}{roomName}
                  </span>
                )}
                {proofs.map((pr: S) => (
                  <span key={pr.id} className="minimap-dot-pulse mt-0.5 block rounded border border-[#c9a227] bg-[#241a08]/90 px-1 font-bold leading-tight text-[#ffd94d]" style={{ fontSize: labelPx(0.5, 8.5, 12), borderWidth: thin(1.5) }}>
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
                className={`layout-house absolute z-40 flex min-h-0 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-[14%] border-solid bg-transparent font-display font-black ${isSel ? "layout-house-sel" : entersRoom ? "layout-house-room" : ""}`}
                style={{ left: `${t.x}%`, top: `${t.y}%`, width: `${CELL_W}%`, aspectRatio: "1.305", fontSize: labelPx(0.58, 10, 17), borderWidth: `calc(${thin(isSel ? 3.4 : 2.2)}px * var(--house-width, 2.2) / 2.2)`, textShadow: "0 1px 3px rgba(0,0,0,.95), 0 0 6px rgba(0,0,0,.8)" }}>
                {r?.dist === 0 ? "•" : r?.dist}
              </button>
            );
          })}
          {/* Caminho numerado 1,2,3,4,5 (Yuri: casas = dado):
              tocou num destino a exatamente N casas, cada passo
              do caminho ganha seu número até chegar lá. */}
          {selected?.path?.slice(1).map((tileId: number, i: number) => {
            const t = tiles[tileId];
            if (!t) return null;
            const last = i === selected.path.length - 2;
            return (
              <span key={`passo-${i}-${tileId}`} aria-hidden
                className={`path-step-badge ${last ? "path-step-last" : ""}`}
                style={{ left: `${t.x}%`, top: `${t.y}%`, width: `${CELL_W * 0.72}%`, fontSize: labelPx(0.62, 11, 19) }}>
                {i + 1}
              </span>
            );
          })}
          {/* pawns */}
          {st.players.map((p: S, idx: number) => {
            const t = tiles[pawnTile(p)];
            if (!t) return null;
            const sameTile = st.players.filter((x: S) => pawnTile(x) === pawnTile(p));
            const pos = sameTile.findIndex((x: S) => x.id === p.id);
            const cols = Math.ceil(Math.sqrt(sameTile.length));
            const rows = Math.ceil(sameTile.length / cols);
            const offX = sameTile.length > 1 ? ((pos % cols) - (cols - 1) / 2) * 1.55 : 0;
            const offY = sameTile.length > 1 ? (Math.floor(pos / cols) - (rows - 1) / 2) * 1.1 : 0;
            const mine = !!st.me && p.id === st.me.id;
            // Peão dentro da casa: a base fica no centro do quadrado
            // marrom e a figura ocupa 2/3 da casa (menos quando divide).
            const figW = `calc(${sameTile.length > 4 ? 46 : sameTile.length > 1 ? 54 : 66}% * var(--layout-pawn-scale, 1))`;
            return (
              <button key={p.id} type="button"
                aria-label={mine && myTurnDestino ? `Seu peão em ${st.rooms[p.room]} — toque para ver todas as direções do dado ${st.moveRoll}` : `Peão de ${p.name}${p.personality ? `, ${p.personality},` : ""} em ${st.rooms[p.room]}`}
                onClick={() => { if (mine && myTurnDestino && !drag.current?.moved) { setShowMoves(!showMoves); setSelected(null); } }}
                className="absolute z-30 flex min-h-0 -translate-x-1/2 -translate-y-1/2 items-end justify-center bg-transparent pb-[7%]"
                style={{ left: `${t.x + offX}%`, top: `${t.y + offY}%`, width: `${CELL_W}%`, aspectRatio: "1.305", zIndex: 30 + idx }}>
                <span aria-hidden className="absolute -inset-[75%]" />
                <span className={`relative block transition-transform duration-300 ${mine && myTurnDestino && !showMoves ? "scale-110" : ""}`} style={{ width: figW }}>
                  <PawnFigure color={p.color} letter={p.name.slice(0, 1).toUpperCase()} className="relative block w-full" />
                  {p.jailed && <span aria-hidden className="absolute -right-2 -top-1 text-[10px]">⛓</span>}
                  {mine && <span aria-hidden className="absolute left-1/2 -translate-x-1/2 text-[#ffd94d] drop-shadow-[0_1px_1px_rgba(0,0,0,.9)]" style={{ top: -cellPx * 0.34, fontSize: labelPx(0.5, 9, 15) }}>▼</span>}
                </span>
              </button>
            );
          })}
        </div>
        {camOnOther && actor && (
          <div role="status" className="cam-banner pointer-events-none absolute left-2 top-2 z-40 rounded-full border border-[#c9a227] bg-[#120b05]/90 px-3 py-1.5 font-display text-[13px] font-black tracking-wide text-[#ffd94d] shadow-lg">
            🎥 Vez de {actor.name} — câmera acompanhando
          </div>
        )}
        <div className="board-zoom-btns absolute right-2 top-2 z-40 flex flex-col gap-1.5">
          <button type="button" aria-label="Aproximar o mapa" onClick={() => zoomStep(1.4)}
            className="h-10 w-10 rounded-full border border-[#c9a227] bg-black/70 font-display text-xl font-bold text-[#efe3c8]">+</button>
          <button type="button" aria-label="Afastar o mapa" onClick={() => zoomStep(1 / 1.4)}
            className="h-10 w-10 rounded-full border border-[#c9a227] bg-black/70 font-display text-xl font-bold text-[#efe3c8]">−</button>
          <button type="button" aria-label="Ver a mansão toda" onClick={() => { setFocusedRoom(null); zoomTo(containScale); }}
            className="h-10 w-10 rounded-full border border-[#c9a227] bg-black/70 text-base text-[#efe3c8]">⌂</button>
        </div>
        {/* minimap: whole mansion, pawns + reachable area, click to jump */}
        <div aria-label="Mini mapa da mansão" className="board-minimap absolute bottom-2 left-2 z-40 w-[26%] overflow-hidden rounded-lg border-2 border-[#c9a227] bg-black/60 shadow-lg">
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
              const t = tiles[pawnTile(p)];
              const isMarker = !!markerPlayer && p.id === markerPlayer.id;
              return t ? (
                <span key={p.id} aria-hidden className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-[2px] border ${isMarker ? "minimap-blink z-10 h-[11px] w-[11px] border-2 border-[#ffd94d]" : "h-[7px] w-[7px] border-white/80"}`} style={{ left: `${t.x}%`, top: `${t.y}%`, background: p.color }} />
              ) : null;
            })}
            <button type="button" aria-label="Mini mapa: tocar para aproximar nesse ponto do mapa"
              className="absolute inset-0 h-full w-full"
              onClick={(e) => {
                const rect = (e.currentTarget as HTMLButtonElement).getBoundingClientRect();
                // Com o jogo girado na tela, o retângulo visível tem
                // os eixos trocados: converter o toque para os eixos
                // do mapa, senão o zoom pula para o canto errado.
                const rotated = !!wrapRef.current?.closest(".forced-landscape-shell");
                const px = rotated
                  ? ((e.clientY - rect.top) / rect.height) * 100
                  : ((e.clientX - rect.left) / rect.width) * 100;
                const py = rotated
                  ? ((rect.right - e.clientX) / rect.width) * 100
                  : ((e.clientY - rect.top) / rect.height) * 100;
                setFocusedRoom(null);
                zoomTo(Math.max(1.4, focusScale), px, py);
              }} />
          </div>
        </div>
      </div>
      <div className="board-controls mt-2 flex gap-2">
        <button type="button" onClick={focusOnCharacter} disabled={!focusPlayer}
          aria-pressed={focusedRoom !== null && focusedRoom === focusRoomNow}
          aria-label={focusedRoom !== null && focusedRoom === focusRoomNow
            ? "Voltar: mostrar o mapa todo"
            : `Focar: zoom no cômodo onde ${st.me ? "você está" : "quem joga está"}${focusRoomNow !== null ? ` (${st.rooms[focusRoomNow]})` : ""}`}
          className="flex-1 rounded-xl bg-[var(--accent)] px-3 py-2.5 font-display text-[15px] font-black text-[var(--on-accent)] disabled:opacity-40">
          {focusedRoom !== null && focusedRoom === focusRoomNow
            ? "⌂ Mapa todo"
            : `🎯 Focar${focusRoomNow !== null ? `: ${st.rooms[focusRoomNow]}` : ""}`}
        </button>
        {st.me && (
          <button type="button" onClick={toggleFollow} aria-pressed={follow}
            aria-label={follow ? "Desligar seguir meu personagem na minha vez" : "Ligar seguir meu personagem na minha vez"}
            className={`rounded-xl px-3 py-2.5 font-display text-[15px] font-bold ${follow ? "bg-[var(--emerald)] text-white" : "border border-[var(--border)] bg-[var(--surface)]"}`}>
            {follow ? "👁️ Seguindo" : "👁️ Seguir"}
          </button>
        )}
      </div>
      {myTurnDestino && !selected && (
        <p className="mt-1.5 rounded-xl bg-[#241a08] px-3 py-2 text-center text-[15px] font-semibold leading-snug text-[#ffd94d]" role="status">
          🎲 Tirou {st.moveRoll} = anda exatamente {st.moveRoll} casa(s), nem menos: destinos acesos em todas as direções a {st.moveRoll} casas — toque num e o caminho aparece numerado {Array.from({ length: st.moveRoll ?? 0 }, (_, i) => i + 1).join("-")}. Depois toque em <strong>Andar</strong>.
        </p>
      )}
      {selected && (
        <div className="mt-2 flex items-center gap-2 rounded-2xl border border-[#c9a227] bg-[#241a08] px-3 py-2.5">
          <p className="flex-1 text-[16px] leading-snug">
            {tiles[selected.tile]?.room !== myRoom
              ? <>Entrar em <strong>{st.rooms[tiles[selected.tile]?.room]}</strong> — exatamente {selected.dist} casa(s): caminho {Array.from({ length: selected.dist }, (_, i) => i + 1).join(" → ")}.</>
              : <>Andar dentro de <strong>{st.rooms[tiles[selected.tile]?.room]}</strong> — exatamente {selected.dist} casa(s): caminho {Array.from({ length: selected.dist }, (_, i) => i + 1).join(" → ")}.</>}
          </p>
          <button type="button" onClick={confirmMove}
            className="rounded-xl bg-[var(--accent)] px-4 py-2.5 font-display font-black text-[var(--on-accent)]">
            {tiles[selected.tile]?.room !== myRoom ? "Entrar e andar" : "Andar"}
          </button>
          <button type="button" onClick={() => setSelected(null)}
            className="rounded-xl border-2 border-[var(--accent)] bg-[#241a08] px-3 py-2.5 font-display font-black text-[var(--accent)]">
            ← Voltar
          </button>
        </div>
      )}
      {!myTurnDestino && (
        <p className="board-legend mt-1 text-center text-sm italic text-[var(--dim)]">
          Contorno piscando = onde {st.me ? "você está" : "está quem joga"} · 🔎 = pista para investigar ·
          depois do dado, as casas alcançáveis ganham só contorno: dourado anda dentro do cômodo, verde fica dentro de outro cômodo.
          Pinça ou +/− para zoom, arraste para mover.
        </p>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ game
function SafeAreaTopScrim({ backgroundColor }: S) {
  return <div aria-hidden style={{ background: backgroundColor, height: "env(safe-area-inset-top, 0px)" }} />;
}
function Game({ st, code, doAct, busy, notice, leave, onBack, initialInviteOpen, onInviteClosed, horizontal, layout, savedLayout, onEditLayout }: S) {
  const [drawer, setDrawer] = useState<null | "menu" | "mesa" | "biografia" | "regras">(null);
  const [rotateHintOff, setRotateHintOff] = useState(false);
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

  const me = st.me;
  const sceneAudio = useSceneAudio(st);
  const music = useMusic(st);
  const myTurn = st.actorId === me.id;
  const actor = st.players.find((p: S) => p.id === st.actorId);
  const detectiveP = st.players.find((p: S) => p.id === st.detectiveId);
  const overlay = nextOverlay(st, seenEventSeq, seenDiceSeq, seenSceneSeq);
  const eventOpen = overlay === "event";
  const diceOpen = overlay === "dice";
  // Título grande animado (rodada, acabou a brincadeira, votação,
  // prisão, carta): na ordem em que aconteceu, some sozinho.
  const sceneOpen = overlay === "scene";
  // Áudio da cena: quem toca é o useSceneAudio, a partir da cena da história.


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
      if (st.turnStep === "destino") return `👉 Tirou ${st.moveRoll}. Toque numa casa com contorno — verde fica em outro cômodo.`;
      if (st.turnStep === "investigar") return "👉 Prova escondida aqui! Investigue.";
      return "👉 Use 1 carta da mão ou encerre a vez.";
    }
    if (st.phase === "discussao") return myTurn ? "👉 Use 1 carta de Resposta ou passe." : `Discussão — vez de ${actor?.name}.`;
    if (st.phase === "interrogacao") {
      if (!st.interrogation) return me.id === st.detectiveId ? "Interrogação um por um: escolha quem senta agora — para cada jogador, uma carta nova do topo do baralho embaralhado." : `${detectiveP?.name}, o Detetive, interroga um por um e vai chamar o próximo.`;
      if (st.interrogation.step === "dado")
        return myTurn ? "🎲 Carta anunciada! Jogue seu dado contra o Detetive: negativa se ele empatar ou tirar maior, positiva se você tirar maior." : `🎲 ${actor?.name} joga os dados contra o Detetive.`;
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

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      {/* Telefone deitado = jeito de jogar (Yuri): mapa grande de um
          lado, o essencial do outro, uma tela só. Em pé, coluna
          limpa com aviso para virar — sem travar quem não virar. */}
      <main className={`game-main mx-auto max-w-2xl px-3 pb-safe-offset-10 ${st.phase === "lobby" ? "game-main-lobby" : ""}`}>
        {st.phase === "lobby" && (
        <header className="game-header flex flex-wrap items-center gap-2 py-2.5">
          <span className="rounded-lg border border-[var(--accent)] px-2.5 py-1 font-display text-sm font-bold tracking-[.2em] text-[var(--accent)] hide-narrow" aria-label={`Código da sala ${code}`}>{code}</span>
          {st.phase !== "lobby" && st.phase !== "fim" && (
            <span className="round-chip rounded-lg bg-[var(--surface)] px-2 py-1 text-[13px]">
              Rodada {st.round}/{st.totalRounds}{st.extraRound ? " (extra)" : ""} · 🔎 {st.proofsFound}/{st.proofsTotal}
            </span>
          )}
          <span className="flex-1" />
          <HorizontalButton horizontal={horizontal}
            className="horizontal-btn rounded-lg bg-[var(--accent)] px-3 py-1.5 font-display text-sm font-black text-[var(--on-accent)] disabled:opacity-50" />
          <button type="button" onClick={onEditLayout} aria-label="Modo Desenvolvedor Visual"
            className="rounded-lg border-2 border-[var(--accent)] bg-[var(--surface)] px-3 py-1.5 font-display text-sm font-black text-[var(--accent)]">🛠️<span className="hide-narrow"> Modo Desenvolvedor Visual</span></button>
          {st.phase !== "lobby" && (
            <button type="button" onClick={() => setDrawer("mesa")} aria-label="Abrir o bate-papo da história e o menu da mesa"
              className="rounded-full bg-[var(--accent)] px-4 py-1.5 font-display text-sm font-black text-[var(--on-accent)]">📖<span className="hide-narrow keep-label"> História/Menu</span></button>
          )}
          {st.phase !== "lobby" && (
            <button type="button" onClick={() => setDrawer("menu")} aria-label="Abrir o menu da mesa"
              className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 font-display text-sm font-black">☰<span className="hide-narrow"> Menu</span></button>
          )}
          <button type="button" onClick={onBack} data-no-auto-horizontal="1"
            className="rounded-lg border-2 border-[var(--accent)] bg-[#241a08] px-3 py-1.5 font-display text-sm font-black text-[var(--accent)]">← Voltar</button>
          <button type="button" onClick={requestExit} aria-label="Sair da mesa" data-no-auto-horizontal="1"
            className="rounded-lg border-2 border-[var(--blood)] bg-[#2c1714] px-3 py-1.5 font-display text-sm font-black text-[#f0b8b0]">Sair</button>
        </header>
        )}
        {horizontal.notice && (
          <p role="status" className="mb-2 flex items-center gap-2 rounded-xl border border-[var(--accent)] bg-[#241a08] px-3 py-2 text-[15px] font-semibold leading-snug">
            <span className="flex-1">{horizontal.notice}</span>
            <button type="button" aria-label="Fechar aviso" onClick={() => horizontal.setNotice("")}
              className="h-9 w-9 shrink-0 rounded-full border border-[var(--border)] text-lg">×</button>
          </p>
        )}

        {st.phase === "lobby" ? (
          <Lobby st={st} code={code} doAct={doAct} busy={busy} onTransmit={() => setTransmitOpen(true)} onInvite={() => setInviteOpen(true)} />
        ) : (
          <>
            {!rotateHintOff && (
              <div className="rotate-hint mb-2 flex-col gap-2 rounded-xl border border-[var(--accent)] bg-[#241a08] px-3 py-2.5" role="status">
                <div className="flex items-center gap-2">
                  <p className="flex-1 text-[15px] font-semibold leading-snug">
                    📱↔️ Toque no botão e o jogo fica <strong>deitado na tela</strong> — mapa grande, sem precisar virar o telefone.
                  </p>
                  <button type="button" aria-label="Fechar aviso para virar o telefone" onClick={() => setRotateHintOff(true)}
                    className="h-9 w-9 shrink-0 rounded-full border border-[var(--border)] text-lg">×</button>
                </div>
                <HorizontalButton horizontal={horizontal} full
                  className="w-full rounded-xl bg-[var(--accent)] px-4 py-3 font-display text-base font-black text-[var(--on-accent)] disabled:opacity-50" />
              </div>
            )}
            {/* Layout idêntico ao desenho do Yuri: mapa em cima à
                esquerda, credibilidade/discussão à direita em
                cima, personagem redondo + provas + minhas cartas
                embaixo do mapa, carta inteira com setas à direita
                embaixo. */}
            <div className={`game-grid ${st.phase === "interrogacao" ? "game-grid-interrogating" : tvMode && !(st.phase === "turnos" && st.turnStep === "destino" && myTurn) ? "game-grid-tv" : ""}`}>
              <div data-lb={st.phase === "interrogacao" ? undefined : "partida:board"} className="area-board">
                {st.phase === "interrogacao" && (
                  <InterrogationScene st={st} doAct={doAct} busy={busy} myTurn={myTurn}
                    hideRoom={hideRoom} setHideRoom={setHideRoom}
                    />
                )}
                {(!tvMode || (st.phase === "turnos" && st.turnStep === "destino" && myTurn)) && (
                  <Board st={st} onMove={onMove} holdPawnAnim={!!(eventOpen || diceOpen || sceneOpen)} />
                )}
              </div>
              <div data-lb={st.phase === "interrogacao" ? undefined : "partida:action"} className="area-right">
                <header data-lb={st.phase === "interrogacao" ? undefined : "partida:header"} className="game-topbar" aria-label="Botões da mesa">
                  <HorizontalButton horizontal={horizontal}
                    className="horizontal-btn rounded-lg bg-[var(--accent)] px-3 py-1.5 font-display text-sm font-black text-[var(--on-accent)] disabled:opacity-50" />
                  <button type="button" onClick={onEditLayout} aria-label="Modo Desenvolvedor Visual"
                    className="rounded-lg border-2 border-[var(--accent)] bg-[var(--surface)] px-3 py-1.5 font-display text-sm font-black text-[var(--accent)]">🛠️</button>
                  <button type="button" onClick={() => setDrawer("mesa")} aria-label="Abrir o bate-papo da história e o menu da mesa"
                    className="rounded-full bg-[var(--accent)] px-4 py-1.5 font-display text-sm font-black text-[var(--on-accent)]">📖 História</button>
                  <button type="button" onClick={() => setDrawer("menu")} aria-label="Abrir o menu da mesa"
                    className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 font-display text-sm font-black">☰</button>
                  <span className="flex-1" />
                  <button type="button" onClick={onBack} data-no-auto-horizontal="1" aria-label="Voltar ao início"
                    className="rounded-lg border-2 border-[var(--accent)] bg-[#241a08] px-3 py-1.5 font-display text-sm font-black text-[var(--accent)]">←</button>
                  <button type="button" onClick={requestExit} aria-label="Sair da mesa" data-no-auto-horizontal="1"
                    className="rounded-lg border-2 border-[var(--blood)] bg-[#2c1714] px-3 py-1.5 font-display text-sm font-black text-[#f0b8b0]">Sair</button>
                </header>
                {notice && <p role="alert" className="mb-2 rounded-lg bg-[#3a1512] px-3 py-2 text-[#f0b8b0]">{notice}</p>}
                <div className={`instruction-box rounded-2xl border-2 px-3.5 py-2.5 ${myTurn || st.phase === "votacao" ? "border-[var(--accent)] bg-[#241a08]" : "border-[var(--border)] bg-[var(--surface)]"}`}>
                  <p className="font-display text-[11px] font-bold tracking-[.2em] text-[var(--accent)]">
                    {st.phase !== "fim" ? `Rodada ${st.round}/${st.totalRounds}${st.extraRound ? " (extra)" : ""} · 🔎 ${st.proofsFound}/${st.proofsTotal} · ` : ""}{PHASE_LABEL[st.phase]?.toUpperCase()}
                  </p>
                  <p className="text-lg font-bold leading-snug" role="status">{instruction}</p>
                </div>
                {me.notices?.length > 0 && (
                  <div className="secret-notice mt-2 rounded-lg border border-[var(--accent)] bg-[#241a08] px-3 py-2 text-[14px]">
                    {me.notices.slice(-2).map((n: string, i: number) => <p key={i}>🤫 Só você sabe: {n}</p>)}
                  </div>
                )}
                {tvMode && (
                  <p className="mt-2 flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[14px]" role="status">
                    <span className="flex-1">📺 Mesa na TV — aqui só sua mão e seu peão.</span>
                    <button type="button" onClick={toggleTvMode} className="shrink-0 font-display text-[13px] font-black text-[var(--accent)] underline">mostrar mapa</button>
                  </p>
                )}
                <ActionPanel st={st} doAct={doAct} busy={busy} myTurn={myTurn && !st.intervention}
                  hideRoom={hideRoom} setHideRoom={setHideRoom}
                  onOpenVoting={() => setVoteSceneOpen(true)}
                  credGiveAll={credGiveAll} setCredGiveAll={setCredGiveAll} />
                {!tvMode && <PlayersStrip st={st} layout={layout} doAct={doAct} busy={busy} />}
                {st.phase === "fim" && <Finale st={st} doAct={doAct} busy={busy} onBack={onBack} onExit={requestExit} onOpenChat={() => setDrawer("mesa")} />}
              </div>
              <div data-lb={st.phase === "interrogacao" ? undefined : "partida:bottom"} className="area-bottom">
                {st.phase === "interrogacao" ? <ProofsOnlyPanel st={st} /> : (
                <BottomStrip st={st} selIdx={Math.min(selCardIdx, Math.max(0, me.hand.length - 1))}
                  identityOpen={identityOpen} setIdentityOpen={setIdentityOpen}
                  showCharacter={!eventOpen && !diceOpen && !sceneOpen}
                  onSelect={(i: number) => { setSelCardIdx(i); setTargetId(""); setTarget2Id(""); }} />)}
              </div>
              <div data-lb={st.phase === "interrogacao" ? undefined : "partida:cardfull"} className="area-cardfull">
                {st.phase !== "interrogacao" && (
                <CardFullPanel st={st} selIdx={selCardIdx}
                  onSelect={(i: number) => { setSelCardIdx(i); setTargetId(""); setTarget2Id(""); }}
                  targetId={targetId} setTargetId={setTargetId}
                  target2Id={target2Id} setTarget2Id={setTarget2Id}
                  doAct={doAct} />)}
              </div>
            </div>
          </>
        )}
      </main>
      {eventOpen && (
        <EventOverlay st={st}  onClose={() => { setSeenEventSeq(st.lastEvent.seq); if (st.lastDice) setSeenDiceSeq(st.lastDice.seq); }}
          canAck={st.phase === "evento" && st.eventDrawn && myTurn} onExit={requestExit}
          onAck={() => { setSeenEventSeq(st.lastEvent.seq); if (st.lastDice) setSeenDiceSeq(st.lastDice.seq); doAct("ackEvent"); }} />
      )}
      {diceOpen && <DiceOverlay dice={st.lastDice} player={st.players.find((x: S) => x.id === me.id)} onClose={() => setSeenDiceSeq(st.lastDice.seq)} onExit={requestExit} />}
      {sceneOpen && <SceneOverlay scene={st.lastScene} onClose={() => setSeenSceneSeq(st.lastScene.seq)} />}
      {votingPhase && voteSceneOpen && !sceneOpen && !eventOpen && !diceOpen && (
        <VotingScene st={st} me={me} doAct={doAct} busy={busy}
          onClose={() => setVoteSceneOpen(false)} />
      )}
      {!sceneOpen && !eventOpen && !diceOpen && st.rebate?.toId === me.id && (
        <RebatePrompt key={st.rebate.seq} st={st} doAct={doAct} busy={busy} />
      )}
      {drawer && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/60" role="dialog" aria-label={drawer === "menu" ? "Menu da mesa" : drawer === "mesa" ? "Bate-papo da história" : drawer === "biografia" ? "Biografia da partida" : "Regras"}
          onClick={() => setDrawer(null)}>
          <div className="drawer-panel mx-auto flex max-h-[92dvh] w-full max-w-2xl flex-col rounded-t-3xl border-t-2 border-[var(--accent)] bg-[var(--surface)] p-4 pb-safe-offset-4"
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
                  {tvMode ? "📺 Mesa na TV ligada — mostrar mapa no telefone" : "📺 Mesa na TV — no telefone só minha mão e meu peão"}
                </button>
                <div className="col-span-2 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5">
                  <span className="font-display text-sm font-bold text-[var(--dim)]">Som:</span>
                  <SceneAudioControls sceneAudio={sceneAudio} music={music} onExit={requestExit} />
                </div>
              </div>
            )}
            {drawer === "mesa" && (
              <>
                <div data-lb="conversa:conversa">
                <ChatTabs st={st} mode="player" busy={busy}
                  onSendPlayer={(msg: S) => doAct("chat", { text: msg.text, replyToSeq: msg.replyToSeq })} />
                <p className="drawer-chat-note mt-1 text-sm italic text-[var(--dim)]">Cada carta jogada vira uma cena aqui, com fala da personalidade e reação do alvo. Responda interpretando seu personagem — continua sendo um RPG. Quem assiste pela TV conversa na aba 👀.</p>
                </div>
              </>
            )}
            {drawer === "biografia" && (
              <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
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
            {drawer === "regras" && <RulesText />}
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
     <div data-lb="sala:acoes" className="lobby-col-main">
      <div data-lb="sala:codigo" className="lobby-banner relative overflow-hidden rounded-2xl border border-[var(--border)]">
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
     <div data-lb="sala:jogadores" className="lobby-col-side">
      <h2 className="lobby-players-title mt-4 font-display text-base font-bold tracking-wider text-[var(--accent)]">
        NA MESA ({count}/8) — mínimo 4
      </h2>
      <ul className="lobby-players mt-2 space-y-2">
        {st.players.map((p: S) => (
          <li key={p.id} className="flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
            <PawnFigure color={p.color} letter={p.name.slice(0, 1).toUpperCase()} className="h-11 shrink-0" />
            <span className="flex-1 text-lg">
              {p.name} {p.bot && <span className="text-sm text-[var(--dim)]">(robô)</span>}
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

function PlayersStrip({ st, layout, doAct, busy }: S) {
  const prevCred = useRef<Record<string, number>>({});
  const [deltas, setDeltas] = useState<Record<string, number>>({});
  useEffect(() => {
    const next: Record<string, number> = {};
    let changed = false;
    for (const p of st.players) {
      if (p.cred === null) continue;
      const prev = prevCred.current[p.id];
      if (prev !== undefined && prev !== p.cred) { next[p.id] = p.cred - prev; changed = true; }
      prevCred.current[p.id] = p.cred;
    }
    if (changed) {
      setDeltas(next);
      const t = setTimeout(() => setDeltas({}), 6000);
      return () => clearTimeout(t);
    }
  }, [st.players]);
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
        {detectiveP && (
          <li className="flex items-center gap-2 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-2 py-1">
            <span className="cred-photo relative shrink-0">
              {interrogating
                ? <CharacterFace player={detectiveP} mood="neutro" size={68} />
                : <PawnFigure color={detectiveP.color} letter={detectiveP.name.slice(0, 1).toUpperCase()} className="h-8 shrink-0" />}
            </span>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="cred-name block truncate text-[14px] font-bold">{detectiveP.name}</span>
              <span className="cred-sub block truncate text-[12px] italic text-[var(--dim)]">🕵️ O Detetive · {st.rooms[detectiveP.room]}</span>
            </span>
            <span aria-hidden className="cred-det-hat text-lg">🎩</span>
          </li>
        )}
        {suspects.map((p: S, i: number) => {
          const isLowest = p.cred === lowest && suspects.length > 1;
          const isHighest = p.cred === highest && !isLowest;
          const delta = deltas[p.id];
          // Na fileira da interrogação, quem ainda vai sentar é
          // tocável para o Detetive escolher (Yuri: um do lado
          // do outro, com scroll, tocável para interrogar).
          const canPick = interrogating && !st.interrogation && st.me?.id === st.detectiveId
            && (st.interrogationQueue ?? []).includes(p.id);
          const alreadyDone = interrogating && (st.interrogatedIds ?? []).includes(p.id);
          const Tag: S = canPick ? "button" : "li";
          return (
            <Tag key={p.id}
              {...(canPick ? {
                type: "button", disabled: busy,
                "aria-label": `Interrogar ${p.name} pela fileira de credibilidade, ${p.personality}, credibilidade ${p.cred}`,
                onClick: () => doAct("interrogate", { targetId: p.id }),
              } : {})}
              className={`relative flex items-center gap-2 rounded-xl border-2 px-2 py-1 transition-all duration-500 ${isLowest ? "border-[#e0524a] bg-[#3a1512]" : isHighest ? "border-[var(--accent)] bg-[#241a08]" : "border-[var(--border)] bg-[var(--surface)]"} ${st.actorId === p.id ? "ring-2 ring-[#ffd94d]" : ""}`}>
              <span className="cred-rank w-5 shrink-0 text-center text-[11px] font-bold text-[var(--dim)]">{i + 1}º</span>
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
                <span className="cred-name block truncate text-[14px] font-bold">{p.name}</span>
                <span className="cred-sub block truncate text-[12px] italic text-[var(--dim)]">
                  {personalityLabel(p)} · {isLowest ? "⚠️ risco de prisão" : st.rooms[p.room]}
                  {p.jailed ? " · ⛓" : ""}{p.silenced ? " · 🤐" : ""}
                </span>
              </span>
              {delta !== undefined && (
                <span className={`rounded-full px-1.5 text-[12px] font-black ${delta > 0 ? "bg-[#2e7d5b] text-white" : "bg-[#9e2b25] text-white"}`}>
                  {delta > 0 ? `+${delta}` : delta}
                </span>
              )}
              <span className={`cred-num shrink-0 font-display text-[26px] font-black leading-none ${isLowest ? "text-[#ff8a80]" : isHighest ? "text-[#ffd94d]" : ""}`}
                aria-label={`credibilidade ${p.cred}`}>
                {p.cred}
              </span>
              {canPick && <span className="cred-pick" aria-hidden>🪑 Toque para interrogar</span>}
              {alreadyDone && <span className="cred-done">✓ já interrogado</span>}
            </Tag>
          );
        })}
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
        alt="Detetive realista de chapéu e sobretudo, sob a luz da luminária de interrogatório, olhando sério e direto para o interrogado"
        className="block aspect-[4/5] w-full scale-[1.28] object-cover object-[50%_16%]" />
      <span aria-hidden className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent" />
      {falseDetective && (
        <span className="absolute inset-x-0 bottom-0 bg-[#9e2b25]/90 px-1 py-0.5 text-center font-display text-[10px] font-black tracking-[.14em] text-white">
          FALSO DETETIVE
        </span>
      )}
    </span>
  );
}

function DetectiveDeckVisual({ left, discard, shuffleKey, big }: S) {
  return (
    <div className="flex items-center gap-3" aria-label={`Baralho do Detetive embaralhado: ${left} carta(s) viradas para baixo`}>
      <div key={shuffleKey} className={`deck-shuffle relative shrink-0 ${big ? "h-24 w-[68px]" : "h-[72px] w-[52px]"}`} aria-hidden>
        {[2, 1, 0].map((i) => (
          <div key={i} className="absolute inset-0 rounded-lg border-2 border-[#c9a227] bg-gradient-to-b from-[#24382a] to-[#0e1712] shadow-[0_6px_16px_rgba(0,0,0,.55)]"
            style={{ transform: `translate(${i * 3}px, ${-i * 3}px) rotate(${(i - 1) * 4}deg)` }}>
            <span className="flex h-full flex-col items-center justify-center gap-0.5 text-center">
              <span className={big ? "text-3xl" : "text-2xl"}>🕵️</span>
              <span className="px-1 font-display text-[8px] font-black tracking-[.18em] text-[#c9a227]">DETETIVE</span>
            </span>
          </div>
        ))}
      </div>
      <p className={`leading-snug ${big ? "text-xl" : "text-[15px]"}`}>
        <strong>Baralho do Detetive embaralhado</strong><br />
        <span className="text-[var(--dim)]">{left} carta(s) no baralho{discard ? ` · ${discard} no descarte` : ""}.<br />
        Para cada jogador, 1 carta nova do topo — sem escolher.</span>
      </p>
    </div>
  );
}

function InterrogationScene({ st, doAct, busy, myTurn, hideRoom, setHideRoom, tv }: S) {
  const me = st.me;
  const det = st.players.find((p: S) => p.id === st.detectiveId);
  const inter = st.interrogation;
  const target = inter ? st.players.find((p: S) => p.id === inter.targetId) : null;
  const queue: S[] = (st.interrogationQueue ?? [])
    .map((id: string) => st.players.find((p: S) => p.id === id)).filter(Boolean);
  const done = inter?.done ?? (st.interrogatedIds?.length ?? 0);
  const total = inter?.total ?? done + queue.length;
  const falseDet = st.detectiveId !== st.originalDetectiveId;
  const [answer, setAnswer] = useState("");
  useEffect(() => { setAnswer(""); }, [inter?.seq]);
  // Agressividade da rodada + frases aparecendo uma por uma (Yuri).
  // O áudio novo de interrogação com emoção toca na abertura da roda.
  const aggression = inter?.aggression ?? (st.round >= st.totalRounds || st.round >= 3 ? 3 : st.round >= 2 ? 2 : 1);
  const phrases: string[] = inter?.phrases ?? (inter ? [inter.question] : []);
  // Ordem do Yuri: carta anunciada → dados contra o Detetive
  // (conversa negativa ou positiva) → história por trás da carta
  // + resposta → segue o resultado → some e próximo.
  const step = inter?.step ?? null;
  const diceResult = inter?.dice ?? null;
  // Áudio de interrogação com emoção: useSceneAudio toca na abertura da roda.
  const sceneRef = useRef<HTMLElement>(null);
  useEffect(() => {
    // Deitado, a cena já está na tela: rolar a página arrastaria o
    // jogo todo para o lado. Só em pé a cena é trazida para a vista.
    if (sceneRef.current?.closest(".landscape-layout")) return;
    sceneRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [inter?.seq]);
  const btn = "rounded-2xl bg-[var(--accent)] px-4 py-4 font-display text-lg font-black text-[var(--on-accent)] disabled:opacity-40";
  const btnGhost = "rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-4 font-display text-lg font-bold disabled:opacity-40";
  const answerWith = (choice: string, extra: S = {}) =>
    doAct("interrogationAnswer", { choice, text: answer.trim() || undefined, ...extra });
  // Fileira de personagens um do lado do outro, com rolagem
  // lateral e setas quando não cabem todos (Yuri).
  const queueRef = useRef<HTMLDivElement>(null);
  const scrollQueue = (dir: number) =>
    queueRef.current?.scrollBy({ left: dir * 480, behavior: "smooth" });

  return (
    <section ref={sceneRef} aria-label="Cena de interrogação" className={`interrogation-scene mt-3 scroll-mt-3 overflow-hidden rounded-3xl border-2 border-[#c9a227] bg-gradient-to-b from-[#1a1409] via-[#101a13] to-[#0b100d] shadow-[0_10px_36px_rgba(0,0,0,.55)] ${!inter && !tv && me?.id === st.detectiveId ? "interrogation-choosing" : ""}`}>
      <div className="flex flex-wrap items-center gap-2 border-b border-[#c9a227]/40 px-3 py-2">
        <h2 className={`font-display font-black tracking-wide text-[#ffd94d] ${tv ? "text-3xl" : "text-lg"}`}>🕵️ SALA DE INTERROGAÇÃO</h2>
        <span className={`rounded-full bg-[#241a08] px-2.5 py-0.5 font-display font-bold text-[#efe3c8] ${tv ? "text-lg" : "text-sm"}`}>
          interrogado {Math.min(done + (inter ? 0 : 1), Math.max(total, 1))} de {total} · um por um
        </span>
        <span className="interrogation-chip interrogation-steps-chip" role="status">
          {inter
            ? step === "dado" ? "1️⃣ Carta anunciada → 2️⃣ 🎲 dados contra o Detetive"
              : `3️⃣ História da carta + resposta → 4️⃣ ${diceResult?.hit ? "💥 negativa: atingido" : "🛡️ positiva: escapou"}`
            : "Carta anunciada → 🎲 dados → história → resultado → próximo"}
        </span>
      </div>

      <div className={`flex gap-3 px-3 pt-3 ${tv ? "items-start" : ""}`}>
        <div data-lb="interrogacao:detetive" className="detective-portrait-wrap shrink-0 text-center">
          <DetectiveFigure color={det?.color} falseDetective={falseDet} className={tv ? "w-80" : "w-[196px]"} />
          {inter && aggression >= 2 && (
            <span aria-hidden className="detective-point">👉</span>
          )}
          {inter && aggression >= 3 && (
            <span aria-hidden className="detective-bang">💥</span>
          )}
          <p className={`mt-1.5 font-display font-black leading-tight ${tv ? "text-2xl" : "text-[15px]"}`} style={{ color: det?.color }}>
            {det?.name}
          </p>
          <p className={`leading-tight text-[var(--dim)] ${tv ? "text-lg" : "text-[13px]"}`}>
            {falseDet ? `${det?.personalityInfo?.icon ?? ""} ${det?.personality} — falso Detetive (Ordem do Coronel)` : "🕵️ O Detetive"}
          </p>
        </div>

        <div className="min-w-0 flex-1">
          {/* speech bubble: the Detective looking at the suspect, asking */}
          <div data-lb="interrogacao:balao" className="relative rounded-2xl bg-[#f5ecd2] px-3.5 py-3 text-[#241a08] shadow-lg">
            <span aria-hidden className="absolute -left-2 top-8 h-4 w-4 rotate-45 bg-[#f5ecd2]" />
            {inter && target ? (
              <>
                <p className={`font-display text-[11px] font-black tracking-[.2em] text-[#7a5c14] ${tv ? "text-base" : ""}`}>
                  {step === "dado"
                    ? `🎴 CARTA ANUNCIADA PARA ${String(target.name).toUpperCase()} · AGORA OS DADOS`
                    : `📖 HISTÓRIA POR TRÁS DA CARTA · OLHANDO PARA ${String(target.name).toUpperCase()}`}
                </p>
                <DetectivePhrases phrases={phrases} aggression={aggression} tv={tv} speakKey={inter.seq} />
              </>
            ) : (
              <>
                <p className={`font-display text-[11px] font-black tracking-[.2em] text-[#7a5c14] ${tv ? "text-base" : ""}`}>UM POR UM</p>
                <DetectivePhrases tv={tv} aggression={aggression} speakKey={`fila-${st.round}`}
                  phrases={aggression >= 3
                    ? ["Chega de brincadeira!", "Quem senta diante de mim agora? Para cada um, uma carta nova do meu baralho."]
                    : ["Quem senta diante de mim agora? Para cada um de vocês, eu puxo uma carta nova do topo do meu baralho embaralhado."]} />
              </>
            )}
          </div>


          <div className="mt-3">
            <DetectiveDeckVisual left={st.decks.detective} discard={st.decks.detectiveDiscard}
              shuffleKey={`${st.round}-${done}-${st.decks.detective}`} big={tv} />
          </div>
        </div>

        {inter && target && (
          <aside className="interrogation-talk-portrait" style={{ borderColor: target.color }}
            aria-label={`Retrato de quem está conversando com o Detetive: ${target.name}, ${target.personality}, credibilidade ${target.cred}`}>
            <p className="talk-portrait-kicker">🎯 CONVERSANDO COM O DETETIVE</p>
            <CharacterFace player={target} mood={step === "dado" ? "nervoso" : diceResult?.hit ? "assustado" : "confiante"} size={tv ? 200 : 172} />
            <p className="talk-portrait-name" style={{ color: target.color }}>{target.name}</p>
            <p className="talk-portrait-personality">{personalityLabel(target)}</p>
            <p className="talk-portrait-meta">⭐ {target.cred} de credibilidade<br />📍 {st.rooms[target.room]}</p>
            {inter.targetQuote && <p className="talk-portrait-quote">“{inter.targetQuote}”</p>}
            {step === "resposta" && diceResult && (
              <p className={`talk-portrait-dice ${diceResult.hit ? "talk-dice-hit" : "talk-dice-safe"}`} role="status">
                🎲 {diceResult.targetRoll} × {diceResult.detectiveRoll} do Detetive<br />
                {diceResult.hit ? "💥 NEGATIVA — atingido" : "🛡️ POSITIVA — escapou"}
              </p>
            )}
          </aside>
        )}
      </div>

      {/* the card drawn for THIS player, flipped in front of the table */}
      {inter?.cards?.length > 0 && (
        <div className="px-3 pt-3">
          {inter.reshuffled && (
            <p className="mb-2 text-center text-[15px] italic text-[#ffd94d]" role="status">
              🎴 O baralho acabou: o descarte foi reembaralhado e virou um baralho novo.
            </p>
          )}
          <div className="flex flex-wrap justify-center gap-2.5">
            {inter.cards.map((c: S) => (
              <div key={c.uid} data-lb="interrogacao:cartaVerde" className="layout-detective-card detective-green-card card-flip-in w-full max-w-sm p-3.5 text-center shadow-xl">
                <p className="font-display text-[11px] font-black tracking-[.2em] text-[#7a5c14]">
                  🟩 {step === "dado" ? "CARTA PUXADA E ANUNCIADA — AGUARDANDO OS DADOS"
                    : diceResult?.hit ? "💥 DADOS: CONVERSA NEGATIVA — ATINGIDO, A CARTA VAI VALER"
                    : "🛡️ DADOS: CONVERSA POSITIVA — NÃO ATINGIDO, ESCAPOU"}
                  {" "}· PARA {String(target?.name ?? "").toUpperCase()}{c.bonus ? " · CARTA EXTRA" : ""}
                </p>
                <h3 className={`font-display font-black leading-tight ${tv ? "text-3xl" : "text-2xl"}`}>{c.name}</h3>
                <p className={`mt-1 leading-snug ${tv ? "text-xl" : "text-[16px]"}`}>{c.text}</p>
                <p className="mt-1.5 text-[13px] italic opacity-70">Puxada do topo do baralho embaralhado · restam {inter.deckLeft} carta(s)</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {!inter && st.lastInterrogation?.cards?.length > 0 && (
        <div className="px-3 pt-3">
          <p className={`text-center italic text-[var(--dim)] ${tv ? "text-xl" : "text-[15px]"}`}>
            Último interrogado: <strong className="text-[var(--text)]">{st.lastInterrogation.answerName}</strong>
            {st.lastInterrogation.dice && (
              <> · 🎲 {st.lastInterrogation.dice.targetRoll} contra {st.lastInterrogation.dice.detectiveRoll} do Detetive — {st.lastInterrogation.dice.hit ? "💥 conversa negativa, foi atingido" : "🛡️ conversa positiva, escapou"}</>
            )}
            {st.lastInterrogation.answer && <> · Resposta: “{st.lastInterrogation.answer}”</>}
          </p>
          <div className="mt-2 flex flex-wrap justify-center gap-2.5">
            {st.lastInterrogation.cards.map((c: S) => (
              <div key={c.uid} data-lb="interrogacao:cartaVerde" className="layout-detective-card detective-green-card card-flip-in w-full max-w-sm p-3.5 text-center shadow-xl">
                <p className="font-display text-[11px] font-black tracking-[.2em] text-[#7a5c14]">
                  🟩 {st.lastInterrogation.dice?.hit ? "VALEU — FOI ATINGIDO" : "NÃO VALEU — ESCAPOU"} · PARA {String(st.lastInterrogation.answerName ?? "").toUpperCase()}{c.bonus ? " · CARTA EXTRA" : ""}
                </p>
                <h3 className={`font-display font-black leading-tight ${tv ? "text-3xl" : "text-2xl"}`}>{c.name}</h3>
                <p className={`mt-1 leading-snug ${tv ? "text-xl" : "text-[16px]"}`}>{c.text}</p>
                <p className="mt-1.5 text-[13px] italic opacity-70">Puxada do topo do baralho embaralhado · restam {st.decks.detective} carta(s)</p>
              </div>
            ))}
          </div>
        </div>
      )}

      <div data-lb="interrogacao:resposta" className="space-y-2.5 px-3 py-3">
        {!inter && !tv && me?.id === st.detectiveId && (
          <>
            <p className="text-[16px] leading-snug">
              🎩 Você interroga <strong>um por um</strong>. Toque em quem senta agora — ao interrogar,
              você puxa <strong>1 carta nova do topo do baralho embaralhado</strong> para esse jogador, sem escolher qual vem.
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
                  <button key={p.id} type="button" disabled={busy}
                    aria-label={`Interrogar ${p.name}, ${p.personality}, credibilidade ${p.cred}`}
                    onClick={() => doAct("interrogate", { targetId: p.id })}
                    className="interrogation-queue-btn disabled:opacity-40"
                    style={{ borderColor: p.color }}>
                    <CharacterFace player={p} mood="neutro" size={68} />
                    <span className="interrogation-queue-text">
                      <strong>{p.name}</strong>
                      <small className="queue-personality">{personalityLabel(p)}</small>
                      <small className="queue-cred-room">
                        <span className="queue-cred">⭐ {p.cred}</span> · {st.rooms[p.room]}
                        {p.interrogateNext ? " · pediu para ser interrogado" : ""}
                      </small>
                      <span className="queue-cta" aria-hidden>🪑 Interrogar</span>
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
          <p className={`leading-snug ${tv ? "text-2xl" : "text-[16px]"}`} role="status">
            {det?.name}, {falseDet ? "o falso Detetive" : "o Detetive"}, vai chamar o próximo.
            {queue.length > 0 && <> Ainda faltam: <strong>{queue.map((p: S) => p.name).join(", ")}</strong>.</>}
          </p>
        )}

        {inter && target && step === "dado" && !tv && myTurn && (
          <div className="interrogation-dice-step">
            <p className="text-[17px] leading-snug">
              🎲 <strong>{target.name}, jogue os dados contra o Detetive agora</strong> — antes da história por trás da carta.
              Se ele empatar ou tirar maior, a conversa é <strong>negativa</strong> e você é atingido.
              Se você tirar maior, a conversa é <strong>positiva</strong> e você escapa.
            </p>
            <button type="button" className="interrogation-roll-btn" disabled={busy}
              aria-label="Jogar meu dado contra o Detetive para saber se a conversa vai ser negativa ou positiva"
              onClick={() => doAct("rollInterrogationDice", {})}>
              🎲 JOGAR MEU DADO CONTRA O DETETIVE
            </button>
          </div>
        )}
        {inter && target && step === "resposta" && !tv && myTurn && (
          <div className="space-y-2">
            <p className="text-[17px] leading-snug">
              👉 <strong>Sua vez de responder ao Detetive.</strong>
              {diceResult && (diceResult.hit
                ? <> Os dados deram conversa <strong>negativa</strong> ({diceResult.targetRoll} × {diceResult.detectiveRoll}): depois da resposta, a carta vale.</>
                : <> Os dados deram conversa <strong>positiva</strong> ({diceResult.targetRoll} × {diceResult.detectiveRoll}): você escapou da carta.</>)}
              {me.proofs.length ? <> Você carrega: <strong>{me.proofs.map((p: S) => p.name).join(", ")}</strong> — entregue por +1 ⭐, esconda, ou só responda.</> : <> Escreva sua resposta (se quiser) e toque no botão grande.</>}
            </p>
            {me.silenced ? (
              <p className="rounded-xl bg-[#2c1714] px-3 py-2.5 text-[#f0b8b0]">🤐 Silêncio Forçado: você não pode responder falando nesta rodada.</p>
            ) : (
              <textarea aria-label="Sua resposta ao Detetive" value={answer} onChange={(e) => setAnswer(e.target.value)}
                {...FIELDS.act.text} rows={2}
                placeholder={`Responda como ${me.personality ?? "seu personagem"}… (entra na conversa e na biografia)`}
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-[17px]" />
            )}
            {me.proofs.length > 0 && (
              <>
                <button type="button" className={`${btn} w-full`} disabled={busy} onClick={() => answerWith("entregar")}>
                  Responder e entregar uma prova ao Detetive (+1 ⭐)
                </button>
                <div className="flex gap-2">
                  <select aria-label="Cômodo para esconder a prova" value={hideRoom} onChange={(e) => setHideRoom(Number(e.target.value))}
                    className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-[16px]">
                    {st.rooms.map((r: string, i: number) => roomDefsOrDefault(st.roomDefs)[i]?.removed ? null : <option key={i} value={i}>Esconder em: {r}</option>)}
                  </select>
                  <button type="button" className={btnGhost} disabled={busy} onClick={() => answerWith("esconder", { room: hideRoom })}>
                    Responder e esconder
                  </button>
                </div>
              </>
            )}
            <button type="button" className="interrogation-btn interrogation-btn-respond w-full" disabled={busy}
              aria-label={me.proofs.length ? "Responder ao Detetive sem entregar prova" : "Responder ao Detetive agora"}
              onClick={() => answerWith("nada")}>
              💬 RESPONDER AO DETETIVE{me.proofs.length ? " (sem entregar)" : " AGORA"}
            </button>
          </div>
        )}
        {inter && target && (tv || !myTurn) && (
          <p className={`leading-snug ${tv ? "text-2xl" : "text-[16px]"}`} role="status">
            {step === "dado"
              ? <>🎲 <strong>{target.name}</strong> ({target.personality}) vai jogar os dados contra o Detetive: negativa se ele empatar ou tirar maior, positiva se {target.name} tirar maior.</>
              : <>📖 O Detetive contou a história por trás da carta e <strong>{target.name}</strong> ({target.personality}) responde — {diceResult?.hit ? "conversa negativa, foi atingido" : "conversa positiva, escapou"}.</>}
            {queue.length > 0 && <> Depois, próximo: {queue.map((p: S) => p.name).join(", ")}.</>}
          </p>
        )}
      </div>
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
function EncounterPanel({ st, doAct, busy, myTurn, tv }: S) {
  const info = st.encounterInfo;
  if (!info || st.phase !== "turnos") return null;
  const entrant = st.players.find((x: S) => x.id === info.entrantId);
  const other = info.withId ? st.players.find((x: S) => x.id === info.withId) : null;
  const choices = (st.encounterChoices ?? [])
    .map((id: string) => st.players.find((x: S) => x.id === id)).filter(Boolean);
  const actorOf = (x: S) => x ? { name: x.name, personality: x.personality, color: x.color } : null;
  const btn = "rounded-xl bg-[var(--accent)] px-4 py-3 font-display font-bold text-[var(--on-accent)] disabled:opacity-40";
  return (
    <section aria-label={`Encontro em ${info.roomName}`} role="status"
      className="encounter-panel space-y-2 rounded-2xl border-2 border-[#9e2b25] bg-[#2c1714] p-3">
      <p className="text-center font-display text-[13px] font-black tracking-[.25em] text-[#f0b8b0]">
        ⚔️ ENCONTRO EM {String(info.roomName).toUpperCase()}
      </p>
      {tv && other && <ConfrontoActors small actors={[actorOf(entrant), actorOf(other)]} />}
      <p className={`${tv ? "text-xl" : "text-[15px]"} leading-snug`}>{info.text}</p>
      {!tv && st.turnStep === "escolherEncontro" && myTurn && (
        <div className="space-y-2">
          {choices.map((x: S) => (
            <button key={x.id} type="button" className={`${btn} w-full`} disabled={busy}
              onClick={() => doAct("chooseEncounter", { targetId: x.id })}>
              ⚔️ Confrontar {x.name}{x.personality ? ` (${x.personality})` : ""}
            </button>
          ))}
        </div>
      )}
      {!tv && st.turnStep === "encontro" && myTurn && (
        <button type="button" className={`${btn} w-full py-4 text-lg`} disabled={busy}
          onClick={() => doAct("rollEncounter")}>
          🎲 Rolar os dados do encontro
        </button>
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
function InterventionPanel({ st, doAct, busy, tv }: S) {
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
        <button type="button" disabled={busy}
          onClick={() => doAct("passIntervention")}
          className="w-full rounded-xl bg-[var(--accent)] px-4 py-3.5 font-display text-lg font-black text-[var(--on-accent)] disabled:opacity-40">
          Não vou intervir — continuar
        </button>
      )}
      {iWait && (
        <p className="pause-hint text-center text-sm italic text-[var(--dim)]">
          Para intervir, escolha a carta embaixo e toque em “⚔️ Intervir com Ação”.
        </p>
      )}
    </section>
  );
}

function ActionPanel({ st, doAct, busy, myTurn, hideRoom: _hideRoom, setHideRoom: _setHideRoom, onOpenVoting, credGiveAll, setCredGiveAll }: S) {
  const me = st.me;
  const btn = "rounded-xl bg-[var(--accent)] px-4 py-3 font-display font-bold text-[var(--on-accent)] disabled:opacity-40";
  const btnGhost = "rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 font-display font-bold disabled:opacity-40";

  return (
    <section aria-label="Suas ações" className="mt-2 space-y-2">
      <InterventionPanel st={st} doAct={doAct} busy={busy} />
      <EncounterPanel st={st} doAct={doAct} busy={busy} myTurn={myTurn && !st.intervention} />
      {st.phase === "direcao" && myTurn && (
        <div className="flex gap-2">
          <button type="button" className={`${btn} flex-1`} disabled={busy} onClick={() => doAct("direction", { direction: 1 })}>↻ Sentido horário</button>
          <button type="button" className={`${btn} flex-1`} disabled={busy} onClick={() => doAct("direction", { direction: -1 })}>↺ Anti-horário</button>
        </div>
      )}

      {st.phase === "evento" && !st.eventDrawn && myTurn && (
        <>
          {me.cred === null && (
            <label className="flex items-center gap-2 rounded-xl bg-[var(--surface)] px-3 py-2.5 text-[16px]">
              <input type="checkbox" checked={credGiveAll} onChange={(e) => { setCredGiveAll(e.target.checked); doAct("credChoice", { giveAll: e.target.checked }); }} className="h-5 w-5" />
              Credibilidade para todos (Detetive escolhe)
            </label>
          )}
          <button type="button" className={`${btn} w-full py-4 text-lg`} disabled={busy} onClick={() => doAct("drawEvent")}>
            🎴 Puxar o Evento
          </button>
        </>
      )}
      {st.phase === "evento" && st.eventDrawn && myTurn && (
        <button type="button" className={`${btn} w-full py-4 text-lg`} disabled={busy} onClick={() => doAct("ackEvent")}>
          ▶ Todos viram — continuar
        </button>
      )}

      {st.phase === "turnos" && myTurn && st.turnStep === "mover" && (
        <div className="flex gap-2">
          <button type="button" className={`${btn} flex-[1.4] py-4 text-lg`} disabled={busy} onClick={() => doAct("rollMove")}>
            🎲 Rolar o dado
          </button>
          <button type="button" className={`${btnGhost} flex-1 py-4`} disabled={busy} onClick={() => doAct("endTurn")}>
            Encerrar a vez
          </button>
        </div>
      )}
      {st.phase === "turnos" && myTurn && st.turnStep === "investigar" && (
        <div className="flex gap-2">
          <button type="button" className={`${btn} flex-1`} disabled={busy} onClick={() => doAct("investigate", {})}>🎲 Investigar a prova</button>
          <button type="button" className={btnGhost} disabled={busy} onClick={() => doAct("investigate", { skip: true })}>Não investigar</button>
        </div>
      )}
      {st.phase === "turnos" && myTurn && st.turnStep === "acao" && !st.rebate && (
        <button type="button" className={`${btn} w-full py-3.5 text-lg`} disabled={busy} onClick={() => doAct("endTurn")}>
          Encerrar a vez
        </button>
      )}

      {st.phase === "discussao" && myTurn && (
        <button type="button" className={`${btnGhost} w-full`} disabled={busy} onClick={() => doAct("passDiscussion")}>
          Passar
        </button>
      )}

      {st.phase === "votacaoEvento" && !st.voteEvent && me.id === st.detectiveId && (
        <button type="button" className={`${btn} w-full py-4 text-lg`} disabled={busy} onClick={() => doAct("drawEvent")}>
          🎴 Puxar o Evento da votação
        </button>
      )}
      {st.phase === "votacaoEvento" && st.voteEvent?.step === "decisao" && myTurn && (
        <div className="flex gap-2">
          <button type="button" className={`${btn} flex-1`} disabled={busy} onClick={() => doAct("voteEventDecision", { apply: true })}>O Evento vale!</button>
          <button type="button" className={`${btnGhost} flex-1`} disabled={busy} onClick={() => doAct("voteEventDecision", { apply: false })}>Não vale</button>
        </div>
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
      <span className="block truncate text-[15px] font-bold leading-tight">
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
          <span key={p.id ?? p.name} className="proof-chip proof-chip-lit proofs-only-chip" title="Com você">✨ {p.name} <small>com você</small></span>
        ))}
        {st.proofsDelivered.map((p: S) => (
          <span key={p.id ?? p.name} className="proof-chip proof-chip-delivered proofs-only-chip" title="Com o Detetive">🎩 {p.name} <small>com o Detetive</small></span>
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

function BottomStrip({ st, selIdx, onSelect, showCharacter, identityOpen, setIdentityOpen }: S) {
  const me = st.me;
  const discarding = st.phase === "descarte" && st.actorId === me.id;
  const myPlayer = st.players.find((x: S) => x.id === me.id);
  // Dado grande da faixa de baixo (desenho do Yuri): último
  // lançamento, nome e número, "força do lançamento do dado".
  const diceRolls: S[] = st.lastDice?.rolls ?? [];
  const diceRoll = diceRolls.length
    ? diceRolls.reduce((a: S, b: S) => (b.value > a.value ? b : a))
    : null;
  return (
    <section aria-label="Personagem, provas e minhas cartas" className="bottom-strip">
      <div className="bottom-character">
        {showCharacter && myPlayer
          ? <CharacterCorner st={st} player={myPlayer} inline />
          : myPlayer && <CharacterFace player={myPlayer} mood="neutro" size={84} />}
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
        <p className="proofs-strip" role="status"
          aria-label={`Provas: ${me.proofs.length} com você, ${st.proofsDelivered.length} com o Detetive, ${Math.max(0, (st.proofsTotal ?? 0) - me.proofs.length - st.proofsDelivered.length)} faltando`}>
          <span className="proofs-strip-label">🔎 Provas</span>
          <span className="proofs-strip-items">
            {me.proofs.map((p: S) => (
              <span key={p.id ?? p.name} className="proof-chip proof-chip-lit" title="Com você">{p.name}</span>
            ))}
            {st.proofsDelivered.map((p: S) => (
              <span key={p.id ?? p.name} className="proof-chip proof-chip-delivered" title="Com o Detetive">🎩 {p.name}</span>
            ))}
            {Array.from({ length: Math.max(0, (st.proofsTotal ?? 0) - me.proofs.length - st.proofsDelivered.length) }).map((_, i) => (
              <span key={`falta-${i}`} className="proof-chip proof-chip-dark" aria-hidden>🔎 ?</span>
            ))}
            {(st.proofsTotal ?? 0) === 0 && me.proofs.length === 0 && (
              <span className="proofs-strip-empty">nenhuma ainda</span>
            )}
          </span>
        </p>
        <div className="my-cards" role="listbox" aria-label={discarding ? "Minhas cartas — escolha a que vai descartar" : "Minhas cartas"}>
          {me.hand.map((card: S, i: number) => (
            <button key={card.uid} type="button" role="option" aria-selected={i === selIdx}
              aria-label={`Carta ${card.name}${i === selIdx ? " (selecionada)" : ""}`}
              onClick={() => onSelect(i)}
              className={`layout-card my-card ${i === selIdx ? "my-card-selected" : ""} ${card.def === "cumplice" ? "layout-card-dark" : ""}`}>
              <span className="my-card-name">{card.name}</span>
              <span className="my-card-kind">
                minhas cartas {card.kind === "acao-resposta" ? "⚔️🛡️" : "⚔️"}
                {card.role ? ` · só ${card.role}` : ""}
              </span>
            </button>
          ))}
          {me.hand.length === 0 && (
            <p className="my-cards-empty">Mão vazia — você compra no fim da rodada.</p>
          )}
        </div>
      </div>
      <div className={`bottom-dice ${diceRoll ? "" : "bottom-dice-waiting"}`} role="status"
        aria-label={diceRoll ? `Dado: ${diceRoll.name} tirou ${diceRoll.value}, força do lançamento do dado` : "Dado: aguardando o lançamento"}>
        <Die value={diceRoll?.value ?? 5} size={110} />
        <p>
          <strong>{diceRoll ? `${diceRoll.name}: ${diceRoll.value}` : "Dado"}</strong>
          <span>{diceRoll ? "força do lançamento do dado" : "aguardando lançamento"}</span>
        </p>
      </div>
    </section>
  );
}

function CardFullPanel({ st, selIdx, onSelect, targetId, setTargetId, target2Id, setTarget2Id, doAct }: S) {
  const me = st.me;
  const hand: S[] = me.hand ?? [];
  const idx = hand.length ? Math.min(Math.max(selIdx, 0), hand.length - 1) : 0;
  const card = hand[idx];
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
  const mePlayer = st.players.find((p: S) => p.id === me.id);
  // Intervenção (Yuri): carta de Ação a qualquer momento, menos
  // na hora da investigação — 1 por pessoa por rodada.
  const investigating = st.phase === "interrogacao"
    || (st.phase === "turnos" && st.turnStep === "investigar");
  const canAcao = !blocked && !st.rebate && !investigating
    && !["lobby", "fim", "direcao"].includes(st.phase)
    && !mePlayer?.usedAction && !mePlayer?.noAction && !me.jailed;
  const intervening = !(st.phase === "turnos" && st.actorId === me.id && st.turnStep === "acao");
  const canResposta = !blocked && card.kind === "acao-resposta" && ((st.phase === "discussao" && st.actorId === me.id) || st.phase === "votacao");
  const targetOk = (!needTarget || targetId) && (!needTwo || (targetId && target2Id && targetId !== target2Id));
  return (
    <section aria-label={`Carta inteira: ${card.name}`} className="card-full-panel">
      <button type="button" aria-label="Carta anterior" onClick={() => step(-1)}
        className="card-full-arrow" disabled={hand.length < 2}>‹</button>
      <div className="card-full-body">
        <div className={`layout-card card-full-card ${card.def === "cumplice" ? "layout-card-dark" : ""}`}>
          <p className="card-full-kind" aria-hidden>{card.kind === "acao-resposta" ? "⚔️🛡️" : "⚔️"}</p>
          <h3 className="card-full-name">{card.name}</h3>
          <p className="card-full-text">{card.text}</p>
          <p className="card-full-tag">
            {card.kind === "acao-resposta" ? "[Ação/Resposta]" : "[só Ação]"}{card.role ? ` · só ${card.role}` : ""}
            {hand.length > 1 ? ` · ${idx + 1}/${hand.length}` : ""}
          </p>
        </div>
        {blocked && <p className="card-full-blocked">{blocked}</p>}
        {(needTarget || needTwo) && !blocked && (canAcao || canResposta) && (
          <div className="card-full-targets">
            <select aria-label="Jogador alvo da carta" value={targetId} onChange={(e) => setTargetId(e.target.value)}>
              <option value="">{needTwo ? "Primeiro jogador…" : "Em quem usar?"}</option>
              {pool.map((p: S) => <option key={p.id} value={p.id}>{p.name} — {p.personality ?? ""}{p.cred !== null ? ` (⭐ ${p.cred})` : ""}</option>)}
            </select>
            {needTwo && (
              <select aria-label="Segundo jogador alvo da carta" value={target2Id} onChange={(e) => setTarget2Id(e.target.value)}>
                <option value="">Segundo jogador…</option>
                {suspects.map((p: S) => <option key={p.id} value={p.id}>{p.name} (⭐ {p.cred})</option>)}
              </select>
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
                onClick={() => doAct("playCard", { uid: card.uid, mode: "acao", targetId: targetId || undefined, target2Id: target2Id || undefined })}
                className="card-full-use">
                {intervening ? "⚔️ Intervir com Ação" : "⚔️ Usar como Ação"}
              </button>
              {card.kind === "acao-resposta" && (
                <button type="button" disabled={!canResposta || !targetOk}
                  onClick={() => doAct("playCard", { uid: card.uid, mode: "resposta", targetId: targetId || undefined, target2Id: target2Id || undefined })}
                  className="card-full-use card-full-use-response">
                  🛡️ Como Resposta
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
  const card = playable.find((c: S) => c.uid === selUid) ?? null;
  const others = st.players.filter((p: S) => p.id !== me.id);
  const suspects = others.filter((p: S) => p.cred !== null);
  const pool = card?.target === "suspeito" ? suspects : others;
  const needTarget = card?.target === "outro" || card?.target === "suspeito";
  const needTwo = card?.target === "dois";
  const targetOk = (!needTarget || targetId) && (!needTwo || (targetId && target2Id && targetId !== target2Id));
  const canRebate = !!card && !myPlayer?.usedResponse && targetOk && !busy;
  const mini = (name: string, text: string, who: string) => (
    <div className="layout-event-card min-w-0 flex-1 rounded-2xl p-3 text-center">
      <p className="card-scene-kind">{who}</p>
      <h3 className="font-display text-xl font-black leading-tight">{name}</h3>
      <p className="mt-1 text-[14px] italic leading-snug">{text}</p>
    </div>
  );
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 px-3 py-4"
      role="dialog" aria-modal="true"
      aria-label={`Confronto em ${st.rooms[rebate.room]}: ${from?.name} jogou ${rebate.card.name} em você. Rebata ou passe.`}>
      <div className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-3xl border-2 border-[var(--accent)] bg-[var(--surface)] p-4 pb-safe-offset-4">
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
        {card && (needTarget || needTwo) && !myPlayer?.usedResponse && (
          <div className="mt-3 flex flex-col gap-2">
            <select aria-label="Jogador alvo do rebate" value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-[16px]">
              <option value="">{needTwo ? "Primeiro jogador…" : "Em quem usar?"}</option>
              {pool.map((p: S) => <option key={p.id} value={p.id}>{p.name} — {p.personality ?? ""}{p.cred !== null ? ` (⭐ ${p.cred})` : ""}</option>)}
            </select>
            {needTwo && (
              <select aria-label="Segundo jogador alvo do rebate" value={target2Id}
                onChange={(e) => setTarget2Id(e.target.value)}
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-[16px]">
                <option value="">Segundo jogador…</option>
                {suspects.map((p: S) => <option key={p.id} value={p.id}>{p.name} (⭐ {p.cred})</option>)}
              </select>
            )}
          </div>
        )}
        <div className="mt-4 flex gap-2">
          <button type="button" disabled={!canRebate}
            onClick={() => doAct("playCard", { uid: card.uid, mode: "rebate", targetId: targetId || undefined, target2Id: target2Id || undefined })}
            className="flex-[1.4] rounded-xl bg-[var(--accent)] px-4 py-3.5 font-display text-base font-black text-[var(--on-accent)] disabled:opacity-40">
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

function EventOverlay({ st, onClose, canAck, onAck, onExit }: S) {
  const ev = st.lastEvent;
  // Cena da carta em ritmo pausado (Yuri): primeiro só a carta
  // bonitinha sozinha na tela, sem nada por cima; depois o
  // história explica o que ela faz (fala curta, uma informação de
  // cada vez); só então aparece o OK pequeno. Nada gigante, nada
  // vazando do fundo — o fundo é fechado e limpo.
  const [stage, setStage] = useState<"carta" | "explica" | "ok">("carta");
  // Só os dados rolados resolvendo ESTE Evento entram na carta
  // (o motor marca ev.diceSeq), e pequenos, dentro dela.
  const dice = ev.diceSeq && st.lastDice?.seq === ev.diceSeq ? st.lastDice : null;
  const story = [...(st.chat ?? [])].reverse().find((m: S) =>
    m.kind === "historia" && m.mode === "evento" && m.card?.name === ev.name && m.round === st.round);
  useEffect(() => {
    setStage("carta");
    // Tempo 1: só a carta (nome). Tempo 2: a explicação e a cena
    // da história aparecem. Tempo 3: o OK pequeno.
    const explainMs = 1250;
    const readMs = Math.min(5200, 2400 + String(ev.text ?? "").length * 42);
    const t1 = setTimeout(() => setStage("explica"), explainMs);
    const t2 = setTimeout(() => setStage("ok"), explainMs + readMs);
    return () => { clearTimeout(t1); clearTimeout(t2); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ev.seq]);
  // Áudio de Evento com emoção: useSceneAudio toca a partir da cena.
  return (
    <div className="card-scene fixed inset-0 z-40" role="dialog" aria-modal="true"
      aria-label={`Evento: ${ev.name}. ${ev.text}`}>
      <div className="card-scene-center">
        <div data-lb="evento:carta" className="layout-event-card card-scene-card card-flip-in">
          <p className="card-scene-kind">
            {ev.forVoting ? "🎩 Evento da votação" : `🎴 Evento · puxado por ${ev.byName}`}
          </p>
          <h2 className="card-scene-name">{ev.name}</h2>
          <div className={`card-scene-explain ${stage === "carta" ? "is-waiting" : "is-shown"}`}
            aria-hidden={stage === "carta"}>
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
            {story?.actor?.quote && (
              <p className="card-scene-note">
                <strong style={{ color: story.actor.color }}>{story.actor.name}</strong>
                {story.actor.personality ? ` · ${story.actor.personality}` : ""}: “{story.actor.quote}”
              </p>
            )}
            {story?.outcome && <p className="card-scene-note">Resultado: {story.outcome}</p>}
            {story && <p className="card-scene-note">📖 Cena {story.sceneNo} entrou no bate-papo da história.</p>}
          </div>
        </div>
        {/* O OK só aparece depois da explicação — pequeno. */}
        <div data-lb="evento:botoes" className="card-scene-actions" aria-hidden={stage !== "ok"}>
          {stage === "ok" && (
            <>
              <button type="button" onClick={canAck ? onAck : onClose}
                className="card-scene-ok">
                {canAck ? "OK — todos viram" : "OK"}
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
  const actor = st.players.find((p: S) => p.id === st.actorId);
  const [seenEventSeq, setSeenEventSeq] = useState(() => initialSeenEventSeq(st));
  const [seenDiceSeq, setSeenDiceSeq] = useState(() => st.lastDice?.seq ?? 0);
  const [seenSceneSeq, setSeenSceneSeq] = useState(() => st.lastScene?.seq ?? 0);
  const overlay = nextOverlay(st, seenEventSeq, seenDiceSeq, seenSceneSeq);
  const eventOpen = overlay === "event";
  const diceOpen = overlay === "dice";
  const sceneOpen = overlay === "scene";
  // Áudio da cena: quem toca é o useSceneAudio, a partir da cena da história.
  const interrogating = st.phase === "interrogacao";
  const suspects = st.players.filter((p: S) => p.cred !== null)
    .slice().sort((a: S, b: S) => b.cred - a.cred);
  const lowest = suspects.length ? suspects[suspects.length - 1].cred : null;
  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className={`tv-main mx-auto grid max-w-[1600px] gap-4 px-4 pb-6 pt-3 ${interrogating ? "tv-main-interrogating" : ""}`}>
        <div data-lb="tv:mapa" className="tv-board-col">
          {st.phase === "lobby" ? (
            <div className="tv-lobby relative overflow-hidden rounded-2xl border border-[var(--border)]">
              <MansionBoardArt slice rooms={st.roomDefs} className="max-h-[80vh] w-full" />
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
            <Board st={st} onMove={() => {}} tv holdPawnAnim={!!(eventOpen || diceOpen || sceneOpen)} />
          )}
        </div>
        {interrogating && (
          <div className="tv-map-strip" aria-label="Faixa do mapa durante a interrogação">
            <Board st={st} onMove={() => {}} tv holdPawnAnim={!!(eventOpen || diceOpen || sceneOpen)} />
          </div>
        )}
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
          <ul aria-label="Credibilidade de todos" className="space-y-1.5">
            {st.players.slice().sort((a: S, b: S) => (b.cred ?? -1) - (a.cred ?? -1)).map((p: S) => (
              <li key={p.id} className={`flex items-center gap-3 rounded-2xl border-2 px-3 py-1.5 text-xl ${
                p.cred !== null && p.cred === lowest && suspects.length > 1
                  ? "border-[#e0524a] bg-[#3a1512]"
                  : st.actorId === p.id ? "border-[var(--accent)] bg-[#241a08]" : "border-[var(--border)] bg-[var(--surface)]"}`}>
                <CharacterFace player={p} size={44}
                  mood={p.jailed ? "preso" : p.cred === null ? "confiante" : p.cred <= 3 ? "nervoso" : p.cred >= 8 ? "alegre" : "neutro"} />
                <span className="min-w-0 flex-1 leading-tight">
                  <strong className="block truncate">{p.name}</strong>
                  <span className="block truncate text-base italic text-[var(--dim)]">
                    {p.isDetective ? "🕵️ O Detetive (mestre da mesa)" : personalityLabel(p)} · {st.rooms[p.room]}
                    {p.jailed ? " · ⛓ preso" : ""}{p.silenced ? " · 🤐 silêncio" : ""}
                    {p.cred !== null && p.cred === lowest && suspects.length > 1 ? " · ⚠️ risco de prisão" : ""}
                  </span>
                </span>
                <span className="font-display text-3xl font-black">{p.cred === null ? "🎩" : p.cred}</span>
              </li>
            ))}
          </ul>
          <InterventionPanel st={st} doAct={() => {}} busy={false} tv />
          <EncounterPanel st={st} doAct={() => {}} busy={false} myTurn={false} tv />
          {st.lastEvent && (
            <section aria-label="Carta de Evento" className="layout-event-card tv-event-card p-4 text-center">
              <p className="font-display text-sm font-black tracking-[.3em] text-[var(--accent)]">
                🎴 EVENTO PUXADO POR {String(st.lastEvent.byName).toUpperCase()}
              </p>
              <h2 className="font-display text-4xl font-black leading-tight">{st.lastEvent.name}</h2>
              <p className="text-xl italic text-[var(--dim)]">{st.lastEvent.text}</p>
              <p className="mt-1 text-sm italic text-[var(--dim)]">Cartas e identidades ficam só no celular de cada jogador.</p>
            </section>
          )}
          <section aria-label="Lugares dos jogadores" className="tv-seats">
            {st.players.map((p: S) => (
              <div key={p.id} className={`tv-seat ${st.actorId === p.id ? "tv-seat-turn" : ""}`}
                style={{ borderColor: p.color }}>
                <PawnFigure color={p.color} letter={p.name.slice(0, 1).toUpperCase()} className="h-12" />
                <strong className="block truncate text-[15px] leading-tight">{p.name}</strong>
                <span className="block truncate text-[12px] italic leading-tight text-[var(--dim)]">
                  {p.isDetective ? "🕵️ Detetive" : p.personality ?? ""}
                </span>
                <span className="font-display text-lg font-black leading-tight">
                  {p.cred === null ? "🎩" : `⭐ ${p.cred}`}
                </span>
              </div>
            ))}
          </section>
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
      {eventOpen && (
        <EventOverlay st={st}  onClose={() => { setSeenEventSeq(st.lastEvent.seq); if (st.lastDice) setSeenDiceSeq(st.lastDice.seq); }}
          canAck={false} onAck={() => {}} onExit={leave} />
      )}
      {diceOpen && <DiceOverlay dice={st.lastDice} player={actor} onClose={() => setSeenDiceSeq(st.lastDice.seq)} onExit={leave} />}
      {sceneOpen && <SceneOverlay scene={st.lastScene} onClose={() => setSeenSceneSeq(st.lastScene.seq)} />}
    </div>
  );
}

function Finale({ st, doAct, busy, onBack, onExit, onOpenChat }: S) {
  return (
    <section aria-label="História final" className="mt-4 rounded-2xl border-2 border-[var(--accent)] bg-[var(--surface)] p-4">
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
            {st.arrestedId === p.id && <span>⛓ preso</span>}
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
      <p><strong>📖 História viva no bate-papo:</strong> conforme as cartas são jogadas, cada uma vira uma cena escrita na aba do bate-papo — quem usou, em quem foi usada, o que aconteceu, a fala com a personalidade de quem jogou e a reação do alvo. Evento, confronto, pista, interrogação e votação também entram como cenas. Toque em <strong>🎭 Interpretar esta cena</strong> e responda como seu personagem: acusando, defendendo-se ou provocando. Continua sendo um RPG. A única exceção é a Fuga Estratégica, que pela regra dela não entra na biografia nem na história.</p>
      <p><strong>🎙️ Áudios das cenas:</strong> os áudios novos com emoção tocam um pouco mais rápidos no início da rodada, Evento, confronto/rebate, interrogação, votação, prisão, pista e pausa de intervenção. As narrações antigas saíram; ligue ou desligue no botão 🔊 Áudios.</p>
      <p><strong>Papéis secretos:</strong> um Assassino entre os suspeitos. A carta do Cúmplice está no baralho de Ação — quem puxar vira Cúmplice, ela ocupa 1 dos 3 lugares da mão e nunca pode ser descartada.</p>
      <p><strong>Personalidades:</strong> ao começar, cada suspeito recebe uma carta de personalidade (a Viúva Elegante, o Mordomo Fiel, a Jornalista Curiosa, o Herdeiro Arrogante…) com traço e frase para interpretar na mesa. É pública, aparece na ficha, no painel e na conversa — e não revela o papel secreto de ninguém.</p>
      <p><strong>Credibilidade</strong> inicial é o número do dado, na cartela junto da personalidade. Zerou: voz de prisão, uma rodada sem jogar; na saída, dado contra o Detetive e fica com a diferença (empatou/perdeu, volta com 1), protegido na rodada do retorno e na seguinte.</p>
      <p><strong>Rodadas e provas = jogadores menos o Detetive.</strong> Quem tira maior dado começa e escolhe o sentido; a cada rodada o começo anda, e quem começa puxa o Evento no início — cada suspeito puxa um Evento na partida.</p>
      <p><strong>Cartas de Credibilidade</strong> (+1/−1/+2/−2) moram no baralho de Evento: saiu uma, aplica em quem puxou e puxa outra até sair Evento de verdade. Se o Detetive puxar, ele escolhe dar para todos ou não.</p>
      <p><strong>Mão de 3 cartas e intervenção com pausa:</strong> antes de cada vez e antes de rolar o encontro, o jogo <strong>para e pergunta para todos</strong> se alguém vai querer usar alguma carta antes de continuar. Jogador pode <strong>intervir a qualquer momento</strong> com a carta de Ação — na vez dos outros, no Evento, na discussão — <strong>menos na hora da investigação</strong> (interrogação e investigar a prova), quando não tem pausa nem intervenção. Continua <strong>1 carta de Ação por pessoa por rodada</strong>: intervir gasta a sua; quem não for intervir passa na pausa, e quando todos responderam o jogo continua. A carta jogada aparece limpa na tela <strong>dizendo quem usou e em quem foi usada</strong> (carta sem jogador alvo diz isso também), na tela, na cena da história do bate-papo e na biografia; se foi em quem está no mesmo cômodo, abre o rebate e as duas aparecem lado a lado, cada uma com seu alvo. Além da Ação, por rodada cabe 1 carta como Resposta (na discussão ou rebatendo). Depois compra o que falta para 3; se não usou nenhuma, descarta 1 obrigatoriamente.</p>
      <p><strong>Movimento no campo:</strong> os quadrados marrons desenhados na mansão são as casas, e cada jogador é uma estatueta/peão de xadrez de base quadrada na sua cor. O botão <strong>🎯 Focar</strong> dá zoom no cômodo onde você está — tocar de novo (<strong>⌂ Mapa todo</strong>) mostra a mansão inteira — e <strong>Seguir na minha vez</strong> acompanha você automaticamente. As casas são poucas, mas o caminho é todo ligado: onde faltar ligação entre cômodos vizinhos, entram só as casas de passagem do caminho mais curto, sem casa ilhada. <strong>Casas = dado:</strong> tirou 5, anda exatamente 5 casas (4=4, 3=3, 2=2, 1=1, 6=6) — não anda menos. Os destinos a exatamente esse número de casas acendem sozinhos em todas as direções, e tocar num mostra o caminho numerado 1, 2, 3, 4, 5 até ele. O destaque é só o contorno do quadrado, sem tampar o mapa: contorno dourado anda dentro do cômodo; contorno verde — ou tocar no nome verde do cômodo — fica dentro de outro cômodo. Não há porta para abrir: caminho livre pelos quadrados de dentro, é só parar numa casa do cômodo. Toque numa casa para ver o caminho e confirme em Andar/Entrar e andar — o peão anda casa a casa, uma vez só, sem voltar ao lugar e andar de novo. O cômodo onde ele parar é onde ele está para prova, encontro e votação.</p>
      <p><strong>Provas:</strong> 1 por cômodo, virada para baixo, cada uma com seu valor de dado (+ tirar mais, − tirar menos). Achou: esconda num cômodo ou entregue ao Detetive na interrogação por +1.</p>
      <p><strong>Encontro e confronto — só contam os cômodos:</strong> entrada (Hall da Escada) e jardim (Pátio da Fonte) não contam. O encontro acontece <strong>só quando alguém entra num cômodo ocupado — 1 vez</strong>: se na próxima rodada os dois ainda estiverem juntos no mesmo cômodo, <strong>não confronta de novo</strong>; só se alguém novo aparecer (entrar) é que tem encontro, e quem entrou <strong>escolhe um</strong> dos que já estavam lá para confrontar. Antes de rolar, a tela explica o que está valendo: se um dos dois estiver carregando a prova do crime, pode ser pego — rolem os dados e veremos o que acontece. Maior dado fica com a prova se o outro carregar; empate, os dois veem se o outro carrega; só os dois sabem o resultado sobre a prova. Robô contra robô segue a mesma ordem, um passo de cada vez: entra, explica, rola, e só então o próximo joga. Carta de Ação jogada em quem está no mesmo cômodo aparece limpa na tela e abre o <strong>rebate</strong>: o alvo pode rebater com 1 carta de Resposta (vale o efeito dela, gasta a Resposta da rodada) ou passar — rebatendo, as <strong>duas cartas aparecem lado a lado</strong> na tela de todos. No confronto aparecem <strong>quem está confrontando</strong>: os dois personagens como <strong>hologramas</strong>, as duas fotos projetadas frente a frente, com nome e personalidade — são <strong>10 personagens</strong>, um de cada personalidade, e o seu reage no canto com as expressões (alegre/confiante com credibilidade alta, nervoso roendo as unhas com credibilidade baixa, confronto, dado, evento, prisão e vitória).</p>
      <p><strong>Cena do crime:</strong> quem começa nela perde 3; ninguém acessa o local do assassinato mais de uma vez.</p>
      <p><strong>Interrogação</strong> após cada rodada: o Detetive interroga <strong>um por um</strong>, com o retrato grande de quem está conversando com ele. Para <strong>cada jogador</strong>, ele puxa <strong>1 carta nova do topo do baralho do Detetive embaralhado e anuncia a carta que puxou</strong> — sem escolher qual vem. Aí <strong>jogamos os dados contra o Detetive</strong>: se ele empatar ou tirar maior, a conversa é <strong>negativa</strong> e o interrogado é atingido; se o interrogado tirar maior, a conversa é <strong>positiva</strong> e ele escapa. Depois o Detetive <strong>conta a história por trás da carta</strong>, faz a pergunta, o interrogado responde no botão grande (entregar prova por +1, esconder, ou só responder) e <strong>seguimos com o resultado dos dados</strong>: negativa, a carta vale; positiva, não vale. Aí some e vai para o próximo. Quando o baralho acaba, o descarte é reembaralhado. Se quem interroga é o falso Detetive da Ordem do Coronel, é ele quem aparece na cena; o Detetive suspenso fica fora e não interroga ninguém.</p>
      <p><strong>Votação final na tela grande:</strong> depois da última rodada, ou antes se unânime, ou se todas as provas originais forem achadas. Todos no mesmo cômodo — senão, uma rodada extra com apenas 1 carta. A votação acontece na <strong>tela grande</strong>: arte com <strong>todos os jogadores enfileirados</strong> no palco e o <strong>Detetive de costas olhando</strong> para eles — no telefone de cada um e na TV. O Detetive puxa um Evento; maior e menor credibilidade rolam dado e quem tirar maior decide se vale (empate, o Detetive decide). <strong>Vota clicando no jogador</strong> da fileira, falando o porquê e escrevendo a justificativa; os votos e os porquês aparecem na tela de todos. Silêncio Forçado não vota. A mesa vota livre, mas o Detetive prende a menor credibilidade — marcada em vermelho na fileira (empate, ele escolhe clicando num dos empatados).</p>
      <p><strong>Ordem do Coronel:</strong> quem puxou assume o caso como falso Detetive, mas mantém a credibilidade normal na conta e pode ser preso no final. O Detetive suspenso fica fora do jogo por duas rodadas.</p>
      <p><strong>Vitória:</strong> preso era o Assassino, Detetive vence. Preso foi outro e o Assassino ficou escondido, Assassino vence. A biografia vira a história final — menos o que a Fuga Estratégica cobriu.</p>
      <p><strong>Sair e voltar:</strong> <strong>fechar o jogo sai da sala</strong> — reabrir cai na tela inicial. <strong>Voltar para a tela inicial pergunta antes</strong> se quer sair da sala; confirmando, sai. Quem saiu volta neste aparelho pelo botão <strong>↩️ Voltar para a mesa</strong> e retoma personagem, cartas e credibilidade onde estavam — sair não apaga o jogador nem trava a partida, e ninguém entra no seu lugar só sabendo seu nome.</p>
    </div>
  );
}
