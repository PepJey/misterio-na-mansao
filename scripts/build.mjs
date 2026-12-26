// Gera o site online (index.html + app.js + app.css + assets.js)
// a partir do código em src/. Uso: bun install && bun scripts/build.mjs
import { readFileSync, writeFileSync } from "node:fs";
import tailwind from "bun-plugin-tailwind";

const root = new URL("..", import.meta.url).pathname;

// assets.js: imagens em base64 (fontes de texto em assets-src/)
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
