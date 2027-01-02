// Mistério na Mansão — motor de regras (versão online).
// É o mesmo motor que roda no servidor da versão do Muse
// (original/server/src/actions.ts), sem o banco: na versão online quem
// cria a mesa é o anfitrião e o aparelho dele roda este motor,
// validando cada ação e filtrando os segredos de cada jogador antes
// de enviar (viewFor). Identidades, mãos e provas carregadas de um
// jogador nunca são enviadas para os outros.
// Mistério na Mansão — server rules engine.
// One room row holds the whole match as JSON. Every action validates the
// player token, phase and turn here; getState filters secrets per player
// (identities, hands and carried proofs never leave for other players).

/* eslint-disable @typescript-eslint/no-explicit-any */
type S = any;

// ---------------------------------------------------------------- board
export const ROOMS = [
  "Biblioteca", "Salão do Piano", "Escritório",
  "Sala Vermelha", "Hall da Escada", "Quarto Principal",
  "Cozinha", "Pátio da Fonte", "Banheiro",
  "Sala de Estar", "Sala de Jantar", "Estufa",
];
// Confronto só dentro de cômodo de verdade (Yuri): a entrada
// (Hall da Escada) e o jardim (Pátio da Fonte) NÃO contam —
// cruzar ali não rola dado de encontro, não revela prova e não
// abre rebate. Vale pelo lugar na lista, mesmo se ele renomear
// o cômodo no editor.
const ENTRANCE_ROOM = 4; // Hall da Escada = entrada
const GARDEN_ROOM = 7; // Pátio da Fonte = jardim
function isTrueRoom(room: number): boolean {
  return room >= 0 && room !== ENTRANCE_ROOM && room !== GARDEN_ROOM;
}
// Campo com os cômodos separados da arte deitada do Yuri
// ("separe so comodos"): grade 24 x 15 casas, cada cômodo é uma
// peça com nome, posição e tamanho próprios — no editor de
// cômodos ele renomeia, move, redimensiona e remove peça por
// peça, e o jogo inteiro (jogadores e TV) usa os cômodos da mesa
// (st.roomDefs). O caminho de quadrados marrons contorna os
// móveis por dentro de cada cômodo e atravessa as soleiras casa a
// casa — caminho livre, sem porta barrando, peão sempre dentro do
// quadrado. As coordenadas são % do campo (x, y); c/r são a
// coluna/linha da grade, e a vizinhança é só casa encostada em casa.
export const BOARD_COLS = 24;
export const BOARD_ROWS = 15;
export type RoomDef = { name: string; x: number; y: number; w: number; h: number; removed?: boolean };
// Posição e tamanho de cada cômodo como na arte deitada, na
// mesma ordem de ROOMS.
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
export const ROOM_GRID: [number, number][] = DEFAULT_ROOM_DEFS.map(
  (d) => [Math.round(d.x / 6), Math.round(d.y / 5)] as [number, number],
);
const clampNum = (v: number, lo: number, hi: number, fallback: number) =>
  Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : fallback));
const round1 = (v: number) => Math.round(v * 10) / 10;
// Cômodos editados passam por aqui: valores aparados, nome com
// reserva e pelo menos 4 cômodos de pé — senão vale o desenho da
// arte (null). Mesmo algoritmo da arte (boardArt.tsx).
export function normalizeRoomDefs(raw: S): RoomDef[] | null {
  if (!Array.isArray(raw) || raw.length !== ROOMS.length) return null;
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
export function roomDefsFor(st: S): RoomDef[] {
  return normalizeRoomDefs(st?.roomDefs) ?? DEFAULT_ROOM_DEFS;
}
export function roomName(st: S, room: number): string {
  return roomDefsFor(st)[room]?.name ?? roomName(st, room) ?? "mansão";
}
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
export function roomOfCell(c: number, r: number, defs: RoomDef[] = DEFAULT_ROOM_DEFS): number {
  return roomOfCellInDefs(defs, c, r);
}
type Tile = { id: number; x: number; y: number; room: number; c: number; r: number; off?: boolean };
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
// Casas do desenho padrão para os cômodos da mesa: anel de casas
// por dentro de cada cômodo + soleiras ligando os pedaços até o
// caminho ficar todo ligado, sem atravessar cômodo removido.
function buildTiles(defs: RoomDef[]): Tile[] {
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
  return [...cells.values()].map((cell, id) => ({
    id, c: cell.c, r: cell.r, room: cell.room,
    x: ((cell.c + 0.5) / BOARD_COLS) * 100,
    y: ((cell.r + 0.5) / BOARD_ROWS) * 100,
  }));
}
export const TILES: Tile[] = buildTiles(DEFAULT_ROOM_DEFS);

// Editor de casas + editor de cômodos (Yuri, no Modo
// Desenvolvedor Visual): casas e cômodos editados ficam guardados
// na mesa (st.houses / st.roomDefs) e valem para todo mundo —
// jogadores e TV veem o mesmo campo, e o peão anda só pelas casas
// ligadas, casa encostada em casa. Casa em área de cômodo
// removido fica desligada: ninguém pisa onde o cômodo saiu.
export type HouseCell = { c: number; r: number; off?: boolean; gone?: boolean };
export function normalizeHouses(raw: S, defs: RoomDef[] = DEFAULT_ROOM_DEFS): HouseCell[] | null {
  if (!Array.isArray(raw) || raw.length < 12 || raw.length > BOARD_COLS * BOARD_ROWS) return null;
  const seen = new Set<string>();
  const houses: HouseCell[] = [];
  for (const h of raw) {
    const c = Math.floor(Number(h?.c)), r = Math.floor(Number(h?.r));
    if (!Number.isFinite(c) || !Number.isFinite(r)) continue;
    if (c < 0 || c >= BOARD_COLS || r < 0 || r >= BOARD_ROWS) continue;
    const key = `${c},${r}`;
    if (seen.has(key)) continue;
    seen.add(key);
    houses.push(h?.gone ? { c, r, gone: true } : h?.off ? { c, r, off: true } : { c, r });
  }
  // Precisa sobrar caminho de verdade: pelo menos 12 casas ligadas
  // dentro de cômodos de pé, senão volta às casas do desenho.
  const onCount = houses.filter((h) => !h.off && !h.gone && roomOfCellInDefs(defs, h.c, h.r) >= 0).length;
  if (houses.length < 12 || onCount < 12) return null;
  // Casas dele, poucas como ele deixou, + só as soleiras que
  // faltam: caminho todo ligado, passagem entre vizinhos.
  return connectHouses(houses, defs);
}
export function tilesFromHouses(houses: HouseCell[], defs: RoomDef[] = DEFAULT_ROOM_DEFS): Tile[] {
  // Casa removida (gone) não vira quadrado nenhum no campo.
  return houses.filter((h) => !h.gone).map((h, id) => {
    const room = roomOfCellInDefs(defs, h.c, h.r);
    return {
      id, c: h.c, r: h.r, room: room >= 0 ? room : 4,
      x: ((h.c + 0.5) / BOARD_COLS) * 100,
      y: ((h.r + 0.5) / BOARD_ROWS) * 100,
      ...(h.off || room < 0 ? { off: true } : {}),
    };
  });
}
const tilesCache = new Map<string, Tile[]>();
export function tilesFor(st: S): Tile[] {
  const defs = roomDefsFor(st);
  const key = JSON.stringify([st?.houses ?? null, defs]);
  const cached = tilesCache.get(key);
  if (cached) return cached;
  const houses = normalizeHouses(st?.houses, defs);
  const tiles = houses ? tilesFromHouses(houses, defs) : buildTiles(defs);
  if (tilesCache.size > 24) tilesCache.clear();
  tilesCache.set(key, tiles);
  return tiles;
}
// Cômodos que valem para o jogo: de pé e com pelo menos uma casa
// ligada para pisar. Crime, provas e sorteios só caem neles —
// cômodo removido (ou sem casa) nunca recebe prova nem peão.
export function playableRooms(st: S): number[] {
  const defs = roomDefsFor(st);
  const withTile = new Set(tilesFor(st).filter((t) => !t.off).map((t) => t.room));
  return defs.map((_, i) => i).filter((i) => !defs[i]?.removed && withTile.has(i));
}
export const DOORS = [
  { id: "d1", a: 0, b: 11, combo: [3, 6] },
  { id: "d2", a: 2, b: 10, combo: [2, 5] },
  { id: "d3", a: 5, b: 6, combo: [1, 4] },
];
// Vizinhança: só casas encostadas (cima/baixo/esquerda/direita) na
// grade — o caminho desenhado é exatamente o caminho jogável.
// Casa desligada no editor de casas não entra no caminho: o peão
// não pisa nem atravessa por ela.
const tileAt = (x: number, y: number) =>
  TILES.reduce((best, t) =>
    Math.hypot(t.x - x, (t.y - y) * (BOARD_COLS / BOARD_ROWS)) <
    Math.hypot(best.x - x, (best.y - y) * (BOARD_COLS / BOARD_ROWS)) ? t : best).id;
function reachableTiles(st: S, fromTile: number, steps: number): number[] {
  return [...tilePaths(st, fromTile, steps).keys()];
}
function tilePaths(st: S, fromTile: number, steps: number): Map<number, number[]> {
  // Peão um sentido só (Yuri, 01/01): tirou 6, anda 6 casas
  // seguindo o caminho — não avança 3 e volta 3, não passa pela
  // mesma casa duas vezes na mesma jogada. Pode virar esquina se
  // o caminho virar, mas sem voltar para trás. A tela mostra só
  // o número final do dado nas casas onde ele pode parar.
  const tiles = tilesFor(st);
  const byCell = new Map(tiles.filter((t) => !t.off).map((t) => [`${t.c},${t.r}`, t.id]));
  const start = tiles[fromTile];
  const out = new Map<number, number[]>();
  if (!start || start.off) return out;
  if (steps <= 0) { out.set(fromTile, [fromTile]); return out; }
  const bestTurns = new Map<number, number>();
  const seen = new Set<number>([fromTile]);
  const path = [fromTile];
  const turnsOf = (candidate: number[]) => {
    let turns = 0;
    for (let i = 2; i < candidate.length; i++) {
      const a = tiles[candidate[i - 2] as number], b = tiles[candidate[i - 1] as number], c = tiles[candidate[i] as number];
      if (a && b && c && (b.c - a.c !== c.c - b.c || b.r - a.r !== c.r - b.r)) turns += 1;
    }
    return turns;
  };
  const walk = (tile: number, left: number) => {
    if (left === 0) {
      const turns = turnsOf(path);
      if (!out.has(tile) || turns < (bestTurns.get(tile) ?? 99)) {
        out.set(tile, [...path]);
        bestTurns.set(tile, turns);
      }
      return;
    }
    const cell = tiles[tile];
    if (!cell) return;
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const next = byCell.get(`${cell.c + (dc ?? 0)},${cell.r + (dr ?? 0)}`);
      if (next === undefined || seen.has(next)) continue;
      seen.add(next); path.push(next);
      walk(next, left - 1);
      path.pop(); seen.delete(next);
    }
  };
  walk(fromTile, steps);
  return out;
}
function tilesInRoom(st: S, room: number): Tile[] {
  return tilesFor(st).filter((t) => t.room === room && !t.off);
}
// Casa marrom LADO A LADO com quem já está no cômodo (reteste
// oficial 2b: peões do mesmo cômodo afastados na diagonal, um
// sobre a área de outro cômodo). Quem chega (início, passagem
// secreta, barulho) pousa na casa livre encostada nos ocupantes
// — mesma fileira primeiro — sempre dentro do cômodo certo.
// Cômodo vazio: casa mais perto do centro dele. Nunca sorteio
// solto pelo cômodo inteiro.
function tileBesideOccupants(st: S, room: number, selfId?: string): Tile | null {
  const tiles = tilesInRoom(st, room);
  if (!tiles.length) return null;
  const all = tilesFor(st);
  const occupants = (st.players ?? [])
    .filter((x: S) => x.id !== selfId && x.room === room && typeof x.tile === "number")
    .map((x: S) => all[x.tile])
    .filter((t: S) => t && t.room === room && !t.off);
  const taken = new Set(occupants.map((t: S) => t.id));
  const cx = tiles.reduce((n, t) => n + t.c, 0) / tiles.length;
  const cy = tiles.reduce((n, t) => n + t.r, 0) / tiles.length;
  const score = (t: Tile) => {
    const center = Math.abs(t.c - cx) + Math.abs(t.r - cy) * 1.6;
    if (!occupants.length) return center;
    const beside = Math.min(...occupants.map((o: S) =>
      Math.abs(t.c - o.c) + Math.abs(t.r - o.r) * 2.2));
    return beside * 10 + center * 0.35 + (taken.has(t.id) ? 100 : 0);
  };
  return [...tiles].sort((a, b) => score(a) - score(b))[0] ?? null;
}
function setRoom(st: S, p: S, room: number) {
  const tile = tileBesideOccupants(st, room, p.id);
  if (tile) {
    p.room = room;
    p.tile = tile.id;
    pruneEncounterPairs(st);
    return;
  }
  const any = tilesFor(st).filter((t) => !t.off);
  const anyTile = any[Math.floor(Math.random() * any.length)];
  if (anyTile) { p.tile = anyTile.id; p.room = anyTile.room; }
  pruneEncounterPairs(st);
}
const randomRoom = (st: S) => {
  const rooms = playableRooms(st);
  return rooms[Math.floor(Math.random() * rooms.length)] ?? 4;
};

// ---------------------------------------------------------------- cards
type CardDef = { name: string; text: string; kind: "acao" | "acao-resposta"; role?: string; target?: "outro" | "dois" | "suspeito" | "comodo"; copies: number };
const ACTION_CARDS: Record<string, CardDef> = {
  falsa_acusacao: { name: "Falsa Acusação", text: "Ganhe +1 de credibilidade agora e perca 1 ao final da rodada.", kind: "acao", copies: 2 },
  evidencia_clara: { name: "Evidência Clara", text: "Ganhe +3 de credibilidade e o jogador apontado perde 2.", kind: "acao-resposta", target: "outro", copies: 1 },
  manipulacao: { name: "Manipulação", text: "Você não ganha nem perde credibilidade nesta rodada, incluindo a investigação com o Detetive, até ela acabar.", kind: "acao-resposta", copies: 1 },
  substituicao: { name: "Substituição", text: "Troque de lugar (cômodo) com outro jogador.", kind: "acao", target: "outro", copies: 1 },
  fuga: { name: "Fuga Estratégica", text: "Carta de Ação: escape da situação e cancele silêncio e bloqueio sobre você. A fuga entra na história como cena de distração.", kind: "acao-resposta", copies: 3 },
  pistas_falsas: { name: "Pistas Falsas", text: "Plante pistas falsas: você perde 2 de credibilidade depois que a rodada acabar.", kind: "acao", copies: 2 },
  troca_lugares: { name: "Troca de Lugares", text: "Troque de cômodo com outro jogador.", kind: "acao-resposta", target: "outro", copies: 1 },
  silencio: { name: "Silêncio Forçado", text: "Um jogador fica sem falar por uma rodada (não vota nem responde).", kind: "acao-resposta", target: "outro", copies: 3 },
  roubo_pista: { name: "Roubo de Pista", text: "Pegue uma prova de outro jogador. Se ele tiver prova, você perde 3 de credibilidade ao ser descoberto.", kind: "acao", target: "outro", copies: 2 },
  revelacao_parcial: { name: "Revelação Parcial", text: "Force um jogador a mostrar uma prova; ele perde 1 de credibilidade.", kind: "acao", target: "outro", copies: 1 },
  interrogatorio_extra: { name: "Interrogatório Extra", text: "O Detetive interroga um jogador a mais nesta rodada; esse jogador perde 1 de credibilidade.", kind: "acao", target: "suspeito", copies: 1 },
  mudanca_ordem: { name: "Mudança de Ordem", text: "Inverta o sentido da ordem de jogo a partir da próxima rodada.", kind: "acao", copies: 1 },
  desconfianca: { name: "Desconfiança", text: "Um jogador perde 1 de credibilidade.", kind: "acao", target: "outro", copies: 1 },
  testemunho_falso: { name: "Testemunho Falso", text: "Aumente ou reduza a credibilidade de alguém em 1 (o jogo sorteia o sentido se você não escolher).", kind: "acao-resposta", target: "outro", copies: 1 },
  escolha_dupla: { name: "Escolha Dupla", text: "Compre duas cartas e fique com as duas (a mão pode passar de 3 até o fim da rodada).", kind: "acao", copies: 3 },
  esconder_pista: { name: "Esconder Pista", text: "Esconda uma prova que você carrega em um cômodo sorteado da mansão.", kind: "acao-resposta", copies: 1 },
  informante: { name: "Informante Secreto", text: "Compre uma carta e revele só para o Detetive. Ganhe +1 de credibilidade.", kind: "acao", copies: 1 },
  troca_discreta: { name: "Troca Discreta", text: "Troque uma carta da sua mão com uma carta aleatória de outro jogador, sem ninguém ver.", kind: "acao", target: "outro", copies: 1 },
  duvida_fatal: { name: "Dúvida Fatal", text: "Escolha dois jogadores e troque a credibilidade deles.", kind: "acao", target: "dois", copies: 1 },
  efeito_domino: { name: "Efeito Dominó", text: "Maior credibilidade perde 1; menor credibilidade ganha 1.", kind: "acao", copies: 1 },
  forjar_prova: { name: "Forjar Prova", text: "Carta curinga de Ação: pegue uma carta escrita “Pista Falsa” e adicione ao cômodo escolhido. Quem achar pode entregar ao Detetive — ele examina e descobre quem forjou. Não conta para encerrar o jogo.", kind: "acao", target: "comodo", copies: 1 },
  passagem_secreta: { name: "Passagem Secreta", text: "Ache uma passagem secreta e apareça em qualquer cômodo da mansão. A cena entra na história.", kind: "acao-resposta", target: "comodo", copies: 3 },
  descoberta_tardia: { name: "Descoberta Tardia", text: "Pegue uma prova escondida de um cômodo sorteado, se houver.", kind: "acao", copies: 1 },
  confissao: { name: "Confissão Suspeita", text: "Force o Detetive a fazer sua interrogação na próxima rodada. Ganhe +1 de credibilidade.", kind: "acao", copies: 1 },
  falso_testemunho: { name: "Falso Testemunho", text: "A próxima pessoa interrogada perde 2 de credibilidade automaticamente.", kind: "acao-resposta", copies: 1 },
  desvio: { name: "Desvio de Atenção", text: "Só Cúmplice: o Detetive interroga outro jogador em vez do alvo; um jogador à sua escolha perde 1.", kind: "acao-resposta", role: "cumplice", target: "outro", copies: 1 },
  destruicao: { name: "Destruição de Pista", text: "Só Cúmplice: remova uma prova revelada/entregue do jogo.", kind: "acao-resposta", role: "cumplice", copies: 1 },
  troca_identidade: { name: "Troca de Identidade", text: "Só Cúmplice: na votação final, o Assassino troca de lugar com outro jogador. Ganhe +2 de credibilidade agora.", kind: "acao", role: "cumplice", copies: 1 },
  alibi: { name: "Álibi Falso", text: "Só Assassino: +2 de credibilidade por uma rodada.", kind: "acao-resposta", role: "assassino", copies: 1 },
  troca_suspeito: { name: "Troca de Suspeito", text: "Só Assassino: outro jogador perde 3 de credibilidade.", kind: "acao-resposta", role: "assassino", target: "outro", copies: 2 },
  intuicao: { name: "Intuição", text: "Só Detetive: interrogue dois jogadores na rodada (um jogador perde 1 de credibilidade).", kind: "acao", role: "detetive", target: "suspeito", copies: 2 },
  ultima_reviravolta: { name: "Última Reviravolta", text: "Só Detetive: todos os jogadores perdem uma prova que carregam (ela volta escondida a um cômodo).", kind: "acao", role: "detetive", copies: 2 },
  cumplice: { name: "Cúmplice", text: "Você é o Cúmplice. Esta carta fica na sua mão até o fim, ocupa 1 dos 3 lugares e não pode ser descartada. Não deixe ninguém descobrir!", kind: "acao", role: "cumplice", copies: 1 },
};
const EVENT_CARDS: Record<string, { name: string; text: string }> = {
  mega_discurso: { name: "Mega Discurso", text: "Quem puxou discursa, rola o dado e ganha credibilidade conforme o resultado (metade do dado, arredondado para cima)." },
  apagao: { name: "Apagão", text: "As luzes apagam! Todos perdem a carta de Ação na próxima rodada." },
  barulho: { name: "Barulho Estranho", text: "Um barulho estranho ecoa: todos trocam de sala (cômodos sorteados)." },
  pista_perdida: { name: "Pista Perdida", text: "Uma pista escondida é removida do jogo." },
  nova_testemunha: { name: "Nova Testemunha", text: "O jogador de menor credibilidade ganha uma prova extra (não conta para encerrar)." },
  voto_confianca: { name: "Voto de Confiança", text: "O jogador de maior credibilidade pega uma carta de Ação de outro jogador." },
  panico_geral: { name: "Pânico Geral", text: "Jogadores podem trocar provas secretamente: as provas carregadas são embaralhadas entre quem carrega." },
  investigacao_avancada: { name: "Investigação Avançada", text: "Na próxima interrogação, o Detetive puxa uma carta extra do baralho embaralhado para a mesma pessoa." },
  rumores: { name: "Rumores Espalhados", text: "Todos ganham ou perdem 1 de credibilidade, no sorteio." },
  porta_trancada: { name: "Porta Trancada", text: "Quem estiver num cômodo sorteado fica em prisão nele por uma rodada." },
  mudanca_entrevista: { name: "Mudança de Ordem na Entrevista", text: "A ordem dos interrogatórios inverte e o sentido do jogo muda." },
  bloqueio: { name: "Bloqueio Temporário", text: "Um jogador sorteado fica uma rodada sem jogar (mas pode usar Resposta)." },
  reviravolta_investigacao: { name: "Reviravolta na Investigação", text: "Se quem puxou tem a maior credibilidade, todos revelam uma carta; se tem menos, troca uma carta com alguém." },
  panico_total: { name: "Pânico Total", text: "Todos devem trocar uma carta de Ação entre si (rodízio de cartas)." },
  prova_crucial: { name: "Prova Crucial", text: "O jogador de maior credibilidade revela uma prova ao grupo e ganha +1." },
  sala_escura: { name: "Sala Escura", text: "O próximo jogador a entrar num cômodo novo não pode pegar prova nesta rodada." },
  reviravolta: { name: "Reviravolta", text: "O jogador de menor credibilidade pode descartar uma prova e pegar outra escondida." },
  verdade_mentira: { name: "Verdade ou Mentira", text: "Todos declaram se carregam uma prova importante, sem mostrar." },
  pista_final: { name: "Pista Final", text: "Uma última pista aparece escondida num cômodo (não conta para encerrar)." },
  desconfianca_geral: { name: "Desconfiança Geral", text: "Todos perdem 1 de credibilidade." },
  revelacao_inesperada: { name: "Revelação Inesperada", text: "Um jogador aleatório mostra uma prova sem contexto e perde 1 de credibilidade." },
  ordem_coronel: { name: "Ordem do Coronel — Detetive Suspenso", text: "O Coronel suspende o Detetive atual por duas rodadas. Quem puxou assume o caso como falso Detetive, mas mantém a credibilidade normal dele na conta — pode ser preso no final." },
};
const DETECTIVE_CARDS: Record<string, { name: string; text: string }> = {
  testemunha_ocular: { name: "Testemunha Ocular", text: "Escolha um jogador: ele revela uma carta da mão para todos." },
  dedo_duro: { name: "Dedo Duro", text: "Escolha um jogador: ele responde sim ou não se carrega uma prova." },
  mentira_exposta: { name: "Mentira Exposta", text: "Se alguém mentiu, perde a próxima vez. O jogador de menor credibilidade perde a próxima vez." },
  falsas_pistas: { name: "Falsas Pistas", text: "Troque uma carta da mão de um jogador por uma aleatória do baralho de Ação." },
  jogo_psicologico: { name: "Jogo Psicológico", text: "Um jogador descarta uma carta da mão." },
  pressao_policial: { name: "Pressão Policial", text: "Todos revelam uma carta da mão." },
  duvida_razoavel: { name: "Dúvida Razoável", text: "Olhe secretamente uma carta da mão de um jogador (só você vê)." },
  infiltrado: { name: "Infiltrado", text: "Pegue uma carta aleatória da mão de um jogador, olhe e devolva (só você vê)." },
  teste_confianca: { name: "Teste de Confiança", text: "Troque uma carta da sua mão por uma de outro jogador, sem olhar." },
  investigacao_reaberta: { name: "Investigação Reaberta", text: "Force um jogador a trocar uma carta com o baralho de Ação." },
  verdade_consequencia: { name: "Verdade ou Consequência", text: "Pergunte sobre o caso: quem recusar perde a próxima rodada. O alvo perde 1 de credibilidade ou responde." },
  prova_irrefutavel: { name: "Prova Irrefutável", text: "Revele uma carta sua e descarte outra da mão. A pessoa interrogada ganha +1 de credibilidade." },
};
// Interrogation questions: the Detective looks the suspect in the eye
// and asks, out loud, one by one. {nome} {personalidade} {comodo}
// {crime} are filled per interrogated player.
const DETECTIVE_QUESTIONS = [
  "{nome}, onde você estava quando o crime aconteceu em {crime}? Responda.",
  "O que você estava fazendo em {comodo}, {nome}? E não me venha com história ensaiada.",
  "{nome}, quem você viu perto de {crime} naquela noite?",
  "Se você é inocente, {nome}, por que a sua credibilidade está onde está?",
  "O que você está escondendo da mesa, {nome}? Uma prova? Um segredo? Fale.",
  "Quem você acha que é o Assassino, {nome}? E por que eu deveria acreditar em você?",
  "{nome}, o que {personalidade} viu nesta mansão que os outros não viram?",
  "Você tocou em alguma prova nesta rodada, {nome}? Sim ou não.",
  "{nome}, por que você cruzou com quem cruzou em {comodo}? Coincidência?",
  "Última chance de falar a verdade, {nome}: o que aconteceu em {crime}?",
];
const PROOF_DEFS: Record<string, { name: string; req: string; test: (d: number) => boolean }> = {
  objeto: { name: "Objeto Ensanguentado", req: "tirar 6 no dado", test: (d) => d === 6 },
  pegada: { name: "Pegada Suspeita", req: "tirar mais que 3 (+3)", test: (d) => d > 3 },
  anotacao: { name: "Anotação Misteriosa", req: "tirar menos que 5 (−5)", test: (d) => d < 5 },
  testemunha: { name: "Testemunha Ocular", req: "tirar menos que 3 (−3)", test: (d) => d < 3 },
  dna: { name: "Vestígio de DNA", req: "tirar mais que 1 (+1)", test: (d) => d > 1 },
  fragmento: { name: "Fragmento de Roupas", req: "tirar 2 ou mais (2+)", test: (d) => d >= 2 },
  chave: { name: "Chave de um Cômodo", req: "tirar mais que 3 (+3)", test: (d) => d > 3 },
  item: { name: "Item Fora do Lugar", req: "tirar menos que 4 (−4)", test: (d) => d < 4 },
  pista_falsa: { name: "Pista Falsa", req: "tirar 2 ou mais (2+)", test: (d) => d >= 2 },
};
const REAL_PROOF_DEFS = Object.keys(PROOF_DEFS).filter((def) => def !== "pista_falsa");
// Personality cards (RPG interpretation only — they never reveal the
// secret role). Each suspect is dealt one at match start, no repeats;
// the credibility cartela sits next to this card, per Yuri's rules.
const PERSONALITIES = [
  { name: "A Viúva Elegante", gender: "f", icon: "🖤", trait: "Elegante e enigmática; ninguém sabe o que ela realmente perdeu.", phrase: "“O luto me ensinou a observar em silêncio.”" },
  { name: "O Mordomo Fiel", gender: "m", icon: "🎩", trait: "Serve a casa há décadas e conhece cada corredor — e cada segredo.", phrase: "“A casa fala. Eu apenas escuto.”" },
  { name: "A Jornalista Curiosa", gender: "f", icon: "📰", trait: "Anota tudo, pergunta demais e adora uma boa manchete.", phrase: "“Isso vai dar uma matéria e tanto…”" },
  { name: "O Médico da Família", gender: "m", icon: "🩺", trait: "Calmo sob pressão; já viu esta família nos piores dias.", phrase: "“Respirem. Vamos aos fatos.”" },
  { name: "O Herdeiro Arrogante", gender: "m", icon: "👑", trait: "Acha que a mansão já é dele — e que ninguém pode prendê-lo.", phrase: "“Você sabe com quem está falando?”" },
  { name: "A Governanta Silenciosa", gender: "f", icon: "🗝️", trait: "Vê tudo e fala pouco. As chaves da casa passam por ela.", phrase: "“Eu só cuido da casa. Só isso.”" },
  { name: "O Padre Visitante", gender: "m", icon: "⛪", trait: "Veio abençoar a casa e acabou no meio do mistério.", phrase: "“Que a verdade nos liberte.”" },
  { name: "A Atriz Famosa", gender: "f", icon: "🎭", trait: "Transforma qualquer conversa em cena; chora sob encomenda.", phrase: "“Queridos, isso é melhor que teatro!”" },
  { name: "A Herdeira Rebelde", gender: "f", icon: "🌹", trait: "Fugiu das regras da família, mas voltou na pior noite.", phrase: "“Não nasci para obedecer ninguém.”" },
  { name: "O Sobrinho Ambicioso", gender: "m", icon: "💼", trait: "De olho na herança e em quem está na frente dele.", phrase: "“Eu só quero o que é justo. Tudo.”" },
];
const DETECTIVE_PERSONALITY = { name: "O Detetive", icon: "🕵️", trait: "Mestre da mesa: conduz a investigação, interroga e conta a história final.", phrase: "“Ninguém sai da mansão até eu saber a verdade.”" };
const PERSONALITY_BY_NAME: Record<string, S> = Object.fromEntries(
  [...PERSONALITIES, DETECTIVE_PERSONALITY].map((x) => [x.name, x]),
);
// Names dealt by older builds still resolve to a card.
PERSONALITY_BY_NAME["A Detetive"] = DETECTIVE_PERSONALITY;
PERSONALITY_BY_NAME["A Viúva Misteriosa"] = PERSONALITIES[0];
PERSONALITY_BY_NAME["A Governanta"] = PERSONALITIES[5];
// Personalidades de versões antigas caem na mais parecida das 10.
PERSONALITY_BY_NAME["A Cantora de Ópera"] = PERSONALITIES[7];
PERSONALITY_BY_NAME["O Jardineiro Calado"] = PERSONALITIES[1];
PERSONALITY_BY_NAME["A Faxineira Observadora"] = PERSONALITIES[5];
PERSONALITY_BY_NAME["O Cozinheiro da Casa"] = PERSONALITIES[3];
const personalityInfo = (name: string | null) => (name ? PERSONALITY_BY_NAME[name] ?? null : null);
export const COLORS = ["#c9a227", "#2e7d5b", "#9e2b25", "#3a6ea5", "#8e5ea2", "#d2691e", "#4fa3a5", "#b03060"];
const BOT_NAMES = ["Helena", "Rafael", "Camila", "Bruno", "Marina", "Otávio", "Lívia"];
// Gênero dos robôs: a personalidade sorteada tem que combinar com
// o nome — nada de "Helena, O Sobrinho" nem "Rafael, A Viúva"
// (teste no site oficial, 31/12).
const BOT_GENDER: Record<string, string> = {
  Helena: "f", Rafael: "m", Camila: "f", Bruno: "m",
  Marina: "f", "Otávio": "m", "Lívia": "f",
};
// Gênero de quem é citado na história (teste 31/12: "Camila foi
// atingido"): nome de robô manda; gente segue a personalidade
// sorteada ("A Herdeira" = ela, "O Sobrinho" = ele).
const isFemalePlayer = (p: S) => BOT_GENDER[p?.name] === "f"
  || personalityInfo(p?.personality)?.gender === "f"
  || String(p?.personality ?? "").startsWith("A ");
