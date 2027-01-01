/**
 * Supabase store adapter for the invite service (preparation only).
 *
 * Uses the service-role client, which bypasses RLS; it must only ever run
 * inside the Edge Function. Multi-step invariants (rate limit increment,
 * code rotation, request creation, acceptance, blocking) go through the
 * atomic RPCs in database/migrations/0006_invite_rpcs.sql so concurrent calls cannot
 * duplicate friendships/requests or slip past limits.
 *
 * bytea columns are exchanged with PostgREST in hex format ("\x...").
 */

const bytea = (hex) => `\\x${hex}`;

function unwrap({ data, error }) {
  if (error) throw new Error("database_error");
  return data;
}

function publicProfile(row) {
  if (!row) return null;
  // Minimal profile only: never e-mail or account data.
  return {
    id: row.id,
    handle: row.username ?? null,
    displayName: row.display_name,
    avatarUrl: row.avatar_url ?? null,
  };
}

export function createSupabaseStore(client) {
  async function profilesById(ids) {
    const unique = [...new Set(ids)].filter(Boolean);
    if (unique.length === 0) return new Map();
    const rows = unwrap(
      await client
        .from("profiles")
        .select("id, username, display_name, avatar_url")
        .in("id", unique)
        .is("deleted_at", null),
    );
    return new Map(rows.map((row) => [row.id, publicProfile(row)]));
  }

  return Object.freeze({
    async hitRateLimit({ subjectType, subjectHmacHex, action, windowStart, limit }) {
      const rows = unwrap(
        await client.rpc("moov_rate_limit_hit", {
          p_subject_type: subjectType,
          p_subject_hmac: bytea(subjectHmacHex),
          p_action: action,
          p_window_start: windowStart,
          p_limit: limit,
        }),
      );
      const row = Array.isArray(rows) ? rows[0] : rows;
      return {
        allowed: Boolean(row?.allowed),
        retryAfterSeconds: row?.retry_after_seconds ?? null,
      };
    },

    async getActiveInvite(userId) {
      const row = unwrap(
        await client
          .from("invite_codes")
          .select("expires_at, code_ciphertext, pepper_version")
          .eq("user_id", userId)
          .is("revoked_at", null)
          .maybeSingle(),
      );
      return row ? {
        expiresAt: row.expires_at,
        codeCiphertext: row.code_ciphertext ?? null,
        pepperVersion: row.pepper_version,
      } : null;
    },

    async rotateInvite({ userId, codeHmacHex, pepperVersion, expiresAt, codeCiphertext }) {
      const inserted = unwrap(
        await client.rpc("moov_rotate_invite_code", {
          p_user_id: userId,
          p_code_hmac: bytea(codeHmacHex),
          p_pepper_version: pepperVersion,
          p_expires_at: expiresAt,
          p_code_ciphertext: codeCiphertext ?? null,
        }),
      );
      return inserted === true;
    },

    async findInviteOwner(digests) {
      for (const { codeHmacHex, pepperVersion } of digests) {
        const row = unwrap(
          await client
            .from("invite_codes")
            .select("user_id")
            .eq("code_hmac", bytea(codeHmacHex))
            .eq("pepper_version", pepperVersion)
            .is("revoked_at", null)
            .gt("expires_at", new Date().toISOString())
            .maybeSingle(),
        );
        if (row?.user_id) return row.user_id;
      }
      return null;
    },

    async getProfileById(userId) {
      const row = unwrap(
        await client
          .from("profiles")
          .select("id, username, display_name, avatar_url")
          .eq("id", userId)
          .is("deleted_at", null)
          .maybeSingle(),
      );
      return publicProfile(row);
    },

    async getFriendRequest(requestId) {
      const row = unwrap(
        await client
          .from("friend_requests")
          .select("id, requester_id, addressee_id, status")
          .eq("id", requestId)
          .maybeSingle(),
      );
      return row && {
        id: row.id, requesterId: row.requester_id,
        addresseeId: row.addressee_id, status: row.status,
      };
    },

    async findProfileByHandle(handle) {
      const row = unwrap(
        await client
          .from("profiles")
          .select("id, username, display_name, avatar_url")
          .eq("username", handle)
          .is("deleted_at", null)
          .maybeSingle(),
      );
      return publicProfile(row);
    },

    async createFriendRequest(requesterId, addresseeId) {
      const created = unwrap(
        await client.rpc("moov_create_friend_request", {
          p_requester_id: requesterId,
          p_addressee_id: addresseeId,
        }),
      );
      return created === true;
    },

    async respondFriendRequest({ requestId, actorId, action }) {
      const done = unwrap(
        await client.rpc("moov_respond_friend_request", {
          p_request_id: requestId,
          p_actor_id: actorId,
          p_action: action,
        }),
      );
      return done === true;
    },

    async listFriends(userId) {
      const rows = unwrap(
        await client
          .from("friendships")
          .select("user_low, user_high, created_at")
          .or(`user_low.eq.${userId},user_high.eq.${userId}`)
          .order("created_at", { ascending: true }),
      );
      const profiles = await profilesById(
        rows.map((row) => (row.user_low === userId ? row.user_high : row.user_low)),
      );
      return rows
        .map((row) => profiles.get(row.user_low === userId ? row.user_high : row.user_low))
        .filter(Boolean);
    },

    async listFriendRequests(userId) {
      const rows = unwrap(
        await client
          .from("friend_requests")
          .select("id, requester_id, addressee_id, created_at, expires_at")
          .eq("status", "pending")
          .gt("expires_at", new Date().toISOString())
          .or(`requester_id.eq.${userId},addressee_id.eq.${userId}`)
          .order("created_at", { ascending: false }),
      );
      const profiles = await profilesById(
        rows.flatMap((row) => [row.requester_id, row.addressee_id]),
      );
      const incoming = [];
      const outgoing = [];
      for (const row of rows) {
        const otherId = row.requester_id === userId ? row.addressee_id : row.requester_id;
        const item = {
          id: row.id,
          profile: profiles.get(otherId) ?? null,
          createdAt: row.created_at,
          expiresAt: row.expires_at,
        };
        if (row.addressee_id === userId) incoming.push(item);
        else outgoing.push(item);
      }
      return { incoming, outgoing };
    },

    async listBlocks(userId) {
      const rows = unwrap(
        await client
          .from("blocks")
          .select("blocked_id, created_at")
          .eq("blocker_id", userId)
          .order("created_at", { ascending: false }),
      );
      const profiles = await profilesById(rows.map((row) => row.blocked_id));
      return rows.map((row) => profiles.get(row.blocked_id)).filter(Boolean);
    },

    async removeFriend(userId, targetId) {
      const [low, high] = [userId, targetId].sort();
      unwrap(
        await client.from("friendships").delete().eq("user_low", low).eq("user_high", high),
      );
    },

    async blockUser(blockerId, blockedId) {
      unwrap(
        await client.rpc("moov_block_user", {
          p_blocker_id: blockerId,
          p_blocked_id: blockedId,
        }),
      );
    },

    async unblockUser(blockerId, blockedId) {
      unwrap(
        await client
          .from("blocks")
          .delete()
          .eq("blocker_id", blockerId)
          .eq("blocked_id", blockedId),
      );
    },

    async audit({ actorId, eventType, targetType, targetId, ipHmacHex }) {
      unwrap(
        await client.from("audit_events").insert({
          actor_id: actorId,
          event_type: eventType,
          target_type: targetType,
          target_id: targetId,
          metadata: {},
          ip_hmac: ipHmacHex ? bytea(ipHmacHex) : null,
        }),
      );
    },
  });
}
