// Moov — cliente assíncrono de autenticação (Supabase Auth).
//
// Ligado ao app por app/shared/backend.js atrás da configuração
// pública (vazia = desativado) e não contém segredos.
// O cliente recebe um adaptador do Supabase (URL pública +
// chave publicável). Service role, pepper, chave AES e segredo do
// Turnstile nunca passam por aqui.
//
// Regras do produto:
// - Parte pública (catálogo, Canais, Eventos, Sobre) funciona sem login.
// - Perfil e Mensagens exigem conta real. Não existe "prévia local"
//   que libere áreas privadas.
// - Identidade é sempre o `user.id` (UUID) da sessão; e-mail nunca é
//   identidade nem deve ser exposto a amigos.
// - Autorização de verdade é no servidor (RLS/RPC). Este cliente só
//   organiza sessão e UX; ele nunca é a fonte de verdade.

export class MoovAuthError extends Error {
  constructor(code, message, cause) {
    super(message);
    this.name = "MoovAuthError";
    this.code = code;
    if (cause !== undefined) this.cause = cause;
  }
}

const MESSAGES = {
  validation: "Confira os dados e tente novamente.",
  invalid_credentials: "E-mail ou senha incorretos.",
  email_not_confirmed:
    "Confirme seu e-mail pelo link enviado e tente entrar de novo.",
  weak_password:
    "A senha é muito fraca. Use pelo menos 10 caracteres, com letras e números.",
  rate_limited: "Muitas tentativas. Aguarde um pouco e tente novamente.",
  network: "Sem conexão com o servidor. Tente novamente em instantes.",
  session_expired: "Sua sessão expirou. Entre novamente.",
  not_configured: "O login ainda não está disponível nesta versão.",
  invite_required:
    "O cadastro é só por convite. Informe o código de 4 dígitos de quem te convidou.",
  invite_invalid:
    "Não foi possível concluir o cadastro. Confira o código de convite e tente novamente.",
  signup_unavailable:
    "O cadastro por convite ainda não está ativo. Tente novamente mais tarde.",
  unknown: "Não foi possível concluir. Tente novamente.",
};

// Rotas que exigem conta. Todo o resto é público.
export const PRIVATE_ROUTES = Object.freeze(["profile", "messages"]);

export function requiresAccount(route) {
  return PRIVATE_ROUTES.includes(String(route || ""));
}

// Só aceita retorno interno simples ("/tv", "messages", "#/profile").
// Bloqueia URL externa, protocol-relative ("//host") e caracteres de
// controle, para o login nunca virar redirecionador aberto.
export function sanitizeReturnTo(value, fallback = "home") {
  const raw = String(value ?? "").trim();
  if (!raw || raw.length > 200) return fallback;
  if (/[\u0000-\u001f\u007f\\]/.test(raw)) return fallback;
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return fallback;
  if (raw.startsWith("//")) return fallback;
  const clean = raw.replace(/^#?\/?/, "");
  if (!/^[a-z0-9][a-z0-9/_-]*(\?[a-z0-9=&_%-]*)?$/i.test(clean)) return fallback;
  return clean;
}

function normalizeEmail(email) {
  const value = String(email ?? "").trim().toLowerCase();
  // Validação leve de formato; quem decide de verdade é o servidor.
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value) || value.length > 254) {
    throw new MoovAuthError("validation", "Informe um e-mail válido.");
  }
  return value;
}

function validatePassword(password) {
  const value = String(password ?? "");
  if (value.length < 10 || value.length > 128) {
    throw new MoovAuthError("weak_password", MESSAGES.weak_password);
  }
  return value;
}

function mapError(error) {
  if (error instanceof MoovAuthError) return error;
  const text = String(error?.message || error || "").toLowerCase();
  const status = Number(error?.status || 0);
  let code = "unknown";
  if (/invalid login credentials|invalid credentials/.test(text)) {
    code = "invalid_credentials";
  } else if (/email not confirmed|not confirmed/.test(text)) {
    code = "email_not_confirmed";
  } else if (/password/.test(text) && /(weak|short|least|characters)/.test(text)) {
    code = "weak_password";
  } else if (status === 429 || /rate limit|too many/.test(text)) {
    code = "rate_limited";
  } else if (/fetch|network|failed to fetch|timeout|abort/.test(text)) {
    code = "network";
  } else if (/refresh token|session.*(expired|not found)|jwt expired/.test(text)) {
    code = "session_expired";
  }
  // Mensagem sempre genérica: não vaza se o e-mail existe, nem detalhes
  // internos do provedor.
  return new MoovAuthError(code, MESSAGES[code], error);
}