const adjFor = (p: S, masc: string, fem: string) => (isFemalePlayer(p) ? fem : masc);

// ---------------------------------------------------------------- helpers
const d6 = () => 1 + Math.floor(Math.random() * 6);
const uid = () => Math.random().toString(36).slice(2, 10);
function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
}
const pick = (arr: S[]): S => arr[Math.floor(Math.random() * arr.length)];
export function log(st: S, text: string, kind = "info") {
  st.seq = (st.seq ?? 0) + 1;
  st.biography.push({ seq: st.seq, round: st.round ?? 0, text, kind });
  if (st.biography.length > 300) st.biography.splice(0, st.biography.length - 300);
}
function notice(p: S, text: string) {
  p.notices = [...(p.notices ?? []), text].slice(-5);
}
// Empate ganha (Yuri): regra única — só atinge se o Detetive
// tirar MAIOR que o interrogado. 5x5 escapa, sem exceção.
const interrogationHit = (targetRoll: number, detectiveRoll: number) =>
  detectiveRoll > targetRoll;
function setDice(st: S, label: string, rolls: { name: string; value: number }[], text: string, extra: S = {}) {
  st.seq = (st.seq ?? 0) + 1;
  st.lastDice = { seq: st.seq, label, rolls, text, ...extra };
}
// Cena de título grande (Yuri): tela escurece, título animado e
// narração em tudo — abertura de rodada, acabou a brincadeira,
// votação, prisão, carta jogada. A tela mostra e some sozinha;
// nunca trava a partida.
function setScene(st: S, kind: string, title: string, subtitle: string, text = "", extra: S = {}) {
  st.seq = (st.seq ?? 0) + 1;
  st.lastScene = { seq: st.seq, kind, title, subtitle, text, round: st.round ?? 0, ...extra };
}
const actorOf = (p: S) => p ? { name: p.name, personality: p.personality ?? null, color: p.color } : null;
export const playerById = (st: S, id: string) => st.players.find((p: S) => p.id === id);

// ---------------------------------------------------------------- história viva (RPG)
// Yuri: frases com mais emoção e personalidade; conforme as cartas
// são jogadas, elas vão criando a história na aba do bate-papo.
// Cada carta pública vira uma cena escrita no chat — quem usou, em
// quem, o que aconteceu, a fala de quem jogou e a reação do alvo —
// e a mesma cena entra na biografia viva. Os jogadores respondem e
// interpretam no próprio bate-papo, então a história continua sendo
// RPG, não só um registro frio. Segredos continuam segredos: a cena
// só conta o que a mesa já viu (nunca papel secreto nem prova
// escondida). Tudo entra na história, sem exceção (Yuri): até a
// Fuga Estratégica, que é carta de Ação (não habilidade), entra
// como cena gerada — distração na mesa, personagem aproveita e corre.
export const PERSONALITY_LINES: Record<string, Record<string, string[]>> = {
  "A Viúva Elegante": {
    carta: ["Não confundam meu silêncio com fraqueza. Esta é a minha resposta.", "O luto me ensinou a esperar… e a escolher a hora de ferir."],
    alvo: ["Você ousa apontar para mim? Então sustente o meu olhar.", "Cuidado, querido. Quem me subestima costuma se arrepender."],
    rebate: ["Achou que eu ficaria calada? Que falta de imaginação."],
    evento: ["Mais um drama nesta casa. A mansão adora plateia."],
    confronto: ["Não se aproxime. O luto não me fez fraca."],
    interrogacao: ["Pergunte, Detetive. Minha dor não é confissão."],
    voto: ["Eu observo em silêncio há muito tempo. É você."],
    pista: ["Interessante… isso muda tudo, queridos."],
    prisao: ["Isso é um ultraje. Vocês vão lembrar deste erro."],
    vitoria: ["Em silêncio, eu observava tudo. E venci."],
  },
  "O Mordomo Fiel": {
    carta: ["Com licença. A casa pediu uma providência, e eu obedeci.", "Sirvo esta mansão há décadas. Sei exatamente onde apertar."],
    alvo: ["Senhor, por favor. A casa exige compostura — e verdade.", "Se vai me acusar, faça-o olhando nos meus olhos."],
    rebate: ["Perdão pela ousadia, mas a casa não aceita essa jogada."],
    evento: ["Como a casa desejar… embora eu tema o que vem agora."],
    confronto: ["Por favor, sem escândalo. A mansão já ouviu demais."],
    interrogacao: ["Estou à disposição, Detetive. Como sempre estive."],
    voto: ["A casa falou comigo a noite inteira. Eu apenas escutei."],
    pista: ["A casa deixou um sinal. E eu reconheci."],
    prisao: ["Se é a vontade da casa… eu aceito, de cabeça erguida."],
    vitoria: ["A casa fala. Eu apenas escutei até o fim."],
  },
  "A Jornalista Curiosa": {
    carta: ["Segura essa manchete: eu não vou deixar essa história escapar!", "Anota aí, Brasil: a mesa acabou de virar notícia!"],
    alvo: ["Você quer me calar? Ótimo, isso só confirma a matéria!", "Conta tudo! Quem, onde, quando — e por que eu?"],
    rebate: ["Plantão urgente: reviravolta na mansão, ao vivo!"],
    evento: ["Isso vai dar manchete de primeira página!"],
    confronto: ["Fala, fala! Quem cala numa hora dessas esconde o quê?"],
    interrogacao: ["Detetive, posso gravar? Minha inocência merece registro."],
    voto: ["As provas, os olhares, os silêncios… a manchete é você."],
    pista: ["EXCLUSIVO! Achei a pista, Brasil!"],
    prisao: ["Censura! Vou escrever tudo, nem que seja da cadeia!"],
    vitoria: ["Manchete pronta: a verdade venceu na mansão!"],
  },
  "O Médico da Família": {
    carta: ["Respirem. Eu vou tratar esta mesa antes que o mal se espalhe.", "Diagnóstico feito. Agora vem o remédio — e ele é amargo."],
    alvo: ["Calma. Acusar sem exame é assim que inocentes morrem.", "Meu pulso está firme. O seu, nem tanto."],
    rebate: ["Não. Esse sintoma eu não deixo passar."],
    evento: ["Quadro clínico da casa: piorando rapidamente."],
    confronto: ["Ninguém precisa se machucar. Mas ninguém sai sem responder."],
    interrogacao: ["Pode perguntar, Detetive. Sem anestesia."],
    voto: ["Todos os sintomas apontam para a mesma pessoa."],
    pista: ["Isso é um sintoma claro do que aconteceu aqui."],
    prisao: ["Preso? E quem cuida dos doentes desta casa?"],
    vitoria: ["Caso tratado. Paciente: a verdade."],
  },
  "O Herdeiro Arrogante": {
    carta: ["Você sabe com quem está falando? Então assista e aprenda.", "Esta mansão já é minha. A mesa também vai ser."],
    alvo: ["Você ousa? Eu compro esta casa e mando te calar!", "Acusar o herdeiro? Que ousadia… e que erro."],
    rebate: ["Ninguém me encurrala na minha própria casa!"],
    evento: ["Outra palhaçada? Resolvam isso, eu tenho uma herança a proteger."],
    confronto: ["Sai da frente. Herdeiro não pede licença."],
    interrogacao: ["Detetive, escolha bem as palavras. Meu sobrenome pesa."],
    voto: ["Eu não erro pessoas. E você fede a culpa."],
    pista: ["Até que enfim algo à altura da minha inteligência."],
    prisao: ["Preso?! Meu advogado vai destruir vocês!"],
    vitoria: ["Como eu disse: esta casa sempre foi minha."],
  },
  "A Governanta Silenciosa": {
    carta: ["Eu vejo tudo nesta casa. Agora vocês vão ver também.", "As chaves passam por mim. E os segredos também."],
    alvo: ["Eu só cuido da casa… mas sei onde cada um pisou.", "Fale baixo. As paredes desta mansão têm memória."],
    rebate: ["Não. Eu tranquei essa porta por um motivo."],
    evento: ["Pronto. A casa virou de cabeça para baixo de novo."],
    confronto: ["Eu limpei esse canto. Sei o que não estava aqui."],
    interrogacao: ["Eu falo pouco, Detetive. Mas quando falo, é verdade."],
    voto: ["Vi o que ninguém viu. E foi você."],
    pista: ["Isso não estava aqui ontem. Eu arrumei este cômodo."],
    prisao: ["Presa eu? Quem vai cuidar desta mansão agora?"],
    vitoria: ["Eu disse pouco. Mas vi tudo."],
  },
  "O Padre Visitante": {
    carta: ["Que a verdade nos liberte — mesmo que doa.", "Vim abençoar esta casa, mas antes preciso expor o mal."],
    alvo: ["Filho, acusar sem prova também é pecado.", "Que Deus me perdoe, mas eu não vou me calar."],
    rebate: ["O mal se revela quando é confrontado. Continue."],
    evento: ["Senhor, dai-nos força. Esta noite ficou mais escura."],
    confronto: ["Olhe nos meus olhos e diga que sua alma está limpa."],
    interrogacao: ["Detetive, minha consciência está diante de Deus."],
    voto: ["Rezei por esta resposta. E ela tem o seu nome."],
    pista: ["Até nas trevas, uma luz aparece."],
    prisao: ["Se esta é a minha cruz, eu a carrego sem mentir."],
    vitoria: ["A verdade libertou esta casa. Amém."],
  },
  "A Atriz Famosa": {
    carta: ["Queridos, segurem o aplauso: a cena é minha agora!", "Isso é melhor que teatro — e eu sou a protagonista!"],
    alvo: ["Você quer roubar minha cena? Nunca, meu bem!", "Lágrimas? Posso chorar sob encomenda, mas isto é real!"],
    rebate: ["Reviravolta, queridos! O público vai amar!"],
    evento: ["Que entrada dramática! A mansão sabe fazer espetáculo."],
    confronto: ["Olhos em mim! Quem desvia o olhar está atuando."],
    interrogacao: ["Detetive, minha atuação é impecável. Minha inocência também."],
    voto: ["Conheço atuação quando vejo. E a sua foi péssima."],
    pista: ["Uma pista! O roteiro finalmente ficou interessante!"],
    prisao: ["Presa em cena? Que final injusto para uma estrela!"],
    vitoria: ["E a estrela vence outra vez. Podem aplaudir!"],
  },
  "A Herdeira Rebelde": {
    carta: ["Não nasci para obedecer ninguém. Assiste aí.", "Voltei para esta casa para quebrar as regras — começando agora."],
    alvo: ["Quer me controlar? Boa sorte, ninguém conseguiu.", "Aponta de novo e eu mostro quem manda aqui."],
    rebate: ["Achou que eu ia baixar a cabeça? Nunca."],
    evento: ["Finalmente a casa acordou. Eu estava entediada."],
    confronto: ["Vem. Eu não fujo de ninguém nesta família."],
    interrogacao: ["Detetive, eu fugi das regras, não da verdade."],
    voto: ["Conheço a podridão desta família. E ela é você."],
    pista: ["Achei. A família vai odiar o que isso significa."],
    prisao: ["Presa? Vocês sempre quiseram me trancar."],
    vitoria: ["Rebelde, sim. Culpada, nunca."],
  },
  "O Sobrinho Ambicioso": {
    carta: ["Eu só quero o que é justo. Tudo. E começo agora.", "Cada carta é um degrau. E eu não vou parar de subir."],
    alvo: ["Você está no meu caminho. Isso costuma sair caro.", "Me acusar é fácil. Difícil é provar."],
    rebate: ["Não vou perder posição por causa de você."],
    evento: ["Crise é oportunidade. Quem souber usar, vence."],
    confronto: ["Sai da frente da herança — quer dizer, da verdade."],
    interrogacao: ["Detetive, ambição não é crime. Ainda."],
    voto: ["Você é o obstáculo. E obstáculos eu removo."],
    pista: ["Isso vale ouro. E eu sei exatamente como usar."],
    prisao: ["Preso? Meu plano era perfeito… quase."],
    vitoria: ["No fim, quem queria tudo ficou com a verdade."],
  },
  "O Detetive": {
    carta: ["Ninguém sai da mansão até eu saber a verdade.", "A mesa vai ouvir. E alguém vai tremer."],
    alvo: ["Continue. Cada palavra sua vira prova."],
    rebate: ["Não. A investigação não aceita esse desvio."],
    evento: ["Interessante. Muito interessante."],
    confronto: ["Olhe nos meus olhos. Quem mente, desvia."],
    interrogacao: ["Sente-se. Vamos conversar — sem rodeio."],
    voto: ["A credibilidade falou. A lei apenas obedece."],
    pista: ["Mais uma peça. O quebra-cabeça fecha."],
    prisao: ["Preso. A lei é a lei, mesmo nesta casa."],
    vitoria: ["Caso encerrado. A mansão pode dormir."],
  },
};
const GENERIC_PERSONALITY_LINES: Record<string, string[]> = {
  carta: ["A mesa prendeu a respiração. Agora é comigo!"],
  alvo: ["Ei! Por que eu? Explica isso direito!"],
  rebate: ["Não vou deixar barato. Rebate!"],
  evento: ["Eita. Isso muda tudo na mesa…"],
  confronto: ["Calma aí! A gente resolve olhando nos olhos!"],
  interrogacao: ["Detetive, eu juro que não fiz nada!"],
  voto: ["Meu voto tem motivo — e é você."],
  pista: ["Achei! Desbloqueei a pista!"],
  prisao: ["Preso?! Não pode ser…"],
  vitoria: ["Venci! Eu sabia!"],
};
export function personalityLineFor(personality: string | null | undefined, moment: string, seed = 0): string {
  const canonical = personalityInfo(personality ?? null)?.name ?? personality ?? "";
  const lines = PERSONALITY_LINES[canonical]?.[moment] ?? GENERIC_PERSONALITY_LINES[moment] ?? GENERIC_PERSONALITY_LINES.carta;
  const list = lines && lines.length ? lines : ["A mansão guardou silêncio… por um segundo."];
  return list[Math.abs(Math.floor(seed)) % list.length] as string;
}
function personalityLine(st: S, p: S, moment: string): string {
  // Silenciado não reage falando (pancada 1o: Bruno/Helena em
  // Silêncio Forçado reagiam nas cenas seguintes): a única fala
  // de quem está silenciado é a frase do silêncio.
  if (p && (st.round ?? 0) <= (p.silencedUntil ?? -1)) return "Prefiro ficar em silêncio.";
  const seed = (st.storySceneCount ?? 0) + (st.round ?? 0) * 3
    + [...String(p?.name ?? "")].reduce((n: number, c: string) => n + c.charCodeAt(0), 0);
  return personalityLineFor(p?.personality, moment, seed);
}
// Intervenção (Yuri): CINCO frases universais, sorteadas conforme
// a carta usada e a história — não uma frase por carta do jogo.
// A voz continua sendo a da personalidade de quem interveio.
export const INTERVENTION_PHRASES = [
  "Eu protesto! Olhem bem para essa pessoa: essa história não fecha.",
  "Eu protesto! Não vou deixar o meu nome cair nesta mesa.",
  "Eu protesto! Chega de conversa: agora a cena muda.",
  "Eu protesto! Antes que a cena feche, eu mudo o rumo dela.",
  "Eu protesto! Tem prova nesta história que ninguém está vendo.",
];
const INTERVENTION_PHRASE_BY_CARD: Record<string, number> = {
  evidencia_clara: 0, desconfianca: 0, troca_suspeito: 0, revelacao_parcial: 0,
  interrogatorio_extra: 0, intuicao: 0, desvio: 0, testemunho_falso: 0,
  falsa_acusacao: 1, informante: 1, confissao: 1, alibi: 1,
  troca_identidade: 1, manipulacao: 1, efeito_domino: 1, duvida_fatal: 1,
  silencio: 2, falso_testemunho: 2, mudanca_ordem: 2, ultima_reviravolta: 2,
  fuga: 3, substituicao: 3, troca_lugares: 3, escolha_dupla: 3, troca_discreta: 3,
  roubo_pista: 4, esconder_pista: 4, destruicao: 4, forjar_prova: 4, passagem_secreta: 3,
  descoberta_tardia: 4, pistas_falsas: 4,
};
export function interventionPhraseFor(def: string, seed = 0): string {
  const idx = INTERVENTION_PHRASE_BY_CARD[def];
  return INTERVENTION_PHRASES[idx ?? Math.abs(Math.floor(seed)) % INTERVENTION_PHRASES.length] as string;
}
// Só UM intervém por cena (Yuri): a cena é a etapa atual da mesa
// (rodada + fase + de quem é a etapa + passo). Colocou a carta de
// intervenção, ninguém mais intervém até a etapa virar outra cena.
function interventionSceneKey(st: S): string {
  const stageId = st.phase === "evento" ? `${st.drawerId ?? ""}:${st.eventDrawn ? 1 : 0}`
    : st.phase === "turnos" ? String(st.currentId ?? "")
    : st.phase === "discussao" ? String(st.discussionQueue?.[0] ?? "")
    : st.phase === "descarte" ? String(st.discardQueue?.[0] ?? "")
    : st.phase === "votacaoEvento" ? String(st.voteEvent?.deciderId ?? st.detectiveId ?? "")
    : "";
  return `${st.round ?? 0}|${st.phase}|${st.turnStep ?? ""}|${stageId}`;
}
function intervenedThisScene(st: S): S {
  const last = st.lastIntervention;
  return last && last.sceneKey === interventionSceneKey(st) ? last : null;
}
const storyPerson = (p: S, quote?: string) => p ? {
  id: p.id, name: p.name, personality: p.personality ?? null,
  color: p.color, quote: quote ?? null,
} : null;
function cleanStoryOutcome(outcomes: string[] | undefined, fallback: string): string {
  const seen = new Set<string>();
  const parts = (outcomes ?? [])
    .map((x) => String(x).replace(/\s+/g, " ").trim())
    .filter((x) => x && !seen.has(x) && (seen.add(x), true));
  const text = parts.length ? parts.join(" ") : fallback;
  return text.length > 560 ? `${text.slice(0, 557).trim()}…` : text;
}
function addStoryScene(st: S, opts: S): S {
  st.chat = st.chat ?? [];
  st.storySceneCount = (st.storySceneCount ?? 0) + 1;
  const sceneNo = st.storySceneCount;
  const actor = opts.actor ?? null;
  const target = opts.target && actor && opts.target.id === actor.id ? null : (opts.target ?? null);
  const entry: S = {
    seq: (st.seq = (st.seq ?? 0) + 1),
    round: st.round ?? 0,
    kind: "historia",
    story: true,
    sceneNo,
    chapter: opts.chapter ?? ((st.round ?? 0) > 0 ? `Capítulo ${st.round}` : "Prólogo"),
    title: opts.title,
    text: opts.text,
    outcome: opts.outcome ?? "",
    card: opts.card ?? null,
    room: opts.room ?? null,
    mode: opts.mode ?? null,
    confronto: !!opts.confronto,
    silencePhrase: !!opts.silencePhrase,
    actor,
    target,
    target2: opts.target2 ?? null,
    prompt: opts.prompt ?? "Como seu personagem reage a esta cena?",
  };
  st.chat.push(entry);
  if (st.chat.length > 240) st.chat.splice(0, st.chat.length - 240);
  const quotes = [
    actor?.quote ? `${actor.name}: “${actor.quote}”` : "",
    target?.quote ? `${target.name} reagiu: “${target.quote}”` : "",
  ].filter(Boolean).join(" ");
  log(st, `📖 Cena ${sceneNo} — ${entry.title}. ${entry.text}${quotes ? ` ${quotes}` : ""}${entry.outcome ? ` Resultado: ${entry.outcome}` : ""}`, "historia");
  return entry;
}
const CARD_STORY_BEATS: Record<string, string> = {
  falsa_acusacao: "{actor} levantou a voz no meio da mesa e lançou uma acusação que fez todos olharem ao redor.",
  evidencia_clara: "{actor} bateu a evidência na mesa, apontando para {target} sem piscar.",
  manipulacao: "{actor} sorriu de canto e deixou a mesa falar — nada tocaria sua credibilidade nesta rodada.",
  substituicao: "Num piscar de olhos, {actor} e {target} trocaram de lugar, e a mansão pareceu girar.",
  fuga: "Um copo caiu e se espatifou no chão: todos se distraíram por alguns minutos, e {actor} aproveitou a distração dos amigos e correu.",
  pistas_falsas: "Pegadas novas surgiram pela mansão… e nem todas eram verdadeiras.",
  troca_lugares: "{actor} puxou {target} para uma troca de lugares que bagunçou o mapa da noite.",
  silencio: "{actor} ergueu a mão e impôs silêncio a {target} diante de todos.",
  roubo_pista: "{actor} avançou sobre {target} tentando arrancar uma prova das mãos da pessoa.",
  revelacao_parcial: "{actor} obrigou {target} a mostrar o que carregava, sob os olhos da mesa inteira.",
  interrogatorio_extra: "{actor} empurrou {target} para mais uma rodada diante do Detetive.",
  mudanca_ordem: "{actor} virou a mesa de cabeça para baixo: a ordem do jogo inverteu.",
  desconfianca: "{actor} plantou a dúvida no peito da mesa, e todos olharam para {target}.",
  testemunho_falso: "Um testemunho torto entrou na história, e {target} sentiu o chão tremer.",
  escolha_dupla: "{actor} puxou duas cartas de uma vez, com um sorriso de quem guarda planos.",
  esconder_pista: "Uma prova sumiu das mãos de {actor} e voltou a dormir escondida na mansão.",
  informante: "{actor} sussurrou algo só para o Detetive — a mesa viu o sussurro, não o segredo.",
  troca_discreta: "Mãos se cruzaram por baixo da mesa entre {actor} e {target}. Ninguém viu o quê.",
  duvida_fatal: "{actor} trocou o destino de {target} e {target2} com uma única carta cruel.",
  efeito_domino: "A primeira peça caiu, e a credibilidade da mesa desabou em dominó.",
  forjar_prova: "{actor} plantou uma carta escrita “Pista Falsa” em {room}, como se fosse uma pista de verdade esperando ser achada.",
  passagem_secreta: "Atrás de um painel, {actor} achou uma passagem secreta e surgiu em {room}, sem cruzar o corredor.",
  descoberta_tardia: "{actor} voltou de um canto esquecido carregando algo que a mansão tentou esconder.",
  confissao: "{actor} pediu para sentar diante do Detetive, como quem desafia a própria culpa.",
  falso_testemunho: "Alguém plantou uma mentira esperando o próximo interrogado cair nela.",
  desvio: "O olhar do Detetive foi puxado para longe, e {target} pagou o preço do desvio.",
  destruicao: "Uma prova foi rasgada da história antes que pudesse condenar alguém.",
  troca_identidade: "Nos bastidores da votação, uma troca de lugares começou a ser preparada em silêncio.",
  alibi: "{actor} apresentou um álibi bonito demais para ser verdade.",
  troca_suspeito: "A suspeita mudou de ombros e caiu pesada sobre {target}.",
  intuicao: "O Detetive seguiu o instinto e chamou {target} para mais perguntas.",
  ultima_reviravolta: "O Detetive virou a mansão do avesso: provas voltaram a se esconder.",
  mega_discurso: "{actor} subiu no palco da própria voz e discursou para a mesa inteira.",
  apagao: "As luzes morreram. No escuro, cada respiração parecia uma confissão.",
  barulho: "Um barulho estranho atravessou as paredes e espalhou todos pela mansão.",
  pista_perdida: "Em algum cômodo, uma pista deixou de existir — e a verdade ficou mais longe.",
  nova_testemunha: "Uma nova testemunha surgiu das sombras trazendo uma prova inesperada.",
  voto_confianca: "A confiança da mesa virou poder nas mãos de quem tinha mais credibilidade.",
  panico_geral: "O pânico tomou a sala e as provas trocaram de mãos sem ninguém ver.",
  investigacao_avancada: "O Detetive abriu o baralho com sede de verdade: virá carta extra na interrogação.",
  rumores: "Rumores correram de boca em boca, levantando uns e derrubando outros.",
  porta_trancada: "Uma porta bateu e trancou. Quem estava dentro ficou preso com o próprio medo.",
  mudanca_entrevista: "A ordem das perguntas inverteu, e a mesa perdeu o rumo por um instante.",
  bloqueio: "Alguém foi barrado da rodada, condenado a assistir à própria sorte.",
  reviravolta_investigacao: "A investigação virou do avesso: cartas apareceram e mãos trocaram segredos.",
  panico_total: "Cada um passou uma carta ao vizinho, como quem passa uma brasa quente.",
  prova_crucial: "A prova crucial veio à luz diante de todos — e o ar ficou pesado.",
  sala_escura: "Uma sala mergulhou no escuro, pronta para engolir a próxima pista.",
  reviravolta: "Quem estava por baixo ganhou uma chance de trocar o próprio destino.",
  verdade_mentira: "Um por um, todos declararam se carregavam uma prova. Alguém mentiu?",
  pista_final: "Uma última pista se escondeu na mansão, esperando mãos corajosas.",
  desconfianca_geral: "A desconfiança caiu sobre todos como poeira de um túmulo aberto.",
  revelacao_inesperada: "Uma prova foi mostrada sem contexto, e a mesa inteira prendeu a respiração.",
  ordem_coronel: "A Ordem do Coronel caiu como um martelo: o Detetive foi suspenso do caso.",
  testemunha_ocular: "O Detetive chamou uma testemunha ocular e mandou abrir a mão diante da mesa.",
  dedo_duro: "O Detetive apontou o dedo para {target}: carrega prova, sim ou não?",
  mentira_exposta: "Uma mentira foi exposta sob a luminária, e {target} perdeu a próxima vez.",
  falsas_pistas: "O Detetive embaralhou a mão de {target} com o baralho, sem pedir licença.",
  jogo_psicologico: "O Detetive entrou na cabeça de {target} e arrancou uma carta da mão da pessoa.",
  pressao_policial: "Pressão policial: todas as mãos se abriram diante do Detetive.",
  duvida_razoavel: "O Detetive espiou a mão de {target} em segredo — só ele sabe o que viu.",
  infiltrado: "Um infiltrado passou pela mão de {target} e voltou sem deixar rastro.",
  teste_confianca: "Detetive e {target} trocaram cartas sem olhar: confiança ou armadilha?",
  investigacao_reaberta: "A investigação reabriu na mão de {target}, que teve uma carta trocada à força.",
  verdade_consequencia: "Verdade ou consequência: {target} sentiu o peso da pergunta do Detetive.",
  prova_irrefutavel: "O Detetive revelou a própria carta e devolveu fôlego a {target}.",
};
function fillStoryBeat(template: string, values: Record<string, string>): string {
  return template
    .replaceAll("{actor}", values.actor ?? "Alguém")
    .replaceAll("{target2}", values.target2 ?? "outro jogador")
    .replaceAll("{target}", values.target ?? "a mesa")
    .replaceAll("{room}", values.room ?? "mansão")
    .replaceAll("{card}", values.card ?? "a carta");
}
function addCardStoryScene(st: S, opts: S): S {
  const p = opts.p;
  const target = opts.target ?? null;
  const target2 = opts.target2 ?? null;
  const meta = opts.meta;
  const room = opts.room ?? roomName(st, p.room);
  const beat = fillStoryBeat(CARD_STORY_BEATS[opts.def] ?? "{actor} jogou {card} e a mesa prendeu a respiração.", {
    actor: p.name, target: target?.name, target2: target2?.name, room, card: meta.name,
  });
  const context = opts.mode === "rebate"
    ? `Era o rebate contra ${opts.first?.name ?? "a primeira carta"} de ${opts.first?.byName ?? "outro jogador"} — as duas cartas ficaram lado a lado, e ninguém piscou.`
    : opts.confronto
      ? `Foi em ${room}, frente a frente com ${target?.name}: o alvo ainda podia rebater, e o silêncio pesou.`
      : opts.intervening
        ? `Foi uma intervenção no meio da mesa${target ? `, direto em ${target.name}` : ""} — o jogo parou para assistir.`
        : target
          ? `A carta foi usada em ${target.name}${target2 ? ` e em ${target2.name}` : ""}, diante de todos.`
          : "A carta não teve jogador alvo — o efeito caiu sobre a mesa inteira.";
  const title = opts.mode === "rebate"
    ? `Rebate de ${p.name}: ${meta.name}`
    : opts.intervening
      ? `${p.name} interrompe a mesa: ${meta.name}`
      : `${p.name} joga ${meta.name}${target ? ` em ${target.name}` : ""}`;
  return addStoryScene(st, {
    title,
    text: `${beat} ${context}`,
    outcome: cleanStoryOutcome(opts.outcomes, meta.text),
    card: { def: opts.def, name: meta.name, kind: meta.kind, mode: opts.mode },
    room,
    mode: opts.mode,
    confronto: !!opts.confronto || opts.mode === "rebate",
    actor: storyPerson(p, personalityLine(st, p, opts.mode === "rebate" ? "rebate" : "carta")),
    target: target ? storyPerson(target, personalityLine(st, target, opts.mode === "rebate" ? "alvo" : "alvo")) : null,
    target2: target2 ? storyPerson(target2, personalityLine(st, target2, "alvo")) : null,
    prompt: target
      ? `${target.name}, como ${target.personality ?? "seu personagem"} responde a esta cena? E a mesa, quem acredita em quem?`
      : "Quem da mesa reage primeiro a esta cena?",
  });
}
function addEventStoryScene(st: S, drawer: S, def: string, outcomes: string[], opts: S = {}): S {
  const meta = EVENT_CARDS[def] ?? { name: def, text: "" };
  const det = detective(st);
  const beat = fillStoryBeat(CARD_STORY_BEATS[def] ?? "O Evento virou na mesa e a mansão prendeu a respiração.", {
    actor: drawer.name, target: det?.name, room: roomName(st, drawer.room), card: meta.name,
  });
  return addStoryScene(st, {
    title: `${opts.forVoting ? "Evento da votação" : "Evento"}: ${meta.name}`,
    text: `${beat} Quem puxou foi ${drawer.name}${drawer.personality ? `, ${drawer.personality}` : ""}. ${meta.text}`,
    outcome: cleanStoryOutcome(outcomes, opts.outcome ?? meta.text),
    card: { def, name: meta.name, kind: "evento", mode: opts.forVoting ? "votacao" : "evento" },
    room: roomName(st, drawer.room),
    mode: opts.forVoting ? "votacao" : "evento",
    actor: storyPerson(drawer, personalityLine(st, drawer, "evento")),
    target: det && det.id !== drawer.id ? storyPerson(det, personalityLine(st, det, "evento")) : null,
    prompt: "Como seu personagem reage a este Evento?",
  });
}
function addDetectiveCardStoryScene(st: S, det: S, target: S, def: string, outcomes: string[], dice: S = null): S {
  const meta = DETECTIVE_CARDS[def] ?? { name: def, text: "" };
  const beat = fillStoryBeat(CARD_STORY_BEATS[def] ?? "O Detetive virou uma carta verde diante de {target}.", {
    actor: det.name, target: target.name, room: roomName(st, target.room), card: meta.name,
  });
  // Ordem do Yuri: conversa com o Detetive, dados ANTES da
  // investigação valer, atingido ou não, some e vai para o próximo.
  const diceText = dice
    ? dice.hit
      ? ` Nos dados da conversa, ${target.name} tirou ${dice.targetRoll} e o Detetive ${dice.detectiveRoll}: ${target.name} foi ATINGIDO e a carta valeu.`
      : ` Nos dados da conversa, ${target.name} tirou ${dice.targetRoll} e o Detetive ${dice.detectiveRoll}: ${target.name} NÃO foi ${adjFor(target, "atingido", "atingida")} e escapou da carta.`
    : "";
  return addStoryScene(st, {
    title: `Carta do Detetive em ${target.name}: ${meta.name}${dice ? (dice.hit ? ` — ${adjFor(target, "atingido", "atingida")} 🎲` : " — escapou 🎲") : ""}`,
    text: `${beat}${diceText} Sob a luminária da interrogação, ${target.name}, ${target.personality ?? adjFor(target, "o interrogado", "a interrogada")}, sustentou o olhar do Detetive.`,
    outcome: cleanStoryOutcome(outcomes, dice && !dice.hit ? "A carta verde não valeu desta vez." : meta.text),
    card: { def, name: meta.name, kind: "detetive", mode: "interrogacao" },
    room: roomName(st, target.room),
    mode: "interrogacao",
    actor: storyPerson(det, personalityLine(st, det, "interrogacao")),
    target: storyPerson(target, personalityLine(st, target, "interrogacao")),
    prompt: `${target.name}, responda como ${target.personality ?? "seu personagem"}: o que você diz ao Detetive?`,
  });
}

