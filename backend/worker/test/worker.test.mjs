import assert from "node:assert/strict";
import { test } from "node:test";

import { createWorker } from "../src/index.js";
import { validateTmdbRequest } from "../src/tmdb.js";

const ENV = {
  ALLOWED_ORIGINS:
    "https://felippedouglas.github.io,https://tauri.localhost,http://localhost:*",
  TMDB_API_READ_TOKEN: "token-de-teste-nao-real",
  TURNSTILE_SECRET_KEY: "segredo-de-teste-nao-real",
};

function jsonUpstream(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function fakeCache() {
  const store = new Map();
  return {
    store,
    async match(key) {
      const hit = store.get(key.url);
      return hit ? hit.clone() : undefined;
    },
    async put(key, response) {
      store.set(key.url, response.clone());
    },
  };
}

function makeWorker(fetchImpl, extraDeps = {}) {
  return createWorker({ fetchImpl, sleep: async () => {}, ...extraDeps });
}

test("health responde sem segredos", async () => {
  const worker = makeWorker(async () => {
    throw new Error("não deveria chamar upstream");
  });
  const response = await worker.fetch(new Request("https://api.moov.test/health"), ENV);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, service: "moov-worker" });
});

test("proxy TMDB usa Bearer, força pt-BR e include_adult=false", async () => {
  let seenUrl;
  let seenHeaders;
  const worker = makeWorker(async (url, init) => {
    seenUrl = new URL(url);
    seenHeaders = init.headers;
    return jsonUpstream({ results: [] });
  });
  const response = await worker.fetch(
    new Request("https://api.moov.test/api/tmdb/movie/popular?page=2&include_adult=true", {
      headers: { origin: "https://felippedouglas.github.io" },
    }),
    ENV,
  );
  assert.equal(response.status, 200);
  assert.equal(seenUrl.origin + seenUrl.pathname, "https://api.themoviedb.org/3/movie/popular");
  assert.equal(seenUrl.searchParams.get("language"), "pt-BR");
  assert.equal(seenUrl.searchParams.get("include_adult"), "false");
  assert.equal(seenUrl.searchParams.get("page"), "2");
  assert.equal(seenUrl.searchParams.has("api_key"), false);
  assert.equal(seenHeaders.authorization, "Bearer token-de-teste-nao-real");
  assert.equal(
    response.headers.get("access-control-allow-origin"),
    "https://felippedouglas.github.io",
  );
  assert.equal(response.headers.get("x-moov-cache"), "MISS");
});

test("cache: segunda chamada igual não bate no upstream", async () => {
  let calls = 0;
  const worker = makeWorker(
    async () => {
      calls += 1;
      return jsonUpstream({ results: [1] });
    },
    { cache: fakeCache() },
  );
  const request = () => new Request("https://api.moov.test/api/tmdb/trending/movie/week");
  const first = await worker.fetch(request(), ENV);
  const second = await worker.fetch(request(), ENV);
  assert.equal(first.headers.get("x-moov-cache"), "MISS");
  assert.equal(second.headers.get("x-moov-cache"), "HIT");
  assert.equal(calls, 1);
});

test("rota fora da allowlist e URL arbitrária são recusadas", async () => {
  const worker = makeWorker(async () => jsonUpstream({}));
  for (const path of [
    "/api/tmdb/account/123",
    "/api/tmdb/movie/550/rate",
    "/api/tmdb/https://evil.example/x",
    "/api/tmdb/movie/abc",
  ]) {
    const response = await worker.fetch(new Request(`https://api.moov.test${path}`), ENV);
    assert.ok([400, 404].includes(response.status), `${path} -> ${response.status}`);
  }
});

test("parâmetros: desconhecido, duplicado, inválido e credencial do cliente", async () => {
  const worker = makeWorker(async () => jsonUpstream({}));
  const cases = [
    "/api/tmdb/movie/popular?foo=1",
    "/api/tmdb/movie/popular?page=1&page=2",
    "/api/tmdb/movie/popular?page=9999",
    "/api/tmdb/movie/popular?api_key=abc",
    "/api/tmdb/search/movie",
    "/api/tmdb/discover/movie?sort_by=evil.desc",
    "/api/tmdb/movie/550?append_to_response=credits,account_states",
    "/api/tmdb/discover/movie?with_genres=28;drop",
  ];
  for (const path of cases) {
    const response = await worker.fetch(new Request(`https://api.moov.test${path}`), ENV);
    assert.equal(response.status, 400, `${path} -> ${response.status}`);
  }
});

test("validação aceita detalhes com append e filtros de discover", () => {
  const details = validateTmdbRequest(
    "tv/1399",
    new URLSearchParams("append_to_response=credits,videos,watch/providers"),
  );
  assert.equal(details.ok, true);
  assert.equal(details.ttl, 3600);

  const discover = validateTmdbRequest(
    "discover/movie",
    new URLSearchParams(
      "with_genres=28|12&sort_by=vote_average.desc&vote_count.gte=200&primary_release_date.gte=2020-01-01",
    ),
  );
  assert.equal(discover.ok, true);

  const season = validateTmdbRequest("tv/1399/season/2", new URLSearchParams());
  assert.equal(season.ok, true);
});

test("sem credencial TMDB no ambiente, proxy responde 503 sem chamar upstream", async () => {
  const worker = makeWorker(async () => {
    throw new Error("não deveria chamar upstream");
  });
  const response = await worker.fetch(
    new Request("https://api.moov.test/api/tmdb/movie/popular"),
    { ALLOWED_ORIGINS: ENV.ALLOWED_ORIGINS },
  );
  assert.equal(response.status, 503);
});

