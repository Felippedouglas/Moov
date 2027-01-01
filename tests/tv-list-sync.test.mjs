import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  mergeTvList, normalizeListItem, createMoovTvListSync,
} from "../app/shared/tv-list-sync.js";

const item = (id, type = "movie", title = `Título ${id}`) =>
  ({ id, type, title, poster: `/p${id}.jpg`, year: "2024", rate: 7.5 });
const keys = (list) => list.map((i) => `${i.type}:${i.id}`);

test("primeira sincronização mescla local e conta sem perder nada", () => {
  const merged = mergeTvList({
    local: [item(1), item(2, "tv")],
    remote: [{ media_type: "movie", tmdb_id: 3, title: "Título 3", poster: null, year: 2020, rate: 8 },
             { media_type: "movie", tmdb_id: 1, title: "Título 1", poster: null, year: 2024, rate: 7.5 }],
    marker: null, userId: "u1",
  });
  assert.deepEqual(keys(merged), ["movie:1", "tv:2", "movie:3"]);
});

test("já sincronizado: adição local entra, remoção local sai, remoção de outro aparelho não volta", () => {
  const merged = mergeTvList({
    local: [item(9), item(1)], // adicionou 9, removeu 2 localmente
    remote: [{ media_type: "movie", tmdb_id: 1, title: "Título 1" }], // 2 já saiu em outro aparelho
    marker: { userId: "u1", keys: ["movie:1", "movie:2"] }, userId: "u1",
  });
  assert.deepEqual(keys(merged), ["movie:9", "movie:1"]);
});

test("lista de outra conta não vaza para a conta nova", () => {
  const merged = mergeTvList({
    local: [item(5), item(1)], // 1 era da conta anterior, 5 entrou deslogado
    remote: [{ media_type: "tv", tmdb_id: 7, title: "Título 7" }],
    marker: { userId: "outra", keys: ["movie:1"] }, userId: "u1",
  });
  assert.deepEqual(keys(merged), ["movie:5", "tv:7"]);
});

test("item inválido não atravessa a fronteira", () => {
  assert.equal(normalizeListItem({ id: -1, type: "movie", title: "X" }), null);
  assert.equal(normalizeListItem({ id: 1, type: "person", title: "X" }), null);
  assert.equal(normalizeListItem({ id: 1, type: "movie", title: "  " }), null);
  assert.equal(normalizeListItem({ id: 1, type: "movie", title: "X", poster: "https://evil.example/x" }).poster, null);
});

test("cliente busca, grava diferença e apaga removidos com o token da sessão", async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, ...options });
    if ((options.method || "GET") === "GET") {
      return { ok: true, status: 200, json: async () => [
        { media_type: "movie", tmdb_id: 1, title: "Título 1", poster: "/p1.jpg", year: 2024, rate: 7.5, position: 0 },
        { media_type: "movie", tmdb_id: 2, title: "Título 2", poster: "/p2.jpg", year: 2024, rate: 7.5, position: 1 },
      ] };
    }
    return { ok: true, status: 204, json: async () => null };
  };
  const client = createMoovTvListSync({
    url: "https://example.supabase.co", publishableKey: "sb_publishable_x",
    getAccessToken: async () => "token-da-sessao",
    getUserId: async () => "u1", fetchImpl,
  });
  const result = await client.sync({
    local: [item(3), item(1)],
    marker: { userId: "u1", keys: ["movie:1", "movie:2"] },
  });
  assert.deepEqual(keys(result.list), ["movie:3", "movie:1"]);
  assert.deepEqual(result.marker, { userId: "u1", keys: ["movie:3", "movie:1"] });
  const post = calls.find((c) => c.method === "POST");
  assert.match(post.headers.Authorization, /^Bearer /);
  const body = JSON.parse(post.body);
  assert.ok(body.every((row) => row.user_id === "u1"));
  assert.ok(body.some((row) => row.tmdb_id === 3 && row.position === 0));
  const del = calls.find((c) => c.method === "DELETE");
  assert.match(decodeURIComponent(del.url), /tmdb_id\.eq\.2/);
});

test("sem sessão, sincronização falha fechada", async () => {
  const client = createMoovTvListSync({
    url: "https://example.supabase.co", publishableKey: "sb_publishable_x",
    getAccessToken: async () => null, getUserId: async () => null,
    fetchImpl: async () => { throw new Error("não deveria chamar"); },
  });
  await assert.rejects(() => client.sync({ local: [], marker: null }), /unauthenticated/);
});

test("migração isola por dono e o app liga os gatilhos", () => {
  const sql = readFileSync(new URL("../backend/supabase/migrations/0013_tv_list_items.sql", import.meta.url), "utf8");
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on public\.tv_list_items from public, anon/);
  assert.ok((sql.match(/auth\.uid\(\) = user_id/g) || []).length >= 5);
  const tv = readFileSync(new URL("../app/tv.js", import.meta.url), "utf8");
  assert.match(tv, /maybeSyncListOnSession\(\)/);
  assert.match(tv, /__moovScheduleListSync/);
  const sw = readFileSync(new URL("../app/sw.js", import.meta.url), "utf8");
  assert.match(sw, /shared\/tv-list-sync\.js/);
});
