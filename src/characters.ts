// Os 10 personagens realistas noir (Yuri): um de cada
// personalidade. No site oficial as imagens viajam em
// assets.js (base64), como as outras artes do jogo.
import { characterImgs, detetiveImg } from "./assets";

export const CHARACTER_IMGS: Record<string, string> = {
  "A Viúva Elegante": characterImgs[0],
  "O Mordomo Fiel": characterImgs[1],
  "A Jornalista Curiosa": characterImgs[2],
  "O Médico da Família": characterImgs[3],
  "O Herdeiro Arrogante": characterImgs[4],
  "A Governanta Silenciosa": characterImgs[5],
  "O Padre Visitante": characterImgs[6],
  "A Atriz Famosa": characterImgs[7],
  "A Herdeira Rebelde": characterImgs[8],
  "O Sobrinho Ambicioso": characterImgs[9],
  "O Detetive": detetiveImg,
  "A Detetive": detetiveImg,
  // Personalidades de versões antigas caem na mais parecida.
  "A Cantora de Ópera": characterImgs[7],
  "O Jardineiro Calado": characterImgs[1],
  "A Faxineira Observadora": characterImgs[5],
  "O Cozinheiro da Casa": characterImgs[3],
};

export const characterImg = (personality: string | null | undefined): string =>
  (personality && CHARACTER_IMGS[personality]) || "";
