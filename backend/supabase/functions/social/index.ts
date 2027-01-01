/**
 * Moov — função social única (endpoint que o app usa: socialEndpoint).
 * Agrega cadastro por convite/admin/membros, convite/amigos/bloqueios e
 * conversas/mensagens, despachando pela operação. Operações social.*
 * exigem membresia ativa (ou admin); member.* é a exceção, para a
 * conta ainda não aprovada pedir acesso. verify_jwt=false no
 * deploy porque o cadastro é sem sessão; cada handler autentica e
 * autoriza no servidor. Segredos só no ambiente da função:
 * MOOV_INVITE_PEPPER, MOOV_RATE_LIMIT_PEPPER, MOOV_MESSAGE_KEYS_JSON,
 * MOOV_MESSAGE_KEY_VERSION, MOOV_FINGERPRINT_PEPPER,
 * MOOV_ALLOWED_ORIGINS. SUPABASE_URL/ANON/SERVICE_ROLE são da plataforma.
 */
import { createClient } from "jsr:@supabase/supabase-js@2";
// @ts-ignore módulos JS compartilhados com os testes locais
import { createSignupService } from "./lib/signup/core.js";
// @ts-ignore
import { createSignupHandler } from "./lib/signup/handler.js";
// @ts-ignore
import { createSupabaseStore as createSignupStore } from "./lib/signup/supabase-store.js";
// @ts-ignore
import { createInviteService } from "./lib/invite/core.js";
// @ts-ignore
import { createInviteHandler } from "./lib/invite/handler.js";
// @ts-ignore
import { createSupabaseStore as createInviteStore } from "./lib/invite/supabase-store.js";
// @ts-ignore
import { createCrypto, createMessagesService, dispatch, MessagesError } from "./lib/messages/core.mjs";
// @ts-ignore
import { createSupabaseStore as createMessagesStore } from "./lib/messages/supabase-store.mjs";

const env = (n: string) => Deno.env.get(n) ?? "";
// Local app/dev origins: the desktop app (Tauri dev server or
// packaged webview) and Capacitor serve the UI from a local
// origin whose exact port/host varies by run mode, so an exact
// list kept losing it. Any http(s) origin on localhost,
// *.localhost, 127.0.0.1 or ::1, and the app schemes on
// localhost, are accepted in any port. This is CORS only:
// every operation still requires the session token and the
// server-side authorization. Public web origins stay exact,
// from MOOV_ALLOWED_ORIGINS.
function isLocalAppOrigin(origin: string): boolean {
  try {
    const u = new URL(origin);
    const host = u.hostname.toLowerCase();
    const localHost = host === "localhost" || host.endsWith(".localhost")
      || host === "127.0.0.1" || host === "::1" || host === "[::1]";
    if (!localHost) return false;
    return ["http:", "https:", "tauri:", "capacitor:", "asset:", "ipc:"]
      .includes(u.protocol);
  } catch { return false; }
}

const unavailable = () =>
  new Response(JSON.stringify({ error: "unavailable", message: "Serviço indisponível." }),
    { status: 503, headers: { "content-type": "application/json", "cache-control": "no-store" } });