test("erro do upstream vira 502 genérico, sem vazar corpo nem chave", async () => {
  const worker = makeWorker(async () =>
    jsonUpstream({ status_message: "detalhe interno com token-de-teste-nao-real" }, 500),
  );
  const response = await worker.fetch(
    new Request("https://api.moov.test/api/tmdb/movie/popular"),
    ENV,
  );
  assert.equal(response.status, 502);
  const text = await response.text();
  assert.equal(text.includes("token-de-teste-nao-real"), false);
  assert.equal(text.includes("detalhe interno"), false);
});

test("falha temporária do upstream tem uma nova tentativa", async () => {
  let calls = 0;
  const worker = makeWorker(async () => {
    calls += 1;
    return calls === 1 ? jsonUpstream({}, 503) : jsonUpstream({ results: [] });
  });
  const response = await worker.fetch(
    new Request("https://api.moov.test/api/tmdb/movie/popular"),
    ENV,
  );
  assert.equal(response.status, 200);
  assert.equal(calls, 2);
});

test("rate limit por IP devolve 429 com Retry-After", async () => {
  const worker = makeWorker(async () => jsonUpstream({ results: [] }));
  const env = { ...ENV, TMDB_RATE_LIMIT_PER_MINUTE: "2" };
  const request = () =>
    new Request("https://api.moov.test/api/tmdb/movie/popular", {
      headers: { "cf-connecting-ip": "203.0.113.10" },
    });
  assert.equal((await worker.fetch(request(), env)).status, 200);
  assert.equal((await worker.fetch(request(), env)).status, 200);
  const third = await worker.fetch(request(), env);
  assert.equal(third.status, 429);
  assert.ok(Number(third.headers.get("retry-after")) >= 1);
});

test("CORS: origem fora da lista é recusada e preflight funciona", async () => {
  const worker = makeWorker(async () => jsonUpstream({ results: [] }));
  const blocked = await worker.fetch(
    new Request("https://api.moov.test/api/tmdb/movie/popular", {
      headers: { origin: "https://site-malicioso.example" },
    }),
    ENV,
  );
  assert.equal(blocked.status, 403);

  const preflight = await worker.fetch(
    new Request("https://api.moov.test/api/tmdb/movie/popular", {
      method: "OPTIONS",
      headers: {
        origin: "http://localhost:5173",
        "access-control-request-method": "GET",
      },
    }),
    ENV,
  );
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), "http://localhost:5173");
});

test("métodos errados são recusados", async () => {
  const worker = makeWorker(async () => jsonUpstream({}));
  const post = await worker.fetch(
    new Request("https://api.moov.test/api/tmdb/movie/popular", { method: "POST" }),
    ENV,
  );
  assert.equal(post.status, 405);
  const get = await worker.fetch(
    new Request("https://api.moov.test/api/turnstile/verify"),
    ENV,
  );
  assert.equal(get.status, 405);
});

test("Turnstile: token válido, ação conferida e segredo só no corpo ao upstream", async () => {
  let seenBody;
  const worker = makeWorker(async (url, init) => {
    assert.equal(String(url), "https://challenges.cloudflare.com/turnstile/v0/siteverify");
    seenBody = new URLSearchParams(init.body);
    return jsonUpstream({ success: true, action: "login", hostname: "moov.example" });
  });
  const response = await worker.fetch(
    new Request("https://api.moov.test/api/turnstile/verify", {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.20" },
      body: JSON.stringify({ token: "token-do-widget", action: "login" }),
    }),
    ENV,
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, action: "login" });
  assert.equal(seenBody.get("secret"), "segredo-de-teste-nao-real");
  assert.equal(seenBody.get("response"), "token-do-widget");
  assert.equal(seenBody.get("remoteip"), "203.0.113.20");
});

test("Turnstile: falha, ação divergente e ação fora da lista", async () => {
  const failing = makeWorker(async () =>
    jsonUpstream({ success: false, "error-codes": ["invalid-input-response"] }),
  );
  const failed = await failing.fetch(
    new Request("https://api.moov.test/api/turnstile/verify", {
      method: "POST",
      body: JSON.stringify({ token: "x", action: "signup" }),
    }),
    ENV,
  );
  assert.equal(failed.status, 403);

  const mismatched = makeWorker(async () =>
    jsonUpstream({ success: true, action: "login" }),
  );
  const mismatch = await mismatched.fetch(
    new Request("https://api.moov.test/api/turnstile/verify", {
      method: "POST",
      body: JSON.stringify({ token: "x", action: "signup" }),
    }),
    ENV,
  );
  assert.equal(mismatch.status, 403);

  const badAction = await failing.fetch(
    new Request("https://api.moov.test/api/turnstile/verify", {
      method: "POST",
      body: JSON.stringify({ token: "x", action: "admin" }),
    }),
    ENV,
  );
  assert.equal(badAction.status, 400);
});

test("Turnstile sem segredo configurado responde 503", async () => {
  const worker = makeWorker(async () => jsonUpstream({ success: true }));
  const response = await worker.fetch(
    new Request("https://api.moov.test/api/turnstile/verify", {
      method: "POST",
      body: JSON.stringify({ token: "x", action: "login" }),
    }),
    { ALLOWED_ORIGINS: ENV.ALLOWED_ORIGINS },
  );
  assert.equal(response.status, 503);
});
