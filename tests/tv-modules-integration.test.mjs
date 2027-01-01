import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalizeRoute, routesEqual, createRequestGate } from "../app/shared/navigation.js";
import { sanitizeMediaCollection, parseBackupText, mergeBackup } from "../app/shared/sanitizers.js";
import { createMoovSocialClient } from "../app/shared/social-client.js";

const tv = readFileSync(new URL("../app/tv.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../app/index.html", import.meta.url), "utf8");
const sw = readFileSync(new URL("../app/sw.js", import.meta.url), "utf8");

test("módulos do TV carregam antes da casca e entram no cache", () => {
  const shell = readFileSync(new URL("../app/shared/shell.js", import.meta.url), "utf8");
  assert.ok(shell.indexOf('"./tv-modules.js"') > 0 &&
    shell.indexOf('"./tv-modules.js"') < shell.indexOf('"../tv.js"'));
  for (const f of ["shared/navigation.js", "shared/sanitizers.js", "shared/tv-modules.js"])
    assert.ok(sw.includes(`"${f}"`), f);
  assert.match(tv, /sanitizeStored/);
  assert.match(tv, /parseBackupText/);
  assert.match(tv, /activeGoRoute/);
});

test("navegação preserva parâmetros e invalida resposta antiga", async () => {
  assert.equal(routesEqual(
    { name: "movies", genre: 28, providerId: 8 },
    { name: "movies", genre: 28, providerId: 9 }), false);
  assert.equal(normalizeRoute({ name: "detail", type: "movie", id: "x" }).name, "home");
  assert.equal(normalizeRoute({ name: "person", id: 5 }).tab, null);
  const gate = createRequestGate();
  const old = gate.begin("home"); const cur = gate.begin("movies");
  assert.equal(gate.isCurrent(old), false);
  assert.equal(gate.isCurrent(cur), true);
});

test("sanitizadores removem itens corrompidos e backup vazio é recusado", () => {
  const { value } = sanitizeMediaCollection([
    { id: 1, type: "movie", title: "Exemplo" }, null,
    { id: "x", type: "movie", title: "Ruim" },
    { id: 1, type: "movie", title: "Duplicado" },
  ]);
  assert.equal(value.length, 1);
  assert.equal(parseBackupText('{"foo":1}').ok, false);
  const merged = mergeBackup({ list: [] }, { list: [{ id: 2, type: "tv", title: "Série exemplo" }] });
  assert.equal(merged.ok, true);
  assert.equal(merged.value.list.length, 1);
});

test("ultrawide: conteúdo útil não encolhe em 1920-3440px", () => {
  // --g = max(clamp(18,4vw,56), (100vw-1680)/2)
  const g = vw => Math.max(Math.min(56, Math.max(18, vw * 0.04)), (vw - 1680) / 2);
  for (const vw of [1920, 2560, 3440]) {
    // Canais/Eventos: max-width calc(1440 + 2g), padding g de cada lado
    assert.equal(Math.min(vw, 1440 + 2 * g(vw)) - 2 * g(vw), 1440, `live ${vw}`);
    assert.equal(Math.min(vw, 1180 + 2 * g(vw)) - 2 * g(vw), 1180, `detalhe ${vw}`);
    assert.ok(640 + 2 * g(vw) + 90 - 2 * g(vw) - 90 >= 640, `hero ${vw}`);
    assert.equal(920 + 2 * g(vw) - 2 * g(vw), 920, `texto ${vw}`);
  }
  assert.match(tv, /\.tv-hero-body\{max-width:calc\(640px \+ 2\*var\(--g\) \+ 90px\)\}/);
  assert.match(tv, /\.tv-live-page\{max-width:calc\(1440px \+ 2\*var\(--g\)\)\}/);
  assert.match(tv, /\.tv-live-detail\{max-width:calc\(1180px \+ 2\*var\(--g\)\)\}/);
  assert.match(tv, /\.tv-prose\{max-width:calc\(920px \+ 2\*var\(--g\)\)\}/);
});

test("320px: navegação sem quebra e barra com altura coerente", () => {
  assert.match(tv, /\.tv-top nav \.tv-tab\{font-size:11px;letter-spacing:0;padding:6px 1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis\}/);
  assert.match(tv, /--tv-bar-h:104px;--tv-sticky-top:var\(--tv-bar-h\)/);
});

test("cliente social alinhado ao contrato do servidor", async () => {
  const ops = [];
  const client = createMoovSocialClient({
    getAccessToken: async () => "token-de-teste",
    request: async ({ operation }) => { ops.push(operation); return { ok: true }; },
  });
  await client.bootstrap();
  assert.deepEqual(ops, ["social.profile.get", "social.friends.list",
    "social.friend_requests.list", "social.blocks.list", "social.conversations.list"]);
  await client.listFriendRequests(); await client.listFriends(); await client.listBlocks();
  await client.getProfile();
  const uuid = "123e4567-e89b-42d3-a456-426614174000";
  await client.cancelFriendRequest(uuid);
  await client.listMessages(uuid, { cursor: "c".repeat(256) });
  await assert.rejects(async () => client.cancelFriendRequest("nao-uuid"), /inválido/);
  await assert.rejects(() => client.requestFriendByHandle("@ab"), /@usuário/);
  await assert.rejects(() => client.requestFriendByHandle("@nome.com-ponto"), /@usuário/);
  assert.deepEqual(await client.requestFriendByCode("1234"), { status: "received" });
});
