import { useEffect, useRef, useState } from "react";
import { MansionBoardArt, boardTileCells, ROOM_GRID } from "./boardArt";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";

/* eslint-disable @typescript-eslint/no-explicit-any */
type S = any;

// ================================================================
// Editor visual do Mistério na Mansão (Yuri: "quero poder editar
// eu mesmo layout e template", "toda a parte visual mesmo",
// "clicando, arrastando, mudando tamanho").
//
// Clicar num bloco seleciona, arrastar move, puxar o canto muda o
// tamanho. Cores, fundos, bordas, fontes, template de cada carta,
// botões, peões, destaque das casas e textos — com prévia ao vivo
// de cada tela. Salvar vale no jogo inteiro neste aparelho;
// exportar/importar leva a configuração para outro aparelho.
// Nada aqui mexe em partida, sala, link dos jogadores nem TV:
// é só a parte visual, guardada no aparelho (localStorage).
// ================================================================

export const LAYOUT_STORAGE_KEY = "mansao-layout-v1";

export const DEFAULT_LAYOUT: S = {
  version: 1,
  colors: {
    bg: "#0b100d", surface: "#14201a", surface2: "#1b2b21",
    text: "#efe3c8", dim: "#b8a888", border: "#3d4a35",
    accent: "#c9a227", emerald: "#2e7d5b", blood: "#9e2b25",
  },
  // Blocos da partida deitada: largura do mapa, altura da ação,
  // mapa à esquerda/direita, ação em cima/embaixo, deslocamentos.
  mapWidth: 57,
  actionHeight: 36,
  mapSide: "left",
  actionBottom: true,
  offsets: {
    header: { x: 0, y: 0 }, board: { x: 0, y: 0 },
    action: { x: 0, y: 0 }, side: { x: 0, y: 0 },
  },
  textScale: 1,
  buttonScale: 1,
  radius: 14,
  handScale: 1,
  pawnScale: 1,
  displayFont: "Cinzel",
  bodyFont: "EB Garamond",
  // Template de cada tipo de carta.
  card: { bg1: "#f5ecd2", bg2: "#e3d3a8", border: "#8a6d1f", text: "#241a08", radius: 12, borderWidth: 2, scale: 1 },
  eventCard: { bg1: "#1b2b21", bg2: "#0e1712", border: "#c9a227", text: "#efe3c8", radius: 24, borderWidth: 4, scale: 1 },
  detectiveCard: { bg1: "#1d3a28", bg2: "#0e2417", border: "#c9a227", text: "#efe3c8", radius: 16, borderWidth: 2, scale: 1 },
  identityCard: { bg1: "#241a08", bg2: "#14201a", border: "#c9a227", text: "#efe3c8", radius: 12, borderWidth: 2, scale: 1 },
  die: { bg: "#f5ecd2", pip: "#241a08", border: "#8a6d1f", radius: 18, size: 1, x: 0, y: 0, gap: 20, pipScale: 1, borderWidth: 2, sceneBg: "#000000", sceneOpacity: 70 },
  house: { color: "#ffd94d", roomColor: "#7be495", clueColor: "#ffd94d", width: 2.2, radius: 14 },
  pawn: { outline: "#efe3c8", outlineWidth: 1.6 },
  board: { border: "#8a6d1f", radius: 16, borderWidth: 2 },
  titleScale: 1,
  // Editor de casas: null = casas do desenho padrão; lista =
  // casas editadas pelo Yuri (mover/adicionar/remover/ligar e
  // desligar o caminho), salvas e valendo nas mesas que ele criar.
  houses: null,
  texts: {
    title: "Mistério na Mansão",
    subtitle: "Um de vocês é o Assassino. Descubra quem.",
    create: "🏰 Criar mesa",
    enter: "Entrar",
    credTitle: "⭐ CREDIBILIDADE",
    handTitle: "SUA MÃO",
  },
};

const DISPLAY_FONTS = ["Cinzel", "Playfair Display", "Pirata One", "Special Elite", "Georgia", "Verdana"];
const BODY_FONTS = ["EB Garamond", "Georgia", "Verdana", "Special Elite", "Playfair Display"];

const PRESETS: { name: string; colors: S; card?: S; eventCard?: S }[] = [
  { name: "🏰 Mansão verde (padrão)", colors: { ...DEFAULT_LAYOUT.colors } },
  {
    name: "🍷 Vinho e ouro",
    colors: { bg: "#160a0e", surface: "#2a1218", surface2: "#381a22", text: "#f3e2d8", dim: "#c4a294", border: "#5a2e3a", accent: "#d4af37", emerald: "#7d2e4a", blood: "#b03030" },
    eventCard: { bg1: "#381a22", bg2: "#1c0d12", border: "#d4af37", text: "#f3e2d8", radius: 24, borderWidth: 4 },
  },
  {
    name: "🌙 Azul da noite",
    colors: { bg: "#070d18", surface: "#101c30", surface2: "#16263f", text: "#e6ecf7", dim: "#9db2cc", border: "#2c4266", accent: "#7fb2e5", emerald: "#2e7d8f", blood: "#c0455a" },
    eventCard: { bg1: "#16263f", bg2: "#0a1322", border: "#7fb2e5", text: "#e6ecf7", radius: 24, borderWidth: 4 },
  },
  {
    name: "🖤 Preto e ouro",
    colors: { bg: "#050505", surface: "#141414", surface2: "#1e1e1e", text: "#f5ecd2", dim: "#b8a888", border: "#4a3d1a", accent: "#e8c33a", emerald: "#8a6d1f", blood: "#a52a21" },
    eventCard: { bg1: "#1e1e1e", bg2: "#0a0a0a", border: "#e8c33a", text: "#f5ecd2", radius: 24, borderWidth: 4 },
  },
  {
    name: "📜 Pergaminho claro",
    colors: { bg: "#e9dfc8", surface: "#f5ecd2", surface2: "#e3d3a8", text: "#2b1f0e", dim: "#6d5a38", border: "#b39b5e", accent: "#8a6d1f", emerald: "#2e7d5b", blood: "#9e2b25" },
    eventCard: { bg1: "#f5ecd2", bg2: "#e3d3a8", border: "#8a6d1f", text: "#241a08", radius: 24, borderWidth: 4 },
  },
];

const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));
const isColor = (v: S) => typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v);
const colorOr = (v: S, fallback: string) => (isColor(v) ? v : fallback);
const textOr = (v: S, fallback: string, max = 60) =>
  typeof v === "string" ? v.slice(0, max) : fallback;

function normalizeCard(raw: S, d: S): S {
  const r = raw && typeof raw === "object" ? raw : {};
  return {
    bg1: colorOr(r.bg1, d.bg1), bg2: colorOr(r.bg2, d.bg2),
    border: colorOr(r.border, d.border), text: colorOr(r.text, d.text),
    radius: clamp(Number(r.radius ?? d.radius), 0, 40),
    borderWidth: clamp(Number(r.borderWidth ?? d.borderWidth), 0, 8),
    scale: clamp(Number(r.scale ?? 1), 0.6, 1.6),
  };
}

// Qualquer configuração (guardada, importada ou editada) passa por
// aqui: valores fora do limite são aparados e o que faltar volta
// ao padrão — o jogo nunca quebra por causa do visual.
const ROOM_NAMES = [
  "Biblioteca", "Salão do Piano", "Escritório", "Sala Vermelha",
  "Hall da Escada", "Quarto Principal", "Cozinha", "Pátio da Fonte",
  "Banheiro", "Sala de Estar", "Sala de Jantar", "Estufa",
];
export const roomOfCell = (c: number, r: number): number => {
  const gc = Math.min(3, Math.max(0, Math.floor(c / 6)));
  const gr = Math.min(2, Math.max(0, Math.floor(r / 5)));
  const room = ROOM_GRID.findIndex(([x, y]) => x === gc && y === gr);
  return room >= 0 ? room : 4;
};
export const defaultHouses = (): S[] =>
  boardTileCells().map((t) => ({ c: t.c, r: t.r }));
function normalizeHousesLayout(raw: S): S[] | null {
  if (!Array.isArray(raw) || raw.length < 12 || raw.length > 360) return null;
  const seen = new Set<string>();
  const houses: S[] = [];
  for (const h of raw) {
    const c = Math.floor(Number(h?.c)), r = Math.floor(Number(h?.r));
    if (!Number.isFinite(c) || !Number.isFinite(r) || c < 0 || c > 23 || r < 0 || r > 14) continue;
    const key = `${c},${r}`;
    if (seen.has(key)) continue;
    seen.add(key);
    houses.push(h?.off ? { c, r, off: true } : { c, r });
  }
  return houses.length >= 12 ? houses : null;
}

export function normalizeLayout(raw: S): S {
  const d = DEFAULT_LAYOUT;
  const r = raw && typeof raw === "object" ? raw : {};
  const c = r.colors && typeof r.colors === "object" ? r.colors : {};
  const off = r.offsets && typeof r.offsets === "object" ? r.offsets : {};
  const oneOffset = (o: S) => ({
    x: clamp(Number(o?.x ?? 0), -80, 80),
    y: clamp(Number(o?.y ?? 0), -80, 80),
  });
  const t = r.texts && typeof r.texts === "object" ? r.texts : {};
  return {
    version: 1,
    colors: {
      bg: colorOr(c.bg, d.colors.bg), surface: colorOr(c.surface, d.colors.surface),
      surface2: colorOr(c.surface2, d.colors.surface2), text: colorOr(c.text, d.colors.text),
      dim: colorOr(c.dim, d.colors.dim), border: colorOr(c.border, d.colors.border),
      accent: colorOr(c.accent, d.colors.accent), emerald: colorOr(c.emerald, d.colors.emerald),
      blood: colorOr(c.blood, d.colors.blood),
    },
    mapWidth: clamp(Number(r.mapWidth ?? d.mapWidth), 34, 72),
    actionHeight: clamp(Number(r.actionHeight ?? d.actionHeight), 26, 72),
    mapSide: r.mapSide === "right" ? "right" : "left",
    actionBottom: r.actionBottom === undefined ? d.actionBottom : !!r.actionBottom,
    offsets: {
      header: oneOffset(off.header), board: oneOffset(off.board),
      action: oneOffset(off.action), side: oneOffset(off.side),
    },
    textScale: clamp(Number(r.textScale ?? 1), 0.8, 1.35),
    buttonScale: clamp(Number(r.buttonScale ?? 1), 0.8, 1.5),
    radius: clamp(Number(r.radius ?? d.radius), 0, 30),
    handScale: clamp(Number(r.handScale ?? 1), 0.75, 1.6),
    pawnScale: clamp(Number(r.pawnScale ?? 1), 0.6, 1.8),
    displayFont: DISPLAY_FONTS.includes(r.displayFont) ? r.displayFont : d.displayFont,
    bodyFont: BODY_FONTS.includes(r.bodyFont) ? r.bodyFont : d.bodyFont,
    card: normalizeCard(r.card, d.card),
    eventCard: normalizeCard(r.eventCard, d.eventCard),
    detectiveCard: normalizeCard(r.detectiveCard, d.detectiveCard),
    identityCard: normalizeCard(r.identityCard, d.identityCard),
    die: {
      bg: colorOr(r.die?.bg, d.die.bg), pip: colorOr(r.die?.pip, d.die.pip),
      border: colorOr(r.die?.border, d.die.border),
      radius: clamp(Number(r.die?.radius ?? d.die.radius), 0, 50),
      size: clamp(Number(r.die?.size ?? 1), 0.55, 1.9),
      x: clamp(Number(r.die?.x ?? 0), -160, 160),
      y: clamp(Number(r.die?.y ?? 0), -160, 160),
      gap: clamp(Number(r.die?.gap ?? d.die.gap), 4, 64),
      pipScale: clamp(Number(r.die?.pipScale ?? 1), 0.5, 1.35),
      borderWidth: clamp(Number(r.die?.borderWidth ?? d.die.borderWidth), 0, 8),
      sceneBg: colorOr(r.die?.sceneBg, d.die.sceneBg),
      sceneOpacity: clamp(Number(r.die?.sceneOpacity ?? d.die.sceneOpacity), 0, 100),
    },
    house: {
      color: colorOr(r.house?.color, d.house.color),
      roomColor: colorOr(r.house?.roomColor, d.house.roomColor),
      clueColor: colorOr(r.house?.clueColor, d.house.clueColor),
      width: clamp(Number(r.house?.width ?? d.house.width), 1, 5),
      radius: clamp(Number(r.house?.radius ?? d.house.radius), 0, 50),
    },
    pawn: {
      outline: colorOr(r.pawn?.outline, d.pawn.outline),
      outlineWidth: clamp(Number(r.pawn?.outlineWidth ?? d.pawn.outlineWidth), 0, 5),
    },
    board: {
      border: colorOr(r.board?.border, d.board.border),
      radius: clamp(Number(r.board?.radius ?? d.board.radius), 0, 40),
      borderWidth: clamp(Number(r.board?.borderWidth ?? d.board.borderWidth), 0, 8),
    },
    titleScale: clamp(Number(r.titleScale ?? 1), 0.7, 1.7),
    houses: normalizeHousesLayout(r.houses),
    texts: {
      title: textOr(t.title, d.texts.title, 40),
      subtitle: textOr(t.subtitle, d.texts.subtitle, 80),
      create: textOr(t.create, d.texts.create, 30),
      enter: textOr(t.enter, d.texts.enter, 20),
      credTitle: textOr(t.credTitle, d.texts.credTitle, 30),
      handTitle: textOr(t.handTitle, d.texts.handTitle, 30),
    },
  };
}

