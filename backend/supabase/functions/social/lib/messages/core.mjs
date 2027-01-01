/**
 * Moov — núcleo da Edge Function de conversas/mensagens (preparação).
 *
 * Regras:
 * - Identidade vem da sessão autenticada (userId verificado fora daqui);
 *   o cliente nunca envia sender_id, papel, amizade ou participação.
 * - Corpo da mensagem e título do grupo são criptografados no servidor com
 *   AES-256-GCM, nonce aleatório de 12 bytes por registro e chave versionada
 *   fora do banco. Protege contra vazamento isolado do banco; não é E2EE.
 * - Envio só é sucesso com ACK; clientMutationId repetido devolve a
 *   mensagem original sem duplicar.
 * - Toda operação revalida participação ativa, amizade, bloqueio e autoria.
 * - Erros de domínio são genéricos (não revelam existência de conversa,
 *   mensagem ou usuário fora do alcance de quem pede).
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const REACTION_RE =
  /^\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*$/u;
const SHARE_TYPES = new Set(["movie", "tv", "music", "album", "playlist", "artist"]);
const MAX_TEXT = 4000;
const MAX_GROUP_MEMBERS = 50;
const MAX_PAYLOAD_BYTES = 32768;
// Imagem do grupo: o app redimensiona para até 200x200 antes de
// enviar; o servidor aceita no máximo 64 KiB decodificados.
const MAX_GROUP_IMAGE_BYTES = 65536;
const GROUP_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export class MessagesError extends Error {
  constructor(code, status = 400, message = "Não foi possível concluir a operação.", extra = {}) {
    super(message);
    this.name = "MessagesError";
    this.code = code;
    this.status = status;
    Object.assign(this, extra); // ex.: retryAfterSeconds no rate limit
  }
}

const invalid = () => new MessagesError("invalid_input", 400);
const notFound = () => new MessagesError("not_found", 404);
const forbidden = () => new MessagesError("forbidden", 403);

/* ---------------- validação ---------------- */

function plainObject(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw invalid();
  return v;
}
function uuid(v) {
  if (typeof v !== "string" || !UUID_RE.test(v)) throw invalid();
  return v.toLowerCase();
}
function text(v, { required = false, max = MAX_TEXT } = {}) {
  if (v == null && !required) return null;
  if (typeof v !== "string") throw invalid();
  const t = v.trim();
  if (required && !t) throw invalid();
  if (t.length > max) throw invalid();
  return t || null;
}
function limit(v, fallback = 50) {
  if (v == null) return fallback;
  if (!Number.isInteger(v) || v < 1) throw invalid();
  return Math.min(v, 100);
}
function httpsUrl(v) {
  if (v == null) return null;
  let url;
  try { url = new URL(v); } catch { throw invalid(); }
  if (url.protocol !== "https:" || url.username || url.password) throw invalid();
  return url.href;
}
function cleanShare(share) {
  if (share == null) return null;
  plainObject(share);
  if (!SHARE_TYPES.has(share.type)) throw invalid();
  const externalId = share.externalId == null ? null : String(share.externalId).trim();
  if (externalId != null && (!externalId || externalId.length > 128)) throw invalid();
  return {
    type: share.type,
    externalId,
    title: text(share.title, { required: true, max: 300 }),
    subtitle: text(share.subtitle, { max: 300 }),
    imageUrl: httpsUrl(share.imageUrl),
    url: httpsUrl(share.url),
  };
}
function cleanPayload(body) {
  const payload = {
    v: 1,
    text: text(body.text),
    share: cleanShare(body.share),
    replyToMessageId: body.replyToMessageId == null ? null : uuid(body.replyToMessageId),
  };
  if (!payload.text && !payload.share) throw invalid();
  if (new TextEncoder().encode(JSON.stringify(payload)).length > MAX_PAYLOAD_BYTES) throw invalid();
  return payload;
}

/* ---------------- cursor opaco ---------------- */

const b64url = (bytes) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const unb64url = (s) => {
  const b64 = s.replaceAll("-", "+").replaceAll("_", "/").padEnd(Math.ceil(s.length / 4) * 4, "=");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
};

export function encodeCursor({ at, id }) {
  return b64url(new TextEncoder().encode(JSON.stringify({ at, id })));
}
export function decodeCursor(cursor) {
  if (cursor == null) return null;
  if (typeof cursor !== "string" || cursor.length > 256) throw invalid();
  try {
    const { at, id } = JSON.parse(new TextDecoder().decode(unb64url(cursor)));
    if (typeof at !== "string" || Number.isNaN(Date.parse(at))) throw invalid();
    return { at, id: uuid(id) };
  } catch (e) {
    if (e instanceof MessagesError) throw e;
    throw invalid();
  }
}

/* ---------------- criptografia AES-256-GCM ---------------- */

/**
 * @param {Map<number, Uint8Array>} keys versão -> chave de 32 bytes (fora do banco)
 * @param {number} currentVersion versão usada para criptografar registros novos
 */
