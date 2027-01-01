import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  MOOV_BACKEND_CONFIG,
  validateBackendConfig,
} from "../app/shared/backend-config.js";
import { createMoovBackend, createSessionVault } from "../app/shared/backend.js";
import { createMoovAuth } from "../app/shared/auth-client.js";

const tv = readFileSync(new URL("../app/tv.js", import.meta.url), "utf8");
const sw = readFileSync(new URL("../app/sw.js", import.meta.url), "utf8");
const index = readFileSync(new URL("../app/index.html", import.meta.url), "utf8");

test("configuração pública do Moov sem segredos, função social publicada", () => {
  assert.equal(
    MOOV_BACKEND_CONFIG.supabaseUrl,
    "https://coxstdnmkkwxvgcfxyqj.supabase.co",
  );
  assert.match(MOOV_BACKEND_CONFIG.supabasePublishableKey, /^sb_publishable_/);
  assert.ok(MOOV_BACKEND_CONFIG.turnstileSiteKey);
  // Função social publicada: endpoint público ligado. Proxy TMDB
  // ainda não publicado: vazio, sem fingir.
  assert.equal(
    MOOV_BACKEND_CONFIG.socialEndpoint,
    "https://coxstdnmkkwxvgcfxyqj.supabase.co/functions/v1/social",
  );
  assert.equal(MOOV_BACKEND_CONFIG.tmdbProxyUrl, "");
  assert.equal(MOOV_BACKEND_CONFIG.devPreview, false);
  const checked = validateBackendConfig();
  assert.deepEqual(checked.errors, []);
  assert.equal(checked.authConfigured, true);
  assert.equal(checked.socialConfigured, true);
  assert.equal(checked.tmdbProxyConfigured, false);
  const backend = createMoovBackend(
    {
      supabaseUrl: "",
      supabasePublishableKey: "",
      socialEndpoint: "",
      tmdbProxyUrl: "",
      turnstileSiteKey: "",
      redirects: { confirmEmail: "", resetPassword: "" },
      devPreview: false,
    },
    { fetchImpl: async () => { throw new Error("sem rede"); } },
  );
  assert.equal(backend.configured, false);
  assert.equal(backend.auth, null);
  assert.equal(backend.social, null);
  assert.equal(backend.session(), null);
});

