import { SignupError } from "./core.js";
const OPS = {
  "auth.signup_by_invite": { auth: false, fields: ["email","password","displayName","code","captchaToken"],
    run: (s, _a, b, ip) => s.signupByInvite(b, ip) },
  "admin.me": { auth: true, fields: [], run: (s, a) => s.adminMe(a) },
  "admin.signup_invites.list": { auth: true, fields: [], run: (s, a) => s.listInvites(a) },
  "admin.signup_invites.create": { auth: true, fields: ["label","maxUses","ttlDays","code","memberDuration"],
    run: (s, a, b) => s.createInvite(a, b) },
  "admin.signup_invites.revoke": { auth: true, fields: ["id"],
    run: (s, a, b) => s.revokeInvite(a, b) },
  "admin.signup_invites.delete": { auth: true, fields: ["id"],
    run: (s, a, b) => s.deleteInvite(a, b) },
  "member.state": { auth: true, fields: [], run: (s, a) => s.memberState(a) },
  "member.rename": { auth: true, fields: ["displayName"],
    run: (s, a, b) => s.renameSelf(a, b) },
  "member.request": { auth: true, fields: [],
    run: (s, a, _b, ip) => s.requestMembership(a, ip) },
  "admin.reauth": { auth: true, fields: ["password"],
    run: (s, a, b, ip) => s.adminReauth(a, b, ip) },
  "admin.reauth.clear": { auth: true, fields: [],
    run: (s, a) => s.adminReauthClear(a) },
  "admin.users.list": { auth: true, fields: [], run: (s, a) => s.listUsers(a) },
  "admin.users.rename": { auth: true, fields: ["userId","displayName"],
    run: (s, a, b) => s.renameUser(a, b) },
  "admin.users.delete": { auth: true, fields: ["userId"],
    run: (s, a, b) => s.deleteUser(a, b) },
  "admin.members.set": { auth: true, fields: ["userId","days","blocked","deactivate"],
    run: (s, a, b) => s.setMembership(a, b) },
  "admin.members.decide": { auth: true, fields: ["requestId","approve","days"],
    run: (s, a, b) => s.decideMembershipRequest(a, b) },
};
const json = (status, payload, headers = {}) => new Response(JSON.stringify(payload), {
  status, headers: { "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers } });
export function createSignupHandler({ service, authenticate, allowedOrigins = [], isAllowedOrigin } = {}) {
  const origins = new Set(allowedOrigins);
  const allowed = (o) => Boolean(o) && (origins.has(o) || (isAllowedOrigin ? isAllowedOrigin(o) : false));
  return async (request) => {
    const origin = request.headers.get("origin");
    const cors = allowed(origin) ? {
      "access-control-allow-origin": origin,
      "access-control-allow-headers": "authorization, content-type, apikey",
      "access-control-allow-methods": "POST, OPTIONS", vary: "Origin" } : {};
    if (request.method === "OPTIONS")
      return origin && !allowed(origin) ? json(403, { error: "forbidden" })
        : new Response(null, { status: 204, headers: cors });
    if (origin && !allowed(origin)) return json(403, { error: "forbidden" });
    if (request.method !== "POST") return json(405, { error: "method_not_allowed" }, cors);
    let payload;
    try {
      const text = await request.text();
      if (text.length > 16 * 1024) return json(413, { error: "payload_too_large" }, cors);
      payload = JSON.parse(text || "{}");
    } catch { return json(400, { error: "invalid_json" }, cors); }
    const op = OPS[payload?.operation];
    const body = payload?.body ?? {};
    if (!op || !body || typeof body !== "object" || Array.isArray(body))
      return json(400, { error: "invalid_operation" }, cors);
    for (const k of Object.keys(body))
      if (!op.fields.includes(k)) return json(400, { error: "invalid_input" }, cors);
    const actorId = op.auth ? await authenticate(request) : null;
    if (op.auth && !actorId)
      return json(401, { error: "unauthenticated", message: "Entre na sua conta para continuar." }, cors);
    const ip = request.headers.get("cf-connecting-ip") ||
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
    try {
      return json(200, await op.run(service, actorId, body, ip), cors);
    } catch (e) {
      if (e instanceof SignupError) {
        const h = { ...cors };
        if (e.retryAfterSeconds) h["retry-after"] = String(e.retryAfterSeconds);
        return json(e.status, { error: e.code, message: e.message }, h);
      }
      return json(500, { error: "internal_error", message: "Não foi possível concluir a operação." }, cors);
    }
  };
}
