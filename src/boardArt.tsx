// Campo novo da mansão (Yuri: "refaça o desenho do campo de uma
// forma realista... cujo os quadrados funcionem certinho").
// Desenho deitado 24 x 15 casas, cômodos mobiliados vistos de cima
// e o caminho de quadrados marrons desenhado exatamente nas casas
// jogáveis do motor (engine.ts): anel por dentro de cada cômodo
// contornando os móveis + soleiras nas portas. O quadrado que se
// vê é o quadrado onde o peão pisa — alinhado por construção.
import type { CSSProperties } from "react";

/* eslint-disable @typescript-eslint/no-explicit-any */
type S = any;

// Mesma grade do motor: posição de cada cômodo (coluna, linha) na
// grade de cômodos 4 x 3, na ordem de ROOMS.
const ROOM_GRID: [number, number][] = [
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

const FLOORS = [
  "#6b4a2c", "#7a5636", "#5d4128", // Biblioteca, Piano, Escritório
  "#5e2f26", "#8a7a5e", "#6e5138", // Sala Vermelha, Hall, Quarto
  "#9a8a72", "#7d8471", "#7fa3a0", // Cozinha, Pátio, Banheiro
  "#71563a", "#66452c", "#5f7a52", // Sala de Estar, Sala de Jantar, Estufa
];
const RUGS = [
  "#3d4a6b", "#7a2430", "#44503c", "#8c2f2f", "#8c2f2f", "#5b4a72",
  "#a8895a", "#6b7a5e", "#4a6b72", "#7a5a34", "#6b3434", "#7a9a6b",
];

function Shadow({ x, y, w, h, rx = 12 }: S) {
  return <rect x={x + 7} y={y + 10} width={w} height={h} rx={rx} fill="rgba(0,0,0,.32)" />;
}
function Books({ x, y, w, vertical = false }: S) {
  const colors = ["#8c2f2f", "#2f4a8c", "#2e6b4a", "#c9a227", "#6b3434", "#44503c", "#7a4a8c", "#a85a2a"];
  const n = Math.floor((vertical ? w : w) / 16);
  return (
    <g>
      {Array.from({ length: n }, (_, i) => (
        <rect key={i} x={vertical ? x : x + i * 16} y={vertical ? y + i * 16 : y}
          width={vertical ? 44 : 12} height={vertical ? 12 : 44}
          fill={colors[i % colors.length]} stroke="rgba(0,0,0,.35)" strokeWidth="1.5" rx="2" />
      ))}
    </g>
  );
}
function Plant({ x, y, s = 1 }: S) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <ellipse cx="4" cy="26" rx="30" ry="9" fill="rgba(0,0,0,.3)" />
      <path d="M-18 8 L18 8 L12 34 L-12 34 Z" fill="#9a5638" stroke="#6b3a24" strokeWidth="3" />
      {[-26, -13, 0, 13, 26].map((a) => (
        <path key={a} d={`M0 8 Q ${a} -22 ${a * 1.5} -40`} fill="none" stroke="#2e6b3a" strokeWidth="7" strokeLinecap="round" />
      ))}
      {[-30, -8, 16, 34].map((a) => (
        <circle key={a} cx={a} cy={-34 - Math.abs(a) / 3} r="11" fill="#3d8a4a" stroke="#256b34" strokeWidth="2" />
      ))}
    </g>
  );
}
function Lamp({ x, y }: S) {
  return (
    <g>
      <circle cx={x} cy={y} r="46" fill="url(#lampGlow)" />
      <circle cx={x} cy={y} r="13" fill="#ffd94d" stroke="#c9a227" strokeWidth="4" />
      <circle cx={x} cy={y} r="5" fill="#fff3c4" />
    </g>
  );
}
function Sofa({ x, y, w, color, flip = false }: S) {
  return (
    <g transform={`translate(${x} ${y}) ${flip ? "scale(1 -1)" : ""}`}>
      <Shadow x={0} y={0} w={w} h={86} rx={18} />
      <rect x="0" y="0" width={w} height="86" rx="18" fill={color} stroke="rgba(0,0,0,.45)" strokeWidth="4" />
      <rect x="8" y="8" width={w - 16} height="30" rx="12" fill="rgba(255,255,255,.14)" />
      {[0.33, 0.66].map((f) => (
        <line key={f} x1={w * f} y1="42" x2={w * f} y2="80" stroke="rgba(0,0,0,.35)" strokeWidth="4" />
      ))}
      <rect x="-4" y="18" width="26" height="62" rx="12" fill={color} stroke="rgba(0,0,0,.45)" strokeWidth="4" />
      <rect x={w - 22} y="18" width="26" height="62" rx="12" fill={color} stroke="rgba(0,0,0,.45)" strokeWidth="4" />
    </g>
  );
}

