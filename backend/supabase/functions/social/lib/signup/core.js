/**
 * Moov signup-by-invite + admin invite panel (preparation only).
 * Account creation happens here, server-side, only after a valid
 * admin-issued invite code is reserved. Public Supabase signups must
 * be disabled so this is the only creation path. Friend codes never
 * create accounts. Admin is a database record checked on every call.
 * The invite digits are also stored AES-GCM-encrypted (key derived
 * from the invite pepper, which only exists in the function
 * environment) so the admin panel can show them again. The database
 * never holds the code in plain text; decryption happens here, only
 * after requireAdmin. Codes created before this have no ciphertext
 * and are reported without digits. Each successful signup also
 * records who used the code (account, name, e-mail, time) in
 * signup_invite_uses, readable only by the admin through this
 * function, so the panel shows who used each code. Name and e-mail
 * are masked here, on the server, before the panel response, so
 * the full values never travel to the device in that list (the
 * device may end up in someone else's hands).
 *
 * Members (0017/0020/0021): a new account created with an
 * invite code is born with an active membership for the
 * duration chosen when the code was created (30d, 90d, 6m
 * default, 1y or lifetime; granted here right after
 * creation); after that, or if the
 * grant fails, it requests renewal and the admin approves for
 * a period of days. The
 * member.state/member.request operations live here; the lock on
 * friends/messages is enforced in index.ts before dispatch, and
 * on tv_list_items/realtime by database policies. Admin data
 * operations (invites, users, memberships) additionally require
 * a password confirmation from this app session (admin.reauth;
 * the client keeps it only in memory and asks again when the
 * app reopens, and the server caps the window at 12 hours), so
 * an unlocked device in someone else's hands cannot manage the
 * panel. Intentional break: an old panel build that never calls
 * admin.reauth stops listing invites (403 reauth_required) until
 * updated; admin.me and admin.reauth themselves stay open to the
 * admin so the panel can ask for the password.
 */
