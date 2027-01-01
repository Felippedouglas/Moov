// Moov — ligação do backend (Supabase Auth + funções sociais).
//
// Com a configuração pública vazia (padrão), nada é ativado: o app
// segue público sem login e Perfil/Mensagens pedem uma conta que
// ainda não existe, sem fingir o contrário. Quando a configuração
// for preenchida com valores públicos, este módulo cria os clientes
// reais. Nenhum segredo passa por aqui; autorização de verdade é
// sempre no servidor (RLS/RPC/Edge Functions).
import { MOOV_BACKEND_CONFIG, validateBackendConfig } from "./backend-config.js";
import { createMoovAuth } from "./auth-client.js";
import { createMoovSocialClient } from "./social-client.js";
import { createMoovRealtime } from "./realtime.js";
import { createMoovAvatar } from "./avatar.js";
import { createMoovTvListSync } from "./tv-list-sync.js";

const SESSION_KEY = "moov-auth-session-v1";
const SESSION_KEY_V2 = "moov-auth-session-v2";

function defaultStorage() {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

// Sessão cifrada em repouso: o localStorage guarda só o texto cifrado
// (AES-GCM) e a chave fica no IndexedDB como CryptoKey não extraível,
// então copiar o armazenamento não entrega os tokens. A sessão antiga
// em texto puro (v1) é migrada na primeira leitura e apagada. Sem
// WebCrypto/IndexedDB, a sessão vive só em memória (login a cada
// abertura) em vez de voltar ao texto puro.
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unb64 = (text) =>
  Uint8Array.from(atob(String(text)), (c) => c.charCodeAt(0));

function defaultKeyStore() {
  if (typeof indexedDB === "undefined") return null;
  const open = () => new Promise((resolve, reject) => {
    const req = indexedDB.open("moov-auth-vault", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("keys");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const run = async (mode, fn) => {
    const db = await open();
    try {
      return await new Promise((resolve, reject) => {
        const req = fn(db.transaction("keys", mode).objectStore("keys"));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    } finally { db.close(); }
  };
  return {
    get: () => run("readonly", (store) => store.get("session-key")),
    set: (key) => run("readwrite", (store) => store.put(key, "session-key")),
  };
}

export function createSessionVault({ storage, keyStore = defaultKeyStore(),
  subtle = globalThis.crypto?.subtle } = {}) {
  let keyPromise = null;
  const getKey = () => {
    if (!subtle || !keyStore) return Promise.resolve(null);
    keyPromise ??= (async () => {
      const existing = await keyStore.get().catch(() => null);
      if (existing) return existing;
      const key = await subtle.generateKey(
        { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
      await keyStore.set(key);
      return key;
    })().catch(() => null);
    return keyPromise;
  };
  const valid = (session) =>
    session?.access_token && session?.user?.id ? session : null;
  return Object.freeze({
    async load() {
      try {
        const raw = storage?.getItem(SESSION_KEY_V2);
        if (raw) {
          const key = await getKey();
          if (!key) return null;
          const { iv, data } = JSON.parse(raw);
          const plain = await subtle.decrypt(
            { name: "AES-GCM", iv: unb64(iv) }, key, unb64(data));
          return valid(JSON.parse(new TextDecoder().decode(plain)));
        }
        const legacy = valid(JSON.parse(storage?.getItem(SESSION_KEY) || "null"));
        if (legacy) await this.save(legacy);
        return legacy;
      } catch {
        return null;
      }
    },
    async save(session) {
      try {
        storage?.removeItem(SESSION_KEY);
        if (!session) { storage?.removeItem(SESSION_KEY_V2); return; }
        const key = await getKey();
        if (!key) { storage?.removeItem(SESSION_KEY_V2); return; }
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const data = await subtle.encrypt({ name: "AES-GCM", iv }, key,
          new TextEncoder().encode(JSON.stringify(session)));
        storage?.setItem(SESSION_KEY_V2,
          JSON.stringify({ v: 2, iv: b64(iv), data: b64(data) }));
      } catch {}
    },
  });
}

// Adaptador mínimo da API REST do Supabase Auth com a mesma forma que
// createMoovAuth espera de um cliente Supabase. Evita carregar SDK de
// CDN (offline/CSP) e mantém só a chave publicável no cliente.
export function createSupabaseRestAdapter({
  url,
  publishableKey,
  fetchImpl = (...args) => fetch(...args),
  storage = defaultStorage(),
  sessionVault = null,
} = {}) {
  const base = String(url || "").replace(/\/$/, "");
  const listeners = new Set();
  const vault = sessionVault || createSessionVault({ storage });
  let cachedSession = null;
  let writeQueue = Promise.resolve();
  const ready = vault.load()
    .then((session) => { cachedSession = session; })
    .catch(() => { cachedSession = null; });

  const readSession = () => cachedSession;
  const writeSession = (session) => {
    cachedSession = session;
    writeQueue = writeQueue.then(() => vault.save(session)).catch(() => {});
    return writeQueue;
  };
  const emit = (event, session) => {
    for (const cb of [...listeners]) {
      try { cb(event, session); } catch {}
    }
  };
  const normalize = (data) => {
    if (!data?.access_token || !data?.user?.id) return null;
    return {
      access_token: String(data.access_token),
      refresh_token: data.refresh_token ? String(data.refresh_token) : "",
      expires_at: Number(data.expires_at) ||
        Math.floor(Date.now() / 1000) + (Number(data.expires_in) || 3600),
      user: {
        id: String(data.user.id),
        email: data.user.email ? String(data.user.email) : null,
        user_metadata: data.user.user_metadata || {},
      },
    };
  };

  async function call(path, { method = "POST", body, token } = {}) {
    let response;
    try {
      response = await fetchImpl(`${base}/auth/v1${path}`, {
        method,
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: {
          "Content-Type": "application/json",
          apikey: publishableKey,
          Authorization: `Bearer ${token || publishableKey}`,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (error) {
      return { data: null, error: { message: "Failed to fetch", status: 0, cause: error } };
    }
    let data = null;
    try { data = await response.json(); } catch {}
    if (!response.ok) {
      return {
        data: null,
        error: {
          message: String(data?.msg || data?.message || data?.error_description || "Auth error"),
          status: response.status,
        },
      };
    }
    return { data, error: null };
  }

  const captcha = (token) =>
    token ? { gotrue_meta_security: { captcha_token: String(token) } } : {};

  const auth = {
    async getSession() {
      await ready;
      return { data: { session: readSession() }, error: null };
    },
    async signUp({ email, password, options = {} }) {
      const redirect = options.emailRedirectTo
        ? `?redirect_to=${encodeURIComponent(options.emailRedirectTo)}` : "";
      const { data, error } = await call(`/signup${redirect}`, {
        body: { email, password, data: options.data || {}, ...captcha(options.captchaToken) },
      });
      if (error) return { data: null, error };
      const session = normalize(data);
      if (session) { writeSession(session); emit("SIGNED_IN", session); }
      return { data: { session, user: data?.user || null }, error: null };
    },
    async signInWithPassword({ email, password, options = {} }) {
      const { data, error } = await call("/token?grant_type=password", {
        body: { email, password, ...captcha(options.captchaToken) },
      });
      if (error) return { data: null, error };
      const session = normalize(data);
      if (!session) return { data: null, error: { message: "Invalid login credentials", status: 400 } };
      writeSession(session);
      emit("SIGNED_IN", session);
      return { data: { session, user: session.user }, error: null };
    },
    async refreshSession() {
      await ready;
      const current = readSession();
      if (!current?.refresh_token) {
        return { data: null, error: { message: "Refresh token not found", status: 400 } };
      }
      const { data, error } = await call("/token?grant_type=refresh_token", {
        body: { refresh_token: current.refresh_token },
      });
      if (error) { writeSession(null); return { data: null, error }; }
      const session = normalize(data) || current;
      writeSession(session);
      emit("TOKEN_REFRESHED", session);
      return { data: { session, user: session.user }, error: null };
    },
    async signOut({ scope = "local" } = {}) {
      await ready;
      const current = readSession();
      if (current) {
        await call(`/logout?scope=${encodeURIComponent(scope)}`, { token: current.access_token });
      }
      writeSession(null);
      emit("SIGNED_OUT", null);
      return { error: null };
    },
    async resetPasswordForEmail(email, options = {}) {
      const redirect = options.redirectTo
        ? `?redirect_to=${encodeURIComponent(options.redirectTo)}` : "";
      return call(`/recover${redirect}`, {
        body: { email, ...captcha(options.captchaToken) },
      });
    },
    async resend({ type, email, options = {} }) {
      const redirect = options.emailRedirectTo
        ? `?redirect_to=${encodeURIComponent(options.emailRedirectTo)}` : "";
      return call(`/resend${redirect}`, {
        body: { type, email, ...captcha(options.captchaToken) },
      });
    },
    async updateUser({ password, data: meta } = {}) {
      await ready;
      const current = readSession();
      if (!current) return { data: null, error: { message: "Session expired", status: 401 } };
      const body = {};
      if (password) body.password = password;
      if (meta && typeof meta === "object") body.data = meta;
      const { data, error } = await call("/user", {
        method: "PUT", body, token: current.access_token,
      });
      if (!error && data?.id) {
        const session = { ...current, user: { ...current.user, user_metadata: data.user_metadata || current.user.user_metadata } };
        writeSession(session);
        emit("USER_UPDATED", session);
      }
      return { data: data ? { user: data } : null, error };
    },
    onAuthStateChange(callback) {
      listeners.add(callback);
      void ready.then(() => {
        if (listeners.has(callback)) callback("INITIAL_SESSION", readSession());
      });
      return { data: { subscription: { unsubscribe: () => listeners.delete(callback) } } };
    },
  };

  return Object.freeze({
    auth,
    // Token só para as chamadas sociais autenticadas; nunca vai à UI.
    async updateMetadata(meta) {
      const { error } = await auth.updateUser({ data: meta });
      if (error) throw new Error("Não foi possível salvar.");
    },
    async accessToken() {
      await ready;
      const session = readSession();
      if (!session) return null;
      if (session.expires_at * 1000 <= Date.now() + 30_000) {
        const { data } = await auth.refreshSession();
        return data?.session?.access_token || null;
      }
      return session.access_token;
    },
  });
}

export function createMoovBackend(config = MOOV_BACKEND_CONFIG, deps = {}) {
  const status = validateBackendConfig(config);
  if (!status.authConfigured) {
    return Object.freeze({
      configured: false,
      socialConfigured: false,
      tmdbProxyUrl: status.tmdbProxyConfigured ? status.tmdbProxyUrl : "",
      devPreview: status.devPreview,
      errors: status.errors,
      auth: null,
      admin: null,
      social: null,
      realtime: null,
      avatar: null,
      tvList: null,
      session: () => null,
    });
  }
  const adapter = createSupabaseRestAdapter({
    url: status.supabaseUrl,
    publishableKey: config.supabasePublishableKey,
    fetchImpl: deps.fetchImpl,
    storage: deps.storage,
    sessionVault: deps.sessionVault,
  });
  // Cadastro por convite: POST sem sessão para a função do servidor,
  // que valida o código antes de criar a conta. Sem endpoint social
  // publicado, inviteSignup fica ausente e o cadastro falha fechado.
  const inviteSignup = status.socialConfigured
    ? async ({ email, password, displayName, inviteCode, captchaToken }) => {
        const fetchImpl = deps.fetchImpl || ((...args) => fetch(...args));
        const response = await fetchImpl(status.socialEndpoint, {
          method: "POST",
          credentials: "omit",
          referrerPolicy: "no-referrer",
          headers: {
            "Content-Type": "application/json",
            apikey: config.supabasePublishableKey,
          },
          body: JSON.stringify({
            operation: "auth.signup_by_invite",
            body: {
              email,
              password,
              displayName,
              code: inviteCode,
              ...(captchaToken ? { captchaToken } : {}),
            },
          }),
        });
        let data = null;
        try { data = await response.json(); } catch {}
        if (!response.ok) {
          const error = new Error("signup_refused");
          error.status = response.status;
          throw error;
        }
        return data;
      }
    : null;
  const auth = createMoovAuth({
    supabase: adapter,
    redirects: config.redirects || {},
    inviteSignup,
  });
  let cachedSession = null;
  const refreshCache = async () => {
    try {
      const summary = await auth.getSession();
      cachedSession = summary.status === "authenticated"
        ? { userId: summary.user.id, expiresAt: summary.expiresAt, displayName: summary.user.displayName || "", avatarUrl: summary.user.avatarUrl || "" }
        : null;
    } catch {
      cachedSession = null;
    }
    // A sessao salva e restaurada de forma assincrona: avisar quem
    // pinta o avatar (casca/TV) quando ela chega, senao a foto so
    // aparecia depois de alguma acao que repintasse o topo.
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("moov-session-changed", {
        detail: { authenticated: Boolean(cachedSession) },
      }));
    }
    return cachedSession;
  };
  auth.onAuthStateChange(() => { void refreshCache(); });
  void refreshCache();

  const social = status.socialConfigured
    ? createMoovSocialClient({
        getAccessToken: () => adapter.accessToken(),
        request: async ({ operation, body, accessToken, signal }) => {
          const fetchImpl = deps.fetchImpl || ((...args) => fetch(...args));
          const response = await fetchImpl(status.socialEndpoint, {
            method: "POST",
            credentials: "omit",
            referrerPolicy: "no-referrer",
            signal,
            headers: {
              "Content-Type": "application/json",
              apikey: config.supabasePublishableKey,
              Authorization: `Bearer ${accessToken}`,
            },
            body: JSON.stringify({ operation, body }),
          });
          let data = null;
          try { data = await response.json(); } catch {}
          if (!response.ok) {
            const error = new Error(String(data?.message || "Operação recusada."));
            error.status = response.status;
            error.code = data?.error || data?.code;
            throw error;
          }
          return data;
        },
      })
    : null;

  // Painel do administrador: operações autenticadas; quem autoriza é o
  // servidor (registro de admin no banco), nunca o cliente.
  const adminCall = async (operation, body = {}) => {
    const token = await adapter.accessToken();
    if (!token) throw new Error("unauthenticated");
    const fetchImpl = deps.fetchImpl || ((...args) => fetch(...args));
    const response = await fetchImpl(status.socialEndpoint, {
      method: "POST", credentials: "omit", referrerPolicy: "no-referrer",
      headers: { "Content-Type": "application/json",
        apikey: config.supabasePublishableKey,
        Authorization: `Bearer ${token}` },
      body: JSON.stringify({ operation, body }),
    });
    let data = null;
    try { data = await response.json(); } catch {}
    if (!response.ok) {
      const error = new Error(String(data?.message || "Operação recusada."));
      error.status = response.status;
      error.code = data?.error || data?.code;
      throw error;
    }
    return data;
  };
  const admin = status.socialConfigured ? Object.freeze({
    me: () => adminCall("admin.me"),
    // Reautenticação do painel: senha conferida no servidor, vale
    // pela sessão do app (teto de 12 horas no servidor); sem ela
    // as operações de dados do painel são recusadas.
    reauth: (password) => adminCall("admin.reauth", { password }),
    reauthClear: () => adminCall("admin.reauth.clear"),
    listInvites: () => adminCall("admin.signup_invites.list"),
    createInvite: (input = {}) => adminCall("admin.signup_invites.create", input),
    revokeInvite: (id) => adminCall("admin.signup_invites.revoke", { id }),
    deleteInvite: (id) => adminCall("admin.signup_invites.delete", { id }),
    listUsers: () => adminCall("admin.users.list"),
    renameUser: (userId, displayName) =>
      adminCall("admin.users.rename", { userId, displayName }),
    deleteUser: (userId) => adminCall("admin.users.delete", { userId }),
    setMembership: (input) => adminCall("admin.members.set", input),
    decideMembership: (input) => adminCall("admin.members.decide", input),
  }) : null;
  // Estado de membro da própria conta (trava do app). Quem decide é
  // o servidor; aqui só a chamada autenticada.
  const member = status.socialConfigured ? Object.freeze({
    state: () => adminCall("member.state"),
    request: () => adminCall("member.request"),
    // Trocar o próprio nome: o servidor grava no perfil (o que
    // os amigos veem) e o metadado da sessão acompanha, igual à
    // foto, para o topo/Perfil repintarem sem novo login.
    rename: async (displayName) => {
      const r = await adminCall("member.rename", { displayName });
      try { await adapter.updateMetadata({ display_name: r?.displayName || displayName }); } catch {}
      await refreshCache();
      return r;
    },
  }) : null;

  const getUserId = async () => (await refreshCache())?.userId || null;
  const realtime = createMoovRealtime({
    url: status.supabaseUrl, publishableKey: config.supabasePublishableKey,
    getAccessToken: () => adapter.accessToken(), getUserId,
    WebSocketImpl: deps.WebSocketImpl,
  });
  const tvList = createMoovTvListSync({
    url: status.supabaseUrl, publishableKey: config.supabasePublishableKey,
    getAccessToken: () => adapter.accessToken(), getUserId,
    fetchImpl: deps.fetchImpl,
  });
  const avatar = createMoovAvatar({
    url: status.supabaseUrl, publishableKey: config.supabasePublishableKey,
    getAccessToken: () => adapter.accessToken(), getUserId, fetchImpl: deps.fetchImpl,
  });
  // Login/logout/troca de conta: canal privado acompanha a sessão.
  auth.onAuthStateChange(() => realtime.restart());
  // Sair da conta encerra na hora a confirmação de senha do
  // painel no servidor (ainda com a sessão válida), para ela
  // não sobreviver ao logout nem à troca de conta.
  const wrappedAuth = Object.freeze({
    ...auth,
    async signOut(...args) {
      try { await admin?.reauthClear(); } catch {}
      return auth.signOut(...args);
    },
  });

  return Object.freeze({
    configured: true,
    admin,
    member,
    realtime,
    tvList,
    avatar: Object.freeze({
      ...avatar,
      async set(file) {
        const url = await avatar.upload(file);
        await adapter.updateMetadata({ avatar_url: url });
        await refreshCache();
        return url;
      },
      async clear() {
        await avatar.remove();
        await adapter.updateMetadata({ avatar_url: null });
        await refreshCache();
      },
    }),
    socialConfigured: Boolean(social),
    tmdbProxyUrl: status.tmdbProxyConfigured ? status.tmdbProxyUrl : "",
    devPreview: status.devPreview,
    errors: status.errors,
    auth: wrappedAuth,
    social,
    // Leitura síncrona para o portão de rotas do TV: só id + expiração,
    // sem token e sem e-mail.
    session: () =>
      cachedSession && (!cachedSession.expiresAt || cachedSession.expiresAt > Date.now())
        ? cachedSession
        : null,
    refreshSessionCache: refreshCache,
  });
}

if (typeof window !== "undefined") {
  const backend = createMoovBackend();
  window.MOOV_BACKEND = backend;
  // Compatibilidade com o portão atual do TV, sem aceitar e-mail como
  // identidade e sem sessão inventada pelo cliente.
  window.MOOV_AUTH_BACKEND = Object.freeze({
    configured: backend.configured,
    session: backend.session,
    auth: backend.auth,
    social: backend.social,
  });
  window.dispatchEvent(new CustomEvent("moov-backend-ready", {
    detail: { configured: backend.configured },
  }));
}