function build() {
  const url = env("SUPABASE_URL"), anon = env("SUPABASE_ANON_KEY"),
    service = env("SUPABASE_SERVICE_ROLE_KEY"),
    pepper = env("MOOV_INVITE_PEPPER"), rl = env("MOOV_RATE_LIMIT_PEPPER"),
    keysRaw = env("MOOV_MESSAGE_KEYS_JSON"), fp = env("MOOV_FINGERPRINT_PEPPER");
  if (!url || !anon || !service || pepper.length < 32 || rl.length < 32 || !keysRaw || !fp)
    return null;
  const svc = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const allowedOrigins = env("MOOV_ALLOWED_ORIGINS").split(",").map((o) => o.trim()).filter(Boolean);
  const authenticate = async (request: Request) => {
    const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    if (!token) return null;
    const { data, error } = await authClient.auth.getUser(token);
    return error || !data.user ? null : data.user.id;
  };
  // Admin password re-confirmation: fresh anon client per call so
  // no session state leaks into the shared clients; local sign-out
  // afterwards is best-effort (persistSession is already false).
  const verifyPassword = async (email: string, password: string) => {
    const client = createClient(url, anon,
      { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    await client.auth.signOut({ scope: "local" }).catch(() => {});
    return !error && Boolean(data.user);
  };
  // Membership lock for social.* (friends/messages): one indexed
  // RPC per operation. Fail-open ONLY on infrastructure error
  // (e.g. migration 0017 not applied yet) so the owner is never
  // locked out during the transition; a returned state other
  // than admin/active always blocks.
  const membershipAllowed = async (userId: string) => {
    const { data, error } = await svc.rpc("moov_membership_state",
      { p_user_id: userId });
    if (error) {
      console.error("membership check failed; allowing (fail-open)");
      return true;
    }
    const row = Array.isArray(data) ? data[0] : data;
    return row?.state === "admin" || row?.state === "active";
  };
  const signup = createSignupHandler({
    service: createSignupService({
      store: createSignupStore(svc), invitePepper: pepper,
      invitePepperVersion: Number(env("MOOV_INVITE_PEPPER_VERSION") || "1"),
      rateLimitPepper: rl,
      verifyPassword,
      admin: {
        async getUserEmail(id: string) {
          const { data, error } = await svc.auth.admin.getUserById(id);
          return error ? null : data.user?.email ?? null;
        },
        async deleteUser(id: string) {
          // O avatar da conta fica no bucket público "avatars",
          // em "<id>/avatar.webp"; excluir o usuário do Auth NÃO
          // apaga arquivo do Storage, então sem isto a imagem
          // viraria lixo. Apaga primeiro: se falhar, a conta não
          // é excluída e dá para tentar de novo.
          const { data: files, error: listError } =
            await svc.storage.from("avatars").list(id, { limit: 100 });
          if (listError) throw new Error("delete_failed");
          if (files?.length) {
            const { error: removeError } = await svc.storage
              .from("avatars").remove(files.map((f: any) => `${id}/${f.name}`));
            if (removeError) throw new Error("delete_failed");
          }
          const { error } = await svc.auth.admin.deleteUser(id);
          if (error) throw new Error("delete_failed");
          // Grupo que ficou sem nenhum membro ativo com a
          // exclusão é apagado por completo (0024). Best-effort:
          // a conta já foi excluída, não desfaz por isto.
          await svc.rpc("moov_cleanup_empty_groups").then(
            () => {}, () => {});
        },
        async createUser({ email, password, displayName }: any) {
          const { data, error } = await svc.auth.admin.createUser({
            email, password, email_confirm: false,
            user_metadata: displayName ? { display_name: displayName } : {},
          });
          if (error) throw new Error("create_failed");
          return { id: data.user?.id ?? null };
        },
        async sendConfirmation(email: string) {
          await fetch(`${url}/auth/v1/resend`, { method: "POST",
            headers: { "Content-Type": "application/json", apikey: anon },
            body: JSON.stringify({ type: "signup", email }) });
        },
      },
    }),
    allowedOrigins, authenticate, isAllowedOrigin: isLocalAppOrigin,
  });
  const previousPepper = env("MOOV_INVITE_PEPPER_PREVIOUS");
  const invite = createInviteHandler({
    service: createInviteService({
      store: createInviteStore(svc), invitePepper: pepper,
      invitePepperVersion: Number(env("MOOV_INVITE_PEPPER_VERSION") || "1"),
      previousInvitePepper: previousPepper.length >= 32 ? previousPepper : null,
      previousInvitePepperVersion: previousPepper.length >= 32
        ? Number(env("MOOV_INVITE_PEPPER_PREVIOUS_VERSION") || "0") || null : null,
      rateLimitPepper: rl,
    }),
    allowedOrigins, authenticate, isAllowedOrigin: isLocalAppOrigin,
  });
  const keys = new Map<number, Uint8Array>(
    Object.entries(JSON.parse(keysRaw)).map(([v, b64]) =>
      [Number(v), Uint8Array.from(atob(String(b64)), (c) => c.charCodeAt(0))]));
  const messages = createMessagesService({
    store: createMessagesStore({ url, serviceRoleKey: service }),
    crypto: createCrypto(keys, Number(env("MOOV_MESSAGE_KEY_VERSION") || "1")),
    fingerprintKey: Uint8Array.from(atob(fp), (c) => c.charCodeAt(0)),
  });
  return { signup, invite, messages, authenticate, allowedOrigins, membershipAllowed, svc,
    isAllowedOrigin: (o: string) => allowedOrigins.includes(o) || isLocalAppOrigin(o) };
}

const built = build();

// Dispositivos publicam/buscam a cada poucos segundos: validar
// token (chamada ao Auth) + membresia (RPC) em toda operação
// triplicava as idas ao servidor. Cache curto, só para
// devices.*: token revogado ou membresia alterada valem em
// até 60s — o resto das operações segue validando sempre.
const deviceAuthCache = new Map<string, { userId: string; until: number }>();
async function authenticateDevice(req: Request):
    Promise<{ userId: string } | { blocked: true } | null> {
  if (!built) return null;
  const token = (req.headers.get("authorization") ?? "")
    .replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;
  const hit = deviceAuthCache.get(token);
  if (hit && hit.until > Date.now()) return { userId: hit.userId };
  const userId = await built.authenticate(req);
  if (!userId) { deviceAuthCache.delete(token); return null; }
  if (!(await built.membershipAllowed(userId))) return { blocked: true };
  if (deviceAuthCache.size > 500) deviceAuthCache.clear();
  deviceAuthCache.set(token, { userId, until: Date.now() + 60000 });
  return { userId };
}

function cors(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") ?? "";
  return built && built.isAllowedOrigin(origin)
    ? { "access-control-allow-origin": origin,
        "access-control-allow-headers": "authorization, content-type, apikey",
        "access-control-allow-methods": "POST, OPTIONS", vary: "Origin" }
    : {};
}
const json = (req: Request, status: number, body: unknown, extra = {}) =>
  new Response(JSON.stringify(body), { status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...cors(req), ...extra } });

Deno.serve(async (req: Request) => {
  if (!built) return unavailable();
  if (req.method === "OPTIONS") {
    const origin = req.headers.get("origin");
    if (origin && !built.isAllowedOrigin(origin)) {
      console.warn("forbidden origin:", origin);
      return json(req, 403, { error: "forbidden" });
    }
    return new Response(null, { status: 204, headers: cors(req) });
  }
  if (req.method !== "POST") return json(req, 405, { error: "method_not_allowed" });
  const raw = await req.text();
  let operation = "";
  try { operation = String(JSON.parse(raw || "{}")?.operation ?? ""); } catch { /* handler responde */ }
  // Teto geral de 64 KiB; só definir a imagem do grupo pode ser
  // maior (imagem de até 64 KiB em base64 + envelope), e o
  // núcleo revalida tipo, assinatura e tamanho decodificado.
  const maxBytes = operation === "social.conversations.set_image"
    || operation === "devices.publish" || operation === "devices.command_answer"
    ? 131072 : 65536;
  if (new TextEncoder().encode(raw).length > maxBytes) return json(req, 413, { error: "payload_too_large" });
  const replay = () => new Request(req.url, { method: "POST", headers: req.headers, body: raw });
  // member.* goes to the signup service WITHOUT the membership
  // lock: it is how a not-yet-approved account asks for access.
  if (operation.startsWith("auth.") || operation.startsWith("admin.")
      || operation.startsWith("member."))
    return built.signup(replay());
  const membershipRequired = () => json(req, 403,
    { error: "membership_required", message: "Seu acesso ainda não está ativo." });

  // devices.* — múltiplos dispositivos do Music: só a própria
  // conta (id do token), membresia ativa, RPCs service_role.
  if (operation.startsWith("devices.")) {
    const origin = req.headers.get("origin");
    if (origin && !built.isAllowedOrigin(origin)) {
      console.warn("forbidden origin:", origin);
      return json(req, 403, { error: "forbidden" });
    }
    const deviceAuth = await authenticateDevice(req);
    if (!deviceAuth) return json(req, 401, { error: "unauthenticated", message: "Entre na sua conta para continuar." });
    if ("blocked" in deviceAuth) return membershipRequired();
    const userId = deviceAuth.userId;
    let body: any = {};
    try { body = JSON.parse(raw || "{}")?.body ?? {}; } catch { /* inválido abaixo */ }
    const deviceId = String(body.deviceId ?? "");
    // Presença por perfil (preparo p/ múltiplos perfis): hoje só
    // o padrão; outro perfil da mesma conta não vê nada.
    const profileId = /^[A-Za-z0-9-]{1,64}$/.test(String(body.profileId ?? ""))
      ? String(body.profileId) : "default";
    const validDevice = /^[A-Za-z0-9-]{8,64}$/.test(deviceId);
    const rpc = async (name: string, args: Record<string, unknown>) => {
      const { data, error } = await built.svc.rpc(name, args);
      if (error) { console.error("devices rpc failed", name); return null; }
      return data;
    };
    const bad = () => json(req, 400, { error: "invalid_request", message: "Pedido inválido." });
    switch (operation) {
      case "devices.publish": {
        if (!validDevice || !body.state || typeof body.state !== "object") return bad();
        const ok = await rpc("moov_device_publish", {
          p_user_id: userId, p_profile_id: profileId, p_device_id: deviceId,
          p_name: String(body.name ?? "").slice(0, 60),
          p_platform: String(body.platform ?? "").slice(0, 40),
          p_state: body.state,
        });
        return ok ? json(req, 200, { ok: true }) : bad();
      }
      case "devices.list": {
        // v2: enxuta por padrão (sem a fila); completa só a pedido.
        const rows = body.v2
          ? await rpc("moov_device_list_v2", {
              p_user_id: userId, p_profile_id: profileId,
              p_full: Boolean(body.full) })
          : await rpc("moov_device_list", { p_user_id: userId, p_profile_id: profileId });
        if (!rows) return json(req, 500, { error: "internal_error", message: "Não foi possível concluir a operação." });
        return json(req, 200, { devices: rows });
      }
      case "devices.remove": {
        if (!validDevice) return bad();
        await rpc("moov_device_remove", { p_user_id: userId, p_profile_id: profileId, p_device_id: deviceId });
        return json(req, 200, { ok: true });
      }
      case "devices.transfer_request": {
        const to = String(body.toDeviceId ?? "");
        const id = String(body.requestId ?? "");
        if (!validDevice || !/^[A-Za-z0-9-]{8,64}$/.test(to)
            || !/^[0-9a-f-]{36}$/i.test(id)) return bad();
        const ok = await rpc("moov_device_transfer_request", {
          p_user_id: userId, p_profile_id: profileId, p_from_device: deviceId,
          p_to_device: to, p_id: id,
        });
        return json(req, 200, { ok: Boolean(ok) });
      }
      case "devices.control_request": {
        const to = String(body.toDeviceId ?? "");
        const id = String(body.requestId ?? "");
        const kind = String(body.kind ?? "");
        if (!validDevice || !/^[A-Za-z0-9-]{8,64}$/.test(to)
            || !/^[0-9a-f-]{36}$/i.test(id)
            || !["play", "pause", "next", "prev", "seek", "shuffle", "repeat"].includes(kind))
          return bad();
        const payload = body.payload && typeof body.payload === "object"
          ? { position: Math.max(0, Math.min(86400, Number(body.payload.position) || 0)) }
          : {};
        const ok = await rpc("moov_device_control_request", {
          p_user_id: userId, p_profile_id: profileId, p_from_device: deviceId,
          p_to_device: to, p_id: id, p_kind: kind, p_payload: payload,
        });
        return json(req, 200, { ok: Boolean(ok) });
      }
      case "devices.commands": {
        if (!validDevice) return bad();
        const rows = await rpc("moov_device_commands",
          { p_user_id: userId, p_profile_id: profileId, p_device_id: deviceId });
        return json(req, 200, { commands: rows ?? [] });
      }
      case "devices.command_answer": {
        const id = String(body.requestId ?? "");
        if (!validDevice || !/^[0-9a-f-]{36}$/i.test(id)
            || !["done", "refused"].includes(String(body.status))) return bad();
        const ok = await rpc("moov_device_command_answer", {
          p_user_id: userId, p_profile_id: profileId, p_device_id: deviceId, p_id: id,
          p_status: String(body.status),
          p_result: body.result && typeof body.result === "object" ? body.result : {},
        });
        return json(req, 200, { ok: Boolean(ok) });
      }
      case "devices.transfer_status": {
        const id = String(body.requestId ?? "");
        if (!validDevice || !/^[0-9a-f-]{36}$/i.test(id)) return bad();
        const rows = await rpc("moov_device_transfer_status", {
          p_user_id: userId, p_profile_id: profileId, p_from_device: deviceId, p_id: id,
        });
        const row = Array.isArray(rows) ? rows[0] : rows;
        return json(req, 200, row ?? { status: "missing", result: null });
      }
      default:
        return bad();
    }
  }
  if (operation.startsWith("social.conversations.") || operation.startsWith("social.messages.")) {
    const origin = req.headers.get("origin");
    if (origin && !built.isAllowedOrigin(origin)) {
      console.warn("forbidden origin:", origin);
      return json(req, 403, { error: "forbidden" });
    }
    try {
      const userId = await built.authenticate(req);
      if (!userId) throw new MessagesError("unauthenticated", 401);
      if (!(await built.membershipAllowed(userId))) return membershipRequired();
      const { body } = JSON.parse(raw || "{}");
      const ip = req.headers.get("cf-connecting-ip") ||
        req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
      return json(req, 200, await dispatch(built.messages, userId, operation, body, { ip }));
    } catch (e) {
      if (e instanceof MessagesError) {
        const retry = (e as any).retryAfterSeconds;
        return json(req, e.status,
          { error: e.code, message: "Não foi possível concluir a operação.",
            ...(retry && { retryAfterSeconds: retry }) },
          retry ? { "retry-after": String(retry) } : {});
      }
      console.error("social messages failed");
      return json(req, 500, { error: "internal_error", message: "Não foi possível concluir a operação." });
    }
  }
  if (operation.startsWith("social.")) {
    // Invite/friends/blocks: authenticate here for the membership
    // lock, then the invite handler authenticates again on the
    // replayed request (+1 getUser call per operation; accepted
    // and documented rather than inventing an internal header or
    // module-level per-request state, which would race).
    // Unauthenticated requests fall through so the handler keeps
    // answering with its own 401.
    const userId = await built.authenticate(req);
    if (userId && !(await built.membershipAllowed(userId)))
      return membershipRequired();
  }
  return built.invite(replay());
});
