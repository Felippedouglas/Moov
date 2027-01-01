// Verificação do Cloudflare Turnstile no servidor.
// O segredo fica só no secret TURNSTILE_SECRET_KEY. O token é de uso único
// e expira rápido: quem chama deve gerar um token novo a cada tentativa.

export const TURNSTILE_ACTIONS = new Set([
  "login",
  "signup",
  "password-reset",
  "invite",
]);

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export async function verifyTurnstile({
  token,
  action,
  remoteIp,
  env,
  fetchImpl = fetch,
  timeoutMs = 5000,
}) {
  if (!env?.TURNSTILE_SECRET_KEY) {
    return { ok: false, status: 503, code: "turnstile_not_configured" };
  }
  if (typeof token !== "string" || token.length < 1 || token.length > 2048) {
    return { ok: false, status: 400, code: "invalid_token" };
  }
  if (action !== undefined && !TURNSTILE_ACTIONS.has(action)) {
    return { ok: false, status: 400, code: "invalid_action" };
  }

  const body = new URLSearchParams({
    secret: env.TURNSTILE_SECRET_KEY,
    response: token,
  });
  if (remoteIp && remoteIp !== "unknown") body.set("remoteip", remoteIp);

  let response;
  try {
    response = await fetchImpl(SITEVERIFY_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return { ok: false, status: 502, code: "verification_unavailable" };
  }

  let data;
  try {
    data = await response.json();
  } catch {
    return { ok: false, status: 502, code: "verification_unavailable" };
  }

  if (!data?.success) {
    return { ok: false, status: 403, code: "verification_failed" };
  }
  if (action && data.action && data.action !== action) {
    return { ok: false, status: 403, code: "verification_failed" };
  }
  const expectedHostname = env.TURNSTILE_EXPECTED_HOSTNAME;
  if (expectedHostname && data.hostname !== expectedHostname) {
    return { ok: false, status: 403, code: "verification_failed" };
  }

  return { ok: true, action: data.action ?? action ?? null };
}