const suspects = (st: S) => st.players.filter((p: S) => p.cred !== null && p.cred !== undefined);
const detective = (st: S) => playerById(st, st.detectiveId);
function credExtremes(st: S) {
  const s = suspects(st).filter((p: S) => !p.jailed);
  const pool = s.length ? s : suspects(st);
  if (!pool.length) return { max: null, min: null };
  const max = pool.reduce((a: S, b: S) => (b.cred > a.cred ? b : a));
  const min = pool.reduce((a: S, b: S) => (b.cred < a.cred ? b : a));
  return { max, min };
}
function applyCred(st: S, p: S, delta: number, why: string) {
  if (!p || p.cred === null || p.cred === undefined || delta === 0) return;
  // Preso é investigado, mas a credibilidade dele fica CONGELADA
  // (Yuri): nenhuma carta ou ação aumenta nem diminui enquanto preso.
  if (p.jailed) { log(st, `⛓️ ${p.name} está ${adjFor(p, "preso", "presa")}: credibilidade congelada em ${p.cred} — ${why} não ${delta > 0 ? "aumenta" : "diminui"} nada enquanto estiver ${adjFor(p, "preso", "presa")}.`); return; }
  if (p.frozenRound === st.round) { log(st, `${p.name} está sob Manipulação e não ${delta > 0 ? "ganhou" : "perdeu"} credibilidade (${why}).`); return; }
  p.cred = Math.max(0, Math.min(12, p.cred + delta));
  log(st, `${p.name} ${delta > 0 ? "ganhou" : "perdeu"} ${Math.abs(delta)} de credibilidade (${why}). Agora tem ${p.cred}.`, delta > 0 ? "good" : "bad");
  if (p.cred <= 0 && !p.jailed && st.round <= (p.protectedUntil ?? -1)) {
    p.cred = 1;
    log(st, `${p.name} está ${adjFor(p, "protegido", "protegida")} após a prisão e volta a 1 de credibilidade em vez de ser ${adjFor(p, "preso", "presa")} de novo.`);
  } else if (p.cred <= 0 && !p.jailed && st.phase !== "lobby" && st.phase !== "fim") {
    p.jailed = true;
    p.jailServeRound = st.round + 1;
    log(st, `🚨 Voz de prisão para ${p.name}! Credibilidade zerou — fica uma rodada sem jogar. ${p.name}: “${personalityLine(st, p, "prisao")}”`, "bad");
  }
}
function drawAction(st: S, p: S): boolean {
  if (!st.actionDeck.length) {
    st.actionDeck = shuffle(st.actionDiscard);
    st.actionDiscard = [];
    if (st.actionDeck.length) log(st, "O baralho de Ação acabou e o descarte foi reembaralhado.");
  }
  let card = st.actionDeck.pop();
  if (!card) return false;
  // Carta só do Assassino/Cúmplice na mão do Detetive é inútil e
  // tira a carta do jogo (pancada 1o): ele troca pela próxima
  // carta comum do baralho. Suspeito segurando escondida segue
  // sendo estratégia, como nas regras.
  const cardRole = ACTION_CARDS[card.def]?.role;
  if (p.id === st.originalDetectiveId && p.cred === null
    && (cardRole === "assassino" || cardRole === "cumplice")) {
    const swapIdx = st.actionDeck.findIndex((c: S) => {
      const r = ACTION_CARDS[c.def]?.role;
      return r !== "assassino" && r !== "cumplice";
    });
    if (swapIdx >= 0) {
      const swap = st.actionDeck[swapIdx];
      st.actionDeck[swapIdx] = card;
      card = swap;
    }
  }
  if (card.def === "cumplice") {
    if (p.id === st.originalDetectiveId && p.cred === null) {
      // Detective can't become accomplice: shuffle it back and draw again.
      st.actionDeck.splice(Math.floor(Math.random() * (st.actionDeck.length + 1)), 0, card);
      return drawAction(st, p);
    }
    p.accomplice = true;
    notice(p, "Você puxou a carta do Cúmplice! Agora você é o Cúmplice — ela fica na sua mão até o fim e ocupa 1 dos 3 lugares.");
  }
  p.hand.push(card);
  return true;
}
// The Detective deck is shuffled for real on the server at match
// start; each interrogated player makes the Detective draw ONE card
// from the top — never chosen, never the same card for everyone.
// When the deck runs out, the discard is reshuffled into a new deck.
function drawDetectiveCard(st: S): { card: S | null; reshuffled: boolean } {
  let reshuffled = false;
  if (!st.detectiveDeck.length && st.detectiveDiscard.length) {
    st.detectiveDeck = shuffle(st.detectiveDiscard);
    st.detectiveDiscard = [];
    reshuffled = true;
    log(st, "🎴 O baralho do Detetive acabou: o descarte foi reembaralhado e virou um baralho novo.", "event");
  }
  return { card: st.detectiveDeck.pop() ?? null, reshuffled };
}
export function detectiveQuestion(st: S, target: S): string {
  let idx = Math.floor(Math.random() * DETECTIVE_QUESTIONS.length);
  if (idx === st.lastQuestionIdx) idx = (idx + 1) % DETECTIVE_QUESTIONS.length;
  st.lastQuestionIdx = idx;
  const question = (DETECTIVE_QUESTIONS[idx] as string)
    .replaceAll("{nome}", target.name)
    .replaceAll("{personalidade}", target.personality ?? "esse personagem")
    .replaceAll("{comodo}", roomName(st, target.room) ?? "mansão")
    .replaceAll("{crime}", roomName(st, st.crimeRoom) ?? "mansão");
  const canonical = personalityInfo(target.personality)?.name ?? target.personality;
  const pressure: Record<string, string> = {
    "A Viúva Elegante": "Não se esconda atrás do luto.",
    "O Mordomo Fiel": "A casa pode falar por você — mas eu quero ouvir você.",
    "A Jornalista Curiosa": "Sem manchete ensaiada. Só a verdade.",
    "O Médico da Família": "Diagnóstico rápido: inocente ou culpado?",
    "O Herdeiro Arrogante": "Seu sobrenome não senta nesta cadeira. Você senta.",
    "A Governanta Silenciosa": "Você fala pouco. Hoje vai falar o bastante.",
    "O Padre Visitante": "Diante de Deus e desta mesa: responda.",
    "A Atriz Famosa": "Sem atuação agora. Quero a pessoa, não a estrela.",
    "A Herdeira Rebelde": "Rebeldia não é álibi. Responda.",
    "O Sobrinho Ambicioso": "Ambição eu conheço. Quero saber até onde a sua foi.",
  };
  return `${question} ${pressure[canonical] ?? "Responda sem rodeio."}`;
}
// Quem senta para a investigação/interrogação nesta rodada: todos
// os suspeitos, um por um — INCLUSIVE quem está preso (Yuri: preso
// não teve a rodada dele na investigação com o Detetive; preso
// perde a vez de andar, mas senta diante do Detetive, responde e
// joga os dados como todo mundo). Fora só o interrogador e o
// Detetive suspenso (fora do jogo por duas rodadas).
function interrogationQueueFor(st: S): string[] {
  return seatingOrder(st, st.roundStarterId ?? st.starterId)
    .filter((p: S) => p.cred !== null && p.cred !== undefined && p.id !== st.detectiveId && p.id !== suspendedId(st))
    .map((p: S) => p.id);
}
function ensureInterrogationState(st: S) {
  // Rooms created by older builds kept Detective cards in a hand;
  // return them to the deck so the shuffled draw never runs dry.
  for (const p of st.players) {
    if (p.detectiveHand?.length) { st.detectiveDiscard.push(...p.detectiveHand); p.detectiveHand = []; }
  }
  if (!Array.isArray(st.interrogationQueue)) st.interrogationQueue = interrogationQueueFor(st);
  if (!Array.isArray(st.interrogatedIds)) st.interrogatedIds = [];
  // Mesa que já estava na interrogação quando a correção entrou (ou
  // alguém preso no meio dela): quem falta sentar entra na fila na
  // hora — preso incluído, sem esperar a próxima rodada.
  if (st.phase === "interrogacao") {
    const sitting = st.interrogation?.targetId;
    const missing = interrogationQueueFor(st).filter((id: string) =>
      id !== sitting && !st.interrogationQueue.includes(id) && !st.interrogatedIds.includes(id));
    if (missing.length) {
      st.interrogationQueue.push(...missing);
      const jailedNames = missing
        .map((id: string) => st.players.find((x: S) => x.id === id))
        .filter((x: S) => x?.jailed).map((x: S) => x.name);
      if (jailedNames.length)
        log(st, `⛓️ ${jailedNames.join(", ")} está em prisão, mas senta para a investigação com o Detetive nesta rodada — também senta diante do Detetive.`, "event");
    }
  }
}
function newProof(st: S, def: string, room: number, original: boolean, behindDoor?: string) {
  const proof = { id: uid(), def, room, status: "hidden", holder: null, behindDoor: behindDoor ?? null, found: false, original, deliveredOnce: false,
    // Origem da pista (Yuri, 01/01): cada pista guarda de quem
    // veio. Achou no cômodo/evento = só entrega. Roubou, ganhou
    // no confronto ou trocou = veio daquela pessoa e só ela pode
    // ser incriminada na entrega. Forjada = Pista Falsa.
    originType: "comodo", acquiredFromId: null, acquiredFromName: null,
    forgedById: null, forgedByName: null, fake: def === "pista_falsa" };
  st.proofs.push(proof);
  return proof;
}
function carryProof(pr: S, holder: S, originType: string, fromPlayer: S = null) {
  if (!pr || !holder) return;
  pr.status = "carried"; pr.holder = holder.id; pr.room = null; pr.found = true;
  pr.originType = originType;
  pr.acquiredFromId = fromPlayer && fromPlayer.id !== holder.id ? fromPlayer.id : null;
  pr.acquiredFromName = pr.acquiredFromId ? fromPlayer.name : null;
  pr.fake = pr.def === "pista_falsa";
}
function hideProof(pr: S, room: number) {
  if (!pr) return;
  pr.status = "hidden"; pr.holder = null; pr.room = room; pr.behindDoor = null;
  pr.originType = pr.fake || pr.def === "pista_falsa" ? "forjada" : "comodo";
  pr.acquiredFromId = null; pr.acquiredFromName = null;
}

