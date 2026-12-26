// Campo da mansão com os cômodos separados da arte deitada que o
// Yuri mandou ("te mandei duas artes escolha a melhor separe so
// comodos"): a deitada preenche a tela sem esticar, então cada
// cômodo dela virou uma peça própria (assets/comodo-*.webp),
// remontada na grade 24 x 15 casas na mesma posição e tamanho da
// arte. No editor de cômodos cada peça pode ser renomeada, movida,
// redimensionada e removida — e o desenho acompanha. Por cima, só
// o caminho de quadrados marrons embutidos no piso, desenhado
// exatamente nas casas jogáveis do motor (engine.ts).
import type { CSSProperties } from "react";
import { roomImgs } from "./campoAsset";

/* eslint-disable @typescript-eslint/no-explicit-any */
type S = any;

export const BOARD_COLS = 24;
export const BOARD_ROWS = 15;
// Proporção da folha: a da casa na arte deitada (1808 x 866),
// para preencher a tela deitada sem esticar nenhum cômodo.
export const MAP_ASPECT = 1808 / 866;

export const ROOM_NAMES = [
  "Biblioteca", "Salão do Piano", "Escritório",
  "Sala Vermelha", "Hall da Escada", "Quarto Principal",
  "Cozinha", "Pátio da Fonte", "Banheiro",
  "Sala de Estar", "Sala de Jantar", "Estufa",
];

// Um cômodo editável: nome, posição (x, y) e tamanho (w, h) em
// casas da grade 24 x 15, e se foi removido da casa.
export type RoomDef = {
  name: string; x: number; y: number; w: number; h: number; removed?: boolean;
};

// Posição e tamanho de cada cômodo como na arte deitada do Yuri.
export const DEFAULT_ROOM_DEFS: RoomDef[] = [
  { name: "Biblioteca", x: 0, y: 0, w: 6.1, h: 5.5 },
  { name: "Salão do Piano", x: 6.1, y: 0, w: 11.6, h: 5.5 },
  { name: "Escritório", x: 17.7, y: 0, w: 6.3, h: 5.5 },
  { name: "Sala Vermelha", x: 0, y: 5.5, w: 7.5, h: 4.9 },
  { name: "Hall da Escada", x: 7.5, y: 5.5, w: 9.2, h: 4.9 },
  { name: "Quarto Principal", x: 16.7, y: 5.5, w: 7.3, h: 4.9 },
  { name: "Cozinha", x: 0, y: 10.4, w: 4.3, h: 4.6 },
  { name: "Pátio da Fonte", x: 8.9, y: 10.4, w: 5.7, h: 4.6 },
  { name: "Banheiro", x: 14.6, y: 10.4, w: 3.2, h: 4.6 },
  { name: "Sala de Estar", x: 17.8, y: 10.4, w: 2.9, h: 4.6 },
  { name: "Sala de Jantar", x: 4.3, y: 10.4, w: 4.6, h: 4.6 },
  { name: "Estufa", x: 20.7, y: 10.4, w: 3.3, h: 4.6 },
];
// Compatibilidade: canto de cada cômodo na grade antiga 4 x 3.
export const ROOM_GRID: [number, number][] = DEFAULT_ROOM_DEFS.map(
  (d) => [Math.round(d.x / 6), Math.round(d.y / 5)] as [number, number],
);

const clampNum = (v: number, lo: number, hi: number, fallback: number) =>
  Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : fallback));
const round1 = (v: number) => Math.round(v * 10) / 10;

// Qualquer lista de cômodos (guardada, importada ou vinda da mesa)
// passa por aqui: valores aparados, nome com reserva e pelo menos
// 4 cômodos de pé — senão volta ao desenho da arte (null).
export function normalizeRoomDefs(raw: S): RoomDef[] | null {
  if (!Array.isArray(raw) || raw.length !== ROOM_NAMES.length) return null;
  const defs = raw.map((r: S, i: number) => {
    const d = DEFAULT_ROOM_DEFS[i] as RoomDef;
    const w = round1(clampNum(Number(r?.w), 2.5, BOARD_COLS, d.w));
    const h = round1(clampNum(Number(r?.h), 2.5, BOARD_ROWS, d.h));
    const name = typeof r?.name === "string" && r.name.trim()
      ? r.name.trim().slice(0, 28) : d.name;
    return {
      name,
      x: round1(clampNum(Number(r?.x), 0, BOARD_COLS - w, d.x)),
      y: round1(clampNum(Number(r?.y), 0, BOARD_ROWS - h, d.y)),
      w, h,
      ...(r?.removed ? { removed: true } : {}),
    };
  });
  if (defs.filter((d) => !d.removed).length < 4) return null;
  return JSON.stringify(defs) === JSON.stringify(DEFAULT_ROOM_DEFS) ? null : defs;
}
export const roomDefsOrDefault = (raw: S): RoomDef[] =>
  normalizeRoomDefs(raw) ?? DEFAULT_ROOM_DEFS.map((d) => ({ ...d }));

