// Respostas JSON padronizadas, sem vazar detalhes internos.

export const SECURITY_HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-frame-options": "DENY",
};

export function jsonResponse(body, { status = 200, headers = {} } = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...SECURITY_HEADERS,
      ...headers,
    },
  });
}

export function errorResponse(status, code, message, headers = {}) {
  return jsonResponse(
    { ok: false, error: code, message },
    { status, headers: { "cache-control": "no-store", ...headers } },
  );
}

export function clientIp(request) {
  // Atrás da Cloudflare, CF-Connecting-IP é definido pela borda e não pelo cliente.
  const cf = request.headers.get("cf-connecting-ip");
  if (cf) return cf.trim();
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return "unknown";
}

export function clampInt(value, fallback, min, max) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}