export const INVITE_CODE_RE = /^\d{4}$/;
// Lista fechada de durações do membro por código (0021). O
// cliente só escolhe uma destas; qualquer outra coisa é
// recusada aqui e de novo na RPC.
export const MEMBER_DURATIONS = ["30d", "90d", "6m", "1y", "lifetime"];
const HOUR_MS = 3_600_000;
export class SignupError extends Error {
  constructor(code, message, status = 400, retryAfterSeconds = null) {
    super(message); this.code = code; this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}
const fail = (c, m, s, r) => { throw new SignupError(c, m, s, r); };
const GENERIC = "Não foi possível concluir o cadastro. Confira os dados e o código de convite e tente novamente.";
const encoder = new TextEncoder();
export async function hmacHex(pepper, domain, value) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(pepper),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key,
    encoder.encode(`moov:${domain}:v1:${value}`));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, "0")).join("");
}
const b64encode = bytes => btoa(String.fromCharCode(...bytes));
const b64decode = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));
async function inviteCodeKey(pepper) {
  const material = await crypto.subtle.importKey("raw", encoder.encode(pepper),
    "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: encoder.encode("moov"),
      info: encoder.encode("signup-invite-code-encryption:v1") },
    material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
export async function encryptInviteCode(pepper, code) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode("moov:signup-invite-code:v1") },
    await inviteCodeKey(pepper), encoder.encode(code));
  const packed = new Uint8Array(iv.length + cipher.byteLength);
  packed.set(iv); packed.set(new Uint8Array(cipher), iv.length);
  return b64encode(packed);
}
export async function decryptInviteCode(pepper, packedText) {
  try {
    const packed = b64decode(String(packedText ?? ""));
    if (packed.length <= 12) return null;
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: packed.slice(0, 12),
        additionalData: encoder.encode("moov:signup-invite-code:v1") },
      await inviteCodeKey(pepper), packed.slice(12));
    const code = new TextDecoder().decode(plain);
    return INVITE_CODE_RE.test(code) ? code : null;
  } catch { return null; }
}
// Máscara para exibição no painel: mantém só o começo, com o
// tamanho ajustado ao dado para nome/e-mail curto não vazar quase
// inteiro. Nome: primeira palavra mascarada, resto oculto.
// E-mail: começo da parte local + domínio.
export function maskDisplayName(name) {
  const clean = String(name ?? "").trim();
  if (!clean) return null;
  const [first, ...rest] = clean.split(/\s+/);
  const keep = first.length >= 6 ? 3 : first.length >= 4 ? 2 : 1;
  return first.slice(0, keep) + "***" + (rest.length ? " ***" : "");
}
export function maskEmail(email) {
  const clean = String(email ?? "").trim().toLowerCase();
  const at = clean.lastIndexOf("@");
  if (at <= 0 || at === clean.length - 1) return clean ? "***" : null;
  const local = clean.slice(0, at);
  const keep = local.length >= 5 ? 2 : 1;
  return local.slice(0, keep) + "***" + clean.slice(at);
}
export function generateInviteCode(randomValues = a => crypto.getRandomValues(a)) {
  const a = new Uint16Array(1);
  do { randomValues(a); } while (a[0] >= 60000);
  return String(a[0] % 10000).padStart(4, "0");
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Teto da confirmação de senha do painel no servidor: 12 horas.
// No app, a confirmação vale pela sessão (só em memória; fechar
// e reabrir o app pede a senha de novo, sair do painel não).
// O teto evita janela eterna se o app ficar aberto por dias.
const REAUTH_MS = 12 * HOUR_MS;
// verifyPassword(email, password) -> boolean and
// admin.getUserEmail(id)/admin.deleteUser(id) are injected by
// index.ts (anon sign-in + service-role admin API). Optional so
// older wiring/tests keep working; the operations that need them
// fail closed with server_misconfigured when absent.
export function createSignupService({ store, admin, invitePepper, invitePepperVersion = 1,
  rateLimitPepper, verifyPassword = null, now = () => Date.now() } = {}) {
  if (!store || !admin) fail("server_misconfigured", "Serviço indisponível.", 503);
  for (const p of [invitePepper, rateLimitPepper])
    if (typeof p !== "string" || p.length < 32) fail("server_misconfigured", "Serviço indisponível.", 503);

  async function rateLimit(subject, action, limit, subjectType = "ip") {
    const r = await store.hitRateLimit({
      subjectType, action, limit,
      subjectHmacHex: await hmacHex(rateLimitPepper, "signup-rate", subject),
      windowStart: new Date(Math.floor(now() / HOUR_MS) * HOUR_MS).toISOString(),
    });
    if (!r.allowed) fail("rate_limited", "Muitas tentativas. Aguarde um pouco e tente novamente.", 429, r.retryAfterSeconds);
  }
  // Shared bucket for admin write operations (invites, users,
  // memberships): 60/hour per admin account.
  const adminWriteLimit = actorId =>
    rateLimit(`account:${actorId}`, "admin_write", 60, "account");
  // Senha do painel: o limite de 5/hora conta só tentativas
  // INCORRETAS (conta e IP). Antes de conferir, consulta sem
  // contar; senha errada registra a falha nos dois baldes; acerto
  // limpa o contador da janela atual. Sem as RPCs da migração
  // 0019 no store, volta ao comportamento antigo (conta toda
  // tentativa) em vez de ficar sem limite.
  const REAUTH_LIMIT = 5;
  async function reauthBuckets(actorId, ip) {
    const windowStart = new Date(Math.floor(now() / HOUR_MS) * HOUR_MS).toISOString();
    return Promise.all([
      { subjectType: "account", action: "admin_reauth", windowStart,
        subjectHmacHex: await hmacHex(rateLimitPepper, "signup-rate", `account:${actorId}`) },
      { subjectType: "ip", action: "admin_reauth_ip", windowStart,
        subjectHmacHex: await hmacHex(rateLimitPepper, "signup-rate", `ip:${ip || "unknown"}`) },
    ]);
  }
  async function reauthCheck(buckets) {
    if (!store.checkRateLimit) return false; // store antigo: conta na entrada
    for (const bucket of buckets) {
      const r = await store.checkRateLimit({ ...bucket,
        windowSeconds: HOUR_MS / 1000, limit: REAUTH_LIMIT });
      if (!r.allowed)
        fail("rate_limited", "Muitas tentativas. Aguarde um pouco e tente novamente.", 429, r.retryAfterSeconds);
    }
    return true;
  }
  async function reauthCountFailure(buckets) {
    for (const bucket of buckets)
      await store.hitRateLimit({ ...bucket, limit: REAUTH_LIMIT }).catch(() => {});
  }
  async function reauthClearFailures(buckets) {
    if (!store.resetRateLimit) return;
    for (const bucket of buckets)
      await store.resetRateLimit(bucket).catch(() => {});
  }
  async function requireAdmin(actorId) {
    if (!actorId || !(await store.isAdmin(actorId)))
      fail("forbidden", "Sem acesso a esta área.", 403);
  }
  // Recent password confirmation for admin data operations.
  // admin.me/admin.reauth/admin.reauth.clear do NOT call this.
  async function requireReauth(actorId) {
    const until = await store.getAdminReauth(actorId);
    const untilMs = until instanceof Date ? until.getTime()
      : until ? Date.parse(until) : NaN;
    if (!(untilMs > now()))
      fail("reauth_required", "Confirme sua senha para continuar.", 403);
  }
  async function requireAdminReauth(actorId) {
    await requireAdmin(actorId);
    await requireReauth(actorId);
  }
  function validDays(days) {
    return Number.isInteger(days) && days >= 1 && days <= 3650;
  }
  // Maps the text results of the membership/invite RPCs.
  function mapAdminResult(result, notFoundMessage) {
    if (result === "ok") return { ok: true };
    if (result === "forbidden") fail("forbidden", "Sem acesso a esta área.", 403);
    if (result === "not_found") fail("not_found", notFoundMessage, 404);
    if (result === "invalid")
      fail("invalid_input", "Informe um prazo de 1 a 3650 dias.");
    fail("internal_error", "Não foi possível concluir a operação.", 500);
  }

  return Object.freeze({
    async signupByInvite({ email, password, displayName, code } = {}, ip = null) {
      const cleanEmail = String(email ?? "").trim().toLowerCase();
      const cleanCode = String(code ?? "").replace(/\D/g, "");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail) || cleanEmail.length > 254 ||
          typeof password !== "string" || password.length < 10 || password.length > 128 ||
          !INVITE_CODE_RE.test(cleanCode)) fail("invalid_input", GENERIC);
      await rateLimit(`ip:${ip || "unknown"}`, "signup_invite", 10);
      await rateLimit(`email:${cleanEmail}`, "signup_invite_email", 5);
      const codeHmacHex = await hmacHex(invitePepper, "signup-invite-code", cleanCode);
      const reservedId = await store.reserveSignupInvite({ codeHmacHex, pepperVersion: invitePepperVersion });
      if (!reservedId) fail("invite_invalid", GENERIC);
      const cleanName = String(displayName ?? "").trim().slice(0, 60);
      let createdUserId = null;
      try {
        const created = await admin.createUser({ email: cleanEmail, password,
          displayName: cleanName });
        createdUserId = created?.id ?? created ?? null;
      } catch {
        await store.releaseSignupInvite(reservedId).catch(() => {});
        fail("signup_refused", GENERIC);
      }
      // Registro de quem usou o código (controle do admin). A conta
      // já existe: se o registro falhar (ex.: migração 0015 ainda
      // não aplicada), o cadastro não é desfeito nem repetido.
      await store.recordSignupInviteUse?.({
        inviteId: reservedId, userId: createdUserId,
        displayName: cleanName || null, email: cleanEmail,
      }).catch(() => {});
      // Membro inicial com a duração do código usado
      // (migrações 0020/0021; código antigo sem duração vale
      // 6 meses): quem cria a conta já entra usando o
      // app, sem ativação no painel. Se a concessão falhar, a
      // conta NÃO é desfeita: fica sem membro, cai na tela de
      // pedir renovação e o admin ativa pelo painel. A falha é
      // registrada no log da função (sem e-mail nem código).
      try {
        if (!UUID_RE.test(String(createdUserId ?? "")))
          throw new Error("missing_user_id");
        const grant = await store.grantSignupMembership?.(
          { userId: createdUserId, inviteId: reservedId });
        if (grant !== "ok" && grant !== "admin")
          console.error("signup membership grant not applied:", grant);
      } catch (error) {
        console.error("signup membership grant failed:",
          error?.message || "unknown");
      }
      // Confirmation e-mail is best-effort here; the account exists and
      // "resend confirmation" in the app covers a lost message.
      await admin.sendConfirmation(cleanEmail).catch(() => {});
      return { status: "needs_email_confirmation" };
    },
    async adminMe(actorId) { return { isAdmin: Boolean(actorId && await store.isAdmin(actorId)) }; },
    async memberState(actorId) {
      // No migration yet -> store throws database_error and the
      // client degrades (treats as unknown, does not lock out).
      const s = await store.membershipState(actorId);
      return { state: s.state, isAdmin: Boolean(s.isAdmin),
        expiresAt: s.expiresAt ?? null,
        lifetime: Boolean(s.lifetime),
        requestPending: Boolean(s.requestPending),
        requestCreatedAt: s.requestCreatedAt ?? null,
        startedAt: s.startedAt ?? null };
    },
    async requestMembership(actorId, ip = null) {
      void ip;
      await rateLimit(`account:${actorId}`, "member_request", 5, "account");
      const result = await store.requestMembership(actorId);
      if (result === "ok") return { status: "pending" };
      if (result === "already_pending") return { status: "already_pending" };
      if (result === "active") return { status: "active" };
      if (result === "admin") return { status: "admin" };
      // not_found (profile gone/deleted) or anything unexpected:
      // generic refusal, nothing about the account leaks.
      fail("forbidden", "Sem acesso a esta área.", 403);
    },
    async adminReauth(actorId, { password } = {}, ip = null) {
      await requireAdmin(actorId);
      if (typeof password !== "string" || password.length < 1 || password.length > 128)
        fail("invalid_input", "Informe sua senha.");
      if (!verifyPassword || !admin.getUserEmail)
        fail("server_misconfigured", "Serviço indisponível.", 503);
      const buckets = await reauthBuckets(actorId, ip);
      // Consulta sem contar: barrado só se já houver 5 falhas na
      // hora ou bloqueio progressivo vigente. Store antigo, sem a
      // consulta, conta a tentativa na entrada (comportamento
      // anterior) para nunca ficar sem limite.
      const checked = await reauthCheck(buckets);
      if (!checked) await reauthCountFailure(buckets);
      const email = await admin.getUserEmail(actorId).catch(() => null);
      if (!email)
        fail("internal_error", "Não foi possível confirmar a senha.", 500);
      const ok = await verifyPassword(email, password).catch(() => false);
      if (!ok) {
        // Só a senha errada consome o limite.
        if (checked) await reauthCountFailure(buckets);
        fail("invalid_password", "Senha incorreta.", 403);
      }
      // Acerto não conta e limpa as falhas da janela atual.
      if (checked) await reauthClearFailures(buckets);
      const verifiedUntil = new Date(now() + REAUTH_MS).toISOString();
      await store.setAdminReauth(actorId, verifiedUntil);
      return { verifiedUntil };
    },
    async adminReauthClear(actorId) {
      await requireAdmin(actorId);
      await store.clearAdminReauth(actorId);
      return { ok: true };
    },
    async listInvites(actorId) {
      await requireAdminReauth(actorId);
      const rows = await store.listSignupInvites(actorId);
      const invites = await Promise.all(rows.map(async ({ codeCiphertext, pepperVersion, ...inv }) => ({
        ...inv,
        // Quem usou: nome e e-mail mascarados aqui, no servidor,
        // para o dado completo não viajar para o aparelho.
        uses: Array.isArray(inv.uses) ? inv.uses.map(u => ({
          ...u,
          displayName: maskDisplayName(u.displayName),
          email: maskEmail(u.email),
        })) : inv.uses,
        // Digits only for the authenticated admin, decrypted here.
        // Old codes (no ciphertext) or another pepper version: null.
        code: codeCiphertext && pepperVersion === invitePepperVersion
          ? await decryptInviteCode(invitePepper, codeCiphertext) : null,
      })));
      return { invites };
    },
    async createInvite(actorId, { label = null, maxUses = 1, ttlDays = 30, code: customCode = null, memberDuration = "6m" } = {}) {
      await requireAdminReauth(actorId);
      await adminWriteLimit(actorId);
      const uses = Math.min(Math.max(Number(maxUses) || 1, 1), 100);
      // Sem validade: o código vale até os usos acabarem ou ser
      // excluído. ttlDays é aceito por compatibilidade e ignorado.
      void ttlDays;
      const expiresAt = null;
      // Código personalizado opcional: exatamente 4 dígitos. Vazio
      // gera aleatório. No banco vão o HMAC (validação) e o código
      // cifrado AES-GCM (exibição no painel), nunca o texto puro;
      // duplicar código ativo é recusado pelo índice único (a RPC
      // devolve null na colisão).
      const custom = customCode === null || customCode === undefined
        || String(customCode).trim() === "" ? null : String(customCode).trim();
      if (custom !== null && !INVITE_CODE_RE.test(custom))
        fail("invalid_input", "O código personalizado precisa ter exatamente 4 dígitos.");
      // Duração do membro: lista fechada, nada arbitrário.
      const duration = memberDuration ?? "6m";
      if (!MEMBER_DURATIONS.includes(duration))
        fail("invalid_input", "Escolha um tempo de membro válido.");
      for (let attempt = 0; attempt < (custom ? 1 : 20); attempt++) {
        const code = custom || generateInviteCode();
        const id = await store.adminCreateSignupInvite({
          adminId: actorId, label: label ? String(label).trim().slice(0, 60) : null,
          maxUses: uses, expiresAt, pepperVersion: invitePepperVersion,
          codeHmacHex: await hmacHex(invitePepper, "signup-invite-code", code),
          codeCiphertext: await encryptInviteCode(invitePepper, code),
          memberDuration: duration,
        });
        if (id) return { id, code, maxUses: uses, expiresAt,
          memberDuration: duration };
      }
      if (custom) fail("invite_duplicate", "Esse código já existe e está ativo. Escolha outro ou exclua o atual.");
      fail("internal_error", "Não foi possível criar o código.", 500);
    },
    async revokeInvite(actorId, { id } = {}) {
      await requireAdminReauth(actorId);
      if (!/^[0-9a-f-]{36}$/i.test(String(id ?? ""))) fail("invalid_input", "Código inválido.");
      await adminWriteLimit(actorId);
      return { revoked: await store.adminRevokeSignupInvite({ adminId: actorId, id }) };
    },
    async deleteInvite(actorId, { id } = {}) {
      await requireAdminReauth(actorId);
      if (!UUID_RE.test(String(id ?? ""))) fail("invalid_input", "Código inválido.");
      await adminWriteLimit(actorId);
      const result = await store.adminDeleteSignupInvite({ adminId: actorId, id });
      if (result === "has_uses")
        fail("has_uses", "Este código já foi usado e fica no histórico.", 409);
      if (result === "not_revoked")
        fail("not_revoked", "Exclua o código antes de remover do histórico.", 409);
      return mapAdminResult(result, "Código não encontrado.");
    },
    async listUsers(actorId) {
      await requireAdminReauth(actorId);
      const rows = await store.adminListUsers(actorId);
      const users = await Promise.all(rows.map(async row => {
        const { inviteCodeCiphertext,
          invitePepperVersion: rowPepperVersion, ...user } = row;
        return {
          ...user,
          // Display name is public inside the app and the admin
          // needs it to manage/rename; e-mail stays masked here,
          // on the server, like the invite uses list.
          email: maskEmail(user.email),
          inviteCode: inviteCodeCiphertext
            && rowPepperVersion === invitePepperVersion
            ? await decryptInviteCode(invitePepper, inviteCodeCiphertext)
            : null,
        };
      }));
      return { users };
    },
    // Trocar o próprio nome de exibição (Perfil): só a linha do
    // ator, tirado do token; limite por conta contra abuso.
    async renameSelf(actorId, { displayName } = {}) {
      const name = String(displayName ?? "").trim();
      if (name.length < 1 || name.length > 60)
        fail("invalid_input", "Informe um nome de 1 a 60 caracteres.");
      await rateLimit(`account:${actorId}`, "rename_self", 10, "account");
      const ok = await store.renameSelf({ userId: actorId, displayName: name });
      if (!ok) fail("not_found", "Conta não encontrada.", 404);
      return { ok: true, displayName: name };
    },
    async renameUser(actorId, { userId, displayName } = {}) {
      await requireAdminReauth(actorId);
      const name = String(displayName ?? "").trim();
      if (!UUID_RE.test(String(userId ?? "")) || name.length < 1 || name.length > 60)
        fail("invalid_input", "Informe um nome de 1 a 60 caracteres.");
      await adminWriteLimit(actorId);
      const ok = await store.adminRenameUser(
        { adminId: actorId, userId, displayName: name });
      if (!ok) fail("not_found", "Usuário não encontrado.", 404);
      return { ok: true };
    },
    async deleteUser(actorId, { userId } = {}) {
      await requireAdminReauth(actorId);
      if (!UUID_RE.test(String(userId ?? "")))
        fail("invalid_input", "Usuário inválido.");
      if (userId === actorId)
        fail("forbidden", "Você não pode excluir a própria conta.", 403);
      if (await store.isAdmin(userId))
        fail("forbidden", "Não é possível excluir um administrador.", 403);
      await adminWriteLimit(actorId);
      if (!admin.deleteUser)
        fail("server_misconfigured", "Serviço indisponível.", 503);
      // Auth deletion cascades profile/friendships/memberships;
      // invite uses stay with user_id null, messages stay authorless.
      try {
        await admin.deleteUser(userId);
      } catch {
        fail("internal_error", "Não foi possível excluir o usuário.", 500);
      }
      return { ok: true };
    },
    async setMembership(actorId, { userId, days = null, blocked = null, deactivate = null } = {}) {
      await requireAdminReauth(actorId);
      if (!UUID_RE.test(String(userId ?? "")))
        fail("invalid_input", "Usuário inválido.");
      // Exactly one mode: block, deactivate, or grant/extend days.
      const modes = [blocked === true, deactivate === true,
        days !== null && days !== undefined].filter(Boolean).length;
      if (modes !== 1)
        fail("invalid_input", "Informe o que fazer com o acesso.");
      if (days !== null && days !== undefined && !validDays(days))
        fail("invalid_input", "Informe um prazo de 1 a 3650 dias.");
      await adminWriteLimit(actorId);
      const result = await store.adminSetMembership({
        adminId: actorId, userId,
        days: blocked === true || deactivate === true ? null : days,
        blocked: blocked === true,
      });
      return mapAdminResult(result, "Usuário não encontrado.");
    },
    async decideMembershipRequest(actorId, { requestId, approve, days = null } = {}) {
      await requireAdminReauth(actorId);
      if (!UUID_RE.test(String(requestId ?? "")) || typeof approve !== "boolean")
        fail("invalid_input", "Pedido inválido.");
      if (approve && !validDays(days))
        fail("invalid_input", "Informe um prazo de 1 a 3650 dias.");
      await adminWriteLimit(actorId);
      const result = await store.adminDecideMembershipRequest({
        adminId: actorId, requestId, approve,
        days: approve ? days : null,
      });
      return mapAdminResult(result, "Pedido não encontrado.");
    },
  });
}
