// Imagens do jogo (mapa oficial da mansão, salão e Detetive).
// Elas viajam em assets.js como texto base64 (o repositório foi
// enviado por uma rota que só aceita arquivos de texto) e são
// carregadas antes do app.js pelo index.html. As fontes em base64
// ficam em assets-src/ e scripts/build.mjs gera o assets.js.
type Assets = { mansao: string; mapa: string; detetive: string; campo: string; votacao: string; [k: string]: string };
const assets = (globalThis as { __MANSAO_ASSETS?: Assets }).__MANSAO_ASSETS;
export const mansaoImg = assets?.mansao ?? "";
export const mapaImg = assets?.mapa ?? "";
export const detetiveImg = assets?.detetive ?? "";
export const campoImg = assets?.campo ?? "";

// Cômodos separados da arte deitada (peça por peça, editor de cômodos).
export const roomImgs: string[] = Array.from({ length: 12 }, (_, i) => assets?.[`comodo${i}`] ?? "");

// Os 10 personagens realistas, um de cada personalidade.
export const characterImgs: string[] = Array.from({ length: 10 }, (_, i) => assets?.[`personagem${i}`] ?? "");

// Arte da votação final: Detetive de costas olhando a fileira.
export const votacaoImg = assets?.votacao ?? "";