export function createCrypto(keys, currentVersion) {
  if (!(keys instanceof Map) || !keys.has(currentVersion)) {
    throw new Error("chave de mensagens não configurada");
  }
  for (const [version, key] of keys) {
    if (!Number.isInteger(version) || version <= 0 || key?.length !== 32) {
      throw new Error("chave de mensagens inválida");
    }
  }
  const imported = new Map();
  async function cryptoKey(version) {
    if (!keys.has(version)) throw new MessagesError("decrypt_failed", 500);
    if (!imported.has(version)) {
      imported.set(version, await crypto.subtle.importKey("raw", keys.get(version), "AES-GCM", false, [
        "encrypt", "decrypt",
      ]));
    }
    return imported.get(version);
  }
  return {
    currentVersion,
    async encrypt(plaintext, aad) {
      const nonce = crypto.getRandomValues(new Uint8Array(12));
      const cipher = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv: nonce, additionalData: new TextEncoder().encode(aad) },
        await cryptoKey(currentVersion),
        new TextEncoder().encode(plaintext),
      );
      return { ciphertext: new Uint8Array(cipher), nonce, keyVersion: currentVersion };
    },
    async decrypt({ ciphertext, nonce, keyVersion }, aad) {
      try {
        const plain = await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: nonce, additionalData: new TextEncoder().encode(aad) },
          await cryptoKey(keyVersion),
          ciphertext,
        );
        return new TextDecoder().decode(plain);
      } catch {
        // Ciphertext adulterado ou AAD divergente: erro genérico, sem detalhe.
        throw new MessagesError("decrypt_failed", 500);
      }
    },
    // Variante binária (imagem do grupo): mesmo AES-256-GCM, nonce
    // aleatório por registro e AAD próprio; sem passar por texto.
    async encryptBytes(bytes, aad) {
      const nonce = crypto.getRandomValues(new Uint8Array(12));
      const cipher = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv: nonce, additionalData: new TextEncoder().encode(aad) },
        await cryptoKey(currentVersion),
        bytes,
      );
      return { ciphertext: new Uint8Array(cipher), nonce, keyVersion: currentVersion };
    },
    async decryptBytes({ ciphertext, nonce, keyVersion }, aad) {
      try {
        const plain = await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: nonce, additionalData: new TextEncoder().encode(aad) },
          await cryptoKey(keyVersion),
          ciphertext,
        );
        return new Uint8Array(plain);
      } catch {
        throw new MessagesError("decrypt_failed", 500);
      }
    },
  };
}

const messageAad = (m) => `moov:message:${m.conversationId}:${m.senderId}:${m.id}`;
const titleAad = (conversationId) => `moov:group-title:${conversationId}`;
const groupImageAad = (conversationId) => `moov:group-image:${conversationId}`;

// Base64 estrito + assinatura do arquivo conferida contra o tipo
// declarado: o servidor não confia no contentType do cliente.
function cleanGroupImage(image) {
  if (image == null) return null;
  plainObject(image);
  if (!GROUP_IMAGE_TYPES.has(image.contentType)) throw invalid();
  const b64 = image.dataBase64;
  if (typeof b64 !== "string" || !b64
      || b64.length > Math.ceil(MAX_GROUP_IMAGE_BYTES / 3) * 4
      || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) throw invalid();
  let bytes;
  try {
    bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  } catch { throw invalid(); }
  if (!bytes.length || bytes.length > MAX_GROUP_IMAGE_BYTES) throw invalid();
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e
    && bytes[3] === 0x47;
  const isWebp = bytes.length > 12
    && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF"
    && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
  const matches = image.contentType === "image/jpeg" ? isJpeg
    : image.contentType === "image/png" ? isPng : isWebp;
  if (!matches) throw invalid();
  return { contentType: image.contentType, bytes };
}
const bytesToBase64 = (bytes) => {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
};

const bytesEqual = (a, b) =>
  a?.length === b?.length && a.every((v, i) => v === b[i]);

/**
 * Limites de rate limit (0008): conta E IP (como HMAC), janela derivada
 * do servidor na RPC moov_rate_limit_hit_window. Retry idempotente não
 * consome limite — a checagem de duplicidade vem antes.
 */
export const RATE_LIMITS = {
  message_send: { account: [[60, 20], [3600, 300]], ip: [[60, 60]] },
  group_create: { account: [[3600, 5], [86400, 20]], ip: [[3600, 10]] },
  dm_open: { account: [[60, 30]], ip: [[60, 60]] },
  message_mutate: { account: [[60, 60]], ip: [] }, // editar/apagar/reagir/fixar
  group_image: { account: [[60, 10], [3600, 60]], ip: [] },
};

/* ---------------- serviço ---------------- */

