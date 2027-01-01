/* Roteador compartilhado do Moov (TV + Music).
 *
 * Uma pilha de histórico só para o aplicativo inteiro, com a tela
 * refletida no hash da URL (#/tv/serie/123, #/music/artista/...).
 * Hash é o formato seguro nos três ambientes: Tauri (arquivo local),
 * GitHub Pages (hospedagem estática sem rewrite) e Capacitor Android.
 * Recarregar ou abrir um link com hash cai na tela certa.
 *
 * Quem empilha: shell (troca TV/Music), tv.js (routeTo) e app.js
 * (navigate/goToView/overlays). Quem ouve popstate: só o shell, que
 * mostra o app certo e entrega a rota para ele aplicar.
 */
(function () {
  "use strict";

  var TV_PATHS = {
    home: "", movies: "filmes", series: "series", channels: "canais",
    events: "eventos", categories: "categorias", search: "pesquisar",
    list: "minha-lista", agenda: "agenda", messages: "mensagens",
    profile: "perfil", about: "sobre", auth: "entrar",
  };
  var TV_BY_PATH = {};
  Object.keys(TV_PATHS).forEach(function (k) { TV_BY_PATH[TV_PATHS[k]] = k; });
  var BROWSE_QUERY = {
    genre: "genero", sort: "ordem", providerId: "provedor",
    providerName: "provedor-nome", keywordId: "palavra",
    keywordName: "palavra-nome", companyId: "empresa",
    companyName: "empresa-nome", networkId: "emissora",
    networkName: "emissora-nome",
  };
  var MUSIC_VIEWS = {
    home: "", search: "buscar", explore: "buscar", library: "biblioteca",
    settings: "configuracoes", stats: "estatisticas", blocked: "bloqueados",
  };
  var MUSIC_VIEW_BY_PATH = {
    "": "home", buscar: "search", biblioteca: "library",
    configuracoes: "settings", estatisticas: "stats", bloqueados: "blocked",
  };
  var MUSIC_KINDS = {
    artist: "artista", album: "album", playlist: "playlist",
    browse: "navegar", discography: "discografia", podcast: "podcast",
    episode: "episodio", category: "categoria",
  };
  var MUSIC_KIND_BY_PATH = {};
  Object.keys(MUSIC_KINDS).forEach(function (k) { MUSIC_KIND_BY_PATH[MUSIC_KINDS[k]] = k; });

  var enc = function (v) { return encodeURIComponent(String(v == null ? "" : v)); };
  var dec = function (v) { try { return decodeURIComponent(v || ""); } catch (e) { return v || ""; } };
  var posInt = function (v) {
    var n = Number(v);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  };

  function serializeTv(route) {
    var name = route && route.name ? route.name : "home";
    var path;
    if (name === "detail" && (route.type === "movie" || route.type === "tv") && posInt(route.id)) {
      path = "/tv/" + (route.type === "movie" ? "filme" : "serie") + "/" + route.id;
    } else if (name === "person" && posInt(route.id)) {
      path = "/tv/pessoa/" + route.id;
    } else if (name === "channel" && route.id) {
      path = "/tv/canal/" + enc(route.id);
    } else if (name === "event" && route.id) {
      path = "/tv/evento/" + enc(route.id);
    } else if (Object.prototype.hasOwnProperty.call(TV_PATHS, name)) {
      path = "/tv" + (TV_PATHS[name] ? "/" + TV_PATHS[name] : "");
    } else {
      path = "/tv";
      name = "home";
    }
    var params = new URLSearchParams();
    if (name === "movies" || name === "series") {
      Object.keys(BROWSE_QUERY).forEach(function (key) {
        var value = route[key] != null ? route[key] : route[key.replace(/Id$/, "")];
        if (value != null && value !== "") params.set(BROWSE_QUERY[key], String(value));
      });
    }
    if (name === "search" && route.query) params.set("q", String(route.query));
    if (name === "about" && route.tab && route.tab !== "sobre") params.set("aba", route.tab);
    if (name === "auth" && route.target && route.target !== "profile") params.set("destino", route.target);
    var q = params.toString();
    return "#" + path + (q ? "?" + q : "");
  }

  function serializeMusic(entry, settingsSection) {
    if (!entry || entry.kind === "view" || !entry.kind) {
      var name = (entry && entry.name) || "home";
      var seg = Object.prototype.hasOwnProperty.call(MUSIC_VIEWS, name) ? MUSIC_VIEWS[name] : "";
      var path = "/music" + (seg ? "/" + seg : "");
      if (name === "settings" && settingsSection && settingsSection !== "main") {
        path += "/" + enc(settingsSection);
      }
      var params = new URLSearchParams();
      if ((name === "search" || name === "explore") && entry && entry.query) {
        params.set("q", String(entry.query));
      }
      var q = params.toString();
      return "#" + path + (q ? "?" + q : "");
    }
    if (entry.kind === "track") {
      var videoId = entry.item && entry.item.videoId;
      return videoId ? "#/music/musica/" + enc(videoId) : "#/music";
    }
    if (entry.kind === "local-playlist") {
      return entry.playlistId ? "#/music/playlist-local/" + enc(entry.playlistId) : "#/music/biblioteca";
    }
    if (entry.kind === "liked") return "#/music/curtidas";
    if (entry.kind === "downloads") return "#/music/baixadas";
    var kindSeg = MUSIC_KINDS[entry.kind] || "navegar";
    if (!entry.browseId) return "#/music";
    var p = new URLSearchParams();
    if (entry.params) p.set("params", String(entry.params));
    if (entry.item && entry.item.title) p.set("titulo", String(entry.item.title).slice(0, 120));
    var qs = p.toString();
    return "#/music/" + kindSeg + "/" + enc(entry.browseId) + (qs ? "?" + qs : "");
  }

  function serialize(route) {
    if (!route) return "#/tv";
    if (route.app === "music") return serializeMusic(route.entry, route.settingsSection);
    return serializeTv(route);
  }

  function parseTv(segments, params) {
    var first = segments[0] || "";
    var second = segments[1] || "";
    if (first === "filme" || first === "serie") {
      var id = posInt(second);
      if (!id) return { app: "tv", name: "home" };
      return { app: "tv", name: "detail", type: first === "filme" ? "movie" : "tv", id: id,
        tab: first === "filme" ? "movies" : "series" };
    }
    if (first === "pessoa") {
      var pid = posInt(second);
      return pid ? { app: "tv", name: "person", id: pid, tab: null } : { app: "tv", name: "home" };
    }
    if (first === "canal" && second) return { app: "tv", name: "channel", id: dec(second), tab: "channels" };
    if (first === "evento" && second) return { app: "tv", name: "event", id: dec(second), tab: "events" };
    var name = TV_BY_PATH[first];
    if (!name) return { app: "tv", name: "home" };
    var route = { app: "tv", name: name };
    if (name === "movies" || name === "series") {
      route.tab = name;
      Object.keys(BROWSE_QUERY).forEach(function (key) {
        if (params.has(BROWSE_QUERY[key])) route[key] = params.get(BROWSE_QUERY[key]);
      });
    } else if (name === "search") {
      route.query = params.get("q") || "";
      route.tab = "search";
    } else if (name === "about") {
      route.tab = params.get("aba") || "sobre";
    } else if (name === "auth") {
      route.target = params.get("destino") || "profile";
      route.tab = route.target;
    } else {
      route.tab = name;
    }
    return route;
  }

  function parseMusic(segments, params) {
    var first = segments[0] || "";
    var second = segments[1] || "";
    if (Object.prototype.hasOwnProperty.call(MUSIC_VIEW_BY_PATH, first)) {
      var name = MUSIC_VIEW_BY_PATH[first];
      var entry = { kind: "view", name: name };
      if (name === "search") entry.query = params.get("q") || "";
      var route = { app: "music", entry: entry };
      if (name === "settings" && second) route.settingsSection = dec(second);
      return route;
    }
    if (first === "musica" && second) {
      return { app: "music", entry: { kind: "track", item: { type: "track", videoId: dec(second) } } };
    }
    if (first === "playlist-local" && second) {
      return { app: "music", entry: { kind: "local-playlist", playlistId: dec(second) } };
    }
    if (first === "curtidas") return { app: "music", entry: { kind: "liked" } };
    if (first === "baixadas") return { app: "music", entry: { kind: "downloads" } };
    var kind = MUSIC_KIND_BY_PATH[first];
    if (kind && second) {
      var browseId = dec(second);
      return { app: "music", entry: {
        kind: kind, browseId: browseId, params: params.get("params") || "",
        item: { type: kind, title: params.get("titulo") || "", browseId: browseId },
      } };
    }
    return { app: "music", entry: { kind: "view", name: "home" } };
  }

  /* Aceita "#/tv/...", "/tv/..." ou URL completa com hash. Sem rota
     reconhecível devolve null (o shell decide pelo último app). */
  function parse(input) {
    var raw = String(input == null ? "" : input).trim();
    if (!raw) return null;
    try {
      var path = raw;
      var hashAt = raw.indexOf("#/");
      if (hashAt >= 0) path = raw.slice(hashAt + 1);
      else if (/^https?:\/\//i.test(raw)) {
        var url = new URL(raw);
        path = url.pathname + url.search;
      }
      if (path.charAt(0) !== "/") return null;
      var qAt = path.indexOf("?");
      var pathname = (qAt >= 0 ? path.slice(0, qAt) : path).replace(/\/+$/, "") || "/";
      var params = new URLSearchParams(qAt >= 0 ? path.slice(qAt + 1) : "");
      var segments = pathname.split("/").filter(Boolean);
      if (segments[0] === "tv") return parseTv(segments.slice(1), params);
      if (segments[0] === "music") return parseMusic(segments.slice(1), params);
      return null;
    } catch (e) {
      return null;
    }
  }

  /* ---------- histórico ---------- */
  var basePath = null;
  try {
    var src = document.currentScript && document.currentScript.src;
    if (src) basePath = new URL("../", src).pathname;
  } catch (e) { /* testes/Node: sem base */ }
  if (!basePath && typeof location !== "undefined") basePath = location.pathname;

  var idx = 0;
  var pending = null;
  /* Ultima tela de cada lado (sem paginas globais): alternar
     TV/Music volta para onde a pessoa estava naquele lado. */
  var lastByApp = { tv: null, music: null };
  function remember(route, extra) {
    if (!route || !route.app) return;
    if (route.app === "tv" && (route.name === "messages" || route.name === "profile")) return;
    lastByApp[route.app] = { route: route, extra: extra || {} };
  }

  function urlFor(hash) {
    return (basePath || "") + hash;
  }
  function stateFor(route, extra) {
    var state = { moov: 1, idx: idx, app: route.app };
    if (route.app === "tv") state.route = route;
    else { state.entry = route.entry; state.settingsSection = route.settingsSection; }
    if (extra) Object.keys(extra).forEach(function (k) { state[k] = extra[k]; });
    return state;
  }
  function write(method, route, extra) {
    var hash = serialize(route);
    try {
      history[method](stateFor(route, extra), "", urlFor(hash));
      return true;
    } catch (e) {
      return false;
    }
  }
  /* Empilha a rota; mesma URL da entrada atual não duplica. */
  function announce(route) {
    if (typeof window !== "undefined" && window.dispatchEvent &&
        typeof CustomEvent !== "undefined")
      window.dispatchEvent(new CustomEvent("moov-route-change", { detail: { route: route } }));
  }
  function push(route, extra) {
    remember(route, extra);
    if (typeof location !== "undefined" && location.hash === serialize(route) &&
        history.state && history.state.moov === 1) {
      return replace(route, extra);
    }
    idx += 1;
    if (!write("pushState", route, extra)) idx -= 1;
    announce(route);
    return idx;
  }
  function replace(route, extra) {
    remember(route, extra);
    write("replaceState", route, extra);
    announce(route);
    return idx;
  }
  /* Atualiza campos da entrada atual (ex.: rolagem) sem trocar a URL. */
  function updateState(patch) {
    try {
      var state = Object.assign({}, history.state || {}, patch || {});
      history.replaceState(state, "", location.href);
    } catch (e) { /* sem History API completa */ }
  }
  function syncFromState(state) {
    if (state && state.moov === 1 && Number.isFinite(Number(state.idx))) {
      idx = Number(state.idx);
      remember(state.app === "music"
        ? { app: "music", entry: state.entry, settingsSection: state.settingsSection }
        : state.route, state);
    }
    return idx;
  }

  /* Botões voltar/avançar do mouse: no navegador eles já navegam no
     histórico sozinhos; no aplicativo de PC (Tauri) não, então só lá
     o clique vira history.back()/forward() — sem duplicar no web. */
  function installMouseButtons() {
    var desktop = typeof window !== "undefined" &&
      (window.muuxDesktop || window.__TAURI__ || window.__TAURI_INTERNALS__);
    if (!desktop) return false;
    document.addEventListener("mouseup", function (ev) {
      if (ev.button === 3) { ev.preventDefault(); history.back(); }
      else if (ev.button === 4) { ev.preventDefault(); history.forward(); }
    });
    return true;
  }

  var api = {
    serialize: serialize,
    serializeTv: serializeTv,
    serializeMusic: serializeMusic,
    parse: parse,
    push: push,
    replace: replace,
    updateState: updateState,
    syncFromState: syncFromState,
    installMouseButtons: installMouseButtons,
    index: function () { return idx; },
    canBack: function () { return idx > 0; },
    setPending: function (route) { pending = route; },
    takePending: function () { var r = pending; pending = null; return r; },
    peekPending: function () { return pending; },
    lastRoute: function (app) { return lastByApp[app] || null; },
  };

  if (typeof window !== "undefined") window.MoovRouter = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