// Cômodo de uma casa: o cômodo de pé cujo retângulo contém o
// centro da casa (o menor, se dois se sobrepõem). -1 = nenhum
// (área de cômodo removido ou vão entre cômodos).
export function roomOfCellInDefs(defs: RoomDef[], c: number, r: number): number {
  let best = -1, bestArea = Infinity;
  defs.forEach((d, i) => {
    if (d.removed) return;
    if (c + 0.5 >= d.x && c + 0.5 < d.x + d.w && r + 0.5 >= d.y && r + 0.5 < d.y + d.h) {
      const area = d.w * d.h;
      if (area < bestArea) { best = i; bestArea = area; }
    }
  });
  return best;
}

// Casas do desenho padrão para um conjunto de cômodos: um anel de
// casas por dentro de cada cômodo, contornando os móveis, e
// soleiras ligando cômodo a cômodo até o caminho ficar todo
// ligado — sem atravessar cômodo removido. É o mesmo algoritmo do
// motor (engine.ts): o quadrado que se vê é onde o peão pisa.
export function boardTileCells(defs: RoomDef[] = DEFAULT_ROOM_DEFS):
  { c: number; r: number; room: number }[] {
  const cells = new Map<string, { c: number; r: number; room: number }>();
  const add = (c: number, r: number, room: number) => {
    if (c < 0 || c >= BOARD_COLS || r < 0 || r >= BOARD_ROWS) return;
    const key = `${c},${r}`;
    const prev = cells.get(key);
    // Sobreposição: a casa fica com o cômodo menor (o de cima).
    const area = (i: number) => (defs[i]?.w ?? 0) * (defs[i]?.h ?? 0);
    if (!prev || area(room) < area(prev.room))
      cells.set(key, { c, r, room });
  };
  defs.forEach((d, room) => {
    if (d.removed) return;
    const c0 = Math.ceil(d.x + 0.6), c1 = Math.floor(d.x + d.w - 1.6);
    const r0 = Math.ceil(d.y + 0.6), r1 = Math.floor(d.y + d.h - 1.6);
    if (c1 < c0 || r1 < r0) {
      add(Math.min(BOARD_COLS - 1, Math.max(0, Math.floor(d.x + d.w / 2))),
        Math.min(BOARD_ROWS - 1, Math.max(0, Math.floor(d.y + d.h / 2))), room);
      return;
    }
    for (let c = c0; c <= c1; c++) { add(c, r0, room); add(c, r1, room); }
    for (let r = r0; r <= r1; r++) { add(c0, r, room); add(c1, r, room); }
  });
  const inRemoved = (c: number, r: number) => defs.some((d) => d.removed
    && c + 0.5 >= d.x && c + 0.5 < d.x + d.w && r + 0.5 >= d.y && r + 0.5 < d.y + d.h);
  // Liga os pedaços do caminho: soleiras casa a casa entre os
  // pedaços mais próximos, até dar para andar pela casa toda.
  for (let guard = 0; guard < 40; guard++) {
    const list = [...cells.values()];
    const comp = new Map<string, number>();
    let parts = 0;
    for (const cell of list) {
      const key = `${cell.c},${cell.r}`;
      if (comp.has(key)) continue;
      parts += 1;
      const queue = [cell];
      comp.set(key, parts);
      while (queue.length) {
        const cur = queue.pop() as { c: number; r: number };
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const n = cells.get(`${cur.c + (dc ?? 0)},${cur.r + (dr ?? 0)}`);
          if (n && !comp.has(`${n.c},${n.r}`)) { comp.set(`${n.c},${n.r}`, parts); queue.push(n); }
        }
      }
    }
    if (parts <= 1) break;
    let bestPair: [S, S] | null = null, bestDist = Infinity;
    for (const a of list) for (const b of list) {
      if (comp.get(`${a.c},${a.r}`) === comp.get(`${b.c},${b.r}`)) continue;
      const dist = Math.abs(a.c - b.c) + Math.abs(a.r - b.r);
      if (dist < bestDist) { bestDist = dist; bestPair = [a, b]; }
    }
    if (!bestPair) break;
    const [a, b] = bestPair;
    // Caminho em L de a até b; se atravessa cômodo removido,
    // tenta o outro L; se os dois atravessam, para (o editor avisa).
    const path = (horizontalFirst: boolean) => {
      const pts: [number, number][] = [];
      let c = a.c, r = a.r;
      const stepC = () => { while (c !== b.c) { c += Math.sign(b.c - c); pts.push([c, r]); } };
      const stepR = () => { while (r !== b.r) { r += Math.sign(b.r - r); pts.push([c, r]); } };
      if (horizontalFirst) { stepC(); stepR(); } else { stepR(); stepC(); }
      return pts;
    };
    const chosen = [path(true), path(false)]
      .find((pts) => pts.every(([c, r]) => !inRemoved(c, r) || cells.has(`${c},${r}`)));
    if (!chosen) break;
    for (const [c, r] of chosen) {
      const room = roomOfCellInDefs(defs, c, r);
      add(c, r, room >= 0 ? room : a.room);
    }
  }
  return [...cells.values()];
}