/**
 * Store esperado (implementações: memória p/ testes, Supabase em produção):
 * getMembership(convId,userId), listMemberships(userId), getConversation(id),
 * createConversation(row), updateConversation(id,patch), upsertMember(row),
 * updateMember(convId,userId,patch), listMembers(convId),
 * areFriends(a,b), isBlockedEither(a,b),
 * findMessageByMutation(convId,mutationId), getMessage(id),
 * insertMessage(row), updateMessage(id,patch),
 * listMessages(convId,{cursor,limit}) -> linhas desc por (createdAt,id),
 * listReactions(messageIds), upsertReaction(row), deleteReaction(msgId,userId),
 * listPins(convId,userId), upsertPin(row), deletePin(convId,msgId,userId),
 * getProfiles?(ids)->Map, countUnread?(convId,userId,lastReadMessageId),
 * findGroupByMutation?(userId,mutationId) -> conversa c/ clientMutationFingerprint,
 * deletePinsForMessage?(messageId),
 * RPCs atômicas opcionais (0008; Supabase e memória implementam):
 * openDmAtomic({conversationId,userId,friendId}),
 * createGroupAtomic(row) -> {status,conversationId},
 * insertMessageAtomic(row) -> {status,messageId,createdAt},
 * setMessagePinAtomic({userId,messageId,pinned}) -> {status,conversationId},
 * rateLimitHit({subjectType,subjectHmac,action,windowSeconds,limit})
 *   -> {allowed,retryAfterSeconds},
 * lote opcional (0016): listConversationPageData(userId) ->
 *   {memberships,conversations,membersByConversation,profiles,
 *    unreadByConversation,lastMessageByConversation} (Maps),
 * friendBlockStatus(userId,ids) -> {friends:Set,blocked:Set},
 * setGroupMembersAtomic({actorId,conversationId,memberIds}) -> {status}
 * Linhas de mensagem: {id,conversationId,senderId,clientMutationId,ciphertext,
 * nonce,keyVersion,payloadVersion,replyToId,createdAt,editedAt,deletedAt}
 * ciphertext/nonce como Uint8Array (ciphertext vazio = tombstone).
 */
