// Moov API — Cloudflare Worker (preparação, sem deploy).
//
// Rotas:
//   GET  /health                  -> estado do serviço, sem segredos
//   GET  /api/tmdb/<rota TMDB>    -> proxy fechado da TMDB (allowlist)
//   POST /api/turnstile/verify    -> verifica token do Turnstile
//
// Segredos somente por ambiente (wrangler secret put):
//   TMDB_API_READ_TOKEN (preferido) ou TMDB_API_KEY
//   TURNSTILE_SECRET_KEY
// Variáveis públicas: ALLOWED_ORIGINS, limites e timeouts (ver wrangler.toml).

import { corsHeaders, handlePreflight, isOriginAllowed, parseAllowedOrigins } from "./cors.js";
import { clampInt, clientIp, errorResponse, jsonResponse } from "./http.js";
import {
  createKvRateLimiter,
  createMemoryRateLimiter,
  rateLimitHeaders,
} from "./rate-limit.js";
import {
  buildUpstreamUrl,
  hasTmdbCredentials,
  upstreamHeaders,
  validateTmdbRequest,
} from "./tmdb.js";
import { verifyTurnstile } from "./turnstile.js";

const MAX_UPSTREAM_BYTES = 8 * 1024 * 1024;
const MAX_BODY_BYTES = 16 * 1024;

