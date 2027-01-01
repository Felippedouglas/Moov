// CORS por lista explícita de origens (variável ALLOWED_ORIGINS).
// Sem Origin (app nativo/Tauri fora do navegador) a requisição segue sem
// cabeçalhos CORS; Origin presente e fora da lista é recusada.

export function parseAllowedOrigins(env) {
  return String(env?.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export function isOriginAllowed(origin, allowedOrigins) {
  if (!origin) return true;
  for (const allowed of allowedOrigins) {
    if (allowed === origin) return true;
    // Padrão de desenvolvimento: http://localhost:* (qualquer porta).
    if (allowed.endsWith(":*")) {
      const prefix = allowed.slice(0, -1); // mantém o ":"
      if (origin.startsWith(prefix) && /^\d+$/.test(origin.slice(prefix.length))) {
        return true;
      }
    }
  }
  return false;
}

export function corsHeaders(request, allowedOrigins) {
  const origin = request.headers.get("origin");
  if (!origin || !isOriginAllowed(origin, allowedOrigins)) return {};
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type, x-turnstile-token",
    "access-control-max-age": "86400",
    vary: "Origin",
  };
}

export function handlePreflight(request, allowedOrigins) {
  const origin = request.headers.get("origin");
  if (!origin || !isOriginAllowed(origin, allowedOrigins)) {
    return new Response(null, { status: 403 });
  }
  return new Response(null, {
    status: 204,
    headers: {
      ...corsHeaders(request, allowedOrigins),
      "cache-control": "no-store",
    },
  });
}
