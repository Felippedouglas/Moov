import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const tv = read("app/tv.js");
const app = read("app/app.js");
const icons = read("app/icons.js");
const styles = read("app/styles.css");
const gui = read("app/shared/global-ui.js");
const gcss = read("app/shared/global.css");
const sanitizers = read("app/shared/sanitizers.js");
const shell = read("app/shared/shell.js");

const between = (src, start, end) => {
  const i = src.indexOf(start);
  assert.ok(i >= 0, "inicio encontrado: " + start);
  const j = src.indexOf(end, i);
  assert.ok(j > i, "fim encontrado: " + end);
  return src.slice(i, j);
};

test("mensagens e pagina completa global, nao modal", () => {
  assert.doesNotMatch(tv + gui + gcss, /moov-messages-global|moov-msg-backdrop|moov-msg-panel|moov-msg-x|moov-panel-overlay/);
  assert.doesNotMatch(tv, /MoovUI\.openPanel/);
  const open = between(tv, "function openMessages()", "window.MoovOpenMessages");
  assert.match(open, /page\.id = "moov-messages-page"/);
  assert.match(open, /document\.body\.appendChild\(page\)/);
  assert.match(open, /Escape/);
  assert.match(open, /closeMessages\(\)/);
  // Abaixo do topo global, fundo solido, acima das telas e abaixo
  // de menu/login/toast; reserva nav inferior e player.
  assert.match(gcss, /#moov-messages-page,#moov-admin-panel,#moov-profile-page\{position:fixed;[^}]*top:var\(--moov-global-bar-h,64px\)[^}]*background:#0a0a0a/);
  assert.match(gcss, /#moov-messages-page\{z-index:75;overflow:hidden\}/);
  assert.match(gcss, /bottom:calc\(var\(--bottomnav-h,64px\)/);
  assert.match(gcss, /body\[data-moov-app="music"\] #moov-messages-page,[^}]*bottom:var\(--player-h,92px\)/);
  assert.match(gcss, /#toast\{z-index:1300\}/);
  // Menu da conta sempre por cima das paginas globais (admin 85,
  // Mensagens 75), abaixo de login (1200) e toast (1300).
  assert.match(gcss, /#menu\{z-index:1100\}/);
  assert.match(gcss, /#moov-auth-global\{position:fixed;inset:0;z-index:1200/);
  // CSS de mensagens vale na pagina sem duplicar a folha do TV.
  assert.match(tv, /css\.replaceAll\("#moov-tv-screen", ":is\(#moov-tv-screen,#moov-messages-page,#moov-profile-page\)"\)/);
  // PC: lista a esquerda, conversa a direita; feed rola sozinho e
  // o compositor fica no fluxo, sem cobrir o feed.
  assert.match(tv, /#moov-messages-page \.tv-msg-wrap\{[^}]*display:grid;grid-template-columns:minmax\(320px,380px\) minmax\(0,1fr\)/);
  assert.match(tv, /#moov-messages-page \.tv-msg-feed\{flex:1;min-height:0;overflow-y:auto/);
  assert.match(tv, /#moov-messages-page \.tv-msg-composer\{flex:none;position:static/);
  // Mobile: lista ou conversa, com voltar.
  assert.match(tv, /#moov-messages-page \.tv-msg-wrap\[data-msg-view="list"\]>\.tv-msg-thread\{display:none!important\}/);
  assert.match(tv, /#moov-messages-page \.tv-msg-wrap\[data-msg-view="thread"\]>\.tv-msg-side\{display:none!important\}/);
  assert.match(tv, /data-msg-back/);
  assert.match(tv, /data-msg-page-back/);
});

test("mensagens sem caixas details empilhadas, recursos mantidos", () => {
  const page = between(tv, "async function messagesPage", "function aboutPage");
  assert.doesNotMatch(page, /tv-disclose|tv-inline-disclose/);
  for (const marker of [
    "data-msg-tab", "data-group-toggle", "data-msg-search-toggle",
    "data-msg-share-toggle", "data-conv-options-toggle",
    "data-msg-react", "data-msg-reply", "data-msg-pin",
    "data-msg-edit", "data-msg-del", "data-conv-export",
    "data-conv-archive", "data-conv-mute", "data-friend-block",
    "data-conv-rename", "data-conv-members", "data-conv-delete",
  ]) assert.ok(page.includes(marker) || tv.includes(marker), "recurso: " + marker);
  // Envelope e rota abrem a mesma pagina, sem trocar de app;
  // sem login, o login global (modal) abre.
  assert.match(tv, /messages: \(\) => openMessages\(\)/);
  assert.match(tv, /if \(!canAccessPrivate\(\)\) \{ openGlobalAuth\("messages"\); return; \}/);
  assert.doesNotMatch(between(tv, "function openMessages()", "window.MoovOpenMessages"),
    /data-moov|dataset\.moovApp\s*=/);
  // Tempo real atualiza a pagina aberta.
  assert.match(tv, /function refreshMessagesPage\(\)/);
  assert.doesNotMatch(tv, /moov-messages-global/);
});

test("painel do administrador e pagina global, nao modal", () => {
  const open = between(gui, "async function openAdminPanel()", "window.MoovUI = Object.freeze({ ...window.MoovUI, openAdminPanel");
  assert.match(open, /page\.id = "moov-admin-panel"/);
  assert.match(open, /document\.body\.appendChild\(page\)/);
  assert.match(open, /data-admin-back/);
  assert.match(open, /Escape/);
  assert.match(open, /role="tablist"/);
  assert.doesNotMatch(gui, /aria-modal|backdrop|openPanel/);
  assert.match(gcss, /#moov-admin-panel\{z-index:85;overflow-y:auto;overflow-x:hidden/);
  // Mobile: abas rolaveis, linhas sem overflow, alvos de 44px.
  assert.match(gcss, /\.moov-admin-tabs\{[^}]*flex-wrap:nowrap;overflow-x:auto/);
  assert.match(gcss, /\.moov-admin-tabs \[role="tab"\]\{flex:none;min-height:44px/);
  assert.match(gcss, /\.moov-admin-row\{[^}]*min-width:0\}/);
  assert.match(gcss, /\.moov-admin-row span\{[^}]*overflow-wrap:anywhere\}/);
  assert.match(gcss, /\.moov-admin-btn\{flex:none;min-height:44px/);
  assert.match(gcss, /\.moov-admin-back\{flex:none;width:44px;height:44px/);
  assert.match(gcss, /@media\(max-width:640px\)\{\s*\.moov-admin-page-inner\{padding:16px 16px 32px\}\s*\.moov-admin-row\{flex-wrap:wrap\}/);
  // Item do painel no menu da conta vale nos dois apps (PC e
  // telefone usam o mesmo openUserMenu), fora dos itens do app.
  const menu = between(app, "function openUserMenu", "function promptPlaylistName");
  assert.ok(menu.indexOf('"Painel do administrador"') < menu.indexOf("const appItems"));
  assert.match(menu, /window\.MoovUI\?\.openAdminPanel\?\.\(\)/);
});

test("admin codigos: lista completa, personalizado, sem validade", () => {
  const codes = between(gui, "async function renderSignupCodes", "const SECTIONS");
  assert.match(codes, /restam \$\{remaining\} de \$\{inv\.maxUses\}/);
  assert.match(codes, /Criado em \$\{fmtDate\(inv\.createdAt\)\}/);
  assert.match(codes, /"Excluído"/);
  assert.match(codes, /"Usado" : "Ativo"/);
  assert.doesNotMatch(codes, /Expirado|válido até|expiresAt/);
  assert.match(codes, /state === "Ativo"[\s\S]*data-revoke/);
  assert.match(codes, /name="code" inputmode="numeric" pattern="\[0-9\]\{4\}"/);
  assert.match(codes, /\.\.\.\(code \? \{ code \} : \{\}\)/);
  assert.match(codes, /error\?\.message/);
  assert.match(codes, /moov-admin-error/);
});

test("menu da conta: nome do usuario com foto no topo, Sair vermelho no fim", () => {
  const menu = between(app, "function openUserMenu", "function promptPlaylistName");
  // Topo do menu mostra o nome do usuario; sem nome, "Conta".
  assert.match(menu, /\["user", account\.displayName\?\.trim\(\) \|\| "Conta",/);
  const shellMenu = between(shell, "function openShellUserMenu", "for (const id of");
  assert.match(shellMenu, /\["user", s\.displayName\.trim\(\) \|\| "Conta",/);
  assert.match(menu, /"Sua conta no Moov"/);
  assert.match(menu, /avatar: account\.avatarUrl/);
  assert.match(menu, /initial: account\.avatarUrl \? ""/);
  assert.match(menu, /\["user", "Entrar",/);
  assert.match(menu, /\["log-out", "Sair",/);
  assert.match(menu, /\{ danger: true \}/);
  assert.doesNotMatch(menu, /Sair da conta|Conta Moov"/);
  const order = menu.slice(menu.indexOf("openOptionsMenu("));
  assert.match(order, /\[\.\.\.accountItems, \.\.\.adminItems, \.\.\.appItems, \.\.\.signOutItems\]/);
  assert.match(icons, /"log-out":/);
  assert.match(styles, /#menu \.menu-item-avatar \{/);
  assert.match(styles, /#menu\.is-user-menu \[role="menuitem"\]\.is-danger \{[^}]*background: var\(--red\)/);
  // Nome no topo abre a pagina global de Perfil (sem trocar de
  // app); sem item Perfil duplicado no menu.
  assert.match(menu, /ensureTv\(\)\.then\(\(\) => window\.MoovOpenProfile\?\.\(\)\)/);
  assert.doesNotMatch(menu, /MoovTv\?\.go\?\.\("profile"\)/);
  assert.match(shellMenu, /ensureApp\("tv"\)\.then\(\(\) => window\.MoovOpenProfile\?\.\(\)\)/);
  assert.doesNotMatch(menu, /"Perfil", tvGo/);
  // Sair em pilula menor que o menu, centralizado.
  assert.match(styles, /\.is-danger \{[^}]*width: calc\(100% - 32px\); margin: 6px auto 4px;[^}]*justify-content: center;[^}]*border-radius: 999px;/);
  // TV sem item morto de configuracoes de aparencia.
  assert.doesNotMatch(menu, /MoovTv\?\.settings|Aparência, acessibilidade e cartões|Sua atividade/);
});

test("perfil do TV simples: removidos de verdade, essencial fica", () => {
  for (const gone of [
    "Ainda sem atividade", "Conquistas", "Meta de vistos",
    "Aparência e acessibilidade", "Seu ritmo", "Minhas avaliações",
    "Décadas que você guarda", "Seus melhores avaliados",
    "Tamanho dos cartões", "data-density", "data-card-size",
    "data-text-size", "data-high-contrast", "data-reduce-motion",
    "tv-appearance", "tv-achievement", "tv-goal", "tv-insight",
    "tv-density", "applyDensity", "applyAppearance",
    "watchGoal", "goalProgress", "DENSITIES", "TEXT_SIZES",
    "moov-tv-density", "moov-tv-text-size", "moov-tv-high-contrast",
    "moov-tv-reduce-motion", "moov-tv-goal",
  ]) assert.ok(!tv.includes(gone), "removido do TV: " + gone);
  const profile = between(tv, "function profilePage", "/* ---------- mensagens:");
  for (const kept of [
    "<h1>Perfil</h1>", "Conta", "Trocar foto", "Artistas favoritos",
    "Já vistos recentemente", "Diário de vistos", "Títulos ocultos",
    "Vistos por último", "Sobre e privacidade",
  ]) assert.ok(profile.includes(kept), "perfil mantem: " + kept);
  assert.doesNotMatch(profile, /tv-stats|tv-screen-tabs/);
  // Sem menu "Mais": Categorias na bussola do topo (casca e
  // Music carregado), Agenda no menu da conta, Mensagens no
  // envelope e Perfil pelo topo "Conta". Home/lista/agenda intactos.
  assert.doesNotMatch(tv, /tv-more-(wrap|menu|btn)|data-more-|Mais páginas|openTvMoreMenu/);
  assert.match(shell, /ex\.title = v === "tv" \? "Categorias" : "Explorar"/);
  assert.match(shell, /b\.id === "top-explore"\) window\.MoovTv\?\.go\?\.\("categories"\)/);
  assert.match(app, /b\.id === "top-explore"\) window\.MoovTv\?\.go\?\.\("categories"\)/);
  assert.match(shell, /"Agenda", tvGo\("agenda"\)/);
  assert.match(app, /"Agenda", tvGo\("agenda"\)/);
  assert.match(tv, /home: \(\) => homePage\(push\)/);
  assert.match(tv, /list: \(\) => listPage\(push\)/);
  assert.match(tv, /agenda: \(\) => agendaPage\(push\)/);
  // Backup antigo com esses campos: ignorado sem erro (campo
  // desconhecido), nao volta a ser gravado.
  for (const field of ["goal", "density", "textSize", "highContrast", "reduceMotion"])
    assert.ok(!sanitizers.includes(`"${field}"`), "backup sem: " + field);
  assert.match(sanitizers, /campo\(s\) desconhecido\(s\) ignorado\(s\)/);
});

test("navegacao global: uma pagina por vez, voltar cai no app", () => {
  // Hooks: abrir substitui a outra antes de capturar titulo/foco.
  const openMsg = between(tv, "function openMessages()", "window.MoovOpenMessages");
  assert.ok(openMsg.indexOf('MoovGlobalPage?.open("messages", closeMessages)')
    < openMsg.indexOf("msgPageState ="), "mensagens substitui antes de capturar");
  assert.ok(tv.includes('MoovGlobalPage?.closed("messages")'));
  const openAdmin = between(gui, "async function openAdminPanel()", "window.MoovUI");
  assert.ok(openAdmin.indexOf('MoovGlobalPage.open("admin", closeAdminPanel)')
    < openAdmin.indexOf("document.body.appendChild(page)"), "admin substitui antes de montar");
  assert.ok(gui.includes('MoovGlobalPage.closed("admin")'));
  // Comportamento do gerenciador nas duas sequencias.
  const manager = between(gui, "/* Navegacao global do Moov", "/* Painel do administrador");
  const fakeWindow = {};
  new Function("window", manager)(fakeWindow);
  const nav = fakeWindow.MoovGlobalPage;
  for (const [first, second] of [["admin", "messages"], ["messages", "admin"],
    ["profile", "messages"], ["messages", "profile"],
    ["profile", "admin"], ["admin", "profile"]]) {
    const open = new Set();
    const closeOf = name => () => { open.delete(name); nav.closed(name); };
    nav.open(first, closeOf(first)); open.add(first);
    nav.open(second, closeOf(second)); open.add(second);
    assert.deepEqual([...open], [second], `${first} -> ${second}: so a segunda fica`);
    assert.equal(nav.current(), second);
    closeOf(second)(); // voltar
    assert.deepEqual([...open], [], "voltar retorna ao app, sem pagina global");
    assert.equal(nav.current(), null);
  }
});

test("perfil e pagina global do Moov, nao pagina do TV", () => {
  const open = between(tv, "function openProfile()", "window.MoovOpenProfile");
  assert.match(open, /page\.id = "moov-profile-page"/);
  assert.match(open, /document\.body\.appendChild\(page\)/);
  assert.match(open, /Escape/);
  assert.match(open, /closeProfile\(\)/);
  assert.match(open, /profilePage\(false\)/);
  // Sem login, login global; ao entrar, o Perfil abre.
  assert.match(open, /if \(!canAccessPrivate\(\)\) \{ openGlobalAuth\("profile"\); return; \}/);
  assert.match(tv, /if \(target === "profile"\) \{ openProfile\(\); return; \}/);
  // Nao troca de app ao abrir; so clicar num titulo/pessoa/Sobre
  // fecha o Perfil e abre o destino no TV.
  assert.doesNotMatch(open.slice(0, open.indexOf("page.addEventListener(\"click\"")),
    /MoovShell\?\.show|dataset\.moovApp\s*=/);
  assert.match(open, /window\.MoovShell\?\.show\?\.\("tv"\)/);
  // Rota do TV e atalho tambem caem na pagina global.
  assert.match(tv, /profile: \(\) => openProfile\(\)/);
  assert.doesNotMatch(tv, /profile: \(\) => profilePage/);
  // Uma pagina global por vez, substituindo antes de capturar.
  assert.ok(open.indexOf('MoovGlobalPage?.open("profile", closeProfile)')
    < open.indexOf("profilePageState ="), "perfil substitui antes de capturar");
  assert.ok(tv.includes('MoovGlobalPage?.closed("profile")'));
  // Abaixo do topo global, fundo solido, rola sozinha e reserva
  // nav inferior/player como as outras paginas globais.
  assert.match(gcss, /#moov-profile-page\{z-index:80;overflow-y:auto;overflow-x:hidden/);
  assert.match(gcss, /body\[data-moov-app="music"\] #moov-messages-page,[^}]*#moov-profile-page\{bottom:var\(--player-h,92px\)\}/);
  assert.match(gcss, /body:has\(#moov-profile-page\) #topnav\{background:rgba\(10,10,10,\.92\)/);
  // Voltar visivel e nome do usuario na secao Conta.
  const profile = between(tv, "function profilePage", "/* ---------- mensagens:");
  assert.match(profile, /data-profile-back/);
  assert.match(profile, /moov-profile-account-name/);
  assert.match(profile, /authSession\(\)\.displayName\.trim\(\) \|\| "Conta"/);
  // Sair pela pagina fecha o Perfil (volta a tela anterior).
  assert.match(profile, /toast\("Você saiu da conta"\); closeProfile\(\);/);
});

test("botao do avatar sem vao interno a direita", () => {
  // Botao com a largura da foto (34px) e foto centrada: nada de
  // padding sobrando a direita empurrando o avatar da borda.
  assert.match(gcss, /#topnav #top-user\{width:34px;min-width:34px;padding:0;[^}]*justify-content:center/);
  assert.match(gcss, /#topnav #top-user \.moov-account-avatar\{width:34px;height:34px\}/);
});
