/**
 * Moov invite/friends/blocks service (preparation only; not deployed).
 *
 * The service is transport- and database-agnostic so it can be tested locally
 * with a mock store. `index.ts` wires it to Supabase Edge Functions.
 *
 * Security invariants:
 * - Invite codes are generated on the server with a CSPRNG, or chosen by
 *   their owner (claim); either way they are only ever returned to the owner.
 * - The database receives HMAC-SHA256(code, pepper) plus the code
 *   AES-256-GCM-encrypted under a key HKDF-derived from the pepper (own
 *   info/AAD, separate from signup codes), so the owner can see the code
 *   again. It never holds the code in plain text. The pepper lives in
 *   Edge Function secrets, never in the database, client, logs or audit rows.
 * - Friend requests by code/@handle always get the same generic response for
 *   valid, missing, expired, blocked, self, duplicate and already-friend
 *   outcomes. Acceptance is always manual; a code never adds anyone.
 * - Identity always comes from the authenticated session (the handler passes
 *   `actorId`); request bodies never carry sender/owner claims.
 */

export const INVITE_CODE_RE = /^\d{4}$/;
// Matches public.profiles.username in migration 0001 (exact handle only).
export const HANDLE_RE = /^[a-z0-9_]{3,24}$/;
export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const GENERIC_CODE_RESULT = Object.freeze({
  status: "received",
  message: "Se o código estiver válido, o pedido será enviado.",
});
export const GENERIC_HANDLE_RESULT = Object.freeze({
  status: "received",
  message: "Se o usuário estiver válido, o pedido será enviado.",
});

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const INVITE_TTL_MS = 30 * DAY_MS;
const MAX_ROTATE_ATTEMPTS = 20;

export class InviteServiceError extends Error {
  constructor(code, message, options = {}) {
    super(message);
    this.name = "InviteServiceError";
    this.code = code;
    this.status = options.status ?? 400;
    this.retryAfterSeconds = options.retryAfterSeconds ?? null;
  }
}

function fail(code, message, options) {
  throw new InviteServiceError(code, message, options);
}

const encoder = new TextEncoder();

export function bytesToHex(bytes) {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** HMAC-SHA256 hex digest with domain separation. Pepper never leaves here. */
export async function hmacHex(pepper, domain, value) {
  if (typeof pepper !== "string" || pepper.length < 32) {
    fail("server_misconfigured", "Serviço indisponível.", { status: 503 });
  }
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(pepper),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(`moov:${domain}:v1:${value}`),
  );
  return bytesToHex(new Uint8Array(signature));
}

/** Uniform 0000-9999 from a CSPRNG (rejection sampling, no modulo bias). */
export function generateInviteCode(randomValues = (array) => crypto.getRandomValues(array)) {
  const array = new Uint16Array(1);
  // 60000 is the largest multiple of 10000 that fits in a uint16.
  do {
    randomValues(array);
  } while (array[0] >= 60000);
  return String(array[0] % 10000).padStart(4, "0");
}

const b64encode = (bytes) => btoa(String.fromCharCode(...bytes));
const b64decode = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function friendCodeKey(pepper) {
  const material = await crypto.subtle.importKey(
    "raw", encoder.encode(pepper), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: encoder.encode("moov"),
      info: encoder.encode("friend-invite-code-encryption:v1") },
    material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function encryptFriendInviteCode(pepper, code) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode("moov:friend-invite-code:v1") },
    await friendCodeKey(pepper), encoder.encode(code));
  const packed = new Uint8Array(iv.length + cipher.byteLength);
  packed.set(iv); packed.set(new Uint8Array(cipher), iv.length);
  return b64encode(packed);
}

export async function decryptFriendInviteCode(pepper, packedText) {
  try {
    const packed = b64decode(String(packedText ?? ""));
    if (packed.length <= 12) return null;
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: packed.slice(0, 12),
        additionalData: encoder.encode("moov:friend-invite-code:v1") },
      await friendCodeKey(pepper), packed.slice(12));
    const code = new TextDecoder().decode(plain);
    return INVITE_CODE_RE.test(code) ? code : null;
  } catch { return null; }
}

function windowStart(now, sizeMs) {
  return new Date(Math.floor(now / sizeMs) * sizeMs).toISOString();
}

function assertActor(actorId) {
  if (typeof actorId !== "string" || !UUID_RE.test(actorId)) {
    fail("unauthenticated", "Entre na sua conta para continuar.", { status: 401 });
  }
}

function assertUuid(value, name) {
  if (typeof value !== "string" || !UUID_RE.test(value)) {
    fail("invalid_input", `${name} inválido.`);
  }
  return value.toLowerCase();
}

