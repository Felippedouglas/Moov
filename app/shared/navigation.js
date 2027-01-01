/**
 * Coordenador de navegação do Moov TV.
 *
 * Módulo puro e injetável: não acessa DOM, rede nem armazenamento por conta
 * própria. A integração fornece `history`, callbacks de rolagem e a função
 * que realmente renderiza cada rota.
 */

export const TV_ROUTE_NAMES = Object.freeze([
  "home", "movies", "series", "channels", "events", "channel", "event",
  "categories", "search", "list", "agenda", "messages", "profile",
  "about", "auth", "detail", "person",
]);

const ROUTE_SET = new Set(TV_ROUTE_NAMES);
const ABOUT_TABS = new Set(["sobre", "privacidade", "termos"]);
const AUTH_TARGETS = new Set(["profile", "messages"]);
const DETAIL_TYPES = new Set(["movie", "tv"]);
const SAFE_SLUG = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/;

const PATH_BY_ROUTE = Object.freeze({
  home: "",
  movies: "filmes",
  series: "series",
  channels: "canais",
  events: "eventos",
  categories: "categorias",
  search: "pesquisar",
  list: "minha-lista",
  agenda: "agenda",
  messages: "mensagens",
  profile: "perfil",
  about: "sobre",
  auth: "entrar",
});

const ROUTE_BY_PATH = Object.freeze(Object.fromEntries(
  Object.entries(PATH_BY_ROUTE).map(([route, path]) => [path, route]),
));

const BROWSE_QUERY = Object.freeze({
  genre: "genero",
  sort: "ordem",
  providerId: "provedor",
  providerName: "provedor-nome",
  keywordId: "palavra",
  keywordName: "palavra-nome",
  companyId: "empresa",
  companyName: "empresa-nome",
  networkId: "emissora",
  networkName: "emissora-nome",
});

