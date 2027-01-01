/* Casca global do Moov: topo, alternador TV/Music, conta,
   Mensagens (envelope), miniplayer flutuante e o carregamento
   preguiçoso de cada app.

   Só o app aberto carrega: abrir no TV não baixa nem inicializa
   o Music (sem home, biblioteca, player, Discord ou prewarm) e
   abrir no Music não baixa nem inicializa o TV (sem catálogo).
   O outro app só entra na primeira troca; depois disso o estado
   já carregado é mantido, sem recarregar. O backend (login) é
   global e carrega sempre; Mensagens/Perfil/login moram no
   código do TV e são pedidos sob demanda pelo envelope/conta,
   sem abrir o catálogo (a tela do TV continua oculta). */
(function () {
  "use strict";
  /* Moov TV temporariamente bloqueado (ainda nao finalizado):
     o catalogo nao abre, rotas do TV caem no Music e quem
     estava no TV e redirecionado ao atualizar. Para liberar,
     basta voltar esta chave para true — nenhum codigo ou dado
     do TV e apagado. Social, Perfil, login e Sobre/privacidade
     (pelo Perfil) continuam, pois moram neste codigo e nao sao
     o catalogo. */
  const TV_ENABLED = false;
  window.MoovTvEnabled = TV_ENABLED;
  if (!TV_ENABLED) document.body?.classList.add("moov-tv-soon");
  let aboutOnlyActive = false;
  const tvSoon = () => window.MoovUI?.toast?.("Moov TV em breve");
  const SHELL_URL = document.currentScript?.src || location.href;
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  /* Ícones: biblioteca única (shared/icons.js, Lucide). */
  const icon = (name, size = 24) => window.MoovIcons.icon(name, size);
  document.querySelectorAll("[data-icon]").forEach(el => {
    if (window.MoovIcons.paths[el.dataset.icon]) el.innerHTML = icon(el.dataset.icon, 24);
  });

  /* ---------- nav global do topo (ideia 1) ----------
     Um código só para Music e TV: só o símbolo, links de seção
     do TV com sublinhado vermelho no ativo (no Music não há
     links: Explorar fica na bússola da busca e a Biblioteca é
     a coluna esquerda), busca em pílula translúcida com atalho,
     alternador TV/Music à direita, envelope e avatar. Os
     elementos são criados aqui se o HTML vier de cache antigo. */
  const TOP_LINKS = {
    tv: [["movies", "Filmes"], ["series", "Séries"],
      ["channels", "Canais"], ["events", "Eventos"]],
    music: [],
  };
  const topRoute = { tv: "home", music: "home" };
  /* Botão home do topo em dois estados: na home do lado atual a
     casa é preenchida branca; em qualquer outra página, só o
     contorno cinza. O estado vem da rota (hash), então vale nos
     dois lados e acompanha navegar, voltar/avançar e alternar
     TV/Music — inclusive Mensagens/Perfil abertos por cima. */
  function paintTopHome(route) {
    const btn = document.getElementById("top-home");
    if (!btn) return;
    const r = route || window.MoovRouter?.parse(location.hash);
    /* Página global aberta (Mensagens/Perfil/Painel) nunca é a
       home, mesmo que uma camada por cima (menu da conta, modal)
       anuncie a rota da tela de baixo: abrir o menu não navega. */
    const globalOpen = Boolean(document.getElementById("moov-messages-page") ||
      document.getElementById("moov-profile-page") ||
      document.getElementById("moov-admin-panel")) ||
      (r?.app === "tv" && (r.name === "messages" || r.name === "profile"));
    const active = !globalOpen && (!r || (r.app === "tv"
      ? r.name === "home"
      : r.entry?.kind === "view" && r.entry?.name === "home"));
    btn.classList.toggle("is-active", active);
    if (active) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
    const name = active ? "home-filled" : "home";
    if (btn.dataset.homeIcon !== name) {
      btn.dataset.homeIcon = name;
      btn.innerHTML = icon(name, 23);
    }
  }
  window.addEventListener("moov-route-change", ev => {
    paintTopHome(ev.detail?.route);
    paintTopMessages(ev.detail?.route);
  });
  /* Botão Social do topo: pessoas preenchidas ("users-filled",
     escolha do Felipe
     entre as opcoes mostradas). O selo no canto
     superior direito conta CONVERSAS com não lidas (não o total
     de mensagens) mais os pedidos de amizade recebidos pendentes:
     abrir uma conversa ou aceitar/recusar um pedido diminui, some
     só quando não resta nenhum dos dois. Pedido enviado pela
     própria pessoa não conta. Silenciadas/arquivadas não contam,
     igual à lista. A contagem vem das listas do servidor
     (unreadCount por conversa e pedidos recebidos) e se atualiza
     pelo canal em tempo real, sem polling; a página de Mensagens
     avisa a casca ao marcar lido ou resolver um pedido
     (moov-unread-changed). */
  let msgUnreadConvs = 0;
  let msgFriendRequests = 0;
  let msgBadgeTimer = null;
  let msgBadgeLoading = null;
  let msgBadgeAt = 0;
  function paintTopMessages(route) {
    const r = route || window.MoovRouter?.parse(location.hash);
    const active = r?.name === "messages" ||
      Boolean(document.getElementById("moov-messages-page"));
    const name = "users-filled";
    const total = msgUnreadConvs + msgFriendRequests;
    const badge = total > 0
      ? `<span class="moov-msg-badge" aria-hidden="true">${total > 9 ? "9+" : total}</span>`
      : "";
    document.querySelectorAll(".moov-msg-btn").forEach(btn => {
      btn.classList.toggle("is-active", active);
      if (active) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
      const parts = [];
      if (msgUnreadConvs > 0) parts.push(`${msgUnreadConvs} ${msgUnreadConvs === 1 ? "conversa" : "conversas"} com mensagens não lidas`);
      if (msgFriendRequests > 0) parts.push(`${msgFriendRequests} ${msgFriendRequests === 1 ? "pedido" : "pedidos"} de amizade`);
      btn.setAttribute("aria-label", parts.length
        ? `Abrir Social, ${parts.join(" e ")}`
        : "Abrir Social com amigos e grupos");
      const html = icon(name, 20) + badge;
      if (btn.dataset.msgHtml !== html) {
        btn.dataset.msgHtml = html;
        btn.innerHTML = html;
      }
    });
  }
  function setMsgBadgeCounts(convs, requests) {
    if (convs !== undefined) msgUnreadConvs = Math.max(0, Number(convs) || 0);
    if (requests !== undefined) msgFriendRequests = Math.max(0, Number(requests) || 0);
    paintTopMessages();
  }
  function refreshMsgBadge() {
    const s = session();
    const social = window.MOOV_BACKEND?.social;
    if (!s || !social?.listConversations) { setMsgBadgeCounts(0, 0); return; }
    if (msgBadgeLoading) return;
    const userId = s.userId;
    msgBadgeLoading = Promise.allSettled([
        social.listConversations({ limit: 50 }),
        social.listFriendRequests ? social.listFriendRequests() : Promise.resolve(null),
      ])
      .then(([convResult, reqResult]) => {
        if (session()?.userId !== userId) return;
        msgBadgeAt = Date.now();
        const convs = convResult.status === "fulfilled"
          ? (convResult.value?.items || []).filter(c =>
              (Number(c.unreadCount) || 0) > 0 &&
              c.state?.muted !== true && c.state?.archived !== true).length
          : undefined;
        const requests = reqResult.status === "fulfilled" && reqResult.value
          ? (reqResult.value.incoming || []).length
          : undefined;
        setMsgBadgeCounts(convs, requests);
      })
      .catch(() => {})
      .finally(() => { msgBadgeLoading = null; });
  }
  function scheduleMsgBadge() {
    clearTimeout(msgBadgeTimer);
    /* Espera a página marcar lido quando a mensagem chega na
       conversa aberta, para o selo não piscar contando ela. */
    msgBadgeTimer = setTimeout(refreshMsgBadge, 700);
  }
  window.addEventListener("moov-unread-changed", ev => {
    msgBadgeAt = Date.now();
    setMsgBadgeCounts(ev.detail?.conversations, ev.detail?.friendRequests);
  });
  window.addEventListener("moov-backend-ready", () => {
    paintTopMessages(); refreshMsgBadge(); startMsgBadgeRealtime();
  });
  window.addEventListener("moov-session-changed", () => {
    msgBadgeAt = 0; refreshMsgBadge(); startMsgBadgeRealtime();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" &&
        Date.now() - msgBadgeAt > 60000) refreshMsgBadge();
  });
  /* Canal em tempo real já existente (aviso mínimo, sem conteúdo):
     assinar aqui faz o selo funcionar em qualquer página, mesmo
     sem o TV/Mensagens carregados. */
  let msgBadgeRealtime = false;
  function startMsgBadgeRealtime() {
    if (msgBadgeRealtime || !window.MOOV_BACKEND?.realtime) return;
    msgBadgeRealtime = true;
    window.MOOV_BACKEND.realtime.subscribe(event => {
      if (event.type === "message.new" || event.type === "message.updated" ||
          event.type === "friend_request.new" || event.type === "friend_request.updated")
        scheduleMsgBadge();
    });
  }
  function paintTopLinks(app) {
    const nav = document.querySelector("#topnav .moov-top-links");
    if (!nav) return;
    nav.hidden = TOP_LINKS[app].length === 0;
    nav.innerHTML = TOP_LINKS[app].map(([route, label]) =>
      `<button type="button" class="moov-top-link${topRoute[app] === route ? " is-active" : ""}" data-top-link="${route}"${topRoute[app] === route ? ' aria-current="page"' : ""}>${label}</button>`).join("");
    nav.querySelectorAll("[data-top-link]").forEach(b =>
      b.addEventListener("click", () => goTopLink(app, b.dataset.topLink)));
  }
  function goTopLink(app, route) {
    if (app === "tv" && !TV_ENABLED) { tvSoon(); return; }
    topRoute[app] = route;
    paintTopLinks(app);
    ensureApp("tv").then(() => window.MoovTv?.go?.(route)).catch(() => {});
  }
  window.addEventListener("moov-tv-route", ev => {
    const name = ev.detail?.name;
    /* Nav transparente só sobre o backdrop dos detalhes; nas
       demais páginas ela é sólida e nada vaza atrás dela. */
    document.body.classList.toggle("moov-nav-immersive",
      current === "tv" && ev.detail?.route === "detail");
    if (TOP_LINKS.tv.some(([r]) => r === name)) {
      topRoute.tv = name;
      if (current === "tv") paintTopLinks("tv");
    }
  });
  {
    const logo = document.querySelector("#topnav .logo");
    logo?.querySelector(".moov-wordmark")?.remove();
    if (!document.getElementById("top-home")) {
      const home = document.createElement("button");
      home.type = "button"; home.id = "top-home"; home.dataset.view = "home";
      home.setAttribute("aria-label", "Página inicial");
      home.title = "Página inicial";
      home.innerHTML = icon("home", 23);
      document.querySelector("#topnav .topbar-center")?.prepend(home);
    }
    paintTopHome();
    if (!document.querySelector("#topnav .moov-top-links")) {
      const nav = document.createElement("nav");
      nav.className = "moov-top-links";
      nav.setAttribute("aria-label", "Seções");
      logo?.after(nav);
    }
    /* Alternador so com texto, sem icones; tambem limpa icone
       que tenha vindo de HTML em cache. */
    document.querySelectorAll("[data-moov]").forEach(b => {
      if (b.dataset.moov === "tv" && !TV_ENABLED) {
        b.classList.add("is-soon");
        b.setAttribute("aria-disabled", "true");
        b.setAttribute("aria-label", "Moov TV, em breve");
        b.title = "Moov TV — em breve";
        b.innerHTML = 'TV<span class="moov-soon">Em breve</span>';
        return;
      }
      const label = b.dataset.moov === "tv" ? "TV" : "Music";
      if (b.textContent.trim() !== label || b.querySelector("svg"))
        b.textContent = label;
    });
    const kbd = document.querySelector(".top-search-kbd");
    if (kbd && /Mac|iPhone|iPad/.test(navigator.platform || ""))
      kbd.textContent = "\u2318K";
    /* Ctrl/Cmd+K foca a busca do topo (no mobile, abre a busca
       do app atual). Captura para o atalho do TV não navegar
       para outra página quando a pílula está visível. */
    document.addEventListener("keydown", ev => {
      if (!(ev.ctrlKey || ev.metaKey) || ev.altKey || ev.key.toLowerCase() !== "k") return;
      const input = document.getElementById("top-search-input");
      if (input && input.offsetParent !== null) {
        ev.preventDefault(); ev.stopPropagation();
        input.focus({ preventScroll: true });
        input.select();
      } else if (current === "music") {
        ev.preventDefault();
        ensureApp("music").then(() => window.MoovMusic?.go?.("search")).catch(() => {});
      }
      /* TV no mobile: o atalho próprio do TV abre a pesquisa. */
    }, true);
    /* Nav transparente sobre o backdrop; ao rolar, ganha fundo
       escuro translúcido com blur para continuar legível. */
    document.addEventListener("scroll", ev => {
      const t = ev.target;
      const page = t === document || t?.id === "main" ||
        t?.classList?.contains("tv-scroll") ||
        t?.id === "moov-messages-page" || t?.id === "moov-admin-panel" ||
        t?.id === "moov-profile-page";
      if (!page) return;
      const top = t === document ? scrollY : t.scrollTop;
      document.body.classList.toggle("moov-nav-scrolled", top > 24);
    }, true);
  }

  /* ---------- carregamento preguiçoso por app ---------- */
  const loaded = { music: false, tv: false };
  const loading = { music: null, tv: null };
  let current = null;

  function loadClassic(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error("Falha ao carregar " + src));
      document.body.appendChild(s);
    });
  }
  /* Os apps ligam elementos do fim do HTML (folha do Ouvir
     junto, boas-vindas): só inicializam com o documento pronto. */
  const domReady = document.readyState === "loading"
    ? new Promise(r => document.addEventListener("DOMContentLoaded", r, { once: true }))
    : Promise.resolve();
  function ensureApp(app) {
    if (loaded[app]) return Promise.resolve();
    if (loading[app]) return loading[app];
    const job = domReady.then(() => app === "music"
      ? import(new URL("../app.js", SHELL_URL).href)
      : import(new URL("./tv-modules.js", SHELL_URL).href)
          .catch(() => {}) /* módulos puros: TV segue com fallbacks */
          .then(() => loadClassic(new URL("../tv.js", SHELL_URL).href)));
    loading[app] = job.then(() => {
      loaded[app] = true;
      window.dispatchEvent(new CustomEvent("moov-app-loaded", { detail: { app } }));
    }).catch(err => {
      loading[app] = null; /* próxima tentativa recarrega */
      window.MoovUI?.toast?.("Não foi possível carregar. Verifique a conexão e tente de novo.");
      throw err;
    });
    return loading[app];
  }
  /* Backend global (login/conta): sempre, sem depender de app. */
  import(new URL("./backend.js", SHELL_URL).href).catch(() => {});

  /* Splash e service worker são da casca: valem abrindo em
     qualquer app, mesmo sem o outro nunca ser aberto. */
  {
    const splash = document.querySelector("#splash");
    if (splash) {
      const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
      setTimeout(() => {
        splash.classList.add("is-done");
        setTimeout(() => splash.remove(), reduced ? 0 : 400);
      }, reduced ? 300 : 1400);
    }
    const isDev = new URLSearchParams(location.search).has("muux-dev");
    if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
      if (isDev) {
        navigator.serviceWorker.getRegistrations()
          .then(regs => regs.forEach(reg => reg.unregister())).catch(() => {});
      } else {
        navigator.serviceWorker.register(new URL("../sw.js", SHELL_URL).href).catch(() => {});
      }
    }
    /* Baixar o aplicativo: só na web, ao lado da conta. Com o
       Music carregado, o clique abre o modal dele; sem ele, o
       link leva às versões publicadas. */
    if (!window.muuxDesktop && !window.Capacitor) {
      document.body.classList.add("is-web");
      for (const id of ["top-download", "mobile-download"]) {
        const el = document.getElementById(id);
        if (el) el.hidden = false;
      }
    }
  }

  /* ---------- alternador TV/Music ---------- */
  const router = () => window.MoovRouter;
  const homeRoute = v => v === "music"
    ? { app: "music", entry: { kind: "view", name: "home" } }
    : { app: "tv", name: "home" };
  function show(v, opts = {}) {
    /* TV bloqueado: qualquer pedido de TV (alternador, rota
       direta, voltar/avancar, ultimo app salvo) cai no Music.
       Unica excecao: Sobre/privacidade/termos abertos pelo
       Perfil (aboutOnly), sem navegacao de catalogo. */
    if (v === "tv" && !TV_ENABLED && !opts.aboutOnly) {
      v = "music";
      opts = { ...opts, tvRedirect: true };
      if (opts.notify !== false) tvSoon();
    }
    const chrome = opts.aboutOnly ? "music" : v;
    aboutOnlyActive = v === "tv" && Boolean(opts.aboutOnly);
    if (!TV_ENABLED) document.body.classList.add("moov-tv-soon");
    const previous = current;
    current = v;
    try { localStorage.setItem("moov-last", chrome); } catch {}
    /* Troca pelo alternador: cada lado continua na tela onde
       estava (o estado dos dois e preservado); a excecao sao
       Mensagens e Perfil, que fecham ao alternar (os dois vivem
       no modal grande). A entrada do historico e a ultima tela
       do destino: voltar retorna a tela de onde a pessoa saiu.
       Com um deles aberto, a entrada dele e substituida pela do
       destino, para o voltar nao reabri-lo. */
    if (opts.push && opts.switch) {
      const messagesOpen = Boolean(document.getElementById("moov-messages-page")) ||
        router()?.parse(location.hash)?.name === "messages";
      const profileOpen = Boolean(document.getElementById("moov-profile-page")) ||
        router()?.parse(location.hash)?.name === "profile";
      const globalOpen = messagesOpen || profileOpen;
      if (messagesOpen)
        window.dispatchEvent(new CustomEvent("moov-close-messages"));
      if (profileOpen)
        window.dispatchEvent(new CustomEvent("moov-close-profile"));
      if (previous === v) {
        /* Mesmo lado: so fecha o modal, consumindo a entrada. */
        if (globalOpen && router()?.canBack()) history.back();
        else if (globalOpen) {
          const back = router()?.lastRoute(v);
          router()?.replace(back?.route || homeRoute(v),
            back?.extra || (v === "music" ? { muux: 0, depth: 0, view: "home" } : {}));
        }
      } else {
        const dest = router()?.lastRoute(v);
        const route = dest?.route || homeRoute(v);
        const extra = dest?.extra ||
          (v === "music" ? { muux: 0, depth: 0, view: "home" } : {});
        if (globalOpen) router()?.replace(route, extra);
        else router()?.push(route, extra);
      }
    } else if (opts.initial && !router()?.peekPending()) {
      router()?.replace(homeRoute(v), v === "music" ? { muux: 0, depth: 0, view: "home" } : {});
    } else if (opts.tvRedirect && !opts.push) {
      /* Entrada do TV no historico vira Music: voltar nao
         reabre o TV nem entra em loop de redirecionamento. */
      const dest = router()?.lastRoute("music");
      router()?.replace(dest?.route || homeRoute("music"),
        dest?.extra || { muux: 0, depth: 0, view: "home" });
    }
    const scr = document.getElementById("moov-tv-screen");
    if (scr) {
      scr.hidden = v !== "tv";
      scr.classList.remove("moov-enter"); void scr.offsetWidth;
      /* Entrada so ao alternar para o TV: voltar/avancar dentro
         do proprio TV tambem passa por aqui (popstate) e nao pode
         re-disparar a transicao da tela. */
      if (v === "tv" && previous && previous !== "tv")
        scr.classList.add("moov-enter");
    }
    document.querySelectorAll(".moov-switch").forEach(e => { e.dataset.active = chrome; });
    const w = document.getElementById("moov-welcome");
    if (w && !w.hidden) {
      w.hidden = true;
      const bd = document.getElementById("moov-welcome-backdrop");
      if (bd) bd.hidden = true;
      try { localStorage.setItem("moov-welcome-seen", "1"); } catch {}
    }
    if (v === "music" && window.moovStartTour) setTimeout(window.moovStartTour, 350);
    document.body.dataset.moovApp = chrome;
    if (v !== "tv" || opts.aboutOnly) document.body.classList.remove("moov-nav-immersive");
    paintTopLinks(chrome);
    const bn = document.querySelectorAll("#bottom-nav .bottom-item");
    if (bn.length === 3) {
      const items = chrome === "tv"
        ? [["home", "Início"], ["search", "Pesquisar"], ["tv-list", "Minha lista"]]
        : [["home", "Início"], ["search", "Pesquisar"], ["library", "Biblioteca"]];
      bn.forEach((b, i) => {
        b.dataset.view = items[i][0];
        if (b.lastElementChild) b.lastElementChild.textContent = items[i][1];
      });
    }
    const inp = document.getElementById("top-search-input");
    if (inp) inp.placeholder = chrome === "tv" ? "O que você quer assistir?" : "O que você quer ouvir?";
    const lab = document.querySelector('label[for="top-search-input"]');
    if (lab) lab.textContent = chrome === "tv"
      ? "Buscar filmes, séries e elenco" : "Buscar músicas, álbuns, artistas e playlists";
    const ex = document.getElementById("top-explore");
    if (ex) { ex.title = chrome === "tv" ? "Categorias" : "Explorar"; ex.setAttribute("aria-label", ex.title); }
    const ms = document.getElementById("mobile-search");
    if (ms) {
      ms.title = chrome === "tv" ? "Pesquisar filmes, séries e elenco"
        : "Pesquisar músicas, álbuns, artistas e playlists";
      ms.setAttribute("aria-label", ms.title);
    }
    /* Só o app aberto inicializa; o outro espera a primeira troca. */
    ensureApp(v).catch(() => {});
    if (previous !== v) onAppChange(v);
    window.dispatchEvent(new CustomEvent("moov-app-change", { detail: { app: v } }));
    document.querySelectorAll("[data-moov]").forEach(b =>
      b.setAttribute("aria-selected", String(b.dataset.moov === chrome)));
  }
  document.querySelectorAll("[data-moov]").forEach(b =>
    b.addEventListener("click", () => {
      if (b.dataset.moov === "tv" && !TV_ENABLED) { tvSoon(); return; }
      show(b.dataset.moov, { push: true, switch: true });
    }));

  /* Home/busca/lista do topo enquanto o Music não carregou
     (depois dele, quem liga é o próprio Music, igual nos dois).
     No TV, roteia para o TV sem tocar no Music. */
  document.querySelectorAll("[data-view]").forEach(b =>
    b.addEventListener("click", () => {
      /* Sobre aberto pelo Perfil: home/busca/lista saem para o
         Music (o clique segue para o Music navegar). */
      if (aboutOnlyActive) { show("music", { push: true, switch: true }); return; }
      if (loaded.music || document.body.dataset.moovApp !== "tv") return;
      if (b.dataset.view === "home") window.MoovTv?.home?.();
      else if (b.id === "top-explore") window.MoovTv?.go?.("categories");
      else if (b.dataset.view === "search")
        window.MoovTv?.search?.(document.getElementById("top-search-input")?.value || "");
      else if (b.dataset.view === "tv-list") window.MoovTv?.go?.("list");
    }));
  /* Busca do topo no TV sem o Music: Enter busca no TV, X limpa. */
  {
    const form = document.getElementById("top-search");
    const input = document.getElementById("top-search-input");
    const clear = document.getElementById("top-search-clear");
    form?.addEventListener("submit", ev => {
      if (aboutOnlyActive) { show("music", { push: true, switch: true }); return; }
      if (loaded.music || document.body.dataset.moovApp !== "tv") return;
      ev.preventDefault();
      document.activeElement?.blur?.();
      window.MoovTv?.search?.(input?.value || "");
    });
    input?.addEventListener("input", () => {
      if (loaded.music || document.body.dataset.moovApp !== "tv") return;
      if (clear) clear.hidden = !input.value;
    });
    clear?.addEventListener("click", () => {
      if (loaded.music || document.body.dataset.moovApp !== "tv") return;
      if (input) { input.value = ""; input.focus({ preventScroll: true }); }
      clear.hidden = true;
    });
  }

  /* ---------- conta global (avatar, envelope, menu) ---------- */
  const accountOriginalIcon = {};
  function session() {
    try {
      const s = window.MOOV_BACKEND?.session?.();
      if (!s?.userId || !s.expiresAt || s.expiresAt <= Date.now()) return null;
      return {
        userId: s.userId,
        displayName: String(s.displayName || ""),
        avatarUrl: /^https:\/\//.test(String(s.avatarUrl || "")) ? String(s.avatarUrl) : "",
      };
    } catch { return null; }
  }
  function paintAccountButtons() {
    if (loaded.tv) return; /* o TV repinta com realtime junto */
    const s = session();
    for (const id of ["top-user", "mobile-user"]) {
      const btn = document.getElementById(id);
      if (!btn) continue;
      if (!(id in accountOriginalIcon)) accountOriginalIcon[id] = btn.innerHTML;
      if (s) {
        const initial = (s.displayName.trim()[0] || "M").toUpperCase();
        btn.innerHTML = s.avatarUrl
          ? `<img class="moov-account-avatar moov-account-photo" src="${esc(s.avatarUrl)}" alt="" referrerpolicy="no-referrer">`
          : `<span class="moov-account-avatar" aria-hidden="true">${esc(initial)}</span>`;
        btn.setAttribute("aria-label", s.displayName ? `Conta Moov: ${s.displayName}` : "Conta Moov");
        btn.title = s.displayName ? `Conta Moov — ${s.displayName}` : "Conta Moov";
      } else {
        btn.innerHTML = accountOriginalIcon[id];
        btn.setAttribute("aria-label", "Entrar na conta Moov");
        btn.title = "Conta Moov";
      }
    }
  }
  window.addEventListener("moov-backend-ready", paintAccountButtons);
  // Sessao restaurada (ou login/logout/troca): repinta o avatar
  // na hora, sem depender de clique ou troca de app.
  window.addEventListener("moov-session-changed", paintAccountButtons);
  paintAccountButtons();

  /* Status de administrador: carregado já na inicialização e a
     cada troca de sessão, antes do clique no avatar — assim o
     item "Painel do administrador" já existe na primeira
     abertura do menu. Quem autoriza continua sendo o servidor
     (admin.me); aqui só se decide mostrar ou não o item. Se a
     resposta chegar com o menu aberto, os menus ouvem o evento
     "moov-admin-status" e inserem o item sem fechar o pop-up. */
  let adminForUser = null;      /* conta do status atual */
  let adminLoading = null;      /* promessa em andamento */
  let adminFailedAt = 0;        /* última falha (resfriamento) */
  function resetAdminStatus() {
    adminForUser = null;
    adminLoading = null;
    adminFailedAt = 0;
    window.__moovIsAdmin = undefined;
  }
  function ensureAdminStatus(force) {
    const s = session();
    if (!s || !window.MOOV_BACKEND?.admin) {
      if (!s) resetAdminStatus();
      return Promise.resolve(false);
    }
    if (adminForUser !== s.userId) {
      resetAdminStatus();
      adminForUser = s.userId;
    }
    if (window.__moovIsAdmin !== undefined)
      return Promise.resolve(window.__moovIsAdmin === true);
    if (adminLoading) return adminLoading;
    if (!force && Date.now() - adminFailedAt < 30000)
      return Promise.resolve(false);
    const userId = s.userId;
    adminLoading = window.MOOV_BACKEND.admin.me()
      .then(r => {
        if (adminForUser !== userId || session()?.userId !== userId)
          return false; /* conta trocou no caminho: descarta */
        window.__moovIsAdmin = r?.isAdmin === true;
        window.dispatchEvent(new CustomEvent("moov-admin-status", {
          detail: { isAdmin: window.__moovIsAdmin },
        }));
        return window.__moovIsAdmin;
      })
      .catch(err => {
        if (adminForUser === userId) adminFailedAt = Date.now();
        /* Falha não some em silêncio: fica no console com a
           origem atual, para diagnosticar (ex.: origem fora da
           lista permitida do servidor). Sem aviso na tela para
           não incomodar quem não é administrador. */
        console.warn("[Moov] Não foi possível verificar o acesso de administrador nesta origem (" +
          location.origin + ").", err?.message || err);
        return false; /* segue undefined: próxima abertura tenta de novo */
      })
      .finally(() => { if (adminForUser === userId) adminLoading = null; });
    return adminLoading;
  }
  window.MoovEnsureAdminStatus = ensureAdminStatus;
  window.addEventListener("moov-backend-ready", () => ensureAdminStatus());
  window.addEventListener("moov-session-changed", () => ensureAdminStatus());
  ensureAdminStatus();

  /* Trava de membro: conta logada sem membro ativo cai num modal
     de bloqueio (pedir renovação ou sair), sem acessar o app.
     Admin sempre acessa. O estado é consultado uma vez por
     sessão e guardado em memória; nova consulta só ao expirar,
     ao voltar para a aba depois de um tempo ou pelo botão
     "Verificar novamente". Quem autoriza de verdade é o
     servidor (operações sociais recusadas sem membro); aqui é a
     tela. Se o servidor ainda não conhecer a operação ou a rede
     falhar, não tranca ninguém fora (a trava do servidor entra
     junto da ativação). */
  let memberForUser = null;
  let memberState = null; /* { state, expiresAt, requestPending } */
  let memberCheckedAt = 0;
  let memberLoading = null;
  function closeMemberGate() {
    document.getElementById("moov-member-gate")?.remove();
  }
  function memberGateText() {
    if (memberState?.state === "expired")
      return "Seu acesso ao Moov venceu. Peça a renovação para voltar a usar o aplicativo.";
    if (memberState?.state === "blocked")
      return "Seu acesso ao Moov está bloqueado no momento. Você pode pedir a renovação.";
    return "Seu acesso ao Moov não está ativo no momento. Peça a renovação para usar o aplicativo.";
  }
  function paintMemberGate() {
    if (!memberState || ["admin", "active"].includes(memberState.state)) {
      closeMemberGate();
      return;
    }
    let gate = document.getElementById("moov-member-gate");
    if (!gate) {
      gate = document.createElement("div");
      gate.id = "moov-member-gate";
      gate.className = "moov-member-gate";
      gate.setAttribute("role", "dialog");
      gate.setAttribute("aria-modal", "true");
      gate.setAttribute("aria-label", "Acesso ao Moov");
      document.body.appendChild(gate);
    }
    const pending = memberState.requestPending === true;
    gate.innerHTML = `<div class="moov-member-card">
      <h2>Acesso ao Moov</h2>
      <p>${esc(memberGateText())}</p>
      ${pending
        ? `<p class="moov-member-pending" role="status">Pedido enviado. Assim que for aprovado, toque em verificar novamente.</p>`
        : ""}
      <div class="moov-member-actions">
        ${pending ? "" : `<button type="button" class="moov-member-btn moov-member-btn-primary" data-member-request>Pedir renovação</button>`}
        <button type="button" class="moov-member-btn" data-member-verify>Verificar novamente</button>
        <button type="button" class="moov-member-btn" data-member-signout>Sair da conta</button>
      </div>
      <p class="moov-member-error" role="alert" hidden></p>
    </div>`;
    const errorBox = gate.querySelector(".moov-member-error");
    const showError = msg => {
      errorBox.textContent = msg;
      errorBox.hidden = !msg;
    };
    gate.querySelector("[data-member-request]")?.addEventListener("click", async ev => {
      ev.currentTarget.disabled = true;
      showError("");
      try {
        const r = await window.MOOV_BACKEND.member.request();
        if (r?.state === "active" || r?.state === "admin") {
          await checkMembership(true);
          return;
        }
        memberState = { ...memberState, requestPending: true };
        paintMemberGate();
      } catch (error) {
        ev.currentTarget.disabled = false;
        showError(error?.message || "Não foi possível enviar o pedido. Tente novamente.");
      }
    });
    gate.querySelector("[data-member-verify]").addEventListener("click", async ev => {
      ev.currentTarget.disabled = true;
      const ok = await checkMembership(true);
      if (!ok && document.contains(gate)) {
        ev.currentTarget.disabled = false;
        showError("Ainda não foi possível confirmar. Tente de novo em instantes.");
      }
    });
    gate.querySelector("[data-member-signout]").addEventListener("click", async () => {
      try { await window.MOOV_BACKEND?.auth?.signOut("local"); } catch {}
      memberForUser = null;
      memberState = null;
      closeMemberGate();
    });
    gate.querySelector(".moov-member-btn-primary, .moov-member-btn")?.focus();
  }
  function checkMembership(force = false) {
    const s = session();
    if (!s || !window.MOOV_BACKEND?.member) {
      if (!s) { memberForUser = null; memberState = null; closeMemberGate(); }
      return Promise.resolve(false);
    }
    if (memberForUser !== s.userId) {
      memberForUser = s.userId;
      memberState = null;
      memberCheckedAt = 0;
      closeMemberGate();
    }
    const fresh = memberState && Date.now() - memberCheckedAt < 5 * 60_000;
    const notExpired = memberState?.state !== "active" ||
      !memberState.expiresAt || Date.parse(memberState.expiresAt) > Date.now();
    if (!force && fresh && notExpired) {
      paintMemberGate();
      return Promise.resolve(true);
    }
    if (memberLoading) return memberLoading;
    const userId = s.userId;
    memberLoading = window.MOOV_BACKEND.member.state()
      .then(r => {
        if (memberForUser !== userId || session()?.userId !== userId) return false;
        memberState = {
          state: String(r?.state || "none"),
          expiresAt: r?.expiresAt || null,
          lifetime: r?.lifetime === true,
          requestPending: r?.requestPending === true,
          startedAt: r?.startedAt || null,
        };
        memberCheckedAt = Date.now();
        paintMemberGate();
        return true;
      })
      .catch(() => false /* servidor antigo/rede: não tranca fora */)
      .finally(() => { memberLoading = null; });
    return memberLoading;
  }
  window.MoovCheckMembership = checkMembership;
  /* Estado do membro ja consultado (Perfil mostra sem nova
     leitura; quem decide continua sendo o servidor). */
  window.MoovMemberState = () => memberState ? { ...memberState } : null;
  window.addEventListener("moov-backend-ready", () => checkMembership());
  window.addEventListener("moov-session-changed", () => checkMembership());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") checkMembership();
  });
  /* Checagem espaçada só com o app visível: pega expiração com o
     app aberto sem ficar consultando o banco. */
  setInterval(() => {
    if (document.visibilityState === "visible" && session()) checkMembership();
  }, 5 * 60_000);
  checkMembership();

  /* Botão Social nos dois apps, sem trocar de app.
     A página mora no código do TV: o clique o carrega sob
     demanda (sem abrir o catálogo) e abre a página. */
  for (const anchorId of ["top-user", "mobile-user"]) {
    const anchor = document.getElementById(anchorId);
    if (!anchor || document.getElementById("moov-msg-" + anchorId)) continue;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "moov-msg-" + anchorId;
    btn.className = "icon-btn moov-msg-btn";
    btn.innerHTML = icon("users-filled", 20);
    btn.title = "Social";
    btn.setAttribute("aria-label", "Abrir Social com amigos e grupos");
    btn.addEventListener("click", () => {
      ensureApp("tv").then(() => window.MoovOpenMessages?.()).catch(() => {});
    });
    anchor.parentElement?.insertBefore(btn, anchor);
  }
  paintTopMessages();
  refreshMsgBadge();
  startMsgBadgeRealtime();

  /* Menu da conta enquanto o Music não carregou (abrir no TV):
     mesmos itens e visual do menu completo, sem baixar o Music.
     Depois que o Music entra, quem abre é ele. */
  let shellMenuAnchor = null;
  function closeShellMenu() {
    const menu = document.getElementById("menu");
    if (!menu || menu.dataset.shellMenu !== "1") return;
    menu.hidden = true;
    menu.classList.remove("is-user-menu");
    delete menu.dataset.shellMenu;
    document.getElementById("menu-backdrop").hidden = true;
    shellMenuAnchor?.setAttribute("aria-expanded", "false");
    shellMenuAnchor = null;
  }
  function openShellUserMenu(anchor) {
    const menu = document.getElementById("menu");
    if (!menu.hidden && menu.dataset.shellMenu === "1") { closeShellMenu(); return; }
    const s = session();
    const tvGo = route => () => { closeShellMenu(); window.MoovTv?.go?.(route); };
    const items = [];
    if (s) {
      /* Topo do menu: nome do usuario (sem nome, "Conta" de
         reserva); clicar abre a pagina global de Perfil, sem
         trocar de app. */
      items.push(["user", s.displayName.trim() || "Conta",
        () => { closeShellMenu(); ensureApp("tv").then(() => window.MoovOpenProfile?.()).catch(() => {}); },
        "Sua conta no Moov",
        { avatar: s.avatarUrl, initial: s.avatarUrl ? "" : (s.displayName.trim()[0] || "").toUpperCase() }]);
      if (window.__moovIsAdmin) items.push(["settings", "Painel do administrador",
        () => { closeShellMenu(); window.MoovUI?.openAdminPanel?.(); }, "Administração do Moov",
        { admin: true }]);
      else if (window.__moovIsAdmin === undefined) ensureAdminStatus(true);
    } else {
      items.push(["user", "Entrar",
        () => { closeShellMenu(); ensureApp("tv").then(() => window.MoovAccount?.open?.("profile")).catch(() => {}); }, "Sua conta no Moov"]);
    }
    if (TV_ENABLED) {
      items.push(["calendar", "Agenda", tvGo("agenda"), "Estreias e lembretes"]);
      items.push(["list-music", "Minha lista", tvGo("list"), "Filmes e séries guardados"]);
    }
    if (s) items.push(["log-out", "Sair", async () => {
      closeShellMenu();
      if (window.MoovAccount?.signOut) await window.MoovAccount.signOut();
      else {
        try { await window.MOOV_BACKEND?.auth?.signOut("local"); } catch {}
        await window.MOOV_BACKEND?.refreshSessionCache?.();
      }
      window.__moovIsAdmin = undefined;
      paintAccountButtons();
      window.MoovUI?.toast?.("Você saiu da conta");
    }, null, { danger: true }]);

    menu.innerHTML = `<div class="sheet-handle" aria-hidden="true"></div>` +
      items.map(([iconName, label, , desc, opts], i) => {
        const avatar = opts?.avatar
          ? `<img class="menu-item-avatar" src="${esc(opts.avatar)}" alt="" referrerpolicy="no-referrer">`
          : opts?.initial
            ? `<span class="menu-item-avatar menu-item-initial" aria-hidden="true">${esc(opts.initial)}</span>`
            : icon(iconName, 20);
        return `<button type="button" role="menuitem" data-shell-opt="${i}"${opts?.admin ? ' data-admin-item="1"' : ""}${opts?.danger ? ' class="is-danger"' : ""}>${avatar}<span class="menu-item-text"><span>${esc(label)}</span>${desc ? `<small>${esc(desc)}</small>` : ""}</span></button>`;
      }).join("");
    menu.dataset.shellMenu = "1";
    menu.classList.add("is-user-menu");
    menu.hidden = false;
    document.getElementById("menu-backdrop").hidden = false;
    shellMenuAnchor = anchor;
    anchor?.setAttribute("aria-expanded", "true");
    const rect = anchor.getBoundingClientRect();
    menu.style.position = "fixed";
    menu.style.top = Math.min(rect.bottom + 8, innerHeight - menu.offsetHeight - 8) + "px";
    menu.style.left = Math.max(8, Math.min(rect.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 8)) + "px";
    menu.querySelectorAll("[data-shell-opt]").forEach(b =>
      b.addEventListener("click", ev => {
        ev.stopPropagation();
        items[Number(b.dataset.shellOpt)][2]?.();
      }));
    menu.querySelector("[data-shell-opt]")?.focus({ preventScroll: true });
  }
  /* Status de admin chegou com este menu aberto: insere o item
     no lugar, sem reabrir (reabrir alternaria e fecharia). */
  window.addEventListener("moov-admin-status", ev => {
    const menu = document.getElementById("menu");
    if (!ev.detail?.isAdmin || !menu || menu.hidden ||
        menu.dataset.shellMenu !== "1" ||
        menu.querySelector("[data-admin-item]")) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.setAttribute("role", "menuitem");
    btn.dataset.adminItem = "1";
    btn.innerHTML = `${icon("settings", 20)}<span class="menu-item-text"><span>Painel do administrador</span><small>Administração do Moov</small></span>`;
    btn.addEventListener("click", e => {
      e.stopPropagation();
      closeShellMenu();
      window.MoovUI?.openAdminPanel?.();
    });
    const first = menu.querySelector("[data-shell-opt]");
    first ? first.after(btn) : menu.appendChild(btn);
    if (shellMenuAnchor) {
      const rect = shellMenuAnchor.getBoundingClientRect();
      menu.style.top = Math.min(rect.bottom + 8, innerHeight - menu.offsetHeight - 8) + "px";
      menu.style.left = Math.max(8, Math.min(rect.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 8)) + "px";
    }
  });
  for (const id of ["top-user", "mobile-user"]) {
    document.getElementById(id)?.addEventListener("click", ev => {
      if (loaded.music) return; /* menu completo do Music */
      openShellUserMenu(ev.currentTarget);
    });
  }
  document.addEventListener("click", ev => {
    if (!ev.target.closest("#menu, #top-user, #mobile-user")) closeShellMenu();
  });
  document.addEventListener("keydown", ev => {
    if (ev.key === "Escape") closeShellMenu();
  });
  window.addEventListener("resize", closeShellMenu);

  /* ---------- miniplayer flutuante (música tocando no TV) ----------
     Arrastável por toda a tela (mouse e toque), capa, fechar no
     topo e voltar/pausar/pular abaixo da capa. Fechar só some o
     cartão, sem parar a música; trocando de novo para o TV com
     música tocando, ele volta. No Music, some (player normal). */
  let miniEl = null, miniDismissed = false, miniState = null;
  function miniPosition() {
    try {
      const p = JSON.parse(localStorage.getItem("moov-miniplayer-pos") || "null");
      if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) return p;
    } catch {}
    return null;
  }
  function clampMini(x, y) {
    const w = miniEl?.offsetWidth || 208, h = miniEl?.offsetHeight || 292;
    return {
      x: Math.max(8, Math.min(x, innerWidth - w - 8)),
      y: Math.max(8, Math.min(y, innerHeight - h - 8)),
    };
  }
  function placeMini(x, y) {
    const p = clampMini(x, y);
    miniEl.style.left = p.x + "px";
    miniEl.style.top = p.y + "px";
    miniEl.style.right = "auto";
    miniEl.style.bottom = "auto";
    return p;
  }
  function buildMini() {
    miniEl = document.createElement("section");
    miniEl.id = "moov-miniplayer";
    miniEl.setAttribute("aria-label", "Miniplayer");
    miniEl.innerHTML = `
      <button type="button" class="moov-mini-close" aria-label="Fechar miniplayer" title="Fechar">${icon("x", 16)}</button>
      <div class="moov-mini-cover-wrap">
        <img class="moov-mini-cover" alt="" draggable="false" hidden>
        <span class="moov-mini-cover-fallback" aria-hidden="true">${icon("music-2", 40)}</span>
        <span class="moov-mini-eq" aria-hidden="true"><i></i><i></i><i></i></span>
      </div>
      <p class="moov-mini-title"></p>
      <p class="moov-mini-artist"></p>
      <div class="moov-mini-controls">
        <button type="button" data-mini="prev" aria-label="Faixa anterior" title="Faixa anterior">${icon("skip-back", 22)}</button>
        <button type="button" data-mini="play" aria-label="Pausar" title="Pausar">${icon("pause", 20)}</button>
        <button type="button" data-mini="next" aria-label="Próxima faixa" title="Próxima faixa">${icon("skip-forward", 22)}</button>
      </div>`;
    document.body.appendChild(miniEl);
    miniEl.querySelector(".moov-mini-close").addEventListener("click", () => {
      miniDismissed = true;
      miniEl.hidden = true;
      if (miniState?.playing) window.MoovPlayer?.toggle();
    });
    miniEl.querySelectorAll("[data-mini]").forEach(b =>
      b.addEventListener("click", () => {
        const player = window.MoovPlayer;
        if (!player) return;
        if (b.dataset.mini === "play") player.toggle();
        else if (b.dataset.mini === "next") player.next();
        else player.prev();
      }));
    /* Arrastar pelo cartão (fora dos botões), mouse e toque. */
    let drag = null;
    miniEl.addEventListener("pointerdown", ev => {
      if (ev.target.closest("button")) return;
      const rect = miniEl.getBoundingClientRect();
      drag = { dx: ev.clientX - rect.left, dy: ev.clientY - rect.top, id: ev.pointerId };
      miniEl.setPointerCapture?.(ev.pointerId);
      miniEl.classList.add("is-dragging");
      ev.preventDefault();
    });
    miniEl.addEventListener("pointermove", ev => {
      if (!drag || ev.pointerId !== drag.id) return;
      placeMini(ev.clientX - drag.dx, ev.clientY - drag.dy);
    });
    const endDrag = ev => {
      if (!drag || ev.pointerId !== drag.id) return;
      drag = null;
      miniEl.classList.remove("is-dragging");
      const rect = miniEl.getBoundingClientRect();
      try { localStorage.setItem("moov-miniplayer-pos", JSON.stringify({ x: rect.left, y: rect.top })); } catch {}
    };
    miniEl.addEventListener("pointerup", endDrag);
    miniEl.addEventListener("pointercancel", endDrag);
    window.addEventListener("resize", () => {
      if (!miniEl.hidden) {
        const rect = miniEl.getBoundingClientRect();
        placeMini(rect.left, rect.top);
      }
    });
    const saved = miniPosition();
    if (saved) placeMini(saved.x, saved.y);
  }
  function paintMini() {
    const showMini = current === "tv" && !miniDismissed &&
      Boolean(miniState?.track) && (miniState.playing || miniState.loading || miniEl && !miniEl.hidden);
    if (!showMini) { if (miniEl) miniEl.hidden = true; return; }
    if (!miniEl) buildMini();
    miniEl.hidden = false;
    const { track, playing, loading } = miniState;
    const img = miniEl.querySelector(".moov-mini-cover");
    const fallback = miniEl.querySelector(".moov-mini-cover-fallback");
    if (track.cover) {
      if (img.dataset.src !== track.cover) { img.dataset.src = track.cover; img.src = track.cover; }
      img.hidden = false; fallback.hidden = true;
      miniEl.style.setProperty("--mini-cover", `url("${track.cover.replace(/"/g, "%22")}")`);
    } else {
      img.hidden = true; img.removeAttribute("src"); delete img.dataset.src;
      fallback.hidden = false;
      miniEl.style.removeProperty("--mini-cover");
    }
    miniEl.classList.toggle("is-playing", Boolean(playing));
    miniEl.querySelector(".moov-mini-title").textContent = track.title || "";
    miniEl.querySelector(".moov-mini-artist").textContent = track.artist || "";
    const playBtn = miniEl.querySelector('[data-mini="play"]');
    playBtn.innerHTML = icon(playing || loading ? "pause" : "play", 20);
    playBtn.setAttribute("aria-label", playing || loading ? "Pausar" : "Continuar");
    playBtn.title = playing || loading ? "Pausar" : "Continuar";
    /* Posição salva pode ter ficado fora da tela (janela menor). */
    const rect = miniEl.getBoundingClientRect();
    if (rect.right > innerWidth || rect.bottom > innerHeight || rect.left < 0 || rect.top < 0)
      placeMini(rect.left, rect.top);
  }
  function onAppChange(v) {
    /* Cada ida ao TV com música tocando mostra o miniplayer de
       novo, mesmo se ele foi fechado na visita anterior. */
    if (v === "tv") miniDismissed = false;
    paintMini();
  }
  window.addEventListener("moov-player-change", ev => {
    miniState = ev.detail || null;
    paintMini();
  });

  window.MoovShell = Object.freeze({
    show,
    tvEnabled: () => TV_ENABLED,
    ensureApp,
    current: () => current,
    loaded: () => ({ ...loaded }),
  });

  /* Historico: voltar/avancar do mouse e do navegador. O shell e
     o unico ouvinte de popstate; ele mostra o app da rota e entrega
     a rota para o app aplicar (Mensagens/Perfil sao globais: abrem
     sobre o app atual, sem trocar o fundo). */
  router()?.installMouseButtons();
  window.addEventListener("popstate", ev => {
    const state = ev.state || {};
    /* Camada sobre página global (modal interno, menu, painel):
       ela não empilha entrada, só marca a atual. O avanço de
       retorno à entrada marcada não é navegação; e o voltar,
       antes de trocar de tela, fecha só a camada do topo e
       retorna à mesma entrada — sem entradas fantasmas que
       exigiam 2–3 cliques para fechar o modal grande. */
    if (window.MoovHistoryLayers?.consumeReturn()) {
      router()?.syncFromState(state);
      return;
    }
    const prevIdx = router()?.index();
    router()?.syncFromState(state);
    const goingBack = Number.isFinite(Number(state.idx)) &&
      Number.isFinite(Number(prevIdx)) && Number(state.idx) < Number(prevIdx);
    if (goingBack && window.MoovHistoryLayers?.consumeBack()) return;
    const route = state.moov === 1
      ? (state.app === "music"
          ? { app: "music", entry: state.entry, settingsSection: state.settingsSection }
          : state.route)
      : router()?.parse(location.hash);
    if (!route || !route.app) return;
    /* Voltar/avancar para uma tela do catalogo do TV com ele
       bloqueado: cai no Music (a entrada vira Music). Social,
       Perfil e login seguem como paginas globais. */
    if (!TV_ENABLED && route.app === "tv" &&
        !["messages", "profile", "auth"].includes(route.name)) {
      window.dispatchEvent(new CustomEvent("moov-close-global-pages"));
      window.MoovGlobalPage?.close?.();
      show("music", { fromPop: true, tvRedirect: true });
      return;
    }
    if (!TV_ENABLED && route.app === "tv" && route.name === "auth") {
      show("music", { fromPop: true, tvRedirect: true, notify: false });
      ensureApp("tv").then(() => window.MoovAccount?.open?.(route.target || "profile")).catch(() => {});
      return;
    }
    paintTopHome(route);
    const globalPage = route.app === "tv" &&
      (route.name === "messages" || route.name === "profile");
    if (!globalPage) {
      /* Voltar/avancar para uma tela do app fecha a pagina global
         aberta (Mensagens/Perfil/Painel): sem isso, voltar de
         Mensagens sobre o Music trocava a tela por baixo e a
         pagina continuava cobrindo. */
      window.dispatchEvent(new CustomEvent("moov-close-global-pages"));
      window.MoovGlobalPage?.close?.();
      show(route.app, { fromPop: true });
    }
    ensureApp(route.app).then(() => {
      if (route.app === "tv") window.MoovTv?.applyRoute?.(route, state);
      else window.MoovMusic?.handlePop?.(state, route);
    }).catch(() => {});
  });

  /* Abertura: hash manda (#/tv/serie/123, #/music/artista/...);
     depois rota antiga (/tv, /music); sem nada, o ultimo app. */
  let last = null;
  try { last = localStorage.getItem("moov-last"); } catch {}
  const initialRoute = router()?.parse(location.hash);
  if (initialRoute?.app === "tv" && !TV_ENABLED) {
    /* Link direto do TV ou reapertura na aba TV: Music atras;
       Social/Perfil/login abrem por cima, como sempre. */
    router().replace(homeRoute("music"), { muux: 0, depth: 0, view: "home" });
    show("music", { initial: true, notify: false });
    if (initialRoute.name === "messages" || initialRoute.name === "profile") {
      ensureApp("tv").then(() => initialRoute.name === "messages"
        ? window.MoovOpenMessages?.() : window.MoovOpenProfile?.()).catch(() => {});
    } else if (initialRoute.name === "auth") {
      ensureApp("tv").then(() => window.MoovAccount?.open?.(initialRoute.target || "profile")).catch(() => {});
    } else tvSoon();
  } else if (initialRoute) {
    router().setPending(initialRoute);
    router().replace(initialRoute,
      initialRoute.app === "music" ? { muux: 0, depth: 0 } : {});
    show(initialRoute.app, { initial: true });
  } else {
    const route = location.pathname.replace(/\/+$/, "");
    /* Sem rota: ultimo app salvo; com o TV bloqueado, quem
       estava nele (ou abriu /tv) cai no Music. */
    const wanted = route.endsWith("/music") ? "music"
      : route.endsWith("/tv") ? "tv"
      : (last === "music" ? "music" : "tv");
    show(wanted, { initial: true });
  }
})();
