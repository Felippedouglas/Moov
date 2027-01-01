const bytea = hex => `\\x${hex}`;
const unwrap = ({ data, error }) => { if (error) throw new Error("database_error"); return data; };
export function createSupabaseStore(client) {
  return Object.freeze({
    async hitRateLimit({ subjectType, subjectHmacHex, action, windowStart, limit }) {
      const rows = unwrap(await client.rpc("moov_rate_limit_hit", {
        p_subject_type: subjectType, p_subject_hmac: bytea(subjectHmacHex),
        p_action: action, p_window_start: windowStart, p_limit: limit }));
      const row = Array.isArray(rows) ? rows[0] : rows;
      return { allowed: Boolean(row?.allowed), retryAfterSeconds: row?.retry_after_seconds ?? null };
    },
    // Consulta o limite sem registrar tentativa (migração 0019):
    // usada antes de conferir a senha do painel, para o acerto
    // não consumir o limite de tentativas incorretas.
    async checkRateLimit({ subjectType, subjectHmacHex, action, windowStart, windowSeconds, limit }) {
      const rows = unwrap(await client.rpc("moov_rate_limit_check", {
        p_subject_type: subjectType, p_subject_hmac: bytea(subjectHmacHex),
        p_action: action, p_window_start: windowStart,
        p_window_seconds: windowSeconds, p_limit: limit }));
      const row = Array.isArray(rows) ? rows[0] : rows;
      return { allowed: Boolean(row?.allowed), retryAfterSeconds: row?.retry_after_seconds ?? null };
    },
    // Limpa o contador da janela atual após um acerto (migração 0019).
    async resetRateLimit({ subjectType, subjectHmacHex, action, windowStart }) {
      unwrap(await client.rpc("moov_rate_limit_reset", {
        p_subject_type: subjectType, p_subject_hmac: bytea(subjectHmacHex),
        p_action: action, p_window_start: windowStart }));
    },
    async isAdmin(userId) {
      return unwrap(await client.rpc("moov_is_admin", { p_user_id: userId })) === true;
    },
    async reserveSignupInvite({ codeHmacHex, pepperVersion }) {
      return unwrap(await client.rpc("moov_reserve_signup_invite", {
        p_code_hmac: bytea(codeHmacHex), p_pepper_version: pepperVersion })) || null;
    },
    async releaseSignupInvite(id) {
      unwrap(await client.rpc("moov_release_signup_invite", { p_id: id }));
    },
    async recordSignupInviteUse({ inviteId, userId, displayName, email }) {
      unwrap(await client.rpc("moov_record_signup_invite_use", {
        p_invite_id: inviteId, p_user_id: userId ?? null,
        p_display_name: displayName ?? null, p_email: email }));
    },
    async listSignupInvites(adminId) {
      // One query, only when the panel opens: the RPC returns each
      // code with its recorded uses aggregated (no N+1). If
      // migration 0015 has not been applied yet, fall back to the
      // plain table read so the panel keeps working (uses unknown).
      if (adminId) {
        const rpc = await client.rpc("moov_admin_list_signup_invites",
          { p_admin_id: adminId });
        if (!rpc.error) {
          return unwrap(rpc).map(r => ({ id: r.id, label: r.label,
            maxUses: r.max_uses, useCount: r.use_count,
            expiresAt: r.expires_at, revokedAt: r.revoked_at,
            createdAt: r.created_at,
            memberDuration: r.member_duration ?? null,
            codeCiphertext: r.code_ciphertext ?? null,
            pepperVersion: r.pepper_version ?? null,
            uses: (Array.isArray(r.uses) ? r.uses : []).map(u => ({
              userId: u.user_id ?? null, displayName: u.display_name ?? null,
              email: u.email ?? null, usedAt: u.used_at ?? null })) }));
        }
        if (!["PGRST202", "42883"].includes(rpc.error.code))
          throw new Error("database_error");
      }
      // If migration 0014 has not been applied yet, fall back to
      // the old column list (codes simply come back without digits).
      let result = await client.from("signup_invite_codes")
        .select("id,label,max_uses,use_count,expires_at,revoked_at,created_at,code_ciphertext,pepper_version,member_duration")
        .order("created_at", { ascending: false }).limit(200);
      if (result.error?.code === "42703") {
        result = await client.from("signup_invite_codes")
          .select("id,label,max_uses,use_count,expires_at,revoked_at,created_at")
          .order("created_at", { ascending: false }).limit(200);
      }
      const rows = unwrap(result);
      return rows.map(r => ({ id: r.id, label: r.label, maxUses: r.max_uses,
        useCount: r.use_count, expiresAt: r.expires_at,
        revokedAt: r.revoked_at, createdAt: r.created_at,
        memberDuration: r.member_duration ?? null,
        codeCiphertext: r.code_ciphertext ?? null,
        pepperVersion: r.pepper_version ?? null }));
    },
    async adminCreateSignupInvite({ adminId, codeHmacHex, pepperVersion, label, maxUses, expiresAt, codeCiphertext, memberDuration }) {
      const args = {
        p_admin_id: adminId, p_code_hmac: bytea(codeHmacHex),
        p_pepper_version: pepperVersion, p_label: label,
        p_max_uses: maxUses, p_expires_at: expiresAt };
      let result = await client.rpc("moov_admin_create_signup_invite",
        { ...args, p_code_ciphertext: codeCiphertext ?? null,
          p_member_duration: memberDuration ?? "6m" });
      // Migration 0021 not applied yet: previous signature.
      if (result.error?.code === "PGRST202")
        result = await client.rpc("moov_admin_create_signup_invite",
          { ...args, p_code_ciphertext: codeCiphertext ?? null });
      // Migration 0014 not applied yet: oldest signature.
      if (result.error?.code === "PGRST202")
        result = await client.rpc("moov_admin_create_signup_invite", args);
      return unwrap(result) || null;
    },
    async adminRevokeSignupInvite({ adminId, id }) {
      return unwrap(await client.rpc("moov_admin_revoke_signup_invite", {
        p_admin_id: adminId, p_id: id })) === true;
    },
    // Members/management (migration 0017). No pre-migration
    // fallbacks here on purpose: activation order is migration
    // first, function second. If the RPC/table is missing these
    // throw database_error and the client degrades instead of
    // guessing a membership state.
    async membershipState(userId) {
      const rows = unwrap(await client.rpc("moov_membership_state", {
        p_user_id: userId }));
      const row = Array.isArray(rows) ? rows[0] : rows;
      if (!row) throw new Error("database_error");
      return { isAdmin: row.is_admin === true, state: row.state,
        expiresAt: row.expires_at ?? null,
        lifetime: row.lifetime === true,
        requestPending: row.request_pending === true,
        requestCreatedAt: row.request_created_at ?? null,
        startedAt: row.started_at ?? null };
    },
    // Membro inicial no cadastro por convite, com a duração
    // guardada no código (migrações 0020/0021; código antigo
    // sem duração vale 6 meses). Devolve 'ok' | 'admin' |
    // 'exists' | 'not_found'; quem chama registra e segue sem
    // desfazer a conta se não for 'ok'. Sem a 0021, cai na
    // assinatura antiga (6 meses).
    async grantSignupMembership({ userId, inviteId }) {
      let result = await client.rpc("moov_grant_signup_membership", {
        p_user_id: userId, p_invite_id: inviteId ?? null });
      if (result.error?.code === "PGRST202")
        result = await client.rpc("moov_grant_signup_membership", {
          p_user_id: userId });
      return unwrap(result);
    },
    async requestMembership(userId) {
      return unwrap(await client.rpc("moov_request_membership", {
        p_user_id: userId }));
    },
    async setAdminReauth(userId, verifiedUntil) {
      unwrap(await client.from("admin_reauth").upsert({
        user_id: userId, verified_until: verifiedUntil,
        updated_at: new Date().toISOString(),
      }, { onConflict: "user_id" }));
    },
    async getAdminReauth(userId) {
      const rows = unwrap(await client.from("admin_reauth")
        .select("verified_until").eq("user_id", userId).limit(1));
      return rows?.[0]?.verified_until ?? null;
    },
    async clearAdminReauth(userId) {
      unwrap(await client.from("admin_reauth")
        .delete().eq("user_id", userId));
    },
    async adminListUsers(adminId) {
      const rows = unwrap(await client.rpc("moov_admin_list_users", {
        p_admin_id: adminId }));
      return (Array.isArray(rows) ? rows : []).map(r => ({
        userId: r.user_id, displayName: r.display_name ?? null,
        email: r.email ?? null, createdAt: r.created_at,
        isAdmin: r.is_admin === true,
        membershipState: r.membership_state,
        expiresAt: r.expires_at ?? null,
        lifetime: r.lifetime === true,
        requestId: r.request_id ?? null,
        requestCreatedAt: r.request_created_at ?? null,
        inviteLabel: r.invite_label ?? null,
        inviteUsedAt: r.invite_used_at ?? null,
        inviteCodeCiphertext: r.invite_code_ciphertext ?? null,
        invitePepperVersion: r.invite_pepper_version ?? null }));
    },
    // Renomear a si mesmo (migração 0025): o id vem do token
    // validado na função, nunca do corpo do pedido.
    async renameSelf({ userId, displayName }) {
      return unwrap(await client.rpc("moov_rename_self", {
        p_user_id: userId, p_display_name: displayName })) === true;
    },
    async adminRenameUser({ adminId, userId, displayName }) {
      return unwrap(await client.rpc("moov_admin_rename_user", {
        p_admin_id: adminId, p_user_id: userId,
        p_display_name: displayName })) === true;
    },
    async adminSetMembership({ adminId, userId, days, blocked }) {
      return unwrap(await client.rpc("moov_admin_set_membership", {
        p_admin_id: adminId, p_user_id: userId,
        p_days: days ?? null, p_blocked: blocked === true }));
    },
    async adminDecideMembershipRequest({ adminId, requestId, approve, days }) {
      return unwrap(await client.rpc(
        "moov_admin_decide_membership_request", {
          p_admin_id: adminId, p_request_id: requestId,
          p_approve: approve === true, p_days: days ?? null }));
    },
    async adminDeleteSignupInvite({ adminId, id }) {
      return unwrap(await client.rpc("moov_admin_delete_signup_invite", {
        p_admin_id: adminId, p_id: id }));
    },
  });
}
