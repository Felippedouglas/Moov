// Rate limit de janela fixa por chave (normalmente bucket + IP).
//
// A versão em memória vale por isolate da Cloudflare: suficiente como
// primeira barreira para ~10 usuários, mas não é um limite global exato.
// Se o binding RATE_LIMIT_KV existir, usa KV (consistência eventual);
// para limite forte, usar Durable Objects ou as regras de rate limiting
// da própria Cloudflare na frente do Worker.

export function createMemoryRateLimiter({ limit, windowMs, now = Date.now }) {
  const buckets = new Map();

  return {
    async check(key) {
      const timestamp = now();
      let bucket = buckets.get(key);
      if (!bucket || timestamp >= bucket.resetAt) {
        bucket = { count: 0, resetAt: timestamp + windowMs };
        buckets.set(key, bucket);
      }
      bucket.count += 1;

      // Limpeza ocasional para o Map não crescer sem fim.
      if (buckets.size > 5000) {
        for (const [candidate, value] of buckets) {
          if (timestamp >= value.resetAt) buckets.delete(candidate);
        }
      }

      const allowed = bucket.count <= limit;
      return {
        allowed,
        limit,
        remaining: Math.max(0, limit - bucket.count),
        retryAfterSec: allowed
          ? 0
          : Math.max(1, Math.ceil((bucket.resetAt - timestamp) / 1000)),
        resetAt: bucket.resetAt,
      };
    },
  };
}

export function createKvRateLimiter({ kv, limit, windowMs, now = Date.now }) {
  return {
    async check(key) {
      const timestamp = now();
      const windowStart = Math.floor(timestamp / windowMs) * windowMs;
      const resetAt = windowStart + windowMs;
      const kvKey = `rl:${key}:${windowStart}`;
      const current = Number.parseInt((await kv.get(kvKey)) ?? "0", 10) || 0;
      const count = current + 1;
      await kv.put(kvKey, String(count), {
        expirationTtl: Math.max(60, Math.ceil(windowMs / 1000) + 60),
      });
      const allowed = count <= limit;
      return {
        allowed,
        limit,
        remaining: Math.max(0, limit - count),
        retryAfterSec: allowed
          ? 0
          : Math.max(1, Math.ceil((resetAt - timestamp) / 1000)),
        resetAt,
      };
    },
  };
}

export function rateLimitHeaders(result) {
  const headers = {
    "x-ratelimit-limit": String(result.limit),
    "x-ratelimit-remaining": String(result.remaining),
    "x-ratelimit-reset": String(Math.ceil(result.resetAt / 1000)),
  };
  if (!result.allowed) headers["retry-after"] = String(result.retryAfterSec);
  return headers;
}
