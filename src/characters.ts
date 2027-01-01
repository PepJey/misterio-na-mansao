// Os 10 personagens realistas noir (Yuri): um de cada
// personalidade, usados no confronto frente a frente, no canto
// reagindo com as expressões e na lista de jogadores.
import { characterImgs, detetiveImg as detetive } from "./assets";
const [p0, p1, p2, p3, p4, p5, p6, p7, p8, p9] = characterImgs;

export const CHARACTER_IMGS: Record<string, string> = {
  "A Viúva Elegante": p0,
  "O Mordomo Fiel": p1,
  "A Jornalista Curiosa": p2,
  "O Médico da Família": p3,
  "O Herdeiro Arrogante": p4,
  "A Governanta Silenciosa": p5,
  "O Padre Visitante": p6,
  "A Atriz Famosa": p7,
  "A Herdeira Rebelde": p8,
  "O Sobrinho Ambicioso": p9,
  "O Detetive": detetive,
  "A Detetive": detetive,
  // Personalidades de versões antigas caem na mais parecida.
  "A Cantora de Ópera": p7,
  "O Jardineiro Calado": p1,
  "A Faxineira Observadora": p5,
  "O Cozinheiro da Casa": p3,
};

export const characterImg = (personality: string | null | undefined): string =>
  (personality && CHARACTER_IMGS[personality]) || "";