export function MansionBoardArt({
  tiles, rooms, className, style, slice = false,
}: {
  tiles?: S[];
  rooms?: S;
  className?: string;
  style?: CSSProperties;
  slice?: boolean;
}) {
  const defs = roomDefsOrDefault(rooms);
  const cells = tiles && tiles.length && typeof tiles[0]?.c === "number"
    ? tiles.map((t: S) => ({ c: t.c as number, r: t.r as number, room: t.room as number, off: !!t.off }))
    : boardTileCells(defs).map((t) => ({ ...t, off: false }));
  // viewBox em px de casa: 100 por casa, folha 2400 x 1500.
  const cw = 100, ch = 100;
  return (
    <div className={className} style={{ position: "relative", overflow: "hidden", background: "#1d2b16", ...style }} aria-hidden>
      {/* Só os cômodos da arte, peça por peça: removido vira vão
          escuro, movido/redimensionado acompanha o editor. */}
      {defs.map((d, i) => (
        <div key={i} style={{
          position: "absolute",
          left: `${(d.x / BOARD_COLS) * 100}%`, top: `${(d.y / BOARD_ROWS) * 100}%`,
          width: `${(d.w / BOARD_COLS) * 100}%`, height: `${(d.h / BOARD_ROWS) * 100}%`,
          overflow: "hidden",
          background: d.removed
            ? "repeating-linear-gradient(45deg,#14100b 0 14px,#1c150d 14px 28px)"
            : "#241a10",
          boxShadow: "inset 0 0 0 2px rgba(10,6,3,.85)",
        }}>
          {!d.removed && (
            <img src={roomImgs[i]} alt="" draggable={false}
              style={{
                position: "absolute", inset: 0, width: "100%", height: "100%",
                objectFit: slice ? "cover" : "fill",
              }} />
          )}
        </div>
      ))}
      <svg viewBox={`0 0 ${BOARD_COLS * cw} ${BOARD_ROWS * ch}`} aria-hidden
        preserveAspectRatio="none"
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}>
        {/* Quadrados marrons embutidos no piso: exatamente as casas
            jogáveis, translúcidos para o cômodo continuar visível. */}
        {cells.map(({ c, r, off }) => {
          const x = c * cw, y = r * ch;
          // Casa desligada no editor de casas (ou em cômodo
          // removido): quadrado escuro com X vermelho — o peão
          // não pisa nem atravessa por ela.
          if (off) {
            return (
              <g key={`${c}-${r}`}>
                <rect x={x + 8} y={y + 8} width="84" height="84" rx="10"
                  fill="rgba(10,6,4,.78)" stroke="rgba(224,82,74,.85)" strokeWidth="3.5" />
                <path d={`M${x + 26} ${y + 26} L${x + 74} ${y + 74} M${x + 74} ${y + 26} L${x + 26} ${y + 74}`}
                  stroke="rgba(224,82,74,.95)" strokeWidth="7" strokeLinecap="round" />
              </g>
            );
          }
          return (
            <g key={`${c}-${r}`}>
              <rect x={x + 8} y={y + 11} width="84" height="84" rx="10" fill="rgba(0,0,0,.38)" />
              <rect x={x + 8} y={y + 8} width="84" height="84" rx="10"
                fill="rgba(52,33,15,.60)"
                stroke="rgba(216,178,84,.60)" strokeWidth="3" />
              <rect x={x + 19} y={y + 19} width="62" height="62" rx="7"
                fill="none" stroke="rgba(255,232,190,.20)" strokeWidth="2.5" />
              <path d={`M${x + 50} ${y + 36} L${x + 64} ${y + 50} L${x + 50} ${y + 64} L${x + 36} ${y + 50} Z`}
                fill="rgba(255,232,190,.16)" />
            </g>
          );
        })}
        <rect x="7" y="7" width={BOARD_COLS * cw - 14} height={BOARD_ROWS * ch - 14} fill="none" stroke="#0f0903" strokeWidth="16" />
        <rect x="16" y="16" width={BOARD_COLS * cw - 32} height={BOARD_ROWS * ch - 32} fill="none" stroke="rgba(201,162,39,.85)" strokeWidth="5" />
      </svg>
    </div>
  );
}
