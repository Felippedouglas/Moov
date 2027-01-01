/**
 * HTTP handler for the Moov invite Edge Function (preparation only).
 * Operation names match the prepared social client contract.
 */

import { InviteServiceError } from "./core.js";

const MAX_BODY_BYTES = 16 * 1024;

const OPERATIONS = {
  "social.profile.get": { fields: [], run: (service, actorId) => service.getProfile(actorId) },
  "social.invite_code.get": { fields: [], run: (service, actorId) => service.getInviteCode(actorId) },
  "social.invite_code.rotate": {
    fields: [],
    run: (service, actorId, _body, ip) => service.rotateInviteCode(actorId, ip),
  },
  "social.invite_code.claim": {
    fields: ["code"],
    run: (service, actorId, body, ip) => service.claimInviteCode(actorId, body.code, ip),
  },
  "social.friend_requests.create_by_code": {
    fields: ["code"],
    generic: true,
    run: (service, actorId, body, ip) => service.requestFriendByCode(actorId, body.code, ip),
  },
  "social.friend_requests.create_by_handle": {
    fields: ["handle"],
    generic: true,
    run: (service, actorId, body, ip) => service.requestFriendByHandle(actorId, body.handle, ip),
  },
  "social.friend_requests.list": {
    fields: [],
    run: (service, actorId) => service.listFriendRequests(actorId),
  },
  "social.friend_requests.accept": {
    fields: ["requestId"],
    run: (service, actorId, body, ip) =>
      service.respondFriendRequest(actorId, body.requestId, "accept", ip),
  },
  "social.friend_requests.refuse": {
    fields: ["requestId"],
    run: (service, actorId, body, ip) =>
      service.respondFriendRequest(actorId, body.requestId, "refuse", ip),
  },
  "social.friend_requests.cancel": {
    fields: ["requestId"],
    run: (service, actorId, body, ip) =>
      service.respondFriendRequest(actorId, body.requestId, "cancel", ip),
  },
  "social.friends.list": { fields: [], run: (service, actorId) => service.listFriends(actorId) },
  "social.friends.remove": {
    fields: ["userId"],
    run: (service, actorId, body, ip) => service.removeFriend(actorId, body.userId, ip),
  },
  "social.blocks.list": { fields: [], run: (service, actorId) => service.listBlocks(actorId) },
  "social.blocks.create": {
    fields: ["userId"],
    run: (service, actorId, body, ip) => service.blockUser(actorId, body.userId, ip),
  },
  "social.blocks.remove": {
    fields: ["userId"],
    run: (service, actorId, body, ip) => service.unblockUser(actorId, body.userId, ip),
  },
};

function json(status, payload, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "content-security-policy": "default-src 'none'",
      ...extraHeaders,
    },
  });
}

function clientIp(request) {
  // Supabase Edge Functions sit behind a trusted proxy. The account limit is
  // the primary control; the IP limit is defense in depth.
  const candidates = [
    request.headers.get("cf-connecting-ip"),
    request.headers.get("x-real-ip"),
    request.headers.get("x-forwarded-for")?.split(",")[0],
  ];
  for (const candidate of candidates) {
    const ip = candidate?.trim();
    if (ip && ip.length <= 64 && /^[0-9a-fA-F:.]+$/.test(ip)) return ip;
  }
  return null;
}

/**
 * @param {object} options
 * @param {object} options.service  createInviteService() result.
 * @param {(request: Request) => Promise<string|null>} options.authenticate
 *   Resolves the user id from the session token, or null. Identity is never
 *   read from the request body.
 * @param {string[]} [options.allowedOrigins]  Exact origins for CORS. Native
 *   apps send no Origin and are unaffected.
 */
export function createInviteHandler({ service, authenticate, allowedOrigins = [], isAllowedOrigin } = {}) {
  const origins = new Set(allowedOrigins);
  const allowed = (o) => Boolean(o) && (origins.has(o) || (isAllowedOrigin ? isAllowedOrigin(o) : false));

  return async function handle(request) {
    const origin = request.headers.get("origin");
    const corsHeaders =
      allowed(origin)
        ? {
            "access-control-allow-origin": origin,
            "access-control-allow-headers": "authorization, content-type, apikey",
            "access-control-allow-methods": "POST, OPTIONS",
            vary: "Origin",
          }
        : {};

    if (request.method === "OPTIONS") {
      if (origin && !allowed(origin)) return json(403, { error: "forbidden" });
      return new Response(null, { status: 204, headers: corsHeaders });
    }
    if (origin && !allowed(origin)) {
      return json(403, { error: "forbidden" });
    }
    if (request.method !== "POST") {
      return json(405, { error: "method_not_allowed" }, corsHeaders);
    }
    if (!request.headers.get("content-type")?.includes("application/json")) {
      return json(415, { error: "unsupported_media_type" }, corsHeaders);
    }

    const actorId = await authenticate(request);
    if (!actorId) {
      return json(401, { error: "unauthenticated", message: "Entre na sua conta para continuar." }, corsHeaders);
    }

    let payload;
    try {
      const text = await request.text();
      if (text.length > MAX_BODY_BYTES) return json(413, { error: "payload_too_large" }, corsHeaders);
      payload = JSON.parse(text || "{}");
    } catch {
      return json(400, { error: "invalid_json" }, corsHeaders);
    }

    const operation = OPERATIONS[payload?.operation];
    const body = payload?.body ?? {};
    if (!operation || !body || typeof body !== "object" || Array.isArray(body)) {
      return json(400, { error: "invalid_operation" }, corsHeaders);
    }
    // Reject unexpected fields (e.g. a forged senderId/ownerId) outright.
    for (const key of Object.keys(body)) {
      if (!operation.fields.includes(key)) {
        return json(400, { error: "invalid_input" }, corsHeaders);
      }
    }

    try {
      const result = await operation.run(service, actorId, body, clientIp(request));
      return json(operation.generic ? 202 : 200, result, corsHeaders);
    } catch (error) {
      if (error instanceof InviteServiceError) {
        const headers = { ...corsHeaders };
        if (error.retryAfterSeconds) headers["retry-after"] = String(error.retryAfterSeconds);
        return json(
          error.status,
          {
            error: error.code,
            message: error.message,
            ...(error.retryAfterSeconds ? { retryAfterSeconds: error.retryAfterSeconds } : {}),
          },
          headers,
        );
      }
      // Never echo database/auth error details (they can carry identifiers).
      return json(500, { error: "internal_error", message: "Não foi possível concluir a operação." }, corsHeaders);
    }
  };
}
