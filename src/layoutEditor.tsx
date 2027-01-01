import { useEffect, useRef, useState } from "react";
import {
  MansionBoardArt, boardTileCells, connectHouses, normalizeRoomDefs, roomDefsOrDefault,
  roomOfCellInDefs, ROOM_NAMES, MAP_ASPECT, type RoomDef,
} from "./boardArt";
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
// Campo editado (casas + cômodos) salvo SEPARADO do layout
// (Yuri, 01/01): edição salva para sempre neste aparelho —
// atualizar o jogo/layout não apaga as casas que ele editou.
export const FIELD_STORAGE_KEY = "mansao-campo-salvo-v1";

export const DEFAULT_LAYOUT: S = {
  version: 2,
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
  // Blocos de cada etapa, separados (Yuri: clicar com o mouse,
  // arrastar para mover e puxar o canto para mudar o tamanho,
  // separado por todas as etapas): posição x/y e tamanho sx/sy
  // de cada bloco, por tela. Mexer numa etapa não mexe nas outras.
  blocks: {},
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
  // Editor de cômodos: null = cômodos da arte deitada; lista =
  // cômodos editados pelo Yuri (nome, posição, tamanho, removido),
  // salvos e valendo nas mesas que ele criar, para todos e a TV.
  rooms: null,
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

// Blocos clicáveis de cada etapa do Modo Desenvolvedor Visual.
// Cada bloco existe na prévia do editor (arrastar/redimensionar
// com mouse ou dedo) e na tela de verdade do jogo (data-lb),
// com posição e tamanho próprios, salvos no layout.
export const LAYOUT_BLOCKS: Record<string, [string, string][]> = {
  partida: [
    ["header", "Cabeçalho e botões"], ["board", "Mapa"],
    ["action", "Ação da vez"], ["credibilidade", "Credibilidade"],
    ["bottom", "Provas e minhas cartas"], ["personagem", "Personagem no canto"],
    ["cardfull", "Carta inteira"], ["bolinhas", "Bolinhas de credibilidade (prévia)"],
    ["frente", "Ação no meio da tela"],
  ],
  inicial: [
    ["arte", "Arte e título"], ["formulario", "Nome e criar mesa"],
    ["botoes", "Código e botões"],
  ],
  sala: [
    ["codigo", "Código da mesa"], ["acoes", "Links e iniciar"],
    ["jogadores", "Quem está na mesa"],
  ],
  evento: [["carta", "Carta de Evento"], ["botoes", "Botões do Evento"]],
  cena: [
    ["titulo", "Título da cena"], ["atores", "Quem jogou e em quem"],
    ["carta", "Carta jogada"], ["historia", "História da cena"],
    ["botoes", "Botão OK da cena"], ["rebate", "Painel de rebate"],
  ],
  dado: [["dados", "Dados"], ["texto", "Texto do resultado"], ["acoes", "Botões do dado"]],
  interrogacao: [
    ["detetive", "Detetive"], ["balao", "Pergunta"],
    ["cartaVerde", "Carta verde"], ["resposta", "Resposta e escolha"],
  ],
  votacao: [
    ["titulo", "Título da votação"], ["fileira", "Jogadores e credibilidade"],
    ["painel", "Painel de voto"],
  ],
  conversa: [
    ["conversa", "Bate-papo da história"], ["menu", "Menu da mesa"],
    ["identidade", "Identidade secreta"],
  ],
  paineis: [
    ["biografia", "Biografia"], ["regras", "Como jogar"],
    ["convite", "Convidar pessoas"], ["transmitir", "Transmitir na TV"],
    ["sair", "Confirmar sair"], ["naoencontrada", "Sala não encontrada"],
  ],
  fim: [["painel", "História final e revanche"]],
  tv: [["mapa", "Mapa da TV"], ["painel", "Painel da TV"]],
  casas: [["campo", "Campo de casas"]],
  comodos: [["campo", "Campo de cômodos"]],
};
export const blockLabel = (screen: string, block: string) =>
  LAYOUT_BLOCKS[screen]?.find(([id]) => id === block)?.[1] ?? block;
const defaultBlock = () => ({ x: 0, y: 0, sx: 1, sy: 1 });
function normalizeBlocks(raw: S, offsets: S): S {
  const r = raw && typeof raw === "object" ? raw : {};
  const out: S = {};
  for (const [screen, blocks] of Object.entries(LAYOUT_BLOCKS)) {
    out[screen] = {};
    for (const [block] of blocks) {
      const v = r[screen]?.[block] ?? {};
      // Layout antigo guardava só deslocamentos da partida.
      const old = screen === "partida" ? offsets?.[block === "action" ? "side" : block] : null;
      out[screen][block] = {
        x: clamp(Number(v.x ?? old?.x ?? 0), -500, 500),
        y: clamp(Number(v.y ?? old?.y ?? 0), -400, 400),
        sx: clamp(Number(v.sx ?? 1), 0.45, 1.9),
        sy: clamp(Number(v.sy ?? 1), 0.45, 1.9),
      };
    }
  }
  return out;
}
export const layoutBlockValue = (cfg: S, screen: string, block: string): S =>
  cfg?.blocks?.[screen]?.[block] ?? defaultBlock();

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
export const roomOfCell = (c: number, r: number, defs: RoomDef[] = roomDefsOrDefault(null)): number =>
  roomOfCellInDefs(defs, c, r);
export const defaultHouses = (defs: RoomDef[] = roomDefsOrDefault(null)): S[] =>
  boardTileCells(defs).map((t) => ({ c: t.c, r: t.r }));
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
    houses.push(h?.gone ? { c, r, gone: true } : h?.off ? { c, r, off: true } : { c, r });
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
    version: 2,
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
    blocks: normalizeBlocks(r.blocks, off),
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
    // Casas salvas na grade antiga (antes dos cômodos separados
    // da arte deitada) não valem mais: voltam às do desenho.
    houses: Number(r.version) >= 2 ? normalizeHousesLayout(r.houses) : null,
    rooms: normalizeRoomDefs(r.rooms),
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

export function loadSavedField(): { houses: S; rooms: S } | null {
  try {
    const raw = localStorage.getItem(FIELD_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || !("houses" in parsed) || !("rooms" in parsed)) return null;
    return {
      houses: Number(parsed.version) >= 2 ? normalizeHousesLayout(parsed.houses) : null,
      rooms: normalizeRoomDefs(parsed.rooms),
    };
  } catch { return null; }
}
export function saveSavedField(houses: S, rooms: S): boolean {
  try {
    const clean = {
      version: 2,
      houses: normalizeHousesLayout(houses),
      rooms: normalizeRoomDefs(rooms),
      savedAt: Date.now(),
    };
    const text = JSON.stringify(clean);
    localStorage.setItem(FIELD_STORAGE_KEY, text);
    return localStorage.getItem(FIELD_STORAGE_KEY) === text;
  } catch { return false; }
}
export function loadLayout(): S {
  try {
    const raw = localStorage.getItem(LAYOUT_STORAGE_KEY);
    const layout = raw ? normalizeLayout(JSON.parse(raw)) : normalizeLayout(null);
    const field = loadSavedField();
    if (field) {
      // Campo salvo separado manda: mesmo se o layout voltar ao
      // padrão numa atualização, casas/cômodos editados ficam.
      layout.houses = field.houses;
      layout.rooms = field.rooms;
    } else if (layout.houses || layout.rooms) {
      // Migração: edição antiga dentro do layout vira campo salvo.
      saveSavedField(layout.houses, layout.rooms);
    }
    return layout;
  } catch { return normalizeLayout(null); }
}

export function saveLayout(cfg: S): boolean {
  try {
    const clean = normalizeLayout(cfg);
    const text = JSON.stringify(clean);
    localStorage.setItem(LAYOUT_STORAGE_KEY, text);
    saveSavedField(clean.houses, clean.rooms);
    // Confere a gravação de verdade: salvar só conta se reler igual.
    return localStorage.getItem(LAYOUT_STORAGE_KEY) === text;
  } catch { return false; }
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
  const style: S = {
    "--bg": c.bg, "--surface": c.surface, "--surface2": c.surface2,
    "--text": c.text, "--dim": c.dim, "--border": c.border,
    "--accent": c.accent, "--emerald": c.emerald, "--blood": c.blood,
    "--on-accent": luminance(c.accent) > 0.55 ? "#1a1405" : "#ffffff",
    "--radius": `${cfg.radius}px`,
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
  };
  // Posição/tamanho de cada bloco de cada etapa: a tela de
  // verdade (data-lb) e a prévia do editor leem daqui.
  for (const [screen, blocks] of Object.entries(LAYOUT_BLOCKS)) {
    for (const [block] of blocks) {
      const v = layoutBlockValue(cfg, screen, block);
      style[`--lb-${screen}-${block}-x`] = `${v.x}px`;
      style[`--lb-${screen}-${block}-y`] = `${v.y}px`;
      style[`--lb-${screen}-${block}-sx`] = String(v.sx);
      style[`--lb-${screen}-${block}-sy`] = String(v.sy);
    }
  }
  return style as CSSProperties;
}

export function layoutClasses(cfg: S): string {
  return [
    "layout-root",
    cfg.textScale !== 1 ? "layout-custom-text" : "",
    cfg.buttonScale !== 1 ? "layout-custom-btn" : "",
    cfg.radius !== DEFAULT_LAYOUT.radius ? "layout-custom-radius" : "",
  ].filter(Boolean).join(" ");
}


// ----------------------------------------------------------------
// O editor em si — o do PC, igual em qualquer tela. A prévia ao
// vivo ocupa o palco inteiro no tamanho real do jogo (clicar,
// arrastar, puxar o canto); barras e controles flutuam por cima,
// sem empurrar nem apertar a prévia. Mouse ou dedo, mesmo gesto.
// ----------------------------------------------------------------

const SCREENS = [
  { id: "partida", label: "🗺️ Partida" },
  { id: "casas", label: "🏠 Casas" },
  { id: "comodos", label: "🚪 Cômodos" },
  { id: "inicial", label: "🏰 Inicial" },
  { id: "sala", label: "🪑 Sala" },
  { id: "evento", label: "🎴 Evento" },
  { id: "cena", label: "⚔️ Cena" },
  { id: "dado", label: "🎲 Dado" },
  { id: "interrogacao", label: "🕵️ Interrogação" },
  { id: "votacao", label: "🗳️ Votação" },
  { id: "conversa", label: "💬 Conversa" },
  { id: "paineis", label: "🗂️ Painéis" },
  { id: "fim", label: "🏆 Fim" },
  { id: "tv", label: "📺 TV" },
] as const;

export function LayoutEditor({ cfg, onChange, onSave, onClose, images }: S) {
  const [screen, setScreen] = useState<string>("partida");
  const [tab, setTab] = useState<string>("blocos");
  const [selected, setSelected] = useState<string>("board");
  const [msg, setMsg] = useState("");
  // Editor POR CIMA, sem apertar (Yuri, 27/12: "abro editor aí
  // empurra aperta tudo"): a prévia ocupa o palco PC inteiro
  // (1280x720, tamanho real do jogo) e as barras/controles flutuam
  // sobre ela. Abrir ou fechar painel nenhum encolhe a prévia.
  // "Esconder painéis" tira tudo da frente para editar/ver a tela
  // inteira; sobra só um botãozinho para trazer o editor de volta.
  const [chromeOn, setChromeOn] = useState(true);
  const [controlsOn, setControlsOn] = useState(true);
  const [resetArmed, setResetArmed] = useState(false);
  const [importText, setImportText] = useState("");
  const previewRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<HTMLElement>(null);
  // Trocar de etapa volta os controles ao topo: as abas
  // Blocos/Cores/Cartas nunca ficam escondidas atrás da barra.
  useEffect(() => {
    const reset = () => { if (controlsRef.current) controlsRef.current.scrollTop = 0; };
    reset();
    const raf = requestAnimationFrame(reset);
    const t = setTimeout(reset, 60);
    return () => { cancelAnimationFrame(raf); clearTimeout(t); };
  }, [screen]);
  // ---- Pincel de anotações (Yuri): desenhar/escrever sobre a prévia
  // marcando o que precisa mudar, para mandar a imagem para o Muse.
  // ---- Simular (Yuri: "aí ele simula, tem esse botão?"): cada
  // etapa tem o botão ▶️ Simular — abre a cena daquela etapa
  // rodando passo a passo em tela cheia do editor, com os blocos
  // editáveis ali mesmo (arrastar/redimensionar durante a cena).
  const [simOn, setSimOn] = useState(false);
  const [simStep, setSimStep] = useState(0);
  const SIM_STEPS: Record<string, string[]> = {
    partida: ["Rodada começa: pausa de intervenção no meio da tela", "Yuri rola o dado grande embaixo: 5", "Peão anda 5 casas pelo mapa", "Encontro no cômodo: confronto!", "Discussão: carta de Resposta ou passa"],
    inicial: ["Tela inicial abre com a arte da mansão", "Yuri escreve o nome", "Toque em Criar mesa", "Código da mesa aparece para convidar"],
    sala: ["Sala de espera aberta, código SD22V", "Link copiado e mandado no WhatsApp", "Jogadores entram um a um", "Com 4 na mesa, Iniciar libera"],
    evento: ["Quem começa puxa a carta de Evento", "Carta vira no meio da tela", "Todos leem o efeito e a história", "OK — todos viram"],
    cena: ["Carta jogada aparece limpa, quem jogou e em quem", "Explicação do efeito entra", "História da cena com as falas", "OK grande para voltar à mesa"],
    dado: ["Dados da mesa rolam", "Maior dado vence e fica em destaque", "Texto conta o resultado", "OK para continuar"],
    interrogacao: ["Detetive aponta para o interrogado", "Carta verde do baralho entra valendo", "Pergunta no balão, frases uma por uma", "Resposta embaixo, sempre visível"],
    votacao: ["Todos enfileirados, Detetive de costas", "Clique num jogador para votar", "Justificativa falada e escrita", "Menor credibilidade é preso"],
    conversa: ["Carta jogada vira cena no bate-papo", "Jogadores respondem interpretando", "Menu da mesa com biografia e regras", "Identidade secreta só você vê"],
    paineis: ["Biografia conta a partida", "Como jogar explica as regras", "Convite com código e link", "Transmitir na TV e confirmar sair"],
    fim: ["História final contada pelo Detetive", "Papéis de todos revelados", "Quem foi preso aparece", "Revanche na mesma mesa"],
    tv: ["Mesa pública na TV, sem cartas", "Mapa e peões para todos verem", "Credibilidade e Evento no painel", "Espectadores conversam na aba 👀"],
    casas: ["Casas do campo na grade da mansão", "Arraste uma casa para outro quadrado", "Adicione, remova, ligue/desligue o caminho", "Caminho todo ligado, sem casa ilhada"],
    comodos: ["Cada cômodo é uma peça separada", "Arraste para mover, puxe o canto para o tamanho", "Renomeie o cômodo", "Remova e restaure quando quiser"],
  };
  const simSteps = SIM_STEPS[screen] ?? SIM_STEPS.partida ?? [];
  useEffect(() => {
    if (!simOn) return;
    setSimStep(0);
    const t = setInterval(() => setSimStep((s) => (s + 1) % Math.max(simSteps.length, 1)), 1900);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [simOn, screen]);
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
    const rotated = (cv.closest(".stage") as HTMLElement | null)?.dataset.stagePortrait === "1";
    // Palco girado 90° no telefone em pé: o x local desce na tela
    // e o y local vai para a esquerda. Frações do retângulo visível
    // valem em qualquer escala do palco.
    return {
      x: clamp(rotated ? (e.clientY - rect.top) / Math.max(rect.height, 1)
        : (e.clientX - rect.left) / Math.max(rect.width, 1), 0, 1),
      y: clamp(rotated ? (rect.right - e.clientX) / Math.max(rect.width, 1)
        : (e.clientY - rect.top) / Math.max(rect.height, 1), 0, 1),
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
  const [showHouseArrows, setShowHouseArrows] = useState(true);
  const roomDefs: RoomDef[] = roomDefsOrDefault(cfg.rooms);
  const houses: S[] = cfg.houses ?? defaultHouses(roomDefs);
  const houseAt = (c: number, r: number) => houses.find((h: S) => h.c === c && h.r === r);
  const roomNameAt = (c: number, r: number) => {
    const room = roomOfCell(c, r, roomDefs);
    return room >= 0 ? (roomDefs[room]?.name ?? ROOM_NAMES[room]) : "vão sem cômodo";
  };
  const onInRoom = (list: S[], room: number) =>
    list.filter((h: S) => !h.off && !h.gone && roomOfCell(h.c, h.r, roomDefs) === room).length;
  // Casa que se vê no quadrado: removida (gone) é quadrado vazio.
  const visibleHouseAt = (c: number, r: number) => {
    const h = houseAt(c, r);
    return h && !h.gone ? h : undefined;
  };
  // Casa verde de passagem (↔): quem cria é a ligação automática
  // do caminho, não está na lista dele — por isso o Remover não
  // funcionava nela. Ela também pode ser removida (vira gone e
  // a ligação automática contorna, nunca a recria).
  const isSoleiraAt = (c: number, r: number) =>
    !!cfg.houses && !visibleHouseAt(c, r)
    && connectHouses(houses, roomDefs).some((h: S) => h.c === c && h.r === r && !h.off && !h.gone);
  const applyHouses = (list: S[] | null, msg: string) => {
    setHouseHistory((prev) => [...prev.slice(-29), houses]);
    // Salva na hora, separado: não precisa lembrar do Salvar e
    // não se perde quando o jogo atualiza.
    const saved = saveSavedField(list, cfg.rooms);
    setHouseMsg(saved ? `${msg} ✅ Salvo para sempre neste aparelho.` : `${msg} ⚠️ Não consegui gravar neste aparelho.`);
    set({ houses: list });
  };
  const houseTap = (c: number, r: number) => {
    const key = `${c},${r}`;
    const house = visibleHouseAt(c, r);
    const room = roomOfCell(c, r, roomDefs);
    const roomLabel = roomNameAt(c, r);
    if (houseTool === "adicionar") {
      if (room < 0) { setHouseMsg("Aí é vão sem cômodo (ou cômodo removido): casa aí não entra no caminho. Adicione dentro de um cômodo de pé."); return; }
      if (house || isSoleiraAt(c, r)) { setHouseMsg(`Já tem uma casa aí, em ${roomLabel}.`); return; }
      applyHouses(
        [...houses.filter((h: S) => !(h.c === c && h.r === r)), { c, r }],
        `Casa adicionada em ${roomLabel}.`);
      setSelHouse(key);
      return;
    }
    if (houseTool === "remover") {
      const soleira = !house && isSoleiraAt(c, r);
      if (!house && !soleira) { setHouseMsg("Aí não tem casa para remover."); return; }
      // Última casa ligada do cômodo (contando as verdes de
      // passagem) não sai: prova e peão precisam onde pisar.
      const connected = cfg.houses ? connectHouses(houses, roomDefs) : houses;
      if (!(house?.off) && onInRoom(connected, room) <= 1) {
        setHouseMsg(`Não dá para remover: é a última casa ligada de ${roomLabel}. Adicione outra casa no cômodo antes.`);
        return;
      }
      // Remover grava o quadrado como gone: a casa some e a
      // ligação automática nunca a recria (nem verde ↔) — se
      // precisar ligar o caminho, contorna por outro quadrado.
      applyHouses(
        [...houses.filter((h: S) => !(h.c === c && h.r === r)), { c, r, gone: true }],
        soleira
          ? `Casa verde de passagem (↔) removida de ${roomLabel} — ela não volta sozinha.`
          : `Casa removida de ${roomLabel} — ela não volta sozinha.`);
      if (selHouse === key) setSelHouse("");
      return;
    }
    if (houseTool === "caminho") {
      if (!house) {
        setHouseMsg(isSoleiraAt(c, r)
          ? "Essa é a casa verde de passagem (↔) que liga o caminho. Para tirar ela, use 🗑️ Remover casa."
          : "Aí não tem casa. Use Adicionar casa primeiro.");
        return;
      }
      if (!house.off && onInRoom(houses, room) <= 1) {
        setHouseMsg(`Não dá para desligar: é a última casa ligada de ${roomLabel}.`);
        return;
      }
      const next = houses.map((h: S) => h === house ? (h.off ? { c, r } : { c, r, off: true }) : h);
      applyHouses(next, house.off
        ? `Caminho ligado em ${roomLabel}: o peão volta a passar por essa casa.`
        : `Caminho desligado em ${roomLabel}: o peão não pisa nem atravessa por essa casa (X vermelho).`);
      setSelHouse(key);
      return;
    }
    // Mover: toque numa casa para pegar, toque no destino para soltar.
    if (house) {
      setSelHouse(selHouse === key ? "" : key);
      setHouseMsg(selHouse === key
        ? "Casa solta. Toque numa casa para pegar e mover."
        : `Casa de ${roomLabel} pegada. Agora toque no quadrado vazio para onde ela vai — ou arraste.`);
      return;
    }
    if (!selHouse) {
      setHouseMsg(isSoleiraAt(c, r)
        ? "Essa é a casa verde de passagem (↔): ela liga o caminho sozinha e não se move. Para tirar, use 🗑️ Remover casa."
        : "Toque primeiro numa casa marrom para pegar e mover.");
      return;
    }
    const [sc = 0, sr = 0] = selHouse.split(",").map(Number);
    moveHouseTo(sc, sr, c, r);
  };
  const moveHouseTo = (sc: number, sr: number, c: number, r: number) => {
    const moving = visibleHouseAt(sc, sr);
    if (!moving) { setSelHouse(""); return; }
    const room = roomOfCell(c, r, roomDefs);
    const fromRoom = roomOfCell(sc, sr, roomDefs);
    if (room < 0) { setHouseMsg("Aí é vão sem cômodo: a casa não pode ir para onde não tem cômodo de pé."); return; }
    if (!moving.off && fromRoom >= 0 && fromRoom !== room && onInRoom(houses, fromRoom) <= 1) {
      setHouseMsg(`Não dá para tirar daí: é a última casa ligada de ${roomDefs[fromRoom]?.name}.`);
      return;
    }
    const next = houses
      .filter((h: S) => !(h.gone && h.c === c && h.r === r))
      .map((h: S) => h === moving ? { c, r, ...(h.off ? { off: true } : {}) } : h);
    applyHouses(next, `Casa movida para ${roomDefs[room]?.name}.`);
    setSelHouse(`${c},${r}`);
  };
  const moveSelectedHouse = (dc: number, dr: number) => {
    if (!selHouse) { setHouseMsg("Toque numa casa para selecionar e mover com as setas."); return; }
    const [sc = 0, sr = 0] = selHouse.split(",").map(Number);
    const c = sc + dc, r = sr + dr;
    if (c < 0 || c > 23 || r < 0 || r > 14) { setHouseMsg("A casa já está na borda do campo."); return; }
    if (visibleHouseAt(c, r) || isSoleiraAt(c, r)) { setHouseMsg("Já tem uma casa nesse quadrado."); return; }
    houseTap(c, r);
  };
  const houseDragRef = useRef<S>(null);
  const houseDragDoneRef = useRef(0);
  const houseCellFromEvent = (e: ReactPointerEvent, el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    const rotated = (el.closest(".stage") as HTMLElement | null)?.dataset.stagePortrait === "1";
    const lx = rotated ? e.clientY - rect.top : e.clientX - rect.left;
    const ly = rotated ? rect.right - e.clientX : e.clientY - rect.top;
    const w = rotated ? rect.height : rect.width;
    const h = rotated ? rect.width : rect.height;
    const c = Math.floor((lx / Math.max(w, 1)) * 24);
    const r = Math.floor((ly / Math.max(h, 1)) * 15);
    return c >= 0 && c < 24 && r >= 0 && r < 15 ? { c, r } : null;
  };
  const housesOn = houses.filter((h: S) => !h.off && !h.gone && roomOfCell(h.c, h.r, roomDefs) >= 0);
  const housesOff = houses.filter((h: S) => h.off).length;
  const housesGone = houses.filter((h: S) => h.gone).length;
  // Soleiras automáticas (Yuri: poucos quadrados, mas caminho
  // ligado): a prévia mostra as casas de passagem que o jogo
  // põe onde falta ligação entre cômodos vizinhos — o que ele
  // vê aqui é o campo que vale na partida.
  const connectedHouses: S[] = cfg.houses ? connectHouses(houses, roomDefs) : houses;
  const ownHouseKeys = new Set(houses.filter((h: S) => !h.off && !h.gone).map((h: S) => `${h.c},${h.r}`));
  const soleiraKeys = new Set(connectedHouses
    .filter((h: S) => !h.off && !h.gone && !ownHouseKeys.has(`${h.c},${h.r}`))
    .map((h: S) => `${h.c},${h.r}`));
  const houseTiles = connectedHouses.filter((h: S) => !h.gone).map((h: S) => {
    const room = roomOfCell(h.c, h.r, roomDefs);
    return { c: h.c, r: h.r, room: Math.max(0, room), off: !!h.off || room < 0 };
  });
  const previewCasas = (
    <div className="house-editor-board" style={{ aspectRatio: String(MAP_ASPECT) }}
      onPointerDown={(e) => {
        if (houseTool !== "mover") return;
        const cell = houseCellFromEvent(e, e.currentTarget as HTMLElement);
        if (cell && visibleHouseAt(cell.c, cell.r)) houseDragRef.current = cell;
      }}
      onPointerUp={(e) => {
        const from = houseDragRef.current;
        houseDragRef.current = null;
        if (houseTool !== "mover" || !from) return;
        const cell = houseCellFromEvent(e, e.currentTarget as HTMLElement);
        if (!cell || (cell.c === from.c && cell.r === from.r)) return;
        if (visibleHouseAt(cell.c, cell.r) || isSoleiraAt(cell.c, cell.r)) { setHouseMsg("Já tem uma casa nesse quadrado — solte num quadrado vazio."); return; }
        houseDragDoneRef.current = Date.now();
        moveHouseTo(from.c, from.r, cell.c, cell.r);
      }}>
      <MansionBoardArt tiles={houseTiles} rooms={cfg.rooms}
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
      {roomDefs.map((d, room) => !d.removed && (
        <span key={room} aria-hidden className="house-editor-room"
          style={{ left: `${((d.x + d.w / 2) / 24) * 100}%`, top: `${((d.y + 0.36) / 15) * 100}%` }}>
          {d.name}
        </span>
      ))}
      {showHouseArrows && (
        <svg className="house-editor-arrows" viewBox="0 0 24 15" preserveAspectRatio="none" aria-hidden>
          <defs>
            <marker id="house-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="3.2" markerHeight="3.2" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" fill="#ffd94d" />
            </marker>
            <marker id="house-arrow-sel" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="3.6" markerHeight="3.6" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" fill="#22c55e" />
            </marker>
          </defs>
          {connectedHouses.filter((h: S) => !h.off && !h.gone).flatMap((h: S) =>
            [[1, 0], [0, 1]].flatMap(([dc = 0, dr = 0]) => {
              const n = connectedHouses.find((x: S) => !x.off && !x.gone && x.c === h.c + dc && x.r === h.r + dr);
              if (!n) return [];
              const selected = selHouse === `${h.c},${h.r}` || selHouse === `${n.c},${n.r}`;
              const x1 = h.c + 0.5 + dc * 0.2, y1 = h.r + 0.5 + dr * 0.2;
              const x2 = n.c + 0.5 - dc * 0.2, y2 = n.r + 0.5 - dr * 0.2;
              return [(
                <line key={`${h.c},${h.r}-${n.c},${n.r}`} x1={x1} y1={y1} x2={x2} y2={y2}
                  stroke={selected ? "#22c55e" : "#ffd94d"}
                  strokeWidth={selected ? 0.11 : 0.055}
                  strokeOpacity={selected ? 0.98 : 0.62}
                  markerStart={`url(#${selected ? "house-arrow-sel" : "house-arrow"})`}
                  markerEnd={`url(#${selected ? "house-arrow-sel" : "house-arrow"})`} />
              )];
            }))}
        </svg>
      )}
      <div className="house-editor-grid">
        {Array.from({ length: 15 }, (_, r) => Array.from({ length: 24 }, (_, c) => {
          const house = visibleHouseAt(c, r);
          const key = `${c},${r}`;
          const soleira = soleiraKeys.has(key);
          const roomLabel = roomNameAt(c, r);
          return (
            <button key={key} type="button"
              aria-label={house
                ? `Casa em ${roomLabel}, coluna ${c + 1}, linha ${r + 1}${house.off ? ", caminho desligado" : ""}${selHouse === key ? ", selecionada" : ""}`
                : soleira
                  ? `Casa de passagem em ${roomLabel}, coluna ${c + 1}, linha ${r + 1}: o jogo liga o caminho aqui para nenhuma casa ficar ilhada`
                  : `Quadrado vazio em ${roomLabel}, coluna ${c + 1}, linha ${r + 1}`}
              aria-pressed={selHouse === key}
              onClick={() => { if (Date.now() - houseDragDoneRef.current > 350) houseTap(c, r); }}
              onKeyDown={(e) => {
                const d: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
                const mv = d[e.key];
                if (mv) { e.preventDefault(); moveSelectedHouse(mv[0], mv[1]); }
              }}
              className={`house-editor-cell ${house ? (house.off ? "is-off" : "is-on") : soleira ? "is-soleira" : "is-empty"} ${selHouse === key ? "is-selected" : ""}`}>
              {house?.off ? "✕" : soleira && !house ? "↔" : houseTool === "adicionar" && !house ? "+" : ""}
            </button>
          );
        }))}
      </div>
    </div>
  );

  // ---- Editor de cômodos (Yuri: "poder editar os comodos da casa
  // ou remover" + "separe so comodos"): cada cômodo da arte
  // deitada é uma peça — renomear, mover (arrastar ou setas),
  // mudar o tamanho e remover/restaurar. Salvar vale nas mesas
  // que ele criar (e nesta, na sala de espera) para todos e a TV:
  // cômodo removido sai do desenho, das provas, do crime e do
  // caminho das casas.
  const [selRoom, setSelRoom] = useState(0);
  const [roomMsg, setRoomMsg] = useState("");
  const [roomHistory, setRoomHistory] = useState<S[]>([]);
  const roomHistoryAt = useRef(0);
  const activeRoomsCount = roomDefs.filter((d) => !d.removed).length;
  const roomsWithoutHouse = roomDefs
    .map((d, i) => ({ d, i }))
    .filter(({ d, i }) => !d.removed && onInRoom(houses, i) === 0)
    .map(({ d }) => d.name);
  const applyRooms = (list: S, msg: string, history = true) => {
    if (history) {
      setRoomHistory((prev) => [...prev.slice(-29), cfg.rooms]);
      roomHistoryAt.current = Date.now();
    }
    const saved = saveSavedField(cfg.houses, list);
    setRoomMsg(saved ? `${msg} ✅ Salvo para sempre neste aparelho.` : `${msg} ⚠️ Não consegui gravar neste aparelho.`);
    set({ rooms: list });
  };
  const updateRoom = (i: number, patch: S, msg: string, history = true) => {
    const list = roomDefs.map((d, j) => (j === i ? { ...d, ...patch } : d));
    applyRooms(list, msg, history);
  };
  const moveRoomBy = (i: number, dx: number, dy: number) => {
    const d = roomDefs[i] as RoomDef;
    const x = Math.min(24 - d.w, Math.max(0, Math.round((d.x + dx) * 10) / 10));
    const y = Math.min(15 - d.h, Math.max(0, Math.round((d.y + dy) * 10) / 10));
    if (x === d.x && y === d.y) { setRoomMsg(`${d.name} já está na borda do campo.`); return; }
    updateRoom(i, { x, y }, `${d.name} movido.`);
  };
  const resizeRoom = (i: number, patch: S) => {
    const d = roomDefs[i] as RoomDef;
    const history = Date.now() - roomHistoryAt.current > 900;
    updateRoom(i, patch, `Tamanho de ${d.name} ajustado.`, history);
  };
  const toggleRemoveRoom = (i: number) => {
    const d = roomDefs[i] as RoomDef;
    if (d.removed) {
      updateRoom(i, { removed: false }, `${d.name} voltou para a casa.`);
      return;
    }
    if (activeRoomsCount <= 4) {
      setRoomMsg("Não dá para remover: a casa precisa de pelo menos 4 cômodos de pé para a partida funcionar.");
      return;
    }
    updateRoom(i, { removed: true },
      `${d.name} removido da casa: sai do desenho, das provas, do crime e do caminho.`);
  };
  const roomDragRef = useRef<S>(null);
  const roomResizeRef = useRef<S>(null);
  const roomDragDoneRef = useRef(0);
  const previewComodos = (
    <div className="house-editor-board" style={{ aspectRatio: String(MAP_ASPECT) }}
      onPointerMove={(e) => {
        const rz = roomResizeRef.current;
        if (!rz) return;
        const cell = houseCellFromEvent(e, e.currentTarget as HTMLElement);
        if (!cell) return;
        resizeRoom(rz.room, {
          w: Math.min(14, Math.max(2.5, Math.round((rz.w + cell.c - rz.c) * 10) / 10)),
          h: Math.min(10, Math.max(2.5, Math.round((rz.h + cell.r - rz.r) * 10) / 10)),
        });
      }}
      onPointerUp={(e) => {
        if (roomResizeRef.current) {
          roomResizeRef.current = null;
          roomDragDoneRef.current = Date.now();
          return;
        }
        const from = roomDragRef.current;
        roomDragRef.current = null;
        if (!from) return;
        const cell = houseCellFromEvent(e, e.currentTarget as HTMLElement);
        if (!cell) return;
        const dx = cell.c - from.c, dy = cell.r - from.r;
        if (!dx && !dy) return;
        roomDragDoneRef.current = Date.now();
        setSelRoom(from.room);
        moveRoomBy(from.room, dx, dy);
      }}>
      <MansionBoardArt tiles={houseTiles} rooms={cfg.rooms}
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
      {roomDefs.map((d, i) => (
        <button key={i} type="button"
          aria-label={`Cômodo ${d.name}${d.removed ? ", removido" : ""}, posição coluna ${Math.round(d.x) + 1}, linha ${Math.round(d.y) + 1}, tamanho ${d.w} por ${d.h} casas${selRoom === i ? ", selecionado" : ""}`}
          aria-pressed={selRoom === i}
          onPointerDown={(e) => {
            const board = (e.currentTarget as HTMLElement).closest(".house-editor-board") as HTMLElement;
            const cell = board ? houseCellFromEvent(e, board) : null;
            if (cell) roomDragRef.current = { room: i, c: cell.c, r: cell.r };
          }}
          onClick={() => { if (Date.now() - roomDragDoneRef.current > 350) setSelRoom(i); }}
          className={`room-editor-piece ${selRoom === i ? "is-selected" : ""} ${d.removed ? "is-removed" : ""}`}
          style={{
            left: `${(d.x / 24) * 100}%`, top: `${(d.y / 15) * 100}%`,
            width: `${(d.w / 24) * 100}%`, height: `${(d.h / 15) * 100}%`,
          }}>
          <span className="room-editor-label">{d.removed ? `✕ ${d.name} (removido)` : d.name}</span>
          {selRoom === i && !d.removed && (
            <span className="layout-editor-handle" aria-hidden
              title={`Arraste para mudar o tamanho de ${d.name}`}
              style={{ touchAction: "none" }}
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                const board = (e.currentTarget as HTMLElement).closest(".house-editor-board") as HTMLElement;
                const cell = board ? houseCellFromEvent(e, board) : null;
                if (cell) roomResizeRef.current = { room: i, c: cell.c, r: cell.r, w: d.w, h: d.h };
              }}>⤡</span>
          )}
        </button>
      ))}
    </div>
  );
  const setNested = (key: string, patch: S) => set({ [key]: { ...cfg[key], ...patch } });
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
      setMsg("✅ Layout importado na prévia.");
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
    setMsg("↩️ Prévia no padrão.");
  };

  const fs = (px: number) => Math.round(px * cfg.textScale);
  const btnPad = `${Math.round(7 * cfg.buttonScale)}px ${Math.round(12 * cfg.buttonScale)}px`;

  // ---- Blocos de cada etapa: clicar seleciona, arrastar com o
  // mouse (ou o dedo) move, puxar o canto ⤡ muda o tamanho.
  // Separado por etapa: cada tela guarda os seus blocos.
  const blockDragRef = useRef<S>(null);
  const blockValue = (screenId: string, block: string) => layoutBlockValue(cfg, screenId, block);
  const setBlock = (screenId: string, block: string, patch: S) => set({
    blocks: {
      ...cfg.blocks,
      [screenId]: { ...cfg.blocks?.[screenId], [block]: { ...blockValue(screenId, block), ...patch } },
    },
  });
  const startBlockDrag = (e: ReactPointerEvent, screenId: string, block: string, mode: "move" | "resize") => {
    if (brushOn) return;
    e.preventDefault();
    e.stopPropagation();
    setSelected(block);
    if (screenId !== "casas" && screenId !== "comodos") setTab("blocos");
    const el = (e.currentTarget as HTMLElement).closest(".layout-editor-block") as HTMLElement | null;
    if (!el) return;
    el.focus?.();
    const rect = el.getBoundingClientRect();
    const stageEl = el.closest(".stage") as HTMLElement | null;
    const rotated = stageEl?.dataset.stagePortrait === "1";
    // Escala do palco (1280x720), não do bloco: o bloco já pode
    // estar ampliado/reduzido e o arrastar tem que seguir o
    // mouse/dedo na mesma velocidade, em qualquer tamanho.
    const stageRect = stageEl?.getBoundingClientRect();
    const scale = (stageRect
      ? (rotated ? stageRect.height : stageRect.width) / 1280
      : (rotated ? rect.height / Math.max(el.offsetWidth, 1)
        : rect.width / Math.max(el.offsetWidth, 1))) || 1;
    blockDragRef.current = {
      screen: screenId, block, mode,
      startX: e.clientX, startY: e.clientY,
      start: { ...blockValue(screenId, block) },
      w: Math.max(el.offsetWidth, 1), h: Math.max(el.offsetHeight, 1),
      rotated, scale, moved: false,
    };
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* mouse sem captura: move/up no bloco */ }
  };
  const moveBlockDrag = (e: ReactPointerEvent) => {
    const drag = blockDragRef.current;
    if (!drag) return;
    const rawX = e.clientX - drag.startX;
    const rawY = e.clientY - drag.startY;
    // Palco girado no telefone em pé: o x local desce na tela e
    // o y local vai para a esquerda (mesma regra do pincel).
    const dx = (drag.rotated ? rawY : rawX) / drag.scale;
    const dy = (drag.rotated ? -rawX : rawY) / drag.scale;
    if (Math.abs(dx) + Math.abs(dy) > 1) drag.moved = true;
    if (drag.mode === "move") {
      setBlock(drag.screen, drag.block, {
        x: clamp(Math.round(drag.start.x + dx), -500, 500),
        y: clamp(Math.round(drag.start.y + dy), -400, 400),
      });
    } else {
      setBlock(drag.screen, drag.block, {
        sx: clamp(drag.start.sx + dx / drag.w, 0.45, 1.9),
        sy: clamp(drag.start.sy + dy / drag.h, 0.45, 1.9),
      });
    }
  };
  const endBlockDrag = () => {
    const drag = blockDragRef.current;
    blockDragRef.current = null;
    if (drag?.moved) {
      setMsg(drag.mode === "move"
        ? `🧩 Bloco "${blockLabel(drag.screen, drag.block)}" movido nesta etapa.`
        : `🧩 Tamanho do bloco "${blockLabel(drag.screen, drag.block)}" mudado nesta etapa.`);
    }
  };
  const stageBlock = (screenId: string, block: string, content: S, extra: S = {}, opts: S = {}) => {
    const label = blockLabel(screenId, block);
    const isSel = screen === screenId && selected === block;
    return (
      <div key={`${screenId}-${block}`}
        data-lb={`${screenId}:${block}`}
        data-layout-block={`${screenId}:${block}`}
        role="group"
        aria-label={`Bloco ${label}: clique para selecionar, arraste para mover, puxe o canto para mudar o tamanho`}
        tabIndex={0}
        onPointerDown={opts.dragVia === "chip" ? undefined : (e) => startBlockDrag(e, screenId, block, "move")}
        onPointerMove={moveBlockDrag}
        onPointerUp={endBlockDrag}
        onPointerCancel={endBlockDrag}
        onClick={(e) => { if (opts.dragVia !== "chip") e.stopPropagation(); }}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 20 : 4;
          const v = blockValue(screenId, block);
          if (e.altKey && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
            e.preventDefault(); setSelected(block);
            setBlock(screenId, block, { sx: clamp(v.sx + (e.key === "ArrowRight" ? 0.05 : -0.05), 0.45, 1.9) });
          } else if (e.altKey && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault(); setSelected(block);
            setBlock(screenId, block, { sy: clamp(v.sy + (e.key === "ArrowDown" ? 0.05 : -0.05), 0.45, 1.9) });
          } else if (e.key.startsWith("Arrow")) {
            e.preventDefault(); setSelected(block);
            setBlock(screenId, block, {
              x: clamp(v.x + (e.key === "ArrowRight" ? step : e.key === "ArrowLeft" ? -step : 0), -500, 500),
              y: clamp(v.y + (e.key === "ArrowDown" ? step : e.key === "ArrowUp" ? -step : 0), -400, 400),
            });
          }
        }}
        className="layout-editor-block"
        style={{
          position: "relative",
          outline: isSel ? "3px solid var(--accent)" : "1px dashed color-mix(in srgb, var(--accent) 45%, transparent)",
          outlineOffset: 2, borderRadius: cfg.radius, minHeight: 0, minWidth: 0,
          cursor: opts.dragVia === "chip" ? undefined : "grab",
          touchAction: "none", zIndex: isSel ? 4 : 1,
          ...extra,
        }}>
        <span className="layout-editor-chip"
          style={opts.dragVia === "chip" ? { pointerEvents: "auto", cursor: "grab", touchAction: "none" } : undefined}
          onPointerDown={opts.dragVia === "chip" ? (e) => startBlockDrag(e, screenId, block, "move") : undefined}>
          {label}{opts.dragVia === "chip" ? " ✋" : ""}
        </span>
        {content}
        <button type="button" className="layout-editor-handle"
          aria-label={`Mudar o tamanho do bloco ${label}: arraste com o mouse`}
          title={`Arraste para mudar o tamanho de ${label}`}
          style={{ touchAction: "none" }}
          onPointerDown={(e) => startBlockDrag(e, screenId, block, "resize")}
          onPointerMove={moveBlockDrag}
          onPointerUp={endBlockDrag}
          onPointerCancel={endBlockDrag}
          onClick={(e) => e.stopPropagation()}>
          ⤡
        </button>
      </div>
    );
  };
  const blockBox = (block: string, area: string, content: S, extra: S = {}) =>
    stageBlock("partida", block, content, { gridArea: area, ...extra });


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
            <strong style={{ display: "block", fontSize: fs(11), overflowWrap: "anywhere" }}>{n}</strong>
            <em style={{ display: "block", fontSize: fs(9), color: "var(--dim)", overflowWrap: "break-word" }}>{p}</em>
          </span>
          <strong style={{ fontFamily: "var(--font-display)", fontSize: fs(14) }}>{v}</strong>
        </div>
      ))}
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

  const previewPartida = (
    <div style={{
      position: "relative",
      height: "100%", display: "grid", gap: 6, padding: 8,
      gridTemplateColumns: "minmax(0,76fr) minmax(0,24fr)",
      gridTemplateRows: "minmax(0,43fr) minmax(0,22fr) minmax(0,35fr)",
      gridTemplateAreas: `"board right" "board cardfull" "bottom cardfull"`,
    }}>
      {blockBox("board", "board", (
        <div style={{ position: "relative", height: "100%", minHeight: 100 }}>
          <MansionBoardArt tiles={houseTiles} rooms={cfg.rooms} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: `${Math.max(1, cfg.board.radius / 8)}px solid var(--board-border)`, borderRadius: "var(--board-radius)" }} />
          <span aria-hidden style={{ position: "absolute", left: "42%", top: "36%", fontSize: Math.round(26 * cfg.pawnScale), textShadow: `0 0 3px var(--pawn-outline), 0 2px 2px rgba(0,0,0,.6)` }}>♟️</span>
          {/* Mini mapa inteiro dentro do mapa (reteste 31/12:
              minimapa cortado na prévia) e botão de focar sem
              vazar para fora do bloco. */}
          <span aria-hidden style={{ position: "absolute", left: 6, bottom: 6, width: "26%", maxWidth: 150, aspectRatio: "16 / 10", border: "2px solid #c9a227", borderRadius: 8, background: "rgba(0,0,0,.6)", overflow: "hidden", display: "block" }}>
            <MansionBoardArt slice rooms={cfg.rooms} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
            <span style={{ position: "absolute", left: "42%", top: "36%", width: 9, height: 9, borderRadius: 2, border: "2px solid #ffd94d", background: "#9e2b25" }} />
          </span>
          <span style={{ position: "absolute", right: 6, top: 6, maxWidth: "62%", background: "var(--accent)", color: "var(--on-accent)", borderRadius: 8, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(11), lineHeight: 1.15, overflowWrap: "break-word" }}>🎯 Focar no meu personagem</span>
        </div>
      ))}
      {stageBlock("partida", "action", (
        <div style={{ display: "grid", gridTemplateRows: "auto auto minmax(0,1fr)", gap: 6, height: "100%", minHeight: 0 }}>
      {stageBlock("partida", "header", (
        <div style={{ display: "flex", gap: 4, alignItems: "center", padding: "20px 6px 4px", background: "var(--surface)", overflow: "hidden" }}>
          <span style={{ border: "1px solid var(--accent)", color: "var(--accent)", borderRadius: 8, padding: "2px 6px", fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(11), letterSpacing: 1 }}>SD22V</span>
          <span style={{ flex: 1 }} />
          <span style={{ background: "var(--accent)", color: "var(--on-accent)", borderRadius: 8, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(12) }}>📖 História</span>
          <span style={{ border: "1px solid var(--border)", background: "var(--surface2)", borderRadius: 8, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(12) }}>☰</span>
          <span style={{ border: "2px solid var(--blood)", borderRadius: 8, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(12) }}>Sair</span>
        </div>
      ))}
        <div style={{ padding: 8, background: "var(--surface)", minHeight: 0 }}>
          <p style={{ fontFamily: "var(--font-display)", fontSize: fs(10), letterSpacing: 2, color: "var(--accent)", fontWeight: 900 }}>RODADA 1/3 · DISCUSSÃO DA MESA</p>
          <p style={{ fontSize: fs(14), fontWeight: 700, lineHeight: 1.2 }}>Use 1 carta de Resposta ou passe.</p>
          {stageBlock("partida", "credibilidade", (
            <div style={{ marginTop: 7, paddingTop: 16 }}>
              <p style={{ fontFamily: "var(--font-display)", fontSize: fs(10), letterSpacing: 2, color: "var(--accent)", fontWeight: 900 }}>{cfg.texts.credTitle}</p>
              <div style={{ marginTop: 4 }}>{credRows}</div>
            </div>
          ))}
        </div>
        </div>
      ), { gridArea: "right", minHeight: 0 })}
      {stageBlock("partida", "bottom", (
      <div style={{ display: "flex", gap: 8, alignItems: "stretch", minHeight: 0, height: "100%" }}>
        {stageBlock("partida", "personagem", (
          <span aria-hidden style={{ display: "grid", placeItems: "center", width: 74, height: 74, borderRadius: "50%", border: "3px solid var(--accent)", background: "radial-gradient(circle at 50% 35%, #2c2110, #120b05 78%)", fontSize: 34 }}>🎭</span>
        ), { flex: "0 0 auto", alignSelf: "center" })}
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
          <p style={{ background: "linear-gradient(to right,#5c1611,#3d0f0c)", border: "2px solid #9e2b25", color: "#f6ddd6", borderRadius: 10, padding: "7px 10px", fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(11), letterSpacing: 2 }}>🔎 PROVAS</p>
          <div style={{ display: "flex", gap: 6, flex: 1, minHeight: 0 }}>
            {[["Destruição de Prova", "Destrua uma prova escondida de um cômodo."], ["Troca de Lugares", "Troque de lugar com outro jogador."], ["Intuição", "O Detetive revela uma pista para você."]].map(([n, t], i) => (
              <span key={n} className="layout-card" style={{ flex: 1, minWidth: 0, padding: "7px 9px", borderRadius: 10, outline: i === 0 ? "3px solid #22c55e" : "none", overflow: "hidden" }}>
                <strong style={{ display: "block", fontFamily: "var(--font-display)", fontSize: fs(13), lineHeight: 1.12, overflowWrap: "anywhere" }}>{n}</strong>
                <span style={{ display: "block", fontSize: fs(11), lineHeight: 1.2, marginTop: 3, overflowWrap: "break-word" }}>{t}</span>
                <span style={{ display: "block", fontSize: fs(11), fontWeight: 700, color: "#1d6b3a", marginTop: 3 }}>⚔️ Carta de Ação</span>
              </span>
            ))}
          </div>
        </div>
        <div style={{ flex: "0 1 19%", minWidth: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4, textAlign: "center", overflow: "hidden" }}>
          {dieMock(5, 58)}
          <p style={{ lineHeight: 1.15, maxWidth: "100%" }}>
            <strong style={{ display: "block", fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(14), overflowWrap: "break-word" }}>Yuri: 5</strong>
            <span style={{ display: "block", color: "var(--dim)", fontSize: fs(11), overflowWrap: "break-word" }}>força do lançamento do dado</span>
          </p>
        </div>
      </div>
      ), { gridArea: "bottom" })}
      <div style={{ gridArea: "cardfull", display: "flex", flexDirection: "column", gap: 6, minHeight: 0 }}>
      {stageBlock("partida", "bolinhas", (
      <div style={{ border: "2px dashed #ffd94d", borderRadius: 14, background: "rgba(36,26,8,.92)", padding: "6px 8px 8px" }}>
        <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(11), letterSpacing: 2, color: "#ffd94d" }}>
          ⭐ CREDIBILIDADE <span style={{ background: "#ffd94d", color: "#241a08", borderRadius: 999, padding: "1px 8px", letterSpacing: 0 }}>PRÉVIA</span>
        </p>
        <div style={{ display: "flex", gap: 6, marginTop: 5 }}>
          {[["Helena", 6, "#9e2b25"], ["Rafael", 4, "#3a6ea5"], ["Big3", 2, "#e0524a"]].map(([n, v, c]) => (
            <span key={n as string} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 2, minWidth: 0 }}>
              <span style={{ position: "relative", width: 46, height: 46, borderRadius: "50%", border: `3px solid ${c}`, background: "radial-gradient(circle at 50% 35%, #2c2110, #120b05 78%)", display: "grid", placeItems: "center", fontSize: 20 }}>🎭
                <span style={{ position: "absolute", right: -6, bottom: -6, minWidth: 24, height: 24, borderRadius: 999, background: v === 2 ? "#9e2b25" : "linear-gradient(to bottom,#f0c94a,#b8860b)", color: v === 2 ? "#fff" : "#241a08", border: "2px solid #fff3cf", display: "grid", placeItems: "center", fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(13) }}>{v}</span>
              </span>
              <strong style={{ fontFamily: "var(--font-display)", fontSize: fs(11), color: c as string }}>{n}</strong>
            </span>
          ))}
        </div>
        <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
          <span style={{ flex: 1, textAlign: "center", background: "linear-gradient(to bottom,#2e9e5b,#17653a)", color: "#fff", border: "2px solid #7be495", borderRadius: 10, padding: "6px 4px", fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(12) }}>✅ Gostei — deixar assim</span>
          <span style={{ textAlign: "center", border: "2px solid var(--border)", color: "var(--dim)", borderRadius: 10, padding: "6px 10px", fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(12) }}>✕ Não deixar</span>
        </div>
      </div>
      ))}
      {stageBlock("partida", "cardfull", (
      <div style={{ display: "flex", alignItems: "center", gap: 4, background: "radial-gradient(120% 70% at 50% 0%, rgba(74,222,128,.28), transparent 60%), linear-gradient(to bottom,#17653a,#0d4023 55%,#082b17)", border: "2px solid #2fbf71", borderRadius: 16, padding: 8, boxShadow: "inset 0 1px 0 rgba(255,255,255,.18), 0 10px 24px rgba(0,0,0,.45)", minHeight: 0, height: "100%" }}>
        <span aria-hidden style={{ color: "#4ade80", fontSize: 30, fontWeight: 900 }}>‹</span>
        <div className="layout-card" style={{ flex: 1, textAlign: "center", padding: "12px 10px", borderRadius: 12 }}>
          <p aria-hidden style={{ fontSize: fs(16) }}>⚔️🛡️</p>
          <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(17), lineHeight: 1.1 }}>Destruição de Prova</p>
          <p style={{ fontSize: fs(12), marginTop: 5 }}>Aqui fica a carta inteira e o que ela faz.</p>
        </div>
        <span aria-hidden style={{ color: "#4ade80", fontSize: 30, fontWeight: 900 }}>›</span>
      </div>
      ), { flex: "1 1 auto", minHeight: 0 })}
      </div>
      {stageBlock("partida", "frente", (
        <div style={{ background: "var(--surface)", border: "2px solid var(--accent)", borderRadius: 16, padding: "24px 14px 10px", textAlign: "center", boxShadow: "0 14px 34px rgba(0,0,0,.55)" }}>
          <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(15) }}>⏸️ Pausa antes da vez de Yuri</p>
          <p style={{ fontSize: fs(12), color: "var(--dim)" }}>Alguém vai usar alguma carta?</p>
          <span style={{ display: "inline-block", marginTop: 7, background: "linear-gradient(to bottom,#ffe066,#e8a90c)", color: "#241a08", border: "3px solid #fff3cf", borderRadius: 16, padding: "10px 22px", fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(19), boxShadow: "0 0 26px rgba(255,217,77,.8)" }}>⚔️ INTERVIR</span>
          <span style={{ display: "inline-block", marginTop: 7, marginLeft: 6, background: "var(--surface2)", color: "var(--dim)", borderRadius: 999, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(12) }}>▶️ NÃO VOU INTERVIR</span>
        </div>
      ), { position: "absolute", left: "24%", top: "38%", width: "min(340px, 52%)", zIndex: 8 })}
    </div>
  );

  const previewInicial = (
    <div style={{ height: "100%", display: "grid", gridTemplateColumns: "1fr 1.1fr", gap: 10, padding: 10 }}>
      {stageBlock("inicial", "arte", (
      <div style={{ position: "relative", borderRadius: cfg.radius, overflow: "hidden", minHeight: 140, height: "100%" }}>
        <img src={images.mansao} alt="" draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
        <div style={{ position: "absolute", insetInline: 0, bottom: 8, textAlign: "center", paddingInline: 8 }}>
          <p aria-hidden style={{ fontSize: fs(18) }}>🕯️</p>
          <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: Math.round(fs(24) * cfg.titleScale), lineHeight: 1.05, color: "#efe3c8", textShadow: "0 2px 8px #000" }}>{cfg.texts.title}</p>
          <p style={{ fontStyle: "italic", fontSize: fs(13), color: "var(--dim)" }}>{cfg.texts.subtitle}</p>
        </div>
      </div>
      ))}
      <div style={{ alignSelf: "center", display: "grid", gap: 8 }}>
        {stageBlock("inicial", "formulario", (
        <div style={{ display: "grid", gap: 8 }}>
        <label style={{ display: "grid", gap: 3 }}>
          <span style={{ fontFamily: "var(--font-display)", fontSize: fs(11), letterSpacing: 2, color: "var(--accent)", fontWeight: 900 }}>SEU NOME</span>
          <span style={{ border: "1px solid var(--border)", background: "var(--surface)", borderRadius: cfg.radius, padding: "10px 12px", fontSize: fs(15) }}>Yuri</span>
        </label>
        <span style={{ textAlign: "center", background: "var(--accent)", color: "var(--on-accent)", borderRadius: cfg.radius, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(17) }}>{cfg.texts.create}</span>
        </div>
        ))}
        {stageBlock("inicial", "botoes", (
        <div style={{ display: "grid", gap: 8 }}>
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
        ))}
      </div>
    </div>
  );

  const previewSala = (
    <div style={{ height: "100%", display: "grid", gridTemplateColumns: "1.08fr .92fr", gap: 10, padding: 10 }}>
      <div style={{ display: "grid", gap: 7, alignContent: "start" }}>
        {stageBlock("sala", "codigo", (
        <div style={{ display: "grid", gap: 7 }}>
        <div style={{ position: "relative", borderRadius: cfg.radius, overflow: "hidden", height: 92 }}>
          <MansionBoardArt slice rooms={cfg.rooms} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
          <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,.45)", display: "grid", placeItems: "center", textAlign: "center" }}>
            <div>
              <p style={{ fontFamily: "var(--font-display)", fontSize: fs(11), letterSpacing: 3, color: "#efe3c8" }}>CÓDIGO DA MESA</p>
              <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(38), letterSpacing: 6, color: "var(--accent)", lineHeight: 1 }}>SD22V</p>
            </div>
          </div>
        </div>
        <p style={{ textAlign: "center", fontSize: fs(14) }}><strong>2 na mesa</strong> — faltam 2 para começar (mínimo 4)</p>
        </div>
        ))}
        {stageBlock("sala", "acoes", (
        <div style={{ display: "grid", gap: 7 }}>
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
        ))}
      </div>
      {stageBlock("sala", "jogadores", (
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
      ))}
    </div>
  );

  const previewEvento = (
    <div style={{ height: "100%", display: "grid", placeItems: "center", padding: 12, background: "radial-gradient(ellipse at center, #101a13, #040605 78%)" }}>
      <div style={{ width: "min(400px, 92%)", textAlign: "center" }}>
        {stageBlock("evento", "carta", (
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
        ))}
        {stageBlock("evento", "botoes", (
        <div style={{ display: "flex", gap: 14, marginTop: 14, alignItems: "center", justifyContent: "center" }}>
          <span style={{ background: "var(--accent)", color: "var(--on-accent)", borderRadius: 999, padding: "8px 22px", fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(13) }}>OK — todos viram</span>
          <span style={{ color: "var(--dim)", fontSize: fs(12), textDecoration: "underline" }}>sair</span>
        </div>
        ))}
      </div>
    </div>
  );


  const previewDado = (
    <div style={{ height: "100%", display: "grid", placeItems: "center", padding: 12, textAlign: "center",
      background: `color-mix(in srgb, ${cfg.die.sceneBg} ${cfg.die.sceneOpacity}%, transparent)` }}>
      <div>
        {stageBlock("dado", "dados", (
        <div>
        <p style={{ fontFamily: "var(--font-display)", fontSize: fs(12), letterSpacing: 3, color: "var(--accent)", fontWeight: 900 }}>🎲 DADOS DA MESA</p>
        <div style={{ display: "flex", gap: cfg.die.gap, justifyContent: "center", marginTop: 14,
          transform: `translate(${cfg.die.x}px, ${cfg.die.y}px)` }}>
          <div>{dieMock(5, Math.round(92 * cfg.die.size))}<p style={{ marginTop: 6, fontSize: fs(14) }}>Yuri: 5</p></div>
          <div>{dieMock(2, Math.round(92 * cfg.die.size))}<p style={{ marginTop: 6, fontSize: fs(14) }}>Helena: 2</p></div>
        </div>
        </div>
        ))}
        {stageBlock("dado", "texto", (
        <div>
        <p style={{ fontStyle: "italic", fontSize: fs(15), marginTop: 12 }}>Yuri tirou o maior dado e começa a rodada.</p>
        </div>
        ))}
        {stageBlock("dado", "acoes", (
        <div>
        <span style={{ display: "inline-block", marginTop: 12, background: "var(--accent)", color: "var(--on-accent)", borderRadius: cfg.radius, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(14) }}>OK</span>
        </div>
        ))}
      </div>
    </div>
  );

  const previewInterrogacao = (
    <div style={{ height: "100%", padding: 10, overflow: "hidden" }}>
      <div style={{ border: "2px solid var(--event-border)", borderRadius: cfg.radius + 6, background: "linear-gradient(var(--event-bg1), var(--event-bg2))", padding: 10, height: "100%", overflow: "hidden" }}>
        <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(16), color: "var(--house-color)" }}>🕵️ SALA DE INTERROGAÇÃO</p>
        <div style={{ display: "flex", gap: 12, marginTop: 8 }}>
          {stageBlock("interrogacao", "detetive", (
          <div style={{ textAlign: "center", flexShrink: 0 }}>
            <img src={images.detetive} alt="" draggable={false} style={{ width: 104, height: 130, objectFit: "cover", borderRadius: cfg.radius }} />
            <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(13), marginTop: 4 }}>Yuri</p>
            <p style={{ fontSize: fs(11), color: "var(--dim)" }}>🕵️ O Detetive</p>
          </div>
          ), { flexShrink: 0 })}
          <div style={{ flex: 1, minWidth: 0 }}>
            {stageBlock("interrogacao", "balao", (
            <div style={{ background: "var(--card-bg1)", color: "var(--card-text)", borderRadius: cfg.card.radius, padding: "10px 12px" }}>
              <p style={{ fontFamily: "var(--font-display)", fontSize: fs(10), letterSpacing: 2, fontWeight: 900, opacity: 0.75 }}>OLHANDO PARA HELENA · A VIÚVA ELEGANTE</p>
              <p style={{ fontWeight: 600, fontSize: fs(16), lineHeight: 1.25, marginTop: 3 }}>“Onde você estava quando a luz apagou na Biblioteca?”</p>
            </div>
            ))}
            {stageBlock("interrogacao", "cartaVerde", (
            <div className="layout-detective-card" style={{ marginTop: 10, padding: "10px 14px", textAlign: "center" }}>
              <p style={{ fontFamily: "var(--font-display)", fontSize: fs(10), letterSpacing: 2, fontWeight: 900, opacity: 0.75 }}>🟩 CARTA VERDE DO BARALHO DO DETETIVE — VALENDO</p>
              <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(20) }}>Pergunta Direta</p>
              <p style={{ fontSize: fs(13) }}>Responda sem rodeio ou perca 1 de credibilidade.</p>
            </div>
            ))}
          </div>
        </div>
        {stageBlock("interrogacao", "resposta", (
        <div style={{ marginTop: 10, borderTop: "1px solid var(--border)", paddingTop: 8 }}>
          <p style={{ fontSize: fs(13), fontWeight: 700 }}>🎩 Toque em quem senta agora — personagens um do lado do outro:</p>
          <div style={{ display: "flex", gap: 6, marginTop: 6, overflow: "hidden" }}>
            {["Helena ⭐2", "Rafael ⭐4", "Big3 ⭐6"].map((n) => (
              <span key={n} style={{ flex: 1, textAlign: "center", border: "2px solid var(--accent)", background: "var(--surface)", borderRadius: cfg.radius, padding: "7px 4px", fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(12) }}>🪑 {n}</span>
            ))}
          </div>
          <p style={{ marginTop: 7, border: "1px solid var(--border)", background: "var(--bg)", borderRadius: cfg.radius, padding: "8px 11px", fontSize: fs(13), color: "var(--dim)" }}>Sua resposta ao Detetive…</p>
        </div>
        ))}
      </div>
    </div>
  );

  const previewVotacao = (
    <div style={{ height: "100%", display: "grid", gridTemplateColumns: "1fr 1fr", gridTemplateRows: "auto minmax(0,1fr)", gap: 12, padding: 12 }}>
      {stageBlock("votacao", "titulo", (
        <div>
          <p style={{ fontFamily: "var(--font-display)", fontSize: fs(11), letterSpacing: 3, color: "var(--accent)", fontWeight: 900 }}>🗳️ A MESA DECIDE</p>
          <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(34), lineHeight: 1.05 }}>VOTAÇÃO FINAL</p>
          <p style={{ fontSize: fs(14), color: "var(--dim)" }}>Quem é o Assassino? O Detetive olha de costas para a fileira.</p>
        </div>
      ), { gridColumn: "1 / -1" })}
      {stageBlock("votacao", "fileira", (
      <div>
        <p style={{ fontFamily: "var(--font-display)", fontSize: fs(11), letterSpacing: 2, color: "var(--accent)", fontWeight: 900 }}>{cfg.texts.credTitle}</p>
        <div style={{ marginTop: 6 }}>{credRows}</div>
        <p style={{ fontSize: fs(12), color: "#f0b8b0", marginTop: 8 }}>Vermelho = risco de prisão no final.</p>
      </div>
      ))}
      {stageBlock("votacao", "painel", (
      <div style={{ border: "1px solid var(--accent)", background: "var(--surface)", borderRadius: cfg.radius, padding: 12, alignSelf: "start" }}>
        <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, color: "var(--accent)", fontSize: fs(14) }}>🗳️ VOTAÇÃO FINAL — TELA GRANDE</p>
        <p style={{ border: "1px solid var(--border)", background: "var(--bg)", borderRadius: cfg.radius, padding: "9px 11px", fontSize: fs(14), marginTop: 8 }}>Todos enfileirados, Detetive de costas — clique num jogador para votar</p>
        <p style={{ border: "1px solid var(--border)", background: "var(--bg)", borderRadius: cfg.radius, padding: "9px 11px", fontSize: fs(14), marginTop: 6, color: "var(--dim)" }}>Fale o porquê e escreva a justificativa…</p>
        <span style={{ display: "block", textAlign: "center", marginTop: 9, background: "var(--accent)", color: "var(--on-accent)", borderRadius: cfg.radius, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(15) }}>Votar</span>
        <p style={{ fontStyle: "italic", fontSize: fs(12), color: "var(--dim)", marginTop: 7 }}>A mesa vota livre, mas o Detetive prende quem tiver menos credibilidade.</p>
      </div>
      ), { alignSelf: "start" })}
    </div>
  );

  const previewConversa = (
    <div style={{ height: "100%", display: "grid", gridTemplateColumns: "1.15fr .85fr", gap: 12, padding: 12 }}>
      {stageBlock("conversa", "conversa", (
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
      ))}
      <div>
        {stageBlock("conversa", "menu", (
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
        </div>
        ))}
        {stageBlock("conversa", "identidade", (
        <div className="layout-identity-card" style={{ marginTop: 10, padding: "9px 12px" }}>
          <p style={{ fontFamily: "var(--font-display)", fontSize: fs(10), letterSpacing: 2, color: "var(--accent)", fontWeight: 900 }}>SUA IDENTIDADE SECRETA</p>
          <p style={{ fontSize: fs(15), fontWeight: 700 }}>🎭 Carta virada — só você vê</p>
        </div>
        ))}
      </div>
    </div>
  );

  const previewTv = (
    <div style={{ height: "100%", display: "grid", gridTemplateColumns: "1.15fr .85fr", gap: 10, padding: 10 }}>
      {stageBlock("tv", "mapa", (
      <div style={{ position: "relative", borderRadius: "var(--board-radius)", overflow: "hidden", border: "2px solid var(--board-border)", minHeight: 140, height: "100%" }}>
        <MansionBoardArt slice rooms={cfg.rooms} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
        <span aria-hidden style={{ position: "absolute", left: "44%", top: "38%", fontSize: Math.round(30 * cfg.pawnScale) }}>♟️</span>
        <span aria-hidden style={{ position: "absolute", left: "62%", top: "58%", fontSize: Math.round(30 * cfg.pawnScale) }}>♟️</span>
      </div>
      ))}
      {stageBlock("tv", "painel", (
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
      ))}
    </div>
  );

  const previewCena = (
    <div style={{ height: "100%", display: "grid", placeItems: "center", padding: 12, background: "radial-gradient(ellipse at center, #101a13, #040605 78%)", overflow: "hidden" }}>
      <div style={{ width: "min(560px, 96%)", textAlign: "center", display: "grid", gap: 8 }}>
        {stageBlock("cena", "titulo", (
          <p style={{ fontFamily: "var(--font-display)", fontSize: fs(13), letterSpacing: 3, color: "var(--accent)", fontWeight: 900 }}>⚔️ CONFRONTO NO MESMO CÔMODO · BIBLIOTECA</p>
        ))}
        {stageBlock("cena", "atores", (
          <div style={{ display: "flex", justifyContent: "center", gap: 26, fontSize: fs(15), fontWeight: 700 }}>
            <span>🎭 Yuri<br /><small style={{ color: "var(--dim)" }}>A Governanta Silenciosa</small></span>
            <span aria-hidden style={{ fontSize: fs(22) }}>⚔️</span>
            <span>🎭 Helena<br /><small style={{ color: "var(--dim)" }}>A Viúva Elegante</small></span>
          </div>
        ))}
        {stageBlock("cena", "carta", (
          <div className="layout-event-card" style={{ padding: "14px 20px" }}>
            <p style={{ fontFamily: "var(--font-display)", fontSize: fs(11), letterSpacing: 2, fontWeight: 900, opacity: 0.8 }}>Yuri jogou · ⚔️🛡️</p>
            <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(30), lineHeight: 1.08 }}>Evidência Clara</p>
            <p style={{ fontSize: fs(15), fontWeight: 700 }}>🎯 em <strong>Helena</strong></p>
            <p style={{ fontStyle: "italic", fontSize: fs(14), opacity: 0.92 }}>Ganhe +3 de credibilidade e o jogador apontado perde 2.</p>
          </div>
        ))}
        {stageBlock("cena", "historia", (
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: cfg.radius, padding: "8px 14px", textAlign: "left" }}>
            <p style={{ fontFamily: "var(--font-display)", fontSize: fs(11), letterSpacing: 2, color: "var(--accent)", fontWeight: 900 }}>📖 CENA 4 DA HISTÓRIA — ENTROU NO BATE-PAPO</p>
            <p style={{ fontSize: fs(14) }}><strong>Yuri</strong>: “Pronto. A casa virou de cabeça para baixo de novo.”</p>
            <p style={{ fontSize: fs(14) }}><strong>Helena reagiu</strong>: “Isso é um ultraje, queridos.”</p>
            <p style={{ fontSize: fs(13), color: "var(--dim)" }}>Resultado: Helena perdeu 2 de credibilidade.</p>
          </div>
        ))}
        {stageBlock("cena", "botoes", (
          <span style={{ display: "inline-block", background: "var(--accent)", color: "var(--on-accent)", borderRadius: 999, padding: "10px 34px", fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(17) }}>OK</span>
        ))}
        {stageBlock("cena", "rebate", (
          <div style={{ background: "var(--surface)", border: "2px solid var(--accent)", borderRadius: cfg.radius + 4, padding: "8px 14px" }}>
            <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(14), color: "var(--accent)" }}>⚔️ REBATE — Rebata com 1 carta de Resposta ou passe</p>
            <div style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 6 }}>
              <span style={{ background: "var(--accent)", color: "var(--on-accent)", borderRadius: cfg.radius, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(13) }}>🛡️ Rebater com esta carta</span>
              <span style={{ border: "1px solid var(--border)", borderRadius: cfg.radius, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(13) }}>Não rebater</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  const previewFim = (
    <div style={{ height: "100%", display: "grid", placeItems: "center", padding: 14 }}>
      <div style={{ width: "min(560px, 96%)" }}>
        {stageBlock("fim", "painel", (
          <div style={{ background: "var(--surface)", border: "2px solid var(--accent)", borderRadius: cfg.radius + 4, padding: "16px 20px", textAlign: "center" }}>
            <p aria-hidden style={{ fontSize: fs(36) }}>🕵️🏆</p>
            <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(28) }}>O Detetive venceu!</p>
            <p style={{ fontStyle: "italic", fontSize: fs(15), textAlign: "left", marginTop: 8 }}>🎩 O Detetive conta a história final: a pista na Biblioteca entregou quem apagou a luz…</p>
            <div style={{ display: "grid", gap: 5, marginTop: 10, textAlign: "left" }}>
              {[["Yuri", "era 🕯️ Inocente · ⭐ 6"], ["Helena", "era 🔪 Assassino · ⭐ 2 · ⛓ presa"], ["Rafael", "era 🕵️ Detetive"]].map(([n, s]) => (
                <p key={n} style={{ background: "var(--surface2)", borderRadius: cfg.radius, padding: "6px 12px", fontSize: fs(14) }}><strong>{n}</strong> <span style={{ color: "var(--dim)" }}>{s}</span></p>
              ))}
            </div>
            <span style={{ display: "block", marginTop: 12, background: "var(--accent)", color: "var(--on-accent)", borderRadius: cfg.radius, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(16) }}>🕯️ Revanche na mesma mesa</span>
          </div>
        ))}
      </div>
    </div>
  );

  const previewPaineis = (
    <div style={{ height: "100%", display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10, padding: 12, alignContent: "start", overflow: "hidden" }}>
      {stageBlock("paineis", "biografia", (
        <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: cfg.radius, padding: "10px 12px" }}>
          <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(15) }}>📖 Biografia</p>
          <p style={{ fontSize: fs(13), marginTop: 6 }}><span style={{ color: "var(--dim)" }}>R1</span> Helena entrou na Biblioteca e achou uma pista.</p>
          <p style={{ fontSize: fs(13) }}><span style={{ color: "var(--dim)" }}>R1</span> Yuri jogou Evidência Clara em Helena.</p>
        </div>
      ))}
      {stageBlock("paineis", "regras", (
        <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: cfg.radius, padding: "10px 12px" }}>
          <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(15) }}>❓ Como jogar</p>
          <p style={{ fontSize: fs(13), marginTop: 6 }}><strong>O Detetive é o mestre da mesa:</strong> conduz, interroga e conta a história final.</p>
          <p style={{ fontSize: fs(13) }}>Um de vocês é o Assassino secreto…</p>
        </div>
      ))}
      {stageBlock("paineis", "convite", (
        <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: cfg.radius, padding: "10px 12px", textAlign: "center" }}>
          <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(15) }}>✉️ Convidar pessoas</p>
          <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(30), letterSpacing: 5, color: "var(--accent)" }}>SD22V</p>
          <span style={{ display: "block", background: "var(--accent)", color: "var(--on-accent)", borderRadius: cfg.radius, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(13) }}>🔗 Copiar link da sala</span>
        </div>
      ))}
      {stageBlock("paineis", "transmitir", (
        <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: cfg.radius, padding: "10px 12px", textAlign: "center" }}>
          <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(15) }}>📺 Transmitir na TV</p>
          <p style={{ fontSize: fs(13), marginTop: 6 }}>Abra o link da TV no navegador dela — a mesa aparece sem cartas.</p>
          <span style={{ display: "block", marginTop: 7, border: "2px solid var(--accent)", color: "var(--accent)", borderRadius: cfg.radius, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(13) }}>📺 Copiar link da TV</span>
        </div>
      ))}
      {stageBlock("paineis", "sair", (
        <div style={{ background: "var(--surface)", border: "2px solid var(--blood)", borderRadius: cfg.radius, padding: "10px 12px", textAlign: "center" }}>
          <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(16) }}>Quer sair da sala?</p>
          <p style={{ fontSize: fs(13), marginTop: 5 }}>Seu personagem fica guardado para voltar.</p>
          <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
            <span style={{ flex: 1, background: "var(--accent)", color: "var(--on-accent)", borderRadius: cfg.radius, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(12) }}>Ficar</span>
            <span style={{ flex: 1, border: "2px solid var(--blood)", borderRadius: cfg.radius, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(12) }}>Sair</span>
          </div>
        </div>
      ))}
      {stageBlock("paineis", "naoencontrada", (
        <div style={{ background: "var(--surface)", border: "2px solid var(--accent)", borderRadius: cfg.radius, padding: "10px 12px", textAlign: "center" }}>
          <p style={{ fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(16) }}>🕯️ Sala não encontrada</p>
          <p style={{ fontSize: fs(13), marginTop: 5 }}>Confira o código ou crie uma mesa nova aqui.</p>
          <span style={{ display: "block", marginTop: 7, background: "var(--accent)", color: "var(--on-accent)", borderRadius: cfg.radius, padding: btnPad, fontFamily: "var(--font-display)", fontWeight: 900, fontSize: fs(13) }}>🏰 Criar mesa nova</span>
        </div>
      ))}
    </div>
  );

  const previews: Record<string, S> = {
    partida: previewPartida, inicial: previewInicial, sala: previewSala,
    evento: previewEvento, cena: previewCena, dado: previewDado, interrogacao: previewInterrogacao,
    votacao: previewVotacao, conversa: previewConversa, paineis: previewPaineis,
    fim: previewFim, tv: previewTv,
    casas: stageBlock("casas", "campo", previewCasas, { height: "100%" }, { dragVia: "chip" }),
    comodos: stageBlock("comodos", "campo", previewComodos, { height: "100%" }, { dragVia: "chip" }),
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
    <div className={`layout-editor ${simOn ? "layout-editor-simulating" : ""} ${chromeOn ? "" : "layout-editor-chrome-off"} ${controlsOn && !simOn ? "" : "layout-editor-controls-off"}`} role="dialog" aria-modal="true" aria-label="Modo Desenvolvedor Visual">
      {!chromeOn && (
        <button type="button" onClick={() => setChromeOn(true)}
          aria-label="Mostrar os painéis do editor"
          className="layout-editor-show-chrome">
          🛠️ Mostrar editor
        </button>
      )}
      <header className="layout-editor-header">
        <h2>🛠️ Modo Desenvolvedor Visual</h2>
        <span className="layout-editor-hint">Arraste · puxe o canto ⤡</span>
        <span style={{ flex: 1 }} />
        <button type="button" aria-pressed={controlsOn}
          aria-label={controlsOn ? "Esconder o painel de controles (a prévia não encolhe)" : "Mostrar o painel de controles por cima da prévia"}
          onClick={() => setControlsOn(!controlsOn)}
          className={`layout-editor-btn ${controlsOn ? "layout-editor-btn-main" : "layout-editor-btn-ghost"}`}>
          🎛️ Controles
        </button>
        <button type="button"
          aria-label="Esconder todos os painéis e ver a prévia inteira"
          onClick={() => setChromeOn(false)}
          className="layout-editor-btn layout-editor-btn-ghost">
          👁️ Esconder
        </button>
        <button type="button" aria-pressed={simOn}
          aria-label={simOn ? `Parar a simulação da etapa ${SCREENS.find((s) => s.id === screen)?.label}` : `Simular a etapa ${SCREENS.find((s) => s.id === screen)?.label}`}
          onClick={() => setSimOn(!simOn)}
          className={`layout-editor-btn ${simOn ? "layout-editor-btn-ghost" : "layout-editor-btn-main"}`}>
          {simOn ? "⏹️ Parar" : "▶️ Simular"}
        </button>
        <button type="button" aria-pressed={brushOn} onClick={() => setBrushOn(!brushOn)}
          className={`layout-editor-btn ${brushOn ? "layout-editor-btn-main" : "layout-editor-btn-ghost"}`}>
          ✏️ Pincel
        </button>
        <button type="button" onClick={resetAll}
          className="layout-editor-btn layout-editor-btn-ghost">
          {resetArmed ? "↩️ Confirmar" : "↩️ Padrão"}
        </button>
        <button type="button" onClick={onSave} className="layout-editor-btn layout-editor-btn-main">
          💾 Salvar
        </button>
        <button type="button" onClick={onClose} aria-label="Fechar editor"
          className="layout-editor-btn layout-editor-btn-ghost">✕ Fechar</button>
      </header>

      <div className="layout-editor-screens" role="tablist" aria-label="Tela da prévia">
        {SCREENS.map((s) => (
          <button key={s.id} type="button" role="tab" aria-selected={screen === s.id}
            onClick={() => {
              setScreen(s.id);
              setSelected(LAYOUT_BLOCKS[s.id]?.[0]?.[0] ?? "board");
              if (s.id === "casas" || s.id === "comodos") setTab(s.id);
              else if (tab === "casas" || tab === "comodos") setTab("blocos");
            }}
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
        <aside ref={controlsRef} className="layout-editor-controls">
          <div className="layout-editor-tabs" role="tablist" aria-label="Parte para editar">
            {[
              ["blocos", "🧩 Blocos"], ["cores", "🎨 Cores"], ["cartas", "🎴 Cartas"], ["dado", "🎲 Cena do dado"],
              ["pecas", "♟️ Peões e casas"], ["casas", "🏠 Casas do campo"], ["comodos", "🚪 Cômodos da casa"], ["textos", "🔤 Fontes e textos"],
            ].map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id}
                onClick={() => { setTab(id ?? "blocos"); if (id === "casas" || id === "comodos") setScreen(id); }}
                className={`layout-editor-screen-btn ${tab === id ? "is-on" : ""}`}>{label}</button>
            ))}
          </div>

          {tab === "blocos" && (
            <div>
              <p className="layout-editor-note">
                <strong>Etapa: {SCREENS.find((x) => x.id === screen)?.label}.</strong>{" "}
                Clique num bloco na prévia para selecionar, <strong>arraste com o mouse ou o dedo para mover</strong> e
                <strong> puxe o canto ⤡ para mudar o tamanho</strong>. Cada etapa guarda os seus blocos:
                mexer aqui não mexe nas outras etapas. Depois toque em <strong>💾 Salvar</strong>.
              </p>
              <button type="button" onClick={() => setSimOn(true)}
                aria-label={`Simular a etapa ${SCREENS.find((s) => s.id === screen)?.label} em tela cheia, editando os blocos durante a cena`}
                className="layout-editor-btn layout-editor-btn-main" style={{ width: "100%", marginBottom: 8 }}>
                ▶️ Simular esta etapa
              </button>
              <div className="layout-editor-toggle-row layout-editor-block-list" role="group"
                aria-label={`Blocos da etapa ${SCREENS.find((x) => x.id === screen)?.label}`}>
                {(LAYOUT_BLOCKS[screen] ?? []).map(([id, label]) => (
                  <button key={id} type="button" aria-pressed={selected === id}
                    onClick={() => setSelected(id)}
                    className={`layout-editor-screen-btn ${selected === id ? "is-on" : ""}`}>
                    🧩 {label}
                  </button>
                ))}
              </div>
              {(() => {
                const v = blockValue(screen, selected);
                const label = blockLabel(screen, selected);
                return (
                  <fieldset className="layout-editor-group">
                    <legend>Bloco selecionado: {label}</legend>
                    {slider(`Posição de ${label}: para os lados`, v.x, -500, 500, 2,
                      (n) => setBlock(screen, selected, { x: n }), (n) => `${Math.round(n)}px`)}
                    {slider(`Posição de ${label}: para cima/baixo`, v.y, -400, 400, 2,
                      (n) => setBlock(screen, selected, { y: n }), (n) => `${Math.round(n)}px`)}
                    {slider(`Largura de ${label}`, v.sx, 0.45, 1.9, 0.01,
                      (n) => setBlock(screen, selected, { sx: n }), (n) => `${Math.round(n * 100)}%`)}
                    {slider(`Altura de ${label}`, v.sy, 0.45, 1.9, 0.01,
                      (n) => setBlock(screen, selected, { sy: n }), (n) => `${Math.round(n * 100)}%`)}
                    <div className="layout-editor-toggle-row">
                      <button type="button" className="layout-editor-btn layout-editor-btn-ghost"
                        aria-label={`Voltar o bloco ${label} ao lugar e tamanho padrão`}
                        onClick={() => {
                          setBlock(screen, selected, { x: 0, y: 0, sx: 1, sy: 1 });
                          setMsg(`🧩 Bloco "${label}" de volta ao padrão nesta etapa.`);
                        }}>
                        ↩️ Bloco no padrão
                      </button>
                      <button type="button" className="layout-editor-btn layout-editor-btn-ghost"
                        aria-label="Voltar todos os blocos desta etapa ao padrão"
                        onClick={() => {
                          const reset: S = {};
                          for (const [id] of LAYOUT_BLOCKS[screen] ?? []) reset[id] = { x: 0, y: 0, sx: 1, sy: 1 };
                          set({ blocks: { ...cfg.blocks, [screen]: reset } });
                          setMsg("🧩 Blocos desta etapa de volta ao padrão.");
                        }}>
                        ↩️ Etapa no padrão
                      </button>
                    </div>
                  </fieldset>
                );
              })()}
              <p className="layout-editor-note">
                A disposição da partida é uma só, a do desenho: mapa em cima à esquerda,
                credibilidade à direita, provas e cartas embaixo, carta inteira no painel
                verde — igual no PC, no telefone e na TV, só escalando para caber.
                Aqui embaixo você ajusta texto, botões e cantos de tudo.
              </p>
              {slider("Tamanho do texto", cfg.textScale, 0.8, 1.35, 0.01, (v) => set({ textScale: v }), (v) => `${Math.round(v * 100)}%`)}
              {slider("Tamanho dos botões", cfg.buttonScale, 0.8, 1.5, 0.01, (v) => set({ buttonScale: v }), (v) => `${Math.round(v * 100)}%`)}
              {slider("Cantos arredondados", cfg.radius, 0, 30, 1, (v) => set({ radius: v }), (v) => `${Math.round(v)}px`)}
              {slider("Tamanho das cartas da mão", cfg.handScale, 0.75, 1.6, 0.01, (v) => set({ handScale: v }), (v) => `${Math.round(v * 100)}%`)}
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
              <div className="layout-editor-toggle-row">
                <button type="button" aria-pressed={showHouseArrows}
                  onClick={() => setShowHouseArrows((v) => !v)}
                  className={`layout-editor-screen-btn ${showHouseArrows ? "is-on" : ""}`}>
                  {showHouseArrows ? "➡️ Flechas do caminho: ligadas" : "➡️ Flechas do caminho: desligadas"}
                </button>
              </div>
              <p className="layout-editor-note">
                As <strong>flechas</strong> mostram a ligação/ordem entre casas vizinhas: o peão anda seguindo essas ligações, um sentido só na jogada. Toque numa casa para destacar as ligações dela em verde.
              </p>
              <p className="layout-editor-note">
                {houseTool === "mover" && "Arraste uma casa marrom para um quadrado vazio, ou toque nela e depois no destino. As setas movem a casa selecionada."}
                {houseTool === "adicionar" && "Toque num quadrado vazio (com +) para criar uma casa nova ali."}
                {houseTool === "remover" && "Toque numa casa para apagar ela do campo — vale também nas verdes de passagem (↔): removida, ela não volta sozinha."}
                {houseTool === "caminho" && "Toque numa casa para desligar o caminho (X vermelho: o peão não pisa nem atravessa). Toque de novo para ligar."}
              </p>
              <p className="layout-editor-note" role="status">
                {housesOn.length + housesOff} casas suas no campo · {housesOn.length} ligadas
                {housesOff ? ` · ${housesOff} desligada(s)` : ""}
                {housesGone ? ` · ${housesGone} removida(s)` : ""}
                {soleiraKeys.size
                  ? ` · ✅ caminho ligado com ${soleiraKeys.size} casa(s) de passagem (↔) entre os cômodos: nenhuma casa ilhada, dá para andar pela mansão inteira.`
                  : " · ✅ caminho todo ligado, dá para andar pela mansão inteira."}
              </p>
              {houseMsg && <p role="status" className="layout-editor-msg">{houseMsg}</p>}
              <div className="layout-editor-toggle-row">
                <button type="button" disabled={!houseHistory.length}
                  onClick={() => {
                    const prev = houseHistory[houseHistory.length - 1];
                    setHouseHistory(houseHistory.slice(0, -1));
                    if (prev) { saveSavedField(prev, cfg.rooms); set({ houses: prev }); setHouseMsg("Última mudança nas casas desfeita. ✅ Salvo para sempre neste aparelho."); }
                  }}
                  className="layout-editor-btn layout-editor-btn-ghost">↩️ Desfazer casa</button>
                <button type="button" disabled={!cfg.houses}
                  onClick={() => {
                    setHouseHistory((prev) => [...prev.slice(-29), houses]);
                    saveSavedField(null, cfg.rooms);
                    setHouseMsg("Casas de volta ao desenho padrão. ✅ Salvo para sempre neste aparelho.");
                    set({ houses: null });
                  }}
                  className="layout-editor-btn layout-editor-btn-ghost">🏠 Casas do desenho padrão</button>
              </div>
              <p className="layout-editor-note">
                Cada cômodo guarda pelo menos 1 casa ligada, para prova e peão sempre terem onde pisar.
                Pode deixar poucos quadrados: onde faltar ligação entre cômodos vizinhos, o jogo põe só as casas de passagem (↔) do caminho mais curto — nenhuma casa fica ilhada. E casa removida (inclusive a verde ↔) nunca volta sozinha: se precisar ligar, o caminho contorna por outro quadrado.
                Cada mexida nas casas salva na hora, separada do layout: edição salva para sempre neste aparelho, mesmo quando o jogo atualizar.
              </p>
            </div>
          )}


          {tab === "comodos" && (
            <div>
              <p className="layout-editor-note">
                <strong>Editor de cômodos:</strong> cada cômodo da arte deitada é uma peça separada.
                Toque numa peça na prévia (ou arraste para mover) e edite aqui.
                {cfg.rooms ? " Cômodos editados." : " Cômodos como na arte."}
              </p>
              <div className="room-editor-picker" role="group" aria-label="Escolher cômodo para editar">
                {roomDefs.map((d, i) => (
                  <button key={i} type="button" aria-pressed={selRoom === i}
                    onClick={() => { setSelRoom(i); setScreen("comodos"); }}
                    className={`layout-editor-screen-btn ${selRoom === i ? "is-on" : ""} ${d.removed ? "room-editor-removed-btn" : ""}`}>
                    {d.removed ? `✕ ${d.name}` : d.name}
                  </button>
                ))}
              </div>
              {(() => {
                const d = roomDefs[selRoom] as RoomDef;
                return (
                  <div>
                    <label className="layout-editor-text-row">
                      <span>Nome do cômodo</span>
                      <input aria-label="Nome do cômodo" value={d.name} maxLength={28}
                        onFocus={() => {
                          setRoomHistory((prev) => [...prev.slice(-29), cfg.rooms]);
                          roomHistoryAt.current = Date.now();
                        }}
                        onChange={(e) => updateRoom(selRoom, { name: e.target.value },
                          "Nome ajustado.", false)} />
                    </label>
                    <p className="layout-editor-note">
                      Posição: coluna {Math.round(d.x) + 1}, linha {Math.round(d.y) + 1} · tamanho {d.w} × {d.h} casas
                      {d.removed ? " · removido da casa" : ""}
                    </p>
                    <div className="layout-editor-toggle-row" role="group" aria-label={`Mover ${d.name}`}>
                      <button type="button" aria-label={`Mover ${d.name} para a esquerda`} disabled={!!d.removed}
                        onClick={() => moveRoomBy(selRoom, -0.5, 0)} className="layout-editor-screen-btn">⬅️ Esquerda</button>
                      <button type="button" aria-label={`Mover ${d.name} para a direita`} disabled={!!d.removed}
                        onClick={() => moveRoomBy(selRoom, 0.5, 0)} className="layout-editor-screen-btn">➡️ Direita</button>
                      <button type="button" aria-label={`Mover ${d.name} para cima`} disabled={!!d.removed}
                        onClick={() => moveRoomBy(selRoom, 0, -0.5)} className="layout-editor-screen-btn">⬆️ Cima</button>
                      <button type="button" aria-label={`Mover ${d.name} para baixo`} disabled={!!d.removed}
                        onClick={() => moveRoomBy(selRoom, 0, 0.5)} className="layout-editor-screen-btn">⬇️ Baixo</button>
                    </div>
                    {slider(`Largura de ${d.name}`, d.w, 2.5, 14, 0.1,
                      (v) => resizeRoom(selRoom, { w: v }), (v) => `${v.toFixed(1)} casas`)}
                    {slider(`Altura de ${d.name}`, d.h, 2.5, 10, 0.1,
                      (v) => resizeRoom(selRoom, { h: v }), (v) => `${v.toFixed(1)} casas`)}
                    <button type="button" onClick={() => toggleRemoveRoom(selRoom)}
                      aria-label={d.removed ? `Restaurar cômodo ${d.name}` : `Remover cômodo ${d.name}`}
                      className={`layout-editor-btn ${d.removed ? "layout-editor-btn-main" : "layout-editor-btn-ghost"}`}
                      style={{ width: "100%", marginTop: 8 }}>
                      {d.removed ? `↩️ Restaurar ${d.name}` : `🗑️ Remover cômodo ${d.name}`}
                    </button>
                  </div>
                );
              })()}
              <p className="layout-editor-note" role="status">
                {activeRoomsCount} cômodos de pé
                {activeRoomsCount < 12 ? ` · ${12 - activeRoomsCount} removido(s)` : ""}
                {roomsWithoutHouse.length
                  ? ` · ⚠️ sem casa para pisar: ${roomsWithoutHouse.join(", ")} — prova e peão não entram lá até ter casa (editor de casas).`
                  : " · ✅ todo cômodo de pé tem casa para pisar."}
                {soleiraKeys.size
                  ? ` · ✅ caminho ligado com ${soleiraKeys.size} casa(s) de passagem entre os cômodos.`
                  : " · ✅ caminho todo ligado."}
              </p>
              {roomMsg && <p role="status" className="layout-editor-msg">{roomMsg}</p>}
              <div className="layout-editor-toggle-row">
                <button type="button" disabled={!roomHistory.length}
                  onClick={() => {
                    const prev = roomHistory[roomHistory.length - 1];
                    setRoomHistory(roomHistory.slice(0, -1));
                    saveSavedField(cfg.houses, prev ?? null);
                    set({ rooms: prev ?? null });
                    setRoomMsg("Última mudança nos cômodos desfeita. ✅ Salvo para sempre neste aparelho.");
                  }}
                  className="layout-editor-btn layout-editor-btn-ghost">↩️ Desfazer cômodo</button>
                <button type="button" disabled={!cfg.rooms}
                  onClick={() => applyRooms(null, "Cômodos de volta à arte deitada.")}
                  className="layout-editor-btn layout-editor-btn-ghost">🚪 Cômodos da arte</button>
              </div>
              <p className="layout-editor-note">
                Cômodo removido sai do desenho, das provas, do crime e do caminho das casas.
                A casa guarda pelo menos 4 cômodos de pé. Cada mexida nos cômodos salva na hora,
                separada do layout — edição salva para sempre neste aparelho e vale nas mesas novas, para todos e para a TV.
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
          {simOn && (
            <div className="layout-editor-simbar" role="status" aria-label={`Simulando ${SCREENS.find((s) => s.id === screen)?.label}: ${simSteps[simStep] ?? ""}`}>
              <strong>▶️ Simulando {SCREENS.find((s) => s.id === screen)?.label}</strong>
              <span key={simStep} className="layout-editor-simstep">
                Passo {simStep + 1}/{simSteps.length}: {simSteps[simStep]}
              </span>
              <span className="layout-editor-simhint">arraste os blocos e puxe o canto ⤡ aqui mesmo, durante a cena</span>
              <button type="button" onClick={() => setSimStep(0)}
                aria-label="Reiniciar a simulação desta etapa"
                className="layout-editor-screen-btn">↩️ Reiniciar</button>
              <button type="button" onClick={() => setSimOn(false)}
                aria-label="Parar a simulação e voltar aos controles"
                className="layout-editor-screen-btn is-on">⏹️ Parar</button>
            </div>
          )}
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
