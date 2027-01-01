import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
test("pastas por página", () => {
  // Música ainda mora em app/ (moov-music/ é a migração planejada);
  // as páginas já separadas vivem em app/pages/<página>/.
  assert.equal(existsSync(new URL("../moov-music/README.md", import.meta.url)), true);
  assert.equal(existsSync(new URL("../app/pages/library/library.js", import.meta.url)), true);
  assert.equal(existsSync(new URL("../app/pages/settings/settings.js", import.meta.url)), true);
});
test("versão atual em tudo, com notas da release", () => {
  const version = JSON.parse(read("package.json")).version;
  assert.match(read("app/version.js"), new RegExp(`MUUX_VERSION = "${version.replaceAll(".", "\\.")}"`));
  assert.match(read(`docs/NOTAS-${version}.md`), /Moov/);
});