// ---------------------------------------------------------------- setup
export function freshLobby(hostName: string, houses?: S, rooms?: S): S {
  const host = makePlayer(hostName, false, true);
  return {
    phase: "lobby", round: 0, totalRounds: 0, seq: 0,
    players: [host], hostId: host.id, detectiveChoice: host.id,
    detectiveId: null, originalDetectiveId: null, suspendedUntil: -1,
    crimeRoom: null, proofs: [], biography: [], chat: [], storySceneCount: 0,
    actionDeck: [], actionDiscard: [], eventDeck: [], eventDiscard: [],
    detectiveDeck: [], detectiveDiscard: [],
    direction: 1, starterId: null, drawerId: null, turnOrder: [], turnIndex: 0,
    currentId: null, turnStep: null, moveRoll: null, lastEvent: null, lastDice: null, lastScene: null, rebate: null, spectatorChat: [],
    encounterWith: null, encounterChoices: null, encounterInfo: null, encounterPairs: [], pendingEntry: false, intervention: null, interveneHold: null, lastIntervention: null, botInterveneCheckedSeq: 0,
    discussionQueue: [], discardQueue: [], interrogation: null,
    interrogationQueue: [], interrogatedIds: [], detectiveBonusCard: false, lastQuestionIdx: -1, interrogationOpeningSaid: false,
    votes: {}, voteEvent: null, extraRoundUsed: false, extraRound: false,
    endRoundEffects: [], darkRoomNext: false, winner: null, arrestedId: null,
    finalStory: null, wantsVote: {}, falseTestimonyNext: false,
    houses: normalizeHouses(houses, normalizeRoomDefs(rooms) ?? DEFAULT_ROOM_DEFS),
    roomDefs: normalizeRoomDefs(rooms),
  };
}
export function makePlayer(name: string, bot: boolean, host = false) {
  return {
    id: uid(), token: uid() + uid(), name, bot, host,
    role: null, accomplice: false, cred: null, personality: null, color: COLORS[0],
    room: 7, tile: tileAt(50, 81.3), hand: [], detectiveHand: [], proofs: [], notices: [], knownProofs: {},
    jailed: false, jailServeRound: -1, protectedUntil: -1,
    silencedUntil: -1, blockedRound: -1, lockedRound: -1, noActionRound: -1,
    frozenRound: -1, visitedCrime: false, usedAction: false, usedResponse: false,
    interrogateNext: false, initialRoll: null,
    online: true, lastSeenAt: Date.now(), leftAt: null,
  };
}
export function startMatch(st: S) {
  const n = st.players.length;
  st.totalRounds = n - 1;
  st.round = 0;
  st.extraRoundUsed = false; st.extraRound = false;
  st.chat = st.phase === "fim" ? [] : (st.chat ?? []).filter((m: S) => m.kind !== "historia");
  st.storySceneCount = 0;
  st.biography = []; st.votes = {}; st.wantsVote = {}; st.winner = null;
  st.arrestedId = null; st.finalStory = null; st.lastEvent = null; st.lastScene = null; st.rebate = null;
  st.encounterWith = null; st.encounterChoices = null; st.encounterInfo = null; st.encounterPairs = []; st.pendingEntry = false; st.intervention = null; st.interveneHold = null; st.lastIntervention = null; st.botInterveneCheckedSeq = 0;
  const detId = st.detectiveChoice && playerById(st, st.detectiveChoice) ? st.detectiveChoice : st.hostId;
  st.detectiveId = detId; st.originalDetectiveId = detId; st.suspendedUntil = -1;
  const others = st.players.filter((p: S) => p.id !== detId);
  const assassin = pick(others);
  // Personalidade combina com o nome do robô (Helena nunca é
  // "O Sobrinho", Rafael nunca é "A Viúva"): robôs pegam do monte
  // do gênero deles primeiro; gente de verdade pega do que sobra.
  const femaleCards = shuffle(PERSONALITIES.filter((x) => x.gender === "f"));
  const maleCards = shuffle(PERSONALITIES.filter((x) => x.gender === "m"));
  const dealtPersonality = new Map<string, string>();
  for (const p of others.filter((x: S) => x.bot && BOT_GENDER[x.name])) {
    const card = (BOT_GENDER[p.name] === "f" ? femaleCards : maleCards).pop()
      ?? femaleCards.pop() ?? maleCards.pop();
    if (card) dealtPersonality.set(p.id, card.name);
  }
  const restCards = shuffle([...femaleCards, ...maleCards]);
  for (const p of others) {
    if (!dealtPersonality.has(p.id)) {
      const card = restCards.pop();
      if (card) dealtPersonality.set(p.id, card.name);
    }
  }
  // Posição velha da partida anterior não conta como ocupante:
  // todo mundo sai do mapa antes de pousar lado a lado.
  for (const p of st.players) { p.room = -1; p.tile = -1; }
  st.players.forEach((p: S, i: number) => {
    p.color = COLORS[i % COLORS.length];
    p.hand = []; p.detectiveHand = []; p.proofs = []; p.notices = []; p.knownProofs = {};
    p.accomplice = false; p.jailed = false; p.protectedUntil = -1;
    p.silencedUntil = -1; p.blockedRound = -1; p.lockedRound = -1; p.noActionRound = -1;
    p.frozenRound = -1; p.visitedCrime = false; p.usedAction = false; p.usedResponse = false;
    p.interrogateNext = false;
    // Começa no Hall da Escada ou no Pátio da Fonte, LADO A
    // LADO com quem já pousou naquele cômodo, sobre casa marrom
    // do cômodo certo (reteste 2b: nascimento espalhado na
    // diagonal). O cômodo continua sorteado entre os dois.
    const startRooms = [4, 7].filter((room) => tilesInRoom(st, room).length > 0);
    const startRoom = startRooms.length
      ? startRooms[Math.floor(Math.random() * startRooms.length)] as number
      : 7;
    const startTile = tileBesideOccupants(st, startRoom, p.id);
    if (startTile) { p.tile = startTile.id; p.room = startRoom; }
    else {
      const anyTiles = tilesFor(st).filter((t) => !t.off);
      p.tile = anyTiles[0]?.id ?? tileAt(50, 81.3);
      p.room = tilesFor(st)[p.tile]?.room ?? 7;
    }
    if (p.id === detId) { p.role = "detetive"; p.cred = null; p.personality = BOT_GENDER[p.name] === "f" ? "A Detetive" : "O Detetive"; p.initialRoll = null; }
    else {
      p.role = p.id === assassin?.id ? "assassino" : "inocente";
      p.personality = dealtPersonality.get(p.id) ?? "Convidado Misterioso";
      p.initialRoll = d6();
      p.cred = p.initialRoll;
    }
  });
  st.crimeRoom = randomRoom(st);
  for (const p of st.players) {
    if (p.room === st.crimeRoom) {
      p.visitedCrime = true;
      if (p.cred !== null) { p.cred = Math.max(0, p.cred - 3); }
    }
  }
  // proofs: players-1, one per room, livre dentro do cômodo
  // (Yuri: sem porta como barreira — só os quadrados de dentro)
  st.proofs = [];
  const proofDefs = shuffle([...REAL_PROOF_DEFS]);
  const roomsForProofs = shuffle(playableRooms(st)).slice(0, n - 1);
  roomsForProofs.forEach((room: number, i: number) => {
    newProof(st, proofDefs[i % proofDefs.length] as string, room, true);
  });
  // decks
  st.actionDeck = shuffle(Object.entries(ACTION_CARDS).flatMap(([def, c]) =>
    Array.from({ length: c.copies }, () => ({ uid: uid(), def }))));
  st.actionDiscard = [];
  st.eventDeck = shuffle([
    ...Object.keys(EVENT_CARDS),
    "cred:+1", "cred:+1", "cred:-1", "cred:-1", "cred:+2", "cred:-2",
  ]);
  st.eventDiscard = [];
  st.detectiveDeck = shuffle(Object.keys(DETECTIVE_CARDS).map((def) => ({ uid: uid(), def })));
  st.detectiveDiscard = [];
  for (const p of st.players) for (let i = 0; i < 3; i++) drawAction(st, p);
  const det = detective(st);
  st.interrogationQueue = []; st.interrogatedIds = []; st.detectiveBonusCard = false; st.lastInterrogation = null; st.interrogationOpeningSaid = false;
  // starter: highest initial die among suspects (tie: reroll among tied)
  let pool = suspects(st);
  let guard = 0;
  while (pool.length > 1 && guard++ < 20) {
    const best = Math.max(...pool.map((p: S) => p.initialRoll ?? 0));
    const tied = pool.filter((p: S) => p.initialRoll === best);
    if (tied.length === 1) { pool = tied; break; }
    for (const p of tied) p.initialRoll = d6();
    pool = tied;
  }
  st.starterId = (pool[0] ?? others[0])?.id;
  const starter = playerById(st, st.starterId);
  log(st, `A partida começou na mansão. ${det?.name} é o Detetive. O crime aconteceu em ${roomName(st, st.crimeRoom)}. São ${st.totalRounds} rodadas e ${n - 1} provas escondidas.`, "event");
  for (const p of st.players) {
    const info = personalityInfo(p.personality);
    if (info) log(st, `🎭 ${p.name} interpreta ${info.name} ${info.icon} — ${info.trait}`);
  }
  log(st, `Dados de credibilidade: ${suspects(st).map((p: S) => `${p.name} tirou ${p.initialRoll}`).join(", ")}. Quem começa na cena do crime perde 3.`);
  log(st, `${starter?.name} tirou o maior dado e começa, escolhendo o sentido do jogo.`);
  addStoryScene(st, {
    chapter: "Prólogo", title: "A mansão fecha as portas",
    text: `Naquela noite, o crime aconteceu em ${roomName(st, st.crimeRoom)}. ${det?.name} assumiu o caso como Detetive, e ${suspects(st).map((x: S) => `${x.name} (${x.personality})`).join(", ")} sentaram à mesa sem saber quem escondia a culpa. São ${st.totalRounds} rodadas, ${n - 1} provas escondidas — e cada carta jogada vai escrever o próximo trecho desta história aqui no bate-papo.`,
    outcome: `${starter?.name} tirou o maior dado e começa, escolhendo o sentido do jogo.`,
    room: roomName(st, st.crimeRoom), mode: "abertura",
    actor: storyPerson(det, personalityLine(st, det, "carta")),
    target: starter ? storyPerson(starter, personalityLine(st, starter, "confronto")) : null,
    prompt: "Apresente seu personagem na mesa: quem é você nesta mansão — e em quem você já desconfia?",
  });
  log(st, `🎴 Baralho do Detetive embaralhado: ${st.detectiveDeck.length} cartas viradas para baixo. Na interrogação, para cada pessoa, o Detetive puxa uma carta do topo — sem escolher.`);
  setDice(st, "Dados da mesa", suspects(st).map((p: S) => ({ name: p.name, value: p.initialRoll ?? 0 })),
    `${starter?.name} tirou o maior dado e começa a rodada.`, {
      kind: "inicio", winnerName: starter?.name,
      // Apresentação inicial falada na fila antes dos dados de
      // ordem (reteste oficial 2c): quem é o Detetive, onde foi
      // o crime, quantas rodadas/provas e cada personagem da
      // mesa — a tela mostra e o narrador apresenta um por um.
      presentation: {
        detectiveName: det?.name ?? null,
        crimeRoom: roomName(st, st.crimeRoom),
        totalRounds: st.totalRounds,
        proofs: n - 1,
        suspects: suspects(st).map((p: S) => ({ name: p.name, personality: p.personality ?? null, color: p.color })),
      },
    });
  st.phase = "direcao";
  if (starter?.bot) { st.direction = 1; beginRound(st); }
}
function seatingOrder(st: S, fromId: string): S[] {
  const idx = st.players.findIndex((p: S) => p.id === fromId);
  const out: S[] = [];
  for (let i = 0; i < st.players.length; i++) {
    const j = ((idx + st.direction * i) % st.players.length + st.players.length) % st.players.length;
    out.push(st.players[j]);
  }
  return out;
}
function beginRound(st: S) {
  st.round += 1;
  st.wantsVote = {};
  // restore detective after suspension
  if (st.suspendedUntil >= 0 && st.round > st.suspendedUntil && st.detectiveId !== st.originalDetectiveId) {
    st.detectiveId = st.originalDetectiveId;
    st.suspendedUntil = -1;
    log(st, "A suspensão acabou: o Detetive original volta ao caso.", "event");
  }
  // release prisoners who served their round
  for (const p of st.players) {
    if (p.jailed && st.round > p.jailServeRound) {
      const mine = d6(), theirs = d6();
      const diff = mine - theirs;
      p.jailed = false;
      p.cred = diff > 0 ? diff : 1;
      p.protectedUntil = st.round + 1;
      log(st, `${p.name} saiu da prisão: dado ${mine} contra ${theirs} do Detetive — volta com ${p.cred} de credibilidade e não pode ser preso nesta rodada nem na seguinte.`, "good");
      setDice(st, "Saída da prisão", [{ name: p.name, value: mine }, { name: "Detetive", value: theirs }], `${p.name} volta com ${p.cred} de credibilidade.`, { kind: "prisao", winnerName: mine > theirs ? p.name : mine < theirs ? "Detetive" : null });
    }
    p.usedAction = false; p.usedResponse = false;
  }
  // starter rotates among suspects
  const susp = suspects(st);
  const startIdx = Math.max(0, susp.findIndex((p: S) => p.id === st.starterId));
  const orderedSuspects: S[] = [];
  // order suspects by seating from first starter
  const seat = seatingOrder(st, st.starterId);
  for (const p of seat) if (p.cred !== null) orderedSuspects.push(p);
  const starter = orderedSuspects[(st.round - 1) % orderedSuspects.length] ?? susp[startIdx];
  st.roundStarterId = starter?.id;
  // drawer: starter, or next non-jailed suspect
  let drawer = starter;
  if (drawer?.jailed) drawer = orderedSuspects.find((p: S) => !p.jailed) ?? starter;
  st.drawerId = drawer?.id;
  st.phase = "evento";
  st.eventDrawn = false;
  log(st, `— Rodada ${st.round} de ${st.totalRounds}${st.extraRound ? " (rodada extra)" : ""}. ${drawer?.name} começa e puxa a carta de Evento. —`, "event");
  addStoryScene(st, {
    chapter: `Capítulo ${st.round}`, title: `Rodada ${st.round}: ${drawer?.name} puxa o Evento`,
    text: `A mansão respirou fundo e a rodada ${st.round} de ${st.totalRounds} começou. ${drawer?.name}${drawer?.personality ? `, ${drawer.personality},` : ""} estendeu a mão para o baralho de Evento enquanto a mesa inteira prendia a respiração.`,
    outcome: "O Evento da rodada vai virar na frente de todos.",
    room: drawer ? roomName(st, drawer.room) : null, mode: "rodada",
    actor: drawer ? storyPerson(drawer, personalityLine(st, drawer, "evento")) : null,
    target: detective(st) && detective(st).id !== drawer?.id ? storyPerson(detective(st), personalityLine(st, detective(st), "evento")) : null,
    prompt: "Antes do Evento virar: seu personagem está confiante ou com medo? Fale na mesa.",
  });
  // Rodada anunciada com nome (Yuri): já na rodada 1 a tela mostra
  // quem puxa a carta de Evento — "Rafael puxa a carta de Evento" —
  // antes de a carta virar; depois, a carta mostra quem puxou.
  setScene(st, "rodada", `RODADA ${st.round}`,
    `${String(drawer?.name ?? "Alguém").toUpperCase()} PUXA A CARTA DE EVENTO`,
    `Rodada ${st.round} de ${st.totalRounds}. ${drawer?.name} começa a rodada e puxa a carta de Evento. ${drawer ? personalityLine(st, drawer, "evento") : ""}`);
}
function beginTurns(st: S) {
  const order = seatingOrder(st, st.roundStarterId ?? st.starterId);
  st.turnOrder = order.map((p: S) => p.id);
  st.turnIndex = 0;
  st.phase = "turnos";
  advanceTurn(st, true);
}
export function currentActor(st: S): S | null {
  // Rebate pendente vem primeiro em qualquer fase: carta de
  // intervenção no mesmo cômodo abre o confronto e a mesa espera
  // rebater ou passar antes de seguir.
  if (st.rebate && st.phase !== "lobby" && st.phase !== "fim")
    return st.players.find((x: S) => x.id === st.rebate.toId) ?? null;
  if (st.intervention?.waitingIds?.length) {
    // Pausa de intervenção: robôs respondem enquanto o humano
    // decide; depois quem ainda falta responder.
    const waiting = st.intervention.waitingIds
      .map((id: string) => st.players.find((x: S) => x.id === id)).filter(Boolean);
    return waiting.find((x: S) => x.bot) ?? waiting[0] ?? null;
  }
  if (st.phase === "direcao") return playerById(st, st.starterId) ?? null;
  if (st.phase === "evento") return st.eventDrawn ? ackActor(st) : playerById(st, st.drawerId) ?? null;
  if (st.phase === "turnos") return playerById(st, st.rebate?.toId ?? st.currentId) ?? null;
  if (st.phase === "discussao") return playerById(st, st.discussionQueue[0]) ?? null;
  if (st.phase === "descarte") return playerById(st, st.discardQueue[0]) ?? null;
  if (st.phase === "interrogacao") {
    if (!st.interrogation) return detective(st) ?? null;
    // Responder e depois rolar o dado contra o Detetive: as duas
    // etapas são do interrogado sentado diante dele.
    if (st.interrogation.step === "resposta" || st.interrogation.step === "dado")
      return playerById(st, st.interrogation.targetId) ?? null;
    return detective(st) ?? null;
  }
  if (st.phase === "votacaoEvento") {
    if (!st.voteEvent) return detective(st) ?? null;
    if (st.voteEvent.step === "decisao") return playerById(st, st.voteEvent.deciderId) ?? null;
    return detective(st) ?? null;
  }
  if (st.phase === "votacao") {
    const pending = st.players.find((p: S) => canVote(st, p) && !st.votes[p.id]);
    if (pending) return pending;
    if (st.arrestTie?.length) return detective(st) ?? null;
    return null;
  }
  return null;
}
function ackActor(st: S) {
  const drawer = playerById(st, st.drawerId);
  if (drawer && !drawer.bot) return drawer;
  return playerById(st, st.hostId) ?? drawer;
}
function canVote(st: S, p: S) {
  return st.round > (p.silencedUntil ?? -1) && p.id !== suspendedId(st);
}
// Presença + relógio da vez (Yuri, 01/01): sair/fechar fecha a
// presença na sala; quem demorar mais de 2 minutos na vez perde
// a vez (a tela avisa faltando 30 segundos). O anfitrião/servidor
// fiscaliza mesmo se o jogador saiu — nunca trava esperando.
export const TURN_LIMIT_MS = 120000;
export function markPresence(_st: S, p: S, online: boolean) {
  if (!p || p.bot) return;
  p.online = online;
  p.lastSeenAt = Date.now();
  p.leftAt = online ? null : Date.now();
}
function turnActor(st: S): S | null {
  if (!st || st.phase === "lobby" || st.phase === "fim") return null;
  if (st.interveneHold) return playerById(st, st.interveneHold.byId) ?? null;
  if (st.rebate) return playerById(st, st.rebate.toId) ?? null;
  if (st.intervention?.waitingIds?.length) {
    const waiting = st.intervention.waitingIds
      .map((id: string) => playerById(st, id)).filter(Boolean);
    return waiting.find((x: S) => !x.bot) ?? waiting[0] ?? null;
  }
  return currentActor(st);
}
function turnActorKey(st: S, actor: S | null): string | null {
  if (!actor || actor.bot) return null;
  return [st.phase, st.round, st.turnIndex, st.turnStep ?? "", actor.id,
    st.discussionQueue?.[0] ?? "", st.discardQueue?.[0] ?? "",
    st.interrogation?.targetId ?? "", st.interrogation?.step ?? "",
    // Voltar a escolher quem senta depois de um interrogado é uma
    // decisão NOVA (reteste 1y: a chave repetia a da abertura e o
    // relógio caiu de 1:39 para 0:17 durante a investigação).
    (st.interrogatedIds ?? []).length, (st.interrogationQueue ?? []).length,
    st.eventDrawn ? 1 : 0, st.voteEvent?.step ?? "", st.voteEvent?.deciderId ?? "",
    Object.keys(st.votes ?? {}).length, st.rebate?.toId ?? "",
    st.interveneHold?.byId ?? "", (st.intervention?.waitingIds ?? []).join(","),
  ].join("|");
}
export function refreshTurnClock(st: S, now = Date.now()): boolean {
  // Intervir congelado (fila única): o relógio da vez congela
  // junto — nem troca a chave nem recomeça o prazo; quando a
  // cena retoma, o tempo que faltava é o mesmo (o anfitrião
  // empurra o prazo pelo tempo da apresentação, onlineApi).
  if (st.interveneHold && st.turnDeadlineAt && st.turnActorKey) return false;
  const actor = turnActor(st);
  const key = turnActorKey(st, actor);
  if (!key) {
    const changed = !!st.turnDeadlineAt || !!st.turnActorKey;
    st.turnDeadlineAt = null; st.turnActorKey = null; st.turnActorId = null;
    return changed;
  }
  if (st.turnActorKey !== key || !st.turnDeadlineAt) {
    st.turnActorKey = key;
    st.turnActorId = actor.id;
    st.turnDeadlineAt = now + TURN_LIMIT_MS;
    return true;
  }
  st.turnActorId = actor.id;
  return false;
}
export function enforceTurnTimeout(st: S, now = Date.now()): boolean {
  if (!st || st._timeoutApplying) return false;
  // Fila única: cena/narração apresentando ou Intervir congelado
  // nunca fazem o jogador perder a vez — o relógio só corre no
  // tempo de decisão, com os botões liberados.
  if (st.presentationHold || st.interveneHold) return false;
  const actor = turnActor(st);
  const key = turnActorKey(st, actor);
  if (!key || !actor) { refreshTurnClock(st, now); return false; }
  if (st.turnActorKey !== key || !st.turnDeadlineAt) { refreshTurnClock(st, now); return false; }
  if (now < st.turnDeadlineAt) return false;
  st._timeoutApplying = true;
  try {
    log(st, `⏰ Tempo esgotado para ${actor.name}: passaram 2 minutos e a vez passou.`, "bad");
    if (st.interveneHold?.byId === actor.id) doAct(st, actor, "cancelIntervene", {});
    else if (st.rebate?.toId === actor.id) doAct(st, actor, "passRebate", {});
    else if (st.intervention?.waitingIds?.includes(actor.id)) doAct(st, actor, "passIntervention", {});
    else if (st.phase === "direcao") doAct(st, actor, "direction", { direction: 1 });
    else if (st.phase === "evento") doAct(st, actor, st.eventDrawn ? "ackEvent" : "drawEvent", {});
    else if (st.phase === "turnos") {
      clearEncounter(st); st.pendingEntry = false;
      advanceTurn(st);
    } else if (st.phase === "discussao") doAct(st, actor, "passDiscussion", {});
    else if (st.phase === "descarte") {
      const card = actor.hand.find((c: S) => c.def !== "cumplice");
      if (card) doAct(st, actor, "discard", { uid: card.uid });
      else {
        st.discardQueue = st.discardQueue.filter((id: string) => id !== actor.id);
        if (!st.discardQueue.length) finishRound(st);
      }
    } else if (st.phase === "interrogacao") {
      if (!st.interrogation) {
        ensureInterrogationState(st);
        const targetId = st.interrogationQueue?.[0];
        if (targetId) doAct(st, actor, "interrogate", { targetId });
        else endRound(st);
      } else if (st.interrogation.step === "dado") doAct(st, actor, "rollInterrogationDice", {});
      else doAct(st, actor, "interrogationAnswer", { choice: "nada", text: "" });
    } else if (st.phase === "votacaoEvento") {
      if (!st.voteEvent) doAct(st, actor, "drawEvent", {});
      else doAct(st, actor, "voteEventDecision", { apply: false });
    } else if (st.phase === "votacao") {
      if (st.arrestTie?.length && actor.id === st.detectiveId) doAct(st, actor, "arrest", { targetId: st.arrestTie[0] });
      else {
        const target = suspects(st).filter((x: S) => x.id !== actor.id)
          .sort((a: S, b: S) => a.cred - b.cred)[0];
        if (target) doAct(st, actor, "vote", { targetId: target.id, reason: "Tempo esgotado: voto automático em quem tem menos credibilidade." });
      }
    }
  } finally {
    st._timeoutApplying = false;
  }
  st.turnActorKey = null; st.turnDeadlineAt = null;
  refreshTurnClock(st, now);
  return true;
}
function advanceTurn(st: S, first = false) {
  if (!first) st.turnIndex += 1;
  while (st.turnIndex < st.turnOrder.length) {
    const p = playerById(st, st.turnOrder[st.turnIndex]);
    if (!p) { st.turnIndex++; continue; }
    if (p.jailed || p.blockedRound === st.round || p.id === suspendedId(st)) {
      log(st, `${p.name} ${p.jailed ? `está ${adjFor(p, "preso", "presa")}` : p.blockedRound === st.round ? `está ${adjFor(p, "bloqueado", "bloqueada")}` : "está suspenso do caso"} e perde a vez nesta rodada.`);
      st.turnIndex++; continue;
    }
    st.currentId = p.id;
    st.turnStep = "mover";
    st.moveRoll = null;
    st.encounterWith = null; st.encounterChoices = null; st.encounterInfo = null; st.pendingEntry = false;
    pruneEncounterPairs(st);
    // Sem pausa perguntando (Yuri, 29/12): o botão "Você quer
    // intervir?" fica na tela e cada um aperta na hora que quiser;
    // a vez anda sem parar para perguntar para todo mundo.
    return;
  }
  st.currentId = null;
  beginDiscussion(st);
}
function beginDiscussion(st: S) {
  st.phase = "discussao";
  st.discussionQueue = seatingOrder(st, st.roundStarterId ?? st.starterId)
    .filter((p: S) => !p.jailed && st.round > (p.silencedUntil ?? -1) && p.id !== suspendedId(st))
    .map((p: S) => p.id);
  log(st, "🔥 O clima esquentou: discussão aberta. Cada um pode usar 1 carta como Resposta, ou passar.", "event");
  st.seq = (st.seq ?? 0) + 1;
  st.lastDiscussion = { seq: st.seq, round: st.round, actorId: st.discussionQueue[0] ?? null, nextId: st.discussionQueue[1] ?? null };
  if (!st.discussionQueue.length) beginInterrogation(st);
}
function beginInterrogation(st: S) {
  st.phase = "interrogacao";
  st.interrogation = null;
  // "Senta. Olha nos meus olhos." é uma vez só, na abertura da
  // primeira investigação da partida — não volta nas rodadas
  // seguintes (teste oficial 1s: repetiu e voltou na rodada 2).
  ensureInterrogationState(st);
  st.interrogationQueue = interrogationQueueFor(st);
  st.interrogatedIds = [];
  const det = detective(st);
  const falseDet = st.detectiveId !== st.originalDetectiveId;
  if (!st.interrogationQueue.length) {
    log(st, "Interrogação: ninguém pode sentar diante do Detetive nesta rodada.", "event");
    endRound(st);
    return;
  }
  log(st, `🕵️ Interrogação: ${det?.name}${falseDet ? ` (${det?.personality}), o falso Detetive` : ", o Detetive"}, interroga um por um — ${st.interrogationQueue.length} jogador(es). Para cada um, puxa uma carta do topo do baralho do Detetive embaralhado e anuncia a carta que puxou.${st.interrogationQueue.some((id: string) => st.players.find((x: S) => x.id === id)?.jailed) ? " Quem está em prisão também senta para a investigação." : ""}`, "event");
  addStoryScene(st, {
    title: "Acabou a brincadeira: roda de investigação",
    text: `A luminária acendeu sobre a mesa. ${det?.name}${falseDet ? `, ${det?.personality}, assumindo como falso Detetive,` : ", o Detetive,"} chamou um por um: ${st.interrogationQueue.map((id: string) => st.players.find((x: S) => x.id === id)?.name).filter(Boolean).join(", ")}. Para cada pessoa, uma carta verde nova do topo do baralho embaralhado — e a carta anunciada para cada pessoa.`,
    outcome: "Quem sentar diante do Detetive responde, entrega prova ou esconde — e a resposta entra na história.",
    mode: "interrogacao",
    actor: det ? storyPerson(det, personalityLine(st, det, "interrogacao")) : null,
    prompt: "Prepare sua defesa como seu personagem: o que você vai dizer ao Detetive?",
  });
  setScene(st, "interrogacao", "ACABOU A BRINCADEIRA", "RODA DE INVESTIGAÇÃO",
    `Acabou a brincadeira. Roda de investigação: ${det?.name}, o Detetive, interroga um por um.`);
}
function endRound(st: S) {
  for (const e of st.endRoundEffects) {
    const p = playerById(st, e.playerId);
    if (p) applyCred(st, p, e.delta, e.label);
  }
  st.endRoundEffects = [];
  st.darkRoomNext = false;
  // mandatory discard queue: used nothing and hand at limit
  const limit = st.extraRound ? 1 : 3;
  st.discardQueue = st.players
    .filter((p: S) => !p.usedAction && !p.usedResponse && p.hand.length >= limit && p.hand.some((c: S) => c.def !== "cumplice"))
    .map((p: S) => p.id);
  st.phase = "descarte";
  if (!st.discardQueue.length) finishRound(st);
  else log(st, "Quem não usou nenhuma carta descarta 1 obrigatoriamente para renovar a mão.");
}
function finishRound(st: S) {
  const limit = st.extraRound ? 1 : 3;
  for (const p of st.players) {
    let guard = 0;
    while (p.hand.length < limit && guard++ < 6) { if (!drawAction(st, p)) break; }
  }
  const allFound = st.proofs.filter((pr: S) => pr.original).every((pr: S) => pr.found || pr.status === "gone");
  const unanimous = st.players.filter((p: S) => !p.bot).length > 0 &&
    st.players.every((p: S) => p.bot || st.wantsVote[p.id]);
  if (st.extraRound) {
    st.extraRound = false;
    log(st, "A rodada extra acabou. Todos se reúnem para a votação final.", "event");
    beginVoting(st, true);
    return;
  }
  if (allFound) {
    log(st, "Todas as provas originais foram achadas! A partida segue para a votação final.", "event");
    beginVoting(st, false);
    return;
  }
  if (unanimous && Object.keys(st.wantsVote).length) {
    log(st, "Votação final pedida por unanimidade!", "event");
    beginVoting(st, false);
    return;
  }
  if (st.round >= st.totalRounds) {
    log(st, "As rodadas de investigação acabaram. É hora da votação final.", "event");
    beginVoting(st, false);
    return;
  }
  beginRound(st);
}
function allSameRoom(st: S) {
  const active = st.players.filter((p: S) => !p.jailed && p.id !== suspendedId(st));
  return active.every((p: S) => p.room === active[0]?.room);
}
function beginVoting(st: S, forcePresence: boolean) {
  if (!forcePresence && !allSameRoom(st) && !st.extraRoundUsed) {
    st.extraRoundUsed = true;
    st.extraRound = true;
    st.totalRounds += 1;
    for (const p of st.players) {
      while (p.hand.length > 1) {
        const idx = p.hand.findIndex((c: S) => c.def !== "cumplice");
        if (idx < 0) break;
        st.actionDiscard.push(p.hand.splice(idx, 1)[0]);
      }
    }
    log(st, "Nem todos estão no mesmo cômodo: não pode haver votação final. Mais uma rodada, e todos ficam com apenas 1 carta de Ação!", "bad");
    beginRound(st);
    return;
  }
  st.phase = "votacaoEvento";
  st.voteEvent = null;
  st.votes = {};
  log(st, `Etapa final! ${detective(st)?.name}, o Detetive, puxa e lê a carta de Evento da votação.`, "event");
  addStoryScene(st, {
    chapter: "Capítulo final", title: "Votação final: todos enfileirados",
    text: `Todos os suspeitos foram enfileirados no salão, e o Detetive ficou de costas para a mesa, olhando um por um. ${detective(st)?.name} puxa o Evento da votação; depois, cada voto precisa ser falado e justificado — mas quem vai para a prisão é a pessoa de menor credibilidade.`,
    outcome: "A história escrita pelas cartas chega ao julgamento.",
    mode: "votacao",
    actor: detective(st) ? storyPerson(detective(st), personalityLine(st, detective(st), "voto")) : null,
    prompt: "Última chance de interpretar: acuse, defenda-se ou blefe antes de votar.",
  });
  setScene(st, "votacao", "VOTAÇÃO FINAL", "QUEM É O ASSASSINO?",
    `Votação final. Quem é o assassino? ${detective(st)?.name}, o Detetive, puxa o Evento da votação.`);
}
function resolveArrest(st: S, arrested: S) {
  st.arrestedId = arrested.id;
  st.phase = "fim";
  const assassin = st.players.find((p: S) => p.role === "assassino");
  const accomplice = st.players.find((p: S) => p.accomplice);
  if (arrested.role === "assassino") {
    st.winner = "detetive";
    log(st, `O Detetive prendeu ${arrested.name} — era o Assassino! O Detetive vence.`, "good");
  } else {
    st.winner = "assassino";
    log(st, `O Detetive prendeu ${arrested.name}, mas o Assassino era ${assassin?.name}, que ficou escondido e incriminou outro no lugar dele. O Assassino vence${accomplice ? `, junto do Cúmplice ${accomplice.name}` : ""}.`, "bad");
  }
  const delivered = st.proofs.filter((pr: S) => pr.status === "detective" && pr.def !== "pista_falsa").length;
  const cardScenes = (st.chat ?? []).filter((m: S) => m.kind === "historia" && m.card);
  const storyTitles = cardScenes.slice(-6).map((m: S) => m.card.name).join(", ");
  st.finalStory =
    `Na mansão, o crime aconteceu em ${roomName(st, st.crimeRoom)}. ${detective(st)?.name} conduziu a investigação por ${st.round} rodada(s), ` +
    `reuniu ${delivered} prova(s) entregue(s) e, no fim, prendeu ${arrested.name} (${arrested.personality}), a pessoa de menor credibilidade. ` +
    (st.winner === "detetive"
      ? `Era mesmo o Assassino. Caso encerrado.`
      : `Mas o Assassino de verdade era ${assassin?.name} (${assassin?.personality})${accomplice ? `, ajudado pelo Cúmplice ${accomplice.name}` : ""}, que enganou a mesa inteira.`) +
    ` A história foi escrita em ${st.storySceneCount ?? 0} cena(s) no bate-papo${storyTitles ? `, com cartas como ${storyTitles}` : ""} — cada jogada virou um trecho do RPG.` +
    ` Identidades: ${st.players.map((p: S) => `${p.name} era ${p.id === st.originalDetectiveId ? "o Detetive" : p.role === "assassino" ? "o Assassino" : "Inocente"}${p.accomplice ? " e Cúmplice" : ""}`).join("; ")}.`;
  addStoryScene(st, {
    chapter: "Epílogo", title: st.winner === "detetive" ? `${arrested.name} foi ${adjFor(arrested, "preso", "presa")}: era o Assassino` : `${arrested.name} foi ${adjFor(arrested, "preso", "presa")}: o Assassino escapou`,
    text: st.finalStory,
    outcome: st.winner === "detetive" ? "O Detetive venceu o caso." : "O Assassino venceu, escondido atrás de outro preso.",
    mode: "prisao",
    actor: detective(st) ? storyPerson(detective(st), personalityLine(st, detective(st), st.winner === "detetive" ? "vitoria" : "prisao")) : null,
    target: storyPerson(arrested, personalityLine(st, arrested, "prisao")),
    prompt: "Epílogo da mesa: o que seu personagem diz agora que a verdade apareceu?",
  });
  setScene(st, "prisao", `${arrested.name} FOI PRESO`,
    st.winner === "detetive" ? "ERA O ASSASSINO — O DETETIVE VENCEU" : "NÃO ERA O ASSASSINO — O ASSASSINO VENCEU",
    st.winner === "detetive"
      ? `${arrested.name} foi ${adjFor(arrested, "preso", "presa")}. Era o assassino. O Detetive venceu o caso.`
      : `${arrested.name} foi ${adjFor(arrested, "preso", "presa")}, mas não era o assassino. O assassino venceu, escondido.`);
}

