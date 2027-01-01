/**
 * Moov social client, wired by app/shared/backend.js behind the
 * public config (empty = disabled, nothing is faked).
 *
 * Security rules:
 * - The client never sends sender_id, role, friendship or membership claims.
 *   The server derives identity from the authenticated session and authorizes
 *   every operation again.
 * - No secret belongs in this module or its config. `getAccessToken` returns
 *   only the current user's short-lived session token.
 * - Invite-code lookup is intentionally opaque: domain failures are mapped to
 *   the same generic result so the UI cannot reveal whether a code exists.
 */

const INVITE_CODE_RE = /^\d{4}$/;
const HANDLE_RE = /^@[a-z0-9_]{3,24}$/;
const REACTION_RE =
  /^\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*$/u;
const SHARE_TYPES = new Set(["movie", "tv", "music", "album", "playlist", "artist"]);
const MAX_TEXT_LENGTH = 4000;
const MAX_GROUP_MEMBERS = 50;
const MAX_GROUP_IMAGE_BYTES = 65536;
const GROUP_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const SECRET_CONFIG_KEYS = /(secret|service.?role|private|pepper|password|api.?key)/i;

export class MoovSocialError extends Error {
  constructor(code, message, options = {}) {
    super(message);
    this.name = "MoovSocialError";
    this.code = code;
    this.status = options.status ?? null;
    this.retryable = Boolean(options.retryable);
    this.cause = options.cause;
  }
}

function fail(code, message) {
  throw new MoovSocialError(code, message);
}

function assertPlainObject(value, name) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    fail("invalid_input", `${name} deve ser um objeto.`);
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function cleanId(value, name) {
  if (typeof value !== "string") fail("invalid_input", `${name} inválido.`);
  const id = value.trim();
  if (!UUID_RE.test(id)) fail("invalid_input", `${name} inválido.`);
  return id;
}

function cleanText(value, name, { required = false, max = MAX_TEXT_LENGTH } = {}) {
  if (value == null && !required) return null;
  if (typeof value !== "string") fail("invalid_input", `${name} inválido.`);
  const text = value.trim();
  if (required && !text) fail("invalid_input", `${name} é obrigatório.`);
  if (text.length > max) fail("invalid_input", `${name} é muito longo.`);
  return text || null;
}

function cleanCursor(value) {
  if (value == null) return null;
  if (typeof value !== "string") fail("invalid_input", "cursor inválido.");
  const cursor = value.trim();
  if (!cursor || cursor.length > 256 || /[\u0000-\u001f\u007f]/.test(cursor)) {
    fail("invalid_input", "cursor inválido.");
  }
  return cursor;
}

function cleanLimit(value, fallback = 50) {
  if (value == null) return fallback;
  if (!Number.isInteger(value) || value < 1) fail("invalid_input", "limit inválido.");
  return Math.min(value, 100);
}

function cleanMutationId(value) {
  if (value == null) {
    if (!globalThis.crypto?.randomUUID) {
      fail("crypto_unavailable", "Não foi possível gerar um identificador seguro.");
    }
    return globalThis.crypto.randomUUID();
  }
  return cleanId(value, "clientMutationId");
}

function cleanHttpsUrl(value, name) {
  if (value == null) return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    fail("invalid_input", `${name} inválido.`);
  }
  if (url.protocol !== "https:" || url.username || url.password) {
    fail("invalid_input", `${name} deve ser HTTPS e não conter credenciais.`);
  }
  return url.href;
}

function cleanShare(share) {
  if (share == null) return null;
  assertPlainObject(share, "share");
  if (!SHARE_TYPES.has(share.type)) fail("invalid_input", "Tipo de compartilhamento inválido.");
  return {
    type: share.type,
    externalId: share.externalId == null ? null : cleanText(String(share.externalId), "externalId", { required: true, max: 128 }),
    title: cleanText(share.title, "title", { required: true, max: 300 }),
    subtitle: cleanText(share.subtitle, "subtitle", { max: 300 }),
    imageUrl: cleanHttpsUrl(share.imageUrl, "imageUrl"),
    url: cleanHttpsUrl(share.url, "url"),
  };
}

function cleanMessagePayload(input) {
  assertPlainObject(input, "message");
  const payload = {
    text: cleanText(input.text, "text"),
    share: cleanShare(input.share),
    replyToMessageId:
      input.replyToMessageId == null ? null : cleanId(input.replyToMessageId, "replyToMessageId"),
  };
  if (!payload.text && !payload.share) {
    fail("invalid_input", "A mensagem precisa de texto ou compartilhamento.");
  }
  return payload;
}