// Móveis de cada cômodo, em coordenadas locais 600 x 500. O centro
// (x 200–400, y 200–300) e as margens junto às paredes recebem os
// móveis; o anel de casas marrons passa livre em volta.
function Furniture({ room }: { room: number }) {
  switch (room) {
    case 0: // Biblioteca
      return (<g>
        <rect x="16" y="12" width="568" height="66" fill="#4a3018" stroke="#2e1c0c" strokeWidth="5" />
        <Books x={30} y={22} w={540} />
        <rect x="12" y="110" width="62" height="280" fill="#4a3018" stroke="#2e1c0c" strokeWidth="5" />
        <Books x={20} y={122} w={256} vertical />
        <Shadow x={212} y={208} w={176} h={84} />
        <rect x="212" y="208" width="176" height="84" rx="10" fill="#5d3d20" stroke="#38240f" strokeWidth="5" />
        <rect x="238" y="228" width="52" height="38" rx="4" fill="#efe3c8" transform="rotate(-6 264 247)" />
        <rect x="306" y="224" width="40" height="30" rx="3" fill="#8c2f2f" transform="rotate(8 326 239)" />
        <Lamp x={368} y={232} />
        <circle cx="520" cy="430" r="34" fill="#3d4a6b" stroke="#26304a" strokeWidth="6" />
        <Plant x={540} y={130} s={0.9} />
      </g>);
    case 1: // Salão do Piano
      return (<g>
        <path d="M18 14 H582 V64 H18 Z" fill="#5e2430" />
        {[60, 150, 240, 330, 420, 510].map((x) => (
          <path key={x} d={`M${x} 14 q14 26 0 50`} fill="none" stroke="rgba(0,0,0,.4)" strokeWidth="7" />
        ))}
        <Shadow x={196} y={196} w={210} h={104} rx={40} />
        <path d="M206 296 V214 q0-14 18-14 h92 q84 0 84 48 q0 34-52 42 l-22 6 Z"
          fill="#14100e" stroke="#000" strokeWidth="5" />
        <rect x="212" y="206" width="120" height="20" fill="#f5ecd2" stroke="#999" strokeWidth="2" />
        {Array.from({ length: 15 }, (_, i) => (
          <rect key={i} x={216 + i * 8} y="206" width="4" height="12" fill="#14100e" />
        ))}
        <circle cx="356" cy="238" r="17" fill="none" stroke="#c9a227" strokeWidth="4" />
        <Lamp x={84} y={430} /><Lamp x={516} y={430} />
        <circle cx="92" cy="150" r="26" fill="#7a2430" stroke="#4a141e" strokeWidth="6" />
        <circle cx="508" cy="150" r="26" fill="#7a2430" stroke="#4a141e" strokeWidth="6" />
      </g>);
    case 2: // Escritório
      return (<g>
        <rect x="520" y="110" width="64" height="280" fill="#4a3018" stroke="#2e1c0c" strokeWidth="5" />
        <Books x={530} y={122} w={256} vertical />
        {[30, 130, 330, 430].map((x) => (
          <g key={x}>
            <rect x={x} y="14" width="86" height="60" rx="6" fill="#5d4a34" stroke="#382a1a" strokeWidth="4" />
            <line x1={x + 10} y1="34" x2={x + 76} y2="34" stroke="rgba(0,0,0,.4)" strokeWidth="4" />
            <line x1={x + 10} y1="54" x2={x + 76} y2="54" stroke="rgba(0,0,0,.4)" strokeWidth="4" />
          </g>
        ))}
        <Shadow x={204} y={204} w={192} h={92} />
        <rect x="204" y="204" width="192" height="92" rx="10" fill="#4a3018" stroke="#2e1c0c" strokeWidth="5" />
        <rect x="262" y="222" width="76" height="54" rx="4" fill="#efe3c8" transform="rotate(-3 300 249)" />
        <Lamp x={232} y={230} />
        <circle cx="368" cy="262" r="17" fill="#2f6b8c" stroke="#c9a227" strokeWidth="4" />
        <circle cx="92" cy="432" r="32" fill="#44503c" stroke="#2c3626" strokeWidth="6" />
      </g>);
    case 3: // Sala Vermelha
      return (<g>
        <rect x="10" y="150" width="70" height="200" fill="#6b4a3a" stroke="#45301f" strokeWidth="5" />
        <rect x="24" y="205" width="44" height="90" rx="20" fill="#2a1408" />
        <path d="M46 282 q-20-34 0-58 q20 24 0 58" fill="#e07a2a" />
        <path d="M46 282 q-11-20 0-34 q11 14 0 34" fill="#ffd94d" />
        <circle cx="46" cy="250" r="60" fill="url(#lampGlow)" />
        {[90, 250, 410].map((x) => (
          <g key={x}>
            <rect x={x} y="16" width="100" height="58" fill="#c9a227" stroke="#8a6d1f" strokeWidth="5" />
            <rect x={x + 9} y="25" width="82" height="40" fill="#3d4a6b" />
          </g>
        ))}
        <Sofa x={206} y={206} w={188} color="#8c2f2f" />
        <circle cx="520" cy="140" r="28" fill="#a83a3a" stroke="#5e1e1e" strokeWidth="6" />
        <Lamp x={528} y={428} />
      </g>);
    case 4: // Hall da Escada
      return (<g>
        {Array.from({ length: 6 }, (_, i) => (
          <rect key={i} x={356 + i * 8} y={14 + i * 13} width={228 - i * 16} height="13"
            fill={i % 2 ? "#9a8a72" : "#b3a284"} stroke="#6b5c44" strokeWidth="2" />
        ))}
        <line x1="356" y1="92" x2="584" y2="20" stroke="#c9a227" strokeWidth="7" strokeLinecap="round" />
        <rect x="252" y="196" width="96" height="108" fill="#8c2f2f" stroke="#c9a227" strokeWidth="4" />
        <circle cx="300" cy="250" r="52" fill="url(#lampGlow)" />
        <circle cx="300" cy="250" r="24" fill="none" stroke="#c9a227" strokeWidth="6" />
        {[0, 60, 120, 180, 240, 300].map((a) => (
          <circle key={a} cx={300 + 24 * Math.cos((a * Math.PI) / 180)}
            cy={250 + 24 * Math.sin((a * Math.PI) / 180)} r="6" fill="#ffd94d" />
        ))}
        {[[52, 52], [548, 448], [52, 448]].map(([x, y]) => (
          <g key={`${x}-${y}`}>
            <circle cx={x} cy={y} r="30" fill="#b3a284" stroke="#6b5c44" strokeWidth="6" />
            <circle cx={x} cy={y} r="17" fill="#9a8a72" />
          </g>
        ))}
        <Plant x={92} y={150} s={0.85} />
      </g>);
    case 5: // Quarto Principal
      return (<g>
        <rect x="516" y="100" width="70" height="300" fill="#4a3018" stroke="#2e1c0c" strokeWidth="5" />
        {[150, 250, 350].map((y) => (
          <line key={y} x1="522" y1={y} x2="580" y2={y} stroke="rgba(0,0,0,.45)" strokeWidth="4" />
        ))}
        <Shadow x={202} y={202} w={196} h={96} rx={16} />
        <rect x="202" y="202" width="196" height="96" rx="16" fill="#efe6d4" stroke="#b8a888" strokeWidth="5" />
        <rect x="202" y="202" width="52" height="96" rx="16" fill="#5d3d20" />
        <rect x="262" y="212" width="56" height="34" rx="12" fill="#fffaf0" stroke="#d8cbb0" strokeWidth="3" />
        <rect x="262" y="254" width="56" height="34" rx="12" fill="#fffaf0" stroke="#d8cbb0" strokeWidth="3" />
        <path d="M326 202 h56 a16 16 0 0 1 16 16 v64 a16 16 0 0 1 -16 16 h-56 Z" fill="#5b4a72" />
        <path d="M326 202 q14 48 0 96" fill="none" stroke="#c9a227" strokeWidth="5" />
        <rect x="30" y="16" width="180" height="58" rx="8" fill="#5d3d20" stroke="#38240f" strokeWidth="4" />
        <Lamp x={70} y={140} /><Lamp x={70} y={360} />
        <Plant x={540} y={60} s={0.8} />
      </g>);
    case 6: // Cozinha
      return (<g>
        <rect x="14" y="12" width="572" height="66" fill="#8a7a62" stroke="#5d5040" strokeWidth="5" />
        <rect x="60" y="22" width="110" height="46" rx="8" fill="#3a3a3a" />
        {[[88, 36], [142, 36], [88, 56], [142, 56]].map(([x, y]) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r="12" fill="#141414" stroke="#666" strokeWidth="3" />
        ))}
        <rect x="300" y="24" width="110" height="42" rx="10" fill="#b8c4c4" stroke="#7a8a8a" strokeWidth="4" />
        <rect x="486" y="18" width="84" height="54" rx="8" fill="#d8dde0" stroke="#9aa4a8" strokeWidth="4" />
        <rect x="12" y="110" width="64" height="280" fill="#8a7a62" stroke="#5d5040" strokeWidth="5" />
        <Shadow x={208} y={210} w={184} h={80} />
        <rect x="208" y="210" width="184" height="80" rx="12" fill="#a8895a" stroke="#6b5432" strokeWidth="5" />
        <circle cx="262" cy="250" r="20" fill="#e07a2a" stroke="#a85a1e" strokeWidth="4" />
        <circle cx="338" cy="250" r="16" fill="#8c2f2f" stroke="#5e1e1e" strokeWidth="4" />
        {[238, 300, 362].map((x) => (
          <circle key={x} cx={x} cy="322" r="17" fill="#6b4a2c" stroke="#45301a" strokeWidth="4" />
        ))}
        <Plant x={536} y={428} s={0.85} />
      </g>);
    case 7: // Pátio da Fonte
      return (<g>
        <circle cx="300" cy="250" r="86" fill="rgba(0,0,0,.25)" />
        <circle cx="300" cy="244" r="84" fill="#9aa4a0" stroke="#6b7672" strokeWidth="7" />
        <circle cx="300" cy="244" r="64" fill="#3d7a9c" stroke="#2c5a76" strokeWidth="5" />
        <circle cx="300" cy="244" r="30" fill="#5aa8c9" />
        <circle cx="300" cy="244" r="13" fill="#bfe6f5" stroke="#7ab8d4" strokeWidth="4" />
        {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
          <path key={a} d={`M300 244 q ${34 * Math.cos((a * Math.PI) / 180)} ${-30 + 20 * Math.sin((a * Math.PI) / 180)} ${56 * Math.cos((a * Math.PI) / 180)} ${44 * Math.sin((a * Math.PI) / 180)}`}
            fill="none" stroke="rgba(191,230,245,.8)" strokeWidth="4" strokeLinecap="round" />
        ))}
        <Plant x={66} y={76} /><Plant x={534} y={76} />
        <Plant x={66} y={404} /><Plant x={534} y={404} />
        {[70, 170, 270, 370, 470].map((x) => (
          <g key={x}>
            <path d={`M${x} 8 q50 34 100 0`} fill="none" stroke="rgba(0,0,0,.5)" strokeWidth="3" />
            <circle cx={x + 50} cy="30" r="7" fill="#ffd94d" />
          </g>
        ))}
        <rect x="30" y="228" width="52" height="44" rx="8" fill="#6b4a2c" stroke="#45301a" strokeWidth="4" />
        <rect x="518" y="228" width="52" height="44" rx="8" fill="#6b4a2c" stroke="#45301a" strokeWidth="4" />
      </g>);
    case 8: // Banheiro
      return (<g>
        <rect x="30" y="14" width="260" height="62" rx="10" fill="#dfe8e6" stroke="#9ab3b0" strokeWidth="5" />
        {[95, 225].map((x) => (
          <g key={x}>
            <ellipse cx={x} cy="45" rx="34" ry="20" fill="#fff" stroke="#9ab3b0" strokeWidth="4" />
            <circle cx={x} cy="45" r="6" fill="#7a8a8a" />
          </g>
        ))}
        <rect x="356" y="14" width="150" height="62" fill="#bfe0e8" stroke="#7ab8c9" strokeWidth="5" />
        <Shadow x={204} y={204} w={192} h={92} rx={42} />
        <rect x="204" y="204" width="192" height="92" rx="42" fill="#f4f8f8" stroke="#9ab3b0" strokeWidth="6" />
        <rect x="222" y="218" width="156" height="64" rx="32" fill="#7ac9d9" />
        {[250, 300, 348].map((x) => (
          <circle key={x} cx={x} cy="250" r="11" fill="rgba(255,255,255,.75)" />
        ))}
        <g>
          <rect x="522" y="196" width="56" height="34" rx="8" fill="#f4f8f8" stroke="#9ab3b0" strokeWidth="4" />
          <ellipse cx="550" cy="262" rx="27" ry="36" fill="#f4f8f8" stroke="#9ab3b0" strokeWidth="5" />
          <ellipse cx="550" cy="262" rx="15" ry="23" fill="#bfe0e8" />
        </g>
        <Plant x={70} y={420} s={0.85} />
        <rect x="420" y="416" width="130" height="52" rx="10" fill="#4a6b72" stroke="#2e464c" strokeWidth="4" />
      </g>);
    case 9: // Sala de Estar
      return (<g>
        <Sofa x={206} y={202} w={188} color="#7a5a34" />
        <rect x="246" y="300" width="108" height="0" fill="none" />
        <rect x="170" y="414" width="260" height="58" rx="8" fill="#2e2014" stroke="#1a1208" strokeWidth="5" />
        <rect x="196" y="424" width="208" height="38" rx="5" fill="#1c2c3d" stroke="#3d5a76" strokeWidth="3" />
        <path d="M216 456 L300 428 L384 456" fill="none" stroke="rgba(122,201,217,.6)" strokeWidth="5" />
        <Lamp x={76} y={140} />
        <Plant x={530} y={120} />
        <circle cx="92" cy="360" r="28" fill="#8a6a42" stroke="#5d4526" strokeWidth="6" />
        <rect x="440" y="16" width="130" height="58" fill="#c9a227" stroke="#8a6d1f" strokeWidth="5" />
        <rect x="449" y="25" width="112" height="40" fill="#6b7a5e" />
      </g>);
    case 10: // Sala de Jantar
      return (<g>
        <rect x="120" y="416" width="360" height="58" rx="8" fill="#4a3018" stroke="#2e1c0c" strokeWidth="5" />
        {[180, 300, 420].map((x) => (
          <circle key={x} cx={x} cy="445" r="15" fill="#efe3c8" stroke="#c9a227" strokeWidth="4" />
        ))}
        <Shadow x={198} y={206} w={204} h={88} rx={44} />
        <rect x="198" y="206" width="204" height="88" rx="44" fill="#5d3d20" stroke="#38240f" strokeWidth="5" />
        <rect x="216" y="220" width="168" height="60" rx="30" fill="#efe3c8" />
        {[252, 300, 348].map((x) => (
          <g key={x}>
            <circle cx={x} cy="250" r="17" fill="#fff" stroke="#c9a227" strokeWidth="3" />
            <circle cx={x} cy="250" r="8" fill="#a85a2a" />
          </g>
        ))}
        <circle cx="168" cy="250" r="22" fill="#6b3434" stroke="#45301a" strokeWidth="5" />
        <circle cx="432" cy="250" r="22" fill="#6b3434" stroke="#45301a" strokeWidth="5" />
        <Lamp x={300} y={250} />
        {[70, 470].map((x) => (
          <g key={x}>
            <rect x={x} y="16" width="86" height="56" fill="#c9a227" stroke="#8a6d1f" strokeWidth="5" />
            <rect x={x + 8} y="24" width="70" height="40" fill="#7a4a3a" />
          </g>
        ))}
      </g>);
    case 11: // Estufa
      return (<g>
        <rect x="14" y="12" width="572" height="62" rx="10" fill="#4a5d3a" stroke="#32402a" strokeWidth="5" />
        {[80, 190, 300, 410, 510].map((x) => <Plant key={x} x={x} y={6} s={0.72} />)}
        <rect x="12" y="120" width="62" height="260" rx="10" fill="#4a5d3a" stroke="#32402a" strokeWidth="5" />
        {[170, 250, 330].map((y) => <Plant key={y} x={43} y={y - 30} s={0.66} />)}
        <Shadow x={204} y={210} w={192} h={80} />
        <rect x="204" y="210" width="192" height="80" rx="10" fill="#6b4a2c" stroke="#45301a" strokeWidth="5" />
        {[248, 300, 352].map((x) => <Plant key={x} x={x} y={222} s={0.8} />)}
        <Plant x={530} y={400} /><Plant x={76} y={400} s={0.9} />
        {[-300, -100, 100, 300, 500].map((x) => (
          <line key={x} x1={x} y1="500" x2={x + 300} y2="0" stroke="rgba(191,230,245,.22)" strokeWidth="9" />
        ))}
      </g>);
    default:
      return null;
  }
}

