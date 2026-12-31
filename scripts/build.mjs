// Gera o site online (index.html + app.js + app.css + assets.js + assets-audio-1.js + assets-audio-2.js)
// a partir do código em src/. Uso: bun install && bun scripts/build.mjs
import { readFileSync, writeFileSync } from "node:fs";
import tailwind from "bun-plugin-tailwind";

const root = new URL("..", import.meta.url).pathname;

// assets.js: imagens em base64; assets-audio-1/2.js: áudios
// das cenas em base64, separados para publicar/carregar sem
// travar (fontes de texto em assets-src/).
const img = (file, mime) =>
  `data:${mime};base64,` + readFileSync(`${root}assets-src/${file}.base64.txt`, "utf8").replace(/\s/g, "");
writeFileSync(
  `${root}assets.js`,
  "window.__MANSAO_ASSETS=" + JSON.stringify({
    mansao: img("mansao.webp", "image/webp"),
    mapa: img("mapa.jpg", "image/jpeg"),
    detetive: img("detetive.webp", "image/webp"),
    campo: img("campo-iso.webp", "image/webp"),
    votacao: img("votacao-fundo.webp", "image/webp"),
    ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`comodo${i}`, img(`comodo-${i}.webp`, "image/webp")])),
    ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`personagem${i}`, img(`personagem-${i}.webp`, "image/webp")])),
  }) + ";\n",
);
writeFileSync(
  `${root}assets-audio-1.js`,
  "window.__MANSAO_ASSETS=Object.assign(window.__MANSAO_ASSETS||{}," + JSON.stringify({
    audioInicioRodada: img("audio-01-inicio-rodada.mp3", "audio/mpeg"),
    audioVotacaoFinal: img("audio-05-votacao-final.mp3", "audio/mpeg"),
    audioPrisao: img("audio-06-prisao.mp3", "audio/mpeg"),
    audioPistaEncontrada: img("audio-07-pista-encontrada.mp3", "audio/mpeg"),
    audioIntervencao: img("audio-08-intervencao.mp3", "audio/mpeg"),
  }) + ");\n",
);
writeFileSync(
  `${root}assets-audio-2.js`,
  "window.__MANSAO_ASSETS=Object.assign(window.__MANSAO_ASSETS||{}," + JSON.stringify({
    audioVitoriaDetetive: img("audio-09-vitoria-detetive.mp3", "audio/mpeg"),
    audioVitoriaAssassino: img("audio-10-vitoria-assassino.mp3", "audio/mpeg"),
    audioConfrontoEmocao: img("audio-11-confronto-emocao.mp3", "audio/mpeg"),
    audioInterrogacaoEmocao: img("audio-12-interrogacao-emocao.mp3", "audio/mpeg"),
    audioEventoEmocao: img("audio-13-evento-emocao.mp3", "audio/mpeg"),
  }) + ");\n",
);

writeFileSync(
  `${root}assets-audio-3.js`,
  "window.__MANSAO_ASSETS=Object.assign(window.__MANSAO_ASSETS||{}," + JSON.stringify({
    audioBoasVindasAlegre: img("audio-14-boas-vindas-alegre.mp3", "audio/mpeg"),
    audioBoasVindasNarrador1: img("audio-15-boas-vindas-narrador-1.mp3", "audio/mpeg"),
    audioBoasVindasNarrador2: img("audio-16-boas-vindas-narrador-2.mp3", "audio/mpeg"),
    audioBoasVindasNarrador3: img("audio-17-boas-vindas-narrador-3.mp3", "audio/mpeg"),
    audioAlguemIntervindo: img("audio-18-alguem-intervindo.mp3", "audio/mpeg"),
  }) + ");\n",
);

const result = await Bun.build({
  entrypoints: [`${root}src/main.tsx`],
  outdir: root,
  naming: "app.[ext]",
  minify: true,
  target: "browser",
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [tailwind],
});
if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}
console.log("build ok:", result.outputs.map((o) => o.path.split("/").pop()).join(", "));