/**
 * @param {object} options
 * @param {object} options.store  Persistence adapter (see supabase-store.js).
 * @param {string} options.invitePepper  Secret, >= 32 chars, Edge Function env only.
 * @param {number} [options.invitePepperVersion]
 * @param {string|null} [options.previousInvitePepper]  For pepper rotation:
 *   codes issued under the previous pepper stay findable until they expire.
 * @param {number|null} [options.previousInvitePepperVersion]
 * @param {string} options.rateLimitPepper  Separate secret for subject/IP HMACs.
 * @param {() => number} [options.now]
 * @param {(ms:number)=>Promise<void>} [options.sleep]
 * @param {number} [options.genericFloorMs]  Minimum latency for generic
 *   friend-request responses, to blunt timing oracles.
 */
export function createInviteService({
  store,
  invitePepper,
  invitePepperVersion = 1,
  previousInvitePepper = null,
  previousInvitePepperVersion = null,
  rateLimitPepper,
  now = () => Date.now(),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  genericFloorMs = 150,
} = {}) {
  if (!store || typeof store !== "object") fail("server_misconfigured", "Serviço indisponível.", { status: 503 });
  if (typeof invitePepper !== "string" || invitePepper.length < 32) {
    fail("server_misconfigured", "Serviço indisponível.", { status: 503 });
  }
  if (typeof rateLimitPepper !== "string" || rateLimitPepper.length < 32) {
    fail("server_misconfigured", "Serviço indisponível.", { status: 503 });
  }
  if (!Number.isInteger(invitePepperVersion) || invitePepperVersion < 1) {
    fail("server_misconfigured", "Serviço indisponível.", { status: 503 });
  }
  if ((previousInvitePepper == null) !== (previousInvitePepperVersion == null)) {
    fail("server_misconfigured", "Serviço indisponível.", { status: 503 });
  }

  async function audit(actorId, eventType, targetId = null, ip = null) {
    // Best-effort: auditing must never break the operation, and must never
    // contain the code, tokens, e-mail or a plaintext IP.
    try {
      await store.audit({
        actorId,
        eventType,
        targetType: targetId ? "profile" : null,
        targetId,
        ipHmacHex: ip ? await hmacHex(rateLimitPepper, "audit-ip", ip) : null,
      });
    } catch {
      // Intentionally swallowed; the platform log gets no sensitive detail.
    }
  }

  async function hitLimit({ subjectType, subject, action, limit, windowMs }) {
    const subjectHmacHex = await hmacHex(rateLimitPepper, `rate:${subjectType}`, subject);
    const result = await store.hitRateLimit({
      subjectType,
      subjectHmacHex,
      action,
      windowStart: windowStart(now(), windowMs),
      limit,
    });
    if (!result?.allowed) {
      fail("rate_limited", "Muitas tentativas. Tente novamente mais tarde.", {
        status: 429,
        retryAfterSeconds: Math.max(1, Math.ceil(result?.retryAfterSeconds ?? 60)),
      });
    }
  }

  /**
   * Invite lookup is the abuse-sensitive path (only 10k combinations), so it
   * is limited per account, per IP and per account+IP before any lookup.
   * Attempts are counted, not distinct codes: that is stricter than the
   * 3-5 distinct/hour target and needs no stored code digests.
   */
  async function limitFriendRequest(actorId, ip) {
    await hitLimit({
      subjectType: "account",
      subject: actorId,
      action: "invite_request",
      limit: 5,
      windowMs: HOUR_MS,
    });
    if (ip) {
      await hitLimit({
        subjectType: "account_ip",
        subject: `${actorId}|${ip}`,
        action: "invite_request",
        limit: 5,
        windowMs: HOUR_MS,
      });
      await hitLimit({
        subjectType: "ip",
        subject: ip,
        action: "invite_request",
        limit: 20,
        windowMs: HOUR_MS,
      });
    }
  }

  async function limitAction(actorId, action, limit = 60) {
    await hitLimit({
      subjectType: "account",
      subject: actorId,
      action,
      limit,
      windowMs: HOUR_MS,
    });
  }

  async function withGenericFloor(startedAt, result) {
    const elapsed = now() - startedAt;
    if (genericFloorMs > 0 && elapsed < genericFloorMs) {
      await sleep(genericFloorMs - elapsed);
    }
    return result;
  }

  async function codeDigests(code) {
    const digests = [
      {
        codeHmacHex: await hmacHex(invitePepper, "invite-code", code),
        pepperVersion: invitePepperVersion,
      },
    ];
    if (previousInvitePepper) {
      digests.push({
        codeHmacHex: await hmacHex(previousInvitePepper, "invite-code", code),
        pepperVersion: previousInvitePepperVersion,
      });
    }
    return digests;
  }

  // Contrato do cliente: PublicProfile {id, handle, displayName, avatarUrl};
  // handle/displayName podem ser nulos (perfil sem @usuário). Ver CONTRACT.md.
  const presentProfile = (profile) => profile && ({
    id: profile.id,
    handle: profile.handle ?? profile.username ?? null,
    displayName: profile.displayName ?? profile.display_name ?? null,
    avatarUrl: profile.avatarUrl ?? profile.avatar_url ?? null,
  });

  return Object.freeze({
    /** Perfil mínimo do próprio usuário (compõe o bootstrap do cliente). */
    async getProfile(actorId) {
      assertActor(actorId);
      const profile = store.getProfileById ? await store.getProfileById(actorId) : null;
      if (!profile) fail("not_found", "Perfil não encontrado.", { status: 404 });
      return { profile: presentProfile(profile) };
    },

    /**
     * The owner's active code, decrypted here from the stored
     * ciphertext. Codes issued before the ciphertext existed (or
     * under an unknown pepper version) come back with code: null.
     */
    async getInviteCode(actorId) {
      assertActor(actorId);
      const active = await store.getActiveInvite(actorId);
      if (!active || new Date(active.expiresAt).getTime() <= now()) {
        return { active: false, code: null, expiresAt: null };
      }
      let code = null;
      if (active.codeCiphertext) {
        const pepper = active.pepperVersion === invitePepperVersion
          ? invitePepper
          : active.pepperVersion === previousInvitePepperVersion
            ? previousInvitePepper : null;
        if (pepper) code = await decryptFriendInviteCode(pepper, active.codeCiphertext);
      }
      return { active: true, code, expiresAt: active.expiresAt };
    },

    /** Generates a new code, revoking the previous one immediately. */
    async rotateInviteCode(actorId, ip = null) {
      assertActor(actorId);
      await hitLimit({
        subjectType: "account",
        subject: actorId,
        action: "invite_rotate",
        limit: 10,
        windowMs: DAY_MS,
      });
      const expiresAt = new Date(now() + INVITE_TTL_MS).toISOString();
      for (let attempt = 0; attempt < MAX_ROTATE_ATTEMPTS; attempt += 1) {
        const code = generateInviteCode();
        const codeHmacHex = await hmacHex(invitePepper, "invite-code", code);
        // Atomic in the store/RPC: revoke expired codes, refuse a code that
        // is active for someone else, revoke the owner's old code, insert.
        const inserted = await store.rotateInvite({
          userId: actorId,
          codeHmacHex,
          pepperVersion: invitePepperVersion,
          expiresAt,
          codeCiphertext: await encryptFriendInviteCode(invitePepper, code),
        });
        if (inserted) {
          await audit(actorId, "invite_rotated", null, ip);
          return { code, expiresAt };
        }
      }
      fail("invite_unavailable", "Não foi possível gerar um código agora.", { status: 503 });
    },

    /**
     * Claims a code chosen by the owner, replacing the previous one.
     * Unlike friend requests this is not generic: the owner is told
     * when the code is already active for someone else (409). Same
     * daily limit as rotation, so codes cannot be probed by claiming.
     */
    async claimInviteCode(actorId, code, ip = null) {
      assertActor(actorId);
      const normalized = typeof code === "string" ? code.trim() : "";
      if (!INVITE_CODE_RE.test(normalized)) {
        fail("invalid_input", "O código precisa ter exatamente 4 dígitos.");
      }
      await hitLimit({
        subjectType: "account",
        subject: actorId,
        action: "invite_rotate",
        limit: 10,
        windowMs: DAY_MS,
      });
      const expiresAt = new Date(now() + INVITE_TTL_MS).toISOString();
      const inserted = await store.rotateInvite({
        userId: actorId,
        codeHmacHex: await hmacHex(invitePepper, "invite-code", normalized),
        pepperVersion: invitePepperVersion,
        expiresAt,
        codeCiphertext: await encryptFriendInviteCode(invitePepper, normalized),
      });
      if (!inserted) {
        fail("code_taken", "Este código já está em uso.", { status: 409 });
      }
      await audit(actorId, "invite_claimed", null, ip);
      return { code: normalized, expiresAt };
    },

    /**
     * Creates a pending request if (and only if) everything checks out in
     * the store/RPC: code active, not self, no block in either direction,
     * not already friends, no pending duplicate, pending limits respected.
     * Every domain outcome returns the identical generic result.
     */
    async requestFriendByCode(actorId, code, ip = null) {
      assertActor(actorId);
      const startedAt = now();
      await limitFriendRequest(actorId, ip);
      const normalized = typeof code === "string" ? code.trim() : "";
      if (INVITE_CODE_RE.test(normalized)) {
        const ownerId = await store.findInviteOwner(await codeDigests(normalized));
        if (ownerId && ownerId !== actorId) {
          const created = await store.createFriendRequest(actorId, ownerId);
          if (created) await audit(actorId, "friend_request_created", ownerId, ip);
        }
      }
      return withGenericFloor(startedAt, { ...GENERIC_CODE_RESULT });
    },

    /** Exact @handle only; there is deliberately no user directory/search. */
    async requestFriendByHandle(actorId, handle, ip = null) {
      assertActor(actorId);
      const startedAt = now();
      await limitFriendRequest(actorId, ip);
      const normalized =
        typeof handle === "string" ? handle.trim().replace(/^@/, "").toLowerCase() : "";
      if (HANDLE_RE.test(normalized)) {
        const profile = await store.findProfileByHandle(normalized);
        if (profile?.id && profile.id !== actorId) {
          const created = await store.createFriendRequest(actorId, profile.id);
          if (created) await audit(actorId, "friend_request_created", profile.id, ip);
        }
      }
      return withGenericFloor(startedAt, { ...GENERIC_HANDLE_RESULT });
    },

    async listFriends(actorId) {
      assertActor(actorId);
      return { friends: (await store.listFriends(actorId)).map(presentProfile) };
    },

    async listFriendRequests(actorId) {
      assertActor(actorId);
      const { incoming = [], outgoing = [] } = await store.listFriendRequests(actorId);
      // Contrato: incoming {id, from, createdAt}; outgoing {id, to, createdAt}.
      const shape = (item, key) => ({
        id: item.id,
        [key]: presentProfile(item.from ?? item.to ?? item.profile ?? null),
        createdAt: item.createdAt ?? null,
        expiresAt: item.expiresAt ?? null,
      });
      return {
        incoming: incoming.map((item) => shape(item, "from")),
        outgoing: outgoing.map((item) => shape(item, "to")),
      };
    },

    async listBlocks(actorId) {
      assertActor(actorId);
      return { blocks: (await store.listBlocks(actorId)).map(presentProfile) };
    },

    /** Manual acceptance: only the addressee can accept/refuse. */
    async respondFriendRequest(actorId, requestId, action, ip = null) {
      assertActor(actorId);
      const id = assertUuid(requestId, "requestId");
      if (!["accept", "refuse", "cancel"].includes(action)) {
        fail("invalid_input", "Ação inválida.");
      }
      await limitAction(actorId, "friend_request_respond");
      const before = action === "accept" && store.getFriendRequest
        ? await store.getFriendRequest(id) : null;
      const done = await store.respondFriendRequest({ requestId: id, actorId, action });
      if (!done) {
        // Same answer for missing, expired, already answered or not yours.
        fail("not_found", "Pedido não encontrado.", { status: 404 });
      }
      const eventType = {
        accept: "friend_request_accepted",
        refuse: "friend_request_refused",
        cancel: "friend_request_cancelled",
      }[action];
      await audit(actorId, eventType, null, ip);
      if (action !== "accept") return { status: action === "refuse" ? "refused" : "cancelled" };
      const friend = before?.requesterId && store.getProfileById
        ? presentProfile(await store.getProfileById(before.requesterId)) : null;
      return { status: "accepted", friend };
    },

    async removeFriend(actorId, userId, ip = null) {
      assertActor(actorId);
      const targetId = assertUuid(userId, "userId");
      await limitAction(actorId, "friend_remove");
      if (targetId !== actorId) {
        await store.removeFriend(actorId, targetId);
        await audit(actorId, "friend_removed", targetId, ip);
      }
      return { status: "removed" };
    },

    /**
     * Blocking removes the friendship and cancels pending requests in both
     * directions (atomic in the store/RPC) and keeps working after the
     * blocked person rotates their invite code.
     */
    async blockUser(actorId, userId, ip = null) {
      assertActor(actorId);
      const targetId = assertUuid(userId, "userId");
      await limitAction(actorId, "user_block");
      if (targetId !== actorId) {
        await store.blockUser(actorId, targetId);
        await audit(actorId, "user_blocked", targetId, ip);
      }
      return { status: "blocked" };
    },

    async unblockUser(actorId, userId, ip = null) {
      assertActor(actorId);
      const targetId = assertUuid(userId, "userId");
      await limitAction(actorId, "user_unblock");
      if (targetId !== actorId) {
        await store.unblockUser(actorId, targetId);
        await audit(actorId, "user_unblocked", targetId, ip);
      }
      return { status: "unblocked" };
    },
  });
}
