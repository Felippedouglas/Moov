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

test("casca mantem a rota no subcaminho e registra o sw na raiz do app", () => {
  const shell = read("app/shared/shell.js");
  assert.doesNotMatch(shell, /replaceState\(null, "", "\/" \+ v\)/);
  assert.match(shell, /new URL\("\.\.\/" \+ v, SHELL_URL\)\.pathname/);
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