function cleanText(value, maxLength = 200) {
  if (value == null) return "";
  return String(value)
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function positiveInteger(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function safeSlug(value) {
  const slug = cleanText(value, 128);
  return SAFE_SLUG.test(slug) ? slug : null;
}

function optionalPositive(route, key, value) {
  const parsed = positiveInteger(value);
  if (parsed != null) route[key] = parsed;
}

function optionalText(route, key, value, maxLength = 120) {
  const text = cleanText(value, maxLength);
  if (text) route[key] = text;
}

/**
 * Normaliza uma rota interna. Rotas desconhecidas ou identificadores
 * inválidos voltam para a tela inicial em vez de propagar dados inseguros
 * para renderização, atributos HTML ou chamadas de API.
 */
export function normalizeRoute(input = {}) {
  const source = typeof input === "string" ? { name: input } : (input ?? {});
  const name = ROUTE_SET.has(source.name) ? source.name : "home";
  const route = { name };

  if (name === "movies" || name === "series") {
    optionalPositive(route, "genre", source.genre);
    optionalPositive(route, "providerId", source.providerId ?? source.provider);
    optionalPositive(route, "keywordId", source.keywordId ?? source.keyword);
    optionalPositive(route, "companyId", source.companyId ?? source.company);
    optionalPositive(route, "networkId", source.networkId ?? source.network);
    optionalText(route, "providerName", source.providerName);
    optionalText(route, "keywordName", source.keywordName);
    optionalText(route, "companyName", source.companyName);
    optionalText(route, "networkName", source.networkName);
    optionalText(route, "sort", source.sort, 64);
    route.tab = name;
  } else if (name === "search") {
    optionalText(route, "query", source.query ?? source.q, 200);
    route.tab = "search";
  } else if (name === "channel" || name === "event") {
    const id = safeSlug(source.id);
    if (!id) return { name: name === "channel" ? "channels" : "events", tab: name === "channel" ? "channels" : "events" };
    route.id = id;
    route.tab = name === "channel" ? "channels" : "events";
  } else if (name === "detail") {
    const type = DETAIL_TYPES.has(source.type) ? source.type : null;
    const id = positiveInteger(source.id);
    if (!type || !id) return { name: "home", tab: "home" };
    route.type = type;
    route.id = id;
    route.tab = type === "movie" ? "movies" : "series";
  } else if (name === "person") {
    const id = positiveInteger(source.id);
    if (!id) return { name: "home", tab: "home" };
    route.id = id;
    // Pessoa é tela interna: não marca uma aba inexistente como atual.
    route.tab = null;
  } else if (name === "about") {
    route.tab = ABOUT_TABS.has(source.tab) ? source.tab : "sobre";
  } else if (name === "auth") {
    route.target = AUTH_TARGETS.has(source.target) ? source.target : "profile";
    route.tab = route.target;
  } else {
    route.tab = name;
  }

  return Object.freeze(route);
}

function normalizedBasePath(basePath = "/tv") {
  const value = `/${cleanText(basePath, 100).replace(/^\/+|\/+$/g, "")}`;
  return value === "/" ? "" : value;
}

/** Serializa uma rota como caminho público estável, sem barra final. */
export function serializeRoute(input, { basePath = "/tv", hash = false } = {}) {
  const route = normalizeRoute(input);
  const base = normalizedBasePath(basePath);
  let path;

  if (route.name === "detail") {
    path = `${base}/${route.type === "movie" ? "filme" : "serie"}/${route.id}`;
  } else if (route.name === "person") {
    path = `${base}/pessoa/${route.id}`;
  } else if (route.name === "channel") {
    path = `${base}/canal/${encodeURIComponent(route.id)}`;
  } else if (route.name === "event") {
    path = `${base}/evento/${encodeURIComponent(route.id)}`;
  } else {
    const segment = PATH_BY_ROUTE[route.name];
    path = segment ? `${base}/${segment}` : (base || "/");
  }

  const params = new URLSearchParams();
  if (route.name === "movies" || route.name === "series") {
    for (const [key, queryKey] of Object.entries(BROWSE_QUERY)) {
      if (route[key] != null && route[key] !== "") params.set(queryKey, String(route[key]));
    }
  }
  if (route.name === "search" && route.query) params.set("q", route.query);
  if (route.name === "about" && route.tab !== "sobre") params.set("aba", route.tab);
  if (route.name === "auth" && route.target !== "profile") params.set("destino", route.target);

  const query = params.toString();
  const url = query ? `${path}?${query}` : path;
  return hash ? `#${url.startsWith("/") ? url : `/${url}`}` : url;
}

function routeFromSegments(segments, params) {
  const [first = "", second = ""] = segments;

  if (first === "filme" || first === "serie") {
    return normalizeRoute({ name: "detail", type: first === "filme" ? "movie" : "tv", id: second });
  }
  if (first === "pessoa") return normalizeRoute({ name: "person", id: second });
  if (first === "canal") return normalizeRoute({ name: "channel", id: decodeURIComponent(second) });
  if (first === "evento") return normalizeRoute({ name: "event", id: decodeURIComponent(second) });

  const name = ROUTE_BY_PATH[first];
  if (!name) return normalizeRoute({ name: "home" });

  const route = { name };
  if (name === "movies" || name === "series") {
    for (const [key, queryKey] of Object.entries(BROWSE_QUERY)) {
      if (params.has(queryKey)) route[key] = params.get(queryKey);
    }
  }
  if (name === "search") route.query = params.get("q") ?? "";
  if (name === "about") route.tab = params.get("aba") ?? "sobre";
  if (name === "auth") route.target = params.get("destino") ?? "profile";
  return normalizeRoute(route);
}

/**
 * Lê caminho, URL completa ou hash (`#/tv/filmes`) e devolve a rota.
 * URLs de outra origem/base não são tratadas como deep link do TV.
 */
export function parseRoute(input, { basePath = "/tv", origin = "https://moov.local" } = {}) {
  const raw = String(input ?? "").trim();
  const base = normalizedBasePath(basePath);

  try {
    let pathname;
    let search = "";

    if (raw.startsWith("#/")) {
      const hashUrl = new URL(raw.slice(1), origin);
      pathname = hashUrl.pathname;
      search = hashUrl.search;
    } else {
      const url = new URL(raw || base || "/", origin);
      if (url.origin !== new URL(origin).origin) return normalizeRoute({ name: "home" });
      pathname = url.pathname;
      search = url.search;

      // Em hospedagem estática o link pode chegar como /# /tv/... sem que
      // o servidor conheça a rota; o hash tem prioridade quando presente.
      if (url.hash.startsWith("#/")) return parseRoute(url.hash, { basePath, origin });
    }

    pathname = pathname.replace(/\/+$/g, "") || "/";
    if (base && pathname !== base && !pathname.startsWith(`${base}/`)) {
      return normalizeRoute({ name: "home" });
    }
    const rest = base ? pathname.slice(base.length) : pathname;
    const segments = rest.split("/").filter(Boolean);
    return routeFromSegments(segments, new URLSearchParams(search));
  } catch {
    return normalizeRoute({ name: "home" });
  }
}

export function routeKey(input) {
  return serializeRoute(input, { basePath: "/tv" });
}

export function routesEqual(a, b) {
  return routeKey(a) === routeKey(b);
}

/**
 * Portão de respostas assíncronas. Cada navegação/filtro cria um token e
 * aborta o anterior; uma resposta antiga nunca é considerada atual, mesmo
 * que chegue depois da resposta nova.
 */
export function createRequestGate() {
  let generation = 0;
  let active = null;

  function begin(key = "") {
    active?.controller.abort();
    generation += 1;
    const controller = new AbortController();
    const token = Object.freeze({
      generation,
      key: String(key ?? ""),
      signal: controller.signal,
    });
    active = { token, controller };
    return token;
  }

  function isCurrent(token) {
    return Boolean(token && active?.token === token && !token.signal.aborted);
  }

  function invalidate() {
    active?.controller.abort();
    active = null;
    generation += 1;
  }

  async function run(token, loader) {
    try {
      const value = await loader(token.signal);
      return isCurrent(token) ? { stale: false, value } : { stale: true, value: undefined };
    } catch (error) {
      if (!isCurrent(token) || error?.name === "AbortError") {
        return { stale: true, value: undefined };
      }
      throw error;
    }
  }

  return Object.freeze({ begin, isCurrent, invalidate, run });
}

/**
 * Coordena History API, pilha interna, voltar físico/gesto, rolagem e
 * token anti-resposta antiga.
 *
 * `history` segue a interface do navegador. Em testes pode ser um objeto
 * falso com pushState/replaceState/back/state. `onNavigate(route, meta)` é
 * chamado somente depois que a entrada se torna a atual.
 */
export function createNavigationCoordinator({
  history,
  onNavigate = () => {},
  basePath = "/tv",
  useHash = false,
  maxEntries = 100,
  getScroll = () => 0,
  restoreScroll = () => {},
} = {}) {
  if (!history || typeof history.pushState !== "function" || typeof history.replaceState !== "function") {
    throw new TypeError("history com pushState/replaceState é obrigatório");
  }

  const gate = createRequestGate();
  const limit = Math.max(2, Math.min(500, Number(maxEntries) || 100));
  let entries = [];
  let index = -1;
  let sequence = 0;
  let started = false;

  const urlFor = route => serializeRoute(route, { basePath, hash: useHash });
  const snapshotEntry = entry => entry ? Object.freeze({
    key: entry.key,
    route: entry.route,
    scroll: entry.scroll,
    url: entry.url,
  }) : null;

  function makeEntry(route, scroll = 0) {
    sequence += 1;
    const normalized = normalizeRoute(route);
    return {
      key: `tv-${sequence}`,
      route: normalized,
      scroll: Math.max(0, Number(scroll) || 0),
      url: urlFor(normalized),
    };
  }

  function stateFor(entry) {
    return { moovTv: 1, key: entry.key, route: entry.route, scroll: entry.scroll };
  }

  function saveCurrentScroll({ syncHistory = true } = {}) {
    const entry = entries[index];
    if (!entry) return;
    try { entry.scroll = Math.max(0, Number(getScroll()) || 0); } catch { /* rolagem é opcional */ }
    // Atualiza a entrada atual sem criar outra no histórico do navegador.
    // No popstate o navegador já mudou de entrada: sincronizar aqui
    // sobrescreveria o destino com a rota de onde a pessoa saiu.
    if (!syncHistory) return;
    try { history.replaceState(stateFor(entry), "", entry.url); } catch { /* ambiente sem History API completa */ }
  }

  function activate(entry, action, { restore = false } = {}) {
    const token = gate.begin(routeKey(entry.route));
    onNavigate(entry.route, Object.freeze({
      action,
      token,
      entry: snapshotEntry(entry),
      index,
      canBack: index > 0,
      scroll: restore ? entry.scroll : 0,
    }));
    if (restore) restoreScroll(entry.scroll, entry.route);
    return token;
  }

  function trimEntries() {
    if (entries.length <= limit) return;
    const overflow = entries.length - limit;
    entries.splice(0, overflow);
    index = Math.max(0, index - overflow);
  }

  function start(input = { name: "home" }, { replace = true } = {}) {
    const route = typeof input === "string" && (input.startsWith("/") || input.startsWith("#"))
      ? parseRoute(input, { basePath })
      : normalizeRoute(input);
    const entry = makeEntry(route);
    entries = [entry];
    index = 0;
    started = true;
    if (replace) history.replaceState(stateFor(entry), "", entry.url);
    return activate(entry, "start");
  }

  function navigate(input, { replace = false, scroll = 0 } = {}) {
    if (!started) return start(input);
    saveCurrentScroll();
    const route = normalizeRoute(input);
    const current = entries[index];

    // Clicar de novo na mesma rota não empilha duplicatas nem perde o
    // estado; apenas gera token novo para cancelar carregamento antigo.
    if (!replace && current && routesEqual(current.route, route)) {
      return activate(current, "same");
    }

    const entry = makeEntry(route, scroll);
    if (replace) {
      entries[index] = entry;
      history.replaceState(stateFor(entry), "", entry.url);
      return activate(entry, "replace");
    }

    entries = entries.slice(0, index + 1);
    entries.push(entry);
    index = entries.length - 1;
    trimEntries();
    history.pushState(stateFor(entry), "", entry.url);
    return activate(entry, "push");
  }

  function replace(input, options = {}) {
    return navigate(input, { ...options, replace: true });
  }

  function canBack() {
    return index > 0;
  }

  /**
   * Volta pelo histórico do navegador/Android. Retorna false quando não há
   * entrada anterior; nesse caso a integração pode trocar para o Music ou
   * minimizar o app. `fallback` só é usado se fornecido explicitamente.
   */
  function back({ fallback = null } = {}) {
    if (!started) return false;
    saveCurrentScroll();
    if (canBack() && typeof history.back === "function") {
      history.back();
      return true;
    }
    if (fallback) {
      navigate(fallback, { replace: true });
      return true;
    }
    return false;
  }

  function handlePopState(event = {}) {
    if (!started) return null;
    saveCurrentScroll({ syncHistory: false });
    const state = event.state ?? history.state ?? null;
    let nextIndex = state?.moovTv === 1
      ? entries.findIndex(entry => entry.key === state.key)
      : -1;

    if (nextIndex < 0) {
      // Entrada criada fora do coordenador (deep link, reload ou Music):
      // interpreta a URL e substitui a posição atual, sem inventar pilha.
      const route = state?.route
        ? normalizeRoute(state.route)
        : parseRoute(event.url ?? event.href ?? "", { basePath });
      const entry = makeEntry(route, state?.scroll);
      entries[index] = entry;
      nextIndex = index;
      history.replaceState(stateFor(entry), "", entry.url);
    } else {
      const entry = entries[nextIndex];
      if (Number.isFinite(Number(state.scroll))) entry.scroll = Math.max(0, Number(state.scroll));
    }

    index = nextIndex;
    return activate(entries[index], "pop", { restore: true });
  }

  function current() {
    return snapshotEntry(entries[index]);
  }

  function stack() {
    return Object.freeze(entries.map(snapshotEntry));
  }

  function beginRequest(key) {
    const entry = entries[index];
    return gate.begin(key ?? (entry ? routeKey(entry.route) : ""));
  }

  return Object.freeze({
    start,
    navigate,
    replace,
    back,
    canBack,
    handlePopState,
    current,
    stack,
    beginRequest,
    isCurrent: token => gate.isCurrent(token),
    run: (token, loader) => gate.run(token, loader),
    invalidateRequests: () => gate.invalidate(),
  });
}

const SORTS_BY_TYPE = Object.freeze({
  movie: new Set([
    "popularity.desc", "vote_average.desc", "vote_count.desc",
    "primary_release_date.desc", "primary_release_date.asc",
    "original_title.asc", "revenue.desc",
  ]),
  tv: new Set([
    "popularity.desc", "vote_average.desc", "vote_count.desc",
    "first_air_date.desc", "first_air_date.asc", "original_name.asc",
  ]),
});

export const BROWSE_FILTER_KEYS = Object.freeze([
  "genre", "year", "sort", "minRate", "provider", "lang", "decade",
  "runtime", "country", "cert", "hideWatched", "hideListed",
  "keyword", "keywordName", "company", "companyName", "network", "networkName",
]);

export function normalizeBrowseFilters(type, input = {}) {
  const mediaType = type === "tv" ? "tv" : "movie";
  const source = input ?? {};
  const filters = {
    genre: "", year: "", sort: "popularity.desc", minRate: "", provider: "",
    lang: "", decade: "", runtime: "", country: "", cert: "",
    hideWatched: false, hideListed: false,
    keyword: "", keywordName: "", company: "", companyName: "",
    network: "", networkName: "",
  };

  for (const key of ["genre", "provider", "keyword", "company", "network"]) {
    const value = positiveInteger(source[key] ?? source[`${key}Id`]);
    filters[key] = value ?? "";
  }
  const year = positiveInteger(source.year);
  filters.year = year && year >= 1900 && year <= 2100 ? year : "";
  const decade = positiveInteger(source.decade);
  filters.decade = decade && decade >= 1900 && decade <= 2100 && decade % 10 === 0 ? decade : "";
  filters.sort = SORTS_BY_TYPE[mediaType].has(source.sort) ? source.sort : "popularity.desc";
  const minRate = Number(source.minRate);
  filters.minRate = Number.isFinite(minRate) && minRate > 0 && minRate <= 10 ? minRate : "";
  const lang = cleanText(source.lang, 2).toLowerCase();
  filters.lang = /^[a-z]{2}$/.test(lang) ? lang : "";
  const country = cleanText(source.country, 2).toUpperCase();
  filters.country = /^[A-Z]{2}$/.test(country) ? country : "";
  filters.runtime = ["short", "medium", "long"].includes(source.runtime) ? source.runtime : "";
  filters.cert = cleanText(source.cert, 12);
  filters.hideWatched = source.hideWatched === true;
  filters.hideListed = source.hideListed === true;
  filters.keywordName = cleanText(source.keywordName);
  filters.companyName = cleanText(source.companyName);
  filters.networkName = cleanText(source.networkName);
  if (!filters.keyword) filters.keywordName = "";
  if (!filters.company) filters.companyName = "";
  if (!filters.network) filters.networkName = "";

  return Object.freeze(filters);
}

function normalizePageResult(result, mediaType) {
  const rawItems = Array.isArray(result) ? result : (Array.isArray(result?.items) ? result.items : []);
  const items = [];
  for (const item of rawItems) {
    const id = positiveInteger(item?.id);
    if (!id || typeof item !== "object") continue;
    items.push(Object.freeze({ ...item, id, media_type: item.media_type === "tv" || item.media_type === "movie" ? item.media_type : mediaType }));
  }
  const totalPages = positiveInteger(result?.totalPages ?? result?.total_pages) ?? 1;
  const totalResults = Number(result?.totalResults ?? result?.total_results);
  return {
    items,
    totalPages,
    totalResults: Number.isFinite(totalResults) && totalResults >= 0 ? Math.floor(totalResults) : null,
  };
}

/**
 * Máquina de estados de Filmes/Séries.
 *
 * Estados: idle, loading, refreshing, loading-more, ready, empty, error.
 * Trocar filtro/ordenação invalida qualquer página antiga; "Mostrar mais"
 * duplicado reaproveita a mesma promessa; erro ao paginar preserva os itens
 * já exibidos e permite repetir exatamente a página que falhou.
 */
export function createBrowseStateMachine({
  type = "movie",
  initialFilters = {},
  fetchPage,
  onChange = () => {},
} = {}) {
  if (typeof fetchPage !== "function") throw new TypeError("fetchPage é obrigatório");
  const mediaType = type === "tv" ? "tv" : "movie";
  const gate = createRequestGate();
  let filters = normalizeBrowseFilters(mediaType, initialFilters);
  let status = "idle";
  let items = [];
  let page = 0;
  let totalPages = 0;
  let totalResults = null;
  let error = null;
  let failedPage = null;
  let failedReason = null;
  let pending = null;

  function snapshot() {
    return Object.freeze({
      type: mediaType,
      status,
      filters,
      items: Object.freeze([...items]),
      page,
      totalPages,
      totalResults,
      hasMore: page > 0 && page < totalPages,
      error,
      failedPage,
      failedReason,
      isLoading: status === "loading" || status === "refreshing" || status === "loading-more",
      canLoadMore: status === "ready" && page < totalPages,
      canRetry: status === "error" && failedPage != null,
    });
  }

  function emit() {
    const state = snapshot();
    onChange(state);
    return state;
  }

  function mergeItems(nextItems, append) {
    const seen = new Set(append ? items.map(item => `${item.media_type}:${item.id}`) : []);
    const merged = append ? [...items] : [];
    for (const item of nextItems) {
      const key = `${item.media_type}:${item.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
    return merged;
  }

  function load(targetPage, reason) {
    const token = gate.begin(`${mediaType}:${targetPage}:${JSON.stringify(filters)}`);
    status = reason === "more" ? "loading-more" : (reason === "refresh" && items.length ? "refreshing" : "loading");
    error = null;
    emit();

    const promise = (async () => {
      try {
        const result = await gate.run(token, signal => fetchPage({
          type: mediaType,
          filters,
          page: targetPage,
          reason,
          signal,
        }));
        if (result.stale) return snapshot();

        const normalized = normalizePageResult(result.value, mediaType);
        items = mergeItems(normalized.items, reason === "more");
        page = targetPage;
        totalPages = Math.max(normalized.totalPages, targetPage);
        totalResults = normalized.totalResults;
        failedPage = null;
        failedReason = null;
        status = items.length ? "ready" : "empty";
        return emit();
      } catch (caught) {
        if (!gate.isCurrent(token)) return snapshot();
        error = caught instanceof Error ? caught : new Error("Não foi possível carregar.");
        failedPage = targetPage;
        failedReason = reason;
        status = "error";
        return emit();
      } finally {
        if (pending?.token === token) pending = null;
      }
    })();

    pending = { token, promise, page: targetPage, reason };
    return promise;
  }

  function loadInitial() {
    if (pending && (pending.reason === "initial" || pending.reason === "filters")) return pending.promise;
    items = [];
    page = 0;
    totalPages = 0;
    totalResults = null;
    return load(1, "initial");
  }

  function setFilters(patch = {}, { load: shouldLoad = true } = {}) {
    filters = normalizeBrowseFilters(mediaType, { ...filters, ...patch });
    gate.invalidate();
    pending = null;
    items = [];
    page = 0;
    totalPages = 0;
    totalResults = null;
    error = null;
    failedPage = null;
    failedReason = null;
    status = "idle";
    emit();
    return shouldLoad ? load(1, "filters") : Promise.resolve(snapshot());
  }

  function resetFilters(options = {}) {
    return setFilters(normalizeBrowseFilters(mediaType, {}), options);
  }

  function refresh() {
    if (pending?.reason === "refresh") return pending.promise;
    return load(1, "refresh");
  }

  function loadMore() {
    if (pending?.reason === "more") return pending.promise;
    if (status !== "ready" || page >= totalPages) return Promise.resolve(snapshot());
    return load(page + 1, "more");
  }

  function retry() {
    if (status !== "error" || failedPage == null) return Promise.resolve(snapshot());
    const reason = failedReason === "more" ? "more" : (failedReason === "refresh" ? "refresh" : "initial");
    return load(failedPage, reason);
  }

  function cancel() {
    gate.invalidate();
    pending = null;
    if (status === "loading" || status === "refreshing" || status === "loading-more") {
      status = items.length ? "ready" : "idle";
      emit();
    }
    return snapshot();
  }

  return Object.freeze({
    getState: snapshot,
    loadInitial,
    setFilters,
    resetFilters,
    refresh,
    loadMore,
    retry,
    cancel,
    dispose: cancel,
  });
}
