/**
 * Store Supabase via PostgREST com service role (somente no servidor).
 * RLS deny-by-default: o cliente nunca lê estas tabelas; toda autorização
 * é feita no núcleo antes de qualquer leitura/escrita aqui.
 * Sem segredos neste arquivo — URL e service role vêm do ambiente.
 */

const toHex = (bytes) =>
  bytes == null ? null : "\\x" + [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
const fromHex = (value) => {
  if (value == null) return null;
  const hex = String(value).startsWith("\\x") ? String(value).slice(2) : String(value);
  return Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));
};

const convFromDb = (r) => r && ({
  id: r.id, kind: r.kind, dmLow: r.dm_low, dmHigh: r.dm_high, createdBy: r.created_by,
  createdAt: r.created_at, lastMessageAt: r.last_message_at, deletedAt: r.deleted_at,
  titleCiphertext: fromHex(r.title_ciphertext), titleNonce: fromHex(r.title_nonce),
  titleKeyVersion: r.title_key_version, clientMutationId: r.client_mutation_id ?? null,
  hasImage: r.has_image === true, imageVersion: Number(r.image_version) || 0,
  imageUpdatedAt: r.image_updated_at ?? null,
  clientMutationFingerprint: fromHex(r.client_mutation_fingerprint),
});
const convToDb = (r) => ({
  ...(r.id !== undefined && { id: r.id }),
  ...(r.kind !== undefined && { kind: r.kind }),
  ...(r.dmLow !== undefined && { dm_low: r.dmLow }),
  ...(r.dmHigh !== undefined && { dm_high: r.dmHigh }),
  ...(r.createdBy !== undefined && { created_by: r.createdBy }),
  ...(r.lastMessageAt !== undefined && { last_message_at: r.lastMessageAt }),
  ...(r.titleCiphertext !== undefined && { title_ciphertext: toHex(r.titleCiphertext) }),
  ...(r.titleNonce !== undefined && { title_nonce: toHex(r.titleNonce) }),
  ...(r.titleKeyVersion !== undefined && { title_key_version: r.titleKeyVersion }),
  ...(r.clientMutationId !== undefined && { client_mutation_id: r.clientMutationId }),
  ...(r.clientMutationFingerprint !== undefined &&
    { client_mutation_fingerprint: toHex(r.clientMutationFingerprint) }),
});
const memberFromDb = (r) => r && ({
  conversationId: r.conversation_id, userId: r.user_id, role: r.role,
  joinedAt: r.joined_at, leftAt: r.left_at, mutedUntil: r.muted_until,
  archivedAt: r.archived_at, pinnedAt: r.pinned_at,
  lastReadMessageId: r.last_read_message_id, lastReadAt: r.last_read_at,
});
const memberToDb = (r) => ({
  ...(r.conversationId !== undefined && { conversation_id: r.conversationId }),
  ...(r.userId !== undefined && { user_id: r.userId }),
  ...(r.role !== undefined && { role: r.role }),
  ...(r.leftAt !== undefined && { left_at: r.leftAt }),
  ...(r.mutedUntil !== undefined && { muted_until: r.mutedUntil }),
  ...(r.archivedAt !== undefined && { archived_at: r.archivedAt }),
  ...(r.pinnedAt !== undefined && { pinned_at: r.pinnedAt }),
  ...(r.lastReadMessageId !== undefined && { last_read_message_id: r.lastReadMessageId }),
  ...(r.lastReadAt !== undefined && { last_read_at: r.lastReadAt }),
});
const msgFromDb = (r) => r && ({
  id: r.id, conversationId: r.conversation_id, senderId: r.sender_id,
  clientMutationId: r.client_mutation_id, ciphertext: fromHex(r.ciphertext),
  nonce: fromHex(r.nonce), keyVersion: r.key_version, payloadVersion: r.payload_version,
  replyToId: r.reply_to_id, createdAt: r.created_at, editedAt: r.edited_at,
  deletedAt: r.deleted_at,
});
const msgToDb = (r) => ({
  ...(r.id !== undefined && { id: r.id }),
  ...(r.conversationId !== undefined && { conversation_id: r.conversationId }),
  ...(r.senderId !== undefined && { sender_id: r.senderId }),
  ...(r.clientMutationId !== undefined && { client_mutation_id: r.clientMutationId }),
  ...(r.clientMutationFingerprint !== undefined &&
    { client_mutation_fingerprint: toHex(r.clientMutationFingerprint) }),
  ...(r.ciphertext !== undefined && { ciphertext: toHex(r.ciphertext) }),
  ...(r.nonce !== undefined && { nonce: toHex(r.nonce) }),
  ...(r.keyVersion !== undefined && { key_version: r.keyVersion }),
  ...(r.payloadVersion !== undefined && { payload_version: r.payloadVersion }),
  ...(r.replyToId !== undefined && { reply_to_id: r.replyToId }),
  ...(r.editedAt !== undefined && { edited_at: r.editedAt }),
  ...(r.deletedAt !== undefined && { deleted_at: r.deletedAt }),
});