test("login/conta no layout de referência com convite de 4 dígitos", () => {
  assert.match(tv, /Fazer login/);
  assert.match(tv, /Criar Conta/);
  assert.match(tv, /Nome Completo/);
  assert.match(tv, /Código de Convite/);
  assert.match(tv, /pattern="\[0-9\]\{4\}"/);
  assert.match(tv, /Cadastrar-se/);
  assert.match(tv, /Recuperar senha/);
  assert.match(tv, /tv-auth-grid/);
  // Sem textos explicativos no formulário; o código segue obrigatório.
  assert.doesNotMatch(tv, /Obrigatório: código de 4 dígitos/);
  assert.doesNotMatch(tv, /pede login na sua conta do Moov/);
  assert.match(tv, /field\("invite", "Código de Convite", "text", 'required /);
  assert.doesNotMatch(tv, /moov-pending-invite/);
  assert.match(tv, /inviteCode: code/);
});

test("configuração com segredo ou service role é recusada", () => {
  const withSecret = validateBackendConfig({
    ...MOOV_BACKEND_CONFIG,
    supabaseUrl: "https://exemplo.supabase.co",
    supabasePublishableKey: "sb_publishable_exemplo",
    serviceRoleKey: "nao-deve-entrar",
  });
  assert.equal(withSecret.authConfigured, false);
  assert.ok(withSecret.errors.includes("secret_key_present"));

  const payload = Buffer.from(JSON.stringify({ role: "service_role" }))
    .toString("base64url");
  const fakeServiceJwt = `eyJhbGciOiJIUzI1NiJ9.${payload}.assinatura-falsa`;
  const withServiceJwt = validateBackendConfig({
    ...MOOV_BACKEND_CONFIG,
    supabaseUrl: "https://exemplo.supabase.co",
    supabasePublishableKey: fakeServiceJwt,
  });
  assert.equal(withServiceJwt.authConfigured, false);
  assert.ok(withServiceJwt.errors.includes("publishable_key_invalid"));

  const insecure = validateBackendConfig({
    ...MOOV_BACKEND_CONFIG,
    supabaseUrl: "http://exemplo.com",
    supabasePublishableKey: "sb_publishable_exemplo",
  });
  assert.equal(insecure.authConfigured, false);
});

test("login real e social funcionam atrás da configuração pública", async () => {
  const store = new Map();
  const storage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  };
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url).includes("/auth/v1/token")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          access_token: "token-de-sessao-de-teste",
          refresh_token: "refresh-de-teste",
          expires_in: 3600,
          user: { id: "usuario-1", email: "pessoa@exemplo.com" },
        }),
      };
    }
    return { ok: true, status: 200, json: async () => ({ status: "received" }) };
  };
  const backend = createMoovBackend(
    {
      supabaseUrl: "https://exemplo.supabase.co",
      supabasePublishableKey: "sb_publishable_exemplo",
      socialEndpoint: "https://exemplo.supabase.co/functions/v1/social",
      tmdbProxyUrl: "https://api.exemplo.com",
      turnstileSiteKey: "",
      redirects: { confirmEmail: "", resetPassword: "" },
      devPreview: false,
    },
    { fetchImpl, storage },
  );
  assert.equal(backend.configured, true);
  assert.equal(backend.socialConfigured, true);
  assert.equal(backend.tmdbProxyUrl, "https://api.exemplo.com");

  const signed = await backend.auth.signIn({
    email: "pessoa@exemplo.com",
    password: "senha-de-teste-123",
  });
  assert.equal(signed.status, "authenticated");
  assert.equal(signed.user.id, "usuario-1");
  await backend.refreshSessionCache();
  const session = backend.session();
  assert.equal(session.userId, "usuario-1");
  assert.ok(session.expiresAt > Date.now());
  assert.equal(session.email, undefined);
  assert.equal(session.access_token, undefined);

  const result = await backend.social.requestFriendByCode("1234");
  assert.equal(result.status, "received");
  const socialCall = calls.at(-1);
  const sent = JSON.parse(socialCall.options.body);
  assert.equal(sent.operation, "social.friend_requests.create_by_code");
  assert.equal(sent.body.code, "1234");
  assert.equal(sent.body.sender_id, undefined);
  assert.match(socialCall.options.headers.Authorization, /^Bearer /);
});

