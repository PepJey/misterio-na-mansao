// Campo da mansão no estilo isométrico 3D do mapa original do Yuri
// ("ERA PRA VC USAR AQUELE ESTILO IRUZORIO 3D QUE EU TINHA FEITO" +
// "TÁ PARECENDO JOGO INFANTIL... NÃO DÁ PRA SABER QUAL CÔMODO É O
// QUÊ"): os 12 cômodos mobiliados do mapa dele (biblioteca com
// estantes, salão com piano, cozinha, pátio da fonte, estufa...)
// remontados deitados em grade 4 x 3 (assets/campo-iso.webp,
// recortes do mapa oficial com clima noir), cabendo na tela toda.
// Por cima, só o que o jogo precisa: paredes com vão nas portas e o
// caminho de quadrados marrons embutidos no piso, desenhado
// exatamente nas casas jogáveis do motor (engine.ts) — o quadrado
// que se vê é o quadrado onde o peão pisa, alinhado por construção,
// sem esconder o cômodo.
import type { CSSProperties } from "react";
import { campoImg } from "./campoAsset";

/* eslint-disable @typescript-eslint/no-explicit-any */
type S = any;

// Mesma grade do motor: posição de cada cômodo (coluna, linha) na
// grade de cômodos 4 x 3, na ordem de ROOMS.
export const ROOM_GRID: [number, number][] = [
  [0, 0], [1, 0], [2, 0],
  [0, 1], [1, 1], [3, 0],
  [0, 2], [2, 1], [3, 1],
  [2, 2], [1, 2], [3, 2],
];

export function boardTileCells(): { c: number; r: number; room: number }[] {
  const cells: { c: number; r: number; room: number }[] = [];
  const seen = new Set<string>();
  const add = (c: number, r: number, room: number) => {
    const key = `${c},${r}`;
    if (seen.has(key)) return;
    seen.add(key);
    cells.push({ c, r, room });
  };
  const roomAt = (gc: number, gr: number) =>
    ROOM_GRID.findIndex(([c, r]) => c === gc && r === gr);
  ROOM_GRID.forEach(([gc, gr], room) => {
    const x0 = gc * 6, y0 = gr * 5;
    for (let c = x0 + 1; c <= x0 + 4; c++) { add(c, y0 + 1, room); add(c, y0 + 3, room); }
    add(x0 + 1, y0 + 2, room); add(x0 + 4, y0 + 2, room);
    if (gc < 3) { add(x0 + 5, y0 + 2, room); add(x0 + 6, y0 + 2, roomAt(gc + 1, gr)); }
    if (gr < 2) { add(x0 + 2, y0 + 4, room); add(x0 + 2, y0 + 5, roomAt(gc, gr + 1)); }
  });
  return cells;
}

// Parede entre cômodos: viga de madeira escura com vão na porta
// (a casa da soleira atravessa ali, caminho livre).
function Beam({ x1, y1, x2, y2 }: S) {
  return (
    <g>
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#120b05" strokeWidth="18" />
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#38250f" strokeWidth="9" />
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="rgba(255,214,150,.30)" strokeWidth="2.5" />
    </g>
  );
}

function Walls() {
  const parts = [];
  // Paredes verticais entre colunas, vão na fileira da porta.
  for (const gx of [1, 2, 3]) {
    const x = gx * 600;
    for (let gr = 0; gr < 3; gr++) {
      const y0 = gr * 500, doorY = y0 + 250;
      parts.push(
        <Beam key={`v${gx}-${gr}a`} x1={x} y1={y0} x2={x} y2={doorY - 58} />,
        <Beam key={`v${gx}-${gr}b`} x1={x} y1={doorY + 58} x2={x} y2={y0 + 500} />,
      );
    }
  }
  // Paredes horizontais entre fileiras, vão na coluna da porta.
  for (const gy of [1, 2]) {
    const y = gy * 500;
    for (let gc = 0; gc < 4; gc++) {
      const x0 = gc * 600, doorX = x0 + 250;
      parts.push(
        <Beam key={`h${gy}-${gc}a`} x1={x0} y1={y} x2={doorX - 58} y2={y} />,
        <Beam key={`h${gy}-${gc}b`} x1={doorX + 58} y1={y} x2={x0 + 600} y2={y} />,
      );
    }
  }
  return <g>{parts}</g>;
}

export function MansionBoardArt({
  tiles, className, style, slice = false,
}: {
  tiles?: S[];
  className?: string;
  style?: CSSProperties;
  slice?: boolean;
}) {
  const cells = tiles && tiles.length && typeof tiles[0]?.c === "number"
    ? tiles.map((t: S) => ({ c: t.c as number, r: t.r as number, room: t.room as number, off: !!t.off }))
    : boardTileCells().map((t) => ({ ...t, off: false }));
  return (
    <div className={className} style={{ position: "relative", overflow: "hidden", ...style }} aria-hidden>
      <img src={campoImg} alt="" draggable={false}
        style={{
          position: "absolute", inset: 0, width: "100%", height: "100%",
          objectFit: slice ? "cover" : "fill",
        }} />
      <svg viewBox="0 0 2400 1500" aria-hidden
        preserveAspectRatio={slice ? "xMidYMid slice" : "none"}
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}>
        {/* Quadrados marrons embutidos no piso: exatamente as casas
            jogáveis, translúcidos para o cômodo continuar visível. */}
        {cells.map(({ c, r, off }) => {
          const door = c % 6 === 5 || c % 6 === 0 || r % 5 === 4 || r % 5 === 0;
          const x = c * 100, y = r * 100;
          // Casa desligada no editor de casas: quadrado escuro com
          // X vermelho — o peão não pisa nem atravessa por ela.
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
                fill={door ? "rgba(96,62,28,.58)" : "rgba(52,33,15,.60)"}
                stroke="rgba(216,178,84,.60)" strokeWidth="3" />
              <rect x={x + 19} y={y + 19} width="62" height="62" rx="7"
                fill="none" stroke="rgba(255,232,190,.20)" strokeWidth="2.5" />
              <path d={`M${x + 50} ${y + 36} L${x + 64} ${y + 50} L${x + 50} ${y + 64} L${x + 36} ${y + 50} Z`}
                fill="rgba(255,232,190,.16)" />
            </g>
          );
        })}
        <Walls />
        <rect x="7" y="7" width="2386" height="1486" fill="none" stroke="#0f0903" strokeWidth="16" />
        <rect x="16" y="16" width="2368" height="1468" fill="none" stroke="rgba(201,162,39,.85)" strokeWidth="5" />
      </svg>
    </div>
  );
}