// Resumo seguro da sessão para a UI: sem access/refresh token.
function summarize(session, nowMs) {
  if (!session?.user?.id) return { status: "signed_out", user: null, expiresAt: null };
  const expiresAt = session.expires_at ? session.expires_at * 1000 : null;
  if (expiresAt !== null && expiresAt <= nowMs) {
    return { status: "expired", user: null, expiresAt };
  }
  return {
    status: "authenticated",
    user: {
      id: String(session.user.id),
      email: session.user.email ? String(session.user.email) : null,
      displayName:
        session.user.user_metadata?.display_name
          ? String(session.user.user_metadata.display_name).slice(0, 60)
          : null,
      avatarUrl:
        /^https:\/\//.test(String(session.user.user_metadata?.avatar_url || ""))
          ? String(session.user.user_metadata.avatar_url).slice(0, 2048)
          : null,
    },
    expiresAt,
  };
}

/**
 * Cria o cliente de autenticação do Moov.
 *
 * @param {object} options
 * @param {object} options.supabase Instância do Supabase já criada com
 *   URL pública + chave publicável (nunca service role).
 * @param {object} [options.redirects] URLs de retorno autorizadas:
 *   { confirmEmail, resetPassword } — precisam estar na allowlist do
 *   Supabase Auth para web, Windows/Tauri e Android.
 * @param {() => number} [options.now] Relógio injetável (testes).
 * @param {number} [options.refreshSkewMs] Renova a sessão se ela expirar
 *   dentro desta janela. Padrão: 60s.
 */