function normalizeTransportError(error) {
  if (error instanceof MoovSocialError) return error;
  const status = Number.isInteger(error?.status) ? error.status : null;
  const code = typeof error?.code === "string" ? error.code : "request_failed";
  const retryable =
    error?.retryable === true || status === 408 || status === 429 || (status != null && status >= 500);
  return new MoovSocialError(code, "Não foi possível concluir a operação.", {
    status,
    retryable,
    cause: error,
  });
}

/**
 * @param {object} options
 * @param {(request: {operation:string, body:object, accessToken:string, signal?:AbortSignal}) => Promise<any>} options.request
 *   Adapter for Supabase Edge Functions/RPCs. It must send the session token
 *   through the platform's normal Authorization mechanism.
 * @param {() => Promise<string|null>} options.getAccessToken
 * @param {number} [options.timeoutMs]
 */
export function createMoovSocialClient({ request, getAccessToken, timeoutMs = 15000, ...rest } = {}) {
  if (typeof request !== "function") fail("invalid_config", "request é obrigatório.");
  if (typeof getAccessToken !== "function") fail("invalid_config", "getAccessToken é obrigatório.");
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1000 || timeoutMs > 60000) {
    fail("invalid_config", "timeoutMs inválido.");
  }
  for (const key of Object.keys(rest)) {
    if (SECRET_CONFIG_KEYS.test(key)) {
      fail("invalid_config", "Segredos não podem ser configurados no cliente.");
    }
  }

  async function call(operation, body = {}, { signal } = {}) {
    const accessToken = await getAccessToken();
    if (!accessToken || typeof accessToken !== "string") {
      throw new MoovSocialError("unauthenticated", "Entre na sua conta para continuar.");
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onAbort = () => controller.abort(signal?.reason);
    if (signal?.aborted) controller.abort(signal.reason);
    else signal?.addEventListener("abort", onAbort, { once: true });

    try {
      return await request({ operation, body, accessToken, signal: controller.signal });
    } catch (error) {
      if (controller.signal.aborted && !signal?.aborted) {
        throw new MoovSocialError("timeout", "A operação demorou demais.", {
          retryable: true,
          cause: error,
        });
      }
      throw normalizeTransportError(error);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }

  return Object.freeze({
    /**
     * Initial private state, composed from the server operations that
     * exist (there is no single bootstrap operation on the server).
     */
    async bootstrap(options) {
      const [profile, friends, friendRequests, blocks, conversations] =
        await Promise.all([
          call("social.profile.get", {}, options),
          call("social.friends.list", {}, options),
          call("social.friend_requests.list", {}, options),
          call("social.blocks.list", {}, options),
          call("social.conversations.list", { cursor: null, limit: 50 }, options),
        ]);
      return Object.freeze({ profile, friends, friendRequests, blocks, conversations });
    },

    getProfile(options) {
      return call("social.profile.get", {}, options);
    },

    listFriends(options) {
      return call("social.friends.list", {}, options);
    },

    listFriendRequests(options) {
      return call("social.friend_requests.list", {}, options);
    },

    listBlocks(options) {
      return call("social.blocks.list", {}, options);
    },

    cancelFriendRequest(requestId, options) {
      return call(
        "social.friend_requests.cancel",
        { requestId: cleanId(requestId, "requestId") },
        options,
      );
    },

    /**
     * Own invite code. The server stores it AES-GCM-encrypted (key only
     * in the function environment) and returns it only to its owner.
     * Response: { active, code, expiresAt } (code null when none/legacy).
     */
    getInviteCode(options) {
      return call("social.invite_code.get", {}, options);
    },

    /**
     * Registers a chosen 4-digit code (e.g. the one already known on
     * this device) if it is free; 409 code_taken when someone else
     * already uses it. Replaces the previous code.
     */
    claimInviteCode(code, options) {
      if (typeof code !== "string" || !INVITE_CODE_RE.test(code.trim())) {
        fail("invalid_invite_code", "Informe o código de 4 dígitos.");
      }
      return call("social.invite_code.claim", { code: code.trim() }, options);
    },

    /** Rotating revokes the previous code immediately. */
    rotateInviteCode(options) {
      return call("social.invite_code.rotate", {}, options);
    },

    /**
     * Sends a friend request. The server response must be generic and the
     * request still requires manual acceptance by the other person.
     */
    async requestFriendByCode(code, options) {
      if (typeof code !== "string" || !INVITE_CODE_RE.test(code.trim())) {
        fail("invalid_invite_code", "Informe o código de 4 dígitos.");
      }
      try {
        await call("social.friend_requests.create_by_code", { code: code.trim() }, options);
      } catch (error) {
        // Preserve auth/network/rate-limit failures, but do not expose domain
        // details such as nonexistent, expired, blocked or already-friends.
        if (error.code === "unauthenticated" || error.code === "timeout" || error.retryable) throw error;
      }
      return Object.freeze({ status: "received" });
    },

    /** Exact handle only; there is deliberately no user directory/search. */
    async requestFriendByHandle(handle, options) {
      const normalized = typeof handle === "string" ? handle.trim() : "";
      if (!HANDLE_RE.test(normalized)) fail("invalid_handle", "Informe o @usuário exato.");
      try {
        await call(
          "social.friend_requests.create_by_handle",
          { handle: normalized.toLowerCase() },
          options,
        );
      } catch (error) {
        if (error.code === "unauthenticated" || error.code === "timeout" || error.retryable) throw error;
      }
      return Object.freeze({ status: "received" });
    },

    acceptFriendRequest(requestId, options) {
      return call("social.friend_requests.accept", { requestId: cleanId(requestId, "requestId") }, options);
    },

    refuseFriendRequest(requestId, options) {
      return call("social.friend_requests.refuse", { requestId: cleanId(requestId, "requestId") }, options);
    },

    removeFriend(userId, options) {
      return call("social.friends.remove", { userId: cleanId(userId, "userId") }, options);
    },

    blockUser(userId, options) {
      return call("social.blocks.create", { userId: cleanId(userId, "userId") }, options);
    },

    unblockUser(userId, options) {
      return call("social.blocks.remove", { userId: cleanId(userId, "userId") }, options);
    },

    /** Server returns the canonical DM; repeated calls must not duplicate it. */
    openDm(friendId, options) {
      return call("social.conversations.open_dm", { friendId: cleanId(friendId, "friendId") }, options);
    },

    createGroup({ title, memberIds, clientMutationId } = {}, options) {
      if (!Array.isArray(memberIds)) fail("invalid_input", "memberIds inválido.");
      const members = [...new Set(memberIds.map((id) => cleanId(id, "memberId")))];
      if (members.length < 2 || members.length > MAX_GROUP_MEMBERS) {
        fail("invalid_input", "O grupo precisa de 2 a 50 amigos.");
      }
      return call(
        "social.conversations.create_group",
        {
          title: cleanText(title, "title", { required: true, max: 120 }),
          memberIds: members,
          clientMutationId: cleanMutationId(clientMutationId),
        },
        options,
      );
    },

    listConversations({ cursor, limit } = {}, options) {
      return call(
        "social.conversations.list",
        { cursor: cleanCursor(cursor), limit: cleanLimit(limit, 50) },
        options,
      );
    },

    renameGroup(conversationId, title, options) {
      return call(
        "social.conversations.rename",
        {
          conversationId: cleanId(conversationId, "conversationId"),
          title: cleanText(title, "title", { required: true, max: 120 }),
        },
        options,
      );
    },

    /**
     * Group image: any active member may set/replace/remove it
     * (unlike rename/members, owner-only). The app downscales to
     * at most 200x200 first; the server revalidates type,
     * signature and decoded size (max 64 KiB), stores it
     * AES-256-GCM-encrypted and never exposes a public URL.
     * Pass image=null to remove.
     */
    setGroupImage(conversationId, image, options) {
      let clean = null;
      if (image != null) {
        assertPlainObject(image, "image");
        if (!GROUP_IMAGE_TYPES.has(image.contentType)) {
          fail("invalid_input", "Formato de imagem inválido.");
        }
        const dataBase64 = image.dataBase64;
        if (typeof dataBase64 !== "string" || !dataBase64
            || dataBase64.length > Math.ceil(MAX_GROUP_IMAGE_BYTES / 3) * 4
            || !/^[A-Za-z0-9+/]+={0,2}$/.test(dataBase64)) {
          fail("invalid_input", "Imagem inválida ou grande demais.");
        }
        clean = { contentType: image.contentType, dataBase64 };
      }
      return call(
        "social.conversations.set_image",
        { conversationId: cleanId(conversationId, "conversationId"), image: clean },
        options,
      );
    },

    /** Decrypted on the server, for active participants only. */
    getGroupImage(conversationId, options) {
      return call(
        "social.conversations.get_image",
        { conversationId: cleanId(conversationId, "conversationId") },
        options,
      );
    },

    /** Owner/admin only on the server; members must be friends. */
    setGroupMembers(conversationId, memberIds, options) {
      if (!Array.isArray(memberIds)) fail("invalid_input", "memberIds inválido.");
      const members = [...new Set(memberIds.map((id) => cleanId(id, "memberId")))];
      if (members.length < 2 || members.length > MAX_GROUP_MEMBERS) {
        fail("invalid_input", "O grupo precisa de 2 a 50 amigos.");
      }
      return call(
        "social.conversations.set_members",
        { conversationId: cleanId(conversationId, "conversationId"), memberIds: members },
        options,
      );
    },

    leaveConversation(conversationId, options) {
      return call(
        "social.conversations.leave",
        { conversationId: cleanId(conversationId, "conversationId") },
        options,
      );
    },

    /** Per-user state only; never changes the conversation for other members. */
    setConversationState(conversationId, state = {}, options) {
      assertPlainObject(state, "state");
      const body = { conversationId: cleanId(conversationId, "conversationId") };
      for (const key of ["archived", "muted", "pinned"]) {
        if (state[key] !== undefined) {
          if (typeof state[key] !== "boolean") fail("invalid_input", `${key} inválido.`);
          body[key] = state[key];
        }
      }
      if (Object.keys(body).length === 1) fail("invalid_input", "Nenhum estado informado.");
      return call("social.conversations.set_state", body, options);
    },

    markConversationRead(conversationId, lastReadMessageId, options) {
      return call(
        "social.conversations.mark_read",
        {
          conversationId: cleanId(conversationId, "conversationId"),
          lastReadMessageId: cleanId(lastReadMessageId, "lastReadMessageId"),
        },
        options,
      );
    },

    /**
     * Cursor pagination. The cursor is opaque and server-issued; clients must
     * not construct it from timestamps or message contents.
     */
    listMessages(conversationId, { cursor, limit } = {}, options) {
      return call(
        "social.messages.list",
        {
          conversationId: cleanId(conversationId, "conversationId"),
          cursor: cleanCursor(cursor),
          limit: cleanLimit(limit, 20),
        },
        options,
      );
    },

    /**
     * Sends one message and resolves only with the server ACK. Reusing the
     * same clientMutationId on retry must return the original message rather
     * than create a duplicate.
     */
    async sendMessage(conversationId, message, options) {
      return call(
        "social.messages.send",
        {
          conversationId: cleanId(conversationId, "conversationId"),
          clientMutationId: cleanMutationId(message?.clientMutationId),
          ...cleanMessagePayload(message),
        },
        options,
      );
    },

    editMessage(messageId, message, options) {
      const payload = cleanMessagePayload(message);
      return call(
        "social.messages.edit",
        { messageId: cleanId(messageId, "messageId"), ...payload },
        options,
      );
    },

    /** Server creates a tombstone; other members receive the deletion state. */
    deleteMessage(messageId, options) {
      return call("social.messages.delete", { messageId: cleanId(messageId, "messageId") }, options);
    },

    /** One reaction per user/message; setting another replaces the previous. */
    setReaction(messageId, reaction, options) {
      if (typeof reaction !== "string" || !REACTION_RE.test(reaction)) {
        fail("invalid_input", "Reação inválida.");
      }
      return call(
        "social.messages.reaction.set",
        { messageId: cleanId(messageId, "messageId"), reaction },
        options,
      );
    },

    removeReaction(messageId, options) {
      return call(
        "social.messages.reaction.remove",
        { messageId: cleanId(messageId, "messageId") },
        options,
      );
    },

    /** Pin state is per user unless the backend later defines shared pins. */
    setMessagePinned(messageId, pinned, options) {
      if (typeof pinned !== "boolean") fail("invalid_input", "pinned inválido.");
      return call(
        "social.messages.pin.set",
        { messageId: cleanId(messageId, "messageId"), pinned },
        options,
      );
    },
  });
}
