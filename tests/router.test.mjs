import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const router = require("../app/shared/router.js");

test("rotas do TV serializam e voltam iguais", () => {
  const cases = [
    { app: "tv", name: "home" },
    { app: "tv", name: "movies" },
    { app: "tv", name: "detail", type: "tv", id: 123 },
    { app: "tv", name: "detail", type: "movie", id: 45 },
    { app: "tv", name: "person", id: 7 },
    { app: "tv", name: "channel", id: "canal-x" },
    { app: "tv", name: "search", query: "harry potter" },
    { app: "tv", name: "messages" },
    { app: "tv", name: "list" },
  ];
  for (const route of cases) {
    const parsed = router.parse(router.serialize(route));
    assert.equal(parsed.app, "tv");
    assert.equal(parsed.name, route.name);
    if (route.id) assert.equal(String(parsed.id), String(route.id));
    if (route.query) assert.equal(parsed.query, route.query);
  }
  assert.equal(router.serialize({ app: "tv", name: "detail", type: "tv", id: 123 }), "#/tv/serie/123");
});

test("rotas do Music serializam e voltam iguais", () => {
  const cases = [
    { app: "music", entry: { kind: "view", name: "home" } },
    { app: "music", entry: { kind: "view", name: "library" } },
    { app: "music", entry: { kind: "view", name: "search", query: "legião" } },
    { app: "music", entry: { kind: "artist", browseId: "UCabc", item: { type: "artist", title: "X", browseId: "UCabc" } } },
    { app: "music", entry: { kind: "album", browseId: "MPREb_1", item: { type: "album", title: "Y", browseId: "MPREb_1" } } },
    { app: "music", entry: { kind: "track", item: { type: "track", videoId: "abc123" } } },
    { app: "music", entry: { kind: "liked" } },
    { app: "music", entry: { kind: "local-playlist", playlistId: "p1" } },
  ];
  for (const route of cases) {
    const parsed = router.parse(router.serialize(route));
    assert.equal(parsed.app, "music");
    assert.equal(parsed.entry.kind, route.entry.kind);
    if (route.entry.browseId) assert.equal(parsed.entry.browseId, route.entry.browseId);
    if (route.entry.query) assert.equal(parsed.entry.query, route.entry.query);
  }
  assert.equal(router.serialize({ app: "music", entry: { kind: "view", name: "home" } }), "#/music");
});

test("hash desconhecido não vira rota", () => {
  assert.equal(router.parse(""), null);
  assert.equal(router.parse("#/outra-coisa"), null);
  assert.equal(router.parse("#/tv/serie/abc").name, "home");
});