export function createMoovAuth(options = {}) {
  const supabase = options.supabase;
  const auth = supabase?.auth;
  if (!auth || typeof auth.getSession !== "function") {
    throw new MoovAuthError("not_configured", MESSAGES.not_configured);
  }
  const redirects = options.redirects || {};
  const now = typeof options.now === "function" ? options.now : () => Date.now();
  const refreshSkewMs = Number(options.refreshSkewMs ?? 60_000);

  async function currentSession() {
    const { data, error } = await auth.getSession();
    if (error) throw mapError(error);
    return data?.session ?? null;
  }

  // Sessão atual, renovando antes de expirar. Sessão vencida sem
  // renovação possível volta como "expired" (a UI pede login de novo,
  // sem apagar dados públicos nem rascunhos locais).
  async function getSession() {
    let session = await currentSession();
    if (!session) return summarize(null, now());
    const expiresAtMs = session.expires_at ? session.expires_at * 1000 : null;
    const needsRefresh =
      expiresAtMs !== null && expiresAtMs - now() <= refreshSkewMs;
    if (needsRefresh && typeof auth.refreshSession === "function") {
      const { data, error } = await auth.refreshSession();
      if (!error && data?.session) {
        session = data.session;
      } else if (expiresAtMs <= now()) {
        return { status: "expired", user: null, expiresAt: expiresAtMs };
      }
      // Se a renovação falhou mas a sessão ainda vale, segue com ela.
    }
    return summarize(session, now());
  }

  // Cadastro é só por convite: o código de 4 dígitos é obrigatório e
  // quem valida é o servidor (função auth.signup_by_invite), nunca este
  // cliente. Sem a função publicada, o cadastro falha fechado — login
  // de quem já tem conta não é afetado e não pede código.
  async function signUp({ email, password, displayName, inviteCode, captchaToken } = {}) {
    const code = String(inviteCode ?? "").replace(/\D/g, "");
    if (!/^\d{4}$/.test(code)) {
      throw new MoovAuthError("invite_required", MESSAGES.invite_required);
    }
    const cleanEmail = normalizeEmail(email);
    const cleanPassword = validatePassword(password);
    const name = String(displayName ?? "").trim().slice(0, 60);
    if (typeof options.inviteSignup !== "function") {
      throw new MoovAuthError("signup_unavailable", MESSAGES.signup_unavailable);
    }
    let data;
    try {
      data = await options.inviteSignup({
        email: cleanEmail,
        password: cleanPassword,
        displayName: name,
        inviteCode: code,
        ...(captchaToken ? { captchaToken: String(captchaToken) } : {}),
      });
    } catch (error) {
      if (error?.status === 429) throw mapError(error);
      throw new MoovAuthError("invite_invalid", MESSAGES.invite_invalid, error);
    }
    // Com confirmação de e-mail ligada, o Supabase pode devolver usuário
    // sem sessão — e, para e-mail já cadastrado, devolve resposta
    // genérica de propósito. A UI mostra sempre a mesma orientação.
    if (!data?.session) {
      return { status: "needs_email_confirmation", user: null, expiresAt: null };
    }
    return summarize(data.session, now());
  }

  async function signIn({ email, password, captchaToken } = {}) {
    const cleanEmail = normalizeEmail(email);
    if (!String(password ?? "")) {
      throw new MoovAuthError("validation", MESSAGES.validation);
    }
    const { data, error } = await auth.signInWithPassword({
      email: cleanEmail,
      password: String(password),
      options: captchaToken ? { captchaToken: String(captchaToken) } : undefined,
    });
    if (error) throw mapError(error);
    return summarize(data?.session, now());
  }

  // scope: "local" (este aparelho, padrão), "global" (todos) ou
  // "others" (os outros aparelhos).
  async function signOut(scope = "local") {
    const clean = ["local", "global", "others"].includes(scope) ? scope : "local";
    const { error } = await auth.signOut({ scope: clean });
    if (error) throw mapError(error);
    return { status: "signed_out", user: null, expiresAt: null };
  }

  // Resposta sempre genérica: nunca revela se o e-mail tem conta.
  async function requestPasswordReset(email, { captchaToken } = {}) {
    let cleanEmail;
    try {
      cleanEmail = normalizeEmail(email);
    } catch {
      return { status: "reset_requested" };
    }
    try {
      await auth.resetPasswordForEmail(cleanEmail, {
        ...(redirects.resetPassword
          ? { redirectTo: redirects.resetPassword }
          : {}),
        ...(captchaToken ? { captchaToken: String(captchaToken) } : {}),
      });
    } catch {
      // Silêncio proposital: erro aqui viraria oráculo de existência.
    }
    return { status: "reset_requested" };
  }

  async function resendConfirmation(email, { captchaToken } = {}) {
    let cleanEmail;
    try {
      cleanEmail = normalizeEmail(email);
    } catch {
      return { status: "confirmation_resent" };
    }
    try {
      await auth.resend({
        type: "signup",
        email: cleanEmail,
        options: {
          ...(redirects.confirmEmail
            ? { emailRedirectTo: redirects.confirmEmail }
            : {}),
          ...(captchaToken ? { captchaToken: String(captchaToken) } : {}),
        },
      });
    } catch {
      // Mesma resposta genérica do reset.
    }
    return { status: "confirmation_resent" };
  }

  // Troca de senha: exige sessão ativa (login normal ou link de
  // recuperação, que cria sessão temporária no Supabase).
  async function updatePassword(password) {
    const cleanPassword = validatePassword(password);
    const session = await getSession();
    if (session.status !== "authenticated") {
      throw new MoovAuthError("session_expired", MESSAGES.session_expired);
    }
    const { error } = await auth.updateUser({ password: cleanPassword });
    if (error) throw mapError(error);
    return { status: "password_updated" };
  }

  // Portão das áreas privadas. Público passa sempre; Perfil/Mensagens
  // sem sessão autenticada vão para o login com retorno seguro.
  async function guardRoute(route, returnTo) {
    if (!requiresAccount(route)) return { allowed: true, session: null };
    const session = await getSession();
    if (session.status === "authenticated") {
      return { allowed: true, session };
    }
    return {
      allowed: false,
      session,
      redirect: "login",
      reason: session.status === "expired" ? "session_expired" : "login_required",
      returnTo: sanitizeReturnTo(returnTo ?? route, String(route)),
    };
  }

  // Traduz eventos do Supabase para o vocabulário do Moov.
  // Retorna função para cancelar a assinatura.
  function onAuthStateChange(callback) {
    if (typeof callback !== "function") {
      throw new MoovAuthError("validation", MESSAGES.validation);
    }
    const { data } = auth.onAuthStateChange((event, session) => {
      const type =
        {
          INITIAL_SESSION: "initial",
          SIGNED_IN: "signed_in",
          SIGNED_OUT: "signed_out",
          TOKEN_REFRESHED: "token_refreshed",
          USER_UPDATED: "user_updated",
          PASSWORD_RECOVERY: "password_recovery",
        }[event] || "changed";
      callback({ type, session: summarize(session, now()) });
    });
    return () => data?.subscription?.unsubscribe?.();
  }

  return Object.freeze({
    getSession,
    signUp,
    signIn,
    signOut,
    requestPasswordReset,
    resendConfirmation,
    updatePassword,
    guardRoute,
    onAuthStateChange,
  });
}

// Configuração pública recomendada ao criar o cliente do Supabase.
// Só valores públicos entram aqui; a chave é a publicável (anon),
// protegida por RLS no servidor.
export function publicAuthConfig({ url, publishableKey, platform = "web" } = {}) {
  if (!url || !publishableKey) {
    throw new MoovAuthError("not_configured", MESSAGES.not_configured);
  }
  const native = platform === "windows" || platform === "android";
  return {
    url: String(url),
    publishableKey: String(publishableKey),
    options: {
      auth: {
        flowType: "pkce",
        persistSession: true,
        autoRefreshToken: true,
        // No app nativo o retorno vem por deep link tratado pelo app;
        // detectar na URL só faz sentido na web.
        detectSessionInUrl: !native,
      },
    },
  };
}