export function loadLayout(): S {
  try {
    const raw = localStorage.getItem(LAYOUT_STORAGE_KEY);
    return raw ? normalizeLayout(JSON.parse(raw)) : normalizeLayout(null);
  } catch { return normalizeLayout(null); }
}

export function saveLayout(cfg: S) {
  try { localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(normalizeLayout(cfg))); }
  catch { /* aparelho sem espaço: o visual vale nesta abertura */ }
}

const luminance = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
};

// A configuração vira variáveis CSS na casca do jogo: toda tela
// (inicial, sala, partida, Evento, dado, interrogação, votação,
// conversa, biografia, regras, menu e TV) lê daqui.
export function layoutStyle(cfg: S): CSSProperties {
  const c = cfg.colors;
  const mapFr = cfg.mapWidth / (100 - cfg.mapWidth);
  return {
    "--bg": c.bg, "--surface": c.surface, "--surface2": c.surface2,
    "--text": c.text, "--dim": c.dim, "--border": c.border,
    "--accent": c.accent, "--emerald": c.emerald, "--blood": c.blood,
    "--on-accent": luminance(c.accent) > 0.55 ? "#1a1405" : "#ffffff",
    "--radius": `${cfg.radius}px`,
    "--layout-map-fr": `${mapFr.toFixed(3)}fr`,
    "--layout-action-h": String(cfg.actionHeight / 100),
    "--layout-text-scale": String(cfg.textScale),
    "--layout-btn-scale": String(cfg.buttonScale),
    "--layout-hand-scale": String(cfg.handScale),
    "--layout-pawn-scale": String(cfg.pawnScale),
    "--font-display": `"${cfg.displayFont}", "Times New Roman", serif`,
    "--font-body": `"${cfg.bodyFont}", Georgia, serif`,
    "--card-bg1": cfg.card.bg1, "--card-bg2": cfg.card.bg2,
    "--card-border": cfg.card.border, "--card-text": cfg.card.text,
    "--card-radius": `${cfg.card.radius}px`, "--card-border-w": `${cfg.card.borderWidth}px`, "--card-scale": String(cfg.card.scale),
    "--event-bg1": cfg.eventCard.bg1, "--event-bg2": cfg.eventCard.bg2,
    "--event-border": cfg.eventCard.border, "--event-text": cfg.eventCard.text,
    "--event-radius": `${cfg.eventCard.radius}px`, "--event-border-w": `${cfg.eventCard.borderWidth}px`, "--event-scale": String(cfg.eventCard.scale),
    "--detective-bg1": cfg.detectiveCard.bg1, "--detective-bg2": cfg.detectiveCard.bg2,
    "--detective-border": cfg.detectiveCard.border, "--detective-text": cfg.detectiveCard.text,
    "--detective-radius": `${cfg.detectiveCard.radius}px`, "--detective-border-w": `${cfg.detectiveCard.borderWidth}px`, "--detective-scale": String(cfg.detectiveCard.scale),
    "--identity-bg1": cfg.identityCard.bg1, "--identity-bg2": cfg.identityCard.bg2,
    "--identity-border": cfg.identityCard.border, "--identity-text": cfg.identityCard.text,
    "--identity-radius": `${cfg.identityCard.radius}px`, "--identity-border-w": `${cfg.identityCard.borderWidth}px`, "--identity-scale": String(cfg.identityCard.scale),
    "--die-bg": cfg.die.bg, "--die-pip": cfg.die.pip,
    "--die-border": cfg.die.border, "--die-radius": `${cfg.die.radius}%`,
    "--die-scale": String(cfg.die.size), "--die-x": `${cfg.die.x}px`, "--die-y": `${cfg.die.y}px`,
    "--die-gap": `${cfg.die.gap}px`, "--die-pip-scale": String(cfg.die.pipScale),
    "--die-border-w": `${cfg.die.borderWidth}px`, "--die-scene-bg": cfg.die.sceneBg,
    "--die-scene-opacity": `${cfg.die.sceneOpacity}%`, "--title-scale": String(cfg.titleScale),
    "--house-color": cfg.house.color, "--house-room-color": cfg.house.roomColor,
    "--clue-color": cfg.house.clueColor, "--house-width": String(cfg.house.width), "--house-radius": `${cfg.house.radius}%`,
    "--pawn-outline": cfg.pawn.outline, "--pawn-outline-w": String(cfg.pawn.outlineWidth),
    "--board-border": cfg.board.border, "--board-radius": `${cfg.board.radius}px`, "--board-border-w": `${cfg.board.borderWidth}px`,
  } as CSSProperties;
}

export function layoutClasses(cfg: S): string {
  return [
    "layout-root",
    cfg.mapSide === "right" ? "layout-map-right" : "",
    cfg.actionBottom ? "layout-action-bottom" : "",
    cfg.textScale !== 1 ? "layout-custom-text" : "",
    cfg.buttonScale !== 1 ? "layout-custom-btn" : "",
    cfg.radius !== DEFAULT_LAYOUT.radius ? "layout-custom-radius" : "",
  ].filter(Boolean).join(" ");
}

export function blockOffsetStyle(cfg: S, block: string): CSSProperties | undefined {
  const o = cfg.offsets?.[block];
  if (!o || (!o.x && !o.y)) return undefined;
  return { transform: `translate(${o.x}px, ${o.y}px)` };
}

// ----------------------------------------------------------------
// O editor em si. Prévia ao vivo de cada tela à esquerda (clicar,
// arrastar, puxar o canto), controles à direita. No computador é
// mouse, no celular é o dedo — mesmo gesto, horizontal travado
// como o jogo todo.
// ----------------------------------------------------------------

const SCREENS = [
  { id: "partida", label: "🗺️ Partida" },
  { id: "casas", label: "🏠 Editor de casas" },
  { id: "inicial", label: "🏰 Inicial" },
  { id: "sala", label: "🪑 Sala de espera" },
  { id: "evento", label: "🎴 Evento" },
  { id: "dado", label: "🎲 Dado" },
  { id: "interrogacao", label: "🕵️ Interrogação" },
  { id: "votacao", label: "🗳️ Votação" },
  { id: "conversa", label: "💬 Conversa/Menu" },
  { id: "tv", label: "📺 TV" },
] as const;

const BLOCK_LABEL: Record<string, string> = {
  header: "Cabeçalho e botões", board: "Mapa", action: "Ação da vez", side: "Credibilidade e mão",
};