function suspendedId(st: S): string | null {
  return st.suspendedUntil >= st.round && st.detectiveId !== st.originalDetectiveId
    ? st.originalDetectiveId : null;
}
// ---------------------------------------------------------------- events
function drawEventCard(st: S): string | null {
  if (!st.eventDeck.length) {
    st.eventDeck = shuffle(st.eventDiscard);
    st.eventDiscard = [];
    if (st.eventDeck.length) log(st, "O baralho de Evento acabou e o descarte foi reembaralhado.");
  }
  return st.eventDeck.pop() ?? null;
}
function pullEvent(st: S, drawer: S, forVoting = false) {
  const credCards: { label: string; delta: number }[] = [];
  let def: string | null = null;
  let guard = 0;
  while (guard++ < 40) {
    const card = drawEventCard(st);
    if (!card) break;
    if (card.startsWith("cred:")) {
      const delta = parseInt(card.slice(5), 10);
      credCards.push({ label: `${delta > 0 ? "+" : ""}${delta} de Credibilidade`, delta });
      st.eventDiscard.push(card);
      const credStartSeq = st.seq ?? 0;
      if (drawer.cred === null) {
        // Detective chooses: give to all (bots/host auto: give to all if positive)
        const giveAll = drawer.bot ? delta > 0 : st.credChoiceGiveAll !== false;
        if (giveAll) for (const p of suspects(st)) applyCred(st, p, delta, "carta de Credibilidade do Detetive para todos");
        else log(st, `${drawer.name}, o Detetive, guardou o efeito da carta de Credibilidade (${delta > 0 ? "+" : ""}${delta}) e não deu para ninguém.`);
      } else {
        applyCred(st, drawer, delta, "carta de Credibilidade");
      }
      addStoryScene(st, {
        title: `Carta de Credibilidade ${delta > 0 ? "+" : ""}${delta} para ${drawer.name}`,
        text: `Antes do Evento, o baralho entregou um golpe de destino: ${drawer.name}${drawer.personality ? `, ${drawer.personality},` : ""} puxou ${delta > 0 ? "+" : ""}${delta} de Credibilidade e a mesa inteira recalculou quem estava em perigo.`,
        outcome: cleanStoryOutcome(st.biography.filter((b: S) => b.seq > credStartSeq).map((b: S) => b.text), `${delta > 0 ? "+" : ""}${delta} de Credibilidade.`),
        card: { def: `cred:${delta}`, name: `${delta > 0 ? "+" : ""}${delta} de Credibilidade`, kind: "credibilidade", mode: "evento" },
        room: roomName(st, drawer.room), mode: "evento",
        actor: storyPerson(drawer, personalityLine(st, drawer, delta > 0 ? "carta" : "alvo")),
        prompt: "A credibilidade mudou: quem ficou mais perto da prisão na sua leitura?",
      });
      continue;
    }
    if (forVoting && card === "ordem_coronel") {
      st.eventDiscard.push(card);
      log(st, "Ordem do Coronel na votação final não vale — o Detetive puxa outra carta.");
      continue;
    }
    def = card;
    break;
  }
  if (!def) def = "desconfianca_geral";
  st.eventDiscard.push(def);
  const meta = EVENT_CARDS[def] ?? { name: def, text: "" };
  st.seq = (st.seq ?? 0) + 1;
  st.lastEvent = { seq: st.seq, def, name: meta.name, text: meta.text, byName: drawer.name, byPersonality: drawer.personality ?? null, byColor: drawer.color, quote: personalityLine(st, drawer, "evento"), credCards, forVoting };
  log(st, `🎴 Evento puxado por ${drawer.name}${drawer.personality ? `, ${drawer.personality}` : ""}: ${meta.name}. ${meta.text} ${drawer.name}: “${st.lastEvent.quote}”`, "event");
  return def;
}
function resolveEvent(st: S, def: string, drawer: S): string[] {
  const startSeq = st.seq ?? 0;
  const { max, min } = credExtremes(st);
  switch (def) {
    case "mega_discurso": {
      const roll = d6();
      setDice(st, "Mega Discurso", [{ name: drawer.name, value: roll }], `${drawer.name} discursou e tirou ${roll}.`, { kind: "evento", winnerName: drawer.name });
      applyCred(st, drawer, Math.ceil(roll / 2), "Mega Discurso");
      break;
    }
    case "apagao":
      for (const p of st.players) p.noActionRound = st.round + 1;
      log(st, "Apagão! Na próxima rodada ninguém usa carta de Ação (Resposta ainda vale).", "bad");
      break;
    case "barulho":
      for (const p of st.players) if (!p.jailed) setRoom(st, p, randomRoom(st));
      log(st, "Todos se espalharam pela mansão com o barulho estranho.");
      break;
    case "pista_perdida": {
      const hidden = st.proofs.filter((pr: S) => pr.status === "hidden");
      const pr = pick(hidden);
      if (pr) { pr.status = "gone"; pr.room = null; log(st, "Uma pista escondida sumiu do jogo para sempre.", "bad"); }
      else log(st, "Não havia pista escondida para perder.");
      break;
    }
    case "nova_testemunha":
      if (min) {
        const pr = newProof(st, pick(REAL_PROOF_DEFS) as string, min.room, false);
        carryProof(pr, min, "evento"); min.proofs.push(pr.id);
        log(st, `${min.name} (menor credibilidade) ganhou uma prova extra da nova testemunha.`);
      }
      break;
    case "voto_confianca": {
      const others = st.players.filter((p: S) => p.id !== max?.id && p.hand.some((c: S) => c.def !== "cumplice"));
      const victim = pick(others);
      if (max && victim) {
        const idxs = victim.hand.map((c: S, i: number) => (c.def !== "cumplice" ? i : -1)).filter((i: number) => i >= 0);
        const idx = pick(idxs) as number;
        max.hand.push(victim.hand.splice(idx, 1)[0]);
        log(st, `${max.name} (maior credibilidade) pegou uma carta de Ação de ${victim.name}.`);
      }
      break;
    }
    case "panico_geral": {
      const carriers = st.players.filter((p: S) => p.proofs.length);
      if (carriers.length > 1) {
        const previousHolder = new Map<string, S>();
        for (const carrier of carriers) for (const proofId of carrier.proofs) previousHolder.set(proofId, carrier);
        const all = shuffle(carriers.flatMap((p: S) => p.proofs));
        carriers.forEach((p: S) => { p.proofs = []; });
        all.forEach((proofId: S, i: number) => {
          const owner = carriers[i % carriers.length];
          owner.proofs.push(proofId);
          const pr = st.proofs.find((x: S) => x.id === proofId);
          const from = previousHolder.get(proofId);
          if (pr && from && from.id !== owner.id) carryProof(pr, owner, "jogador", from);
          else if (pr) { pr.holder = owner.id; pr.status = "carried"; }
        });
        log(st, "No pânico, as provas carregadas trocaram de mãos secretamente.");
      } else log(st, "Quase ninguém carregava prova; o pânico passou.");
      break;
    }
    case "investigacao_avancada": {
      const det = detective(st);
      st.detectiveBonusCard = true;
      log(st, `Investigação Avançada: na próxima interrogação, ${det?.name}, o Detetive, puxa uma carta extra do baralho embaralhado para a mesma pessoa.`);
      break;
    }
    case "rumores":
      for (const p of suspects(st)) applyCred(st, p, Math.random() < 0.5 ? 1 : -1, "Rumores Espalhados");
      break;
    case "porta_trancada": {
      const room = randomRoom(st);
      const trapped = st.players.filter((p: S) => p.room === room);
      for (const p of trapped) p.lockedRound = st.round;
      log(st, `A porta de ${roomName(st, room)} trancou! ${trapped.length ? trapped.map((p: S) => p.name).join(", ") + " fica(m) em prisão lá nesta rodada." : "Ninguém estava lá dentro."}`, "bad");
      break;
    }
    case "mudanca_entrevista":
      st.direction = st.direction === 1 ? -1 : 1;
      log(st, "A ordem da mesa inverteu de sentido.");
      break;
    case "bloqueio": {
      const victim = pick(st.players.filter((p: S) => p.id !== st.detectiveId && !p.jailed));
      if (victim) { victim.blockedRound = st.round; log(st, `${victim.name} ficou ${adjFor(victim, "bloqueado", "bloqueada")} e não joga nesta rodada (mas pode usar Resposta).`, "bad"); }
      break;
    }
    case "reviravolta_investigacao": {
      if (max && drawer.id === max.id) {
        for (const p of st.players) {
          const c = pick(p.hand.filter((x: S) => x.def !== "cumplice"));
          if (c) log(st, `${p.name} revelou: ${ACTION_CARDS[c.def]?.name}.`);
        }
      } else {
        const other = pick(st.players.filter((p: S) => p.id !== drawer.id && p.hand.some((c: S) => c.def !== "cumplice")));
        const mine = drawer.hand.findIndex((c: S) => c.def !== "cumplice");
        if (other && mine >= 0) {
          const theirs = other.hand.findIndex((c: S) => c.def !== "cumplice");
          [drawer.hand[mine], other.hand[theirs]] = [other.hand[theirs], drawer.hand[mine]];
          log(st, `${drawer.name} trocou uma carta com ${other.name} na reviravolta.`);
        }
      }
      break;
    }
    case "panico_total": {
      const passed: S[] = [];
      for (const p of st.players) {
        const idx = p.hand.findIndex((c: S) => c.def !== "cumplice");
        passed.push(idx >= 0 ? p.hand.splice(idx, 1)[0] : null);
      }
      st.players.forEach((p: S, i: number) => {
        const card = passed[(i + passed.length - 1) % passed.length];
        if (card) p.hand.push(card);
      });
      log(st, "Pânico total: cada um passou uma carta para o vizinho.");
      break;
    }
    case "prova_crucial":
      if (max) {
        const pr = st.proofs.find((x: S) => x.id === max.proofs[0]);
        if (pr) log(st, `${max.name} revelou a prova crucial: ${PROOF_DEFS[pr.def]?.name}.`, "good");
        else log(st, `${max.name} não carregava prova para revelar.`);
        applyCred(st, max, 1, "Prova Crucial");
      }
      break;
    case "sala_escura":
      st.darkRoomNext = true;
      log(st, "Uma sala ficou escura: o próximo a entrar num cômodo novo não pega prova nesta rodada.");
      break;
    case "reviravolta": {
      if (min && min.proofs.length) {
        const oldId = min.proofs.shift();
        const old = st.proofs.find((x: S) => x.id === oldId);
        if (old) hideProof(old, randomRoom(st));
        const hidden = st.proofs.filter((pr: S) => pr.status === "hidden");
        const pr = pick(hidden);
        if (pr) { carryProof(pr, min, "evento"); min.proofs.push(pr.id); }
        log(st, `${min.name} descartou uma prova e pegou outra na reviravolta.`);
      } else log(st, "O jogador de menor credibilidade não tinha prova para trocar.");
      break;
    }
    case "verdade_mentira":
      for (const p of st.players) log(st, `${p.name} declarou: ${p.proofs.length ? "“Carrego uma prova importante.”" : "“Não carrego prova nenhuma.”"}`);
      break;
    case "pista_final": {
      const room = randomRoom(st);
      newProof(st, pick(REAL_PROOF_DEFS) as string, room, false);
      log(st, `Uma pista final apareceu escondida em algum cômodo da mansão.`);
      break;
    }
    case "desconfianca_geral":
      for (const p of suspects(st)) applyCred(st, p, -1, "Desconfiança Geral");
      break;
    case "revelacao_inesperada": {
      const victim = pick(st.players.filter((p: S) => p.proofs.length)) ?? pick(suspects(st));
      if (victim) {
        const pr = st.proofs.find((x: S) => x.id === victim.proofs[0]);
        log(st, pr ? `${victim.name} teve que mostrar uma prova: ${PROOF_DEFS[pr.def]?.name}.` : `${victim.name} não tinha prova para mostrar.`, "bad");
        applyCred(st, victim, -1, "Revelação Inesperada");
      }
      break;
    }
    case "ordem_coronel": {
      if (drawer.id === st.detectiveId) { log(st, "Quem puxou já é o Detetive; a Ordem do Coronel não muda nada."); break; }
      const old = detective(st);
      st.detectiveId = drawer.id;
      st.suspendedUntil = st.round + 1;
      log(st, `⚖️ ${old?.name} foi suspenso e fica fora do jogo por duas rodadas. ${drawer.name} assume o caso como falso Detetive, mantendo a credibilidade normal (${drawer.cred ?? "—"}) na conta.`, "event");
      break;
    }
  }
  return st.biography.filter((b: S) => b.seq > startSeq).map((b: S) => b.text);
}
// ---------------------------------------------------------------- action cards
function canUseCard(st: S, p: S, def: string): string | null {
  const meta = ACTION_CARDS[def];
  if (!meta) return "Carta desconhecida.";
  if (def === "cumplice") return "A carta do Cúmplice não pode ser usada nem descartada.";
  if (meta.role === "cumplice" && !p.accomplice) return "Só o Cúmplice pode usar esta carta. Você pode guardá-la escondida ou descartá-la.";
  if (meta.role === "assassino" && p.role !== "assassino") return "Só o Assassino pode usar esta carta. Você pode guardá-la escondida ou descartá-la.";
  if (meta.role === "detetive" && p.id !== st.detectiveId) return "Só o Detetive pode usar esta carta. Você pode guardá-la escondida ou descartá-la.";
  return null;
}
function playActionCard(st: S, p: S, def: string, targetId?: string, target2Id?: string, roomChoice?: number) {
  const meta = ACTION_CARDS[def] as CardDef;
  const target = targetId ? playerById(st, targetId) : null;
  const target2 = target2Id ? playerById(st, target2Id) : null;
  const startSeq = st.seq ?? 0;
  let recorded = true;
  switch (def) {
    case "falsa_acusacao":
      applyCred(st, p, 1, "Falsa Acusação");
      st.endRoundEffects.push({ playerId: p.id, delta: -1, label: "fim da Falsa Acusação" });
      break;
    case "evidencia_clara":
      applyCred(st, p, 3, "Evidência Clara");
      if (target) applyCred(st, target, -2, "Evidência Clara");
      break;
    case "manipulacao":
      p.frozenRound = st.round;
      log(st, `${p.name} usou Manipulação: credibilidade congelada nesta rodada, incluindo a investigação com o Detetive, até ela acabar.`);
      break;
    case "substituicao": case "troca_lugares":
      if (target) { [p.room, target.room] = [target.room, p.room]; [p.tile, target.tile] = [target.tile, p.tile]; log(st, `${p.name} trocou de lugar com ${target.name}: agora está em ${roomName(st, p.room)}.`); }
      break;
    case "fuga": {
      // Fuga é carta de Ação (não habilidade) e ENTRA na história
      // como cena gerada (Yuri): distração na mesa, ele corre.
      p.silencedUntil = -1; p.blockedRound = -1; p.lockedRound = -1;
      const distracoes = [
        `Caiu um copo no meio da mesa e todos se distraíram com o barulho: ${p.name} aproveitou a distração dos amigos e correu.`,
        `Os personagens ficaram distraídos por alguns minutos discutindo a cena, e ${p.name} fugiu sem ninguém segurar.`,
        `Uma bandeja despencou no corredor, todas as cabeças viraram — e ${p.name} aproveitou e correu.`,
      ];
      log(st, `🏃 ${pick(distracoes)} A Fuga Estratégica cancelou silêncio e bloqueio sobre ${p.name}, e a cena entrou na história.`, "event");
      break;
    }
    case "pistas_falsas":
      st.endRoundEffects.push({ playerId: p.id, delta: -2, label: "Pistas Falsas descobertas" });
      log(st, `${p.name} plantou pistas falsas pela mansão...`);
      break;
    case "silencio":
      if (target) {
        target.silencedUntil = st.round + 1;
        log(st, `${target.name} ficou em Silêncio Forçado por uma rodada: não fala, não responde, não vota. ${target.name}: “Prefiro ficar em silêncio.”`, "bad");
        // Silenciar cancela a resposta NA HORA (Yuri): se ele era o
        // próximo a responder na discussão, a vez dele cai agora.
        if (st.phase === "discussao" && st.discussionQueue?.[0] === target.id) {
          st.discussionQueue.shift();
          log(st, `🤐 A resposta de ${target.name} foi cancelada na hora pelo silêncio — a discussão segue sem ele.`, "bad");
          if (!st.discussionQueue.length) beginInterrogation(st);
        }
      }
      break;
    case "roubo_pista":
      if (target && target.proofs.length) {
        const proofId = target.proofs.shift();
        p.proofs.push(proofId);
        const pr = st.proofs.find((x: S) => x.id === proofId);
        if (pr) carryProof(pr, p, "jogador", target);
        log(st, `${p.name} roubou uma prova de ${target.name} e foi descoberto!`, "bad");
        applyCred(st, p, -3, "Roubo de Pista descoberto");
      } else log(st, `${p.name} tentou roubar uma prova de ${target?.name}, mas não havia prova para pegar.`);
      break;
    case "revelacao_parcial":
      if (target) {
        const pr = st.proofs.find((x: S) => x.id === target.proofs[0]);
        log(st, pr ? `${target.name} mostrou uma prova: ${PROOF_DEFS[pr.def]?.name}.` : `${target.name} não carregava prova para mostrar.`);
        applyCred(st, target, -1, "Revelação Parcial");
      }
      break;
    case "interrogatorio_extra": case "intuicao":
      if (target) { target.interrogateNext = true; applyCred(st, target, -1, meta.name); log(st, `${target.name} será ${adjFor(target, "interrogado", "interrogada")} a mais pelo Detetive.`); }
      break;
    case "mudanca_ordem":
      st.direction = st.direction === 1 ? -1 : 1;
      log(st, `${p.name} inverteu o sentido da ordem de jogo.`);
      break;
    case "desconfianca":
      if (target) applyCred(st, target, -1, "Desconfiança");
      break;
    case "testemunho_falso":
      if (target) applyCred(st, target, Math.random() < 0.5 ? 1 : -1, "Testemunho Falso");
      break;
    case "escolha_dupla":
      drawAction(st, p); drawAction(st, p);
      log(st, `${p.name} comprou duas cartas na Escolha Dupla.`);
      break;
    case "esconder_pista": {
      const proofId = p.proofs.shift();
      if (proofId) {
        const pr = st.proofs.find((x: S) => x.id === proofId);
        if (pr) hideProof(pr, randomRoom(st));
        log(st, `${p.name} escondeu uma prova em algum cômodo da mansão.`);
      } else log(st, `${p.name} não carregava prova para esconder.`);
      break;
    }
    case "informante": {
      const before = p.hand.length;
      drawAction(st, p);
      const drawn = p.hand[p.hand.length - 1];
      if (p.hand.length > before && drawn) {
        const det = detective(st);
        if (det && det.id !== p.id) notice(det, `Informante Secreto: ${p.name} comprou ${ACTION_CARDS[drawn.def]?.name}. Só você sabe.`);
      }
      applyCred(st, p, 1, "Informante Secreto");
      break;
    }
    case "troca_discreta": {
      if (target) {
        const mine = p.hand.findIndex((c: S) => c.def !== "cumplice");
        const theirs = target.hand.findIndex((c: S) => c.def !== "cumplice");
        if (mine >= 0 && theirs >= 0) {
          [p.hand[mine], target.hand[theirs]] = [target.hand[theirs], p.hand[mine]];
          log(st, `${p.name} fez uma Troca Discreta de cartas com ${target.name}. Ninguém viu o quê.`);
        }
      }
      break;
    }
    case "duvida_fatal":
      if (target && target2 && target.cred !== null && target2.cred !== null) {
        if (target.jailed || target2.jailed) {
          const preso = target.jailed ? target : target2;
          log(st, `⛓️ Dúvida Fatal não mexeu em ninguém: ${preso.name} está ${adjFor(preso, "preso", "presa")} e a credibilidade está congelada em ${preso.cred}.`, "event");
        } else if (target.frozenRound === st.round || target2.frozenRound === st.round) {
          const protegido = target.frozenRound === st.round ? target : target2;
          log(st, `Dúvida Fatal não mexeu em ninguém: ${protegido.name} está sob Manipulação nesta rodada, incluindo a investigação, e a credibilidade está congelada em ${protegido.cred}.`, "event");
        } else {
          [target.cred, target2.cred] = [target2.cred, target.cred];
          log(st, `Dúvida Fatal: ${target.name} e ${target2.name} trocaram a credibilidade. Agora ${target.name} tem ${target.cred} e ${target2.name} tem ${target2.cred}.`, "event");
        }
      }
      break;
    case "efeito_domino": {
      const { max, min } = credExtremes(st);
      if (max && min && max.id !== min.id) { applyCred(st, max, -1, "Efeito Dominó"); applyCred(st, min, 1, "Efeito Dominó"); }
      else log(st, "Efeito Dominó sem efeito: maior e menor credibilidade são a mesma pessoa.");
      break;
    }
    case "forjar_prova": {
      const room = typeof roomChoice === "number" && playableRooms(st).includes(roomChoice) ? roomChoice : p.room;
      const pr = newProof(st, "pista_falsa", room, false);
      pr.originType = "forjada"; pr.forgedById = p.id; pr.forgedByName = p.name; pr.fake = true;
      log(st, `${p.name} pegou uma carta escrita “Pista Falsa” e adicionou ao cômodo ${roomName(st, room)}. Ela fica lá esperando alguém achar.`, "event");
      break;
    }
    case "passagem_secreta": {
      const room = typeof roomChoice === "number" && playableRooms(st).includes(roomChoice) ? roomChoice : randomRoom(st);
      const from = p.room;
      setRoom(st, p, room);
      log(st, `🚪 ${p.name} achou uma Passagem Secreta e apareceu em ${roomName(st, room)}${from !== room ? `, vindo de ${roomName(st, from)}` : ""}.`, "event");
      if (room === st.crimeRoom && !p.visitedCrime) {
        p.visitedCrime = true;
        applyCred(st, p, -3, "entrou na cena do crime pela Passagem Secreta");
      }
      // Chegou na própria vez num cômodo ocupado: encontro igual
      // a entrar andando. Fora da vez, a cena fica na história.
      if (st.phase === "turnos" && st.currentId === p.id && st.turnStep === "acao")
        maybeEncounter(st, p, from !== room);
      break;
    }
    case "descoberta_tardia": {
      const hidden = st.proofs.filter((pr: S) => pr.status === "hidden");
      const pr = pick(hidden);
      if (pr) {
        carryProof(pr, p, "comodo");
        p.proofs.push(pr.id);
        log(st, `${p.name} fez uma Descoberta Tardia e pegou uma prova escondida.`);
        notice(p, `Você pegou a prova: ${PROOF_DEFS[pr.def]?.name}.`);
      } else log(st, "Não havia prova escondida para a Descoberta Tardia.");
      break;
    }
    case "confissao":
      p.interrogateNext = true;
      applyCred(st, p, 1, "Confissão Suspeita");
      log(st, `${p.name} fez uma Confissão Suspeita e será ${adjFor(p, "interrogado", "interrogada")} na próxima rodada.`);
      break;
    case "falso_testemunho":
      st.falseTestimonyNext = true;
      log(st, "Um Falso Testemunho foi plantado: a próxima pessoa interrogada perde 2 de credibilidade.");
      break;
    case "desvio":
      if (target) applyCred(st, target, -1, "Desvio de Atenção");
      log(st, "A atenção do Detetive foi desviada para outro jogador.");
      break;
    case "destruicao": {
      const delivered = st.proofs.filter((pr: S) => pr.status === "detective");
      const pr = pick(delivered) ?? pick(st.proofs.filter((x: S) => x.status === "hidden"));
      if (pr) { pr.status = "gone"; pr.room = null; pr.holder = null; log(st, "Uma prova foi destruída e saiu do jogo!", "bad"); }
      else log(st, "Não havia prova para destruir.");
      break;
    }
    case "troca_identidade":
      applyCred(st, p, 2, "Troca de Identidade preparada");
      log(st, "Alguém preparou uma troca de identidade para a votação final...");
      break;
    case "alibi":
      applyCred(st, p, 2, "Álibi Falso");
      st.endRoundEffects.push({ playerId: p.id, delta: -2, label: "fim do Álibi Falso" });
      break;
    case "troca_suspeito":
      if (target) applyCred(st, target, -3, "Troca de Suspeito");
      break;
    case "ultima_reviravolta":
      for (const other of st.players) {
        const proofId = other.proofs.shift();
        if (proofId) {
          const pr = st.proofs.find((x: S) => x.id === proofId);
          if (pr) hideProof(pr, randomRoom(st));
        }
      }
      log(st, "Última Reviravolta: todos perderam uma prova, que voltou escondida à mansão.", "event");
      break;
  }
  // Dizer em quem foi usada (Yuri): a cena da história no
  // bate-papo nomeia quem usou, em quem foi usada (ou sem jogador
  // alvo), o que aconteceu e a reação — ver addCardStoryScene.
  return {
    recorded,
    outcomes: st.biography.filter((b: S) => b.seq > startSeq).map((b: S) => b.text),
  };
}
function playDetectiveCard(st: S, det: S, def: string, target: S): string[] {
  const startSeq = st.seq ?? 0;
  const meta = DETECTIVE_CARDS[def];
  switch (def) {
    case "testemunha_ocular": case "pressao_policial": {
      const pool = def === "pressao_policial" ? st.players.filter((p: S) => p.id !== det.id) : [target];
      for (const p of pool) {
        const c = pick(p.hand.filter((x: S) => x.def !== "cumplice"));
        if (c) log(st, `${p.name} revelou uma carta: ${ACTION_CARDS[c.def]?.name}.`);
        else log(st, `${p.name} não tinha carta para revelar.`);
      }
      break;
    }
    case "dedo_duro":
      log(st, `Dedo Duro: ${target.name} respondeu ${target.proofs.length ? "“SIM, carrego uma prova.”" : "“NÃO, não carrego prova.”"}`);
      break;
    case "mentira_exposta":
      target.blockedRound = st.round + 1;
      log(st, `Mentira Exposta: ${target.name} perde a próxima vez.`, "bad");
      break;
    case "falsas_pistas": case "investigacao_reaberta": {
      const idx = target.hand.findIndex((c: S) => c.def !== "cumplice");
      if (idx >= 0) { st.actionDiscard.push(target.hand.splice(idx, 1)[0]); drawAction(st, target); }
      log(st, `${target.name} teve uma carta trocada pelo baralho de Ação.`);
      break;
    }
    case "jogo_psicologico": {
      const idx = target.hand.findIndex((c: S) => c.def !== "cumplice");
      if (idx >= 0) st.actionDiscard.push(target.hand.splice(idx, 1)[0]);
      log(st, `${target.name} descartou uma carta no Jogo Psicológico.`);
      break;
    }
    case "duvida_razoavel": case "infiltrado": {
      const c = pick(target.hand);
      notice(det, c ? `${meta?.name}: você viu secretamente que ${target.name} tem ${ACTION_CARDS[c.def]?.name} na mão.` : `${target.name} está sem cartas.`);
      log(st, `O Detetive investigou secretamente a mão de ${target.name}.`);
      break;
    }
    case "teste_confianca": {
      const mine = det.hand.findIndex((c: S) => c.def !== "cumplice");
      const theirs = target.hand.findIndex((c: S) => c.def !== "cumplice");
      if (mine >= 0 && theirs >= 0) [det.hand[mine], target.hand[theirs]] = [target.hand[theirs], det.hand[mine]];
      log(st, `Teste de Confiança: o Detetive trocou uma carta com ${target.name}, sem olhar.`);
      break;
    }
    case "verdade_consequencia":
      applyCred(st, target, -1, "Verdade ou Consequência");
      break;
    case "prova_irrefutavel": {
      const c = pick(det.hand.filter((x: S) => x.def !== "cumplice"));
      if (c) log(st, `O Detetive revelou uma carta sua: ${ACTION_CARDS[c.def]?.name}.`);
      const idx = det.hand.findIndex((x: S) => x.def !== "cumplice");
      if (idx >= 0) st.actionDiscard.push(det.hand.splice(idx, 1)[0]);
      applyCred(st, target, 1, "Prova Irrefutável");
      break;
    }
  }
  return st.biography.filter((b: S) => b.seq > startSeq).map((b: S) => b.text);
}

