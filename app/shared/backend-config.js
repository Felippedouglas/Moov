// Moov — configuração PÚBLICA do backend.
//
// Projeto Supabase e widget Turnstile do Moov já criados: aqui vão
// somente valores públicos (URL do projeto, chave publicável e site
// key do Turnstile). A função social já está publicada e o endpoint
// público dela entra abaixo; o proxy TMDB segue vazio até o Worker
// ser publicado, sem fingir o que ainda não existe.
// NUNCA colocar aqui: service role, chave TMDB, pepper do convite,
// chave de criptografia, segredo do Turnstile ou credenciais SMTP.
export const MOOV_BACKEND_CONFIG = Object.freeze({
  supabaseUrl: "https://coxstdnmkkwxvgcfxyqj.supabase.co",
  supabasePublishableKey: "sb_publishable_WKd79E_7gpnkzO93Cn9Dng_DFnDwnjN",
  socialEndpoint: "https://coxstdnmkkwxvgcfxyqj.supabase.co/functions/v1/social",
  tmdbProxyUrl: "",
  turnstileSiteKey: "0x4AAAAAAHGhOa883OmFBcnG",
  redirects: Object.freeze({ confirmEmail: "", resetPassword: "" }),
  // Prévia local de Perfil/Mensagens: só em desenvolvimento, ligando
  // explicitamente aqui. Na versão pública fica sempre desligada.
  devPreview: false,
});

const SECRET_KEY = /(secret|service.?role|private|pepper|password|api.?key|access.?token|refresh.?token)/i;

const PUBLIC_KEYS = new Set([
  "supabaseUrl", "supabasePublishableKey", "socialEndpoint",
  "tmdbProxyUrl", "turnstileSiteKey", "redirects", "confirmEmail",
  "resetPassword", "devPreview",
]);
function hasSecretKey(value, depth = 0) {
  if (!value || typeof value !== "object" || depth > 4) return false;
  return Object.entries(value).some(
    ([key, inner]) =>
      (!PUBLIC_KEYS.has(key) && SECRET_KEY.test(key)) ||
      hasSecretKey(inner, depth + 1),
  );
}

function publicUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  try {
    const url = new URL(raw);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.protocol !== "https:" && !(local && url.protocol === "http:")) return null;
    if (url.username || url.password) return null;
    return url.href.replace(/\/$/, "");
  } catch {
    return null;
  }
}

// A chave publicável do Supabase é um JWT com role "anon" (ou o formato
// novo sb_publishable_...). Se o payload disser service_role, recusar:
// essa chave jamais pode ir para o cliente.
function publishableKeyOk(value) {
  const key = String(value || "").trim();
  if (!key) return false;
  if (key.startsWith("sb_publishable_")) return true;
  if (key.startsWith("sb_secret_")) return false;
  const parts = key.split(".");
  if (parts.length !== 3) return false;
  try {
    const payload = JSON.parse(
      atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")),
    );
    return payload.role === "anon";
  } catch {
    return false;
  }
}

export function validateBackendConfig(config = MOOV_BACKEND_CONFIG) {
  const errors = [];
  if (hasSecretKey(config)) errors.push("secret_key_present");
  const supabaseUrl = publicUrl(config.supabaseUrl);
  const socialEndpoint = publicUrl(config.socialEndpoint);
  const tmdbProxyUrl = publicUrl(config.tmdbProxyUrl);
  if (supabaseUrl === null) errors.push("supabase_url_invalid");
  if (socialEndpoint === null) errors.push("social_endpoint_invalid");
  if (tmdbProxyUrl === null) errors.push("tmdb_proxy_invalid");
  const hasKey = Boolean(String(config.supabasePublishableKey || "").trim());
  if (hasKey && !publishableKeyOk(config.supabasePublishableKey)) {
    errors.push("publishable_key_invalid");
  }
  const authConfigured = Boolean(supabaseUrl && hasKey && !errors.length);
  return Object.freeze({
    errors: Object.freeze(errors),
    authConfigured,
    socialConfigured: Boolean(authConfigured && socialEndpoint),
    tmdbProxyConfigured: Boolean(tmdbProxyUrl && !errors.length),
    devPreview: config.devPreview === true,
    supabaseUrl: supabaseUrl || "",
    socialEndpoint: socialEndpoint || "",
    tmdbProxyUrl: tmdbProxyUrl || "",
  });
}

if (typeof window !== "undefined") {
  window.MOOV_BACKEND_CONFIG = MOOV_BACKEND_CONFIG;
}