export function createMessagesService({
  store, crypto: cipher, now = () => new Date(), fingerprintKey = null,
}) {
  if (!store || !cipher) throw new Error("store e crypto são obrigatórios");
  // Pepper do fingerprint/rate limit: fora do banco, via ambiente
  // (MOOV_FINGERPRINT_PEPPER). Sem ele (só testes locais legados), usa
  // chave efêmera da instância — produção nunca pode rodar assim, pois
  // retry após reinício não casaria o fingerprint gravado.
  const pepper = fingerprintKey ?? crypto.getRandomValues(new Uint8Array(32));
  if (pepper.length < 32) throw new Error("pepper de fingerprint inválido");
  const isoNow = () => now().toISOString();

  async function hmac(textValue) {
    const key = await crypto.subtle.importKey(
      "raw", pepper, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return new Uint8Array(
      await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(textValue)));
  }
  // Fingerprint de create_group (0007): HMAC de título normalizado +
  // membros ordenados. Sem o pepper não revela título nem membros;
  // mesmo clientMutationId com outro conteúdo vira conflito, não retry.
  async function groupFingerprint(title, memberIds) {
    const normalized = title.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
    return hmac(`moov:group-fingerprint:v1:${normalized}\n${[...memberIds].sort().join(",")}`);
  }
  async function enforceRateLimit(userId, action, context = {}) {
    if (!store.rateLimitHit) return; // store legado sem RPC: sem limite
    const spec = RATE_LIMITS[action];
    const checks = [];
    for (const [windowSeconds, limit] of spec.account) {
      checks.push({ subjectType: "account", subject: `account:${userId}`, windowSeconds, limit });
    }
    if (context?.ip) {
      for (const [windowSeconds, limit] of spec.ip) {
        checks.push({ subjectType: "ip", subject: `ip:${context.ip}`, windowSeconds, limit });
      }
    }
    for (const check of checks) {
      const result = await store.rateLimitHit({
        subjectType: check.subjectType,
        subjectHmac: await hmac(`moov:rate-limit:v1:${check.subject}`),
        action, windowSeconds: check.windowSeconds, limit: check.limit,
      });
      if (!result.allowed) {
        throw new MessagesError("rate_limited", 429,
          "Muitas operações em pouco tempo. Tente novamente em instantes.",
          { retryAfterSeconds: Math.max(1, result.retryAfterSeconds ?? check.windowSeconds) });
      }
    }
  }

  async function requireMember(conversationId, userId) {
    const member = await store.getMembership(conversationId, userId);
    if (!member || member.leftAt) throw notFound();
    const conversation = await store.getConversation(conversationId);
    if (!conversation || conversation.deletedAt) throw notFound();
    return { member, conversation };
  }

  async function presentMessage(row, reactions = [], pinnedByMe = false) {
    const base = {
      id: row.id,
      conversationId: row.conversationId,
      senderId: row.senderId,
      clientMutationId: row.clientMutationId,
      replyToMessageId: row.replyToId ?? null,
      createdAt: row.createdAt,
      editedAt: row.editedAt ?? null,
      deletedAt: row.deletedAt ?? null,
      reactions,
      pinnedByMe: Boolean(pinnedByMe),
    };
    if (row.deletedAt) return { ...base, text: null, share: null };
    const plain = await cipher.decrypt(row, messageAad(row));
    const payload = JSON.parse(plain);
    return { ...base, text: payload.text ?? null, share: payload.share ?? null };
  }

  const presentState = (member) => ({
    archived: Boolean(member.archivedAt),
    muted: Boolean(member.mutedUntil && Date.parse(member.mutedUntil) > now().getTime()),
    pinned: Boolean(member.pinnedAt),
  });

  // preloaded (lote da lista, 0016): {members, profiles, unreadCount,
  // lastMessageRow} já buscados; sem ele, consulta como antes e
  // lastMessage vai null (prévia só na lista, sem consulta extra aqui).
  async function presentConversation(conversation, member, preloaded = null) {
    let title = null;
    if (conversation.kind === "group" && conversation.titleCiphertext?.length) {
      title = await cipher.decrypt(
        {
          ciphertext: conversation.titleCiphertext,
          nonce: conversation.titleNonce,
          keyVersion: conversation.titleKeyVersion,
        },
        titleAad(conversation.id),
      );
    }
    const members = preloaded?.members ?? await store.listMembers(conversation.id);
    const memberIds = members.filter((m) => !m.leftAt).map((m) => m.userId);
    const profiles = preloaded?.profiles ??
      (store.getProfiles ? await store.getProfiles(memberIds) : new Map());
    return {
      id: conversation.id,
      kind: conversation.kind,
      title,
      memberIds,
      // handle/displayName podem ser nulos (perfil sem @usuário); ver CONTRACT.md.
      members: memberIds.map((id) => profiles.get(id) ??
        { id, handle: null, displayName: null, avatarUrl: null }),
      role: member.role,
      state: presentState(member),
      unreadCount: preloaded
        ? (preloaded.unreadCount ?? 0)
        : store.countUnread
          ? await store.countUnread(conversation.id, member.userId, member.lastReadMessageId ?? null)
          : 0,
      lastReadMessageId: member.lastReadMessageId ?? null,
      // Imagem do grupo: só metadados leves na lista; o conteúdo
      // cifrado fica em tabela separada e só sai decifrado, para
      // participante, em social.conversations.get_image.
      hasImage: conversation.kind === "group" && Boolean(conversation.hasImage),
      imageVersion: Number(conversation.imageVersion) || 0,
      lastMessageAt: conversation.lastMessageAt ?? null,
      lastMessage: preloaded?.lastMessageRow
        ? await presentMessage(preloaded.lastMessageRow)
        : null,
      createdAt: conversation.createdAt,
    };
  }

  async function requireFriendNotBlocked(userId, otherId) {
    if (otherId === userId) throw invalid();
    if (!(await store.areFriends(userId, otherId))) throw forbidden();
    if (await store.isBlockedEither(userId, otherId)) throw forbidden();
  }

  return {
    async openDm(userId, body, context) {
      plainObject(body);
      const friendId = uuid(body.friendId);
      await requireFriendNotBlocked(userId, friendId);
      if (store.openDmAtomic) {
        await enforceRateLimit(userId, "dm_open", context);
        const result = await store.openDmAtomic({
          conversationId: crypto.randomUUID(), userId, friendId,
        });
        if (result.status === "forbidden") throw forbidden();
        const conversation = await store.getConversation(result.conversationId);
        const member = await store.getMembership(result.conversationId, userId);
        return { conversation: await presentConversation(conversation, member) };
      }
      const [low, high] = [userId, friendId].sort();
      let conversation = await store.findDm?.(low, high);
      if (!conversation) {
        conversation = await store.createConversation({
          id: crypto.randomUUID(), kind: "dm", dmLow: low, dmHigh: high,
          createdBy: userId, createdAt: isoNow(), lastMessageAt: null, deletedAt: null,
          titleCiphertext: null, titleNonce: null, titleKeyVersion: null,
        });
        await store.upsertMember({ conversationId: conversation.id, userId, role: "member", joinedAt: isoNow(), leftAt: null });
        await store.upsertMember({ conversationId: conversation.id, userId: friendId, role: "member", joinedAt: isoNow(), leftAt: null });
      } else {
        // Reabrir DM da qual alguém saiu reativa a participação de quem abre;
        // o outro lado só volta ao abrir também (não é reinserido à força).
        const mine = await store.getMembership(conversation.id, userId);
        if (!mine) await store.upsertMember({ conversationId: conversation.id, userId, role: "member", joinedAt: isoNow(), leftAt: null });
        else if (mine.leftAt) await store.updateMember(conversation.id, userId, { leftAt: null });
      }
      const member = await store.getMembership(conversation.id, userId);
      return { conversation: await presentConversation(conversation, member) };
    },

    async createGroup(userId, body, context) {
      plainObject(body);
      const title = text(body.title, { required: true, max: 120 });
      if (!Array.isArray(body.memberIds)) throw invalid();
      const memberIds = [...new Set(body.memberIds.map(uuid))].filter((id) => id !== userId);
      if (memberIds.length < 2 || memberIds.length > MAX_GROUP_MEMBERS) throw invalid();
      // Contrato do cliente: sempre presente; sem ele não há idempotência.
      const clientMutationId = uuid(body.clientMutationId);
      const fingerprint = await groupFingerprint(title, memberIds);
      if (store.findGroupByMutation) {
        const existing = await store.findGroupByMutation(userId, clientMutationId);
        if (existing) {
          // Mesmo id, outro título/membros: conflito, não retry (0007).
          if (existing.clientMutationFingerprint &&
              !bytesEqual(existing.clientMutationFingerprint, fingerprint)) {
            throw new MessagesError("conflict", 409);
          }
          const member = await store.getMembership(existing.id, userId);
          return { conversation: await presentConversation(existing, member), duplicate: true };
        }
      }
      if (store.friendBlockStatus) {
        // 2 consultas para todos, em vez de 2 por membro.
        const { friends, blocked } = await store.friendBlockStatus(userId, memberIds);
        for (const id of memberIds) {
          if (!friends.has(id) || blocked.has(id)) throw forbidden();
        }
      } else {
        for (const id of memberIds) await requireFriendNotBlocked(userId, id);
      }
      await enforceRateLimit(userId, "group_create", context);
      const id = crypto.randomUUID();
      const enc = await cipher.encrypt(title, titleAad(id));
      const row = {
        id, kind: "group", dmLow: null, dmHigh: null, createdBy: userId,
        createdAt: isoNow(), lastMessageAt: null, deletedAt: null,
        titleCiphertext: enc.ciphertext, titleNonce: enc.nonce, titleKeyVersion: enc.keyVersion,
        clientMutationId, clientMutationFingerprint: fingerprint, memberIds,
      };
      if (store.createGroupAtomic) {
        // RPC moov_create_group (0008): grupo + membros numa transação,
        // amizade/bloqueio revalidados dentro dela.
        const result = await store.createGroupAtomic(row);
        if (result.status === "conflict") throw new MessagesError("conflict", 409);
        if (result.status === "forbidden") throw forbidden();
        const conversation = await store.getConversation(result.conversationId);
        const member = await store.getMembership(result.conversationId, userId);
        return {
          conversation: await presentConversation(conversation, member),
          ...(result.status === "duplicate" && { duplicate: true }),
        };
      }
      let conversation;
      try {
        conversation = await store.createConversation(row);
      } catch (error) {
        // Corrida de retry: unicidade (created_by, client_mutation_id) no
        // banco (0007) devolve o grupo original em vez de duplicar.
        const raced = store.findGroupByMutation
          ? await store.findGroupByMutation(userId, clientMutationId) : null;
        if (!raced) throw error;
        if (raced.clientMutationFingerprint &&
            !bytesEqual(raced.clientMutationFingerprint, fingerprint)) {
          throw new MessagesError("conflict", 409);
        }
        const racedMember = await store.getMembership(raced.id, userId);
        return { conversation: await presentConversation(raced, racedMember), duplicate: true };
      }
      await store.upsertMember({ conversationId: id, userId, role: "owner", joinedAt: isoNow(), leftAt: null });
      for (const memberId of memberIds) {
        await store.upsertMember({ conversationId: id, userId: memberId, role: "member", joinedAt: isoNow(), leftAt: null });
      }
      const member = await store.getMembership(id, userId);
      return { conversation: await presentConversation(conversation, member) };
    },

    async listConversations(userId, body = {}) {
      plainObject(body);
      const pageSize = limit(body.limit);
      const cursor = decodeCursor(body.cursor);
      // Lote (0016): 6 consultas no total. Sem o método no store,
      // caminho antigo (1 + N + 3-4 por conversa da página).
      const batch = store.listConversationPageData
        ? await store.listConversationPageData(userId) : null;
      const memberships = (batch?.memberships ?? await store.listMemberships(userId))
        .filter((m) => !m.leftAt);
      const byId = batch ? new Map(batch.conversations.map((c) => [c.id, c])) : null;
      const items = [];
      for (const member of memberships) {
        const conversation = byId
          ? byId.get(member.conversationId)
          : await store.getConversation(member.conversationId);
        if (!conversation || conversation.deletedAt) continue;
        items.push({ conversation, member, activity: conversation.lastMessageAt ?? conversation.createdAt });
      }
      items.sort((a, b) =>
        Number(Boolean(b.member.pinnedAt)) - Number(Boolean(a.member.pinnedAt)) ||
        b.activity.localeCompare(a.activity) ||
        b.conversation.id.localeCompare(a.conversation.id));
      const after = cursor
        ? items.filter((i) => i.activity < cursor.at || (i.activity === cursor.at && i.conversation.id < cursor.id))
        : items;
      const page = after.slice(0, pageSize);
      const conversations = [];
      for (const item of page) {
        conversations.push(await presentConversation(item.conversation, item.member, batch && {
          members: batch.membersByConversation.get(item.conversation.id) ?? [],
          profiles: batch.profiles,
          unreadCount: batch.unreadByConversation.get(item.conversation.id) ?? 0,
          lastMessageRow: batch.lastMessageByConversation.get(item.conversation.id) ?? null,
        }));
      }
      const last = page.at(-1);
      return {
        items: conversations,
        nextCursor: after.length > pageSize && last
          ? encodeCursor({ at: last.activity, id: last.conversation.id })
          : null,
      };
    },

    async renameGroup(userId, body) {
      plainObject(body);
      const conversationId = uuid(body.conversationId);
      const title = text(body.title, { required: true, max: 120 });
      const { member, conversation } = await requireMember(conversationId, userId);
      if (conversation.kind !== "group") throw invalid();
      if (member.role !== "owner" && member.role !== "admin") throw forbidden();
      const enc = await cipher.encrypt(title, titleAad(conversationId));
      const updated = await store.updateConversation(conversationId, {
        titleCiphertext: enc.ciphertext, titleNonce: enc.nonce, titleKeyVersion: enc.keyVersion,
      });
      return { conversation: await presentConversation(updated, member) };
    },

    // Imagem do grupo (0023): QUALQUER membro ativo pode definir,
    // trocar ou remover — diferente de renomear/membros, que
    // seguem só do criador. A imagem é cifrada aqui (AES-256-GCM,
    // chave fora do banco) e a RPC revalida grupo + participação
    // na mesma transação. image null = remover.
    async setGroupImage(userId, body, context) {
      plainObject(body);
      const conversationId = uuid(body.conversationId);
      const image = cleanGroupImage(body.image ?? null);
      const { member, conversation } = await requireMember(conversationId, userId);
      if (conversation.kind !== "group") throw invalid();
      await enforceRateLimit(userId, "group_image", context);
      if (!store.setGroupImageAtomic) throw new MessagesError("internal_error", 500);
      const enc = image
        ? await cipher.encryptBytes(image.bytes, groupImageAad(conversationId))
        : null;
      const result = await store.setGroupImageAtomic({
        actorId: userId, conversationId,
        ciphertext: enc?.ciphertext ?? null,
        nonce: enc?.nonce ?? null,
        keyVersion: enc?.keyVersion ?? null,
        contentType: image?.contentType ?? null,
      });
      if (result.status === "not_found") throw notFound();
      if (result.status !== "ok") throw forbidden();
      const updated = await store.getConversation(conversationId);
      if (!updated || updated.deletedAt) throw notFound();
      return { conversation: await presentConversation(updated, member) };
    },

    // Conteúdo da imagem, decifrado só aqui e só para participante
    // ativo. Sem imagem: image null (o cliente volta ao ícone).
    async getGroupImage(userId, body) {
      plainObject(body);
      const conversationId = uuid(body.conversationId);
      const { conversation } = await requireMember(conversationId, userId);
      if (conversation.kind !== "group") throw invalid();
      const imageVersion = Number(conversation.imageVersion) || 0;
      if (!conversation.hasImage || !store.getGroupImage)
        return { image: null, imageVersion };
      const row = await store.getGroupImage(conversationId);
      if (!row) return { image: null, imageVersion };
      const bytes = await cipher.decryptBytes(row, groupImageAad(conversationId));
      return {
        image: {
          contentType: row.contentType,
          dataBase64: bytesToBase64(bytes),
          imageVersion,
          updatedAt: row.updatedAt ?? conversation.imageUpdatedAt ?? null,
        },
        imageVersion,
      };
    },

    // Trocar membros do grupo (0016): validação e aplicação atômicas
    // na RPC; aqui só formato, limite e tradução do status.
    async setGroupMembers(userId, body, context) {
      plainObject(body);
      const conversationId = uuid(body.conversationId);
      if (!Array.isArray(body.memberIds)) throw invalid();
      const memberIds = [...new Set(body.memberIds.map(uuid))].filter((id) => id !== userId);
      if (memberIds.length < 2 || memberIds.length > MAX_GROUP_MEMBERS) throw invalid();
      await enforceRateLimit(userId, "message_mutate", context);
      if (!store.setGroupMembersAtomic) throw new MessagesError("internal_error", 500);
      const { status } = await store.setGroupMembersAtomic({
        actorId: userId, conversationId, memberIds,
      });
      if (status === "not_found") throw notFound();
      if (status !== "ok") throw forbidden();
      const conversation = await store.getConversation(conversationId);
      const member = await store.getMembership(conversationId, userId);
      if (!conversation || conversation.deletedAt || !member || member.leftAt) throw notFound();
      return { conversation: await presentConversation(conversation, member) };
    },

    async leaveConversation(userId, body) {
      plainObject(body);
      const conversationId = uuid(body.conversationId);
      await requireMember(conversationId, userId);
      // Grupo cujo último membro ativo sai é apagado por completo
      // no servidor (0024); conversa pessoal só marca a saída.
      if (store.leaveConversationAtomic) {
        const result = await store.leaveConversationAtomic({
          actorId: userId, conversationId,
        });
        if (result.status !== "left") throw notFound();
        return { status: "left", deleted: result.deleted };
      }
      await store.updateMember(conversationId, userId, { leftAt: isoNow() });
      return { status: "left", deleted: false };
    },

    async setConversationState(userId, body) {
      plainObject(body);
      const conversationId = uuid(body.conversationId);
      const { member } = await requireMember(conversationId, userId);
      const patch = {};
      for (const [key, field] of [["archived", "archivedAt"], ["pinned", "pinnedAt"]]) {
        if (body[key] !== undefined) {
          if (typeof body[key] !== "boolean") throw invalid();
          patch[field] = body[key] ? isoNow() : null;
        }
      }
      if (body.muted !== undefined) {
        if (typeof body.muted !== "boolean") throw invalid();
        patch.mutedUntil = body.muted ? "9999-12-31T23:59:59.000Z" : null;
      }
      if (!Object.keys(patch).length) throw invalid();
      const updated = await store.updateMember(conversationId, userId, patch);
      return { state: presentState(updated ?? { ...member, ...patch }) };
    },

    async markConversationRead(userId, body) {
      plainObject(body);
      const conversationId = uuid(body.conversationId);
      const lastReadMessageId = uuid(body.lastReadMessageId);
      await requireMember(conversationId, userId);
      const message = await store.getMessage(lastReadMessageId);
      if (!message || message.conversationId !== conversationId) throw notFound();
      await store.updateMember(conversationId, userId, {
        lastReadMessageId, lastReadAt: isoNow(),
      });
      return { status: "read", lastReadMessageId };
    },

    async listMessages(userId, body) {
      plainObject(body);
      const conversationId = uuid(body.conversationId);
      await requireMember(conversationId, userId);
      const pageSize = limit(body.limit);
      const cursor = decodeCursor(body.cursor);
      const rows = await store.listMessages(conversationId, { cursor, limit: pageSize + 1 });
      const page = rows.slice(0, pageSize);
      const reactions = await store.listReactions(page.map((r) => r.id));
      const byMessage = new Map();
      for (const r of reactions) {
        if (!byMessage.has(r.messageId)) byMessage.set(r.messageId, []);
        byMessage.get(r.messageId).push({ userId: r.userId, reaction: r.reaction });
      }
      const pins = await store.listPins(conversationId, userId);
      const pinnedIds = new Set(pins.map((p) => p.messageId));
      const messages = [];
      for (const row of page) {
        messages.push(await presentMessage(row, byMessage.get(row.id) ?? [], pinnedIds.has(row.id)));
      }
      /* Barra de fixadas: na primeira pagina (sem cursor) devolve
         tambem o conteudo das fixadas, mesmo fora da pagina, numa
         consulta em lote pelos ids que faltam. Paginas antigas nao
         repetem (pinnedMessages null = manter o que o cliente tem).
         Ordem: fixada mais recente primeiro. */
      let pinnedMessages = null;
      if (!cursor) {
        const inPage = new Map(page.map((row, i) => [row.id, messages[i]]));
        const missing = pins.map((p) => p.messageId).filter((id) => !inPage.has(id));
        const extra = missing.length && store.getMessagesByIds
          ? await store.getMessagesByIds(missing) : [];
        const extraById = new Map(extra
          .filter((row) => row.conversationId === conversationId && !row.deletedAt)
          .map((row) => [row.id, row]));
        pinnedMessages = [];
        const ordered = [...pins].sort((a, b) =>
          String(b.pinnedAt ?? "").localeCompare(String(a.pinnedAt ?? "")));
        for (const pin of ordered) {
          const presented = inPage.get(pin.messageId);
          if (presented) { if (!presented.deletedAt) pinnedMessages.push(presented); continue; }
          const row = extraById.get(pin.messageId);
          if (row) pinnedMessages.push(await presentMessage(row, [], true));
        }
      }
      const last = page.at(-1);
      return {
        items: messages,
        pinnedMessageIds: [...pinnedIds],
        pinnedMessages,
        nextCursor: rows.length > pageSize && last
          ? encodeCursor({ at: last.createdAt, id: last.id })
          : null,
      };
    },

    async sendMessage(userId, body, context) {
      plainObject(body);
      const conversationId = uuid(body.conversationId);
      const clientMutationId = uuid(body.clientMutationId);
      const payload = cleanPayload(body);
      const { conversation } = await requireMember(conversationId, userId);
      if (conversation.kind === "dm") {
        const members = await store.listMembers(conversationId);
        const other = members.find((m) => m.userId !== userId);
        if (other && (await store.isBlockedEither(userId, other.userId))) throw forbidden();
      }
      const existing = await store.findMessageByMutation(conversationId, clientMutationId);
      if (existing) {
        if (existing.senderId !== userId) throw new MessagesError("conflict", 409);
        return { status: "sent", ack: true, duplicate: true, message: await presentMessage(existing) };
      }
      if (payload.replyToMessageId) {
        const target = await store.getMessage(payload.replyToMessageId);
        if (!target || target.conversationId !== conversationId) throw invalid();
      }
      // Retry idempotente já retornou acima: limite só para envio novo.
      await enforceRateLimit(userId, "message_send", context);
      const row = {
        id: crypto.randomUUID(),
        conversationId,
        senderId: userId,
        clientMutationId,
        replyToId: payload.replyToMessageId,
        createdAt: isoNow(),
        editedAt: null,
        deletedAt: null,
        payloadVersion: 1,
      };
      const enc = await cipher.encrypt(JSON.stringify(payload), messageAad(row));
      Object.assign(row, { ciphertext: enc.ciphertext, nonce: enc.nonce, keyVersion: enc.keyVersion });
      if (store.insertMessageAtomic) {
        // RPC moov_insert_message (0008): insert + last_message_at numa
        // transação, participação/bloqueio/citação revalidados nela.
        const result = await store.insertMessageAtomic(row);
        if (result.status === "conflict") throw new MessagesError("conflict", 409);
        if (result.status === "forbidden") throw forbidden();
        const saved = await store.getMessage(result.messageId);
        return {
          status: "sent", ack: true, duplicate: result.status === "duplicate",
          message: await presentMessage(saved),
        };
      }
      let saved;
      try {
        saved = await store.insertMessage(row);
      } catch (error) {
        // Corrida de retry: unicidade (conversation_id, client_mutation_id)
        // no banco devolve a original em vez de duplicar.
        const raced = await store.findMessageByMutation(conversationId, clientMutationId);
        if (raced && raced.senderId === userId) {
          return { status: "sent", ack: true, duplicate: true, message: await presentMessage(raced) };
        }
        throw error;
      }
      await store.updateConversation(conversationId, { lastMessageAt: saved.createdAt });
      return { status: "sent", ack: true, duplicate: false, message: await presentMessage(saved) };
    },

    async editMessage(userId, body, context) {
      plainObject(body);
      const messageId = uuid(body.messageId);
      const payload = cleanPayload(body);
      const row = await store.getMessage(messageId);
      if (!row || row.deletedAt) throw notFound();
      await requireMember(row.conversationId, userId);
      if (row.senderId !== userId) throw forbidden();
      // Citação é imutável: payload de edição não pode trocá-la.
      if (payload.replyToMessageId && payload.replyToMessageId !== (row.replyToId ?? null)) throw invalid();
      await enforceRateLimit(userId, "message_mutate", context);
      const enc = await cipher.encrypt(
        JSON.stringify({ ...payload, replyToMessageId: row.replyToId ?? null }),
        messageAad(row),
      );
      const updated = await store.updateMessage(messageId, {
        ciphertext: enc.ciphertext, nonce: enc.nonce, keyVersion: enc.keyVersion,
        editedAt: isoNow(),
      });
      return { message: await presentMessage(updated) };
    },

    async deleteMessage(userId, body, context) {
      plainObject(body);
      const messageId = uuid(body.messageId);
      const row = await store.getMessage(messageId);
      if (!row) throw notFound();
      await requireMember(row.conversationId, userId);
      if (row.senderId !== userId) throw forbidden();
      if (row.deletedAt) return { message: await presentMessage(row) };
      await enforceRateLimit(userId, "message_mutate", context);
      const updated = await store.updateMessage(messageId, {
        ciphertext: new Uint8Array(0), deletedAt: isoNow(),
      });
      // Pin não pode apontar para conteúdo apagado (0007/0008).
      await store.deletePinsForMessage?.(messageId);
      return { message: await presentMessage(updated) };
    },

    async setReaction(userId, body, context) {
      plainObject(body);
      const messageId = uuid(body.messageId);
      if (typeof body.reaction !== "string" || !REACTION_RE.test(body.reaction)) throw invalid();
      const row = await store.getMessage(messageId);
      if (!row || row.deletedAt) throw notFound();
      await requireMember(row.conversationId, userId);
      await enforceRateLimit(userId, "message_mutate", context);
      await store.upsertReaction({ messageId, userId, reaction: body.reaction, createdAt: isoNow() });
      const reactions = await store.listReactions([messageId]);
      const pins = await store.listPins(row.conversationId, userId);
      return { message: await presentMessage(row,
        reactions.map((r) => ({ userId: r.userId, reaction: r.reaction })),
        pins.some((pin) => pin.messageId === messageId)) };
    },

    async removeReaction(userId, body, context) {
      plainObject(body);
      const messageId = uuid(body.messageId);
      const row = await store.getMessage(messageId);
      if (!row) throw notFound();
      await requireMember(row.conversationId, userId);
      await enforceRateLimit(userId, "message_mutate", context);
      await store.deleteReaction(messageId, userId);
      const reactions = await store.listReactions([messageId]);
      const pins = await store.listPins(row.conversationId, userId);
      return { message: await presentMessage(row,
        reactions.map((r) => ({ userId: r.userId, reaction: r.reaction })),
        pins.some((pin) => pin.messageId === messageId)) };
    },

    /** Pin é estado por usuário (0007): não altera a conversa dos outros. */
    async setMessagePinned(userId, body, context) {
      plainObject(body);
      const messageId = uuid(body.messageId);
      if (typeof body.pinned !== "boolean") throw invalid();
      const row = await store.getMessage(messageId);
      // Desafixar mensagem apagada é permitido (limpa o pin); fixar, não.
      if (!row || (row.deletedAt && body.pinned)) throw notFound();
      await requireMember(row.conversationId, userId);
      await enforceRateLimit(userId, "message_mutate", context);
      if (store.setMessagePinAtomic) {
        // RPC moov_set_message_pin (0008): idempotente, teto por conversa.
        const result = await store.setMessagePinAtomic({
          userId, messageId, pinned: body.pinned,
        });
        if (result.status === "forbidden") throw notFound();
        if (result.status === "limit") throw new MessagesError("pin_limit", 409);
      } else if (body.pinned) {
        await store.upsertPin({
          conversationId: row.conversationId, messageId, userId, pinnedAt: isoNow(),
        });
      } else {
        await store.deletePin(row.conversationId, messageId, userId);
      }
      const reactions = await store.listReactions([messageId]);
      return { message: await presentMessage(row,
        reactions.map((r) => ({ userId: r.userId, reaction: r.reaction })), body.pinned) };
    },
  };
}

/** Despacha operation do cliente social para o serviço. */
export const OPERATIONS = {
  "social.conversations.open_dm": "openDm",
  "social.conversations.create_group": "createGroup",
  "social.conversations.list": "listConversations",
  "social.conversations.rename": "renameGroup",
  "social.conversations.set_image": "setGroupImage",
  "social.conversations.get_image": "getGroupImage",
  "social.conversations.set_members": "setGroupMembers",
  "social.conversations.leave": "leaveConversation",
  "social.conversations.set_state": "setConversationState",
  "social.conversations.mark_read": "markConversationRead",
  "social.messages.list": "listMessages",
  "social.messages.send": "sendMessage",
  "social.messages.edit": "editMessage",
  "social.messages.delete": "deleteMessage",
  "social.messages.reaction.set": "setReaction",
  "social.messages.reaction.remove": "removeReaction",
  "social.messages.pin.set": "setMessagePinned",
};

export async function dispatch(service, userId, operation, body, context = {}) {
  const method = OPERATIONS[operation];
  if (!method) throw new MessagesError("unknown_operation", 400);
  return service[method](userId, body ?? {}, context);
}
