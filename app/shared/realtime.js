// Moov — Supabase Realtime (Broadcast privado por usuário).
//
// Canal privado `user:<id>`: o servidor (trigger no banco, migração
// 0010) manda só um aviso mínimo — tipo do evento e ids — nunca o
// conteúdo da mensagem (que segue criptografado e é buscado pela
// função social autenticada). Cliente nunca envia broadcast: sem
// policy de insert, só recebe o próprio canal (RLS em
// realtime.messages). Sem SDK de CDN: protocolo Phoenix mínimo.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const REALTIME_EVENTS = Object.freeze([
  "message.new", "message.updated", "friend_request.new", "friend_request.updated",
  "conversation.updated",
]);

export function realtimeTopic(userId) {
  return UUID_RE.test(String(userId || "")) ? `user:${userId}` : null;
}

export function parseRealtimeFrame(raw) {
  let frame;
  try { frame = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { return null; }
  if (!frame || typeof frame !== "object") return null;
  if (frame.event !== "broadcast") return null;
  const payload = frame.payload || {};
  const event = String(payload.event || "");
  if (!REALTIME_EVENTS.includes(event)) return null;
  const data = payload.payload && typeof payload.payload === "object" ? payload.payload : {};
  // Só ids validados atravessam; qualquer outro campo é descartado.
  const clean = { type: event };
  for (const key of ["conversationId", "messageId", "requestId"]) {
    if (UUID_RE.test(String(data[key] || ""))) clean[key] = String(data[key]);
  }
  return clean;
}

export function createMoovRealtime({
  url, publishableKey, getAccessToken, getUserId,
  WebSocketImpl = typeof WebSocket !== "undefined" ? WebSocket : null,
  setTimeoutImpl = setTimeout, clearTimeoutImpl = clearTimeout,
} = {}) {
  const base = String(url || "").replace(/\/$/, "");
  const listeners = new Set();
  let socket = null, heartbeat = null, reconnect = null, attempt = 0, closed = true, ref = 0;
  let joined = false;

  const emit = (event) => { for (const cb of [...listeners]) { try { cb(event); } catch {} } };
  const send = (frame) => { try { socket?.send(JSON.stringify(frame)); } catch {} };

  async function connect() {
    if (closed || socket || !WebSocketImpl) return;
    const [token, userId] = await Promise.all([getAccessToken?.(), getUserId?.()]);
    const topic = realtimeTopic(userId);
    if (!token || !topic || closed) return;
    const wsUrl = `${base.replace(/^https:/, "wss:").replace(/^http:/, "ws:")}/realtime/v1/websocket?apikey=${encodeURIComponent(publishableKey)}&vsn=1.0.0`;
    const ws = new WebSocketImpl(wsUrl);
    socket = ws;
    ws.onopen = () => {
      attempt = 0;
      send({
        topic: `realtime:${topic}`, event: "phx_join", ref: String(++ref),
        payload: {
          config: { broadcast: { ack: false, self: false }, presence: { enabled: false }, private: true },
          access_token: token,
        },
      });
      heartbeat = setInterval(() => send({ topic: "phoenix", event: "heartbeat", payload: {}, ref: String(++ref) }), 25000);
    };
    ws.onmessage = (msg) => {
      try {
        const frame = typeof msg.data === "string" ? JSON.parse(msg.data) : msg.data;
        if (frame?.event === "phx_reply" && frame?.payload?.status === "ok") joined = true;
      } catch {}
      const event = parseRealtimeFrame(msg.data); if (event) emit(event);
    };
    ws.onclose = () => {
      joined = false;
      if (socket === ws) socket = null;
      clearInterval(heartbeat); heartbeat = null;
      if (!closed) {
        attempt += 1;
        reconnect = setTimeoutImpl(() => { void connect(); }, Math.min(30000, 1000 * 2 ** attempt));
      }
    };
    ws.onerror = () => { try { ws.close(); } catch {} };
  }

  return Object.freeze({
    subscribe(callback) {
      if (typeof callback !== "function") throw new TypeError("callback");
      listeners.add(callback);
      closed = false;
      void connect();
      return () => { listeners.delete(callback); if (!listeners.size) this?.stop?.(); };
    },
    isConnected() { return joined && socket?.readyState === 1; },
    stop() {
      closed = true;
      joined = false;
      clearTimeoutImpl(reconnect); reconnect = null;
      clearInterval(heartbeat); heartbeat = null;
      try { socket?.close(); } catch {}
      socket = null;
    },
    // Troca de conta/login: derruba e reconecta com o novo token.
    restart() {
      const wasClosed = closed;
      this.stop();
      closed = wasClosed;
      if (!closed && listeners.size) void connect();
    },
  });
}
