import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const index = read("app/index.html");

test("rotas /tv e /music sao geradas do index principal com base", () => {
  const expected = index.replace("<head>",
    '<head>\n  <!-- Gerado por scripts/sync-version.mjs a partir de app/index.html. Não editar. -->\n  <base href="../">');
  for (const route of ["tv", "music"])
    assert.equal(read(`app/${route}/index.html`), expected, route);
  const sync = read("scripts/sync-version.mjs");
  assert.match(sync, /app\/\$\{route\}\//);
  assert.match(sync, /<base href="\.\.\/">/);
});

test("hash URLs mantidas, TV bloqueado redireciona p/ Music, sw na raiz", () => {
  const shell = read("app/shared/shell.js");
  const router = read("app/shared/router.js");
  // Rotas vivem no hash (#/tv/..., #/music/...), sem reescrever
  // o pathname para /tv ou /music.
  assert.doesNotMatch(shell, /replaceState\(null, "", "\/" \+ v\)/);
  assert.doesNotMatch(shell, /new URL\("\.\.\/" \+ v, SHELL_URL\)\.pathname/);
  assert.match(router, /"#\/music\/musica\/" \+ enc\(videoId\)/);
  assert.match(router, /if \(!route\) return "#\/tv";/);
  assert.match(shell, /router\(\)\?\.parse\(location\.hash\)/);
  // TV bloqueado ("Em breve"): alternador e qualquer pedido de
  // TV caem no Music; excecao so Sobre/privacidade (aboutOnly).
  assert.match(shell, /const TV_ENABLED = false;/);
  assert.match(shell, /toast\?\.\("Moov TV em breve"\)/);
  assert.match(shell, /if \(v === "tv" && !TV_ENABLED && !opts\.aboutOnly\) \{\s*v = "music";/);
  assert.match(shell, /if \(b\.dataset\.moov === "tv" && !TV_ENABLED\) \{ tvSoon\(\); return; \}/);
  // Link direto do TV: Music atras, Social/Perfil/login por cima.
  assert.match(shell, /initialRoute\?\.app === "tv" && !TV_ENABLED/);
  assert.match(shell, /router\(\)\.replace\(homeRoute\("music"\)/);
  // Service worker registrado na raiz do app (../sw.js da casca).
  assert.match(shell, /register\(new URL\("\.\.\/sw\.js", SHELL_URL\)\.href\)/);
  assert.match(read("app/app.js"),
    /register\(new URL\("sw\.js", import\.meta\.url\)\.href\)/);
});

test("service worker precarrega as rotas e trata a navegacao delas", () => {
  const sw = read("app/sw.js");
  assert.match(sw, /"tv\/index\.html"/);
  assert.match(sw, /"music\/index\.html"/);
  assert.match(sw, /rel === "tv\/"/);
  assert.match(sw, /rel === "music\/"/);
});

test("servidor do PC serve /tv e /music com ou sem barra", () => {
  const main = read("src-tauri/src/main.rs");
  assert.match(main, /"\/tv" \| "\/tv\/" => path = "\/tv\/index\.html"/);
  assert.match(main, /"\/music" \| "\/music\/" => path = "\/music\/index\.html"/);
});