function Walls({ gc, gr }: { gc: number; gr: number }) {
  const x = gc * 600, y = gr * 500;
  const seg = (x1: number, y1: number, x2: number, y2: number, key: string) => (
    <g key={key}>
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#241708" strokeWidth="20" strokeLinecap="square" />
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#4a3420" strokeWidth="11" strokeLinecap="square" />
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="rgba(255,220,160,.28)" strokeWidth="3" strokeLinecap="square" />
    </g>
  );
  const parts = [];
  // Parede de cima (porta em x+200..300 quando há cômodo acima)
  if (gr > 0) {
    parts.push(seg(x, y, x + 196, y, "t1"), seg(x + 304, y, x + 600, y, "t2"));
  } else parts.push(seg(x, y, x + 600, y, "t"));
  if (gr < 2) {
    parts.push(seg(x, y + 500, x + 196, y + 500, "b1"), seg(x + 304, y + 500, x + 600, y + 500, "b2"));
  } else parts.push(seg(x, y + 500, x + 600, y + 500, "b"));
  if (gc > 0) {
    parts.push(seg(x, y, x, y + 196, "l1"), seg(x, y + 304, x, y + 500, "l2"));
  } else parts.push(seg(x, y, x, y + 500, "l"));
  if (gc < 3) {
    parts.push(seg(x + 600, y, x + 600, y + 196, "r1"), seg(x + 600, y + 304, x + 600, y + 500, "r2"));
  } else parts.push(seg(x + 600, y, x + 600, y + 500, "r"));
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
    ? tiles.map((t: S) => ({ c: t.c as number, r: t.r as number, room: t.room as number }))
    : boardTileCells();
  return (
    <svg viewBox="0 0 2400 1500" className={className} style={style} aria-hidden
      preserveAspectRatio={slice ? "xMidYMid slice" : "xMidYMid meet"}>
      <defs>
        <pattern id="planks" width="150" height="50" patternUnits="userSpaceOnUse">
          <rect width="150" height="50" fill="none" />
          <line x1="0" y1="0" x2="150" y2="0" stroke="rgba(0,0,0,.28)" strokeWidth="3" />
          <line x1="0" y1="25" x2="150" y2="25" stroke="rgba(255,230,190,.10)" strokeWidth="2" />
          <line x1="75" y1="0" x2="75" y2="50" stroke="rgba(0,0,0,.20)" strokeWidth="3" />
        </pattern>
        <pattern id="checker" width="100" height="100" patternUnits="userSpaceOnUse">
          <rect width="100" height="100" fill="rgba(255,255,255,.13)" />
          <rect width="50" height="50" fill="rgba(0,0,0,.16)" />
          <rect x="50" y="50" width="50" height="50" fill="rgba(0,0,0,.16)" />
        </pattern>
        <pattern id="stone" width="100" height="100" patternUnits="userSpaceOnUse">
          <rect width="100" height="100" fill="none" stroke="rgba(0,0,0,.30)" strokeWidth="4" />
          <circle cx="28" cy="34" r="7" fill="rgba(255,255,255,.12)" />
          <circle cx="72" cy="74" r="9" fill="rgba(0,0,0,.14)" />
        </pattern>
        <linearGradient id="tileBrown" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#8a5a34" />
          <stop offset="0.55" stopColor="#6e4525" />
          <stop offset="1" stopColor="#54331a" />
        </linearGradient>
        <linearGradient id="tileDoor" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#a87a48" />
          <stop offset="1" stopColor="#7a5430" />
        </linearGradient>
        <radialGradient id="lampGlow">
          <stop offset="0" stopColor="rgba(255,217,77,.55)" />
          <stop offset="1" stopColor="rgba(255,217,77,0)" />
        </radialGradient>
        <radialGradient id="vignette" cx="0.5" cy="0.46" r="0.78">
          <stop offset="0.62" stopColor="rgba(0,0,0,0)" />
          <stop offset="1" stopColor="rgba(0,0,0,.42)" />
        </radialGradient>
      </defs>

      {/* Chão de cada cômodo + tapete */}
      {ROOM_GRID.map(([gc, gr], room) => (
        <g key={room}>
          <rect x={gc * 600} y={gr * 500} width="600" height="500" fill={FLOORS[room]} />
          <rect x={gc * 600} y={gr * 500} width="600" height="500"
            fill={room === 6 || room === 8 || room === 4 ? "url(#checker)"
              : room === 7 || room === 11 ? "url(#stone)" : "url(#planks)"} />
          <rect x={gc * 600 + 128} y={gr * 500 + 128} width="344" height="244" rx="26"
            fill={RUGS[room]} opacity="0.82" stroke="rgba(201,162,39,.75)" strokeWidth="6" />
          <rect x={gc * 600 + 146} y={gr * 500 + 146} width="308" height="208" rx="20"
            fill="none" stroke="rgba(255,240,210,.35)" strokeWidth="4" />
        </g>
      ))}

      {/* Móveis */}
      {ROOM_GRID.map(([gc, gr], room) => (
        <g key={room} transform={`translate(${gc * 600} ${gr * 500})`}>
          <Furniture room={room} />
        </g>
      ))}

      {/* Quadrados marrons: exatamente as casas jogáveis */}
      {cells.map(({ c, r }) => {
        const door = c % 6 === 5 || c % 6 === 0 || r % 5 === 4 || r % 5 === 0;
        return (
          <g key={`${c}-${r}`}>
            <rect x={c * 100 + 5} y={r * 100 + 8} width="90" height="90" rx="12" fill="rgba(0,0,0,.35)" />
            <rect x={c * 100 + 5} y={r * 100 + 5} width="90" height="90" rx="12"
              fill={door ? "url(#tileDoor)" : "url(#tileBrown)"}
              stroke="#38220e" strokeWidth="4" />
            <rect x={c * 100 + 16} y={r * 100 + 16} width="68" height="68" rx="9"
              fill="none" stroke="rgba(255,224,170,.38)" strokeWidth="3" />
            <path d={`M${c * 100 + 50} ${r * 100 + 34} L${c * 100 + 66} ${r * 100 + 50} L${c * 100 + 50} ${r * 100 + 66} L${c * 100 + 34} ${r * 100 + 50} Z`}
              fill="rgba(255,224,170,.20)" />
          </g>
        );
      })}

      {/* Paredes com vão nas portas + folha da porta aberta */}
      {ROOM_GRID.map(([gc, gr], room) => (
        <Walls key={room} gc={gc} gr={gr} />
      ))}
      {ROOM_GRID.map(([gc, gr], room) => (
        <g key={`door-${room}`} stroke="#5d3d20" strokeWidth="10" strokeLinecap="round">
          {gc < 3 && (
            <g>
              <line x1={(gc + 1) * 600} y1={gr * 500 + 200} x2={(gc + 1) * 600 - 74} y2={gr * 500 + 262} />
              <path d={`M${(gc + 1) * 600 - 74} ${gr * 500 + 262} A 88 88 0 0 1 ${(gc + 1) * 600} ${gr * 500 + 300}`}
                fill="none" stroke="rgba(255,240,210,.35)" strokeWidth="4" strokeDasharray="8 8" />
            </g>
          )}
          {gr < 2 && (
            <g>
              <line x1={gc * 600 + 200} y1={(gr + 1) * 500} x2={gc * 600 + 262} y2={(gr + 1) * 500 - 74} />
              <path d={`M${gc * 600 + 262} ${(gr + 1) * 500 - 74} A 88 88 0 0 1 ${gc * 600 + 300} ${(gr + 1) * 500}`}
                fill="none" stroke="rgba(255,240,210,.35)" strokeWidth="4" strokeDasharray="8 8" />
            </g>
          )}
        </g>
      ))}

      {/* Luz quente + vinheta */}
      {ROOM_GRID.map(([gc, gr], room) => (
        <circle key={room} cx={gc * 600 + 300} cy={gr * 500 + 250} r="330" fill="url(#lampGlow)" opacity="0.35" />
      ))}
      <rect width="2400" height="1500" fill="url(#vignette)" />
      <rect x="6" y="6" width="2388" height="1488" fill="none" stroke="#c9a227" strokeWidth="10" />
    </svg>
  );
}
