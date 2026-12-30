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

// Caminho ligado com poucos quadrados (Yuri: diminuiu os
// quadrados porque tinha muitos, mas aí o peão não conseguia
// pular para o cômodo vizinho — não tinha quadrado ligando).
// Regra: toda casa ligada, passagem entre cômodos vizinhos
// sempre alcançável e nenhuma casa ilhada. Onde falta ligação,
// entram só as casas de passagem (soleiras) do caminho mais
// curto entre os pedaços — as casas dele ficam, poucas como ele
// deixou.
type PathCell = { c: number; r: number; room: number };
const pathKey = (c: number, r: number) => `${c},${r}`;
function neighborRoomPairs(defs: RoomDef[]): [number, number][] {
  const pairs: [number, number][] = [];
  defs.forEach((a, i) => {
    if (a.removed) return;
    defs.forEach((b, j) => {
      if (j <= i || b.removed) return;
      const vTouch = Math.abs(a.x + a.w - b.x) < 0.25 || Math.abs(b.x + b.w - a.x) < 0.25;
      const vOverlap = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      const hTouch = Math.abs(a.y + a.h - b.y) < 0.25 || Math.abs(b.y + b.h - a.y) < 0.25;
      const hOverlap = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      if ((vTouch && vOverlap > 0.8) || (hTouch && hOverlap > 0.8)) pairs.push([i, j]);
    });
  });
  return pairs;
}
function pathNeighbors(cells: Map<string, PathCell>, cell: PathCell): PathCell[] {
  const out: PathCell[] = [];
  for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const n = cells.get(pathKey(cell.c + (dc ?? 0), cell.r + (dr ?? 0)));
    if (n) out.push(n);
  }
  return out;
}
function roomAdjacency(cells: Map<string, PathCell>): Set<string> {
  const pairs = new Set<string>();
  for (const cell of cells.values()) {
    for (const n of pathNeighbors(cells, cell)) {
      if (n.room !== cell.room)
        pairs.add(`${Math.min(cell.room, n.room)}-${Math.max(cell.room, n.room)}`);
    }
  }
  return pairs;
}
// Caminho mais curto (casa a casa) de um pedaço até outro,
// só por quadrados que o peão pode pisar.
function bfsPassage(
  cells: Map<string, PathCell>,
  starts: PathCell[],
  passable: (c: number, r: number) => boolean,
  isTarget: (cell: PathCell) => boolean,
): [number, number][] | null {
  const startKeys = new Set(starts.map((s) => pathKey(s.c, s.r)));
  const prev = new Map<string, string | null>();
  const queue: [number, number][] = [];
  for (const s of starts) { prev.set(pathKey(s.c, s.r), null); queue.push([s.c, s.r]); }
  let target: string | null = null;
  while (queue.length) {
    const [c, r] = queue.shift() as [number, number];
    const cell = cells.get(pathKey(c, r));
    if (cell && !startKeys.has(pathKey(c, r)) && isTarget(cell)) { target = pathKey(c, r); break; }
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nc = c + (dc ?? 0), nr = r + (dr ?? 0);
      if (nc < 0 || nc >= BOARD_COLS || nr < 0 || nr >= BOARD_ROWS) continue;
      if (prev.has(pathKey(nc, nr)) || !passable(nc, nr)) continue;
      prev.set(pathKey(nc, nr), pathKey(c, r));
      queue.push([nc, nr]);
    }
  }
  if (!target) return null;
  const pts: [number, number][] = [];
  let cur: string | null = target;
  while (cur && prev.get(cur)) {
    cur = prev.get(cur) as string;
    if (prev.get(cur)) {
      const [c = 0, r = 0] = cur.split(",").map(Number);
      pts.push([c, r]);
    }
  }
  return pts;
}
function addPassageCells(
  cells: Map<string, PathCell>, defs: RoomDef[],
  pts: [number, number][], mandatory?: Set<string>,
) {
  for (const [c, r] of pts) {
    if (cells.has(pathKey(c, r))) continue;
    const room = roomOfCellInDefs(defs, c, r);
    if (room < 0) continue;
    cells.set(pathKey(c, r), { c, r, room });
    mandatory?.add(pathKey(c, r));
  }
}
// Soleira direta entre dois cômodos vizinhos: casas de passagem
// só dentro dos dois cômodos, pelo caminho mais curto.
function addRoomSoleira(
  cells: Map<string, PathCell>, defs: RoomDef[], a: number, b: number,
  blocked: Set<string>, mandatory?: Set<string>, maxAdded = Infinity,
) {
  if (roomAdjacency(cells).has(`${Math.min(a, b)}-${Math.max(a, b)}`)) return;
  const starts = [...cells.values()].filter((c) => c.room === a);
  if (!starts.length || ![...cells.values()].some((c) => c.room === b)) return;
  const pts = bfsPassage(cells, starts,
    (c, r) => !blocked.has(pathKey(c, r)) && [a, b].includes(roomOfCellInDefs(defs, c, r)),
    (cell) => cell.room === b);
  // Nas casas editadas (poucas), soleira direta só quando é
  // curta; fronteira longe liga pelo caminho principal, sem
  // encher o campo de quadrados de novo.
  if (pts && pts.length <= maxAdded) addPassageCells(cells, defs, pts, mandatory);
}
// Nenhuma casa ilhada: liga cada pedaço separado ao caminho
// principal com as soleiras do caminho mais curto.
function connectAllComponents(
  cells: Map<string, PathCell>, defs: RoomDef[],
  blocked: Set<string>, mandatory?: Set<string>,
) {
  for (let guard = 0; guard < 60; guard++) {
    const comp = new Map<string, number>();
    let parts = 0;
    for (const cell of cells.values()) {
      if (comp.has(pathKey(cell.c, cell.r))) continue;
      parts += 1;
      const queue = [cell];
      comp.set(pathKey(cell.c, cell.r), parts);
      while (queue.length) {
        const cur = queue.pop() as PathCell;
        for (const n of pathNeighbors(cells, cur)) {
          if (!comp.has(pathKey(n.c, n.r))) { comp.set(pathKey(n.c, n.r), parts); queue.push(n); }
        }
      }
    }
    if (parts <= 1) return;
    const sizes = new Map<number, number>();
    for (const v of comp.values()) sizes.set(v, (sizes.get(v) ?? 0) + 1);
    const main = [...sizes.entries()].sort((x, y) => y[1] - x[1])[0]?.[0];
    const starts = [...cells.values()].filter((c) => comp.get(pathKey(c.c, c.r)) === main);
    const pts = bfsPassage(cells, starts,
      (c, r) => !blocked.has(pathKey(c, r)) && roomOfCellInDefs(defs, c, r) >= 0,
      (cell) => comp.get(pathKey(cell.c, cell.r)) !== main);
    if (!pts) return;
    addPassageCells(cells, defs, pts, mandatory);
  }
}
// Casas editadas por ele: mantém as dele (poucas) e só acrescenta
// as soleiras que faltam para o caminho ficar todo ligado, com
// passagem entre cômodos vizinhos. Cômodo de pé sem nenhuma casa
// ganha uma no centro, ligada ao caminho.
export function connectHouses(
  houses: { c: number; r: number; off?: boolean; gone?: boolean }[], defs: RoomDef[],
): { c: number; r: number; off?: boolean; gone?: boolean }[] {
  const cells = new Map<string, PathCell>();
  const blocked = new Set<string>();
  for (const h of houses) {
    const room = roomOfCellInDefs(defs, h.c, h.r);
    // gone = casa removida pelo Yuri no editor (inclusive a verde
    // de passagem ↔): não desenha, não pisa e a ligação automática
    // nunca a recria — contorna por outro quadrado se precisar.
    if (h.off || h.gone || room < 0) { if (h.off || h.gone) blocked.add(pathKey(h.c, h.r)); continue; }
    cells.set(pathKey(h.c, h.r), { c: h.c, r: h.r, room });
  }
  defs.forEach((d, i) => {
    if (d.removed || [...cells.values()].some((c) => c.room === i)) return;
    const c = Math.min(BOARD_COLS - 1, Math.max(0, Math.floor(d.x + d.w / 2)));
    const r = Math.min(BOARD_ROWS - 1, Math.max(0, Math.floor(d.y + d.h / 2)));
    if (roomOfCellInDefs(defs, c, r) === i && !blocked.has(pathKey(c, r)))
      cells.set(pathKey(c, r), { c, r, room: i });
  });
  for (const [a, b] of neighborRoomPairs(defs)) addRoomSoleira(cells, defs, a, b, blocked, undefined, 4);
  connectAllComponents(cells, defs, blocked);
  const own = new Set(houses.filter((h) => !h.off && !h.gone).map((h) => pathKey(h.c, h.r)));
  const added = [...cells.values()]
    .filter((c) => !own.has(pathKey(c.c, c.r)))
    .map((c) => ({ c: c.c, r: c.r }));
  return [...houses, ...added];
}
// Desenho padrão com poucos quadrados: tira as casas redundantes
// do anel sem desligar o caminho, sem perder passagem entre
// vizinhos e sem esvaziar cômodo (cantos e soleiras ficam).
function prunePathCells(cells: Map<string, PathCell>, mandatory: Set<string>) {
  const targetAdj = roomAdjacency(cells);
  const isConnected = (map: Map<string, PathCell>) => {
    const first = map.values().next().value as PathCell | undefined;
    if (!first) return true;
    const seen = new Set<string>([pathKey(first.c, first.r)]);
    const queue = [first];
    while (queue.length) {
      const cur = queue.pop() as PathCell;
      for (const n of pathNeighbors(map, cur)) {
        if (!seen.has(pathKey(n.c, n.r))) { seen.add(pathKey(n.c, n.r)); queue.push(n); }
      }
    }
    return seen.size === map.size;
  };
  for (let guard = 0; guard < 400; guard++) {
    const counts = new Map<number, number>();
    for (const c of cells.values()) counts.set(c.room, (counts.get(c.room) ?? 0) + 1);
    const score = (cell: PathCell) => {
      const ns = new Set(pathNeighbors(cells, cell).map((n) => pathKey(n.c, n.r)));
      const straight = (ns.has(pathKey(cell.c - 1, cell.r)) && ns.has(pathKey(cell.c + 1, cell.r)))
        || (ns.has(pathKey(cell.c, cell.r - 1)) && ns.has(pathKey(cell.c, cell.r + 1))) ? 1 : 0;
      return [-straight, -ns.size, -(counts.get(cell.room) ?? 0), cell.c, cell.r];
    };
    const candidates = [...cells.values()].sort((x, y) => {
      const sx = score(x), sy = score(y);
      for (let i = 0; i < sx.length; i++) {
        const d = (sx[i] ?? 0) - (sy[i] ?? 0);
        if (d) return d;
      }
      return 0;
    });
    let removed = false;
    for (const cell of candidates) {
      if (mandatory.has(pathKey(cell.c, cell.r))) continue;
      if ((counts.get(cell.room) ?? 0) <= 4) continue;
      const trial = new Map(cells);
      trial.delete(pathKey(cell.c, cell.r));
      if (!isConnected(trial)) continue;
      const adj = roomAdjacency(trial);
      if ([...targetAdj].some((p) => !adj.has(p))) continue;
      cells.delete(pathKey(cell.c, cell.r));
      removed = true;
      break;
    }
    if (!removed) return;
  }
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
  // Soleiras entre cômodos vizinhos (Cozinha -> Sala de Jantar
  // e todas as outras fronteiras), caminho todo ligado e poda
  // dos quadrados redundantes: poucos quadrados, sem ilha.
  // Mesmo algoritmo do motor (engine.ts).
  const mandatory = new Set<string>();
  defs.forEach((d, room) => {
    if (d.removed) return;
    const pts = [...cells.values()].filter((c) => c.room === room);
    if (!pts.length) return;
    const cs = pts.map((c) => c.c), rs = pts.map((c) => c.r);
    for (const pt of pts) {
      if ((pt.c === Math.min(...cs) || pt.c === Math.max(...cs))
        && (pt.r === Math.min(...rs) || pt.r === Math.max(...rs)))
        mandatory.add(pathKey(pt.c, pt.r));
    }
  });
  for (const [a, b] of neighborRoomPairs(defs)) addRoomSoleira(cells, defs, a, b, new Set(), mandatory);
  connectAllComponents(cells, defs, new Set(), mandatory);
  prunePathCells(cells, mandatory);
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
    ? tiles.filter((t: S) => !t.gone).map((t: S) => ({ c: t.c as number, r: t.r as number, room: t.room as number, off: !!t.off }))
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