export function createSupabaseStore({ url, serviceRoleKey, fetchImpl = fetch }) {
  if (!url || !serviceRoleKey) throw new Error("Supabase não configurado");
  const base = url.replace(/\/$/, "");

  async function rest(path, { method = "GET", body, prefer } = {}) {
    const response = await fetchImpl(`${base}/rest/v1/${path}`, {
      method,
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        "Content-Type": "application/json",
        ...(prefer && { Prefer: prefer }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    if (!response.ok) {
      // Não vaza detalhe do banco para o cliente; código preservado p/ núcleo.
      const detail = await response.json().catch(() => ({}));
      throw Object.assign(new Error("store_error"), { code: detail.code, status: response.status });
    }
    if (response.status === 204) return null;
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  }
  const one = async (path) => (await rest(path))?.[0] ?? null;
  const eq = (v) => `eq.${encodeURIComponent(v)}`;
  // RPCs atômicas de 0008 (só service role executa; ver grants na migração).
  const rpc = async (name, params) => (await rest(`rpc/${name}`, {
    method: "POST", body: params,
  }))?.[0] ?? null;
  // RPC que retorna tabela (ou escalar): devolve a resposta inteira,
  // sem ficar só com a primeira linha como rpc().
  const rpcRows = async (name, params) => rest(`rpc/${name}`, {
    method: "POST", body: params,
  });

  return {
    async areFriends(a, b) {
      const [low, high] = [a, b].sort();
      return Boolean(await one(`friendships?user_low=${eq(low)}&user_high=${eq(high)}&select=user_low`));
    },
    async isBlockedEither(a, b) {
      const rows = await rest(
        `blocks?or=(and(blocker_id.eq.${a},blocked_id.eq.${b}),and(blocker_id.eq.${b},blocked_id.eq.${a}))&select=blocker_id&limit=1`,
      );
      return rows.length > 0;
    },

    async findDm(low, high) {
      return convFromDb(await one(`conversations?kind=eq.dm&dm_low=${eq(low)}&dm_high=${eq(high)}&select=*`));
    },
    // Idempotência de grupo: coluna/fingerprint/unicidade em 0007 canônica.
    async findGroupByMutation(userId, clientMutationId) {
      return convFromDb(await one(
        `conversations?kind=eq.group&created_by=${eq(userId)}` +
        `&client_mutation_id=${eq(clientMutationId)}&select=*`));
    },
    async getProfiles(ids) {
      const unique = [...new Set(ids)].filter(Boolean);
      if (!unique.length) return new Map();
      const rows = await rest(
        `profiles?id=in.(${unique.join(",")})&deleted_at=is.null` +
        `&select=id,username,display_name,avatar_url`);
      return new Map(rows.map((r) => [r.id, {
        id: r.id, handle: r.username ?? null,
        displayName: r.display_name, avatarUrl: r.avatar_url ?? null,
      }]));
    },
    async countUnread(conversationId, userId, lastReadMessageId) {
      // Escala alvo (~10 pessoas): busca só ids; teto evita resposta gigante.
      let path = `messages?conversation_id=${eq(conversationId)}` +
        `&sender_id=neq.${encodeURIComponent(userId)}&deleted_at=is.null&select=id,created_at&limit=1000`;
      if (lastReadMessageId) {
        const marker = await one(`messages?id=${eq(lastReadMessageId)}&select=created_at`);
        if (marker) {
          path += `&or=(created_at.gt.${encodeURIComponent(marker.created_at)},` +
            `and(created_at.eq.${encodeURIComponent(marker.created_at)},id.gt.${lastReadMessageId}))`;
        }
      }
      return (await rest(path)).length;
    },
    async getConversation(id) {
      return convFromDb(await one(`conversations?id=${eq(id)}&select=*`));
    },
    async createConversation(row) {
      const rows = await rest("conversations", {
        method: "POST", body: convToDb(row), prefer: "return=representation",
      });
      return convFromDb(rows[0]);
    },
    async updateConversation(id, patch) {
      const rows = await rest(`conversations?id=${eq(id)}`, {
        method: "PATCH", body: convToDb(patch), prefer: "return=representation",
      });
      return convFromDb(rows[0]);
    },

    async getMembership(conversationId, userId) {
      return memberFromDb(await one(
        `conversation_members?conversation_id=${eq(conversationId)}&user_id=${eq(userId)}&select=*`,
      ));
    },
    async listMemberships(userId) {
      const rows = await rest(`conversation_members?user_id=${eq(userId)}&left_at=is.null&select=*`);
      return rows.map(memberFromDb);
    },
    async listMembers(conversationId) {
      const rows = await rest(`conversation_members?conversation_id=${eq(conversationId)}&select=*`);
      return rows.map(memberFromDb);
    },
    async upsertMember(row) {
      const rows = await rest("conversation_members?on_conflict=conversation_id,user_id", {
        method: "POST", body: memberToDb(row),
        prefer: "resolution=merge-duplicates,return=representation",
      });
      return memberFromDb(rows[0]);
    },
    async updateMember(conversationId, userId, patch) {
      const rows = await rest(
        `conversation_members?conversation_id=${eq(conversationId)}&user_id=${eq(userId)}`,
        { method: "PATCH", body: memberToDb(patch), prefer: "return=representation" },
      );
      return memberFromDb(rows[0]);
    },

    async getMessage(id) {
      return msgFromDb(await one(`messages?id=${eq(id)}&select=*`));
    },
    // Lote por ids (fixadas fora da pagina): 1 consulta, sem N+1.
    async getMessagesByIds(ids) {
      if (!ids.length) return [];
      const rows = await rest(`messages?id=in.(${ids.join(",")})&select=*`);
      return rows.map(msgFromDb);
    },
    async findMessageByMutation(conversationId, clientMutationId) {
      return msgFromDb(await one(
        `messages?conversation_id=${eq(conversationId)}&client_mutation_id=${eq(clientMutationId)}&select=*`,
      ));
    },
    async insertMessage(row) {
      const rows = await rest("messages", {
        method: "POST", body: msgToDb(row), prefer: "return=representation",
      });
      return msgFromDb(rows[0]);
    },
    async updateMessage(id, patch) {
      const rows = await rest(`messages?id=${eq(id)}`, {
        method: "PATCH", body: msgToDb(patch), prefer: "return=representation",
      });
      return msgFromDb(rows[0]);
    },
    async listMessages(conversationId, { cursor, limit }) {
      let path = `messages?conversation_id=${eq(conversationId)}` +
        `&order=created_at.desc,id.desc&limit=${limit}&select=*`;
      if (cursor) {
        path += `&or=(created_at.lt.${encodeURIComponent(cursor.at)},` +
          `and(created_at.eq.${encodeURIComponent(cursor.at)},id.lt.${cursor.id}))`;
      }
      return (await rest(path)).map(msgFromDb);
    },

    /* ---- RPCs atômicas de 0008 ---- */
    async openDmAtomic({ conversationId, userId, friendId }) {
      const r = await rpc("moov_open_dm", {
        p_conversation_id: conversationId, p_user_id: userId, p_friend_id: friendId,
      });
      return { status: r.status, conversationId: r.conversation_id };
    },
    async createGroupAtomic(row) {
      const r = await rpc("moov_create_group", {
        p_conversation_id: row.id, p_creator_id: row.createdBy,
        p_client_mutation_id: row.clientMutationId,
        p_fingerprint: toHex(row.clientMutationFingerprint),
        p_title_ciphertext: toHex(row.titleCiphertext),
        p_title_nonce: toHex(row.titleNonce),
        p_title_key_version: row.titleKeyVersion,
        p_member_ids: row.memberIds,
      });
      return { status: r.status, conversationId: r.conversation_id };
    },
    async insertMessageAtomic(row) {
      const r = await rpc("moov_insert_message", {
        p_message_id: row.id, p_conversation_id: row.conversationId,
        p_sender_id: row.senderId, p_client_mutation_id: row.clientMutationId,
        p_ciphertext: toHex(row.ciphertext), p_nonce: toHex(row.nonce),
        p_key_version: row.keyVersion, p_payload_version: row.payloadVersion,
        p_reply_to_id: row.replyToId ?? null,
      });
      return { status: r.status, messageId: r.message_id, createdAt: r.created_at };
    },
    async setMessagePinAtomic({ userId, messageId, pinned }) {
      const r = await rpc("moov_set_message_pin", {
        p_user_id: userId, p_message_id: messageId, p_pinned: pinned,
      });
      return { status: r.status, conversationId: r.conversation_id };
    },
    async rateLimitHit({ subjectType, subjectHmac, action, windowSeconds, limit }) {
      const r = await rpc("moov_rate_limit_hit_window", {
        p_subject_type: subjectType, p_subject_hmac: toHex(subjectHmac),
        p_action: action, p_window_seconds: windowSeconds, p_limit: limit,
        p_block_seconds: 0,
      });
      return {
        allowed: r.allowed, attemptCount: r.attempt_count,
        retryAfterSeconds: r.retry_after_seconds,
      };
    },

    async listReactions(messageIds) {
      if (!messageIds.length) return [];
      const rows = await rest(
        `message_reactions?message_id=in.(${messageIds.join(",")})&select=*`,
      );
      return rows.map((r) => ({
        messageId: r.message_id, userId: r.user_id, reaction: r.reaction, createdAt: r.created_at,
      }));
    },
    async upsertReaction(row) {
      await rest("message_reactions?on_conflict=message_id,user_id", {
        method: "POST",
        body: { message_id: row.messageId, user_id: row.userId, reaction: row.reaction },
        prefer: "resolution=merge-duplicates,return=representation",
      });
    },
    async deleteReaction(messageId, userId) {
      await rest(`message_reactions?message_id=${eq(messageId)}&user_id=${eq(userId)}`, { method: "DELETE" });
    },

    // Pin por usuário (0007 canônica): PK (user_id, message_id), sem pinned_by.
    async listPins(conversationId, userId) {
      const rows = await rest(
        `message_pins?conversation_id=${eq(conversationId)}&user_id=${eq(userId)}&select=*`);
      return rows.map((r) => ({
        conversationId: r.conversation_id, messageId: r.message_id,
        userId: r.user_id, pinnedAt: r.pinned_at,
      }));
    },
    async upsertPin(row) {
      await rest("message_pins?on_conflict=user_id,message_id", {
        method: "POST",
        body: {
          conversation_id: row.conversationId, message_id: row.messageId,
          user_id: row.userId,
        },
        prefer: "resolution=merge-duplicates,return=representation",
      });
    },
    async deletePin(conversationId, messageId, userId) {
      await rest(
        `message_pins?message_id=${eq(messageId)}&user_id=${eq(userId)}`,
        { method: "DELETE" },
      );
    },
    async deletePinsForMessage(messageId) {
      await rest(`message_pins?message_id=${eq(messageId)}`, { method: "DELETE" });
    },

    /* ---- lote da lista de conversas (0016): 6 consultas no total,
       sem depender do número de conversas ---- */
    async listConversationPageData(userId) {
      const memberships = (await rest(
        `conversation_members?user_id=${eq(userId)}&left_at=is.null&select=*`,
      )).map(memberFromDb);
      const empty = {
        memberships, conversations: [], membersByConversation: new Map(),
        profiles: new Map(), unreadByConversation: new Map(),
        lastMessageByConversation: new Map(),
      };
      const convIds = [...new Set(memberships.map((m) => m.conversationId))];
      if (!convIds.length) return empty;
      const [convRows, unreadRows, lastRows] = await Promise.all([
        rest(`conversations?id=in.(${convIds.join(",")})&deleted_at=is.null&select=*`),
        rpcRows("moov_unread_counts", { p_user_id: userId }),
        rpcRows("moov_last_messages", { p_user_id: userId }),
      ]);
      const conversations = convRows.map(convFromDb);
      const liveIds = conversations.map((c) => c.id);
      const memberRows = liveIds.length
        ? await rest(`conversation_members?conversation_id=in.(${liveIds.join(",")})&select=*`)
        : [];
      const membersByConversation = new Map();
      for (const row of memberRows) {
        const member = memberFromDb(row);
        if (!membersByConversation.has(member.conversationId)) {
          membersByConversation.set(member.conversationId, []);
        }
        membersByConversation.get(member.conversationId).push(member);
      }
      const profileIds = [...new Set(memberRows.map((r) => r.user_id))];
      const profiles = profileIds.length
        ? new Map((await rest(
            `profiles?id=in.(${profileIds.join(",")})&deleted_at=is.null` +
            `&select=id,username,display_name,avatar_url`,
          )).map((r) => [r.id, {
            id: r.id, handle: r.username ?? null,
            displayName: r.display_name, avatarUrl: r.avatar_url ?? null,
          }]))
        : new Map();
      return {
        memberships,
        conversations,
        membersByConversation,
        profiles,
        unreadByConversation: new Map(
          (unreadRows ?? []).map((r) => [r.conversation_id, Number(r.unread) || 0])),
        lastMessageByConversation: new Map(
          (lastRows ?? []).map((r) => [r.conversation_id, msgFromDb(r)])),
      };
    },

    // Amizade/bloqueio de vários usuários em 2 consultas (criar grupo
    // validava 2 por membro). Conjuntos relativos a userId.
    async friendBlockStatus(userId, ids) {
      const wanted = new Set(ids);
      const friends = new Set();
      const blocked = new Set();
      if (!wanted.size) return { friends, blocked };
      const [friendRows, blockRows] = await Promise.all([
        rest(`friendships?or=(user_low.eq.${userId},user_high.eq.${userId})` +
          `&select=user_low,user_high`),
        rest(`blocks?or=(blocker_id.eq.${userId},blocked_id.eq.${userId})` +
          `&select=blocker_id,blocked_id`),
      ]);
      for (const row of friendRows) {
        const other = row.user_low === userId ? row.user_high : row.user_low;
        if (wanted.has(other)) friends.add(other);
      }
      for (const row of blockRows) {
        const other = row.blocker_id === userId ? row.blocked_id : row.blocker_id;
        if (wanted.has(other)) blocked.add(other);
      }
      return { friends, blocked };
    },

    // Imagem do grupo (0023): texto cifrado em tabela separada,
    // para a lista de conversas não arrastar a imagem a cada
    // leitura. Só a função (service role) lê; RLS fechado.
    async getGroupImage(conversationId) {
      const r = await one(
        `conversation_images?conversation_id=${eq(conversationId)}&select=*`);
      return r && {
        conversationId: r.conversation_id,
        ciphertext: fromHex(r.ciphertext), nonce: fromHex(r.nonce),
        keyVersion: r.key_version, contentType: r.content_type,
        updatedAt: r.updated_at,
      };
    },
    // RPC moov_set_group_image (0023): valida grupo + participação
    // ativa e grava/apaga numa transação; retorna
    // 'ok' | 'not_found' | 'forbidden'.
    async setGroupImageAtomic({ actorId, conversationId, ciphertext,
      nonce, keyVersion, contentType }) {
      const r = await rpc("moov_set_group_image", {
        p_actor_id: actorId,
        p_conversation_id: conversationId,
        p_ciphertext: toHex(ciphertext),
        p_nonce: toHex(nonce),
        p_key_version: keyVersion,
        p_content_type: contentType,
      });
      return {
        status: r.status,
        imageVersion: Number(r.image_version) || 0,
        hasImage: r.has_image === true,
      };
    },

    // RPC moov_leave_conversation (0024): marca a saída e, se era
    // o último membro ativo de um grupo, apaga a conversa inteira
    // (cascata: mensagens, reações, fixadas, imagem). DM não apaga.
    async leaveConversationAtomic({ actorId, conversationId }) {
      const r = await rpc("moov_leave_conversation", {
        p_actor_id: actorId, p_conversation_id: conversationId,
      });
      return { status: r.status, deleted: r.deleted === true };
    },

    // RPC moov_set_group_members (0016): valida e aplica numa
    // transação; retorna 'ok' | 'not_found' | 'forbidden'.
    async setGroupMembersAtomic({ actorId, conversationId, memberIds }) {
      const result = await rpcRows("moov_set_group_members", {
        p_actor_id: actorId,
        p_conversation_id: conversationId,
        p_member_ids: memberIds,
      });
      const status = Array.isArray(result)
        ? (typeof result[0] === "string" ? result[0] : result[0]?.moov_set_group_members)
        : result;
      return { status };
    },
  };
}
