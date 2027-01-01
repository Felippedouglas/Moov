import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const tv = readFileSync(new URL("../app/tv.js", import.meta.url), "utf8");
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const navigation = readFileSync(new URL("../app/shared/navigation.js", import.meta.url), "utf8");
const sanitizers = readFileSync(new URL("../app/shared/sanitizers.js", import.meta.url), "utf8");

test("topo global padrao: busca unica, sem duplicacao no TV", () => {
  assert.doesNotMatch(tv, /class="tv-top-search"/);
  assert.doesNotMatch(tv, /data-search-entry/);
  assert.doesNotMatch(tv, /data-login-entry/);
  assert.doesNotMatch(tv, /id="tv-top-q"/);
});

test("detalhes de série sem cartão de pôster e temporadas na página corrida", () => {
  assert.match(tv, /id="tv-detail-seasons"/);
  const detail = tv.slice(tv.indexOf("async function detailPage"), tv.indexOf("async function personPage"));
  assert.doesNotMatch(detail, /tv-detail-poster/);
  assert.doesNotMatch(detail, /class="tv-kicker"/);
});

test("perfil simples, sem abas de resumo/progresso/ajustes", () => {
  assert.doesNotMatch(tv, /\{ key: "progresso", label: "Progresso"/);
  assert.doesNotMatch(tv, /\{ key: "resumo", label: "Resumo"/);
  assert.doesNotMatch(tv, /\{ key: "ajustes", label: "Ajustes"/);
  assert.match(tv, /Diário de vistos/);
});

test("sobre aceita aba inicial por rota", () => {
  assert.match(tv, /about: \(\) => aboutPage\(push, route\.tab\)/);
  assert.match(tv, /data-about-tab="privacidade"/);
});

test("minha lista expõe opções para a aba Opções", () => {
  assert.match(tv, /id="tv-list-options"/);
});

test("convite continua com apenas 4 dígitos", () => {
  assert.match(tv, /digits: 4/);
  assert.match(tv, /pattern="\[0-9\]\{4\}"/);
  assert.match(tv, /maxlength="4"/);
});

test("canais e eventos sem embed ou player", () => {
  const live = tv.slice(tv.indexOf("const RDC_API"), tv.indexOf("async function agendaPage"));
  assert.doesNotMatch(live, /<iframe/i);
  assert.doesNotMatch(live, /data-rdc-play|rdc-player|embed_url|player_url/);
});

test("notas da versão atual existem", () => {
  assert.ok(existsSync(new URL(`../docs/NOTAS-${pkg.version}.md`, import.meta.url)));
});

test("layout discreto: busca e ferramentas da home só com ícone", () => {
  assert.match(tv, /tv-home-customize tv-icon-btn" data-surprise/);
  assert.match(tv, /tv-home-customize tv-icon-btn" id="tv-home-customize"/);
});

test("filmes e séries: ordenação dentro de Filtros", () => {
  const browse = tv.slice(tv.indexOf("async function browsePage"), tv.indexOf("/* ---------- categorias"));
  assert.ok(browse.indexOf('id="tv-browse-filters"') < browse.indexOf('id="f-sort"'));
  assert.match(browse, /class="tv-browse-tools"/);
});

test("mensagens: compositor compacto e contador só perto do limite", () => {
  assert.match(tv, /id="tv-msg-text" maxlength="600" rows="1"/);
  assert.match(tv, /ch\.hidden = el\.value\.length < 480/);
  assert.doesNotMatch(tv, /Prévia neste aparelho\.<\/p>/);
});

test("detalhes sem nota duplicada nem descrição nos cartões de informação", () => {
  assert.doesNotMatch(tv, /class="tv-score"/);
  assert.doesNotMatch(tv, /<small>\$\{sub\}<\/small>/);
});

test("barras e sticky usam alturas e safe-area consistentes", () => {
  assert.match(tv, /--tv-bar-h:60px;--tv-sticky-top:var\(--tv-bar-h\)/);
  assert.match(tv, /--tv-bar-h:104px;--tv-sticky-top:calc\(104px \+ env\(safe-area-inset-top,0px\)\)/);
  assert.match(tv, /\.tv-screen-tabs\{top:var\(--tv-sticky-top\)/);
  assert.match(tv, /\.tv-brand\{display:none\}/);
});

test("navegação intermediária não depende de rolagem oculta", () => {
  assert.match(tv, /@media\(min-width:821px\) and \(max-width:1100px\)/);
  assert.match(tv, /\.tv-top nav\{display:flex;align-items:center;gap:2px;min-width:0;overflow:visible\}/);
});

test("hero e detalhes mais baixos, metadados sem corte", () => {
  assert.match(tv, /\.tv-hero\{min-height:min\(58svh,560px\)\}/);
  assert.match(tv, /\.tv-detail-hero\{min-height:min\(62svh,640px\)\}/);
  assert.match(tv, /\.tv-kicker\{display:inline-flex;flex-wrap:wrap/);
});

test("eventos e filtros quebram sem sobreposição no mobile", () => {
  assert.match(tv, /@media\(max-width:380px\)\{[^}]*\.tv-event-grid\{grid-template-columns:1fr\}/s);
  assert.match(tv, /#moov-tv-screen \.tv-filters,#moov-tv-screen \.tv-list-tools,#moov-tv-screen \.tv-live-tools\{flex-wrap:wrap;overflow:visible\}/);
});

test("mensagens separadas no mobile e em duas colunas no desktop", () => {
  assert.match(tv, /class="tv-msg-wrap" data-msg-view="\$\{msgUiState\.view\}"/);
  assert.match(tv, /data-msg-back/);
  assert.match(tv, /#moov-messages-page \.tv-msg-wrap\{[^}]*display:grid;grid-template-columns:minmax\(320px,380px\) minmax\(0,1fr\)/);
  assert.match(tv, /#moov-messages-page \.tv-msg-wrap\[data-msg-view="thread"\]>\.tv-msg-side\{display:none!important\}/);
});


test("categorias sem Opcoes, cartao com backdrop e gradiente de reserva", () => {
  const page = tv.slice(tv.indexOf("async function categoriesPage"), tv.indexOf("/* ---------- pesquisa"));
  assert.doesNotMatch(page, /Só favoritas|tv-genre-sort|tv-genre-fav-only|>Opções</);
  assert.match(page, /class="tv-genre-art" alt="" loading="lazy"/);
  assert.match(page, /loadGenreArt\(grid, genres, type\)/);
  assert.match(page, /discover\/\$\{type\}\?sort_by=popularity\.desc&vote_count\.gte=100/);
  assert.match(page, /with_genres=\$\{g\.id\}&sort_by=popularity\.desc/);
  assert.match(page, /img\.addEventListener\("error"/);
  assert.match(tv, /\.tv-genre\{[^}]*background:linear-gradient\(135deg,hsl\(var\(--genre-hue/);
  assert.match(tv, /\.tv-genre::after\{[^}]*linear-gradient\(0deg,rgba\(0,0,0,\.9\)/);
  assert.match(page, /data-fav-genre/);
});

test("menus de ação têm teclado completo e só um aberto", () => {
  assert.doesNotMatch(tv, /tv-more-(wrap|menu|btn)|data-more-/);
  assert.match(tv, /const TV_MENU_DETAILS = ":is\(\.tv-mini-more,\.tv-msg-more\)"/);
  assert.match(tv, /function closeTvMenus\(except = null, focusTrigger = false\)/);
  assert.match(tv, /e\.key === "Escape"[\s\S]*closeTvMenus\(null, true\)/);
  assert.match(tv, /\["ArrowDown", "ArrowUp", "Home", "End"\]/);
  assert.match(tv, /if \(e\.key === "Tab"\) \{ closeTvMenus\(\); return; \}/);
  assert.doesNotMatch(tv, /aria-haspopup="true"/);
});

test("alvos, fontes mínimas e contraste seguem a auditoria", () => {
  assert.match(tv, /--tv-touch:44px/);
  assert.match(tv, /\.tv-dot\{position:relative;width:var\(--tv-touch\)/);
  assert.match(tv, /\.tv-channel-name\{font-size:13px/);
  assert.match(tv, /\.tv-channel-now\{font-size:12\.5px/);
  assert.match(tv, /\.tv-event-competition[^}]*font-size:12px/);
  assert.match(tv, /--tv-red-text:#ff4d57/);
  assert.match(tv, /--tv-muted:#a8a8a8/);
  assert.match(tv, /outline:2px solid #fff/);
});

test("textos gerados só para esconder foram removidos", () => {
  assert.doesNotMatch(tv, /\.tv-page-head p\{display:none\}/);
  assert.doesNotMatch(tv, /\.tv-hero \.tv-meta\{display:none\}/);
  assert.doesNotMatch(tv, /\.tv-disclose>summary small\{display:none\}/);
  assert.doesNotMatch(tv, /\.tv-live-section-head span\{display:none\}/);
  assert.doesNotMatch(tv, /<small>\$\{esc\(hint\)\}<\/small>/);
});

test("detalhes não duplicam outras informações em modal", () => {
  assert.doesNotMatch(tv, /data-info-tab/);
  assert.doesNotMatch(tv, /tv-info-card/);
  assert.match(tv, /providersHtml/);
  assert.match(tv, /data-detail-extra="providers"/);
  // Hero dos detalhes só com Trailer e Minha lista: sem painel
  // de ações secundárias nem os controles que moravam nele.
  assert.doesNotMatch(tv, /disclose\("Mais ações"/);
  assert.doesNotMatch(tv, /data-watched=|data-rate-star|data-remind=|data-hide-title=|tv-rate-stars/);
  assert.match(tv, /data-trailer=/);
  assert.match(tv, /Na Minha lista/);
});

test("no máximo duas ações primárias por contexto", () => {
  assert.doesNotMatch(tv, /data-quick-watched/);
  assert.match(tv, /data-quick-list/);
  assert.match(tv, /tv-react-menu/);
  assert.match(tv, /aria-label="Reagir à mensagem:[^"]*" title="Reagir">\$\{tvIcon\("smile",17\)\}<\/summary>/);
});

test("ícones usam somente 16, 18 e 20px", () => {
  const sizes = [...tv.matchAll(/tvIcon\([^,()]+(?:\([^)]*\))?,\s*(\d+)\)/g)].map(m => Number(m[1]));
  assert.ok(sizes.length > 50);
  // O tamanho pedido varia (11-40), mas o renderizado e sempre
  // normalizado para 16, 18 ou 20 pela regra do tvIcon abaixo.
  const rendered = sizes.map(n => n <= 17 ? 16 : n <= 19 ? 18 : 20);
  assert.deepEqual([...new Set(rendered)].sort((a, b) => a - b), [16, 18, 20]);
  assert.match(tv, /requested <= 17 \? 16 : requested <= 19 \? 18 : 20/);
});

test("home progressiva e categorias sem N+1", () => {
  assert.match(tv, /Promise\.allSettled\(\[\s*tmdb\("\/trending\/all\/day"\), tmdb\("\/trending\/all\/week"\), tmdb\("\/movie\/popular"\)/);
  assert.match(tv, /data-home-deferred/);
  assert.match(tv, /Fileiras carregam já na abertura/);
  assert.match(tv, /deferredActive < 3/);
  assert.doesNotMatch(tv, /genres\.map\(async g/);
  assert.doesNotMatch(tv, /<option value="count">/);
  assert.match(tv, /--genre-hue/);
});

test("cartões usam retrato de estado e imagens responsivas", () => {
  assert.match(tv, /function cardState\(\)/);
  assert.match(tv, /list: new Set\(myList\(\)\.map\(keyOf\)\)/);
  assert.match(tv, /invalidateCardState\(\)/);
  assert.match(tv, /imgAttrs\(m\.poster_path, \["w185", "w342", "w500"\]/);
  assert.match(tv, /srcset=/);
  assert.match(tv, /dataSaver\(\)/);
});

test("barras com altura única, sem safe-area duplicada", () => {
  const styles = readFileSync(new URL("../app/styles.css", import.meta.url), "utf8");
  assert.match(styles, /--moov-global-bar-h:calc\(64px \+ env\(safe-area-inset-top,0px\)\)/);
  assert.match(tv, /--tv-sticky-top:var\(--tv-bar-h\)/);
  assert.match(tv, /@media\(max-width:820px\)\{\n #moov-tv-screen\{--tv-bar-h:104px;--tv-sticky-top:var\(--tv-bar-h\)\}/);
});

test("teclado virtual, campos mobile e alternador de 44px", () => {
  const html = readFileSync(new URL("../app/index.html", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../app/styles.css", import.meta.url), "utf8");
  assert.match(html, /interactive-widget=resizes-content/);
  assert.match(tv, /window\.visualViewport/);
  assert.match(tv, /--kb-h/);
  assert.match(tv, /#moov-tv-screen input,#moov-tv-screen select,#moov-tv-screen textarea\{font-size:max\(16px,1em\)\}/);
  assert.match(styles, /\.moov-switch button\{min-height:44px\}/);
});

test("largura máxima ultrawide, foco pós-navegação e canais estreitos", () => {
  assert.match(tv, /--tv-content:1680px/);
  assert.match(tv, /calc\(\(100vw - var\(--tv-content\)\)\/2\)/);
  assert.match(tv, /changedScreen/);
  assert.match(tv, /target\.focus\(\{ preventScroll: true \}\)/);
  assert.match(tv, /@media\(max-width:400px\)\{\n #moov-tv-screen \.tv-channel-grid\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}/);
  assert.match(tv, /#moov-tv-screen \.tv-top nav \.tv-tab\{flex:1 1 0;min-width:0/);
});

test("atalho para o conteúdo só aparece com foco de teclado e não bloqueia a navegação", () => {
  assert.match(tv, /\.tv-skip\{[^}]*opacity:0;visibility:hidden;pointer-events:none/);
  assert.match(tv, /\.tv-skip:focus-visible\{opacity:1;visibility:visible;pointer-events:auto/);
  assert.doesNotMatch(tv, /\.tv-skip:focus\{/);
  assert.match(tv, /top:calc\(var\(--moov-global-bar-h,64px\) \+ 8px\)/);
  assert.match(tv, /document\.addEventListener\("pointerdown", \(\) => \{\s*if \(document\.activeElement === skipLink\) skipLink\.blur\(\);/);
});

test("destaque da home já nasce preenchido e tem alternativa sem caixa vazia", () => {
  assert.match(tv, /const heroPool = \[\.\.\.\(trending\.results \|\| \[\]\), \.\.\.\(popularMovies\.results \|\| \[\]\), \.\.\.\(trendingWeek\.results \|\| \[\]\)\]/);
  assert.match(tv, /heroPool\.filter\(m => m\.backdrop_path && !m\.overview\)/);
  assert.match(tv, /heroPool\.filter\(m => !m\.backdrop_path && m\.poster_path\)/);
  assert.match(tv, /id="tv-hero">\$\{heroes\.length \? heroHtml\(heroes\[0\]\)/);
  assert.match(tv, /Não foi possível carregar os destaques[\s\S]*?data-retry>Tentar novamente/);
  assert.doesNotMatch(tv, /<section class="tv-hero" id="tv-hero"><\/section>/);
});

test("agenda: aviso de lançamento é escolha por título, com preferência geral", () => {
  assert.match(tv, /data-notify-toggle="\$\{esc\(openKey\(r\.type, r\.id\)\)\}"/);
  assert.match(tv, /aria-pressed="\$\{!!r\.notify\}"/);
  assert.match(tv, /Avisar no lançamento/);
  assert.match(tv, /data-notify-master aria-pressed="\$\{notifyEnabled\(\)\}"/);
  assert.match(tv, /moov-tv-notify-enabled/);
  assert.match(tv, /function setReminderNotify\(id, type, on\)/);
});

test("agenda: permissão só é pedida ao ativar e estado negado/sem suporte é claro", () => {
  assert.match(tv, /async function requestNotifyPermission\(\)/);
  assert.equal((tv.match(/requestNotifyPermission\(\)/g) || []).length, 3); // definição + ativar geral + ativar por título
  assert.match(tv, /Notificações bloqueadas nas permissões do aparelho; o aviso aparece dentro do Moov/);
  assert.match(tv, /Este aparelho não oferece notificações do sistema; o aviso aparece dentro do Moov/);
  assert.match(tv, /Avisos aparecem com o Moov aberto ou ao abrir depois da estreia/);
});

test("agenda: aviso dispara uma vez por lançamento, ao abrir e periodicamente", () => {
  assert.match(tv, /function checkReleaseNotifications\(\)/);
  assert.match(tv, /if \(!r\.notify \|\|/);
  assert.match(tv, /const key = r\.type \+ ":" \+ r\.id \+ ":" \+ r\.date;/);
  assert.match(tv, /if \(done\.has\(key\)\) continue;/);
  assert.match(tv, /moov-tv-notified/);
  assert.match(tv, /new Notification\("Estreia: " \+ r\.title/);
  assert.match(tv, /toast\("Estreia: " \+ r\.title\)/);
  assert.match(tv, /checkReleaseNotifications\(\);\s*setInterval\(checkReleaseNotifications, 15 \* 60 \* 1000\);/);
  assert.match(tv, /visibilitychange/);
});

test("detalhes em pagina corrida, sem abas nem Organizar/Detalhes", () => {
  const detail = tv.slice(tv.indexOf("async function detailPage"), tv.indexOf("async function personPage"));
  // Sem os 4 botoes de aba e sem o conteudo removido.
  assert.doesNotMatch(tv, /label: "Visão geral", nodes: buckets/);
  assert.doesNotMatch(tv, /label: "Organizar"/);
  assert.doesNotMatch(tv, /label: "Detalhes", nodes:/);
  assert.doesNotMatch(tv, /screenTabState\.detail/);
  assert.doesNotMatch(detail, /tv-organize-item|tv-detail-more|tv-ficha|Minha anotação|Minhas etiquetas|Minhas coleções|Mais informações|Avaliações/);
  assert.doesNotMatch(tv, /tv-personal-note|tv-tag-form|tv-custom-form|data-review-toggle|data-keyword|data-company|data-network/);
  // Ordem da pagina: elenco, sugestoes, temporadas, onde assistir.
  const cast = detail.indexOf('id="tv-detail-cast"');
  const related = detail.indexOf('id="tv-detail-related"');
  const seasons = detail.indexOf("${seasonsHtml}");
  const providers = detail.indexOf("${providersHtml}");
  assert.ok(cast > 0 && related > cast && seasons > related && providers > seasons);
  assert.match(detail, /Você também pode gostar/);
  assert.match(detail, /Onde assistir/);
  // Secoes acompanham o hero: menos vao ate o elenco, PC e mobile.
  assert.match(tv, /\.tv-detail-page \.tv-detail-hero\{[^}]*- 260px\),920px\)/);
  assert.match(tv, /\.tv-detail-page \.tv-detail-head\{[^}]*padding:96px var\(--g\) 18px/);
  assert.match(tv, /#tv-detail-cast\{padding-top:16px\}/);
  // Elenco compacto: sem altura reservada entre nome e personagem.
  assert.match(tv, /#tv-detail-cast \.tv-person strong\{margin-top:10px;min-height:0/);
  assert.match(tv, /#tv-detail-cast \.tv-person small\{margin-top:2px/);
  // Setas centradas verticalmente nas fotos do elenco, PC e mobile.
  assert.match(tv, /#tv-detail-cast \.tv-arrow\{top:74px\}/);
  assert.match(tv, /@media\(max-width:640px\)\{#moov-tv-screen \.tv-detail-page #tv-detail-cast \.tv-arrow\{top:58px\}\}/);
  // Cartoes das secoes abaixo do elenco compactos: titulo colado no
  // poster, ano colado no titulo, sem altura reservada.
  assert.match(tv, /\.tv-detail-page \.tv-card-title\{margin:10px 2px 0;min-height:0/);
  assert.match(tv, /\.tv-detail-page \.tv-card-sub\{margin:3px 2px 0/);
  // Sem selo de tipo nas sugestoes dos detalhes; nota em pilula limpa.
  assert.doesNotMatch(detail, /typeBadge: true/);
  assert.match(tv, /\.tv-detail-page \.tv-badge\{[^}]*border-radius:999px/);
  // Fade da borda das fileiras na cor da pagina, nao preto.
  assert.match(tv, /\.tv-detail-page \.tv-row-wrap::after\{background:linear-gradient\(-90deg,var\(--detail-tint\),transparent\)\}/);
  // Setas centradas no poster, PC e mobile.
  assert.match(tv, /\.tv-detail-page \.tv-arrow\{top:177px\}/);
  assert.match(tv, /@media\(max-width:480px\)\{#moov-tv-screen \.tv-detail-page \.tv-arrow\{top:133px\}\}/);
  // Colecao numa secao so: cabecalho com progresso, barra e acao em
  // pilula, fileira sem subtitulo repetido.
  assert.match(detail, /tv-section tv-collection/);
  assert.match(detail, /tv-collection-head/);
  assert.match(detail, /tv-btn tv-collection-add/);
  assert.match(detail, /rowSection\("Filmes da coleção", "", parts, \{ noHead: true \}\)/);
  assert.doesNotMatch(detail, /filme\(s\) vistos/);
});

test("alinhamento: um so eixo horizontal em todas as paginas do TV", () => {
  assert.match(tv, /sistema unico de alinhamento/);
  assert.match(tv, /\.tv-section,#moov-tv-screen \.tv-page-head,#moov-tv-screen \.tv-grid/);
  assert.match(tv, /padding-left:var\(--g\);padding-right:var\(--g\)/);
  assert.match(tv, /\.tv-disclose\{margin-left:var\(--g\);margin-right:var\(--g\)\}/);
  assert.match(tv, /\.tv-detail-extra-body\{padding:2px 0 8px\}/);
});

test("sem sistema de comparacao: sem botao, barra, pagina nem rota", () => {
  assert.doesNotMatch(tv, /\.tv-compare|data-compare|comparePage|Comparar agora|Na comparação/);
  assert.doesNotMatch(navigation, /"compare"|comparar/);
  assert.doesNotMatch(sanitizers, /compare/);
  // Escolha antiga guardada no aparelho e limpa ao abrir.
  assert.match(tv, /localStorage\.removeItem\("moov-tv-compare"\)/);
});

test("fileiras sem barra de rolagem visivel nem indicador vermelho", () => {
  assert.doesNotMatch(tv, /tv-row-progress/);
  assert.match(tv, /\.tv-row,#moov-tv-screen \.tv-person-gallery/);
  assert.match(tv, /scrollbar-width:none;-ms-overflow-style:none/);
  assert.match(tv, /\.tv-row::-webkit-scrollbar/);
  assert.match(tv, /\.tv-person-gallery::-webkit-scrollbar/);
  assert.match(tv, /display:none;width:0;height:0/);
  // Rolagem continua: fileira segue com overflow-x e setas.
  assert.match(tv, /\.tv-row\{[^}]*overflow-x:auto/);
  assert.match(tv, /data-scroll=/);
});

test("topo padrao nos dois apps: busca/home por contexto e menu por app", () => {
  const index = readFileSync(new URL("../app/index.html", import.meta.url), "utf8");
  const app = readFileSync(new URL("../app/app.js", import.meta.url), "utf8");
  const css = readFileSync(new URL("../app/styles.css", import.meta.url), "utf8");
  // Uma barra so: nao esconde centro/conta no TV, contexto muda
  assert.doesNotMatch(index, /topbar-center"\)[^;]*visibility/);
  const shell = readFileSync(new URL("../app/shared/shell.js", import.meta.url), "utf8");
  assert.match(shell, /document\.body\.dataset\.moovApp = chrome/);
  assert.match(shell, /O que você quer assistir\?/);
  assert.match(shell, /Buscar filmes, séries e elenco/);
  assert.match(index, /id="mobile-home"/);
  assert.match(index, /id="mobile-search"/);
  // Busca e home do topo levam ao app atual
  assert.match(app, /window\.MoovTv\?\.search\?\.\(input\.value\)/);
  assert.match(app, /window\.MoovTv\?\.home\?\.\(\)/);
  assert.match(tv, /window\.MoovTv = Object\.freeze/);
  // Menu da conta: itens do app atual, configuracoes proprias
  assert.match(app, /const inTv = document\.body\.dataset\.moovApp === "tv"/);
  assert.doesNotMatch(app, /Configurações do TV|Configurações do Music/);
  const menu = app.slice(app.indexOf("function openUserMenu"), app.indexOf("function promptPlaylistName"));
  assert.ok(menu.indexOf('"Entrar"') < menu.indexOf('"Ouvir junto"'));
  assert.match(menu, /\["headphones", "Ouvir junto"/);
  assert.match(menu, /inTv \? \[/);
  // Mensagens e conta no canto direito nos dois
  assert.match(css, /#topnav \.moov-msg-btn\{margin-left:auto\}/);
});

test("social e login do Moov: botao Social nao troca de app", () => {
  const app = readFileSync(new URL("../app/app.js", import.meta.url), "utf8");
  assert.doesNotMatch(tv, /querySelector\('\[data-moov="tv"\]'\)\?\.click\(\);\s*boot\(\);\s*navigate\("messages"\)/);
  assert.match(tv, /if \(!canAccessPrivate\(\)\) \{ openGlobalAuth\("messages"\); return; \}/);
  assert.match(tv, /moov-messages-page/);
  assert.doesNotMatch(tv, /moov-messages-global/);
  assert.match(tv, /target === "messages"\) \{ openMessages\(\); return; \}/);
  assert.doesNotMatch(app, /Configurações do TV|Configurações do Music|Conta única do Music|Sua atividade no Moov TV/);
  assert.match(app, /"Configurações"/);
  // Social e Perfil abrem no modal grande, com esses nomes
  // (nada de "Mensagens" na tela) e titulo de aba com "-".
  assert.match(tv, /window\.MoovBigModal\.mount\(page, \{\s*label: "Social"/);
  assert.match(tv, /document\.title = "Social - Moov"/);
  assert.match(tv, /window\.MoovBigModal\.mount\(page, \{\s*label: "Perfil"/);
  assert.doesNotMatch(tv, /label: "Mensagens"|aria-label", "Mensagens"/);
  // Painel tambem no modal grande, abas Conta/Membros/Codigos.
  const gui = readFileSync(new URL("../app/shared/global-ui.js", import.meta.url), "utf8");
  assert.match(gui, /window\.MoovBigModal\.mount\(page, \{\s*label: "Painel do administrador"/);
  for (const label of ["Conta", "Membros", "Códigos de cadastro"])
    assert.match(gui, new RegExp(`label: "${label}"`));
  // TV bloqueada "Em breve": pedido de TV cai no Music.
  const shell = readFileSync(new URL("../app/shared/shell.js", import.meta.url), "utf8");
  assert.match(shell, /const TV_ENABLED = false;/);
  assert.match(shell, /moov-soon">Em breve</);
  assert.match(shell, /if \(v === "tv" && !TV_ENABLED && !opts\.aboutOnly\) \{\s*v = "music";/);
  // Baixar app a esquerda do Social: no HTML ele vem antes da
  // conta e o Social e inserido logo antes da conta.
  const idx = readFileSync(new URL("../app/index.html", import.meta.url), "utf8");
  assert.ok(idx.indexOf('id="top-download"') < idx.indexOf('id="top-user"'));
  assert.match(shell, /btn\.title = "Social";/);
  assert.match(shell, /anchor\.parentElement\?\.insertBefore\(btn, anchor\)/);
  // Botoes padronizados: tokens --moov-btn-* numa folha so.
  assert.match(idx, /shared\/buttons\.css/);
  const btnCss = readFileSync(new URL("../app/shared/buttons.css", import.meta.url), "utf8");
  assert.match(btnCss, /--moov-btn-primary-bg:/);
  assert.match(btnCss, /--moov-btn-white-bg:/);
});

test("busca unica no PC e centralizada no telefone", () => {
  assert.match(tv, /@media\(min-width:821px\)\{#moov-tv-screen \.tv-search-field-wrap\{display:none\}\}/);
  assert.match(tv, /tv-search-page-box\{width:min\(560px,100%\);margin:0 auto\}/);
  assert.match(tv, /topSearch\.oninput/);
});

test("nav superior e inferior padrao nos dois apps", () => {
  const idx = readFileSync(new URL("../app/index.html", import.meta.url), "utf8");
  const css = readFileSync(new URL("../app/styles.css", import.meta.url), "utf8");
  const app = readFileSync(new URL("../app/app.js", import.meta.url), "utf8");
  const shell = readFileSync(new URL("../app/shared/shell.js", import.meta.url), "utf8");
  assert.match(shell, /\["tv-list", "Minha lista"\]/);
  assert.match(shell, /\["library", "Biblioteca"\]/);
  assert.match(app, /b\.dataset\.view === "tv-list"\) window\.MoovTv\?\.go\?\.\("list"\)/);
  assert.match(css, /#bottom-nav \{\n  position: fixed; left: 0; right: 0; bottom: 0; z-index: 70;/);
  assert.match(tv, /#bottom-nav \.bottom-item/);
  // Filmes/Séries/Canais/Eventos na barra inferior fixa do TV
  // (PC e telefone), sem faixa no topo e sem duplicar itens.
  assert.match(tv, /<nav class="tv-bottom-nav" aria-label="Moov TV">\$\{\[\["movies", "Filmes", "film"\], \["series", "Séries", "tv"\], \["channels", "Canais", "play"\], \["events", "Eventos", "trophy"\]\]/);
  assert.doesNotMatch(tv, /<header class="tv-top">/);
  assert.match(tv, /#moov-tv-screen \.tv-bottom-nav\{position:fixed;left:0;right:0;bottom:0/);
  assert.match(tv, /@media\(max-width:1023px\)\{\n #moov-tv-screen \.tv-bottom-nav\{bottom:calc\(var\(--bottomnav-h,64px\)/);
  assert.match(tv, /#moov-tv-screen \.tv-scroll\{padding-bottom:calc\(var\(--tv-bottom-h\)/);
  const gcss = readFileSync(new URL("../app/shared/global.css", import.meta.url), "utf8");
  assert.match(gcss, /#moov-miniplayer\{[^}]*bottom:calc\(var\(--bottomnav-h,64px\) \+ var\(--safe-bottom,0px\) \+ 80px\)/);
  assert.match(gcss, /@media\(min-width:1024px\)\{#moov-miniplayer\{bottom:80px\}\}/);
  assert.match(tv, /home: \(\) => homePage\(push\)/);
  assert.match(tv, /list: \(\) => listPage\(push\)/);
  assert.match(shell, /\["home", "Início"\], \["search", "Pesquisar"\], \["tv-list", "Minha lista"\]/);
});

test("ui global unica: toast e painel de mensagens compartilhados", () => {
  const app = readFileSync(new URL("../app/app.js", import.meta.url), "utf8");
  const idx = readFileSync(new URL("../app/index.html", import.meta.url), "utf8");
  const gui = readFileSync(new URL("../app/shared/global-ui.js", import.meta.url), "utf8");
  const gcss = readFileSync(new URL("../app/shared/global.css", import.meta.url), "utf8");
  assert.match(gui, /window\.MoovUI/);
  assert.match(app, /window\.MoovUI\?\.toast/);
  assert.match(tv, /window\.MoovUI\?\.toast/);
  assert.match(idx, /shared\/global\.css/);
  assert.match(idx, /shared\/global-ui\.js/);
  assert.match(gcss, /#moov-messages-page/);
  assert.doesNotMatch(gcss, /moov-messages-global/);
  assert.doesNotMatch(tv, /#moov-messages-page\{--g/);
});

test("sem duplicacao: um toast, um painel/modal, css global", () => {
  const app = readFileSync(new URL("../app/app.js", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../app/styles.css", import.meta.url), "utf8");
  const gui = readFileSync(new URL("../app/shared/global-ui.js", import.meta.url), "utf8");
  const gcss = readFileSync(new URL("../app/shared/global.css", import.meta.url), "utf8");
  assert.doesNotMatch(gui, /function openPanel|function closePanel/);
  assert.match(gui, /function openAdminPanel/);
  assert.match(gui, /function closeAdminPanel/);
  assert.doesNotMatch(tv, /MoovUI\.openPanel/);
  assert.doesNotMatch(tv, /className = "tv-toast"/);
  assert.doesNotMatch(app, /function toast\(message\) \{[^}]*is-show/);
  assert.match(gcss, /#modal-backdrop/);
  assert.doesNotMatch(styles, /^#modal-backdrop \{/m);
});

test("logo e alternador proporcionais, css global unico", () => {
  const gcss = readFileSync(new URL("../app/shared/global.css", import.meta.url), "utf8");
  assert.match(gcss, /\.logo-mobile \.logo-img[^}]*aspect-ratio:4\/1/);
  assert.match(gcss, /\.logo-mobile \.logo-img[^}]*object-fit:contain/);
  assert.match(gcss, /\.moov-switch\{flex:none;width:188px;height:46px/);
  assert.match(gcss, /@media\(max-width:640px\)\{[\s\S]*?\.moov-switch\{width:120px;height:44px/);
  assert.match(gcss, /@media\(max-width:380px\)\{[\s\S]*?\.moov-switch\{width:112px\}/);
  assert.match(gcss, /#topbar \.moov-switch-mobile\{position:absolute;left:50%;top:50%;transform:translate\(-50%,-50%\)\}/);
  assert.match(gcss, /#topbar \.logo-mobile\{margin-right:auto\}/);
  assert.doesNotMatch(gcss, /logo-img\{height:66px;width:66px\}/);
});

test("mobile sem duplicar inicio/pesquisar no topo", () => {
  const gcss = readFileSync(new URL("../app/shared/global.css", import.meta.url), "utf8");
  assert.match(gcss, /@media\(max-width:1023px\)\{\s*#mobile-home,#mobile-search\{display:none!important\}/);
});

test("detalhes tingidos pela cor do backdrop, sem faixa preta nem vermelho fixo", () => {
  const detail = tv.slice(tv.indexOf("function tintDetailPage"), tv.indexOf("async function personPage"));
  assert.match(detail, /crossOrigin = "anonymous"/);
  assert.match(detail, /getImageData\(0, 0, 48, 27\)/);
  assert.match(detail, /setProperty\("--detail-tint", tint\)/);
  assert.match(detail, /tintDetailPage\(heroArt\)/);
  assert.match(tv, /\.tv-detail-page\{--detail-tint:#141414;background:var\(--detail-tint\)/);
  assert.match(tv, /\.tv-detail-page \.tv-detail-hero\{[^}]*min-height:min\(calc\(100svh/);
  assert.match(tv, /linear-gradient\(0deg,var\(--detail-tint\) 0%/);
  assert.doesNotMatch(tv.slice(tv.indexOf("3.280.0: detalhes")), /rgba\(120,0,6|rgba\(90,0,5/);
});

test("detalhes: logo/título grande, botões brancos, meta, sinopse e gêneros no hero", () => {
  const detail = tv.slice(tv.indexOf("async function detailPage"), tv.indexOf("async function personPage"));
  assert.match(detail, /d\.images\?\.logos/);
  assert.match(detail, /class="tv-detail-logo"/);
  assert.match(detail, /class="tv-detail-meta"/);
  assert.match(detail, /class="tv-detail-overview"/);
  assert.match(detail, /class="tv-detail-genres"/);
  assert.match(detail, /data-back aria-label="Voltar" title="Voltar"/);
  assert.doesNotMatch(detail, /> Voltar<\/button>/);
  assert.match(tv, /\.tv-detail-page \.tv-detail-info \.tv-actions \.tv-btn,[^}]*background:var\(--moov-btn-white-bg\);color:#111/);
  assert.match(tv, /\.tv-detail-page \.tv-detail-info h1\{font-size:clamp\(42px,6\.2vw,84px\)/);
  // Elenco segue na visao geral, logo apos o hero tingido.
  assert.match(detail, /id="tv-detail-cast"/);
  assert.match(tv, /main\.classList\.add\("tv-detail-page"\)/);
});

test("detalhes: sinopse menor e mais encorpada, largura de leitura", () => {
  // PC: 14px peso 600 (Arial do app nao tem meio-peso), largura contida.
  assert.match(tv, /\.tv-detail-page \.tv-detail-overview\{margin:14px 0 0;max-width:640px;color:rgba\(255,255,255,\.96\);font-size:13px;line-height:1\.55;font-weight:600/);
  // Tagline acompanha discretamente, sem passar da sinopse.
  assert.match(tv, /\.tv-detail-page \.tv-tagline\{margin:8px 0 0;max-width:640px;[^}]*font-size:12\.5px[^}]*font-style:italic\}/);
  // Mobile: um pouco menor ainda, mesmo peso herdado.
  assert.match(tv, /@media\(max-width:820px\)\{[\s\S]*?\.tv-detail-page \.tv-detail-overview\{font-size:12\.5px;line-height:1\.55\}/);
});

test("detalhes: estrela da nota preenchida, selo quadrado e bloco do hero mais alto", () => {
  // Estrela ao lado da nota preenchida, nao so contorno.
  assert.match(tv, /\.tv-detail-page \.tv-detail-rate \.tv-icon\{fill:currentColor\}/);
  // Selo de classificacao quadrado perfeito, numero centrado e legivel.
  const cert = tv.match(/\.tv-detail-page \.tv-detail-cert\{([^}]*)\}/)?.[1] || "";
  const w = cert.match(/width:(\d+)px/)?.[1];
  const h = cert.match(/height:(\d+)px/)?.[1];
  assert.ok(w && w === h, "largura e altura do selo iguais");
  assert.match(cert, /display:inline-flex;align-items:center;justify-content:center/);
  assert.match(cert, /padding:0/);
  assert.match(cert, /line-height:1/);
  assert.match(cert, /letter-spacing:0/);
  // Bloco do hero subiu e as secoes acompanham: respiro inferior
  // menor e hero mais curto, PC e mobile, sem vao ate o elenco.
  assert.match(tv, /\.tv-detail-page \.tv-detail-head\{[^}]*padding:96px var\(--g\) 18px/);
  assert.match(tv, /@media\(max-width:820px\)\{[\s\S]*?\.tv-detail-page \.tv-detail-head\{padding:76px 16px 16px\}/);
  assert.doesNotMatch(tv, /tv-detail-compact/);
});

test("temporadas e onde assistir no eixo da pagina, sem cartao gigante", () => {
  assert.match(tv, /tv-seasons-head/);
  assert.match(tv, /<h2>Episódios<\/h2>/);
  assert.match(tv, /data-season-select aria-label="Temporada"/);
  assert.match(tv, /tv-next-ep-label/);
  assert.doesNotMatch(tv, /linear-gradient\(90deg,rgba\(230,9,20,\.16\),#151515\)[^}]*tv-next-ep|tv-next-ep\{[^}]*linear-gradient/);
  assert.match(tv, /\.tv-detail-page \.tv-season\{margin:14px 0 0;background:rgba\(255,255,255,\.05\)/);
  assert.match(tv, /Continuar · T\$\{next\.season\} E\$\{next\.episode\}/);
  assert.match(tv, /\.tv-detail-page \.tv-provider\{[^}]*border-radius:999px/);
});

test("nav global ideia 1: links por app, busca com atalho, alternador a direita", () => {
  const shell = readFileSync(new URL("../app/shared/shell.js", import.meta.url), "utf8");
  const idx = readFileSync(new URL("../app/index.html", import.meta.url), "utf8");
  const gcss = readFileSync(new URL("../app/shared/global.css", import.meta.url), "utf8");
  const app = readFileSync(new URL("../app/app.js", import.meta.url), "utf8");
  // So o simbolo (sem texto ao lado), botao home circular ao
  // lado da busca, links e atalho; alternador depois da busca.
  assert.doesNotMatch(idx, /moov-wordmark/);
  assert.match(idx, /id="top-home" data-view="home"/);
  assert.ok(idx.indexOf('id="top-home"') < idx.indexOf('id="top-search"'),
    "botao home fica ao lado esquerdo da busca");
  assert.match(idx, /class="moov-top-links" aria-label="Seções"/);
  assert.match(idx, /class="top-search-kbd"/);
  assert.ok(idx.indexOf('id="top-search"') < idx.indexOf('class="moov-switch"'),
    "alternador TV/Music fica a direita da busca");
  // Links de cada app num codigo so da casca, ativo sublinhado.
  // Sem "Inicio" nem "Minha lista" como link do topo: inicio e
  // o botao circular; a lista segue no menu da conta/mobile.
  assert.match(shell, /tv: \[\["movies", "Filmes"\], \["series", "Séries"\]/);
  assert.match(shell, /\["channels", "Canais"\], \["events", "Eventos"\]\]/);
  // Music sem links de secao no topo: Explorar fica na bussola
  // da busca e a Biblioteca e a coluna esquerda. A nav vazia
  // some (hidden) para nao consumir espacamento.
  assert.match(shell, /music: \[\]/);
  const topLinks = shell.slice(shell.indexOf("const TOP_LINKS"), shell.indexOf("const topRoute"));
  assert.doesNotMatch(topLinks, /Início|Minha lista|Explorar|Biblioteca/);
  assert.match(shell, /nav\.hidden = TOP_LINKS\[app\]\.length === 0/);
  assert.match(gcss, /\.moov-top-links\[hidden\]\{display:none\}/);
  assert.doesNotMatch(shell, /moov-music-view/);
  assert.doesNotMatch(app, /moov-music-view/);
  assert.match(shell, /moov-tv-route/);
  assert.match(tv, /dispatchEvent\(new CustomEvent\("moov-tv-route"/);
  assert.match(app, /window\.MoovMusic = Object\.freeze/);
  // Ctrl/Cmd+K foca a busca; rolar da fundo translucido a nav.
  assert.match(shell, /ev\.ctrlKey \|\| ev\.metaKey/);
  assert.match(shell, /moov-nav-scrolled/);
  assert.match(gcss, /body\.moov-nav-scrolled #topnav,[\s\S]*?background:rgba\(10,10,10,\.92\)/);
  // Fundo solido por padrao; transparente so nos detalhes do TV
  // e nunca com Mensagens/Painel abertos (sem backdrop vazando).
  assert.match(gcss, /#topnav\{[\s\S]*?background:rgba\(10,10,10,\.92\)/);
  assert.match(gcss, /body\.moov-nav-immersive #topnav\{[\s\S]*?linear-gradient/);
  assert.match(gcss, /body:has\(#moov-messages-page\) #topnav/);
  assert.match(gcss, /body:has\(#moov-admin-panel\) #topnav/);
  assert.match(shell, /moov-nav-immersive[\s\S]*?ev\.detail\?\.route === "detail"/);
  assert.match(tv, /detail: \{ name, route: currentRoute\?\.name \}/);
  // Home do TV abaixo da nav, com respiro e setas fora do texto.
  assert.match(tv, /\.tv-hero\{margin-top:18px\}/);
  assert.match(tv, /\.tv-hero-body\{padding-left:84px\}/);
  assert.match(tv, /\.tv-hero-prev\{left:16px\}/);
  assert.match(gcss, /\.moov-top-link\.is-active::after\{[^}]*background:#e50914/);
  assert.match(gcss, /#topnav #top-search\{[^}]*background:var\(--moov-input-bg\);border:1px solid var\(--moov-input-border\)/);
  assert.match(gcss, /body\.moov-nav-immersive\[data-moov-app="tv"\] #moov-tv-screen\{top:0!important\}/);
  // Avatar sem setinha; alternador so com texto, mais largo e
  // com respiro interno. Grupo da direita junto (~12px entre
  // alternador, envelope e perfil) e home com o mesmo fundo da
  // busca em todos os estados, inclusive ativo.
  assert.doesNotMatch(gcss, /#top-user::after/);
  assert.match(gcss, /#topnav \.moov-msg-btn\{margin-left:-8px/);
  assert.match(gcss, /#topnav #top-user\{[^}]*margin-left:-8px/);
  assert.match(gcss, /#topnav #top-home\.is-active\{color:#fff;background:var\(--moov-btn-bg-subtle\);border-color:rgba\(255,255,255,\.22\)\}/);
  assert.match(gcss, /#topnav #top-home:hover\{color:#fff;background:var\(--moov-btn-bg\)/);
  assert.doesNotMatch(shell, /icon\(b\.dataset\.moov/);
  assert.match(gcss, /\.moov-switch\{flex:none;width:188px;height:46px/);
  assert.match(gcss, /#topnav \.moov-switch button\{[^}]*padding:0 18px/);
  // Respiro lateral unico da nav nos dois apps (24px), sem
  // regra por app: ao alternar Music/TV nada pula de posicao.
  // Home e busca mesma altura/tom, busca mais estreita e
  // conjunto centrado na janela.
  assert.match(gcss, /#topnav\{[\s\S]*?padding-left:max\(24px,env\(safe-area-inset-left,0px\)\);\s*padding-right:max\(24px,env\(safe-area-inset-right,0px\)\)/);
  assert.doesNotMatch(gcss, /body\[data-moov-app="tv"\] #topnav\{/);
  assert.doesNotMatch(gcss, /body\[data-moov-app="music"\] #topnav\{/);
  assert.match(gcss, /#topnav \.topbar-center\{position:absolute;left:50%;top:50%;[\s\S]*?translate\(-50%,-50%\)/);
  assert.match(gcss, /#topnav #top-search\{width:400px;flex:none;height:46px/);
  assert.match(gcss, /#topnav #top-home\{width:46px;height:46px;min-height:46px/);
  // Grupo da direita (alternador, envelope, avatar) encostado na
  // borda direita; em janela estreita o centro sai do absoluto
  // para nao sobrepor links nem o grupo da direita.
  assert.match(gcss, /#topnav \.moov-switch\{margin-left:auto;/);
  assert.match(gcss, /@media\(min-width:1024px\) and \(max-width:1279px\)\{[\s\S]*?#topnav \.topbar-center\{position:static;transform:none;flex:1 1 auto;min-width:0\}/);
  // Foto do usuario ja na abertura: a sessao salva e restaurada
  // de forma assincrona e o backend avisa quando ela chega; a
  // casca e o TV repintam o avatar nesse aviso, sem clique.
  const backend = readFileSync(new URL("../app/shared/backend.js", import.meta.url), "utf8");
  assert.match(backend, /dispatchEvent\(new CustomEvent\("moov-session-changed"/);
  assert.match(shell, /addEventListener\("moov-session-changed", paintAccountButtons\)/);
  assert.match(tv, /addEventListener\("moov-session-changed", \(\) => \{\s*updateAccountButtons\(\);/);
  // Avatar redondo desde a primeira pintura: a regra base mora na
  // folha global (sempre carregada), nao no CSS injetado pelo TV —
  // senao, abrindo no Music, a foto nasce quadrada.
  assert.match(gcss, /\.moov-account-avatar\{[^}]*border-radius:50%;overflow:hidden/);
  assert.match(gcss, /\.moov-account-photo\{object-fit:cover\}/);
  assert.doesNotMatch(tv, /\.moov-account-avatar\{display:grid/);
});

test("detalhes ideia 1: meta e generos numa linha, elenco circular, creditos", () => {
  const detail = tv.slice(tv.indexOf("async function detailPage"), tv.indexOf("async function personPage"));
  // Ordem do hero: logo, metadados+generos, sinopse, botoes.
  assert.ok(detail.indexOf('class="tv-detail-meta"') < detail.indexOf('class="tv-detail-overview"'));
  assert.ok(detail.indexOf('class="tv-detail-overview"') < detail.indexOf('class="tv-actions"'));
  assert.match(detail, /tv-detail-genres[\s\S]*?data-genre/);
  assert.doesNotMatch(detail, /Mais ações|data-share|4K|HDR|Dolby/);
  // Elenco circular com ver completo so quando ha mais nomes.
  assert.match(detail, /cast\.length > 12 \? `<button type="button" class="tv-cast-all" data-cast-all>Ver elenco completo/);
  assert.match(detail, /data-cast-row/);
  assert.match(tv, /#tv-detail-cast \.tv-person img,[^}]*width:112px;height:112px;border-radius:50%/);
  assert.match(tv, /#tv-detail-cast \.tv-section-head h2\{font-size:17px;padding-bottom:6px;border-bottom:2px solid var\(--red\)\}/);
  // Minha lista translucida; creditos dos dados ja pedidos.
  assert.match(tv, /\.tv-detail-page \.tv-detail-info \.tv-actions \.tv-btn-ghost\{background:var\(--moov-btn-on-media-bg\);border:1px solid rgba\(255,255,255,\.55\)/);
  assert.match(detail, /crewNames\(\["Director"\]\)/);
  assert.match(detail, /class="tv-detail-credits"/);
  // PC sem barra inferior duplicada; mobile mantem.
  assert.match(tv, /@media\(min-width:1024px\)\{\n #moov-tv-screen\{--tv-bottom-h:0px\}\n #moov-tv-screen \.tv-bottom-nav\{display:none\}/);
});