// ---------------------------------------------------------------- actions engine
// Encontro (Yuri, regra fechada): só quando alguém ENTRA num cômodo
// ocupado — 1 vez. Se na próxima rodada os dois ainda estiverem
// juntos no mesmo cômodo, NÃO confronta de novo; só se alguém novo
// aparece (entra) é que tem encontro de novo, e quem entra escolhe
// UM dos que já estavam lá para confrontar. Antes de rolar, a tela
// explica certo o que está valendo, sem revelar segredo: se um dos
// dois carrega a prova do crime, pode ser pego — rolem os dados e
// veremos o que acontece. Entrada e jardim continuam sem confronto.
const encounterPairKey = (a: string, b: string) => [a, b].sort().join("|");
function pruneEncounterPairs(st: S) {
  if (!Array.isArray(st.encounterPairs)) { st.encounterPairs = []; return; }
  // Dupla que já se encontrou e continua junta fica travada; quando
  // se separam (um sai do cômodo), a trava cai — entrar de novo no
  // cômodo ocupado é um encontro novo.
  st.encounterPairs = st.encounterPairs.filter((key: string) => {
    const [a, b] = String(key).split("|");
    const pa = st.players.find((p: S) => p.id === a);
    const pb = st.players.find((p: S) => p.id === b);
    return !!pa && !!pb && pa.room === pb.room && isTrueRoom(pa.room);
  });
}
function roomOccupants(st: S, p: S): S[] {
  return st.players.filter((o: S) => o.id !== p.id && o.room === p.room && !o.jailed && o.id !== suspendedId(st));
}
function clearEncounter(st: S) {
  st.encounterWith = null; st.encounterChoices = null; st.encounterInfo = null;
}
// Intervenção pode mover/prender gente no meio do encontro
// pendente: se quem estava no cômodo saiu, o encontro se desfaz
// (sem dado repetido); se sobrou um só para escolher, é ele.
function refreshEncounterAfterCard(st: S) {
  if (st.phase !== "turnos") return;
  const entrant = st.players.find((x: S) => x.id === st.currentId);
  if (!entrant) return;
  if (st.turnStep === "escolherEncontro") {
    const left = (st.encounterChoices ?? [])
      .map((id: string) => st.players.find((x: S) => x.id === id))
      .filter((o: S) => o && o.room === entrant.room && !o.jailed && o.id !== suspendedId(st));
    if (!left.length) {
      st.turnStep = "acao"; clearEncounter(st);
      log(st, `A intervenção desfez o encontro em ${roomName(st, entrant.room)}: ninguém ficou no cômodo para confrontar.`);
    } else if (left.length === 1) {
      startEncounter(st, entrant, left[0], roomOccupants(st, entrant));
    } else {
      st.encounterChoices = left.map((o: S) => o.id);
    }
  } else if (st.turnStep === "encontro") {
    const other = st.players.find((x: S) => x.id === st.encounterWith);
    if (!other || other.room !== entrant.room || other.jailed || other.id === suspendedId(st)) {
      st.turnStep = "acao"; clearEncounter(st);
      log(st, `A intervenção desfez o encontro: ${other?.name ?? "o outro jogador"} não está mais no mesmo cômodo.`);
    }
  }
}
// Janela de intervenção com pausa (Yuri): o jogo para e pergunta
// para todos se alguém vai querer usar alguma carta antes de
// continuar — antes de cada vez e antes de rolar o encontro.
// Menos na investigação (a janela nunca abre lá). Quem pode
// intervir responde usando a carta de Ação (1 por pessoa por
// rodada) ou passando; quando todos responderam, o jogo continua.
export function openIntervention(st: S, reason: string) {
  if (st.intervention || st.phase === "interrogacao") return;
  if (st.phase === "turnos" && st.turnStep === "investigar") return;
  const waitingIds = st.players
    .filter((x: S) => !x.usedAction && !x.jailed && x.id !== suspendedId(st)
      && x.noActionRound !== st.round
      && x.hand.some((c: S) => !canUseCard(st, x, c.def)))
    .map((x: S) => x.id);
  if (!waitingIds.length) return;
  st.seq = (st.seq ?? 0) + 1;
  st.intervention = { seq: st.seq, reason, waitingIds };
  log(st, `⏸️ Pausa ${reason}: alguém vai querer usar alguma carta de Ação antes de continuar? Quem não for intervir, passa.`, "event");
}
function closeInterventionIfDone(st: S) {
  if (st.intervention && !st.intervention.waitingIds.length && !st.rebate) {
    st.intervention = null;
    log(st, "▶️ Todos responderam a pausa — o jogo continua.");
  }
}
function encounterStakes(p: S, other: S, room: string): string {
  return `${p.name} entrou em ${room} e pegou ${other.name} lá dentro. `
    + `${p.name}, ${p.personality ?? "o convidado"}: “${personalityLineFor(p.personality, "confronto", p.name.length + other.name.length)}” `
    + `${other.name}, ${other.personality ?? "o convidado"}, reagiu: “${personalityLineFor(other.personality, "confronto", other.name.length + 2)}” `
    + `Se um dos dois estiver carregando a prova do crime, pode ser pego agora: `
    + `rolem os dados e veremos o que acontece. Maior dado fica com a prova se o outro carregar; `
    + `empate, os dois veem se o outro carrega prova.`;
}
function startEncounter(st: S, p: S, other: S, occupants: S[]) {
  // Um encontro só nesta entrada: a dupla escolhida e as outras
  // duplas com quem já estava no cômodo ficam resolvidas enquanto
  // continuarem juntos — nada de confronto repetido na rodada
  // seguinte sem ninguém novo entrar.
  st.encounterPairs = Array.isArray(st.encounterPairs) ? st.encounterPairs : [];
  for (const o of occupants) {
    const key = encounterPairKey(p.id, o.id);
    if (!st.encounterPairs.includes(key)) st.encounterPairs.push(key);
  }
  const room = roomName(st, p.room);
  const text = encounterStakes(p, other, room);
  st.turnStep = "encontro";
  st.encounterWith = other.id;
  st.encounterChoices = null;
  // Seq do encontro: a tela enfileira a narração de abertura uma
  // vez por encontro e o botão de rolar só libera depois dela
  // (reteste 1y: botão liberado sem narração prévia).
  st.seq = (st.seq ?? 0) + 1;
  st.encounterInfo = { seq: st.seq, entrantId: p.id, withId: other.id, room: p.room, roomName: room, text };
  log(st, `⚔️ Encontro em ${room}: ${text}`);
  // Sem pausa antes dos dados: quem quiser intervir aperta o botão
  // na tela enquanto o encontro é explicado (o ritmo dá tempo).
}
function maybeEncounter(st: S, p: S, entered: boolean) {
  pruneEncounterPairs(st);
  const occupants = roomOccupants(st, p);
  if (!occupants.length) { st.turnStep = "acao"; clearEncounter(st); return; }
  if (!isTrueRoom(p.room)) {
    // Só contam os cômodos (Yuri): entrada e jardim não têm
    // confronto — sem dado, sem revelar prova, sem rebate.
    st.turnStep = "acao";
    clearEncounter(st);
    if (entered) log(st, `${p.name} cruzou com ${occupants.map((o: S) => o.name).join(", ")} em ${roomName(st, p.room)} — ${p.room === ENTRANCE_ROOM ? "entrada" : "jardim"} não conta: sem confronto.`);
    return;
  }
  if (!entered) {
    // Continuam juntos no mesmo cômodo: sem confronto de novo.
    // Encontro só quando alguém entra no cômodo ocupado.
    st.turnStep = "acao";
    clearEncounter(st);
    log(st, `${p.name} continua em ${roomName(st, p.room)} com ${occupants.map((o: S) => o.name).join(", ")} — encontro só quando alguém entra no cômodo ocupado; sem confronto de novo.`);
    return;
  }
  const eligible = occupants.filter((o: S) => !st.encounterPairs.includes(encounterPairKey(p.id, o.id)));
  if (!eligible.length) {
    st.turnStep = "acao";
    clearEncounter(st);
    log(st, `${p.name} entrou em ${roomName(st, p.room)}, mas já se encontrou com quem está lá e continuam juntos — sem confronto de novo até alguém novo aparecer.`);
    return;
  }
  if (eligible.length > 1 && !p.bot) {
    // Alguém novo apareceu num cômodo com vários: quem entrou
    // escolhe UM para confrontar.
    const room = roomName(st, p.room);
    st.turnStep = "escolherEncontro";
    st.encounterWith = null;
    st.encounterChoices = eligible.map((o: S) => o.id);
    st.seq = (st.seq ?? 0) + 1;
    st.encounterInfo = {
      seq: st.seq, entrantId: p.id, withId: null, room: p.room, roomName: room,
      text: `${p.name} entrou em ${room} e pegou ${eligible.map((o: S) => o.name).join(", ")} lá dentro. `
        + `Escolha um para confrontar — só um encontro nesta entrada. `
        + `Se um dos dois estiver carregando a prova do crime, pode ser pego: rolem os dados e veremos o que acontece.`,
    };
    log(st, `⚔️ ${st.encounterInfo.text}`);
    return;
  }
  const other = eligible.length > 1 ? pick(eligible) : eligible[0];
  if (eligible.length > 1)
    log(st, `${p.name} entrou em ${roomName(st, p.room)} com ${eligible.map((o: S) => o.name).join(", ")} lá dentro e escolheu confrontar ${other.name} — só um encontro nesta entrada.`);
  startEncounter(st, p, other, occupants);
}
function encounter(st: S, p: S) {
  if (!isTrueRoom(p.room)) return; // entrada/jardim: sem confronto
  // O confronto é com quem foi escolhido na entrada, nunca com o
  // primeiro da lista.
  const other = st.players.find((o: S) => o.id === st.encounterWith && o.room === p.room && !o.jailed && o.id !== suspendedId(st));
  if (!other) return;
  const mine = d6(), theirs = d6();
  setDice(st, "Confronto na mansão", [{ name: p.name, value: mine }, { name: other.name, value: theirs }],
    mine === theirs
      ? "Empate nos dados. Só os dois sabem o que viram um do outro."
      : `${mine > theirs ? p.name : other.name} tirou o maior dado. Só os dois sabem o que aconteceu com a prova.`,
    { kind: "confronto", winnerName: mine === theirs ? null : mine > theirs ? p.name : other.name, room: roomName(st, p.room), actors: [actorOf(p), actorOf(other)] });
  // Com quem cada prova está é segredo (Yuri): só aparece no
  // confronto, para os dois que estão no mesmo cômodo — aviso
  // secreto para cada um, nunca anúncio para a mesa toda.
  if (mine === theirs) {
    log(st, `Encontro em ${roomName(st, p.room)}: ${p.name} (${mine}) e ${other.name} (${theirs}) empataram nos dados.`);
    if (other.proofs.length) { p.knownProofs = p.knownProofs ?? {}; p.knownProofs[other.id] = other.proofs[0]; }
    if (p.proofs.length) { other.knownProofs = other.knownProofs ?? {}; other.knownProofs[p.id] = p.proofs[0]; }
    notice(p, other.proofs.length
      ? `No confronto em ${roomName(st, p.room)}, você viu: ${other.name} carrega uma prova.`
      : `No confronto em ${roomName(st, p.room)}, você viu: ${other.name} não carrega prova.`);
    notice(other, p.proofs.length
      ? `No confronto em ${roomName(st, p.room)}, você viu: ${p.name} carrega uma prova.`
      : `No confronto em ${roomName(st, p.room)}, você viu: ${p.name} não carrega prova.`);
    addStoryScene(st, {
      title: `Confronto em ${roomName(st, p.room)}: empate nos dados`,
      text: `${p.name} e ${other.name} ficaram frente a frente em ${roomName(st, p.room)}, holograma contra holograma, e os dados empataram ${mine} a ${theirs}. Só os dois sabem o que viram um do outro.`,
      outcome: "Empate: os dois viram se o outro carrega prova. A mesa não sabe de nada.",
      room: roomName(st, p.room), mode: "confronto", confronto: true,
      actor: storyPerson(p, personalityLine(st, p, "confronto")),
      target: storyPerson(other, personalityLine(st, other, "confronto")),
      prompt: "Empate no confronto: quem da mesa acredita em quem agora?",
    });
    return;
  }
  const winner = mine > theirs ? p : other;
  const loser = mine > theirs ? other : p;
  log(st, `Encontro em ${roomName(st, p.room)}: ${p.name} tirou ${mine}, ${other.name} tirou ${theirs}. ${winner.name} tirou o maior dado.`);
  if (loser.proofs.length) {
    const proofId = loser.proofs.shift();
    winner.proofs.push(proofId);
    const pr = st.proofs.find((x: S) => x.id === proofId);
    if (pr) {
      carryProof(pr, winner, "jogador", loser);
      if (winner.id === st.detectiveId) { pr.status = "detective"; pr.room = null; winner.proofs = winner.proofs.filter((id: string) => id !== proofId); }
    }
    const proofName = pr ? (PROOF_DEFS[pr.def]?.name ?? "uma prova") : "uma prova";
    loser.knownProofs = loser.knownProofs ?? {}; loser.knownProofs[winner.id] = proofId;
    notice(winner, `No confronto em ${roomName(st, p.room)}, ${loser.name} carregava ${proofName} — agora está com você.`);
    notice(loser, `No confronto em ${roomName(st, p.room)}, ${winner.name} viu ${proofName} com você e ficou com ela.`);
  } else {
    notice(winner, `No confronto em ${roomName(st, p.room)}, você viu: ${loser.name} não carrega prova.`);
    notice(loser, `No confronto em ${roomName(st, p.room)}, ${winner.name} viu que você não carrega prova.`);
  }
  addStoryScene(st, {
    title: `Confronto em ${roomName(st, p.room)}: ${winner.name} tirou o maior dado`,
    text: `${p.name} entrou e pegou ${other.name} em ${roomName(st, p.room)}. Os dados caíram ${mine} contra ${theirs}, e ${winner.name} saiu por cima no olhar — só os dois sabem o que aconteceu com a prova.`,
    outcome: `${winner.name} tirou o maior dado. O segredo da prova ficou entre os dois.`,
    room: roomName(st, p.room), mode: "confronto", confronto: true,
    actor: storyPerson(winner, personalityLine(st, winner, "confronto")),
    target: storyPerson(loser, personalityLine(st, loser, "alvo")),
    prompt: `${loser.name}, como seu personagem reage depois deste confronto?`,
  });
}
export function addRobot(st: S) {
  const name = BOT_NAMES.find((n) => !st.players.some((x: S) => x.name === n)) ?? `Convidado ${st.players.length}`;
  const bot = makePlayer(name, true);
  bot.color = COLORS[st.players.length % COLORS.length] as string;
  st.players.push(bot);
  log(st, `${name} (robô) entrou na sala.`);
}
export function doAct(st: S, p: S, type: string, a: S): string | null {
  if (type !== "leave") markPresence(st, p, true);
  if (type === "presence") { refreshTurnClock(st); return null; }
  if (type === "tick") { enforceTurnTimeout(st); refreshTurnClock(st); return null; }
  if (type === "leave") {
    const wasOnline = p.online !== false;
    markPresence(st, p, false);
    if (st.interveneHold?.byId === p.id) {
      st.interveneHold = null;
      log(st, `▶️ ${p.name} saiu enquanto escolhia a intervenção — o jogo continua da cena onde parou.`, "event");
    }
    if (st.intervention?.waitingIds?.includes(p.id)) {
      st.intervention.waitingIds = st.intervention.waitingIds.filter((id: string) => id !== p.id);
      closeInterventionIfDone(st);
    }
    if (wasOnline) log(st, `🚪 ${p.name} saiu da mesa. O personagem, as cartas e a credibilidade ficam guardados para voltar.`, "event");
    refreshTurnClock(st);
    return null;
  }
  if (!st._timeoutApplying) enforceTurnTimeout(st);
  const actor = currentActor(st);
  // Apertou INTERVIR, o jogo PARA (Yuri, 30/12): a etapa atual
  // congela onde está, ele escolhe entre as 3 cartas grandes sem
  // pressa, e a carta dele entra como a PRÓXIMA etapa da fila —
  // a antiga etapa 2 vira 3, a 3 vira 4, nenhuma se perde. Nada
  // anda (nem robô, nem outro jogador) até ele colocar a carta
  // ou voltar sem intervir; aí a cena atual continua de onde parou.
  if (st.interveneHold && !(p.id === st.interveneHold.byId && (type === "playCard" || type === "cancelIntervene")))
    return `⏸️ Jogo parado: ${st.interveneHold.byName} apertou INTERVIR e está escolhendo a carta. A cena continua quando a carta entrar.`;
  // INTERVIR fura a fila (reteste 31/12: clicar não congelava
  // porque rebate/pausa antiga barravam o holdIntervene e o jogo
  // seguia): apertou, para — rebate e pausa esperam congelados
  // e continuam depois que a carta entrar ou ele voltar.
  if (st.rebate && !["playCard", "passRebate", "holdIntervene", "cancelIntervene"].includes(type))
    return `Esperando ${st.players.find((x: S) => x.id === st.rebate.toId)?.name ?? "o outro jogador"} rebater ou passar primeiro.`;
  if (st.intervention && !["playCard", "passIntervention", "passRebate", "holdIntervene", "cancelIntervene"].includes(type))
    return "Pausa de intervenção: o jogo pergunta se alguém vai usar alguma carta antes de continuar.";
  const needActor = (msg: string) => (actor && actor.id === p.id ? null : msg);
  switch (type) {
    case "addBot": case "fillAndStart": case "removeBot": case "setDetective": case "start": case "rematch": case "setHouses": {
      if (p.id !== st.hostId) return "Só quem criou a sala pode fazer isso.";
      if (type === "addBot") {
        if (st.phase !== "lobby") return "A partida já começou.";
        if (st.players.length >= 8) return "Sala cheia: máximo de 8 jogadores.";
        addRobot(st);
      }
      if (type === "fillAndStart") {
        if (st.phase !== "lobby") return "A partida já começou.";
        while (st.players.length < 4) addRobot(st);
        startMatch(st);
      }
      if (type === "removeBot") {
        if (st.phase !== "lobby") return "A partida já começou.";
        const idx = st.players.findIndex((x: S) => x.id === a.targetId && x.bot);
        if (idx >= 0) st.players.splice(idx, 1);
      }
      if (type === "setHouses") {
        // Editor de casas: quem criou a mesa aplica o campo
        // editado enquanto está na sala de espera; valendo para
        // todos os jogadores e para a TV.
        if (st.phase !== "lobby") return "Casas e cômodos novos valem na próxima mesa — nesta, a partida já começou.";
        if (a.rooms !== undefined) st.roomDefs = normalizeRoomDefs(a.rooms);
        st.houses = normalizeHouses(a.houses, roomDefsFor(st));
        log(st, st.houses || st.roomDefs
          ? "O campo foi editado no Modo Desenvolvedor Visual: casas e cômodos novos já valem nesta mesa, para todos e para a TV."
          : "O campo voltou ao desenho padrão da arte.");
      }
      if (type === "setDetective") {
        if (st.phase !== "lobby") return "A partida já começou.";
        if (playerById(st, a.targetId)) st.detectiveChoice = a.targetId;
      }
      if (type === "start" || type === "rematch") {
        if (st.players.length < 4) return "Precisa de pelo menos 4 jogadores (adicione jogadores de teste para ver sozinho).";
        if (type === "rematch" && st.phase !== "fim") return "A partida ainda não acabou.";
        startMatch(st);
      }
      return null;
    }
    case "direction": {
      if (st.phase !== "direcao") return "O sentido já foi escolhido.";
      const err = needActor("Quem tirou o maior dado escolhe o sentido.");
      if (err) return err;
      st.direction = a.direction === -1 ? -1 : 1;
      log(st, `${p.name} escolheu o sentido ${st.direction === 1 ? "horário" : "anti-horário"}.`);
      beginRound(st);
      return null;
    }
    case "credChoice": {
      st.credChoiceGiveAll = a.giveAll !== false;
      return null;
    }
    case "drawEvent": {
      if (st.phase === "evento") {
        if (p.id !== st.drawerId) return "Quem começa a rodada puxa o Evento.";
        if (st.eventDrawn) return "O Evento já foi puxado.";
        const prevDiceSeq = st.lastDice?.seq ?? 0;
        const def = pullEvent(st, p);
        const eventOutcomes = resolveEvent(st, def, p);
        const eventStory = addEventStoryScene(st, p, def, eventOutcomes);
        if (st.lastEvent) st.lastEvent.story = eventStory;
        // Stamp which dice (if any) this Event rolled, so the client
        // shows only those inside the Event card — never a later
        // investigation/movement roll stacked over it.
        if (st.lastDice && st.lastDice.seq !== prevDiceSeq) st.lastEvent.diceSeq = st.lastDice.seq;
        st.eventDrawn = true;
        return null;
      }
      if (st.phase === "votacaoEvento" && !st.voteEvent) {
        if (p.id !== st.detectiveId) return "Na votação, o Detetive puxa o Evento.";
        const def = pullEvent(st, p, true);
        const { max, min } = credExtremes(st);
        if (!max || !min || max.id === min.id) {
          st.voteEvent = { def, step: "decisao", deciderId: st.detectiveId, maxName: max?.name, minName: min?.name };
          log(st, "Maior e menor credibilidade são a mesma pessoa: o Detetive decide se o Evento vale.");
        } else {
          const maxRoll = d6(), minRoll = d6();
          setDice(st, "Evento da votação", [{ name: `${max.name} (maior)`, value: maxRoll }, { name: `${min.name} (menor)`, value: minRoll }],
            maxRoll === minRoll ? "Empate: o Detetive decide se o Evento vale." : `${maxRoll > minRoll ? max.name : min.name} tirou o maior dado e decide se o Evento vale.`,
            { kind: "votacao", winnerName: maxRoll === minRoll ? null : maxRoll > minRoll ? max.name : min.name });
          st.lastEvent.diceSeq = st.lastDice.seq;
          const decider = maxRoll === minRoll ? detective(st) : maxRoll > minRoll ? max : min;
          st.voteEvent = { def, step: "decisao", deciderId: decider?.id, maxName: max.name, minName: min.name, maxRoll, minRoll };
          log(st, `${max.name} (maior credibilidade) tirou ${maxRoll} e ${min.name} (menor) tirou ${minRoll}. ${decider?.name} decide se o Evento da votação vale.`);
        }
        const voteEventStory = addEventStoryScene(st, p, def,
          [`${st.voteEvent.deciderId === st.detectiveId ? detective(st)?.name : st.players.find((x: S) => x.id === st.voteEvent.deciderId)?.name} decide se este Evento vale antes da votação.`],
          { forVoting: true });
        if (st.lastEvent) st.lastEvent.story = voteEventStory;
        return null;
      }
      return "Não é hora de puxar Evento.";
    }
    case "ackEvent": {
      if (st.phase !== "evento" || !st.eventDrawn) return "Nenhum Evento para confirmar.";
      const err = needActor("Aguardando quem puxou o Evento confirmar.");
      if (err) return err;
      beginTurns(st);
      return null;
    }
    case "voteEventDecision": {
      if (st.phase !== "votacaoEvento" || st.voteEvent?.step !== "decisao") return "Nenhuma decisão pendente.";
      if (p.id !== st.voteEvent.deciderId) return "Outra pessoa decide se o Evento vale.";
      const def = st.voteEvent.def;
      if (a.apply) {
        log(st, `${p.name} decidiu que o Evento VALE.`, "event");
        const outcomes = resolveEvent(st, def, detective(st));
        addEventStoryScene(st, p, def, [`${p.name} decidiu que o Evento VALE.`, ...outcomes], { forVoting: true });
      } else {
        log(st, `${p.name} decidiu que o Evento NÃO vale.`);
        addEventStoryScene(st, p, def, [`${p.name} decidiu que o Evento NÃO vale — a carta morreu na mesa.`], { forVoting: true });
      }
      st.voteEvent = null;
      if (!allSameRoom(st) && !st.extraRoundUsed) { beginVoting(st, false); return null; }
      st.phase = "votacao";
      st.votes = {};
      log(st, "Votação final: cada um vota falando o porquê. A mesa vota livre, mas o Detetive é obrigado a prender a pessoa de menor credibilidade.", "event");
      maybeFinishVoting(st);
      return null;
    }
    case "rollMove": {
      const err = needActor("Não é a sua vez.");
      if (err) return err;
      if (st.turnStep !== "mover") return "Você já rolou o dado de movimento.";
      st.moveRoll = d6();
      st.turnStep = "destino";
      setDice(st, "Dados da mesa", [{ name: p.name, value: st.moveRoll }], `${p.name} tirou ${st.moveRoll} e anda exatamente ${st.moveRoll} casa(s) pelo mapa.`, { kind: "movimento", winnerName: p.name });
      log(st, `${p.name} rolou ${st.moveRoll} para se mover.`);
      return null;
    }
    case "move": {
      const err = needActor("Não é a sua vez.");
      if (err) return err;
      if (st.turnStep !== "destino") return "Role o dado primeiro.";
      const boardTiles = tilesFor(st);
      const destTile = typeof a.tile === "number" ? a.tile
        : typeof a.room === "number" ? (tilesInRoom(st, a.room)[0]?.id ?? p.tile) : p.tile;
      const dest = boardTiles[destTile]?.room ?? p.room;
      if (p.lockedRound === st.round && destTile !== p.tile) return `Você está ${adjFor(p, "preso", "presa")} neste cômodo nesta rodada (Porta Trancada).`;
      const reach = reachableTiles(st, p.tile, st.moveRoll ?? 0);
      const lockedStay = p.lockedRound === st.round && destTile === p.tile;
      if (!lockedStay && reach.length && !reach.includes(destTile))
        return `Casas = dado: você tirou ${st.moveRoll ?? 0} e anda exatamente ${st.moveRoll ?? 0} casa(s). Escolha uma casa acesa a essa distância.`;
      if (dest === st.crimeRoom && p.visitedCrime && dest !== p.room) return "Ninguém acessa o local do assassinato mais de uma vez.";
      const from = p.room;
      p.tile = destTile;
      p.room = dest;
      log(st, from === dest
        ? `${p.name}, ${p.personality ?? "o convidado"}, andou ${st.moveRoll ?? 0} casa(s) pelas casas marrons e ficou em ${roomName(st, dest)}.`
        : `${p.name}, ${p.personality ?? "o convidado"}, andou ${st.moveRoll ?? 0} casa(s) pelas casas marrons de ${roomName(st, from)} até ${roomName(st, dest)}.`);
      if (dest === st.crimeRoom && !p.visitedCrime) {
        p.visitedCrime = true;
        applyCred(st, p, -3, "entrou na cena do crime");
      }
      const proofHere = st.proofs.some((pr: S) => pr.status === "hidden" && pr.room === dest);
      // Encontro só na entrada: andar dentro do mesmo cômodo (ou
      // ficar nele na rodada seguinte) não confronta de novo. A
      // entrada fica guardada durante a investigação da prova.
      st.pendingEntry = from !== dest;
      if (proofHere) st.turnStep = "investigar";
      else { const entered = st.pendingEntry; st.pendingEntry = false; maybeEncounter(st, p, entered); }
      return null;
    }
    case "investigate": {
      const err = needActor("Não é a sua vez.");
      if (err) return err;
      if (st.turnStep !== "investigar") return "Não há prova para investigar aqui agora.";
      const enteredRoom = !!st.pendingEntry;
      st.pendingEntry = false;
      const pr = st.proofs.find((x: S) => x.status === "hidden" && x.room === p.room);
      if (!pr) { maybeEncounter(st, p, enteredRoom); return null; }
      if (a.skip) {
        log(st, `${p.name} viu algo suspeito em ${roomName(st, p.room)}, mas preferiu não investigar.`);
        maybeEncounter(st, p, enteredRoom); return null;
      }
      if (st.darkRoomNext) {
        st.darkRoomNext = false;
        log(st, `Sala escura: ${p.name} não conseguiu pegar a prova nesta rodada.`, "bad");
        maybeEncounter(st, p, enteredRoom); return null;
      }
      {
        const roll = d6();
        const def = PROOF_DEFS[pr.def];
        const ok = def?.test(roll) ?? false;
        setDice(st, "Pista na mansão", [{ name: p.name, value: roll }],
          ok ? `${p.name} desbloqueou a pista!` : `Precisava ${def?.req}. A pista continua escondida desta vez.`,
          { kind: "pista", winnerName: ok ? p.name : null,
            proof: ok ? { id: pr.id, forId: p.id, def: pr.def, name: def?.name, req: def?.req, room: roomName(st, p.room), roomIndex: p.room, unlocked: true }
                      : { forId: p.id, def: null, name: null, req: def?.req, room: roomName(st, p.room), roomIndex: p.room, unlocked: false } });
        if (!ok) {
          log(st, `${p.name} investigou em ${roomName(st, p.room)}, tirou ${roll} (precisava ${def?.req}) e não conseguiu a prova.`, "bad");
          addStoryScene(st, {
            title: `${p.name} quase desbloqueou a pista em ${roomName(st, p.room)}`,
            text: `${p.name}, ${p.personality ?? "o convidado"}, ajoelhou diante do esconderijo em ${roomName(st, p.room)}, rolou ${roll} e viu a pista escapar por pouco. A mansão guardou o segredo mais uma vez.`,
            outcome: `Precisava ${def?.req}. A pista continua escondida desta vez.`,
            room: roomName(st, p.room), mode: "pista",
            actor: storyPerson(p, personalityLine(st, p, "alvo")),
            prompt: "A pista escapou: seu personagem insiste, desconfia ou blefa?",
          });
          maybeEncounter(st, p, enteredRoom); return null;
        }
      }
      pr.found = true;
      pr.behindDoor = null;
      if (p.id === st.detectiveId) {
        pr.status = "detective"; pr.holder = p.id; pr.room = null;
        pr.originType = pr.fake || pr.def === "pista_falsa" ? "forjada" : "comodo";
        pr.acquiredFromId = null; pr.acquiredFromName = null;
        log(st, `${p.name}, o Detetive, encontrou a prova ${PROOF_DEFS[pr.def]?.name} em ${roomName(st, p.room)}.`, "good");
      } else {
        carryProof(pr, p, pr.fake || pr.def === "pista_falsa" ? "forjada" : "comodo");
        p.proofs.push(pr.id);
        log(st, `${p.name} encontrou uma prova em ${roomName(st, p.room)} e está carregando escondida. Cruzar com alguém agora é perigoso!`, "good");
        notice(p, pr.def === "pista_falsa" ? "Você achou uma carta escrita “Pista Falsa”. Entregue ao Detetive para ele examinar, ou esconda." : `Você achou a prova: ${PROOF_DEFS[pr.def]?.name}. Entregue ao Detetive na interrogação por +1, ou esconda.`);
      }
      addStoryScene(st, {
        title: `${p.name} desbloqueou uma pista em ${roomName(st, p.room)}`,
        text: p.id === st.detectiveId
          ? `${p.name}, o Detetive, encontrou ${PROOF_DEFS[pr.def]?.name} em ${roomName(st, p.room)} e colocou a prova na mesa da investigação.`
          : `${p.name}, ${p.personality ?? "o convidado"}, desbloqueou uma pista em ${roomName(st, p.room)} e agora carrega algo escondido. Cruzar com alguém virou perigo — só quem achou sabe o que é.`,
        outcome: p.id === st.detectiveId ? "Prova entregue à investigação." : "Prova carregada em segredo.",
        room: roomName(st, p.room), mode: "pista",
        actor: storyPerson(p, personalityLine(st, p, "pista")),
        target: detective(st) && detective(st).id !== p.id ? storyPerson(detective(st), personalityLine(st, detective(st), "pista")) : null,
        prompt: "Alguém achou uma pista: quem da mesa muda de comportamento agora?",
      });
      maybeEncounter(st, p, enteredRoom);
      return null;
    }
    case "chooseEncounter": {
      const err = needActor("Não é a sua vez.");
      if (err) return err;
      if (st.turnStep !== "escolherEncontro") return "Nenhum encontro esperando escolha.";
      const target = st.players.find((o: S) => o.id === a.targetId
        && (st.encounterChoices ?? []).includes(o.id) && o.room === p.room && !o.jailed);
      if (!target) return "Escolha um dos jogadores que já estavam no cômodo.";
      log(st, `${p.name} escolheu confrontar ${target.name} em ${roomName(st, p.room)} — só um encontro nesta entrada.`);
      startEncounter(st, p, target, roomOccupants(st, p));
      return null;
    }
    case "holdIntervene": {
      if (st.interveneHold) return `⏸️ ${st.interveneHold.byName} já parou o jogo para intervir.`;
      const investigatingHold = st.phase === "interrogacao"
        || (st.phase === "turnos" && st.turnStep === "investigar");
      if (investigatingHold) return "Na hora da investigação ninguém intervém com carta de Ação.";
      if (!["turnos", "evento", "discussao", "descarte", "votacaoEvento"].includes(st.phase))
        return "A partida ainda não está em jogo para intervir com carta de Ação.";
      if (st.rebate?.toId === p.id) return "Você é quem responde ao confronto: rebate ou passa no painel do rebate.";
      const jaInterveio = intervenedThisScene(st);
      if (jaInterveio) return `Nesta cena já interveio ${jaInterveio.byName} — só um intervém por cena. Na próxima cena libera.`;
      if (p.jailed || p.id === suspendedId(st)) return "Quem está em prisão ou suspenso não intervém nesta rodada.";
      if (p.usedAction) return "Você já usou sua carta de Ação nesta rodada — é 1 por pessoa por rodada.";
      if (p.noActionRound === st.round) return "Apagão: você perdeu a carta de Ação nesta rodada.";
      if (!p.hand.some((c: S) => !canUseCard(st, p, c.def)))
        return "Nenhuma carta da sua mão dá para jogar agora.";
      st.seq = (st.seq ?? 0) + 1;
      st.interveneHold = { seq: st.seq, byId: p.id, byName: p.name,
        phase: st.phase, turnStep: st.turnStep ?? null, actorId: actor?.id ?? null };
      log(st, `⏸️ ${p.name} apertou INTERVIR — jogo PARADO. ${p.name} escolhe entre as 3 cartas, sem pressa: a carta colocada entra como a próxima etapa e as seguintes só empurram uma pra frente, nenhuma se perde.`, "event");
      return null;
    }
    case "cancelIntervene": {
      if (!st.interveneHold || st.interveneHold.byId !== p.id)
        return "Nenhuma intervenção sua parando o jogo agora.";
      st.interveneHold = null;
      log(st, `▶️ ${p.name} voltou sem intervir — o jogo continua da cena onde parou.`);
      return null;
    }
    case "passIntervention": {
      if (!st.intervention) return "Nenhuma pausa de intervenção agora.";
      if (!st.intervention.waitingIds.includes(p.id)) return "Você já respondeu a pausa.";
      st.intervention.waitingIds = st.intervention.waitingIds.filter((id: string) => id !== p.id);
      log(st, `${p.name} não vai intervir nesta pausa.`);
      closeInterventionIfDone(st);
      return null;
    }
    case "rollEncounter": {
      const err = needActor("Não é a sua vez.");
      if (err) return err;
      if (st.turnStep !== "encontro") return "Nenhum encontro esperando os dados.";
      encounter(st, p);
      st.turnStep = "acao";
      clearEncounter(st);
      return null;
    }
    case "playCard": {
      const idx = p.hand.findIndex((c: S) => c.uid === a.uid);
      if (idx < 0) return "Essa carta não está na sua mão.";
      const card = p.hand[idx];
      const meta = ACTION_CARDS[card.def] as CardDef;
      const mode = a.mode === "resposta" || a.mode === "rebate" ? a.mode : "acao";
      if (mode !== "acao" && meta.kind !== "acao-resposta") return "Esta carta é só de Ação, não pode ser usada como Resposta nem para rebater.";
      // Intervenção na treta (Yuri): apertou intervir enquanto o
      // outro lia a carta — a carta de quem interveio entra depois
      // que ele falou e ANTES de o alvo responder/rebater. Só o
      // alvo do rebate é que responde pelo rebate, não intervém.
      const pendingRebate = st.rebate ? { ...st.rebate } : null;
      const wasInterveneHold = st.interveneHold?.byId === p.id;
      const interveningBeforeReply = !!pendingRebate && mode === "acao" && p.id !== pendingRebate.toId;
      if (st.rebate && !(mode === "rebate" && st.rebate.toId === p.id) && !interveningBeforeReply)
        return `Esperando ${playerById(st, st.rebate.toId)?.name ?? "o outro jogador"} rebater ou passar primeiro.`;
      const roleErr = canUseCard(st, p, card.def);
      if (roleErr) return roleErr;
      if (meta.target === "outro" && !a.targetId) return "Escolha um jogador alvo.";
      if (meta.target === "dois" && (!a.targetId || !a.target2Id)) return "Escolha dois jogadores.";
      if (meta.target === "comodo" && (typeof a.room !== "number" || !playableRooms(st).includes(a.room)))
        return card.def === "passagem_secreta" ? "Escolha o cômodo onde você vai aparecer." : "Escolha o cômodo onde a Pista Falsa vai ficar.";
      if (mode === "rebate") {
        // Rebate do confronto (Yuri): carta jogada em quem está no
        // mesmo cômodo abre a janela — ele rebate com 1 carta de
        // Resposta (vale o efeito dela, gasta a Resposta da
        // rodada) ou passa. As duas aparecem lado a lado.
        if (!st.rebate || st.rebate.toId !== p.id) return "Nenhum rebate esperando você agora.";
        if (p.usedResponse) return "Você já usou sua carta de Resposta nesta rodada.";
        p.usedResponse = true;
      } else if (mode === "acao") {
        // Intervenção (Yuri): jogador pode intervir a qualquer
        // momento com a carta de Ação — na vez dos outros, no
        // Evento, na discussão — menos na hora da investigação
        // (interrogação e investigar a prova). Continua 1 carta
        // de Ação por pessoa por rodada: intervir gasta a dela.
        const investigating = st.phase === "interrogacao"
          || (st.phase === "turnos" && st.turnStep === "investigar");
        if (investigating) return "Na hora da investigação ninguém intervém com carta de Ação.";
        if (["lobby", "fim", "direcao"].includes(st.phase))
          return "A partida ainda não está em jogo para intervir com carta de Ação.";
        if (p.jailed || p.id === suspendedId(st)) return "Quem está em prisão ou suspenso não intervém nesta rodada.";
        const ownActionStep = st.phase === "turnos" && st.currentId === p.id && st.turnStep === "acao";
        if (!ownActionStep) {
          const jaInterveio = intervenedThisScene(st);
          if (jaInterveio) return `Nesta cena já interveio ${jaInterveio.byName} — só um intervém por cena. Na próxima cena libera.`;
        }
        if (p.usedAction) return "Você já usou sua carta de Ação nesta rodada — é 1 por pessoa por rodada.";
        if (p.noActionRound === st.round) return "Apagão: você perdeu a carta de Ação nesta rodada.";
        p.usedAction = true;
      } else {
        const inDiscussion = st.phase === "discussao" && st.discussionQueue[0] === p.id;
        const inVoting = st.phase === "votacao";
        if (!inDiscussion && !inVoting) return "Carta de Resposta entra na discussão, depois das vezes de todos.";
        if (p.usedResponse) return "Você já usou sua carta de Resposta nesta rodada.";
        p.usedResponse = true;
      }
      // Confronto: carta de Ação em jogador no MESMO cômodo de
      // verdade (entrada/jardim não contam) — a carta aparece
      // limpa na tela e ele pode rebater. Capturado antes do
      // efeito, que pode mover/prender gente.
      const targetP = a.targetId ? playerById(st, a.targetId) : null;
      const target2P = a.target2Id ? playerById(st, a.target2Id) : null;
      // Em quem foi usada (Yuri): só conta alvo de verdade — carta
      // sem alvo não ganha um nome errado de seleção antiga/robô.
      const alvoP = meta.target && meta.target !== "comodo" ? targetP : null;
      const alvo2P = meta.target === "dois" ? target2P : null;
      const chosenRoom = meta.target === "comodo" && typeof a.room === "number" ? a.room : null;
      const alvoTexto = alvoP
        ? ` em ${alvoP.name}${alvo2P ? ` e em ${alvo2P.name}` : ""}`
        : chosenRoom !== null ? ` para ${roomName(st, chosenRoom)}` : " (sem jogador alvo)";
      const intervening = mode === "acao"
        && !(st.phase === "turnos" && st.currentId === p.id && st.turnStep === "acao");
      const confronto = mode === "acao"
        && ["turnos", "evento", "discussao", "descarte"].includes(st.phase) && !!alvoP
        && alvoP.id !== p.id && alvoP.room === p.room && isTrueRoom(p.room)
        && !alvoP.jailed && alvoP.id !== suspendedId(st)
        && st.round > (alvoP.silencedUntil ?? -1);
      const roomBefore = p.room;
      const interventionPhrase = intervening ? ((st.round ?? 0) <= (p.silencedUntil ?? -1) ? "Prefiro ficar em silêncio." : interventionPhraseFor(card.def, st.seq ?? 0)) : null;
      if (intervening) {
        st.lastIntervention = { sceneKey: interventionSceneKey(st), byId: p.id, byName: p.name, def: card.def, phrase: interventionPhrase };
        log(st, `✋ ${p.name} interveio nesta cena com ${meta.name}: “${interventionPhrase}” Só um intervém por cena — a próxima intervenção espera a próxima cena.`, "event");
      }
      let rebateFirst: S = null;
      let rebateRoom = p.room;
      const played: S = { def: card.def, name: meta.name, text: meta.text, kind: meta.kind, byId: p.id, byName: p.name, byPersonality: p.personality ?? null, byColor: p.color, mode,
        targetId: alvoP?.id ?? null, targetName: alvoP?.name ?? null, targetPersonality: alvoP?.personality ?? null,
        target2Id: alvo2P?.id ?? null, target2Name: alvo2P?.name ?? null, target2Personality: alvo2P?.personality ?? null,
        targetRoom: chosenRoom, targetRoomName: chosenRoom !== null ? roomName(st, chosenRoom) : null,
        interventionPhrase };
      p.hand.splice(idx, 1);
      st.actionDiscard.push(card);
      if (mode === "rebate") {
        const first = st.rebate.card;
        rebateFirst = first;
        const room = st.rebate.room;
        rebateRoom = room;
        st.rebate = null;
        // Rebate sem alvo próprio é contra quem jogou a primeira.
        if (!played.targetName) { played.targetId = first.byId; played.targetName = first.byName; }
        // As duas lado a lado na tela (Yuri): a dele e a do rebate,
        // cada uma dizendo quem usou e em quem foi usada.
        setScene(st, "rebate", "REBATE!", `${p.name} REBATEU`,
          `${first.byName} jogou ${first.name}${first.targetName ? ` em ${first.targetName}` : ""}. ${p.name} rebateu com ${meta.name} em ${played.targetName}.`,
          { cards: [first, played], room: roomName(st, room), actors: [actorOf(playerById(st, first.byId)), actorOf(p)] });
        log(st, `⚔️ Rebate em ${roomName(st, room)}: ${p.name} rebateu ${first.name} de ${first.byName} com ${meta.name} — as duas cartas lado a lado na mesa.`, "event");
      } else {
        // Carta jogada mostrada limpa na tela, só ela (Yuri) — e
        // dizendo em quem foi usada, confronto ou não.
        setScene(st, "carta", intervening ? `${p.name} INTERVEIO` : `${p.name} JOGOU UMA CARTA`, meta.name.toUpperCase(),
          confronto
            ? `${p.name} ${intervening ? "interveio e jogou" : "jogou"} ${meta.name} em ${alvoP?.name}, no mesmo cômodo. ${alvoP?.name} pode rebater.`
            : `${p.name} ${intervening ? "interveio com a carta" : "jogou a carta"} ${meta.name}${alvoTexto}.`,
          { cards: [played], room: roomName(st, chosenRoom ?? p.room), confronto,
            interventionPhrase, interventionBy: intervening ? actorOf(p) : null,
            actors: alvoP && alvoP.id !== p.id ? [actorOf(p), actorOf(alvoP)] : undefined });
      }
      if (interveningBeforeReply && pendingRebate) {
        const firstBy = playerById(st, pendingRebate.fromId);
        const replyBy = playerById(st, pendingRebate.toId);
        log(st, `⚔️ ${p.name} interveio enquanto ${firstBy?.name ?? "o outro"} lia a carta ${pendingRebate.card?.name ?? ""}: a carta de ${p.name} (${meta.name}${alvoTexto}) entra agora, antes de ${replyBy?.name ?? "o outro"} responder. A história segue, carta usada em quem foi usada.`, "event");
      }
      const cardResult = playActionCard(st, p, card.def, alvoP?.id, alvo2P?.id, chosenRoom ?? undefined);
      if (cardResult.recorded) {
        const storyTarget = mode === "rebate" && !alvoP && rebateFirst ? playerById(st, rebateFirst.byId) : alvoP;
        const story = addCardStoryScene(st, {
          p, target: storyTarget, target2: alvo2P, def: card.def, meta, mode,
          room: roomName(st, mode === "rebate" ? rebateRoom : (chosenRoom ?? roomBefore)),
          outcomes: cardResult.outcomes, confronto, intervening, first: rebateFirst,
        });
        played.storySeq = story.seq;
        if (interventionPhrase && story.actor) story.actor.quote = interventionPhrase;
        played.quote = interventionPhrase ?? story.actor?.quote ?? null;
        played.reaction = story.target?.quote ?? null;
        played.outcome = story.outcome;
        if (st.lastScene) {
          st.lastScene.story = story;
          st.lastScene.text = `${story.title}. ${p.name}: “${story.actor?.quote ?? ""}”${story.target?.quote ? ` ${story.target.name} reagiu: “${story.target.quote}”` : ""} Resultado: ${story.outcome}`;
        }
      }
      if (confronto) {
        st.rebate = { seq: st.seq, fromId: p.id, toId: alvoP?.id ?? p.id, room: p.room, card: played };
        log(st, `⚔️ Confronto em ${roomName(st, p.room)}: ${alvoP?.name} pode rebater com uma carta de Resposta, ou passar.`, "event");
      }
      if (st.rebate) {
        const replyTarget = playerById(st, st.rebate.toId);
        if (replyTarget && (st.round <= (replyTarget.silencedUntil ?? -1) || replyTarget.jailed)) {
          const firstCard = st.rebate.card;
          st.rebate = null;
          log(st, `🤐 ${replyTarget.name} ${replyTarget.jailed ? `foi ${adjFor(replyTarget, "preso", "presa")}` : `foi ${adjFor(replyTarget, "silenciado", "silenciada")}`} antes de responder à carta ${firstCard?.name ?? ""}: a resposta foi cancelada na hora, não pode falar nem rebater. ${replyTarget.name}: “Prefiro ficar em silêncio.” O efeito vale para essa pessoa e a história segue.`, "bad");
          addStoryScene(st, {
            title: `${replyTarget.name} não pôde responder`,
            text: `A intervenção entrou antes da resposta e ${replyTarget.name}, ${replyTarget.personality ?? "o convidado"}, ficou ${replyTarget.jailed ? adjFor(replyTarget, "preso", "presa") : "em Silêncio Forçado"} diante da mesa. A carta ${firstCard?.name ?? ""} de ${firstCard?.byName ?? ""} ficou valendo sem rebate.`,
            outcome: `${replyTarget.name} não fala nem rebate nesta rodada.`,
            room: roomName(st, replyTarget.room), mode: "sem-rebate", confronto: true,
            actor: storyPerson(p, personalityLine(st, p, "carta")),
            target: storyPerson(replyTarget, "Prefiro ficar em silêncio."),
            silencePhrase: true,
            prompt: `A mesa viu ${replyTarget.name} em silêncio forçado: quem aproveita esse silêncio?`,
          });
        }
      }
      refreshEncounterAfterCard(st);
      if (st.intervention && mode === "acao")
        st.intervention.waitingIds = st.intervention.waitingIds.filter((id: string) => id !== p.id);
      closeInterventionIfDone(st);
      if (mode === "resposta" && st.phase === "discussao") {
        st.discussionQueue.shift();
        if (!st.discussionQueue.length) beginInterrogation(st);
      }
      if (wasInterveneHold) {
        // Colocou a carta: destrava e a cena atual continua, com a
        // carta dele inserida na fila logo depois da etapa atual.
        st.interveneHold = null;
        log(st, `▶️ ${p.name} colocou a carta ${meta.name}${alvoTexto} — ela entrou na fila como a próxima etapa e a cena continua de onde parou.`, "event");
      }
      return null;
    }
    case "passRebate": {
      if (!st.rebate || st.rebate.toId !== p.id) return "Nenhum rebate esperando você agora.";
      const first = st.rebate.card;
      const room = st.rebate.room;
      st.rebate = null;
      log(st, `${p.name} não rebateu ${first.name} de ${first.byName} em ${roomName(st, room)}.`);
      setScene(st, "carta", "SEM REBATE", `${p.name} NÃO REBATEU`,
        `${p.name} não rebateu. Fica a carta ${first.name} de ${first.byName}.`,
        { cards: [first], room: roomName(st, room), actors: [actorOf(playerById(st, first.byId)), actorOf(p)] });
      const firstActor = playerById(st, first.byId);
      const passStory = addStoryScene(st, {
        title: `${p.name} não rebateu ${first.name}`,
        text: `Em ${roomName(st, room)}, ${p.name} olhou para a carta ${first.name} de ${first.byName}, respirou fundo… e não rebateu. O silêncio também virou parte da história.`,
        outcome: `Fica a carta ${first.name} de ${first.byName}${first.targetName ? ` em ${first.targetName}` : ""}.`,
        card: { def: first.def, name: first.name, kind: first.kind, mode: "sem-rebate" },
        room: roomName(st, room), mode: "sem-rebate", confronto: true,
        actor: storyPerson(p, personalityLine(st, p, "alvo")),
        target: firstActor ? storyPerson(firstActor, personalityLine(st, firstActor, "carta")) : null,
        prompt: `${p.name}, por que seu personagem não rebateu? Explique na mesa.`,
      });
      if (st.lastScene) st.lastScene.story = passStory;
      closeInterventionIfDone(st);
      return null;
    }
    case "endTurn": {
      if (st.phase !== "turnos") return "Não é hora de encerrar a vez.";
      if (st.rebate) return `Esperando ${playerById(st, st.rebate.toId)?.name ?? "o outro jogador"} rebater ou passar primeiro.`;
      const err = needActor("Não é a sua vez.");
      if (err) return err;
      if (st.turnStep === "mover" || st.turnStep === "destino") return "Role o dado e se mova primeiro (pode ficar no mesmo cômodo).";
      if (st.turnStep === "investigar") return "Decida se investiga a prova primeiro.";
      if (st.turnStep === "escolherEncontro") return "Escolha um para confrontar primeiro.";
      if (st.turnStep === "encontro") return "Clique para rolar os dados do encontro primeiro.";
      log(st, `${p.name} encerrou a vez.`);
      advanceTurn(st);
      return null;
    }
    case "passDiscussion": {
      if (st.phase !== "discussao" || st.discussionQueue[0] !== p.id) return "Não é a sua vez na discussão.";
      log(st, `${p.name} passou na discussão.`);
      st.discussionQueue.shift();
      if (!st.discussionQueue.length) beginInterrogation(st);
      return null;
    }
    case "interrogate": {
      if (st.phase !== "interrogacao" || st.interrogation) return "Não é hora de interrogar.";
      if (p.id !== st.detectiveId) return "Só o Detetive interroga.";
      ensureInterrogationState(st);
      const target = playerById(st, a.targetId);
      if (!target || target.id === p.id) return "Escolha quem interrogar.";
      if (!st.interrogationQueue.includes(target.id))
        return st.interrogatedIds.includes(target.id)
          ? `${target.name} já foi ${adjFor(target, "interrogado", "interrogada")} nesta rodada.`
          : `${target.name} não pode ser ${adjFor(target, "interrogado", "interrogada")} agora.`;
      st.interrogationQueue = st.interrogationQueue.filter((id: string) => id !== target.id);
      st.interrogatedIds.push(target.id);
      target.interrogateNext = false;
      const falseDet = st.detectiveId !== st.originalDetectiveId;
      log(st, `🪑 ${target.name} (${target.personality})${target.jailed ? ` ⛓️ ${adjFor(target, "preso", "presa")}, mas senta para a investigação` : ""} sentou para o interrogatório em ${roomName(st, target.room)}. É a pessoa ${st.interrogatedIds.length} de ${st.interrogatedIds.length + st.interrogationQueue.length} da fila desta rodada.`, "event");
      // One fresh card from the top of the shuffled Detective deck
      // for THIS player — flipped in front of the table and applied
      // to him. The Detective never chooses which card comes.
      const drawn: S[] = [];
      let reshuffled = false;
      const first = drawDetectiveCard(st);
      reshuffled = first.reshuffled;
      if (first.card) drawn.push(first.card);
      if (st.detectiveBonusCard) {
        st.detectiveBonusCard = false;
        const bonus = drawDetectiveCard(st);
        reshuffled = reshuffled || bonus.reshuffled;
        if (bonus.card) drawn.push({ ...bonus.card, bonus: true });
      }
      const cards = drawn.map((card: S) => ({
        uid: card.uid, def: card.def, bonus: !!card.bonus,
        name: DETECTIVE_CARDS[card.def]?.name, text: DETECTIVE_CARDS[card.def]?.text,
      }));
      // Ordem do Yuri: o Detetive puxa a carta e ANUNCIA a carta
      // que puxou; jogamos os dados contra ele (confirmam se a
      // conversa vai ser negativa ou positiva); ele conta a
      // história por trás da carta; seguimos com o resultado dos
      // dados. Depois some e vai para o próximo.
      for (const card of drawn) {
        log(st, `🎴 O Detetive puxou do topo do baralho embaralhado e anunciou a carta para ${target.name}${card.bonus ? " (carta extra da Investigação Avançada)" : ""}: ${DETECTIVE_CARDS[card.def]?.name} — ${DETECTIVE_CARDS[card.def]?.text} Agora os dados contra o Detetive confirmam se a conversa vai ser negativa ou positiva para ${target.name}.`, "event");
      }
      const falseTestimony = !!st.falseTestimonyNext;
      if (falseTestimony) st.falseTestimonyNext = false;
      const question = detectiveQuestion(st, target);
      // A cada rodada o Detetive fica mais agressivo (Yuri): calmo,
      // firme, e na reta final bate na mesa e aponta o dedo.
      // Investigação esquenta a cada rodada (Yuri): 1 calmo
      // apontando, 2 firme com a mão na mesa, 3 de pé batendo
      // na mesa, 4+ clima pesado encarando.
      const aggression = Math.min(4, Math.max(st.round, st.round >= st.totalRounds && st.totalRounds >= 3 ? 4 : st.round));
      const cardNamesAnnounce = cards.map((c: S) => c.name).filter(Boolean).join(" + ");
      const openingPhrase = !st.interrogationOpeningSaid;
      if (openingPhrase) st.interrogationOpeningSaid = true;
      const phrases = [
        // “Senta. Olha nos meus olhos.” só na abertura da
        // investigação, uma vez — não para cada interrogado.
        ...(openingPhrase ? ["Senta. Olha nos meus olhos."]
          : aggression >= 4 ? ["O clima pesou. Responda."]
          : aggression === 3 ? ["De pé diante de você: agora é sério."]
          : aggression === 2 ? ["Mão na mesa. Sem rodeio."]
          : ["Vamos conversar."]),
        `Puxei esta carta para você: ${cardNamesAnnounce || "carta do Detetive"}.`,
        ...cards.map((c: S) => `${c.name}: ${c.text}`),
        "Agora jogamos os dados, você contra mim. Se eu tirar maior, a conversa é NEGATIVA para você e a carta vale. Se você empatar ou tirar maior, a conversa é POSITIVA e você escapa — empate ganha.",
      ];
      const targetQuote = personalityLine(st, target, "interrogacao");
      log(st, `🕵️ ${p.name}${falseDet ? ` (${p.personality}), o falso Detetive` : ", o Detetive"}, olha para ${target.name} e anuncia a carta ${cardNamesAnnounce}: os dados vêm antes da história por trás dela.`, "event");
      // O anúncio entra na história: a resposta do interrogado,
      // depois da história da carta, fica ligada a esta cena.
      const talkScene = addStoryScene(st, {
        title: `O Detetive anunciou a carta para ${target.name}: ${cardNamesAnnounce || "carta verde"}`,
        text: `${p.name}${falseDet ? `, ${p.personality}, como falso Detetive,` : ", o Detetive,"} puxou a carta verde ${cardNamesAnnounce || "do baralho"} e anunciou diante de ${target.name}, ${target.personality ?? adjFor(target, "o interrogado", "a interrogada")}. Antes da história por trás da carta, os dados contra o Detetive confirmam se a conversa vai ser negativa ou positiva para ${target.name}.`,
        outcome: "Carta anunciada, dados primeiro: negativa só se o Detetive tirar maior; empate ou dado maior do interrogado escapa da carta.",
        card: cards[0] ? { def: cards[0].def, name: cards[0].name, kind: "detetive", mode: "interrogacao" } : null,
        room: roomName(st, target.room), mode: "interrogacao",
        actor: storyPerson(p, personalityLine(st, p, "interrogacao")),
        target: storyPerson(target, targetQuote),
        prompt: `${target.name}, responda como ${target.personality ?? "seu personagem"}: o que você diz ao Detetive?`,
      });
      st.seq = (st.seq ?? 0) + 1;
      st.interrogation = {
        step: "dado", seq: st.seq, targetId: target.id, detectiveId: p.id,
        falseDetective: falseDet, question, phrases, aggression, cards, reshuffled, targetQuote,
        openingPhrase, cardNames: cards.map((c: S) => c.name).filter(Boolean),
        // Cartas esperando o dado contra o Detetive (só valem se
        // o interrogado for atingido) + Falso Testemunho pendente.
        pendingCards: drawn.map((card: S) => ({ uid: card.uid, def: card.def, bonus: !!card.bonus })),
        falseTestimony, answer: null, answerChoice: null, dice: null, talkSceneSeq: talkScene.seq,
        deckLeft: st.detectiveDeck.length,
        done: st.interrogatedIds.length,
        total: st.interrogatedIds.length + st.interrogationQueue.length,
      };
      return null;
    }
    case "interrogationAnswer": {
      if (st.phase !== "interrogacao" || st.interrogation?.step !== "resposta") return "Nenhuma interrogação esperando resposta.";
      if (p.id !== st.interrogation.targetId) return "Quem está diante do Detetive é quem responde.";
      ensureInterrogationState(st);
      const det = detective(st);
      // Silenciado não reage falando (pancada): a única resposta
      // dele é a frase do silêncio — texto enviado é descartado
      // aqui e nunca aparece na conversa, na história nem no
      // "última pessoa interrogada".
      const silencedNow = st.round <= (p.silencedUntil ?? -1);
      const answer = silencedNow ? "Prefiro ficar em silêncio." : String(a.text ?? "").trim().slice(0, 400);
      if (answer) {
        st.seq = (st.seq ?? 0) + 1;
        st.chat = st.chat ?? [];
        const lastDetectiveScene = [...st.chat].reverse().find((m: S) => m.seq === st.interrogation.talkSceneSeq)
          ?? [...st.chat].reverse().find((m: S) => m.kind === "historia" && m.card?.kind === "detetive" && m.target?.id === p.id);
        st.chat.push({ seq: st.seq, round: st.round, kind: "fala", playerId: p.id, name: p.name, personality: p.personality, color: p.color, text: answer, narrator: false,
          replyToSeq: lastDetectiveScene?.seq ?? null, replyTitle: lastDetectiveScene?.title ?? null });
        if (st.chat.length > 240) st.chat.splice(0, st.chat.length - 240);
        log(st, `💬 ${p.name} (${p.personality}) respondeu ao Detetive: “${answer}”`, "fala");
      }
      if (a.choice === "entregar" && p.proofs.length) {
        // Entregar todas de uma vez (Yuri): +1 por pista real.
        // O Detetive pergunta se quer contar mais alguma coisa:
        // só entregar, ou incriminar quem ele roubou/adquiriu a
        // pista. Incriminado perde 1 na hora da entrega — quem
        // perdeu a pista roubada só perde ponto agora, nunca no
        // momento do roubo. Pista sozinha não é negativa.
        const requested = Array.isArray(a.proofIds) && a.proofIds.length
          ? a.proofIds.filter((id: string) => p.proofs.includes(id))
          : [...p.proofs];
        const incriminateIds = new Set(Array.isArray(a.incriminateProofIds) ? a.incriminateProofIds : []);
        let realDelivered = 0;
        for (const proofId of requested) {
          p.proofs = p.proofs.filter((id: string) => id !== proofId);
          const pr = st.proofs.find((x: S) => x.id === proofId);
          if (!pr) continue;
          const fake = pr.fake || pr.def === "pista_falsa";
          pr.status = "detective"; pr.holder = det?.id; pr.room = null; pr.found = true;
          if (fake) {
            const forger = pr.forgedById ? playerById(st, pr.forgedById) : null;
            log(st, `${p.name} entregou uma carta escrita “Pista Falsa” ao Detetive. Ele examinou e descobriu: era forjada${forger ? ` por ${forger.name}` : ""}.`, "bad");
            if (forger) applyCred(st, forger, -1, "Pista Falsa descoberta pelo Detetive");
          } else {
            realDelivered += 1;
            pr.deliveredOnce = true;
            log(st, `${p.name} entregou a prova ${PROOF_DEFS[pr.def]?.name} ao Detetive.`, "good");
            applyCred(st, p, 1, `entregou ${PROOF_DEFS[pr.def]?.name} ao Detetive`);
          }
          if (incriminateIds.has(proofId) && pr.acquiredFromId) {
            const accused = playerById(st, pr.acquiredFromId);
            if (accused && accused.id !== p.id) {
              log(st, `👉 ${p.name} incriminou ${accused.name} com a pista que veio dele(a): “Você quer me contar mais alguma coisa sobre essa pista?” — contou.`, "bad");
              applyCred(st, accused, -1, `incriminado(a) por ${p.name} com pista entregue ao Detetive`);
            }
          }
        }
        if (requested.length > 1)
          log(st, `${p.name} entregou ${requested.length} pista(s) de uma vez (${realDelivered} verdadeira(s)): +1 por pista verdadeira.`, "good");
      } else if (a.choice === "esconder" && p.proofs.length) {
        const proofId = a.proofId && p.proofs.includes(a.proofId) ? a.proofId : p.proofs[0];
        p.proofs = p.proofs.filter((id: string) => id !== proofId);
        const pr = st.proofs.find((x: S) => x.id === proofId);
        const room = typeof a.room === "number" && playableRooms(st).includes(a.room) ? a.room : p.room;
        if (pr) hideProof(pr, room);
        log(st, `${p.name} não entregou nada ao Detetive... e escondeu uma pista em algum cômodo.`);
      } else if (!answer) {
        log(st, `${p.name} respondeu às perguntas do Detetive sem entregar prova.`);
      }
      // História contada e resposta dada: seguimos com o
      // resultado dos dados (Yuri). Negativa = atingido, a carta
      // vale agora. Positiva = não atingido, escapou. Depois
      // some e vai para o próximo.
      const inter = st.interrogation;
      const rawDice = inter.dice ?? { targetRoll: 0, detectiveRoll: 0, hit: true };
      // Empate ganha SEMPRE (Yuri): o resultado sai dos números,
      // nunca de uma bandeira antiga — 5x5 não atinge ninguém.
      const dice = { ...rawDice, hit: interrogationHit(rawDice.targetRoll, rawDice.detectiveRoll) };
      const cardNames = (inter.pendingCards ?? []).map((c: S) => DETECTIVE_CARDS[c.def]?.name).filter(Boolean);
      if (dice.hit) {
        for (const card of inter.pendingCards ?? []) {
          const outcomes = det ? playDetectiveCard(st, det, card.def, p) : [];
          if (det) addDetectiveCardStoryScene(st, det, p, card.def, outcomes, dice);
          st.detectiveDiscard.push({ uid: card.uid, def: card.def });
        }
        if (inter.falseTestimony) applyCred(st, p, -2, "Falso Testemunho");
        log(st, `💥 Seguindo o resultado dos dados, ${p.name} foi ${adjFor(p, "atingido", "atingida")}${cardNames.length ? ` pela carta ${cardNames.join(" + ")}` : ""}.`, "bad");
      } else {
        for (const card of inter.pendingCards ?? []) {
          if (det) addDetectiveCardStoryScene(st, det, p, card.def, [], dice);
          st.detectiveDiscard.push({ uid: card.uid, def: card.def });
        }
        if (inter.falseTestimony)
          log(st, `${p.name} escapou também do Falso Testemunho: conversa positiva.`, "good");
        log(st, `🛡️ Seguindo o resultado dos dados, ${p.name} não foi ${adjFor(p, "atingido", "atingida")}${cardNames.length ? ` e escapou da carta ${cardNames.join(" + ")}` : ""}.`, "good");
      }
      st.lastInterrogation = { ...inter, dice, openingPhrase: false, answer: answer || null, answerName: p.name, answerChoice: a.choice ?? "nada" };
      st.interrogation = null;
      const nextNames = (st.interrogationQueue ?? [])
        .map((id: string) => playerById(st, id)?.name).filter(Boolean);
      if (st.interrogationQueue.length) {
        log(st, `🕵️ Some e vai para o próximo: ${nextNames[0]}. Ainda faltam: ${nextNames.join(", ")}.`, "event");
      } else {
        log(st, "🕵️ Interrogação encerrada: para cada um, carta anunciada, dados, história por trás da carta e o resultado seguido.", "event");
        endRound(st);
      }
      return null;
    }
    case "rollInterrogationDice": {
      if (st.phase !== "interrogacao" || st.interrogation?.step !== "dado")
        return "Nenhum dado da conversa esperando ser jogado.";
      if (p.id !== st.interrogation.targetId) return "Quem joga o dado contra o Detetive é quem está diante dele.";
      ensureInterrogationState(st);
      const det = detective(st);
      if (!det) return "O Detetive não está na mesa.";
      const inter = st.interrogation;
      const targetRoll = d6();
      const detectiveRoll = d6();
      // Empate ganha (Yuri): só atinge se o Detetive tirar maior.
      const hit = interrogationHit(targetRoll, detectiveRoll);
      const dice = { targetRoll, detectiveRoll, hit };
      const cardNames = (inter.pendingCards ?? []).map((c: S) => DETECTIVE_CARDS[c.def]?.name).filter(Boolean);
      log(st, hit
        ? `🎲💥 Dados contra o Detetive: ${p.name} tirou ${targetRoll}, o Detetive tirou ${detectiveRoll} — conversa NEGATIVA para ${p.name}: foi ${adjFor(p, "atingido", "atingida")}${cardNames.length ? ` e a carta ${cardNames.join(" + ")} vai valer depois da história` : ""}.`
        : `🎲🛡️ Dados contra o Detetive: ${p.name} tirou ${targetRoll}, o Detetive tirou ${detectiveRoll} — conversa POSITIVA para ${p.name}: não foi ${adjFor(p, "atingido", "atingida")}${cardNames.length ? ` e escapa da carta ${cardNames.join(" + ")}` : ""}.`,
        hit ? "bad" : "good");
      setDice(st, "Dados contra o Detetive",
        [{ name: p.name, value: targetRoll }, { name: `${det.name} (Detetive)`, value: detectiveRoll }],
        hit
          ? `💥 Conversa NEGATIVA para ${p.name}: foi ${adjFor(p, "ATINGIDO", "ATINGIDA")}! ${det.name} (Detetive) tirou ${detectiveRoll} contra ${targetRoll}${cardNames.length ? ` — a carta ${cardNames.join(" + ")} vai valer` : ""}. Agora o Detetive conta a história por trás da carta.`
          : `🛡️ Conversa POSITIVA para ${p.name}: NÃO foi ${adjFor(p, "atingido", "atingida")}! Tirou ${targetRoll} contra ${detectiveRoll} do Detetive${targetRoll === detectiveRoll ? " — empate ganha" : ""}${cardNames.length ? ` — escapou da carta ${cardNames.join(" + ")}` : ""}. Agora o Detetive conta a história por trás da carta.`,
        { kind: "interrogacao", winnerName: hit ? det.name : p.name, hit,
          targetName: p.name, targetPersonality: p.personality ?? null, detectiveName: det.name, cardNames, nextName: null });
      // Dados confirmados: o Detetive conta a história por trás
      // da carta e faz a pergunta; o interrogado responde e só
      // então seguimos com o resultado dos dados.
      const storyBehind = (inter.pendingCards ?? []).map((c: S) =>
        fillStoryBeat(CARD_STORY_BEATS[c.def] ?? "O Detetive virou uma carta verde diante de {target}.", {
          actor: det.name, target: p.name, room: roomName(st, p.room), card: DETECTIVE_CARDS[c.def]?.name ?? c.def,
        })).join(" ");
      log(st, `📖 O Detetive conta a história por trás da carta para ${p.name}: ${storyBehind} E pergunta: “${inter.question}”`, "event");
      st.seq = (st.seq ?? 0) + 1;
      st.interrogation = {
        ...inter, step: "resposta", seq: st.seq, dice, openingPhrase: false,
        phrases: [
          hit
            ? `Dados: você tirou ${targetRoll}, eu tirei ${detectiveRoll}. A conversa vai ser NEGATIVA para você, ${p.name}.`
            : `Dados: você tirou ${targetRoll}, eu tirei ${detectiveRoll}. A conversa vai ser POSITIVA para você, ${p.name} — escapou desta vez.`,
          ...(storyBehind ? [storyBehind] : []),
          inter.question,
        ],
      };
      return null;
    }
    case "discard": {
      if (st.phase !== "descarte" || st.discardQueue[0] !== p.id) return "Não é a sua vez de descartar.";
      const idx = p.hand.findIndex((c: S) => c.uid === a.uid);
      if (idx < 0) return "Essa carta não está na sua mão.";
      if (p.hand[idx].def === "cumplice") return "A carta do Cúmplice não pode ser descartada.";
      const card = p.hand.splice(idx, 1)[0];
      st.actionDiscard.push(card);
      log(st, `${p.name} descartou uma carta para renovar a mão.`);
      st.discardQueue.shift();
      if (!st.discardQueue.length) finishRound(st);
      return null;
    }
    case "requestVote": {
      if (["lobby", "fim", "votacao", "votacaoEvento"].includes(st.phase)) return "Não dá para pedir votação agora.";
      st.wantsVote[p.id] = !st.wantsVote[p.id];
      log(st, st.wantsVote[p.id] ? `${p.name} pediu votação final.` : `${p.name} retirou o pedido de votação final.`);
      const humans = st.players.filter((x: S) => !x.bot);
      if (humans.every((x: S) => st.wantsVote[x.id]) && st.phase === "discussao") {
        log(st, "Todos pediram: votação final antecipada!", "event");
        beginVoting(st, false);
      }
      return null;
    }
    case "vote": {
      if (st.phase !== "votacao") return "A votação ainda não começou.";
      if (!canVote(st, p)) return "Você está em Silêncio Forçado e não pode votar, porque não pode falar o porquê.";
      if (st.votes[p.id]) return "Você já votou.";
      const target = playerById(st, a.targetId);
      if (!target) return "Escolha em quem votar.";
      st.votes[p.id] = { targetId: target.id, reason: String(a.reason ?? "").slice(0, 280) };
      log(st, `${p.name} votou em ${target.name}: “${st.votes[p.id].reason || "sem justificativa"}”`);
      addStoryScene(st, {
        chapter: "Capítulo final", title: `Voto de ${p.name} em ${target.name}`,
        text: `${p.name}, ${p.personality ?? "o convidado"}, apontou para ${target.name} diante da fileira inteira e falou o porquê: “${st.votes[p.id].reason || "sem justificativa"}”`,
        outcome: `Votos até agora: ${Object.keys(st.votes).length}. Quem vai para a prisão continua sendo a pessoa de menor credibilidade.`,
        room: roomName(st, target.room), mode: "voto",
        actor: storyPerson(p, personalityLine(st, p, "voto")),
        target: storyPerson(target, personalityLine(st, target, "alvo")),
        prompt: `${target.name}, defenda-se como ${target.personality ?? "seu personagem"} antes do próximo voto.`,
      });
      maybeFinishVoting(st);
      return null;
    }
    case "arrest": {
      if (st.phase !== "votacao" || !st.arrestTie?.length) return "Nenhuma prisão esperando escolha.";
      if (p.id !== st.detectiveId) return "O Detetive escolhe entre os empatados de menor credibilidade.";
      const target = playerById(st, a.targetId);
      if (!target || !st.arrestTie.includes(target.id)) return "Escolha entre os empatados de menor credibilidade.";
      st.arrestTie = null;
      resolveArrest(st, target);
      return null;
    }
  }
  return "Ação desconhecida.";
}
function maybeFinishVoting(st: S) {
  if (st.phase !== "votacao") return;
  const voters = st.players.filter((p: S) => canVote(st, p));
  if (!voters.every((p: S) => st.votes[p.id])) return;
  const pool = suspects(st);
  const lowest = Math.min(...pool.map((p: S) => p.cred));
  const tied = pool.filter((p: S) => p.cred === lowest);
  log(st, `Votos revelados. Menor credibilidade: ${tied.map((p: S) => `${p.name} (${p.cred})`).join(", ")}. O Detetive é obrigado a prender quem tem menos credibilidade.`, "event");
  if (tied.length === 1) resolveArrest(st, tied[0]);
  else {
    st.arrestTie = tied.map((p: S) => p.id);
    log(st, "Empate na menor credibilidade: o Detetive escolhe quem prender.");
  }
}
// Robô estratégico (Yuri): intervém por NECESSIDADE, não toda
// hora — criar vantagem, baixar a credibilidade de quem está
// muito alto, se salvar quando está por baixo, ajudar aliado
// (ou não fazer aliança e deixar cair). Sem motivo, fica na dele.
const BOT_NEGATIVE = ["evidencia_clara", "troca_suspeito", "desconfianca",
  "revelacao_parcial", "interrogatorio_extra", "intuicao", "desvio", "silencio"];
