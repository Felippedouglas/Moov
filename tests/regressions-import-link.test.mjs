import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseImportLink } from "../app/pages/library/import-link.js";
const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
test("links sem chave", () => {
  assert.equal(parseImportLink("https://open.spotify.com/playlist/abc123").provider, "spotify");
  assert.equal(parseImportLink("https://music.youtube.com/playlist?list=PLx").provider, "youtube");
  assert.equal(parseImportLink("https://www.deezer.com/br/playlist/123").provider, "deezer");
});
test("versão atual em tudo, com notas da release", () => {
  const version = JSON.parse(read("package.json")).version;
  assert.match(read("app/version.js"), new RegExp(`MUUX_VERSION = "${version.replaceAll(".", "\\.")}"`));
  assert.match(read(`docs/NOTAS-${version}.md`), /Moov/);
});