test("prévia local só em desenvolvimento e sessão exige id + expiração", () => {
  assert.match(tv, /function localPreview\(\) \{\s*if \(!devPreviewEnabled\(\)\) return false;/);
  assert.match(tv, /if \(!userId \|\| !expiresAt \|\| expiresAt <= Date\.now\(\)\) return null;/);
  assert.doesNotMatch(tv, /session\.userId \|\| session\.uid \|\| session\.email/);
  assert.match(tv, /Login ainda não disponível nesta versão\./);
});

test("IDs/tipos validados e links/imagens seguros", () => {
  assert.match(tv, /const validMediaType = t => \(t === "movie" \|\| t === "tv" \? t : ""\);/);
  assert.match(tv, /const validTmdbId = v =>/);
  assert.match(tv, /if \(!openKey\(type, m\?\.id\)\) return "";/);
  // Imagem compartilhada so entra via safeUrl (na montagem e na
  // leitura do servidor), nunca crua no src.
  assert.match(tv, /safeUrl\(m\.share\.image\)/);
  assert.match(tv, /image: safeUrl\(share\.imageUrl\)/);
  assert.doesNotMatch(tv, /src="\$\{esc\(m\.share\.image\)\}"/);
  assert.match(tv, /const clean = safeUrl\(url\);/);
  assert.doesNotMatch(tv, /data-open="\$\{type\}:\$\{m\.id\}"/);
});

test("Canais/Eventos sanitizados antes do cache, sem reprodução", () => {
  const sanitizeAt = tv.indexOf("const clean = rdcSanitize(path, json.data);");
  const cacheAt = tv.indexOf("rdcCache.set(path, { at: Date.now(), data: clean });");
  assert.ok(sanitizeAt > 0 && cacheAt > sanitizeAt);
  assert.doesNotMatch(tv, /data: json\.data/);
  const live = tv.slice(tv.indexOf("const RDC_API"), tv.indexOf("async function agendaPage"));
  assert.doesNotMatch(live, /<iframe/i);
  assert.doesNotMatch(live, /embed_url|player_url/);
});

test("service worker só guarda assets estáticos da lista", () => {
  assert.match(sw, /shared\/backend\.js/);
  assert.match(sw, /const isStatic = FILES\.includes\(rel\)/);
  assert.match(sw, /if \(!isStatic && !isNavigation\) return;/);
  assert.match(sw, /!control\.includes\("private"\) && !control\.includes\("no-store"\)/);
});

test("app carrega o backend antes do TV", () => {
  // Casca global importa o backend sempre; o TV so entra sob
  // demanda (abertura no TV, troca ou acao global), depois dele.
  const shell = readFileSync(new URL("../app/shared/shell.js", import.meta.url), "utf8");
  assert.match(index, /src="shared\/shell\.js"/);
  assert.match(shell, /import\(new URL\("\.\/backend\.js", SHELL_URL\)\.href\)/);
  assert.doesNotMatch(index, /src="tv\.js"/);
});

test("login global no topo, compartilhado entre Music e TV", () => {
  const app = readFileSync(new URL("../app/app.js", import.meta.url), "utf8");
  // Conta no topo principal, visível nos dois apps (sem esconder no TV)
  assert.match(index, /id="top-user"[^>]*moov-account-btn/);
  assert.match(index, /id="mobile-user"[^>]*moov-account-btn/);
  assert.doesNotMatch(index, /#top-user"\)[^;]*visibility[^;]*tv/);
  // Tela de acesso é overlay global, não página interna do TV
  assert.match(tv, /moov-auth-global/);
  assert.match(tv, /function openGlobalAuth/);
  assert.match(tv, /window\.MoovAccount/);
  assert.doesNotMatch(tv, /render\(`<section class="tv-auth"/);
  // Gate de Perfil/Mensagens abre o login global
  assert.match(tv, /PRIVATE_ROUTES\.has\(route\.name\)[\s\S]{0,300}openGlobalAuth\(route\.name\)/);
  // Sem conta duplicada dentro do TV: so o topo global
  assert.doesNotMatch(tv, /data-login-entry/);
  // Sessão única: sair pelo menu do Music vale para os dois
  assert.match(app, /MoovAccount\?\.signOut/);
  assert.match(app, /Sua conta no Moov/);
  assert.match(tv, /moov-account-avatar/);
});

test("home do TV com fileiras abaixo do destaque, como no espaço aprovado", () => {
  assert.doesNotMatch(tv, /data-home-tab/);
  assert.match(tv, /Fileiras carregam já na abertura/);
  assert.doesNotMatch(tv, /new IntersectionObserver\(entries => \{\s*entries\.forEach\(entry => \{ if \(entry\.isIntersecting\)/);
  const heroAt = tv.indexOf('id="tv-hero"');
  const top10At = tv.indexOf('id="tv-top10-wrap"', heroAt);
  const popularAt = tv.indexOf('rowSection("Filmes populares"', heroAt);
  const deferredAt = tv.indexOf('deferredPlaceholder("continue")', heroAt);
  assert.ok(heroAt > 0 && top10At > heroAt && popularAt > top10At && deferredAt > popularAt);
  assert.match(tv, /const HOME_ROWS = \[\["top10"/);
});

const fakeSupabase = () => ({
  auth: {
    getSession: async () => ({ data: { session: null }, error: null }),
    signInWithPassword: async () => ({
      data: { session: { user: { id: "u1" }, expires_at: 9999999999 } },
      error: null,
    }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  },
});
const baseSignup = { email: "a@exemplo.com", password: "senha-longa-123", displayName: "A" };

test("cadastro sem código de convite é bloqueado", async () => {
  let called = false;
  const auth = createMoovAuth({ supabase: fakeSupabase(), inviteSignup: async () => { called = true; } });
  await assert.rejects(() => auth.signUp(baseSignup), /só por convite/);
  await assert.rejects(() => auth.signUp({ ...baseSignup, inviteCode: "12" }), /só por convite/);
  assert.equal(called, false);
});

test("cadastro com código segue para validação no servidor", async () => {
  let seen = null;
  const auth = createMoovAuth({
    supabase: fakeSupabase(),
    inviteSignup: async (input) => { seen = input; return { status: "needs_email_confirmation" }; },
  });
  const result = await auth.signUp({ ...baseSignup, inviteCode: "1234" });
  assert.equal(result.status, "needs_email_confirmation");
  assert.equal(seen.inviteCode, "1234");
});

test("cadastro falha fechado sem função do servidor; login não pede código", async () => {
  const auth = createMoovAuth({ supabase: fakeSupabase() });
  await assert.rejects(
    () => auth.signUp({ ...baseSignup, inviteCode: "1234" }),
    /ainda não está ativo/,
  );
  const login = await auth.signIn({ email: "a@exemplo.com", password: "qualquer" });
  assert.equal(login.status, "authenticated");
});

test("painel do administrador global, em seções, autorizado no servidor", () => {
  const app = readFileSync(new URL("../app/app.js", import.meta.url), "utf8");
  const ui = readFileSync(new URL("../app/shared/global-ui.js", import.meta.url), "utf8");
  const backend = readFileSync(new URL("../app/shared/backend.js", import.meta.url), "utf8");
  const gcss = readFileSync(new URL("../app/shared/global.css", import.meta.url), "utf8");
  // Nome no menu da conta e no painel; o nome antigo saiu.
  assert.match(app, /"Painel do administrador"/);
  assert.match(ui, /aria-label", "Painel do administrador"/);
  assert.match(ui, /<h1>Painel do administrador<\/h1>/);
  assert.doesNotMatch(app + ui, /Painel de convites/);
  // Estrutura em seções (abas): Conta, Membros e Códigos de
  // cadastro, dentro do modal grande (nao pagina completa).
  assert.match(ui, /const SECTIONS = \[/);
  assert.match(ui, /\{ id: "conta", label: "Conta"/);
  assert.match(ui, /\{ id: "membros", label: "Membros"/);
  assert.match(ui, /\{ id: "codigos", label: "Códigos de cadastro", icon: "ticket",\s*render: renderSignupCodes \}/);
  assert.equal((ui.match(/\{ id: "[^"]+", label:/g) || []).length, 3);
  assert.match(ui, /MoovBigModal\.mount\(page, \{\s*label: "Painel do administrador"/);
  assert.match(ui, /role="tablist"/);
  assert.match(ui, /role="tabpanel"/);
  assert.match(gcss, /\.moov-admin-tabs \[role="tab"\]\[aria-selected="true"\]/);
  // Só admin confirmado pelo servidor vê e abre o painel.
  assert.match(app, /account && window\.__moovIsAdmin/);
  assert.match(ui, /if \(!me\?\.isAdmin\) throw new Error\("forbidden"\)/);
  // Status de admin pre-carregado pela casca (admin.me no servidor).
  const shell = readFileSync(new URL("../app/shared/shell.js", import.meta.url), "utf8");
  assert.match(shell, /MOOV_BACKEND\.admin\.me\(\)/);
  assert.match(shell, /window\.__moovIsAdmin = r\?\.isAdmin === true/);
  assert.match(ui, /openAdminPanel/);
  assert.match(ui, /admin\.createInvite/);
  assert.match(ui, /admin\.revokeInvite/);
  assert.match(ui, /admin\.listUsers/);
  assert.match(ui, /admin\.setMembership/);
  // Codigos com duracao de membro e usos censurados no servidor.
  assert.match(ui, /memberDuration: String\(fd\.get\("memberDuration"\)/);
  const signupCore = readFileSync(new URL(
    "../backend/supabase/functions/social/lib/signup/core.js", import.meta.url), "utf8");
  assert.match(signupCore, /maskDisplayName/);
  assert.match(signupCore, /maskEmail/);
  assert.match(backend, /admin\.signup_invites\.create/);
  // Nenhum e-mail decide admin no cliente.
  assert.doesNotMatch(app + ui + backend, /admin@moov/);
});

test("login/cadastro fiel à referência, ilustração enviada", () => {
  assert.match(tv, /auth-art\.png/);
  assert.doesNotMatch(tv, /AUTH_ART = `<svg/);
  assert.match(sw, /auth-art\.png/);
});

test("modal de autenticação largo no PC, só formulário no telefone", () => {
  const gcss = readFileSync(new URL("../app/shared/global.css", import.meta.url), "utf8");
  // Variante exclusiva do login/cadastro, sem reusar o painel comum.
  // Modal exclusivo: sem a classe antiga do TV, cujas regras sem
  // escopo (max-width:520px e fundo translúcido) são injetadas depois
  // do CSS global e espremiam o cartão no computador.
  assert.match(tv, /<section class="moov-auth-modal" role="dialog"/);
  assert.doesNotMatch(tv, /class="tv-auth moov-auth-modal"/);
  assert.match(tv, /\.tv-auth\{max-width:520px/); // a regra antiga segue só para a página interna
  assert.match(gcss, /#moov-auth-global \.moov-auth-modal\{[^}]*max-width:none[^}]*padding:0[^}]*background:#141414/);
  assert.match(gcss, /\.moov-auth-backdrop\{[^}]*background:rgba\(0,0,0,\.88\)/);
  assert.doesNotMatch(tv, /Explorar sem login/);
  const widthOf = (re) => Number(gcss.match(re)[1]);
  const authWidth = widthOf(/\.moov-auth-modal\{[^}]*width:min\((\d+)px/);
  const panelWidth = widthOf(/\.moov-admin-page-inner\{[^}]*width:min\((\d+)px/);
  const modalWidth = widthOf(/#modal \{\s*width: min\((\d+)px/);
  assert.ok(authWidth >= 1100, `modal de login largo (${authWidth}px)`);
  // Painel agora vive no modal grande: conteudo ate 1320px,
  // mais largo que o login (1180px) de proposito.
  assert.ok(panelWidth > authWidth, "painel no modal grande, mais largo que o login");
  assert.ok(authWidth > modalWidth * 2, "bem mais largo que o modal comum");
  // Ilustração grande e visível à esquerda, divisor e formulário.
  assert.match(gcss, /\.moov-auth-modal \.tv-auth-grid\{display:grid;grid-template-columns:minmax\(0,1\.25fr\) 1px minmax\(340px,\.8fr\)/);
  assert.match(gcss, /\.moov-auth-modal \.tv-auth-art img\{width:100%;min-width:min\(420px,100%\);max-width:560px/);
  assert.doesNotMatch(gcss, /\.tv-auth-art img\{[^}]*opacity/);
  assert.match(gcss, /\.moov-auth-modal \.tv-auth-divider\{background:[^}]*margin:48px 0\}/);
  assert.match(gcss, /\.moov-auth-modal \.tv-auth-panel>\*\{width:100%;max-width:420px;margin-left:auto;margin-right:auto\}/);
  assert.match(gcss, /\.moov-auth-modal h1\{[^}]*text-align:center\}/);
  // Telefone: sem ilustração nem divisor, formulário centrado.
  const mobile = gcss.slice(gcss.indexOf("@media(max-width:860px){\n  #moov-auth-global"));
  assert.match(mobile, /#moov-auth-global \.moov-auth-modal\{width:min\(440px,100%\)/);
  assert.match(mobile, /\.moov-auth-modal \.tv-auth-grid\{grid-template-columns:1fr/);
  assert.match(mobile, /\.moov-auth-modal \.tv-auth-art,\.moov-auth-modal \.tv-auth-divider\{display:none\}/);
  // Conteudo do painel dentro do modal grande.
  assert.equal(panelWidth, 1320);
});

test("sessão cifrada em repouso e migração da v1 em texto puro", async () => {
  const store = new Map();
  const storage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  };
  let savedKey = null;
  const keyStore = { get: async () => savedKey, set: async (k) => { savedKey = k; } };
  const session = { access_token: "segredo-a", refresh_token: "segredo-r",
    expires_at: 9999999999, user: { id: "u1", email: "a@exemplo.com" } };
  storage.setItem("moov-auth-session-v1", JSON.stringify(session));
  const vault = createSessionVault({ storage, keyStore });
  assert.deepEqual(await vault.load(), session);
  assert.equal(store.has("moov-auth-session-v1"), false);
  assert.ok(!store.get("moov-auth-session-v2").includes("segredo"));
  assert.equal(savedKey.extractable, false);
  const again = createSessionVault({ storage, keyStore });
  assert.deepEqual(await again.load(), session);
  await again.save(null);
  assert.equal(store.has("moov-auth-session-v2"), false);
});