const BOT_SELF_POSITIVE = ["evidencia_clara", "falsa_acusacao", "informante",
  "confissao", "alibi", "troca_identidade"];
function botPlayable(st: S, p: S, mode: string): S[] {
  return p.hand.filter((c: S) => !canUseCard(st, p, c.def)
    && (mode === "acao" || ACTION_CARDS[c.def]?.kind === "acao-resposta"));
}
function chooseBotPlay(st: S, p: S, mode: string, strategicOnly: boolean): S {
  const playable = botPlayable(st, p, mode);
  if (!playable.length) return null;
  const has = (defs: string[]) => playable.find((c: S) => defs.includes(c.def));
  const suspectsAlive = st.players.filter((x: S) => x.id !== p.id && x.cred !== null && !x.jailed);
  const leader = suspectsAlive.slice().sort((a: S, b: S) => b.cred - a.cred)[0] ?? null;
  const lowestOther = suspectsAlive.slice().sort((a: S, b: S) => a.cred - b.cred)[0] ?? null;
  const myCred = p.cred;
  // Silenciar quem vai responder/rebater: cancela a resposta na
  // hora — só vale se quem responde está forte na mesa.
  if (st.rebate && st.rebate.toId !== p.id) {
    const replyTarget = st.players.find((x: S) => x.id === st.rebate.toId);
    const silencio = has(["silencio"]);
    if (silencio && replyTarget && !replyTarget.jailed
      && (replyTarget.cred === null || replyTarget.cred >= 6)
      && Math.random() < 0.75)
      return { card: silencio, targetId: replyTarget.id,
        reason: `silenciar ${replyTarget.name} antes da resposta e cancelar o rebate dele` };
  }
  // Baixar quem está com credibilidade muito alta.
  const leaderThreat = leader && (leader.cred >= 8
    || (myCred !== null && myCred !== undefined && leader.cred - myCred >= 3));
  if (leaderThreat) {
    const card = has(BOT_NEGATIVE);
    if (card && Math.random() < 0.8)
      return { card, targetId: leader.id,
        reason: `baixar a credibilidade de ${leader.name}, que está muito alta (${leader.cred})` };
    const duvida = has(["duvida_fatal"]);
    if (duvida && lowestOther && lowestOther.id !== leader.id && Math.random() < 0.6)
      return { card: duvida, targetId: leader.id, target2Id: lowestOther.id,
        reason: `trocar a credibilidade de ${leader.name} (${leader.cred}) com a de ${lowestOther.name} (${lowestOther.cred})` };
  }
  // Se salvar: credibilidade por baixo é risco de prisão.
  if (myCred !== null && myCred !== undefined && myCred <= 2) {
    const card = has(BOT_SELF_POSITIVE.filter((d) => d !== "evidencia_clara" || leader));
    if (card && Math.random() < 0.85)
      return { card, targetId: card.def === "evidencia_clara" ? leader?.id : undefined,
        reason: `se salvar: a credibilidade dele está em ${myCred}, perto da prisão` };
    const domino = has(["efeito_domino"]);
    if (domino && Math.random() < 0.7)
      return { card: domino, reason: "efeito dominó para sair de baixo sem se expor" };
    const fuga = has(["fuga"]);
    if (fuga && (st.round <= (p.silencedUntil ?? -1) || p.blockedRound === st.round))
      return { card: fuga, reason: "fugir do silêncio/bloqueio para voltar ao jogo" };
  }
  // Aliança: ajudar quem está caindo — às vezes. Às vezes ele
  // prefere não fazer aliança e deixar o outro cair.
  if (lowestOther && lowestOther.cred <= 2 && leader && lowestOther.id !== leader.id) {
    const domino = has(["efeito_domino"]);
    if (domino && Math.random() < 0.5)
      return { card: domino, reason: `fazer aliança e levantar ${lowestOther.name}, que está em ${lowestOther.cred}` };
  }
  if (strategicOnly) return null;
  // Na própria vez, sem motivo estratégico, joga pouco: guardar a
  // carta também é estratégia. E nunca mira preso (congelado) nem
  // derruba quem já está no chão sem necessidade.
  if (Math.random() >= 0.18) return null;
  const card = pick(playable);
  if (!card) return null;
  const meta = ACTION_CARDS[card.def];
  const pool = suspectsAlive.filter((x: S) => !(BOT_NEGATIVE.includes(card.def) && x.cred <= 2));
  const target = meta?.target && meta.target !== "comodo" ? pick(pool.length ? pool : suspectsAlive) : null;
  const target2 = meta?.target === "dois"
    ? pick(suspectsAlive.filter((x: S) => x.id !== target?.id)) : null;
  const room = meta?.target === "comodo"
    ? (card.def === "passagem_secreta"
      ? (pick(st.proofs.filter((pr: S) => pr.status === "hidden").map((pr: S) => pr.room)) ?? randomRoom(st))
      : randomRoom(st))
    : undefined;
  return { card, targetId: target?.id, target2Id: target2?.id, room, reason: "jogada da vez dele" };
}
// Intervenção de robô fora da vez dele: avalia UMA vez por cena
// nova (carta/Evento/dado/etapa), só com motivo estratégico, só
// um por cena e nunca na investigação — igual a todo mundo.
// PRIORIDADE DO JOGADOR (reteste 31/12: o robô intervinha logo
// depois do Evento e roubava a única intervenção da cena antes
// de o jogador conseguir apertar o botão): robô nunca intervém
// durante a fase do Evento (botão do jogador escondido ali) e,
// em cena nova, espera 12s com o botão na tela do jogador —
// só depois dessa janela ele pode intervir naquela cena. Se
// nenhum jogador humano pode intervir, não há o que esperar.
export const BOT_INTERVENE_HUMAN_WINDOW_MS = 12000;
function botInterveneStep(st: S): boolean {
  if (st.interveneHold || st.intervention) return false;
  // Rebate pendente é a resposta da cena: robô não intervém por
  // cima dela nem rouba a vez de quem vai rebater/passar
  // (reteste 31/12: janela expirava e a vez do robô ficava sem
  // resposta). Resolvido o rebate, a cena nova reavalia.
  if (st.rebate) { st.botIntervenePendingUntil = 0; return false; }
  if (!["turnos", "discussao", "descarte", "votacaoEvento"].includes(st.phase)) return false;
  if (st.phase === "interrogacao" || (st.phase === "turnos" && st.turnStep === "investigar")) return false;
  if (intervenedThisScene(st)) { st.botIntervenePendingUntil = 0; return false; }
  const sceneSeq = Math.max(st.lastScene?.seq ?? 0, st.lastEvent?.seq ?? 0, st.lastDice?.seq ?? 0);
  const checkedKey = `${sceneSeq}|${st.phase}|${st.currentId ?? ""}|${st.turnStep ?? ""}|${st.rebate?.seq ?? 0}`;
  if (st.botInterveneCheckedKey === checkedKey) return false;
  const humanCanIntervene = st.players.some((x: S) => !x.bot && !x.jailed
    && x.id !== suspendedId(st) && !x.usedAction && x.noActionRound !== st.round
    && st.rebate?.toId !== x.id
    && (x.hand ?? []).some((c: S) => !canUseCard(st, x, c.def)));
  if (humanCanIntervene) {
    const now = Date.now();
    if (st.botInterveneSeenKey !== checkedKey) {
      st.botInterveneSeenKey = checkedKey;
      st.botInterveneSeenAt = now;
      st.botIntervenePendingUntil = now + BOT_INTERVENE_HUMAN_WINDOW_MS;
      return false;
    }
    if (now < (st.botInterveneSeenAt ?? 0) + BOT_INTERVENE_HUMAN_WINDOW_MS) {
      st.botIntervenePendingUntil = (st.botInterveneSeenAt ?? 0) + BOT_INTERVENE_HUMAN_WINDOW_MS;
      return false;
    }
  }
  st.botIntervenePendingUntil = 0;
  st.botInterveneCheckedKey = checkedKey;
  for (const p of shuffle<S>(st.players.filter((x: S) => x.bot))) {
    if (p.jailed || p.id === suspendedId(st) || p.usedAction) continue;
    if (p.noActionRound === st.round) continue;
    if (st.rebate?.toId === p.id) continue;
    if (st.phase === "turnos" && st.currentId === p.id && st.turnStep === "acao") continue;
    const play = chooseBotPlay(st, p, "acao", true);
    if (!play) continue;
    const err = doAct(st, p, "playCard", { uid: play.card.uid, mode: "acao",
      targetId: play.targetId, target2Id: play.target2Id, room: play.room });
    if (!err) {
      log(st, `🤖 ${p.name} (robô) interveio por estratégia: ${play.reason}.`, "event");
      return true;
    }
  }
  return false;
}
// ---------------------------------------------------------------- bots
// Um passo de robô por vez: a camada online espaça os passos
// para a câmera acompanhar o robô andando (runBots é o modo
// instantâneo, usado só pelo vigia anti-travamento).
export function botStep(st: S): boolean {
  if (enforceTurnTimeout(st)) return true;
  if (st.interveneHold) return false; // jogo parado: quem apertou INTERVIR está escolhendo a carta
  const actor = currentActor(st);
  if (!actor || !actor.bot) return botInterveneStep(st);
  // Vez do robô (turno, rebate ou pausa): a janela de prioridade
  // do jogador NÃO segura a vez dele — ele responde na hora, no
  // ritmo normal da mesa (reteste 31/12).
  st.botIntervenePendingUntil = 0;
  const p = actor;
  const others = st.players.filter((x: S) => x.id !== p.id);
  const suspOthers = others.filter((x: S) => x.cred !== null);
  if (st.rebate?.toId === p.id) {
    // Rebate do robô em qualquer fase (intervenção no mesmo
    // cômodo): rebate na maioria das vezes, senão passa.
    const playable = !p.usedResponse
      ? p.hand.filter((c: S) => !canUseCard(st, p, c.def) && ACTION_CARDS[c.def]?.kind === "acao-resposta")
      : [];
    const card = playable.length && Math.random() < 0.65 ? pick(playable) : null;
    if (card) {
      const target2 = pick(others.filter((x: S) => x.id !== st.rebate.fromId));
      const err = doAct(st, p, "playCard", { uid: card.uid, mode: "rebate", targetId: st.rebate.fromId, target2Id: target2?.id, room: ACTION_CARDS[card.def]?.target === "comodo" ? randomRoom(st) : undefined });
      if (!err) return true;
    }
    doAct(st, p, "passRebate", {});
    return true;
  }
  if (st.intervention?.waitingIds?.includes(p.id)) {
    // Robô na pausa: às vezes intervém com a carta de Ação dele
    // (1 por rodada), senão passa — nunca trava a mesa.
    const play = chooseBotPlay(st, p, "acao", true);
    if (play) {
      const err = doAct(st, p, "playCard", { uid: play.card.uid, mode: "acao", targetId: play.targetId, target2Id: play.target2Id, room: play.room });
      if (!err) { log(st, `🤖 ${p.name} (robô) interveio por estratégia: ${play.reason}.`, "event"); return true; }
    }
    doAct(st, p, "passIntervention", {});
    return true;
  }
  switch (st.phase) {
    case "direcao": doAct(st, p, "direction", { direction: 1 }); return true;
    case "evento":
      if (!st.eventDrawn) { doAct(st, p, "drawEvent", {}); return true; }
      return false; // host human acknowledges so Yuri sees the event
    case "turnos": {
      if (st.rebate?.toId === p.id) {
        // Robô no confronto: rebate com carta de Resposta na
        // maioria das vezes, senão passa — nunca trava a mesa.
        const playable = !p.usedResponse
          ? p.hand.filter((c: S) => !canUseCard(st, p, c.def) && ACTION_CARDS[c.def]?.kind === "acao-resposta")
          : [];
        const card = playable.length && Math.random() < 0.65 ? pick(playable) : null;
        if (card) {
          const target2 = pick(others.filter((x: S) => x.id !== st.rebate.fromId));
          const err = doAct(st, p, "playCard", { uid: card.uid, mode: "rebate", targetId: st.rebate.fromId, target2Id: target2?.id, room: ACTION_CARDS[card.def]?.target === "comodo" ? randomRoom(st) : undefined });
          if (!err) return true;
        }
        doAct(st, p, "passRebate", {});
        return true;
      }
      if (st.turnStep === "mover") { doAct(st, p, "rollMove", {}); return true; }
      if (st.turnStep === "destino") {
        // Preso no cômodo (Porta Trancada): fica na própria casa.
        // Sem isso o robô tentava casas proibidas centenas de
        // vezes seguidas e a partida parecia travada na vez dele.
        if (p.lockedRound === st.round) { doAct(st, p, "move", { tile: p.tile }); return true; }
        const botTiles = tilesFor(st);
        const reach = reachableTiles(st, p.tile, st.moveRoll ?? 0)
          .filter((t) => !(botTiles[t]?.room === st.crimeRoom && p.visitedCrime && botTiles[t]?.room !== p.room));
        const proofTiles = reach.filter((t) => st.proofs.some((pr: S) => pr.status === "hidden" && pr.room === botTiles[t]?.room));
        const dest = (proofTiles.length && Math.random() < 0.8 ? pick(proofTiles) : pick(reach)) ?? p.tile;
        if (doAct(st, p, "move", { tile: dest })) doAct(st, p, "move", { tile: p.tile });
        return true;
      }
      if (st.turnStep === "investigar") { doAct(st, p, "investigate", {}); return true; }
      if (st.turnStep === "escolherEncontro") {
        const targetId = pick((st.encounterChoices ?? []).map((id: string) => ({ id })))?.id;
        if (targetId) doAct(st, p, "chooseEncounter", { targetId });
        return true;
      }
      if (st.turnStep === "encontro") { doAct(st, p, "rollEncounter", {}); return true; }
      // acao: carta só com motivo estratégico (ou raramente);
      // guardar a carta também é estratégia do robô.
      if (!p.usedAction && p.noActionRound !== st.round) {
        const play = chooseBotPlay(st, p, "acao", false);
        if (play) {
          const err = doAct(st, p, "playCard", { uid: play.card.uid, mode: "acao", targetId: play.targetId, target2Id: play.target2Id, room: play.room });
          if (!err) return true;
        }
      }
      doAct(st, p, "endTurn", {});
      return true;
    }
    case "discussao": {
      if (!p.usedResponse) {
        const play = chooseBotPlay(st, p, "resposta", false);
        if (play) {
          const err = doAct(st, p, "playCard", { uid: play.card.uid, mode: "resposta", targetId: play.targetId, target2Id: play.target2Id, room: play.room });
          if (!err) return true;
        }
      }
      doAct(st, p, "passDiscussion", {});
      return true;
    }
    case "interrogacao": {
      if (!st.interrogation) {
        ensureInterrogationState(st);
        const queue = st.interrogationQueue.map((id: string) => playerById(st, id)).filter(Boolean);
        const target = queue.find((x: S) => x.interrogateNext) ?? queue[0];
        if (!target) { endRound(st); return true; }
        if (doAct(st, p, "interrogate", { targetId: target.id })) endRound(st);
        return true;
      }
      if (st.interrogation.step === "dado") {
        doAct(st, p, "rollInterrogationDice", {});
        return true;
      }
      const choice = p.proofs.length ? (p.role === "assassino" || p.accomplice ? "esconder" : Math.random() < 0.75 ? "entregar" : "esconder") : "nada";
      const answers = [
        "Eu não estava perto da cena do crime, Detetive. Pode conferir.",
        "Vi movimento no corredor, mas não reconheci ninguém.",
        `Se eu fosse o Assassino, não estaria aqui respondendo tão ${adjFor(p, "calmo", "calma")}.`,
        "Pergunte aos outros. Alguém aqui está mentindo, e não sou eu.",
        "Eu só quero sair desta mansão com a minha credibilidade inteira.",
      ];
      const incriminateProofIds = choice === "entregar"
        ? p.proofs.filter((id: string) => {
            const pr = st.proofs.find((x: S) => x.id === id);
            return !!pr?.acquiredFromId && pr.acquiredFromId !== p.id;
          })
        : [];
      doAct(st, p, "interrogationAnswer", { choice, room: randomRoom(st),
        proofIds: choice === "entregar" ? [...p.proofs] : undefined,
        proofId: choice === "esconder" ? p.proofs[0] : undefined,
        incriminateProofIds,
        text: st.round <= (p.silencedUntil ?? -1) ? "Prefiro ficar em silêncio." : `${personalityLine(st, p, "interrogacao")} ${pick(answers)}` });
      return true;
    }
    case "descarte": {
      const card = p.hand.find((c: S) => c.def !== "cumplice");
      if (card) doAct(st, p, "discard", { uid: card.uid });
      else {
        // Sem carta descartável: sai da fila em vez de travar nela.
        st.discardQueue = st.discardQueue.filter((id: string) => id !== p.id);
        if (!st.discardQueue.length) finishRound(st);
      }
      return true;
    }
    case "votacaoEvento": {
      if (!st.voteEvent) { doAct(st, p, "drawEvent", {}); return true; }
      doAct(st, p, "voteEventDecision", { apply: Math.random() < 0.5 });
      return true;
    }
    case "votacao": {
      if (st.arrestTie?.length && p.id === st.detectiveId) {
        doAct(st, p, "arrest", { targetId: pick(st.arrestTie) });
        return true;
      }
      const target = pick(suspOthers.filter((x: S) => x.id !== p.id)) ?? pick(others);
      const reasons = [
        "estava perto demais da cena do crime", "a credibilidade dele só caiu a partida toda",
        "escondeu prova e não entregou ao Detetive", "o comportamento nos encontros foi suspeito",
        "as cartas que usou só ajudaram a confundir a mesa",
      ];
      doAct(st, p, "vote", { targetId: target?.id,
        reason: `${personalityLine(st, p, "voto")} Voto em ${target?.name} porque ${pick(reasons)}.` });
      return true;
    }
  }
  return false;
}
export function runBots(st: S) {
  // Anti-travamento: robô que "age" sem mudar nada não pode girar
  // centenas de vezes segurando a tela do anfitrião. Se a assinatura
  // da partida não muda, para — o vigia da tela tenta de novo depois.
  let guard = 0;
  let lastSig = "";
  let same = 0;
  while (guard++ < 300) {
    if (!botStep(st)) break;
    const sig = [st.phase, st.turnStep, st.currentId, st.round, st.seq,
      st.discussionQueue?.length, st.discardQueue?.length,
      st.interrogation?.targetId, st.interrogation?.step].join("|");
    if (sig === lastSig) { if (++same >= 8) break; } else { same = 0; lastSig = sig; }
  }
}

