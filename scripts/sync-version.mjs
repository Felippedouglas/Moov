// Versão exibida sempre igual à do package.json: gera app/version.js
// e o nome do cache do service worker. Roda no pretest e no cap sync.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
writeFileSync(new URL("../app/version.js", import.meta.url),
  `// Gerado por scripts/sync-version.mjs a partir do package.json. Não editar.\nexport const MUUX_VERSION = "${version}";\n`);
const swUrl = new URL("../app/sw.js", import.meta.url);
writeFileSync(swUrl, readFileSync(swUrl, "utf8").replace(/const CACHE = "muux-[^"]+";/, `const CACHE = "muux-${version}";`));

// Rotas /tv e /music: páginas geradas do index principal, com
// <base> para os caminhos relativos resolverem na raiz do app
// (vale também em subcaminho, ex.: /Moov/tv). Gerar aqui evita
// cópias manuais dessincronizadas; teste confere a igualdade.
const indexHtml = readFileSync(new URL("../app/index.html", import.meta.url), "utf8");
for (const route of ["tv", "music"]) {
  const dir = new URL(`../app/${route}/`, import.meta.url);
  mkdirSync(dir, { recursive: true });
  writeFileSync(new URL("index.html", dir),
    indexHtml.replace("<head>",
      '<head>\n  <!-- Gerado por scripts/sync-version.mjs a partir de app/index.html. Não editar. -->\n  <base href="../">'));
}