export function LayoutEditor({ cfg, onChange, onSave, onClose, images }: S) {
  const [screen, setScreen] = useState<string>("partida");
  const [tab, setTab] = useState<string>("blocos");
  const [selected, setSelected] = useState<string>("board");
  const [msg, setMsg] = useState("");
  const [resetArmed, setResetArmed] = useState(false);
  const [importText, setImportText] = useState("");
  const previewRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<S>(null);
  // ---- Pincel de anotações (Yuri): desenhar/escrever sobre a prévia
  // marcando o que precisa mudar, para mandar a imagem para o Muse.
  const [brushOn, setBrushOn] = useState(false);
  const [brushColor, setBrushColor] = useState("#ff3b30");
  const [brushWidth, setBrushWidth] = useState(5);
  const [erasing, setErasing] = useState(false);
  const [notes, setNotes] = useState<S>(() => {
    try { return JSON.parse(localStorage.getItem("mansao-anotacoes-v1") || "{}"); }
    catch { return {}; }
  });
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef<S>(null);
  const strokes: S[] = notes[screen]?.strokes ?? [];
  const noteText: string = notes[screen]?.text ?? "";
  const setScreenNotes = (patch: S) => {
    setNotes((prev: S) => {
      const next = { ...prev, [screen]: { ...(prev[screen] ?? {}), ...patch } };
      try { localStorage.setItem("mansao-anotacoes-v1", JSON.stringify(next)); } catch { /* sem espaço */ }
      return next;
    });
  };
  const paintStrokes = (ctx: CanvasRenderingContext2D, list: S[], w: number, h: number, ox = 0, oy = 0) => {
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    for (const st of list) {
      ctx.globalCompositeOperation = st.erase ? "destination-out" : "source-over";
      ctx.strokeStyle = st.color;
      ctx.lineWidth = Math.max(1, (st.width / 800) * w);
      ctx.beginPath();
      (st.points as number[][]).forEach(([x = 0, y = 0], i: number) => {
        const px = ox + x * w, py = oy + y * h;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      if ((st.points as number[][]).length === 1) {
        const [x = 0, y = 0] = (st.points as number[][])[0] ?? [];
        ctx.moveTo(ox + x * w, oy + y * h);
        ctx.lineTo(ox + x * w + 0.1, oy + y * h + 0.1);
      }
      ctx.stroke();
    }
    ctx.globalCompositeOperation = "source-over";
  };
  const redrawCanvas = () => {
    const cv = canvasRef.current;
    const box = previewRef.current;
    if (!cv || !box) return;
    const w = box.clientWidth, h = box.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    paintStrokes(ctx, strokes, w, h);
  };
  useEffect(redrawCanvas, [notes, screen, brushOn]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const box = previewRef.current;
    if (!box || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(redrawCanvas);
    ro.observe(box);
    return () => ro.disconnect();
  }, [notes, screen]); // eslint-disable-line react-hooks/exhaustive-deps
  const brushPoint = (e: ReactPointerEvent) => {
    const cv = canvasRef.current;
    if (!cv) return { x: 0, y: 0 };
    const rect = cv.getBoundingClientRect();
    const rotated = !!cv.closest(".forced-landscape-shell");
    // Girado 90°: o x local desce na tela e o y local vai para a esquerda.
    const lx = rotated ? e.clientY - rect.top : e.clientX - rect.left;
    const ly = rotated ? rect.right - e.clientX : e.clientY - rect.top;
    return {
      x: clamp(lx / Math.max(cv.clientWidth, 1), 0, 1),
      y: clamp(ly / Math.max(cv.clientHeight, 1), 0, 1),
    };
  };
  const brushDown = (e: ReactPointerEvent) => {
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const p = brushPoint(e);
    const stroke = { color: brushColor, width: erasing ? brushWidth * 3 : brushWidth, erase: erasing, points: [[p.x, p.y]] };
    drawingRef.current = stroke;
    const cv = canvasRef.current;
    const ctx = cv?.getContext("2d");
    if (cv && ctx) {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      ctx.save(); ctx.scale(dpr, dpr);
      paintStrokes(ctx, [stroke], cv.clientWidth, cv.clientHeight);
      ctx.restore();
    }
  };
  const brushMove = (e: ReactPointerEvent) => {
    const cur = drawingRef.current;
    if (!cur) return;
    const p = brushPoint(e);
    cur.points.push([p.x, p.y]);
    const cv = canvasRef.current;
    const ctx = cv?.getContext("2d");
    if (cv && ctx) {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      ctx.save(); ctx.scale(dpr, dpr);
      paintStrokes(ctx, [{ ...cur, points: cur.points.slice(-2) }], cv.clientWidth, cv.clientHeight);
      ctx.restore();
    }
  };
  const brushUp = () => {
    const cur = drawingRef.current;
    if (!cur) return;
    drawingRef.current = null;
    setScreenNotes({ strokes: [...strokes, cur] });
  };
  const exportAnnotation = async () => {
    const label = SCREENS.find((s) => s.id === screen)?.label ?? screen;
    const cv = document.createElement("canvas");
    cv.width = 1280; cv.height = 900;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = cfg.colors.bg; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = cfg.colors.accent;
    ctx.font = "900 34px Georgia, serif";
    ctx.fillText(`Anotação — ${label}`, 40, 56);
    ctx.font = "italic 22px Georgia, serif";
    ctx.fillStyle = cfg.colors.dim;
    ctx.fillText("Modo Desenvolvedor Visual · Mistério na Mansão — o que está marcado é o que precisa mudar", 40, 92);
    ctx.fillStyle = cfg.colors.surface;
    ctx.fillRect(40, 116, 1200, 600);
    ctx.strokeStyle = cfg.colors.accent; ctx.lineWidth = 3;
    ctx.strokeRect(40, 116, 1200, 600);
    // A borracha apaga só o desenho: pinta os traços numa camada à parte.
    const layer = document.createElement("canvas");
    layer.width = 1200; layer.height = 600;
    const lctx = layer.getContext("2d");
    if (lctx) { paintStrokes(lctx, strokes, 1200, 600); ctx.drawImage(layer, 40, 116); }
    ctx.fillStyle = cfg.colors.text;
    ctx.font = "28px Georgia, serif";
    const words = (noteText || "(sem texto — só a marcação)").split(/\s+/);
    let line = "", ly = 772;
    for (const word of words) {
      if (ctx.measureText(`${line} ${word}`).width > 1180 && line) {
        ctx.fillText(line, 40, ly); ly += 38; line = word;
        if (ly > 880) break;
      } else line = line ? `${line} ${word}` : word;
    }
    if (line && ly <= 880) ctx.fillText(line, 40, ly);
    const blob = await new Promise<Blob | null>((res) => cv.toBlob(res, "image/png"));
    if (!blob) { setMsg("⚠️ Não consegui gerar a imagem da anotação."); return; }
    const file = new File([blob], `anotacao-${screen}.png`, { type: "image/png" });
    const nav = navigator as S;
    if (nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({ files: [file], title: `Anotação — ${label}` });
        setMsg("✅ Anotação pronta para mandar. É só escolher onde enviar.");
        return;
      } catch { /* cancelou: baixa o arquivo */ }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = file.name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    setMsg("✅ Imagem da anotação baixada. Manda esse arquivo para o Muse ver o que mudar.");
  };


  const set = (patch: S) => onChange(normalizeLayout({ ...cfg, ...patch }));

  // ---- Editor de casas (Yuri): mover, adicionar, remover e
  // ligar/desligar o caminho dos quadrados do campo. Salvar vale
  // nas mesas que ele criar (e nesta, se ainda estiver na sala de
  // espera) — para todos os jogadores e para a TV.
  const [houseTool, setHouseTool] = useState<string>("mover");
  const [selHouse, setSelHouse] = useState<string>("");
  const [houseMsg, setHouseMsg] = useState("");
  const [houseHistory, setHouseHistory] = useState<S[]>([]);
  const houses: S[] = cfg.houses ?? defaultHouses();
  const houseAt = (c: number, r: number) => houses.find((h: S) => h.c === c && h.r === r);
  const onInRoom = (list: S[], room: number) =>
    list.filter((h: S) => !h.off && roomOfCell(h.c, h.r) === room).length;
  const applyHouses = (list: S[], msg: string) => {
    setHouseHistory((prev) => [...prev.slice(-29), houses]);
    setHouseMsg(msg);
    set({ houses: list });
  };
  const houseTap = (c: number, r: number) => {
    const key = `${c},${r}`;
    const house = houseAt(c, r);
    const room = roomOfCell(c, r);
    if (houseTool === "adicionar") {
      if (house) { setHouseMsg(`Já tem uma casa aí, em ${ROOM_NAMES[room]}.`); return; }
      applyHouses([...houses, { c, r }], `Casa adicionada em ${ROOM_NAMES[room]}. Toque em Salvar layout para valer no jogo.`);
      setSelHouse(key);
      return;
    }
    if (houseTool === "remover") {
      if (!house) { setHouseMsg("Aí não tem casa para remover."); return; }
      if (!house.off && onInRoom(houses, room) <= 1) {
        setHouseMsg(`Não dá para remover: é a última casa ligada de ${ROOM_NAMES[room]}. Adicione outra casa no cômodo antes.`);
        return;
      }
      applyHouses(houses.filter((h: S) => h !== house), `Casa removida de ${ROOM_NAMES[room]}. Toque em Salvar layout para valer no jogo.`);
      if (selHouse === key) setSelHouse("");
      return;
    }
    if (houseTool === "caminho") {
      if (!house) { setHouseMsg("Aí não tem casa. Use Adicionar casa primeiro."); return; }
      if (!house.off && onInRoom(houses, room) <= 1) {
        setHouseMsg(`Não dá para desligar: é a última casa ligada de ${ROOM_NAMES[room]}.`);
        return;
      }
      const next = houses.map((h: S) => h === house ? (h.off ? { c, r } : { c, r, off: true }) : h);
      applyHouses(next, house.off
        ? `Caminho ligado em ${ROOM_NAMES[room]}: o peão volta a passar por essa casa.`
        : `Caminho desligado em ${ROOM_NAMES[room]}: o peão não pisa nem atravessa por essa casa (X vermelho).`);
      setSelHouse(key);
      return;
    }
    // Mover: toque numa casa para pegar, toque no destino para soltar.
    if (house) {
      setSelHouse(selHouse === key ? "" : key);
      setHouseMsg(selHouse === key
        ? "Casa solta. Toque numa casa para pegar e mover."
        : `Casa de ${ROOM_NAMES[room]} pegada. Agora toque no quadrado vazio para onde ela vai — ou arraste.`);
      return;
    }
    if (!selHouse) { setHouseMsg("Toque primeiro numa casa marrom para pegar e mover."); return; }
    const [sc = 0, sr = 0] = selHouse.split(",").map(Number);
    moveHouseTo(sc, sr, c, r);
  };
  const moveHouseTo = (sc: number, sr: number, c: number, r: number) => {
    const moving = houseAt(sc, sr);
    if (!moving) { setSelHouse(""); return; }
    const room = roomOfCell(c, r);
    const fromRoom = roomOfCell(sc, sr);
    if (!moving.off && fromRoom !== room && onInRoom(houses, fromRoom) <= 1) {
      setHouseMsg(`Não dá para tirar daí: é a última casa ligada de ${ROOM_NAMES[fromRoom]}.`);
      return;
    }
    const next = houses.map((h: S) => h === moving ? { c, r, ...(h.off ? { off: true } : {}) } : h);
    applyHouses(next, `Casa movida para ${ROOM_NAMES[room]}. Toque em Salvar layout para valer no jogo.`);
    setSelHouse(`${c},${r}`);
  };
  const moveSelectedHouse = (dc: number, dr: number) => {
    if (!selHouse) { setHouseMsg("Toque numa casa para selecionar e mover com as setas."); return; }
    const [sc = 0, sr = 0] = selHouse.split(",").map(Number);
    const c = sc + dc, r = sr + dr;
    if (c < 0 || c > 23 || r < 0 || r > 14) { setHouseMsg("A casa já está na borda do campo."); return; }
    if (houseAt(c, r)) { setHouseMsg("Já tem uma casa nesse quadrado."); return; }
    houseTap(c, r);
  };
  const houseDragRef = useRef<S>(null);
  const houseDragDoneRef = useRef(0);
  const houseCellFromEvent = (e: ReactPointerEvent, el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    const rotated = !!el.closest(".forced-landscape-shell");
    const lx = rotated ? e.clientY - rect.top : e.clientX - rect.left;
    const ly = rotated ? rect.right - e.clientX : e.clientY - rect.top;
    const w = rotated ? rect.height : rect.width;
    const h = rotated ? rect.width : rect.height;
    const c = Math.floor((lx / Math.max(w, 1)) * 24);
    const r = Math.floor((ly / Math.max(h, 1)) * 15);
    return c >= 0 && c < 24 && r >= 0 && r < 15 ? { c, r } : null;
  };
  const housesOn = houses.filter((h: S) => !h.off);
  const housesOff = houses.length - housesOn.length;
  const houseComponents = (() => {
    const on = new Set(housesOn.map((h: S) => `${h.c},${h.r}`));
    const seen = new Set<string>();
    let parts = 0;
    for (const key of on) {
      if (seen.has(key)) continue;
      parts += 1;
      const queue = [key];
      seen.add(key);
      while (queue.length) {
        const [c = 0, r = 0] = (queue.pop() ?? "0,0").split(",").map(Number);
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const n = `${c + (dc ?? 0)},${r + (dr ?? 0)}`;
          if (on.has(n) && !seen.has(n)) { seen.add(n); queue.push(n); }
        }
      }
    }
    return parts;
  })();
  const previewCasas = (
    <div className="house-editor-board"
      onPointerDown={(e) => {
        if (houseTool !== "mover") return;
        const cell = houseCellFromEvent(e, e.currentTarget as HTMLElement);
        if (cell && houseAt(cell.c, cell.r)) houseDragRef.current = cell;
      }}
      onPointerUp={(e) => {
        const from = houseDragRef.current;
        houseDragRef.current = null;
        if (houseTool !== "mover" || !from) return;
        const cell = houseCellFromEvent(e, e.currentTarget as HTMLElement);
        if (!cell || (cell.c === from.c && cell.r === from.r)) return;
        if (houseAt(cell.c, cell.r)) { setHouseMsg("Já tem uma casa nesse quadrado — solte num quadrado vazio."); return; }
        houseDragDoneRef.current = Date.now();
        moveHouseTo(from.c, from.r, cell.c, cell.r);
      }}>
      <MansionBoardArt
        tiles={houses.map((h: S) => ({ c: h.c, r: h.r, room: roomOfCell(h.c, h.r), off: !!h.off }))}
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
      {ROOM_GRID.map(([gc, gr], room) => (
        <span key={room} aria-hidden className="house-editor-room"
          style={{ left: `${((gc * 6 + 3) / 24) * 100}%`, top: `${((gr * 5 + 0.32) / 15) * 100}%` }}>
          {ROOM_NAMES[room]}
        </span>
      ))}
      <div className="house-editor-grid">
        {Array.from({ length: 15 }, (_, r) => Array.from({ length: 24 }, (_, c) => {
          const house = houseAt(c, r);
          const key = `${c},${r}`;
          const room = roomOfCell(c, r);
          return (
            <button key={key} type="button"
              aria-label={house
                ? `Casa em ${ROOM_NAMES[room]}, coluna ${c + 1}, linha ${r + 1}${house.off ? ", caminho desligado" : ""}${selHouse === key ? ", selecionada" : ""}`
                : `Quadrado vazio em ${ROOM_NAMES[room]}, coluna ${c + 1}, linha ${r + 1}`}
              aria-pressed={selHouse === key}
              onClick={() => { if (Date.now() - houseDragDoneRef.current > 350) houseTap(c, r); }}
              className={`house-editor-cell ${house ? (house.off ? "is-off" : "is-on") : "is-empty"} ${selHouse === key ? "is-selected" : ""}`}>
              {house?.off ? "✕" : houseTool === "adicionar" && !house ? "+" : ""}
            </button>
          );
        }))}
      </div>
    </div>
  );
  const setNested = (key: string, patch: S) => set({ [key]: { ...cfg[key], ...patch } });
  const setOffset = (block: string, x: number, y: number) =>
    set({ offsets: { ...cfg.offsets, [block]: { x: clamp(x, -80, 80), y: clamp(y, -80, 80) } } });

  // Dedo/mouse no jogo girado: os eixos da tela trocam em relação
  // aos eixos do desenho deitado (mesma conversão do mapa).
  const localDelta = (e: ReactPointerEvent, from: { x: number; y: number }) => {
    const sx = e.clientX - from.x;
    const sy = e.clientY - from.y;
    const rotated = !!(e.currentTarget as HTMLElement).closest(".forced-landscape-shell");
    return rotated ? { dx: sy, dy: -sx } : { dx: sx, dy: sy };
  };

  const startDrag = (block: string) => (e: ReactPointerEvent) => {
    e.preventDefault();
    setSelected(block);
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    dragRef.current = {
      mode: "move", block, from: { x: e.clientX, y: e.clientY },
      start: { ...cfg.offsets[block] }, cfg,
    };
  };
  const startResize = (block: string) => (e: ReactPointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setSelected(block);
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    dragRef.current = {
      mode: "resize", block, from: { x: e.clientX, y: e.clientY }, cfg,
      w: previewRef.current?.offsetWidth ?? 600,
      h: previewRef.current?.offsetHeight ?? 400,
    };
  };
  const onDragMove = (e: ReactPointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const { dx, dy } = localDelta(e, d.from);
    const base = d.cfg;
    if (d.mode === "move") {
      // Arrastar o mapa para o outro lado troca o lado de verdade;
      // arrastar ação/mão para cima/baixo troca a ordem dos dois.
      if (d.block === "board" && Math.abs(dx) > 90) {
        const side = dx > 0 ? "right" : "left";
        if (side !== base.mapSide) {
          onChange(normalizeLayout({
            ...base, mapSide: side,
            offsets: { ...base.offsets, board: { x: 0, y: base.offsets.board.y } },
          }));
          dragRef.current = { ...d, cfg: { ...base, mapSide: side }, from: { x: e.clientX, y: e.clientY }, start: { x: 0, y: base.offsets.board.y } };
          return;
        }
      }
      if ((d.block === "action" || d.block === "side") && Math.abs(dy) > 70) {
        const bottom = d.block === "action" ? dy > 0 : dy < 0;
        if (bottom !== base.actionBottom) {
          onChange(normalizeLayout({ ...base, actionBottom: bottom }));
          dragRef.current = { ...d, cfg: { ...base, actionBottom: bottom }, from: { x: e.clientX, y: e.clientY } };
          return;
        }
      }
      onChange(normalizeLayout({
        ...base,
        offsets: { ...base.offsets, [d.block]: { x: clamp(d.start.x + dx, -80, 80), y: clamp(d.start.y + dy, -80, 80) } },
      }));
      return;
    }
    // Puxar o canto muda o tamanho de verdade daquele bloco.
    if (d.block === "board") {
      const deltaPct = (dx / Math.max(d.w, 1)) * 100 * (base.mapSide === "right" ? -1 : 1);
      onChange(normalizeLayout({ ...base, mapWidth: clamp(base.mapWidth + deltaPct, 34, 72) }));
    } else if (d.block === "action") {
      const deltaPct = (dy / Math.max(d.h, 1)) * 100 * (base.actionBottom ? -1 : 1);
      onChange(normalizeLayout({ ...base, actionHeight: clamp(base.actionHeight + deltaPct, 26, 72) }));
    } else if (d.block === "side") {
      onChange(normalizeLayout({ ...base, handScale: clamp(base.handScale + dx / 160, 0.75, 1.6) }));
    } else if (d.block === "header") {
      onChange(normalizeLayout({ ...base, buttonScale: clamp(base.buttonScale + dy / 120, 0.8, 1.5) }));
    }
  };
  const endDrag = () => { dragRef.current = null; };

  const exportLayout = async () => {
    const text = JSON.stringify(normalizeLayout(cfg), null, 2);
    try {
      const blob = new Blob([text], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "layout-misterio-na-mansao.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch { /* segue para copiar */ }
    try {
      await navigator.clipboard.writeText(text);
      setMsg("✅ Layout exportado: arquivo baixado e código copiado. Cole ou importe em outro aparelho.");
    } catch {
      setImportText(text);
      setMsg("✅ Layout exportado no arquivo. O código também está na caixa de importar, para copiar.");
    }
  };
  const applyImport = (text: string) => {
    try {
      const parsed = JSON.parse(text);
      onChange(normalizeLayout(parsed));
      setMsg("✅ Layout importado na prévia. Toque em Salvar layout para valer no jogo.");
    } catch {
      setMsg("⚠️ Esse código não é um layout válido. Confira se copiou tudo.");
    }
  };
  const importFile = (file: File | null) => {
    if (!file) return;
    file.text().then(applyImport).catch(() => setMsg("⚠️ Não consegui ler esse arquivo."));
  };
  const resetAll = () => {
    if (!resetArmed) {
      setResetArmed(true);
      setMsg("Voltar ao padrão apaga suas cores e posições da prévia. Toque de novo para confirmar.");
      return;
    }
    setResetArmed(false);
    onChange(normalizeLayout(null));
    setMsg("↩️ Prévia no padrão. Toque em Salvar layout para valer no jogo.");
  };

  const fs = (px: number) => Math.round(px * cfg.textScale);
  const btnPad = `${Math.round(7 * cfg.buttonScale)}px ${Math.round(12 * cfg.buttonScale)}px`;

  const blockBox = (block: string, area: string, content: S, extra: S = {}) => (
    <div key={block}
      role="button" aria-label={`Bloco ${BLOCK_LABEL[block]} — arrastar para mover`}
      tabIndex={0}
      onPointerDown={startDrag(block)} onPointerMove={onDragMove}
      onPointerUp={endDrag} onPointerCancel={endDrag}
      onClick={() => setSelected(block)}
      className="layout-editor-block"
      style={{
        gridArea: area, touchAction: "none", cursor: "grab", position: "relative",
        transform: `translate(${cfg.offsets[block].x}px, ${cfg.offsets[block].y}px)`,
        outline: selected === block ? "3px solid var(--accent)" : "1px dashed color-mix(in srgb, var(--accent) 45%, transparent)",
        outlineOffset: 2, borderRadius: cfg.radius, minHeight: 0, minWidth: 0, overflow: "hidden",
        ...extra,
      }}>
      <span className="layout-editor-chip">{BLOCK_LABEL[block]}</span>
      {content}
      <span role="button" aria-label={`Mudar tamanho: ${BLOCK_LABEL[block]}`}
        onPointerDown={startResize(block)} onPointerMove={onDragMove}
        onPointerUp={endDrag} onPointerCancel={endDrag}
        className="layout-editor-handle" style={{ touchAction: "none" }}>⤡</span>
    </div>
  );

  const miniCard = (name: string, text: string, kind = "[Ação/Resposta]") => (
    <div className="layout-card" style={{
      flex: 1, minWidth: 0, padding: 5, textAlign: "left",
      transform: `scale(${(0.72 + cfg.handScale * 0.28) * cfg.card.scale})`, transformOrigin: "top left",
    }}>
      <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(10), lineHeight: 1.1 }}>{name}</p>
      <p style={{ fontSize: fs(9), lineHeight: 1.12, marginTop: 2 }}>{text}</p>
      <p style={{ fontSize: fs(8), fontWeight: 700, opacity: 0.7, marginTop: 3 }}>{kind}</p>
    </div>
  );

  const credRows = (
    <div style={{ display: "grid", gap: 4 }}>
      {[["Helena", "A Viúva Elegante", 6], ["Rafael", "O Padre Visitante", 4], ["Big3", "O Herdeiro Arrogante", 2]].map(([n, p, v]) => (
        <div key={n as string} style={{
          display: "flex", alignItems: "center", gap: 5, padding: "2px 7px",
          border: `2px solid ${v === 2 ? "#e0524a" : "var(--border)"}`,
          background: v === 2 ? "#3a1512" : "var(--surface)", borderRadius: cfg.radius,
        }}>
          <span aria-hidden style={{ fontSize: fs(12) }}>♟️</span>
          <span style={{ flex: 1, minWidth: 0, lineHeight: 1.1 }}>
            <strong style={{ display: "block", fontSize: fs(11) }}>{n}</strong>
            <em style={{ display: "block", fontSize: fs(9), color: "var(--dim)" }}>{p}</em>
          </span>
          <strong style={{ fontFamily: "var(--font-display)", fontSize: fs(14) }}>{v}</strong>
        </div>
      ))}
    </div>
  );

  const previewPartida = (
    <div style={{
      height: "100%", display: "grid", gap: 6, padding: 8,
      gridTemplateColumns: "minmax(0,1.9fr) minmax(0,1fr)",
      gridTemplateRows: "auto minmax(0,52fr) minmax(0,13fr) minmax(0,35fr)",
      gridTemplateAreas: `"header header" "board right" "board cardfull" "bottom cardfull"`,
    }}>
      {blockBox("header", "header", (
        <div style={{ display: "flex", gap: 6, alignItems: "center", padding: "4px 6px", background: "var(--surface)" }}>
          <span style={{ border: "1px solid var(--accent)", color: "var(--accent)", borderRadius: 8, padding: "2px 8px", fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(12), letterSpacing: 2 }}>SD22V</span>
          <span style={{ fontSize: fs(11) }}>Rodada 1/3 · 🔎 0/3</span>
          <span style={{ flex: 1 }} />
          <span style={{ background: "var(--accent)", color: "var(--on-accent)", borderRadius: 8, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(12) }}>🔄 Voltar</span>
          <span style={{ border: "1px solid var(--border)", background: "var(--surface2)", borderRadius: 8, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(12) }}>☰ Menu</span>
          <span style={{ border: "2px solid var(--blood)", borderRadius: 8, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(12) }}>Sair</span>
        </div>
      ))}
      {blockBox("board", "board", (
        <div style={{ position: "relative", height: "100%", minHeight: 100 }}>
          <MansionBoardArt tiles={houses.map((h: S) => ({ c: h.c, r: h.r, room: roomOfCell(h.c, h.r), off: !!h.off }))} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: `${Math.max(1, cfg.board.radius / 8)}px solid var(--board-border)`, borderRadius: "var(--board-radius)" }} />
          <span aria-hidden style={{ position: "absolute", left: "42%", top: "36%", fontSize: Math.round(26 * cfg.pawnScale), textShadow: `0 0 3px var(--pawn-outline), 0 2px 2px rgba(0,0,0,.6)` }}>♟️</span>
          <span style={{ position: "absolute", left: 6, bottom: 6, background: "var(--accent)", color: "var(--on-accent)", borderRadius: 8, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(11) }}>🎯 Focar no meu personagem</span>
        </div>
      ))}
      {blockBox("action", "right", (
        <div style={{ padding: 8, background: "var(--surface)", height: "100%", overflow: "hidden" }}>
          <p style={{ fontFamily: "var(--font-display)", fontSize: fs(10), letterSpacing: 2, color: "var(--accent)", fontWeight: 900 }}>DISCUSSÃO DA MESA</p>
          <p style={{ fontSize: fs(14), fontWeight: 700, lineHeight: 1.2 }}>Use 1 carta de Resposta ou passe.</p>
          <p style={{ fontFamily: "var(--font-display)", fontSize: fs(10), letterSpacing: 2, color: "var(--accent)", fontWeight: 900, marginTop: 7 }}>{cfg.texts.credTitle}</p>
          <div style={{ marginTop: 4 }}>{credRows}</div>
        </div>
      ))}
      <div style={{ gridArea: "bottom", display: "flex", gap: 8, alignItems: "stretch", minHeight: 0 }}>
        <span aria-hidden style={{ flex: "0 0 auto", width: 74, height: 74, alignSelf: "center", borderRadius: "50%", border: "3px solid var(--accent)", background: "radial-gradient(circle at 50% 35%, #2c2110, #120b05 78%)", display: "grid", placeItems: "center", fontSize: 34 }}>🎭</span>
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
          <p style={{ background: "linear-gradient(to right,#5c1611,#3d0f0c)", border: "2px solid #9e2b25", color: "#f6ddd6", borderRadius: 10, padding: "7px 10px", fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(11), letterSpacing: 2 }}>🔎 PROVAS</p>
          <div style={{ display: "flex", gap: 6, flex: 1 }}>
            {["DESTRU…", "TROCA …", "INTUIÇ…"].map((n, i) => (
              <span key={n} className="layout-card" style={{ flex: 1, padding: "7px 9px", borderRadius: 10, outline: i === 0 ? "3px solid #22c55e" : "none" }}>
                <strong style={{ display: "block", fontFamily: "var(--font-display)", fontSize: fs(13) }}>{n} ⚔️</strong>
                <span style={{ fontSize: fs(11), fontWeight: 700, color: "#1d6b3a" }}>minhas cartas</span>
              </span>
            ))}
          </div>
        </div>
      </div>
      <div style={{ gridArea: "cardfull", display: "flex", alignItems: "center", gap: 4, background: "linear-gradient(to bottom,#14532d,#0b3520)", border: "2px solid #22c55e", borderRadius: 14, padding: 8, minHeight: 0 }}>
        <span aria-hidden style={{ color: "#4ade80", fontSize: 30, fontWeight: 900 }}>‹</span>
        <div className="layout-card" style={{ flex: 1, textAlign: "center", padding: "12px 10px", borderRadius: 12 }}>
          <p aria-hidden style={{ fontSize: fs(16) }}>⚔️🛡️</p>
          <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(17), lineHeight: 1.1 }}>Destruição de Prova</p>
          <p style={{ fontSize: fs(12), marginTop: 5 }}>Aqui fica a carta inteira e o que ela faz.</p>
        </div>
        <span aria-hidden style={{ color: "#4ade80", fontSize: 30, fontWeight: 900 }}>›</span>
      </div>
    </div>
  );

  const previewInicial = (
    <div style={{ height: "100%", display: "grid", gridTemplateColumns: "1fr 1.1fr", gap: 10, padding: 10 }}>
      <div style={{ position: "relative", borderRadius: cfg.radius, overflow: "hidden", minHeight: 140 }}>
        <img src={images.mansao} alt="" draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
        <div style={{ position: "absolute", insetInline: 0, bottom: 8, textAlign: "center", paddingInline: 8 }}>
          <p aria-hidden style={{ fontSize: fs(18) }}>🕯️</p>
          <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: Math.round(fs(24) * cfg.titleScale), lineHeight: 1.05, color: "#efe3c8", textShadow: "0 2px 8px #000" }}>{cfg.texts.title}</p>
          <p style={{ fontStyle: "italic", fontSize: fs(13), color: "var(--dim)" }}>{cfg.texts.subtitle}</p>
        </div>
      </div>
      <div style={{ alignSelf: "center", display: "grid", gap: 8 }}>
        <label style={{ display: "grid", gap: 3 }}>
          <span style={{ fontFamily: "var(--font-display)", fontSize: fs(11), letterSpacing: 2, color: "var(--accent)", fontWeight: 900 }}>SEU NOME</span>
          <span style={{ border: "1px solid var(--border)", background: "var(--surface)", borderRadius: cfg.radius, padding: "10px 12px", fontSize: fs(15) }}>Yuri</span>
        </label>
        <span style={{ textAlign: "center", background: "var(--accent)", color: "var(--on-accent)", borderRadius: cfg.radius, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(17) }}>{cfg.texts.create}</span>
        <div style={{ display: "flex", gap: 6 }}>
          <span style={{ flex: 1, textAlign: "center", border: "1px solid var(--border)", background: "var(--surface)", borderRadius: cfg.radius, padding: btnPad, fontFamily: "var(--font-display)", letterSpacing: 3, fontSize: fs(13) }}>CÓDIGO</span>
          <span style={{ border: "1px solid var(--accent)", color: "var(--accent)", borderRadius: cfg.radius, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(13) }}>{cfg.texts.enter}</span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6 }}>
          {["📺 TV", "❓ Como jogar", "🛠️ Modo Desenvolvedor Visual"].map((b) => (
            <span key={b} style={{ textAlign: "center", border: "1px solid var(--border)", background: "var(--surface)", borderRadius: cfg.radius, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 700, fontSize: fs(11) }}>{b}</span>
          ))}
        </div>
      </div>
    </div>
  );

  const previewSala = (
    <div style={{ height: "100%", display: "grid", gridTemplateColumns: "1.08fr .92fr", gap: 10, padding: 10 }}>
      <div style={{ display: "grid", gap: 7, alignContent: "start" }}>
        <div style={{ position: "relative", borderRadius: cfg.radius, overflow: "hidden", height: 92 }}>
          <MansionBoardArt slice style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
          <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,.45)", display: "grid", placeItems: "center", textAlign: "center" }}>
            <div>
              <p style={{ fontFamily: "var(--font-display)", fontSize: fs(11), letterSpacing: 3, color: "#efe3c8" }}>CÓDIGO DA MESA</p>
              <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(38), letterSpacing: 6, color: "var(--accent)", lineHeight: 1 }}>SD22V</p>
            </div>
          </div>
        </div>
        <p style={{ textAlign: "center", fontSize: fs(14) }}><strong>2 na mesa</strong> — faltam 2 para começar (mínimo 4)</p>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
          <span style={{ textAlign: "center", background: "var(--accent)", color: "var(--on-accent)", borderRadius: cfg.radius, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(13) }}>🔗 Copiar link da sala</span>
          <span style={{ textAlign: "center", border: "1px solid var(--emerald)", color: "#7fc8a4", borderRadius: cfg.radius, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(13) }}>💬 WhatsApp</span>
        </div>
        <span style={{ textAlign: "center", border: "2px solid var(--accent)", color: "var(--accent)", borderRadius: cfg.radius, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(13) }}>📺 Copiar link da TV como mesa</span>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6 }}>
          <span style={{ textAlign: "center", border: "2px solid var(--emerald)", color: "#7fc8a4", borderRadius: cfg.radius, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(12) }}>🤖 Robô</span>
          <span style={{ textAlign: "center", background: "var(--accent)", color: "var(--on-accent)", borderRadius: cfg.radius, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(12) }}>▶️ Iniciar</span>
          <span style={{ textAlign: "center", border: "2px solid var(--accent)", color: "var(--accent)", borderRadius: cfg.radius, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(12) }}>🤖 Completar</span>
        </div>
      </div>
      <div>
        <p style={{ fontFamily: "var(--font-display)", fontSize: fs(11), letterSpacing: 2, color: "var(--accent)", fontWeight: 900 }}>NA MESA (2/8)</p>
        <div style={{ display: "grid", gap: 6, marginTop: 6 }}>
          {[["Yuri", "abriu a mesa"], ["Maria", ""]].map(([n, s]) => (
            <div key={n} style={{ display: "flex", gap: 8, alignItems: "center", border: "1px solid var(--border)", background: "var(--surface)", borderRadius: cfg.radius, padding: "7px 10px" }}>
              <span aria-hidden style={{ fontSize: Math.round(20 * cfg.pawnScale) }}>♟️</span>
              <span style={{ fontSize: fs(15) }}>{n} {s && <em style={{ color: "var(--accent)", fontSize: fs(12) }}>· {s}</em>}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );

  const previewEvento = (
    <div style={{ height: "100%", display: "grid", placeItems: "center", padding: 12, background: "radial-gradient(ellipse at center, #101a13, #040605 78%)" }}>
      <div style={{ width: "min(400px, 92%)", textAlign: "center" }}>
        <div className="layout-event-card" style={{ padding: "20px 22px" }}>
          <p style={{ fontFamily: "var(--font-display)", fontSize: fs(10), letterSpacing: 3, fontWeight: 700, opacity: 0.75 }}>🎴 EVENTO · PUXADO POR RAFAEL</p>
          <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(30), lineHeight: 1.08, marginTop: 6 }}>Voto de Confiança</p>
          <p style={{ fontStyle: "italic", fontSize: fs(15), marginTop: 10, opacity: 0.92 }}>
            O jogador de maior credibilidade pega uma carta de Ação de outro jogador.
          </p>
          <p style={{ marginTop: 10, fontSize: fs(12), opacity: 0.85 }}>
            Antes: −1 de Credibilidade · −1 de Credibilidade
          </p>
        </div>
        <div style={{ display: "flex", gap: 14, marginTop: 14, alignItems: "center", justifyContent: "center" }}>
          <span style={{ background: "var(--accent)", color: "var(--on-accent)", borderRadius: 999, padding: "8px 22px", fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(13) }}>OK — todos viram</span>
          <span style={{ color: "var(--dim)", fontSize: fs(12), textDecoration: "underline" }}>sair</span>
        </div>
      </div>
    </div>
  );

  const dieMock = (value: number, size: number) => {
    const pips: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
    return (
      <div className="layout-die" style={{ width: size, height: size, display: "grid", gridTemplateColumns: "repeat(3,1fr)", gridTemplateRows: "repeat(3,1fr)", padding: size * 0.12 }}>
        {Array.from({ length: 9 }, (_, i) => (
          <span key={i} style={{ display: "grid", placeItems: "center" }}>
            {(pips[value] ?? []).includes(i) && <span className="layout-die-pip" style={{ width: `${Math.round(78 * cfg.die.pipScale)}%`, height: `${Math.round(78 * cfg.die.pipScale)}%` }} />}
          </span>
        ))}
      </div>
    );
  };

  const previewDado = (
    <div style={{ height: "100%", display: "grid", placeItems: "center", padding: 12, textAlign: "center",
      background: `color-mix(in srgb, ${cfg.die.sceneBg} ${cfg.die.sceneOpacity}%, transparent)` }}>
      <div>
        <p style={{ fontFamily: "var(--font-display)", fontSize: fs(12), letterSpacing: 3, color: "var(--accent)", fontWeight: 900 }}>🎲 DADOS DA MESA</p>
        <div style={{ display: "flex", gap: cfg.die.gap, justifyContent: "center", marginTop: 14,
          transform: `translate(${cfg.die.x}px, ${cfg.die.y}px)` }}>
          <div>{dieMock(5, Math.round(92 * cfg.die.size))}<p style={{ marginTop: 6, fontSize: fs(14) }}>Yuri: 5</p></div>
          <div>{dieMock(2, Math.round(92 * cfg.die.size))}<p style={{ marginTop: 6, fontSize: fs(14) }}>Helena: 2</p></div>
        </div>
        <p style={{ fontStyle: "italic", fontSize: fs(15), marginTop: 12 }}>Yuri tirou o maior dado e começa a rodada.</p>
        <span style={{ display: "inline-block", marginTop: 12, background: "var(--accent)", color: "var(--on-accent)", borderRadius: cfg.radius, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(14) }}>OK</span>
      </div>
    </div>
  );

  const previewInterrogacao = (
    <div style={{ height: "100%", padding: 10, overflow: "hidden" }}>
      <div style={{ border: "2px solid var(--event-border)", borderRadius: cfg.radius + 6, background: "linear-gradient(var(--event-bg1), var(--event-bg2))", padding: 10, height: "100%", overflow: "hidden" }}>
        <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(16), color: "var(--house-color)" }}>🕵️ SALA DE INTERROGAÇÃO</p>
        <div style={{ display: "flex", gap: 12, marginTop: 8 }}>
          <div style={{ textAlign: "center", flexShrink: 0 }}>
            <img src={images.detetive} alt="" draggable={false} style={{ width: 104, height: 130, objectFit: "cover", borderRadius: cfg.radius }} />
            <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(13), marginTop: 4 }}>Yuri</p>
            <p style={{ fontSize: fs(11), color: "var(--dim)" }}>🕵️ O Detetive</p>
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ background: "var(--card-bg1)", color: "var(--card-text)", borderRadius: cfg.card.radius, padding: "10px 12px" }}>
              <p style={{ fontFamily: "var(--font-display)", fontSize: fs(10), letterSpacing: 2, fontWeight: 900, opacity: 0.75 }}>OLHANDO PARA HELENA · A VIÚVA ELEGANTE</p>
              <p style={{ fontWeight: 600, fontSize: fs(16), lineHeight: 1.25, marginTop: 3 }}>“Onde você estava quando a luz apagou na Biblioteca?”</p>
            </div>
            <div className="layout-detective-card" style={{ marginTop: 10, padding: "10px 14px", textAlign: "center" }}>
              <p style={{ fontFamily: "var(--font-display)", fontSize: fs(10), letterSpacing: 2, fontWeight: 900, opacity: 0.75 }}>🟩 CARTA VERDE DO BARALHO DO DETETIVE — VALENDO</p>
              <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(20) }}>Pergunta Direta</p>
              <p style={{ fontSize: fs(13) }}>Responda sem rodeio ou perca 1 de credibilidade.</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  const previewVotacao = (
    <div style={{ height: "100%", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, padding: 12 }}>
      <div>
        <p style={{ fontFamily: "var(--font-display)", fontSize: fs(11), letterSpacing: 2, color: "var(--accent)", fontWeight: 900 }}>{cfg.texts.credTitle}</p>
        <div style={{ marginTop: 6 }}>{credRows}</div>
        <p style={{ fontSize: fs(12), color: "#f0b8b0", marginTop: 8 }}>Vermelho = risco de prisão no final.</p>
      </div>
      <div style={{ border: "1px solid var(--accent)", background: "var(--surface)", borderRadius: cfg.radius, padding: 12, alignSelf: "start" }}>
        <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, color: "var(--accent)", fontSize: fs(14) }}>🗳️ SEU VOTO — FALE O PORQUÊ</p>
        <p style={{ border: "1px solid var(--border)", background: "var(--bg)", borderRadius: cfg.radius, padding: "9px 11px", fontSize: fs(14), marginTop: 8 }}>Quem é o Assassino?</p>
        <p style={{ border: "1px solid var(--border)", background: "var(--bg)", borderRadius: cfg.radius, padding: "9px 11px", fontSize: fs(14), marginTop: 6, color: "var(--dim)" }}>Porque… (use provas e cartas)</p>
        <span style={{ display: "block", textAlign: "center", marginTop: 9, background: "var(--accent)", color: "var(--on-accent)", borderRadius: cfg.radius, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(15) }}>Votar</span>
        <p style={{ fontStyle: "italic", fontSize: fs(12), color: "var(--dim)", marginTop: 7 }}>A mesa vota livre, mas o Detetive prende quem tiver menos credibilidade.</p>
      </div>
    </div>
  );

  const previewConversa = (
    <div style={{ height: "100%", display: "grid", gridTemplateColumns: "1.15fr .85fr", gap: 12, padding: 12 }}>
      <div>
        <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(15) }}>💬 Conversa da mesa</p>
        <div style={{ display: "grid", gap: 6, marginTop: 7 }}>
          <div style={{ background: "var(--surface2)", borderRadius: cfg.radius, padding: "7px 10px" }}>
            <p style={{ fontSize: fs(12), fontWeight: 700, color: "#e0524a" }}>Helena · A Viúva Elegante</p>
            <p style={{ fontSize: fs(14) }}>Eu estava no Salão do Piano, podem conferir.</p>
          </div>
          <div style={{ border: "1px solid var(--accent)", background: "var(--surface)", borderRadius: cfg.radius, padding: "7px 10px" }}>
            <p style={{ fontSize: fs(12), fontWeight: 700 }}>🎩 Detetive (mestre da mesa)</p>
            <p style={{ fontSize: fs(14) }}>A mansão guarda o que cada um fez…</p>
          </div>
          <p style={{ fontSize: fs(13), color: "var(--dim)" }}>📖 <strong>Biografia:</strong> R1 — Helena entrou na Biblioteca e achou uma pista.</p>
          <p style={{ fontSize: fs(13), color: "var(--dim)" }}>❓ <strong>Como jogar:</strong> um é o Detetive, um é o Assassino secreto…</p>
        </div>
      </div>
      <div>
        <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(15) }}>☰ Menu da mesa</p>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, marginTop: 7 }}>
          {["💬 Conversa", "📖 Biografia", "❓ Como jogar", "📺 TV", "✉️ Convidar", "🛠️ Modo Desenvolvedor Visual"].map((b) => (
            <span key={b} style={{
              textAlign: "center", border: b.includes("Desenvolvedor") ? "2px solid var(--accent)" : "1px solid var(--border)",
              color: b.includes("Desenvolvedor") ? "var(--accent)" : "var(--text)",
              background: "var(--surface)", borderRadius: cfg.radius, padding: btnPad,
              fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(12),
            }}>{b}</span>
          ))}
        </div>
        <div className="layout-identity-card" style={{ marginTop: 10, padding: "9px 12px" }}>
          <p style={{ fontFamily: "var(--font-display)", fontSize: fs(10), letterSpacing: 2, color: "var(--accent)", fontWeight: 900 }}>SUA IDENTIDADE SECRETA</p>
          <p style={{ fontSize: fs(15), fontWeight: 700 }}>🎭 Carta virada — só você vê</p>
        </div>
      </div>
    </div>
  );

  const previewTv = (
    <div style={{ height: "100%", display: "grid", gridTemplateColumns: "1.15fr .85fr", gap: 10, padding: 10 }}>
      <div style={{ position: "relative", borderRadius: "var(--board-radius)", overflow: "hidden", border: "2px solid var(--board-border)", minHeight: 140 }}>
        <MansionBoardArt slice style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
        <span aria-hidden style={{ position: "absolute", left: "44%", top: "38%", fontSize: Math.round(30 * cfg.pawnScale) }}>♟️</span>
        <span aria-hidden style={{ position: "absolute", left: "62%", top: "58%", fontSize: Math.round(30 * cfg.pawnScale) }}>♟️</span>
      </div>
      <div>
        <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(16) }}>📺 Tela da mesa · SD22V</p>
        <p style={{ background: "var(--surface)", borderRadius: cfg.radius, padding: "8px 11px", fontSize: fs(14), marginTop: 7 }}>
          Rodada 1/3 · 🔎 0/3 provas<br /><strong>Investigação</strong> — vez de <strong>Helena</strong>
        </p>
        <div style={{ marginTop: 8 }}>{credRows}</div>
        <div className="layout-event-card" style={{ marginTop: 9, padding: "9px 12px", textAlign: "center" }}>
          <p style={{ fontFamily: "var(--font-display)", fontSize: fs(10), letterSpacing: 2, fontWeight: 900 }}>🎴 EVENTO</p>
          <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(18) }}>Voto de Confiança</p>
        </div>
        <p style={{ fontStyle: "italic", fontSize: fs(12), color: "var(--dim)", marginTop: 7 }}>Cartas e identidades ficam só no celular de cada jogador.</p>
      </div>
    </div>
  );

  const previews: Record<string, S> = {
    partida: previewPartida, inicial: previewInicial, sala: previewSala,
    evento: previewEvento, dado: previewDado, interrogacao: previewInterrogacao,
    votacao: previewVotacao, conversa: previewConversa, tv: previewTv, casas: previewCasas,
  };

  const slider = (label: string, value: number, min: number, max: number, step: number,
    onVal: (v: number) => void, format: (v: number) => string = (v) => String(Math.round(v))) => (
    <label className="layout-editor-row">
      <span>{label}</span>
      <input aria-label={label} type="range" min={min} max={max} step={step} value={value}
        onChange={(e) => onVal(Number(e.target.value))} />
      <strong>{format(value)}</strong>
    </label>
  );
  const colorRow = (label: string, value: string, onVal: (v: string) => void) => (
    <label className="layout-editor-row">
      <span>{label}</span>
      <input aria-label={label} type="color" value={value} onChange={(e) => onVal(e.target.value)} />
      <strong style={{ textTransform: "uppercase" }}>{value}</strong>
    </label>
  );
  const cardControls = (title: string, key: string) => (
    <fieldset className="layout-editor-group">
      <legend>{title}</legend>
      {colorRow(`${title}: fundo de cima`, cfg[key].bg1, (v) => setNested(key, { bg1: v }))}
      {colorRow(`${title}: fundo de baixo`, cfg[key].bg2, (v) => setNested(key, { bg2: v }))}
      {colorRow(`${title}: borda`, cfg[key].border, (v) => setNested(key, { border: v }))}
      {colorRow(`${title}: texto`, cfg[key].text, (v) => setNested(key, { text: v }))}
      {slider(`${title}: cantos`, cfg[key].radius, 0, 40, 1, (v) => setNested(key, { radius: v }), (v) => `${Math.round(v)}px`)}
      {slider(`${title}: grossura da borda`, cfg[key].borderWidth, 0, 8, 0.5, (v) => setNested(key, { borderWidth: v }), (v) => `${v}px`)}
      {slider(`Tamanho específico: ${title.toLowerCase()}`, cfg[key].scale, 0.6, 1.6, 0.01, (v) => setNested(key, { scale: v }), (v) => `${Math.round(v * 100)}%`)}
    </fieldset>
  );

  return (
    <div className="layout-editor" role="dialog" aria-modal="true" aria-label="Modo Desenvolvedor Visual">
      <header className="layout-editor-header">
        <h2>🛠️ Modo Desenvolvedor Visual</h2>
        <span className="layout-editor-hint">Clique num bloco, arraste para mover, puxe o canto ⤡ para mudar o tamanho.</span>
        <span style={{ flex: 1 }} />
        <button type="button" aria-pressed={brushOn} onClick={() => setBrushOn(!brushOn)}
          className={`layout-editor-btn ${brushOn ? "layout-editor-btn-main" : "layout-editor-btn-ghost"}`}>
          ✏️ Pincel de anotações
        </button>
        <button type="button" onClick={resetAll}
          className="layout-editor-btn layout-editor-btn-ghost">
          {resetArmed ? "↩️ Confirmar padrão" : "↩️ Voltar ao padrão"}
        </button>
        <button type="button" onClick={onSave} className="layout-editor-btn layout-editor-btn-main">
          💾 Salvar layout
        </button>
        <button type="button" onClick={onClose} aria-label="Fechar editor"
          className="layout-editor-btn layout-editor-btn-ghost">✕ Fechar</button>
      </header>

      <div className="layout-editor-screens" role="tablist" aria-label="Tela da prévia">
        {SCREENS.map((s) => (
          <button key={s.id} type="button" role="tab" aria-selected={screen === s.id}
            onClick={() => { setScreen(s.id); if (s.id === "casas") setTab("casas"); }}
            className={`layout-editor-screen-btn ${screen === s.id ? "is-on" : ""}`}>{s.label}</button>
        ))}
      </div>

      {brushOn && (
        <div className="layout-editor-brush" aria-label="Ferramentas do pincel de anotações">
          <span className="layout-editor-brush-label">✏️ Desenhe sobre a prévia marcando o que precisa mudar:</span>
          {["#ff3b30", "#ffd60a", "#34c759", "#0a84ff", "#ffffff", "#000000"].map((c) => (
            <button key={c} type="button" aria-label={`Cor do pincel ${c}`} aria-pressed={!erasing && brushColor === c}
              onClick={() => { setBrushColor(c); setErasing(false); }}
              className="layout-editor-swatch"
              style={{ background: c, outline: !erasing && brushColor === c ? "3px solid var(--accent)" : "1px solid var(--border)" }} />
          ))}
          <input aria-label="Outra cor do pincel" type="color" value={brushColor}
            onChange={(e) => { setBrushColor(e.target.value); setErasing(false); }} />
          <label className="layout-editor-brush-width">
            Grossura
            <input aria-label="Grossura do pincel" type="range" min={2} max={18} step={1} value={brushWidth}
              onChange={(e) => setBrushWidth(Number(e.target.value))} />
          </label>
          <button type="button" aria-pressed={erasing} onClick={() => setErasing(!erasing)}
            className={`layout-editor-screen-btn ${erasing ? "is-on" : ""}`}>🧽 Borracha</button>
          <button type="button" disabled={!strokes.length}
            onClick={() => setScreenNotes({ strokes: strokes.slice(0, -1) })}
            className="layout-editor-screen-btn">↩️ Desfazer</button>
          <button type="button" disabled={!strokes.length}
            onClick={() => setScreenNotes({ strokes: [] })}
            className="layout-editor-screen-btn">🗑️ Limpar</button>
          <input aria-label="O que precisa mudar (texto da anotação)" value={noteText} maxLength={220}
            onChange={(e) => setScreenNotes({ text: e.target.value })}
            placeholder="Escreva o que precisa mudar…"
            className="layout-editor-brush-note" />
          <button type="button" onClick={exportAnnotation}
            className="layout-editor-btn layout-editor-btn-main">⬇️ Salvar anotação (imagem)</button>
        </div>
      )}

      <div className="layout-editor-body">
        <aside className="layout-editor-controls">
          <div className="layout-editor-tabs" role="tablist" aria-label="Parte para editar">
            {[
              ["blocos", "🧩 Blocos"], ["cores", "🎨 Cores"], ["cartas", "🎴 Cartas"], ["dado", "🎲 Cena do dado"],
              ["pecas", "♟️ Peões e casas"], ["casas", "🏠 Casas do campo"], ["textos", "🔤 Fontes e textos"],
            ].map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id}
                onClick={() => { setTab(id ?? "blocos"); if (id === "casas") setScreen("casas"); }}
                className={`layout-editor-screen-btn ${tab === id ? "is-on" : ""}`}>{label}</button>
            ))}
          </div>

          {tab === "blocos" && (
            <div>
              <p className="layout-editor-note">
                Bloco selecionado: <strong>{BLOCK_LABEL[selected]}</strong>. Arraste na prévia da Partida
                ou use as setas. Puxar o canto ⤡ muda o tamanho.
              </p>
              <div className="layout-editor-nudge" aria-label="Mover bloco selecionado">
                <button type="button" aria-label="Mover bloco para cima"
                  onClick={() => setOffset(selected, cfg.offsets[selected].x, cfg.offsets[selected].y - 6)}>↑</button>
                <button type="button" aria-label="Mover bloco para a esquerda"
                  onClick={() => setOffset(selected, cfg.offsets[selected].x - 6, cfg.offsets[selected].y)}>←</button>
                <button type="button" aria-label="Centralizar blocos"
                  onClick={() => set({ offsets: DEFAULT_LAYOUT.offsets })}>◎</button>
                <button type="button" aria-label="Mover bloco para a direita"
                  onClick={() => setOffset(selected, cfg.offsets[selected].x + 6, cfg.offsets[selected].y)}>→</button>
                <button type="button" aria-label="Mover bloco para baixo"
                  onClick={() => setOffset(selected, cfg.offsets[selected].x, cfg.offsets[selected].y + 6)}>↓</button>
              </div>
              {slider("Largura do mapa", cfg.mapWidth, 34, 72, 1, (v) => set({ mapWidth: v }), (v) => `${Math.round(v)}%`)}
              {slider("Altura da ação da vez", cfg.actionHeight, 26, 72, 1, (v) => set({ actionHeight: v }), (v) => `${Math.round(v)}%`)}
              {slider("Tamanho do texto", cfg.textScale, 0.8, 1.35, 0.01, (v) => set({ textScale: v }), (v) => `${Math.round(v * 100)}%`)}
              {slider("Tamanho dos botões", cfg.buttonScale, 0.8, 1.5, 0.01, (v) => set({ buttonScale: v }), (v) => `${Math.round(v * 100)}%`)}
              {slider("Cantos arredondados", cfg.radius, 0, 30, 1, (v) => set({ radius: v }), (v) => `${Math.round(v)}px`)}
              {slider("Tamanho das cartas da mão", cfg.handScale, 0.75, 1.6, 0.01, (v) => set({ handScale: v }), (v) => `${Math.round(v * 100)}%`)}
              <div className="layout-editor-toggle-row">
                <button type="button" aria-pressed={cfg.mapSide === "left"} onClick={() => set({ mapSide: "left" })}
                  className={`layout-editor-screen-btn ${cfg.mapSide === "left" ? "is-on" : ""}`}>🗺️ Mapa à esquerda</button>
                <button type="button" aria-pressed={cfg.mapSide === "right"} onClick={() => set({ mapSide: "right" })}
                  className={`layout-editor-screen-btn ${cfg.mapSide === "right" ? "is-on" : ""}`}>Mapa à direita 🗺️</button>
              </div>
              <div className="layout-editor-toggle-row">
                <button type="button" aria-pressed={!cfg.actionBottom} onClick={() => set({ actionBottom: false })}
                  className={`layout-editor-screen-btn ${!cfg.actionBottom ? "is-on" : ""}`}>Ação em cima</button>
                <button type="button" aria-pressed={cfg.actionBottom} onClick={() => set({ actionBottom: true })}
                  className={`layout-editor-screen-btn ${cfg.actionBottom ? "is-on" : ""}`}>Ação embaixo</button>
              </div>
            </div>
          )}

          {tab === "cores" && (
            <div>
              <fieldset className="layout-editor-group">
                <legend>Temas prontos</legend>
                <div className="layout-editor-presets">
                  {PRESETS.map((p) => (
                    <button key={p.name} type="button"
                      onClick={() => set({
                        colors: p.colors,
                        ...(p.eventCard ? { eventCard: p.eventCard } : {}),
                      })}
                      className="layout-editor-screen-btn">{p.name}</button>
                  ))}
                </div>
              </fieldset>
              {colorRow("Fundo do jogo", cfg.colors.bg, (v) => setNested("colors", { bg: v }))}
              {colorRow("Painéis", cfg.colors.surface, (v) => setNested("colors", { surface: v }))}
              {colorRow("Painéis claros", cfg.colors.surface2, (v) => setNested("colors", { surface2: v }))}
              {colorRow("Texto", cfg.colors.text, (v) => setNested("colors", { text: v }))}
              {colorRow("Texto apagado", cfg.colors.dim, (v) => setNested("colors", { dim: v }))}
              {colorRow("Bordas", cfg.colors.border, (v) => setNested("colors", { border: v }))}
              {colorRow("Dourado / botões principais", cfg.colors.accent, (v) => setNested("colors", { accent: v }))}
              {colorRow("Verde", cfg.colors.emerald, (v) => setNested("colors", { emerald: v }))}
              {colorRow("Vermelho", cfg.colors.blood, (v) => setNested("colors", { blood: v }))}
              {colorRow("Borda do mapa", cfg.board.border, (v) => setNested("board", { border: v }))}
              {slider("Cantos do mapa", cfg.board.radius, 0, 40, 1, (v) => setNested("board", { radius: v }), (v) => `${Math.round(v)}px`)}
              {slider("Grossura da borda do mapa", cfg.board.borderWidth, 0, 8, 0.5, (v) => setNested("board", { borderWidth: v }), (v) => `${v}px`)}
            </div>
          )}

          {tab === "cartas" && (
            <div>
              {cardControls("Carta da mão", "card")}
              {cardControls("Carta de Evento", "eventCard")}
              {cardControls("Carta do Detetive", "detectiveCard")}
              {cardControls("Carta de identidade", "identityCard")}
              <p className="layout-editor-note">Cada tipo de carta tem o seu tamanho específico — mexa num sem mexer nos outros. Veja na prévia da tela de cada carta.</p>
            </div>
          )}

          {tab === "dado" && (
            <div>
              <p className="layout-editor-note">Cena do dado sozinha: tamanho, posição na tela, cores e o fundo da cena. Veja na prévia 🎲 Dado.</p>
              <fieldset className="layout-editor-group">
                <legend>Tamanho e posição da cena</legend>
                {slider("Tamanho dos dados", cfg.die.size, 0.55, 1.9, 0.01, (v) => setNested("die", { size: v }), (v) => `${Math.round(v * 100)}%`)}
                {slider("Posição: para os lados", cfg.die.x, -160, 160, 2, (v) => setNested("die", { x: v }), (v) => `${Math.round(v)}px`)}
                {slider("Posição: para cima/baixo", cfg.die.y, -160, 160, 2, (v) => setNested("die", { y: v }), (v) => `${Math.round(v)}px`)}
                {slider("Espaço entre os dados", cfg.die.gap, 4, 64, 1, (v) => setNested("die", { gap: v }), (v) => `${Math.round(v)}px`)}
                <div className="layout-editor-nudge" aria-label="Mover a cena do dado">
                  <button type="button" aria-label="Cena do dado para cima" onClick={() => setNested("die", { y: cfg.die.y - 10 })}>↑</button>
                  <button type="button" aria-label="Cena do dado para a esquerda" onClick={() => setNested("die", { x: cfg.die.x - 10 })}>←</button>
                  <button type="button" aria-label="Centralizar cena do dado" onClick={() => setNested("die", { x: 0, y: 0 })}>◎</button>
                  <button type="button" aria-label="Cena do dado para a direita" onClick={() => setNested("die", { x: cfg.die.x + 10 })}>→</button>
                  <button type="button" aria-label="Cena do dado para baixo" onClick={() => setNested("die", { y: cfg.die.y + 10 })}>↓</button>
                </div>
              </fieldset>
              <fieldset className="layout-editor-group">
                <legend>Cores do dado</legend>
                {colorRow("Dado: fundo", cfg.die.bg, (v) => setNested("die", { bg: v }))}
                {colorRow("Dado: bolinhas", cfg.die.pip, (v) => setNested("die", { pip: v }))}
                {colorRow("Dado: borda", cfg.die.border, (v) => setNested("die", { border: v }))}
                {slider("Dado: cantos", cfg.die.radius, 0, 50, 1, (v) => setNested("die", { radius: v }), (v) => `${Math.round(v)}%`)}
                {slider("Dado: grossura da borda", cfg.die.borderWidth, 0, 8, 0.5, (v) => setNested("die", { borderWidth: v }), (v) => `${v}px`)}
                {slider("Dado: tamanho das bolinhas", cfg.die.pipScale, 0.5, 1.35, 0.01, (v) => setNested("die", { pipScale: v }), (v) => `${Math.round(v * 100)}%`)}
              </fieldset>
              <fieldset className="layout-editor-group">
                <legend>Fundo da cena</legend>
                {colorRow("Cor do fundo da cena", cfg.die.sceneBg, (v) => setNested("die", { sceneBg: v }))}
                {slider("Escurecer o fundo", cfg.die.sceneOpacity, 0, 100, 1, (v) => setNested("die", { sceneOpacity: v }), (v) => `${Math.round(v)}%`)}
              </fieldset>
            </div>
          )}

          {tab === "pecas" && (
            <div>
              {slider("Tamanho dos peões", cfg.pawnScale, 0.6, 1.8, 0.01, (v) => set({ pawnScale: v }), (v) => `${Math.round(v * 100)}%`)}
              {colorRow("Contorno dos peões", cfg.pawn.outline, (v) => setNested("pawn", { outline: v }))}
              {slider("Grossura do contorno dos peões", cfg.pawn.outlineWidth, 0, 5, 0.1, (v) => setNested("pawn", { outlineWidth: v }), (v) => `${v.toFixed(1)}px`)}
              {colorRow("Destaque da casa (contorno)", cfg.house.color, (v) => setNested("house", { color: v }))}
              {colorRow("Destaque de outro cômodo", cfg.house.roomColor, (v) => setNested("house", { roomColor: v }))}
              {colorRow("Pino da pista escondida", cfg.house.clueColor, (v) => setNested("house", { clueColor: v }))}
              {slider("Grossura do contorno das casas", cfg.house.width, 1, 5, 0.1, (v) => setNested("house", { width: v }), (v) => `${v.toFixed(1)}px`)}
              {slider("Cantos do destaque das casas", cfg.house.radius, 0, 50, 1, (v) => setNested("house", { radius: v }), (v) => `${Math.round(v)}%`)}
              <p className="layout-editor-note">O destaque continua só o contorno transparente da casa marrom — nunca tampa o mapa.</p>
            </div>
          )}

          {tab === "casas" && (
            <div>
              <p className="layout-editor-note">
                <strong>Editor de casas:</strong> mexa nos quadrados do campo na prévia.
                {cfg.houses ? " Campo editado." : " Campo do desenho padrão."}
              </p>
              <div className="layout-editor-toggle-row house-tools" role="group" aria-label="Ferramenta do editor de casas">
                {[
                  ["mover", "✋ Mover casa"], ["adicionar", "➕ Adicionar casa"],
                  ["remover", "🗑️ Remover casa"], ["caminho", "🔀 Ligar/desligar caminho"],
                ].map(([id, label]) => (
                  <button key={id} type="button" aria-pressed={houseTool === id}
                    onClick={() => { setHouseTool(id ?? "mover"); setScreen("casas"); }}
                    className={`layout-editor-screen-btn ${houseTool === id ? "is-on" : ""}`}>{label}</button>
                ))}
              </div>
              <p className="layout-editor-note">
                {houseTool === "mover" && "Arraste uma casa marrom para um quadrado vazio, ou toque nela e depois no destino. As setas movem a casa selecionada."}
                {houseTool === "adicionar" && "Toque num quadrado vazio (com +) para criar uma casa nova ali."}
                {houseTool === "remover" && "Toque numa casa para apagar ela do campo."}
                {houseTool === "caminho" && "Toque numa casa para desligar o caminho (X vermelho: o peão não pisa nem atravessa). Toque de novo para ligar."}
              </p>
              <div className="layout-editor-nudge" aria-label="Mover casa selecionada">
                <button type="button" aria-label="Mover casa selecionada para cima" onClick={() => moveSelectedHouse(0, -1)}>↑</button>
                <button type="button" aria-label="Mover casa selecionada para a esquerda" onClick={() => moveSelectedHouse(-1, 0)}>←</button>
                <button type="button" aria-label="Mover casa selecionada para a direita" onClick={() => moveSelectedHouse(1, 0)}>→</button>
                <button type="button" aria-label="Mover casa selecionada para baixo" onClick={() => moveSelectedHouse(0, 1)}>↓</button>
              </div>
              <p className="layout-editor-note" role="status">
                {houses.length} casas no campo · {housesOn.length} ligadas
                {housesOff ? ` · ${housesOff} desligada(s)` : ""}
                {houseComponents > 1
                  ? ` · ⚠️ caminho dividido em ${houseComponents} pedaços: tem casa que o peão não alcança andando.`
                  : " · ✅ caminho todo ligado, dá para andar pela mansão inteira."}
              </p>
              {houseMsg && <p role="status" className="layout-editor-msg">{houseMsg}</p>}
              <div className="layout-editor-toggle-row">
                <button type="button" disabled={!houseHistory.length}
                  onClick={() => {
                    const prev = houseHistory[houseHistory.length - 1];
                    setHouseHistory(houseHistory.slice(0, -1));
                    if (prev) { set({ houses: prev }); setHouseMsg("Última mudança nas casas desfeita."); }
                  }}
                  className="layout-editor-btn layout-editor-btn-ghost">↩️ Desfazer casa</button>
                <button type="button" disabled={!cfg.houses}
                  onClick={() => {
                    setHouseHistory((prev) => [...prev.slice(-29), houses]);
                    setHouseMsg("Casas de volta ao desenho padrão. Toque em Salvar layout para valer no jogo.");
                    set({ houses: null });
                  }}
                  className="layout-editor-btn layout-editor-btn-ghost">🏠 Casas do desenho padrão</button>
              </div>
              <p className="layout-editor-note">
                Cada cômodo guarda pelo menos 1 casa ligada, para prova e peão sempre terem onde pisar.
                Depois de mexer, toque em <strong>💾 Salvar layout</strong> lá em cima.
              </p>
            </div>
          )}

          {tab === "textos" && (
            <div>
              <label className="layout-editor-row">
                <span>Fonte dos títulos</span>
                <select aria-label="Fonte dos títulos" value={cfg.displayFont}
                  onChange={(e) => set({ displayFont: e.target.value })}>
                  {DISPLAY_FONTS.map((f) => <option key={f} value={f}>{f}</option>)}
                </select>
              </label>
              <label className="layout-editor-row">
                <span>Fonte do texto</span>
                <select aria-label="Fonte do texto" value={cfg.bodyFont}
                  onChange={(e) => set({ bodyFont: e.target.value })}>
                  {BODY_FONTS.map((f) => <option key={f} value={f}>{f}</option>)}
                </select>
              </label>
              {slider("Tamanho do título do jogo", cfg.titleScale, 0.7, 1.7, 0.01, (v) => set({ titleScale: v }), (v) => `${Math.round(v * 100)}%`)}
              {([
                ["title", "Título do jogo", 40], ["subtitle", "Frase da tela inicial", 80],
                ["create", "Botão criar mesa", 30], ["enter", "Botão entrar", 20],
                ["credTitle", "Título da credibilidade", 30], ["handTitle", "Título da mão", 30],
              ] as const).map(([key, label, max]) => (
                <label key={key} className="layout-editor-text-row">
                  <span>{label}</span>
                  <input aria-label={label} value={cfg.texts[key]} maxLength={max}
                    onChange={(e) => setNested("texts", { [key]: e.target.value })} />
                </label>
              ))}
            </div>
          )}

          <fieldset className="layout-editor-group">
            <legend>Levar para outro aparelho</legend>
            <div className="layout-editor-toggle-row">
              <button type="button" onClick={exportLayout} className="layout-editor-btn layout-editor-btn-ghost">
                ⬇️ Exportar layout
              </button>
              <label className="layout-editor-btn layout-editor-btn-ghost" style={{ textAlign: "center", cursor: "pointer" }}>
                ⬆️ Importar arquivo
                <input aria-label="Importar arquivo de layout" type="file" accept=".json,application/json"
                  style={{ display: "none" }} onChange={(e) => importFile(e.target.files?.[0] ?? null)} />
              </label>
            </div>
            <label className="layout-editor-text-row">
              <span>Ou cole o código do layout</span>
              <textarea aria-label="Código do layout para importar" value={importText} rows={3}
                onChange={(e) => setImportText(e.target.value)}
                placeholder='{"colors": …}' />
            </label>
            <button type="button" onClick={() => applyImport(importText)}
              className="layout-editor-btn layout-editor-btn-ghost" style={{ width: "100%" }}>
              Importar layout
            </button>
            <p className="layout-editor-note">
              Salvar vale neste aparelho, no jogo todo — sem mexer na partida, na sala nem no link dos jogadores.
              Para outro aparelho ou para a TV, exporte aqui e importe lá.
            </p>
          </fieldset>
          {msg && <p role="status" className="layout-editor-msg">{msg}</p>}
        </aside>
        <div ref={previewRef} className="layout-editor-preview" aria-label={`Prévia ao vivo: ${SCREENS.find((s) => s.id === screen)?.label}`}>
          {previews[screen]}
          <canvas ref={canvasRef} role="img" aria-label="Anotações desenhadas sobre a prévia"
            onPointerDown={brushOn ? brushDown : undefined}
            onPointerMove={brushOn ? brushMove : undefined}
            onPointerUp={brushOn ? brushUp : undefined}
            onPointerCancel={brushOn ? brushUp : undefined}
            style={{
              position: "absolute", inset: 0, width: "100%", height: "100%", zIndex: 30,
              pointerEvents: brushOn ? "auto" : "none", touchAction: "none",
              cursor: brushOn ? "crosshair" : undefined,
            }} />
        </div>

      </div>
    </div>
  );
}