// ---------------------------------------------------------------- view (secrets filtered)
function cardView(c: S) {
  const meta = ACTION_CARDS[c.def] as CardDef;
  return { uid: c.uid, def: c.def, name: meta?.name ?? c.def, text: meta?.text ?? "", kind: meta?.kind ?? "acao", role: meta?.role ?? null, target: meta?.target ?? null };
}
export function viewFor(st: S, me: S) {
  const finished = st.phase === "fim";
  refreshTurnClock(st);
  const actor = currentActor(st);
  const now = Date.now();
  return {
    phase: st.phase, round: st.round, totalRounds: st.totalRounds,
    direction: st.direction, crimeRoom: st.crimeRoom, rooms: roomDefsFor(st).map((d) => d.name),
    roomDefs: normalizeRoomDefs(st.roomDefs), roomsEdited: !!normalizeRoomDefs(st.roomDefs),
    doors: [], tiles: tilesFor(st), housesEdited: !!normalizeHouses(st.houses, roomDefsFor(st)), hostId: st.hostId, detectiveId: st.detectiveId,
    originalDetectiveId: st.originalDetectiveId, suspendedId: suspendedId(st),
    detectiveChoice: st.detectiveChoice, starterId: st.starterId,
    roundStarterId: st.roundStarterId ?? null, drawerId: st.drawerId,
    eventDrawn: !!st.eventDrawn, currentId: st.currentId, turnStep: st.turnStep, encounterWith: st.encounterWith ?? null,
    encounterChoices: st.encounterChoices ?? null, encounterInfo: st.encounterInfo ?? null, intervention: st.intervention ?? null, interveneHold: st.interveneHold ?? null,
    intervenedThisScene: intervenedThisScene(st),
    moveRoll: st.moveRoll, rebate: st.rebate ?? null,
    reachable: st.phase === "turnos" && st.turnStep === "destino" && actor
      ? [...new Set(reachableTiles(st, actor.tile, st.moveRoll ?? 0).map((t) => tilesFor(st)[t]?.room))]
      : [],
    reachableTiles: st.phase === "turnos" && st.turnStep === "destino" && actor
      ? [...tilePaths(st, actor.tile, actor.lockedRound === st.round ? 0 : (st.moveRoll ?? 0)).entries()]
          .filter(([t]) => !(tilesFor(st)[t]?.room === st.crimeRoom && actor.visitedCrime && tilesFor(st)[t]?.room !== actor.room))
          .map(([tile, path]) => ({ tile, dist: path.length - 1, path }))
      : [],
    actorId: actor?.id ?? null,
    turnActorId: st.turnActorId ?? null, turnDeadlineAt: st.turnDeadlineAt ?? null,
    // Fila única: anfitrião avisa a mesa inteira que uma cena/
    // narração está apresentando — botões esperam em todo mundo.
    presentationHold: !!st.presentationHold,
    presentationLabel: st.presentationLabel ?? null,
    turnLimitMs: TURN_LIMIT_MS, now,
    discussionQueue: st.discussionQueue, discardQueue: st.discardQueue, lastDiscussion: st.lastDiscussion ?? null,
    interrogation: st.interrogation, interrogationQueue: st.interrogationQueue ?? [],
    interrogatedIds: st.interrogatedIds ?? [], lastInterrogation: st.lastInterrogation ?? null,
    votes: st.votes, voteEvent: st.voteEvent,
    arrestTie: st.arrestTie ?? null, wantsVote: st.wantsVote,
    extraRound: !!st.extraRound, lastEvent: st.lastEvent,
    lastScene: st.lastScene ?? null,
    spectatorChat: (st.spectatorChat ?? []).slice(-80),
    // A pista desbloqueada só aparece para quem achou (segredo da
    // mão): os outros e a TV veem os dados e o resultado, nunca o
    // que a prova é.
    lastDice: st.lastDice && st.lastDice.proof && st.lastDice.proof.forId !== me.id
      ? { ...st.lastDice, proof: { unlocked: !!st.lastDice.proof.unlocked, room: st.lastDice.proof.room, roomIndex: st.lastDice.proof.roomIndex ?? null, req: st.lastDice.proof.unlocked ? null : st.lastDice.proof.req, name: null, def: null, forId: null } }
      : st.lastDice,
    biography: st.biography.slice(-180),
    chat: (st.chat ?? []).slice(-160),
    storySceneCount: st.storySceneCount ?? (st.chat ?? []).filter((m: S) => m.kind === "historia").length,
    decks: {
      action: st.actionDeck.length, actionDiscard: st.actionDiscard.length,
      event: st.eventDeck.length, detective: st.detectiveDeck.length,
      detectiveDiscard: st.detectiveDiscard?.length ?? 0,
    },
    proofsOnBoard: st.proofs
      .filter((pr: S) => pr.status === "hidden")
      .map((pr: S) => ({ id: pr.id, room: pr.room, behindDoor: false, doorCombo: null })),
    proofsDelivered: st.proofs
      .filter((pr: S) => pr.status === "detective")
      .map((pr: S) => ({ id: pr.id, def: pr.def, name: PROOF_DEFS[pr.def]?.name, req: PROOF_DEFS[pr.def]?.req ?? "", fake: pr.def === "pista_falsa", originType: pr.originType ?? "comodo", acquiredFromId: pr.acquiredFromId ?? null, acquiredFromName: pr.acquiredFromName ?? null, forgedById: pr.forgedById ?? null, forgedByName: pr.forgedByName ?? null })),
    proofsFound: st.proofs.filter((pr: S) => pr.original && (pr.found || pr.status === "gone")).length,
    proofsTotal: st.proofs.filter((pr: S) => pr.original).length,
    players: st.players.map((p: S) => ({
      id: p.id, name: p.name, bot: p.bot, host: p.host, color: p.color,
      personality: p.personality, personalityInfo: personalityInfo(p.personality), cred: p.cred, room: p.room, tile: p.tile ?? tileAt(50, 81.3),
      handCount: p.hand.length, detectiveHandCount: p.detectiveHand.length,
      proofCount: p.id === me.id ? p.proofs.length : 0,
      proofKnown: p.proofs.length > 0 && (p.id === me.id
        || (!!me.knownProofs?.[p.id] && p.proofs.includes(me.knownProofs[p.id]))), jailed: p.jailed,
      silenced: st.round <= (p.silencedUntil ?? -1),
      blocked: p.blockedRound === st.round, locked: p.lockedRound === st.round,
      noAction: p.noActionRound === st.round,
      isDetective: p.id === st.detectiveId,
      isOriginalDetective: p.id === st.originalDetectiveId,
      usedAction: p.usedAction, usedResponse: p.usedResponse,
      interrogateNext: p.interrogateNext,
      online: !!p.bot || (p.online !== false && (!p.lastSeenAt || now - p.lastSeenAt < 45000)),
      lastSeenAt: p.lastSeenAt ?? null, leftAt: p.leftAt ?? null,
      role: finished || p.id === st.originalDetectiveId ? p.role : null,
      accomplice: finished ? p.accomplice : null,
    })),
    me: {
      id: me.id, name: me.name, host: me.host, role: me.role, color: me.color,
      accomplice: me.accomplice, cred: me.cred, personality: me.personality, personalityInfo: personalityInfo(me.personality),
      room: me.room, tile: me.tile ?? tileAt(50, 81.3), jailed: me.jailed,
      silenced: st.round <= (me.silencedUntil ?? -1),
      hand: me.hand.map(cardView),
      // No Detective hand to choose from: each interrogated player
      // draws one fresh card from the top of the shuffled deck.
      detectiveHand: [],
      proofs: me.proofs.map((id: string) => {
        const pr = st.proofs.find((x: S) => x.id === id);
        return { id, def: pr?.def ?? null, name: pr ? PROOF_DEFS[pr.def]?.name : "Prova", req: pr ? PROOF_DEFS[pr.def]?.req : "",
          originType: pr?.originType ?? "comodo",
          acquiredFromId: pr?.acquiredFromId ?? null, acquiredFromName: pr?.acquiredFromName ?? null,
          forgedById: pr?.forgedById ?? null, forgedByName: pr?.forgedByName ?? null,
          fake: !!pr && (pr.fake || pr.def === "pista_falsa") };
      }),
      notices: me.notices ?? [],
      canPlay: Object.fromEntries(me.hand.map((c: S) => [c.uid, canUseCard(st, me, c.def)])),
    },
    winner: st.winner, arrestedId: st.arrestedId, finalStory: st.finalStory,
  };
}


// Chat de quem está assistindo (TV): público, separado do chat dos
// jogadores. Quem assiste não entra na partida nem vê segredo —
// só conversa na arquibancada e a mesa pode ler.
export function addSpectatorChat(st: S, name: string, text: string): string | null {
  const cleanName = String(name ?? "").trim().slice(0, 24);
  const cleanText = String(text ?? "").trim().slice(0, 400);
  if (!cleanName) return "Escreva seu nome para conversar assistindo.";
  if (!cleanText) return "Escreva alguma coisa para a arquibancada.";
  st.spectatorChat = st.spectatorChat ?? [];
  const last = st.spectatorChat[st.spectatorChat.length - 1];
  if (last && last.name === cleanName && last.text === cleanText) return null;
  st.seq = (st.seq ?? 0) + 1;
  st.spectatorChat.push({ seq: st.seq, round: st.round ?? 0, name: cleanName, text: cleanText });
  if (st.spectatorChat.length > 200) st.spectatorChat.splice(0, st.spectatorChat.length - 200);
  return null;
}

// ---------------------------------------------------------------- online wrappers
// Mesma lógica das ações do servidor (createRoom/joinRoom/getState/
// watchRoom/act), operando sobre o objeto de estado da mesa.
export function spectatorView(st: S) {
  st.chat = st.chat ?? [];
  const spectator = {
    id: "tv-espectador", name: "Tela da mesa", host: false, role: null,
    accomplice: false, cred: null, personality: null, room: 7,
    tile: tileAt(50, 81.3), jailed: false, silencedUntil: -1,
    hand: [], detectiveHand: [], proofs: [], notices: [],
  };
  const view = viewFor(st, spectator) as S;
  view.me = null;
  view.spectator = true;
  return view;
}

export function joinState(st: S, name: string, token?: string):
  { ok: boolean; error: string | null; player: S | null } {
  st.chat = st.chat ?? [];
  // Sair e voltar: o mesmo jogador de volta, com personagem, mão,
  // provas e credibilidade onde estavam — mas só do aparelho dele,
  // que guarda a chave privada do jogador. Código + nome sozinhos
  // são públicos (convite, tela da TV) e nunca autenticam ninguém.
  const returning = st.players.find((p: S) => !p.bot && p.name.toLowerCase() === name.toLowerCase());
  if (returning) {
    if (!token || token !== returning.token)
      return { ok: false, error: "Esse nome já está na mesa. Para voltar ao seu personagem, use o aparelho em que você estava jogando, pelo botão “↩️ Voltar para a mesa”.", player: null };
    markPresence(st, returning, true);
    log(st, `${returning.name} voltou à mesa.`);
    return { ok: true, error: null, player: returning };
  }
  if (st.phase !== "lobby")
    return { ok: false, error: "Essa partida já começou. Quem já estava na mesa volta pelo botão “↩️ Voltar para a mesa” no aparelho em que estava jogando.", player: null };
  if (st.players.length >= 8)
    return { ok: false, error: "Sala cheia: máximo de 8 jogadores.", player: null };
  const p = makePlayer(name, false);
  p.color = COLORS[st.players.length % COLORS.length] as string;
  markPresence(st, p, true);
  st.players.push(p);
  log(st, `${name} sentou à mesa.`);
  return { ok: true, error: null, player: p };
}

export function actState(st: S, me: S, args: S, opts?: { paceBots?: boolean }): string | null {
  st.chat = st.chat ?? [];
  // Recuperação automática ("travou"): qualquer jogador pode acordar
  // a mesa — se a vez é de um robô e nada andou (mesa reaberta, rede
  // caiu no meio), os robôs jogam agora, sem perder a mesa.
  markPresence(st, me, args.type !== "leave");
  if (args.type === "despertar") { enforceTurnTimeout(st); runBots(st); refreshTurnClock(st); return null; }
  if (args.type === "chat") {
    const text = String(args.text ?? "").trim().slice(0, 400);
    if (!text) return "Escreva alguma coisa para a mesa.";
    if (st.phase !== "lobby" && st.phase !== "fim" && st.round <= (me.silencedUntil ?? -1))
      return "Você está em Silêncio Forçado e não pode falar nesta rodada.";
    if (me.jailed && st.phase !== "lobby" && st.phase !== "fim")
      return "Você está preso(a) e não pode falar com a mesa nesta rodada.";
    const replyScene = typeof args.replyToSeq === "number"
      ? st.chat.find((m: S) => m.seq === args.replyToSeq && m.kind === "historia") : null;
    st.seq = (st.seq ?? 0) + 1;
    const entry = { seq: st.seq, round: st.round, kind: "fala", playerId: me.id, name: me.name, personality: me.personality, color: me.color, text, narrator: me.id === st.detectiveId,
      replyToSeq: replyScene?.seq ?? null, replyTitle: replyScene?.title ?? null };
    st.chat.push(entry);
    if (st.chat.length > 240) st.chat.splice(0, st.chat.length - 240);
    log(st, `${me.id === st.detectiveId ? "🎩 O Detetive (mestre da mesa)" : `${me.name}${me.personality ? ` (${me.personality})` : ""}`}${replyScene ? ` respondeu à cena “${replyScene.title}”` : ""}: “${text}”`, "fala");
    return null;
  }
  const error = doAct(st, me, args.type, args);
  // paceBots: quem chama espaça os passos dos robôs (câmera
  // acompanha cada um andando); sem isso, robôs jogam na hora.
  if (!error && !opts?.paceBots) runBots(st);
  refreshTurnClock(st);
  return error;
}