export function createWorker(deps = {}) {
  const fetchImpl = deps.fetchImpl ?? ((...args) => fetch(...args));
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  // Cache API da Cloudflare quando existir; nos testes, um fake é injetado.
  const cache = deps.cache ?? globalThis.caches?.default ?? null;

  // Limitadores em memória por isolate, criados na primeira requisição
  // (os limites vêm do ambiente). Com RATE_LIMIT_KV, usa KV.
  const limiters = new Map();
  function limiterFor(env, bucket, limit, windowMs) {
    const cacheKey = `${bucket}:${limit}:${windowMs}:${env.RATE_LIMIT_KV ? "kv" : "mem"}`;
    if (!limiters.has(cacheKey)) {
      limiters.set(
        cacheKey,
        env.RATE_LIMIT_KV
          ? createKvRateLimiter({ kv: env.RATE_LIMIT_KV, limit, windowMs, now })
          : createMemoryRateLimiter({ limit, windowMs, now }),
      );
    }
    return limiters.get(cacheKey);
  }

  async function checkRateLimit(env, bucket, ip, limit, windowMs) {
    const limiter = limiterFor(env, bucket, limit, windowMs);
    return limiter.check(`${bucket}:${ip}`);
  }

  async function handleTmdb(request, env, ctx, url) {
    if (request.method !== "GET") {
      return errorResponse(405, "method_not_allowed", "Método não permitido.", {
        allow: "GET, OPTIONS",
      });
    }
    if (!hasTmdbCredentials(env)) {
      return errorResponse(503, "tmdb_not_configured", "Serviço de catálogo indisponível.");
    }

    const rawPath = url.pathname.slice("/api/tmdb/".length);
    let decodedPath;
    try {
      decodedPath = decodeURIComponent(rawPath);
    } catch {
      return errorResponse(400, "invalid_path", "Rota inválida.");
    }
    const validated = validateTmdbRequest(decodedPath, url.searchParams);
    if (!validated.ok) {
      return errorResponse(validated.status, validated.code, validated.message);
    }

    const ip = clientIp(request);
    const limit = clampInt(env.TMDB_RATE_LIMIT_PER_MINUTE, 120, 1, 10000);
    const rate = await checkRateLimit(env, "tmdb", ip, limit, 60_000);
    if (!rate.allowed) {
      return errorResponse(429, "rate_limited", "Muitas requisições. Tente em instantes.", {
        ...rateLimitHeaders(rate),
      });
    }

    const cacheKey = new Request(
      `https://moov-cache.internal/tmdb/${validated.path}?${validated.params.toString()}`,
    );
    if (cache) {
      const cached = await cache.match(cacheKey);
      if (cached) {
        const headers = new Headers(cached.headers);
        headers.set("x-moov-cache", "HIT");
        for (const [key, value] of Object.entries(rateLimitHeaders(rate))) {
          headers.set(key, value);
        }
        return new Response(cached.body, { status: cached.status, headers });
      }
    }

    const upstreamUrl = buildUpstreamUrl(validated, env);
    const timeoutMs = clampInt(env.TMDB_TIMEOUT_MS, 8000, 1000, 30000);

    let upstream = null;
    let lastError = null;
    // GET idempotente: uma nova tentativa em falha temporária (5xx/rede).
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        upstream = await fetchImpl(upstreamUrl, {
          method: "GET",
          headers: upstreamHeaders(env),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (upstream.status < 500 || attempt === 1) break;
      } catch (error) {
        lastError = error;
        upstream = null;
        if (attempt === 1) break;
      }
      await sleep(300);
    }

    if (!upstream) {
      const timedOut = lastError?.name === "TimeoutError" || lastError?.name === "AbortError";
      return errorResponse(
        timedOut ? 504 : 502,
        timedOut ? "upstream_timeout" : "upstream_unavailable",
        "Catálogo temporariamente indisponível.",
        { ...rateLimitHeaders(rate) },
      );
    }

    if (upstream.status === 429) {
      const retryAfter = upstream.headers.get("retry-after");
      return errorResponse(429, "upstream_rate_limited", "Catálogo ocupado. Tente em instantes.", {
        ...rateLimitHeaders(rate),
        ...(retryAfter ? { "retry-after": retryAfter } : {}),
      });
    }
    if (upstream.status === 404) {
      return errorResponse(404, "not_found", "Não encontrado.", {
        ...rateLimitHeaders(rate),
      });
    }
    if (!upstream.ok) {
      // Nunca repassar corpo/URL do upstream: pode conter detalhes internos.
      return errorResponse(502, "upstream_error", "Catálogo temporariamente indisponível.", {
        ...rateLimitHeaders(rate),
      });
    }

    const declaredLength = Number(upstream.headers.get("content-length") ?? 0);
    if (declaredLength > MAX_UPSTREAM_BYTES) {
      return errorResponse(502, "upstream_too_large", "Resposta do catálogo muito grande.");
    }
    const text = await upstream.text();
    if (text.length > MAX_UPSTREAM_BYTES) {
      return errorResponse(502, "upstream_too_large", "Resposta do catálogo muito grande.");
    }
    try {
      JSON.parse(text);
    } catch {
      return errorResponse(502, "upstream_invalid", "Resposta inválida do catálogo.");
    }

    const response = new Response(text, {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": `public, max-age=${validated.ttl}`,
        "x-moov-cache": "MISS",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
        ...rateLimitHeaders(rate),
      },
    });

    if (cache) {
      const put = cache.put(cacheKey, response.clone());
      if (ctx?.waitUntil) ctx.waitUntil(put);
      else await put.catch(() => {});
    }
    return response;
  }

  async function handleTurnstile(request, env) {
    if (request.method !== "POST") {
      return errorResponse(405, "method_not_allowed", "Método não permitido.", {
        allow: "POST, OPTIONS",
      });
    }

    const ip = clientIp(request);
    const limit = clampInt(env.TURNSTILE_RATE_LIMIT_PER_MINUTE, 20, 1, 1000);
    const rate = await checkRateLimit(env, "turnstile", ip, limit, 60_000);
    if (!rate.allowed) {
      return errorResponse(429, "rate_limited", "Muitas tentativas. Tente em instantes.", {
        ...rateLimitHeaders(rate),
      });
    }

    const declaredLength = Number(request.headers.get("content-length") ?? 0);
    if (declaredLength > MAX_BODY_BYTES) {
      return errorResponse(413, "body_too_large", "Corpo muito grande.");
    }
    let payload;
    try {
      const text = await request.text();
      if (text.length > MAX_BODY_BYTES) {
        return errorResponse(413, "body_too_large", "Corpo muito grande.");
      }
      payload = JSON.parse(text);
    } catch {
      return errorResponse(400, "invalid_json", "JSON inválido.");
    }

    const result = await verifyTurnstile({
      token: payload?.token,
      action: payload?.action,
      remoteIp: ip,
      env,
      fetchImpl,
      timeoutMs: clampInt(env.TURNSTILE_TIMEOUT_MS, 5000, 1000, 15000),
    });

    if (!result.ok) {
      return errorResponse(result.status, result.code, "Verificação não concluída.", {
        ...rateLimitHeaders(rate),
      });
    }
    return jsonResponse(
      { ok: true, action: result.action },
      { headers: { "cache-control": "no-store", ...rateLimitHeaders(rate) } },
    );
  }

  async function fetchHandler(request, env = {}, ctx = {}) {
    const url = new URL(request.url);
    const allowedOrigins = parseAllowedOrigins(env);
    const origin = request.headers.get("origin");

    if (request.method === "OPTIONS") {
      return handlePreflight(request, allowedOrigins);
    }
    if (origin && !isOriginAllowed(origin, allowedOrigins)) {
      return errorResponse(403, "origin_not_allowed", "Origem não permitida.");
    }

    let response;
    if (url.pathname === "/health" && request.method === "GET") {
      response = jsonResponse(
        { ok: true, service: "moov-worker" },
        { headers: { "cache-control": "no-store" } },
      );
    } else if (url.pathname.startsWith("/api/tmdb/")) {
      response = await handleTmdb(request, env, ctx, url);
    } else if (url.pathname === "/api/turnstile/verify") {
      response = await handleTurnstile(request, env);
    } else {
      response = errorResponse(404, "not_found", "Rota não encontrada.");
    }

    const headers = new Headers(response.headers);
    for (const [key, value] of Object.entries(corsHeaders(request, allowedOrigins))) {
      headers.set(key, value);
    }
    return new Response(response.body, { status: response.status, headers });
  }

  return { fetch: fetchHandler };
}

export default createWorker();
