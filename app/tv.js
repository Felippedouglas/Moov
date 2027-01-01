/* Moov TV — catálogo de filmes e séries (TMDB).
   Home com destaque e fileiras, pesquisa, categorias e filtros,
   detalhes, elenco, temporadas, coleções e Minha lista.
   Compartilha a paleta do Moov Music (preto/vermelho). */
(function () {
"use strict";
const TMDB_KEY = "8a0653d369c40f80cfee77e628301587";
const API = "https://api.themoviedb.org/3";
/* Economia de dados do aparelho/navegador ou conexão muito lenta:
   imagens menores e nada de baixar destaques sozinho. */
const dataSaver = () => { try { const c = navigator.connection;
  return Boolean((c && (c.saveData || c.effectiveType === "slow-2g" || c.effectiveType === "2g"))
    || window.matchMedia?.("(prefers-reduced-data: reduce)").matches); } catch { return false; } };
const IMG_SAVER = { original: "w780", w1280: "w780", w780: "w500", w500: "w342", w342: "w185", w300: "w185", w185: "w92" };
const IMG = (p, size) => { const path = String(p || ""); let sz = /^[a-z0-9]+$/i.test(size || "") ? size : "w500";
  if (dataSaver() && IMG_SAVER[sz]) sz = IMG_SAVER[sz];
  return /^\/[A-Za-z0-9._\/-]+$/.test(path) && !path.includes("..") ? `https://image.tmdb.org/t/p/${sz}${path}` : ""; };
const imgAttrs = (path, widths, sizes) => {
  const usable = [...new Set(widths)].filter(Boolean);
  const src = IMG(path, usable[Math.min(1, usable.length - 1)] || "w342");
  if (!src || dataSaver() || usable.length < 2) return `src="${src}"`;
  const srcset = usable.map(w => `${IMG(path, w)} ${w.slice(1)}w`).join(", ");
  return `src="${src}" srcset="${srcset}" sizes="${sizes}"`;
};
const screen = document.getElementById("moov-tv-screen");
if (!screen) return;

/* ---------- utilidades ---------- */
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
/* Só URLs https de links externos (dados vêm de APIs de terceiros). */
const safeUrl = u => { try { const raw = String(u || ""); if (!raw || raw.length > 2048) return ""; const x = new URL(raw); return x.protocol === "https:" && !x.username && !x.password ? x.href : ""; } catch { return ""; } };
const safeId = v => encodeURIComponent(String(v || "").trim());
/* IDs/tipos vindos de API, backup ou mensagens nunca entram crus em
   atributo, URL ou chave: tipo só movie/tv e id inteiro positivo. */
const validMediaType = t => (t === "movie" || t === "tv" ? t : "");
const validTmdbId = v => { const n = Number(v); return Number.isSafeInteger(n) && n > 0 ? n : 0; };
const openKey = (type, id) => { const t = validMediaType(type), n = validTmdbId(id); return t && n ? t + ":" + n : ""; };
const parseOpenKey = v => { const [t, id] = String(v || "").split(":"); return openKey(t, id) ? { type: t, id: Number(id) } : null; };
const validImdbId = v => (/^(tt|nm)\d{5,12}$/.test(String(v || "")) ? String(v) : "");
const validTrailerKey = v => (/^[A-Za-z0-9_-]{6,20}$/.test(String(v || "")) ? String(v) : "");
/* Célula de planilha: aspas escapadas e neutraliza fórmula (=,+,-,@ no início). */
const csvCell = v => { const t = String(v ?? ""); return '"' + (/^[=+\-@\t\r]/.test(t) ? "'" + t : t).replace(/"/g, '""') + '"'; };
const title = m => m.title || m.name || "Sem título";
const year = m => (m.release_date || m.first_air_date || "").slice(0, 4);
const typeOf = m => validMediaType(m?.media_type) || (m?.title ? "movie" : "tv");
const fmtDate = d => d ? new Date(d + "T12:00:00").toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" }) : "";
const fmtRuntime = min => min ? `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, "0")}min`.replace(/^0h /, "") : "";
const stars = v => v ? "★ " + Number(v).toFixed(1) : "★ —";
const cache = new Map();
let cardStateCache = null;
const invalidateCardState = () => { cardStateCache = null; };
const inflight = new Map();
async function tmdb(path) {
  if (cache.has(path)) { const hit = cache.get(path); cache.delete(path); cache.set(path, hit); return hit; }
  if (inflight.has(path)) return inflight.get(path);
  const sep = path.includes("?") ? "&" : "?";
  const request = (async () => {
    let lastError = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), 15000) : null;
      try {
        const proxy = window.MOOV_BACKEND?.tmdbProxyUrl || "";
        const url = proxy
          ? `${proxy}/api/tmdb${path}${sep}language=pt-BR`
          : `${API}${path}${sep}api_key=${TMDB_KEY}&language=pt-BR`;
        const r = await fetch(url, { ...(controller ? { signal: controller.signal } : {}),
          credentials: "omit", referrerPolicy: "no-referrer" });
        if (!r.ok) throw new Error("TMDB " + r.status);
        const text = await r.text();
        if (text.length > 8 * 1024 * 1024) throw new Error("TMDB resposta grande demais");
        const data = JSON.parse(text);
        cache.set(path, data);
        while (cache.size > 120) cache.delete(cache.keys().next().value);
        return data;
      } catch (error) {
        lastError = error;
        const status = Number(String(error?.message || "").replace(/\D/g, ""));
        if (attempt === 1 || (status >= 400 && status < 500)) break;
        await new Promise(resolve => setTimeout(resolve, 600));
      } finally { if (timer) clearTimeout(timer); }
    }
    throw lastError || new Error("TMDB indisponível");
  })();
  inflight.set(path, request);
  try { return await request; } finally { inflight.delete(path); }
}
/* Sanitizadores puros (app/shared/sanitizers.js): item corrompido ou
   importado nunca quebra a tela nem entra cru no DOM. Sem o módulo,
   o comportamento anterior é mantido. */
function sanitizeStored(key, value) {
  const data = window.MOOV_TV_DATA;
  if (!data) return value;
  try {
    const media = {
      "moov-tv-list": {}, "moov-tv-hidden": {}, "moov-tv-viewed": {}, "moov-tv-watched": { watched: true },
      "moov-tv-reminders": { reminder: true },
    };
    if (key in media) return data.sanitizeMediaCollection(value, media[key]).value;
    const maps = {
      "moov-tv-ratings": "sanitizeRatings", "moov-tv-notes": "sanitizeNotes",
      "moov-tv-tags": "sanitizeTags", "moov-tv-priorities": "sanitizePriorities",
      "moov-tv-episode-progress": "sanitizeEpisodeProgress",
    };
    if (maps[key]) return data[maps[key]](value).value;
    if (key === "moov-tv-recent") return data.sanitizeRecentSearches(value).value;
    if (key === "moov-tv-liked-channels") return data.sanitizeLikedChannels(value).value;
    if (key === "moov-tv-custom-lists") return data.sanitizeCustomLists(value).value;
  } catch { return value; }
  return value;
}
const store = {
  /* Dado local corrompido ou de formato antigo nunca pode quebrar a tela:
     se o tipo guardado não combina com o esperado, volta o padrão. */
  get(k, fallback) {
    try {
      const value = JSON.parse(localStorage.getItem(k));
      if (value == null) return fallback;
      if (Array.isArray(fallback)) {
        if (!Array.isArray(value)) return fallback;
        return sanitizeStored(k, value);
      }
      if (fallback && typeof fallback === "object")
        return value && typeof value === "object" && !Array.isArray(value)
          ? sanitizeStored(k, value) : fallback;
      return typeof value === typeof fallback ? value : fallback;
    } catch { return fallback; }
  },
  set(k, v) {
    if (["moov-tv-list", "moov-tv-watched", "moov-tv-hidden"].includes(k)) invalidateCardState();
    if (k === "moov-tv-list") window.__moovScheduleListSync?.();
    try { localStorage.setItem(k, JSON.stringify(v)); return true; }
    catch {
      /* Sem espaço (ou armazenamento bloqueado), avisar em vez de perder a
         alteração em silêncio; no máximo um aviso a cada 30 segundos. */
      const now = Date.now();
      if (now - (store._warnedAt || 0) > 30000) {
        store._warnedAt = now;
        try { toast("Armazenamento cheio ou indisponível: esta alteração pode não ficar salva. Exporte um backup e libere espaço."); } catch {}
      }
      return false;
    }
  }
};
const myList = () => store.get("moov-tv-list", []);
const inList = (id, type) => myList().some(x => x.id === id && x.type === type);
function toggleList(item) {
  const list = myList();
  const i = list.findIndex(x => x.id === item.id && x.type === item.type);
  if (i >= 0) list.splice(i, 1); else list.unshift(item);
  store.set("moov-tv-list", list);
  return i < 0;
}
/* Minha lista na conta: logado, sincroniza com o servidor (a lista
   local segue valendo deslogado e offline). A mescla e o isolamento
   por conta moram em app/shared/tv-list-sync.js; aqui só o gatilho:
   entrar na conta, mexer na lista, abrir a página da lista e voltar
   a conexão. Falha de rede não apaga nada: tenta de novo depois. */
const LIST_SYNC_KEY = "moov-tv-list-sync-v1";
let listSyncTimer = null, listSyncInflight = null, listSyncApplying = false;
let listSyncUserId = null, listSyncLastAt = 0;
function scheduleListSync(delay = 800) {
  if (listSyncApplying) return;
  clearTimeout(listSyncTimer);
  listSyncTimer = setTimeout(() => { void runListSync(); }, delay);
}
window.__moovScheduleListSync = () => scheduleListSync();
async function runListSync() {
  const session = authSession();
  const client = window.MOOV_BACKEND?.tvList;
  if (!session || !client) return;
  if (listSyncInflight) { scheduleListSync(1200); return; }
  const userId = session.userId;
  listSyncInflight = (async () => {
    try {
      const marker = store.get(LIST_SYNC_KEY, null);
      const result = await client.sync({ local: myList(), marker });
      if (authSession()?.userId !== userId) return;
      listSyncApplying = true;
      try {
        store.set("moov-tv-list", result.list);
        store.set(LIST_SYNC_KEY, result.marker);
      } finally { listSyncApplying = false; }
      listSyncLastAt = Date.now();
      refreshListBadge();
      if (!screen.hidden && currentRoute?.name === "list") listPage(false);
    } catch { /* offline ou sessão vencida: lista local intacta */ }
  })();
  try { await listSyncInflight; } finally { listSyncInflight = null; }
}
function maybeSyncListOnSession() {
  const userId = authSession()?.userId || null;
  if (userId === listSyncUserId) return;
  listSyncUserId = userId;
  if (userId) scheduleListSync(150);
}
window.addEventListener("online", () => scheduleListSync(300));
const recentViewed = () => store.get("moov-tv-viewed", []);
const watched = () => store.get("moov-tv-watched", []);
const isWatched = (id,type) => watched().some(x=>x.id===id&&x.type===type);
const watchedItem = (id,type) => watched().find(x=>x.id===id&&x.type===type);
const todayKey = () => { const d=new Date(); return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"); };
const personalNotes = () => store.get("moov-tv-notes", {});
const personalTags = () => store.get("moov-tv-tags", {});
const tagsOf = (id,type) => personalTags()[type+":"+id] || [];
const personalRating = (id,type) => store.get("moov-tv-ratings",{})[type+":"+id]||0;
const priorities = () => store.get("moov-tv-priorities", {});
const spoilerFree = () => store.get("moov-tv-spoiler-free", false) === true;
const epOnlyUnwatched = () => store.get("moov-tv-ep-unwatched", false) === true;
const prefersReducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
const scrollBehavior = () => prefersReducedMotion() ? "auto" : "smooth";
/* Pagina de Mensagens aberta (fora da tela do TV), se houver. */
const msgPageEl = () => document.getElementById("moov-messages-page");
const profilePageEl = () => document.getElementById("moov-profile-page");
const priorityOf = (id,type) => priorities()[type+":"+id] || "";
const PRIORITY_LABEL = { alta: "Prioridade alta", media: "Prioridade média", baixa: "Prioridade baixa" };
const episodeProgress = () => store.get("moov-tv-episode-progress", {});
const watchedEpisodes = showId => new Set(episodeProgress()[showId] || []);
function setEpisodeWatched(showId, season, episode, on) {
  const all = episodeProgress(); const set = new Set(all[showId] || []);
  const key = season + ":" + episode;
  if (on) set.add(key); else set.delete(key);
  if (set.size) all[showId] = [...set]; else delete all[showId];
  store.set("moov-tv-episode-progress", all); return set;
}
const seriesMeta = () => store.get("moov-tv-series-meta", {});
function rememberSeries(d) {
  const all = seriesMeta();
  all[d.id] = { id: d.id, title: title(d), poster: d.poster_path || null,
    year: year(d), rate: d.vote_average || null, at: Date.now() };
  store.set("moov-tv-series-meta", all);
}
const favPeople = () => store.get("moov-tv-fav-people", []);
const isFavPerson = id => favPeople().some(x => x.id === id);
function toggleFavPerson(person) {
  const list = favPeople(); const i = list.findIndex(x => x.id === person.id);
  if (i >= 0) list.splice(i, 1); else list.unshift(person);
  store.set("moov-tv-fav-people", list); return i < 0;
}
const FILTER_PRESET_FIELDS = ["genre", "year", "sort", "minRate", "provider", "providerName", "lang", "decade", "runtime", "country", "cert", "hideWatched", "hideListed"];
const cleanFilterPreset = x => {
  if (!x || typeof x.name !== "string" || !x.filters || typeof x.filters !== "object") return null;
  const name = x.name.trim().replace(/\s+/g, " ").slice(0, 40);
  if (!name) return null;
  const filters = {};
  for (const k of FILTER_PRESET_FIELDS) filters[k] = (k === "hideWatched" || k === "hideListed") ? x.filters[k] === true : String(x.filters[k] ?? "").slice(0, 80);
  return { name, filters };
};
const filterPresets = type => { const l = store.get("moov-tv-filter-presets-" + type, []); return Array.isArray(l) ? l.map(cleanFilterPreset).filter(Boolean).slice(0, 8) : []; };
const saveFilterPresets = (type, list) => store.set("moov-tv-filter-presets-" + type, list.map(cleanFilterPreset).filter(Boolean).slice(0, 8));
const favGenres = () => { const l = store.get("moov-tv-fav-genres", []); return Array.isArray(l) ? l.filter(x => typeof x === "string" && /^(movie|tv):\d+$/.test(x)) : []; };
const isFavGenre = key => favGenres().includes(key);
function toggleFavGenre(key) { const l = favGenres(); const i = l.indexOf(key); if (i >= 0) l.splice(i, 1); else l.push(key); store.set("moov-tv-fav-genres", l); return i < 0; }
const HOME_ROWS = [["top10","Top 10"],["popular-movies","Filmes populares"],["popular-tv","Séries populares"],["now-playing","Em cartaz"],["on-air","Séries no ar"],["upcoming","Estreias em breve"],["airing-today","Episódios de hoje"],["recent","Vistos recentemente"],["my-list","Minha lista"],["watched","Já vistos"],["fav-people","Pessoas favoritas"],["reminders","Estreias que você acompanha"],["continue","Continue sua série"],["for-you","Recomendado para você"],["because","Porque você viu…"],["top-movies","Filmes mais bem avaliados"],["top-tv","Séries mais bem avaliadas"],["action","Ação"],["comedy","Comédia"],["drama","Drama"],["scifi","Ficção científica"],["animation","Animação"],["docs","Documentários"]];
const hiddenHomeRows = () => { const l = store.get("moov-tv-home-hidden", []); const valid = new Set(HOME_ROWS.map(r => r[0])); return Array.isArray(l) ? [...new Set(l.filter(x => valid.has(x)))] : []; };
const isHomeRowHidden = key => hiddenHomeRows().includes(key);
const homeRowAttrs = key => ` data-home-row="${key}"${isHomeRowHidden(key) ? ' class="tv-section is-home-hidden"' : ' class="tv-section"'}`;
const homeRowOrder = () => { const l = store.get("moov-tv-home-order", []); const valid = new Set(HOME_ROWS.map(r => r[0])); const saved = Array.isArray(l) ? [...new Set(l.filter(x => valid.has(x)))] : []; return [...saved, ...HOME_ROWS.map(r => r[0]).filter(k => !saved.includes(k))]; };
const orderedHomeRows = () => { const byKey = new Map(HOME_ROWS); return homeRowOrder().map(k => [k, byKey.get(k)]); };
const hiddenTitles = () => store.get("moov-tv-hidden", []);
const isHiddenTitle = (id,type) => hiddenTitles().some(x=>x.id===id&&x.type===type);
function toggleHiddenTitle(item){const l=hiddenTitles();const i=l.findIndex(x=>x.id===item.id&&x.type===item.type);if(i>=0)l.splice(i,1);else l.unshift(item);store.set("moov-tv-hidden",l);return i<0;}
/* Um retrato por renderização: cartões consultam Sets, sem reler e
   interpretar o armazenamento local dezenas de vezes por fileira. */
function cardState() {
  if (!cardStateCache) {
    const keyOf = x => x.type + ":" + x.id;
    cardStateCache = {
      list: new Set(myList().map(keyOf)),
      watched: new Set(watched().map(keyOf)),
      hidden: new Set(hiddenTitles().map(keyOf))
    };
  }
  return cardStateCache;
}
/* Comparacao removida: limpa a escolha antiga guardada no aparelho. */
try { localStorage.removeItem("moov-tv-compare"); } catch {}
const customLists = () => { const l = store.get("moov-tv-custom-lists", []); return Array.isArray(l) ? l.filter(x => x && x.id && typeof x.name === "string" && Array.isArray(x.items)).slice(0, 30) : []; };
const inCustomList = (listId, id, type) => customLists().some(l => l.id === listId && l.items.some(x => x.id === id && x.type === type));
function saveCustomLists(lists) { store.set("moov-tv-custom-lists", lists.slice(0, 30)); }
function createCustomList(name, item) {
  const clean = String(name || "").trim().replace(/\s+/g, " ").slice(0, 48);
  if (!clean) return null;
  const lists = customLists();
  if (lists.some(l => l.name.toLowerCase() === clean.toLowerCase())) return null;
  const list = { id: "l" + Date.now().toString(36), name: clean, items: item ? [item] : [] };
  lists.unshift(list); saveCustomLists(lists); return list;
}
function toggleCustomListItem(listId, item) {
  const lists = customLists(); const list = lists.find(l => l.id === listId);
  if (!list) return false;
  const i = list.items.findIndex(x => x.id === item.id && x.type === item.type);
  if (i >= 0) list.items.splice(i, 1); else list.items.unshift(item);
  saveCustomLists(lists); return i < 0;
}
const reminders = () => store.get("moov-tv-reminders", []);
/* Avisos de lançamento: escolha por título (notify no lembrete) e
   preferência geral. Sem servidor de push, o aviso é disparado com o
   Moov aberto ou ao abrir depois da estreia — nunca prometido com o
   app fechado. Permissão só é pedida quando a pessoa ativa um aviso. */
const notifyEnabled = () => store.get("moov-tv-notify-enabled", true) !== false;
const notifyPermission = () => typeof Notification === "undefined" ? "unsupported" : Notification.permission;
async function requestNotifyPermission() {
  if (typeof Notification === "undefined") return "unsupported";
  if (Notification.permission !== "default") return Notification.permission;
  try { return await Notification.requestPermission(); } catch { return Notification.permission; }
}
function setReminderNotify(id, type, on) {
  const list = reminders();
  const item = list.find(x => x.id === id && x.type === type);
  if (!item) return false;
  item.notify = !!on;
  store.set("moov-tv-reminders", list);
  return true;
}
const notifiedReleases = () => store.get("moov-tv-notified", []);
function checkReleaseNotifications() {
  if (!notifyEnabled()) return 0;
  const today = todayKey();
  const done = new Set(notifiedReleases());
  let sent = 0;
  for (const r of reminders()) {
    if (!r.notify || !/^\d{4}-\d{2}-\d{2}$/.test(r.date || "")) continue;
    const age = daysUntil(r.date);
    if (age === null || age > 0 || age < -30) continue;
    const key = r.type + ":" + r.id + ":" + r.date;
    if (done.has(key)) continue;
    done.add(key); sent++;
    const bodyText = r.type === "tv" ? "Novo episódio já disponível no catálogo." : "Já estreou — veja os detalhes no Moov TV.";
    if (notifyPermission() === "granted") {
      try { new Notification("Estreia: " + r.title, { body: bodyText, tag: "moov-tv-" + key }); }
      catch { toast("Estreia: " + r.title); }
    } else {
      toast("Estreia: " + r.title);
    }
  }
  if (sent) store.set("moov-tv-notified", [...done].slice(-200));
  return sent;
}
const daysUntil = d => { if(!d) return null; const a=new Date(); a.setHours(12,0,0,0); return Math.round((new Date(d+"T12:00:00")-a)/86400000); };
const whenLabel = d => { const n=daysUntil(d); if(n===null) return ""; if(n<0) return "já estreou"; if(n===0) return "estreia hoje"; if(n===1) return "estreia amanhã"; return "em "+n+" dias"; };
function markViewed(item) {
  const list = [item, ...recentViewed().filter(x => !(x.id === item.id && x.type === item.type))].slice(0, 20);
  store.set("moov-tv-viewed", list);
}
let toastTimer = null;
function closeTvModal(modal) {
  if (!modal) return;
  const back = modal._returnFocus;
  modal.remove();
  if (back && document.contains(back)) back.focus({ preventScroll: true });
}
function toast(msg) { window.MoovUI?.toast?.(msg); }
function refreshListBadge() {
  const tab = screen.querySelector('[data-nav="list"]');
  if (!tab) return;
  const n = myList().length;
  tab.innerHTML = "Minha lista" + (n ? `<span class="tv-count">${n}</span>` : "");
}
const storedCard = m => card({ id: m.id, media_type: m.type, title: m.type === "movie" ? m.title : undefined,
  name: m.type === "tv" ? m.title : undefined, poster_path: m.poster, release_date: m.year, vote_average: m.rate }, { typeBadge: true, showHidden: true });

/* ---------- estilos (paleta Moov: preto/vermelho) ---------- */
const css = `
#moov-tv-screen{--g:clamp(18px,4vw,56px);--red:#e60914;background:#0a0a0a;color:#f5f5f5;font-family:inherit;-webkit-font-smoothing:antialiased}
#moov-tv-screen *{box-sizing:border-box}
#moov-tv-screen img{max-width:100%}
.tv-scroll{padding-bottom:env(safe-area-inset-bottom,0px)}
.tv-top{padding-left:max(var(--g),env(safe-area-inset-left,0px));padding-right:max(var(--g),env(safe-area-inset-right,0px))}
@media (pointer:coarse){.tv-tab,.tv-chip,.tv-btn{min-height:44px}.tv-tab{display:inline-flex;align-items:center}}
/* Fundo opaco proprio do TV em toda a area: a transicao de
   pagina nunca revela o Music montado atras. */
.tv-scroll{height:100%;overflow-y:auto;overflow-x:hidden;background:#0a0a0a;scrollbar-width:thin;scrollbar-color:#3a3a3a transparent}
#tv-body{min-height:100%;background:#0a0a0a}
.tv-has-overlay .tv-scroll{overflow:hidden}
.tv-modal,.tv-lightbox,.tv-help{overscroll-behavior:contain}
.tv-top{position:sticky;top:0;z-index:30;display:flex;align-items:center;gap:4px;padding:10px var(--g);background:rgba(10,10,10,.88);backdrop-filter:blur(18px) saturate(1.3);border-bottom:1px solid rgba(255,255,255,.08)}
.tv-brand{font-size:20px;font-weight:800;letter-spacing:-.03em;margin-right:18px;white-space:nowrap}.tv-brand b{color:var(--red)}
.tv-tab{background:none;border:0;color:#bdbdbd;font:inherit;font-size:14px;font-weight:700;padding:8px 13px;border-radius:999px;cursor:pointer;white-space:nowrap;transition:background .18s,color .18s}
.tv-tab:hover{color:#fff;background:var(--moov-btn-bg)}.tv-tab.is-active{color:#fff;background:var(--moov-btn-primary-bg)}
.tv-searchbox{display:flex;align-items:center;gap:8px;background:var(--moov-input-bg,#1a1a1a);border:1px solid var(--moov-input-border,rgba(255,255,255,.16));border-radius:999px;padding:0 14px;width:min(320px,38vw);transition:border-color .18s,box-shadow .18s}
.tv-searchbox:focus-within{border-color:rgba(255,255,255,.55);box-shadow:0 0 0 3px rgba(255,255,255,.12)}
.tv-searchbox input{flex:1;min-width:0;background:none;border:0;border-radius:0;box-shadow:none;outline:0;color:#fff;font:inherit;font-size:14px;padding:9px 0;-webkit-appearance:none;appearance:none}
.tv-searchbox input::-webkit-search-cancel-button,.tv-searchbox input::-webkit-search-decoration{-webkit-appearance:none;appearance:none;display:none}
.tv-searchbox input::placeholder{color:#8a8a8a}.tv-searchbox svg{flex:none;opacity:.75}
/* Entrada da pagina so desliza, sem fade: opacity aqui
   deixava o fundo transparente durante a transicao e o
   Music aparecia atras por alguns milissegundos. */
.tv-main{padding-bottom:80px;background:#0a0a0a;animation:tvIn .3s ease both}@keyframes tvIn{from{transform:translateY(8px)}to{transform:none}}
.tv-hero{position:relative;min-height:min(68vh,600px);display:flex;align-items:flex-end;overflow:hidden;background:#111}
.tv-hero-bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:center 20%}
.tv-hero::after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,rgba(10,10,10,.95),rgba(10,10,10,.55) 52%,rgba(10,10,10,.05) 82%),linear-gradient(0deg,#0a0a0a 1%,transparent 46%)}
.tv-hero-body{position:relative;z-index:2;padding:48px var(--g) 56px;max-width:720px}
.tv-kicker{display:inline-block;color:#fff;background:var(--red);font-size:11px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;padding:6px 11px;border-radius:6px}
.tv-hero h1{font-size:clamp(36px,5.4vw,64px);line-height:1;letter-spacing:-.03em;margin:16px 0 12px;font-weight:800;text-wrap:balance}
.tv-meta{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;color:#e8e8e8;font-size:14px;font-weight:700}.tv-meta .tv-rate{color:#ffc531}
.tv-overview{color:#d4d4d4;font-size:15.5px;line-height:1.65;margin:14px 0 22px;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;max-width:600px}
.tv-actions{display:flex;flex-wrap:wrap;gap:10px}
.tv-btn{display:inline-flex;align-items:center;gap:8px;border:0;border-radius:999px;padding:12px 24px;font:inherit;font-size:14.5px;font-weight:700;cursor:pointer;transition:background .18s,transform .18s}
.tv-btn-primary{background:var(--moov-btn-primary-bg);color:#fff}.tv-btn-primary:hover{background:var(--moov-btn-primary-bg-hover);transform:translateY(-1px)}
.tv-btn-ghost{background:var(--moov-btn-bg-hover-soft);color:#fff}.tv-btn-ghost:hover{background:var(--moov-btn-bg-strong)}
.tv-dots{position:absolute;z-index:3;right:var(--g);bottom:34px;display:flex;gap:7px}
.tv-dot{width:8px;height:8px;border-radius:999px;border:0;background:rgba(255,255,255,.4);cursor:pointer;padding:0;transition:width .25s,background .25s}
.tv-dot.is-active{width:26px;background:var(--red)}
.tv-section{padding:30px var(--g) 2px}
.tv-section-head{display:flex;align-items:center;gap:12px;margin-bottom:14px}
.tv-section-head::before{content:"";width:4px;height:22px;border-radius:4px;background:var(--red);flex:none}
.tv-section-head h2,.tv-section-head h1{font-size:clamp(18px,2vw,23px);letter-spacing:-.02em;margin:0}
.tv-top nav{display:contents}
.tv-skip{position:fixed;left:max(12px,env(safe-area-inset-left,0px));top:calc(var(--moov-global-bar-h,64px) + 8px);z-index:60;background:var(--red);color:#fff;border:0;border-radius:999px;padding:10px 18px;font-weight:800;cursor:pointer;opacity:0;visibility:hidden;pointer-events:none;transform:translateY(-12px);transition:opacity .15s,transform .15s,visibility .15s}
.tv-skip:focus-visible{opacity:1;visibility:visible;pointer-events:auto;transform:none}
.tv-hero-empty{display:flex;align-items:center;justify-content:center;text-align:center;padding:32px var(--g)}
.tv-hero-empty .tv-error{max-width:520px}
.tv-section-head span{color:#8a8a8a;font-size:13px}
.tv-row-wrap{position:relative}
.tv-row{display:flex;align-items:flex-start;gap:14px;overflow-x:auto;padding:4px 2px 14px;scrollbar-width:none;scroll-snap-type:x proximity}
.tv-row::-webkit-scrollbar{display:none}
.tv-arrow{position:absolute;top:36%;z-index:5;width:40px;height:40px;border-radius:50%;border:1px solid rgba(255,255,255,.16);background:rgba(16,16,16,.9);color:#fff;font-size:20px;cursor:pointer;display:grid;place-items:center;opacity:0;transition:opacity .18s,background .18s}
.tv-row-wrap:hover .tv-arrow,.tv-row-wrap:focus-within .tv-arrow{opacity:1}.tv-arrow:hover{background:var(--red)}
.tv-arrow-prev{left:-6px}.tv-arrow-next{right:-6px}
.tv-card{flex:0 0 160px;width:160px;min-width:160px;max-width:160px;scroll-snap-align:start;background:none;border:0;padding:0;text-align:left;color:inherit;font:inherit;cursor:pointer;border-radius:14px}
.tv-card:focus-visible,.tv-tab:focus-visible,.tv-btn:focus-visible,.tv-chip:focus-visible{outline:2px solid var(--red);outline-offset:3px}
.tv-poster{position:relative;width:100%;border-radius:13px;overflow:hidden;aspect-ratio:2/3;background:#1c1c1c;border:1px solid rgba(255,255,255,.08);transition:transform .22s,border-color .22s,box-shadow .22s}
.tv-card:hover .tv-poster{transform:translateY(-4px);border-color:rgba(230,9,20,.6);box-shadow:0 16px 34px rgba(0,0,0,.55)}
.tv-poster img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.tv-poster-fallback{position:absolute;inset:0;display:grid;place-items:center;padding:16px;text-align:center;color:#bbb;font-weight:700;background:linear-gradient(150deg,#262626,#141414)}
.tv-badge{position:absolute;top:8px;left:8px;background:rgba(0,0,0,.8);color:#ffc531;font-size:11.5px;font-weight:800;padding:4px 7px;border-radius:7px}
.tv-badge-type{left:auto;right:8px;color:#fff;text-transform:uppercase;letter-spacing:.05em}
.tv-card-title{display:block;font-weight:700;font-size:14px;line-height:1.35;margin:10px 2px 2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tv-card-sub{display:block;color:#8a8a8a;font-size:12.5px;margin:0 2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tv-rank{flex:0 0 auto;display:flex;align-items:flex-end;padding-left:6px}
.tv-rank-num{font-size:104px;line-height:.78;font-weight:900;letter-spacing:-.06em;color:transparent;-webkit-text-stroke:3px #454545;margin-right:-14px}
.tv-rank .tv-card{flex-basis:142px;width:142px;min-width:142px;max-width:142px;position:relative;z-index:1}
.tv-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(158px,1fr));gap:24px 16px;padding:10px var(--g)}
.tv-grid .tv-card{flex:none;width:100%!important;min-width:0!important;max-width:none!important}
.tv-page-head{padding:36px var(--g) 6px}
.tv-page-head h1{font-size:clamp(30px,3.6vw,44px);letter-spacing:-.03em;margin:0 0 8px}
.tv-page-head p{color:#a3a3a3;margin:0;font-size:15px}
.tv-filters{display:flex;flex-wrap:wrap;gap:10px;padding:20px var(--g) 4px}
.tv-filters select{background:var(--moov-input-bg,#1a1a1a);color:#fff;border:1px solid var(--moov-input-border,rgba(255,255,255,.16));border-radius:999px;padding:10px 15px;font:inherit;font-size:13.5px;outline:0;cursor:pointer}
.tv-chips{display:flex;flex-wrap:wrap;gap:9px}
.tv-radio-inline{display:contents}
.tv-chip{background:var(--moov-btn-surface-low);color:#e6e6e6;border:1px solid var(--moov-btn-border);border-radius:999px;padding:8px 15px;font:inherit;font-size:13.5px;font-weight:700;cursor:pointer;transition:.18s}
.tv-chip:hover{border-color:rgba(255,255,255,.4);color:#fff}.tv-chip.is-active{background:var(--moov-btn-primary-bg);border-color:var(--red);color:#fff}
.tv-genres{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:16px;padding:8px var(--g) 14px}
.tv-genre{position:relative;height:128px;border:0;border-radius:16px;overflow:hidden;cursor:pointer;padding:0;text-align:left;color:#fff;font:inherit;background:#1c1c1c}
.tv-genre img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;transition:transform .35s}
.tv-genre:hover img{transform:scale(1.06)}
.tv-genre::after{content:"";position:absolute;inset:0;background:linear-gradient(0deg,rgba(0,0,0,.9),rgba(0,0,0,.15) 68%)}
.tv-genre span{position:absolute;z-index:2;left:18px;bottom:14px;font-size:20px;font-weight:800}
.tv-genre small{position:absolute;z-index:2;left:18px;bottom:42px;color:#ff8f96;font-weight:700;font-size:11px;letter-spacing:.12em;text-transform:uppercase}
.tv-detail-hero{position:relative;overflow:hidden;background:#111}
.tv-detail-hero .tv-hero-bg{object-position:center 18%}
.tv-detail-hero::after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,rgba(10,10,10,.96),rgba(10,10,10,.58) 56%,rgba(10,10,10,.12)),linear-gradient(0deg,#0a0a0a 1%,transparent 46%)}
.tv-detail-head{position:relative;z-index:2;display:flex;gap:clamp(20px,3vw,38px);align-items:flex-end;padding:28px var(--g) 36px}
.tv-detail-poster{width:clamp(150px,19vw,218px);aspect-ratio:2/3;object-fit:cover;border-radius:16px;border:1px solid rgba(255,255,255,.16);box-shadow:0 24px 52px rgba(0,0,0,.65);flex:none}
.tv-detail-info{min-width:0}.tv-detail-info h1{font-size:clamp(32px,4.6vw,56px);line-height:1.02;letter-spacing:-.03em;margin:12px 0 10px;text-wrap:balance}
.tv-tagline{color:#c9c9c9;font-style:italic;font-size:15.5px;margin:0 0 14px}
.tv-score{display:inline-grid;place-items:center;width:54px;height:54px;border-radius:50%;font-weight:800;font-size:14.5px;color:#fff;background:conic-gradient(var(--red) calc(var(--p)*1%),#2c2c2c 0);position:relative;flex:none}
.tv-score::before{content:"";position:absolute;inset:5px;border-radius:50%;background:#141414}.tv-score span{position:relative;z-index:1}
.tv-facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(185px,1fr));gap:12px;padding:4px var(--g)}
.tv-fact{background:#151515;border:1px solid rgba(255,255,255,.07);border-radius:14px;padding:15px 17px}
.tv-fact small{display:block;color:#8a8a8a;font-size:11px;font-weight:800;letter-spacing:.11em;text-transform:uppercase;margin-bottom:6px}
.tv-fact strong{font-size:15px;line-height:1.45;font-weight:700}
.tv-prose{padding:2px var(--g);color:#dcdcdc;font-size:15.5px;line-height:1.7;max-width:920px;margin:0}
.tv-about{padding:6px var(--g) 40px;max-width:920px}.tv-about h2{font-size:clamp(19px,2.2vw,24px);margin:34px 0 10px;letter-spacing:-.02em}.tv-about h2:first-child{margin-top:6px}.tv-about p,.tv-about li{color:#d4d4d4;font-size:15.5px;line-height:1.7}.tv-about ul{margin:8px 0;padding-left:22px}.tv-about .tv-about-card{background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.09);border-radius:16px;padding:18px 20px;margin:14px 0}.tv-about .tv-about-card h3{margin:0 0 6px;font-size:17px}.tv-about .tv-about-card p{margin:0}.tv-about-links{display:flex;flex-wrap:wrap;gap:10px;margin-top:18px}
/* 3.181.0: responsivo total + aviso de cookies */
.tv-grid .tv-card{width:100%;min-width:0;max-width:none}

/* 3.185.0: site público sem login; Perfil/Mensagens exigem conta */
.tv-auth{max-width:520px;margin:48px auto;padding:28px;border:1px solid rgba(255,255,255,.12);border-radius:20px;background:rgba(255,255,255,.04)}
.tv-auth h1{margin:0 0 10px;font-size:30px;font-weight:800}
.tv-auth p{color:rgba(255,255,255,.75);line-height:1.55;font-weight:400}
.tv-auth form{display:grid;gap:12px;margin:18px 0}
.tv-auth label{display:grid;gap:6px;font-weight:700}
.tv-auth input{min-height:46px;border-radius:var(--moov-input-radius,12px);border:1px solid var(--moov-input-border,rgba(255,255,255,.16));background:var(--moov-input-bg,#1a1a1a);color:#fff;padding:0 16px;font:inherit}
.tv-auth input:disabled{opacity:.55}
.tv-auth .tv-auth-actions{display:flex;flex-wrap:wrap;gap:10px}
.tv-auth-note{font-size:14px}
@media(max-width:560px){.tv-auth{margin:20px 4px;padding:20px}.tv-auth h1{font-size:25px}.tv-auth-actions .tv-btn{flex:1 1 100%}}
.tv-cookie{position:absolute;left:50%;transform:translateX(-50%);bottom:18px;z-index:60;width:min(680px,calc(100% - 28px));display:flex;flex-wrap:wrap;align-items:center;gap:12px;background:rgba(22,22,22,.97);border:1px solid rgba(255,255,255,.14);border-radius:16px;padding:14px 16px;box-shadow:0 18px 44px rgba(0,0,0,.6)}
.tv-cookie p{flex:1 1 280px;margin:0;color:#e8e8e8;font-size:14px;line-height:1.55}
.tv-cookie .tv-btn{padding:10px 18px;font-size:14px}
@media(max-width:640px){.tv-cookie{bottom:12px}.tv-cookie .tv-btn{flex:1}.tv-about{padding-bottom:30px}.tv-page-head h1{font-size:clamp(26px,7vw,34px)}}
@media(max-width:480px){.tv-about p,.tv-about li{font-size:15px}.tv-about-links .tv-btn{flex:1 1 100%}.tv-facts{grid-template-columns:1fr 1fr;padding:4px 14px}.tv-top{gap:2px}}
@media(max-width:380px){.tv-grid{grid-template-columns:repeat(2,1fr);gap:18px 10px}.tv-card,.tv-rank .tv-card{flex-basis:176px;width:176px;min-width:176px;max-width:176px}.tv-grid .tv-card{width:100%;min-width:0;max-width:none}}
img,video{max-width:100%}

.tv-person{flex:0 0 128px;text-align:center;background:none;border:0;color:inherit;font:inherit;cursor:pointer;padding:0}
.tv-person img,.tv-person .tv-poster-fallback{width:108px;height:108px;border-radius:50%;object-fit:cover;margin:0 auto;border:2px solid rgba(255,255,255,.12);transition:.22s;display:block}
.tv-person:hover img{border-color:var(--red);transform:scale(1.04)}
.tv-person strong{display:block;margin-top:10px;font-size:13.5px;line-height:1.35}
.tv-person small{color:#8a8a8a;font-size:12px;display:block;margin-top:2px;line-height:1.35}
.tv-season{margin:0 var(--g) 12px;background:#141414;border:1px solid rgba(255,255,255,.08);border-radius:16px;overflow:hidden}
.tv-season-head{width:100%;display:flex;gap:16px;align-items:center;background:none;border:0;color:#fff;font:inherit;text-align:left;padding:14px 18px;cursor:pointer}
.tv-season-head img{width:50px;height:72px;object-fit:cover;border-radius:9px;flex:none;background:#222}
.tv-season-head h3{margin:0 0 4px;font-size:16.5px}.tv-season-head p{margin:0;color:#9a9a9a;font-size:13px;line-height:1.5}
.tv-episodes{display:none;border-top:1px solid rgba(255,255,255,.08)}.tv-season.is-open .tv-episodes{display:block}
.tv-episode{display:flex;gap:16px;padding:14px 18px;border-bottom:1px solid rgba(255,255,255,.05);align-items:flex-start}
.tv-episode:last-child{border-bottom:0}
.tv-episode img{width:148px;aspect-ratio:16/9;object-fit:cover;border-radius:10px;background:#222;flex:none}
.tv-episode h4{margin:2px 0 5px;font-size:14.5px}
.tv-episode p{margin:0;color:#a3a3a3;font-size:13px;line-height:1.55;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.tv-ep-num{color:var(--red);font-weight:800}
.tv-back{display:inline-flex;align-items:center;gap:8px;margin:18px var(--g) 0;background:rgba(255,255,255,.09);border:1px solid rgba(255,255,255,.13);color:#fff;border-radius:999px;padding:8px 17px;font:inherit;font-size:13.5px;font-weight:700;cursor:pointer;position:relative;z-index:3;transition:background .18s}
.tv-back:hover{background:var(--red)}
.tv-player{position:relative;margin:18px var(--g) 4px;aspect-ratio:16/9;max-height:70vh;border-radius:16px;overflow:hidden;background:#000}
.tv-player-close{position:absolute;top:10px;right:10px;z-index:2;width:44px;height:44px;border:1px solid rgba(255,255,255,.25);border-radius:50%;background:var(--moov-btn-on-media-strong);color:#fff;font:inherit;font-size:17px;font-weight:700;cursor:pointer}
.tv-player-close:hover,.tv-player-close:focus-visible{background:var(--moov-btn-primary-bg)}
.tv-modal .tv-player{margin:0 0 14px}
.tv-player iframe{width:100%;height:100%;border:0}
.tv-provider{display:inline-flex;align-items:center;gap:10px;background:#181818;border:1px solid rgba(255,255,255,.09);border-radius:12px;padding:8px 14px 8px 8px;font-weight:700;font-size:13.5px}
.tv-provider img{width:32px;height:32px;border-radius:8px}
button.tv-provider{color:#f5f5f5;cursor:pointer;font:inherit;transition:border-color .18s,transform .18s}
button.tv-provider:hover,button.tv-provider:focus-visible{border-color:#e50914;transform:translateY(-1px)}
.tv-empty,.tv-error{text-align:center;padding:64px 24px;color:#a3a3a3}
.tv-empty h2,.tv-error h2{color:#fff;margin:0 0 10px}
.tv-skeleton{padding:24px var(--g)}
.tv-skel{border-radius:13px;background:linear-gradient(100deg,#191919 40%,#272727 50%,#191919 60%);background-size:200% 100%;animation:tvShine 1.2s infinite}
@keyframes tvShine{to{background-position:-200% 0}}
.tv-loadmore{display:flex;margin:24px auto 0}
.tv-profile{display:flex;gap:clamp(20px,3vw,38px);padding:26px var(--g) 4px;align-items:flex-start;flex-wrap:wrap}
.tv-profile img{width:clamp(165px,21vw,240px);aspect-ratio:2/3;object-fit:cover;border-radius:18px;border:1px solid rgba(255,255,255,.14)}
.tv-profile h1{font-size:clamp(30px,4.2vw,50px);letter-spacing:-.03em;margin:12px 0 10px}
@media(max-width:820px){
 .tv-top{flex-wrap:wrap;row-gap:8px;padding-top:10px;padding-bottom:10px}
 .tv-brand{margin-right:auto}
 .tv-searchbox{order:3;flex:1 1 100%;width:auto}
 .tv-tab{padding:7px 11px;font-size:13.5px}
 .tv-hero{min-height:54vh}.tv-hero-body{padding-bottom:44px}.tv-dots{bottom:20px}
 .tv-overview{font-size:14.5px;-webkit-line-clamp:3}
 .tv-card{flex-basis:124px;width:124px;min-width:124px;max-width:124px}.tv-rank .tv-card{flex-basis:116px;width:116px;min-width:116px;max-width:116px}.tv-rank-num{font-size:76px;-webkit-text-stroke-width:2px}
 .tv-grid{grid-template-columns:repeat(auto-fill,minmax(116px,1fr));gap:20px 12px}
 .tv-genres{grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:12px}.tv-genre{height:104px}
 .tv-detail-head{align-items:flex-start;gap:18px;padding-top:20px}
 .tv-detail-poster{width:118px}.tv-detail-info h1{font-size:28px}
 .tv-episode{gap:12px;padding:12px 14px}.tv-episode img{width:100px}
 .tv-arrow{display:none}
 .tv-facts{grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}
 .tv-profile img{width:150px}
}
@media(max-width:480px){
 .tv-detail-head{flex-direction:column}.tv-detail-poster{width:132px}
 .tv-btn{padding:11px 19px;font-size:14px}
 .tv-section{padding-top:24px}.tv-page-head{padding-top:26px}
}

/* polimento 3.99.0 */
.tv-card{min-height:44px}.tv-tab{min-height:40px}
@media(hover:none){.tv-arrow{display:none}.tv-card:hover .tv-poster{transform:none}}
.tv-grid.tv-compact{grid-template-columns:repeat(auto-fill,minmax(118px,1fr))!important;gap:12px}
.tv-badge-list{left:auto;right:8px;top:auto;bottom:8px;background:var(--red);color:#fff;font-weight:800;width:24px;height:24px;display:grid;place-items:center;border-radius:50%;padding:0}
.tv-poster::after{content:"";position:absolute;inset:auto 0 0;height:45%;background:linear-gradient(transparent,rgba(0,0,0,.45));pointer-events:none}
.tv-section{animation:tvFade .45s ease both}
@keyframes tvFade{from{transform:translateY(10px)}to{transform:none}}
/* 3.103.0: removido bloco antigo que reutilizava .tv-top (cabeçalho) */
@media(prefers-reduced-motion:reduce){.tv-section{animation:none}.tv-card:hover .tv-poster{transform:none}}

@media(max-width:480px){.tv-grid{grid-template-columns:repeat(3,1fr);gap:18px 10px}.tv-card{flex-basis:118px;width:118px;min-width:118px;max-width:118px}.tv-rank-num{font-size:72px}.tv-hero{min-height:52vh}.tv-btn{padding:11px 18px}}
:focus-visible{outline:2px solid #fff;outline-offset:2px}
@media(prefers-reduced-motion:reduce){#moov-tv-screen *{animation:none!important;transition:none!important}}
@media(forced-colors:active){#moov-tv-screen :focus-visible{outline:3px solid Highlight!important;outline-offset:2px}#moov-tv-screen .tv-btn,#moov-tv-screen .tv-chip,#moov-tv-screen .tv-tab,#moov-tv-screen input,#moov-tv-screen select,#moov-tv-screen textarea{border:1px solid ButtonText}#moov-tv-screen .tv-card,#moov-tv-screen .tv-stat,#moov-tv-screen .tv-toast{border:1px solid CanvasText}#moov-tv-screen img{forced-color-adjust:none}#moov-tv-screen .tv-badge,#moov-tv-screen .tv-badge-list{border:1px solid CanvasText}}
/* 3.103.0 */
.tv-provider-groups{display:grid;gap:14px}.tv-provider-group small{display:block;color:#8a8a8a;font-size:11px;font-weight:800;letter-spacing:.11em;text-transform:uppercase;margin-bottom:8px}
.tv-next-ep{display:flex;gap:16px;align-items:center;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.14);border-radius:16px;padding:14px 18px;margin:4px var(--g)}
.tv-next-ep img{width:148px;aspect-ratio:16/9;object-fit:cover;border-radius:10px;background:#222;flex:none}
.tv-next-ep h3{margin:0 0 4px;font-size:16px}.tv-next-ep p{margin:0;color:#c9c9c9;font-size:13.5px;line-height:1.55}
.tv-person-gallery{display:flex;gap:12px;overflow-x:auto;padding:4px var(--g) 14px;scrollbar-width:none}
.tv-person-gallery img{height:210px;aspect-ratio:2/3;object-fit:cover;border-radius:13px;flex:none}
.tv-btn[disabled]{opacity:.55;cursor:wait;transform:none}
@media(max-width:560px){.tv-next-ep{flex-direction:column;align-items:flex-start}.tv-next-ep img{width:100%}}
/* 3.100.0 */
.tv-toast{position:fixed;left:50%;bottom:28px;transform:translate(-50%,16px);z-index:90;background:#1d1d1d;color:#fff;border:1px solid rgba(255,255,255,.16);border-left:4px solid var(--red);border-radius:12px;padding:13px 20px;font-size:14px;font-weight:700;box-shadow:0 18px 44px rgba(0,0,0,.6);opacity:0;pointer-events:none;transition:.25s}
.tv-toast.is-show{opacity:1;transform:translate(-50%,0)}
.tv-top-btn{position:fixed;right:22px;bottom:22px;z-index:80;width:46px;height:46px;border-radius:50%;border:1px solid rgba(255,255,255,.2);background:var(--moov-btn-on-media-solid);color:#fff;font-size:19px;cursor:pointer;opacity:0;pointer-events:none;transition:.22s}
.tv-top-btn.is-show{opacity:1;pointer-events:auto}.tv-top-btn:hover{background:var(--moov-btn-primary-bg)}
.tv-list-tools{display:flex;flex-wrap:wrap;gap:10px;align-items:center;padding:18px var(--g) 2px}
.tv-list-tools select{background:var(--moov-input-bg,#1a1a1a);color:#fff;border:1px solid var(--moov-input-border,rgba(255,255,255,.16));border-radius:999px;padding:9px 14px;font:inherit;font-size:13.5px}
.tv-bars{margin:0 var(--g) 22px;display:grid;gap:8px;max-width:640px}.tv-bar-row{display:grid;grid-template-columns:110px 1fr 36px;align-items:center;gap:10px;font-size:13px;color:#ccc}.tv-bar-track{height:10px;background:#222;border-radius:999px;overflow:hidden}.tv-bar-fill{height:100%;background:var(--red);border-radius:999px;min-width:2px}
.tv-stats{display:flex;gap:10px;flex-wrap:wrap;margin:0 var(--g) 18px}.tv-stat{background:#161616;border:1px solid #262626;border-radius:14px;padding:12px 16px}.tv-stat b{display:block;font-size:20px;color:#fff}.tv-stat span{color:#aaa;font-size:12px}.tv-list-search{background:#161616;border:1px solid #333;border-radius:999px;color:#fff;padding:9px 14px;font:inherit}.tv-clear{background:none;border:0;color:#ff8f96;font:inherit;font-size:13px;font-weight:700;cursor:pointer;padding:6px 4px}
.tv-toggle{display:inline-flex;align-items:center;gap:8px;color:#d4d4d4;font-size:13.5px;cursor:pointer;padding:8px 4px}.tv-toggle input{width:18px;height:18px;accent-color:#e50914;cursor:pointer}
.tv-clear:hover{color:#fff;text-decoration:underline}
.tv-agenda-notify{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:0 var(--g) 14px}
.tv-agenda-notify small{color:#b8b8b8;font-size:13px;flex:1 1 260px}
.tv-reminder-wrap{flex:0 0 min(340px,86vw);display:flex;flex-direction:column;gap:8px}
.tv-reminder-wrap .tv-reminder{flex:1;width:100%}
.tv-notify-toggle{min-height:44px;border-radius:999px;border:1px solid #333;background:var(--moov-btn-surface-low);color:#fff;font:inherit;font-weight:700;padding:10px 16px;cursor:pointer;display:inline-flex;align-items:center;gap:8px}
.tv-notify-toggle[aria-pressed="true"]{background:var(--moov-btn-primary-bg);border-color:var(--red)}
.tv-reminder{flex:0 0 auto;display:flex;gap:12px;align-items:center;background:#161616;border:1px solid #2a2a2a;border-radius:14px;padding:10px;min-width:250px;color:#fff;text-align:left;cursor:pointer}.tv-reminder img{width:52px;height:78px;object-fit:cover;border-radius:8px}.tv-reminder small{display:block;color:#ffb3b8;font-weight:700;margin-top:4px}.tv-count{background:var(--red);color:#fff;border-radius:999px;font-size:11px;font-weight:800;padding:1px 7px;margin-left:6px;vertical-align:2px}
.tv-hero-progress{position:absolute;left:0;bottom:0;height:3px;background:var(--red);z-index:4;width:0}
.tv-section-head .tv-clear{margin-left:auto}
.tv-meta .tv-badge{position:static}
.tv-badge-watched{top:auto;bottom:8px;left:8px;background:rgba(20,90,40,.92);color:#fff}
/* 3.106.0: ações rápidas nos cards + nota pessoal */
.tv-card{position:relative}
.tv-card-main{display:block;width:100%;background:none;border:0;padding:0;text-align:left;color:inherit;font:inherit;cursor:pointer;border-radius:14px}
.tv-card-main:focus-visible{outline:2px solid var(--red);outline-offset:3px}
.tv-quick{position:absolute;left:8px;right:8px;bottom:44px;z-index:3;display:flex;gap:6px;opacity:0;transform:translateY(6px);transition:opacity .18s,transform .18s;pointer-events:none}
.tv-card:hover .tv-quick,.tv-card:focus-within .tv-quick{opacity:1;transform:none;pointer-events:auto}
@media(hover:none){.tv-quick{opacity:1;transform:none;pointer-events:auto}}
.tv-quick button{flex:1;min-height:36px;border:1px solid rgba(255,255,255,.22);border-radius:999px;background:var(--moov-btn-on-media-solid);color:#fff;font:inherit;font-size:12px;font-weight:700;cursor:pointer;padding:7px 8px;backdrop-filter:blur(8px)}
.tv-quick button:hover{border-color:var(--red)}
.tv-quick button.is-on{background:var(--moov-btn-primary-bg);border-color:var(--red)}
.tv-tags-label{color:#a3a3a3;font-size:13.5px;font-weight:700}
.tv-studio-chip{display:inline-flex;align-items:center;gap:9px;padding:7px 15px 7px 9px}.tv-studio-chip img{height:22px;max-width:64px;object-fit:contain;background:var(--moov-btn-logo-plate);border-radius:6px;padding:3px 5px}
/* 3.108.0: progresso de episódios, temas exploráveis, pessoas favoritas */
.tv-progress{height:6px;border-radius:999px;background:#2a2a2a;overflow:hidden;margin-top:10px;max-width:520px}
.tv-progress-fill{height:100%;background:var(--red);border-radius:999px;transition:width .3s}
.tv-season-tools{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:0 18px 14px}
.tv-season-tools .tv-progress{flex:1;min-width:140px;margin-top:0}
.tv-ep-check{flex:none;width:38px;height:38px;border-radius:50%;border:1px solid rgba(255,255,255,.22);background:#1c1c1c;color:#9a9a9a;font-size:16px;font-weight:800;cursor:pointer;align-self:center}
.tv-ep-check:hover{border-color:var(--red);color:#fff}
.tv-ep-check.is-on{background:#145a28;border-color:#145a28;color:#fff}
.tv-episode.is-watched h4,.tv-episode.is-watched p{opacity:.62}
.tv-episode.is-spoiler-hidden img,.tv-episode.is-spoiler-hidden .tv-ep-overview{filter:blur(7px);user-select:none}
.tv-episode.is-spoiler-hidden .tv-ep-overview{pointer-events:none}
.tv-spoiler-reveal{margin-top:8px}
.tv-spoiler-tools{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 var(--g) 14px}
.tv-spoiler-tools small{color:#9a9a9a;font-size:12.5px}
.tv-active-filter{display:inline-flex;align-items:center;gap:8px;background:rgba(230,9,20,.16);border:1px solid rgba(230,9,20,.5);color:#fff;border-radius:999px;padding:8px 14px;font-size:13.5px;font-weight:700}
.tv-active-filter button{background:none;border:0;color:#fff;font:inherit;font-weight:800;cursor:pointer;padding:0 2px}
/* 3.108.0: continuar séries, galeria ampliável, links externos */
.tv-continue{flex:0 0 300px;scroll-snap-align:start;display:flex;gap:14px;align-items:center;text-align:left;background:linear-gradient(120deg,rgba(230,9,20,.14),#151515 62%);border:1px solid rgba(230,9,20,.32);border-radius:16px;padding:14px;color:#fff;font:inherit;cursor:pointer;transition:border-color .18s,transform .18s}
.tv-continue:hover{border-color:var(--red);transform:translateY(-3px)}
.tv-continue img{width:62px;aspect-ratio:2/3;object-fit:cover;border-radius:10px;background:#222;flex:none}
.tv-continue div{min-width:0;flex:1}
.tv-continue strong{display:block;font-size:15px;line-height:1.35;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tv-continue small{display:block;color:#bdbdbd;font-size:12.5px;margin-top:3px}
.tv-continue .tv-progress{max-width:none}
.tv-ext-links{display:flex;flex-wrap:wrap;gap:9px}
.tv-ext-links a{display:inline-flex;align-items:center;gap:7px;background:#1c1c1c;border:1px solid rgba(255,255,255,.14);color:#fff;text-decoration:none;border-radius:999px;padding:9px 16px;font-size:13.5px;font-weight:700}
.tv-ext-links a:hover{border-color:var(--red)}
.tv-person-gallery button{flex:none;border:0;background:none;padding:0;cursor:zoom-in;border-radius:13px}
.tv-person-gallery button img{display:block}
.tv-lightbox{position:fixed;inset:0;z-index:120;background:rgba(0,0,0,.92);display:grid;place-items:center;padding:24px;cursor:zoom-out}
.tv-lightbox img{max-width:min(1100px,96vw);max-height:88vh;border-radius:14px;box-shadow:0 30px 80px rgba(0,0,0,.7);cursor:zoom-in;touch-action:none;user-select:none;-webkit-user-drag:none}.tv-lightbox img.is-zoomed{cursor:grab}.tv-lightbox img.is-zoomed:active{cursor:grabbing}
.tv-lightbox span,.tv-lightbox-close{position:absolute;top:18px;right:22px;color:#fff;font-size:26px;font-weight:800;background:none;border:0;cursor:pointer;min-width:44px;min-height:44px}
.tv-lightbox-nav{position:absolute;top:50%;transform:translateY(-50%);color:#fff;font-size:34px;font-weight:800;background:rgba(20,20,20,.65);border:1px solid rgba(255,255,255,.25);border-radius:999px;cursor:pointer;width:52px;height:52px;display:grid;place-items:center}
.tv-lightbox-nav:hover{border-color:var(--red)}
.tv-lightbox-prev{left:16px}.tv-lightbox-next{right:16px}
.tv-lightbox .tv-lightbox-count{position:absolute;top:auto;right:auto;bottom:18px;left:50%;transform:translateX(-50%);color:#fff;font-size:14px;font-weight:700;background:rgba(20,20,20,.65);border-radius:999px;padding:6px 14px}
@media(max-width:560px){.tv-lightbox{padding:12px}.tv-lightbox-nav{width:44px;height:44px;font-size:28px}.tv-lightbox-prev{left:8px}.tv-lightbox-next{right:8px}}
@media(max-width:560px){.tv-continue{flex-basis:262px}}

/* 3.131.0: revisão visual completa */
.tv-person{position:relative;flex:0 0 128px}
.tv-person .tv-poster-fallback{position:static;width:108px;height:108px;border-radius:50%;margin:0 auto;padding:14px;font-size:12.5px;line-height:1.3;overflow:hidden}
.tv-reminder{max-width:min(340px,86vw);font:inherit}
.tv-reminder strong{display:block;line-height:1.35;overflow-wrap:anywhere}
.tv-reminder img{flex:none;background:#222}
.tv-section-head{flex-wrap:wrap}
.tv-section-head h2{min-width:0}
.tv-filters select{max-width:100%}
.tv-toast{max-width:calc(100vw - 32px);text-align:center}
.tv-hero-body{min-width:0;width:100%}
.tv-actions .tv-btn{max-width:100%}
.tv-detail-info{min-width:0;flex:1}
.tv-episode>div{min-width:0}
.tv-season-head>div{min-width:0}
.tv-profile>div{min-width:0}
img.tv-img-broken{opacity:0}
@media(max-width:820px){
 .tv-top{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch}
 .tv-top::-webkit-scrollbar{display:none}
 .tv-brand{margin-right:8px;flex:none}
 .tv-tab{flex:none}
 .tv-searchbox{order:0;flex:0 0 190px;width:190px;margin-left:auto}
 .tv-dots{right:var(--g);bottom:16px}
 .tv-hero-body{padding-bottom:52px}
}
@media(max-width:560px){
 .tv-searchbox{flex-basis:150px;width:150px}
 .tv-filters{flex-wrap:nowrap;overflow-x:auto;padding-bottom:10px;scrollbar-width:none}
 .tv-filters::-webkit-scrollbar{display:none}
 .tv-filters select,.tv-filters .tv-toggle,.tv-filters .tv-active-filter,.tv-filters .tv-clear{flex:none}
 .tv-list-tools{flex-wrap:nowrap;overflow-x:auto;padding-bottom:10px;scrollbar-width:none}
 .tv-list-tools::-webkit-scrollbar{display:none}
 .tv-list-tools>*{flex:none}
 .tv-detail-head{flex-direction:row;align-items:flex-end}
 .tv-detail-poster{width:104px}
 .tv-detail-info h1{font-size:24px}
 .tv-facts{grid-template-columns:1fr 1fr}
 .tv-episode img{width:88px}
 .tv-bar-row{grid-template-columns:84px 1fr 32px}
 .tv-genres{grid-template-columns:1fr 1fr}
 .tv-profile img{width:120px}
 .tv-person{flex-basis:112px}
 .tv-person img,.tv-person .tv-poster-fallback{width:92px;height:92px}
 .tv-continue{flex-basis:min(300px,86vw)}
 .tv-top-btn{right:14px;bottom:14px}
}
.tv-diary-list{display:grid;gap:8px;max-width:780px;margin-top:16px}
.tv-diary-item{display:flex;align-items:center;justify-content:space-between;gap:16px;width:100%;background:#151515;border:1px solid rgba(255,255,255,.08);border-radius:12px;color:#fff;font:inherit;text-align:left;padding:12px 16px;cursor:pointer}
.tv-diary-item:hover{border-color:rgba(230,9,20,.55)}
.tv-diary-item span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:700}
.tv-diary-item small{flex:none;color:#9a9a9a}
.tv-help{position:fixed;inset:0;z-index:130;background:rgba(0,0,0,.78);backdrop-filter:blur(6px);display:grid;place-items:center;padding:20px}
.tv-help-card{position:relative;width:100%;max-width:440px;background:#171717;border:1px solid rgba(255,255,255,.14);border-radius:20px;padding:28px;box-shadow:0 30px 80px rgba(0,0,0,.7)}
.tv-help-card h2{margin:0 0 16px;font-size:22px}
.tv-help-card p{color:#c9c9c9;line-height:1.6;margin:0 0 11px}
.tv-help-card kbd{background:#262626;border:1px solid rgba(255,255,255,.18);border-bottom-width:2px;border-radius:6px;padding:2px 8px;font:inherit;font-weight:700;color:#fff}
.tv-help-close{position:absolute;top:12px;right:12px;width:36px;height:36px;border-radius:50%;border:1px solid rgba(255,255,255,.16);background:var(--moov-btn-bg);color:#fff;font:inherit;cursor:pointer}
.tv-help-close:hover{background:var(--moov-btn-primary-bg)}
.tv-watched-date{color:#7ee2a0;font-weight:700;margin:0 0 14px}
.tv-tag-filters{padding-top:6px}
.tv-quick{bottom:54px}
.tv-row>.tv-rank:nth-child(10) .tv-rank-num{font-size:82px;letter-spacing:-.09em}
.tv-skeleton{overflow:hidden}
.tv-section-head span{min-width:0;overflow-wrap:anywhere}
.tv-reminder>div{min-width:0}
@media(hover:none){.tv-quick{position:static;margin-top:8px;opacity:1;transform:none;pointer-events:auto}.tv-quick button{min-height:40px}}
@media(max-width:560px){
 .tv-row>.tv-rank:nth-child(10) .tv-rank-num{font-size:58px}
 .tv-help-card{padding:22px}
}

.tv-card-title{font-size:14.5px}
.tv-badge{backdrop-filter:blur(6px)}
.tv-row{scroll-padding-left:2px}
.tv-genre:focus-visible,.tv-person:focus-visible,.tv-reminder:focus-visible,.tv-continue:focus-visible{outline:2px solid var(--red);outline-offset:3px}
/* 3.134.0: títulos ocultos + revisão visual */
.tv-hidden-list{display:grid;gap:8px;max-width:780px}
.tv-hidden-item{display:flex;align-items:center;gap:14px;background:#151515;border:1px solid rgba(255,255,255,.08);border-radius:14px;padding:10px 14px}
.tv-hidden-item img{width:40px;aspect-ratio:2/3;object-fit:cover;border-radius:7px;background:#222;flex:none}
.tv-hidden-item>div{min-width:0;flex:1}
.tv-hidden-item strong{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tv-hidden-item small{color:#9a9a9a}
.tv-hidden-item .tv-chip{flex:none}
/* 3.169.0: busca e restauração em massa dos títulos ocultos + revisão visual */
.tv-hidden-tools{display:flex;flex-wrap:wrap;align-items:center;gap:10px;max-width:780px;margin:0 0 12px}
.tv-hidden-search{flex:1 1 220px;min-width:0}
.tv-hidden-search input{width:100%;box-sizing:border-box;background:var(--moov-input-bg,#1a1a1a);border:1px solid var(--moov-input-border,rgba(255,255,255,.16));border-radius:999px;color:#fff;padding:10px 16px;font:inherit;min-height:42px}
.tv-hidden-search input::placeholder{color:#8a8a8a}
.tv-hidden-count{color:#9a9a9a;font-size:.9em;white-space:nowrap}
.tv-hidden-all{flex:none}
.tv-hidden-all:hover,.tv-hidden-all:focus-visible{border-color:#e50914;color:#fff}
.tv-hidden-item[hidden]{display:none}
.tv-hidden-empty{max-width:780px;color:#9a9a9a;background:#151515;border:1px dashed rgba(255,255,255,.16);border-radius:14px;padding:16px}
@media(max-width:560px){.tv-hidden-search{flex-basis:100%}.tv-hidden-all{min-height:42px}}
.tv-hero-body{padding-right:calc(var(--g) + 90px)}
.tv-detail-info .tv-actions{row-gap:10px}
.tv-section-head h2{overflow-wrap:anywhere}
@media(max-width:560px){.tv-hero-body{padding-right:var(--g)}.tv-hidden-item{align-items:flex-start}.tv-hidden-item .tv-chip{padding:8px 11px}}

/* 3.135.0: revisão visual — títulos legíveis sem desalinhar */
.tv-card-title{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;white-space:normal;min-height:2.7em}
.tv-person strong{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:2.7em}
.tv-person small{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tv-watched-date{margin-top:14px}
.tv-actions .tv-btn{min-height:44px}
.tv-season-head h3{overflow-wrap:anywhere}
.tv-episode h4{overflow-wrap:anywhere}
@media(max-width:560px){.tv-card-title{font-size:13.5px}.tv-actions .tv-btn{padding:11px 18px}}

/* 3.136.0: revisão visual + Ver tudo nas fileiras */
.tv-see-all{margin-left:auto;flex:none;background:none;border:1px solid rgba(255,255,255,.18);color:#fff;border-radius:999px;padding:7px 14px;font:inherit;font-size:13px;font-weight:700;cursor:pointer;transition:.18s}
.tv-see-all:hover,.tv-see-all:focus-visible{border-color:var(--red);background:rgba(230,9,20,.16)}
.tv-section-head .tv-clear+.tv-see-all{margin-left:0}
.tv-genre span{right:16px;line-height:1.15;overflow-wrap:anywhere}
.tv-fact strong{overflow-wrap:anywhere}
.tv-provider{min-height:48px}.tv-provider img{flex:none;background:#222;object-fit:cover}
.tv-empty p,.tv-error p{max-width:520px;margin:0 auto;line-height:1.6}
.tv-chip{max-width:100%;overflow-wrap:anywhere;text-align:left}
.tv-meta>span{min-width:0}
@media(max-width:560px){.tv-see-all{padding:7px 12px}.tv-section-head{gap:8px}}

/* 3.137.0: Agenda navegável + revisão visual */
.tv-agenda-jump{display:flex;gap:9px;flex-wrap:wrap;padding:2px var(--g) 6px}
.tv-agenda-jump .tv-chip{flex:none}
.tv-agenda-tools{display:flex;flex-wrap:wrap;gap:6px 16px;align-items:center;margin:-6px 0 12px}
.tv-agenda-tools .tv-clear{padding:6px 0}
.tv-reminder{flex:0 0 min(320px,86vw);width:min(320px,86vw)}
.tv-reminder strong{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.tv-anchor{scroll-margin-top:76px}
.tv-bars-wide .tv-bar-row{grid-template-columns:150px 1fr 36px}
.tv-stats .tv-stat{min-width:118px}
@media(max-width:560px){
 .tv-agenda-jump{flex-wrap:nowrap;overflow-x:auto;padding-bottom:10px;scrollbar-width:none}
 .tv-agenda-jump::-webkit-scrollbar{display:none}
 .tv-bars-wide .tv-bar-row{grid-template-columns:104px 1fr 30px}
 .tv-stats .tv-stat{flex:1 1 42%;min-width:0}
 .tv-anchor{scroll-margin-top:64px}
}

/* 3.138.0: busca ordenável + filtro de categorias + revisão visual */
.tv-search-toolbar{display:flex;flex-wrap:wrap;gap:10px;align-items:center;padding:14px var(--g) 2px}
.tv-search-toolbar .tv-chips{flex:1 1 auto}
.tv-search-sort{display:inline-flex;align-items:center;gap:9px;margin-left:auto;color:#a3a3a3;font-size:13px;font-weight:700}
.tv-search-sort select{background:var(--moov-input-bg,#1a1a1a);color:#fff;border:1px solid var(--moov-input-border,rgba(255,255,255,.16));border-radius:999px;padding:9px 14px;font:inherit;font-size:13.5px;outline:0;cursor:pointer;min-height:40px}
.tv-search-count{padding:16px var(--g) 0;color:#a3a3a3;font-size:13.5px}
.tv-search-count strong{color:#fff}
.tv-genre-filter{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:18px var(--g) 2px}
.tv-genre-filter .tv-searchbox{width:min(420px,100%)}
.tv-genre-filter small{color:#8a8a8a;font-size:13px}
.tv-genre[hidden],.tv-genre-section[hidden]{display:none!important}
.tv-genre-empty{margin:8px var(--g) 20px}
/* 3.139.0: Top 10 hoje/semana + revisão visual */
.tv-period-toggle{display:inline-flex;margin-left:auto;background:var(--moov-btn-surface-low);border:1px solid var(--moov-btn-border);border-radius:999px;padding:3px;flex:none}
.tv-period-toggle button{background:none;border:0;color:#bdbdbd;font:inherit;font-size:13px;font-weight:700;padding:7px 16px;border-radius:999px;cursor:pointer;min-height:34px;transition:background .18s,color .18s}
.tv-period-toggle button:hover{color:#fff}
.tv-period-toggle button.is-active{background:var(--moov-btn-primary-bg);color:#fff}
.tv-period-toggle button:focus-visible{outline:2px solid #fff;outline-offset:2px}
.tv-rank-num{padding-bottom:68px}
@media(hover:none){.tv-rank-num{padding-bottom:116px}}
@media(max-width:560px){.tv-period-toggle{margin-left:0}.tv-period-toggle button{padding:7px 14px}}
@media(max-width:560px){
 .tv-search-toolbar{flex-wrap:wrap;overflow:visible}
 .tv-search-sort{margin-left:0;width:100%;justify-content:space-between}
 .tv-search-sort select{flex:1}
 .tv-genre-filter .tv-searchbox{width:100%}
}
/* 3.140.0: ordenações novas + revisão visual dos filtros */
.tv-filters select{flex:1 1 158px;min-width:0;max-width:230px;min-height:42px;text-overflow:ellipsis}
.tv-list-tools #tv-count{flex:1 1 auto;min-width:0}
.tv-loadmore{min-height:46px;min-width:min(260px,calc(100% - 2*var(--g)));justify-content:center}
.tv-loadmore[hidden]{display:none!important}
.tv-loadmore:disabled{opacity:.65;cursor:wait}
@media(max-width:560px){
 .tv-filters select{flex:0 0 auto;max-width:78vw}
 .tv-list-tools #tv-count{flex:none}
}
/* 3.141.0: fileiras com setas inteligentes + revisão visual */
.tv-row-wrap::before,.tv-row-wrap::after{content:"";position:absolute;top:0;bottom:14px;width:44px;z-index:4;pointer-events:none;opacity:0;transition:opacity .2s}
.tv-row-wrap::before{left:0;background:linear-gradient(90deg,#0a0a0a,transparent)}
.tv-row-wrap::after{right:0;background:linear-gradient(-90deg,#0a0a0a,transparent)}
.tv-row-wrap.can-prev::before,.tv-row-wrap.can-next::after{opacity:1}
.tv-arrow.is-off{opacity:0!important;pointer-events:none}
.tv-arrow:focus-visible{opacity:1;outline:2px solid #fff;outline-offset:2px}
.tv-row-wrap.is-scrollable @media(hover:none){.tv-row-wrap::before,.tv-row-wrap::after{display:none}}
/* 3.142.0: índice de seções nos detalhes + revisão visual */
.tv-detail-jump{display:flex;gap:9px;flex-wrap:wrap;padding:18px var(--g) 2px}
.tv-detail-jump .tv-chip{flex:none;min-height:38px}
.tv-detail-jump .tv-chip:hover{border-color:rgba(230,9,20,.65);color:#fff}
.tv-detail-jump .tv-chip:focus-visible{outline:2px solid var(--red);outline-offset:2px}
@media(max-width:560px){
 .tv-detail-jump{flex-wrap:nowrap;overflow-x:auto;padding-bottom:10px;scrollbar-width:none}
 .tv-detail-jump::-webkit-scrollbar{display:none}
}
/* 3.143.0: filmografia da pessoa + revisão visual */
.tv-filmo-tools{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:2px var(--g) 14px}
.tv-filmo-tools .tv-searchbox{flex:1 1 260px;max-width:460px;min-height:42px}
.tv-filmo-tools select{background:var(--moov-input-bg,#1a1a1a);color:#fff;border:1px solid var(--moov-input-border,rgba(255,255,255,.16));border-radius:999px;padding:9px 14px;font:inherit;font-size:13.5px;outline:0;cursor:pointer;min-height:42px}
.tv-filmo-tools select:focus-visible,.tv-filmo-tools .tv-searchbox:focus-within{outline:2px solid var(--red);outline-offset:2px}
.tv-filmo-tools .tv-chip{min-height:40px}
.tv-person-gallery{scroll-snap-type:x proximity}
.tv-person-gallery img{scroll-snap-align:start;border:1px solid rgba(255,255,255,.1)}
.tv-profile>img{box-shadow:0 18px 44px rgba(0,0,0,.5)}
@media(max-width:560px){
 .tv-filmo-tools{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;padding-bottom:10px}
 .tv-filmo-tools::-webkit-scrollbar{display:none}
 .tv-filmo-tools .tv-searchbox{flex:0 0 min(240px,72vw)}
 .tv-filmo-tools select,.tv-filmo-tools .tv-chip{flex:none}
 .tv-person-gallery img{height:170px}
}
/* 3.144.0: agenda filtrável + revisão visual */
.tv-agenda-filter{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:10px var(--g) 4px}
.tv-agenda-filter .tv-searchbox{flex:1 1 260px;max-width:460px;min-height:42px}
.tv-agenda-filter .tv-chip{min-height:40px;flex:none}
.tv-agenda-filter .tv-chip.is-on{background:var(--moov-btn-primary-bg);border-color:var(--red);color:#fff}
.tv-agenda-filter .tv-chip:focus-visible,.tv-agenda-filter .tv-searchbox:focus-within{outline:2px solid var(--red);outline-offset:2px}
.tv-agenda-count{color:#aaa;font-size:13px;margin-left:auto}
.tv-agenda-filter>.tv-chips,.tv-filmo-tools>#tv-filmo-tabs{flex:none;flex-wrap:nowrap}
.tv-agenda-empty{margin:18px var(--g);padding:26px;border:1px dashed rgba(255,255,255,.18);border-radius:16px;text-align:center;color:#bbb}
.tv-agenda-empty strong{display:block;color:#fff;font-size:17px;margin-bottom:6px}
@media(max-width:560px){
 .tv-agenda-filter{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;padding-bottom:10px}
 .tv-agenda-filter::-webkit-scrollbar{display:none}
 .tv-agenda-filter .tv-searchbox{flex:0 0 min(240px,72vw)}
 .tv-agenda-count{flex:none;margin-left:2px}
}
/* 3.145.0: pesquisa — contadores, limpar e recentes */
.tv-search-clear{flex:none;width:30px;height:30px;border:0;border-radius:50%;background:var(--moov-btn-bg-hover-soft);color:#fff;font:inherit;font-size:15px;line-height:1;cursor:pointer;display:grid;place-items:center}
.tv-search-clear:hover{background:var(--moov-btn-primary-bg)}
.tv-search-clear[hidden]{display:none}
.tv-search-clear:focus-visible,.tv-recent-x:focus-visible,.tv-search-toolbar .tv-chip:focus-visible{outline:2px solid var(--red);outline-offset:2px}
.tv-tab-count{display:inline-block;min-width:22px;margin-left:6px;padding:1px 6px;border-radius:999px;background:var(--moov-btn-bg-hover);font-size:11px;font-weight:800;text-align:center;vertical-align:1px}
.tv-chip.is-active .tv-tab-count{background:rgba(0,0,0,.28)}
.tv-recent-wrap{display:inline-flex;align-items:center;max-width:100%;background:#181818;border:1px solid rgba(255,255,255,.14);border-radius:999px;overflow:hidden}
.tv-recent-wrap .tv-chip{border:0;background:none;border-radius:0;max-width:min(320px,72vw);overflow:hidden;text-overflow:ellipsis}
.tv-recent-x{flex:none;width:34px;align-self:stretch;border:0;border-left:1px solid rgba(255,255,255,.1);background:none;color:#aaa;font:inherit;font-size:15px;cursor:pointer}
.tv-recent-x:hover{background:var(--red);color:#fff}
.tv-search-toolbar .tv-chip{min-height:40px}
@media(max-width:560px){
 .tv-search-toolbar .tv-chips{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;padding-bottom:6px;max-width:100%}
 .tv-search-toolbar .tv-chips::-webkit-scrollbar{display:none}
 .tv-search-toolbar .tv-chip{flex:none}
}
/* 3.146.0: perfil — ritmo, sequência e melhores avaliados + revisão visual */
.tv-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(118px,1fr))}
.tv-stats .tv-stat{min-width:0}
/* 3.147.0: Minha lista — contagem, limpar filtros e revisão visual */
.tv-list-count{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;padding:14px var(--g) 0;color:#a8a8a8;font-size:13.5px}
.tv-list-count b{color:#fff}
.tv-list-count .tv-clear{min-height:36px}
.tv-list-tools .tv-chip,.tv-list-tools select{min-height:40px}
.tv-list-tools .tv-list-search{min-height:40px;flex:1 1 180px;min-width:150px}
.tv-list-tools .tv-list-search:focus-visible,.tv-list-tools select:focus-visible,.tv-list-count .tv-clear:focus-visible{outline:2px solid var(--red);outline-offset:2px}
@media(max-width:760px){
 .tv-list-tools .tv-list-search{flex:none;width:210px}
 .tv-list-count{padding-top:10px}
}
/* 3.148.0: destaque da home — setas, pausar rotação e revisão visual */
.tv-hero-nav{position:absolute;z-index:3;top:50%;transform:translateY(-50%);width:44px;height:44px;border-radius:50%;border:1px solid rgba(255,255,255,.22);background:rgba(10,10,10,.55);backdrop-filter:blur(10px);color:#fff;font:inherit;font-size:24px;line-height:1;cursor:pointer;display:grid;place-items:center;transition:.18s}
.tv-hero-nav:hover{border-color:var(--red);background:rgba(230,9,20,.75)}
.tv-hero-nav:focus-visible,.tv-hero-pause:focus-visible,.tv-dot:focus-visible{outline:2px solid var(--red);outline-offset:2px}
.tv-hero-prev{left:calc(var(--g) - 22px)}.tv-hero-next{right:calc(var(--g) - 22px)}
.tv-hero-controls{position:absolute;z-index:3;right:var(--g);bottom:22px;display:flex;align-items:center;gap:12px}
.tv-hero-controls .tv-dots{position:static}
.tv-hero-pause{width:36px;height:36px;border-radius:50%;border:1px solid rgba(255,255,255,.22);background:rgba(10,10,10,.55);backdrop-filter:blur(10px);color:#fff;font:inherit;font-size:13px;cursor:pointer;display:grid;place-items:center}
.tv-hero-pause:hover{border-color:var(--red)}
.tv-dot{min-width:14px;height:14px;background-clip:padding-box;border:3px solid transparent}
.tv-dot.is-active{width:30px}
@media(max-width:760px){
 .tv-hero-nav{width:38px;height:38px;font-size:20px;top:auto;bottom:64px;transform:none}
 .tv-hero-prev{left:12px}.tv-hero-next{right:12px}
 .tv-hero-controls{bottom:14px}
 .tv-hero-body{padding-bottom:64px}
}
/* 3.149.0: sortear com filtros + revisão visual da barra de ferramentas */
.tv-random-pick{display:inline-flex;align-items:center;gap:7px;min-height:42px;padding:9px 17px;border-radius:999px;border:1px solid rgba(230,9,20,.65);background:rgba(230,9,20,.14);color:#fff;font:inherit;font-size:13.5px;font-weight:700;cursor:pointer;white-space:nowrap;transition:background .18s,border-color .18s}
.tv-random-pick:hover:not(:disabled){background:var(--red);border-color:var(--red)}
.tv-random-pick:disabled{opacity:.45;cursor:not-allowed}
.tv-random-pick:focus-visible,.tv-list-tools .tv-clear:focus-visible,.tv-toggle:focus-within{outline:2px solid var(--red);outline-offset:2px}
.tv-list-tools .tv-toggle{min-height:42px}
.tv-list-tools .tv-clear{min-height:42px;padding:6px 8px}
@media(max-width:560px){.tv-random-pick{min-height:40px;padding:8px 14px}}
/* 3.150.0: revisão visual dos detalhes */
.tv-actions .tv-btn[aria-pressed="true"]{background:var(--moov-btn-primary-bg);color:#fff}
/* 3.151.0: coleções pessoais + revisão visual */
.tv-custom-actions button:focus-visible{outline:2px solid var(--red);outline-offset:2px}
.tv-custom-list{margin-top:10px}
.tv-custom-actions{display:flex;gap:8px;flex-wrap:wrap}
.tv-actions{flex-wrap:wrap}
.tv-actions .tv-btn{min-height:44px}
@media(max-width:640px){
 .tv-custom-actions .tv-chip{min-height:40px}
}
/* 3.152.0: progresso das coleções + revisão visual */
.tv-custom-list .tv-grid{padding-left:0;padding-right:0}
.tv-custom-list .tv-empty{margin:0}
.tv-custom-head{flex-wrap:wrap}
.tv-custom-head h2{min-width:0;overflow-wrap:anywhere}
.tv-custom-actions{margin-left:auto}
.tv-custom-progress{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:2px 0 6px;color:#a3a3a3;font-size:13px}
.tv-custom-progress .tv-progress{flex:1 1 180px;max-width:420px;margin-top:0}
.tv-custom-progress b{color:#fff}
.tv-custom-next{background:var(--red);border-color:var(--red);color:#fff}
.tv-custom-toggle[aria-pressed="true"]{background:var(--moov-btn-primary-bg);border-color:var(--red);color:#fff}
@media(max-width:640px){
 .tv-custom-actions{margin-left:0;width:100%}
 .tv-custom-actions .tv-chip{flex:1 1 auto;min-height:42px}
 .tv-custom-progress .tv-progress{flex-basis:100%;max-width:none}
}
/* 3.153.0: categorias favoritas + revisão visual */
.tv-genre-wrap{position:relative;min-width:0}
.tv-genre-wrap[hidden]{display:none!important}
.tv-genre-wrap .tv-genre{display:block;width:100%}
.tv-genre-wrap .tv-genre small{max-width:calc(100% - 36px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tv-genre-fav{position:absolute;z-index:3;top:10px;right:10px;width:40px;height:40px;border-radius:50%;border:1px solid rgba(255,255,255,.28);background:rgba(0,0,0,.55);backdrop-filter:blur(6px);color:#fff;font:inherit;font-size:18px;line-height:1;cursor:pointer;display:grid;place-items:center;transition:background .18s,transform .18s}
.tv-genre-fav:hover{transform:scale(1.07)}
.tv-genre-fav[aria-pressed="true"]{background:var(--red);border-color:var(--red)}
.tv-genre-fav:focus-visible{outline:2px solid #fff;outline-offset:2px}
@media(max-width:640px){
 .tv-genre-fav{width:42px;height:42px}
}
/* 3.154.0: personalizar a página inicial + revisão visual */
.tv-section.is-home-hidden{display:none!important}
.tv-home-tools{display:flex;align-items:center;justify-content:flex-end;gap:10px;padding:18px var(--g) 0}
.tv-home-customize{min-height:42px;border-radius:999px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);color:#fff;font:inherit;font-size:13.5px;font-weight:700;padding:9px 16px;cursor:pointer;transition:border-color .18s,background .18s}
.tv-home-customize:hover,.tv-home-customize[aria-expanded="true"]{border-color:var(--red);background:rgba(230,9,20,.16)}
.tv-home-customize:focus-visible,.tv-home-panel button:focus-visible,.tv-home-option input:focus-visible{outline:2px solid var(--red);outline-offset:2px}
.tv-home-hidden-count{color:#a3a3a3;font-size:13px}
.tv-home-panel{margin:14px var(--g) 4px;padding:18px;border:1px solid rgba(255,255,255,.1);border-radius:18px;background:#121212}
.tv-home-panel[hidden]{display:none!important}
.tv-home-panel-head{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:6px}
.tv-home-panel-head h2{font-size:17px;margin:0;letter-spacing:-.02em}
.tv-home-panel-head p{flex:1 1 260px;margin:0;color:#a3a3a3;font-size:13px;line-height:1.45}
.tv-home-panel-head .tv-clear{min-height:40px;margin-left:auto}
.tv-home-options{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:8px;margin-top:12px}
.tv-home-option{display:flex;align-items:center;gap:10px;min-height:46px;padding:9px 13px;border:1px solid rgba(255,255,255,.1);border-radius:13px;background:var(--moov-btn-card-bg);color:#e8e8e8;font-size:14px;font-weight:700;cursor:pointer}
.tv-home-option:hover{border-color:rgba(230,9,20,.55)}
.tv-home-option input{width:19px;height:19px;flex:none;accent-color:var(--red);cursor:pointer}
.tv-home-option:has(input:not(:checked)){color:#8f8f8f}
/* 3.155.0: ordem das fileiras + revisão visual */
.tv-home-options{grid-template-columns:repeat(auto-fit,minmax(280px,1fr))}
.tv-home-option{cursor:default;padding-right:8px}
.tv-home-option-label{display:flex;align-items:center;gap:10px;flex:1;min-width:0;min-height:40px;cursor:pointer}
.tv-home-option-label span{overflow-wrap:anywhere}
.tv-home-move{width:38px;height:38px;flex:none;border-radius:50%;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.05);color:#fff;font:inherit;font-size:16px;line-height:1;cursor:pointer}
.tv-home-move:hover:not(:disabled){border-color:var(--red);background:rgba(230,9,20,.16)}
.tv-home-move:disabled{opacity:.28;cursor:default}
.tv-home-panel-head .tv-home-actions{display:flex;gap:8px;flex-wrap:wrap;margin-left:auto}
.tv-home-panel-head .tv-home-actions .tv-clear{margin-left:0}
@media(max-width:560px){
 .tv-home-options{grid-template-columns:1fr}
 .tv-home-panel-head .tv-home-actions{margin-left:0;width:100%}
 .tv-home-panel-head .tv-home-actions .tv-clear{flex:1}
}
@media(max-width:560px){
 .tv-home-tools{justify-content:space-between;padding-top:14px}
 .tv-home-panel{padding:15px}
 .tv-home-option{font-size:13px;padding:8px 10px;overflow-wrap:anywhere}
 .tv-home-panel-head .tv-clear{margin-left:0}
}
/* 3.156.0: progresso e filtros pessoais na filmografia + revisão visual */
.tv-filmo-progress{margin:0 var(--g) 12px;padding:14px 16px;border:1px solid rgba(255,255,255,.1);border-radius:16px;background:#121212}
.tv-filmo-progress p{margin:0 0 10px;color:#d8d8d8;font-size:14px;line-height:1.5}
.tv-filmo-progress p strong{color:#fff}
.tv-filmo-tools .tv-chip.is-on{background:var(--moov-btn-primary-bg);border-color:var(--red);color:#fff}
.tv-filmo-tools .tv-chip:focus-visible{outline:2px solid var(--red);outline-offset:2px}
@media(max-width:560px){
 .tv-filmo-progress{padding:13px 14px}
 .tv-filmo-tools .tv-chip{min-height:42px}
}
/* 3.157.0: continuar de onde parei + revisão visual das temporadas */
.tv-continue-row{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:14px 0 2px}
.tv-continue-row .tv-btn{min-height:44px}
.tv-continue-row small{color:#a3a3a3;font-size:13px;line-height:1.45}
.tv-episode{scroll-margin-top:86px;border-left:3px solid transparent}
.tv-episode.is-next{border-left-color:var(--red);background:rgba(230,9,20,.09)}
.tv-episode.is-next h4::after{content:" · próximo";color:#ff5a62;font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.04em}
.tv-season-head:focus-visible,.tv-ep-check:focus-visible{outline:2px solid var(--red);outline-offset:2px}
@media(max-width:560px){
 .tv-continue-row .tv-btn{flex:1 1 100%;justify-content:center}
 .tv-episode{scroll-margin-top:72px}
 .tv-season-head{padding:13px 14px}
 .tv-season-tools{padding:0 14px 13px}
}
/* 3.158.0: marcar até aqui + revisão visual das linhas de episódio */
.tv-ep-actions{flex:none;display:flex;flex-direction:column;align-items:center;gap:8px;align-self:center}
.tv-ep-until{min-height:36px;padding:7px 12px;font-size:12.5px;white-space:nowrap}
.tv-ep-until:hover{border-color:var(--red);color:#fff}
.tv-ep-until:focus-visible{outline:2px solid var(--red);outline-offset:2px}
.tv-episode>div{flex:1}
@media(max-width:560px){
 .tv-episode{align-items:flex-start}
 .tv-ep-actions{align-self:flex-start}
 .tv-ep-until{padding:7px 9px;font-size:11.5px}
}
/* 3.159.0: marcar série inteira + revisão visual das ações da série */
.tv-series-mark-row{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:10px}
.tv-series-mark-row .tv-chip{min-height:42px;padding:9px 16px}
.tv-series-mark-row .tv-chip:hover{border-color:var(--red);color:#fff}
.tv-series-mark-row .tv-chip:focus-visible{outline:2px solid var(--red);outline-offset:2px}
.tv-series-mark-row small{color:#a3a3a3;font-size:13px;line-height:1.45}
@media(max-width:560px){
 .tv-series-mark-row .tv-chip{flex:1 1 100%;justify-content:center;text-align:center}
 .tv-series-mark-row small{flex:1 1 100%}
}
/* 3.160.0: busca e filtro de episódios + revisão visual das ferramentas das temporadas */
.tv-ep-tools{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 var(--g) 14px}
.tv-ep-tools .tv-chip{min-height:42px;padding:9px 16px}
.tv-ep-tools .tv-chip.is-on{background:var(--moov-btn-primary-bg);border-color:var(--red);color:#fff}
.tv-ep-tools .tv-chip:hover{border-color:var(--red);color:#fff}
.tv-ep-tools .tv-chip:focus-visible{outline:2px solid var(--red);outline-offset:2px}
.tv-ep-tools .tv-searchbox{flex:1 1 240px;max-width:420px;min-height:42px;width:auto}
.tv-ep-tools .tv-searchbox:focus-within{outline:2px solid var(--red);outline-offset:2px}
.tv-ep-tools small{flex:1 1 100%;color:#9a9a9a;font-size:12.5px;line-height:1.45}
.tv-ep-filter-count{color:#c9c9c9;font-size:13px;font-weight:700}
.tv-episode.is-ep-hidden{display:none}
.tv-ep-empty-filter{padding:18px 20px;color:#9a9a9a;font-size:13.5px;line-height:1.55;margin:0}
@media(max-width:560px){
 .tv-ep-tools .tv-searchbox{flex:1 1 100%;max-width:none;order:3}
 .tv-ep-tools .tv-chip{flex:1 1 auto;justify-content:center;text-align:center}
 .tv-ep-empty-filter{padding:16px 14px}
}
/* 3.161.0: limpar já vistos da lista + revisão visual das ferramentas da Minha lista */
.tv-list-tools .tv-chip,.tv-list-tools select{min-height:42px}
.tv-list-tools .tv-chip:hover{border-color:rgba(230,9,20,.65)}
.tv-list-tools .tv-list-search{flex:1 1 220px;max-width:360px;min-height:42px;background:#181818;color:#fff;border:1px solid rgba(255,255,255,.16);border-radius:999px;padding:9px 16px;font:inherit;font-size:13.5px}
.tv-list-tools .tv-list-search:focus-visible{outline:2px solid var(--red);outline-offset:2px}
#tv-remove-watched{border-color:rgba(230,9,20,.55)}
#tv-remove-watched:hover{background:rgba(230,9,20,.14);color:#fff}
@media(max-width:560px){
 .tv-list-tools .tv-list-search{flex:1 1 100%;max-width:none}
}
/* 3.162.0: combinações de filtros salvas + revisão visual da barra de filtros */
.tv-presets{display:flex;flex-wrap:wrap;align-items:center;gap:9px;padding:12px var(--g) 0}
.tv-presets-label{color:#9a9a9a;font-size:12.5px;font-weight:700;letter-spacing:.04em;text-transform:uppercase}
.tv-preset{display:inline-flex;align-items:stretch;border:1px solid rgba(255,255,255,.16);border-radius:999px;overflow:hidden;background:var(--moov-btn-surface-low)}
.tv-preset button{background:none;border:0;color:#ddd;font:inherit;font-size:13px;font-weight:700;cursor:pointer;min-height:40px;padding:8px 6px 8px 15px}
.tv-preset .tv-preset-remove{padding:8px 12px 8px 6px;color:#9a9a9a}
.tv-preset:hover{border-color:rgba(230,9,20,.65)}
.tv-preset button:hover{color:#fff}
.tv-preset.is-active{background:var(--moov-btn-primary-bg);border-color:var(--red)}
.tv-preset.is-active button{color:#fff}
.tv-preset button:focus-visible,.tv-preset-save:focus-visible{outline:2px solid var(--red);outline-offset:2px}
.tv-preset-save{display:inline-flex;align-items:center;min-height:40px;padding:8px 16px;border-radius:999px;border:1px dashed rgba(230,9,20,.6);background:none;color:#ff8f96;font:inherit;font-size:13px;font-weight:700;cursor:pointer;white-space:nowrap}
.tv-preset-save:hover{background:var(--moov-btn-danger-soft);color:#fff}
.tv-presets-empty{color:#8a8a8a;font-size:13px}
@media(max-width:560px){
 .tv-presets{flex-wrap:nowrap;overflow-x:auto;padding-bottom:10px;scrollbar-width:none}
 .tv-presets::-webkit-scrollbar{display:none}
 .tv-presets>*{flex:none}
}
/* 3.166.0: diário completo — filtro por ano, pôster e exportação */
.tv-diary-tools{display:flex;flex-wrap:wrap;align-items:center;gap:9px;max-width:780px;margin:16px 0 4px}
.tv-diary-tools .tv-chip{min-height:40px}
.tv-diary-tools .tv-chip.is-active{background:var(--moov-btn-primary-bg);border-color:var(--red);color:#fff}
.tv-diary-tools .tv-chip:focus-visible{outline:2px solid var(--red);outline-offset:2px}
.tv-diary-export{margin-left:auto;border-style:dashed}
.tv-diary-count{color:#8a8a8a;font-size:13px}
.tv-diary-list{max-width:780px}
.tv-diary-item{gap:14px;padding:10px 14px 10px 10px;min-height:64px}
.tv-diary-item img{width:34px;height:50px;object-fit:cover;border-radius:7px;flex:none;background:#222}
.tv-diary-item .tv-diary-main{flex:1;min-width:0}
.tv-diary-item .tv-diary-main strong{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:700}
.tv-diary-item .tv-diary-main small{display:block;margin-top:2px;color:#8a8a8a}
.tv-diary-item .tv-diary-date{flex:none;color:#cfcfcf;font-weight:700;white-space:nowrap}
.tv-diary-empty{max-width:780px;margin-top:14px;padding:18px;background:#141414;border:1px solid rgba(255,255,255,.08);border-radius:14px;color:#a3a3a3;line-height:1.55}
@media(max-width:560px){.tv-diary-export{margin-left:0}.tv-diary-item .tv-diary-date{font-size:12.5px}}
/* 3.167.0: diário com busca, tipo e meses */
.tv-sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.tv-diary-search{display:flex;align-items:center;gap:8px;flex:1 1 220px;max-width:340px;background:var(--moov-input-bg,#1a1a1a);border:1px solid var(--moov-input-border,rgba(255,255,255,.16));border-radius:999px;padding:0 14px;min-height:40px}
.tv-diary-search:focus-within{border-color:rgba(255,255,255,.55);box-shadow:0 0 0 3px rgba(255,255,255,.12)}
.tv-diary-search input{flex:1;min-width:0;background:none;border:0;outline:0;color:#fff;font:inherit;font-size:14px;padding:9px 0}
.tv-diary-search input::placeholder{color:#8a8a8a}
.tv-diary-month{display:flex;align-items:baseline;gap:10px;max-width:780px;margin:22px 0 10px;text-transform:capitalize}
.tv-diary-month h3{margin:0;font-size:16px;letter-spacing:-.01em}
.tv-diary-month span{color:#8a8a8a;font-size:12.5px;text-transform:none}
.tv-diary-month::after{content:"";flex:1;height:1px;background:rgba(255,255,255,.09)}
.tv-diary-clear{border-style:dashed}
@media(max-width:560px){.tv-diary-search{flex-basis:100%;max-width:none}.tv-diary-month{margin-top:18px}}
/* 3.168.0: filtros pessoais da pesquisa + revisão visual da barra */
.tv-search-personal{display:flex;flex-wrap:wrap;gap:9px;align-items:center}
.tv-search-personal .tv-chip{min-height:40px}
.tv-search-personal .tv-chip.is-on{background:var(--moov-btn-primary-bg);border-color:var(--red);color:#fff}
.tv-search-personal .tv-chip:focus-visible{outline:2px solid var(--red);outline-offset:2px}
.tv-search-toolbar .tv-search-sort{margin-left:0}
.tv-search-toolbar .tv-chips{flex:0 1 auto}
.tv-search-empty-filters{margin-top:16px}
@media(max-width:760px){.tv-search-personal{flex:1 1 100%}.tv-search-personal .tv-chip{flex:1 1 auto}.tv-search-toolbar .tv-search-sort{width:100%;justify-content:space-between}.tv-search-toolbar .tv-search-sort select{flex:1}}
/* 3.170.0: busca nas coleções pessoais + revisão visual */
.tv-custom-tools{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:6px var(--g) 2px}
.tv-custom-search{flex:1 1 240px;max-width:420px;min-width:0}
.tv-custom-search input{width:100%;box-sizing:border-box;background:var(--moov-input-bg,#1a1a1a);border:1px solid var(--moov-input-border,rgba(255,255,255,.16));border-radius:999px;color:#fff;padding:10px 16px;font:inherit;min-height:42px}
.tv-custom-search input::placeholder{color:#8a8a8a}
.tv-custom-count{color:#9a9a9a;font-size:13px;white-space:nowrap}
.tv-custom-count b{color:#fff}
.tv-custom-clear{min-height:40px}
.tv-custom-clear[hidden]{display:none}
.tv-custom-clear:hover,.tv-custom-clear:focus-visible{border-color:var(--red);color:#fff;outline:2px solid var(--red);outline-offset:2px}
.tv-custom-empty{margin:14px var(--g);padding:24px;border:1px dashed rgba(255,255,255,.18);border-radius:16px;text-align:center;color:#bbb}
.tv-custom-empty strong{display:block;color:#fff;font-size:16px;margin-bottom:6px}
.tv-custom-empty .tv-chip{margin-top:12px;min-height:42px}
@media(max-width:560px){.tv-custom-search{flex-basis:100%;max-width:none}.tv-custom-count{white-space:normal}}
/* 3.171.0: ordem das coleções pessoais + revisão visual */
.tv-custom-sort{display:inline-flex;align-items:center;gap:8px;color:#9a9a9a;font-size:13px;white-space:nowrap}
.tv-custom-sort select{background:var(--moov-input-bg,#1a1a1a);border:1px solid var(--moov-input-border,rgba(255,255,255,.16));border-radius:999px;color:#fff;padding:9px 34px 9px 14px;font:inherit;min-height:42px;cursor:pointer}
.tv-custom-sort select:hover{border-color:rgba(255,255,255,.32)}
@media(max-width:560px){.tv-custom-sort{flex:1 1 100%;justify-content:space-between}.tv-custom-sort select{flex:1;min-width:0}}
/* 3.172.0: só favoritas nas categorias + revisão visual */
.tv-genre-empty .tv-chip:focus-visible{outline:2px solid var(--red);outline-offset:2px}
.tv-genre-filter small b{color:#fff}
.tv-genre-empty .tv-chip{margin-top:12px;min-height:42px}
@media(max-width:640px){.tv-genre-filter small{flex:1 1 100%}}

/* ===== Redesign Moov PRO (3.173) ===== */
.tv-top{background:rgba(10,10,10,.82);backdrop-filter:blur(14px)}
.tv-brand{color:#e50914;font-weight:900;letter-spacing:-.02em;text-transform:uppercase}
.tv-brand b{color:#fff;font-size:.62em;vertical-align:super}
.tv-tab{text-transform:uppercase;font-size:12.5px;letter-spacing:.04em;font-weight:700}
.tv-hero{margin:14px var(--g) 8px;border-radius:18px;min-height:min(84vh,820px);border:1px solid rgba(255,255,255,.22)}
.tv-hero-body{padding:0 0 64px 28px;max-width:640px}
.tv-hero-meta{color:#fff;font-weight:800;letter-spacing:.14em;font-size:13px}
.tv-hero h1{font-size:clamp(38px,5.2vw,72px);text-transform:uppercase;letter-spacing:-.01em;line-height:.98;font-weight:900;max-width:12ch}
.tv-hero .tv-overview{max-width:46ch;font-weight:700;text-shadow:0 1px 8px rgba(0,0,0,.8)}
.tv-btn{border-radius:999px;padding:11px 22px;font-weight:800}
.tv-btn-primary{background:var(--moov-btn-white-bg)!important;color:#111!important;border-color:#fff!important}
.tv-btn-ghost{background:var(--moov-btn-ghost-media-bg)!important;color:#fff!important;border-color:transparent!important;backdrop-filter:blur(6px)}
.tv-section-head h2{font-size:22px}
.tv-card{flex:0 0 262px;width:262px;min-width:262px;max-width:262px}
.tv-rank .tv-card{flex-basis:262px;width:262px;min-width:262px;max-width:262px}
.tv-poster{aspect-ratio:2/3;border-radius:10px}
.tv-card-title{font-size:15px;margin-top:9px}
.tv-grid{grid-template-columns:repeat(auto-fill,minmax(262px,1fr))}
.tv-person{flex:0 0 132px;text-align:left}
.tv-person img,.tv-person .tv-poster-fallback{width:132px;height:168px;border-radius:7px;margin:0}
.tv-person strong,.tv-person small{text-align:left}
.tv-detail-hero{min-height:min(88vh,860px);display:flex;align-items:flex-end}
.tv-detail-hero::after{background:linear-gradient(0deg,rgba(120,0,6,.92) 0%,rgba(120,0,6,.35) 42%,rgba(0,0,0,.25) 75%),linear-gradient(90deg,rgba(90,0,5,.75),transparent 65%)}
.tv-detail-poster{display:none}
.tv-detail-head{position:relative;z-index:2;padding:0 var(--g) 34px}
.tv-detail-info h1{font-size:clamp(40px,6vw,84px);text-transform:uppercase;font-weight:900;line-height:.95;max-width:14ch}
.tv-detail-info .tv-kicker{color:#fff;font-weight:800;letter-spacing:.14em}
.tv-modal{position:fixed;inset:0;z-index:90;background:rgba(60,0,4,.72);display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:56px 16px}
.tv-modal-card{background:#1d1d1d;border-radius:10px;width:min(1180px,100%);min-height:70vh;padding:22px 26px 34px;color:#fff}
.tv-modal-close{width:46px;height:46px;border-radius:50%;border:1.5px solid #aaa;background:none;color:#fff;font-size:20px;cursor:pointer}
.tv-modal-tabs{display:flex;gap:26px;border-bottom:1px solid #555;margin:18px 0 22px;flex-wrap:wrap}
.tv-modal-tabs button{background:none;border:0;border-bottom:2px solid transparent;color:#bbb;font:inherit;font-weight:700;padding:10px 2px;cursor:pointer}
.tv-modal-tabs button.is-active{color:#fff;border-bottom-color:#fff}
.tv-profile{align-items:flex-end}
.tv-profile>img{width:128px;height:128px;border-radius:50%;object-fit:cover}
.tv-person-tabs{display:flex;gap:28px;border-bottom:1px solid #555;margin:10px var(--g) 18px}
.tv-person-tabs button{background:none;border:0;border-bottom:2px solid transparent;color:#bbb;font:inherit;font-weight:800;letter-spacing:.06em;text-transform:uppercase;padding:10px 2px;cursor:pointer}
.tv-person-tabs button.is-active{color:#fff;border-bottom-color:#fff}
.tv-episode{border-bottom:1px solid rgba(255,255,255,.35)}
/* Mensagens: amigos, conversas particulares e grupos */
.tv-msg-wrap{padding:10px var(--g) 40px;max-width:920px;margin:0 auto}
.tv-msg-note{background:var(--moov-btn-surface-low);border:1px solid var(--moov-btn-border);border-radius:12px;padding:14px 16px;color:#ccc}
.tv-msg-composer{background:var(--moov-btn-surface-low);border:1px solid var(--moov-btn-border);border-radius:14px;padding:16px;margin:16px 0;display:grid;gap:10px}
.tv-msg-composer input,.tv-msg-composer textarea,.tv-msg-composer select{background:var(--moov-input-bg,#1a1a1a);border:1px solid var(--moov-input-border,rgba(255,255,255,.16));border-radius:var(--moov-input-radius,12px);color:#fff;padding:11px 16px;font:inherit;width:100%}
.tv-msg-row{display:flex;gap:10px;flex-wrap:wrap}.tv-msg-row>*{flex:1 1 180px}
.tv-msg-feed{display:grid;gap:14px}
.tv-msg-text-link{color:#ff8a90;text-decoration:underline;text-underline-offset:2px;overflow-wrap:anywhere;word-break:break-word}.tv-msg-text-link:hover{color:#fff}.tv-msg p{overflow-wrap:anywhere}
.tv-msg-day{display:flex;align-items:center;gap:12px;color:#999;font-size:12px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;margin:6px 0 -2px}
.tv-msg-day::before,.tv-msg-day::after{content:"";flex:1;height:1px;background:var(--moov-btn-bg-hover)}
@media(max-width:480px){.tv-msg-day{font-size:11px;gap:8px}}
.tv-msg{background:#161616;border:1px solid rgba(255,255,255,.12);border-radius:14px;padding:14px 16px}
.tv-msg-head{display:flex;gap:10px;align-items:center;color:#aaa;font-size:13px}
.tv-msg-head b{color:#fff}
.tv-msg{min-width:0}.tv-msg p,.tv-msg-quote,.tv-msg-share b,.tv-msg-share small{overflow-wrap:anywhere}.tv-msg-head{flex-wrap:wrap}.tv-msg-head b{overflow-wrap:anywhere;min-width:0}.tv-msg-share>span:last-child{min-width:0}div.tv-msg-share{cursor:default}
.tv-msg-share{display:flex;gap:14px;margin-top:10px;background:var(--moov-btn-surface-mid);border-radius:12px;padding:10px;align-items:center;text-align:left;width:100%;border:0;color:#fff;font:inherit;cursor:pointer}
.tv-msg-share img{width:110px;aspect-ratio:2/3;object-fit:cover;border-radius:7px}
.tv-msg-share .tv-msg-kind{color:#ff4d55;font-weight:800;text-transform:uppercase;font-size:11px;letter-spacing:.1em}
.tv-msg-del{margin-left:auto;background:none;border:0;color:#999;cursor:pointer;min-width:44px;min-height:44px}
@media(max-width:640px){.tv-card,.tv-rank .tv-card{flex-basis:210px;width:210px;min-width:210px;max-width:210px}.tv-grid{grid-template-columns:repeat(auto-fill,minmax(210px,1fr))}.tv-hero{min-height:70vh}.tv-hero-body{padding:0 18px 56px}.tv-msg-share img{width:104px}}
/* ===== Revisao do redesign (3.174) ===== */
#moov-tv-screen .tv-grid.tv-compact{grid-template-columns:repeat(auto-fill,minmax(204px,1fr))!important}
#moov-tv-screen .tv-grid .tv-card{width:100%;min-width:0;max-width:none}
.tv-rank-num{padding-bottom:50px}
@media(hover:none){.tv-rank-num{padding-bottom:98px}}
.tv-top{overflow-x:auto;scrollbar-width:none}
.tv-top::-webkit-scrollbar{display:none}
.tv-brand,.tv-tab{flex:none}
.tv-person-tabs,.tv-modal-tabs{overflow-x:auto;scrollbar-width:none}
.tv-person-tabs button,.tv-modal-tabs button{flex:none;white-space:nowrap}
.tv-msg-share{min-width:0}.tv-msg-share img{flex:none}
@media(max-width:640px){
 .tv-modal{padding:18px 8px}.tv-modal-card{padding:16px 14px 26px;min-height:0}
 .tv-detail-info h1{font-size:clamp(32px,10vw,48px)}
 .tv-person{flex-basis:112px}.tv-person img,.tv-person .tv-poster-fallback{width:112px;height:142px}
}
@media(max-width:480px){
 .tv-grid{grid-template-columns:repeat(2,1fr);gap:18px 10px}
 .tv-card,.tv-rank .tv-card{flex-basis:196px;width:196px;min-width:196px;max-width:196px}
 .tv-hero{margin:10px 10px 6px;min-height:62vh}
 .tv-msg-wrap{padding:10px 14px 36px}
 .tv-msg-share img{width:88px}
}
.tv-invite-code{display:inline-block;color:#fff;font-size:22px;letter-spacing:.28em;margin:0 4px;vertical-align:middle}
.tv-social{display:grid;gap:14px;margin:16px 0}.tv-social-card{background:#161616;border:1px solid rgba(255,255,255,.14);border-radius:14px;padding:16px;display:grid;gap:10px}.tv-social-card h3{margin:0}.tv-social-card input[type=text]{background:var(--moov-input-bg,#1a1a1a);border:1px solid var(--moov-input-border,rgba(255,255,255,.16));border-radius:var(--moov-input-radius,12px);color:#fff;padding:11px 16px;font:inherit;width:100%}.tv-friend,.tv-conv{display:flex;gap:10px;align-items:center;flex-wrap:wrap;background:#1d1d1d;border:1px solid rgba(255,255,255,.1);border-radius:12px;padding:10px 12px}.tv-friend b,.tv-conv b{color:#fff}.tv-friend small,.tv-conv small{color:#aaa}.tv-conv{width:100%;text-align:left;font:inherit;cursor:pointer;color:#ddd}.tv-conv.is-on{border-color:#e60914;background:rgba(230,9,20,.14)}.tv-conv-main{flex:1;min-width:0}.tv-conv-main b,.tv-conv-main small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.tv-conv-draft{color:#ff8a8a!important;font-weight:700}.tv-conv-unread{background:var(--moov-btn-primary-bg);color:#fff;border-radius:999px;min-width:24px;height:24px;display:inline-flex;align-items:center;justify-content:center;padding:0 7px;font-weight:800;font-size:.8rem}.tv-social-list{display:grid;gap:8px}.tv-group-members{display:flex;gap:8px;flex-wrap:wrap}.tv-group-members label{display:flex;gap:6px;align-items:center;background:#222;border-radius:999px;padding:7px 12px;cursor:pointer}
.tv-msg-count{color:#aaa;font-size:13px}
.tv-msg-composer-foot{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap}
.tv-msg-char{color:#999;font-size:12px}
.tv-msg p{overflow-wrap:anywhere;white-space:pre-wrap}
.tv-msg-avatar{flex:none;width:34px;height:34px;border-radius:50%;background:linear-gradient(135deg,#e60914,#7a0a10);color:#fff;display:grid;place-items:center;font-weight:800;font-size:14px}
.tv-msg-avatar .tv-icon{color:#fff}
.tv-msg-when{white-space:nowrap}
.tv-msg-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
.tv-msg-react{background:var(--moov-btn-surface-mid);border:1px solid var(--moov-btn-border);color:#ddd;border-radius:999px;padding:5px 11px;font:inherit;font-size:13px;cursor:pointer}
.tv-msg-react:hover{border-color:rgba(255,255,255,.4)}
.tv-msg-react.is-on{background:rgba(230,9,20,.18);border-color:#e60914;color:#fff}
.tv-msg-share-fallback{flex:none;width:110px;aspect-ratio:2/3;border-radius:7px;background:linear-gradient(135deg,#2a2a2a,#171717);display:grid;place-items:center;font-size:26px;color:#888}
@media(max-width:640px){.tv-msg-share-fallback{width:104px}}
/* Celular deitado (pouca altura): destaque e modais sem estourar a tela. */
@media(max-height:500px) and (orientation:landscape){.tv-hero{min-height:78vh}.tv-hero-body{padding-bottom:34px}.tv-modal{padding:14px}.tv-lightbox img{max-height:82vh}}
@media(max-width:480px){.tv-msg-share-fallback{width:88px}}
.tv-msg-quote{border-left:3px solid #e60914;background:var(--moov-btn-bg-subtle);border-radius:8px;padding:8px 10px;margin:8px 0;color:#cfcfcf;font-size:.88em}.tv-msg-quote b{color:#fff}.tv-msg-replying{display:flex;gap:8px;align-items:center;justify-content:space-between;background:rgba(230,9,20,.12);border:1px solid rgba(230,9,20,.4);border-radius:10px;padding:8px 10px;margin:8px 0;font-size:.9em}.tv-msg-replying button{background:none;border:0;color:#fff;cursor:pointer;font-size:16px}
.tv-msg.is-pinned{border-color:rgba(230,9,20,.65);box-shadow:0 0 0 1px rgba(230,9,20,.25)}
.tv-msg-pin-badge{color:#ff8a90;font-weight:700;white-space:nowrap}
.tv-msg-tool{background:var(--moov-btn-surface-mid);border:1px solid var(--moov-btn-border);color:#ddd;border-radius:999px;padding:5px 11px;font:inherit;font-size:13px;cursor:pointer}
.tv-msg-tool:hover{border-color:rgba(255,255,255,.4);color:#fff}
.tv-msg-clear{background:none;border:1px solid rgba(255,255,255,.25);color:#fff;border-radius:999px;padding:8px 16px;font:inherit;cursor:pointer;margin-top:10px}
.tv-msg-del:hover{color:#fff}
#moov-tv-screen button:focus-visible,#moov-tv-screen input:focus-visible,#moov-tv-screen select:focus-visible,#moov-tv-screen textarea:focus-visible{outline:2px solid #fff;outline-offset:2px}

/* ===== Cartoes verticais grandes (3.180) =====
   Poster vertical (com o logo do titulo) em vez de imagem deitada,
   grande o bastante para ler de longe: fileiras, Top 10 e grades. */
.tv-card{flex:0 0 262px;width:262px;min-width:262px;max-width:262px}
.tv-rank .tv-card{flex-basis:262px;width:262px;min-width:262px;max-width:262px}
.tv-poster{aspect-ratio:2/3}
.tv-card-title{font-size:16px;line-height:1.3}
.tv-card-sub{font-size:13.5px}
.tv-badge{font-size:13px;padding:5px 9px;top:10px;left:10px}
.tv-badge-type{left:auto;right:10px}
.tv-badge-watched{top:auto;bottom:10px;left:10px}
.tv-quick{bottom:84px;left:10px;right:10px}
.tv-quick button{min-height:40px;font-size:13px}
.tv-rank-num{font-size:150px;padding-bottom:72px;margin-right:-18px}
.tv-row>.tv-rank:nth-child(10) .tv-rank-num{font-size:118px}
@media(hover:none){.tv-rank-num{padding-bottom:122px}}
.tv-arrow{top:176px;width:46px;height:46px;font-size:23px}
.tv-grid{grid-template-columns:repeat(auto-fill,minmax(262px,1fr));gap:30px 18px}
.tv-person{flex:0 0 148px}
.tv-person img,.tv-person .tv-poster-fallback{width:148px;height:190px}
.tv-genre{height:164px}
.tv-continue img{width:76px}
.tv-reminder img{width:64px;height:96px}
@media(max-width:640px){
 .tv-card,.tv-rank .tv-card{flex-basis:216px;width:216px;min-width:216px;max-width:216px}
 .tv-rank-num{font-size:112px;padding-bottom:70px}
 .tv-row>.tv-rank:nth-child(10) .tv-rank-num{font-size:88px}
 .tv-arrow{top:142px}
 .tv-grid{grid-template-columns:repeat(auto-fill,minmax(216px,1fr))}
 .tv-person{flex-basis:124px}.tv-person img,.tv-person .tv-poster-fallback{width:124px;height:158px}
 .tv-genre{height:132px}
}
@media(max-width:480px){
 .tv-card,.tv-rank .tv-card{flex-basis:202px;width:202px;min-width:202px;max-width:202px}
 .tv-grid{grid-template-columns:repeat(2,1fr);gap:22px 12px}
 .tv-rank-num{font-size:96px}
 .tv-card-title{font-size:15px}
}


/* ===== Tipografia (3.180): escala unica 400/700/800/900 ===== */
#moov-tv-screen{font-weight:400}
#moov-tv-screen h1,#moov-tv-screen h2,#moov-tv-screen h3{font-weight:800;letter-spacing:-.02em}
#moov-tv-screen h4,#moov-tv-screen strong,#moov-tv-screen b{font-weight:700}
#moov-tv-screen .tv-hero h1,#moov-tv-screen .tv-detail-info h1{font-weight:900}
#moov-tv-screen button{font-weight:700}
#moov-tv-screen .tv-btn{font-weight:700}
#moov-tv-screen .tv-btn-primary{font-weight:800}
#moov-tv-screen .tv-tab.is-active,#moov-tv-screen .tv-chip.is-active{font-weight:800}
#moov-tv-screen .tv-card-title{font-weight:700}
#moov-tv-screen .tv-card-sub,#moov-tv-screen .tv-overview,#moov-tv-screen .tv-prose,#moov-tv-screen p{font-weight:400}
#moov-tv-screen .tv-hero .tv-overview{font-weight:400}
#moov-tv-screen .tv-meta{font-weight:700}
#moov-tv-screen small{font-weight:400}


/* ===== Botao voltar e topo (3.180) ===== */
#moov-tv-screen .tv-back{display:inline-flex;width:auto;flex:none;min-height:36px;padding:7px 15px;font-size:13px;font-weight:700;background:rgba(255,255,255,.09)}
#moov-tv-screen .tv-detail-hero{display:block}
#moov-tv-screen .tv-detail-hero .tv-back{position:absolute;top:16px;left:var(--g);margin:0;z-index:4;background:rgba(10,10,10,.55);backdrop-filter:blur(8px)}
#moov-tv-screen .tv-detail-head{width:100%;box-sizing:border-box}
#moov-tv-screen .tv-hero-body{padding-left:var(--g)}
#moov-tv-screen .tv-profile{padding-top:18px}
@media(max-width:640px){#moov-tv-screen .tv-detail-hero .tv-back{top:12px;left:14px}}

/* ===== Impressao (3.237): agenda, lista e detalhes legiveis no papel/PDF ===== */
@media print{
 #moov-tv-screen{background:#fff!important;color:#111!important}
 #moov-tv-screen .tv-scroll{height:auto!important;overflow:visible!important}
 #moov-tv-screen .tv-top,#moov-tv-screen .tv-arrow,#moov-tv-screen .tv-quick,#moov-tv-screen .tv-toast,#moov-tv-screen .tv-cookie,#moov-tv-screen .tv-lightbox,#moov-tv-screen .tv-modal,#moov-tv-screen .tv-back,#moov-tv-screen .tv-skip,#moov-tv-screen .tv-dots,#moov-tv-screen .tv-hero-controls,#moov-tv-screen .tv-actions,#moov-tv-screen input,#moov-tv-screen select,#moov-tv-screen textarea{display:none!important}
 #moov-tv-screen h1,#moov-tv-screen h2,#moov-tv-screen h3,#moov-tv-screen h4,#moov-tv-screen p,#moov-tv-screen small,#moov-tv-screen .tv-card-title,#moov-tv-screen .tv-card-sub,#moov-tv-screen .tv-overview,#moov-tv-screen .tv-meta{color:#111!important}
 #moov-tv-screen .tv-card,#moov-tv-screen .tv-stat,#moov-tv-screen .tv-about-card{break-inside:avoid;background:#fff!important;border:1px solid #ccc!important}
 #moov-tv-screen .tv-row{flex-wrap:wrap;overflow:visible!important}
 #moov-tv-screen a{color:#111!important;text-decoration:none}
 #moov-tv-screen img{max-width:100%}
}

/* ===== Campos no celular (3.238): sem zoom automatico ao focar ===== */
@media(max-width:820px){
 #moov-tv-screen input:not([type="checkbox"]):not([type="file"]),#moov-tv-screen select,#moov-tv-screen textarea{font-size:max(16px,1em)}
}

/* ===== Icones (3.242): conjunto unico SVG, traco 2, currentColor =====
   Icone so onde esclarece acao/estado ou substitui texto; titulos de
   secao e botoes com rotulo claro ficam so com texto. */
#moov-tv-screen .tv-icon{flex:none;display:inline-block;vertical-align:-3px}
#moov-tv-screen .tv-chip{display:inline-flex;align-items:center;gap:6px}
#moov-tv-screen .tv-searchbox{color:#fff}
#moov-tv-screen .tv-arrow .tv-icon,#moov-tv-screen .tv-top-btn .tv-icon,#moov-tv-screen .tv-lightbox-nav .tv-icon,#moov-tv-screen .tv-ep-check .tv-icon,#moov-tv-screen .tv-genre-fav .tv-icon,#moov-tv-screen .tv-badge-list .tv-icon{vertical-align:0}
#moov-tv-screen .tv-top-btn,#moov-tv-screen .tv-home-move,#moov-tv-screen .tv-modal-close,#moov-tv-screen .tv-player-close,#moov-tv-screen .tv-lightbox-close{display:grid;place-items:center}
#moov-tv-screen .tv-genre-fav[aria-pressed="true"] .tv-icon{fill:currentColor}
#moov-tv-screen .tv-conv-flags .tv-icon{color:#a3a3a3}
#moov-tv-screen .tv-msg-share-fallback{display:grid;place-items:center;color:#cfcfcf}
#moov-tv-screen .tv-btn .tv-icon,#moov-tv-screen .tv-chip .tv-icon,#moov-tv-screen .tv-msg-tool .tv-icon,#moov-tv-screen .tv-clear .tv-icon,#moov-tv-screen .tv-back .tv-icon,#moov-tv-screen .tv-see-all .tv-icon{vertical-align:-3px}
 #moov-tv-screen .tv-random-pick:has(>.tv-icon){display:inline-flex;align-items:center;gap:7px}
#moov-tv-screen .tv-chip:has(>.tv-icon),#moov-tv-screen .tv-msg-tool:has(>.tv-icon),#moov-tv-screen .tv-clear:has(>.tv-icon),#moov-tv-screen label.tv-chip:has(>.tv-icon),#moov-tv-screen label.tv-btn:has(>.tv-icon){display:inline-flex;align-items:center;gap:7px}
#moov-tv-screen .tv-chip:has(>.tv-icon) .tv-icon,#moov-tv-screen .tv-msg-tool:has(>.tv-icon) .tv-icon,#moov-tv-screen .tv-clear:has(>.tv-icon) .tv-icon{vertical-align:0}
#moov-tv-screen .tv-searchbox .tv-icon{color:#a8a8a8;opacity:1}
#moov-tv-screen .tv-searchbox:focus-within .tv-icon{color:#fff}
#moov-tv-screen .tv-list-tools .tv-searchbox{flex:1 1 220px;max-width:360px;min-height:42px;width:auto}
#moov-tv-screen .tv-custom-search.tv-searchbox,#moov-tv-screen .tv-hidden-search.tv-searchbox{width:auto}
#moov-tv-screen .tv-custom-search.tv-searchbox input,#moov-tv-screen .tv-hidden-search.tv-searchbox input{width:auto;background:none;border:0;border-radius:0;padding:9px 0;min-height:0}
#moov-tv-screen .tv-social-card .tv-searchbox{width:100%;min-height:44px;border-radius:999px;background:var(--moov-input-bg,#1a1a1a)}
#moov-tv-screen .tv-social-card .tv-searchbox input[type=search]{width:auto;background:none;border:0;border-radius:0;padding:10px 0}
#moov-tv-screen .tv-file-label{position:relative}
#moov-tv-screen .tv-file-input{position:absolute;width:1px;height:1px;opacity:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
#moov-tv-screen .tv-file-label:focus-within{outline:2px solid #fff;outline-offset:2px}
@media(max-width:560px){#moov-tv-screen .tv-list-tools .tv-searchbox{flex-basis:100%;max-width:none}}

/* ===== Layout mobile sempre (3.244): telefone em pe e deitado =====
   Revisao de todas as telas do TV/Mensagens: sem rolagem horizontal
   da pagina, textos longos quebrando, alvos de toque de 44px, barras
   e modais dentro da tela e respeito as areas seguras do aparelho. */
#moov-tv-screen .tv-top{padding-left:max(var(--g),env(safe-area-inset-left,0px));padding-right:max(var(--g),env(safe-area-inset-right,0px))}
#moov-tv-screen .tv-section,#moov-tv-screen .tv-page-head,#moov-tv-screen .tv-filters,#moov-tv-screen .tv-grid,#moov-tv-screen .tv-genres,#moov-tv-screen .tv-facts,#moov-tv-screen .tv-prose,#moov-tv-screen .tv-about,#moov-tv-screen .tv-detail-head,#moov-tv-screen .tv-msg-wrap{padding-left:max(var(--g),env(safe-area-inset-left,0px));padding-right:max(var(--g),env(safe-area-inset-right,0px))}
#moov-tv-screen .tv-hero-body{padding-left:max(var(--g),env(safe-area-inset-left,0px));padding-right:max(calc(var(--g) + 90px),env(safe-area-inset-right,0px))}
@media(max-width:560px){#moov-tv-screen .tv-hero-body{padding-right:max(var(--g),env(safe-area-inset-right,0px))}}
#moov-tv-screen .tv-toast{bottom:max(28px,env(safe-area-inset-bottom,0px))}
#moov-tv-screen .tv-top-btn{right:max(22px,env(safe-area-inset-right,0px));bottom:max(22px,env(safe-area-inset-bottom,0px))}
#moov-tv-screen .tv-cookie{bottom:max(18px,env(safe-area-inset-bottom,0px));max-height:calc(100dvh - 36px);overflow:auto}
#moov-tv-screen .tv-help{overflow:auto;overscroll-behavior:contain;place-items:start center;padding:max(20px,env(safe-area-inset-top,0px)) max(20px,env(safe-area-inset-right,0px)) max(20px,env(safe-area-inset-bottom,0px)) max(20px,env(safe-area-inset-left,0px))}
#moov-tv-screen .tv-help-card{margin:auto 0}
#moov-tv-screen .tv-modal{padding-left:max(16px,env(safe-area-inset-left,0px));padding-right:max(16px,env(safe-area-inset-right,0px));padding-bottom:max(16px,env(safe-area-inset-bottom,0px))}
#moov-tv-screen .tv-hero h1,#moov-tv-screen .tv-detail-info h1,#moov-tv-screen .tv-profile h1,#moov-tv-screen .tv-page-head h1,#moov-tv-screen .tv-auth h1,#moov-tv-screen .tv-modal-card h2{overflow-wrap:anywhere}
#moov-tv-screen .tv-fact,#moov-tv-screen .tv-stat{min-width:0}
#moov-tv-screen .tv-dot{position:relative}
#moov-tv-screen .tv-dot::after{content:"";position:absolute;inset:-12px -4px}
@media(pointer:coarse){
 #moov-tv-screen .tv-help-close,#moov-tv-screen .tv-ep-check,#moov-tv-screen .tv-genre-fav,#moov-tv-screen .tv-home-move,#moov-tv-screen .tv-hero-pause,#moov-tv-screen .tv-hero-nav,#moov-tv-screen .tv-search-clear{width:44px;height:44px;min-width:44px;min-height:44px}
 #moov-tv-screen .tv-see-all,#moov-tv-screen .tv-back,#moov-tv-screen .tv-msg-tool,#moov-tv-screen .tv-msg-react,#moov-tv-screen .tv-clear{min-height:44px;display:inline-flex;align-items:center;justify-content:center}
 #moov-tv-screen .tv-quick button{min-height:44px}
 #moov-tv-screen .tv-group-members label{min-height:44px}
 #moov-tv-screen select{min-height:44px}
 #moov-tv-screen .tv-chip,#moov-tv-screen .tv-tab,#moov-tv-screen .tv-btn{min-height:44px}
 #moov-tv-screen .tv-recent-x{width:44px;min-width:44px}
 #moov-tv-screen .tv-filters select,#moov-tv-screen .tv-list-tools select{flex:none}
}
@media(max-width:640px){
 #moov-tv-screen .tv-modal{padding-top:max(18px,env(safe-area-inset-top,0px))}
 #moov-tv-screen .tv-cookie{bottom:max(12px,env(safe-area-inset-bottom,0px))}
 #moov-tv-screen .tv-top-btn{right:max(14px,env(safe-area-inset-right,0px));bottom:max(14px,env(safe-area-inset-bottom,0px))}
}
@media(max-width:480px){
 #moov-tv-screen .tv-card,#moov-tv-screen .tv-rank .tv-card{flex-basis:min(202px,64vw);width:min(202px,64vw);min-width:min(202px,64vw);max-width:min(202px,64vw)}
 #moov-tv-screen .tv-grid .tv-card{width:100%;min-width:0;max-width:none}
 #moov-tv-screen .tv-actions .tv-btn{flex:1 1 auto;justify-content:center}
 #moov-tv-screen .tv-episode img{width:76px}
 #moov-tv-screen .tv-season-head{padding:12px 14px;gap:12px}
}
@media(max-height:500px) and (orientation:landscape){
 /* Deitado: barra compacta e destaques/modais sem passar da altura. */
 #moov-tv-screen .tv-top{padding-top:6px;padding-bottom:6px}
 #moov-tv-screen .tv-hero{min-height:0}
 #moov-tv-screen .tv-hero-body{padding-top:28px;padding-bottom:40px}
 #moov-tv-screen .tv-detail-hero{min-height:0}
 #moov-tv-screen .tv-detail-head{padding-top:52px;padding-bottom:22px}
 #moov-tv-screen .tv-modal{padding-top:max(12px,env(safe-area-inset-top,0px))}
 #moov-tv-screen .tv-modal-card{min-height:0}
 #moov-tv-screen .tv-cookie{max-height:calc(100dvh - 24px)}
 #moov-tv-screen .tv-lightbox{padding:max(12px,env(safe-area-inset-top,0px)) max(12px,env(safe-area-inset-right,0px)) max(12px,env(safe-area-inset-bottom,0px)) max(12px,env(safe-area-inset-left,0px))}
}
@supports(height:1svh){
 #moov-tv-screen .tv-hero{min-height:min(68svh,600px)}
 #moov-tv-screen .tv-detail-hero{min-height:min(88svh,860px)}
 @media(max-width:640px){#moov-tv-screen .tv-hero{min-height:70svh}}
 @media(max-width:480px){#moov-tv-screen .tv-hero{min-height:62svh}}
 @media(max-height:500px) and (orientation:landscape){#moov-tv-screen .tv-hero,#moov-tv-screen .tv-detail-hero{min-height:0}}
}

/* ===== Barra e destaque no telefone (3.245) =====
   A barra superior nao rola inteira escondendo busca/abas: primeira
   linha com marca, pesquisa e densidade; segunda com as abas rolando
   e Entrar fixo. Deitado (pouca altura) volta a uma linha compacta. */
@media(max-width:820px){
 #moov-tv-screen .tv-top{flex-wrap:wrap;overflow:visible;row-gap:6px;padding-top:max(8px,env(safe-area-inset-top,0px));padding-bottom:8px}
 #moov-tv-screen .tv-brand{order:1;margin-right:4px}
 #moov-tv-screen .tv-top .tv-searchbox{order:2;flex:1 1 0;width:auto;min-width:0;margin-left:0;min-height:44px}
 #moov-tv-screen .tv-top nav{order:4;display:flex;flex:1 1 0;min-width:0;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch}
 #moov-tv-screen .tv-top nav::-webkit-scrollbar{display:none}
  #moov-tv-screen .tv-tab{min-height:44px}
 /* Destaque: acoes sem ficar sob setas/pontos/pausar. */
 #moov-tv-screen .tv-hero-body{padding-bottom:118px}
 #moov-tv-screen .tv-hero-nav{bottom:66px;width:44px;height:44px}
 #moov-tv-screen .tv-hero-controls{bottom:max(14px,env(safe-area-inset-bottom,0px));right:max(14px,env(safe-area-inset-right,0px))}
 #moov-tv-screen .tv-hero-pause{width:44px;height:44px}
 /* Alvos de toque mesmo sem pointer:coarse (janela estreita no PC). */
 #moov-tv-screen .tv-chip,#moov-tv-screen .tv-btn,#moov-tv-screen select,#moov-tv-screen .tv-msg-tool,#moov-tv-screen .tv-msg-react,#moov-tv-screen .tv-clear,#moov-tv-screen .tv-back,#moov-tv-screen .tv-see-all{min-height:44px}
 #moov-tv-screen .tv-quick button{min-height:44px}
 #moov-tv-screen .tv-searchbox{min-height:44px}
}
@media(max-height:500px) and (orientation:landscape){
 #moov-tv-screen .tv-top{flex-wrap:nowrap;overflow-x:auto;row-gap:0}
 #moov-tv-screen .tv-top nav{display:contents}
 #moov-tv-screen .tv-brand{order:0}
 #moov-tv-screen .tv-top .tv-searchbox{order:0;flex:0 0 190px;width:190px;margin-left:auto}
 #moov-tv-screen .tv-hero-body{padding-bottom:64px}
 #moov-tv-screen .tv-hero-nav{bottom:14px}
}

/* ===== Canais e Eventos: TV ao vivo, EPG e agenda esportiva ===== */
#moov-tv-screen .tv-live-page{max-width:1440px;margin:0 auto;padding:8px max(var(--g),env(safe-area-inset-right,0px)) 34px max(var(--g),env(safe-area-inset-left,0px))}
#moov-tv-screen .tv-live-head{padding:22px 0 8px;text-align:center}
#moov-tv-screen .tv-live-head h1{margin:0;font-size:clamp(30px,4vw,44px);line-height:1.1;letter-spacing:-.02em}
#moov-tv-screen .tv-live-search-row{display:flex;justify-content:flex-end;align-items:center;gap:10px;margin:24px 0 30px}
#moov-tv-screen .tv-live-search{width:min(540px,62vw);min-height:50px;border-radius:999px;background:var(--moov-input-bg,#1a1a1a);border:1px solid var(--moov-input-border,rgba(255,255,255,.16));padding:5px 6px 5px 18px;box-shadow:0 10px 30px rgba(0,0,0,.22)}
#moov-tv-screen .tv-live-search input{min-width:0}
#moov-tv-screen .tv-live-search button{flex:none;width:44px;height:44px;border:0;border-radius:50%;background:var(--moov-btn-primary-bg);color:#fff;display:grid;place-items:center;cursor:pointer}
#moov-tv-screen .tv-live-refresh{flex:none;width:46px;height:46px;border-radius:50%;border:1px solid rgba(255,255,255,.14);background:#1d1d1d;color:#fff;display:grid;place-items:center;cursor:pointer}
#moov-tv-screen .tv-live-refresh[disabled]{opacity:.55;cursor:wait}
#moov-tv-screen .tv-live-section{margin:0 0 34px}
#moov-tv-screen .tv-live-section-head{display:flex;align-items:center;gap:12px;margin:0 0 16px}
#moov-tv-screen .tv-live-section-head::before{content:"";width:3px;height:25px;border-radius:3px;background:var(--red);flex:none}
#moov-tv-screen .tv-live-section-head h2{margin:0;font-size:21px;line-height:1.2}
#moov-tv-screen .tv-live-section-head span{color:#8f8f8f;font-size:13px;font-weight:700}
#moov-tv-screen .tv-channel-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(215px,1fr));gap:16px}
#moov-tv-screen .tv-channel-grid.is-liked{grid-template-columns:repeat(auto-fill,minmax(275px,1fr))}
#moov-tv-screen .tv-channel-card{position:relative;display:block;width:100%;padding:0;border:1px solid rgba(255,255,255,.08);border-radius:14px;background:#222;color:#fff;font:inherit;text-align:left;overflow:hidden;cursor:pointer;content-visibility:auto;contain-intrinsic-size:auto 215px;transition:transform .18s,border-color .18s}
#moov-tv-screen .tv-channel-card:hover{transform:translateY(-3px);border-color:rgba(255,77,87,.55)}
#moov-tv-screen .tv-channel-logo-area{height:138px;background:#ededed;display:grid;place-items:center;padding:20px 24px;box-sizing:border-box}
#moov-tv-screen .tv-channel-logo-area img{max-width:92%;max-height:100%;object-fit:contain;display:block}
#moov-tv-screen .tv-channel-logo-fallback{color:#222;font-size:30px;font-weight:900;letter-spacing:-.04em;text-align:center;overflow-wrap:anywhere}
#moov-tv-screen .tv-channel-card-body{display:block;padding:12px 14px 14px;min-height:58px;box-sizing:border-box}
#moov-tv-screen .tv-channel-name{display:block;font-size:15px;font-weight:800;line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#moov-tv-screen .tv-channel-now{display:block;margin-top:5px;color:#a8a8a8;font-size:12.5px;line-height:1.4;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
#moov-tv-screen .tv-channel-now b{color:#ff4d57}
#moov-tv-screen .tv-channel-liked{position:absolute;top:10px;right:10px;width:30px;height:30px;border-radius:50%;background:rgba(190,0,12,.94);color:#fff;display:grid;place-items:center;box-shadow:0 5px 16px rgba(0,0,0,.28)}
#moov-tv-screen .tv-live-tools{display:flex;align-items:center;justify-content:space-between;gap:14px;margin:-8px 0 28px}
#moov-tv-screen .tv-live-category{min-height:46px;max-width:min(280px,58vw);border:1px solid rgba(255,255,255,.14);border-radius:999px;background:#242424;color:#fff;font:inherit;font-weight:700;padding:0 42px 0 18px;cursor:pointer}
#moov-tv-screen .tv-live-only{display:inline-flex;align-items:center;gap:9px;min-height:46px;border:1px solid rgba(255,255,255,.14);border-radius:999px;background:#242424;color:#fff;font:inherit;font-weight:800;padding:0 18px;cursor:pointer}
#moov-tv-screen .tv-live-only i{width:9px;height:9px;border-radius:50%;background:#777;flex:none}
#moov-tv-screen .tv-live-only.is-active{border-color:rgba(255,77,87,.7);background:rgba(190,0,12,.22)}
#moov-tv-screen .tv-live-only.is-active i{background:#ff3542;box-shadow:0 0 0 5px rgba(255,53,66,.16)}
#moov-tv-screen .tv-event-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(330px,1fr));gap:16px}
#moov-tv-screen .tv-event-card{display:block;width:100%;min-height:178px;padding:16px;border:1px solid rgba(255,255,255,.1);border-radius:16px;background:linear-gradient(145deg,#202020,#171717);color:#fff;font:inherit;text-align:left;cursor:pointer;content-visibility:auto;contain-intrinsic-size:auto 178px;transition:transform .18s,border-color .18s}
#moov-tv-screen .tv-event-card:hover{transform:translateY(-3px);border-color:rgba(255,77,87,.5)}
#moov-tv-screen .tv-event-card.is-live{border-color:rgba(255,53,66,.65);box-shadow:0 0 0 1px rgba(255,53,66,.18),0 14px 34px rgba(190,0,12,.13)}
#moov-tv-screen .tv-event-top{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:24px}
#moov-tv-screen .tv-event-status{border-radius:999px;padding:4px 9px;background:rgba(255,255,255,.1);color:#ddd;font-size:10.5px;font-weight:900;letter-spacing:.06em;text-transform:uppercase}
#moov-tv-screen .tv-event-status.is-live{background:rgba(190,0,12,.28);color:#ff5964}
#moov-tv-screen .tv-event-status.is-upcoming{background:rgba(38,92,180,.32);color:#8dbbff}
#moov-tv-screen .tv-event-competition{color:#9a9a9a;font-size:10.5px;font-weight:800;letter-spacing:.07em;text-transform:uppercase;text-align:right;overflow-wrap:anywhere}
#moov-tv-screen .tv-event-match{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:start;gap:12px;margin:18px 0 12px}
#moov-tv-screen .tv-event-team{display:grid;justify-items:center;gap:8px;min-width:0;text-align:center}
#moov-tv-screen .tv-team-shield{width:58px;height:58px;border-radius:14px;background:#f2f2f2;display:grid;place-items:center;padding:7px;box-sizing:border-box;overflow:hidden}
#moov-tv-screen .tv-team-shield img{max-width:100%;max-height:100%;object-fit:contain;display:block}
#moov-tv-screen .tv-team-initials{color:#222;font-size:18px;font-weight:900;letter-spacing:-.03em}
#moov-tv-screen .tv-event-team strong{font-size:13.5px;line-height:1.3;overflow-wrap:anywhere}
#moov-tv-screen .tv-event-center{display:grid;justify-items:center;gap:2px;padding-top:8px;text-align:center}
#moov-tv-screen .tv-event-center small{color:#a8a8a8;font-size:12px}
#moov-tv-screen .tv-event-center strong{font-size:21px;line-height:1.1}
#moov-tv-screen .tv-event-center .is-live{color:#ff3542}
#moov-tv-screen .tv-event-category{text-align:center;color:#8f8f8f;font-size:12px;font-weight:700}
#moov-tv-screen .tv-live-empty{border:1px solid rgba(255,255,255,.09);border-radius:16px;background:#171717;padding:28px;text-align:center;color:#aaa}
#moov-tv-screen .tv-live-empty h2{color:#fff;margin:0 0 8px}
#moov-tv-screen .tv-live-detail{max-width:1180px;margin:0 auto;padding:6px max(var(--g),env(safe-area-inset-right,0px)) 38px max(var(--g),env(safe-area-inset-left,0px))}
#moov-tv-screen .tv-live-detail-top{display:flex;align-items:center;gap:13px;min-height:58px}
#moov-tv-screen .tv-live-back{flex:none;width:44px;height:44px;border-radius:50%;border:1px solid rgba(255,255,255,.14);background:#1d1d1d;color:#fff;display:grid;place-items:center;cursor:pointer}
#moov-tv-screen .tv-live-detail-top h1{flex:1;min-width:0;margin:0;font-size:clamp(19px,3vw,28px);line-height:1.2;overflow-wrap:anywhere}
#moov-tv-screen .tv-live-pill{flex:none;display:inline-flex;align-items:center;gap:7px;border:1px solid rgba(255,77,87,.55);border-radius:999px;background:var(--moov-btn-danger-soft-strong);color:#ff5964;padding:7px 12px;font-size:11px;font-weight:900;letter-spacing:.08em}
#moov-tv-screen .tv-live-pill i{width:8px;height:8px;border-radius:50%;background:#ff3542}
#moov-tv-screen .tv-live-hero{position:relative;aspect-ratio:16/7;min-height:300px;border-radius:18px;overflow:hidden;background:#111;border:1px solid rgba(255,255,255,.1)}
#moov-tv-screen .tv-live-hero>img{width:100%;height:100%;object-fit:cover;display:block}
#moov-tv-screen .tv-live-hero.is-logo{background:#ededed;display:grid;place-items:center;padding:42px;box-sizing:border-box}
#moov-tv-screen .tv-live-hero.is-logo>img{width:auto;height:auto;max-width:min(620px,86%);max-height:82%;object-fit:contain}
#moov-tv-screen .tv-live-hero-shade{position:absolute;inset:auto 0 0;height:48%;background:linear-gradient(transparent,rgba(0,0,0,.72));pointer-events:none}
#moov-tv-screen .tv-live-hero-teams{position:absolute;inset:auto 24px 24px;display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center;gap:18px}
#moov-tv-screen .tv-live-hero-teams .tv-team-shield{width:86px;height:86px;border-radius:20px}
#moov-tv-screen .tv-live-hero-teams .tv-event-team strong{font-size:18px;text-shadow:0 2px 12px #000}
#moov-tv-screen .tv-live-hero-versus{font-size:22px;font-weight:900;color:#fff;text-shadow:0 2px 12px #000}
#moov-tv-screen .tv-live-info-card{margin-top:16px;border:1px solid rgba(255,255,255,.09);border-radius:18px;background:#171717;padding:24px}
#moov-tv-screen .tv-live-info-card h2{margin:0 0 10px;font-size:clamp(23px,3.4vw,34px);line-height:1.15;overflow-wrap:anywhere}
#moov-tv-screen .tv-live-info-card p{margin:0;color:#bdbdbd;line-height:1.65;overflow-wrap:anywhere}
#moov-tv-screen .tv-live-meta{display:flex;flex-wrap:wrap;gap:9px;margin:14px 0}
#moov-tv-screen .tv-live-meta span{border-radius:999px;background:#262626;color:#ddd;padding:7px 12px;font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.05em}
#moov-tv-screen .tv-channel-profile{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:18px;align-items:start}
#moov-tv-screen .tv-channel-profile-logo{width:92px;height:92px;border-radius:16px;background:#f0f0f0;display:grid;place-items:center;padding:13px;box-sizing:border-box;overflow:hidden}
#moov-tv-screen .tv-channel-profile-logo img{max-width:100%;max-height:100%;object-fit:contain}
#moov-tv-screen .tv-channel-profile h2{font-size:27px;margin-bottom:4px}
#moov-tv-screen .tv-channel-profile .tv-live-category-label{color:#aaa;font-weight:700;margin-bottom:12px}
#moov-tv-screen .tv-like-btn{display:inline-flex;align-items:center;gap:8px;min-height:44px;border:1px solid rgba(255,77,87,.45);border-radius:999px;background:var(--moov-btn-danger-soft);color:#ff5964;font:inherit;font-weight:900;padding:0 17px;cursor:pointer}
#moov-tv-screen .tv-like-btn.is-liked{background:var(--moov-btn-primary-bg);color:#fff}
#moov-tv-screen .tv-now-next{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:16px}
#moov-tv-screen .tv-program-card{border:1px solid rgba(255,255,255,.09);border-radius:16px;background:#171717;overflow:hidden;min-width:0}
#moov-tv-screen .tv-program-media{position:relative;aspect-ratio:16/7;background:#242424;display:grid;place-items:center;overflow:hidden}
#moov-tv-screen .tv-program-media img{width:100%;height:100%;object-fit:cover;display:block}
#moov-tv-screen .tv-program-media.is-logo{background:#ededed;padding:24px;box-sizing:border-box}
#moov-tv-screen .tv-program-media.is-logo img{width:auto;height:auto;max-width:82%;max-height:100%;object-fit:contain}
#moov-tv-screen .tv-program-badge{position:absolute;top:12px;left:12px;border-radius:7px;background:rgba(0,0,0,.72);color:#fff;padding:5px 9px;font-size:10.5px;font-weight:900;letter-spacing:.07em}
#moov-tv-screen .tv-program-badge.is-now{background:var(--red)}
#moov-tv-screen .tv-program-body{padding:16px}
#moov-tv-screen .tv-program-body h3{margin:0 0 7px;font-size:17px;line-height:1.3;overflow-wrap:anywhere}
#moov-tv-screen .tv-program-time{color:#ff5964;font-weight:800;font-size:13.5px}
#moov-tv-screen .tv-program-body p{color:#aaa;line-height:1.55;margin:10px 0 0;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
#moov-tv-screen .tv-schedule-card{margin-top:16px;border:1px solid rgba(255,255,255,.09);border-radius:18px;background:#141414;padding:22px}
#moov-tv-screen .tv-schedule-head{display:flex;align-items:center;justify-content:space-between;gap:14px;margin-bottom:8px}
#moov-tv-screen .tv-schedule-head h2{margin:0;font-size:20px}
#moov-tv-screen .tv-schedule-head span{border-radius:7px;background:#2a2a2a;color:#ccc;padding:5px 9px;font-size:10.5px;font-weight:900;letter-spacing:.07em}
#moov-tv-screen .tv-schedule-note{color:#8f8f8f;font-size:13px;margin:0 0 14px}
#moov-tv-screen .tv-schedule-list{display:grid}
#moov-tv-screen .tv-schedule-item{display:grid;grid-template-columns:92px 18px minmax(0,1fr) auto;gap:13px;align-items:start;padding:16px 0;border-top:1px solid rgba(255,255,255,.08)}
#moov-tv-screen .tv-schedule-time{color:#ddd;font-weight:900;font-size:13.5px;line-height:1.45}
#moov-tv-screen .tv-schedule-dot{width:11px;height:11px;margin-top:4px;border-radius:50%;background:#555;box-shadow:0 0 0 5px rgba(255,255,255,.05)}
#moov-tv-screen .tv-schedule-item.is-now .tv-schedule-dot{background:#ff3542;box-shadow:0 0 0 5px rgba(255,53,66,.16)}
#moov-tv-screen .tv-schedule-item.is-past{opacity:.58}
#moov-tv-screen .tv-schedule-item h3{margin:0 0 5px;font-size:16px;line-height:1.35;overflow-wrap:anywhere}
#moov-tv-screen .tv-schedule-item p{margin:0;color:#aaa;line-height:1.55;overflow-wrap:anywhere}
#moov-tv-screen .tv-schedule-item img{width:112px;aspect-ratio:16/9;object-fit:cover;border-radius:10px;background:#242424}
#moov-tv-screen .tv-schedule-state{border-radius:999px;background:#262626;color:#ccc;padding:5px 9px;font-size:10.5px;font-weight:900;text-transform:uppercase;letter-spacing:.05em}
#moov-tv-screen .tv-schedule-item.is-now .tv-schedule-state{background:rgba(190,0,12,.25);color:#ff5964}
#moov-tv-screen .tv-recommended{margin-top:30px}
#moov-tv-screen .tv-live-more{display:flex;justify-content:center;margin-top:16px}
#moov-tv-screen .tv-live-more button{min-height:46px;border:1px solid rgba(255,255,255,.16);border-radius:999px;background:var(--moov-btn-surface-mid);color:#fff;font:inherit;font-weight:800;padding:0 22px;cursor:pointer}
#moov-tv-screen .tv-live-more button:hover{border-color:rgba(255,77,87,.6)}
@media(max-width:760px){
 #moov-tv-screen .tv-live-page{padding-top:2px;padding-bottom:26px}
 #moov-tv-screen .tv-live-head{padding-top:16px}
 #moov-tv-screen .tv-live-head h1{font-size:31px}
 #moov-tv-screen .tv-live-search-row{justify-content:stretch;margin:22px 0 28px}
 #moov-tv-screen .tv-live-search{flex:1;width:auto;min-width:0}
 #moov-tv-screen .tv-live-section{margin-bottom:28px}
 #moov-tv-screen .tv-live-section-head h2{font-size:19px}
 #moov-tv-screen .tv-channel-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
 #moov-tv-screen .tv-channel-grid.is-liked{grid-template-columns:repeat(2,minmax(0,1fr))}
 #moov-tv-screen .tv-channel-logo-area{height:auto;aspect-ratio:1.45;padding:13px 12px}
 #moov-tv-screen .tv-channel-card-body{padding:9px 10px 11px;min-height:54px}
 #moov-tv-screen .tv-channel-name{font-size:12.5px}
 #moov-tv-screen .tv-channel-now{font-size:10.5px;margin-top:3px}
 #moov-tv-screen .tv-channel-grid.is-liked .tv-channel-name{font-size:14px}
 #moov-tv-screen .tv-channel-grid.is-liked .tv-channel-now{font-size:11.5px}
 #moov-tv-screen .tv-event-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
 #moov-tv-screen .tv-event-card{min-height:168px;padding:12px}
 #moov-tv-screen .tv-event-competition{font-size:9px}
 #moov-tv-screen .tv-event-match{gap:7px;margin:15px 0 10px}
 #moov-tv-screen .tv-team-shield{width:46px;height:46px;border-radius:11px;padding:5px}
 #moov-tv-screen .tv-event-team strong{font-size:11.5px}
 #moov-tv-screen .tv-event-center{padding-top:5px}
 #moov-tv-screen .tv-event-center strong{font-size:18px}
 #moov-tv-screen .tv-live-tools{margin-top:-6px;gap:10px}
 #moov-tv-screen .tv-live-category{flex:1 1 auto;min-width:0}
 #moov-tv-screen .tv-live-only{flex:none}
 #moov-tv-screen .tv-channel-logo-fallback{font-size:21px}
 #moov-tv-screen .tv-channel-liked{width:27px;height:27px;top:7px;right:7px}
 #moov-tv-screen .tv-live-detail{padding-bottom:28px}
 #moov-tv-screen .tv-live-hero{aspect-ratio:16/10;min-height:0}
 #moov-tv-screen .tv-live-hero-teams{inset:auto 14px 14px;gap:10px}
 #moov-tv-screen .tv-live-hero-teams .tv-team-shield{width:64px;height:64px;border-radius:16px}
 #moov-tv-screen .tv-live-hero-teams .tv-event-team strong{font-size:14px}
 #moov-tv-screen .tv-live-info-card{padding:19px}
 #moov-tv-screen .tv-channel-profile{grid-template-columns:auto minmax(0,1fr)}
 #moov-tv-screen .tv-channel-profile-logo{width:76px;height:76px}
 #moov-tv-screen .tv-like-btn{grid-column:1/-1;justify-content:center}
 #moov-tv-screen .tv-now-next{gap:10px}
 #moov-tv-screen .tv-program-body{padding:13px}
 #moov-tv-screen .tv-program-body h3{font-size:14.5px}
 #moov-tv-screen .tv-schedule-card{padding:18px}
 #moov-tv-screen .tv-schedule-item{grid-template-columns:70px 14px minmax(0,1fr);gap:10px}
 #moov-tv-screen .tv-schedule-item img{display:none}
 #moov-tv-screen .tv-schedule-state{grid-column:3;justify-self:start}
}
@media(max-width:380px){
 #moov-tv-screen .tv-channel-grid{gap:8px}
 #moov-tv-screen .tv-channel-card-body{padding:8px}
 #moov-tv-screen .tv-channel-name{font-size:11.5px}
 #moov-tv-screen .tv-event-card{padding:10px}
 #moov-tv-screen .tv-event-status{font-size:9px;padding:4px 7px}
 #moov-tv-screen .tv-event-competition{display:none}
 #moov-tv-screen .tv-now-next{grid-template-columns:1fr}
 #moov-tv-screen .tv-live-only{padding:0 13px}
}
@media(max-height:500px) and (orientation:landscape){
 #moov-tv-screen .tv-live-head{padding-top:10px}
 #moov-tv-screen .tv-live-search-row{margin:14px 0 20px}
 #moov-tv-screen .tv-live-hero{aspect-ratio:21/8;min-height:240px}
 #moov-tv-screen .tv-channel-grid{grid-template-columns:repeat(auto-fill,minmax(180px,1fr))}
 #moov-tv-screen .tv-event-grid{grid-template-columns:repeat(auto-fill,minmax(300px,1fr))}
}

/* ===== Layout limpo: essencial primeiro, detalhes sob demanda ===== */
#moov-tv-screen .tv-page-head{padding-top:30px}
#moov-tv-screen .tv-section{padding-top:26px;padding-bottom:6px}
#moov-tv-screen .tv-section-head{margin-bottom:12px}
#moov-tv-screen .tv-section-head::before{width:3px;height:19px}
#moov-tv-screen .tv-section-head h2{font-size:clamp(17px,1.8vw,21px);font-weight:800}
#moov-tv-screen .tv-overview{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
#moov-tv-screen .tv-disclose{margin:14px var(--g) 4px;border:1px solid var(--moov-btn-border);border-radius:16px;background:var(--moov-btn-surface-low);overflow:hidden}
#moov-tv-screen .tv-disclose>summary{display:flex;align-items:center;gap:10px;min-height:52px;padding:0 18px;cursor:pointer;list-style:none;font-weight:800;font-size:15px;color:#f2f2f2}
#moov-tv-screen .tv-disclose>summary::-webkit-details-marker{display:none}
#moov-tv-screen .tv-disclose>summary::after{content:"";margin-left:auto;width:8px;height:8px;border-right:2px solid #999;border-bottom:2px solid #999;transform:rotate(45deg);transition:transform .18s;flex:none}
#moov-tv-screen .tv-disclose[open]>summary::after{transform:rotate(225deg)}
#moov-tv-screen .tv-disclose>summary small{color:#8f8f8f;font-weight:700;font-size:12.5px}
#moov-tv-screen .tv-disclose>summary:focus-visible{outline:2px solid var(--red);outline-offset:-2px}
#moov-tv-screen .tv-disclose-body{padding:4px 0 16px;border-top:1px solid rgba(255,255,255,.07)}
#moov-tv-screen .tv-disclose-body .tv-section{padding-top:18px}
#moov-tv-screen .tv-disclose-body .tv-filters,#moov-tv-screen .tv-disclose-body .tv-list-tools,#moov-tv-screen .tv-disclose-body .tv-presets{padding-left:18px;padding-right:18px}
#moov-tv-screen .tv-home-extra{display:none}
#moov-tv-screen .tv-home-more{display:flex;justify-content:center;padding:26px var(--g) 10px}
#moov-tv-screen .tv-home-more button{min-height:46px;border:1px solid rgba(255,255,255,.16);border-radius:999px;background:var(--moov-btn-surface-low);color:#fff;font:inherit;font-weight:800;padding:0 24px;cursor:pointer}
#moov-tv-screen .tv-home-more button:hover{border-color:rgba(255,77,87,.6)}
#moov-tv-screen .tv-actions .tv-disclose{margin:0;border:0;background:none;overflow:visible}
#moov-tv-screen .tv-actions .tv-disclose>summary{min-height:44px;border:1px solid rgba(255,255,255,.22);border-radius:999px;padding:0 18px;background:var(--moov-btn-on-media-bg);font-size:14px}
#moov-tv-screen .tv-actions .tv-disclose-body{display:flex;flex-wrap:wrap;gap:10px;padding:12px 0 0;border-top:0}
#moov-tv-screen .tv-msg-tabs{display:flex;gap:8px;margin:18px 0 4px}
#moov-tv-screen .tv-msg-tabs button{min-height:44px;border:1px solid var(--moov-btn-border);border-radius:999px;background:var(--moov-btn-surface-low);color:#ccc;font:inherit;font-weight:800;padding:0 20px;cursor:pointer}
#moov-tv-screen .tv-msg-tabs button.is-active{background:var(--moov-btn-primary-bg);border-color:var(--red);color:#fff}
#moov-tv-screen .tv-screen-tabs{display:flex;gap:8px;padding:16px var(--g) 2px;overflow-x:auto;scrollbar-width:none}
#moov-tv-screen .tv-screen-tabs::-webkit-scrollbar{display:none}
#moov-tv-screen .tv-screen-tabs button{flex:none;min-height:44px;border:1px solid var(--moov-btn-border);border-radius:999px;background:var(--moov-btn-surface-low);color:#ccc;font:inherit;font-weight:800;padding:0 20px;cursor:pointer}
#moov-tv-screen .tv-screen-tabs button.is-active{background:var(--moov-btn-primary-bg);border-color:var(--red);color:#fff}
#moov-tv-screen .tv-screen-tabs button:focus-visible{outline:2px solid var(--red);outline-offset:2px}
#moov-tv-screen .tv-inline-disclose{margin:10px 0 0;border:1px solid var(--moov-btn-border);border-radius:14px;background:var(--moov-btn-card-bg)}
#moov-tv-screen .tv-inline-disclose>summary{min-height:44px;display:flex;align-items:center;padding:0 16px;cursor:pointer;font-weight:800;font-size:14px;list-style:none}
#moov-tv-screen .tv-inline-disclose>summary::-webkit-details-marker{display:none}
#moov-tv-screen .tv-inline-disclose .tv-inline-body{padding:2px 16px 14px}
#moov-tv-screen .tv-conv-options{margin-top:12px}
#moov-tv-screen .tv-conv-options .tv-inline-body{display:flex;flex-wrap:wrap;gap:8px}
#moov-tv-screen .tv-social{display:block}
#moov-tv-screen .tv-social-card{margin-top:14px}
#moov-tv-screen [hidden]{display:none!important}
#moov-tv-screen .tv-msg-note{color:#8f8f8f;font-size:13px;margin:12px 0 0}
#moov-tv-screen .tv-live-info-card p{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
#moov-tv-screen .tv-channel-profile p{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
#moov-tv-screen .tv-auth p{line-height:1.55}
#moov-tv-screen .tv-screen-tabs{position:sticky;top:64px;z-index:20;background:var(--moov-btn-on-media-solid);backdrop-filter:blur(14px);padding-top:12px;padding-bottom:12px}
#moov-tv-screen .tv-tab-panel[hidden]{display:none!important}
#moov-tv-screen .tv-tab-panel>.tv-section:first-child{padding-top:18px}
#moov-tv-screen .tv-quick{left:10px;right:10px;bottom:58px;justify-content:space-between}
#moov-tv-screen .tv-quick button{flex:none;width:44px;height:44px;min-height:44px;padding:0;border-radius:50%;font-size:0;display:grid;place-items:center}
#moov-tv-screen .tv-quick button svg{width:18px;height:18px}
#moov-tv-screen .tv-stats{gap:10px}
#moov-tv-screen .tv-stat{padding:14px 16px}
#moov-tv-screen .tv-about .tv-screen-tabs{padding-left:0;padding-right:0}
@media(max-width:820px){
 #moov-tv-screen .tv-screen-tabs{top:104px;padding-left:14px;padding-right:14px}
 #moov-tv-screen .tv-screen-tabs button{padding:0 16px}
 #moov-tv-screen .tv-stats{grid-template-columns:repeat(3,minmax(0,1fr))}
}
@media(max-height:500px) and (orientation:landscape){
 #moov-tv-screen .tv-screen-tabs{top:56px}
}
@media(max-width:820px){
 #moov-tv-screen .tv-top nav{order:4}
 #moov-tv-screen .tv-disclose{margin-left:14px;margin-right:14px}
 #moov-tv-screen .tv-quick{left:6px;right:6px;bottom:52px;justify-content:space-between}
 #moov-tv-screen .tv-quick button{flex:none;width:44px;height:44px;min-height:44px;padding:0;border-radius:50%;font-size:0;display:grid;place-items:center}
 #moov-tv-screen .tv-quick button svg{width:18px;height:18px}
 #moov-tv-screen .tv-section{padding-top:22px}
 #moov-tv-screen .tv-page-head{padding-top:22px}
}
@media(max-height:500px) and (orientation:landscape){
}
#moov-tv-screen .tv-home-tabs{margin-top:8px}
#moov-tv-screen .tv-home-panel-wrap[hidden]{display:none!important}
#moov-tv-screen .tv-live-detail .tv-screen-tabs{padding-left:0;padding-right:0;position:static;background:none;backdrop-filter:none}
#moov-tv-screen .tv-msg-more{position:relative}
#moov-tv-screen .tv-msg-more>summary{min-width:44px;min-height:44px;display:grid;place-items:center;list-style:none;cursor:pointer;border-radius:999px;color:#bbb}
#moov-tv-screen .tv-msg-more>summary::-webkit-details-marker{display:none}
#moov-tv-screen .tv-msg-more>summary:focus-visible{outline:2px solid var(--red);outline-offset:2px}
#moov-tv-screen .tv-msg-more-menu{position:absolute;right:0;bottom:calc(100% + 6px);z-index:30;display:grid;gap:4px;min-width:150px;padding:8px;border:1px solid rgba(255,255,255,.12);border-radius:14px;background:#1d1d1d;box-shadow:0 18px 44px rgba(0,0,0,.5)}
#moov-tv-screen .tv-msg-more-menu .tv-msg-tool{justify-content:flex-start;text-align:left}
#moov-tv-screen .tv-filter-count{display:inline-grid;place-items:center;min-width:22px;height:22px;padding:0 6px;border-radius:999px;background:var(--red);color:#fff;font-size:12px;font-weight:800}
@media(max-width:820px){
 #moov-tv-screen .tv-home-tabs{top:104px}
 #moov-tv-screen .tv-live-detail .tv-screen-tabs{overflow-x:auto}
}

/* ===== Consistencia visual: moderno, simplificado e discreto =====
   Uma so linguagem para botoes, chips, abas, titulos e paineis em
   todas as telas. Sem icones em titulos de secao. */
#moov-tv-screen .tv-page-head{padding-top:26px;padding-bottom:2px}
#moov-tv-screen .tv-page-head h1{font-size:clamp(26px,3vw,36px);font-weight:800;margin:0}
#moov-tv-screen .tv-section{padding-top:24px}
#moov-tv-screen .tv-section-head{margin-bottom:12px;gap:10px}
#moov-tv-screen .tv-section-head h2{font-size:clamp(17px,1.8vw,21px);font-weight:800;letter-spacing:-.02em}
#moov-tv-screen .tv-btn{min-height:44px;padding:11px 22px;font-size:14.5px;font-weight:700;border-radius:999px}
#moov-tv-screen .tv-chip{min-height:40px;padding:8px 15px;font-size:13.5px;font-weight:700;border-radius:999px}
#moov-tv-screen .tv-tab{font-size:14px;font-weight:700}
#moov-tv-screen .tv-screen-tabs button,#moov-tv-screen .tv-msg-tabs button{font-size:14px;font-weight:700;padding:0 18px}
#moov-tv-screen .tv-disclose{border-radius:16px;background:var(--moov-btn-surface-low)}
#moov-tv-screen .tv-disclose>summary{min-height:50px;font-size:14.5px;font-weight:800}
#moov-tv-screen .tv-empty{padding:44px var(--g);text-align:center;color:#a3a3a3}
#moov-tv-screen .tv-empty h2{color:#f5f5f5;font-size:20px;margin:0 0 8px}
#moov-tv-screen .tv-empty p{margin:0 auto 18px;max-width:420px;line-height:1.55}
#moov-tv-screen .tv-search-count{color:#8f8f8f;font-size:13px;padding:10px var(--g) 0;margin:0}
#moov-tv-screen .tv-loadmore{display:flex;margin:22px auto 8px}
#moov-tv-screen .tv-genres{padding-top:14px}
#moov-tv-screen .tv-msg-note{margin-top:10px}
#moov-tv-screen button:focus-visible,#moov-tv-screen a:focus-visible,
#moov-tv-screen input:focus-visible,#moov-tv-screen select:focus-visible,
#moov-tv-screen textarea:focus-visible,#moov-tv-screen summary:focus-visible{
 outline:2px solid var(--red);outline-offset:2px}
@media(max-width:820px){
 #moov-tv-screen .tv-page-head{padding-top:20px}
 #moov-tv-screen .tv-section{padding-top:20px}
 #moov-tv-screen .tv-btn{padding:11px 18px}
 #moov-tv-screen .tv-chip{min-height:44px}
 #moov-tv-screen .tv-screen-tabs button,#moov-tv-screen .tv-msg-tabs button{padding:0 15px}
 #moov-tv-screen .tv-empty{padding:36px 18px}
}
@media(max-height:500px) and (orientation:landscape){
 #moov-tv-screen .tv-page-head{padding-top:14px}
 #moov-tv-screen .tv-section{padding-top:16px}
}

/* ===== Rodada de simplificação: uma linguagem só =====
   Menos caixas, menos vermelho decorativo, abas discretas e
   ferramentas secundárias sob demanda. Sem ícones em títulos. */
#moov-tv-screen{--tv-surface:#141414;--tv-surface-2:#1b1b1b;--tv-line:rgba(255,255,255,.09);--tv-muted:#a3a3a3}
#moov-tv-screen .tv-top{gap:2px;padding-top:8px;padding-bottom:8px;background:rgba(10,10,10,.9)}
#moov-tv-screen .tv-brand{font-size:19px;margin-right:12px}
#moov-tv-screen .tv-tab{text-transform:none;letter-spacing:0;font-size:14px;font-weight:700;color:#b8b8b8;padding:8px 12px}
#moov-tv-screen .tv-tab:hover{color:#fff;background:var(--moov-btn-bg-subtle)}
#moov-tv-screen .tv-tab.is-active{color:#fff;background:var(--moov-btn-bg-hover-soft)}
#moov-tv-screen .tv-page-head{padding-top:24px}
#moov-tv-screen .tv-page-head h1{font-size:clamp(25px,2.8vw,34px);letter-spacing:-.025em}
#moov-tv-screen .tv-section{padding-top:22px}
#moov-tv-screen .tv-section-head{margin-bottom:11px}
#moov-tv-screen .tv-section-head::before{width:3px;height:18px;border-radius:3px}
#moov-tv-screen .tv-section-head h2{font-size:clamp(16.5px,1.7vw,20px)}
#moov-tv-screen .tv-screen-tabs,#moov-tv-screen .tv-msg-tabs{gap:4px}
#moov-tv-screen .tv-screen-tabs button,#moov-tv-screen .tv-msg-tabs button{min-height:42px;border-color:transparent;background:transparent;color:#a8a8a8;padding:0 16px}
#moov-tv-screen .tv-screen-tabs button:hover,#moov-tv-screen .tv-msg-tabs button:hover{color:#fff;background:var(--moov-btn-bg-subtle)}
#moov-tv-screen .tv-screen-tabs button.is-active,#moov-tv-screen .tv-msg-tabs button.is-active{background:var(--moov-btn-danger-soft);border-color:rgba(230,9,20,.38);color:#fff}
#moov-tv-screen .tv-chip{background:var(--moov-btn-card-bg);border-color:var(--tv-line);color:#cfcfcf}
#moov-tv-screen .tv-chip:hover{color:#fff;border-color:rgba(255,255,255,.24)}
#moov-tv-screen .tv-chip.is-active,#moov-tv-screen .tv-chip.is-on{background:var(--moov-btn-primary-bg);border-color:var(--red);color:#fff}
#moov-tv-screen .tv-btn-ghost{background:var(--moov-btn-card-bg);border-color:rgba(255,255,255,.16)}
#moov-tv-screen .tv-disclose{background:var(--tv-surface);border-color:var(--tv-line);border-radius:16px}
#moov-tv-screen .tv-disclose>summary{min-height:48px;font-size:14px}
#moov-tv-screen .tv-tool-disclose{display:inline-block;margin:0;vertical-align:middle}
#moov-tv-screen .tv-tool-disclose>summary{min-height:44px;padding:0 16px;font-size:13.5px}
#moov-tv-screen .tv-tool-disclose .tv-disclose-body{display:flex;flex-wrap:wrap;gap:9px;align-items:center;padding:12px 14px}
#moov-tv-screen .tv-stat,#moov-tv-screen .tv-social-card,#moov-tv-screen .tv-msg-composer,#moov-tv-screen .tv-auth,#moov-tv-screen .tv-schedule-card,#moov-tv-screen .tv-live-info-card{border-color:var(--tv-line);background:var(--tv-surface);box-shadow:none}
#moov-tv-screen .tv-searchbox{background:var(--moov-input-bg,#1a1a1a);border-color:var(--moov-input-border,rgba(255,255,255,.16))}
#moov-tv-screen select,#moov-tv-screen .tv-msg-composer select{background:var(--moov-input-bg,#1a1a1a);border-color:var(--moov-input-border,rgba(255,255,255,.16));color:#fff}
#moov-tv-screen .tv-empty{padding-top:38px;padding-bottom:38px}
#moov-tv-screen .tv-empty p{color:var(--tv-muted)}
#moov-tv-screen .tv-msg-composer{position:sticky;bottom:max(10px,env(safe-area-inset-bottom,0px));z-index:25;margin-top:14px;background:var(--moov-btn-on-media-solid);backdrop-filter:blur(14px)}
#moov-tv-screen .tv-msg-feed{margin-top:14px}
#moov-tv-screen .tv-friend-more .tv-msg-more-menu{top:calc(100% + 6px);bottom:auto}
#moov-tv-screen .tv-custom-more .tv-msg-more-menu{top:calc(100% + 6px);bottom:auto}
#moov-tv-screen .tv-auth{max-width:480px;margin-top:36px;border-radius:20px;padding:26px}
#moov-tv-screen .tv-auth h1{font-size:27px}
#moov-tv-screen .tv-auth-note{color:var(--tv-muted);font-size:13.5px}
#moov-tv-screen .tv-agenda-count{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
#moov-tv-screen .tv-detail-hero{min-height:min(72svh,720px)}
#moov-tv-screen .tv-detail-poster{display:block;width:clamp(150px,18vw,220px);aspect-ratio:2/3;object-fit:cover;border-radius:16px}
#moov-tv-screen .tv-detail-info h1{font-size:clamp(36px,5vw,64px)}
#moov-tv-screen .tv-profile>img{width:clamp(150px,18vw,200px);height:auto;aspect-ratio:2/3;border-radius:16px;object-fit:cover}
#moov-tv-screen .tv-mini-more{position:relative;display:inline-block}
#moov-tv-screen .tv-mini-more>summary{list-style:none;width:44px;height:44px;display:grid;place-items:center;border-radius:50%;cursor:pointer;color:#ddd}
#moov-tv-screen .tv-mini-more>summary::-webkit-details-marker{display:none}
#moov-tv-screen .tv-mini-more>summary:hover{background:rgba(255,255,255,.08)}
#moov-tv-screen .tv-mini-menu{position:absolute;top:calc(100% + 6px);right:0;z-index:70;min-width:200px;padding:6px;border:1px solid rgba(255,255,255,.12);border-radius:14px;background:#1b1b1b;box-shadow:0 22px 50px rgba(0,0,0,.55);display:grid;gap:2px}
#moov-tv-screen .tv-mini-menu .tv-chip{justify-content:flex-start;width:100%;min-height:44px;border:0;background:none}
#moov-tv-screen .tv-home-tools{padding-top:10px}
@media(max-width:820px){#moov-tv-screen .tv-list-tools .tv-searchbox{flex:1 1 100%;order:2}}

#moov-tv-screen .tv-dskel{overflow:hidden}
#moov-tv-screen .tv-dskel-hero{position:relative;min-height:min(72svh,760px);display:flex;align-items:flex-end;padding:76px var(--g,48px) 34px;background:linear-gradient(180deg,#1b1b1b,#121212)}
#moov-tv-screen .tv-dskel-info{width:min(680px,100%)}
#moov-tv-screen .tv-dskel-line{border-radius:8px;background:linear-gradient(100deg,rgba(255,255,255,.09) 40%,rgba(255,255,255,.18) 50%,rgba(255,255,255,.09) 60%);background-size:200% 100%;animation:tv-shimmer 1.2s infinite}
#moov-tv-screen .tv-dskel-title{height:52px;width:min(480px,80%);margin-bottom:16px}
#moov-tv-screen .tv-dskel-meta{height:16px;width:min(340px,60%);margin-bottom:14px}
#moov-tv-screen .tv-dskel-text{height:14px;width:100%;margin-bottom:8px}
#moov-tv-screen .tv-dskel-text.short{width:72%}
#moov-tv-screen .tv-dskel-actions{display:flex;gap:12px;margin-top:22px}
#moov-tv-screen .tv-dskel-btn{height:48px;width:170px;border-radius:999px}
#moov-tv-screen .tv-dskel-btn.small{width:120px}
#moov-tv-screen .tv-dskel-section{padding:30px var(--g,48px) 10px}
#moov-tv-screen .tv-dskel-head{height:26px;width:180px;margin-bottom:8px}
#moov-tv-screen .tv-dskel-ep{display:flex;gap:20px;align-items:flex-start;padding:22px 4px;border-bottom:1px solid rgba(255,255,255,.12)}
#moov-tv-screen .tv-dskel-thumb{width:200px;flex:none;aspect-ratio:16/9;border-radius:8px}
#moov-tv-screen .tv-dskel-ep-main{flex:1;min-width:0;padding-top:2px}
#moov-tv-screen .tv-dskel-ep-title{height:18px;width:min(320px,60%);margin-bottom:10px}
#moov-tv-screen .tv-dskel-runtime{height:16px;width:64px;flex:none}
@media(max-width:760px){
 #moov-tv-screen .tv-dskel-hero{padding:76px 16px 24px;min-height:56svh}
 #moov-tv-screen .tv-dskel-section{padding:24px 16px 8px}
 #moov-tv-screen .tv-dskel-thumb{width:128px}
 #moov-tv-screen .tv-dskel-title{height:38px}
}
#moov-tv-screen .tv-grid-skel{aspect-ratio:2/3;border-radius:14px;background:linear-gradient(100deg,#1c1c1c 40%,#2a2a2a 50%,#1c1c1c 60%);background-size:200% 100%;animation:tv-shimmer 1.2s infinite}
@media(hover:none){#moov-tv-screen .tv-quick{position:absolute;left:10px;right:10px;bottom:76px;margin-top:0;opacity:1;transform:none;pointer-events:auto}}
@media(max-width:820px){
 #moov-tv-screen .tv-top{row-gap:4px;padding-top:max(6px,env(safe-area-inset-top,0px));padding-bottom:6px}
 #moov-tv-screen .tv-top nav{order:4}
 #moov-tv-screen .tv-screen-tabs{top:100px}
 #moov-tv-screen .tv-home-tabs{top:100px}
 #moov-tv-screen .tv-page-head{padding-top:18px}
 #moov-tv-screen .tv-section{padding-top:19px}
 #moov-tv-screen .tv-tool-disclose{flex:1 1 auto}
 #moov-tv-screen .tv-tool-disclose>summary{justify-content:center}
 #moov-tv-screen .tv-msg-composer{bottom:max(8px,env(safe-area-inset-bottom,0px));padding:12px}
 #moov-tv-screen .tv-auth{margin-top:18px;padding:20px}
 #moov-tv-screen .tv-detail-hero{min-height:0}
 #moov-tv-screen .tv-detail-head{flex-direction:row;align-items:flex-end;gap:16px;padding-top:56px}
 #moov-tv-screen .tv-detail-poster{width:118px}
 #moov-tv-screen .tv-detail-info h1{font-size:clamp(30px,9vw,42px)}
 #moov-tv-screen .tv-profile>img{width:132px}
}
@media(hover:none) and (max-width:820px){#moov-tv-screen .tv-quick{left:6px;right:6px;bottom:70px}}
@media(max-height:500px) and (orientation:landscape){
 #moov-tv-screen .tv-screen-tabs{top:54px}
}
/* ===== Simplificação: essencial na tela, resto sob demanda ===== */
#moov-tv-screen .tv-icon-btn{width:44px;height:44px;padding:0;display:grid;place-items:center;border-radius:50%}
#moov-tv-screen .tv-home-tools{padding-top:12px;gap:8px}
#moov-tv-screen .tv-overview{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
#moov-tv-screen .tv-tagline{display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden;font-size:14.5px;margin-bottom:10px}
#moov-tv-screen .tv-badge{background:rgba(0,0,0,.62);color:#f5c542;font-size:11px;padding:3px 6px;border-radius:6px}
#moov-tv-screen .tv-badge-type{background:rgba(0,0,0,.62);color:#e8e8e8}
#moov-tv-screen .tv-card-sub{font-size:12px;color:#7d7d7d}
#moov-tv-screen .tv-see-all{border-color:transparent;color:#b8b8b8;padding:7px 10px}
#moov-tv-screen .tv-see-all:hover{color:#fff;background:rgba(255,255,255,.06)}
#moov-tv-screen #moov-tv-screen .tv-browse-tools{display:flex;align-items:flex-start;gap:10px;padding:6px var(--g) 2px;flex-wrap:wrap}
#moov-tv-screen .tv-browse-tools .tv-filters{padding:0;flex:1 1 240px;max-width:420px}
#moov-tv-screen .tv-browse-tools .tv-disclose{margin:0;flex:0 1 auto;border:0;background:none;overflow:visible}
#moov-tv-screen .tv-browse-tools .tv-disclose>summary{width:max-content;min-height:44px;border:1px solid var(--tv-line);border-radius:999px;padding:0 18px;background:var(--moov-btn-card-bg)}
#moov-tv-screen .tv-browse-tools .tv-disclose[open]{flex-basis:100%}
#moov-tv-screen .tv-browse-tools .tv-disclose-body{margin-top:10px;border:1px solid var(--tv-line);border-radius:16px;background:var(--tv-surface)}
#moov-tv-screen .tv-genre-fav{opacity:.55}
#moov-tv-screen .tv-genre-wrap:hover .tv-genre-fav,#moov-tv-screen .tv-genre-fav:focus-visible,#moov-tv-screen .tv-genre-fav[aria-pressed="true"]{opacity:1}
#moov-tv-screen .tv-season-head p,#moov-tv-screen .tv-ep-overview,#moov-tv-screen .tv-next-ep p:last-child{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
#moov-tv-screen #tv-msg-text{min-height:48px;max-height:140px;resize:vertical}
#moov-tv-screen .tv-msg-composer-foot{margin-top:8px}
#moov-tv-screen .tv-auth p{color:var(--tv-muted)}
@media(max-width:820px){
 #moov-tv-screen .tv-browse-tools{padding-left:14px;padding-right:14px}
 #moov-tv-screen .tv-browse-tools .tv-filters{max-width:none}
 #moov-tv-screen .tv-overview{-webkit-line-clamp:3}
 #moov-tv-screen .tv-tagline{display:none}
 #moov-tv-screen .tv-genre-fav{opacity:.85}
}
@media(max-height:500px) and (orientation:landscape){
 #moov-tv-screen .tv-home-tools{padding-top:8px}
 #moov-tv-screen .tv-overview{-webkit-line-clamp:2}
}

#moov-tv-screen .tv-stats{gap:26px;margin-bottom:6px}
#moov-tv-screen .tv-stat{background:none;border:0;padding:4px 0}
#moov-tv-screen .tv-stat b{font-size:21px}
#moov-tv-screen .tv-stat span{font-size:12px;color:#8a8a8a}
#moov-tv-screen .tv-agenda-filter{padding-top:8px}
#moov-tv-screen .tv-channel-now{display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden}
#moov-tv-screen .tv-event-card{min-height:0}
#moov-tv-screen .tv-live-head{padding-bottom:2px}
#moov-tv-screen .tv-friend small{color:#8a8a8a}
#moov-tv-screen .tv-conv-main small{display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden}
@media(max-width:820px){
 #moov-tv-screen .tv-stats{gap:16px 20px}
 #moov-tv-screen .tv-stat b{font-size:19px}
}


/* ===== Integração das auditorias: barras, telas e respiro =====
   Camada final e única para corrigir alturas herdadas sem empilhar
   regras conflitantes nas telas. */
#moov-tv-screen{--tv-bar-h:60px;--tv-sticky-top:var(--tv-bar-h)}
#moov-tv-screen .tv-scroll{height:100%;padding-bottom:max(18px,env(safe-area-inset-bottom,0px));scroll-padding-top:calc(var(--tv-sticky-top) + 12px)}
#moov-tv-screen .tv-top{min-height:var(--tv-bar-h);flex-wrap:nowrap;overflow:visible;padding-top:8px;padding-bottom:8px;padding-left:max(var(--g),env(safe-area-inset-left,0px));padding-right:max(var(--g),env(safe-area-inset-right,0px))}
#moov-tv-screen .tv-top nav{display:flex;align-items:center;gap:2px;min-width:0;overflow:visible}
#moov-tv-screen .tv-brand{display:none}
#moov-tv-screen .tv-tab{min-height:44px;display:inline-flex;align-items:center;justify-content:center;padding:8px 11px}
#moov-tv-screen .tv-screen-tabs{top:var(--tv-sticky-top);scroll-padding-inline:14px}
#moov-tv-screen .tv-screen-tabs button,#moov-tv-screen .tv-msg-tabs button{min-height:44px}
#moov-tv-screen .tv-hero{min-height:min(58svh,560px)}
#moov-tv-screen .tv-hero-body{padding-top:34px;padding-bottom:54px}
#moov-tv-screen .tv-detail-hero{min-height:min(62svh,640px)}
#moov-tv-screen .tv-detail-head{align-items:flex-end;gap:clamp(18px,3vw,34px);padding-top:64px;padding-bottom:30px}
#moov-tv-screen .tv-detail-poster{width:clamp(148px,17vw,205px);flex:none}
#moov-tv-screen .tv-detail-info{flex:1 1 auto;min-width:0}
#moov-tv-screen .tv-detail-info h1{max-width:18ch;overflow-wrap:anywhere}
#moov-tv-screen .tv-kicker{display:inline-flex;flex-wrap:wrap;align-items:center;gap:4px 10px;max-width:100%;line-height:1.45;white-space:normal}
#moov-tv-screen .tv-kicker .tv-icon{flex:none}
#moov-tv-screen .tv-detail-info .tv-actions{align-items:center;max-width:860px}
#moov-tv-screen .tv-filters,#moov-tv-screen .tv-list-tools,#moov-tv-screen .tv-live-tools{flex-wrap:wrap;overflow:visible}
#moov-tv-screen .tv-filters select,#moov-tv-screen .tv-list-tools select{min-height:44px;min-width:0;max-width:100%}
#moov-tv-screen .tv-chip,#moov-tv-screen .tv-msg-tool,#moov-tv-screen .tv-msg-react,#moov-tv-screen .tv-clear,#moov-tv-screen .tv-back,#moov-tv-screen .tv-see-all{min-height:44px}
#moov-tv-screen .tv-event-card{min-width:0;overflow:hidden}
#moov-tv-screen .tv-event-top{gap:8px}
#moov-tv-screen .tv-event-competition{min-width:0;overflow-wrap:anywhere}
#moov-tv-screen .tv-event-match{grid-template-columns:minmax(0,1fr) minmax(58px,auto) minmax(0,1fr)}
#moov-tv-screen .tv-event-team{min-width:0}
#moov-tv-screen .tv-event-team strong{max-width:100%;overflow-wrap:anywhere}
#moov-tv-screen .tv-msg-wrap{max-width:1240px}
#moov-tv-screen .tv-msg-thread-head{display:none}
#moov-tv-screen .tv-conv{min-height:56px}
#moov-tv-screen .tv-group-members label{min-height:44px}
@media(min-width:1024px){
 #moov-tv-screen .tv-msg-wrap{display:grid;grid-template-columns:minmax(320px,380px) minmax(0,1fr);column-gap:22px;align-items:start}
 #moov-tv-screen .tv-msg-wrap>.tv-section-head,#moov-tv-screen .tv-msg-wrap>.tv-msg-tabs{grid-column:1/-1}
 #moov-tv-screen .tv-msg-wrap>.tv-social{grid-column:1;grid-row:3/span 4;position:sticky;top:calc(var(--tv-sticky-top) + 14px);max-height:calc(100dvh - var(--tv-sticky-top) - 28px);overflow:auto;overscroll-behavior:contain;padding-right:2px}
 #moov-tv-screen .tv-msg-wrap>.tv-msg-thread-head,#moov-tv-screen .tv-msg-wrap>.tv-disclose,#moov-tv-screen .tv-msg-wrap>.tv-msg-feed,#moov-tv-screen .tv-msg-wrap>.tv-msg-composer{grid-column:2;min-width:0}
 #moov-tv-screen .tv-msg-thread-head{display:flex;align-items:center;gap:10px;margin:14px 0 0;padding:12px 16px;border:1px solid var(--tv-line);border-radius:16px;background:var(--tv-surface)}
 #moov-tv-screen .tv-msg-thread-head b{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
 #moov-tv-screen .tv-msg-back{display:none}
}
@media(min-width:821px) and (max-width:1100px){
 #moov-tv-screen{--g:22px}
 #moov-tv-screen .tv-brand{margin-right:2px;font-size:17px}
 #moov-tv-screen .tv-tab{padding:8px 8px;font-size:13px}
 #moov-tv-screen .tv-detail-poster{width:150px}
 #moov-tv-screen .tv-detail-info h1{font-size:clamp(34px,5vw,50px)}
}
@media(max-width:820px){
 #moov-tv-screen{--tv-bar-h:104px;--tv-sticky-top:calc(104px + env(safe-area-inset-top,0px))}
 #moov-tv-screen .tv-top{min-height:calc(var(--tv-bar-h) + env(safe-area-inset-top,0px));flex-wrap:wrap;overflow:visible;row-gap:4px;padding-top:max(6px,env(safe-area-inset-top,0px));padding-bottom:6px;padding-left:max(14px,env(safe-area-inset-left,0px));padding-right:max(14px,env(safe-area-inset-right,0px))}
 #moov-tv-screen .tv-top nav{order:4;flex:1 1 100%;width:100%;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch;scroll-padding-inline:14px}
 #moov-tv-screen .tv-top nav::-webkit-scrollbar{display:none}
 #moov-tv-screen .tv-screen-tabs{top:var(--tv-sticky-top)}
 #moov-tv-screen .tv-hero{min-height:min(54svh,520px)}
 #moov-tv-screen .tv-hero-body{padding-top:26px;padding-bottom:96px}
 #moov-tv-screen .tv-detail-hero{min-height:0}
 #moov-tv-screen .tv-detail-head{padding-top:60px;padding-bottom:24px}
 #moov-tv-screen .tv-detail-poster{width:112px}
 #moov-tv-screen .tv-filters,#moov-tv-screen .tv-list-tools{flex-wrap:wrap;overflow:visible}
 #moov-tv-screen .tv-filters select,#moov-tv-screen .tv-list-tools select{flex:1 1 150px}
 #moov-tv-screen .tv-msg-wrap[data-msg-view="list"]>.tv-msg-thread-head,
 #moov-tv-screen .tv-msg-wrap[data-msg-view="list"]>.tv-disclose,
 #moov-tv-screen .tv-msg-wrap[data-msg-view="list"]>.tv-msg-feed,
 #moov-tv-screen .tv-msg-wrap[data-msg-view="list"]>.tv-msg-composer{display:none!important}
 #moov-tv-screen .tv-msg-wrap[data-msg-view="thread"]>.tv-section-head,
 #moov-tv-screen .tv-msg-wrap[data-msg-view="thread"]>.tv-msg-tabs,
 #moov-tv-screen .tv-msg-wrap[data-msg-view="thread"]>.tv-social{display:none!important}
 #moov-tv-screen .tv-msg-thread-head{display:flex;align-items:center;gap:10px;margin:12px 0 0}
 #moov-tv-screen .tv-msg-thread-head b{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
 #moov-tv-screen .tv-msg-back{min-height:44px;flex:none}
 #moov-tv-screen .tv-msg-composer{bottom:max(8px,env(safe-area-inset-bottom,0px))}
}
@media(max-width:560px){
 #moov-tv-screen .tv-detail-head{gap:14px}
 #moov-tv-screen .tv-detail-poster{width:96px;border-radius:12px}
 #moov-tv-screen .tv-detail-info h1{font-size:clamp(27px,8.5vw,38px)}
 #moov-tv-screen .tv-kicker{font-size:10.5px;letter-spacing:.09em;padding:6px 9px}
 #moov-tv-screen .tv-detail-info .tv-actions{gap:8px}
 #moov-tv-screen .tv-detail-info .tv-actions .tv-btn{flex:1 1 calc(50% - 4px);justify-content:center;padding-left:12px;padding-right:12px}
 #moov-tv-screen .tv-event-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
 #moov-tv-screen .tv-event-card{padding:11px}
 #moov-tv-screen .tv-event-match{gap:6px;grid-template-columns:minmax(0,1fr) minmax(52px,auto) minmax(0,1fr)}
 #moov-tv-screen .tv-team-shield{width:42px;height:42px}
 #moov-tv-screen .tv-event-center strong{font-size:16px}
 #moov-tv-screen .tv-event-competition{display:block;font-size:8.5px}
}
@media(max-width:380px){
 #moov-tv-screen .tv-event-grid{grid-template-columns:1fr}
 #moov-tv-screen .tv-event-card{min-height:0}
 #moov-tv-screen .tv-detail-poster{width:84px}
}
@media(max-height:500px) and (orientation:landscape){
 #moov-tv-screen{--tv-bar-h:56px;--tv-sticky-top:calc(56px + env(safe-area-inset-top,0px))}
 #moov-tv-screen .tv-top{min-height:calc(var(--tv-bar-h) + env(safe-area-inset-top,0px));flex-wrap:nowrap;padding-top:max(4px,env(safe-area-inset-top,0px));padding-bottom:4px}
 #moov-tv-screen .tv-top nav{order:0;flex:0 1 auto;width:auto;overflow-x:auto}
 #moov-tv-screen .tv-hero,#moov-tv-screen .tv-detail-hero{min-height:0}
 #moov-tv-screen .tv-hero-body{padding-top:22px;padding-bottom:48px}
 #moov-tv-screen .tv-detail-head{padding-top:54px;padding-bottom:20px}
 #moov-tv-screen .tv-screen-tabs{top:var(--tv-sticky-top)}
}

/* ===== Auditoria: contraste, leitura e toque ===== */
#moov-tv-screen{--tv-touch:44px;--tv-red-text:#ff4d57;--tv-muted:#a8a8a8}
#moov-tv-screen .tv-chip,#moov-tv-screen .tv-tab,#moov-tv-screen .tv-screen-tabs button,
#moov-tv-screen .tv-msg-tabs button,#moov-tv-screen .tv-period-toggle button,
#moov-tv-screen .tv-modal-tabs button,#moov-tv-screen select,
#moov-tv-screen .tv-msg-tool,#moov-tv-screen .tv-msg-react,
#moov-tv-screen .tv-clear,#moov-tv-screen .tv-back,#moov-tv-screen .tv-see-all,
#moov-tv-screen .tv-ep-until{min-height:var(--tv-touch)}
#moov-tv-screen .tv-period-toggle button{min-width:var(--tv-touch)}
#moov-tv-screen .tv-dots{gap:2px;align-items:center}
#moov-tv-screen .tv-dot{position:relative;width:var(--tv-touch);min-width:var(--tv-touch);height:var(--tv-touch);border:0;background:transparent}
#moov-tv-screen .tv-dot::before{content:"";position:absolute;left:50%;top:50%;width:8px;height:8px;border-radius:999px;background:rgba(255,255,255,.55);transform:translate(-50%,-50%);transition:width .2s,background .2s}
#moov-tv-screen .tv-dot::after{content:none}
#moov-tv-screen .tv-dot.is-active{width:var(--tv-touch);background:transparent}
#moov-tv-screen .tv-dot.is-active::before{width:26px;background:var(--tv-red-text)}
#moov-tv-screen .tv-channel-name{font-size:13px;line-height:1.3}
#moov-tv-screen .tv-channel-now{font-size:12.5px;line-height:1.35;color:#c9c9c9}
#moov-tv-screen .tv-channel-now b,#moov-tv-screen .tv-channel-now strong{color:var(--tv-red-text)}
#moov-tv-screen .tv-event-status,#moov-tv-screen .tv-event-competition,
#moov-tv-screen .tv-program-badge,#moov-tv-screen .tv-schedule-head span,
#moov-tv-screen .tv-schedule-state,#moov-tv-screen .tv-live-pill{font-size:12px}
#moov-tv-screen .tv-event-team strong{font-size:13px;line-height:1.3}
#moov-tv-screen .tv-kicker{font-size:12px}
#moov-tv-screen .tv-card-sub{font-size:12.5px;color:var(--tv-muted)}
#moov-tv-screen .tv-section-head span,#moov-tv-screen .tv-person small,#moov-tv-screen .tv-friend small,
#moov-tv-screen .tv-stat span{color:var(--tv-muted)}
#moov-tv-screen a{color:#ff7078}
#moov-tv-screen button:focus-visible,#moov-tv-screen a:focus-visible,
#moov-tv-screen input:focus-visible,#moov-tv-screen select:focus-visible,
#moov-tv-screen textarea:focus-visible,#moov-tv-screen summary:focus-visible{
 outline:2px solid rgba(255,255,255,.85);outline-offset:2px;box-shadow:none}
#moov-tv-screen .tv-genre{background:linear-gradient(135deg,hsl(var(--genre-hue,350) 62% 30%),#171717 72%)}
#moov-tv-screen .tv-genre::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,transparent 35%,rgba(0,0,0,.62))}
#moov-tv-screen .tv-detail-extra-body{padding:2px var(--g) 8px}
#moov-tv-screen .tv-detail-extra-body h3{margin:18px 0 10px;font-size:15px}
#moov-tv-screen .tv-react-menu>summary{min-height:44px;padding:8px 14px}
#moov-tv-screen .tv-react-options{flex-direction:row;flex-wrap:wrap;min-width:220px}
#moov-tv-screen .tv-react-options .tv-msg-react{min-width:44px;min-height:44px}
#moov-tv-screen .tv-home-deferred .tv-row{min-height:180px;align-items:flex-start}
#moov-tv-screen .tv-home-skel{flex:0 0 150px;aspect-ratio:2/3;border-radius:14px;background:linear-gradient(100deg,#1c1c1c 40%,#2a2a2a 50%,#1c1c1c 60%);background-size:200% 100%;animation:tv-shimmer 1.2s infinite}
@media(max-width:820px){
 #moov-tv-screen .tv-channel-name{font-size:13px}
 #moov-tv-screen .tv-channel-now{font-size:12.5px}
 #moov-tv-screen .tv-event-status,#moov-tv-screen .tv-event-competition{font-size:12px}
 #moov-tv-screen .tv-detail-extra-body{padding-left:14px;padding-right:14px}
}
@media(max-width:560px){
 #moov-tv-screen .tv-event-competition{display:block;font-size:12px}
 #moov-tv-screen .tv-kicker{font-size:12px}
}

/* ===== Barras, teclado, largura e navegação (auditoria) =====
   A barra global já inclui a safe-area superior e a tela do TV começa
   abaixo dela: a barra do TV não soma a safe-area de novo. Uma única
   altura (--tv-bar-h) alimenta barra, abas fixas e menu. */
#moov-tv-screen{--tv-content:1680px;--kb-h:0px;--g:max(clamp(18px,4vw,56px),calc((100vw - var(--tv-content))/2))}
#moov-tv-screen .tv-about{max-width:calc(980px + 2*var(--g));margin-inline:auto}
#moov-tv-screen .tv-msg-wrap{max-width:calc(1240px + 2*var(--g))}
/* Ultrawide: --g cresce para centralizar em 1680px; blocos com largura
   própria e padding var(--g) precisam somar o padding ao teto, senão o
   conteúdo útil encolhe até sumir em 1920-3440px. */
#moov-tv-screen .tv-hero-body{max-width:calc(640px + 2*var(--g) + 90px)}
#moov-tv-screen .tv-prose{max-width:calc(920px + 2*var(--g))}
#moov-tv-screen .tv-live-page{max-width:calc(1440px + 2*var(--g))}
#moov-tv-screen .tv-live-detail{max-width:calc(1180px + 2*var(--g))}
#moov-tv-screen .tv-msg-composer{bottom:calc(max(10px,env(safe-area-inset-bottom,0px)) + var(--kb-h))}
#moov-tv-screen .tv-modal-card{max-height:calc(100dvh - var(--kb-h) - 32px)}
#moov-tv-screen .tv-main:focus{outline:none}
@media(max-width:820px){
 #moov-tv-screen{--tv-bar-h:104px;--tv-sticky-top:var(--tv-bar-h)}
 #moov-tv-screen .tv-top{min-height:var(--tv-bar-h);padding-top:6px}
 #moov-tv-screen .tv-top nav{overflow:visible}
 #moov-tv-screen .tv-top nav .tv-tab{flex:1 1 0;min-width:0;padding:8px 2px;font-size:12.5px;line-height:1.15;white-space:normal;text-align:center}
 #moov-tv-screen input,#moov-tv-screen select,#moov-tv-screen textarea{font-size:max(16px,1em)}
 #moov-tv-screen .tv-msg-composer{bottom:calc(max(8px,env(safe-area-inset-bottom,0px)) + var(--kb-h))}
}
@media(max-width:400px){
 #moov-tv-screen .tv-channel-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
 /* 320px: rótulos da navegação cabem sem quebrar nem transbordar,
    sem mudar a altura real da barra (--tv-bar-h segue 104px). */
 #moov-tv-screen .tv-top nav .tv-tab{font-size:11px;letter-spacing:0;padding:6px 1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
 #moov-tv-screen .tv-top{gap:2px}
}
@media(max-height:500px) and (orientation:landscape){
 #moov-tv-screen{--tv-bar-h:56px;--tv-sticky-top:var(--tv-bar-h)}
 #moov-tv-screen .tv-top{min-height:var(--tv-bar-h);padding-top:4px}
 #moov-tv-screen .tv-top nav{overflow:visible}
 #moov-tv-screen .tv-top nav .tv-tab{flex:1 1 0;min-width:0;padding:8px 2px;font-size:12.5px;white-space:normal;text-align:center}
}

/* 3.260.0: login/conta no layout de referência — cartão escuro
   arredondado, ilustração à esquerda, divisor, campos com rótulo
   sobre a borda, botão vermelho e alternância em azul. */
#moov-tv-screen .tv-auth{max-width:1180px;margin:clamp(18px,5vh,56px) auto;padding:0;border:1px solid rgba(255,255,255,.08);border-radius:24px;background:#191919;box-shadow:0 30px 80px rgba(0,0,0,.55);overflow:hidden}
#moov-tv-screen .tv-auth-grid{display:grid;grid-template-columns:minmax(0,1.15fr) 1px minmax(320px,.85fr);align-items:stretch}
#moov-tv-screen .tv-auth-art{display:flex;align-items:center;justify-content:center;padding:clamp(24px,4vw,52px);background:radial-gradient(120% 120% at 30% 40%,#232323 0%,#191919 70%)}
#moov-tv-screen .tv-auth-art img{width:100%;min-width:min(420px,100%);max-width:560px;border-radius:18px;height:auto;display:block}
#moov-tv-screen .tv-auth-divider{background:rgba(255,255,255,.28);margin:clamp(28px,6vh,64px) 0}
#moov-tv-screen .tv-auth-panel{display:flex;flex-direction:column;justify-content:center;padding:clamp(28px,4vw,52px) clamp(24px,3.4vw,48px)}
#moov-tv-screen .tv-auth h1{margin:0 0 26px;font-size:clamp(26px,3vw,34px);font-weight:800;letter-spacing:-.02em;text-align:center;color:#fff}
#moov-tv-screen .tv-auth form{display:grid;gap:18px;margin:0}
#moov-tv-screen .tv-field{position:relative;display:block}
#moov-tv-screen .tv-field>span{position:absolute;top:-8px;left:12px;z-index:1;padding:0 6px;background:#191919;color:#f2f2f2;font-size:13px;font-weight:700;line-height:1.2}
#moov-tv-screen .tv-auth .tv-field input{width:100%;box-sizing:border-box;min-height:52px;border-radius:var(--moov-input-radius,12px);border:1px solid var(--moov-input-border,rgba(255,255,255,.16));background:var(--moov-input-bg,#1a1a1a);color:#fff;padding:0 44px 0 16px;font:inherit;font-size:16px;font-weight:400}
#moov-tv-screen .tv-auth .tv-field input::placeholder{color:var(--moov-input-placeholder,#8a8a8a)}
#moov-tv-screen .tv-auth .tv-field input:disabled{opacity:.5}
#moov-tv-screen .tv-field-eye{position:absolute;right:6px;top:50%;transform:translateY(-50%);width:40px;height:40px;display:grid;place-items:center;border:0;border-radius:50%;background:none;color:rgba(255,255,255,.75);cursor:pointer}
#moov-tv-screen .tv-field-eye:hover{color:#fff;background:rgba(255,255,255,.08)}
#moov-tv-screen .tv-auth-submit{display:inline-flex;align-items:center;justify-content:center;gap:8px;justify-self:center;min-width:min(220px,100%);min-height:50px;margin-top:6px;padding:0 34px;border:0;border-radius:9px;background:#e50914;color:#fff;font:inherit;font-size:16px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:9px}
#moov-tv-screen .tv-auth-submit:hover:not(:disabled){background:#f6121d}
#moov-tv-screen .tv-auth-submit:disabled{opacity:.55;cursor:default}
#moov-tv-screen .tv-auth-switch{margin:22px 0 0;text-align:center;color:rgba(255,255,255,.72);font-size:15px;font-weight:400}
#moov-tv-screen .tv-auth-link{border:0;background:none;padding:4px 2px;font:inherit;font-weight:700;color:#1f8fff;cursor:pointer}
#moov-tv-screen .tv-auth-link:hover{text-decoration:underline}
#moov-tv-screen .tv-auth-forgot{justify-self:center;margin-top:2px;color:rgba(255,255,255,.72);font-weight:400;font-size:14.5px}
#moov-tv-screen .tv-auth-forgot:hover{color:#fff}
#moov-tv-screen .tv-auth-note{margin:16px 0 0;text-align:center;color:var(--tv-muted);font-size:13.5px;line-height:1.55}
#moov-tv-screen .tv-auth-error{margin:0;padding:11px 14px;border:1px solid rgba(229,9,20,.55);border-radius:10px;background:rgba(229,9,20,.12);color:#ffb3b8;font-size:14px;line-height:1.5;text-align:center}
#moov-tv-screen .tv-auth-guest{margin-top:18px;text-align:center}
#moov-tv-screen .tv-auth-guest .tv-btn{min-height:44px}
@media(max-width:860px){
 #moov-tv-screen .tv-auth{margin:14px auto;border-radius:20px}
 #moov-tv-screen .tv-auth-grid{grid-template-columns:1fr}
 #moov-tv-screen .tv-auth-art{padding:22px 22px 4px}
 #moov-tv-screen .tv-auth-art img{max-width:340px;min-width:0}
 #moov-tv-screen .tv-auth-divider{display:none}
 #moov-tv-screen .tv-auth-panel{padding:20px 20px 30px}
 #moov-tv-screen .tv-auth h1{margin-bottom:22px}
}
@media(max-width:400px){
 #moov-tv-screen .tv-auth-art img{max-width:270px}
 #moov-tv-screen .tv-auth-panel{padding:16px 16px 26px}
 #moov-tv-screen .tv-auth-submit{width:100%}
}

/* ===== 3.264.0: sistema unico de alinhamento =====
   Um so eixo horizontal (--g) para todas as paginas do TV: titulos,
   grades, tabelas, abas e paineis comecam e terminam no mesmo lugar.
   Espacamento vertical e botoes em pilula consistentes. */
#moov-tv-screen{--tv-gap:22px;--tv-radius:16px}
#moov-tv-screen .tv-main{padding-bottom:72px}
#moov-tv-screen .tv-section,#moov-tv-screen .tv-page-head,#moov-tv-screen .tv-grid,
#moov-tv-screen .tv-genres,#moov-tv-screen .tv-filters,#moov-tv-screen .tv-list-tools,
#moov-tv-screen .tv-browse-tools,#moov-tv-screen .tv-screen-tabs,#moov-tv-screen .tv-prose,
#moov-tv-screen .tv-facts,#moov-tv-screen .tv-detail-head,#moov-tv-screen .tv-hero-body,
#moov-tv-screen .tv-top{padding-left:var(--g);padding-right:var(--g)}
#moov-tv-screen .tv-section{padding-top:var(--tv-gap);padding-bottom:0}
#moov-tv-screen .tv-section-head{margin:0 0 12px;align-items:center}
#moov-tv-screen .tv-section-head .tv-see-all{margin-left:auto}
#moov-tv-screen .tv-row{padding:2px 0 12px;gap:14px}
#moov-tv-screen .tv-grid{padding-top:8px;padding-bottom:8px;gap:22px 16px}
#moov-tv-screen .tv-page-head{padding-top:24px;padding-bottom:4px}
#moov-tv-screen .tv-prose{margin:0}
#moov-tv-screen .tv-disclose{margin-left:var(--g);margin-right:var(--g)}
#moov-tv-screen .tv-browse-tools .tv-disclose,#moov-tv-screen .tv-tool-disclose,
#moov-tv-screen .tv-msg-wrap .tv-disclose,#moov-tv-screen .tv-live-detail .tv-disclose{margin-left:0;margin-right:0}
#moov-tv-screen .tv-detail-extra-body{padding:2px 0 8px}
#moov-tv-screen .tv-detail-extra-body h3{margin:16px 0 9px;font-size:13px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#b8b8b8}
#moov-tv-screen .tv-detail-extra-body h3:first-child{margin-top:2px}
#moov-tv-screen .tv-detail-extra-body .tv-chips{gap:9px}
#moov-tv-screen .tv-person-gallery{padding-left:0;padding-right:0}
#moov-tv-screen .tv-next-ep{margin-left:var(--g);margin-right:var(--g)}
#moov-tv-screen .tv-progress{max-width:520px}
#moov-tv-screen .tv-anchor>.tv-section:first-child{padding-top:var(--tv-gap)}
/* Detalhes: elenco sem linha vermelha solta e com respiro no fim;
   onde assistir no mesmo eixo do titulo. */
#moov-tv-screen #tv-detail-cast .tv-row{border-bottom:0;padding-bottom:12px}
#moov-tv-screen .tv-person{text-align:left}
#moov-tv-screen .tv-person strong,#moov-tv-screen .tv-person small{display:block}
#moov-tv-screen .tv-screen-tabs{margin:0}
#moov-tv-screen .tv-tab-panel>.tv-section:first-child{padding-top:18px}
/* Colecao/sugestoes: titulo, progresso, acao e grade no mesmo eixo. */
#moov-tv-screen .tv-collection-head,#moov-tv-screen .tv-custom-progress{padding-left:var(--g);padding-right:var(--g)}
/* Canais/Eventos, Agenda, Perfil, Mensagens, Minha lista: mesmo eixo. */
#moov-tv-screen .tv-live-page,#moov-tv-screen .tv-live-detail{padding-left:var(--g);padding-right:var(--g)}
#moov-tv-screen .tv-agenda-notify,#moov-tv-screen .tv-stats,#moov-tv-screen .tv-agenda-empty{margin-left:var(--g);margin-right:var(--g)}
#moov-tv-screen .tv-msg-wrap{padding-left:var(--g);padding-right:var(--g)}
#moov-tv-screen .tv-profile{padding-left:var(--g);padding-right:var(--g)}
#moov-tv-screen .tv-btn,#moov-tv-screen .tv-chip,#moov-tv-screen .tv-tab{border-radius:999px}
@media(max-width:820px){
 #moov-tv-screen{--g:16px;--tv-gap:18px}
}
@media(max-width:400px){#moov-tv-screen{--g:14px}}
/* 3.265.0: fileiras sem barra de rolagem visivel (rolagem por
   arrastar, roda e setas continua); sem indicador vermelho. */
#moov-tv-screen .tv-row,#moov-tv-screen .tv-person-gallery,#moov-tv-screen .tv-top,#moov-tv-screen .tv-top nav,
#moov-tv-screen .tv-filters,#moov-tv-screen .tv-list-tools,#moov-tv-screen .tv-agenda-jump,
#moov-tv-screen .tv-filmo-tools,#moov-tv-screen .tv-agenda-filter,
#moov-tv-screen .tv-search-toolbar .tv-chips,#moov-tv-screen .tv-presets,
#moov-tv-screen .tv-person-tabs,#moov-tv-screen .tv-modal-tabs,#moov-tv-screen .tv-screen-tabs,
#moov-tv-screen .tv-chips{scrollbar-width:none;-ms-overflow-style:none}
#moov-tv-screen .tv-row::-webkit-scrollbar,#moov-tv-screen .tv-person-gallery::-webkit-scrollbar,
#moov-tv-screen .tv-top::-webkit-scrollbar,#moov-tv-screen .tv-top nav::-webkit-scrollbar,
#moov-tv-screen .tv-filters::-webkit-scrollbar,#moov-tv-screen .tv-list-tools::-webkit-scrollbar,
#moov-tv-screen .tv-agenda-jump::-webkit-scrollbar,
#moov-tv-screen .tv-filmo-tools::-webkit-scrollbar,#moov-tv-screen .tv-agenda-filter::-webkit-scrollbar,
#moov-tv-screen .tv-search-toolbar .tv-chips::-webkit-scrollbar,#moov-tv-screen .tv-presets::-webkit-scrollbar,
#moov-tv-screen .tv-person-tabs::-webkit-scrollbar,#moov-tv-screen .tv-modal-tabs::-webkit-scrollbar,
#moov-tv-screen .tv-screen-tabs::-webkit-scrollbar,#moov-tv-screen .tv-chips::-webkit-scrollbar{display:none;width:0;height:0}

/* 3.267: busca unica no PC, centralizada no telefone; nav padrao */
@media(min-width:821px){#moov-tv-screen .tv-search-field-wrap{display:none}}
@media(max-width:820px){
 #moov-tv-screen .tv-search-field-wrap{justify-content:center;padding-left:16px;padding-right:16px}
 #moov-tv-screen .tv-search-page-box{width:min(560px,100%);margin:0 auto}
 #moov-tv-screen .tv-top{flex-wrap:nowrap;overflow:visible;row-gap:0}
 #moov-tv-screen .tv-top nav{display:flex;flex:1 1 auto;min-width:0;overflow-x:auto;scrollbar-width:none}
 #moov-tv-screen .tv-top nav::-webkit-scrollbar{display:none}
 #moov-tv-screen .tv-top [data-nav="home"],#moov-tv-screen .tv-top [data-nav="list"]{display:none}
 #moov-tv-screen .tv-scroll{padding-bottom:calc(64px + env(safe-area-inset-bottom,0px))}
}

/* ===== Mensagens: pagina completa (lista + conversa) =====
   A casca (posicao abaixo do topo global) fica em global.css; aqui
   o interior. PC/tablet: conversas a esquerda, conversa a direita,
   cada coluna com rolagem propria e compositor fixo no pe da
   coluna (nunca sobre o feed). Telefone: lista ou conversa, com
   voltar. Sem caixas empilhadas: buscar, novo grupo
   e opcoes da conversa sao paineis discretos abertos por botao. */
#moov-messages-page{padding-bottom:var(--kb-h,0px);font-family:inherit;-webkit-font-smoothing:antialiased}
#moov-messages-page .tv-main{height:100%;padding:0}
#moov-messages-page .tv-msg-wrap{height:100%;max-width:none;margin:0;padding:0;display:grid;grid-template-columns:minmax(320px,380px) minmax(0,1fr);align-items:stretch}
#moov-messages-page .tv-msg-side{display:flex;flex-direction:column;min-height:0;min-width:0;border-right:1px solid var(--tv-line);background:#101010}
#moov-messages-page .tv-msg-side-head{display:flex;align-items:center;gap:10px;padding:14px 16px 2px}
#moov-messages-page .tv-msg-side-head h1{margin:0;font-size:24px;font-weight:800;letter-spacing:-.02em}
#moov-messages-page .tv-msg-tabs{margin:0;padding:10px 16px 2px}
#moov-messages-page .tv-social{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;margin:0;padding:0 16px 16px;display:block}
#moov-messages-page .tv-social-card{margin-top:12px}
#moov-messages-page .tv-friend>span:nth-child(2){min-width:0;overflow-wrap:anywhere}
#moov-messages-page .tv-msg-group-toggle{width:100%;justify-content:center;margin-top:12px}
#moov-messages-page .tv-msg-group-panel{margin-top:12px;padding:14px;border:1px solid var(--tv-line);border-radius:14px;background:var(--tv-surface);display:grid;gap:12px}
#moov-messages-page .tv-msg-thread{display:flex;flex-direction:column;min-height:0;min-width:0;background:#0a0a0a}
#moov-messages-page .tv-msg-thread-head{display:flex;align-items:center;gap:10px;margin:0;padding:10px 18px;border:0;border-bottom:1px solid var(--tv-line);border-radius:0;background:transparent;min-height:65px}
#moov-messages-page .tv-msg-thread-head b{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:17px}
#moov-messages-page .tv-msg-back{display:none;margin:0}
#moov-messages-page .tv-msg-thread-tools{flex:none;display:flex;gap:8px;margin-left:auto}
#moov-messages-page .tv-conv-options-panel{padding:12px 18px;border-bottom:1px solid var(--tv-line);background:#101010}
#moov-messages-page .tv-conv-actions-row{display:flex;flex-wrap:wrap;gap:8px}
#moov-messages-page .tv-conv-options-panel .tv-group-members{margin-top:12px}
#moov-messages-page .tv-msg-feed{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;margin:0;padding:16px 18px;display:flex;flex-direction:column;gap:14px}
#moov-messages-page .tv-msg-feed .tv-empty{margin:auto}
#moov-messages-page .tv-msg-composer{flex:none;position:static;margin:0;padding:12px 18px;border:0;border-top:1px solid var(--tv-line);border-radius:0;background:#111;backdrop-filter:none}
#moov-messages-page .tv-msg-composer-row{display:flex;gap:10px;align-items:flex-end}
#moov-messages-page .tv-msg-text-wrap{flex:1;min-width:0;display:grid;gap:4px}
#moov-messages-page #tv-msg-text{width:100%;min-height:48px;max-height:140px;resize:vertical}
#moov-messages-page .tv-msg-char{justify-self:end}
#moov-messages-page .tv-msg-send{flex:none;min-height:48px}
@media(max-width:1023px){
 #moov-messages-page .tv-msg-wrap{grid-template-columns:minmax(300px,340px) minmax(0,1fr)}
}
/* Mensagens no padrao do resto do app: sem cartao com fundo em
   volta da busca/lista, conteudo direto sobre o fundo, abas e
   busca em pilula, vermelho so em detalhe. */
#moov-messages-page .tv-msg-wrap{grid-template-columns:minmax(300px,348px) minmax(0,1fr)}
#moov-messages-page .tv-msg-side{background:transparent}
#moov-messages-page .tv-msg-side-head{padding:18px 20px 4px}
#moov-messages-page .tv-msg-tabs{display:flex;align-items:center;gap:6px;padding:10px 20px 6px}
#moov-messages-page .tv-msg-tabs button{min-height:40px;border:1px solid transparent;border-radius:999px;background:transparent;color:#a8a8a8;font:inherit;font-size:14px;font-weight:700;padding:0 16px;cursor:pointer}
#moov-messages-page .tv-msg-tabs button:hover{color:#fff;background:var(--moov-btn-bg-subtle)}
#moov-messages-page .tv-msg-tabs button.is-active{background:var(--moov-btn-bg-hover-soft);border-color:rgba(255,255,255,.16);color:#fff}
#moov-messages-page .tv-msg-tab-badge{display:inline-flex;align-items:center;justify-content:center;min-width:19px;height:19px;padding:0 5px;margin-left:6px;border-radius:999px;background:var(--red,#e60914);color:#fff;font-size:11px;font-weight:600;vertical-align:2px}
#moov-messages-page .tv-msg-group-toggle{margin-left:auto;flex:none;width:40px;height:40px;display:grid;place-items:center;border:1px solid rgba(255,255,255,.16);border-radius:50%;background:var(--moov-btn-bg-subtle);color:#fff;cursor:pointer}
#moov-messages-page .tv-msg-group-toggle:hover{background:var(--moov-btn-bg-hover-soft)}
#moov-messages-page .tv-msg-group-toggle[aria-expanded="true"]{background:var(--moov-btn-danger-soft);border-color:rgba(230,9,20,.4)}
#moov-messages-page .tv-msg-new-wrap{position:relative;margin-left:auto;flex:none;display:inline-flex}
#moov-messages-page .tv-msg-new-wrap .tv-msg-group-toggle{margin-left:0}
#moov-messages-page .tv-msg-new-menu{position:absolute;right:0;top:calc(100% + 8px);z-index:40;display:grid;gap:4px;min-width:190px;padding:8px;border:1px solid rgba(255,255,255,.12);border-radius:14px;background:#1d1d1d;box-shadow:0 18px 44px rgba(0,0,0,.5)}
#moov-messages-page .tv-msg-new-menu[hidden]{display:none!important}
#moov-messages-page .tv-msg-new-menu button{display:flex;align-items:center;gap:10px;min-height:42px;padding:0 14px;border:0;border-radius:10px;background:transparent;color:#fff;font:inherit;font-size:14px;font-weight:700;text-align:left;cursor:pointer;white-space:nowrap}
#moov-messages-page .tv-msg-new-menu button:hover,#moov-messages-page .tv-msg-new-menu button:focus-visible{background:var(--moov-btn-bg)}
#moov-messages-page .tv-social{padding:10px 20px 20px}
#moov-messages-page .tv-msg-thread-head{border-bottom:0}
#moov-messages-page .tv-msg-thread-head[hidden],#moov-messages-page .tv-msg-composer[hidden]{display:none}
#moov-messages-page .tv-conv-options-panel{border-bottom:0;background:transparent}
#moov-messages-page .tv-msg-composer{border-top:0}
#moov-messages-page .tv-social-card{margin-top:0;background:transparent;border:0;border-radius:0;padding:0}
#moov-messages-page .tv-social-card .tv-searchbox{width:100%;min-height:46px;border-radius:999px;background:var(--moov-input-bg,#1a1a1a);border:1px solid var(--moov-input-border,rgba(255,255,255,.16))}
#moov-messages-page .tv-social-card input[type=text]{background:var(--moov-input-bg,#1a1a1a);border:1px solid var(--moov-input-border,rgba(255,255,255,.16));border-radius:var(--moov-input-radius,12px);padding:11px 16px}
#moov-messages-page .tv-friend,#moov-messages-page .tv-conv{background:transparent;border:0;border-radius:14px;padding:10px}
#moov-messages-page .tv-friend:hover,#moov-messages-page .tv-conv:hover{background:var(--moov-btn-bg-subtle)}
#moov-messages-page .tv-conv.is-on{background:rgba(255,255,255,.09)}
#moov-messages-page .tv-conv.is-on:hover{background:rgba(255,255,255,.11)}
#moov-messages-page .tv-msg-group-panel{margin-top:16px;padding:0;border:0;border-radius:0;background:transparent}
#moov-messages-page .tv-msg-group-panel .tv-msg-row>*{flex:1 1 140px;min-width:0}
#moov-messages-page .tv-msg-thread{background:transparent}
#moov-messages-page .tv-msg-feed .tv-empty{width:min(480px,100%);align-self:center;padding:24px;text-align:center;color:#a8a8a8;line-height:1.6}
#moov-messages-page .tv-msg-feed .tv-empty h2{white-space:nowrap}
#moov-messages-page .tv-msg-feed .tv-empty p{max-width:420px;margin-left:auto;margin-right:auto}
/* Amigos no mesmo padrao: sem cartao, hierarquia por espacamento,
   acoes compactas e campo de codigo legivel por inteiro. */
#moov-messages-page .tv-social-card{display:grid;gap:16px;align-content:start;min-width:0}
#moov-messages-page .tv-social{overflow-x:hidden}
#moov-messages-page .tv-friend-code{display:grid;gap:8px;margin:0;min-width:0}
#moov-messages-page .tv-friend-code-label{color:#a8a8a8;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase}
#moov-messages-page .tv-friend-code-row{display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0}
#moov-messages-page .tv-invite-code{font-size:26px;font-weight:800;letter-spacing:.28em;line-height:1;color:#fff;margin-right:2px}
#moov-messages-page .tv-friend-code .tv-friend-code-btn{margin:0;display:grid;place-items:center;width:36px;height:36px;min-height:36px;padding:0;flex:none;color:#ddd}
#moov-messages-page .tv-friend-code .tv-friend-code-btn:hover{background:var(--moov-btn-bg-hover-soft);color:#fff}
#moov-messages-page #tv-group-form .tv-msg-row{display:flex;flex-wrap:nowrap;gap:10px}
#moov-messages-page #tv-group-title{flex:1 1 auto;min-width:0;width:auto}
#moov-messages-page #tv-group-form button{flex:none;white-space:nowrap}
#moov-messages-page .tv-social-list:empty{display:none}
#moov-messages-page .tv-social-list .tv-msg-count{margin:0;line-height:1.55}
#moov-messages-page .tv-msg-wrap{max-width:100%}
#moov-messages-page .tv-msg-side,#moov-messages-page .tv-msg-thread{min-width:0}
#moov-messages-page .tv-msg-tabs button{flex:none}
#moov-messages-page .tv-msg-empty-icon{display:grid;place-items:center;width:72px;height:72px;margin:0 auto 18px;border-radius:50%;background:rgba(255,255,255,.07);color:#cfcfcf}
#moov-messages-page .tv-msg-composer{background:transparent}
#moov-messages-page #tv-msg-text{background:var(--moov-input-bg,#1a1a1a);border:1px solid var(--moov-input-border,rgba(255,255,255,.16));border-radius:24px;padding:12px 16px;color:#fff;font:inherit}
/* Coluna sem estouro: a coluna e uma grade e, sem min-width:0,
   cada filho (busca, formularios, linha do codigo) impoe sua
   largura minima de conteudo e empurra para alem da divisoria,
   onde o overflow cortava. Tudo encolhe ou quebra dentro. */
#moov-messages-page .tv-msg-side,#moov-messages-page .tv-social,#moov-messages-page .tv-social-card{min-width:0;max-width:100%}
#moov-messages-page .tv-social-card>*{min-width:0;max-width:100%}
#moov-messages-page .tv-social-card[hidden],#moov-messages-page .tv-msg-group-panel[hidden]{display:none!important}
#moov-messages-page .tv-social input,#moov-messages-page .tv-social button,#moov-messages-page .tv-social select{max-width:100%}
#moov-messages-page .tv-social-card .tv-searchbox{display:flex;align-items:center;gap:8px;width:100%;min-width:0;max-width:100%}
#moov-messages-page .tv-social-card .tv-searchbox input{flex:1 1 auto;min-width:0;width:auto}
#moov-messages-page #tv-group-form,#moov-messages-page #tv-group-form .tv-msg-row{min-width:0;max-width:100%}
#moov-messages-page #tv-group-title{flex:1 1 0;min-width:0;width:auto}
#moov-messages-page .tv-friend-code{max-width:100%}
#moov-messages-page .tv-msg-group-panel,#moov-messages-page .tv-msg-group-panel>*{min-width:0;max-width:100%}
#moov-messages-page .tv-group-members{min-width:0;max-width:100%}
#moov-messages-page .tv-social-list,#moov-messages-page .tv-conv,#moov-messages-page .tv-friend{min-width:0;max-width:100%}
#moov-messages-page .tv-friend{flex-wrap:nowrap}
#moov-messages-page .tv-friend>span{min-width:0}
#moov-messages-page .tv-friend>span b,#moov-messages-page .tv-friend>span small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#moov-messages-page .tv-friend-main{flex:1;min-width:0}
#moov-messages-page .tv-friend-main b,#moov-messages-page .tv-friend-main small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#moov-messages-page .tv-friend-open{cursor:pointer}
#moov-messages-page .tv-friend-open:hover{background:var(--moov-btn-surface-bg)}
#moov-messages-page .tv-friend .tv-mini-more{flex:none;margin-left:auto}
#moov-messages-page .tv-friend .tv-mini-menu{right:0;left:auto;width:max-content;min-width:190px;max-width:min(240px,calc(100vw - 32px));grid-template-columns:minmax(0,1fr)}
/* Cartao do amigo compacto: altura pelo conteudo, nome e
   subtitulo proximos (sem o <br> que abria uma linha vazia
   entre os dois blocos) e avatar proporcional as duas linhas. */
#moov-messages-page .tv-friend{padding:8px 10px;gap:10px;min-height:56px}
#moov-messages-page .tv-friend .tv-msg-avatar{width:40px;height:40px;font-size:15px}
#moov-messages-page .tv-friend-main{display:grid;gap:1px;align-content:center}
#moov-messages-page .tv-friend-main b{font-size:14.5px;line-height:1.25}
#moov-messages-page .tv-friend-main small{font-size:12.5px;line-height:1.25}
#moov-messages-page .tv-friend .tv-mini-menu .tv-chip{display:flex;align-items:center;gap:9px;width:100%;min-height:42px;padding:0 12px;border:0;background:transparent;border-radius:10px;font-size:14px;font-weight:600;text-align:left;justify-content:flex-start;white-space:nowrap;overflow-wrap:normal;cursor:pointer}
#moov-messages-page .tv-friend .tv-mini-menu .tv-chip:hover{background:var(--moov-btn-bg);color:#fff}
#moov-messages-page .tv-friend .tv-mini-menu .tv-chip svg{flex:none}
#moov-messages-page .tv-msg-side-head h1{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#moov-messages-page .tv-msg-tabs{min-width:0;max-width:100%}
@media(max-width:1023px){
 #moov-messages-page .tv-msg-wrap{grid-template-columns:minmax(280px,320px) minmax(0,1fr)}
}
@media(max-width:820px){
 #moov-messages-page .tv-msg-wrap{grid-template-columns:minmax(0,1fr)}
 #moov-messages-page .tv-msg-side{border-right:0}
 #moov-messages-page .tv-msg-wrap[data-msg-view="list"]>.tv-msg-thread{display:none!important}
 #moov-messages-page .tv-msg-wrap[data-msg-view="thread"]>.tv-msg-side{display:none!important}
 #moov-messages-page .tv-msg-back{display:inline-flex;flex:none;min-height:44px}
 #moov-messages-page .tv-msg-thread-head{padding:8px 14px;min-height:61px}
 #moov-messages-page .tv-msg-feed{padding:14px}
 #moov-messages-page .tv-msg-composer{padding:10px 14px}
 #moov-messages-page .tv-conv-options-panel{padding:12px 14px}
 #moov-messages-page .tv-msg-send{padding-left:16px;padding-right:16px}
 #moov-messages-page .tv-msg-feed .tv-empty h2{white-space:normal}
 #moov-messages-page .tv-msg-side-head{padding:14px 16px 2px}
 #moov-messages-page .tv-msg-tabs{padding:8px 16px 4px}
 #moov-messages-page .tv-msg-tabs button{padding:0 14px}
 #moov-messages-page .tv-social{padding:10px 16px 16px}
 #moov-messages-page .tv-msg-thread-tools>.tv-msg-options-wrap>.tv-msg-tool{padding-left:10px;padding-right:10px}
}


/* 3.304.0: chat profissional (bolhas, agrupamento, acoes no
   hover/toque longo), padroes de WhatsApp/Telegram/Discord
   adaptados a identidade escura/vermelha do Moov. Microinteracoes
   discretas em CSS puro (sem biblioteca nova). */
#moov-messages-page .tv-msg-feed{gap:2px;padding:18px 22px 14px;scrollbar-width:thin}
#moov-messages-page .tv-msg-day{margin:14px 0 8px;text-transform:none;letter-spacing:0;font-weight:600}
#moov-messages-page .tv-msg-day::before,#moov-messages-page .tv-msg-day::after{display:none}
#moov-messages-page .tv-msg-day span{background:var(--moov-btn-bg);color:#bdbdbd;border-radius:999px;padding:3px 12px;font-size:11.5px}
#moov-messages-page .tv-msg-row{display:flex;align-items:flex-end;gap:8px;margin-top:2px;min-width:0}
#moov-messages-page .tv-msg-row.is-first{margin-top:12px}
#moov-messages-page .tv-msg-row.is-own{flex-direction:row-reverse}
#moov-messages-page .tv-msg-row-avatar{flex:none;width:30px;height:30px}
#moov-messages-page .tv-msg-row-avatar .tv-msg-avatar{width:30px;height:30px;font-size:12px}
#moov-messages-page .tv-msg-avatar img{width:100%;height:100%;object-fit:cover;border-radius:50%;display:block}
#moov-messages-page .tv-msg-bubble-wrap{position:relative;max-width:min(65%,620px);min-width:0;display:flex;flex-direction:column}
#moov-messages-page .tv-msg-row.is-own .tv-msg-bubble-wrap{align-items:flex-end}
#moov-messages-page .tv-msg{background:#1f1f1f;border:0;border-radius:18px;padding:8px 12px 6px;min-width:0;box-shadow:0 1px 2px rgba(0,0,0,.35)}
#moov-messages-page .tv-msg-row.is-own .tv-msg{background:linear-gradient(160deg,#c40812,#8f060d);color:#fff}
#moov-messages-page .tv-msg-row:not(.is-own) .tv-msg{border-bottom-left-radius:6px}
#moov-messages-page .tv-msg-row:not(.is-own):not(.is-last) .tv-msg{border-bottom-left-radius:18px}
#moov-messages-page .tv-msg-row.is-own .tv-msg{border-bottom-right-radius:6px}
#moov-messages-page .tv-msg-row.is-own:not(.is-last) .tv-msg{border-bottom-right-radius:18px}
@keyframes tv-msg-in{from{opacity:0;transform:translateY(8px) scale(.98)}to{opacity:1;transform:none}}
/* 3.304.26: entrada suave so na mensagem nova (minha ou de
   outro usuario). Antes toda bolha animava e cada redesenho
   reiniciava a animacao de todas: era o piscao ao enviar. */
#moov-messages-page .tv-msg-row.tv-msg-enter{animation:tv-msg-in .28s ease-out both}
@media(prefers-reduced-motion:reduce){#moov-messages-page .tv-msg-row.tv-msg-enter{animation:none}}
#moov-messages-page .tv-msg-author{display:block;font-size:12.5px;font-weight:800;margin-bottom:2px}
#moov-messages-page .tv-msg p{margin:0;font-size:14.5px;line-height:1.45;color:#f2f2f2;white-space:pre-wrap;overflow-wrap:anywhere}
#moov-messages-page .tv-msg-meta{display:flex;align-items:center;gap:5px;justify-content:flex-end;margin-top:2px;font-size:11px;color:rgba(255,255,255,.55);white-space:nowrap}
#moov-messages-page .tv-msg-row.is-own .tv-msg-meta{color:rgba(255,255,255,.75)}
#moov-messages-page .tv-msg-meta .tv-icon{vertical-align:-2px}
#moov-messages-page .tv-msg-quote{border-left:3px solid #e60914;background:var(--moov-btn-on-media-bg);border-radius:8px;padding:6px 9px;margin:0 0 6px;color:#d8d8d8;font-size:12.5px;line-height:1.4;max-height:64px;overflow:hidden}
#moov-messages-page .tv-msg-row.is-own .tv-msg-quote{border-left-color:rgba(255,255,255,.85)}
#moov-messages-page .tv-msg-quote b{display:block;color:#fff;font-size:12px}
#moov-messages-page .tv-msg-share{display:flex;gap:10px;margin:2px 0 4px;background:var(--moov-btn-on-media-bg);border-radius:12px;padding:8px;align-items:center;text-align:left;width:auto;max-width:320px;border:0;color:#fff;font:inherit;cursor:pointer}
#moov-messages-page div.tv-msg-share{cursor:default}
#moov-messages-page .tv-msg-share img{width:44px;height:66px;aspect-ratio:auto;object-fit:cover;border-radius:7px;flex:none}
#moov-messages-page .tv-msg-share-fallback{width:44px;height:66px;flex:none}
#moov-messages-page .tv-msg-share b{font-size:13.5px}
#moov-messages-page .tv-msg-share small{color:#bbb}
#moov-messages-page .tv-msg-reactions{display:flex;gap:4px;margin:-8px 8px 0;position:relative;z-index:2}
#moov-messages-page .tv-msg-reaction{display:inline-flex;align-items:center;gap:3px;background:var(--moov-btn-surface-hover);border:1px solid var(--moov-btn-border);color:#eee;border-radius:999px;padding:1px 7px;font:inherit;font-size:12px;cursor:pointer;min-height:22px}
#moov-messages-page .tv-msg-reaction.is-on{background:var(--moov-btn-danger-soft-strong);border-color:#e60914}
#moov-messages-page .tv-msg-actions{position:absolute;top:-14px;display:flex;gap:2px;background:var(--moov-btn-surface-mid);border:1px solid rgba(255,255,255,.12);border-radius:999px;padding:2px;box-shadow:0 8px 24px rgba(0,0,0,.45);opacity:0;pointer-events:none;transition:opacity .14s ease;z-index:5;margin:0}
#moov-messages-page .tv-msg-row:not(.is-own) .tv-msg-actions{left:calc(100% + 6px)}
#moov-messages-page .tv-msg-row.is-own .tv-msg-actions{right:calc(100% + 6px)}
#moov-messages-page .tv-msg-row:hover .tv-msg-actions,#moov-messages-page .tv-msg-row:focus-within .tv-msg-actions,#moov-messages-page .tv-msg-row.actions-open .tv-msg-actions{opacity:1;pointer-events:auto}
#moov-messages-page .tv-msg-act{flex:none;width:32px;height:32px;min-height:32px;border:0;border-radius:50%;background:transparent;color:#cfcfcf;cursor:pointer;display:grid;place-items:center;padding:0}
#moov-messages-page .tv-msg-act:hover{background:var(--moov-btn-bg-hover-soft);color:#fff}
#moov-messages-page .tv-msg-actions .tv-msg-more>summary{width:32px;height:32px;min-width:32px;min-height:32px}
#moov-messages-page .tv-msg-actions .tv-msg-more-menu{bottom:auto;top:calc(100% + 6px)}
#moov-messages-page .tv-msg-row.is-own .tv-msg-actions .tv-msg-more-menu{right:0}
#moov-messages-page .tv-msg-row:not(.is-own) .tv-msg-actions .tv-msg-more-menu{right:auto;left:0}
#moov-messages-page .tv-msg-actions .tv-react-options{flex-direction:row;min-width:0;padding:6px}
#moov-messages-page .tv-msg-actions .tv-react-options .tv-msg-react{min-width:38px;min-height:38px;padding:4px 8px;font-size:16px}
#moov-messages-page .tv-msg-more-menu .tv-msg-tool{display:flex;align-items:center;gap:9px;min-height:40px;border:0;background:transparent;border-radius:10px;padding:0 12px;width:100%;white-space:nowrap;justify-content:flex-start;text-align:left;cursor:pointer}
#moov-messages-page .tv-msg-more-menu .tv-msg-tool:hover{background:var(--moov-btn-bg)}
#moov-messages-page .tv-msg-more-menu .is-danger{color:#ff8a90}
#moov-messages-page .tv-msg-failed{display:flex;align-items:center;gap:8px;margin-top:4px;font-size:12px;color:#ff8a90}
#moov-messages-page .tv-msg-failed button{background:var(--moov-btn-danger-soft);border:1px solid rgba(230,9,20,.5);color:#fff;border-radius:999px;padding:3px 12px;font:inherit;font-size:12px;font-weight:700;cursor:pointer;min-height:28px}
#moov-messages-page .tv-msg-skel{display:flex;flex-direction:column;gap:10px;padding:8px 0}
#moov-messages-page .tv-msg-skel i{display:block;height:38px;border-radius:18px;background:linear-gradient(100deg,rgba(255,255,255,.05) 40%,rgba(255,255,255,.11) 50%,rgba(255,255,255,.05) 60%);background-size:200% 100%;animation:tv-msg-shimmer 1.3s infinite}
#moov-messages-page .tv-msg-skel i:nth-child(1){width:42%}
#moov-messages-page .tv-msg-skel i:nth-child(2){width:56%;align-self:flex-end}
#moov-messages-page .tv-msg-skel i:nth-child(3){width:34%}
#moov-messages-page .tv-msg-skel i:nth-child(4){width:48%;align-self:flex-end}
@keyframes tv-msg-shimmer{to{background-position:-200% 0}}
#moov-messages-page .tv-msg-thread-head{padding:10px 18px;gap:12px}
#moov-messages-page .tv-msg-thread-avatar{flex:none;width:42px;height:42px}
#moov-messages-page .tv-msg-thread-avatar .tv-msg-avatar{width:42px;height:42px;font-size:16px}
#moov-messages-page .tv-msg-thread-main{flex:1;min-width:0;display:grid}
#moov-messages-page .tv-msg-thread-main b{font-size:16px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#moov-messages-page .tv-msg-thread-sub{color:#9a9a9a;font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#moov-messages-page .tv-msg-thread-sub:empty{display:none}
#moov-messages-page .tv-msg-thread-tools>.tv-msg-options-wrap>.tv-msg-tool{width:40px;height:40px;min-height:40px;padding:0;border:0;background:transparent;border-radius:50%;display:grid;place-items:center;color:#cfcfcf}
#moov-messages-page .tv-msg-thread-tools>.tv-msg-options-wrap>.tv-msg-tool:hover{background:var(--moov-btn-bg);color:#fff}
#moov-messages-page .tv-conv{flex-wrap:nowrap;gap:12px;padding:10px 12px;border-radius:16px;align-items:center}
#moov-messages-page .tv-conv-avatar{flex:none;width:46px;height:46px}
#moov-messages-page .tv-conv-avatar .tv-msg-avatar{width:46px;height:46px;font-size:17px}
#moov-messages-page .tv-conv-main{display:grid;gap:1px}
#moov-messages-page .tv-conv-main b{font-size:14.5px}
#moov-messages-page .tv-conv-main small{font-size:13px;color:#9a9a9a}
#moov-messages-page .tv-conv-side{flex:none;display:grid;justify-items:end;gap:4px}
#moov-messages-page .tv-conv-when{font-size:11.5px;color:#8a8a8a;white-space:nowrap}
#moov-messages-page .tv-conv.is-unread .tv-conv-when{color:#c9c9c9;font-weight:500}
#moov-messages-page .tv-conv-unread{min-width:19px;height:19px;padding:0 5px;font-weight:600;font-size:11px}
#moov-messages-page .tv-conv-flags{display:inline-flex;gap:4px;color:#8a8a8a;vertical-align:-3px;margin-left:6px}
#moov-messages-page .tv-msg-composer{padding:10px 18px 14px}
#moov-messages-page .tv-msg-composer-row{gap:10px;align-items:flex-end;max-width:920px;margin:0 auto}
#moov-messages-page .tv-msg-text-wrap{flex:1;min-width:0;position:relative}
#moov-messages-page #tv-msg-text{width:100%;min-height:46px;max-height:140px;resize:none;overflow-y:auto;border-radius:23px;padding:12px 18px;line-height:1.4;box-sizing:border-box}
#moov-messages-page .tv-msg-char{position:absolute;right:14px;top:-18px;font-size:11px;color:#8a8a8a}
#moov-messages-page .tv-msg-send{flex:none;width:46px;height:46px;min-height:46px;border:0;border-radius:50%;background:var(--moov-btn-primary-bg);color:#fff;cursor:pointer;display:grid;place-items:center;padding:0;transition:transform .14s ease,background .14s ease,opacity .14s ease}
#moov-messages-page .tv-msg-send:hover:not(:disabled){background:var(--moov-btn-primary-bg-hover);transform:scale(1.05)}
#moov-messages-page .tv-msg-send:disabled{background:var(--moov-btn-surface-hover);color:#777;cursor:default}
#moov-messages-page .tv-msg-replying{max-width:920px;margin:0 auto 8px;background:var(--moov-btn-surface-low);border:0;border-left:3px solid #e60914;border-radius:10px;padding:8px 12px}
#moov-messages-page .tv-msg-replying span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
@media(max-width:820px){
 #moov-messages-page .tv-msg-feed{padding:14px 12px 10px}
 #moov-messages-page .tv-msg-bubble-wrap{max-width:82%}
 #moov-messages-page .tv-msg-row-avatar{display:none}
 #moov-messages-page .tv-msg-row:not(.is-own) .tv-msg-actions{left:auto;right:0;top:-38px}
 #moov-messages-page .tv-msg-row.is-own .tv-msg-actions{right:0;top:-38px}
 #moov-messages-page .tv-msg-composer{padding:8px 12px 12px}
 #moov-messages-page .tv-msg-thread-head{padding:8px 12px}
}

/* 3.304.1: correcoes da captura do Felipe. Composer em largura
   total (margin auto em item de grid encolhia o campo), separador
   de dia centrado, mensagens ancoradas embaixo, hora na linha do
   texto, busca/opcoes como paineis que nascem fechados. */
#moov-messages-page .tv-msg-feed>:first-child{margin-top:auto}
#moov-messages-page .tv-msg-feed>.tv-msg-skel{margin-top:0}
#moov-messages-page .tv-msg-day{justify-content:center;text-align:center}
#moov-messages-page .tv-msg{padding:7px 11px}
#moov-messages-page .tv-msg-line{display:flex;align-items:flex-end;gap:8px;min-width:0}
#moov-messages-page .tv-msg-line p{flex:1 1 auto;min-width:0}
#moov-messages-page .tv-msg-line .tv-msg-meta{flex:none;margin:0 0 1px auto}
#moov-messages-page .tv-msg-composer{display:block;width:100%}
#moov-messages-page .tv-msg-composer-row{width:100%;max-width:none;margin:0}
#moov-messages-page .tv-msg-replying{width:100%;max-width:none;margin:0 0 8px}
#moov-messages-page .tv-msg-text-wrap{display:block}
#moov-messages-page #tv-msg-text{display:block;width:100%;height:46px;overflow:hidden;scrollbar-width:thin}
#moov-messages-page #tv-msg-text::-webkit-scrollbar{width:6px}
#moov-messages-page #tv-msg-text::-webkit-scrollbar-thumb{background:rgba(255,255,255,.22);border-radius:999px}
#moov-messages-page #tv-msg-text::-webkit-scrollbar-track{background:transparent}
#moov-messages-page .tv-msg-thread{position:relative}
#moov-messages-page .tv-msg-options-wrap{position:relative;display:inline-flex}
#moov-messages-page .tv-conv-options-panel{position:absolute;right:0;top:calc(100% + 8px);z-index:60;width:max-content;min-width:230px;max-width:min(300px,calc(100vw - 24px));max-height:min(70dvh,520px);overflow-y:auto;padding:8px;border:1px solid rgba(255,255,255,.12);border-radius:16px;background:#1d1d1d;box-shadow:0 18px 44px rgba(0,0,0,.55)}
#moov-messages-page .tv-conv-options-panel[hidden]{display:none!important}
#moov-messages-page #tv-conv-actions{display:block}
#moov-messages-page .tv-conv-actions-row{display:grid;grid-template-columns:minmax(0,1fr);gap:2px}
#moov-messages-page .tv-conv-actions-row .tv-msg-tool{display:flex;align-items:center;gap:9px;width:100%;height:auto;min-height:42px;padding:0 12px;border:0;border-radius:10px;background:transparent;color:#eee;font-size:14px;font-weight:600;text-align:left;justify-content:flex-start;white-space:nowrap;cursor:pointer}
#moov-messages-page .tv-conv-actions-row .tv-msg-tool:hover{background:var(--moov-btn-bg);color:#fff}
#moov-messages-page .tv-conv-options-panel .tv-group-members{margin-top:8px;padding:8px 4px 4px;border-top:1px solid rgba(255,255,255,.1)}
@media(max-width:820px){
 #moov-messages-page .tv-msg-feed{padding:14px 12px 10px}
}
@media(prefers-reduced-motion:reduce){
 #moov-messages-page .tv-msg{animation:none}
 #moov-messages-page .tv-msg-skel i{animation:none}
 #moov-messages-page .tv-msg-send{transition:none}
 #moov-messages-page .tv-msg-actions{transition:none}
}


/* 3.304.2: correcoes da captura da 3.304.1. Acoes em fileira
   horizontal (width max-content: sem isso a pílula absoluta fora
   da bolha encolhia e empilhava na vertical), menu abre para
   cima perto do composer, bolha pelo conteudo com hora junto,
   separador antes das mensagens do dia e espacos curtos. */
#moov-messages-page .tv-msg-feed{gap:2px}
#moov-messages-page .tv-msg-day{justify-content:center;margin:10px 0 6px}
#moov-messages-page .tv-msg-row.is-first{margin-top:8px}
#moov-messages-page .tv-msg-bubble-wrap{width:fit-content;max-width:min(65%,540px)}
#moov-messages-page .tv-msg{width:fit-content;max-width:100%}
#moov-messages-page .tv-msg-line{display:block}
#moov-messages-page .tv-msg-line p{display:inline}
#moov-messages-page .tv-msg-line .tv-msg-meta{float:right;margin:7px 0 0 10px}
#moov-messages-page .tv-msg-actions{flex-direction:row;flex-wrap:nowrap;width:max-content;top:50%;transform:translateY(-50%)}
#moov-messages-page .tv-msg-actions .tv-msg-more-menu{top:auto;bottom:calc(100% + 8px)}
#moov-messages-page .tv-msg-actions .tv-msg-more.flip-down .tv-msg-more-menu{top:calc(100% + 8px);bottom:auto}
#moov-messages-page .tv-conv-actions-row .tv-msg-tool .tv-icon{flex:none}
#moov-messages-page .tv-conv-actions-row .tv-msg-tool.is-danger{color:#ff8a90}
@media(max-width:820px){
 #moov-messages-page .tv-msg-bubble-wrap{max-width:82%}
 #moov-messages-page .tv-msg-actions{top:-40px;transform:none}
}


/* 3.304.3: selo de reacao inteiro, citacao compacta, acoes so na
   mensagem sob hover/foco visivel, coluna da conversa contida. */
#moov-messages-page .tv-msg-feed{padding:18px max(22px,calc((100% - 920px)/2)) 28px}
#moov-messages-page .tv-msg-row:has(.tv-msg-reactions){margin-bottom:12px}
#moov-messages-page .tv-msg-reactions{margin:-9px 10px 0}
#moov-messages-page .tv-msg-quote{width:fit-content;max-width:100%;padding:5px 8px;margin:0 0 5px;font-size:12px}
#moov-messages-page .tv-msg-quote b{font-size:11.5px}
#moov-messages-page .tv-msg-bubble-wrap{max-width:min(62%,520px)}
#moov-messages-page .tv-msg-row:focus-within:not(:hover):not(.actions-open):not(:has(:focus-visible)) .tv-msg-actions{opacity:0;pointer-events:none}
#moov-messages-page .tv-msg-composer-row{max-width:920px;margin:0 auto}
#moov-messages-page .tv-msg-replying{max-width:920px;margin:0 auto 8px}
@media(max-width:820px){
 #moov-messages-page .tv-msg-feed{padding:14px 12px 24px}
 #moov-messages-page .tv-msg-bubble-wrap{max-width:82%}
}

/* 3.304.5: acoes ancoradas na bolha real (wrap encolhe para o
   conteudo e a fileira fica colada ao lado, alinhada ao topo) e
   coluna da conversa mais larga no PC (920 -> 1100px).
   3.304.7: a linha da propria mensagem era row-reverse (3.304.0),
   entao justify-content:flex-end jogava a bolha para a ESQUERDA.
   Direcao normal + flex-end = direita; dos outros, esquerda.
   align-self e eixo vertical: fim para os dois (avatar do grupo
   alinhado ao fim do agrupamento). */
#moov-messages-page .tv-msg-row{justify-content:flex-start}
#moov-messages-page .tv-msg-row.is-own{flex-direction:row;justify-content:flex-end}
#moov-messages-page .tv-msg-bubble-wrap{flex:0 1 auto;width:fit-content;align-self:flex-end}
#moov-messages-page .tv-msg-actions{top:2px;transform:none}
#moov-messages-page .tv-msg-row:not(.is-own) .tv-msg-actions{left:calc(100% + 6px);right:auto}
#moov-messages-page .tv-msg-row.is-own .tv-msg-actions{right:calc(100% + 6px);left:auto}
#moov-messages-page .tv-msg-feed{padding:18px max(22px,calc((100% - 1100px)/2)) 28px}
#moov-messages-page .tv-msg-composer-row{max-width:1100px}
#moov-messages-page .tv-msg-replying{max-width:1100px}
@media(max-width:820px){
 #moov-messages-page .tv-msg-feed{padding:14px 12px 24px}
 #moov-messages-page .tv-msg-actions{top:-40px}
 #moov-messages-page .tv-msg-row:not(.is-own) .tv-msg-actions{left:auto;right:0}
 #moov-messages-page .tv-msg-row.is-own .tv-msg-actions{right:0;left:auto}
}

/* 3.304.7: skeleton da pagina de Mensagens ao abrir, no mesmo
   grid do layout real (lista a esquerda, conversa a direita;
   no mobile vale o data-msg-view, como na pagina de verdade).
   Mesmo shimmer das bolhas (tv-msg-shimmer). So aparece quando
   realmente carrega sem cache; ver messagesPage. */
#moov-messages-page .tv-msg-page-skel .tv-skel-line{display:block;border-radius:8px;background:linear-gradient(100deg,rgba(255,255,255,.05) 40%,rgba(255,255,255,.11) 50%,rgba(255,255,255,.05) 60%);background-size:200% 100%;animation:tv-msg-shimmer 1.3s infinite}
#moov-messages-page .tv-msg-page-skel .tv-skel-circle{flex:none;border-radius:50%}
#moov-messages-page .tv-msg-page-skel .tv-skel-head-title{width:150px;height:24px}
#moov-messages-page .tv-msg-page-skel .tv-skel-head-action{width:40px;height:40px;margin-left:auto}
#moov-messages-page .tv-msg-page-skel .tv-skel-tabs{display:flex;gap:6px;padding:10px 20px 6px}
#moov-messages-page .tv-msg-page-skel .tv-skel-tab{width:96px;height:40px;border-radius:999px}
#moov-messages-page .tv-msg-page-skel .tv-skel-tab.short{width:78px}
#moov-messages-page .tv-msg-page-skel .tv-skel-search{height:46px;border-radius:999px;margin-bottom:14px}
#moov-messages-page .tv-msg-page-skel .tv-skel-row{display:flex;align-items:center;gap:10px;padding:10px;min-height:60px}
#moov-messages-page .tv-msg-page-skel .tv-skel-avatar{width:42px;height:42px}
#moov-messages-page .tv-msg-page-skel .tv-skel-row-main{flex:1;min-width:0;display:grid;gap:7px}
#moov-messages-page .tv-msg-page-skel .tv-skel-name{height:14px;width:52%}
#moov-messages-page .tv-msg-page-skel .tv-skel-preview{height:12px;width:78%}
#moov-messages-page .tv-msg-page-skel .tv-skel-when{width:34px;height:11px;flex:none}
#moov-messages-page .tv-msg-page-skel .tv-skel-thread-avatar{width:42px;height:42px}
#moov-messages-page .tv-msg-page-skel .tv-skel-thread-name{width:170px;height:17px}
#moov-messages-page .tv-msg-page-skel .tv-skel-feed{flex:1;min-height:0;display:flex;flex-direction:column;justify-content:flex-end;padding:18px max(22px,calc((100% - 1100px)/2)) 28px}
#moov-messages-page .tv-msg-page-skel .tv-skel-composer{display:flex;gap:10px;align-items:center;padding:12px 18px}
#moov-messages-page .tv-msg-page-skel .tv-skel-composer-field{flex:1;height:48px;border-radius:24px}
#moov-messages-page .tv-msg-page-skel .tv-skel-composer-send{width:48px;height:48px}
@media(max-width:820px){
 #moov-messages-page .tv-msg-page-skel .tv-skel-tabs{padding:8px 16px 4px}
 #moov-messages-page .tv-msg-page-skel .tv-skel-feed{padding:14px 12px 24px}
 #moov-messages-page .tv-msg-page-skel .tv-skel-composer{padding:10px 14px}
}
@media(prefers-reduced-motion:reduce){
 #moov-messages-page .tv-msg-page-skel .tv-skel-line{animation:none}
}

/* 3.304.8: barra de mensagem fixada abaixo do cabecalho.
   Clicar abre painel com a fixada inteira (sem rolar o
   historico nem carregar paginas antigas). */
#moov-messages-page .tv-msg-pinned-bar{display:flex;align-items:center;gap:4px;padding:7px max(14px,calc((100% - 1100px)/2 + 14px));border-bottom:1px solid var(--tv-line);background:var(--moov-btn-card-bg)}
#moov-messages-page .tv-msg-pinned-bar[hidden]{display:none}
#moov-messages-page .tv-msg-pinned-main{flex:1;min-width:0;display:flex;align-items:center;gap:10px;padding:4px 8px;border:0;border-radius:10px;background:transparent;color:#e8e8e8;text-align:left;cursor:pointer;font:inherit}
#moov-messages-page .tv-msg-pinned-main:hover{background:var(--moov-btn-bg-subtle)}
#moov-messages-page .tv-msg-pinned-icon{flex:none;display:grid;place-items:center;width:30px;height:30px;border-radius:50%;background:rgba(230,9,20,.16);color:#ff8a90}
#moov-messages-page .tv-msg-pinned-text{flex:1;min-width:0;display:grid;gap:1px}
#moov-messages-page .tv-msg-pinned-text small{color:#ff8a90;font-size:11.5px;font-weight:700;letter-spacing:.02em}
#moov-messages-page .tv-msg-pinned-text>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13.5px;color:#cfcfcf}
#moov-messages-page .tv-msg-pinned-unpin{flex:none;width:34px;height:34px;display:grid;place-items:center;border:0;border-radius:50%;background:transparent;color:#a8a8a8;cursor:pointer}
#moov-messages-page .tv-msg-pinned-unpin:hover{background:var(--moov-btn-bg);color:#fff}
/* 3.304.12: painel de fixadas como lista de bolhas do chat,
   sem cartao nem borda lateral; separador discreto entre itens. */
.tv-pinned-panel{display:grid;max-height:min(62dvh,560px);overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin}
.tv-pinned-item{padding:4px 2px 14px;min-width:0}
.tv-pinned-item+.tv-pinned-item{border-top:1px solid rgba(255,255,255,.08);padding-top:16px}
.tv-pinned-item:last-child{padding-bottom:2px}
.tv-pinned-head{display:flex;align-items:center;gap:10px;min-width:0}
.tv-pinned-head .tv-msg-avatar{width:36px;height:36px;font-size:14px}
.tv-pinned-head .tv-msg-avatar img{width:100%;height:100%;object-fit:cover;border-radius:50%;display:block}
.tv-pinned-who{flex:1;min-width:0;display:grid;gap:1px}
.tv-pinned-who b{font-size:14.5px;font-weight:700;color:#f2f2f2;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tv-pinned-who small{color:#9a9a9a;font-size:12px}
.tv-pinned-bubble{margin:8px 0 0 46px;max-width:calc(100% - 46px);width:fit-content;background:#242424;border-radius:18px;border-bottom-left-radius:6px;padding:10px 14px;box-shadow:0 1px 2px rgba(0,0,0,.35)}
.tv-pinned-item.is-own .tv-pinned-bubble{background:linear-gradient(160deg,#c40812,#8f060d);color:#fff;border-bottom-left-radius:18px;border-bottom-right-radius:6px}
.tv-pinned-bubble p{margin:0;font-size:14.5px;line-height:1.5;color:#f2f2f2;white-space:pre-wrap;overflow-wrap:anywhere}
.tv-pinned-quote{border-left:3px solid rgba(255,255,255,.35);background:rgba(0,0,0,.25);border-radius:8px;padding:6px 9px;margin:0 0 7px;color:#d8d8d8;font-size:12.5px;line-height:1.4}
.tv-pinned-quote b{display:block;color:#fff;font-size:12px}
.tv-pinned-share{color:#cfcfcf}
.tv-pinned-foot{display:flex;justify-content:flex-end;margin-top:8px}
.tv-pinned-unpin{display:inline-flex;align-items:center;gap:7px;min-height:34px;padding:6px 13px;border:1px solid rgba(255,255,255,.14);border-radius:999px;background:transparent;color:#d8d8d8;font:inherit;font-size:13px;font-weight:600;cursor:pointer}
.tv-pinned-unpin:hover{background:rgba(255,255,255,.08);color:#fff}
.tv-pinned-unpin:disabled{opacity:.55;cursor:default}
.tv-pinned-unpin .tv-icon{flex:none}
@media(max-width:820px){
 #moov-messages-page .tv-msg-pinned-bar{padding:6px 8px}
 .tv-pinned-bubble{margin-left:0;max-width:100%}
 .tv-pinned-head .tv-msg-avatar{width:34px;height:34px}
}
/* 3.304.8: menu dinamico — amigo abre para cima perto do fim
   da coluna; menu limitado rola por dentro, sem empurrar a
   pagina/conversa. (Mensagem/reacoes: flip-down ja existia.) */
#moov-messages-page .tv-friend .tv-mini-more.flip-up .tv-mini-menu{top:auto;bottom:calc(100% + 6px)}
#moov-messages-page .tv-msg-actions .tv-msg-more-menu,#moov-messages-page .tv-friend .tv-mini-menu{overflow-y:auto;overscroll-behavior:contain}
/* 3.304.11: seletor de reacoes em fileira horizontal (pilula),
   todas visiveis sem rolagem. Causa do vertical: o menu base e
   display:grid e flex-direction nao se aplica a grid; a altura
   estimada de 64px ainda cortava a pilha, gerando o scroll. */
#moov-messages-page .tv-msg-actions .tv-msg-more{position:relative}
#moov-messages-page .tv-msg-actions .tv-react-options{display:flex;flex-direction:row;flex-wrap:nowrap;align-items:center;gap:2px;width:max-content;max-width:calc(100vw - 24px);min-width:0;padding:5px 7px;border-radius:999px;overflow:visible}
#moov-messages-page .tv-msg-actions .tv-react-options .tv-msg-react{flex:none;width:40px;height:40px;min-width:40px;min-height:40px;padding:0;border:0;border-radius:50%;background:transparent;font-size:20px;line-height:1;display:grid;place-items:center;transition:transform .12s ease,background .12s ease}
#moov-messages-page .tv-msg-actions .tv-react-options .tv-msg-react:hover{background:var(--moov-btn-bg-hover-soft);transform:scale(1.18)}
#moov-messages-page .tv-msg-actions .tv-react-options .tv-msg-react.is-on{background:var(--moov-btn-danger-soft-strong);box-shadow:inset 0 0 0 1px rgba(230,9,20,.65)}
@media(max-width:820px){
 #moov-messages-page .tv-msg-actions .tv-react-options .tv-msg-react{width:38px;height:38px;min-width:38px;min-height:38px;font-size:19px}
}
@media(prefers-reduced-motion:reduce){
 #moov-messages-page .tv-msg-actions .tv-react-options .tv-msg-react{transition:none}
 #moov-messages-page .tv-msg-actions .tv-react-options .tv-msg-react:hover{transform:none}
}

/* 3.304.13: gestos no toque. Arrastar a bolha em direcao ao
   centro (dos outros para a direita, as proprias para a
   esquerda) responde com citacao; o icone aparece no lado que
   a bolha libera e acende ao passar do limiar. Segurar revela
   as acoes (reagir/responder/mais), como no hover do PC. */
#moov-messages-page .tv-msg-row{position:relative}
#moov-messages-page .tv-msg-swipe-reply{position:absolute;top:50%;z-index:1;width:34px;height:34px;display:grid;place-items:center;border-radius:50%;background:var(--moov-btn-surface-hover);color:#cfcfcf;opacity:0;pointer-events:none;transform:translateY(-50%) scale(.6)}
#moov-messages-page .tv-msg-row:not(.is-own) .tv-msg-swipe-reply{left:8px}
#moov-messages-page .tv-msg-row.is-own .tv-msg-swipe-reply{right:8px}
#moov-messages-page .tv-msg-row.swiping .tv-msg-swipe-reply{opacity:var(--swipe,0);transform:translateY(-50%) scale(calc(.6 + .4*var(--swipe,0)))}
#moov-messages-page .tv-msg-row.swipe-ready .tv-msg-swipe-reply{background:var(--moov-btn-primary-bg);color:#fff}
#moov-messages-page .tv-msg-bubble-wrap.swipe-return{transition:transform .18s ease}
@media(pointer:coarse){
 /* pan-y: a rolagem vertical continua do navegador; o arrasto
    horizontal chega como pointermove para o swipe. */
 #moov-messages-page .tv-msg-row{touch-action:pan-y}
 #moov-messages-page .tv-msg{-webkit-touch-callout:none;-webkit-user-select:none;user-select:none}
 #moov-messages-page .tv-msg-actions .tv-msg-act,#moov-messages-page .tv-msg-actions .tv-msg-more>summary{width:38px;height:38px;min-width:38px;min-height:38px}
 #moov-messages-page .tv-msg-row.actions-open .tv-msg-actions{z-index:6}
}
@media(max-width:820px){
 #moov-messages-page .tv-msg-actions{top:-48px}
}
@media(prefers-reduced-motion:reduce){
 #moov-messages-page .tv-msg-bubble-wrap.swipe-return{transition:none}
}


/* 3.279.0: Filmes/Séries/Canais/Eventos na barra inferior fixa do
   TV (PC e telefone, mesmo padrão da nav inferior do mobile);
   a faixa do topo some e o topo global fica só com logo,
   alternador, home, busca, envelope e conta. No telefone a barra
   do TV fica acima da nav global (Início/Pesquisar/Minha lista),
   sem sobrepor nem duplicar itens. */
#moov-tv-screen{--tv-bottom-h:64px;--tv-bar-h:0px;--tv-sticky-top:0px}
#moov-tv-screen .tv-bottom-nav{position:fixed;left:0;right:0;bottom:0;z-index:65;height:calc(var(--tv-bottom-h) + env(safe-area-inset-bottom,0px));padding-bottom:env(safe-area-inset-bottom,0px);display:grid;grid-template-columns:repeat(4,minmax(0,160px));justify-content:center;background:rgba(10,10,10,.92);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);border-top:1px solid rgba(255,255,255,.08)}
#moov-tv-screen .tv-bottom-nav .tv-tab{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;min-height:56px;padding:6px 4px;border-radius:0;background:none;color:#a3a3a3;font-size:12px;font-weight:600;text-transform:none;letter-spacing:0;white-space:nowrap}
#moov-tv-screen .tv-bottom-nav .tv-tab:hover{color:#fff;background:var(--moov-btn-bg-subtle)}
#moov-tv-screen .tv-bottom-nav .tv-tab.is-active{color:#fff;background:none;box-shadow:inset 0 2px 0 var(--red)}
#moov-tv-screen .tv-bottom-nav .tv-icon{width:24px;height:24px}
#moov-tv-screen .tv-scroll{padding-bottom:calc(var(--tv-bottom-h) + env(safe-area-inset-bottom,0px) + 24px);scroll-padding-top:12px}
#moov-tv-screen .tv-top-btn{bottom:calc(var(--tv-bottom-h) + env(safe-area-inset-bottom,0px) + 22px)}
#moov-tv-screen .tv-cookie{bottom:calc(var(--tv-bottom-h) + env(safe-area-inset-bottom,0px) + 18px)}
@media(max-width:1023px){
 #moov-tv-screen .tv-bottom-nav{bottom:calc(var(--bottomnav-h,64px) + var(--safe-bottom,0px));height:var(--tv-bottom-h);padding-bottom:0}
 #moov-tv-screen .tv-scroll{padding-bottom:calc(var(--tv-bottom-h) + var(--bottomnav-h,64px) + var(--safe-bottom,0px) + 24px)}
 #moov-tv-screen .tv-top-btn{bottom:calc(var(--tv-bottom-h) + var(--bottomnav-h,64px) + var(--safe-bottom,0px) + 14px)}
 #moov-tv-screen .tv-cookie{bottom:calc(var(--tv-bottom-h) + var(--bottomnav-h,64px) + var(--safe-bottom,0px) + 14px)}
}
@media print{#moov-tv-screen .tv-bottom-nav{display:none!important}}

/* 3.280.0: detalhes no padrao da referencia — backdrop em tela
   cheia tingido pela cor dominante da propria imagem
   (--detail-tint, extraida em runtime; reserva escura), gradiente
   descendo para essa cor solida e a pagina inteira abaixo sobre
   ela, sem faixa preta e sem vermelho fixo. Sem cartao de poster,
   sem selo de metadados, voltar discreto, titulo/logo grande a
   esquerda na parte inferior, botoes brancos em pilula, metadados
   pequenos, sinopse corrida, generos em texto e elenco em seguida
   sobre o mesmo fundo. Pagina corrida, sem abas. */
#moov-tv-screen .tv-detail-page{--detail-tint:#141414;background:var(--detail-tint);transition:background .6s ease}
#moov-tv-screen .tv-detail-page .tv-detail-hero{position:relative;display:flex;align-items:flex-end;min-height:min(calc(100svh - var(--moov-global-bar-h,64px) - var(--tv-bottom-h,64px) - 260px),920px);overflow:hidden;background:var(--detail-tint)}
#moov-tv-screen .tv-detail-page .tv-detail-hero .tv-hero-bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:center 20%}
#moov-tv-screen .tv-detail-page .tv-detail-hero::after{content:"";position:absolute;inset:0;background:linear-gradient(0deg,rgba(10,10,10,.94) 0%,rgba(10,10,10,.55) 38%,rgba(0,0,0,.08) 68%,rgba(0,0,0,.32) 100%),linear-gradient(90deg,rgba(0,0,0,.5),transparent 62%);background:linear-gradient(0deg,var(--detail-tint) 0%,color-mix(in srgb,var(--detail-tint) 78%,transparent) 34%,color-mix(in srgb,var(--detail-tint) 28%,transparent) 62%,rgba(0,0,0,.3) 100%),linear-gradient(90deg,rgba(0,0,0,.45),transparent 62%)}
#moov-tv-screen .tv-detail-page .tv-detail-hero .tv-back{position:absolute;top:16px;left:var(--g);z-index:4;width:42px;height:42px;min-height:42px;margin:0;padding:0;display:grid;place-items:center;border-radius:50%;border:1px solid rgba(255,255,255,.25);background:rgba(0,0,0,.35);color:#fff;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}
#moov-tv-screen .tv-detail-page .tv-detail-hero .tv-back:hover{background:rgba(0,0,0,.55)}
#moov-tv-screen .tv-detail-page .tv-detail-head{position:relative;z-index:2;width:100%;box-sizing:border-box;display:block;padding:96px var(--g) 18px}
#moov-tv-screen .tv-detail-page .tv-detail-info{max-width:920px;min-width:0}
#moov-tv-screen .tv-detail-page .tv-detail-info h1{font-size:clamp(42px,6.2vw,84px);line-height:.98;font-weight:900;letter-spacing:-.02em;text-transform:uppercase;margin:0;max-width:15ch;overflow-wrap:anywhere;text-shadow:0 2px 24px rgba(0,0,0,.45)}
#moov-tv-screen .tv-detail-page .tv-detail-logo{display:block;max-width:min(560px,78vw);max-height:128px;width:auto;height:auto;object-fit:contain;object-position:left bottom;filter:drop-shadow(0 2px 18px rgba(0,0,0,.45))}
#moov-tv-screen .tv-detail-page .tv-detail-info .tv-actions{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-top:22px}
#moov-tv-screen .tv-detail-page .tv-detail-info .tv-actions .tv-btn,#moov-tv-screen .tv-detail-page .tv-detail-info .tv-actions .tv-disclose>summary{background:var(--moov-btn-white-bg);color:#111;border:1px solid #fff;border-radius:999px;min-height:44px;padding:10px 22px;font-size:14.5px;font-weight:700;display:inline-flex;align-items:center;gap:8px;cursor:pointer;list-style:none}
#moov-tv-screen .tv-detail-page .tv-detail-info .tv-actions .tv-btn:hover,#moov-tv-screen .tv-detail-page .tv-detail-info .tv-actions .tv-disclose>summary:hover{background:var(--moov-btn-white-bg-hover);border-color:#e9e9e9;transform:none}
#moov-tv-screen .tv-detail-page .tv-detail-info .tv-actions .tv-disclose{margin:0;border:0;background:none;overflow:visible}
#moov-tv-screen .tv-detail-page .tv-detail-info .tv-actions .tv-disclose-body{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:12px 0 0;border-top:0}
#moov-tv-screen .tv-detail-page .tv-detail-info .tv-actions .tv-disclose-body .tv-btn{background:var(--moov-btn-bg-strong)}
#moov-tv-screen .tv-detail-page .tv-detail-meta{display:flex;flex-wrap:wrap;align-items:center;gap:6px 16px;margin:20px 0 0;color:rgba(255,255,255,.92);font-size:13px;font-weight:700;letter-spacing:.05em;text-transform:uppercase}
#moov-tv-screen .tv-detail-page .tv-detail-rate{display:inline-flex;align-items:center;gap:5px}
#moov-tv-screen .tv-detail-page .tv-detail-rate .tv-icon{fill:currentColor}
#moov-tv-screen .tv-detail-page .tv-detail-cert{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;box-sizing:border-box;flex:none;border:1px solid rgba(255,255,255,.55);border-radius:4px;padding:0;font-size:12.5px;font-weight:800;line-height:1;letter-spacing:0;text-align:center}
#moov-tv-screen .tv-detail-page .tv-detail-overview{margin:14px 0 0;max-width:640px;color:rgba(255,255,255,.96);font-size:13px;line-height:1.55;font-weight:600;letter-spacing:.01em;text-wrap:pretty}
#moov-tv-screen .tv-detail-page .tv-tagline{margin:8px 0 0;max-width:640px;color:rgba(255,255,255,.82);font-size:12.5px;line-height:1.5;font-style:italic}
#moov-tv-screen .tv-detail-page .tv-detail-genres{display:flex;flex-wrap:wrap;gap:6px 18px;margin:14px 0 0}
#moov-tv-screen .tv-detail-page .tv-detail-genres button{background:none;border:0;padding:2px 0;color:rgba(255,255,255,.88);font:inherit;font-size:13.5px;font-weight:600;cursor:pointer}
#moov-tv-screen .tv-detail-page .tv-detail-genres button:hover{color:#fff;text-decoration:underline;text-underline-offset:3px}
#moov-tv-screen .tv-detail-page .tv-watched-date{margin:12px 0 0;color:rgba(255,255,255,.75);font-size:13px;font-weight:600}
/* Abaixo do backdrop: tudo sobre a mesma cor, sem faixa preta. */
#moov-tv-screen .tv-detail-page .tv-section-head::before{display:none}
#moov-tv-screen .tv-detail-page .tv-section-head h2{color:#fff}
#moov-tv-screen .tv-detail-page #tv-detail-cast{padding-top:16px}
#moov-tv-screen .tv-detail-page .tv-person strong{color:#fff}
#moov-tv-screen .tv-detail-page .tv-person small{color:rgba(255,255,255,.72)}
#moov-tv-screen .tv-detail-page .tv-person:hover img{border-color:rgba(255,255,255,.65)}
#moov-tv-screen .tv-detail-page .tv-disclose{background:var(--moov-btn-bg-subtle);border-color:rgba(255,255,255,.12)}
#moov-tv-screen .tv-detail-page .tv-disclose>summary{color:#fff}
#moov-tv-screen .tv-detail-page .tv-chip{background:var(--moov-btn-bg);border-color:rgba(255,255,255,.16);color:#f2f2f2}
#moov-tv-screen .tv-detail-page .tv-chip:hover{border-color:rgba(255,255,255,.45);color:#fff}
#moov-tv-screen .tv-detail-page .tv-chip.is-active{background:var(--moov-btn-white-bg);border-color:#fff;color:#111}
#moov-tv-screen .tv-detail-page .tv-prose,#moov-tv-screen .tv-detail-page .tv-card-sub{color:rgba(255,255,255,.78)}
#moov-tv-screen .tv-detail-page .tv-arrow{background:rgba(0,0,0,.45);border-color:rgba(255,255,255,.25)}
#moov-tv-screen .tv-detail-page .tv-arrow:hover{background:rgba(0,0,0,.65)}
/* Elenco compacto: nome colado na foto, personagem colado no nome (sem altura reservada). */
#moov-tv-screen .tv-detail-page #tv-detail-cast .tv-person strong{margin-top:10px;min-height:0;line-height:1.3}
#moov-tv-screen .tv-detail-page #tv-detail-cast .tv-person small{margin-top:2px;line-height:1.35}
/* Setas centradas na foto do elenco (190px), nao na altura das fileiras de poster. */
#moov-tv-screen .tv-detail-page #tv-detail-cast .tv-arrow{top:74px}
@media(max-width:640px){#moov-tv-screen .tv-detail-page #tv-detail-cast .tv-arrow{top:58px}}
/* Secoes abaixo do elenco (colecao, sugestoes, semelhantes):
   cartao compacto, sem selo de tipo, nota em pilula limpa, fade da
   borda na cor da pagina (nao preto) e setas centradas no poster. */
#moov-tv-screen .tv-detail-page .tv-card-title{margin:10px 2px 0;min-height:0;line-height:1.3}
#moov-tv-screen .tv-detail-page .tv-card-sub{margin:3px 2px 0;line-height:1.35}
#moov-tv-screen .tv-detail-page .tv-poster{border-radius:14px;border-color:rgba(255,255,255,.1);box-shadow:0 10px 26px rgba(0,0,0,.35)}
#moov-tv-screen .tv-detail-page .tv-card:hover .tv-poster{border-color:rgba(255,255,255,.4);box-shadow:0 18px 38px rgba(0,0,0,.5)}
#moov-tv-screen .tv-detail-page .tv-badge{top:10px;left:10px;background:rgba(0,0,0,.72);border:1px solid rgba(255,255,255,.16);border-radius:999px;padding:4px 10px;font-size:12px;font-weight:800;color:#ffc531;backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}
#moov-tv-screen .tv-detail-page .tv-row{padding-bottom:8px}
#moov-tv-screen .tv-detail-page .tv-row-wrap::before{background:linear-gradient(90deg,var(--detail-tint),transparent)}
#moov-tv-screen .tv-detail-page .tv-row-wrap::after{background:linear-gradient(-90deg,var(--detail-tint),transparent)}
#moov-tv-screen .tv-detail-page .tv-arrow{top:177px}
@media(max-width:640px){#moov-tv-screen .tv-detail-page .tv-arrow{top:143px}}
@media(max-width:480px){#moov-tv-screen .tv-detail-page .tv-arrow{top:133px}}
/* Colecao: cabecalho numa linha, progresso e acao lado a lado,
   fileira logo abaixo sem subtitulo repetido. */
#moov-tv-screen .tv-detail-page .tv-collection-head{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 14px;padding:0}
#moov-tv-screen .tv-detail-page .tv-collection-head h2{margin:0;font-size:22px;color:#fff}
#moov-tv-screen .tv-detail-page .tv-collection-head span{color:rgba(255,255,255,.72);font-size:13.5px;font-weight:600}
#moov-tv-screen .tv-detail-page .tv-collection-tools{display:flex;align-items:center;flex-wrap:wrap;gap:12px 18px;margin-top:14px}
#moov-tv-screen .tv-detail-page .tv-collection .tv-progress{flex:1 1 220px;max-width:460px;height:8px;margin:0;background:rgba(255,255,255,.16)}
#moov-tv-screen .tv-detail-page .tv-collection-add{background:#fff;color:#111;min-height:44px;padding:10px 20px;font-size:14px}
#moov-tv-screen .tv-detail-page .tv-collection-add:hover{background:#e9e9e9;transform:none}
#moov-tv-screen .tv-detail-page .tv-collection-done{color:rgba(255,255,255,.72);font-size:13.5px;font-weight:600}
#moov-tv-screen .tv-detail-page .tv-collection .tv-section{padding:16px 0 0}
@media(max-width:640px){
 #moov-tv-screen .tv-detail-page .tv-collection .tv-progress{flex-basis:100%;max-width:none}
 #moov-tv-screen .tv-detail-page .tv-collection-head h2{font-size:20px}
}
/* Temporadas, episodios e onde assistir: mesmo eixo das outras
   secoes, sobre a cor da pagina, sem cartao preto gigante nem
   degrade vazio. Cabecalho numa linha, progresso discreto,
   temporadas enxutas e episodios em linhas limpas. */
#moov-tv-screen .tv-detail-page .tv-next-ep-section{padding-bottom:0}
#moov-tv-screen .tv-detail-page .tv-next-ep{margin:0;width:fit-content;max-width:min(640px,100%);box-sizing:border-box;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.14);border-radius:16px;padding:14px 18px;gap:16px}
#moov-tv-screen .tv-detail-page .tv-next-ep img{width:132px;border-radius:10px}
#moov-tv-screen .tv-detail-page .tv-next-ep-label{margin:0 0 3px;font-size:12px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:rgba(255,255,255,.66)}
#moov-tv-screen .tv-detail-page .tv-next-ep h3{margin:0;font-size:16px;color:#fff}
#moov-tv-screen .tv-detail-page .tv-next-ep p{color:rgba(255,255,255,.78);font-size:13.5px}
#moov-tv-screen .tv-detail-page .tv-seasons-head{display:flex;align-items:center;flex-wrap:wrap;gap:8px 16px}
#moov-tv-screen .tv-detail-page .tv-seasons-head h2{margin:0;font-size:22px;color:#fff}
#moov-tv-screen .tv-detail-page .tv-seasons-progress{color:rgba(255,255,255,.72);font-size:13.5px;font-weight:600}
#moov-tv-screen .tv-detail-page .tv-seasons-head .tv-ep-tools{margin:0 0 0 auto;flex-wrap:nowrap}
#moov-tv-screen .tv-detail-page .tv-seasons-head .tv-searchbox{flex:0 1 260px;color:#fff}
#moov-tv-screen .tv-detail-page .tv-series-progress{max-width:460px;height:6px;margin:14px 0 0;background:rgba(255,255,255,.16)}
#moov-tv-screen .tv-detail-page .tv-progress-fill{background:#fff}
#moov-tv-screen .tv-detail-page .tv-continue-row{margin:14px 0 4px}
#moov-tv-screen .tv-detail-page .tv-continue-row .tv-btn{background:var(--moov-btn-white-bg);color:#111;border:1px solid #fff;border-radius:999px;min-height:44px;padding:10px 20px;font-size:14px;font-weight:700}
#moov-tv-screen .tv-detail-page .tv-continue-row .tv-btn:hover{background:var(--moov-btn-white-bg-hover)}
#moov-tv-screen .tv-detail-page .tv-season{margin:14px 0 0;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.12);border-radius:16px}
#moov-tv-screen .tv-detail-page .tv-season-head{gap:14px;padding:12px 16px;min-height:44px}
#moov-tv-screen .tv-detail-page .tv-season-head img{width:40px;height:56px;border-radius:8px}
#moov-tv-screen .tv-detail-page .tv-season-titles{flex:1;min-width:0}
#moov-tv-screen .tv-detail-page .tv-season-head h3{margin:0;font-size:16px;color:#fff}
#moov-tv-screen .tv-detail-page .tv-season-head p{color:rgba(255,255,255,.7);font-size:13px}
#moov-tv-screen .tv-detail-page .tv-season-chevron{display:grid;place-items:center;width:36px;height:36px;flex:none;border-radius:50%;background:rgba(255,255,255,.08);color:#fff;transition:transform .2s ease}
#moov-tv-screen .tv-detail-page .tv-season.is-open .tv-season-chevron{transform:rotate(180deg)}
#moov-tv-screen .tv-detail-page .tv-season-tools{padding:0 16px 14px;gap:10px 16px}
#moov-tv-screen .tv-detail-page .tv-season-tools .tv-progress{height:6px;background:rgba(255,255,255,.16)}
#moov-tv-screen .tv-detail-page .tv-season-tools .tv-chip{min-height:44px}
#moov-tv-screen .tv-detail-page .tv-episodes{border-top:1px solid rgba(255,255,255,.1)}
#moov-tv-screen .tv-detail-page .tv-episode{gap:14px;padding:14px 16px;border-bottom:1px solid rgba(255,255,255,.07);align-items:center}
#moov-tv-screen .tv-detail-page .tv-episode:last-child{border-bottom:0}
#moov-tv-screen .tv-detail-page .tv-episode img{width:132px;border-radius:10px}
#moov-tv-screen .tv-detail-page .tv-episode h4{margin:0 0 3px;font-size:14.5px;color:#fff}
#moov-tv-screen .tv-detail-page .tv-episode p{color:rgba(255,255,255,.72)}
#moov-tv-screen .tv-detail-page .tv-ep-check{background:rgba(255,255,255,.08);border-color:rgba(255,255,255,.25);color:#fff}
#moov-tv-screen .tv-detail-page .tv-ep-check.is-on{background:#fff;border-color:#fff;color:#111}
#moov-tv-screen .tv-detail-page .tv-detail-extra-body h3{margin:16px 0 10px;font-size:13px;font-weight:700;letter-spacing:.02em;text-transform:none;color:rgba(255,255,255,.72)}
#moov-tv-screen .tv-detail-page .tv-detail-extra-body h3:first-child{margin-top:0}
#moov-tv-screen .tv-detail-page .tv-episodes-head{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
#moov-tv-screen .tv-detail-page .tv-episodes-head h2{margin:0;font-size:24px;color:#fff}
#moov-tv-screen .tv-detail-page .tv-episodes-tools{margin-left:auto;display:flex;align-items:center;gap:10px}
#moov-tv-screen .tv-detail-page .tv-ep-view{display:flex;gap:2px}
#moov-tv-screen .tv-detail-page .tv-ep-view button{width:40px;height:40px;border:0;border-radius:50%;background:transparent;color:rgba(255,255,255,.75);cursor:pointer;display:grid;place-items:center}
#moov-tv-screen .tv-detail-page .tv-ep-view button:hover{color:#fff}
#moov-tv-screen .tv-detail-page .tv-ep-view button.is-on{background:var(--moov-btn-white-bg);color:#111}
#moov-tv-screen .tv-detail-page .tv-season-select{height:44px;padding:0 38px 0 16px;border:1px solid var(--moov-input-border,rgba(255,255,255,.16));border-radius:var(--moov-input-radius,12px);background:var(--moov-input-bg,#1a1a1a) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%23fff' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E") no-repeat right 12px center;color:#fff;font:inherit;font-size:15px;font-weight:600;cursor:pointer;appearance:none;-webkit-appearance:none}
#moov-tv-screen .tv-detail-page .tv-season-select option{background:#1a1a1a;color:#fff}
#moov-tv-screen .tv-detail-page .tv-episodes-list{margin-top:10px}
#moov-tv-screen .tv-detail-page .tv-episode{display:flex;gap:20px;align-items:flex-start;padding:22px 4px;border-bottom:1px solid rgba(255,255,255,.16)}
#moov-tv-screen .tv-detail-page .tv-episode:last-child{border-bottom:0}
#moov-tv-screen .tv-detail-page .tv-ep-thumb{position:relative;width:200px;flex:none;border-radius:8px;overflow:hidden;background:rgba(255,255,255,.08)}
#moov-tv-screen .tv-detail-page .tv-ep-thumb img{width:100%;aspect-ratio:16/9;object-fit:cover;display:block}
#moov-tv-screen .tv-detail-page .tv-ep-thumb-fallback{width:100%;aspect-ratio:16/9;display:grid;place-items:center;color:rgba(255,255,255,.45);background:linear-gradient(150deg,rgba(255,255,255,.14),rgba(255,255,255,.04))}
#moov-tv-screen img.tv-img-broken{opacity:1;background:linear-gradient(150deg,#262626,#141414)}
#moov-tv-screen .tv-detail-page .tv-ep-thumb-bar{position:absolute;left:0;right:0;bottom:0;height:4px;background:transparent}
#moov-tv-screen .tv-detail-page .tv-episode.is-watched .tv-ep-thumb-bar{background:var(--red,#e60914)}
#moov-tv-screen .tv-detail-page .tv-ep-main{flex:1;min-width:0;padding-top:2px}
#moov-tv-screen .tv-detail-page .tv-episode h4{margin:0 0 6px;font-size:17px;color:#fff}
#moov-tv-screen .tv-detail-page .tv-ep-overview{margin:0;color:rgba(255,255,255,.78);font-size:14px;line-height:1.55;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
#moov-tv-screen .tv-detail-page .tv-ep-side{display:flex;flex-direction:column;align-items:flex-end;gap:10px;flex:none;padding-top:2px}
#moov-tv-screen .tv-detail-page .tv-episode.is-unreleased .tv-ep-thumb img,#moov-tv-screen .tv-detail-page .tv-episode.is-unreleased .tv-ep-thumb-fallback{filter:grayscale(.6);opacity:.55}
#moov-tv-screen .tv-detail-page .tv-ep-airdate{display:flex;align-items:center;gap:6px;margin:8px 0 0;color:#fff;font-size:13px;font-weight:700}
#moov-tv-screen .tv-detail-page .tv-ep-runtime{display:inline-flex;align-items:center;gap:6px;color:#fff;font-size:14px;font-weight:700;white-space:nowrap}
#moov-tv-screen .tv-detail-page .tv-ep-actions{display:flex;align-items:center;gap:8px;opacity:0;transition:opacity .15s}
#moov-tv-screen .tv-detail-page .tv-episode:hover .tv-ep-actions,#moov-tv-screen .tv-detail-page .tv-episode:focus-within .tv-ep-actions{opacity:1}
@media(hover:none){#moov-tv-screen .tv-detail-page .tv-ep-actions{opacity:1}}
#moov-tv-screen .tv-detail-page .tv-episodes-list.is-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:22px 18px;margin-top:22px}
#moov-tv-screen .tv-detail-page .tv-episodes-list.is-grid .tv-episode{flex-direction:column;gap:12px;padding:0;border-bottom:0}
#moov-tv-screen .tv-detail-page .tv-episodes-list.is-grid .tv-ep-thumb{width:100%}
#moov-tv-screen .tv-detail-page .tv-episodes-list.is-grid .tv-ep-side{flex-direction:row;align-items:center;justify-content:space-between;width:100%}
@media(max-width:760px){
 #moov-tv-screen .tv-detail-page .tv-episode{gap:14px;padding:16px 2px}
 #moov-tv-screen .tv-detail-page .tv-ep-thumb{width:128px}
 #moov-tv-screen .tv-detail-page .tv-episode h4{font-size:15px}
 #moov-tv-screen .tv-detail-page .tv-ep-overview{font-size:13px}
 #moov-tv-screen .tv-detail-page .tv-season-select{height:42px;font-size:14px}
}
#moov-tv-screen .tv-detail-page .tv-provider{background:rgba(255,255,255,.08);border-color:rgba(255,255,255,.14);border-radius:999px;padding:6px 16px 6px 6px;min-height:44px}
#moov-tv-screen .tv-detail-page .tv-provider img{width:32px;height:32px;border-radius:50%}
#moov-tv-screen .tv-detail-page button.tv-provider:hover,#moov-tv-screen .tv-detail-page button.tv-provider:focus-visible{border-color:rgba(255,255,255,.5);transform:none}
@media(max-width:760px){
 #moov-tv-screen .tv-detail-page .tv-seasons-head .tv-ep-tools{margin-left:0;flex:1 1 100%;flex-wrap:wrap}
 #moov-tv-screen .tv-detail-page .tv-seasons-head .tv-searchbox{flex:1 1 180px}
 #moov-tv-screen .tv-detail-page .tv-next-ep{width:auto}
 #moov-tv-screen .tv-detail-page .tv-next-ep img{width:104px}
 #moov-tv-screen .tv-detail-page .tv-episode{align-items:flex-start}
 #moov-tv-screen .tv-detail-page .tv-episode img{width:96px}
 #moov-tv-screen .tv-detail-page .tv-season-tools .tv-chip{flex:1 1 auto;justify-content:center}
}
/* Outras abas: hero compacto sobre a mesma cor, sem sumir o titulo. */
@media(max-width:820px){
 #moov-tv-screen .tv-detail-page .tv-detail-hero{min-height:min(calc(100svh - var(--moov-global-bar-h,64px) - var(--tv-bottom-h,64px) - var(--bottomnav-h,64px) - 210px),760px)}
 #moov-tv-screen .tv-detail-page .tv-detail-head{padding:76px 16px 16px}
 #moov-tv-screen .tv-detail-page .tv-detail-info h1{font-size:clamp(34px,10vw,48px)}
 #moov-tv-screen .tv-detail-page .tv-detail-logo{max-width:76vw;max-height:84px}
 #moov-tv-screen .tv-detail-page .tv-detail-overview{font-size:12.5px;line-height:1.55}
 #moov-tv-screen .tv-detail-page .tv-detail-info .tv-actions .tv-btn,#moov-tv-screen .tv-detail-page .tv-detail-info .tv-actions .tv-disclose>summary{padding:10px 18px}
  #moov-tv-screen .tv-detail-page .tv-detail-hero .tv-back{top:12px;left:14px}
}
@media(max-height:500px) and (orientation:landscape){
 #moov-tv-screen .tv-detail-page .tv-detail-hero{min-height:0}
 #moov-tv-screen .tv-detail-page .tv-detail-head{padding-top:72px;padding-bottom:18px}
}

/* 3.292.0: detalhes na ideia 1 + nav global nova. No PC os links
   do topo (Filmes/Series/Canais/Eventos) substituem a barra
   inferior do TV, sem duplicar; no mobile ela continua. Hero
   imersivo sob a nav transparente, metadados e generos numa
   linha, sinopse, botoes (Trailer branco, Minha lista
   translucido), elenco circular e creditos discretos. */
@media(min-width:1024px){
 #moov-tv-screen{--tv-bottom-h:0px}
 #moov-tv-screen .tv-bottom-nav{display:none}
 #moov-tv-screen .tv-detail-page .tv-detail-hero{min-height:min(calc(100svh - 240px),920px)}
 #moov-tv-screen .tv-detail-page .tv-detail-hero .tv-back{top:calc(var(--moov-global-bar-h,64px) + 14px)}
 #moov-tv-screen .tv-scroll{scroll-padding-top:calc(var(--moov-global-bar-h,64px) + 12px)}
 /* 3.293.0: so os detalhes ficam sob a nav transparente; as
    demais paginas (home inclusive) comecam abaixo dela, com o
    cartao do destaque respirando e as setas fora do conteudo. */
 #moov-tv-screen .tv-hero{margin-top:18px}
 #moov-tv-screen .tv-hero-body{padding-left:84px}
 #moov-tv-screen .tv-hero-prev{left:16px}
 #moov-tv-screen .tv-hero-next{right:16px}
}
#moov-tv-screen .tv-detail-page .tv-detail-meta{margin-top:22px;text-transform:none;letter-spacing:.01em;font-weight:600;font-size:13.5px;gap:6px 14px}
#moov-tv-screen .tv-detail-page .tv-detail-genres{display:inline-flex;flex-wrap:wrap;gap:4px 14px;margin:0}
#moov-tv-screen .tv-detail-page .tv-detail-genres button{font-size:13.5px;color:rgba(255,255,255,.88)}
#moov-tv-screen .tv-detail-page .tv-detail-info .tv-actions{margin-top:20px}
#moov-tv-screen .tv-detail-page .tv-detail-info .tv-actions .tv-btn-ghost{background:var(--moov-btn-on-media-bg);border:1px solid rgba(255,255,255,.55);color:#fff;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}
#moov-tv-screen .tv-detail-page .tv-detail-info .tv-actions .tv-btn-ghost:hover{background:var(--moov-btn-bg-hover);border-color:#fff}
#moov-tv-screen .tv-detail-page .tv-detail-head{position:relative}
#moov-tv-screen .tv-detail-page .tv-detail-credits{position:absolute;right:var(--g);bottom:22px;text-align:right;display:grid;gap:5px}
#moov-tv-screen .tv-detail-page .tv-detail-credits p{margin:0;display:flex;justify-content:flex-end;gap:12px;align-items:baseline}
#moov-tv-screen .tv-detail-page .tv-detail-credits span{font-size:10.5px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:rgba(255,255,255,.6)}
#moov-tv-screen .tv-detail-page .tv-detail-credits strong{font-size:12.5px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:rgba(255,255,255,.92)}
#moov-tv-screen .tv-detail-page #tv-detail-cast .tv-section-head{align-items:center}
#moov-tv-screen .tv-detail-page #tv-detail-cast .tv-section-head h2{font-size:17px;padding-bottom:6px;border-bottom:2px solid var(--red)}
#moov-tv-screen .tv-detail-page .tv-cast-all{margin-left:auto;display:inline-flex;align-items:center;gap:4px;min-height:44px;padding:8px 4px;border:0;background:none;color:rgba(255,255,255,.85);font:inherit;font-size:13.5px;font-weight:600;cursor:pointer}
#moov-tv-screen .tv-detail-page .tv-cast-all:hover{color:#fff;text-decoration:underline;text-underline-offset:3px}
#moov-tv-screen .tv-detail-page #tv-detail-cast .tv-person{flex:0 0 148px;text-align:center}
#moov-tv-screen .tv-detail-page #tv-detail-cast .tv-person img,#moov-tv-screen .tv-detail-page #tv-detail-cast .tv-person .tv-poster-fallback{width:112px;height:112px;border-radius:50%;margin:0 auto;object-fit:cover}
#moov-tv-screen .tv-detail-page #tv-detail-cast .tv-person strong,#moov-tv-screen .tv-detail-page #tv-detail-cast .tv-person small{text-align:center}
#moov-tv-screen .tv-detail-page #tv-detail-cast .tv-arrow{top:33px}
@media(max-width:820px){
 #moov-tv-screen .tv-detail-page .tv-detail-credits{position:static;margin-top:18px;text-align:left}
 #moov-tv-screen .tv-detail-page .tv-detail-credits p{justify-content:flex-start}
 #moov-tv-screen .tv-detail-page #tv-detail-cast .tv-person{flex-basis:112px}
 #moov-tv-screen .tv-detail-page #tv-detail-cast .tv-person img,#moov-tv-screen .tv-detail-page #tv-detail-cast .tv-person .tv-poster-fallback{width:84px;height:84px}
 #moov-tv-screen .tv-detail-page #tv-detail-cast .tv-arrow{top:19px}
}

`;
/* Teclado virtual: a altura útil real vira --kb-h para o compositor
   de Mensagens e modais não ficarem atrás do teclado em WebViews que
   não redimensionam o layout. */
if (window.visualViewport) {
  const syncKeyboard = () => {
    const kb = Math.max(0, window.innerHeight - window.visualViewport.height - window.visualViewport.offsetTop);
    screen.style.setProperty("--kb-h", Math.round(kb) + "px");
    msgPageEl()?.style.setProperty("--kb-h", Math.round(kb) + "px");
  };
  window.visualViewport.addEventListener("resize", syncKeyboard);
  window.visualViewport.addEventListener("scroll", syncKeyboard);
  syncKeyboard();
}
/* Um CSS so para TV, Mensagens e Perfil: as paginas globais vivem
   fora da tela do TV (raiz do Moov, igual nos dois apps), entao cada
   regra escopada na tela passa a valer tambem nelas, sem duplicar a
   folha nem deixar a pagina sem estilo como no modal antigo. */
const style = document.createElement("style");
style.textContent = css.replaceAll("#moov-tv-screen", ":is(#moov-tv-screen,#moov-messages-page,#moov-profile-page)");
document.head.appendChild(style);

/* ---------- componentes ---------- */
/* Icones: biblioteca unica (shared/icons.js, Lucide), a mesma do
   Music e da casca. Aqui so o tamanho e a classe do TV. */
const tvIcon = (name, size = 16) => { const requested = Number(size) || 16; const px = requested <= 17 ? 16 : requested <= 19 ? 18 : 20; return `<svg class="tv-icon" data-icon="${esc(name)}" width="${px}" height="${px}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${window.MoovIcons.paths[name] || ""}</svg>`; };
const ICON_SEARCH = tvIcon("search", 18);
function card(m, opts = {}) {
  const type = typeOf(m);
  if (!openKey(type, m?.id)) return "";
  m = { ...m, id: validTmdbId(m.id) };
  const state = opts.state || cardState();
  const key = type + ":" + m.id;
  const listed = state.list.has(key), seen = state.watched.has(key);
  if (!opts.showHidden && state.hidden.has(key)) return "";
  const poster = m.poster_path
    ? `<img referrerpolicy="no-referrer" loading="lazy" decoding="async" ${imgAttrs(m.poster_path, ["w185", "w342", "w500"], "(max-width:820px) 42vw, 262px")} alt="">`
    : `<div class="tv-poster-fallback">${esc(title(m))}</div>`;
  const dataAttrs = `data-title="${esc(title(m))}" data-poster="${esc(m.poster_path || "")}" data-year="${esc(year(m))}" data-rate="${m.vote_average || ""}"`;
  const cardLabel = [title(m), opts.sub || [type === "movie" ? "Filme" : "Série", year(m)].filter(Boolean).join(" de "),
    m.vote_average ? `nota ${Number(m.vote_average).toFixed(1).replace(".", ",")} de 10` : "",
    listed ? "na Minha lista" : "", seen ? "já visto" : ""].filter(Boolean).join(", ");
  return `<div class="tv-card" data-card="${openKey(type, m.id)}">
    <button type="button" class="tv-card-main" data-open="${openKey(type, m.id)}" aria-label="${esc(cardLabel)}" title="${esc(m.overview||title(m))}">
    <div class="tv-poster">${poster}
      ${m.vote_average ? `<span class="tv-badge" aria-hidden="true">${Number(m.vote_average).toFixed(1).replace(".", ",")}</span>` : ""}
      ${opts.typeBadge ? `<span class="tv-badge tv-badge-type" aria-hidden="true">${type === "movie" ? "Filme" : "Série"}</span>` : ""}
    </div>
    <span class="tv-card-title">${esc(title(m))}</span>
    <span class="tv-card-sub">${esc(opts.sub || year(m))}</span>
    </button>
    <div class="tv-quick">
      <button type="button" data-quick-list="${openKey(type, m.id)}" ${dataAttrs} aria-pressed="${listed}" title="${listed?"Na Minha lista":"Guardar na Minha lista"}" aria-label="${listed?"Tirar":"Guardar"} ${esc(title(m))} ${listed?"da":"na"} Minha lista" class="${listed?"is-on":""}">${tvIcon(listed?"check":"plus",18)}</button>
    </div>
  </div>`;
}
function rowSection(heading, sub, items, opts = {}) {
  const state = opts.state || cardState();
  const visible = (items || []).filter(m => opts.showHidden || !state.hidden.has(typeOf(m) + ":" + m.id));
  if (!visible.length) return "";
  const cards = opts.ranked
    ? visible.slice(0, 10).map((m, i) => `<div class="tv-rank"><span class="tv-rank-num" aria-hidden="true">${i + 1}</span>${card(m, { ...opts, state })}</div>`).join("")
    : visible.map(m => card(m, { ...opts, state })).join("");
  const seeAll = opts.seeAll ? `<button type="button" class="tv-see-all" data-see-all="${esc(opts.seeAll.nav)}" data-see-genre="${esc(opts.seeAll.genre || "")}" data-see-sort="${esc(opts.seeAll.sort || "")}" aria-label="Ver tudo em ${esc(heading)}">Ver tudo ${tvIcon("chevron-right",16)}</button>` : "";
  return `<section${opts.homeKey ? homeRowAttrs(opts.homeKey) : ' class="tv-section"'}${opts.noHead ? ` aria-label="${esc(heading)}"` : ""}>
    ${opts.noHead ? "" : `<div class="tv-section-head"><h2>${esc(heading)}</h2>${opts.keepSub && sub ? `<span data-keep>${esc(sub)}</span>` : ""}${opts.headExtra || ""}${seeAll}</div>`}
    <div class="tv-row-wrap">
      <button type="button" class="tv-arrow tv-arrow-prev" data-scroll="-1" aria-label="Voltar em ${esc(heading)}">${tvIcon("chevron-left",20)}</button>
      <div class="tv-row">${cards}</div>
      <button type="button" class="tv-arrow tv-arrow-next" data-scroll="1" aria-label="Avançar em ${esc(heading)}">${tvIcon("chevron-right",20)}</button>
    </div></section>`;
}
function personCard(p, sub) {
  if (!validTmdbId(p?.id)) return "";
  p = { ...p, id: validTmdbId(p.id) };
  const photo = p.profile_path
    ? `<img referrerpolicy="no-referrer" loading="lazy" decoding="async" ${imgAttrs(p.profile_path, ["w92", "w185", "w342"], "(max-width:820px) 34vw, 190px")} alt="">`
    : `<div class="tv-poster-fallback">${esc(p.name)}</div>`;
  return `<button type="button" class="tv-person" data-person="${p.id}">${photo}
    <strong>${esc(p.name)}</strong><small>${esc(sub || p.character || p.job || "")}</small></button>`;
}
const gridSkeleton = () => `<span class="tv-sr-only" role="status">Carregando…</span>` + Array.from({ length: 10 }, () => `<div class="tv-grid-skel" aria-hidden="true"></div>`).join("");
const detailSkeleton = () => `<div class="tv-skeleton tv-dskel" role="status" aria-label="Carregando"><span class="tv-sr-only">Carregando…</span><div aria-hidden="true">
  <div class="tv-dskel-hero"><div class="tv-dskel-info">
    <div class="tv-dskel-line tv-dskel-title"></div>
    <div class="tv-dskel-line tv-dskel-meta"></div>
    <div class="tv-dskel-line tv-dskel-text"></div>
    <div class="tv-dskel-line tv-dskel-text short"></div>
    <div class="tv-dskel-actions"><div class="tv-dskel-line tv-dskel-btn"></div><div class="tv-dskel-line tv-dskel-btn small"></div></div>
  </div></div>
  <div class="tv-dskel-section">
    <div class="tv-dskel-line tv-dskel-head"></div>
    ${Array.from({ length: 4 }, () => `<div class="tv-dskel-ep"><div class="tv-dskel-line tv-dskel-thumb"></div><div class="tv-dskel-ep-main"><div class="tv-dskel-line tv-dskel-ep-title"></div><div class="tv-dskel-line tv-dskel-text"></div><div class="tv-dskel-line tv-dskel-text short"></div></div><div class="tv-dskel-line tv-dskel-runtime"></div></div>`).join("")}
  </div></div></div>`;
const skeleton = () => `<div class="tv-skeleton" role="status" aria-label="Carregando"><span class="tv-sr-only">Carregando…</span><div aria-hidden="true"><div class="tv-skel" style="height:340px;margin-bottom:26px"></div>
  <div style="display:flex;gap:14px">${"<div class='tv-skel' style='flex:0 0 262px;height:393px'></div>".repeat(6)}</div></div></div>`;
const isOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;
const errorBox = msg => `<div class="tv-error" role="alert"><h2>${isOffline() ? "Você está sem internet" : "Não foi possível carregar"}</h2><p>${esc(msg || (isOffline() ? "O catálogo precisa de conexão. Sua lista e seus dados guardados continuam neste aparelho; quando a internet voltar, esta tela recarrega sozinha." : "Verifique sua conexão e tente novamente."))}</p>
  <button type="button" class="tv-btn tv-btn-primary" data-retry>Tentar novamente</button></div>`;

/* ---------- estado / navegação ---------- */
let body, heroTimer = null, currentRoute = { name: "home" };
const historyStack = [];
function setActiveTab(name) {
  window.dispatchEvent(new CustomEvent("moov-tv-route", { detail: { name, route: currentRoute?.name } }));
  let active = null;
  document.querySelectorAll("#bottom-nav .bottom-item").forEach(b => {
    const view = name === "home" ? "home" : name === "search" ? "search" : name === "list" ? "tv-list" : "";
    b.classList.toggle("is-active", b.dataset.view === view && view !== "");
  });
  screen.querySelectorAll("[data-nav]").forEach(b => {
    const on = b.dataset.nav === name;
    b.classList.toggle("is-active", on);
    if (on) { b.setAttribute("aria-current", "page"); active = b; } else b.removeAttribute("aria-current");
  });
  // Barra inferior fixa: os quatro itens ficam sempre visíveis.
  if (active && active.closest("nav")) {
    requestAnimationFrame(() => active.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "auto" }));
  }
}
const ROUTE_LABELS = { home: "Início", movies: "Filmes", series: "Séries", channels: "TV ao Vivo", events: "Esportes ao Vivo", channel: "Canal", event: "Evento", categories: "Categorias",
  search: "Pesquisar", list: "Minha lista", agenda: "Agenda", messages: "Social", profile: "Perfil", about: "Sobre o Moov", auth: "Entrar", detail: "Detalhes", person: "Pessoa" };
let lastTvTitle = "", lastAnnouncedTitle = "";
function syncPageTitle(route, html) {
  const loading = html.includes("tv-skeleton");
  let label = ROUTE_LABELS[route.name] || "Moov TV";
  if (!loading && ["detail", "person", "auth", "channel", "event"].includes(route.name)) {
    const heading = body.querySelector("h1")?.textContent?.trim();
    if (heading) label = heading;
  }
  if (route.name === "search" && route.query) label = "Pesquisar: " + route.query;
  lastTvTitle = label === "Moov TV" ? "Moov TV" : label + " - Moov TV";
  if (!screen.hidden) document.title = lastTvTitle;
  if (!loading && lastAnnouncedTitle !== lastTvTitle) {
    lastAnnouncedTitle = lastTvTitle;
    const live = screen.querySelector("#tv-page-live");
    if (live) { live.textContent = ""; requestAnimationFrame(() => { live.textContent = label; }); }
  }
}
let pendingScrollRestore = null;
const sameRoute = (a, b) => {
  const nav = window.MOOV_TV_NAV;
  if (nav?.routesEqual) { try { return nav.routesEqual(a, b); } catch {} }
  return a.name === b.name && String(a.id ?? "") === String(b.id ?? "") &&
    (a.type || "") === (b.type || "") && (a.query || "") === (b.query || "");
};
let activeGoRoute = null;
const navGate = (() => {
  try { return window.MOOV_TV_NAV?.createRequestGate?.() || null; } catch { return null; }
})();

/* Layout limpo: move o secundario para paineis sob demanda, sem
   remover recurso nenhum. Roda no render, antes dos bindings. */
function disclose(label, hint) {
  const d = document.createElement("details");
  d.className = "tv-disclose";
  d.innerHTML = `<summary>${esc(label)}</summary><div class="tv-disclose-body"></div>`;
  return d;
}
const screenTabState = { person: "participacoes", personKey: "", list: "titulos", about: "sobre", channel: "agora", channelKey: "", event: "geral", eventKey: "" };
function makeScreenTabs(parent, anchor, tabs, stateKey, label) {
  const usable = tabs.filter(tab => tab.nodes?.length);
  if (usable.length < 2) return;
  if (!usable.some(tab => tab.key === screenTabState[stateKey])) screenTabState[stateKey] = usable[0].key;
  const nav = document.createElement("nav");
  nav.className = "tv-screen-tabs";
  nav.setAttribute("role", "tablist");
  nav.setAttribute("aria-label", label);
  nav.innerHTML = usable.map(tab =>
    `<button type="button" role="tab" id="tv-${stateKey}-tab-${tab.key}" data-screen-tab="${tab.key}" aria-controls="tv-${stateKey}-panel-${tab.key}">${esc(tab.label)}</button>`).join("");
  const panels = usable.map(tab => {
    const panel = document.createElement("div");
    panel.className = "tv-tab-panel";
    panel.id = `tv-${stateKey}-panel-${tab.key}`;
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", `tv-${stateKey}-tab-${tab.key}`);
    tab.nodes.forEach(node => panel.appendChild(node));
    return panel;
  });
  const sync = () => {
    nav.querySelectorAll("[data-screen-tab]").forEach(btn => {
      const on = btn.dataset.screenTab === screenTabState[stateKey];
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-selected", String(on));
      btn.tabIndex = on ? 0 : -1;
      if (on) btn.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
    panels.forEach((panel, i) => { panel.hidden = usable[i].key !== screenTabState[stateKey]; });
  };
  nav.addEventListener("click", e => {
    const btn = e.target.closest("[data-screen-tab]"); if (!btn) return;
    screenTabState[stateKey] = btn.dataset.screenTab; sync();
  });
  nav.addEventListener("keydown", e => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    const buttons = [...nav.querySelectorAll("[data-screen-tab]")];
    const current = buttons.indexOf(document.activeElement); if (current < 0) return;
    e.preventDefault();
    const next = e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1
      : (current + (e.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length;
    screenTabState[stateKey] = buttons[next].dataset.screenTab; sync(); buttons[next].focus();
  });
  parent.insertBefore(nav, anchor || null);
  panels.forEach(panel => parent.insertBefore(panel, anchor || null));
  sync();
}
function cleanLayout(route) {
  const main = body.querySelector(".tv-main"); if (!main) return;
  const headingOf = sec => (sec.querySelector(":scope > .tv-section-head h2")?.textContent || "").trim();
  main.querySelectorAll(".tv-section-head > span:not(.tv-custom-actions):not(#tv-filmo-count):not([data-keep])").forEach(span => span.remove());
  [["[data-series-mark-template]", "[data-series-mark-slot]"],
   ["[data-list-tag-template]", "[data-list-tag-slot]"]].forEach(([tplSel, slotSel]) => {
    const tpl = main.querySelector(tplSel), slot = main.querySelector(slotSel);
    if (tpl && slot) { slot.replaceWith(tpl.content.cloneNode(true)); tpl.remove(); }
  });
  const groupSections = (labels, label, hint, beforeEl) => {
    const secs = [...main.querySelectorAll(":scope > section.tv-section, :scope > .tv-anchor > section.tv-section")]
      .filter(sec => labels.includes(headingOf(sec)));
    if (!secs.length) return;
    const panel = disclose(label, hint);
    const anchor = beforeEl && main.contains(beforeEl) ? beforeEl : secs[secs.length - 1].nextSibling;
    main.insertBefore(panel, anchor);
    const box = panel.querySelector(".tv-disclose-body");
    secs.forEach(sec => box.appendChild(sec.closest(".tv-anchor")?.parentElement === main ? sec.closest(".tv-anchor") : sec));
  };
  if (route.name === "detail") {
    main.classList.add("tv-detail-page");
  }
  if (route.name === "list") {
    const stats = main.querySelector(":scope > .tv-stats"); stats?.remove();
    const options = main.querySelector(":scope > #tv-list-options");
    const optionNodes = options ? [...options.querySelector(".tv-disclose-body").children] : [];
    const custom = main.querySelector("#tv-custom-lists");
    const session = main.querySelector("#tv-session");
    const titleNodes = [...main.children].filter(node =>
      !node.classList.contains("tv-page-head") && node !== options && node !== custom);
    makeScreenTabs(main, null, [
      { key: "titulos", label: "Títulos", nodes: titleNodes },
      { key: "colecoes", label: "Coleções", nodes: custom && customLists().length ? [custom] : [] },
      { key: "opcoes", label: "Opções", nodes: optionNodes }
    ], "list", "Minha lista");
    options?.remove();
    if (custom && !customLists().length) custom.remove();
  }
  if (route.name === "person") {
    const bio = main.querySelector(".tv-profile .tv-prose");
    if (bio && bio.textContent.length > 420) {
      const panel = disclose("Biografia", "");
      panel.style.margin = "12px 0 0";
      bio.replaceWith(panel);
      const box = panel.querySelector(".tv-disclose-body");
      box.style.padding = "14px 18px";
      box.appendChild(bio);
    }
    const stats = main.querySelector(".tv-profile .tv-stats");
    if (stats) stats.remove();
    const personKey = String(route.id || "");
    if (screenTabState.personKey !== personKey) { screenTabState.personKey = personKey; screenTabState.person = "participacoes"; }
    const buckets = { participacoes: [], fotos: [], sobre: [] };
    [...main.children].forEach(node => {
      if (node.classList.contains("tv-back") || node.classList.contains("tv-profile")) return;
      const heading = headingOf(node);
      if (node.id === "tv-person-about") buckets.sobre.push(node);
      else if (heading === "Fotos" || node.classList.contains("tv-person-gallery")) buckets.fotos.push(node);
      else buckets.participacoes.push(node);
    });
    makeScreenTabs(main, null, [
      { key: "participacoes", label: "Participações", nodes: buckets.participacoes },
      { key: "fotos", label: "Fotos", nodes: buckets.fotos },
      { key: "sobre", label: "Sobre", nodes: buckets.sobre }
    ], "person", "Pessoa");
  }
  if (route.name === "channel") {
    const wrap = main.querySelector(".tv-live-detail");
    if (wrap) {
      const channelKey = String(route.id || "");
      if (screenTabState.channelKey !== channelKey) { screenTabState.channelKey = channelKey; screenTabState.channel = "agora"; }
      const buckets = { agora: [], programacao: [], recomendados: [] };
      [...wrap.children].forEach(node => {
        if (node.classList.contains("tv-live-detail-top") || node.classList.contains("tv-live-hero")) return;
        if (node.classList.contains("tv-schedule-card")) buckets.programacao.push(node);
        else if (node.classList.contains("tv-recommended")) buckets.recomendados.push(node);
        else buckets.agora.push(node);
      });
      makeScreenTabs(wrap, null, [
        { key: "agora", label: "Agora", nodes: buckets.agora },
        { key: "programacao", label: "Programação", nodes: buckets.programacao },
        { key: "recomendados", label: "Recomendados", nodes: buckets.recomendados }
      ], "channel", "Canal");
    }
  }
  if (route.name === "event") {
    const wrap = main.querySelector(".tv-live-detail");
    const recommended = wrap?.querySelector(".tv-recommended");
    if (wrap && recommended) {
      const eventKey = String(route.id || "");
      if (screenTabState.eventKey !== eventKey) { screenTabState.eventKey = eventKey; screenTabState.event = "geral"; }
      const general = [...wrap.children].filter(node =>
        !node.classList.contains("tv-live-detail-top") && !node.classList.contains("tv-live-hero") && node !== recommended);
      makeScreenTabs(wrap, null, [
        { key: "geral", label: "Visão geral", nodes: general },
        { key: "recomendados", label: "Recomendados", nodes: [recommended] }
      ], "event", "Evento");
    }
  }
  if (route.name === "about") {
    const wrap = main.querySelector(".tv-about");
    if (wrap) {
      const links = wrap.querySelector(":scope > .tv-about-links");
      const buckets = { sobre: [], privacidade: [], termos: [] };
      let current = "sobre";
      [...wrap.children].forEach(node => {
        if (node === links) return;
        if (node.tagName === "H2") {
          const heading = node.textContent.trim();
          if (heading === "Política de privacidade") current = "privacidade";
          else if (heading === "Termos de uso") current = "termos";
          if (["O que é o Moov", "Política de privacidade", "Termos de uso"].includes(heading)) return;
        }
        buckets[current].push(node);
      });
      makeScreenTabs(wrap, links, [
        { key: "sobre", label: "Sobre", nodes: buckets.sobre },
        { key: "privacidade", label: "Privacidade", nodes: buckets.privacidade },
        { key: "termos", label: "Termos", nodes: buckets.termos }
      ], "about", "Sobre o Moov");
    }
  }
}

function render(html, route, push = true) {
  /* Resposta antiga de um carregamento já substituído não pinta por
     cima da tela atual: durante um go(), só pintam o esqueleto dele
     (route === activeGoRoute, que também marca a rota atual) e o
     conteúdo da mesma rota. Bloquear o esqueleto impedia
     currentRoute de virar a rota nova e páginas que conferem a rota
     ao voltar da rede (Canais/Eventos) desistiam em silêncio. */
  /* Pagina global aberta (Mensagens/Perfil, fora da tela do TV):
     ela sempre pinta, mesmo com um carregamento do TV em
     andamento, e nada do TV pinta dentro dela. Ao fechar, a tela
     atras recarrega se ficou no esqueleto. */
  const globalRoute = body?.id === "moov-messages-page" ? "messages"
    : body?.id === "moov-profile-page" ? "profile" : null;
  if (globalRoute && route.name !== globalRoute) return;
  if (route.name !== globalRoute &&
      activeGoRoute && route !== activeGoRoute && route.name !== activeGoRoute.name) return;
  const prevRoute = currentRoute;
  invalidateCardState();
  clearInterval(heroTimer); heroTimer = null;
  const scroller = screen.querySelector(".tv-scroll");
  const keepScroll = !push && pendingScrollRestore == null && sameRoute(currentRoute, route) ? scroller.scrollTop : null;
  if (push && !sameRoute(currentRoute, route)) {
    currentRoute._scroll = scroller.scrollTop;
    if (currentRoute.name !== "boot") historyStack.push(currentRoute);
    pendingScrollRestore = null;
  }
  currentRoute = route;
  setActiveTab(route.tab || route.name);
  body.innerHTML = `<div class="tv-main">${html}</div>`;
  cleanLayout(route);
  /* Pagina global (fora da tela do TV) nao mexe na rolagem
     da tela que ficou atras dela. */
  if (body.id === "moov-messages-page" || body.id === "moov-profile-page") {
    /* nada */
  } else if (!push && pendingScrollRestore != null && !html.includes("tv-skeleton")) {
    const target = pendingScrollRestore; pendingScrollRestore = null;
    scroller.scrollTop = target;
    requestAnimationFrame(() => { if (currentRoute === route) scroller.scrollTop = target; });
  } else scroller.scrollTop = keepScroll ?? 0;
  syncPageTitle(route, html);
  /* Foco pós-navegação: trocar de tela pelo conteúdo ou voltar não
     joga o foco no body; navegar pela barra inferior mantém o foco
     onde está. Abas internas (mesma rota) não roubam o foco. */
  const changedScreen = !prevRoute || prevRoute.name !== route.name || prevRoute.tab !== route.tab;
  if (changedScreen && !html.includes("tv-skeleton")) {
    const active = document.activeElement;
    const inTopBar = active && screen.querySelector(".tv-bottom-nav")?.contains(active);
    if (!inTopBar) {
      const target = body.querySelector("h1") || body.querySelector(".tv-main");
      if (target) {
        if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
        requestAnimationFrame(() => { if (currentRoute === route) target.focus({ preventScroll: true }); });
      }
    }
  }
}
async function go(route, push, loader) {
  const token = navGate ? navGate.begin(route.name) : null;
  activeGoRoute = route;
  render(route.name === "detail" ? detailSkeleton() : skeleton(), route, push);
  try { await loader(token); }
  catch (e) {
    // Resposta antiga não pode trocar a página que a pessoa já abriu.
    if (currentRoute !== route || (token && !navGate.isCurrent(token))) return;
    pendingScrollRestore = null; body.innerHTML = `<div class="tv-main">${errorBox()}</div>`;
  } finally {
    if (activeGoRoute === route) activeGoRoute = null;
  }
}
function back() {
  if (window.MoovRouter?.canBack()) { history.back(); return; }
  const prev = historyStack.pop();
  if (!prev) return navigate("home");
  pendingScrollRestore = typeof prev._scroll === "number" ? prev._scroll : null;
  routeTo(prev, false);
}
/* Paginas globais (Mensagens/Perfil): abrir registra a rota;
   fechar pelo voltar/Esc consome a entrada do historico. */
let applyingGlobalRoute = false;
function pushGlobalRoute(name) {
  if (!applyingGlobalRoute) window.MoovRouter?.push({ app: "tv", name });
}
function userCloseGlobal(name, close) {
  const route = window.MoovRouter?.parse(location.hash);
  if (route?.name === name && window.MoovRouter?.canBack()) history.back();
  else close();
}

/* ---------- acesso: público x conta ---------- */
const PRIVATE_ROUTES = new Set(["profile", "messages"]);
const backendConfigured = () => window.MOOV_BACKEND?.configured === true;
const devPreviewEnabled = () =>
  window.MOOV_BACKEND?.devPreview === true ||
  window.MOOV_BACKEND_CONFIG?.devPreview === true;
function authSession() {
  try {
    const session = window.MOOV_AUTH_BACKEND?.session?.();
    if (!session || typeof session !== "object") return null;
    const userId = session.userId || session.uid;
    const expiresAt = Number(session.expiresAt);
    // E-mail não é identidade e sessão sem expiração não vale:
    // só conta real, com id e validade, libera Perfil/Mensagens.
    if (!userId || !expiresAt || expiresAt <= Date.now()) return null;
    return { userId: String(userId), expiresAt, displayName: String(session.displayName || ""), avatarUrl: /^https:\/\//.test(String(session.avatarUrl || "")) ? String(session.avatarUrl) : "" };
  } catch { return null; }
}
/* Prévia local só em desenvolvimento, ligada explicitamente na
   configuração pública. Na versão pública a flag vem desligada e
   nenhum dado guardado no aparelho libera as áreas privadas. */
function localPreview() {
  if (!devPreviewEnabled()) return false;
  try { return sessionStorage.getItem("moov-local-preview") === "1"; } catch { return false; }
}
function canAccessPrivate() { return Boolean(authSession()) || localPreview(); }
window.addEventListener("moov-backend-ready", () => {
  updateAccountButtons();
  if (globalAuthTarget && canAccessPrivate()) finishGlobalAuth();
});
// Sessao salva restaurada depois da abertura: foto do usuario no
// topo sem esperar acao nenhuma (login/logout idem).
window.addEventListener("moov-session-changed", () => {
  updateAccountButtons();
  if (globalAuthTarget && canAccessPrivate()) finishGlobalAuth();
});
/* Ilustração da tela de acesso: sala com sofá e TV, desenhada em
   vetor no próprio app (sem imagem externa nem peso extra). */
const AUTH_ART = `<img src="auth-art.png" alt="Ilustração de pessoas no sofá assistindo à TV" width="680" height="485">`;
let globalAuthTarget = null;
let globalAuthReturnFocus = null;
function closeGlobalAuth() {
  document.getElementById("moov-auth-global")?.remove();
  globalAuthTarget = null;
  if (globalAuthReturnFocus && document.contains(globalAuthReturnFocus)) globalAuthReturnFocus.focus({ preventScroll: true });
  globalAuthReturnFocus = null;
}
function finishGlobalAuth() {
  const target = globalAuthTarget;
  closeGlobalAuth();
  updateAccountButtons();
  if (target === "messages") { openMessages(); return; }
  if (target === "profile") { openProfile(); return; }
  if (target && !screen.hidden && PRIVATE_ROUTES.has(target)) navigate(target);
}
function openGlobalAuth(target = "profile", mode = "login") {
  if (canAccessPrivate() && !localPreview()) { updateAccountButtons(); return; }
  globalAuthTarget = target;
  if (!document.getElementById("moov-auth-global")) globalAuthReturnFocus = document.activeElement;
  const configured = backendConfigured();
  const dis = configured ? "" : " disabled";
  const isSignup = mode === "signup";
  const isReset = mode === "reset";
  const heading = isSignup ? "Criar Conta" : isReset ? "Recuperar senha" : "Fazer login";
  const submitLabel = isSignup ? "Registrar" : isReset ? "Enviar instruções" : "Entrar";
  const field = (name, text, type, attrs, placeholder, eye = false) => `
      <label class="tv-field"><span>${text}</span>
        <input type="${type}" name="${name}" ${attrs} placeholder="${placeholder}"${dis}>
        ${eye ? `<button type="button" class="tv-field-eye" data-auth-eye aria-label="Mostrar senha" aria-pressed="false">${tvIcon("eye-off", 20)}</button>` : ""}
      </label>`;
  document.getElementById("moov-auth-global")?.remove();
  const overlay = document.createElement("div");
  overlay.id = "moov-auth-global";
  overlay.innerHTML = `<div class="moov-auth-backdrop" data-auth-close></div>
  <section class="moov-auth-modal" role="dialog" aria-modal="true" aria-label="${heading} no Moov">
    <button type="button" class="moov-auth-x" data-auth-close aria-label="Fechar">${tvIcon("x", 20)}</button>
    <div class="tv-auth-grid">
      <div class="tv-auth-art" aria-hidden="false">${AUTH_ART}</div>
      <div class="tv-auth-divider" aria-hidden="true"></div>
      <div class="tv-auth-panel">
        <h1>${heading}</h1>
        <form id="tv-auth-form" novalidate>
          ${isSignup ? field("name", "Nome Completo", "text", 'autocomplete="name" autocapitalize="words" enterkeyhint="next"', "Seu nome completo") : ""}
          ${field("email", "Email", "email", 'autocomplete="email" autocapitalize="none" spellcheck="false" enterkeyhint="next"', "seu@email.com")}
          ${isReset ? "" : field("password", "Senha", "password", `autocomplete="${isSignup ? "new-password" : "current-password"}" enterkeyhint="go"`, "••••••••••", true)}
          ${isSignup ? field("invite", "Código de Convite", "text", 'required inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" enterkeyhint="go"', "0000") : ""}
          <p class="tv-auth-error" id="tv-auth-error" role="alert" hidden></p>
          <button type="submit" class="tv-auth-submit"${dis}>${isReset ? "" : tvIcon(isSignup ? "user-plus" : "log-in", 18)}${submitLabel}</button>
          ${!isSignup && !isReset && configured ? `<button type="button" class="tv-auth-link tv-auth-forgot" data-auth-mode="reset">Esqueci minha senha</button>` : ""}
        </form>
        ${isSignup
          ? `<p class="tv-auth-switch">Já tem uma conta? <button type="button" class="tv-auth-link" data-auth-mode="login">Entrar</button></p>`
          : isReset
            ? `<p class="tv-auth-switch">Lembrou a senha? <button type="button" class="tv-auth-link" data-auth-mode="login">Entrar</button></p>`
            : `<p class="tv-auth-switch">Não tem uma conta? <button type="button" class="tv-auth-link" data-auth-mode="signup">Cadastrar-se</button></p>`}
        ${configured ? "" : `<p class="tv-auth-note">Login ainda não disponível nesta versão. O catálogo segue aberto sem conta.</p>`}
        ${devPreviewEnabled() ? `<div class="tv-auth-guest"><button type="button" class="tv-btn tv-btn-ghost" data-auth-preview>Prévia de desenvolvimento</button></div>` : ""}
      </div>
    </div>
  </section>`;
  document.body.appendChild(overlay);
  const form = overlay.querySelector("#tv-auth-form");
  const errorBoxEl = overlay.querySelector("#tv-auth-error");
  const showError = message => {
    if (!errorBoxEl) return;
    errorBoxEl.textContent = message;
    errorBoxEl.hidden = !message;
  };
  const value = name => form?.querySelector(`[name="${name}"]`)?.value || "";
  const credentials = () => ({
    email: value("email"),
    password: value("password"),
    displayName: value("name").trim(),
  });
  const inviteCode = () => value("invite").replace(/\D/g, "");
  const submitBtn = form?.querySelector(".tv-auth-submit");
  const finish = async action => {
    const auth = window.MOOV_BACKEND?.auth;
    if (!auth) { showError("Login ainda não disponível nesta versão."); return; }
    showError("");
    if (submitBtn) submitBtn.disabled = true;
    try {
      const result = await action(auth);
      if (result?.status === "needs_email_confirmation") {
        showError("Confirme seu e-mail pelo link enviado e tente entrar de novo.");
        return;
      }
      await window.MOOV_BACKEND.refreshSessionCache?.();
      finishGlobalAuth();
    } catch (error) {
      showError(error?.message || "Não foi possível concluir. Tente novamente.");
    } finally {
      if (submitBtn && configured) submitBtn.disabled = false;
    }
  };
  form?.addEventListener("submit", e => {
    e.preventDefault();
    if (isReset) {
      const auth = window.MOOV_BACKEND?.auth;
      if (!auth) { showError("Login ainda não disponível nesta versão."); return; }
      void auth.requestPasswordReset(value("email")).catch(() => {})
        .then(() => showError("Se houver conta com esse e-mail, enviamos as instruções de recuperação."));
      return;
    }
    if (isSignup) {
      const code = inviteCode();
      if (code.length !== 4) {
        showError("Informe o código de convite de 4 dígitos de quem te convidou.");
        form.querySelector('[name="invite"]')?.focus();
        return;
      }
      /* O código vai para validação no servidor; sem código válido a
         conta não é criada. Nada fica guardado neste aparelho. */
      void finish(auth => auth.signUp({ ...credentials(), inviteCode: code }));
      return;
    }
    void finish(auth => auth.signIn(credentials()));
  });
  overlay.querySelectorAll("[data-auth-mode]").forEach(btn =>
    btn.addEventListener("click", () => openGlobalAuth(target, btn.dataset.authMode)));
  overlay.querySelector("[data-auth-eye]")?.addEventListener("click", event => {
    const input = form?.querySelector('[name="password"]');
    if (!input) return;
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    event.currentTarget.setAttribute("aria-pressed", String(show));
    event.currentTarget.setAttribute("aria-label", show ? "Ocultar senha" : "Mostrar senha");
    event.currentTarget.innerHTML = tvIcon(show ? "eye" : "eye-off", 20);
    input.focus();
  });
  form?.querySelector('[name="invite"]')?.addEventListener("input", event => {
    event.currentTarget.value = event.currentTarget.value.replace(/\D/g, "").slice(0, 4);
  });
  overlay.querySelector("[data-auth-preview]")?.addEventListener("click", () => {
    if (!devPreviewEnabled()) return;
    try { sessionStorage.setItem("moov-local-preview", "1"); } catch {}
    finishGlobalAuth();
  });
  overlay.querySelectorAll("[data-auth-close]").forEach(el => el.addEventListener("click", closeGlobalAuth));
  overlay.addEventListener("keydown", e => { if (e.key === "Escape") { e.preventDefault(); closeGlobalAuth(); } });
  overlay.querySelector("input:not([disabled])")?.focus({ preventScroll: true });
}
const authGatePage = (target, push, mode) => openGlobalAuth(target, mode);
/* TV bloqueado temporariamente (chave na casca): o catalogo nao
   navega por nenhum caminho interno; so as paginas globais
   (Social, Perfil, login e Sobre/privacidade pelo Perfil). */
const tvCatalogEnabled = () => window.MoovTvEnabled !== false;
function routeTo(route, push = true) {
  if (!tvCatalogEnabled() &&
      !["messages", "profile", "about", "auth"].includes(route.name)) {
    window.MoovUI?.toast?.("Moov TV em breve");
    window.MoovShell?.show?.("music", { push: true, switch: true, notify: false });
    return;
  }
  /* Navegar pelo topo/menu com pagina global aberta (Mensagens,
     Perfil ou Painel do administrador) fecha a pagina e vai para
     o destino (a pagina e do Moov, nao prende a pessoa).
     Mensagens/Perfil tem entrada propria no historico: o destino
     substitui essa entrada, para o voltar nao reabrir a pagina. */
  const globalOpen = window.MoovGlobalPage?.current?.() || null;
  const replaceEntry = Boolean(globalOpen) && globalOpen !== route.name &&
    (globalOpen === "messages" || globalOpen === "profile");
  if (push && !(PRIVATE_ROUTES.has(route.name) && !canAccessPrivate())) {
    const scroller = screen.querySelector(".tv-scroll");
    if (scroller && history.state?.moov === 1)
      window.MoovRouter?.updateState({ scroll: scroller.scrollTop });
    if (replaceEntry) window.MoovRouter?.replace({ app: "tv", ...route });
    else window.MoovRouter?.push({ app: "tv", ...route });
  }
  if (globalOpen && globalOpen !== route.name) {
    if (globalOpen === "messages") closeMessages();
    else if (globalOpen === "profile") closeProfile();
    else window.MoovGlobalPage?.close();
  }
  const routes = {
    home: () => homePage(push), movies: () => browsePage("movie", route, push),
    series: () => browsePage("tv", route, push), channels: () => channelsPage(push), events: () => eventsPage(push),
    channel: () => channelDetailPage(route.id, push), event: () => eventDetailPage(route.id, push),
    categories: () => categoriesPage(push),
    search: () => searchPage(route.query || "", push), list: () => listPage(push), agenda: () => agendaPage(push),
    detail: () => detailPage(route.type, route.id, push), person: () => personPage(route.id, push), profile: () => openProfile(), messages: () => openMessages(), about: () => aboutPage(push, route.tab),
    auth: () => { if (tvCatalogEnabled()) homePage(push); openGlobalAuth(route.target || "profile"); }
  };
  if (PRIVATE_ROUTES.has(route.name) && !canAccessPrivate()) {
    const keep = currentRoute?.name && !PRIVATE_ROUTES.has(currentRoute.name) && currentRoute.name !== "auth";
    if (!keep && tvCatalogEnabled()) homePage(push);
    openGlobalAuth(route.name);
    return;
  }
  (routes[route.name] || routes.home)();
}
function navigate(name, extra = {}) { routeTo({ name, ...extra }); }

/* ---------- home ---------- */
async function homePage(push = true) {
  await go({ name: "home", tab: "home" }, push, async () => {
    const settled = await Promise.allSettled([
      tmdb("/trending/all/day"), tmdb("/trending/all/week"), tmdb("/movie/popular")
    ]);
    const value = i => settled[i].status === "fulfilled" ? settled[i].value : { results: [] };
    const trending = value(0), trendingWeek = value(1), popularMovies = value(2);
    if (!trending.results?.length && !popularMovies.results?.length) {
      throw settled.find(x => x.status === "rejected")?.reason || new Error("Catálogo indisponível");
    }
    const deferredRow = (key, label, load) => ({ key, label, load });
    const deferred = [
      deferredRow("because", "Porque você viu", async () => {
        const lastViewed = recentViewed()[0];
        if (!lastViewed) return "";
        const rec = await tmdb(`/${lastViewed.type}/${lastViewed.id}/recommendations`);
        return rowSection(`Porque você viu “${lastViewed.title}”`, "", rec.results, { typeBadge: true, homeKey: "because" });
      }),
      deferredRow("continue", "Continue sua série", async () => {
        const progressIds = Object.keys(episodeProgress()).map(Number).filter(Boolean);
        if (!progressIds.length) return "";
        const meta = seriesMeta();
        const ordered = progressIds.sort((a, b) => (meta[b]?.at || 0) - (meta[a]?.at || 0)).slice(0, 8);
        const details = (await Promise.allSettled(ordered.map(id => tmdb(`/tv/${id}`))))
          .map(x => x.status === "fulfilled" ? x.value : null).filter(Boolean);
        const cards = details.map(d => {
          rememberSeries(d);
          const regular = (d.seasons || []).filter(x => x.season_number > 0);
          const total = regular.reduce((a, x) => a + (x.episode_count || 0), 0);
          const seenSet = watchedEpisodes(d.id);
          const done = regular.reduce((a, x) => a + Math.min(
            [...seenSet].filter(k => Number(k.split(":")[0]) === x.season_number).length,
            x.episode_count || 0), 0);
          if (!total || !done || done >= total) return "";
          const pct = Math.round(done / total * 100);
          let nextLabel = "";
          outer: for (const season of regular) {
            for (let ep = 1; ep <= (season.episode_count || 0); ep++) {
              if (!seenSet.has(season.season_number + ":" + ep)) { nextLabel = `Próximo: T${season.season_number} E${ep}`; break outer; }
            }
          }
          return `<button type="button" class="tv-continue" data-open="${openKey("tv", d.id)}" aria-label="Continuar ${esc(title(d))}, ${done} de ${total} episódios vistos${nextLabel ? ", " + esc(nextLabel.toLowerCase()) : ""}">
            ${d.poster_path ? `<img referrerpolicy="no-referrer" loading="lazy" decoding="async" ${imgAttrs(d.poster_path, ["w92", "w185"], "96px")} alt="">` : ""}
            <div><strong>${esc(title(d))}</strong><small>${done} de ${total} episódios vistos · ${pct}%</small>
            ${nextLabel ? `<small>${nextLabel}</small>` : ""}
            <div class="tv-progress" role="progressbar" aria-label="Progresso de ${esc(title(d))}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-valuetext="${done} de ${total} episódios vistos"><div class="tv-progress-fill" style="width:${pct}%"></div></div>
            </div></button>`;
        }).join("");
        return cards ? `<section${homeRowAttrs("continue")}><div class="tv-section-head"><h2>Continue sua série</h2></div>
          <div class="tv-row-wrap"><button type="button" class="tv-arrow tv-arrow-prev" data-scroll="-1" aria-label="Voltar">${tvIcon("chevron-left",20)}</button>
          <div class="tv-row">${cards}</div>
          <button type="button" class="tv-arrow tv-arrow-next" data-scroll="1" aria-label="Avançar">${tvIcon("chevron-right",20)}</button></div></section>` : "";
      }),
      deferredRow("for-you", "Recomendado para você", async () => {
        const seeds = [...myList(), ...watched()].slice(0, 3);
        if (!seeds.length) return "";
        const recs = (await Promise.allSettled(seeds.map(x => tmdb(`/${x.type}/${x.id}/recommendations`))))
          .map(x => x.status === "fulfilled" ? x.value : { results: [] });
        const seen = new Set([...myList(), ...watched()].map(x => x.type + ":" + x.id));
        const merged = [];
        for (const r of recs) for (const m of r.results || []) {
          const k = typeOf(m) + ":" + m.id;
          if (!seen.has(k)) { seen.add(k); merged.push(m); }
        }
        return rowSection("Recomendado para você", "", merged.slice(0, 20), { typeBadge: true, homeKey: "for-you" });
      }),
      deferredRow("upcoming", "Estreias em breve", async () => rowSection("Estreias em breve", "", (await tmdb("/movie/upcoming?region=BR")).results, { homeKey: "upcoming" })),
      deferredRow("airing-today", "Episódios de hoje", async () => rowSection("Episódios de hoje", "", (await tmdb("/tv/airing_today")).results, { homeKey: "airing-today" })),
      deferredRow("popular-tv", "Séries populares", async () => rowSection("Séries populares", "", (await tmdb("/tv/popular")).results, { homeKey: "popular-tv", seeAll: { nav: "series", genre: "", sort: "popularity.desc" } })),
      deferredRow("now-playing", "Em cartaz", async () => rowSection("Em cartaz", "", (await tmdb("/movie/now_playing?region=BR")).results, { homeKey: "now-playing" })),
      deferredRow("on-air", "Séries no ar", async () => rowSection("Séries no ar", "", (await tmdb("/tv/on_the_air")).results, { homeKey: "on-air" })),
      deferredRow("top-movies", "Filmes mais bem avaliados", async () => rowSection("Filmes mais bem avaliados", "", (await tmdb("/movie/top_rated")).results, { homeKey: "top-movies", seeAll: { nav: "movies", genre: "", sort: "vote_average.desc" } })),
      deferredRow("top-tv", "Séries mais bem avaliadas", async () => rowSection("Séries mais bem avaliadas", "", (await tmdb("/tv/top_rated")).results, { homeKey: "top-tv", seeAll: { nav: "series", genre: "", sort: "vote_average.desc" } })),
      deferredRow("action", "Ação", async () => rowSection("Ação", "", (await tmdb("/discover/movie?with_genres=28&sort_by=popularity.desc")).results, { homeKey: "action", seeAll: { nav: "movies", genre: "28" } })),
      deferredRow("comedy", "Comédia", async () => rowSection("Comédia", "", (await tmdb("/discover/movie?with_genres=35&sort_by=popularity.desc")).results, { homeKey: "comedy", seeAll: { nav: "movies", genre: "35" } })),
      deferredRow("drama", "Drama", async () => rowSection("Drama", "", (await tmdb("/discover/movie?with_genres=18&sort_by=popularity.desc")).results, { homeKey: "drama", seeAll: { nav: "movies", genre: "18" } })),
      deferredRow("scifi", "Ficção científica", async () => rowSection("Ficção científica", "", (await tmdb("/discover/movie?with_genres=878&sort_by=popularity.desc")).results, { homeKey: "scifi", seeAll: { nav: "movies", genre: "878" } })),
      deferredRow("animation", "Animação", async () => rowSection("Animação", "", (await tmdb("/discover/movie?with_genres=16&sort_by=popularity.desc")).results, { homeKey: "animation", seeAll: { nav: "movies", genre: "16" } })),
      deferredRow("docs", "Documentários", async () => rowSection("Documentários", "", (await tmdb("/discover/movie?with_genres=99&sort_by=popularity.desc")).results, { homeKey: "docs", seeAll: { nav: "movies", genre: "99" } }))
    ];
    const deferredByKey = new Map(deferred.map(x => [x.key, x]));
    const deferredPlaceholder = key => {
      const item = deferredByKey.get(key);
      return `<section${homeRowAttrs(key)} class="tv-section tv-home-deferred" data-home-deferred="${key}" aria-busy="true"><div class="tv-section-head"><h2>${esc(item.label)}</h2></div><div class="tv-row" aria-hidden="true">${'<span class="tv-home-skel"></span>'.repeat(5)}</div></section>`;
    };
    const heroPool = [...(trending.results || []), ...(popularMovies.results || []), ...(trendingWeek.results || [])]
      .filter((m, i, all) => m && validTmdbId(m.id) && all.findIndex(x => typeOf(x) === typeOf(m) && x.id === m.id) === i);
    const heroes = [
      ...heroPool.filter(m => m.backdrop_path && m.overview),
      ...heroPool.filter(m => m.backdrop_path && !m.overview),
      ...heroPool.filter(m => !m.backdrop_path && m.poster_path)
    ].slice(0, 5);
    let heroPaused = store.get("moov-tv-hero-paused", false) === true;
    const heroHtml = m => `
      ${(m.backdrop_path || m.poster_path) ? `<img class="tv-hero-bg" data-hero-img fetchpriority="high" decoding="async" referrerpolicy="no-referrer" ${imgAttrs(m.backdrop_path || m.poster_path, ["w780", "w1280"], "100vw")} alt="">` : ""}
      <div class="tv-hero-body">
        <span class="tv-kicker tv-hero-meta">${typeOf(m)==="movie"?"FILME":"SÉRIE"}&nbsp;&nbsp;${esc(year(m))}${m.vote_average?`&nbsp;&nbsp;${tvIcon("star",16)} ${Number(m.vote_average).toFixed(1)}/10`:""}</span>
        <h1>${esc(title(m))}</h1>
                ${m.overview ? `<p class="tv-overview">${esc(m.overview)}</p>` : ""}
        <div class="tv-actions">
          <button type="button" class="tv-btn tv-btn-primary" data-open="${openKey(typeOf(m), m.id)}">Detalhes</button>
          <button type="button" class="tv-btn tv-btn-ghost" data-list="${typeOf(m)}:${m.id}" data-title="${esc(title(m))}" data-poster="${esc(m.poster_path || "")}" data-year="${esc(year(m))}" data-rate="${m.vote_average || ""}">
            ${inList(m.id, typeOf(m)) ? tvIcon("check")+" Na Minha lista" : tvIcon("plus")+" Minha lista"}</button>
        </div>
      </div>
      ${heroes.length > 1 ? `<button type="button" class="tv-hero-nav tv-hero-prev" data-hero-prev aria-label="Destaque anterior">${tvIcon("chevron-left",20)}</button>
      <button type="button" class="tv-hero-nav tv-hero-next" data-hero-next aria-label="Próximo destaque">${tvIcon("chevron-right",20)}</button>` : ""}
      <div class="tv-hero-controls">
        ${heroes.length > 1 ? `<button type="button" class="tv-hero-pause" data-hero-pause aria-pressed="${heroPaused}" aria-label="${heroPaused ? "Retomar rotação automática dos destaques" : "Pausar rotação automática dos destaques"}">${tvIcon(heroPaused ? "play" : "pause",18)}</button>` : ""}
        <div class="tv-dots">${heroes.map((h, i) => `<button type="button" class="tv-dot" data-hero="${i}" aria-label="Destaque ${i + 1} de ${heroes.length}: ${esc(title(h))}"></button>`).join("")}</div>
      </div>`;
    const top10Period = () => store.get("moov-tv-top10-period", "day") === "week" ? "week" : "day";
    const top10Html = period => {
      const week = period === "week" && (trendingWeek.results || []).length;
      const toggle = `<div class="tv-period-toggle" role="radiogroup" aria-label="Período do Top 10">
        <button type="button" role="radio" data-top10-period="day" aria-checked="${!week}" tabindex="${!week ? "0" : "-1"}" class="${!week ? "is-active" : ""}">Hoje</button>
        <button type="button" role="radio" data-top10-period="week" aria-checked="${!!week}" tabindex="${week ? "0" : "-1"}" class="${week ? "is-active" : ""}">Semana</button></div>`;
      return rowSection(week ? "Top 10 da semana" : "Top 10 de hoje",
        week ? "O que todo mundo viu nos últimos dias" : "O que todo mundo está vendo",
        week ? trendingWeek.results : (trending.results.length ? trending.results : popularMovies.results),
        { ranked: true, typeBadge: true, headExtra: toggle, homeKey: "top10" });
    };
    render(`
      <section class="tv-hero${heroes.length ? "" : " tv-hero-empty"}" id="tv-hero">${heroes.length ? heroHtml(heroes[0]) : `<div class="tv-error" role="alert"><h2>Não foi possível carregar os destaques</h2><p>Verifique sua conexão e tente novamente.</p><button type="button" class="tv-btn tv-btn-primary" data-retry>Tentar novamente</button></div>`}</section>
      <div class="tv-home-tools">
        <span class="tv-sr-only" id="tv-home-hidden-count" aria-live="polite">${hiddenHomeRows().length ? hiddenHomeRows().length + " fileira(s) oculta(s)" : ""}</span>
        <button type="button" class="tv-home-customize tv-icon-btn" data-surprise aria-label="Surpreenda-me com um título" title="Surpreenda-me">${tvIcon("shuffle",18)}</button>
        <button type="button" class="tv-home-customize tv-icon-btn" id="tv-home-customize" aria-expanded="false" aria-controls="tv-home-panel" aria-label="Personalizar a página inicial" title="Personalizar">${tvIcon("sliders",18)}</button>
      </div>
      <section class="tv-home-panel" id="tv-home-panel" hidden aria-label="Personalizar a página inicial">
        <div class="tv-home-panel-head">
          <h2>Fileiras</h2>
          
          <div class="tv-home-actions"><button type="button" class="tv-clear" id="tv-home-order-reset">Ordem padrão</button><button type="button" class="tv-clear" id="tv-home-show-all">Mostrar tudo</button></div>
        </div>
        <div class="tv-home-options">
          ${orderedHomeRows().map(([key, label], i, all) => `<div class="tv-home-option"><label class="tv-home-option-label"><input type="checkbox" data-home-toggle="${key}" ${isHomeRowHidden(key) ? "" : "checked"}><span>${esc(label)}</span></label><button type="button" class="tv-home-move" data-home-move="-1" data-home-key="${key}" aria-label="Subir ${esc(label)}" ${i === 0 ? "disabled" : ""}>${tvIcon("arrow-up",16)}</button><button type="button" class="tv-home-move" data-home-move="1" data-home-key="${key}" aria-label="Descer ${esc(label)}" ${i === all.length - 1 ? "disabled" : ""}>${tvIcon("arrow-down",16)}</button></div>`).join("")}
        </div>
      </section>
      ${recentViewed().length ? `<section${homeRowAttrs("recent")}><div class="tv-section-head"><h2>Vistos recentemente</h2><button type="button" class="tv-clear" data-clear-viewed>Limpar</button></div>
        <div class="tv-row-wrap"><button type="button" class="tv-arrow tv-arrow-prev" data-scroll="-1" aria-label="Voltar">${tvIcon("chevron-left",20)}</button>
        <div class="tv-row">${recentViewed().map(storedCard).join("")}</div>
        <button type="button" class="tv-arrow tv-arrow-next" data-scroll="1" aria-label="Avançar">${tvIcon("chevron-right",20)}</button></div></section>` : ""}
      ${myList().length ? `<section${homeRowAttrs("my-list")}><div class="tv-section-head"><h2>Minha lista</h2></div><div class="tv-row-wrap"><button type="button" class="tv-arrow tv-arrow-prev" data-scroll="-1" aria-label="Voltar">${tvIcon("chevron-left",20)}</button><div class="tv-row">${myList().slice(0,20).map(storedCard).join("")}</div><button type="button" class="tv-arrow tv-arrow-next" data-scroll="1" aria-label="Avançar">${tvIcon("chevron-right",20)}</button></div></section>` : ""}
      ${watched().length ? `<section${homeRowAttrs("watched")}><div class="tv-section-head"><h2>Já vistos</h2></div><div class="tv-row-wrap"><button type="button" class="tv-arrow tv-arrow-prev" data-scroll="-1" aria-label="Voltar">${tvIcon("chevron-left",20)}</button><div class="tv-row">${watched().slice(0,20).map(storedCard).join("")}</div><button type="button" class="tv-arrow tv-arrow-next" data-scroll="1" aria-label="Avançar">${tvIcon("chevron-right",20)}</button></div></section>` : ""}
      ${favPeople().length ? `<section${homeRowAttrs("fav-people")}><div class="tv-section-head"><h2>Pessoas favoritas</h2></div>
        <div class="tv-row-wrap"><button type="button" class="tv-arrow tv-arrow-prev" data-scroll="-1" aria-label="Voltar">${tvIcon("chevron-left",20)}</button>
        <div class="tv-row">${favPeople().map(person => personCard({ id: person.id, name: person.name, profile_path: person.profile }, person.dept || "")).join("")}</div>
        <button type="button" class="tv-arrow tv-arrow-next" data-scroll="1" aria-label="Avançar">${tvIcon("chevron-right",20)}</button></div></section>` : ""}
      ${reminders().length ? `<section${homeRowAttrs("reminders")}><div class="tv-section-head"><h2>Estreias que você acompanha</h2></div><div class="tv-row-wrap"><button type="button" class="tv-arrow tv-arrow-prev" data-scroll="-1" aria-label="Voltar">${tvIcon("chevron-left",20)}</button><div class="tv-row">${reminders().map(r=>`<button type="button" class="tv-reminder" data-open="${esc(openKey(r.type, r.id))}">${r.poster?`<img referrerpolicy="no-referrer" loading="lazy" src="${IMG(r.poster,"w185")}" alt="">`:""}<div><strong>${esc(r.title)}</strong><small>${tvIcon("bell",16)} ${esc(whenLabel(r.date))}${r.date?" · "+esc(fmtDate(r.date)):""}${r.label?" · "+esc(r.label):""}</small></div></button>`).join("")}</div><button type="button" class="tv-arrow tv-arrow-next" data-scroll="1" aria-label="Avançar">${tvIcon("chevron-right",20)}</button></div></section>` : ""}
      <div id="tv-top10-wrap">${top10Html(top10Period())}</div>
      ${rowSection("Filmes populares", "", popularMovies.results, { homeKey: "popular-movies", seeAll: { nav: "movies", genre: "", sort: "popularity.desc" } })}
      ${deferredPlaceholder("continue")}
      ${deferredPlaceholder("for-you")}
      ${deferredPlaceholder("because")}
      ${deferredPlaceholder("upcoming")}
      ${deferredPlaceholder("airing-today")}
      ${deferredPlaceholder("popular-tv")}
      ${deferredPlaceholder("now-playing")}
      ${deferredPlaceholder("on-air")}
      ${deferredPlaceholder("top-movies")}
      ${deferredPlaceholder("top-tv")}
      ${deferredPlaceholder("action")}
      ${deferredPlaceholder("comedy")}
      ${deferredPlaceholder("drama")}
      ${deferredPlaceholder("scifi")}
      ${deferredPlaceholder("animation")}
      ${deferredPlaceholder("docs")}
    `, { name: "home", tab: "home" }, push);
    const deferredQueue = [];
    let deferredActive = 0;
    const runDeferred = () => {
      while (deferredActive < 3 && deferredQueue.length) {
        const el = deferredQueue.shift();
        if (!el.isConnected || currentRoute.name !== "home") continue;
        const item = deferredByKey.get(el.dataset.homeDeferred);
        if (!item) continue;
        deferredActive++;
        item.load().then(html => {
          if (!el.isConnected || currentRoute.name !== "home") return;
          if (html) el.outerHTML = html; else el.remove();
        }).catch(() => { if (el.isConnected) el.remove(); })
          .finally(() => { deferredActive--; runDeferred(); });
      }
    };
    const queueDeferred = el => { if (!deferredQueue.includes(el)) { deferredQueue.push(el); runDeferred(); } };
    /* Fileiras carregam já na abertura (fila de 3 por vez), como no
       espaço aprovado: depender de rolagem/observer deixava a home
       só com o destaque e preto abaixo. */
    [...body.querySelectorAll("[data-home-deferred]")].forEach(queueDeferred);
    const customizeBtn = body.querySelector("#tv-home-customize");
    const homePanel = body.querySelector("#tv-home-panel");
    const syncHomeCount = () => {
      const n = hiddenHomeRows().length;
      const el = body.querySelector("#tv-home-hidden-count");
      if (el) el.textContent = n ? n + " fileira(s) oculta(s)" : "";
    };
    let syncHomeTabs = () => {};
    customizeBtn?.addEventListener("click", () => {
      const open = homePanel.hidden;
      homePanel.hidden = !open;
      customizeBtn.setAttribute("aria-expanded", String(open));
      if (open) homePanel.querySelector("[data-home-toggle]")?.focus({ preventScroll: true });
    });
    homePanel?.addEventListener("change", e => {
      const box = e.target.closest("[data-home-toggle]"); if (!box) return;
      const key = box.dataset.homeToggle;
      const hidden = new Set(hiddenHomeRows());
      if (box.checked) hidden.delete(key); else hidden.add(key);
      store.set("moov-tv-home-hidden", [...hidden]);
      body.querySelectorAll(`[data-home-row="${key}"]`).forEach(sec => sec.classList.toggle("is-home-hidden", !box.checked));
      syncHomeCount(); syncHomeTabs();
      toast(box.checked ? "Fileira exibida na página inicial" : "Fileira ocultada da página inicial");
    });
    body.querySelector("#tv-home-show-all")?.addEventListener("click", () => {
      store.set("moov-tv-home-hidden", []);
      homePanel.querySelectorAll("[data-home-toggle]").forEach(box => { box.checked = true; });
      body.querySelectorAll("[data-home-row]").forEach(sec => sec.classList.remove("is-home-hidden"));
      syncHomeCount(); syncHomeTabs();
      toast("Todas as fileiras exibidas");
    });
    const applyHomeOrder = () => {
      const main = body.querySelector(".tv-main"); if (!main) return;
      for (const key of homeRowOrder()) {
        const sec = body.querySelector(`[data-home-row="${key}"]`); if (!sec) continue;
        const node = key === "top10" ? (body.querySelector("#tv-top10-wrap") || sec) : sec;
        (node.parentElement?.classList.contains("tv-home-panel-wrap") ? node.parentElement : main).appendChild(node);
      }
    };
    applyHomeOrder();
    // Home igual ao espaço aprovado: fileiras em sequência abaixo do destaque, sem abas escondendo conteúdo.
    const refreshHomeOptions = focusKey => {
      const box = homePanel.querySelector(".tv-home-options"); if (!box) return;
      box.innerHTML = orderedHomeRows().map(([key, label], i, all) => `<div class="tv-home-option"><label class="tv-home-option-label"><input type="checkbox" data-home-toggle="${key}" ${isHomeRowHidden(key) ? "" : "checked"}><span>${esc(label)}</span></label><button type="button" class="tv-home-move" data-home-move="-1" data-home-key="${key}" aria-label="Subir ${esc(label)}" ${i === 0 ? "disabled" : ""}>${tvIcon("arrow-up",16)}</button><button type="button" class="tv-home-move" data-home-move="1" data-home-key="${key}" aria-label="Descer ${esc(label)}" ${i === all.length - 1 ? "disabled" : ""}>${tvIcon("arrow-down",16)}</button></div>`).join("");
      if (focusKey) box.querySelector(`[data-home-key="${focusKey}"]:not(:disabled)`)?.focus({ preventScroll: true });
    };
    homePanel?.addEventListener("click", e => {
      const btn = e.target.closest("[data-home-move]"); if (!btn || btn.disabled) return;
      const order = homeRowOrder(); const i = order.indexOf(btn.dataset.homeKey);
      const j = i + Number(btn.dataset.homeMove);
      if (i < 0 || j < 0 || j >= order.length) return;
      [order[i], order[j]] = [order[j], order[i]];
      store.set("moov-tv-home-order", order);
      applyHomeOrder(); refreshHomeOptions(btn.dataset.homeKey);
      const label = HOME_ROWS.find(r => r[0] === btn.dataset.homeKey)?.[1] || "Fileira";
      toast(label + (Number(btn.dataset.homeMove) < 0 ? " subiu na página inicial" : " desceu na página inicial"));
    });
    body.querySelector("#tv-home-order-reset")?.addEventListener("click", () => {
      store.set("moov-tv-home-order", []);
      applyHomeOrder(); refreshHomeOptions();
      toast("Ordem padrão das fileiras restaurada");
    });
    const top10Wrap = body.querySelector("#tv-top10-wrap");
    top10Wrap?.addEventListener("click", e => {
      const btn = e.target.closest("[data-top10-period]");
      if (!btn || btn.classList.contains("is-active")) return;
      const period = btn.dataset.top10Period === "week" ? "week" : "day";
      store.set("moov-tv-top10-period", period);
      top10Wrap.innerHTML = top10Html(period);
      top10Wrap.querySelector(`[data-top10-period="${period}"]`)?.focus({ preventScroll: true });
    });
    const heroEl = body.querySelector("#tv-hero");
    heroEl?.addEventListener("error", e => { if (e.target?.matches?.("[data-hero-img]")) e.target.remove(); }, true);
    let idx = 0;
    const showHero = i => {
      idx = (i + heroes.length) % heroes.length;
      heroEl.innerHTML = heroHtml(heroes[idx]);
      heroEl.querySelectorAll(".tv-dot").forEach((d, j) => { d.classList.toggle("is-active", j === idx); if (j === idx) d.setAttribute("aria-current", "true"); else d.removeAttribute("aria-current"); });
    };
    if (heroes.length) {
      heroEl.setAttribute("role", "region");
      heroEl.setAttribute("aria-roledescription", "carrossel");
      heroEl.setAttribute("aria-label", "Destaques");
      showHero(0);
      const tick = () => { if (!heroPaused && !dataSaver() && !prefersReducedMotion() && !screen.hidden && !document.hidden && !heroEl.matches(":hover") && !heroEl.contains(document.activeElement)) showHero(idx + 1); };
      const restartHeroTimer = () => { clearInterval(heroTimer); heroTimer = setInterval(tick, 7000); };
      restartHeroTimer();
      heroEl.addEventListener("click", e => {
        const dot = e.target.closest("[data-hero]");
        if (dot) { showHero(Number(dot.dataset.hero)); restartHeroTimer(); return; }
        if (e.target.closest("[data-hero-prev]")) { showHero(idx - 1); restartHeroTimer(); heroEl.querySelector("[data-hero-prev]")?.focus({ preventScroll: true }); return; }
        if (e.target.closest("[data-hero-next]")) { showHero(idx + 1); restartHeroTimer(); heroEl.querySelector("[data-hero-next]")?.focus({ preventScroll: true }); return; }
        if (e.target.closest("[data-hero-pause]")) {
          heroPaused = !heroPaused;
          store.set("moov-tv-hero-paused", heroPaused);
          showHero(idx);
          restartHeroTimer();
          heroEl.querySelector("[data-hero-pause]")?.focus({ preventScroll: true });
          toast(heroPaused ? "Rotação dos destaques pausada" : "Rotação dos destaques retomada");
        }
      });
      heroEl.addEventListener("keydown", e => {
        if (heroes.length < 2 || e.ctrlKey || e.metaKey || e.altKey || !e.target.closest("[data-hero],[data-hero-prev],[data-hero-next],[data-hero-pause]")) return;
        const target = { ArrowLeft: idx - 1, ArrowRight: idx + 1, Home: 0, End: heroes.length - 1 }[e.key];
        if (target === undefined) return;
        e.preventDefault();
        showHero(target); restartHeroTimer();
        heroEl.querySelector(`[data-hero="${idx}"]`)?.focus({ preventScroll: true });
      });
      let heroTouchX = null, heroTouchY = null;
      heroEl.addEventListener("touchstart", e => { heroTouchX = e.changedTouches[0]?.clientX ?? null; heroTouchY = e.changedTouches[0]?.clientY ?? null; }, { passive: true });
      heroEl.addEventListener("touchend", e => {
        if (heroTouchX === null) return;
        const dx = (e.changedTouches[0]?.clientX ?? heroTouchX) - heroTouchX;
        const dy = (e.changedTouches[0]?.clientY ?? heroTouchY) - heroTouchY;
        heroTouchX = null; heroTouchY = null;
        if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.5) { showHero(idx + (dx < 0 ? 1 : -1)); restartHeroTimer(); }
      }, { passive: true });
    }
  });
}

/* ---------- explorar (filmes/séries com filtros) ---------- */
async function browsePage(type, route = {}, push = true) {
  const isMovie = type === "movie";
  const savedFilters = store.get("moov-tv-filters-" + type, {});
  const state = { genre: route.genre !== undefined ? route.genre : (route.keywordId || route.companyId || route.networkId || route.providerId ? "" : savedFilters.genre || ""), year: savedFilters.year || "", sort: route.sort || savedFilters.sort || "popularity.desc", minRate: savedFilters.minRate || "", provider: route.providerId || savedFilters.provider || "", lang: savedFilters.lang || "", decade: savedFilters.decade || "", runtime: savedFilters.runtime || "", country: savedFilters.country || "", cert: savedFilters.cert || "", hideWatched: !!savedFilters.hideWatched, hideListed: !!savedFilters.hideListed, keyword: route.keywordId || "", keywordName: route.keywordName || "", company: route.companyId || "", companyName: route.companyName || "", network: route.networkId || "", networkName: route.networkName || "", page: 1, items: [] };
  const allowedSorts = ["popularity.desc", "vote_average.desc", "vote_count.desc", (isMovie ? "primary_release_date" : "first_air_date") + ".desc", (isMovie ? "primary_release_date" : "first_air_date") + ".asc", (isMovie ? "original_title" : "original_name") + ".asc", ...(isMovie ? ["revenue.desc"] : [])];
  if (!allowedSorts.includes(state.sort)) state.sort = "popularity.desc";
  let refreshPresets = () => {};
  const saveFilters = () => { store.set("moov-tv-filters-" + type, { genre: state.genre, year: state.year, sort: state.sort, minRate: state.minRate, provider: state.provider, lang: state.lang, decade: state.decade, runtime: state.runtime, country: state.country, cert: state.cert, hideWatched: state.hideWatched, hideListed: state.hideListed }); refreshPresets(); };
  await go({ ...route, name: isMovie ? "movies" : "series", tab: isMovie ? "movies" : "series" }, push, async () => {
    const genres = (await tmdb(`/genre/${type}/list`)).genres;
    let providers = [];
    try { providers = (await tmdb(`/watch/providers/${type}?watch_region=BR`)).results
      .sort((a, b) => (a.display_priorities?.BR ?? 999) - (b.display_priorities?.BR ?? 999)).slice(0, 24); } catch {}
    const years = Array.from({ length: 30 }, (_, i) => new Date().getFullYear() - i);
    render(`
      <div class="tv-page-head"><h1>${isMovie ? "Filmes" : "Séries"}</h1>
        </div>
      <div class="tv-browse-tools">
      <div class="tv-filters">
        <select id="f-genre" aria-label="Categoria"><option value="">Todas as categorias</option>
          ${genres.map(g => `<option value="${g.id}" ${String(g.id) === String(state.genre) ? "selected" : ""}>${esc(g.name)}</option>`).join("")}</select>
      </div>
      <details class="tv-disclose" id="tv-browse-filters"><summary>Filtros <span class="tv-filter-count" id="tv-filter-count" hidden></span></summary><div class="tv-disclose-body">
      <div class="tv-filters">
        <select id="f-sort" aria-label="Ordenar">
          <option value="popularity.desc" ${state.sort === "popularity.desc" ? "selected" : ""}>Mais populares</option>
          <option value="vote_average.desc" ${state.sort === "vote_average.desc" ? "selected" : ""}>Melhor avaliados</option>
          <option value="${isMovie ? "primary_release_date" : "first_air_date"}.desc">Mais recentes</option>
          <option value="${isMovie ? "primary_release_date" : "first_air_date"}.asc">Mais antigos</option>
          <option value="vote_count.desc">Mais votados</option>
          <option value="${isMovie ? "original_title" : "original_name"}.asc">Título original (A–Z)</option>
          <option value="revenue.desc" ${isMovie ? "" : "disabled"}>Maior bilheteria</option>
        </select>
        <select id="f-year" aria-label="Ano"><option value="">Qualquer ano</option>
          ${years.map(y => `<option ${String(y) === String(state.year) ? "selected" : ""}>${y}</option>`).join("")}</select>
        <select id="f-provider" aria-label="Streaming"><option value="">Qualquer streaming</option>
          ${state.provider && !providers.some(pr => String(pr.provider_id) === String(state.provider)) ? `<option value="${esc(state.provider)}">${esc(route.providerName || "Serviço escolhido")}</option>` : ""}
          ${providers.map(pr => `<option value="${pr.provider_id}">${esc(pr.provider_name)}</option>`).join("")}</select>
        <select id="f-lang" aria-label="Idioma original"><option value="">Qualquer idioma</option>
          <option value="pt">Português</option><option value="en">Inglês</option><option value="es">Espanhol</option>
          <option value="fr">Francês</option><option value="ja">Japonês</option><option value="ko">Coreano</option></select>
        <select id="f-decade" aria-label="Década"><option value="">Qualquer década</option>
          ${[2020, 2010, 2000, 1990, 1980, 1970, 1960].map(d => `<option value="${d}">Anos ${String(d).slice(2)}</option>`).join("")}</select>
        <select id="f-runtime" aria-label="Duração"><option value="">Qualquer duração</option>
          <option value="short">${isMovie ? "Até 1h30" : "Episódios até 30min"}</option>
          <option value="medium">${isMovie ? "1h30 a 2h" : "Episódios de 30 a 60min"}</option>
          <option value="long">${isMovie ? "Mais de 2h" : "Episódios com mais de 1h"}</option></select>
        <select id="f-country" aria-label="País de origem"><option value="">Qualquer país</option>
          <option value="BR">Brasil</option><option value="US">Estados Unidos</option><option value="GB">Reino Unido</option>
          <option value="JP">Japão</option><option value="KR">Coreia do Sul</option><option value="FR">França</option>
          <option value="ES">Espanha</option><option value="IN">Índia</option></select>
        <select id="f-cert" aria-label="Classificação indicativa"><option value="">Qualquer classificação</option>
          <option value="L">Livre (L)</option><option value="10">Até 10 anos</option><option value="12">Até 12 anos</option>
          <option value="14">Até 14 anos</option><option value="16">Até 16 anos</option></select>
        <select id="f-rate" aria-label="Nota mínima"><option value="">Qualquer nota</option>
          <option value="9">★ 9+</option><option value="8">★ 8+</option><option value="7">★ 7+</option><option value="6">★ 6+</option></select>
      </div>
      <div class="tv-presets" id="tv-presets" aria-label="Combinações de filtros salvas"></div>
      <div class="tv-list-tools">
        <span class="tv-active-filter" id="tv-keyword-filter" ${state.keyword ? "" : "hidden"}>Tema: ${esc(state.keywordName)}<button type="button" id="tv-clear-keyword" aria-label="Remover filtro de tema">${tvIcon("x",16)}</button></span>
        <span class="tv-active-filter" id="tv-studio-filter" ${state.company || state.network ? "" : "hidden"}>${state.network ? "Emissora" : "Produtora"}: ${esc(state.networkName || state.companyName)}<button type="button" id="tv-clear-studio" aria-label="Remover filtro de produtora ou emissora">${tvIcon("x",16)}</button></span>
        <label class="tv-toggle"><input type="checkbox" id="f-hide-watched" ${state.hideWatched ? "checked" : ""}> Ocultar já vistos</label>
        <label class="tv-toggle"><input type="checkbox" id="f-hide-listed" ${state.hideListed ? "checked" : ""}> Ocultar da minha lista</label>
        <button type="button" class="tv-clear" id="tv-clear-filters">Limpar filtros</button>
        <button type="button" class="tv-random-pick" id="tv-random-pick" disabled title="Abre um título sorteado entre os que combinam com os filtros atuais">${tvIcon("shuffle",16)} Sortear</button></div>
      </div></details>
      </div>
      <span class="tv-sr-only" id="tv-count" aria-live="polite"></span>
      <div class="tv-grid" id="tv-results"></div>
      <button type="button" class="tv-btn tv-btn-ghost tv-loadmore" id="tv-more">Mostrar mais</button>
    `, { name: isMovie ? "movies" : "series", tab: isMovie ? "movies" : "series" }, push);
    const grid = body.querySelector("#tv-results");
    const more = body.querySelector("#tv-more");
    async function load(reset) {
      if (more.disabled) return;
      more.disabled = true; const moreLabel = more.textContent; more.textContent = "Carregando…"; grid.setAttribute("aria-busy", "true");
      try {
      if (reset) { state.page = 1; state.items = []; grid.innerHTML = gridSkeleton(); }
      const params = new URLSearchParams({ sort_by: state.sort, page: state.page, "vote_count.gte": state.sort === "vote_average.desc" ? 300 : 0 });
      if (state.genre) params.set("with_genres", state.genre);
      if (state.year) params.set(isMovie ? "primary_release_year" : "first_air_date_year", state.year);
      if (state.minRate) params.set("vote_average.gte", state.minRate);
      if (state.provider) { params.set("with_watch_providers", state.provider); params.set("watch_region", "BR"); }
      if (state.lang) params.set("with_original_language", state.lang);
      if (state.decade && !state.year) {
        const field = isMovie ? "primary_release_date" : "first_air_date";
        params.set(field + ".gte", state.decade + "-01-01");
        params.set(field + ".lte", (Number(state.decade) + 9) + "-12-31");
      }
      if (state.country) params.set("with_origin_country", state.country);
      if (state.cert) { params.set("certification_country", "BR"); params.set("certification.lte", state.cert); }
      if (state.runtime) {
        const ranges = isMovie ? { short: [0, 90], medium: [90, 120], long: [120, 999] }
                               : { short: [0, 30], medium: [30, 60], long: [60, 999] };
        const [lo, hi] = ranges[state.runtime] || [];
        if (lo) params.set("with_runtime.gte", lo);
        if (hi && hi < 999) params.set("with_runtime.lte", hi);
      }
      if (state.keyword) params.set("with_keywords", state.keyword);
      if (state.company) params.set("with_companies", state.company);
      if (state.network) params.set("with_networks", state.network);
      const data = await tmdb(`/discover/${type}?${params}`);
      state.items = state.items.concat(data.results);
      const visible = state.items.filter(m => !isHiddenTitle(m.id, type) && (!state.hideWatched || !isWatched(m.id, type)) && (!state.hideListed || !inList(m.id, type)));
      state.visible = visible;
      const pickBtn = body.querySelector("#tv-random-pick"); if (pickBtn) pickBtn.disabled = !visible.length;
      const hiddenCount = state.items.length - visible.length;
      grid.innerHTML = visible.length ? visible.map(m => card(m)).join("")
        : `<div class="tv-empty" style="grid-column:1/-1"><h2>Nada por aqui</h2><p>${hiddenCount ? "Tudo oculto pelos filtros. Mostre mais ou limpe os filtros." : "Tente afrouxar os filtros."}</p></div>`;
      more.hidden = state.page >= data.total_pages;
      body.querySelector("#tv-count").textContent = data.total_results ? `${Number(data.total_results).toLocaleString("pt-BR")} títulos${hiddenCount ? ` · ${hiddenCount} ocultos` : ""}` : "";
      } catch {
        if (reset) grid.innerHTML = errorBox();
        else toast("Não foi possível carregar mais títulos");
        if (!reset) state.page = Math.max(1, state.page - 1);
      } finally { more.disabled = false; more.textContent = moreLabel; grid.removeAttribute("aria-busy"); }
    }
    const presetsEl = body.querySelector("#tv-presets");
    const currentPresetFilters = () => ({ genre: String(state.genre || ""), year: String(state.year || ""), sort: state.sort, minRate: String(state.minRate || ""), provider: String(state.provider || ""), providerName: body.querySelector("#f-provider")?.selectedOptions?.[0]?.textContent?.trim() || "", lang: state.lang || "", decade: String(state.decade || ""), runtime: state.runtime || "", country: state.country || "", cert: state.cert || "", hideWatched: !!state.hideWatched, hideListed: !!state.hideListed });
    const isDefaultFilters = f => !f.genre && !f.year && f.sort === "popularity.desc" && !f.minRate && !f.provider && !f.lang && !f.decade && !f.runtime && !f.country && !f.cert && !f.hideWatched && !f.hideListed;
    const sameFilters = (a, b) => FILTER_PRESET_FIELDS.every(k => k === "providerName" ? true : String(a[k] ?? "") === String(b[k] ?? ""));
    refreshPresets = () => {
      const badge = body.querySelector("#tv-filter-count");
      if (badge) {
        const activeFilters = [state.year, state.provider, state.lang, state.decade, state.runtime,
          state.country, state.cert, state.minRate, state.keyword, state.company, state.network]
          .filter(Boolean).length + (state.hideWatched ? 1 : 0) + (state.hideListed ? 1 : 0);
        badge.textContent = activeFilters;
        badge.hidden = !activeFilters;
        badge.setAttribute("aria-label", activeFilters + " filtros ativos");
      }
      if (!presetsEl || !presetsEl.isConnected) return;
      const list = filterPresets(type), current = currentPresetFilters();
      presetsEl.innerHTML = `<span class="tv-presets-label">Combinações salvas</span>` +
        (list.length ? list.map((preset, i) => `<span class="tv-preset${sameFilters(preset.filters, current) ? " is-active" : ""}"><button type="button" data-preset-apply="${i}" aria-pressed="${sameFilters(preset.filters, current)}" title="Aplicar esta combinação de filtros">${esc(preset.name)}</button><button type="button" class="tv-preset-remove" data-preset-remove="${i}" aria-label="Remover combinação ${esc(preset.name)}" title="Remover combinação">${tvIcon("x",16)}</button></span>`).join("")
                     : ``) +
        `<button type="button" class="tv-preset-save" id="tv-preset-save">${tvIcon("plus",16)} Salvar combinação atual</button>`;
    };
    const syncFilterUI = () => {
      const providerEl = body.querySelector("#f-provider");
      if (state.provider && providerEl && ![...providerEl.options].some(o => o.value === String(state.provider))) {
        const opt = document.createElement("option"); opt.value = String(state.provider);
        opt.textContent = state.providerName || "Serviço escolhido"; providerEl.appendChild(opt);
      }
      [["#f-genre", "genre"], ["#f-year", "year"], ["#f-sort", "sort"], ["#f-rate", "minRate"], ["#f-provider", "provider"], ["#f-lang", "lang"], ["#f-decade", "decade"], ["#f-runtime", "runtime"], ["#f-country", "country"], ["#f-cert", "cert"]]
        .forEach(([sel, key]) => { const el = body.querySelector(sel); if (!el) return;
          if ([...el.options].some(o => o.value === String(state[key]))) el.value = state[key];
          else { state[key] = key === "sort" ? "popularity.desc" : ""; el.value = state[key]; } });
      body.querySelector("#f-hide-watched").checked = !!state.hideWatched;
      body.querySelector("#f-hide-listed").checked = !!state.hideListed;
    };
    presetsEl.addEventListener("click", e => {
      const applyBtn = e.target.closest("[data-preset-apply]");
      const removeBtn = e.target.closest("[data-preset-remove]");
      if (removeBtn) {
        const list = filterPresets(type); const [removed] = list.splice(Number(removeBtn.dataset.presetRemove), 1);
        saveFilterPresets(type, list); refreshPresets();
        if (removed) toast(`Combinação “${removed.name}” removida`);
        return;
      }
      if (applyBtn) {
        const preset = filterPresets(type)[Number(applyBtn.dataset.presetApply)];
        if (!preset) return;
        Object.assign(state, { ...preset.filters, keyword: "", keywordName: "", company: "", companyName: "", network: "", networkName: "" });
        if (!allowedSorts.includes(state.sort)) state.sort = "popularity.desc";
        body.querySelector("#tv-keyword-filter").hidden = true; body.querySelector("#tv-studio-filter").hidden = true;
        syncFilterUI(); saveFilters(); toast(`Combinação “${preset.name}” aplicada`); load(true);
        return;
      }
      if (e.target.closest("#tv-preset-save")) {
        const filters = currentPresetFilters();
        if (isDefaultFilters(filters)) { toast("Escolha algum filtro antes de salvar a combinação"); return; }
        const list = filterPresets(type);
        const name = prompt("Nome da combinação de filtros", "")?.trim().replace(/\s+/g, " ").slice(0, 40);
        if (!name) return;
        const existing = list.findIndex(x => x.name.toLowerCase() === name.toLowerCase());
        if (existing >= 0) list[existing] = { name, filters };
        else if (list.length >= 8) { toast("Você já tem 8 combinações salvas aqui; remova uma para guardar outra"); return; }
        else list.push({ name, filters });
        saveFilterPresets(type, list); refreshPresets();
        toast(existing >= 0 ? `Combinação “${name}” atualizada` : `Combinação “${name}” salva`);
      }
    });
    refreshPresets();
    [["#f-genre",state.genre],["#f-year",state.year],["#f-sort",state.sort],["#f-rate",state.minRate],["#f-provider",state.provider],["#f-lang",state.lang],["#f-decade",state.decade],["#f-runtime",state.runtime],["#f-country",state.country],["#f-cert",state.cert]]
      .forEach(([s,v]) => { const el = body.querySelector(s); if (el && [...el.options].some(o => o.value === String(v))) el.value = v; });
    const bind = (id, key) => body.querySelector(id).addEventListener("change", e => { state[key] = e.target.value; saveFilters(); load(true); });
    body.querySelector("#f-hide-watched").addEventListener("change", e => { state.hideWatched = e.target.checked; saveFilters(); load(true); });
    body.querySelector("#f-hide-listed").addEventListener("change", e => { state.hideListed = e.target.checked; saveFilters(); load(true); });
    bind("#f-genre", "genre"); bind("#f-year", "year"); bind("#f-sort", "sort"); bind("#f-rate", "minRate"); bind("#f-provider", "provider"); bind("#f-lang", "lang"); bind("#f-decade", "decade"); bind("#f-runtime", "runtime"); bind("#f-country", "country"); bind("#f-cert", "cert");
    more.addEventListener("click", () => { state.page++; load(false); });
    body.querySelector("#tv-clear-filters").addEventListener("click", () => {
      Object.assign(state, { genre: "", year: "", sort: "popularity.desc", minRate: "", provider: "", lang: "", decade: "", runtime: "", country: "", cert: "", hideWatched: false, hideListed: false, keyword: "", keywordName: "", company: "", companyName: "", network: "", networkName: "" });
      body.querySelector("#tv-keyword-filter").hidden = true; body.querySelector("#tv-studio-filter").hidden = true;
      ["#f-genre","#f-year","#f-rate","#f-provider","#f-lang","#f-decade","#f-runtime","#f-country","#f-cert"].forEach(s => body.querySelector(s).value = "");
      body.querySelector("#f-sort").value = "popularity.desc"; body.querySelector("#f-hide-watched").checked = false; body.querySelector("#f-hide-listed").checked = false; saveFilters(); toast("Filtros limpos"); load(true);
    });
    body.querySelector("#tv-clear-keyword")?.addEventListener("click", () => {
      state.keyword = ""; state.keywordName = "";
      body.querySelector("#tv-keyword-filter").hidden = true; load(true);
    });
    body.querySelector("#tv-clear-studio")?.addEventListener("click", () => {
      state.company = ""; state.companyName = ""; state.network = ""; state.networkName = "";
      body.querySelector("#tv-studio-filter").hidden = true; load(true);
    });
    body.querySelector("#tv-random-pick").addEventListener("click", () => {
      const pool = (state.visible || []).filter(m => !isWatched(m.id, type));
      const from = pool.length ? pool : (state.visible || []);
      if (!from.length) { toast("Nenhum título para sortear com estes filtros"); return; }
      const chosen = from[Math.floor(Math.random() * from.length)];
      toast("Sorteado: " + title(chosen));
      navigate("detail", { type, id: chosen.id });
    });
    await load(true);
  });
}

/* ---------- categorias ---------- */
async function categoriesPage(push = true) {
  await go({ name: "categories", tab: "categories" }, push, async () => {
    let genreTab = store.get("moov-tv-genre-tab", "movie") === "tv" ? "tv" : "movie";
    const [movieGenres, tvGenres] = await Promise.all([tmdb("/genre/movie/list"), tmdb("/genre/tv/list")]);
    render(`<div class="tv-page-head"><h1>Categorias</h1></div>
      <div class="tv-screen-tabs" role="tablist" aria-label="Categorias de filmes ou séries">
        <button type="button" role="tab" id="tv-genre-tab-movie" data-genre-tab="movie" aria-controls="tv-genre-panel-movie" aria-selected="${genreTab === "movie"}" tabindex="${genreTab === "movie" ? "0" : "-1"}" class="${genreTab === "movie" ? "is-active" : ""}">Filmes</button>
        <button type="button" role="tab" id="tv-genre-tab-tv" data-genre-tab="tv" aria-controls="tv-genre-panel-tv" aria-selected="${genreTab === "tv"}" tabindex="${genreTab === "tv" ? "0" : "-1"}" class="${genreTab === "tv" ? "is-active" : ""}">Séries</button>
      </div>
      <div class="tv-genre-filter"><label class="tv-searchbox">${ICON_SEARCH}
        <input id="tv-genre-q" type="search" maxlength="120" placeholder="Filtrar categorias…" autocomplete="off" aria-label="Filtrar categorias" enterkeyhint="search"></label>
        <small class="tv-sr-only" id="tv-genre-count" aria-live="polite"></small></div>
      <div class="tv-empty tv-genre-empty" id="tv-genre-empty" hidden><h2 id="tv-genre-empty-title">Nenhuma categoria encontrada</h2><p id="tv-genre-empty-text">Tente outro nome.</p><button type="button" class="tv-chip" id="tv-genre-empty-clear">Limpar busca</button></div>
      <div class="tv-genre-section" data-genre-section="movie" id="tv-genre-panel-movie" role="tabpanel" aria-labelledby="tv-genre-tab-movie">
      <div class="tv-genres" id="g-movies"></div></div>
      <div class="tv-genre-section" data-genre-section="tv" id="tv-genre-panel-tv" role="tabpanel" aria-labelledby="tv-genre-tab-tv">
      <div class="tv-genres" id="g-tv"></div></div>`, { name: "categories", tab: "categories" }, push);
    function fill(el, genres, type) {
      // Cartao nasce no gradiente; o backdrop do genero entra
      // depois (loadGenreArt), sem travar a pagina.
      el.innerHTML = genres.map(g => { const key = type + ":" + g.id, fav = isFavGenre(key); return `
        <div class="tv-genre-wrap" data-genre-name="${esc(g.name)}" data-genre-key="${key}">
        <button type="button" class="tv-genre" data-genre="${key}" style="--genre-hue:${(Number(g.id) * 47) % 360}">
          <img class="tv-genre-art" alt="" loading="lazy" decoding="async" hidden>
          <span>${esc(g.name)}</span>
        </button>
        <button type="button" class="tv-genre-fav" data-fav-genre="${key}" data-genre-label="${esc(g.name)}" aria-pressed="${fav}" aria-label="${fav ? "Desfavoritar" : "Favoritar"} categoria ${esc(g.name)} (${type === "movie" ? "Filmes" : "Séries"})" title="${fav ? "Desfavoritar categoria" : "Favoritar categoria"}">${tvIcon("star",18)}</button>
        </div>`; }).join("");
    }
    /* Backdrop de titulo popular de cada genero: primeiro as
       paginas de populares cobrem quase todos os generos de uma
       vez; o que faltar busca o proprio genero. Falha/sem imagem
       mantem o gradiente do cartao. */
    const loadGenreArt = async (el, genres, type) => {
      const art = new Map();
      const pages = await Promise.allSettled([1, 2, 3].map(page =>
        tmdb(`/discover/${type}?sort_by=popularity.desc&vote_count.gte=100&page=${page}`)));
      for (const page of pages) {
        if (page.status !== "fulfilled") continue;
        for (const item of page.value.results || []) {
          if (!item.backdrop_path) continue;
          for (const id of item.genre_ids || []) if (!art.has(id)) art.set(id, item.backdrop_path);
        }
      }
      const missing = genres.filter(g => !art.has(g.id));
      await Promise.allSettled(missing.map(async g => {
        const data = await tmdb(`/discover/${type}?with_genres=${g.id}&sort_by=popularity.desc`);
        const hit = (data.results || []).find(item => item.backdrop_path);
        if (hit) art.set(g.id, hit.backdrop_path);
      }));
      el.querySelectorAll("[data-genre-key]").forEach(tile => {
        const path = art.get(Number(tile.dataset.genreKey.split(":")[1]));
        const img = tile.querySelector(".tv-genre-art");
        if (!path || !img) return;
        img.addEventListener("error", () => { img.hidden = true; img.removeAttribute("src"); }, { once: true });
        img.src = IMG(path, "w780");
        img.hidden = false;
      });
    };
    const loadedGenreTabs = new Set();
    const loadGenreTab = async type => {
      if (loadedGenreTabs.has(type)) return;
      loadedGenreTabs.add(type);
      const grid = body.querySelector(type === "tv" ? "#g-tv" : "#g-movies");
      const genres = type === "tv" ? tvGenres.genres : movieGenres.genres;
      fill(grid, genres, type);
      loadGenreArt(grid, genres, type).catch(() => {});
      bindGenreFavs();
      applyGenreOrder();
      applyGenreFilter();
    };
    const genreInput = body.querySelector("#tv-genre-q");
    const genreCount = body.querySelector("#tv-genre-count");
    const genreEmpty = body.querySelector("#tv-genre-empty");
    const applyGenreOrder = () => {
      body.querySelectorAll(".tv-genres").forEach(grid => {
        [...grid.querySelectorAll("[data-genre-key]")].sort((a, b) => {
          const d = Number(isFavGenre(b.dataset.genreKey)) - Number(isFavGenre(a.dataset.genreKey));
          if (d) return d;
          return a.dataset.genreName.localeCompare(b.dataset.genreName, "pt-BR");
        }).forEach(tile => grid.appendChild(tile));
      });
    };
    const bindGenreFavs = () => body.querySelectorAll("[data-fav-genre]:not([data-bound])").forEach(btn => { btn.dataset.bound = "1"; btn.addEventListener("click", () => {
      const added = toggleFavGenre(btn.dataset.favGenre);
      btn.setAttribute("aria-pressed", String(added)); btn.innerHTML = tvIcon("star",18);
      btn.title = added ? "Desfavoritar categoria" : "Favoritar categoria";
      toast(added ? `“${btn.dataset.genreLabel}” entrou nas categorias favoritas` : `“${btn.dataset.genreLabel}” saiu das categorias favoritas`);
      applyGenreOrder();
      applyGenreFilter();
    }); });
    const norm = v => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
    const applyGenreFilter = () => {
      const q = norm(genreInput.value);
      let visible = 0, total = 0;
      body.querySelectorAll("[data-genre-tab]").forEach(b => {
        const on = b.dataset.genreTab === genreTab;
        b.classList.toggle("is-active", on); b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1;
      });
      body.querySelectorAll("[data-genre-section]").forEach(section => {
        const inTab = section.dataset.genreSection === genreTab;
        let sectionVisible = 0;
        section.querySelectorAll("[data-genre-name]").forEach(tile => {
          if (inTab) total++;
          const show = inTab && (!q || norm(tile.dataset.genreName).includes(q));
          tile.hidden = !show;
          if (show) { visible++; sectionVisible++; }
        });
        section.hidden = !inTab || sectionVisible === 0;
      });
      genreEmpty.hidden = visible !== 0;
      genreCount.innerHTML = "<b>" + visible + "</b> de " + total + (total === 1 ? " categoria" : " categorias");
    };
    const clearGenreFilters = () => { genreInput.value = ""; applyGenreFilter(); };
    body.querySelector("#tv-genre-empty-clear").addEventListener("click", clearGenreFilters);
    genreInput.addEventListener("input", applyGenreFilter);
    body.querySelectorAll("[data-genre-tab]").forEach(b => b.addEventListener("click", async () => {
      genreTab = b.dataset.genreTab; store.set("moov-tv-genre-tab", genreTab);
      applyGenreFilter();
      if (!loadedGenreTabs.has(genreTab)) genreEmpty.hidden = true;
      await loadGenreTab(genreTab);
    }));
    body.querySelector(".tv-screen-tabs")?.addEventListener("keydown", e => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
      const tabs = [...body.querySelectorAll("[data-genre-tab]")];
      const i = tabs.indexOf(document.activeElement); if (i < 0) return;
      e.preventDefault();
      const next = e.key === "Home" ? tabs[0] : e.key === "End" ? tabs[tabs.length - 1]
        : tabs[(i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length];
      next.focus(); next.click();
    });
    await loadGenreTab(genreTab);
  });
}

/* ---------- pesquisa ---------- */
async function searchPage(initialQuery = "", push = true) {
  render(`
    <h1 class="tv-sr-only">Pesquisar</h1>
    <div class="tv-filters tv-search-field-wrap"><div class="tv-searchbox tv-search-page-box">${ICON_SEARCH}
      <input id="tv-q" type="search" maxlength="120" placeholder="O que você procura?" value="${esc(initialQuery)}" autocomplete="off" enterkeyhint="search" aria-label="Pesquisar filmes, séries e pessoas"><button type="button" class="tv-search-clear" id="tv-q-clear" aria-label="Limpar pesquisa" ${initialQuery ? "" : "hidden"}>${tvIcon("x",16)}</button></div></div>
    <div class="tv-search-toolbar" id="tv-search-tabs" ${initialQuery.trim().length >= 2 ? "" : "hidden"}>
      <div class="tv-chips" role="tablist" aria-label="Tipo de resultado">${[["all", "Tudo"], ["movie", "Filmes"], ["tv", "Séries"], ["person", "Pessoas"]]
        .map(([v, l], i) => `<button type="button" role="tab" id="tv-stab-${v}" aria-controls="tv-search-body" aria-selected="${i === 0}" tabindex="${i === 0 ? "0" : "-1"}" class="tv-chip ${i === 0 ? "is-active" : ""}" data-stab="${v}">${l}<span class="tv-tab-count" data-stab-count="${v}" hidden></span></button>`).join("")}</div>
      <details class="tv-disclose" style="margin:0"><summary style="min-height:44px;font-size:13.5px">Filtros</summary><div class="tv-disclose-body" style="padding:12px 14px">
      <div class="tv-search-personal" role="group" aria-label="Filtros pessoais da pesquisa">
        <button type="button" class="tv-chip" data-search-pref="hideWatched" aria-pressed="false">Ocultar já vistos</button>
        <button type="button" class="tv-chip" data-search-pref="onlyListed" aria-pressed="false">Só da minha lista</button>
        <label class="tv-search-sort">Ordenar
        <select id="tv-search-sort" aria-label="Ordenar resultados da pesquisa">
          <option value="relevance">Mais relevantes</option>
          <option value="rating">Melhor nota</option>
          <option value="newest">Mais recentes</option>
          <option value="az">Nome (A–Z)</option>
        </select></label>
      </div></div></details>
    </div>
    <span class="tv-sr-only" id="tv-search-live" aria-live="polite"></span><div id="tv-search-body" role="tabpanel" aria-labelledby="tv-stab-all"></div>`, { name: "search", tab: "search", query: initialQuery }, push);
  const input = body.querySelector("#tv-q");
  const out = body.querySelector("#tv-search-body");
  const searchLive = body.querySelector("#tv-search-live");
  let tab = "all", timer = null, lastResults = [], searchPageNum = 1, searchTotalPages = 1, searchQuery = "", searchSeq = 0;
  const sortSelect = body.querySelector("#tv-search-sort");
  const savedSort = store.get("moov-tv-search-sort", "relevance");
  sortSelect.value = ["relevance", "rating", "newest", "az"].includes(savedSort) ? savedSort : "relevance";
  sortSelect.addEventListener("change", () => { store.set("moov-tv-search-sort", sortSelect.value); if (lastResults.length) paint(); });
  const searchPrefs = () => { const p = store.get("moov-tv-search-prefs", {}); return { hideWatched: p && p.hideWatched === true, onlyListed: p && p.onlyListed === true }; };
  const syncSearchPrefs = () => { const p = searchPrefs(); body.querySelectorAll("[data-search-pref]").forEach(b => { const on = p[b.dataset.searchPref] === true; b.classList.toggle("is-on", on); b.setAttribute("aria-pressed", String(on)); }); };
  syncSearchPrefs();
  body.querySelectorAll("[data-search-pref]").forEach(b => b.addEventListener("click", () => {
    const p = searchPrefs(); p[b.dataset.searchPref] = !p[b.dataset.searchPref];
    store.set("moov-tv-search-prefs", p); syncSearchPrefs();
    if (lastResults.length) paint();
  }));
  const recent = () => store.get("moov-tv-recent", []);
  const searchToolbar = body.querySelector("#tv-search-tabs");
  function showIdle() {
    if (searchToolbar) searchToolbar.hidden = true;
    const seq = ++searchSeq;
    out.removeAttribute("aria-busy");
    const r = recent();
    out.innerHTML = r.length ? `<section class="tv-section"><div class="tv-section-head"><h2>Pesquisas recentes</h2><button type="button" class="tv-clear" data-clear-recent>Limpar</button></div>
      <div class="tv-chips">${r.map(q => `<span class="tv-recent-wrap"><button type="button" class="tv-chip" data-recent="${esc(q)}">${esc(q)}</button><button type="button" class="tv-recent-x" data-remove-recent="${esc(q)}" aria-label="Remover pesquisa recente ${esc(q)}" title="Remover">${tvIcon("x",16)}</button></span>`).join("")}</div></section>` : "";
    tmdb("/trending/all/week").then(d => {
      if (seq !== searchSeq || input.value.trim().length >= 2) return;
      out.insertAdjacentHTML("beforeend", rowSection("Em alta esta semana", "", d.results, { typeBadge: true }));
    }).catch(() => {});
  }
  function paint() {
    const prefs = searchPrefs();
    const visibleResults = lastResults.filter(m => {
      if (m.media_type === "person") return !prefs.onlyListed;
      if (isHiddenTitle(m.id, m.media_type)) return false;
      if (prefs.hideWatched && isWatched(m.id, m.media_type)) return false;
      if (prefs.onlyListed && !inList(m.id, m.media_type)) return false;
      return true;
    });
    body.querySelectorAll("[data-stab-count]").forEach(el => {
      const n = el.dataset.stabCount === "all" ? visibleResults.length : visibleResults.filter(m => m.media_type === el.dataset.stabCount).length;
      el.textContent = n; el.hidden = !lastResults.length;
    });
    const items = visibleResults.filter(m => tab === "all" || m.media_type === tab);
    if (!items.length) {
      if (searchLive) searchLive.textContent = "Nenhum resultado para esta pesquisa.";
      const filtered = prefs.hideWatched || prefs.onlyListed;
      out.innerHTML = `<div class="tv-empty"><h2>Nenhum resultado</h2><p>${filtered ? "Nada com os filtros ativos." : "Confira a grafia ou tente outro termo."}</p>${filtered ? `<button type="button" class="tv-btn tv-btn-ghost tv-search-empty-filters" data-search-clear-prefs>Limpar filtros</button>` : ""}</div>`;
      return;
    }
    const sortMode = sortSelect.value;
    const sorted = [...items].sort((a, b) => {
      if (sortMode === "rating") return (b.vote_average || 0) - (a.vote_average || 0) || (b.vote_count || 0) - (a.vote_count || 0);
      if (sortMode === "newest") return String(b.release_date || b.first_air_date || "").localeCompare(String(a.release_date || a.first_air_date || ""));
      if (sortMode === "az") return title(a).localeCompare(title(b), "pt-BR");
      return 0;
    });
    const people = sorted.filter(m => m.media_type === "person");
    const titles = sorted.filter(m => m.media_type !== "person");
    const peopleFirst = tab === "all" && sortMode === "relevance" && visibleResults[0]?.media_type === "person";
    const hiddenCount = lastResults.length - visibleResults.length;
    if (searchLive) searchLive.textContent = `${items.length} resultado(s) nesta pesquisa.`;
    const titlesHtml = titles.length ? `<div class="tv-grid">${titles.map(m => card(m, { typeBadge: true })).join("")}</div>` : "";
    const peopleHtml = people.length ? `<section class="tv-section"><div class="tv-section-head"><h2>Pessoas</h2></div>
        <div class="tv-row">${people.map(p => personCard(p, p.known_for_department)).join("")}</div></section>` : "";
    out.innerHTML =
      (hiddenCount || prefs.hideWatched || prefs.onlyListed ? `<p class="tv-search-count">${hiddenCount ? hiddenCount + " título(s) fora desta visão" : "Filtros pessoais ativos"}</p>` : "") +
      (peopleFirst ? peopleHtml + titlesHtml : titlesHtml + peopleHtml) +
      (searchPageNum < searchTotalPages ? `<button type="button" class="tv-btn tv-btn-ghost tv-loadmore" data-search-more>Mostrar mais</button>` : "");
  }
  async function search(q) {
    q = q.trim();
    if (q.length < 2) { showIdle(); return; }
    const seq = ++searchSeq;
    if (searchToolbar) searchToolbar.hidden = false;
    out.innerHTML = `<div class="tv-grid">${gridSkeleton()}</div>`; out.setAttribute("aria-busy", "true");
    if (searchLive) searchLive.textContent = "Pesquisando…";
    try {
      searchQuery = q; searchPageNum = 1;
      const data = await tmdb(`/search/multi?query=${encodeURIComponent(q)}&include_adult=false&page=1`);
      if (seq !== searchSeq) return;
      searchTotalPages = data.total_pages || 1;
      lastResults = data.results;
      const r = [q, ...recent().filter(x => x.toLowerCase() !== q.toLowerCase())].slice(0, 8);
      store.set("moov-tv-recent", r);
      paint();
    } catch { if (seq === searchSeq) { out.innerHTML = errorBox(); if (searchLive) searchLive.textContent = "Não foi possível pesquisar."; } }
    finally { if (seq === searchSeq) out.removeAttribute("aria-busy"); }
  }
  const clearBtn = body.querySelector("#tv-q-clear");
  const syncClear = () => { if (clearBtn) clearBtn.hidden = !input.value; };
  clearBtn?.addEventListener("click", () => { input.value = ""; syncClear(); lastResults = []; searchQuery = ""; body.querySelectorAll("[data-stab-count]").forEach(el => { el.hidden = true; }); showIdle(); input.focus(); });
  input.addEventListener("input", () => { syncClear(); clearTimeout(timer); timer = setTimeout(() => search(input.value), 350); });
  /* PC: o campo do topo e a pesquisa; editar la atualiza aqui. */
  const topSearch = document.getElementById("top-search-input");
  if (topSearch) {
    if (initialQuery) topSearch.value = initialQuery;
    topSearch.oninput = () => {
      if (document.body.dataset.moovApp !== "tv" || !body.contains(input)) return;
      input.value = topSearch.value; input.dispatchEvent(new Event("input", { bubbles: true }));
    };
  }
  input.addEventListener("keydown", e => { if (e.key === "Escape" && input.value) { e.preventDefault(); clearTimeout(timer); clearBtn?.click(); } });
  body.querySelector("#tv-search-tabs").addEventListener("click", e => {
    const b = e.target.closest("[data-stab]"); if (!b) return;
    tab = b.dataset.stab;
    body.querySelectorAll("[data-stab]").forEach(x => { const on = x === b; x.classList.toggle("is-active", on); x.setAttribute("aria-selected", String(on)); x.tabIndex = on ? 0 : -1; });
    out.setAttribute("aria-labelledby", b.id);
    b.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (lastResults.length) paint();
  });
  body.querySelector("#tv-search-tabs").addEventListener("keydown", e => {
    const b = e.target.closest?.("[data-stab]");
    if (!b || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    const tabs = [...body.querySelectorAll("[data-stab]")];
    e.preventDefault();
    const i = tabs.indexOf(b);
    const next = e.key === "Home" ? tabs[0] : e.key === "End" ? tabs[tabs.length - 1]
      : tabs[(i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length];
    next.focus(); next.click();
  });
  out.addEventListener("click", e => {
    const moreBtn = e.target.closest("[data-search-more]");
    if (moreBtn) { moreBtn.disabled = true; moreBtn.textContent = "Carregando…";
      const seq = searchSeq, query = searchQuery, nextPage = searchPageNum + 1;
      tmdb(`/search/multi?query=${encodeURIComponent(query)}&include_adult=false&page=${nextPage}`)
        .then(data => { if (seq !== searchSeq || query !== searchQuery) return; searchPageNum = nextPage; searchTotalPages = data.total_pages || searchPageNum;
          const seen = new Set(lastResults.map(m=>m.media_type+":"+m.id));
          lastResults = lastResults.concat(data.results.filter(m=>!seen.has(m.media_type+":"+m.id))); paint(); })
        .catch(() => { if (seq !== searchSeq || query !== searchQuery) return; moreBtn.disabled = false; moreBtn.textContent = "Mostrar mais"; toast("Não foi possível mostrar mais"); });
      return; }
    if (e.target.closest("[data-search-clear-prefs]")) { store.set("moov-tv-search-prefs", { hideWatched: false, onlyListed: false }); syncSearchPrefs(); paint(); return; }
    const rm = e.target.closest("[data-remove-recent]");
    if (rm) { store.set("moov-tv-recent", recent().filter(x => x !== rm.dataset.removeRecent)); toast("Pesquisa recente removida"); showIdle(); return; }
    const r = e.target.closest("[data-recent]");
    if (r) { input.value = r.dataset.recent; syncClear(); search(input.value); }
  });
  if (matchMedia("(pointer:fine)").matches) input.focus();
  if (initialQuery) search(initialQuery); else showIdle();
}

/* ---------- Minha lista ---------- */

function bindBackup(items){
  const exp=body.querySelector("#tv-export-list");
  if(exp)exp.addEventListener("click",()=>{
    const backup={app:"Moov TV",version:1,exportedAt:new Date().toISOString(),
      list:myList(),watched:watched(),ratings:store.get("moov-tv-ratings",{}),
      episodeProgress:episodeProgress(),reminders:reminders(),favPeople:favPeople(),viewed:recentViewed(),notes:personalNotes(),tags:personalTags(),priorities:priorities(),spoilerFree:spoilerFree(),hidden:hiddenTitles(),searchSort:store.get("moov-tv-search-sort","relevance"),top10Period:store.get("moov-tv-top10-period","day"),customLists:customLists(),customUnwatched:store.get("moov-tv-custom-unwatched",[]),customSort:store.get("moov-tv-custom-sort","created"),favGenres:favGenres(),genreSort:store.get("moov-tv-genre-sort","fav"),genreFavOnly:store.get("moov-tv-genre-fav-only",false)===true,homeHidden:hiddenHomeRows(),homeOrder:homeRowOrder(),filmoPrefs:store.get("moov-tv-filmo-prefs",{}),filterPresets:{movie:filterPresets("movie"),tv:filterPresets("tv")},diaryYear:store.get("moov-tv-diary-year","all"),diaryType:store.get("moov-tv-diary-type","all"),epUnwatched:epOnlyUnwatched(),agendaPeriod:store.get("moov-tv-agenda-period","all"),searchPrefs:store.get("moov-tv-search-prefs",{})};
    const blob=new Blob([JSON.stringify(backup,null,2)],{type:"application/json"});
    const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="moov-tv-backup.json";a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),1000);toast("Backup exportado");
  });
  const csv=body.querySelector("#tv-export-csv");
  if(csv)csv.addEventListener("click",()=>{
    const cell=csvCell;
    const rows=[["Título","Tipo","Ano","Nota do catálogo","Minha nota","Prioridade","Já visto","Visto em","Etiquetas","Minha anotação"]];
    for(const m of myList()){const w=watchedItem(m.id,m.type);
      rows.push([m.title,m.type==="movie"?"Filme":"Série",m.year||"",m.rate||"",personalRating(m.id,m.type)||"",PRIORITY_LABEL[priorityOf(m.id,m.type)]||"",w?"Sim":"Não",w?.watchedAt||"",tagsOf(m.id,m.type).join(", "),personalNotes()[m.type+":"+m.id]||""]);}
    const blob=new Blob(["\ufeff"+rows.map(r=>r.map(cell).join(";")).join("\r\n")],{type:"text/csv;charset=utf-8"});
    const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="moov-tv-minha-lista.csv";a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),1000);toast("Planilha exportada");
  });
  const imp=body.querySelector("#tv-import-list");
  if(imp)imp.addEventListener("change",async e=>{
    const file=e.target.files[0]; e.target.value="";
    try{
      if(!file) return;
      if(file.size>5*1024*1024){toast("Arquivo muito grande para um backup");return;}
      const text=await file.text();
      /* Importação validada: esquema, tetos, deduplicação e relatório.
         Arquivo sem nenhum dado reconhecido é recusado, sem anunciar
         sucesso vazio; nada do conteúdo vai para log. */
      if(window.MOOV_TV_DATA?.parseBackupText&&window.MOOV_TV_DATA?.mergeBackup){
        const parsed=window.MOOV_TV_DATA.parseBackupText(text);
        if(!parsed.ok){toast("Arquivo inválido");return;}
        const current={list:myList(),watched:watched(),hidden:hiddenTitles(),viewed:recentViewed(),
          reminders:reminders(),favPeople:favPeople(),customLists:customLists(),
          customUnwatched:store.get("moov-tv-custom-unwatched",[]),ratings:store.get("moov-tv-ratings",{}),
          notes:personalNotes(),tags:personalTags(),priorities:priorities(),episodeProgress:episodeProgress(),
          favGenres:favGenres(),filterPresets:{movie:filterPresets("movie"),tv:filterPresets("tv")},
          recentSearches:store.get("moov-tv-recent",[]),likedChannels:store.get("moov-tv-liked-channels",[]),
          searchSort:store.get("moov-tv-search-sort",null)||undefined,top10Period:store.get("moov-tv-top10-period",null)||undefined,
          customSort:store.get("moov-tv-custom-sort",null)||undefined,genreSort:store.get("moov-tv-genre-sort",null)||undefined,
          diaryType:store.get("moov-tv-diary-type",null)||undefined,
          agendaPeriod:store.get("moov-tv-agenda-period",null)||undefined,
          spoilerFree:store.get("moov-tv-spoiler-free",null)??undefined,epUnwatched:store.get("moov-tv-ep-unwatched",null)??undefined,
          genreFavOnly:store.get("moov-tv-genre-fav-only",null)??undefined,
          homeHidden:hiddenHomeRows(),homeOrder:store.get("moov-tv-home-order",null)||undefined};
        const merged=window.MOOV_TV_DATA.mergeBackup(current,parsed.value);
        if(!merged.ok){toast("Arquivo inválido");return;}
        const v=merged.value; let partial=false;
        const put=(k,val)=>{if(val!==undefined&&!store.set(k,val))partial=true;};
        put("moov-tv-list",v.list);put("moov-tv-watched",v.watched);put("moov-tv-hidden",v.hidden);
        put("moov-tv-viewed",v.viewed);put("moov-tv-reminders",v.reminders);put("moov-tv-fav-people",v.favPeople);put("moov-tv-custom-lists",v.customLists);
        put("moov-tv-custom-unwatched",v.customUnwatched);put("moov-tv-ratings",v.ratings);
        put("moov-tv-notes",v.notes);put("moov-tv-tags",v.tags);put("moov-tv-priorities",v.priorities);
        put("moov-tv-episode-progress",v.episodeProgress);put("moov-tv-fav-genres",v.favGenres);
        if(v.filterPresets){put("moov-tv-filter-presets-movie",v.filterPresets.movie);put("moov-tv-filter-presets-tv",v.filterPresets.tv);}
        put("moov-tv-recent",v.recentSearches);put("moov-tv-liked-channels",v.likedChannels);
        put("moov-tv-search-sort",v.searchSort);
        put("moov-tv-top10-period",v.top10Period);put("moov-tv-custom-sort",v.customSort);
        put("moov-tv-genre-sort",v.genreSort);
        put("moov-tv-diary-type",v.diaryType);put("moov-tv-agenda-period",v.agendaPeriod);
        put("moov-tv-spoiler-free",v.spoilerFree);put("moov-tv-ep-unwatched",v.epUnwatched);
        put("moov-tv-genre-fav-only",v.genreFavOnly);put("moov-tv-home-hidden",v.homeHidden);
        put("moov-tv-home-order",v.homeOrder);
        refreshListBadge();
        const summary=window.MOOV_TV_DATA.summarizeImportReport?.(merged.report);
        toast(partial?"Backup importado parcialmente: armazenamento indisponível":(summary||"Backup importado"));
        listPage(false);return;
      }
      const data=JSON.parse(text);
      const safeMap=o=>Object.fromEntries(Object.entries(o).filter(([k])=>k!=="__proto__"&&k!=="constructor"&&k!=="prototype"));
      const cleanStored=m=>{if(!m||typeof m!=="object")return null;
        const type=validMediaType(m.type),id=validTmdbId(m.id);
        if(id&&m.type&&!type)return null;
        return {...m,...(type?{type}:{}),...(id?{id}:{}),
          title:String(m.title||"").slice(0,200),
          poster:typeof m.poster==="string"&&/^\/[A-Za-z0-9._\/-]+$/.test(m.poster)&&!m.poster.includes("..")?m.poster:null};};
      const merge=(key,incoming)=>{if(!Array.isArray(incoming))return;const cur=store.get(key,[]);
        for(const raw of incoming.slice(0,2000)){const m=cleanStored(raw);if(!m)continue;
          const k=m.type?openKey(m.type,m.id):(validTmdbId(m.id)?"id:"+validTmdbId(m.id):"");
          if(k&&!cur.some(x=>(x.type?openKey(x.type,x.id):"id:"+validTmdbId(x.id))===k))cur.push(m);}store.set(key,cur);};
      if(Array.isArray(data)||Array.isArray(data.moovTvList)){merge("moov-tv-list",Array.isArray(data)?data:data.moovTvList);}
      else if(data&&typeof data==="object"){
        merge("moov-tv-list",data.list);merge("moov-tv-watched",data.watched);
        merge("moov-tv-reminders",data.reminders);merge("moov-tv-hidden",data.hidden);
        if(Array.isArray(data.customLists)){const cur=customLists();for(const incoming of data.customLists){if(!incoming||typeof incoming.name!=="string"||!Array.isArray(incoming.items))continue;const name=incoming.name.trim().slice(0,48);if(!name)continue;let target=cur.find(l=>l.name.toLowerCase()===name.toLowerCase());if(!target){target={id:"l"+Date.now().toString(36)+cur.length,name,items:[]};cur.push(target);}for(const m of incoming.items){const clean=cleanStored(m);if(clean&&openKey(clean.type,clean.id)&&!target.items.some(x=>validTmdbId(x.id)===clean.id&&x.type===clean.type))target.items.push(clean);}}saveCustomLists(cur);}if(Array.isArray(data.customUnwatched)){const wanted=new Set(data.customUnwatched.filter(x=>typeof x==="string"));const mapped=(Array.isArray(data.customLists)?data.customLists:[]).filter(l=>l&&wanted.has(l.id)).map(l=>customLists().find(c=>c.name.toLowerCase()===String(l.name||"").trim().toLowerCase())?.id).filter(Boolean);store.set("moov-tv-custom-unwatched",[...new Set([...store.get("moov-tv-custom-unwatched",[]),...mapped])]);}
        if(data.ratings&&typeof data.ratings==="object")store.set("moov-tv-ratings",{...safeMap(data.ratings),...store.get("moov-tv-ratings",{})});
        if(data.notes&&typeof data.notes==="object")store.set("moov-tv-notes",{...safeMap(data.notes),...personalNotes()});
        if(data.priorities&&typeof data.priorities==="object")store.set("moov-tv-priorities",{...Object.fromEntries(Object.entries(data.priorities).filter(([,v])=>["alta","media","baixa"].includes(v))),...priorities()});
        if(data.tags&&typeof data.tags==="object"){const cur=personalTags();for(const[k,v]of Object.entries(safeMap(data.tags)))if(Array.isArray(v))cur[k]=[...new Set([...(cur[k]||[]),...v.filter(x=>typeof x==="string")])];store.set("moov-tv-tags",cur);}
        if(["relevance","rating","newest","az"].includes(data.searchSort)&&store.get("moov-tv-search-sort",null)===null)store.set("moov-tv-search-sort",data.searchSort);
        if(Array.isArray(data.favGenres))store.set("moov-tv-fav-genres",[...new Set([...favGenres(),...data.favGenres.filter(x=>typeof x==="string"&&/^(movie|tv):\d+$/.test(x))])]);
        if(["fav","az","count"].includes(data.genreSort)&&store.get("moov-tv-genre-sort",null)===null)store.set("moov-tv-genre-sort",data.genreSort);if(typeof data.genreFavOnly==="boolean"&&store.get("moov-tv-genre-fav-only",null)===null)store.set("moov-tv-genre-fav-only",data.genreFavOnly);
        if(Array.isArray(data.homeHidden)){const valid=new Set(HOME_ROWS.map(r=>r[0]));store.set("moov-tv-home-hidden",[...new Set([...hiddenHomeRows(),...data.homeHidden.filter(x=>valid.has(x))])]);}
        if(Array.isArray(data.homeOrder)&&store.get("moov-tv-home-order",null)===null){const valid=new Set(HOME_ROWS.map(r=>r[0]));store.set("moov-tv-home-order",[...new Set(data.homeOrder.filter(x=>valid.has(x)))]);}
        if(data.filterPresets&&typeof data.filterPresets==="object"){for(const t of ["movie","tv"]){if(!Array.isArray(data.filterPresets[t]))continue;const cur=filterPresets(t);for(const incoming of data.filterPresets[t]){const preset=cleanFilterPreset(incoming);if(preset&&!cur.some(x=>x.name.toLowerCase()===preset.name.toLowerCase()))cur.push(preset);}saveFilterPresets(t,cur);}}
        if(data.filmoPrefs&&typeof data.filmoPrefs==="object"&&store.get("moov-tv-filmo-prefs",null)===null)store.set("moov-tv-filmo-prefs",{unwatched:data.filmoPrefs.unwatched===true,listed:data.filmoPrefs.listed===true});
        if(["day","week"].includes(data.top10Period)&&store.get("moov-tv-top10-period",null)===null)store.set("moov-tv-top10-period",data.top10Period);
        if(typeof data.spoilerFree==="boolean"&&store.get("moov-tv-spoiler-free",null)===null)store.set("moov-tv-spoiler-free",data.spoilerFree);
        if((data.diaryYear==="all"||/^\d{4}$/.test(data.diaryYear||""))&&store.get("moov-tv-diary-year",null)===null)store.set("moov-tv-diary-year",data.diaryYear);
        if(["all","movie","tv"].includes(data.diaryType)&&store.get("moov-tv-diary-type",null)===null)store.set("moov-tv-diary-type",data.diaryType);
        if(typeof data.epUnwatched==="boolean"&&store.get("moov-tv-ep-unwatched",null)===null)store.set("moov-tv-ep-unwatched",data.epUnwatched);
        if(["all","today","week","month"].includes(data.agendaPeriod)&&store.get("moov-tv-agenda-period",null)===null)store.set("moov-tv-agenda-period",data.agendaPeriod);
        if(["created","name","size","progress","remaining"].includes(data.customSort)&&store.get("moov-tv-custom-sort",null)===null)store.set("moov-tv-custom-sort",data.customSort);
        if(data.searchPrefs&&typeof data.searchPrefs==="object"&&store.get("moov-tv-search-prefs",null)===null)store.set("moov-tv-search-prefs",{hideWatched:data.searchPrefs.hideWatched===true,onlyListed:data.searchPrefs.onlyListed===true});
        if(data.episodeProgress&&typeof data.episodeProgress==="object"){const cur=episodeProgress();
          for(const [id,eps] of Object.entries(safeMap(data.episodeProgress)))cur[id]=[...new Set([...(cur[id]||[]),...(Array.isArray(eps)?eps:[])])];
          store.set("moov-tv-episode-progress",cur);}
      }else throw 0;
      refreshListBadge();toast("Backup importado");listPage(false);
    }catch{toast("Arquivo inválido");}
  });
}
function listPage(push = true) {
  if (Date.now() - listSyncLastAt > 30000) scheduleListSync(150);
  const items = myList();
  const diaryHidden = diaryHiddenSections();
  let filter = "all", sort = "recent", tagFilter = "", priorityFilter = "";
  render(`
    <div class="tv-page-head"><h1>Minha lista</h1></div>
    ${items.length?`<div class="tv-stats"><div class="tv-stat"><b>${items.length}</b><span>na lista</span></div><div class="tv-stat"><b>${items.filter(m=>m.type==="movie").length}</b><span>filmes</span></div><div class="tv-stat"><b>${items.filter(m=>m.type==="tv").length}</b><span>séries</span></div><div class="tv-stat"><b>${items.filter(m=>isWatched(m.id,m.type)).length}</b><span>já vistos</span></div><div class="tv-stat"><b>${items.length?Math.round(items.reduce((a,m)=>a+(Number(m.rate)||0),0)/items.length*10)/10:"—"}</b><span>nota média</span></div></div>`:""}
    ${items.length ? `
      <div class="tv-list-tools">
        <span class="tv-radio-inline" role="radiogroup" aria-label="Filtrar Minha lista">${[["all", "Tudo"], ["movie", "Filmes"], ["tv", "Séries"], ["watched", "Já vistos"], ["unwatched", "Não vistos"]].map(([v, l], i) =>
          `<button type="button" role="radio" class="tv-chip ${i === 0 ? "is-active" : ""}" data-lfilter="${v}" aria-checked="${i === 0}" tabindex="${i === 0 ? "0" : "-1"}">${l}</button>`).join("")}</span>
        <label class="tv-searchbox">${ICON_SEARCH}<input id="tv-list-q" type="search" maxlength="120" placeholder="Buscar na lista" aria-label="Buscar na Minha lista" enterkeyhint="search" autocomplete="off"></label>
        <details class="tv-disclose tv-tool-disclose"><summary>Filtros</summary><div class="tv-disclose-body">
        <select id="tv-list-sort" aria-label="Ordenar Minha lista">
          <option value="recent">Adicionados recentemente</option>
          <option value="rate">Melhor nota</option>
          <option value="year">Mais recentes</option>
          <option value="az">Nome (A–Z)</option>
          <option value="personal">Minha nota</option>
          <option value="priority">Prioridade</option>
        </select>
        <span data-list-tag-slot></span>
        <span class="tv-list-tools"><span class="tv-tags-label">Prioridade:</span>${[["alta","Alta"],["media","Média"],["baixa","Baixa"]].map(([v,l])=>`<button type="button" class="tv-chip" data-priority-filter="${v}" aria-pressed="false">${l}</button>`).join("")}</span>
        </div></details>
      </div>
      <details class="tv-disclose" id="tv-list-options"><summary>Opções</summary><div class="tv-disclose-body">
      <div class="tv-list-tools">
        <button type="button" class="tv-chip" id="tv-export-list">${tvIcon("download",16)} Exportar backup</button>
        <button type="button" class="tv-chip" id="tv-export-csv">${tvIcon("download",16)} Exportar planilha (CSV)</button>
        <label class="tv-chip tv-file-label" style="cursor:pointer">${tvIcon("upload",16)} Importar backup<input type="file" class="tv-file-input" id="tv-import-list" accept="application/json" aria-label="Importar backup da Minha lista"></label>
        <button type="button" class="tv-chip" id="tv-random-list">${tvIcon("shuffle",16)} Escolher por mim</button>
        <button type="button" class="tv-chip" id="tv-session-list">Planejar sessão</button>
        ${items.some(m=>isWatched(m.id,m.type))?`<button type="button" class="tv-chip" id="tv-remove-watched">Remover já vistos (${items.filter(m=>isWatched(m.id,m.type)).length})</button>`:""}
        <button type="button" class="tv-chip" id="tv-clear-list">Limpar lista</button>
      </div>
      <template data-list-tag-template>${(()=>{const all=[...new Set(items.flatMap(m=>tagsOf(m.id,m.type)))].sort((a,b)=>a.localeCompare(b,"pt-BR"));return all.length?`<span class="tv-list-tools tv-tag-filters"><span class="tv-tags-label">Etiquetas:</span>${all.map(tag=>`<button type="button" class="tv-chip" data-tag-filter="${esc(tag)}" aria-pressed="false">${esc(tag)}</button>`).join("")}</span>`:"";})()}</template>
      </div></details>
      <div class="tv-list-count" id="tv-list-count" aria-live="polite"></div>
      <div id="tv-session"></div>
      <div id="tv-custom-lists"></div>
      <div class="tv-grid" id="tv-list-grid"></div>${diaryHidden.html}`
    : `<div class="tv-empty"><h2>Sua lista está vazia</h2><p>Use “+ Minha lista” em qualquer título.</p>
         <button type="button" class="tv-btn tv-btn-primary" data-nav-go="home">Explorar</button>
         <label class="tv-btn tv-btn-ghost tv-file-label" style="cursor:pointer">${tvIcon("upload",16)} Importar backup<input type="file" class="tv-file-input" id="tv-import-list" accept="application/json" aria-label="Importar backup da Minha lista"></label></div>
      <div id="tv-custom-lists"></div>${diaryHidden.html}`}
  `, { name: "list", tab: "list" }, push);
  bindBackup(items);
  const customOnlyUnwatched = new Set(store.get("moov-tv-custom-unwatched", []));
  let customQuery = "";
  const normCustom = v => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const paintCustomLists = () => {
    const box = body.querySelector("#tv-custom-lists"); if (!box) return;
    const lists = customLists();
    if (!lists.length) { box.innerHTML = ""; return; }
    const total = lists.reduce((n, l) => n + l.items.length, 0);
    const CUSTOM_SORTS = [["created", "Ordem criada"], ["name", "Nome (A–Z)"], ["size", "Mais títulos"], ["progress", "Mais completas"], ["remaining", "Mais para ver"]];
    const customSort = CUSTOM_SORTS.some(([v]) => v === store.get("moov-tv-custom-sort", "created")) ? store.get("moov-tv-custom-sort", "created") : "created";
    box.innerHTML = `<div class="tv-custom-tools"><label class="tv-custom-search tv-searchbox">${ICON_SEARCH}<input id="tv-custom-q" type="search" maxlength="120" placeholder="Buscar nas coleções" aria-label="Buscar nas coleções pessoais" value="${esc(customQuery)}" enterkeyhint="search" autocomplete="off"></label>${lists.length > 1 ? `<label class="tv-custom-sort">Ordenar coleções <select id="tv-custom-sort" aria-label="Ordenar coleções pessoais">${CUSTOM_SORTS.map(([v, l]) => `<option value="${v}" ${v === customSort ? "selected" : ""}>${l}</option>`).join("")}</select></label>` : ""}<span class="tv-sr-only" id="tv-custom-count" aria-live="polite"></span><button type="button" class="tv-chip tv-custom-clear" id="tv-custom-clear" ${customQuery ? "" : "hidden"}>Limpar busca</button></div><div id="tv-custom-sections"></div>`;
    const paintSections = () => {
      const sections = box.querySelector("#tv-custom-sections"); if (!sections) return;
      const q = normCustom(customQuery);
      let shownTotal = 0, visibleLists = 0;
      const seenOf = l => l.items.filter(m => isWatched(m.id, m.type)).length;
      const ordered = [...lists];
      if (customSort === "name") ordered.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
      else if (customSort === "size") ordered.sort((a, b) => b.items.length - a.items.length || a.name.localeCompare(b.name, "pt-BR"));
      else if (customSort === "progress") ordered.sort((a, b) => ((b.items.length ? seenOf(b) / b.items.length : 0) - (a.items.length ? seenOf(a) / a.items.length : 0)) || a.name.localeCompare(b.name, "pt-BR"));
      else if (customSort === "remaining") ordered.sort((a, b) => (b.items.length - seenOf(b)) - (a.items.length - seenOf(a)) || a.name.localeCompare(b.name, "pt-BR"));
      const html = ordered.map(l => {
        const seenCount = l.items.filter(m => isWatched(m.id, m.type)).length;
        const pct = l.items.length ? Math.round(seenCount / l.items.length * 100) : 0;
        const next = l.items.find(m => !isWatched(m.id, m.type));
        const onlyUnwatched = customOnlyUnwatched.has(l.id);
        let shown = onlyUnwatched ? l.items.filter(m => !isWatched(m.id, m.type)) : l.items;
        if (q && !normCustom(l.name).includes(q)) shown = shown.filter(m => normCustom(m.title).includes(q));
        if (q && !shown.length) return "";
        shownTotal += shown.length; visibleLists++;
        const countLabel = shown.length !== l.items.length ? `${shown.length} de ${l.items.length} título(s)` : `${l.items.length} título(s)`;
        return `<section class="tv-section tv-custom-list"><div class="tv-section-head tv-custom-head"><h2>${esc(l.name)}</h2><span class="tv-sr-only">${countLabel}</span><span class="tv-custom-actions">${next ? `<button type="button" class="tv-chip tv-custom-next" data-open="${esc(openKey(next.type, next.id))}">Próximo</button>` : ""}<details class="tv-mini-more"><summary aria-haspopup="menu" aria-label="Mais ações da coleção ${esc(l.name)}">${tvIcon("ellipsis",18)}</summary><div class="tv-mini-menu" role="menu">${l.items.length ? `<button type="button" class="tv-chip tv-custom-toggle" data-custom-unwatched="${esc(l.id)}" aria-pressed="${onlyUnwatched}">Só não vistos</button>` : ""}<button type="button" class="tv-chip" data-custom-rename="${esc(l.id)}">Renomear</button><button type="button" class="tv-chip" data-custom-delete="${esc(l.id)}">Excluir</button></div></details></span></div>${l.items.length ? `<div class="tv-custom-progress"><span><b>${seenCount}/${l.items.length}</b> vistos (${pct}%)</span><div class="tv-progress" role="progressbar" aria-label="Progresso da coleção ${esc(l.name)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-valuetext="${seenCount} de ${l.items.length} títulos vistos"><div class="tv-progress-fill" style="width:${pct}%"></div></div></div>` : ""}${shown.length ? `<div class="tv-grid">${shown.map(storedCard).join("")}</div>` : `<div class="tv-empty"><p>${l.items.length ? "Coleção concluída." : "Coleção vazia."}</p></div>`}</section>`;
      }).join("");
      sections.innerHTML = html || `<div class="tv-custom-empty"><strong>Nada nas coleções combina com “${esc(customQuery.trim())}”</strong>Confira a escrita ou limpe a busca para ver todas as coleções.<br><button type="button" class="tv-chip" data-custom-clear-search>Limpar busca</button></div>`;
      const count = box.querySelector("#tv-custom-count");
      if (count) count.innerHTML = q ? `<b>${shownTotal}</b> título(s) em <b>${visibleLists}</b> coleção(ões)` : `<b>${lists.length}</b> coleção(ões) · <b>${total}</b> título(s)`;
      const clearBtn = box.querySelector("#tv-custom-clear");
      if (clearBtn) clearBtn.hidden = !customQuery;
      sections.querySelector("[data-custom-clear-search]")?.addEventListener("click", () => {
        customQuery = ""; const input = box.querySelector("#tv-custom-q"); if (input) input.value = "";
        paintSections(); box.querySelector("#tv-custom-q")?.focus({ preventScroll: true });
      });
      sections.querySelectorAll("[data-custom-unwatched]").forEach(b => b.addEventListener("click", () => {
        const id = b.dataset.customUnwatched;
        if (customOnlyUnwatched.has(id)) customOnlyUnwatched.delete(id); else customOnlyUnwatched.add(id);
        store.set("moov-tv-custom-unwatched", [...customOnlyUnwatched]); paintSections();
      }));
      sections.querySelectorAll("[data-custom-delete]").forEach(b => b.addEventListener("click", () => {
        const list = customLists().find(l => l.id === b.dataset.customDelete);
        if (list && confirm(`Excluir a coleção “${list.name}”? Os títulos continuam no catálogo e na Minha lista.`)) {
          saveCustomLists(customLists().filter(l => l.id !== list.id)); paintCustomLists(); toast("Coleção excluída");
        }
      }));
      sections.querySelectorAll("[data-custom-rename]").forEach(b => b.addEventListener("click", () => {
        const listsNow = customLists(); const list = listsNow.find(l => l.id === b.dataset.customRename); if (!list) return;
        const name = prompt("Nome da coleção", list.name)?.trim().replace(/\s+/g, " ").slice(0, 48);
        if (!name || name === list.name) return;
        if (listsNow.some(l => l.id !== list.id && l.name.toLowerCase() === name.toLowerCase())) { toast("Já existe uma coleção com esse nome"); return; }
        list.name = name; saveCustomLists(listsNow); paintCustomLists(); toast("Coleção renomeada");
      }));
    };
    box.querySelector("#tv-custom-q")?.addEventListener("input", e => { customQuery = e.target.value; paintSections(); });
    box.querySelector("#tv-custom-sort")?.addEventListener("change", e => { store.set("moov-tv-custom-sort", e.target.value); paintCustomLists(); box.querySelector("#tv-custom-sort")?.focus({ preventScroll: true }); });
    box.querySelector("#tv-custom-clear")?.addEventListener("click", () => {
      customQuery = ""; const input = box.querySelector("#tv-custom-q"); if (input) input.value = "";
      paintSections(); box.querySelector("#tv-custom-q")?.focus({ preventScroll: true });
    });
    paintSections();
  };
  paintCustomLists();
  bindDiaryHidden(diaryHidden, () => listPage(false));
  if (!items.length) return;
  const grid = body.querySelector("#tv-list-grid");
  const normList = v => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const paint = () => {
    const q=normList(body.querySelector("#tv-list-q")?.value||""); let view = items.filter(m=>!priorityFilter||priorityOf(m.id,m.type)===priorityFilter).filter(m=>!tagFilter||tagsOf(m.id,m.type).includes(tagFilter)).filter(m=>!q||normList(m.title).includes(q)||normList(tagsOf(m.id,m.type).join(" ")).includes(q)||normList(personalNotes()[m.type+":"+m.id]||"").includes(q)).filter(m => filter === "all" ? true : filter === "watched" ? isWatched(m.id,m.type) : filter === "unwatched" ? !isWatched(m.id,m.type) : m.type === filter);
    if (sort === "rate") view = [...view].sort((a, b) => (b.rate || 0) - (a.rate || 0));
    if (sort === "year") view = [...view].sort((a, b) => String(b.year || "").localeCompare(String(a.year || "")));
    if (sort === "az") view = [...view].sort((a, b) => String(a.title).localeCompare(String(b.title), "pt-BR"));
    if (sort === "priority") { const rank={alta:0,media:1,baixa:2,"":3}; view=[...view].sort((a,b)=>rank[priorityOf(a.id,a.type)]-rank[priorityOf(b.id,b.type)]||String(a.title).localeCompare(String(b.title),"pt-BR")); }
    if (sort === "personal") view = [...view].sort((a, b) => personalRating(b.id, b.type) - personalRating(a.id, a.type) || String(a.title).localeCompare(String(b.title), "pt-BR"));
    grid.innerHTML = view.length ? view.map(storedCard).join("")
      : `<div class="tv-empty" style="grid-column:1/-1"><h2>Nada neste recorte</h2><p>Limpe a busca e os filtros.</p></div>`;
    const countBox = body.querySelector("#tv-list-count");
    if (countBox) {
      const active = filter !== "all" || !!q || !!tagFilter || !!priorityFilter;
      countBox.innerHTML = `<span class="tv-sr-only">Mostrando ${view.length} de ${items.length} título(s)${active ? " neste recorte" : ""}</span>` +
        (active ? `<button type="button" class="tv-clear" id="tv-list-clear-filters">Limpar busca e filtros</button>` : "");
      countBox.querySelector("#tv-list-clear-filters")?.addEventListener("click", () => {
        filter = "all"; tagFilter = ""; priorityFilter = "";
        const input = body.querySelector("#tv-list-q"); if (input) input.value = "";
        body.querySelectorAll("[data-lfilter]").forEach(x => { const on = x.dataset.lfilter === "all"; x.classList.toggle("is-active", on); x.setAttribute("aria-checked", String(on)); x.tabIndex = on ? 0 : -1; });
        body.querySelectorAll("[data-tag-filter],[data-priority-filter]").forEach(x => { x.classList.remove("is-active"); x.setAttribute("aria-pressed", "false"); });
        paint();
        body.querySelector("#tv-list-q")?.focus({ preventScroll: true });
      });
    }
  };
  body.querySelectorAll("[data-lfilter]").forEach(b => b.addEventListener("click", () => {
    filter = b.dataset.lfilter;
    body.querySelectorAll("[data-lfilter]").forEach(x => { const on = x === b; x.classList.toggle("is-active", on); x.setAttribute("aria-checked", String(on)); x.tabIndex = on ? 0 : -1; });
    paint();
  }));
  body.querySelector("#tv-clear-list").addEventListener("click",()=>{if(confirm("Remover todos os títulos da Minha lista?")){store.set("moov-tv-list",[]);refreshListBadge();toast("Minha lista limpa");listPage(false);}});
  body.querySelector("#tv-remove-watched")?.addEventListener("click",()=>{
    const current=myList(); const seen=current.filter(m=>isWatched(m.id,m.type));
    if(!seen.length) return;
    if(confirm(`Remover ${seen.length} título(s) já visto(s) da Minha lista? Eles continuam marcados como vistos.`)){
      store.set("moov-tv-list",current.filter(m=>!isWatched(m.id,m.type)));
      refreshListBadge(); toast(`${seen.length} título(s) já visto(s) removido(s) da lista`); listPage(false);
    }
  });
  body.querySelectorAll("[data-tag-filter]").forEach(b=>b.addEventListener("click",()=>{tagFilter=tagFilter===b.dataset.tagFilter?"":b.dataset.tagFilter;body.querySelectorAll("[data-tag-filter]").forEach(x=>{const on=x.dataset.tagFilter===tagFilter;x.classList.toggle("is-active",on);x.setAttribute("aria-pressed",String(on));});paint();}));
  body.querySelectorAll("[data-priority-filter]").forEach(b=>b.addEventListener("click",()=>{priorityFilter=priorityFilter===b.dataset.priorityFilter?"":b.dataset.priorityFilter;body.querySelectorAll("[data-priority-filter]").forEach(x=>{const on=x.dataset.priorityFilter===priorityFilter;x.classList.toggle("is-active",on);x.setAttribute("aria-pressed",String(on));});paint();}));
  body.querySelector("#tv-list-q").addEventListener("input",paint);
  body.querySelector("#tv-list-sort").addEventListener("change", e => { sort = e.target.value; paint(); });
  body.querySelector("#tv-random-list")?.addEventListener("click", () => {
    const pool = items.filter(m => !isWatched(m.id, m.type));
    const pick = (pool.length ? pool : items)[Math.floor(Math.random() * (pool.length ? pool.length : items.length))];
    if (pick) { toast(`Escolhido: “${pick.title}”`); navigate("detail", { type: pick.type, id: pick.id }); }
  });
  const sessionBox = body.querySelector("#tv-session");
  let sessionSeed = 0;
  const paintSession = async (picks) => {
    if (!sessionBox || !picks.length) return;
    sessionBox.innerHTML = `<section class="tv-section"><div class="tv-section-head"><h2>Sessão de hoje</h2></div></section>`;
    const runtimes = await Promise.all(picks.map(async m => {
      try { const d = await tmdb(`/${m.type}/${m.id}`); return m.type === "movie" ? (d.runtime || 0) : ((d.episode_run_time || [])[0] || 0); }
      catch { return 0; }
    }));
    const total = runtimes.reduce((a, b) => a + b, 0);
    if (!body.contains(sessionBox)) return;
    sessionBox.innerHTML = `<section class="tv-section"><div class="tv-section-head"><h2>Sessão de hoje</h2><span data-keep>${picks.length} título(s)${total ? " · cerca de " + fmtRuntime(total) + (picks.some(m => m.type === "tv") ? " (1 episódio de cada série)" : "") : ""}</span></div>
      <div class="tv-grid">${picks.map(storedCard).join("")}</div>
      <div class="tv-list-tools"><button type="button" class="tv-chip" id="tv-session-again">Trocar sugestões</button>
      <button type="button" class="tv-chip" id="tv-session-clear">Limpar sessão</button></div></section>`;
    sessionBox.querySelector("#tv-session-again")?.addEventListener("click", () => { sessionSeed++; planSession(); });
    sessionBox.querySelector("#tv-session-clear")?.addEventListener("click", () => { store.set("moov-tv-session", null); sessionBox.innerHTML = ""; toast("Sessão limpa"); });
  };
  const planSession = () => {
    const pool = items.filter(m => !isWatched(m.id, m.type));
    const base = pool.length ? pool : items;
    const rank = { alta: 0, media: 1, baixa: 2, "": 3 };
    const scored = [...base].map(m => ({ m, score: rank[priorityOf(m.id, m.type)] * 100 - personalRating(m.id, m.type) * 8 - (Number(m.rate) || 0) + ((sessionSeed * 37 + m.id * 13) % 29) / 10 }))
      .sort((a, b) => a.score - b.score).map(x => x.m);
    const picks = scored.slice(0, Math.min(3, scored.length));
    store.set("moov-tv-session", { date: todayKey(), seed: sessionSeed, items: picks.map(m => ({ id: m.id, type: m.type })) });
    paintSession(picks);
  };
  body.querySelector("#tv-session-list")?.addEventListener("click", planSession);
  const savedSession = store.get("moov-tv-session", null);
  if (savedSession && savedSession.date === todayKey() && Array.isArray(savedSession.items)) {
    sessionSeed = savedSession.seed || 0;
    const picks = savedSession.items.map(s => items.find(m => m.id === s.id && m.type === s.type)).filter(Boolean);
    if (picks.length) paintSession(picks);
  }
  paint();
}


/* ---------- detalhes ---------- */
/* Cor dominante do backdrop tinge a pagina de detalhes inteira:
   amostra a imagem (miniatura) num canvas, pesa os tons saturados
   e a metade inferior (onde o gradiente encontra o fundo solido),
   escurece ate o texto branco seguir legivel. Sem imagem, sem CORS
   ou com erro, fica o fundo escuro padrao do CSS. */
function tintDetailPage(artPath) {
  const main = body.querySelector(".tv-detail-page");
  const src = IMG(artPath, "w300");
  if (!main || !src || typeof Image === "undefined") return;
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.referrerPolicy = "no-referrer";
  img.onload = () => {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 48; canvas.height = 27;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, 48, 27);
      const data = ctx.getImageData(0, 0, 48, 27).data;
      let r = 0, g = 0, b = 0, total = 0;
      for (let y = 0; y < 27; y++) for (let x = 0; x < 48; x++) {
        const i = (y * 48 + x) * 4;
        const pr = data[i], pg = data[i + 1], pb = data[i + 2];
        const max = Math.max(pr, pg, pb), min = Math.min(pr, pg, pb);
        const sat = max ? (max - min) / max : 0;
        const weight = (0.35 + sat * 1.6) * (y >= 14 ? 1.8 : 1);
        r += pr * weight; g += pg * weight; b += pb * weight; total += weight;
      }
      if (!total) return;
      r /= total; g /= total; b /= total;
      /* Escurece mantendo o matiz: luminancia alvo baixa o bastante
         para branco por cima, sem virar preto chapado. */
      const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      const target = 0.16;
      const factor = lum > target ? Math.pow(target / Math.max(lum, 0.001), 0.85) : Math.min(1.35, target / Math.max(lum, 0.02));
      const channel = v => Math.max(8, Math.min(120, Math.round(v * factor)));
      const tint = `rgb(${channel(r)},${channel(g)},${channel(b)})`;
      if (document.contains(main)) main.style.setProperty("--detail-tint", tint);
    } catch { /* fundo escuro padrao */ }
  };
  img.src = src;
}
async function detailPage(type, id, push = true) {
  type = validMediaType(type); id = validTmdbId(id);
  await go({ name: "detail", type, id, tab: type === "movie" ? "movies" : "series" }, push, async () => {
    if (!type || !id) throw new Error("Título inválido");
    const d = await tmdb(`/${type}/${id}?append_to_response=credits,videos,recommendations,similar,images,watch/providers,release_dates,content_ratings&include_image_language=pt,en,null`);
    const isMovie = type === "movie";
    const runtime = isMovie ? d.runtime : (d.episode_run_time?.[0] || null);
    const cast = d.credits?.cast || [];
    const nextEp = !isMovie ? d.next_episode_to_air : null;
    const lastEp = !isMovie ? d.last_episode_to_air : null;
    const videos = (d.videos?.results || []).filter(v => v.site === "YouTube");
    const trailer = videos.find(v => v.type === "Trailer") || videos[0];
    const cert = isMovie
      ? (d.release_dates?.results || []).find(r => r.iso_3166_1 === "BR")?.release_dates?.find(x => x.certification)?.certification
      : (d.content_ratings?.results || []).find(r => r.iso_3166_1 === "BR")?.rating;
    const providers = d["watch/providers"]?.results?.BR;
    const crewNames = jobs => [...new Set((d.credits?.crew || [])
      .filter(c => jobs.includes(c.job)).map(c => c.name).filter(Boolean))].slice(0, 2);
    const directors = crewNames(["Director"]);
    const writers = crewNames(["Writer", "Screenplay", "Story"]);
    const creators = [...new Set((d.created_by || []).map(c => c.name).filter(Boolean))].slice(0, 2);
    const creditsHtml = (directors.length || writers.length || creators.length) ? `<div class="tv-detail-credits">
      ${creators.length ? `<p><span>Criação</span><strong>${esc(creators.join(", "))}</strong></p>` : ""}
      ${directors.length ? `<p><span>Direção</span><strong>${esc(directors.join(", "))}</strong></p>` : ""}
      ${writers.length ? `<p><span>Roteiro</span><strong>${esc(writers.join(", "))}</strong></p>` : ""}
    </div>` : "";
    let collectionHtml = "";
    if (d.belongs_to_collection) {
      try {
        const col = await tmdb(`/collection/${d.belongs_to_collection.id}`);
        const parts = (col.parts || []).sort((a, b) => (a.release_date || "").localeCompare(b.release_date || ""));
        const seenCount = parts.filter(m => isWatched(m.id, "movie")).length;
        const missing = parts.filter(m => !inList(m.id, "movie") && !isWatched(m.id, "movie"));
        const pct = parts.length ? Math.round(seenCount / parts.length * 100) : 0;
        collectionHtml = `<section class="tv-section tv-collection">
          <div class="tv-collection-head"><h2>${esc(col.name)}</h2><span data-collection-progress>${seenCount} de ${parts.length} vistos · ${pct}%</span></div>
          <div class="tv-collection-tools">
            <div class="tv-progress" role="progressbar" aria-label="Progresso da coleção ${esc(col.name)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-valuetext="${seenCount} de ${parts.length} filmes vistos"><div class="tv-progress-fill" style="width:${pct}%"></div></div>
            ${missing.length ? `<button type="button" class="tv-btn tv-collection-add" data-add-collection="${esc(JSON.stringify(missing.map(m=>({id:m.id,title:title(m),poster:m.poster_path||null,year:year(m),rate:m.vote_average||null}))))}">Guardar os ${missing.length} que faltam</button>` : `<span class="tv-collection-done">Coleção completa</span>`}
          </div>
          ${rowSection("Filmes da coleção", "", parts, { noHead: true })}
          </section>`;
      } catch {}
    }
    const progressSet = watchedEpisodes(d.id);
    const seasonDone = s => [...progressSet].filter(k => Number(k.split(":")[0]) === s.season_number).length;
    const regularSeasons = (d.seasons || []).filter(s => s.season_number > 0);
    const totalEpisodes = regularSeasons.reduce((a, s) => a + (s.episode_count || 0), 0);
    const doneEpisodes = regularSeasons.reduce((a, s) => a + Math.min(seasonDone(s), s.episode_count || 0), 0);
    let nextUnwatched = null;
    for (const s of [...regularSeasons].sort((a, b) => a.season_number - b.season_number)) {
      for (let ep = 1; ep <= (s.episode_count || 0); ep++) {
        if (!progressSet.has(s.season_number + ":" + ep)) { nextUnwatched = { season: s.season_number, episode: ep }; break; }
      }
      if (nextUnwatched) break;
    }
    const defaultSeason = nextUnwatched?.season ?? regularSeasons[0]?.season_number ?? d.seasons?.[0]?.season_number ?? 1;
    const seasonsHtml = !isMovie && d.seasons?.length ? `
      <section class="tv-section tv-anchor" id="tv-detail-seasons">
      <div class="tv-episodes-head">
        <h2>Episódios</h2>
        <div class="tv-episodes-tools">
          <div class="tv-ep-view" role="group" aria-label="Modo de exibição dos episódios">
            <button type="button" data-ep-view="list" aria-label="Ver em lista" title="Lista">${tvIcon("list",20)}</button>
            <button type="button" data-ep-view="grid" aria-label="Ver em grade" title="Grade">${tvIcon("layout-grid",20)}</button>
          </div>
          <select class="tv-season-select" data-season-select aria-label="Temporada">
            ${d.seasons.map(s => `<option value="${s.season_number}" data-total="${s.episode_count || 0}" ${s.season_number === defaultSeason ? "selected" : ""}>${esc(s.name || ("Temporada " + s.season_number))}</option>`).join("")}
          </select>
        </div>
      </div>
      <div class="tv-episodes-list" id="tv-episodes-slot"><p role="status" style="padding:22px 4px;color:rgba(255,255,255,.7)">Carregando episódios…</p></div>
      </section>` : "";
    const hasProviders = providers && (providers.flatrate?.length || providers.free?.length || providers.ads?.length || providers.rent?.length || providers.buy?.length);

    const providersHtml = `<section class="tv-section tv-detail-extra" data-detail-extra="providers"><div class="tv-section-head"><h2>Onde assistir</h2></div><div class="tv-detail-extra-body">${hasProviders
      ? [["Assinatura", providers.flatrate], ["Grátis", [...(providers.free || []), ...(providers.ads || [])]], ["Aluguel", providers.rent], ["Comprar", providers.buy]]
        .filter(([, l]) => l?.length).map(([label, l]) => `<h3>${label}</h3><div class="tv-chips">${l.filter((x, i, a) => a.findIndex(y => y.provider_id === x.provider_id) === i)
          .map(x => `<button type="button" class="tv-provider" data-provider="${esc(openKey(type, x.provider_id))}" data-provider-name="${esc(x.provider_name)}" title="Ver ${isMovie ? "filmes" : "séries"} em ${esc(x.provider_name)}">${x.logo_path ? `<img referrerpolicy="no-referrer" loading="lazy" decoding="async" src="${IMG(x.logo_path, "w92")}" alt="">` : ""}${esc(x.provider_name)}</button>`).join("")}</div>`).join("")
      : "<p>Sem serviços listados para o Brasil.</p>"}</div></section>`;
    const heroArt = d.backdrop_path || d.poster_path || "";
    const detailLogo = (d.images?.logos || []).filter(l => l.file_path)
      .sort((a, b) => {
        const rank = l => l.iso_639_1 === "pt" ? 0 : l.iso_639_1 === "en" ? 1 : !l.iso_639_1 ? 2 : 3;
        return rank(a) - rank(b) || (b.vote_average || 0) - (a.vote_average || 0) || (b.width || 0) - (a.width || 0);
      })[0] || null;
    render(`
      <section class="tv-detail-hero">
        ${heroArt ? `<img class="tv-hero-bg" fetchpriority="high" decoding="async" referrerpolicy="no-referrer" ${imgAttrs(heroArt, ["w780", "w1280"], "100vw")} alt="">` : ""}
        <button type="button" class="tv-back" data-back aria-label="Voltar" title="Voltar">${tvIcon("arrow-left",18)}</button>
        <div class="tv-detail-head">
          <div class="tv-detail-info">
            ${detailLogo ? `<h1 class="tv-sr-only">${esc(title(d))}</h1><img class="tv-detail-logo" referrerpolicy="no-referrer" decoding="async" ${imgAttrs(detailLogo.file_path, ["w300", "w500"], "(max-width:820px) 72vw, 560px")} alt="">` : `<h1>${esc(title(d))}</h1>`}
            <p class="tv-detail-meta">${year(d) ? `<span>${esc(year(d))}</span>` : ""}${d.vote_average ? `<span class="tv-detail-rate">${tvIcon("star",16)} ${Number(d.vote_average).toFixed(1)}/10</span>` : ""}${cert ? `<span class="tv-detail-cert">${esc(cert)}</span>` : ""}${isMovie && runtime ? `<span>${esc(fmtRuntime(runtime))}</span>` : ""}${!isMovie && d.number_of_seasons ? `<span>${d.number_of_seasons} temp.${d.number_of_episodes ? ` · ${d.number_of_episodes} ep.` : ""}</span>` : ""}${d.genres?.length ? `<span class="tv-detail-genres">${d.genres.map(g => `<button type="button" data-genre="${type}:${g.id}">${esc(g.name)}</button>`).join("")}</span>` : ""}</p>
            ${d.overview ? `<p class="tv-detail-overview">${esc(d.overview)}</p>` : ""}
            ${d.tagline ? `<p class="tv-tagline">“${esc(d.tagline)}”</p>` : ""}
            <div class="tv-actions">
              ${trailer ? `<button type="button" class="tv-btn tv-btn-primary" data-trailer="${esc(trailer.key)}">${tvIcon("play",16)} Trailer</button>` : ""}
              <button type="button" class="tv-btn tv-btn-ghost" data-list="${type}:${d.id}" data-title="${esc(title(d))}" data-poster="${esc(d.poster_path || "")}" data-year="${esc(year(d))}" data-rate="${d.vote_average || ""}">
                ${inList(d.id, type) ? tvIcon("check")+" Na Minha lista" : tvIcon("plus")+" Minha lista"}</button>
            </div>
            ${(()=>{const w=watchedItem(d.id,type);return w?`<p class="tv-watched-date" id="tv-watched-date">${w.watchedAt?"Visto em "+fmtDate(w.watchedAt):"Marcado como visto"}</p>`:`<p class="tv-watched-date" id="tv-watched-date" hidden></p>`;})()}
          </div>
          ${creditsHtml}
        </div>
      </section>
      <div id="tv-trailer-slot"></div>
      ${cast.length ? `<section class="tv-section tv-anchor" id="tv-detail-cast"><div class="tv-section-head"><h2>Elenco</h2>${cast.length > 12 ? `<button type="button" class="tv-cast-all" data-cast-all>Ver elenco completo ${tvIcon("chevron-right",16)}</button>` : ""}</div>
        <div class="tv-row-wrap"><button type="button" class="tv-arrow tv-arrow-prev" data-scroll="-1" aria-label="Voltar em Elenco">${tvIcon("chevron-left",20)}</button>
        <div class="tv-row" data-cast-row>${cast.slice(0, 12).map(p => personCard(p)).join("")}</div>
        <button type="button" class="tv-arrow tv-arrow-next" data-scroll="1" aria-label="Avançar em Elenco">${tvIcon("chevron-right",20)}</button></div></section>` : ""}
      ${collectionHtml ? `<div class="tv-anchor" id="tv-detail-collection">${collectionHtml}</div>` : ""}
      <div class="tv-anchor" id="tv-detail-related">${rowSection("Você também pode gostar", "", d.recommendations?.results || [])}
      ${rowSection("Títulos semelhantes", "", d.similar?.results || [])}</div>
      ${seasonsHtml}
      ${providersHtml}
    `, { name: "detail", type, id, tab: isMovie ? "movies" : "series" }, push);
    body.querySelector("[data-cast-all]")?.addEventListener("click", ev => {
      const row = body.querySelector("[data-cast-row]");
      if (row) row.innerHTML = cast.map(p => personCard(p)).join("");
      ev.currentTarget.remove();
    });
    tintDetailPage(heroArt);
    markViewed({ id: d.id, type, title: title(d), poster: d.poster_path || null, year: year(d), rate: d.vote_average || null });
    if (!isMovie) rememberSeries(d);
    const epSlot = body.querySelector("#tv-episodes-slot");
    if (epSlot) {
      const epView = store.get("moov-tv-ep-view", "list") === "grid" ? "grid" : "list";
      const paintEpView = view => {
        epSlot.classList.toggle("is-grid", view === "grid");
        body.querySelectorAll("[data-ep-view]").forEach(b => {
          b.classList.toggle("is-on", b.dataset.epView === view);
          b.setAttribute("aria-pressed", String(b.dataset.epView === view));
        });
      };
      paintEpView(epView);
      body.querySelectorAll("[data-ep-view]").forEach(b => b.addEventListener("click", () => {
        store.set("moov-tv-ep-view", b.dataset.epView);
        paintEpView(b.dataset.epView);
      }));
      let epSeq = 0;
      const loadSeason = async seasonNumber => {
        const seq = ++epSeq;
        epSlot.innerHTML = `<p role="status" style="padding:22px 4px;color:rgba(255,255,255,.7)">Carregando episódios…</p>`;
        try {
          const season = await tmdb(`/tv/${id}/season/${seasonNumber}`);
          if (seq !== epSeq) return;
          const doneNow = watchedEpisodes(id);
          epSlot.innerHTML = (season.episodes || []).map(ep => { const seen = doneNow.has(ep.season_number + ":" + ep.episode_number); const unreleased = !!ep.air_date && ep.air_date > new Date().toISOString().slice(0, 10); return `
            <div class="tv-episode ${seen ? "is-watched" : ""} ${unreleased ? "is-unreleased" : ""}" data-episode-row="${ep.season_number}:${ep.episode_number}"${unreleased ? " data-unreleased=\"1\"" : ""}>
              <div class="tv-ep-thumb">${ep.still_path ? `<img referrerpolicy="no-referrer" loading="lazy" decoding="async" src="${IMG(ep.still_path, "w300")}" alt="">` : `<div class="tv-ep-thumb-fallback" aria-hidden="true">${tvIcon("film",34)}</div>`}<span class="tv-ep-thumb-bar" aria-hidden="true"></span></div>
              <div class="tv-ep-main"><h4>${ep.episode_number}. ${esc(ep.name || ("Episódio " + ep.episode_number))}</h4>
              <p class="tv-ep-overview">${esc(ep.overview || "Sem descrição disponível.")}</p>${unreleased ? `<p class="tv-ep-airdate">${tvIcon("calendar",15)} Estreia em ${esc(fmtDate(ep.air_date))}</p>` : ""}</div>
              <div class="tv-ep-side">
                ${ep.runtime ? `<span class="tv-ep-runtime">${tvIcon("clock",16)}${ep.runtime}min</span>` : ""}
                ${unreleased ? "" : `<div class="tv-ep-actions"><button type="button" class="tv-ep-check ${seen ? "is-on" : ""}" data-ep-toggle="${id}:${ep.season_number}:${ep.episode_number}" aria-pressed="${seen}" aria-label="${seen ? "Desmarcar" : "Marcar"} episódio ${ep.episode_number} como visto" title="${seen ? "Visto" : "Marcar como visto"}">${tvIcon("check",18)}</button></div>`}
              </div>
            </div>`; }).join("") || `<p style="padding:22px 4px;color:rgba(255,255,255,.7)">Sem episódios listados.</p>`;
        } catch { if (seq === epSeq) epSlot.innerHTML = `<p style="padding:22px 4px;color:rgba(255,255,255,.7)">Não foi possível carregar os episódios.</p>`; }
      };
      const seasonSelect = body.querySelector("[data-season-select]");
      seasonSelect?.addEventListener("change", () => loadSeason(seasonSelect.value));
      loadSeason(seasonSelect?.value ?? defaultSeason);
    }
  });
}

/* ---------- pessoa (ator/atriz/equipe) ---------- */
async function personPage(id, push = true) {
  id = validTmdbId(id);
  await go({ name: "person", id, tab: null }, push, async () => {
    if (!id) throw new Error("Pessoa inválida");
    const p = await tmdb(`/person/${id}?append_to_response=combined_credits,images,external_ids`);
    const credits = (p.combined_credits?.cast || []).filter(c => c.poster_path);
    const filmoByKey = new Map();
    for (const c of credits) {
      const key = typeOf(c) + ":" + c.id;
      const prev = filmoByKey.get(key);
      if (!prev) filmoByKey.set(key, { ...c, characters: c.character ? [c.character] : [] });
      else if (c.character && !prev.characters.includes(c.character)) prev.characters.push(c.character);
    }
    const filmography = [...filmoByKey.values()].sort((a, b) =>
      (b.release_date || b.first_air_date || "").localeCompare(a.release_date || a.first_air_date || ""));
    const filmoCard = m => card(m, { typeBadge: true,
      sub: [year(m), m.characters?.length ? "como " + m.characters.join(" / ") : (typeOf(m) === "movie" ? "Filme" : "Série")].filter(Boolean).join(" · ") });
    const crew = (p.combined_credits?.crew || []).filter(c => c.poster_path)
      .sort((a, b) => (b.popularity || 0) - (a.popularity || 0)).slice(0, 14);
    const age = p.birthday ? Math.floor((Date.now() - new Date(p.birthday)) / 31557600000) : null;
    const filmoSeen = filmography.filter(m => isWatched(m.id, typeOf(m))).length;
    const filmoListed = filmography.filter(m => inList(m.id, typeOf(m))).length;
    const filmoPct = filmography.length ? Math.round(filmoSeen / filmography.length * 100) : 0;
    const filmoPrefs = (() => { const v = store.get("moov-tv-filmo-prefs", {}); return { unwatched: v?.unwatched === true, listed: v?.listed === true }; })();
    render(`
      <button type="button" class="tv-back" data-back>${tvIcon("arrow-left",16)} Voltar</button>
      <div class="tv-profile">
        ${p.profile_path ? `<img referrerpolicy="no-referrer" decoding="async" ${imgAttrs(p.profile_path, ["w185", "w342", "w500"], "(max-width:820px) 140px, 220px")} alt="">` : ""}
        <div style="flex:1;min-width:min(520px,100%)">
          <span class="tv-kicker">${esc(p.known_for_department || "Elenco")}</span>
          <h1>${esc(p.name)}</h1>
          ${p.biography ? `<p class="tv-prose" style="padding:10px 0">${esc(p.biography)}</p>` : ""}
          <div class="tv-actions" style="margin-top:16px"><button type="button" class="tv-btn ${isFavPerson(p.id) ? "tv-btn-primary" : "tv-btn-ghost"}" data-fav-person="${p.id}" data-name="${esc(p.name)}" data-profile="${esc(p.profile_path || "")}" data-dept="${esc(p.known_for_department || "")}" aria-pressed="${isFavPerson(p.id)}">${isFavPerson(p.id) ? tvIcon("check")+" Pessoa favorita" : tvIcon("plus")+" Favoritar pessoa"}</button>
            ${p.external_ids?.imdb_id ? `<a class="tv-btn tv-btn-ghost" style="text-decoration:none" href="https://www.imdb.com/name/${validImdbId(p.external_ids.imdb_id)}/" target="_blank" rel="noopener noreferrer" title="Abre em nova guia" aria-label="IMDb (abre em nova guia)">IMDb ${tvIcon("arrow-up-right",16)}</a>` : ""}
            ${safeUrl(p.homepage) ? `<a class="tv-btn tv-btn-ghost" style="text-decoration:none" href="${esc(safeUrl(p.homepage))}" target="_blank" rel="noopener noreferrer" title="Abre em nova guia" aria-label="Site oficial (abre em nova guia)">Site oficial ${tvIcon("arrow-up-right",16)}</a>` : ""}</div>
        </div>
      </div>
      <div id="tv-person-about">${p.place_of_birth || p.birthday || credits.length ? `<div class="tv-msg-wrap" style="padding-top:0">
        ${p.place_of_birth ? `<p>Local de nascimento: ${esc(p.place_of_birth)}</p>` : ""}
        ${p.birthday ? `<p>Nascimento: ${fmtDate(p.birthday)}${age && !p.deathday ? ` (${age} anos)` : ""}</p>` : ""}
        ${p.deathday ? `<p>Falecimento: ${fmtDate(p.deathday)}</p>` : ""}
        ${p.also_known_as?.length ? `<p>Também conhecido como: ${esc(p.also_known_as.slice(0, 4).join(" · "))}</p>` : ""}
        ${credits.length ? `<p>${credits.length} títulos no elenco · ${credits.filter(c => typeOf(c) === "movie").length} filmes · ${credits.filter(c => typeOf(c) === "tv").length} séries · nota média ${(credits.reduce((a, c) => a + (c.vote_average || 0), 0) / credits.length).toFixed(1).replace(".", ",")}</p>` : ""}
        ${p.gender ? `<p>Gênero: ${p.gender === 1 ? "Feminino" : p.gender === 2 ? "Masculino" : "—"}</p>` : ""}
        ${(p.external_ids?.instagram_id || p.external_ids?.twitter_id || p.external_ids?.youtube_id || p.external_ids?.tiktok_id) ? `<h3>REDES SOCIAIS</h3><p>${[["instagram_id", "Instagram", "https://instagram.com/"], ["twitter_id", "Twitter", "https://x.com/"], ["youtube_id", "YouTube", "https://youtube.com/@"], ["tiktok_id", "TikTok", "https://tiktok.com/@"]].filter(([k]) => p.external_ids?.[k]).map(([k, l, u]) => `<a class="tv-chip" style="text-decoration:none" href="${u}${safeId(p.external_ids[k])}" target="_blank" rel="noopener noreferrer" title="Abre em nova guia" aria-label="${l} (abre em nova guia)">${l}</a>`).join(" ")}</p>` : ""}
      </div>` : ""}</div>
      ${crew.length ? rowSection("Trabalhos na equipe", "", crew, { typeBadge: true }) : ""}
      ${(p.images?.profiles || []).length > 1 ? `<section class="tv-section"><div class="tv-section-head"><h2>Fotos</h2></div></section>
        <div class="tv-person-gallery" id="tv-person-photos">${p.images.profiles.slice(0, 12).map((im, i) => `<button type="button" data-lightbox="${esc(IMG(im.file_path, "w780"))}" aria-label="Ampliar foto ${i + 1} de ${Math.min(12, p.images.profiles.length)} de ${esc(p.name || "pessoa")}"><img referrerpolicy="no-referrer" loading="lazy" decoding="async" ${imgAttrs(im.file_path, ["w92", "w185", "w342"], "(max-width:820px) 34vw, 190px")} alt=""></button>`).join("")}</div>` : ""}
      ${filmography.length ? `<section class="tv-section" id="tv-person-filmo"><div class="tv-section-head"><h2>Participações</h2><span class="tv-sr-only" id="tv-filmo-count" aria-live="polite">${filmography.length} títulos</span></div>
        <div class="tv-filmo-progress"><p><strong>${filmoSeen}/${filmography.length}</strong> vistos (${filmoPct}%)${filmoListed ? ` · <strong>${filmoListed}</strong> na Minha lista` : ""}</p>
        <div class="tv-progress" role="progressbar" aria-label="Progresso nesta filmografia" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${filmoPct}" aria-valuetext="${filmoSeen} de ${filmography.length} títulos vistos"><div class="tv-progress-fill" style="width:${filmoPct}%"></div></div></div>
        <div class="tv-filmo-tools">
          <div class="tv-chips" id="tv-filmo-tabs" role="radiogroup" aria-label="Tipo de participação">${[["all","Tudo"],["movie","Filmes"],["tv","Séries"]].map(([v,l],i) => `<button type="button" role="radio" class="tv-chip ${i===0?"is-active":""}" data-filmo="${v}" aria-checked="${i===0}" tabindex="${i===0?"0":"-1"}">${l}</button>`).join("")}</div>
          <div class="tv-searchbox">${ICON_SEARCH}<input id="tv-filmo-q" type="search" maxlength="120" placeholder="Buscar título ou personagem" aria-label="Buscar na filmografia" autocomplete="off" enterkeyhint="search"></div>
          <details class="tv-disclose tv-tool-disclose"><summary>Filtros</summary><div class="tv-disclose-body">
          <button type="button" class="tv-chip ${filmoPrefs.unwatched ? "is-on" : ""}" data-filmo-unwatched aria-pressed="${filmoPrefs.unwatched}">Só não vistos</button>
          <button type="button" class="tv-chip ${filmoPrefs.listed ? "is-on" : ""}" data-filmo-listed aria-pressed="${filmoPrefs.listed}">Na minha lista</button>
          <select id="tv-filmo-sort" aria-label="Ordenar filmografia">
            <option value="newest">Mais recentes</option>
            <option value="popularity">Mais populares</option>
            <option value="oldest">Mais antigos</option>
            <option value="rating">Melhor nota</option>
            <option value="az">Nome (A–Z)</option>
          </select></div></details>
        </div></section>
        <div class="tv-grid" id="tv-filmo-grid">${filmography.map(filmoCard).join("")}</div>` : ""}
    `, { name: "person", id, tab: "search" }, push);
    const filmoState = { tab: "all", q: "", sort: "newest", unwatched: filmoPrefs.unwatched, listed: filmoPrefs.listed };
    const norm = v => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const paintFilmo = () => {
      const q = norm(filmoState.q.trim());
      const view = filmography.filter(m =>
        (filmoState.tab === "all" || typeOf(m) === filmoState.tab) &&
        (!filmoState.unwatched || !isWatched(m.id, typeOf(m))) &&
        (!filmoState.listed || inList(m.id, typeOf(m))) &&
        (!q || norm(title(m)).includes(q) || norm((m.characters || []).join(" ")).includes(q)));
      view.sort((a, b) => {
        const da = a.release_date || a.first_air_date || "", db = b.release_date || b.first_air_date || "";
        if (filmoState.sort === "oldest") return (da || "9999").localeCompare(db || "9999");
        if (filmoState.sort === "popularity") return (b.popularity || 0) - (a.popularity || 0);
        if (filmoState.sort === "rating") return (b.vote_average || 0) - (a.vote_average || 0) || (b.vote_count || 0) - (a.vote_count || 0);
        if (filmoState.sort === "az") return title(a).localeCompare(title(b), "pt-BR");
        return db.localeCompare(da);
      });
      const grid = body.querySelector("#tv-filmo-grid");
      if (grid) grid.innerHTML = view.length ? view.map(filmoCard).join("")
        : `<div class="tv-empty" style="grid-column:1/-1"><h2>Nada encontrado</h2><p>Tente outro título ou personagem, ou desmarque os filtros “Só não vistos” e “Na minha lista”.</p></div>`;
      const count = body.querySelector("#tv-filmo-count");
      if (count) count.textContent = view.length === filmography.length
        ? `${view.length} títulos` : `${view.length} de ${filmography.length} títulos`;
    };
    body.querySelector("#tv-filmo-tabs")?.addEventListener("click", e => {
      const b = e.target.closest("[data-filmo]"); if (!b) return;
      filmoState.tab = b.dataset.filmo;
      body.querySelectorAll("[data-filmo]").forEach(x => {
        x.classList.toggle("is-active", x === b);
        x.setAttribute("aria-checked", String(x === b));
        x.tabIndex = x === b ? 0 : -1;
      });
      paintFilmo();
    });
    const bindFilmoToggle = (sel, key) => body.querySelector(sel)?.addEventListener("click", e => {
      filmoState[key] = !filmoState[key];
      e.currentTarget.classList.toggle("is-on", filmoState[key]);
      e.currentTarget.setAttribute("aria-pressed", String(filmoState[key]));
      store.set("moov-tv-filmo-prefs", { unwatched: filmoState.unwatched, listed: filmoState.listed });
      paintFilmo();
    });
    bindFilmoToggle("[data-filmo-unwatched]", "unwatched");
    bindFilmoToggle("[data-filmo-listed]", "listed");
    if (filmoState.unwatched || filmoState.listed) paintFilmo();
    body.querySelector("#tv-filmo-q")?.addEventListener("input", e => { filmoState.q = e.target.value; paintFilmo(); });
    body.querySelector("#tv-filmo-sort")?.addEventListener("change", e => { filmoState.sort = e.target.value; paintFilmo(); });
  });
}

function applyEpisodeFilter() {
  const input = body?.querySelector("#tv-ep-q");
  const toggle = body?.querySelector("[data-ep-unwatched]");
  if (!toggle && !input) return;
  const onlyUnwatched = toggle ? toggle.getAttribute("aria-pressed") === "true" : epOnlyUnwatched();
  const norm = v => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const q = norm(input?.value);
  let loaded = 0, visible = 0;
  for (const slot of body.querySelectorAll(".tv-episodes[data-loaded]")) {
    const rows = [...slot.querySelectorAll(".tv-episode")];
    let slotVisible = 0;
    for (const row of rows) {
      loaded++;
      const show = (!onlyUnwatched || !row.classList.contains("is-watched")) &&
        (!q || norm(row.dataset.epSearch).includes(q));
      row.classList.toggle("is-ep-hidden", !show);
      if (show) { visible++; slotVisible++; }
    }
    let empty = slot.querySelector(".tv-ep-empty-filter");
    if (rows.length && !slotVisible && (onlyUnwatched || q)) {
      if (!empty) { empty = document.createElement("p"); empty.className = "tv-ep-empty-filter"; slot.appendChild(empty); }
      empty.textContent = q
        ? "Nenhum episódio desta temporada combina com a busca. Limpe a busca para ver todos."
        : "Você já viu todos os episódios desta temporada. Desmarque “Só não vistos” para ver todos.";
      empty.hidden = false;
    } else if (empty) empty.hidden = true;
  }
  const count = body.querySelector("#tv-ep-filter-count");
  if (count) count.textContent = loaded && (onlyUnwatched || q)
    ? `Mostrando ${visible} de ${loaded} episódio(s) aberto(s)` : "";
}
function syncEpisodeSpoiler(epRow) {
  if (!epRow) return;
  const hidden = spoilerFree() && !epRow.classList.contains("is-watched");
  epRow.classList.toggle("is-spoiler-hidden", hidden);
  const overview = epRow.querySelector(".tv-ep-overview");
  if (!overview) return;
  if (hidden) overview.setAttribute("aria-hidden", "true"); else overview.removeAttribute("aria-hidden");
  let reveal = epRow.querySelector("[data-spoiler-reveal]");
  if (hidden && !reveal) {
    reveal = document.createElement("button");
    reveal.type = "button"; reveal.className = "tv-chip tv-spoiler-reveal";
    reveal.dataset.spoilerReveal = ""; reveal.textContent = "Mostrar sinopse";
    overview.after(reveal);
  } else if (!hidden && reveal) reveal.remove();
}
function refreshSeasonProgress(showId, season, set) {
  for (const wrap of body?.querySelectorAll(".tv-season[data-season]") || []) {
    const wrapSeason = Number(wrap.dataset.season);
    const total = Number(wrap.dataset.seasonTotal) || 0;
    const done = Math.min([...set].filter(k => Number(k.split(":")[0]) === wrapSeason).length, total);
    const pct = total ? Math.round(done / total * 100) : 0;
    const count = wrap.querySelector("[data-season-count]");
    if (count) count.textContent = `${done}/${total} vistos`;
    const bar = wrap.querySelector("[data-season-bar]");
    if (bar) { bar.setAttribute("aria-valuenow", String(pct)); bar.setAttribute("aria-valuetext", `${done} de ${total} episódios vistos`); bar.firstElementChild.style.width = pct + "%"; }
    const mark = wrap.querySelector("[data-season-mark]");
    if (mark) mark.textContent = total && done >= total ? "Desmarcar temporada" : "Marcar temporada como vista";
  }
  const wraps = [...(body?.querySelectorAll(".tv-season[data-season]") || [])].filter(w => Number(w.dataset.season) > 0);
  const totalAll = wraps.reduce((a, w) => a + (Number(w.dataset.seasonTotal) || 0), 0);
  if (!totalAll) return;
  const doneAll = wraps.reduce((a, w) => a + Math.min(
    [...set].filter(k => Number(k.split(":")[0]) === Number(w.dataset.season)).length,
    Number(w.dataset.seasonTotal) || 0), 0);
  const pctAll = Math.round(doneAll / totalAll * 100);
  const text = body.querySelector("[data-series-progress-text]");
  if (text) text.textContent = `${doneAll} de ${totalAll} episódios vistos (${pctAll}%)`;
  const barAll = body.querySelector("[data-series-progress-bar]");
  if (barAll) { barAll.setAttribute("aria-valuenow", String(pctAll)); barAll.setAttribute("aria-valuetext", `${doneAll} de ${totalAll} episódios vistos`); barAll.firstElementChild.style.width = pctAll + "%"; }
  const seriesMark = body.querySelector("[data-series-mark]");
  if (seriesMark) { const allDone = doneAll >= totalAll; seriesMark.textContent = allDone ? "Desmarcar série inteira" : "Marcar série inteira como vista"; seriesMark.setAttribute("aria-pressed", String(allDone)); }
  const row = body.querySelector(".tv-continue-row");
  if (row) {
    let next = null;
    for (const w of [...wraps].sort((a, b) => Number(a.dataset.season) - Number(b.dataset.season))) {
      const sn = Number(w.dataset.season), tot = Number(w.dataset.seasonTotal) || 0;
      for (let ep = 1; ep <= tot; ep++) if (!set.has(sn + ":" + ep)) { next = { season: sn, episode: ep }; break; }
      if (next) break;
    }
    row.innerHTML = next
      ? `<button type="button" class="tv-btn tv-btn-primary" data-continue-series="${next.season}:${next.episode}">${tvIcon("play",16)} Continuar · T${next.season} E${next.episode}</button>`
      : `<small>Série concluída.</small>`;
  }
}


/* ---------- agenda de estreias ---------- */
/* ---------- Canais e Eventos (API pública de catálogo/EPG/agenda) ----------
   Somente metadados: nome, logo/poster, descrição, categoria, EPG e
   horários. Campos de reprodução vindos da API são descartados na
   leitura e nunca chegam à tela. */
const RDC_API = "https://api.reidoscanais.love";
const rdcCache = new Map();
const rdcInflight = new Map();
const RDC_TTL = 5 * 60 * 1000; // a grade é atualizada a cada 5 minutos na origem
const RDC_PAGE_SIZE = 48;
let rdcPageSeq = 0;
async function rdc(path, force = false) {
  const hit = rdcCache.get(path);
  if (!force && hit && Date.now() - hit.at < RDC_TTL) return hit.data;
  if (rdcInflight.has(path)) return rdcInflight.get(path);
  const request = (async () => {
    let lastError = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), 15000) : null;
      try {
        const r = await fetch(RDC_API + path, {
          signal: controller?.signal, credentials: "omit", referrerPolicy: "no-referrer",
          headers: { Accept: "application/json" }
        });
        if (!r.ok) { const error = new Error("API indisponível"); error.status = r.status; throw error; }
        const declared = Number(r.headers?.get?.("content-length")) || 0;
        if (declared > 8 * 1024 * 1024) { const e = new Error("Resposta grande demais"); e.noRetry = true; throw e; }
        let text = "";
        if (r.body?.getReader) {
          const reader = r.body.getReader(), decoder = new TextDecoder();
          let size = 0;
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value?.byteLength || 0;
            if (size > 8 * 1024 * 1024) {
              await reader.cancel().catch(() => {});
              const e = new Error("Resposta grande demais"); e.noRetry = true; throw e;
            }
            text += decoder.decode(value, { stream: true });
          }
          text += decoder.decode();
        } else {
          text = await r.text();
          if (text.length > 8 * 1024 * 1024) { const e = new Error("Resposta grande demais"); e.noRetry = true; throw e; }
        }
        let json;
        try { json = JSON.parse(text); }
        catch { const e = new Error("Resposta inesperada da API"); e.noRetry = true; throw e; }
        if (!json || json.success !== true || !("data" in json)) { const e = new Error("Resposta inesperada da API"); e.noRetry = true; throw e; }
        /* Sanitiza ANTES de guardar: o cache nunca retém campos de
           reprodução nem qualquer campo fora dos metadados usados. */
        const clean = rdcSanitize(path, json.data);
        rdcCache.set(path, { at: Date.now(), data: clean });
        while (rdcCache.size > 80) rdcCache.delete(rdcCache.keys().next().value);
        return clean;
      } catch (error) {
        lastError = error;
        const status = Number(error?.status) || 0;
        if (attempt === 1 || error?.noRetry || (status >= 400 && status < 500)) break;
        await new Promise(resolve => setTimeout(resolve, 600));
      } finally { if (timer) clearTimeout(timer); }
    }
    throw lastError || new Error("API indisponível");
  })();
  rdcInflight.set(path, request);
  try { return await request; } finally { rdcInflight.delete(path); }
}
const rdcNorm = v => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const rdcText = (v, max = 600) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const rdcTs = v => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 946684800 && n <= 4102444800 ? Math.floor(n) : 0;
};
const rdcProgram = p => {
  if (!p || typeof p !== "object") return null;
  const start = rdcTs(p.start_time);
  let end = rdcTs(p.end_time);
  if (start && end && end <= start) end = 0;
  return {
    title: rdcText(p.title, 180), description: rdcText(p.description, 600),
    formatted: rdcText(p.formatted_time, 120), start, end,
    image: safeUrl(p.image)
  };
};
const rdcSchedule = c => {
  const raw = [];
  const add = value => {
    if (Array.isArray(value)) raw.push(...value.slice(0, 300));
    else if (value && typeof value === "object") raw.push(value);
  };
  add(c?.epg?.schedule); add(c?.epg?.programs); add(c?.epg?.items); add(c?.epg?.list);
  add(c?.schedule); add(c?.programs); add(c?.programming);
  add(c?.epg?.current); add(c?.epg?.next);
  const seen = new Set(), out = [];
  for (const item of raw) {
    const program = rdcProgram(item);
    if (!program?.title) continue;
    const key = [program.start, program.end, rdcNorm(program.title)].join("|");
    if (seen.has(key)) continue;
    seen.add(key); out.push(program);
  }
  return out.sort((a, b) => (a.start || Infinity) - (b.start || Infinity) ||
    (a.end || Infinity) - (b.end || Infinity)).slice(0, 300);
};
const rdcChannel = c => {
  const schedule = rdcSchedule(c);
  const apiCurrent = rdcProgram(c?.epg?.current);
  const apiNext = rdcProgram(c?.epg?.next);
  const now = Date.now() / 1000;
  const timedCurrent = schedule.find(p => p.start && p.start <= now && (!p.end || p.end > now));
  const current = timedCurrent ||
    (apiCurrent && (!apiCurrent.end || apiCurrent.end > now) &&
      (!apiCurrent.start || apiCurrent.start <= now) ? apiCurrent : null);
  const next = schedule.find(p => p !== current && p.start > now) ||
    (apiNext && apiNext !== current && (!apiNext.start || apiNext.start > now) ? apiNext : null);
  return {
    id: rdcText(c?.id, 80), name: rdcText(c?.name, 120) || "Canal sem nome",
    description: rdcText(c?.description, 900), logo: safeUrl(c?.logo_url),
    category: rdcText(c?.category, 80) || "Outros",
    current, next, schedule
  };
};
const rdcTeam = t => t && typeof t === "object"
  ? { name: rdcText(t.name, 80), logo: safeUrl(t.logo) } : null;
const rdcEvent = e => ({
  id: rdcText(e?.id, 120), title: rdcText(e?.title, 180) || "Evento sem título",
  description: rdcText(e?.description, 900), poster: safeUrl(e?.poster),
  category: rdcText(e?.category, 80) || "Outros",
  competition: rdcText(e?.competition, 140),
  home: rdcTeam(e?.teams?.home), away: rdcTeam(e?.teams?.away),
  start: rdcTs(e?.start_timestamp),
  status: ["live", "upcoming", "finished"].includes(e?.status) ? e.status : "upcoming",
  popular: e?.popular === true
});
const rdcList = (raw, map, keyOf) => {
  const seen = new Set(), out = [];
  for (const item of (Array.isArray(raw) ? raw.slice(0, 1500) : [])) {
    const value = map(item), key = keyOf(value);
    if (!key || seen.has(key)) continue;
    seen.add(key); out.push(value);
  }
  return out;
};
const rdcCategories = (raw, items) => {
  const seen = new Set(), out = [];
  const add = name => {
    const clean = rdcText(name, 80), key = rdcNorm(clean);
    if (clean && key && !seen.has(key) && out.length < 80) { seen.add(key); out.push(clean); }
  };
  (Array.isArray(raw) ? raw.slice(0, 200) : []).forEach(c => add(c?.name ?? c));
  if (!out.length) items.forEach(item => add(item.category));
  return out.sort((a, b) => a.localeCompare(b, "pt-BR"));
};
/* Único ponto de entrada dos dados de Canais/Eventos: só metadados
   sanitizados saem daqui; caminho desconhecido é descartado. */
const rdcSanitize = (path, data) => {
  if (path === "/channels") return rdcList(data, rdcChannel, c => rdcNorm(c.id));
  if (path === "/sports") return rdcList(data, rdcEvent, e => rdcNorm(e.id));
  if (path === "/channels/categories" || path === "/sports/categories")
    return (Array.isArray(data) ? data : []).slice(0, 200)
      .map(c => rdcText(c?.name ?? c, 80)).filter(Boolean);
  if (path.startsWith("/channels/")) return rdcChannel(data);
  if (path.startsWith("/sports/")) return rdcEvent(data);
  return null;
};
const rdcClock = ts => ts ? new Date(ts * 1000).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "";
const rdcWhen = ts => {
  if (!ts) return "Horário a confirmar";
  const d = new Date(ts * 1000), now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const tomorrow = new Date(now); tomorrow.setDate(now.getDate() + 1);
  const day = sameDay ? "Hoje" : d.toDateString() === tomorrow.toDateString() ? "Amanhã"
    : d.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "short" });
  return `${day} · ${rdcClock(ts)}`;
};
const rdcProgress = p => {
  if (!p?.start || !p?.end || p.end <= p.start) return null;
  const now = Date.now() / 1000;
  return Math.max(0, Math.min(100, Math.round((now - p.start) / (p.end - p.start) * 100)));
};
const likedChannelIds = () => {
  const list = store.get("moov-tv-liked-channels", []);
  return Array.isArray(list) ? [...new Set(list.map(v => cleanMsgText(v, 80)).filter(Boolean))].slice(0, 300) : [];
};
const isLikedChannel = id => likedChannelIds().includes(String(id));
function toggleLikedChannel(id) {
  const clean = cleanMsgText(id, 80);
  if (!clean) return false;
  const list = likedChannelIds();
  const i = list.indexOf(clean);
  if (i >= 0) list.splice(i, 1); else list.unshift(clean);
  store.set("moov-tv-liked-channels", list.slice(0, 300));
  return i < 0;
}
const rdcInitials = name => {
  const words = rdcText(name, 80).split(/\s+/).filter(Boolean);
  if (!words.length) return "TV";
  return words.slice(0, 2).map(w => [...w][0]).join("").toUpperCase();
};
const rdcLogoArea = (c, cls = "tv-channel-logo-area") => c.logo
  ? `<span class="${cls}"><img data-rdc-img="logo-area" src="${esc(c.logo)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"></span>`
  : `<span class="${cls}"><span class="tv-channel-logo-fallback">${esc(rdcInitials(c.name))}</span></span>`;
function channelCard(c) {
  const liked = isLikedChannel(c.id);
  const now = c.current?.title || "Programação não informada";
  return `<button type="button" class="tv-channel-card" data-rdc-channel="${esc(c.id)}"
      aria-label="Abrir ${esc(c.name)}. Agora: ${esc(now)}${liked ? ". Curtido" : ""}">
    ${rdcLogoArea(c)}
    ${liked ? `<span class="tv-channel-liked" aria-hidden="true">${tvIcon("heart", 16)}</span>` : ""}
    <span class="tv-channel-card-body">
      <span class="tv-channel-name">${esc(c.name)}</span>
      <span class="tv-channel-now"><b>Agora:</b> ${esc(now)}</span>
    </span>
  </button>`;
}
const rdcSearchRow = ({ label, query }) => `<div class="tv-live-search-row">
  <label class="tv-searchbox tv-live-search">${ICON_SEARCH}
    <input type="search" maxlength="120" value="${esc(query)}" placeholder="Buscar" autocomplete="off"
      autocapitalize="none" spellcheck="false" enterkeyhint="search" aria-label="${esc(label)}" data-rdc-q>
    <button type="button" data-rdc-search-btn aria-label="Buscar">${tvIcon("search", 18)}</button>
  </label>
  <button type="button" class="tv-live-refresh" data-rdc-refresh aria-label="Atualizar">${tvIcon("refresh", 18)}</button>
</div>`;
function rdcWireSearch(onChange, onRefresh) {
  const q = body.querySelector("[data-rdc-q]");
  let timer = null;
  q?.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => onChange(q.value), 120);
  });
  body.querySelector("[data-rdc-search-btn]")?.addEventListener("click", () => {
    clearTimeout(timer); onChange(q?.value || ""); q?.focus();
  });
  const refresh = body.querySelector("[data-rdc-refresh]");
  refresh?.addEventListener("click", async () => {
    if (refresh.disabled) return;
    refresh.disabled = true;
    refresh.setAttribute("aria-busy", "true");
    try { await onRefresh(); }
    finally {
      if (refresh.isConnected) {
        refresh.disabled = false;
        refresh.removeAttribute("aria-busy");
      }
    }
  });
}
async function channelsPage(push = true, force = false, saved = null) {
  const seq = ++rdcPageSeq;
  await go({ name: "channels", tab: "channels" }, push, async () => {
    const [rawChannels, rawCategories] = await Promise.all([
      rdc("/channels", force), rdc("/channels/categories", force).catch(() => [])
    ]);
    if (seq !== rdcPageSeq || currentRoute.name !== "channels") return;
    const channels = [...(Array.isArray(rawChannels) ? rawChannels : [])]
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    const categories = rdcCategories(rawCategories, channels);
    const state = { q: "", limits: {}, ...(saved || {}) };
    render(`<div class="tv-live-page">
      <div class="tv-live-head"><h1>TV ao Vivo</h1></div>
      ${rdcSearchRow({ label: "Buscar canais", query: state.q })}
      <div data-rdc-results></div>
    </div>`, { name: "channels", tab: "channels" }, false);
    const results = body.querySelector("[data-rdc-results]");
    const paint = () => {
      const q = rdcNorm(state.q);
      const visible = channels.filter(c => !q ||
        rdcNorm([c.name, c.category, c.description, c.current?.title, c.next?.title].join(" ")).includes(q));
      const liked = visible.filter(c => isLikedChannel(c.id));
      const sections = [];
      const section = (key, title, items, likedGrid = false) => {
        if (!items.length) return;
        const limit = Math.max(RDC_PAGE_SIZE, Number(state.limits[key]) || RDC_PAGE_SIZE);
        const shown = items.slice(0, limit), remaining = items.length - shown.length;
        sections.push(`<section class="tv-live-section" data-rdc-section="${esc(key)}">
          <div class="tv-live-section-head"><h2 tabindex="-1">${esc(title)}</h2></div>
          <div class="tv-channel-grid${likedGrid ? " is-liked" : ""}">${shown.map(channelCard).join("")}</div>
          ${remaining ? `<div class="tv-live-more"><button type="button" data-rdc-more="${esc(key)}" aria-label="Mostrar mais em ${esc(title)}">Mostrar mais</button></div>` : ""}
        </section>`);
      };
      section("liked", "Curtidos", liked, true);
      for (const category of categories)
        section("cat:" + rdcNorm(category), category,
          visible.filter(c => rdcNorm(c.category) === rdcNorm(category)));
      const known = new Set(categories.map(rdcNorm));
      section("others", "Outros canais",
        visible.filter(c => !known.has(rdcNorm(c.category))));
      results.innerHTML = `<span class="tv-sr-only" aria-live="polite">${visible.length} ${visible.length === 1 ? "canal encontrado" : "canais encontrados"}</span>` +
        (sections.length ? sections.join("")
        : `<div class="tv-live-empty"><h2>Nenhum canal encontrado</h2><p>Tente outro termo de busca.</p></div>`);
    };
    results.addEventListener("click", e => {
      const more = e.target.closest("[data-rdc-more]");
      if (!more) return;
      const key = more.dataset.rdcMore;
      state.limits[key] = (Number(state.limits[key]) || RDC_PAGE_SIZE) + RDC_PAGE_SIZE;
      paint();
      const section = [...results.querySelectorAll("[data-rdc-section]")]
        .find(el => el.dataset.rdcSection === key);
      (section?.querySelector("[data-rdc-more]") ||
        section?.querySelector("h2"))?.focus();
    });
    rdcWireSearch(q => { state.q = q; state.limits = {}; paint(); },
      () => channelsPage(false, true, { ...state }));
    paint();
  });
}
const rdcProgramState = p => {
  const now = Date.now() / 1000;
  if (!p.start && !p.end) return ["unknown", "Sem horário"];
  if (p.end && p.end <= now) return ["past", "Passado"];
  if (p.start && p.start > now) return ["next", "A seguir"];
  return ["now", "Agora"];
};
const rdcProgramCard = (label, p, channel) => {
  if (!p) return `<article class="tv-program-card">
    <div class="tv-program-media is-logo">${channel.logo ? `<img data-rdc-img="logo-area" src="${esc(channel.logo)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : `<span class="tv-channel-logo-fallback">${esc(rdcInitials(channel.name))}</span>`}
      <span class="tv-program-badge">${esc(label)}</span></div>
    <div class="tv-program-body"><h3>Programação não informada</h3>
      <span class="tv-program-time">Horário a confirmar</span></div></article>`;
  const progress = rdcProgress(p);
  const media = p.image
    ? `<div class="tv-program-media"><img data-rdc-img="banner" src="${esc(p.image)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"><span class="tv-program-badge${label === "AGORA" ? " is-now" : ""}">${esc(label)}</span></div>`
    : `<div class="tv-program-media is-logo">${channel.logo ? `<img data-rdc-img="logo-area" src="${esc(channel.logo)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : `<span class="tv-channel-logo-fallback">${esc(rdcInitials(channel.name))}</span>`}<span class="tv-program-badge${label === "AGORA" ? " is-now" : ""}">${esc(label)}</span></div>`;
  return `<article class="tv-program-card">${media}
    <div class="tv-program-body"><h3>${esc(p.title || "Programa sem título")}</h3>
      <span class="tv-program-time">${esc(rdcClock(p.start))}${p.end ? " até " + esc(rdcClock(p.end)) : ""}</span>
      ${progress != null && label === "AGORA" ? `<div class="tv-bar-track" role="progressbar" aria-label="Progresso do programa atual" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress}" aria-valuetext="${progress}% do programa" style="margin-top:12px"><i style="width:${progress}%"></i></div>` : ""}
      ${p.description ? `<p>${esc(p.description)}</p>` : ""}
    </div></article>`;
};
async function channelDetailPage(id, push = true) {
  const cleanId = cleanMsgText(id, 80);
  const seq = ++rdcPageSeq;
  await go({ name: "channel", tab: "channels", id: cleanId }, push, async () => {
    const [rawDetail, rawChannels] = await Promise.all([
      rdc("/channels/" + encodeURIComponent(cleanId)),
      rdc("/channels").catch(() => [])
    ]);
    if (seq !== rdcPageSeq || currentRoute.name !== "channel") return;
    const channel = rawDetail && typeof rawDetail === "object" ? rawDetail : rdcChannel(null);
    if (!channel.id) channel.id = cleanId;
    const all = Array.isArray(rawChannels) ? rawChannels : [];
    const recommended = all.filter(c => c.id !== channel.id &&
      rdcNorm(c.category) === rdcNorm(channel.category)).slice(0, 9);
    const current = channel.current;
    const hero = current?.image
      ? `<div class="tv-live-hero"><img data-rdc-img="banner" src="${esc(current.image)}" alt="" decoding="async" referrerpolicy="no-referrer"><span class="tv-live-hero-shade"></span></div>`
      : `<div class="tv-live-hero is-logo">${channel.logo
          ? `<img data-rdc-img="logo-area" src="${esc(channel.logo)}" alt="" decoding="async" referrerpolicy="no-referrer">`
          : `<span class="tv-channel-logo-fallback">${esc(rdcInitials(channel.name))}</span>`}</div>`;
    const schedule = channel.schedule;
    const scheduleHtml = schedule.length ? schedule.map(p => {
      const [state, label] = rdcProgramState(p);
      return `<article class="tv-schedule-item is-${state}">
        <div class="tv-schedule-time">${esc(rdcClock(p.start) || "—")}${p.end ? `<br>até ${esc(rdcClock(p.end))}` : ""}</div>
        <span class="tv-schedule-dot" aria-hidden="true"></span>
        <div><h3>${esc(p.title || "Programa sem título")}</h3>
          ${p.description ? `<p>${esc(p.description)}</p>` : ""}
          ${p.formatted ? `<p>${esc(p.formatted)}</p>` : ""}
          ${p.image ? `<span class="tv-schedule-state" style="display:inline-block;margin-top:9px">${esc(label)}</span>` : ""}</div>
        ${p.image ? `<img data-rdc-img="banner" src="${esc(p.image)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : `<span class="tv-schedule-state">${esc(label)}</span>`}
      </article>`;
    }).join("") : `<div class="tv-live-empty"><p>Programação indisponível para este canal.</p></div>`;
    const liked = isLikedChannel(channel.id);
    render(`<div class="tv-live-detail">
      <div class="tv-live-detail-top">
        <button type="button" class="tv-live-back" data-back aria-label="Voltar">${tvIcon("arrow-left", 18)}</button>
        <h1>${esc(channel.name)}</h1>
        ${current ? `<span class="tv-live-pill"><i></i>AO VIVO</span>` : ""}
      </div>
      ${hero}
      <section class="tv-live-info-card">
        <h2>${esc(current?.title || channel.name)}</h2>
        <p>${esc(current?.description || channel.description || "Descrição indisponível.")}</p>
        ${current ? `<div class="tv-live-meta"><span>${esc(rdcClock(current.start))}${current.end ? " – " + esc(rdcClock(current.end)) : ""}</span><span>${esc(channel.category)}</span></div>` : ""}
      </section>
      <section class="tv-live-info-card tv-channel-profile">
        <span class="tv-channel-profile-logo">${channel.logo
          ? `<img data-rdc-img="logo-area" src="${esc(channel.logo)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
          : `<span class="tv-channel-logo-fallback">${esc(rdcInitials(channel.name))}</span>`}</span>
        <div><h2>${esc(channel.name)}</h2>
          <p class="tv-live-category-label">${esc(channel.category)}</p>
          ${channel.description ? `<details class="tv-inline-disclose"><summary>Sobre o canal</summary><div class="tv-inline-body"><p>${esc(channel.description)}</p></div></details>` : ""}</div>
        <button type="button" class="tv-like-btn${liked ? " is-liked" : ""}" data-rdc-like="${esc(channel.id)}" aria-pressed="${liked}">
          ${tvIcon("heart", 16)} <span>${liked ? "Curtido" : "Curtir"}</span></button>
      </section>
      <div class="tv-now-next">
        ${rdcProgramCard("AGORA", current, channel)}
        ${rdcProgramCard("A SEGUIR", channel.next, channel)}
      </div>
      <section class="tv-schedule-card">
        <div class="tv-schedule-head"><h2>Programação</h2><span>${schedule.length} ${schedule.length === 1 ? "ITEM" : "ITENS"}</span></div>
        <div class="tv-schedule-list">${scheduleHtml}</div>
      </section>
      ${recommended.length ? `<section class="tv-live-section tv-recommended">
        <div class="tv-live-section-head"><h2>Recomendados</h2></div>
        <div class="tv-channel-grid">${recommended.map(channelCard).join("")}</div></section>` : ""}
    </div>`, { name: "channel", tab: "channels", id: cleanId }, false);
    body.querySelector("[data-rdc-like]")?.addEventListener("click", e => {
      const nowLiked = toggleLikedChannel(channel.id);
      e.currentTarget.classList.toggle("is-liked", nowLiked);
      e.currentTarget.setAttribute("aria-pressed", String(nowLiked));
      e.currentTarget.querySelector("span").textContent = nowLiked ? "Curtido" : "Curtir";
      toast(nowLiked ? "Canal adicionado aos Curtidos" : "Canal removido dos Curtidos");
    });
  });
}
const RDC_STATUS = { live: "Ao Vivo", upcoming: "Em Breve", finished: "Finalizados" };
const rdcTeamShield = team => `<span class="tv-team-shield">${team?.logo
  ? `<img data-rdc-img="team" src="${esc(team.logo)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
  : `<span class="tv-team-initials">${esc(rdcInitials(team?.name || "Time"))}</span>`}</span>`;
const rdcEventTeams = e => {
  if (e.home?.name || e.away?.name) return [e.home, e.away];
  const parts = e.title.split(/\s+x\s+/i).map(v => v.trim()).filter(Boolean);
  return parts.length >= 2
    ? [{ name: parts[0], logo: "" }, { name: parts.slice(1).join(" x "), logo: "" }]
    : [{ name: e.title, logo: "" }, null];
};
function eventCard(e) {
  const [home, away] = rdcEventTeams(e);
  const when = rdcWhen(e.start).split(" · ");
  const center = e.status === "live"
    ? `<strong class="is-live">Ao Vivo</strong><small>${esc(rdcClock(e.start))}</small>`
    : `<small>${esc(when[0] || "")}</small><strong>${esc(rdcClock(e.start) || "—")}</strong>`;
  return `<button type="button" class="tv-event-card${e.status === "live" ? " is-live" : ""}" data-rdc-event="${esc(e.id)}"
      aria-label="Abrir ${esc(e.title)}, ${esc(RDC_STATUS[e.status])}, ${esc(rdcWhen(e.start))}">
    <span class="tv-event-top">
      <span class="tv-event-status is-${esc(e.status)}">${esc(e.status === "finished" ? "Finalizado" : RDC_STATUS[e.status])}</span>
      <span class="tv-event-competition">${esc(e.competition || e.category)}</span>
    </span>
    <span class="tv-event-match">
      <span class="tv-event-team">${rdcTeamShield(home)}<strong>${esc(home?.name || "A definir")}</strong></span>
      <span class="tv-event-center">${center}</span>
      <span class="tv-event-team">${rdcTeamShield(away)}<strong>${esc(away?.name || "A definir")}</strong></span>
    </span>
    <span class="tv-event-category">${esc(e.category)}${e.popular ? " · Destaque" : ""}</span>
  </button>`;
}
async function eventsPage(push = true, force = false, saved = null) {
  const seq = ++rdcPageSeq;
  await go({ name: "events", tab: "events" }, push, async () => {
    const [rawEvents, rawCategories] = await Promise.all([
      rdc("/sports", force), rdc("/sports/categories", force).catch(() => [])
    ]);
    if (seq !== rdcPageSeq || currentRoute.name !== "events") return;
    const order = { live: 0, upcoming: 1, finished: 2 };
    const events = [...(Array.isArray(rawEvents) ? rawEvents : [])]
      .sort((a, b) => order[a.status] - order[b.status] ||
        (a.status === "finished" ? (b.start || 0) - (a.start || 0)
          : (a.start || Infinity) - (b.start || Infinity)));
    const categories = rdcCategories(rawCategories, events);
    const state = { q: "", category: "", liveOnly: false, limits: {}, ...(saved || {}) };
    state.category = categories.find(c => rdcNorm(c) === rdcNorm(state.category)) || "";
    render(`<div class="tv-live-page">
      <div class="tv-live-head"><h1>Esportes ao Vivo</h1></div>
      ${rdcSearchRow({ label: "Buscar eventos", query: state.q })}
      <div class="tv-live-tools">
        <select class="tv-live-category" data-rdc-category aria-label="Categoria do evento">
          <option value="">Todos</option>
          ${categories.map(c => `<option value="${esc(c)}"${state.category === c ? " selected" : ""}>${esc(c)}</option>`).join("")}
        </select>
        <button type="button" class="tv-live-only${state.liveOnly ? " is-active" : ""}" data-rdc-live-only aria-pressed="${state.liveOnly}"><i></i>Ao Vivo</button>
      </div>
      <div data-rdc-results></div>
    </div>`, { name: "events", tab: "events" }, false);
    const results = body.querySelector("[data-rdc-results]");
    const paint = () => {
      const q = rdcNorm(state.q);
      const visible = events.filter(e =>
        (!state.category || rdcNorm(e.category) === rdcNorm(state.category)) &&
        (!state.liveOnly || e.status === "live") &&
        (!q || rdcNorm([e.title, e.category, e.competition, e.description,
          e.home?.name, e.away?.name].join(" ")).includes(q)));
      const sections = ["live", "upcoming", "finished"].map(status => {
        const items = visible.filter(e => e.status === status);
        if (!items.length) return "";
        const limit = Math.max(RDC_PAGE_SIZE, Number(state.limits[status]) || RDC_PAGE_SIZE);
        const shown = items.slice(0, limit), remaining = items.length - shown.length;
        return `<section class="tv-live-section" data-rdc-section="${esc(status)}">
          <div class="tv-live-section-head"><h2 tabindex="-1">${esc(RDC_STATUS[status])}</h2></div>
          <div class="tv-event-grid">${shown.map(eventCard).join("")}</div>
          ${remaining ? `<div class="tv-live-more"><button type="button" data-rdc-more="${esc(status)}" aria-label="Mostrar mais em ${esc(RDC_STATUS[status])}">Mostrar mais</button></div>` : ""}
        </section>`;
      }).filter(Boolean);
      results.innerHTML = `<span class="tv-sr-only" aria-live="polite">${visible.length} ${visible.length === 1 ? "evento encontrado" : "eventos encontrados"}</span>` +
        (sections.length ? sections.join("")
        : `<div class="tv-live-empty"><h2>Nenhum evento encontrado</h2><p>Tente outro termo ou limpe os filtros.</p></div>`);
    };
    results.addEventListener("click", e => {
      const more = e.target.closest("[data-rdc-more]");
      if (!more) return;
      const key = more.dataset.rdcMore;
      state.limits[key] = (Number(state.limits[key]) || RDC_PAGE_SIZE) + RDC_PAGE_SIZE;
      paint();
      const section = [...results.querySelectorAll("[data-rdc-section]")]
        .find(el => el.dataset.rdcSection === key);
      (section?.querySelector("[data-rdc-more]") ||
        section?.querySelector("h2"))?.focus();
    });
    rdcWireSearch(q => { state.q = q; state.limits = {}; paint(); },
      () => eventsPage(false, true, { ...state }));
    body.querySelector("[data-rdc-category]")?.addEventListener("change", e => {
      state.category = e.currentTarget.value; state.limits = {}; paint();
    });
    body.querySelector("[data-rdc-live-only]")?.addEventListener("click", e => {
      state.liveOnly = !state.liveOnly;
      e.currentTarget.classList.toggle("is-active", state.liveOnly);
      e.currentTarget.setAttribute("aria-pressed", String(state.liveOnly));
      state.limits = {}; paint();
    });
    paint();
  });
}
async function eventDetailPage(id, push = true) {
  const cleanId = cleanMsgText(id, 120);
  const seq = ++rdcPageSeq;
  await go({ name: "event", tab: "events", id: cleanId }, push, async () => {
    const [rawDetail, rawEvents] = await Promise.all([
      rdc("/sports/" + encodeURIComponent(cleanId)),
      rdc("/sports").catch(() => [])
    ]);
    if (seq !== rdcPageSeq || currentRoute.name !== "event") return;
    const event = rawDetail && typeof rawDetail === "object" ? rawDetail : rdcEvent(null);
    if (!event.id) event.id = cleanId;
    const all = Array.isArray(rawEvents) ? rawEvents : [];
    const recOrder = { live: 0, upcoming: 1, finished: 2 };
    const recommended = all.filter(e => e.id !== event.id && e.status !== "finished" &&
      (rdcNorm(e.category) === rdcNorm(event.category) ||
       (event.competition && rdcNorm(e.competition) === rdcNorm(event.competition))))
      .sort((a, b) => recOrder[a.status] - recOrder[b.status] ||
        (a.start || Infinity) - (b.start || Infinity)).slice(0, 6);
    const [home, away] = rdcEventTeams(event);
    const heroTeams = `<div class="tv-live-hero-teams">
      <span class="tv-event-team">${rdcTeamShield(home)}<strong>${esc(home?.name || "A definir")}</strong></span>
      <span class="tv-live-hero-versus">×</span>
      <span class="tv-event-team">${rdcTeamShield(away)}<strong>${esc(away?.name || "A definir")}</strong></span>
    </div>`;
    const hero = event.poster
      ? `<div class="tv-live-hero"><img data-rdc-img="banner" src="${esc(event.poster)}" alt="" decoding="async" referrerpolicy="no-referrer"><span class="tv-live-hero-shade"></span>${heroTeams}</div>`
      : `<div class="tv-live-hero">${heroTeams}</div>`;
    const fullWhen = event.start
      ? new Date(event.start * 1000).toLocaleDateString("pt-BR",
          { weekday: "long", day: "numeric", month: "long", year: "numeric" }) +
        " · " + rdcClock(event.start)
      : "Horário a confirmar";
    render(`<div class="tv-live-detail">
      <div class="tv-live-detail-top">
        <button type="button" class="tv-live-back" data-back aria-label="Voltar">${tvIcon("arrow-left", 18)}</button>
        <h1>${esc(event.title)}</h1>
        ${event.status === "live" ? `<span class="tv-live-pill"><i></i>AO VIVO</span>` : ""}
      </div>
      ${hero}
      <section class="tv-live-info-card" style="text-align:center">
        <h2>${esc(event.title)}</h2>
        <div class="tv-live-meta" style="justify-content:center">
          <span>${esc(event.category)}</span>
          ${event.competition ? `<span>${esc(event.competition)}</span>` : ""}
          <span>${esc(RDC_STATUS[event.status])}</span>
        </div>
        ${event.description && event.description.length > 180
          ? `<details class="tv-inline-disclose" style="text-align:left"><summary>Sobre o evento</summary><div class="tv-inline-body"><p>${esc(event.description)}</p></div></details>`
          : event.description ? `<p style="text-align:left">${esc(event.description)}</p>` : ""}
        <p style="text-align:left;margin-top:16px"><strong>${esc(fullWhen)}</strong></p>
      </section>
      ${recommended.length ? `<section class="tv-live-section tv-recommended">
        <div class="tv-live-section-head"><h2>Recomendados</h2></div>
        <div class="tv-event-grid">${recommended.map(eventCard).join("")}</div></section>` : ""}
    </div>`, { name: "event", tab: "events", id: cleanId }, false);
  });
}

async function agendaPage(push = true) {
  await go({ name: "agenda", tab: "agenda" }, push, async () => {
    const [upcoming, upcoming2, airingToday, onAir] = await Promise.all([
      tmdb("/movie/upcoming?region=BR"), tmdb("/movie/upcoming?region=BR&page=2").catch(() => ({ results: [] })),
      tmdb("/tv/airing_today"), tmdb("/tv/on_the_air")]);
    const seenIds = new Set();
    const movies = [...upcoming.results, ...(upcoming2.results || [])]
      .filter(m => !seenIds.has(m.id) && seenIds.add(m.id))
      .sort((a,b)=>(a.release_date||"9999").localeCompare(b.release_date||"9999"));
    const group = (items, dateKey) => {
      const map = new Map();
      for (const m of items) { const d = m[dateKey] || ""; if (!map.has(d)) map.set(d, []); map.get(d).push(m); }
      return [...map.entries()].map(([d, list]) => rowSection(
        d ? fmtDate(d) : "Sem data", d ? whenLabel(d) : "", list, { typeBadge: true, keepSub: true })).join("");
    };
    const mine = reminders();
    const expired = mine.filter(r => r.date && r.date < todayKey());
    const PERIODS = [["all","Tudo"],["today","Hoje"],["week","7 dias"],["month","30 dias"]];
    let period = ["today","week","month"].includes(store.get("moov-tv-agenda-period","all")) ? store.get("moov-tv-agenda-period","all") : "all";
    const norm = v => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
    const inPeriod = d => { if (period === "all") return true; const n = daysUntil(d); if (n === null) return false;
      return period === "today" ? n === 0 : period === "week" ? (n >= 0 && n <= 7) : (n >= 0 && n <= 30); };
    render(`
      <div class="tv-page-head"><h1>Agenda</h1></div>
      <div class="tv-screen-tabs" role="tablist" aria-label="Seções da agenda" id="tv-agenda-tabs"></div>

      <div class="tv-agenda-filter">
        <label class="tv-searchbox">${ICON_SEARCH}<input id="tv-agenda-q" type="search" maxlength="120" placeholder="Buscar na agenda" aria-label="Buscar na agenda" autocomplete="off" enterkeyhint="search"></label>
        <div class="tv-chips" role="radiogroup" aria-label="Período da agenda">${PERIODS.map(([v,l]) => `<button type="button" role="radio" class="tv-chip ${period===v?"is-on":""}" data-agenda-period="${v}" aria-checked="${period===v}" tabindex="${period===v?"0":"-1"}">${l}</button>`).join("")}</div>
        <span class="tv-agenda-count" id="tv-agenda-count" aria-live="polite"></span>
      </div>
      <div class="tv-agenda-notify" id="tv-agenda-notify"></div>
      <div id="tv-agenda-body" role="tabpanel" aria-labelledby="tv-agenda-tab-movies"></div>
    `, { name: "agenda", tab: "agenda" }, push);
    let agendaView = ["mine","movies","today","onair"].includes(store.get("moov-tv-agenda-view",""))
      ? store.get("moov-tv-agenda-view","") : (mine.length ? "mine" : "movies");
    const agendaBody = body.querySelector("#tv-agenda-body");
    const countEl = body.querySelector("#tv-agenda-count");
    const paint = () => {
      const q = norm(body.querySelector("#tv-agenda-q")?.value);
      const match = name => !q || norm(name).includes(q);
      const myVisible = mine.filter(r => match(r.title) && inPeriod(r.date));
      const moviesVisible = movies.filter(m => match(title(m)) && inPeriod(m.release_date));
      const todayVisible = period === "all" || period === "today" || period === "week" || period === "month"
        ? airingToday.results.filter(m => match(title(m))) : [];
      const onAirVisible = period === "all" ? onAir.results.filter(m => match(title(m))) : [];
      const views = [["mine","Você acompanha",myVisible.length],["movies","Filmes",moviesVisible.length],
        ["today","Episódios de hoje",todayVisible.length],["onair","Séries no ar",onAirVisible.length]];
      if (!views.some(([v]) => v === agendaView)) agendaView = "movies";
      const tabsEl = body.querySelector("#tv-agenda-tabs");
      if (tabsEl) tabsEl.innerHTML = views.map(([v,l,n]) =>
        `<button type="button" role="tab" id="tv-agenda-tab-${v}" data-agenda-view="${v}" aria-controls="tv-agenda-body" aria-selected="${agendaView===v}" tabindex="${agendaView===v?"0":"-1"}" class="${agendaView===v?"is-active":""}">${l}</button>`).join("");
      const notifyBar = body.querySelector("#tv-agenda-notify");
      if (notifyBar) {
        const perm = notifyPermission();
        const status = perm === "unsupported" ? "Este aparelho não oferece notificações do sistema; o aviso aparece dentro do Moov."
          : perm === "denied" ? "Notificações bloqueadas nas permissões do aparelho; o aviso aparece dentro do Moov."
          : "Avisos aparecem com o Moov aberto ou ao abrir depois da estreia.";
        notifyBar.innerHTML = `<button type="button" class="tv-notify-toggle" data-notify-master aria-pressed="${notifyEnabled()}">${tvIcon("bell",16)} Avisos de lançamento: ${notifyEnabled() ? "ligados" : "desligados"}</button><small>${status} Ative o aviso em cada título que você acompanha.</small>`;
      }
      const total = views.find(([v]) => v === agendaView)?.[2] || 0;
      countEl.textContent = total + (total === 1 ? " título" : " títulos");
      agendaBody.innerHTML = `
      ${agendaView === "mine" && myVisible.length ? `<section class="tv-section tv-anchor" id="tv-agenda-mine">
        ${(mine.some(r=>r.date) || expired.length) ? `<div class="tv-agenda-tools">${mine.some(r=>r.date)?`<button type="button" class="tv-clear" data-export-ics>${tvIcon("download",16)} Exportar calendário</button>`:""}${expired.length?`<button type="button" class="tv-clear" data-clear-expired-reminders>Limpar ${expired.length} vencido(s)</button>`:""}</div>` : ""}
        <div class="tv-row-wrap"><div class="tv-row">${myVisible.map(r=>`<div class="tv-reminder-wrap"><button type="button" class="tv-reminder" data-open="${esc(openKey(r.type, r.id))}">${r.poster?`<img referrerpolicy="no-referrer" loading="lazy" decoding="async" src="${IMG(r.poster,"w185")}" alt="">`:""}<div><strong>${esc(r.title)}</strong><small>${esc(whenLabel(r.date))}${r.date?" · "+esc(fmtDate(r.date)):""}</small></div></button><button type="button" class="tv-notify-toggle" data-notify-toggle="${esc(openKey(r.type, r.id))}" data-title="${esc(r.title)}" aria-pressed="${!!r.notify}">${tvIcon("bell",16)} ${r.notify ? "Aviso ativado" : "Avisar no lançamento"}</button></div>`).join("")}</div></div></section>` : ""}
      ${agendaView === "movies" && moviesVisible.length ? `<div class="tv-anchor" id="tv-agenda-movies">${group(moviesVisible, "release_date")}</div>` : ""}
      ${agendaView === "today" && todayVisible.length ? `<div class="tv-anchor" id="tv-agenda-today">${rowSection("Episódios de hoje", "", todayVisible, { noHead: true })}</div>` : ""}
      ${agendaView === "onair" && onAirVisible.length ? `<div class="tv-anchor" id="tv-agenda-onair">${rowSection("Séries no ar", "", onAirVisible, { noHead: true })}</div>` : ""}
      ${!total ? `<div class="tv-agenda-empty"><strong>Nada neste recorte</strong>Troque o período ou limpe a busca para ver a agenda completa.</div>` : ""}`;
    };
    paint();
    body.querySelector("#tv-agenda-tabs")?.addEventListener("click", e => {
      const b = e.target.closest("[data-agenda-view]"); if (!b) return;
      agendaView = b.dataset.agendaView; store.set("moov-tv-agenda-view", agendaView); paint();
      body.querySelector("#tv-agenda-body")?.setAttribute("aria-labelledby", b.id);
    });
    body.querySelector("#tv-agenda-tabs")?.addEventListener("keydown", e => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
      const tabs = [...body.querySelectorAll("[data-agenda-view]")];
      const i = tabs.indexOf(document.activeElement); if (i < 0) return;
      e.preventDefault();
      const next = e.key === "Home" ? tabs[0] : e.key === "End" ? tabs[tabs.length - 1]
        : tabs[(i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length];
      next.focus(); next.click();
    });
    body.querySelector("#tv-agenda-q")?.addEventListener("input", paint);
    body.querySelector("#tv-agenda-notify")?.parentElement?.addEventListener("click", async e => {
      const master = e.target.closest("[data-notify-master]");
      if (master) {
        const on = !notifyEnabled();
        store.set("moov-tv-notify-enabled", on);
        if (on) await requestNotifyPermission();
        paint();
        if (on) checkReleaseNotifications();
        toast(on ? "Avisos de lançamento ligados" : "Avisos de lançamento desligados");
        return;
      }
      const toggle = e.target.closest("[data-notify-toggle]");
      if (!toggle) return;
      const parsed = parseOpenKey(toggle.dataset.notifyToggle);
      if (!parsed) return;
      const current = reminders().find(x => x.id === parsed.id && x.type === parsed.type);
      const on = !current?.notify;
      if (on) {
        store.set("moov-tv-notify-enabled", true);
        const perm = await requestNotifyPermission();
        if (perm === "denied") toast("Notificações bloqueadas neste aparelho; o aviso aparecerá dentro do Moov");
        else if (perm === "unsupported") toast("Este aparelho não oferece notificações; o aviso aparecerá dentro do Moov");
      }
      setReminderNotify(parsed.id, parsed.type, on);
      paint();
      if (on) checkReleaseNotifications();
      toast(on ? `Aviso ativado para “${toggle.dataset.title}”` : `Aviso desativado para “${toggle.dataset.title}”`);
    });
    body.querySelectorAll("[data-agenda-period]").forEach(b => b.addEventListener("click", () => {
      period = b.dataset.agendaPeriod; store.set("moov-tv-agenda-period", period);
      body.querySelectorAll("[data-agenda-period]").forEach(x => { const on = x === b; x.classList.toggle("is-on", on); x.setAttribute("aria-checked", String(on)); x.tabIndex = on ? 0 : -1; });
      paint();
    }));
  });
}

/* Diário de vistos e títulos ocultos são do Moov TV: moram na
   Minha lista (3.304.40), não no Perfil — o Perfil é da conta
   Moov inteira. Eram acessíveis só pelo Perfil, então a função
   foi movida, não apagada: filtros/busca/exportar do diário e
   mostrar de novo os ocultos seguem iguais, repintando a lista. */
function diaryHiddenSections() {
  const seen = watched();
  const diary = seen.filter(m=>/^\d{4}-\d{2}-\d{2}$/.test(m.watchedAt||""));
  const byMonth = {};
  for (const m of diary) { const k=m.watchedAt.slice(0,7); byMonth[k]=(byMonth[k]||0)+1; }
  const monthEntries = Object.entries(byMonth).sort((a,b)=>b[0].localeCompare(a[0])).slice(0,6);
  const monthMax = Math.max(1,...monthEntries.map(([,n])=>n));
  const monthLabel = k => new Date(k+"-15T12:00:00").toLocaleDateString("pt-BR",{month:"long",year:"numeric"});
  const diarySorted = [...diary].sort((a,b)=>b.watchedAt.localeCompare(a.watchedAt)||String(a.title).localeCompare(String(b.title),"pt-BR"));
  const diaryYears = [...new Set(diarySorted.map(m=>m.watchedAt.slice(0,4)))];
  const diaryYearSaved = store.get("moov-tv-diary-year","all");
  const diaryYear = diaryYears.includes(diaryYearSaved) ? diaryYearSaved : "all";
  const diaryTypeSaved = store.get("moov-tv-diary-type","all");
  const diaryType = ["movie","tv"].includes(diaryTypeSaved) ? diaryTypeSaved : "all";
  const diaryQuerySaved = String(store.get("moov-tv-diary-query","") || "").slice(0,80);
  const diaryNorm = v => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const diaryQuery = diaryNorm(diaryQuerySaved);
  const diaryVisible = diarySorted.filter(m =>
    (diaryYear === "all" || m.watchedAt.startsWith(diaryYear)) &&
    (diaryType === "all" || m.type === diaryType) &&
    (!diaryQuery || diaryNorm(m.title).includes(diaryQuery)));
  const diaryGroups = [];
  for (const m of diaryVisible) { const k = m.watchedAt.slice(0,7); const g = diaryGroups[diaryGroups.length-1];
    if (g && g.key === k) g.items.push(m); else diaryGroups.push({ key:k, items:[m] }); }
  return { diaryVisible, diaryYear, diaryType, diaryNorm, html: `
    ${diary.length ? `<section class="tv-section"><div class="tv-section-head"><h2>Diário de vistos</h2></div>
      <div class="tv-bars tv-bars-wide">${monthEntries.map(([k,c])=>`<div class="tv-bar-row"><span style="text-transform:capitalize">${esc(monthLabel(k))}</span><div class="tv-bar-track" role="progressbar" aria-label="Títulos vistos em ${esc(monthLabel(k))}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(c/monthMax*100)}" aria-valuetext="${c} ${c===1?"título":"títulos"}"><div class="tv-bar-fill" style="width:${Math.round(c/monthMax*100)}%"></div></div><span>${c}</span></div>`).join("")}</div>
      <div class="tv-diary-tools" role="group" aria-label="Filtrar diário">
        <label class="tv-diary-search"><span class="tv-sr-only">Buscar no diário</span>${ICON_SEARCH}<input type="search" maxlength="120" id="tv-diary-query" value="${esc(diaryQuerySaved)}" placeholder="Buscar no diário…" autocomplete="off" enterkeyhint="search"></label>
        <details class="tv-disclose tv-tool-disclose"><summary>Filtros</summary><div class="tv-disclose-body">
        <span class="tv-radio-inline" role="radiogroup" aria-label="Ano do diário"><button type="button" role="radio" class="tv-chip ${diaryYear==="all"?"is-active":""}" data-diary-year="all" aria-checked="${diaryYear==="all"}" tabindex="${diaryYear==="all"?"0":"-1"}">Todos os anos</button>
        ${diaryYears.map(y=>`<button type="button" role="radio" class="tv-chip ${diaryYear===y?"is-active":""}" data-diary-year="${y}" aria-checked="${diaryYear===y}" tabindex="${diaryYear===y?"0":"-1"}">${y}</button>`).join("")}</span>
        <span class="tv-radio-inline" role="radiogroup" aria-label="Tipo no diário"><button type="button" role="radio" class="tv-chip ${diaryType==="all"?"is-active":""}" data-diary-type="all" aria-checked="${diaryType==="all"}" tabindex="${diaryType==="all"?"0":"-1"}">Filmes e séries</button>
        <button type="button" role="radio" class="tv-chip ${diaryType==="movie"?"is-active":""}" data-diary-type="movie" aria-checked="${diaryType==="movie"}" tabindex="${diaryType==="movie"?"0":"-1"}">Só filmes</button>
        <button type="button" role="radio" class="tv-chip ${diaryType==="tv"?"is-active":""}" data-diary-type="tv" aria-checked="${diaryType==="tv"}" tabindex="${diaryType==="tv"?"0":"-1"}">Só séries</button></span>
        ${(diaryYear!=="all"||diaryType!=="all"||diaryQuerySaved)?`<button type="button" class="tv-chip tv-diary-clear" data-diary-clear>Limpar filtros</button>`:""}
        <button type="button" class="tv-chip tv-diary-export" data-diary-export ${diaryVisible.length?"":"disabled"}>${tvIcon("download",16)} Exportar diário (CSV)</button>
        </div></details>
        <span class="tv-sr-only" aria-live="polite">${diaryVisible.length} ${diaryVisible.length===1?"título":"títulos"}</span>
      </div>
      ${diaryVisible.length?diaryGroups.map(g=>`<div class="tv-diary-month"><h3>${esc(monthLabel(g.key))}</h3><span>${g.items.length} ${g.items.length===1?"título":"títulos"}</span></div><div class="tv-diary-list">${g.items.map(m=>`<button type="button" class="tv-diary-item" data-open="${esc(openKey(m.type, m.id))}">${m.poster?`<img referrerpolicy="no-referrer" loading="lazy" decoding="async" src="${IMG(m.poster,"w185")}" alt="">`:""}<span class="tv-diary-main"><strong>${esc(m.title)}</strong><small>${m.type==="movie"?"Filme":"Série"}${m.year?" · "+esc(m.year):""}${personalRating(m.id,m.type)?" · sua nota "+personalRating(m.id,m.type)+" de 5":""}</small></span><small class="tv-diary-date">${fmtDate(m.watchedAt)}</small></button>`).join("")}</div>`).join(""):`<div class="tv-diary-empty">Nenhum título encontrado com esses filtros. Limpe a busca ou escolha outro ano/tipo para ver o diário.</div>`}</section>` : ""}
    ${hiddenTitles().length ? `<section class="tv-section"><div class="tv-section-head"><h2>Títulos ocultos</h2></div>
      <div class="tv-hidden-tools" role="group" aria-label="Gerenciar títulos ocultos">
        <label class="tv-hidden-search tv-searchbox"><span class="tv-sr-only">Buscar nos títulos ocultos</span>${ICON_SEARCH}<input type="search" maxlength="120" id="tv-hidden-query" placeholder="Buscar nos ocultos…" autocomplete="off" enterkeyhint="search"></label>
        <span class="tv-hidden-count" aria-live="polite">${hiddenTitles().length} ${hiddenTitles().length===1?"título":"títulos"}</span>
        <button type="button" class="tv-chip tv-hidden-all" data-unhide-all>Mostrar todos de novo</button>
      </div>
      <div class="tv-hidden-list">${hiddenTitles().map(m=>`<div class="tv-hidden-item" data-hidden-name="${esc(diaryNorm(m.title))}">${m.poster?`<img referrerpolicy="no-referrer" loading="lazy" decoding="async" src="${IMG(m.poster,"w185")}" alt="">`:""}<div><strong>${esc(m.title)}</strong><small>${m.type==="movie"?"Filme":"Série"}${m.year?" · "+esc(m.year):""}</small></div><button type="button" class="tv-chip" data-unhide-title="${m.type}:${m.id}" data-title="${esc(m.title)}">Mostrar de novo</button></div>`).join("")}</div>
      <div class="tv-hidden-empty" hidden>Nenhum título oculto com esse nome. Limpe a busca para ver todos.</div></section>` : ""}
  ` };
}
function bindDiaryHidden(ctx, repaint) {
  const { diaryVisible, diaryYear, diaryType, diaryNorm } = ctx;
  body.querySelectorAll("[data-diary-year]").forEach(b=>b.addEventListener("click",()=>{store.set("moov-tv-diary-year",b.dataset.diaryYear);repaint();body.querySelector(`[data-diary-year="${b.dataset.diaryYear}"]`)?.focus({preventScroll:true});}));
  body.querySelectorAll("[data-diary-type]").forEach(b=>b.addEventListener("click",()=>{store.set("moov-tv-diary-type",b.dataset.diaryType);repaint();body.querySelector(`[data-diary-type="${b.dataset.diaryType}"]`)?.focus({preventScroll:true});}));
  body.querySelector("[data-diary-clear]")?.addEventListener("click",()=>{store.set("moov-tv-diary-year","all");store.set("moov-tv-diary-type","all");store.set("moov-tv-diary-query","");repaint();});
  let diarySearchTimer = null;
  body.querySelector("#tv-diary-query")?.addEventListener("input",e=>{ clearTimeout(diarySearchTimer);
    diarySearchTimer = setTimeout(()=>{ store.set("moov-tv-diary-query",e.target.value.slice(0,80)); repaint();
      const input = body.querySelector("#tv-diary-query"); if (input) { input.focus({ preventScroll: true }); input.setSelectionRange(input.value.length,input.value.length); } }, 350); });
  body.querySelector("[data-diary-export]")?.addEventListener("click",()=>{
    const cell=csvCell;
    const rows=[["Título","Tipo","Ano","Visto em","Minha nota","Nota do catálogo"]];
    for(const m of diaryVisible)rows.push([m.title,m.type==="movie"?"Filme":"Série",m.year||"",fmtDate(m.watchedAt),personalRating(m.id,m.type)||"",m.rate||""]);
    const blob=new Blob(["\ufeff"+rows.map(r=>r.map(cell).join(";")).join("\r\n")],{type:"text/csv;charset=utf-8"});
    const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="moov-tv-diario"+(diaryYear==="all"?"":"-"+diaryYear)+".csv";a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),1000);toast("Diário exportado");
  });
  body.querySelector("#tv-hidden-query")?.addEventListener("input",e=>{
    const q=diaryNorm(e.target.value); let shown=0;
    body.querySelectorAll(".tv-hidden-item").forEach(item=>{ const hit=!q||item.dataset.hiddenName.includes(q); item.hidden=!hit; if(hit)shown++; });
    const count=body.querySelector(".tv-hidden-count"); if(count)count.textContent=shown+" "+(shown===1?"título":"títulos");
    const emptyBox=body.querySelector(".tv-hidden-empty"); if(emptyBox)emptyBox.hidden=shown>0;
  });
  body.querySelector("[data-unhide-all]")?.addEventListener("click",()=>{
    const total=hiddenTitles().length; if(!total)return;
    if(confirm("Mostrar de novo os "+total+" título(s) oculto(s)? Eles voltam a aparecer no catálogo.")){
      store.set("moov-tv-hidden",[]); toast(total+" título(s) de volta ao catálogo"); repaint();
    }
  });
  body.querySelectorAll("[data-unhide-title]").forEach(b=>b.addEventListener("click",()=>{
    const [type, id] = b.dataset.unhideTitle.split(":");
    toggleHiddenTitle({ id: Number(id), type, title: b.dataset.title });
    toast(`\u201c${b.dataset.title}\u201d voltou a aparecer`);
    repaint();
  }));
}

/* ---------- perfil ---------- */
/* Perfil é da conta Moov inteira (3.304.40), não de um lado:
   conta/foto, e-mail, estado do membro, código de amigo,
   atalhos globais (Mensagens, painel do administrador) e
   sobre e privacidade. Nada específico de TV ou Music —
   vistos/artistas já estão nas fileiras da home do TV e o
   diário/ocultos foram para a Minha lista. Dados da conta
   (e-mail, membro, código) chegam depois da pintura, sem
   travar a abertura, e ficam em cache curto por conta. */
let profileAccountCache = { userId: null, email: "", member: null, code: "", at: 0 };
function profileMemberText(member) {
  if (!member) return "";
  /* Período de verdade: início é a primeira concessão guardada
     no servidor (estender não muda o início); sem início
     conhecido, mostra só o que existe, sem inventar data. */
  const since = member.startedAt
    ? fmtDate(String(member.startedAt).slice(0, 10)) : "";
  const until = member.expiresAt
    ? fmtDate(String(member.expiresAt).slice(0, 10)) : "";
  if (member.state === "admin")
    return since ? `Administrador · membro desde ${since}`
      : "Administrador · acesso sempre liberado";
  if (member.state === "active") {
    if (member.lifetime)
      return since ? `Membro vitalício desde ${since}` : "Membro vitalício";
    if (since && until) return `Membro de ${since} até ${until}`;
    if (until) return `Membro ativo até ${until}`;
    return since ? `Membro ativo desde ${since}` : "Membro ativo";
  }
  if (member.requestPending) return "Pedido de renovação enviado";
  if (member.state === "expired")
    return since && until ? `Membro de ${since} até ${until} · vencido`
      : until ? `Membro vencido em ${until}` : "Membro vencido";
  if (member.state === "blocked")
    return since ? `Membro desde ${since} · bloqueado` : "Membro bloqueado";
  return "Sem membro ativo";
}
async function loadProfileAccount(userId) {
  const fresh = profileAccountCache.userId === userId &&
    Date.now() - profileAccountCache.at < 5 * 60_000 &&
    profileAccountCache.member;
  if (fresh) return profileAccountCache;
  const data = { userId, email: "", member: null, code: "", at: Date.now() };
  const jobs = [];
  /* E-mail só aqui, direto da sessão autenticada: o resumo de
     sessão do app segue sem e-mail (nada novo guardado). Se o
     resumo não trouxer, a linha simplesmente não aparece. */
  jobs.push((async () => {
    try {
      const summary = await window.MOOV_BACKEND?.auth?.getSession?.();
      const email = summary?.user?.email;
      if (typeof email === "string" && email.includes("@")) data.email = email;
    } catch {}
  })());
  jobs.push((async () => {
    try {
      await window.MoovCheckMembership?.();
      data.member = window.MoovMemberState?.() || null;
      if (!data.member && window.MOOV_BACKEND?.member) {
        const r = await window.MOOV_BACKEND.member.state();
        data.member = { state: String(r?.state || "none"),
          expiresAt: r?.expiresAt || null, lifetime: r?.lifetime === true,
          requestPending: r?.requestPending === true,
          startedAt: r?.startedAt || null };
      }
    } catch {}
  })());
  jobs.push((async () => {
    try {
      const client = socialClient();
      if (client) { await ensureInviteCode(client); data.code = socialState.invite.code || ""; }
    } catch {}
  })());
  await Promise.allSettled(jobs);
  if (authSession()?.userId === userId) profileAccountCache = data;
  return data;
}
function profilePage(push = true) {
  const session = authSession();
  const cached = session && profileAccountCache.userId === session.userId
    ? profileAccountCache : { email: "", member: null, code: "" };
  const memberText = profileMemberText(cached.member);
  const canRequest = cached.member &&
    !["admin", "active"].includes(cached.member.state) &&
    !cached.member.requestPending;
  render(`
    <div class="tv-page-head moov-profile-head"><h1>Perfil</h1></div>
        ${session ? `<section class="tv-section"><div class="tv-section-head"><h2>Conta</h2></div>
      <div class="tv-account-row">${session.avatarUrl ? `<img class="tv-account-photo" src="${esc(session.avatarUrl)}" alt="" referrerpolicy="no-referrer">` : `<span class="tv-account-photo tv-account-initial" aria-hidden="true">${esc((session.displayName.trim()[0] || "M").toUpperCase())}</span>`}<span class="moov-profile-account-name"><strong>${esc(session.displayName.trim() || "Conta")}</strong><small data-profile-email>${esc(cached.email || "Sua conta no Moov")}</small></span>
      <button type="button" class="moov-btn moov-btn-primary moov-profile-signout" data-auth-signout>${tvIcon("log-out", 16)} Sair</button>
      <span class="moov-profile-menu-wrap">
        <button type="button" class="moov-btn-icon moov-profile-dots" data-profile-menu-toggle aria-haspopup="menu" aria-expanded="false" aria-controls="moov-profile-menu" aria-label="Opções da conta" title="Opções da conta">${tvIcon("ellipsis-vertical", 18)}</button>
        <span class="moov-profile-menu" id="moov-profile-menu" role="menu" hidden>
          <button type="button" role="menuitem" data-profile-rename>${tvIcon("pencil", 16)} Trocar nome</button>
          <label role="menuitem" tabindex="0" data-profile-photo>${tvIcon("image", 16)} Trocar foto<input type="file" accept="image/jpeg,image/png,image/webp" data-avatar-input hidden></label>
          ${session.avatarUrl ? `<button type="button" role="menuitem" data-avatar-remove>${tvIcon("trash-2", 16)} Remover foto</button>` : ""}
        </span>
      </span></div>
      <div class="moov-profile-grid">
        <div class="moov-profile-card">
          <span class="moov-profile-card-icon" aria-hidden="true">${tvIcon("crown", 20)}</span>
          <span class="moov-profile-card-main"><strong>Membro</strong>
          <small data-profile-member>${esc(memberText || "Consultando…")}</small></span>
          ${canRequest ? `<button type="button" class="tv-btn tv-btn-ghost" data-profile-member-request>Pedir renovação</button>` : ""}
        </div>
        <div class="moov-profile-card">
          <span class="moov-profile-card-icon" aria-hidden="true">${tvIcon("user-plus", 20)}</span>
          <span class="moov-profile-card-main"><strong>Seu código de amigo</strong>
          <small>Quem tiver o código pode te adicionar no Social</small></span>
          <b class="moov-profile-code" data-profile-code>${esc(cached.code || "····")}</b>
          <button type="button" class="moov-btn-icon moov-profile-copy" data-profile-code-copy aria-label="Copiar código" title="Copiar código">${tvIcon("copy", 16)}</button>
        </div>
      </div></section>` : ""}
    ${session ? `<section class="tv-section"><div class="tv-section-head"><h2>Atalhos</h2></div>
      <div class="moov-profile-shortcuts">
        <button type="button" class="moov-btn-card moov-profile-shortcut" data-profile-go="messages">
          <span class="moov-profile-card-icon" aria-hidden="true">${tvIcon("users", 20)}</span>
          <span class="moov-profile-card-main"><strong>Social</strong><small>Amigos, conversas e grupos</small></span>
          ${tvIcon("chevron-right", 18)}
        </button>
        <button type="button" class="moov-btn-card moov-profile-shortcut" data-profile-go="admin" ${window.__moovIsAdmin ? "" : "hidden"}>
          <span class="moov-profile-card-icon" aria-hidden="true">${tvIcon("settings", 20)}</span>
          <span class="moov-profile-card-main"><strong>Painel do administrador</strong><small>Contas, membros e códigos de cadastro</small></span>
          ${tvIcon("chevron-right", 18)}
        </button>
      </div></section>` : ""}
    <section class="tv-section"><div class="tv-section-head"><h2>Sobre e privacidade</h2></div>
      <div class="tv-about-links" style="margin-top:0"><button type="button" class="moov-btn" data-nav-go="about" data-about-tab="sobre">Sobre o Moov</button><button type="button" class="moov-btn" data-nav-go="about" data-about-tab="privacidade">Política de privacidade</button><button type="button" class="moov-btn" data-nav-go="about" data-about-tab="termos">Termos de uso</button></div></section>
        ${localPreview() && !session ? `<section class="tv-section"><div class="tv-section-head"><h2>Prévia de desenvolvimento</h2></div>
      <div class="tv-about-links" style="margin-top:0"><button type="button" class="tv-btn tv-btn-ghost" data-preview-exit>Sair da prévia</button></div></section>` : ""}
  `, { name: "profile", tab: "profile" }, push);
  body.querySelector("[data-preview-exit]")?.addEventListener("click",()=>{try{sessionStorage.removeItem("moov-local-preview");}catch{} toast("Prévia encerrada"); closeProfile();});
  body.querySelector("[data-avatar-input]")?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    try { await window.MOOV_BACKEND.avatar.set(file); updateAccountButtons(); toast("Foto atualizada"); profilePage(false); }
    catch (err) { toast(err?.message || "Não foi possível enviar a foto"); }
  });
  body.querySelector("[data-avatar-remove]")?.addEventListener("click", async () => {
    try { await window.MOOV_BACKEND.avatar.clear(); updateAccountButtons(); toast("Foto removida"); profilePage(false); }
    catch { toast("Não foi possível remover a foto"); }
  });
  body.querySelector("[data-auth-signout]")?.addEventListener("click", async () => {
    clearSocialCache();
    profileAccountCache = { userId: null, email: "", member: null, code: "", at: 0 };
    try { await window.MOOV_BACKEND?.auth?.signOut("local"); } catch {}
    await window.MOOV_BACKEND?.refreshSessionCache?.();
    updateAccountButtons(); toast("Você saiu da conta"); closeProfile();
  });
  body.querySelector('[data-profile-go="messages"]')?.addEventListener("click", () => openMessages());
  const profileMenu = body.querySelector("#moov-profile-menu");
  const profileMenuBtn = body.querySelector("[data-profile-menu-toggle]");
  const setProfileMenu = open => {
    if (!profileMenu || !profileMenuBtn) return;
    profileMenu.hidden = !open;
    profileMenuBtn.setAttribute("aria-expanded", String(open));
  };
  profileMenuBtn?.addEventListener("click", e => {
    e.stopPropagation();
    setProfileMenu(profileMenu.hidden);
  });
  profileMenu?.addEventListener("click", e => {
    if (!e.target.closest("[data-profile-photo]")) setProfileMenu(false);
  });
  body.querySelector(".tv-account-row")?.addEventListener("keydown", e => {
    if (e.key === "Escape" && profileMenu && !profileMenu.hidden) {
      e.stopPropagation(); setProfileMenu(false); profileMenuBtn?.focus();
    }
    if ((e.key === "Enter" || e.key === " ") &&
        e.target.closest?.("[data-profile-photo]")) {
      e.preventDefault();
      body.querySelector("[data-avatar-input]")?.click();
    }
  });
  if (!window.__moovProfileMenuOutside) {
    window.__moovProfileMenuOutside = true;
    document.addEventListener("pointerdown", e => {
      const menu = document.querySelector("#moov-profile-menu");
      if (menu && !menu.hidden &&
          !e.target.closest(".moov-profile-menu-wrap")) {
        menu.hidden = true;
        document.querySelector("[data-profile-menu-toggle]")
          ?.setAttribute("aria-expanded", "false");
      }
    });
  }
  body.querySelector("[data-profile-rename]")?.addEventListener("click", () => {
    const backdrop = document.getElementById("modal-backdrop");
    const modalBody = document.getElementById("modal-body");
    const modalTitle = document.getElementById("modal-title");
    if (!backdrop || !modalBody || !modalTitle) return;
    modalTitle.textContent = "Trocar nome";
    modalBody.innerHTML = `
      <form id="moov-profile-rename-form" class="moov-group-form">
        <label class="moov-profile-rename-label">Nome de exibição
          <input type="text" id="moov-profile-rename-input" class="moov-input" maxlength="60"
            value="${esc(authSession()?.displayName?.trim() || "")}"
            placeholder="Seu nome" autocomplete="name" enterkeyhint="done">
        </label>
        <p class="moov-members-count" role="status">Este é o nome que as outras pessoas veem no Moov.</p>
        <div class="actions moov-group-actions">
          <button type="button" class="btn-ghost" id="moov-profile-rename-cancel">Cancelar</button>
          <button type="submit" class="btn-primary" id="moov-profile-rename-save">Salvar nome</button>
        </div>
      </form>`;
    backdrop.hidden = false;
    const input = modalBody.querySelector("#moov-profile-rename-input");
    input?.focus(); input?.select();
    const closeRename = () => { backdrop.hidden = true; modalBody.innerHTML = ""; };
    modalBody.querySelector("#moov-profile-rename-cancel")
      ?.addEventListener("click", closeRename);
    modalBody.querySelector("#moov-profile-rename-form")
      ?.addEventListener("submit", async e => {
        e.preventDefault();
        const name = input.value.trim();
        if (!name) { toast("Informe um nome"); input.focus(); return; }
        const save = modalBody.querySelector("#moov-profile-rename-save");
        save.disabled = true;
        try {
          await window.MOOV_BACKEND.member.rename(name);
          closeRename();
          clearSocialCache();
          updateAccountButtons();
          toast("Nome alterado");
          profilePage(false);
        } catch (err) {
          save.disabled = false;
          toast(err?.message || "Não foi possível trocar o nome");
        }
      });
  });
  body.querySelector('[data-profile-go="admin"]')?.addEventListener("click", () => window.MoovUI?.openAdminPanel?.());
  body.querySelector("[data-profile-code-copy]")?.addEventListener("click", () => {
    const code = profileAccountCache.code || socialState.invite.code;
    if (!/^\d{4}$/.test(code || "")) { toast("Código ainda carregando"); return; }
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(code).then(() => toast("Código copiado")).catch(() => toast(code));
    else toast(code);
  });
  body.querySelector("[data-profile-member-request]")?.addEventListener("click", async (e) => {
    e.currentTarget.disabled = true;
    try {
      await window.MOOV_BACKEND.member.request();
      profileAccountCache = { ...profileAccountCache, at: 0, member: null };
      toast("Pedido de renovação enviado");
      profilePage(false);
    } catch (err) {
      e.currentTarget.disabled = false;
      toast(err?.message || "Não foi possível enviar o pedido");
    }
  });
  if (session) {
    const userId = session.userId;
    /* Admin ainda não confirmado: o atalho entra quando o
       status chega, sem repintar a página. */
    if (window.__moovIsAdmin === undefined)
      window.MoovEnsureAdminStatus?.(true)?.then(isAdmin => {
        if (isAdmin && authSession()?.userId === userId)
          body.querySelector('[data-profile-go="admin"]')?.removeAttribute("hidden");
      }).catch(() => {});
    void loadProfileAccount(userId).then(data => {
      if (authSession()?.userId !== userId || !document.getElementById("moov-profile-page")) return;
      const emailEl = body.querySelector("[data-profile-email]");
      if (emailEl && data.email) emailEl.textContent = data.email;
      const memberEl = body.querySelector("[data-profile-member]");
      if (memberEl) memberEl.textContent = profileMemberText(data.member) || "Não foi possível consultar";
      const codeEl = body.querySelector("[data-profile-code]");
      if (codeEl && data.code) codeEl.textContent = data.code;
      /* Pedido de renovação só aparece com o estado confirmado. */
      if (data.member && !["admin", "active"].includes(data.member.state) &&
          !data.member.requestPending &&
          !body.querySelector("[data-profile-member-request]"))
        profilePage(false);
    });
  }
}

/* ---------- mensagens: amigos, conversas 1:1 e grupos (TV + Music) ----------
   Ligado ao backend social (função `social` no Supabase, via
   window.MOOV_BACKEND.social): amigos, pedidos, conversas e mensagens
   vivem no servidor, cifrados no banco; aqui fica só um cache em
   memória da sessão. Nada de chat global e nada de polling: a página
   carrega uma vez, reusa o cache ao reabrir (fresco por 60 s) e
   recebe novidades pelo tempo real (aviso mínimo, sem conteúdo).
   Sem login a página nem abre (portão em openMessages). */
const MSG_KINDS = { movie:"Filme", series:"Série", song:"Música", album:"Álbum", playlist:"Playlist", artist:"Cantor(a)" };
const MSG_REACTIONS = ["❤️", "👍", "😂", "🔥"];
const cleanMsgText = (value, max) => String(value ?? "").trim().slice(0, max);
const INVITE_CODE_POLICY = Object.freeze({
  digits: 4, manualAcceptanceRequired: true,
  maxDistinctAttemptsPerHour: 5, attemptWindowMs: 60 * 60 * 1000,
  expiresAfterMs: 30 * 24 * 60 * 60 * 1000, genericFailureResponse: true
});
const socialClient = () => window.MOOV_BACKEND?.social || null;
const socialState = {
  userId: null, loadedAt: 0, loading: null, inviteAttempted: false,
  invite: { code: "", expiresAt: 0 },
  friends: [], incoming: [], outgoing: [], blocks: [], blocksLoaded: false,
  conversations: [], messages: new Map(), cursors: new Map(), pinned: new Map(),
  profiles: new Map(),
  /* Imagens de grupo decifradas: cache só em memória da sessão,
     por versão — não relê a cada abertura/pintura e não grava
     imagem decifrada no aparelho. Troca de versão invalida. */
  groupImages: new Map(), groupImagesPending: new Set(),
};
function clearSocialCache() {
  socialState.userId = null; socialState.loadedAt = 0; socialState.loading = null;
  socialState.inviteAttempted = false; socialState.invite = { code: "", expiresAt: 0 };
  socialState.friends = []; socialState.incoming = []; socialState.outgoing = [];
  socialState.blocks = []; socialState.blocksLoaded = false;
  socialState.conversations = []; socialState.messages = new Map();
  socialState.cursors = new Map(); socialState.pinned = new Map();
  socialState.profiles = new Map();
  socialState.groupImages = new Map(); socialState.groupImagesPending = new Set();
}
const profileName = p => cleanMsgText(p?.displayName, 40)
  || (p?.handle ? "@" + cleanMsgText(p.handle, 40).replace(/^@/, "") : "Usuário");
function rememberProfile(p) {
  if (p?.id) socialState.profiles.set(p.id, p);
  return p;
}
const friendFromProfile = (p, status, extra = {}) => ({
  id: p?.id || extra.requestId || "", userId: p?.id || "",
  name: p ? profileName(p) : "Usuário",
  avatarUrl: /^https:\/\//.test(String(p?.avatarUrl || "")) ? p.avatarUrl : "",
  handle: cleanMsgText(p?.handle, 40).replace(/^@/, ""),
  status, addedAt: extra.addedAt || Date.now(), requestId: extra.requestId || "",
});
const SHARE_TO_SERVER = { movie: "movie", series: "tv", song: "music", album: "album", playlist: "playlist", artist: "artist" };
const SHARE_FROM_SERVER = { movie: "movie", tv: "series", music: "song", album: "album", playlist: "playlist", artist: "artist" };
function shareFromServer(share) {
  if (!share?.title) return null;
  const tmdbId = Number(share.externalId);
  return { kind: SHARE_FROM_SERVER[share.type] || "movie",
    title: cleanMsgText(share.title, 120), sub: cleanMsgText(share.subtitle, 120),
    image: safeUrl(share.imageUrl),
    tmdbId: Number.isInteger(tmdbId) && tmdbId > 0 ? tmdbId : undefined };
}
function shareToServer(share) {
  if (!share?.title) return null;
  const image = safeUrl(share.image);
  return { type: SHARE_TO_SERVER[share.kind] || "movie",
    externalId: share.tmdbId ? String(share.tmdbId) : null,
    title: cleanMsgText(share.title, 120),
    subtitle: cleanMsgText(share.sub, 120) || null,
    imageUrl: image && image.startsWith("https://") ? image : null, url: null };
}
function authorName(userId) {
  const me = authSession();
  if (userId && me && userId === me.userId) return me.displayName || "Você";
  const p = socialState.profiles.get(userId);
  return p ? profileName(p) : "Usuário";
}
function messageFromServer(m) {
  if (!m?.id) return null;
  const reactions = {};
  let myReaction = "";
  const me = authSession()?.userId;
  for (const r of m.reactions || []) {
    if (!MSG_REACTIONS.includes(r.reaction)) continue;
    reactions[r.reaction] = (reactions[r.reaction] || 0) + 1;
    if (r.userId === me) myReaction = r.reaction;
  }
  const quoted = m.replyToMessageId
    ? (socialState.messages.get(m.conversationId) || []).find(x => x.id === m.replyToMessageId)
    : null;
  return { id: m.id, conversationId: m.conversationId,
    at: Date.parse(m.createdAt) || Date.now(),
    author: authorName(m.senderId), authorId: m.senderId,
    text: cleanMsgText(m.text, 4000), share: shareFromServer(m.share),
    quote: quoted ? { id: quoted.id, author: quoted.author,
      text: (quoted.text || "").slice(0, 160), title: quoted.share?.title || "" } : null,
    replyToId: m.replyToMessageId || null,
    reactions, myReaction, pinned: m.pinnedByMe === true,
    editedAt: m.editedAt ? Date.parse(m.editedAt) : undefined,
    deleted: Boolean(m.deletedAt) };
}
function conversationFromServer(c) {
  if (!c?.id) return null;
  const me = authSession()?.userId;
  (c.members || []).forEach(rememberProfile);
  const memberIds = (c.memberIds || []).filter(id => id !== me);
  return { id: c.id, kind: c.kind === "group" ? "group" : "dm",
    title: cleanMsgText(c.title, 60), memberIds,
    members: (c.members || []).filter(p => p.id !== me),
    role: c.role || "member",
    createdAt: Date.parse(c.createdAt) || Date.now(),
    pinned: c.state?.pinned === true, muted: c.state?.muted === true,
    archived: c.state?.archived === true,
    unreadCount: Number(c.unreadCount) || 0,
    hasImage: c.hasImage === true, imageVersion: Number(c.imageVersion) || 0,
    lastReadMessageId: c.lastReadMessageId || null,
    lastMessageAt: c.lastMessageAt ? Date.parse(c.lastMessageAt) : 0,
    lastMessage: c.lastMessage ? messageFromServer(c.lastMessage) : null };
}
const friends = () => [
  ...socialState.friends,
  ...socialState.outgoing.filter(f => !socialState.friends.some(x => x.id === f.id)),
];
const acceptedFriends = () => socialState.friends;
const friendRequests = () => socialState.incoming;
const blockedFriends = () => socialState.blocks;
const conversations = () => socialState.conversations;
function conversationTitle(c) {
  if (!c) return "Conversa";
  if (c.kind === "group") return c.title || "Grupo";
  const other = c.members?.[0];
  return other ? profileName(other)
    : socialState.friends.find(f => f.id === c.memberIds[0])?.name || "Conversa";
}
/* Conversa aberta so por escolha da pessoa (clique na lista, amigo
   ou grupo recem-criado): nada de abrir a primeira/ultima ao entrar
   em Mensagens, e a escolha nao persiste entre entradas na pagina.
   Sem selecao, nenhuma conversa e marcada como lida. */
let msgSelectedConvId = null;
let messagesRepaint = null;
function selectConversation(id) { msgSelectedConvId = id || null; }
function selectedConversation() {
  if (!msgSelectedConvId) return null;
  return conversations().find(c => c.id === msgSelectedConvId) || null;
}
function allMessages() {
  return [...socialState.messages.values()].flat().sort((a, b) => b.at - a.at);
}
function conversationActivity(c, msgs) {
  const mine = (msgs || []).filter(m => m.conversationId === c.id);
  const last = mine[0] || c.lastMessage || null;
  return { last, unread: c.unreadCount || 0,
    at: last?.at || c.lastMessageAt || c.createdAt || 0 };
}
const isOwnMessage = m => !!m && m.authorId && m.authorId === authSession()?.userId;
function inviteCodeInfo() {
  return { code: socialState.invite.code, expiresAt: socialState.invite.expiresAt,
    policy: INVITE_CODE_POLICY };
}
const myInviteCode = () => socialState.invite.code || "····";
function setInviteCode(code, expiresAt) {
  socialState.invite = { code, expiresAt: Date.parse(expiresAt) || Date.now() + INVITE_CODE_POLICY.expiresAfterMs };
  const me = authSession()?.userId;
  if (me) store.set("moov-invite-code:" + me, code);
  store.set("moov-invite-code", code);
  store.set("moov-invite-code-created-at", Date.now());
}
/* Código próprio: o servidor guarda cifrado e devolve só para o dono.
   Na primeira abertura, o código que já estava neste aparelho é
   registrado no servidor se estiver livre, para continuar valendo;
   se outra pessoa já usa, gera um novo. */
async function ensureInviteCode(client) {
  const info = await client.getInviteCode();
  if (info?.active && info.code) { setInviteCode(info.code, info.expiresAt); return; }
  if (socialState.inviteAttempted) return;
  socialState.inviteAttempted = true;
  const me = authSession()?.userId;
  const local = store.get("moov-invite-code:" + me, "") || store.get("moov-invite-code", "");
  if (/^\d{4}$/.test(local)) {
    try {
      const claimed = await client.claimInviteCode(local);
      setInviteCode(claimed.code, claimed.expiresAt);
      return;
    } catch (error) {
      if (error?.code !== "code_taken") throw error;
    }
  }
  const rotated = await client.rotateInviteCode();
  setInviteCode(rotated.code, rotated.expiresAt);
}
async function regenerateInviteCode() {
  const client = socialClient();
  if (!client) throw new Error("Entre na sua conta para continuar.");
  const rotated = await client.rotateInviteCode();
  setInviteCode(rotated.code, rotated.expiresAt);
  return rotated.code;
}
function applyFriends(list) {
  socialState.friends = (list || []).map(p => friendFromProfile(rememberProfile(p), "accepted"));
}
function applyRequests(data) {
  socialState.incoming = (data?.incoming || []).map(r =>
    friendFromProfile(rememberProfile(r.from), "pending",
      { requestId: r.id, addedAt: Date.parse(r.createdAt) || Date.now() }));
  socialState.outgoing = (data?.outgoing || []).map(r =>
    friendFromProfile(rememberProfile(r.to), "pending",
      { requestId: r.id, addedAt: Date.parse(r.createdAt) || Date.now() }));
  announceUnreadConversations();
}
/* Selo do envelope no topo: quantas conversas têm não lidas
   (silenciadas/arquivadas fora, igual à lista) mais os pedidos
   de amizade recebidos pendentes. Pedido enviado não conta. */
function announceUnreadConversations() {
  window.dispatchEvent(new CustomEvent("moov-unread-changed", {
    detail: {
      conversations: socialState.conversations.filter(c =>
        (c.unreadCount || 0) > 0 && !c.muted && !c.archived).length,
      friendRequests: socialState.incoming.length,
    },
  }));
}
function applyConversations(items) {
  const previous = new Map(socialState.conversations.map(c => [c.id, c]));
  socialState.conversations = (items || []).map(conversationFromServer).filter(Boolean)
    .map(c => ({ ...c, lastMessage: c.lastMessage || previous.get(c.id)?.lastMessage || null }));
  announceUnreadConversations();
}
/* Carrega amigos, pedidos e conversas numa leva (4 chamadas em
   paralelo) e reusa o cache por 60 s: reabrir a página ou trocar de
   aba não relê o banco. Bloqueados só quando a aba Amigos abre. */
async function ensureSocialLoaded({ force = false } = {}) {
  const session = authSession();
  const client = socialClient();
  if (!session || !client) return false;
  if (socialState.userId !== session.userId) {
    clearSocialCache();
    socialState.userId = session.userId;
  }
  if (!force && socialState.loadedAt && Date.now() - socialState.loadedAt < 60000) return true;
  if (socialState.loading) return socialState.loading;
  socialState.loading = (async () => {
    try {
      const [friendData, requestData, convData] = await Promise.all([
        client.listFriends(), client.listFriendRequests(),
        client.listConversations({ limit: 50 }),
        ensureInviteCode(client),
      ]);
      applyFriends(friendData?.friends);
      applyRequests(requestData);
      applyConversations(convData?.items);
      socialState.loadedAt = Date.now();
      return true;
    } catch {
      return false;
    } finally {
      socialState.loading = null;
    }
  })();
  return socialState.loading;
}
async function loadBlocks() {
  const client = socialClient();
  if (!client || socialState.blocksLoaded) return;
  try {
    const data = await client.listBlocks();
    socialState.blocks = (data?.blocks || [])
      .map(p => friendFromProfile(rememberProfile(p), "accepted"));
    socialState.blocksLoaded = true;
  } catch {}
}
async function refreshSocialLists({ friends: withFriends = false, requests = false, convs = false } = {}) {
  const client = socialClient();
  if (!client || !authSession()) return;
  const jobs = [];
  if (withFriends) jobs.push(client.listFriends().then(d => applyFriends(d?.friends)));
  if (requests) jobs.push(client.listFriendRequests().then(applyRequests));
  if (convs) jobs.push(client.listConversations({ limit: 50 }).then(d => applyConversations(d?.items)));
  await Promise.allSettled(jobs);
  socialState.loadedAt = Date.now();
}
/* Histórico paginado: últimas 20, mais antigas sob demanda ao rolar.
   Reabrir a conversa reusa o que já está no cache. */
async function loadConversationMessages(conversationId, { older = false, refresh = false } = {}) {
  const client = socialClient();
  if (!client || !conversationId) return [];
  const cached = socialState.messages.get(conversationId);
  if (cached && !older && !refresh) return cached;
  const cursor = older ? socialState.cursors.get(conversationId) : null;
  if (older && !cursor) return cached || [];
  const data = await client.listMessages(conversationId, { cursor, limit: 20 });
  /* Fixadas da conversa (conteudo, mesmo fora da pagina): so vem
     na primeira pagina; pagina antiga mantem a lista atual. */
  if (Array.isArray(data?.pinnedMessages))
    socialState.pinned.set(conversationId,
      data.pinnedMessages.map(messageFromServer).filter(m => m && !m.deleted));
  const page = (data?.items || []).map(messageFromServer).filter(Boolean);
  const byId = new Map((cached || []).map(m => [m.id, m]));
  for (const m of page) {
    const before = byId.get(m.id);
    if (before?.tempId) m.tempId = before.tempId;
    byId.set(m.id, m);
  }
  // Citações de mensagens que chegaram na mesma página.
  for (const m of byId.values()) {
    if (m.replyToId && !m.quote) {
      const quoted = byId.get(m.replyToId);
      if (quoted) m.quote = { id: quoted.id, author: quoted.author,
        text: (quoted.text || "").slice(0, 160), title: quoted.share?.title || "" };
    }
  }
  const merged = [...byId.values()].sort((a, b) => b.at - a.at).slice(0, 500);
  socialState.messages.set(conversationId, merged);
  if (!older || cursor) socialState.cursors.set(conversationId, data?.nextCursor || null);
  const conv = socialState.conversations.find(c => c.id === conversationId);
  if (conv && merged[0]) conv.lastMessage = merged[0];
  return merged;
}
const syncMessages = async conversationId => {
  const id = conversationId || selectedConversation()?.id || "";
  if (id) await loadConversationMessages(id, { refresh: true }).catch(() => {});
  return allMessages();
};
function markConversationRead(id) {
  const conv = socialState.conversations.find(c => c.id === id);
  if (!conv) return false;
  const latest = (socialState.messages.get(id) || [])[0] || conv.lastMessage;
  conv.unreadCount = 0;
  announceUnreadConversations();
  const client = socialClient();
  if (client && latest?.id && conv.lastReadMessageId !== latest.id) {
    conv.lastReadMessageId = latest.id;
    client.markConversationRead(id, latest.id).catch(() => {});
  }
  return true;
}
async function requestFriend(input) {
  const code = String(input ?? "").trim();
  if (!/^\d{4}$/.test(code) || code === socialState.invite.code) return null;
  const client = socialClient();
  if (!client) throw new Error("Entre na sua conta para continuar.");
  try {
    await client.requestFriendByCode(code);
  } catch (error) {
    if (error?.status === 429 || error?.code === "rate_limited") {
      return { rateLimited: true,
        retryAfterMinutes: Math.max(1, Math.ceil((error.retryAfterSeconds || 3600) / 60)) };
    }
    throw error;
  }
  await refreshSocialLists({ requests: true });
  return { status: "pending" };
}
async function acceptFriendRequest(id) {
  const client = socialClient();
  // O servidor espera o id do pedido, não o do usuário.
  id = socialState.incoming.find(f => f.requestId === id || f.id === id)?.requestId || id;
  const result = await client.acceptFriendRequest(id);
  socialState.incoming = socialState.incoming.filter(f => f.requestId !== id);
  announceUnreadConversations();
  const friend = result?.friend
    ? friendFromProfile(rememberProfile(result.friend), "accepted") : null;
  if (friend && !socialState.friends.some(f => f.id === friend.id))
    socialState.friends = [...socialState.friends, friend];
  return friend || { status: "accepted" };
}
async function refuseFriendRequest(id) {
  id = socialState.incoming.find(f => f.requestId === id || f.id === id)?.requestId || id;
  await socialClient().refuseFriendRequest(id);
  socialState.incoming = socialState.incoming.filter(f => f.requestId !== id);
  announceUnreadConversations();
}
async function removeFriend(id) {
  const client = socialClient();
  const pending = socialState.outgoing.find(f => f.id === id);
  if (pending?.requestId) {
    await client.cancelFriendRequest(pending.requestId);
    socialState.outgoing = socialState.outgoing.filter(f => f.id !== id);
    return;
  }
  await client.removeFriend(id);
  socialState.friends = socialState.friends.filter(f => f.id !== id);
  socialState.conversations = socialState.conversations
    .filter(c => c.kind !== "dm" || c.memberIds[0] !== id);
}
async function blockFriend(id) {
  const target = [...socialState.friends, ...socialState.incoming, ...socialState.outgoing]
    .find(f => f.id === id || f.requestId === id);
  const userId = target?.userId || target?.id;
  if (!userId) return null;
  await socialClient().blockUser(userId);
  socialState.friends = socialState.friends.filter(f => f.id !== userId);
  socialState.incoming = socialState.incoming.filter(f => f.userId !== userId);
  announceUnreadConversations();
  socialState.outgoing = socialState.outgoing.filter(f => f.userId !== userId);
  socialState.conversations = socialState.conversations
    .filter(c => c.kind !== "dm" || c.memberIds[0] !== userId);
  if (socialState.blocksLoaded && target
      && !socialState.blocks.some(f => f.id === userId))
    socialState.blocks = [{ ...target, id: userId }, ...socialState.blocks];
  return target;
}
async function unblockFriend(id) {
  await socialClient().unblockUser(id);
  socialState.blocks = socialState.blocks.filter(f => f.id !== id);
}
function upsertConversation(serverConv) {
  const conv = conversationFromServer(serverConv);
  if (!conv) return null;
  const at = socialState.conversations.findIndex(c => c.id === conv.id);
  if (at >= 0) socialState.conversations[at] = { ...socialState.conversations[at], ...conv,
    lastMessage: conv.lastMessage || socialState.conversations[at].lastMessage };
  else socialState.conversations = [conv, ...socialState.conversations];
  return socialState.conversations.find(c => c.id === conv.id);
}
async function openDm(friendId) {
  const existing = socialState.conversations
    .find(c => c.kind === "dm" && c.memberIds[0] === friendId);
  if (existing && !existing.archived) return existing;
  const client = socialClient();
  if (existing?.archived) {
    await client.setConversationState(existing.id, { archived: false });
    existing.archived = false;
    return existing;
  }
  const data = await client.openDm(friendId);
  return upsertConversation(data?.conversation);
}
async function createGroup(title, memberIds) {
  const ok = new Set(acceptedFriends().map(f => f.id));
  const members = [...new Set(memberIds || [])].filter(id => ok.has(id));
  if (members.length < 2) return null;
  const data = await socialClient().createGroup({
    title: cleanMsgText(title, 60) || "Grupo", memberIds: members });
  return upsertConversation(data?.conversation);
}
async function renameGroup(id, title) {
  const clean = cleanMsgText(title, 60);
  if (!clean) return null;
  const data = await socialClient().renameGroup(id, clean);
  return upsertConversation(data?.conversation);
}
async function setGroupMembers(id, memberIds) {
  const ok = new Set(acceptedFriends().map(f => f.id));
  const members = [...new Set(memberIds || [])].filter(m => ok.has(m));
  if (members.length < 2) return null;
  const data = await socialClient().setGroupMembers(id, members);
  return upsertConversation(data?.conversation);
}
/* Imagem do grupo: qualquer membro ativo pode trocar/remover.
   O servidor guarda cifrada (AES-256-GCM, sem URL pública) e só
   decifra para participante; aqui fica o cache em memória por
   versão, buscado uma vez por versão. */
const GROUP_IMAGE_DATA_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
function groupImageUrl(c) {
  if (c?.kind !== "group" || !c.hasImage) return "";
  const cached = socialState.groupImages.get(c.id);
  return cached && cached.version === c.imageVersion ? cached.url : "";
}
function ensureGroupImages(list, repaint) {
  const client = socialClient();
  if (!client) return;
  for (const c of list || []) {
    if (c.kind !== "group") continue;
    if (!c.hasImage) { socialState.groupImages.delete(c.id); continue; }
    if (groupImageUrl(c) || socialState.groupImagesPending.has(c.id)) continue;
    socialState.groupImagesPending.add(c.id);
    const wanted = c.imageVersion;
    client.getGroupImage(c.id).then(data => {
      const img = data?.image;
      const url = img ? `data:${img.contentType};base64,${img.dataBase64}` : "";
      if (img && GROUP_IMAGE_DATA_RE.test(url) && url.length <= 400000) {
        socialState.groupImages.set(c.id,
          { version: Number(img.imageVersion) || wanted, url });
        repaint?.();
      } else if (!img) {
        socialState.groupImages.delete(c.id);
      }
    }).catch(() => {}).finally(() => socialState.groupImagesPending.delete(c.id));
  }
}
async function setGroupImage(id, image) {
  const data = await socialClient().setGroupImage(id, image);
  const conv = upsertConversation(data?.conversation);
  if (conv) {
    if (image && conv.hasImage) {
      socialState.groupImages.set(id, { version: conv.imageVersion,
        url: `data:${image.contentType};base64,${image.dataBase64}` });
    } else {
      socialState.groupImages.delete(id);
    }
  }
  return conv;
}
async function setConversationFlag(id, flag, value) {
  const conv = socialState.conversations.find(c => c.id === id);
  if (!conv || !["pinned", "muted", "archived"].includes(flag)) return null;
  const before = conv[flag];
  conv[flag] = value === true;
  try {
    await socialClient().setConversationState(id, { [flag]: conv[flag] });
  } catch {
    conv[flag] = before;
    toast("Não foi possível atualizar a conversa");
    return null;
  }
  return conv;
}
async function deleteConversation(id) {
  const target = socialState.conversations.find(c => c.id === id);
  if (!target) return null;
  await socialClient().leaveConversation(id);
  socialState.conversations = socialState.conversations.filter(c => c.id !== id);
  socialState.messages.delete(id);
  socialState.cursors.delete(id);
  if (msgSelectedConvId === id) selectConversation(null);
  return target;
}
function replaceCachedMessage(conversationId, tempId, message) {
  const list = (socialState.messages.get(conversationId) || [])
    .filter(m => m.id !== tempId && m.id !== message.id);
  socialState.messages.set(conversationId,
    [message, ...list].sort((a, b) => b.at - a.at).slice(0, 500));
  const conv = socialState.conversations.find(c => c.id === conversationId);
  if (conv) { conv.lastMessage = message; conv.lastMessageAt = message.at; }
}
async function postMessage(msg) {
  const conversationId = msg?.conversationId || selectedConversation()?.id || "";
  const conv = socialState.conversations.find(c => c.id === conversationId);
  if (!conv) return null;
  if (conv.archived) await setConversationFlag(conversationId, "archived", false);
  const text = cleanMsgText(msg?.text, 600);
  if (!text) return null;
  const tempId = "tmp-" + Date.now();
  const optimistic = { id: tempId, conversationId, at: Date.now(),
    author: authSession()?.displayName || "Você", authorId: authSession()?.userId,
    text, share: null, quote: msg.quote || null,
    replyToId: msg.quote?.id || null, reactions: {}, myReaction: "", pinned: false,
    sending: true };
  replaceCachedMessage(conversationId, tempId, optimistic);
  try {
    const data = await socialClient().sendMessage(conversationId, {
      text, share: null,
      replyToMessageId: msg.quote?.id || null });
    const saved = messageFromServer(data?.message);
    if (saved) {
      saved.quote = optimistic.quote;
      saved.tempId = tempId;
      replaceCachedMessage(conversationId, tempId, saved);
      markConversationRead(conversationId);
      return saved;
    }
    return optimistic;
  } catch (error) {
    /* Falha fica na conversa com "tentar de novo", sem sumir. */
    optimistic.sending = false; optimistic.failed = true;
    throw error;
  }
}
function findCachedMessage(id) {
  for (const list of socialState.messages.values()) {
    const found = list.find(m => m.id === id);
    if (found) return found;
  }
  for (const list of socialState.pinned.values()) {
    const found = list.find(m => m.id === id);
    if (found) return found;
  }
  return null;
}
async function reactMessage(id, reaction) {
  const message = findCachedMessage(id);
  if (!message || !MSG_REACTIONS.includes(reaction)) return null;
  const client = socialClient();
  const before = { ...message.reactions, my: message.myReaction };
  if (message.myReaction) {
    message.reactions[message.myReaction] =
      Math.max(0, (message.reactions[message.myReaction] || 1) - 1);
    if (!message.reactions[message.myReaction]) delete message.reactions[message.myReaction];
  }
  const removing = before.my === reaction;
  message.myReaction = removing ? "" : reaction;
  if (!removing) message.reactions[reaction] = (message.reactions[reaction] || 0) + 1;
  try {
    if (removing) await client.removeReaction(id);
    else await client.setReaction(id, reaction);
  } catch {
    await loadConversationMessages(message.conversationId, { refresh: true }).catch(() => {});
    toast("Não foi possível reagir");
  }
  return message;
}
async function removeMessage(id) {
  const message = findCachedMessage(id);
  if (!message || !isOwnMessage(message)) return null;
  await socialClient().deleteMessage(id);
  socialState.messages.set(message.conversationId,
    (socialState.messages.get(message.conversationId) || []).filter(m => m.id !== id));
  socialState.pinned.set(message.conversationId,
    (socialState.pinned.get(message.conversationId) || []).filter(m => m.id !== id));
  return message;
}
async function pinMessage(id) {
  const message = findCachedMessage(id);
  if (!message) return null;
  message.pinned = !message.pinned;
  try {
    await socialClient().setMessagePinned(id, message.pinned);
  } catch {
    message.pinned = !message.pinned;
    toast(message.pinned ? "Não foi possível desfixar" : "Não foi possível fixar");
    return null;
  }
  /* Barra de fixadas acompanha na hora, sem reler o servidor:
     fixada nova entra na frente (mais recente), desfixada sai. */
  const list = (socialState.pinned.get(message.conversationId) || [])
    .filter(m => m.id !== id);
  if (message.pinned) list.unshift(message);
  socialState.pinned.set(message.conversationId, list);
  return message;
}
async function editMessage(id, text) {
  const message = findCachedMessage(id);
  const clean = cleanMsgText(text, 600);
  if (!message || !isOwnMessage(message) || !clean) return null;
  const data = await socialClient().editMessage(id, {
    text: clean || null, share: shareToServer(message.share),
    replyToMessageId: message.replyToId || null });
  const saved = messageFromServer(data?.message);
  if (saved) {
    saved.quote = message.quote;
    saved.reactions = message.reactions;
    saved.myReaction = message.myReaction;
    saved.pinned = message.pinned;
    replaceCachedMessage(message.conversationId, id, saved);
    const pinnedList = socialState.pinned.get(message.conversationId);
    if (pinnedList) socialState.pinned.set(message.conversationId,
      pinnedList.map(m => m.id === id ? saved : m));
    return saved;
  }
  message.text = clean;
  message.editedAt = Date.now();
  return message;
}
/* Superfície global só em desenvolvimento; em produção nenhum script
   da mesma origem lê/apaga mensagens por aqui. */
if (devPreviewEnabled()) window.MoovMessages = Object.freeze({ list: allMessages, post: postMessage, sync: syncMessages,
  react: reactMessage, remove: removeMessage, pin: pinMessage, edit: editMessage,
  isOwnMessage, friends, acceptedFriends, requestFriend, friendRequests, acceptFriendRequest, refuseFriendRequest, myInviteCode, inviteCodeInfo, INVITE_CODE_POLICY, regenerateInviteCode, removeFriend, blockedFriends, blockFriend, unblockFriend, conversations, openDm, createGroup, selectedConversation, markConversationRead, conversationActivity, renameGroup, setGroupMembers, deleteConversation, setConversationFlag });
/* Estado da pagina de Mensagens entre renderizacoes (tempo real
   redesenha a pagina aberta sem jogar a pessoa para a lista nem
   fechar o painel que ela abriu). */
const msgUiState = { tab: "conversations", view: "list", archived: false,
  options: false };
/* Modais "Novo amigo"/"Novo grupo"/"Membros"/fixada:
   reaproveitam o modal padrao do app (#modal-backdrop, o
   mesmo de criar playlist/atalhos), com fechar pelo X,
   clique fora e Esc ja ligados nele. Abrir NAO empilha
   entrada no historico — so marca a entrada de Mensagens
   (modal:"friend"|"group"|"members"|"pinned"). Empilhar
   deixava uma entrada fantasma a cada abertura fechada
   pela interface, e fechar o modal grande depois consumia
   um fantasma por clique (2-3 cliques). Voltar fecha so o
   modal interno e retorna a mesma entrada (MoovHistoryLayers);
   fechar pela interface so apaga a marca. */
let msgModalKind = null;
let msgModalReopen = null;
let msgModalReturnPending = false;
function closeMsgModal() {
  if (!msgModalKind) return;
  const kind = msgModalKind;
  msgModalKind = null;
  const backdrop = document.getElementById("modal-backdrop");
  if (backdrop) backdrop.hidden = true;
  const modalBody = document.getElementById("modal-body");
  if (modalBody) modalBody.innerHTML = "";
  if (history.state?.modal === kind)
    window.MoovHistoryLayers?.unmark("modal");
}
window.MoovHistoryLayers?.onBack(() => {
  if (!msgModalKind) return false;
  closeMsgModal();
  msgModalReturnPending = true;
  history.forward();
  return true;
}, 10);
window.MoovHistoryLayers?.onReturn(() => {
  if (!msgModalReturnPending) return false;
  msgModalReturnPending = false;
  window.MoovHistoryLayers.unmark("modal");
  return true;
});
/* X, clique fora e Esc fecham pelo modal padrao; aqui so
   sincroniza o estado e consome a marca do historico. */
document.addEventListener("click", e => {
  if (!msgModalKind) return;
  if (e.target?.id === "modal-backdrop" || e.target?.closest?.("#modal-close"))
    closeMsgModal();
});
document.addEventListener("keydown", e => {
  if (msgModalKind && e.key === "Escape") closeMsgModal();
});
async function messagesPage(push = true, { opening = false } = {}) {
  if (msgUiState.tab === "friends") msgUiState.view = "list";
  /* Skeleton a cada abertura do modal (pedido do Felipe): abrir
     mostra o esqueleto no mesmo layout enquanto carrega/atualiza
     — nao so na primeira vez da sessao — e troca pelo conteudo
     quando pronto, com um minimo breve para nao piscar nem
     mostrar conteudo velho. Com cache fresco a espera e so esse
     minimo; sem cache, dura o carregamento. Redesenho com a
     pagina ja aberta (tempo real) nunca troca pelo esqueleto. */
  const pageSession = authSession();
  const hasSocialCache = !!pageSession
    && socialState.userId === pageSession.userId && socialState.loadedAt > 0;
  const cachedConv = hasSocialCache ? selectedConversation() : null;
  const convNeedsLoad = !!cachedConv && !socialState.messages.has(cachedConv.id);
  const realPageOpen = !!body?.querySelector(".tv-msg-wrap:not(.tv-msg-page-skel)");
  const skeletonSince = Date.now();
  const showSkeleton = pageSession && socialClient() && !realPageOpen
    && (opening || !hasSocialCache || convNeedsLoad)
    && !body?.querySelector(".tv-msg-page-skel");
  if (showSkeleton) {
    const skelRow = `<div class="tv-skel-row"><span class="tv-skel-line tv-skel-circle tv-skel-avatar"></span><span class="tv-skel-row-main"><span class="tv-skel-line tv-skel-name"></span><span class="tv-skel-line tv-skel-preview"></span></span><span class="tv-skel-line tv-skel-when"></span></div>`;
    render(`<div class="tv-msg-wrap tv-msg-page-skel" data-msg-view="${msgUiState.view}" role="status" aria-label="Carregando mensagens">
    <span class="tv-sr-only">Carregando…</span>
    <aside class="tv-msg-side" aria-hidden="true">
      <div class="tv-msg-side-head"><span class="tv-skel-line tv-skel-head-title"></span><span class="tv-skel-line tv-skel-circle tv-skel-head-action"></span></div>
      <div class="tv-skel-tabs"><span class="tv-skel-line tv-skel-tab"></span><span class="tv-skel-line tv-skel-tab short"></span></div>
      <div class="tv-social"><span class="tv-skel-line tv-skel-search"></span>${skelRow.repeat(6)}</div>
    </aside>
    <section class="tv-msg-thread" aria-hidden="true">
      <div class="tv-msg-thread-head"><span class="tv-skel-line tv-skel-circle tv-skel-thread-avatar"></span><span class="tv-skel-line tv-skel-thread-name"></span></div>
      <div class="tv-skel-feed"><div class="tv-msg-skel"><i></i><i></i><i></i><i></i></div></div>
      <div class="tv-skel-composer"><span class="tv-skel-line tv-skel-composer-field"></span><span class="tv-skel-line tv-skel-circle tv-skel-composer-send"></span></div>
    </section>
  </div>`, { name: "messages", tab: "messages" }, false);
  }
  /* Servidor primeiro (cache de 60 s): a página já nasce com amigos,
     pedidos, conversas e o código próprio reais. */
  const socialOk = await ensureSocialLoaded();
  if (!socialOk && authSession()) toast("Não foi possível carregar suas conversas");
  if (msgUiState.tab === "friends") await loadBlocks();
  const initialConv = selectedConversation();
  if (initialConv) await loadConversationMessages(initialConv.id).catch(() => {});
  /* Minimo breve do esqueleto na abertura: com cache fresco o
     conteudo chegaria no mesmo quadro e o esqueleto so piscaria. */
  if (opening && showSkeleton) {
    const wait = 350 - (Date.now() - skeletonSince);
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
  }
  /* Fechou enquanto carregava: nao pinta Mensagens na tela atras. */
  if (!document.getElementById("moov-messages-page")) return;
  const tabBtn = (key, label) => `<button type="button" role="tab" id="tv-msg-tab-${key}" data-msg-tab="${key}" aria-controls="tv-msg-panel-${key}" aria-selected="${msgUiState.tab === key}" tabindex="${msgUiState.tab === key ? 0 : -1}"${msgUiState.tab === key ? ' class="is-active"' : ""}>${label}</button>`;
  render(`<div class="tv-msg-wrap" data-msg-view="${msgUiState.view}">
    <aside class="tv-msg-side">
    <div class="tv-msg-side-head">
      <h1>Social</h1>
      <span class="tv-msg-new-wrap">
        <button type="button" class="tv-msg-group-toggle" data-msg-new-toggle aria-haspopup="menu" aria-expanded="false" aria-controls="tv-msg-new-menu" aria-label="Novo amigo ou grupo" title="Novo amigo ou grupo">${tvIcon("user-plus",18)}<span class="tv-sr-only">Novo amigo ou grupo</span></button>
        <span class="tv-msg-new-menu" id="tv-msg-new-menu" role="menu" hidden>
          <button type="button" role="menuitem" data-msg-new="friend">${tvIcon("user-plus",16)} Novo amigo</button>
          <button type="button" role="menuitem" data-msg-new="group">${tvIcon("users",16)} Novo grupo</button>
        </span>
      </span>
    </div>
    <div class="tv-msg-tabs" role="tablist" aria-label="Social">
      ${tabBtn("conversations", "Conversas")}
      ${tabBtn("friends", "Amigos")}
    </div>
    <div class="tv-social">
      <section class="tv-social-card" aria-label="Amigos" id="tv-msg-panel-friends" role="tabpanel" aria-labelledby="tv-msg-tab-friends" data-msg-panel="friends"${msgUiState.tab === "friends" ? "" : " hidden"}>
        <div class="tv-friend-code">
          <span class="tv-friend-code-label">Seu código</span>
          <span class="tv-friend-code-row">
            <b id="tv-invite-code" class="tv-invite-code" title="Válido até ${fmtDate(new Date(inviteCodeInfo().expiresAt).toISOString().slice(0, 10))}">${esc(myInviteCode())}</b>
            <button type="button" class="tv-msg-clear tv-friend-code-btn" data-invite-copy aria-label="Copiar código" title="Copiar código">${tvIcon("copy",16)}</button>
            <button type="button" class="tv-msg-clear tv-friend-code-btn" data-invite-regenerate aria-label="Novo código" title="Novo código">${tvIcon("refresh",16)}</button>
          </span>
        </div>
        <label class="tv-searchbox">${ICON_SEARCH}<input type="search" maxlength="120" id="tv-friend-search" placeholder="Buscar entre seus amigos…" aria-label="Buscar entre seus amigos" enterkeyhint="search" autocomplete="off"></label>
        <div id="tv-friend-requests" class="tv-social-list"></div>
        <div id="tv-friend-list" class="tv-social-list"></div>
        <div id="tv-blocked-list" class="tv-social-list"></div>
      </section>
      <section class="tv-social-card" aria-label="Conversas" id="tv-msg-panel-conversations" role="tabpanel" aria-labelledby="tv-msg-tab-conversations" data-msg-panel="conversations"${msgUiState.tab === "conversations" ? "" : " hidden"}>
        <label class="tv-searchbox">${ICON_SEARCH}<input type="search" maxlength="120" id="tv-conv-search" placeholder="Buscar conversa ou grupo…" aria-label="Buscar conversa ou grupo" enterkeyhint="search" autocomplete="off"></label>
        <div id="tv-conv-archive-toggle" class="tv-group-members"></div>
        <div id="tv-conv-list" class="tv-social-list"></div>
      </section>
    </div>
    </aside>
    <section class="tv-msg-thread" aria-label="Conversa">
    <div class="tv-msg-thread-head"><button type="button" class="tv-back tv-msg-back" data-msg-back aria-label="Voltar para conversas">${tvIcon("arrow-left",18)}</button><span class="tv-msg-thread-avatar" id="tv-msg-thread-avatar" aria-hidden="true"></span><span class="tv-msg-thread-main"><b id="tv-msg-thread-title">Conversa</b><small class="tv-msg-thread-sub" id="tv-msg-thread-sub"></small></span>
      <span class="tv-msg-thread-tools" id="tv-msg-thread-tools">
        <span class="tv-msg-options-wrap">
          <button type="button" class="tv-msg-tool" data-conv-options-toggle aria-haspopup="menu" aria-expanded="${msgUiState.options}" aria-controls="tv-conv-options-panel" aria-label="Opções da conversa" title="Opções da conversa">${tvIcon("ellipsis-vertical",18)}</button>
          <span class="tv-conv-options-panel" id="tv-conv-options-panel" role="menu"${msgUiState.options ? "" : " hidden"}>
            <span id="tv-conv-actions"></span>
          </span>
        </span>
      </span>
    </div>
    <div class="tv-msg-pinned-bar" id="tv-msg-pinned-bar" hidden></div>
    <div class="tv-msg-feed" id="tv-msg-feed"></div>
    <form class="tv-msg-composer" id="tv-msg-form">
      <div class="tv-msg-replying" id="tv-msg-replying" hidden></div>
      <div class="tv-msg-composer-row">
        <span class="tv-msg-text-wrap"><textarea id="tv-msg-text" maxlength="600" rows="1" placeholder="Mensagem" aria-label="Mensagem" enterkeyhint="send"></textarea><span class="tv-msg-char" id="tv-msg-char" hidden></span></span>
        <button type="submit" class="tv-msg-send" id="tv-msg-send" aria-label="Enviar mensagem" title="Enviar" disabled>${tvIcon("send",19)}</button>
      </div>
    </form>
    </section>
  </div>`, { name: "messages", tab: "messages" }, push);
  /* Paineis discretos (sem caixas empilhadas): botao abre/fecha e o
     estado sobrevive a redesenhos do tempo real. */
  const setPanel = (key, open) => {
    msgUiState[key] = open;
    const panel = body.querySelector("#tv-conv-options-panel");
    const btn = body.querySelector("[data-conv-options-toggle]");
    if (panel) panel.hidden = !open;
    btn?.setAttribute("aria-expanded", String(open));
    return panel;
  };
  const closePanels = (except = "") => {
    if (except !== "options" && msgUiState.options) setPanel("options", false);
  };
  body.querySelector("[data-conv-options-toggle]")?.addEventListener("click", () => {
    const open = !msgUiState.options;
    closePanels("options");
    setPanel("options", open);
  });
  body.querySelector(".tv-msg-wrap")?.addEventListener("click", e => {
    if (msgUiState.options && !e.target.closest(".tv-msg-options-wrap")) {
      setPanel("options", false);
    }
  });
  body.querySelector(".tv-msg-wrap")?.addEventListener("keydown", e => {
    if (e.key !== "Escape" || !msgUiState.options) return;
    e.preventDefault(); e.stopPropagation();
    closePanels();
    body.querySelector("[data-conv-options-toggle]")
      ?.focus({ preventScroll: true });
  });
  body.querySelectorAll("[data-msg-tab]").forEach(tab => tab.addEventListener("click", () => {
    const target = tab.dataset.msgTab;
    msgUiState.tab = target;
    body.querySelectorAll("[data-msg-tab]").forEach(t => {
      const on = t === tab;
      t.classList.toggle("is-active", on);
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
    });
    /* Aba troca so a coluna esquerda; a conversa segue visivel no PC. */
    body.querySelectorAll("[data-msg-panel]").forEach(panel => { panel.hidden = panel.dataset.msgPanel !== target; });
    msgUiState.view = "list";
    body.querySelector(".tv-msg-wrap")?.setAttribute("data-msg-view", "list");
    /* Bloqueados só são lidos quando a aba Amigos abre. */
    if (target === "friends") loadBlocks().then(() => paintSocial());
  }));
  body.querySelector(".tv-msg-tabs")?.addEventListener("keydown", e => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    const tabs = [...body.querySelectorAll("[data-msg-tab]")];
    const i = tabs.indexOf(document.activeElement); if (i < 0) return;
    e.preventDefault();
    const next = e.key === "Home" ? tabs[0] : e.key === "End" ? tabs[tabs.length - 1]
      : tabs[(i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length];
    next.focus(); next.click();
  });
  let replyTo = null;
  let editingId = null;
  const feed = body.querySelector("#tv-msg-feed");
  const normMsg = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  let currentConv = selectedConversation();
  const msgWrap = body.querySelector(".tv-msg-wrap");
  const setMsgView = view => { msgUiState.view = view; if (msgWrap) msgWrap.dataset.msgView = view; };
  body.querySelector("[data-msg-back]")?.addEventListener("click", () => setMsgView("list"));
  const avatarHtml = (name, url) => /^https:\/\//.test(String(url || ""))
    ? `<span class="tv-msg-avatar"><img src="${esc(url)}" alt="" referrerpolicy="no-referrer" loading="lazy" decoding="async"></span>`
    : `<span class="tv-msg-avatar" aria-hidden="true">${esc((name || "?").trim().charAt(0).toUpperCase() || "?")}</span>`;
  const convAvatar = c => {
    if (c?.kind === "group") {
      const url = groupImageUrl(c);
      return url
        ? `<span class="tv-msg-avatar" aria-hidden="true"><img src="${esc(url)}" alt="" decoding="async"></span>`
        : `<span class="tv-msg-avatar" aria-hidden="true">${tvIcon("messages-square",20)}</span>`;
    }
    return avatarHtml(conversationTitle(c), c?.members?.[0]?.avatarUrl);
  };
  /* Composer: cresce com o texto ate o teto, enviar so com texto. */
  const updateComposer = () => {
    const el = body.querySelector("#tv-msg-text"); if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.max(46, Math.min(el.scrollHeight, 140)) + "px";
    el.style.overflowY = el.scrollHeight > 140 ? "auto" : "hidden";
    const ch = body.querySelector("#tv-msg-char");
    if (ch) { ch.hidden = el.value.length < 480; ch.textContent = `${el.value.length}/600`; }
    const send = body.querySelector("#tv-msg-send");
    if (send) send.disabled = !el.value.trim();
  };
  if (currentConv) markConversationRead(currentConv.id);
  const allDrafts = () => { const d = store.get("moov-msg-drafts", {}); return d && typeof d === "object" && !Array.isArray(d) ? d : {}; };
  const draftFor = id => { const d = allDrafts()[id]; return d && typeof d === "object" ? d : null; };
  const draftPreview = id => { const d = draftFor(id); return d && typeof d.text === "string" ? d.text.trim().slice(0, 600) : ""; };
  const applyDraft = () => {
    const legacy = currentConv && !draftFor(currentConv.id) ? store.get("moov-msg-draft", null) : null;
    const src = (currentConv && draftFor(currentConv.id)) || (legacy && typeof legacy === "object" ? legacy : null);
    const textEl = body.querySelector("#tv-msg-text");
    textEl.value = typeof src?.text === "string" ? src.text.slice(0, 600) : "";
    replyTo = null; editingId = null;
    const rb = body.querySelector("#tv-msg-replying"); if (rb) { rb.hidden = true; rb.innerHTML = ""; }
    updateComposer();
  };
  const clearDraft = () => {
    if (currentConv) { const d = allDrafts(); delete d[currentConv.id]; store.set("moov-msg-drafts", d); }
    store.set("moov-msg-draft", null);
  };
  /* Barra de mensagem fixada: mostra a mais recente (e quantas
     sao). Clicar abre painel com a(s) fixada(s) inteira(s), sem
     rolar o historico nem carregar paginas antigas: o conteudo
     ja veio do servidor junto da primeira pagina, so dos pins. */
  const pinnedList = () => currentConv
    ? (socialState.pinned.get(currentConv.id) || []) : [];
  const pinnedPreview = m => m.text
    || (m.share ? (MSG_KINDS[m.share.kind] || "Compartilhado") + ": " + m.share.title : "Mensagem");
  /* Troca de HTML so quando muda: redesenhar igual recarrega
     avatares, fecha menus abertos e pisca a lista a cada
     tempo real/envio. */
  const htmlCache = new WeakMap();
  const setHtml = (el, html) => {
    if (!el || htmlCache.get(el) === html) return;
    htmlCache.set(el, html);
    el.innerHTML = html;
  };
  const paintPinnedBar = () => {
    const bar = body.querySelector("#tv-msg-pinned-bar");
    if (!bar) return;
    const list = pinnedList();
    if (!currentConv || !list.length) { bar.hidden = true; setHtml(bar, ""); return; }
    const first = list[0];
    bar.hidden = false;
    setHtml(bar, `<button type="button" class="tv-msg-pinned-main" data-pinned-open
      aria-label="Ver ${list.length === 1 ? "mensagem fixada" : list.length + " mensagens fixadas"}">
      <span class="tv-msg-pinned-icon" aria-hidden="true">${tvIcon("pin",16)}</span>
      <span class="tv-msg-pinned-text"><small>Mensagem fixada${list.length > 1 ? " · " + list.length : ""}</small>
      <span><b>${esc(isOwnMessage(first) ? "Você" : first.author || "Usuário")}:</b> ${esc(pinnedPreview(first))}</span></span>
      </button>
      <button type="button" class="tv-msg-pinned-unpin" data-pinned-unpin="${esc(first.id)}"
        aria-label="Desfixar esta mensagem" title="Desfixar">${tvIcon("x",16)}</button>`);
  };
  const openPinnedPanel = () => {
    const list = pinnedList();
    if (!list.length) return;
    const backdrop = document.getElementById("modal-backdrop");
    const modalBody = document.getElementById("modal-body");
    const modalTitle = document.getElementById("modal-title");
    if (!backdrop || !modalBody || !modalTitle) return;
    modalTitle.textContent = list.length === 1 ? "Mensagem fixada" : "Mensagens fixadas";
    const when = at => new Date(at).toLocaleString("pt-BR",
      { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
    modalBody.innerHTML = `<div class="tv-pinned-panel">${list.map(m => {
      const own = isOwnMessage(m);
      const name = own ? "Você" : m.author || "Usuário";
      const avatarUrl = own ? authSession()?.avatarUrl
        : socialState.profiles.get(m.authorId)?.avatarUrl;
      return `
      <article class="tv-pinned-item${own ? " is-own" : ""}">
        <header class="tv-pinned-head">${avatarHtml(name, avatarUrl)}
          <span class="tv-pinned-who"><b>${esc(name)}</b>
          <small>${esc(when(m.at))}</small></span></header>
        <div class="tv-pinned-bubble">
          ${m.quote ? `<div class="tv-pinned-quote"><b>${esc(m.quote.author)}</b>${esc(m.quote.text || m.quote.title)}</div>` : ""}
          ${m.share ? `<p class="tv-pinned-share">${esc(MSG_KINDS[m.share.kind] || "Compartilhado")}: <b>${esc(m.share.title)}</b>${m.share.sub ? " — " + esc(m.share.sub) : ""}</p>` : ""}
          ${m.text ? `<p>${esc(m.text)}</p>` : ""}
        </div>
        <div class="tv-pinned-foot">
          <button type="button" class="tv-pinned-unpin" data-pinned-panel-unpin="${esc(m.id)}">${tvIcon("pin",15)}<span>Desfixar</span></button>
        </div>
      </article>`; }).join("")}</div>`;
    backdrop.hidden = false;
    msgModalKind = "pinned";
    window.MoovHistoryLayers?.mark({ modal: "pinned" });
    msgModalReopen = () => openPinnedPanel();
    modalBody.querySelectorAll("[data-pinned-panel-unpin]").forEach(btn =>
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        const done = await pinMessage(btn.dataset.pinnedPanelUnpin);
        paintSocial(); paint();
        if (done) {
          toast("Mensagem desfixada");
          if (pinnedList().length) openPinnedPanel(); else closeMsgModal();
        } else btn.disabled = false;
      }));
  };
  const paintSocial = () => {
    const reqCount = friendRequests().length;
    /* Selo da aba Conversas: quantas conversas têm não lidas
       (silenciadas/arquivadas fora, igual ao selo do envelope). */
    const unreadConvs = conversations().filter(c =>
      (c.unreadCount || 0) > 0 && !c.muted && !c.archived).length;
    const convsTab = body.querySelector('[data-msg-tab="conversations"]');
    if (convsTab) {
      setHtml(convsTab, unreadConvs
        ? `Conversas <span class="tv-msg-tab-badge" aria-hidden="true">${unreadConvs > 9 ? "9+" : unreadConvs}</span>`
        : "Conversas");
      convsTab.setAttribute("aria-label", unreadConvs
        ? `Conversas, ${unreadConvs} ${unreadConvs === 1 ? "conversa" : "conversas"} com mensagens não lidas`
        : "Conversas");
    }
    const friendsTab = body.querySelector('[data-msg-tab="friends"]');
    if (friendsTab) {
      setHtml(friendsTab, reqCount
        ? `Amigos <span class="tv-msg-tab-badge" aria-hidden="true">${reqCount > 9 ? "9+" : reqCount}</span>`
        : "Amigos");
      friendsTab.setAttribute("aria-label", reqCount
        ? `Amigos, ${reqCount} ${reqCount === 1 ? "pedido" : "pedidos"} de amizade recebidos`
        : "Amigos");
    }
    const q = normMsg(body.querySelector("#tv-friend-search")?.value.trim());
    const reqs = friendRequests();
    setHtml(body.querySelector("#tv-friend-requests"), reqs.length
      ? `<p class="tv-msg-count">Pedidos recebidos</p>` + reqs.map(f => `<div class="tv-friend">${avatarHtml(f.name, f.avatarUrl)}<span class="tv-friend-main"><b>${esc(f.name)}</b>${f.handle ? `<small>@${esc(f.handle)}</small>` : ""}</span><span style="flex:1"></span><button type="button" class="tv-msg-tool" data-friend-accept="${esc(f.requestId)}">Aceitar</button><details class="tv-mini-more"><summary aria-haspopup="menu" aria-label="Mais ações para ${esc(f.name)}">${tvIcon("ellipsis",18)}</summary><div class="tv-mini-menu" role="menu"><button type="button" class="tv-chip" data-friend-refuse="${esc(f.requestId)}">${tvIcon("x",16)} Recusar</button><button type="button" class="tv-chip" data-friend-block="${esc(f.id)}">${tvIcon("ban",16)} Bloquear</button></div></details></div>`).join("")
      : "");
    const mine = friends().filter(f => !q || normMsg(f.name + " @" + f.handle).includes(q));
    setHtml(body.querySelector("#tv-friend-list"), mine.length ? mine.map(f => `<div class="tv-friend${f.status === "accepted" ? " tv-friend-open" : ""}"${f.status === "accepted" ? ` data-friend-dm="${esc(f.id)}" role="button" tabindex="0" aria-label="Conversar com ${esc(f.name)}"` : ""}>${avatarHtml(f.name, f.avatarUrl)}<span class="tv-friend-main"><b>${esc(f.name)}</b><small>${f.status === "accepted" ? "Amigo" : "Pedido enviado · aguardando aceite"}${f.handle ? " · @" + esc(f.handle) : ""}</small></span><details class="tv-mini-more"><summary aria-haspopup="menu" aria-label="Mais ações para ${esc(f.name)}">${tvIcon("ellipsis",18)}</summary><div class="tv-mini-menu" role="menu"><button type="button" class="tv-chip" data-friend-remove="${esc(f.id)}">${tvIcon("user-minus",16)} Remover</button><button type="button" class="tv-chip" data-friend-block="${esc(f.id)}">${tvIcon("ban",16)} Bloquear</button></div></details></div>`).join("")
      : `<p class="tv-msg-count">${q ? "Nenhum amigo com esse nome." : "Nenhum amigo ainda. Adicione pelo código de 4 dígitos."}</p>`);
    const blocked = blockedFriends();
    setHtml(body.querySelector("#tv-blocked-list"), blocked.length
      ? `<p class="tv-msg-count">Bloqueados</p>` + blocked.map(f => `<div class="tv-friend">${avatarHtml(f.name, f.avatarUrl)}<span class="tv-friend-main"><b>${esc(f.name)}</b>${f.handle ? `<small>@${esc(f.handle)}</small>` : ""}</span><span style="flex:1"></span><button type="button" class="tv-msg-tool" data-friend-unblock="${esc(f.id)}">Desbloquear</button></div>`).join("")
      : "");
    const msgs = allMessages();
    const cq = normMsg(body.querySelector("#tv-conv-search")?.value.trim());
    const archivedCount = conversations().filter(c => c.archived).length;
    setHtml(body.querySelector("#tv-conv-archive-toggle"), archivedCount
      ? `<button type="button" class="tv-msg-tool" data-conv-show-archived aria-pressed="${msgUiState.archived ? "true" : "false"}">${msgUiState.archived ? "Conversas ativas" : "Arquivadas (" + archivedCount + ")"}</button>` : "");
    const convs = conversations().map(c => ({ c, ...conversationActivity(c, msgs) }))
      .filter(({ c }) => msgUiState.archived ? c.archived : !c.archived)
      .filter(({ c, last }) => !cq || normMsg(conversationTitle(c) + " " + (last?.text || "") + " " + (last?.share?.title || "") + " " + draftPreview(c.id)).includes(cq))
      .sort((a, b) => (Number(b.c.pinned) - Number(a.c.pinned)) || (b.at - a.at));
    const convWhen = at => {
      if (!at) return "";
      const d = new Date(at), now = new Date();
      const sameDay = d.toDateString() === now.toDateString();
      if (sameDay) return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
      if (now - d < 7 * 86400e3) return d.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
      return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" });
    };
    setHtml(body.querySelector("#tv-conv-list"), convs.length ? convs.map(({ c, last, unread }) => {
      const draftText = draftPreview(c.id);
      const preview = last ? ((isOwnMessage(last) ? "Você: " : c.kind === "group" ? (last.author || "") + ": " : "")
        + (last.text || (last.share ? (MSG_KINDS[last.share.kind] || "Compartilhado") + ": " + last.share.title : "")))
        : (c.kind === "group" ? c.memberIds.length + 1 + " membros" : "Conversa particular");
      const when = convWhen(last?.at || c.lastMessageAt);
      const flags = `${c.pinned ? `<span title="Fixada">${tvIcon("pin",13)}</span>` : ""}${c.muted ? `<span title="Silenciada">${tvIcon("bell-off",13)}</span>` : ""}${c.archived ? `<span title="Arquivada">${tvIcon("archive",13)}</span>` : ""}`;
      return `<button type="button" class="tv-conv${currentConv?.id === c.id ? " is-on" : ""}${unread && !c.muted ? " is-unread" : ""}" data-conv="${esc(c.id)}" aria-label="${esc(conversationTitle(c))}${c.pinned ? ", fixada" : ""}${c.muted ? ", silenciada" : ""}${c.archived ? ", arquivada" : ""}${unread && !c.muted ? ", " + unread + " não lidas" : ""}${draftText ? ", com rascunho" : ""}"><span class="tv-conv-avatar">${convAvatar(c)}</span><span class="tv-conv-main"><b>${esc(conversationTitle(c))}${flags ? `<span class="tv-conv-flags" aria-hidden="true">${flags}</span>` : ""}</b>${draftText ? `<small class="tv-conv-draft">Rascunho: ${esc(draftText)}</small>` : `<small>${esc(preview)}</small>`}</span><span class="tv-conv-side">${when ? `<span class="tv-conv-when">${esc(when)}</span>` : ""}${unread && !c.muted && currentConv?.id !== c.id ? `<span class="tv-conv-unread">${unread > 99 ? "99+" : unread}</span>` : ""}</span></button>`;
    }).join("")
      : `<p class="tv-msg-count">${cq ? "Nenhuma conversa com esse nome." : msgUiState.archived ? "Nenhuma conversa arquivada." : "Nenhuma conversa ainda."}</p>`);
    const threadTitle = body.querySelector("#tv-msg-thread-title");
    if (threadTitle) threadTitle.textContent = currentConv ? conversationTitle(currentConv) : "Conversa";
    const threadAvatar = body.querySelector("#tv-msg-thread-avatar");
    if (threadAvatar) setHtml(threadAvatar, currentConv ? convAvatar(currentConv) : "");
    const threadSub = body.querySelector("#tv-msg-thread-sub");
    if (threadSub) threadSub.textContent = currentConv?.kind === "group"
      ? (currentConv.memberIds.length + 1) + " membros" : "";
    /* Sem conversa: direita limpa, sem ferramentas nem compositor. */
    const threadHead = body.querySelector(".tv-msg-thread-head");
    if (threadHead) threadHead.hidden = !currentConv;
    const threadTools = body.querySelector("#tv-msg-thread-tools");
    if (threadTools) threadTools.hidden = !currentConv;
    const composer = body.querySelector("#tv-msg-form");
    if (composer) composer.hidden = !currentConv;
    const optionsPanel = body.querySelector("#tv-conv-options-panel");
    if (optionsPanel) optionsPanel.hidden = !currentConv || !msgUiState.options;
    if (!currentConv && msgUiState.view === "thread") setMsgView("list");
    setHtml(body.querySelector("#tv-conv-actions"), currentConv
      ? `<div class="tv-conv-actions-row"><button type="button" class="tv-msg-tool" data-conv-pin aria-pressed="${currentConv.pinned ? "true" : "false"}">${tvIcon("pin",16)} ${currentConv.pinned ? "Desfixar conversa" : "Fixar conversa"}</button><button type="button" class="tv-msg-tool" data-conv-mute aria-pressed="${currentConv.muted ? "true" : "false"}">${tvIcon(currentConv.muted ? "bell" : "bell-off",16)} ${currentConv.muted ? "Reativar avisos" : "Silenciar"}</button><button type="button" class="tv-msg-tool" data-conv-archive aria-pressed="${currentConv.archived ? "true" : "false"}">${tvIcon("archive",16)} ${currentConv.archived ? "Desarquivar" : "Arquivar"}</button>${currentConv.kind === "group" ? `<button type="button" class="tv-msg-tool" data-conv-rename>${tvIcon("pencil",16)} Renomear grupo</button><button type="button" class="tv-msg-tool" data-conv-image aria-haspopup="dialog">${tvIcon("image",16)} Imagem do grupo</button><button type="button" class="tv-msg-tool" data-conv-members aria-haspopup="dialog">${tvIcon("users",16)} Membros (${currentConv.memberIds.length})</button>` : ""}<button type="button" class="tv-msg-tool is-danger" data-conv-delete>${tvIcon(currentConv.kind === "group" ? "log-out" : "trash-2",16)} ${currentConv.kind === "group" ? "Sair do grupo" : "Apagar conversa"}</button></div>`
      : "");
    paintPinnedBar();
    ensureGroupImages(conversations(), paintSocial);
  };
  let feedPainted = false;
  /* Linhas ja na tela, por chave: enviar/receber/reagir/editar
     reaproveita o no existente em vez de redesenhar a conversa
     inteira (era o piscao: innerHTML novo reiniciava a animacao
     de todas as bolhas, 3x por envio). */
  const feedNodes = new Map();
  let feedConvId = null;
  let feedMaxAt = 0;
  const paint = (opts = {}) => {
    const nearBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 160;
    const prevHeight = feed.scrollHeight;
    const cached = currentConv ? socialState.messages.get(currentConv.id) : null;
    const all = currentConv ? allMessages().filter(m => m.conversationId === currentConv.id) : [];
    /* Links seguros no texto: só https:// vira link clicável; todo o resto continua escapado. */
    const richText = value => {
      const text = String(value ?? "");
      const re = /https:\/\/[^\s<>"']+/gi;
      let out = "", last = 0, m;
      while ((m = re.exec(text))) {
        let url = m[0], trail = "";
        while (/[.,;:!?)]$/.test(url) && !url.endsWith(")")) { trail = url.slice(-1) + trail; url = url.slice(0, -1); }
        if (url.endsWith(")") && (url.split("(").length - 1) < (url.split(")").length - 1)) { trail = ")" + trail; url = url.slice(0, -1); }
        out += esc(text.slice(last, m.index));
        const clean = safeUrl(url);
        out += clean
          ? `<a class="tv-msg-text-link" href="${esc(clean)}" target="_blank" rel="noopener noreferrer" title="Abre em nova guia: ${esc(new URL(clean).hostname)}" aria-label="${esc(clean)} (abre em nova guia)">${esc(url)}</a>` + esc(trail)
          : esc(url + trail);
        last = m.index + m[0].length;
      }
      return out + esc(text.slice(last));
    };
    /* Cronologica: antiga em cima, nova embaixo. */
    const list = [...all].sort((a, b) => a.at - b.at);
    const clock = at => new Date(at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    const shareIcons = { movie: "film", series: "tv", song: "music", album: "disc", playlist: "headphones", artist: "mic" };
    const dayKey = at => { const d = new Date(at); return d.getFullYear() + "-" + d.getMonth() + "-" + d.getDate(); };
    const dayLabel = at => {
      const today = dayKey(Date.now()), yesterday = dayKey(Date.now() - 86400e3), key = dayKey(at);
      if (key === today) return "Hoje";
      if (key === yesterday) return "Ontem";
      return new Date(at).toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" });
    };
    const authorColors = ["#ff8a90", "#ffb86b", "#7ee2a8", "#7cc7ff", "#c39bff", "#ffd166"];
    const authorColor = id => authorColors[[...String(id || "")].reduce((a, ch) => a + ch.charCodeAt(0), 0) % authorColors.length];
    const isGroup = currentConv?.kind === "group";
    let prevDay = null;
    const items = currentConv && !cached
      ? [{ key: "skel", html: `<div class="tv-msg-skel" aria-label="Carregando mensagens"><i></i><i></i><i></i><i></i></div>` }]
      : list.length ? list.flatMap((m, i) => {
      const what = m.share?.title || (m.text ? m.text.slice(0, 40) : "mensagem");
      const own = isOwnMessage(m);
      const key = dayKey(m.at);
      const separator = key !== prevDay
        ? `<div class="tv-msg-day" role="separator" aria-label="${esc(dayLabel(m.at))}"><span>${esc(dayLabel(m.at))}</span></div>` : "";
      const prev = list[i - 1], next = list[i + 1];
      const groupedPrev = prev && prev.authorId === m.authorId && dayKey(prev.at) === key && m.at - prev.at < 5 * 60e3;
      const groupedNext = next && next.authorId === m.authorId && dayKey(next.at) === key && next.at - m.at < 5 * 60e3;
      prevDay = key;
      const reactions = Object.entries(m.reactions || {}).filter(([, n]) => n > 0);
      const shareKey = m.share ? openKey(m.share.kind === "series" ? "tv" : "movie", m.share.tmdbId) : "";
      return [...(separator ? [{ key: "day:" + key, html: separator }] : []),
        { key: "msg:" + (m.tempId || m.id), at: m.at, html: `<div class="tv-msg-row${own ? " is-own" : ""}${groupedPrev ? "" : " is-first"}${groupedNext ? "" : " is-last"}" data-msg-id="${esc(m.id)}">
      <span class="tv-msg-swipe-reply" aria-hidden="true">${tvIcon("reply",18)}</span>
      ${isGroup && !own ? `<span class="tv-msg-row-avatar">${groupedNext ? "" : avatarHtml(m.author, socialState.profiles.get(m.authorId)?.avatarUrl)}</span>` : ""}
      <div class="tv-msg-bubble-wrap">
      <article class="tv-msg" aria-label="${esc(own ? "Você" : m.author || "Usuário")}, ${esc(clock(m.at))}${m.pinned ? ", fixada" : ""}">
      ${isGroup && !own && !groupedPrev ? `<span class="tv-msg-author" style="color:${authorColor(m.authorId)}">${esc(m.author || "Usuário")}</span>` : ""}
      ${m.quote ? `<div class="tv-msg-quote"><b>${esc(m.quote.author)}</b>${esc(m.quote.text || m.quote.title)}</div>` : ""}
      ${m.share ? `<${shareKey ? "button" : "div"} ${shareKey ? `type="button" data-open="${shareKey}" aria-label="Abrir detalhes de ${esc(m.share.title)}"` : ""} class="tv-msg-share">
        ${safeUrl(m.share.image) ? `<img referrerpolicy="no-referrer" loading="lazy" decoding="async" src="${esc(safeUrl(m.share.image))}" alt="">` : `<span class="tv-msg-share-fallback" aria-hidden="true">${tvIcon(shareIcons[m.share.kind] || "mail",20)}</span>`}
        <span><span class="tv-msg-kind">${esc(MSG_KINDS[m.share.kind] || "Compartilhado")}</span><br><b>${esc(m.share.title)}</b>${m.share.sub ? `<br><small>${esc(m.share.sub)}</small>` : ""}</span>
      </${shareKey ? "button" : "div"}>` : ""}
      <span class="tv-msg-line">${m.text ? `<p>${richText(m.text)}</p>` : ""}
      <span class="tv-msg-meta">${m.pinned ? tvIcon("pin",11) : ""}${m.editedAt ? `<span title="${esc(new Date(m.editedAt).toLocaleString("pt-BR"))}">editada</span>` : ""}<span title="${esc(new Date(m.at).toLocaleString("pt-BR"))}">${clock(m.at)}</span>${m.sending ? tvIcon("clock",11) : ""}</span></span>
      </article>
      ${reactions.length ? `<span class="tv-msg-reactions">${reactions.map(([r, n]) =>
        `<button type="button" class="tv-msg-reaction${m.myReaction === r ? " is-on" : ""}" data-msg-react="${esc(m.id)}" data-reaction="${r}" aria-pressed="${m.myReaction === r ? "true" : "false"}" aria-label="Reação ${r}, ${n}">${r}${n > 1 ? " " + n : ""}</button>`).join("")}</span>` : ""}
      ${m.failed ? `<span class="tv-msg-failed">Não enviada <button type="button" data-msg-retry="${esc(m.id)}">Tentar de novo</button></span>` : ""}
      <span class="tv-msg-actions">
        <details class="tv-msg-more tv-react-menu"><summary class="tv-msg-act" aria-haspopup="menu" aria-label="Reagir à mensagem: ${esc(what)}" title="Reagir">${tvIcon("smile",17)}</summary><div class="tv-msg-more-menu tv-react-options" role="menu">${MSG_REACTIONS.map(r =>
          `<button type="button" role="menuitem" class="tv-msg-react${m.myReaction === r ? " is-on" : ""}" data-msg-react="${esc(m.id)}" data-reaction="${r}" aria-pressed="${m.myReaction === r ? "true" : "false"}" aria-label="Reagir com ${r}">${r}</button>`).join("")}</div></details>
        <button type="button" class="tv-msg-act" data-msg-reply="${esc(m.id)}" aria-label="Responder à mensagem: ${esc(what)}" title="Responder">${tvIcon("reply",17)}</button>
        <details class="tv-msg-more"><summary class="tv-msg-act" aria-haspopup="menu" aria-label="Mais ações da mensagem: ${esc(what)}" title="Mais ações">${tvIcon("ellipsis",17)}</summary><div class="tv-msg-more-menu" role="menu">
          <button type="button" class="tv-msg-tool" data-msg-pin="${esc(m.id)}" aria-pressed="${m.pinned ? "true" : "false"}">${tvIcon("pin",16)} ${m.pinned ? "Desfixar" : "Fixar"}</button>
          <button type="button" class="tv-msg-tool" data-msg-copy="${esc(m.id)}">${tvIcon("copy",16)} Copiar</button>
          ${own ? `<button type="button" class="tv-msg-tool" data-msg-edit="${esc(m.id)}">${tvIcon("pencil",16)} Editar</button>
          <button type="button" class="tv-msg-tool is-danger" data-msg-del="${esc(m.id)}">${tvIcon("trash-2",16)} Apagar</button>` : ""}
        </div></details>
      </span>
      </div></div>` }]; }) : [{ key: "empty", html: currentConv
        ? `<div class="tv-empty"><span class="tv-msg-empty-icon" aria-hidden="true">${tvIcon("message-circle",30)}</span><h2>Nenhuma mensagem ainda</h2><p>Mande a primeira mensagem para ${esc(conversationTitle(currentConv))}.</p></div>`
        : `<div class="tv-empty"><span class="tv-msg-empty-icon" aria-hidden="true">${tvIcon("message-circle",30)}</span><h2>Escolha uma conversa</h2><p>Selecione uma conversa na lista para começar.</p></div>` }];
    /* Reconciliacao: no igual fica, no mudado atualiza no lugar,
       no novo entra (com animacao se for mensagem nova no fim da
       mesma conversa), no sumido sai. Scroll/foco nao sao tocados. */
    const sameConv = feedPainted && feedConvId === (currentConv?.id || null);
    const seen = new Set();
    let cursor = feed.firstElementChild;
    for (const item of items) {
      seen.add(item.key);
      let rec = feedNodes.get(item.key);
      if (!rec) {
        const tpl = document.createElement("template");
        tpl.innerHTML = item.html.trim();
        rec = { el: tpl.content.firstElementChild, sig: item.html };
        feedNodes.set(item.key, rec);
        if (sameConv && feedMaxAt && item.at && item.at > feedMaxAt)
          rec.el.classList.add("tv-msg-enter");
      } else if (rec.sig !== item.html) {
        const tpl = document.createElement("template");
        tpl.innerHTML = item.html.trim();
        const fresh = tpl.content.firstElementChild;
        const keepOpen = rec.el.classList.contains("actions-open");
        rec.el.className = fresh.className + (keepOpen ? " actions-open" : "");
        rec.el.innerHTML = fresh.innerHTML;
        for (const attr of [...rec.el.attributes])
          if (attr.name !== "class" && !fresh.hasAttribute(attr.name))
            rec.el.removeAttribute(attr.name);
        for (const attr of fresh.attributes)
          if (attr.name !== "class") rec.el.setAttribute(attr.name, attr.value);
        rec.sig = item.html;
      }
      if (rec.el === cursor) cursor = cursor.nextElementSibling;
      else feed.insertBefore(rec.el, cursor);
    }
    for (const [key, rec] of [...feedNodes])
      if (!seen.has(key)) { rec.el.remove(); feedNodes.delete(key); }
    feedConvId = currentConv?.id || null;
    feedMaxAt = list.length ? list[list.length - 1].at : 0;
    if (opts.keepPosition) feed.scrollTop += feed.scrollHeight - prevHeight;
    else if (opts.bottom || nearBottom || !feedPainted) feed.scrollTop = feed.scrollHeight;
    feedPainted = true;
  };
  paintSocial(); paint({ bottom: true });
  /* Tempo real repinta no lugar, sem reconstruir a pagina:
     foco do composer, buscas, menus e rolagem ficam intactos. */
  messagesRepaint = () => {
    if (!feed.isConnected) return false;
    if (currentConv)
      currentConv = conversations().find(c => c.id === currentConv.id) || null;
    paintSocial(); paint();
    return true;
  };
  body.querySelector("#tv-friend-search").addEventListener("input", paintSocial);
  body.querySelector("#tv-conv-search").addEventListener("input", paintSocial);
  /* Cliques da pagina inteira: amigos/conversas na esquerda e opcoes
     da conversa na direita usam o mesmo tratador. */
  msgWrap.addEventListener("keydown", e => {
    const card = e.target.closest?.("[data-friend-dm]");
    if (!card || e.target !== card) return;
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault(); card.click();
  });
  msgWrap.addEventListener("click", async e => {
    const pinnedUnpin = e.target.closest("[data-pinned-unpin]");
    if (pinnedUnpin) {
      if (await pinMessage(pinnedUnpin.dataset.pinnedUnpin)) toast("Mensagem desfixada");
      paintSocial(); paint(); return;
    }
    if (e.target.closest("[data-pinned-open]")) { openPinnedPanel(); return; }
    if (e.target.closest("[data-conv-pin],[data-conv-mute],[data-conv-archive],[data-conv-delete],[data-conv-rename]"))
      setPanel("options", false);
    const openTitle = e.target.closest("[data-open]");
    if (openTitle) {
      const parsed = parseOpenKey(openTitle.dataset.open);
      if (parsed) {
        closeMessages();
        if (document.body.dataset.moovApp !== "tv")
          document.querySelector('[data-moov="tv"]')?.click();
        boot();
        navigate("detail", { type: parsed.type, id: parsed.id });
      }
      return;
    }
    if (e.target.closest("[data-invite-copy]")) {
      const code = myInviteCode();
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(code).then(() => toast("Código copiado")).catch(() => toast(code));
      else toast(code);
      return;
    }
    const block = e.target.closest("[data-friend-block]");
    if (block && confirm("Bloquear esta pessoa? A amizade é desfeita: ela some dos seus amigos, pedidos e conversas, e não consegue te adicionar de novo. Desbloquear depois não restaura a amizade — será preciso um novo pedido e aceite.")) {
      try { await blockFriend(block.dataset.friendBlock); } catch { toast("Não foi possível bloquear"); return; }
      currentConv = selectedConversation(); applyDraft(); paintSocial(); paint(); toast("Pessoa bloqueada"); return;
    }
    const unblock = e.target.closest("[data-friend-unblock]");
    if (unblock && confirm("Desbloquear esta pessoa? A amizade não volta sozinha — para voltar a ser amigos, será preciso um novo pedido e aceite.")) { try { await unblockFriend(unblock.dataset.friendUnblock); } catch { toast("Não foi possível desbloquear"); return; } paintSocial(); toast("Pessoa desbloqueada"); return; }
    if (e.target.closest("[data-invite-regenerate]") && confirm("Gerar um novo código? O código atual deixa de valer.")) {
      try { body.querySelector("#tv-invite-code").textContent = await regenerateInviteCode(); }
      catch { toast("Não foi possível gerar um novo código agora"); return; }
      toast("Novo código de convite gerado"); return;
    }
    const accept = e.target.closest("[data-friend-accept]");
    if (accept) { try { await acceptFriendRequest(accept.dataset.friendAccept); paintSocial(); toast("Agora vocês são amigos"); } catch { toast("Pedido não encontrado"); refreshSocialLists({ requests: true, friends: true }).then(paintSocial); } return; }
    const refuse = e.target.closest("[data-friend-refuse]");
    if (refuse) { try { await refuseFriendRequest(refuse.dataset.friendRefuse); } catch { toast("Pedido não encontrado"); return; } paintSocial(); toast("Pedido recusado"); return; }
    const dm = e.target.closest("[data-friend-dm]");
    if (dm && !e.target.closest(".tv-mini-more")) { body.querySelector('[data-msg-tab="conversations"]')?.click();
      try { currentConv = await openDm(dm.dataset.friendDm); } catch { toast("Não foi possível abrir a conversa"); return; }
      setMsgView("thread"); selectConversation(currentConv?.id);
      applyDraft(); paintSocial(); paint({ bottom: true });
      if (currentConv) loadConversationMessages(currentConv.id).then(() => { markConversationRead(currentConv.id); paintSocial(); paint({ bottom: true }); }).catch(() => {});
      return; }
    const rem = e.target.closest("[data-friend-remove]");
    if (rem && confirm("Remover este amigo? As conversas com ele somem da lista.")) { try { await removeFriend(rem.dataset.friendRemove); } catch { toast("Não foi possível remover"); return; } currentConv = selectedConversation(); applyDraft(); paintSocial(); paint(); return; }
    if (e.target.closest("[data-conv-pin]") && currentConv) {
      const updated = await setConversationFlag(currentConv.id, "pinned", !currentConv.pinned);
      if (updated) { currentConv = updated; paintSocial(); toast(updated.pinned ? "Conversa fixada no topo" : "Conversa desfixada"); }
      return;
    }
    if (e.target.closest("[data-conv-mute]") && currentConv) {
      const updated = await setConversationFlag(currentConv.id, "muted", !currentConv.muted);
      if (updated) { currentConv = updated; paintSocial(); toast(updated.muted ? "Conversa silenciada" : "Avisos reativados"); }
      return;
    }
    if (e.target.closest("[data-conv-show-archived]")) { msgUiState.archived = !msgUiState.archived; paintSocial(); return; }
    if (e.target.closest("[data-conv-archive]") && currentConv) {
      const updated = await setConversationFlag(currentConv.id, "archived", !currentConv.archived);
      if (updated) {
        if (updated.archived) { selectConversation(null); currentConv = null; }
        else { currentConv = updated; msgUiState.archived = false; selectConversation(updated.id); }
        applyDraft(); paintSocial(); paint(); toast(updated.archived ? "Conversa arquivada" : "Conversa desarquivada");
      }
      return;
    }
    if (e.target.closest("[data-conv-rename]") && currentConv?.kind === "group") {
      const name = prompt("Novo nome do grupo", conversationTitle(currentConv));
      if (name !== null) { try { const renamed = await renameGroup(currentConv.id, name); if (renamed) { currentConv = renamed; paintSocial(); toast("Grupo renomeado"); } else toast("Use um nome para o grupo"); } catch { toast("Só quem criou o grupo pode renomear"); } }
      return;
    }
    if (e.target.closest("[data-conv-image]") && currentConv?.kind === "group") {
      closePanels(); openGroupImageModal(); return;
    }
    if (e.target.closest("[data-conv-members]") && currentConv?.kind === "group") {
      closePanels(); openMembersModal(); return;
    }
    if (e.target.closest("[data-conv-delete]") && currentConv) {
      const isGroup = currentConv.kind === "group";
      const lastMember = isGroup && (currentConv.memberIds?.length ?? 0) <= 1;
      if (confirm(lastMember ? "Sair deste grupo? Você é o último membro: o grupo e todas as mensagens serão apagados." : isGroup ? "Sair deste grupo? A conversa some deste aparelho." : "Apagar esta conversa? As mensagens somem deste aparelho.")) {
        try { await deleteConversation(currentConv.id); } catch { toast("Não foi possível sair da conversa"); return; }
        currentConv = selectedConversation(); applyDraft();
        paintSocial(); paint(); toast(isGroup ? "Você saiu do grupo" : "Conversa apagada");
      }
      return;
    }
    const conv = e.target.closest("[data-conv]");
    if (conv) { closePanels(); currentConv = conversations().find(c => c.id === conv.dataset.conv) || null; setMsgView("thread"); selectConversation(currentConv?.id); applyDraft(); paintSocial(); paint({ bottom: true });
      if (currentConv) loadConversationMessages(currentConv.id).then(() => { markConversationRead(currentConv.id); paintSocial(); paint({ bottom: true }); }).catch(() => toast("Não foi possível carregar a conversa")); }
  });
  /* Membros do grupo em modal (padrao), nao mais expandido
     dentro do menu de opcoes: lista com avatar, selecao clara,
     contador e salvar so com o minimo de 2. Fecha por X, fora,
     Esc e voltar (mesma marca de historico dos outros modais). */
  /* Imagem do grupo em modal (padrao): qualquer membro pode
     trocar/remover. A foto e recortada quadrada e reduzida
     neste aparelho (ate 200x200) antes de enviar; o servidor
     guarda cifrada e sem URL publica. Previa circular antes
     de salvar; sem imagem, volta o icone do grupo. */
  const openGroupImageModal = (pushEntry = true) => {
    const backdrop = document.getElementById("modal-backdrop");
    const modalBody = document.getElementById("modal-body");
    const modalTitle = document.getElementById("modal-title");
    if (!backdrop || !modalBody || !modalTitle || currentConv?.kind !== "group") return;
    const convId = currentConv.id;
    const currentUrl = groupImageUrl(currentConv);
    modalTitle.textContent = "Imagem do grupo";
    modalBody.innerHTML = `
      <form id="tv-group-image-form" class="moov-group-form">
        <div class="moov-group-image-preview" id="tv-group-image-preview">${
          currentUrl
            ? `<img src="${esc(currentUrl)}" alt="">`
            : `<span class="tv-msg-avatar" aria-hidden="true">${tvIcon("messages-square",40)}</span>`}
        </div>
        <label class="btn-ghost moov-group-image-pick" for="tv-group-image-file">${tvIcon("image",16)} Escolher imagem</label>
        <input type="file" id="tv-group-image-file" class="sr-only" accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic,image/heif">
        <p class="moov-members-count" id="tv-group-image-status" role="status"></p>
        <div class="actions moov-group-actions">
          ${currentConv.hasImage ? `<button type="button" class="btn-ghost" id="tv-group-image-remove">${tvIcon("trash-2",16)} Remover</button>` : ""}
          <button type="button" class="btn-ghost" id="tv-group-image-cancel">Cancelar</button>
          <button type="submit" class="btn-primary" id="tv-group-image-save" disabled>Salvar imagem</button>
        </div>
      </form>`;
    backdrop.hidden = false;
    msgModalKind = "group-image";
    msgModalReopen = () => openGroupImageModal(false);
    if (pushEntry) window.MoovHistoryLayers?.mark({ modal: "group-image" });
    const preview = modalBody.querySelector("#tv-group-image-preview");
    const status = modalBody.querySelector("#tv-group-image-status");
    const save = modalBody.querySelector("#tv-group-image-save");
    const remove = modalBody.querySelector("#tv-group-image-remove");
    let chosen = null;
    /* Recorte quadrado central + reducao: 200x200 JPEG e, se
       ainda passar do teto do servidor (64 KiB), reduz mais. */
    const processFile = async file => {
      const bitmap = await createImageBitmap(file).catch(() => null);
      let source = bitmap, width = bitmap?.width, height = bitmap?.height;
      if (!bitmap) {
        const objectUrl = URL.createObjectURL(file);
        try {
          source = await new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = reject;
            img.src = objectUrl;
          });
          width = source.naturalWidth; height = source.naturalHeight;
        } finally { URL.revokeObjectURL(objectUrl); }
      }
      if (!width || !height) throw new Error("invalid");
      const side = Math.min(width, height);
      const sx = (width - side) / 2, sy = (height - side) / 2;
      for (const [size, quality] of [[200, .85], [200, .7], [160, .75]]) {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = Math.min(size, side);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(source, sx, sy, side, side, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise(resolve =>
          canvas.toBlob(resolve, "image/jpeg", quality));
        if (!blob) continue;
        if (blob.size > 65536) continue;
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
        return { contentType: "image/jpeg",
          dataBase64: dataUrl.split(",")[1], url: dataUrl };
      }
      throw new Error("too_large");
    };
    modalBody.querySelector("#tv-group-image-file")
      ?.addEventListener("change", async e => {
        const file = e.target.files?.[0];
        if (!file) return;
        status.textContent = "Preparando a imagem…";
        save.disabled = true;
        try {
          chosen = await processFile(file);
          preview.innerHTML = `<img src="${esc(chosen.url)}" alt="">`;
          status.textContent = "Prévia pronta. Salve para trocar a imagem do grupo.";
          save.disabled = false;
        } catch {
          chosen = null;
          status.textContent = "Não foi possível usar essa imagem. Tente outra foto.";
        }
      });
    modalBody.querySelector("#tv-group-image-cancel")
      ?.addEventListener("click", closeMsgModal);
    remove?.addEventListener("click", async () => {
      remove.disabled = true; save.disabled = true;
      try {
        const updated = await setGroupImage(convId, null);
        if (updated && currentConv?.id === convId) currentConv = updated;
        closeMsgModal(); paintSocial(); toast("Imagem do grupo removida");
      } catch {
        toast("Não foi possível remover a imagem");
        remove.disabled = false;
      }
    });
    modalBody.querySelector("#tv-group-image-form")
      .addEventListener("submit", async e => {
        e.preventDefault();
        if (!chosen) return;
        save.disabled = true;
        try {
          const updated = await setGroupImage(convId,
            { contentType: chosen.contentType, dataBase64: chosen.dataBase64 });
          if (updated && currentConv?.id === convId) currentConv = updated;
          closeMsgModal(); paintSocial(); toast("Imagem do grupo atualizada");
        } catch {
          toast("Não foi possível salvar a imagem");
          save.disabled = false;
        }
      });
  };
  const openMembersModal = (pushEntry = true) => {
    const backdrop = document.getElementById("modal-backdrop");
    const modalBody = document.getElementById("modal-body");
    const modalTitle = document.getElementById("modal-title");
    if (!backdrop || !modalBody || !modalTitle || currentConv?.kind !== "group") return;
    const acc = acceptedFriends();
    modalTitle.textContent = "Membros do grupo";
    modalBody.innerHTML = `
      <form id="tv-members-form" class="moov-group-form">
        <p class="moov-group-label">Quem participa de ${esc(conversationTitle(currentConv))} (mínimo 2 amigos)</p>
        <div id="tv-members-list" class="moov-members-list">${acc.length
          ? acc.map(f => { const on = currentConv.memberIds.includes(f.id); return `<button type="button" class="moov-member-row${on ? " is-selected" : ""}" data-member-id="${esc(f.id)}" aria-pressed="${on}" aria-label="${esc(f.name)} no grupo">${avatarHtml(f.name, f.avatarUrl)}<span class="moov-member-name">${esc(f.name)}</span><span class="moov-member-check" aria-hidden="true">${tvIcon("check",13)}</span></button>`; }).join("")
          : `<span class="tv-msg-count moov-group-empty">Sem amigos aceitos ainda. Adicione um amigo pelo código de 4 dígitos.</span>`}</div>
        <p class="moov-members-count" id="tv-members-count" role="status"></p>
        <div class="actions moov-group-actions">
          <button type="button" class="btn-ghost" id="tv-members-cancel">Cancelar</button>
          <button type="submit" class="btn-primary" id="tv-members-save">Salvar membros</button>
        </div>
      </form>`;
    backdrop.hidden = false;
    msgModalKind = "members";
    msgModalReopen = () => openMembersModal(false);
    if (pushEntry) window.MoovHistoryLayers?.mark({ modal: "members" });
    const form = modalBody.querySelector("#tv-members-form");
    const save = modalBody.querySelector("#tv-members-save");
    const count = modalBody.querySelector("#tv-members-count");
    const syncCount = () => {
      const n = modalBody.querySelectorAll("#tv-members-list .is-selected").length;
      count.textContent = n < 2
        ? `${n} selecionado${n === 1 ? "" : "s"} · escolha pelo menos 2`
        : `${n} membros selecionados`;
      save.disabled = n < 2;
    };
    form.addEventListener("click", e => {
      const row = e.target.closest("[data-member-id]"); if (!row) return;
      const on = row.classList.toggle("is-selected");
      row.setAttribute("aria-pressed", String(on)); syncCount();
    }); syncCount();
    modalBody.querySelector("#tv-members-cancel")?.addEventListener("click", closeMsgModal);
    form.addEventListener("submit", async e => {
      e.preventDefault();
      const ids = [...modalBody.querySelectorAll("#tv-members-list .is-selected")].map(i => i.dataset.memberId);
      if (ids.length < 2) { toast("O grupo precisa de pelo menos 2 amigos aceitos"); return; }
      save.disabled = true;
      try {
        const updated = await setGroupMembers(currentConv.id, ids);
        if (!updated) { toast("O grupo precisa de pelo menos 2 amigos aceitos"); save.disabled = false; return; }
        currentConv = updated;
        closeMsgModal(); paintSocial(); toast("Membros do grupo atualizados");
      } catch { toast("Só quem criou o grupo pode mudar os membros"); save.disabled = false; }
    });
  };
  const openGroupModal = (pushEntry = true) => {
    const backdrop = document.getElementById("modal-backdrop");
    const modalBody = document.getElementById("modal-body");
    const modalTitle = document.getElementById("modal-title");
    if (!backdrop || !modalBody || !modalTitle) return;
    const acc = acceptedFriends();
    modalTitle.textContent = "Novo grupo";
    modalBody.innerHTML = `
      <form id="tv-group-form" class="moov-group-form">
        <label class="sr-only" for="modal-input">Nome do grupo</label>
        <input id="modal-input" type="text" enterkeyhint="done" maxlength="60" placeholder="Nome do grupo" autocomplete="off">
        <p class="moov-group-label">Amigos no grupo</p>
        <div id="tv-group-members" class="tv-group-members moov-group-members">${acc.length
          ? acc.map(f => `<button type="button" class="moov-member-chip" data-member-id="${esc(f.id)}" aria-pressed="false" aria-label="${esc(f.name)} no grupo">${avatarHtml(f.name, f.avatarUrl)}<span class="moov-member-chip-name">${esc(f.name)}</span><span class="moov-member-check" aria-hidden="true">${tvIcon("check",13)}</span></button>`).join("")
          : `<span class="tv-msg-count moov-group-empty">Sem amigos aceitos ainda. Adicione um amigo pelo código de 4 dígitos.</span>`}</div>
        <div class="actions moov-group-actions">
          <button type="button" class="btn-ghost" id="tv-group-cancel">Cancelar</button>
          <button type="submit" class="btn-primary">Criar grupo</button>
        </div>
      </form>`;
    backdrop.hidden = false;
    msgModalKind = "group";
    msgModalReopen = () => openGroupModal(false);
    if (pushEntry) window.MoovHistoryLayers?.mark({ modal: "group" });
    modalBody.querySelector("#modal-input")?.focus({ preventScroll: true });
    modalBody.querySelector("#tv-group-cancel")?.addEventListener("click", closeMsgModal);
    modalBody.querySelector("#tv-group-members")?.addEventListener("click", e => {
      const chip = e.target.closest("[data-member-id]"); if (!chip) return;
      const on = chip.classList.toggle("is-selected");
      chip.setAttribute("aria-pressed", String(on));
    });
    modalBody.querySelector("#tv-group-form").addEventListener("submit", async e => {
      e.preventDefault();
      const title = modalBody.querySelector("#modal-input").value.trim();
      const memberIds = [...modalBody.querySelectorAll("#tv-group-members .is-selected")].map(i => i.dataset.memberId);
      let group = null;
      try { group = await createGroup(title || "Grupo", memberIds); }
      catch { toast("Não foi possível criar o grupo"); return; }
      if (!group) { toast("Grupo precisa de pelo menos 2 amigos que aceitaram"); return; }
      closeMsgModal();
      currentConv = group; selectConversation(group.id); setMsgView("thread"); applyDraft();
      paintSocial(); paint({ bottom: true }); toast("Grupo criado");
    });
  };
  const openFriendModal = (pushEntry = true) => {
    const backdrop = document.getElementById("modal-backdrop");
    const modalBody = document.getElementById("modal-body");
    const modalTitle = document.getElementById("modal-title");
    if (!backdrop || !modalBody || !modalTitle) return;
    modalTitle.textContent = "Novo amigo";
    modalBody.innerHTML = `
      <form id="tv-friend-form" class="moov-friend-form">
        <p class="moov-group-label">Código de 4 dígitos do seu amigo</p>
        <input type="text" id="tv-friend-input" class="moov-input" inputmode="numeric" pattern="[0-9]{4}" autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="send" maxlength="4" placeholder="Código de 4 dígitos" aria-label="Código de convite de 4 dígitos">
        <div class="moov-own-code">
          <span class="moov-own-code-label">Seu código</span>
          <span class="moov-own-code-row">
            <b class="moov-own-code-value" title="Válido até ${fmtDate(new Date(inviteCodeInfo().expiresAt).toISOString().slice(0, 10))}">${esc(myInviteCode())}</b>
            <button type="button" class="moov-own-code-btn" data-own-code-copy aria-label="Copiar código" title="Copiar código">${tvIcon("copy",16)}</button>
          </span>
        </div>
        <div class="actions moov-group-actions">
          <button type="button" class="btn-ghost" id="tv-friend-cancel">Cancelar</button>
          <button type="submit" class="btn-primary">Adicionar</button>
        </div>
      </form>`;
    backdrop.hidden = false;
    msgModalKind = "friend";
    msgModalReopen = () => openFriendModal(false);
    if (pushEntry) window.MoovHistoryLayers?.mark({ modal: "friend" });
    const input = modalBody.querySelector("#tv-friend-input");
    input?.focus({ preventScroll: true });
    input?.addEventListener("input", e => {
      e.currentTarget.value = e.currentTarget.value.replace(/\D/g, "").slice(0, 4);
    });
    modalBody.querySelector("#tv-friend-cancel")?.addEventListener("click", closeMsgModal);
    modalBody.querySelector("[data-own-code-copy]")?.addEventListener("click", () => {
      const code = myInviteCode();
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(code).then(() => toast("Código copiado")).catch(() => toast(code));
      else toast(code);
    });
    modalBody.querySelector("#tv-friend-form").addEventListener("submit", async e => {
      e.preventDefault();
      let f = null;
      try { f = await requestFriend(input.value); }
      catch { toast("Não foi possível enviar o pedido agora"); return; }
      if (!f) { toast("Digite o código de 4 dígitos"); return; }
      if (f.rateLimited) { toast("Muitas tentativas por agora. Tente de novo em " + f.retryAfterMinutes + " min"); return; }
      closeMsgModal(); paintSocial();
      toast(f.status === "accepted" ? "Vocês já são amigos" : "Pedido enviado · aguardando aceite");
    });
  };
  /* Botao do topo abre menu suspenso pequeno: Novo amigo ou
     Novo grupo, cada um no modal padrao. Fecha clicando fora,
     Esc ou escolhendo. */
  const newToggle = body.querySelector("[data-msg-new-toggle]");
  const newMenu = body.querySelector("#tv-msg-new-menu");
  const setNewMenu = open => {
    if (!newMenu || !newToggle) return;
    newMenu.hidden = !open;
    newToggle.setAttribute("aria-expanded", String(open));
  };
  newToggle?.addEventListener("click", e => {
    e.stopPropagation();
    setNewMenu(newMenu.hidden);
    if (!newMenu.hidden) newMenu.querySelector("[data-msg-new]")?.focus({ preventScroll: true });
  });
  newMenu?.addEventListener("click", e => {
    const item = e.target.closest("[data-msg-new]");
    if (!item) return;
    setNewMenu(false);
    if (item.dataset.msgNew === "friend") openFriendModal(); else openGroupModal();
  });
  newMenu?.addEventListener("keydown", e => {
    if (e.key === "Escape") { e.stopPropagation(); setNewMenu(false); newToggle?.focus({ preventScroll: true }); }
    if (["ArrowDown", "ArrowUp"].includes(e.key)) {
      e.preventDefault();
      const items = [...newMenu.querySelectorAll("[data-msg-new]")];
      const i = items.indexOf(document.activeElement);
      items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus({ preventScroll: true });
    }
  });
  document.addEventListener("click", e => {
    if (newMenu && !newMenu.hidden && !e.target.closest(".tv-msg-new-wrap")) setNewMenu(false);
  });
  /* Responder citando: mesmo caminho pelo botao (PC/toque longo)
     e pelo arrasto no mobile. */
  const startReply = m => {
    if (!m) return;
    editingId = null;
    replyTo = { id: m.id, author: m.author, text: (m.text || "").slice(0, 160), title: m.share?.title || "" };
    const bar = body.querySelector("#tv-msg-replying");
    bar.hidden = false;
    bar.innerHTML = `<span>Respondendo a <b>${esc(m.author)}</b>: ${esc(replyTo.text || replyTo.title)}</span><button type="button" id="tv-msg-reply-cancel" aria-label="Cancelar resposta">${tvIcon("x",16)}</button>`;
    bar.querySelector("#tv-msg-reply-cancel").addEventListener("click", () => { replyTo = null; bar.hidden = true; bar.innerHTML = ""; });
    body.querySelector("#tv-msg-text").focus();
  };
  feed.addEventListener("click", async e => {
    const retry = e.target.closest("[data-msg-retry]");
    if (retry) {
      const m = allMessages().find(x => x.id === retry.dataset.msgRetry);
      if (m) {
        socialState.messages.set(m.conversationId,
          (socialState.messages.get(m.conversationId) || []).filter(x => x.id !== m.id));
        const sending = postMessage({ conversationId: m.conversationId, text: m.text, quote: m.quote });
        paint({ bottom: true });
        try { await sending; paintSocial(); paint({ bottom: true }); }
        catch { paint({ bottom: true }); toast("Não foi possível enviar a mensagem"); }
      }
      return;
    }
    const react = e.target.closest("[data-msg-react]");
    if (react) { await reactMessage(react.dataset.msgReact, react.dataset.reaction); paint(); return; }
    const pin = e.target.closest("[data-msg-pin]");
    if (pin) { await pinMessage(pin.dataset.msgPin); paintSocial(); paint(); return; }
    const reply = e.target.closest("[data-msg-reply]");
    if (reply) {
      startReply(allMessages().find(x => x.id === reply.dataset.msgReply));
      return;
    }
    const edit = e.target.closest("[data-msg-edit]");
    if (edit) {
      const m = allMessages().find(x => x.id === edit.dataset.msgEdit);
      if (m) {
        editingId = m.id; replyTo = null;
        const bar = body.querySelector("#tv-msg-replying");
        bar.hidden = false;
        bar.innerHTML = `<span>Editando sua mensagem</span><button type="button" id="tv-msg-edit-cancel" aria-label="Cancelar edição">${tvIcon("x",16)}</button>`;
        bar.querySelector("#tv-msg-edit-cancel").addEventListener("click", () => { editingId = null; bar.hidden = true; bar.innerHTML = ""; body.querySelector("#tv-msg-text").value = ""; updateComposer(); });
        body.querySelector("#tv-msg-text").value = m.text || ""; updateComposer();
        body.querySelector("#tv-msg-text").focus();
      }
      return;
    }
    const copy = e.target.closest("[data-msg-copy]");
    if (copy) {
      const m = allMessages().find(x => x.id === copy.dataset.msgCopy);
      if (m) {
        const text = [m.text, m.share ? `${MSG_KINDS[m.share.kind] || "Compartilhado"}: ${m.share.title}${m.share.sub ? " — " + m.share.sub : ""}` : ""].filter(Boolean).join("\n");
        if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(() => toast("Mensagem copiada")).catch(() => toast("Não foi possível copiar"));
        else toast("Cópia não disponível neste aparelho");
      }
      return;
    }
    const del = e.target.closest("[data-msg-del]");
    if (del && confirm("Apagar esta mensagem?")) { try { await removeMessage(del.dataset.msgDel); paint(); paintSocial(); toast("Mensagem apagada"); } catch { toast("Não foi possível apagar"); } }
  });
  applyDraft();
  const saveDraft = () => {
    if (!currentConv) return;
    const entry = { text: body.querySelector("#tv-msg-text").value.slice(0, 600) };
    const drafts = allDrafts();
    const alive = new Set(conversations().map(c => c.id));
    for (const id of Object.keys(drafts)) if (!alive.has(id)) delete drafts[id];
    if (entry.text.trim()) drafts[currentConv.id] = entry; else delete drafts[currentConv.id];
    store.set("moov-msg-drafts", drafts);
    store.set("moov-msg-draft", null);
  };
  body.querySelector("#tv-msg-form").addEventListener("input", saveDraft);
  /* Histórico antigo sob demanda: rolar até perto do topo busca a
     próxima página de 50, mantendo a posição de leitura. */
  let loadingOlder = false;
  feed.addEventListener("scroll", () => {
    if (loadingOlder || !currentConv || feed.scrollTop > 240) return;
    if (!socialState.cursors.get(currentConv.id)) return;
    loadingOlder = true;
    loadConversationMessages(currentConv.id, { older: true })
      .then(() => paint({ keepPosition: true }))
      .catch(() => {})
      .finally(() => { loadingOlder = false; });
  });
  /* Gestos no toque (mobile), sem mouse: segurar 450ms revela
     as acoes da bolha (reagir/responder/mais, tocaveis como no
     hover); arrastar em direcao ao centro — mensagem dos outros
     para a direita, a propria para a esquerda — responde com
     citacao ao soltar depois de ~60px, com o icone aparecendo
     no lado liberado. Rolagem vertical nao dispara nada
     (touch-action:pan-y entrega o vertical ao navegador) e o
     PC com mouse fica como estava. */
  let longPressTimer = null, gesture = null, suppressMsgClickUntil = 0;
  const SWIPE_LIMIT = 60, SWIPE_MAX = 76;
  const resetSwipe = g => {
    g.row.classList.remove("swiping", "swipe-ready");
    g.row.style.removeProperty("--swipe");
    if (g.wrap) {
      g.wrap.classList.add("swipe-return");
      g.wrap.style.transform = "";
      setTimeout(() => g.wrap.classList.remove("swipe-return"), 200);
    }
  };
  feed.addEventListener("pointerdown", e => {
    if (e.pointerType === "mouse" || !e.isPrimary) return;
    const row = e.target.closest(".tv-msg-row");
    if (!row || e.target.closest("button,a,summary")) return;
    gesture = { id: e.pointerId, row, wrap: row.querySelector(".tv-msg-bubble-wrap"),
      x: e.clientX, y: e.clientY, dir: row.classList.contains("is-own") ? -1 : 1,
      mode: "pending", ready: false, dist: 0 };
    longPressTimer = setTimeout(() => {
      if (!gesture || gesture.mode !== "pending") return;
      gesture.mode = "long";
      feed.querySelectorAll(".tv-msg-row.actions-open").forEach(r => r.classList.remove("actions-open"));
      row.classList.add("actions-open");
      navigator.vibrate?.(10);
    }, 450);
  });
  feed.addEventListener("pointermove", e => {
    if (!gesture || e.pointerId !== gesture.id) return;
    const dx = e.clientX - gesture.x, dy = e.clientY - gesture.y;
    if (gesture.mode === "pending") {
      if (Math.abs(dy) > 12 && Math.abs(dy) >= Math.abs(dx)) {
        clearTimeout(longPressTimer); gesture = null; return;
      }
      if (dx * gesture.dir > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        gesture.mode = "swipe";
        clearTimeout(longPressTimer);
        gesture.row.classList.remove("actions-open");
        gesture.row.classList.add("swiping");
        try { feed.setPointerCapture(e.pointerId); } catch {}
      } else if (Math.abs(dx) > 12) {
        clearTimeout(longPressTimer); gesture = null; return;
      } else return;
    }
    if (gesture.mode !== "swipe") return;
    e.preventDefault();
    const dist = Math.max(0, Math.min(SWIPE_MAX, dx * gesture.dir));
    gesture.dist = dist;
    if (gesture.wrap) gesture.wrap.style.transform = `translateX(${dist * gesture.dir}px)`;
    gesture.row.style.setProperty("--swipe", String(Math.min(1, dist / SWIPE_LIMIT)));
    const ready = dist >= SWIPE_LIMIT;
    if (ready && !gesture.ready) navigator.vibrate?.(12);
    gesture.ready = ready;
    gesture.row.classList.toggle("swipe-ready", ready);
  }, { passive: false });
  const endGesture = e => {
    if (!gesture || e.pointerId !== gesture.id) return;
    clearTimeout(longPressTimer);
    const g = gesture; gesture = null;
    if (g.mode === "long") suppressMsgClickUntil = Date.now() + 400;
    if (g.mode !== "swipe") return;
    suppressMsgClickUntil = Date.now() + 400;
    const shouldReply = e.type === "pointerup" && g.ready;
    resetSwipe(g);
    if (shouldReply) startReply(allMessages().find(x => x.id === g.row.dataset.msgId));
  };
  feed.addEventListener("pointerup", endGesture);
  feed.addEventListener("pointercancel", endGesture);
  /* O clique que o navegador dispara ao soltar depois de segurar
     ou arrastar nao pode abrir link nem fechar as acoes. */
  feed.addEventListener("click", e => {
    if (Date.now() < suppressMsgClickUntil
        && !e.target.closest("button,summary")) {
      e.preventDefault(); e.stopPropagation(); return;
    }
    if (!e.target.closest(".tv-msg-row"))
      feed.querySelectorAll(".tv-msg-row.actions-open").forEach(r => r.classList.remove("actions-open"));
  }, true);
  feed.addEventListener("contextmenu", e => {
    if (e.target.closest(".tv-msg-row")
        && matchMedia("(pointer:coarse)").matches) e.preventDefault();
  });
  const msgText = body.querySelector("#tv-msg-text");
  msgText.addEventListener("input", updateComposer); updateComposer();
  msgText.addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault(); body.querySelector("#tv-msg-form").requestSubmit();
    }
  });
  body.querySelector("#tv-msg-form").addEventListener("submit", async e => {
    e.preventDefault();
    const text = msgText.value.trim();
    if (editingId) {
      if (!text) { toast("A mensagem precisa de texto"); return; }
      try { if (!await editMessage(editingId, text)) { toast("A mensagem precisa de texto"); return; } }
      catch { toast("Não foi possível editar a mensagem"); return; }
      editingId = null;
      const bar = body.querySelector("#tv-msg-replying"); bar.hidden = true; bar.innerHTML = "";
      msgText.value = ""; updateComposer(); clearDraft();
      paintSocial(); paint(); toast("Mensagem editada"); return;
    }
    if (!text) return;
    if (!currentConv) { toast("Escolha uma conversa com um amigo ou grupo primeiro"); return; }
    const quote = replyTo;
    msgText.value = ""; updateComposer();
    replyTo = null;
    const replyBar = body.querySelector("#tv-msg-replying");
    if (replyBar) { replyBar.hidden = true; replyBar.innerHTML = ""; }
    clearDraft();
    const sending = postMessage({ conversationId: currentConv.id, text, quote });
    paintSocial(); paint({ bottom: true });
    try { await sending; }
    catch { paint({ bottom: true }); toast("Não foi possível enviar a mensagem"); return; }
    paintSocial(); paint({ bottom: true });
  });
}

/* ---------- sobre / privacidade ---------- */
function aboutPage(push = true, initialTab = "") {
  if (["sobre", "privacidade", "termos"].includes(initialTab)) screenTabState.about = initialTab;
  render(`
    <div class="tv-page-head"><h1>Sobre o Moov</h1></div>
    <div class="tv-about">
      <h2>O que é o Moov</h2>
      <p>O <strong>Moov Music</strong> é o seu player de música: pesquisar, ouvir, montar playlists, baixar para ouvir offline e importar suas playlists de outros serviços. O <strong>Moov TV</strong> é o catálogo de filmes e séries: descobrir títulos, ver detalhes, elenco, temporadas, onde assistir no Brasil, guardar na sua lista e acompanhar o que já viu. O <strong>Social</strong> é o mesmo nos dois, só entre amigos: conversas particulares e grupos. Nada de chat global nem lista pública de pessoas.</p>
      <div class="tv-about-card"><h3>Dados do catálogo</h3><p>Filmes, séries, elenco e imagens do Moov TV vêm do TMDB. Este produto usa a API do TMDB, mas não é endossado nem certificado pelo TMDB. A disponibilidade em serviços de streaming é informativa e pode mudar. Canais e Eventos mostram somente catálogo, programação e agenda de uma API pública de grade de TV e esportes.</p></div>
      <h2>Política de privacidade</h2>
      <p>Vale para o Moov Music e para o Moov TV. Em resumo: o Moov foi feito para guardar o mínimo possível e, sempre que dá, guardar só no seu aparelho.</p>
      <h2>O que fica no seu aparelho</h2>
      <ul>
        <li><strong>Moov TV:</strong> sua lista, títulos vistos, avaliações, anotações, coleções, lembretes, favoritos e preferências de aparência ficam salvos neste aparelho. Nada disso é enviado para um servidor do Moov.</li>
        <li><strong>Moov Music:</strong> biblioteca, playlists, favoritos, downloads e preferências ficam no seu aparelho. Ao importar playlists, você entra na sua própria conta do serviço de origem; o Moov usa essa sessão só para ler as suas playlists e não guarda a sua senha.</li>
        <li><strong>Social:</strong> enquanto o serviço de mensagens não estiver conectado a um servidor, as mensagens ficam salvas neste aparelho. Quando houver servidor, só o conteúdo que você enviar será transmitido para os amigos e grupos daquela conversa. Amigos são adicionados por código de convite de 4 dígitos, sempre com aceite do outro lado, e você pode bloquear quem não quiser por perto.</li>
      </ul>
      <h2>O que é consultado na internet</h2>
      <ul>
        <li>Para mostrar o catálogo, o Moov TV consulta o TMDB (busca, detalhes, imagens e onde assistir) e, nas páginas Canais e Eventos, uma API pública de grade de TV e agenda esportiva. Essas consultas levam o termo pesquisado ou o título aberto, como em qualquer site de catálogo.</li>
        <li>Para tocar e buscar música, o Moov Music consulta os serviços de música usados pelo app.</li>
        <li>Para verificar atualizações, o app consulta a página oficial de lançamentos do Moov.</li>
      </ul>
      <h2>O que o Moov não faz</h2>
      <ul>
        <li>Não vende seus dados e não exibe anúncios baseados no seu perfil.</li>
        <li>Não pede sua senha de outros serviços fora da tela oficial de login de cada serviço.</li>
        <li>Não coleta sua localização para o funcionamento do Music ou do TV.</li>
      </ul>
      <h2>Seus controles</h2>
      <p>Você pode apagar os dados guardados limpando os dados do app/site no seu aparelho, remover títulos e mensagens um a um dentro do Moov e exportar um backup da sua lista antes de apagar. Se um dia houver conta e servidor, esta página será atualizada antes de qualquer coleta nova começar.</p>
      <h2>Termos de uso</h2>
      <ul>
        <li>O Moov Music e o Moov TV são para uso pessoal. O catálogo do TV é informativo: ele mostra onde um título está disponível, mas não reproduz filmes ou séries.</li>
        <li>As informações de catálogo, disponibilidade e datas podem mudar sem aviso e são fornecidas pelos serviços consultados.</li>
        <li>Você é responsável pelo que escreve no Social e pelo uso das suas contas nos serviços que conectar ao Moov.</li>
      </ul>
      <h2>Regras de convivência</h2>
      <ul>
        <li>Converse com respeito: sem ofensas, spam ou conteúdo ilegal.</li>
        <li>Não compartilhe dados pessoais de outras pessoas, senhas ou links de acesso indevido.</li>
        <li>Mensagens que quebrarem estas regras podem ser removidas.</li>
      </ul>
      <div class="tv-about-links"><button type="button" class="tv-btn tv-btn-primary" data-nav-go="home">Explorar</button><button type="button" class="tv-btn tv-btn-ghost" data-nav-go="profile">Voltar ao Perfil</button></div>
    </div>
  `, { name: "about", tab: "profile" }, push);
}

/* ---------- shell ---------- */

/* Menus de ação: só um aberto, teclado completo e foco devolvido ao
   botão que abriu. Painéis de conteúdo (tv-disclose) não são menus. */
/* :is() para "[open]" e "> summary" valerem para os dois menus. */
const TV_MENU_DETAILS = ":is(.tv-mini-more,.tv-msg-more)";
function tvMenuItems(menu) {
  return [...menu.querySelectorAll("button:not(:disabled),a[href]")]
    .filter(el => el.offsetParent !== null || el === document.activeElement);
}
function closeTvMenus(except = null, focusTrigger = false) {
  document.querySelectorAll(TV_MENU_DETAILS + "[open]").forEach(d => {
    if (d === except) return;
    d.open = false;
    if (focusTrigger) d.querySelector("summary")?.focus();
  });
}
document.addEventListener("click", e => {
  const summary = e.target.closest?.(TV_MENU_DETAILS + " > summary");
  if (summary) {
    closeTvMenus(summary.parentElement);
    /* Menu dinamico da pagina de Mensagens (acoes da mensagem,
       reacoes e opcoes do amigo): mede o espaco real ate o fim
       da conversa/coluna (sem passar do composer nem da tela) e
       abre para baixo so se couber; senao abre para cima. Se nao
       couber inteiro de nenhum lado, fica no lado maior com
       rolagem interna — nunca estoura a tela nem cria rolagem
       na conversa. */
    const details = summary.parentElement;
    if (details.closest("#moov-messages-page")
        && (details.closest(".tv-msg-actions") || details.closest(".tv-friend"))) {
      const menu = details.querySelector(".tv-msg-more-menu,.tv-mini-menu");
      const items = menu ? menu.querySelectorAll("button").length : 0;
      const isReact = menu?.classList.contains("tv-react-options");
      const height = isReact ? 60 : items * 44 + 18;
      const r = summary.getBoundingClientRect();
      const feed = details.closest("#tv-msg-feed");
      const bounds = (feed || details.closest(".tv-social"))
        ?.getBoundingClientRect();
      const composer = feed
        ? document.querySelector("#tv-msg-form")?.getBoundingClientRect() : null;
      const bottomLimit = Math.min(window.innerHeight - 8,
        bounds ? bounds.bottom : window.innerHeight,
        composer ? composer.top - 4 : Infinity);
      const topLimit = Math.max(8, bounds ? bounds.top : 8);
      const below = bottomLimit - r.bottom - 8;
      const above = r.top - topLimit - 8;
      const down = below >= height || (above < height && below >= above);
      details.classList.toggle("flip-down", down);
      details.classList.toggle("flip-up", !down);
      if (menu) menu.style.maxHeight = isReact
        ? "none"
        : Math.max(96, Math.min(height, down ? below : above)) + "px";
    }
    return;
  }
  const insideDetails = e.target.closest?.(TV_MENU_DETAILS);
  if (insideDetails) {
    if (e.target.closest("button,a[href]")) insideDetails.open = false;
    return;
  }
  closeTvMenus();
});
document.addEventListener("keydown", e => {
  /* Com Mensagens aberta, so menus dentro da pagina contam. */
  const menuScope = msgPageEl();
  const menu = (menuScope || document).querySelector(TV_MENU_DETAILS + "[open]");
  if (!menu) return;
  if (e.key === "Escape") {
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
    closeTvMenus(null, true); return;
  }
  if (e.key === "Tab") { closeTvMenus(); return; }
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
  const items = tvMenuItems(menu);
  if (!items.length) return;
  e.preventDefault(); e.stopPropagation();
  const current = items.indexOf(document.activeElement);
  let next = 0;
  if (e.key === "End") next = items.length - 1;
  else if (e.key === "Home") next = 0;
  else if (current < 0) next = e.key === "ArrowUp" ? items.length - 1 : 0;
  else next = (current + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
  items[next].focus();
}, true);

let tvHomeLoaded = false;
function loadTvHomeOnce() {
  if (!tvCatalogEnabled()) return; /* bloqueado: sem home do catalogo */
  if (tvHomeLoaded || screen.hidden) return;
  tvHomeLoaded = true;
  checkReleaseNotifications();
  setInterval(checkReleaseNotifications, 15 * 60 * 1000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) checkReleaseNotifications(); });
  const pending = window.MoovRouter?.peekPending();
  if (pending?.app === "tv" && pending.name !== "home") {
    window.MoovRouter.takePending();
    if (pending.name === "messages" || pending.name === "profile") {
      homePage(false);
      applyingGlobalRoute = true;
      try { pending.name === "messages" ? openMessages() : openProfile(); }
      finally { applyingGlobalRoute = false; }
    } else routeTo(pending, false);
    return;
  }
  if (pending?.app === "tv") window.MoovRouter.takePending();
  homePage(false);
}
/* Setas das fileiras: valem na tela do TV e na pagina global
   de Perfil (body aponta para onde o conteudo esta). */
function syncRow(wrap) {
  const row = wrap.querySelector(".tv-row"); if (!row) return;
  const max = row.scrollWidth - row.clientWidth;
  const scrollable = max > 8;
  wrap.classList.toggle("is-scrollable", scrollable);
  wrap.classList.toggle("can-prev", scrollable && row.scrollLeft > 8);
  wrap.classList.toggle("can-next", scrollable && row.scrollLeft < max - 8);
  wrap.querySelector(".tv-arrow-prev")?.classList.toggle("is-off", !(scrollable && row.scrollLeft > 8));
  wrap.querySelector(".tv-arrow-next")?.classList.toggle("is-off", !(scrollable && row.scrollLeft < max - 8));
}
function enhanceRows() {
  body.querySelectorAll(".tv-row-wrap:not([data-enhanced])").forEach(wrap => {
    wrap.dataset.enhanced = "1";
    const row = wrap.querySelector(".tv-row"); if (!row) return;
    const rowName = (wrap.closest("section")?.querySelector("h2")?.textContent || "").trim();
    wrap.querySelectorAll("[data-scroll]").forEach(btn => {
      const cur = btn.getAttribute("aria-label") || "";
      if (rowName && (!cur || cur === "Voltar" || cur === "Avançar"))
        btn.setAttribute("aria-label", (btn.dataset.scroll === "-1" ? "Voltar em " : "Avançar em ") + rowName);
    });
    if (!wrap.querySelector("[data-scroll]")) {
      const prev = document.createElement("button");
      prev.type = "button"; prev.className = "tv-arrow tv-arrow-prev"; prev.dataset.scroll = "-1";
      prev.setAttribute("aria-label", rowName ? "Voltar em " + rowName : "Voltar"); prev.innerHTML = tvIcon("chevron-left",20);
      const next = document.createElement("button");
      next.type = "button"; next.className = "tv-arrow tv-arrow-next"; next.dataset.scroll = "1";
      next.setAttribute("aria-label", rowName ? "Avançar em " + rowName : "Avançar"); next.innerHTML = tvIcon("chevron-right",20);
      wrap.insertBefore(prev, row); wrap.appendChild(next);
    }
    row.addEventListener("scroll", () => syncRow(wrap), { passive: true });
    requestAnimationFrame(() => syncRow(wrap));
  });
  body.querySelectorAll(".tv-row-wrap[data-enhanced]").forEach(syncRow);
}
function boot() {
  /* Mensagens/login podem montar a casca com a tela oculta:
     catalogo e lembretes so carregam com o TV visivel. */
  if (screen.dataset.booted) { loadTvHomeOnce(); return; }
  screen.dataset.booted = "1";
  screen.innerHTML = `
    <div class="tv-scroll">
      <button type="button" class="tv-skip" data-skip-content>Pular para o conteúdo</button>
      <main id="tv-body" tabindex="-1"></main>
      <span class="tv-sr-only" id="tv-page-live" aria-live="polite"></span>
    </div>
    <nav class="tv-bottom-nav" aria-label="Moov TV">${[["movies", "Filmes", "film"], ["series", "Séries", "tv"], ["channels", "Canais", "play"], ["events", "Eventos", "trophy"]]
      .map(([v, l, i]) => `<button type="button" class="tv-tab" data-nav="${v}">${tvIcon(i, 20)}<span>${l}</span></button>`).join("")}</nav>`;
  body = screen.querySelector("#tv-body");
  new MutationObserver(() => {
    if (screen.hidden) { if (document.title === lastTvTitle) document.title = "Moov"; }
    else if (lastTvTitle) document.title = lastTvTitle;
  }).observe(screen, { attributes: true, attributeFilter: ["hidden"] });

  new MutationObserver(() => enhanceRows()).observe(body, { childList: true, subtree: true });
  const syncOverlayLock = () => screen.classList.toggle("tv-has-overlay", !!screen.querySelector(".tv-modal,.tv-lightbox,.tv-help"));
  new MutationObserver(syncOverlayLock).observe(screen, { childList: true });
  syncOverlayLock();
  window.addEventListener("resize", enhanceRows);
  screen.addEventListener("error", e => {
    const img = e.target;
    if (img?.tagName !== "IMG") return;
    if (img.dataset.rdcImg === "logo-area" || img.dataset.rdcImg === "team") {
      const fallback = document.createElement("span");
      fallback.className = img.dataset.rdcImg === "team" ? "tv-team-initials" : "tv-channel-logo-fallback";
      fallback.setAttribute("aria-hidden", "true");
      fallback.textContent = img.dataset.rdcImg === "team" ? "TV" :
        (img.closest(".tv-channel-card,.tv-live-detail")?.querySelector(".tv-channel-name,h1")?.textContent || "TV")
          .split(/\s+/).filter(Boolean).slice(0, 2).map(w => [...w][0]).join("").toUpperCase() || "TV";
      img.replaceWith(fallback);
    } else if (img.dataset.rdcImg) img.remove();
    else img.classList.add("tv-img-broken");
  }, true);
  refreshListBadge();
  const scroller = screen.querySelector(".tv-scroll");
  const topBtn = document.createElement("button");
  topBtn.type = "button"; topBtn.className = "tv-top-btn"; topBtn.innerHTML = tvIcon("arrow-up",18);
  topBtn.setAttribute("aria-label", "Voltar ao topo");
  topBtn.addEventListener("click", () => scroller.scrollTo({ top: 0, behavior: scrollBehavior() }));
  screen.appendChild(topBtn);
  if (!store.get("moov-cookie-ok", false)) {
    const cookie = document.createElement("div");
    cookie.className = "tv-cookie"; cookie.setAttribute("role", "region"); cookie.setAttribute("aria-label", "Aviso de cookies e armazenamento local");
    cookie.innerHTML = `<p>Lista e preferências ficam neste aparelho.</p><button type="button" class="tv-btn tv-btn-ghost" data-cookie-privacy>Privacidade</button><button type="button" class="tv-btn tv-btn-primary" data-cookie-ok>Entendi</button>`;
    cookie.querySelector("[data-cookie-ok]").addEventListener("click", () => { store.set("moov-cookie-ok", true); cookie.remove(); });
    cookie.querySelector("[data-cookie-privacy]").addEventListener("click", () => { store.set("moov-cookie-ok", true); cookie.remove(); navigate("about", { tab: "privacidade" }); });
    screen.appendChild(cookie);
  }
  scroller.addEventListener("scroll", () => topBtn.classList.toggle("is-show", scroller.scrollTop > 700), { passive: true });
  document.addEventListener("keydown", e => {
    if (screen.hidden) return;
    /* Pagina global aberta sobre o TV: atalhos do TV nao
       navegam atras dela (Esc e da pagina/menus). */
    if (msgPageEl() || profilePageEl()) return;
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "") || document.activeElement?.isContentEditable === true;
    if (e.isComposing || e.key === "Dead") return;
    const overlay = screen.querySelector(".tv-lightbox") || screen.querySelector(".tv-help");
    if (overlay) {
      if (e.key === "Escape") { e.preventDefault(); const back = overlay._returnFocus; overlay.remove(); if (back && document.contains(back)) back.focus(); }
      else if (overlay.classList.contains("tv-lightbox") && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { e.preventDefault(); overlay._step?.(e.key === "ArrowRight" ? 1 : -1); }
      else if (overlay.classList.contains("tv-lightbox") && (e.key === "Home" || e.key === "End")) { e.preventDefault(); overlay._goto?.(e.key === "Home" ? 0 : Number.MAX_SAFE_INTEGER); }
      else if (e.key === "Tab") {
        const focusables = [...overlay.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter(el => el.offsetParent !== null);
        if (!focusables.length) { e.preventDefault(); return; }
        const first = focusables[0], last = focusables[focusables.length - 1];
        if (e.shiftKey && (document.activeElement === first || !overlay.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && (document.activeElement === last || !overlay.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
      }
      else if (!typing && (e.key === "/" || e.key === "?" || ["1","2","3","4","5","6","7","8","9","0"].includes(e.key))) e.preventDefault();
      return;
    }
    const openModal = screen.querySelector(".tv-modal");
    if (openModal) {
      if (e.key === "Escape") { e.preventDefault(); closeTvModal(openModal); }
      else if (e.key === "Tab") {
        const focusables = [...openModal.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter(el => el.offsetParent !== null);
        if (!focusables.length) { e.preventDefault(); return; }
        const first = focusables[0], last = focusables[focusables.length - 1];
        if (e.shiftKey && (document.activeElement === first || !openModal.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && (document.activeElement === last || !openModal.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
      }
      else if (!typing && (e.key === "/" || e.key === "?" || ["1","2","3","4","5","6","7","8","9","0"].includes(e.key))) e.preventDefault();
      return;
    }
    if (e.repeat) return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); if (currentRoute.name !== "search") navigate("search"); else { const q = body.querySelector("#tv-q"); q?.focus(); q?.select(); } return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "/" && !typing) { e.preventDefault(); if (currentRoute.name !== "search") navigate("search"); else body.querySelector("#tv-q")?.focus(); }
    if (!typing && ["1","2","3","4","5","6","7","8","9","0"].includes(e.key)) navigate(["home","movies","series","channels","events","categories","agenda","list","messages","profile"][e.key === "0" ? 9 : Number(e.key)-1]);
    if (!typing && e.key === "?") {
      screen.querySelector(".tv-help")?.remove();
      const help=document.createElement("div");help.className="tv-help";help.setAttribute("role","dialog");help.setAttribute("aria-modal","true");help.setAttribute("aria-label","Atalhos do Moov TV");help._returnFocus=document.activeElement;
      help.innerHTML=`<div class="tv-help-card"><button type="button" class="tv-help-close" aria-label="Fechar">${tvIcon("x",18)}</button><h2>Atalhos</h2><p><kbd>/</kbd> ou <kbd>Ctrl</kbd>+<kbd>K</kbd> Pesquisar</p><p><kbd>1</kbd>–<kbd>9</kbd> e <kbd>0</kbd> Início, Filmes, Séries, Canais, Eventos, Categorias, Agenda, Minha lista, Social e Perfil</p><p><kbd>Esc</kbd> Voltar</p><p><kbd>←</kbd><kbd>→</kbd> Imagem anterior/próxima na galeria ampliada</p><p><kbd>?</kbd> Mostrar esta ajuda</p></div>`;
      help.addEventListener("click",ev=>{if(ev.target===help||ev.target.closest(".tv-help-close")){const back=help._returnFocus;help.remove();if(back&&document.contains(back))back.focus();}});
      screen.appendChild(help);
      help.querySelector(".tv-help-close")?.focus();
    }
    if (e.key === "Escape") {
      const lb = screen.querySelector(".tv-lightbox") || screen.querySelector(".tv-help");
      if (lb) { const wasLightbox = lb.classList.contains("tv-lightbox"); lb.remove(); if (wasLightbox) body.querySelector("[data-lightbox]")?.focus(); return; }
      if (!typing && currentRoute.name !== "home") back();
    }
  });
  screen.querySelectorAll("[data-nav]").forEach(b =>
    b.addEventListener("click", () => navigate(b.dataset.nav)));
  const skipLink = screen.querySelector("[data-skip-content]");
  skipLink?.addEventListener("click", () => body.focus({ preventScroll: false }));
  document.addEventListener("pointerdown", () => {
    if (document.activeElement === skipLink) skipLink.blur();
  }, true);
  screen.addEventListener("input", e => {
    if (e.target?.id === "tv-ep-q") applyEpisodeFilter();
  });
  screen.addEventListener("keydown", e => {
    const btn = e.target.closest?.('[role="radiogroup"] [role="radio"]');
    if (!btn || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
    const radios = [...btn.closest('[role="radiogroup"]').querySelectorAll('[role="radio"]')];
    if (radios.length < 2) return;
    e.preventDefault();
    const i = radios.indexOf(btn);
    const next = e.key === "Home" ? radios[0] : e.key === "End" ? radios[radios.length - 1]
      : radios[(i + (["ArrowRight", "ArrowDown"].includes(e.key) ? 1 : -1) + radios.length) % radios.length];
    next.focus(); next.click();
    next.scrollIntoView({ block: "nearest", inline: "nearest" });
  });
  screen.addEventListener("click", e => {
    const lightboxBtn = e.target.closest("[data-lightbox]");
    if (lightboxBtn) {
      const lb = document.createElement("div");
      lb.className = "tv-lightbox"; lb.setAttribute("role", "dialog"); lb.setAttribute("aria-modal", "true"); lb.setAttribute("aria-label", "Imagem ampliada"); lb._returnFocus = lightboxBtn;
      const gallery = lightboxBtn.closest(".tv-person-gallery");
      const items = gallery ? [...gallery.querySelectorAll("[data-lightbox]")] : [lightboxBtn];
      let idx = Math.max(0, items.indexOf(lightboxBtn));
      const renderLb = () => {
        lb._returnFocus = items[idx];
        lb.innerHTML = `<button type="button" class="tv-lightbox-close" aria-label="Fechar imagem ampliada">${tvIcon("x",18)}</button>${items.length > 1 ? `<button type="button" class="tv-lightbox-nav tv-lightbox-prev" aria-label="Imagem anterior">${tvIcon("chevron-left",20)}</button><button type="button" class="tv-lightbox-nav tv-lightbox-next" aria-label="Próxima imagem">${tvIcon("chevron-right",20)}</button><span class="tv-lightbox-count" aria-live="polite">${idx + 1} de ${items.length}</span>` : ""}<img referrerpolicy="no-referrer" src="${esc(items[idx].dataset.lightbox)}" alt="">`;
      };
      lb._step = d => { idx = (idx + d + items.length) % items.length; renderLb(); lb.querySelector(d > 0 ? ".tv-lightbox-next" : ".tv-lightbox-prev")?.focus(); };
      lb._goto = i => { idx = Math.min(items.length - 1, Math.max(0, i)); renderLb(); lb.querySelector(".tv-lightbox-close")?.focus(); };
      // Preload neighbours so stepping feels instant; only validated HTTPS image URLs.
      const preloadLb = () => { if (dataSaver()) return; for (const d of [-1, 1]) { const it = items[(idx + d + items.length) % items.length]; const u = it?.dataset.lightbox || ""; if (/^https:\/\//.test(u)) { const im = new Image(); im.src = u; } } };
      const origStep = lb._step; lb._step = d => { origStep(d); preloadLb(); }; preloadLb();
      // Zoom: toque/clique na imagem alterna, pinça amplia e arrastar move quando ampliada.
      let scale = 1, panX = 0, panY = 0;
      const applyZoom = () => { const im = lb.querySelector("img"); if (!im) return; im.style.transform = `translate(${panX}px,${panY}px) scale(${scale})`; im.classList.toggle("is-zoomed", scale > 1); };
      const resetZoom = () => { scale = 1; panX = 0; panY = 0; applyZoom(); };
      const origRender = renderLb;
      const renderZoom = () => { origRender(); resetZoom(); };
      lb._step = d => { idx = (idx + d + items.length) % items.length; renderZoom(); lb.querySelector(d > 0 ? ".tv-lightbox-next" : ".tv-lightbox-prev")?.focus(); preloadLb(); };
      lb._goto = i => { idx = Math.min(items.length - 1, Math.max(0, i)); renderZoom(); lb.querySelector(".tv-lightbox-close")?.focus(); preloadLb(); };
      let touchX = null, touchY = null, pinchD = null, pinchScale = 1, panStart = null, moved = false;
      const dist = ts => Math.hypot(ts[0].clientX - ts[1].clientX, ts[0].clientY - ts[1].clientY);
      lb.addEventListener("touchstart", ev => {
        if (ev.target.closest("button")) return;
        if (ev.touches.length === 2) { pinchD = dist(ev.touches); pinchScale = scale; touchX = touchY = null; return; }
        const t = ev.changedTouches?.[0]; if (!t) return;
        touchX = t.clientX; touchY = t.clientY; moved = false;
        if (scale > 1) panStart = { x: t.clientX - panX, y: t.clientY - panY };
      }, { passive: true });
      lb.addEventListener("touchmove", ev => {
        if (ev.touches.length === 2 && pinchD) { ev.preventDefault(); scale = Math.min(4, Math.max(1, pinchScale * dist(ev.touches) / pinchD)); if (scale === 1) { panX = 0; panY = 0; } applyZoom(); return; }
        const t = ev.changedTouches?.[0]; if (!t || touchX === null) return;
        if (Math.abs(t.clientX - touchX) + Math.abs(t.clientY - touchY) > 8) moved = true;
        if (scale > 1 && panStart) { ev.preventDefault(); panX = t.clientX - panStart.x; panY = t.clientY - panStart.y; applyZoom(); }
      }, { passive: false });
      lb.addEventListener("touchend", ev => {
        if (ev.touches.length < 2) pinchD = null;
        const t = ev.changedTouches?.[0];
        if (!t || touchX === null) { panStart = null; return; }
        const dx = t.clientX - touchX, dy = t.clientY - touchY; touchX = touchY = null; panStart = null;
        if (scale <= 1 && items.length > 1 && Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) { ev.preventDefault(); lb._step(dx < 0 ? 1 : -1); }
      }, { passive: false });
      let dragStart = null;
      lb.addEventListener("pointerdown", ev => { if (ev.pointerType === "mouse" && scale > 1 && ev.target.closest("img")) dragStart = { x: ev.clientX - panX, y: ev.clientY - panY }; });
      lb.addEventListener("pointermove", ev => { if (dragStart) { panX = ev.clientX - dragStart.x; panY = ev.clientY - dragStart.y; moved = true; applyZoom(); } });
      lb.addEventListener("pointerup", () => { dragStart = null; });
      renderLb();
      lb.addEventListener("click", ev => {
        if (ev.target.closest(".tv-lightbox-prev")) { lb._step(-1); return; }
        if (ev.target.closest(".tv-lightbox-next")) { lb._step(1); return; }
        if (ev.target.closest("img")) { if (!moved) { if (scale > 1) resetZoom(); else { scale = 2; applyZoom(); } } moved = false; return; }
        const back = lb._returnFocus; lb.remove(); if (back && document.contains(back)) back.focus();
      });
      screen.appendChild(lb);
      lb.querySelector(".tv-lightbox-close")?.focus();
      return;
    }
    if (e.target.closest("[data-clear-expired-reminders]")) {
      const keep = reminders().filter(r => !r.date || r.date >= todayKey());
      const removed = reminders().length - keep.length;
      store.set("moov-tv-reminders", keep);
      toast(removed ? removed + " lembrete(s) vencido(s) removido(s)" : "Nenhum lembrete vencido");
      routeTo(currentRoute, false); return;
    }
    if (e.target.closest("[data-export-ics]")) {
      const items = reminders().filter(r => /^\d{4}-\d{2}-\d{2}$/.test(r.date || ""));
      if (!items.length) { toast("Nenhum lembrete com data para exportar"); return; }
      const escIcs = s => String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
      const stamp = new Date().toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
      const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Moov TV//Lembretes//PT-BR", "CALSCALE:GREGORIAN"];
      for (const r of items) {
        const start = r.date.replace(/-/g, "");
        const endDate = new Date(r.date + "T12:00:00"); endDate.setDate(endDate.getDate() + 1);
        const end = endDate.getFullYear() + String(endDate.getMonth() + 1).padStart(2, "0") + String(endDate.getDate()).padStart(2, "0");
        lines.push("BEGIN:VEVENT", "UID:moov-tv-" + r.type + "-" + r.id + "@moov", "DTSTAMP:" + stamp,
          "DTSTART;VALUE=DATE:" + start, "DTEND;VALUE=DATE:" + end,
          "SUMMARY:" + escIcs("Estreia: " + r.title),
          "DESCRIPTION:" + escIcs((r.type === "tv" ? "Novo episódio" : "Estreia") + " acompanhado no Moov TV."),
          "BEGIN:VALARM", "TRIGGER:-PT9H", "ACTION:DISPLAY", "DESCRIPTION:" + escIcs(r.title), "END:VALARM", "END:VEVENT");
      }
      lines.push("END:VCALENDAR");
      const blob = new Blob([lines.join("\r\n") + "\r\n"], { type: "text/calendar;charset=utf-8" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "moov-tv-lembretes.ics"; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast(items.length + " lembrete(s) exportado(s) para o calendário");
      return;
    }
    const addCol = e.target.closest("[data-add-collection]");
    if (addCol) {
      let items = []; try { items = JSON.parse(addCol.dataset.addCollection); } catch {}
      const list = myList(); let added = 0;
      for (const m of items) if (!list.some(x => x.id === m.id && x.type === "movie")) { list.unshift({ ...m, type: "movie" }); added++; }
      store.set("moov-tv-list", list); refreshListBadge();
      toast(added ? added + " filme(s) da coleção guardados na Minha lista" : "Nada novo para guardar");
      routeTo(currentRoute, false); return;
    }
    if (e.target.closest("[data-clear-viewed]")) { store.set("moov-tv-viewed", []); toast("Histórico limpo"); routeTo(currentRoute, false); return; }
    if (e.target.closest("[data-clear-recent]")) { store.set("moov-tv-recent", []); toast("Pesquisas recentes limpas"); routeTo(currentRoute, false); return; }
    if(e.target.closest("[data-surprise]")){toast("Escolhendo um título…");tmdb("/trending/all/week?page="+(1+Math.floor(Math.random()*5))).then(d=>{const pool=(d.results||[]).filter(m=>m.media_type!=="person");const pick=pool[Math.floor(Math.random()*pool.length)];if(pick)detailPage(typeOf(pick),pick.id);}).catch(()=>toast("Não foi possível escolher agora"));return;}
    const quick = e.target.closest("[data-quick-list]");
    if (quick) {
      const [type, id] = quick.dataset.quickList.split(":");
      const item = { id: Number(id), type, title: quick.dataset.title, poster: quick.dataset.poster || null, year: quick.dataset.year, rate: Number(quick.dataset.rate) || null };
      const added = toggleList(item);
      screen.querySelectorAll(`[data-quick-list="${type}:${id}"]`).forEach(b => {
        b.classList.toggle("is-on", added); b.setAttribute("aria-pressed", String(added));
        b.innerHTML = tvIcon(added ? "check" : "plus", 18);
        b.title = added ? "Na Minha lista" : "Guardar na Minha lista";
        b.setAttribute("aria-label", `${added ? "Tirar" : "Guardar"} ${item.title} ${added ? "da" : "na"} Minha lista`);
        const main = b.closest(".tv-card")?.querySelector(".tv-card-main");
        if (main) {
          const label = main.getAttribute("aria-label") || item.title;
          const seen = /, já visto$/.test(label);
          const base = label.replace(/, já visto$/, "").replace(/, na Minha lista$/, "");
          main.setAttribute("aria-label", base + (added ? ", na Minha lista" : "") + (seen ? ", já visto" : ""));
        }
      });
      refreshListBadge();
      toast(added ? `“${item.title}” entrou na Minha lista` : `“${item.title}” saiu da Minha lista`);
      if (currentRoute.name === "list" && !added) listPage(false);
      return;
    }
    const spoilerToggle = e.target.closest("[data-spoiler-toggle]");
    if (spoilerToggle) {
      const on = !spoilerFree();
      store.set("moov-tv-spoiler-free", on);
      spoilerToggle.classList.toggle("is-active", on);
      spoilerToggle.setAttribute("aria-pressed", String(on));
      spoilerToggle.textContent = on ? "Anti-spoiler ligado" : "Anti-spoiler";
      body.querySelectorAll(".tv-episode").forEach(syncEpisodeSpoiler);
      toast(on ? "Anti-spoiler ligado" : "Anti-spoiler desligado");
      return;
    }
    const spoilerReveal = e.target.closest("[data-spoiler-reveal]");
    if (spoilerReveal) {
      const ep = spoilerReveal.closest(".tv-episode");
      ep?.classList.remove("is-spoiler-hidden");
      ep?.querySelector(".tv-ep-overview")?.removeAttribute("aria-hidden");
      spoilerReveal.remove();
      return;
    }
    const epUnwatchedToggle = e.target.closest("[data-ep-unwatched]");
    if (epUnwatchedToggle) {
      const on = epUnwatchedToggle.getAttribute("aria-pressed") !== "true";
      store.set("moov-tv-ep-unwatched", on);
      epUnwatchedToggle.classList.toggle("is-on", on);
      epUnwatchedToggle.setAttribute("aria-pressed", String(on));
      applyEpisodeFilter();
      toast(on ? "Mostrando só episódios não vistos" : "Mostrando todos os episódios");
      return;
    }
    const continueBtn = e.target.closest("[data-continue-series]");
    if (continueBtn) {
      const [season, episode] = continueBtn.dataset.continueSeries.split(":");
      const wrap = body.querySelector(`.tv-season[data-season="${season}"]`);
      if (!wrap) return;
      const epQ = body.querySelector("#tv-ep-q");
      if (epQ && epQ.value) { epQ.value = ""; applyEpisodeFilter(); }
      if (!wrap.classList.contains("is-open")) wrap.querySelector("[data-season-toggle]")?.click();
      continueBtn.disabled = true;
      let tries = 0;
      const seek = () => {
        const row = wrap.querySelector(`[data-episode-row="${season}:${episode}"]`);
        if (row) {
          body.querySelectorAll(".tv-episode.is-next").forEach(x => x.classList.remove("is-next"));
          row.classList.add("is-next");
          row.scrollIntoView({ behavior: scrollBehavior(), block: "center" });
          row.querySelector("[data-ep-toggle]")?.focus({ preventScroll: true });
          continueBtn.disabled = false;
        } else if (++tries < 40) setTimeout(seek, 150);
        else { continueBtn.disabled = false; toast("Não foi possível abrir esse episódio agora"); }
      };
      seek();
      return;
    }
    const epToggle = e.target.closest("[data-ep-toggle]");
    if (epToggle) {
      const [showId, season, episode] = epToggle.dataset.epToggle.split(":").map(Number);
      const on = epToggle.getAttribute("aria-pressed") !== "true";
      const set = setEpisodeWatched(showId, season, episode, on);
      epToggle.classList.toggle("is-on", on); epToggle.setAttribute("aria-pressed", String(on));
      const epRow = epToggle.closest(".tv-episode");
      epRow?.classList.toggle("is-watched", on);
      syncEpisodeSpoiler(epRow);
      refreshSeasonProgress(showId, season, set);
      applyEpisodeFilter();
      toast(on ? `Episódio ${episode} marcado como visto` : `Episódio ${episode} desmarcado`);
      return;
    }
    const epUntil = e.target.closest("[data-ep-until]");
    if (epUntil) {
      const [showId, season, episode] = epUntil.dataset.epUntil.split(":").map(Number);
      if (epUntil.closest("[data-unreleased]")) { toast("Esse episódio ainda não foi lançado"); return; }
      const wraps = [...body.querySelectorAll("[data-season-select] option")]
        .map(o => ({ season: Number(o.value), total: Number(o.dataset.total) || 0 }))
        .filter(w => season === 0 ? w.season === 0 : (w.season > 0 && w.season <= season))
        .sort((a, b) => a.season - b.season);
      let set = watchedEpisodes(showId), changed = 0;
      for (const w of wraps) {
        const last = w.season === season ? Math.min(episode, w.total || episode) : w.total;
        for (let ep = 1; ep <= last; ep++) {
          if (!set.has(w.season + ":" + ep)) changed++;
          set = setEpisodeWatched(showId, w.season, ep, true);
        }
      }
      body.querySelectorAll("[data-ep-toggle]").forEach(b => {
        const [, sNum, eNum] = b.dataset.epToggle.split(":").map(Number);
        const on = set.has(sNum + ":" + eNum);
        b.classList.toggle("is-on", on); b.setAttribute("aria-pressed", String(on));
        b.setAttribute("aria-label", `${on ? "Desmarcar" : "Marcar"} episódio ${eNum} como visto`);
        b.title = on ? "Visto" : "Marcar como visto";
        const epRow = b.closest(".tv-episode");
        epRow?.classList.toggle("is-watched", on);
        syncEpisodeSpoiler(epRow);
      });
      refreshSeasonProgress(showId, season, set);
      applyEpisodeFilter();
      toast(changed ? `${changed} episódio(s) marcados como vistos até T${season} E${episode}` : `Você já tinha visto tudo até T${season} E${episode}`);
      return;
    }
    const seriesMark = e.target.closest("[data-series-mark]");
    if (seriesMark) {
      const showId = Number(seriesMark.dataset.seriesMark);
      const wraps = [...body.querySelectorAll(".tv-season[data-season]")]
        .map(w => ({ season: Number(w.dataset.season), total: Number(w.dataset.seasonTotal) || 0 }))
        .filter(w => w.season > 0 && w.total > 0)
        .sort((a, b) => a.season - b.season);
      const totalAll = wraps.reduce((a, w) => a + w.total, 0);
      if (!totalAll) return;
      let set = watchedEpisodes(showId);
      const doneAll = wraps.reduce((a, w) => a + Math.min([...set].filter(k => Number(k.split(":")[0]) === w.season).length, w.total), 0);
      const markAll = doneAll < totalAll;
      let changed = 0;
      for (const w of wraps) for (let ep = 1; ep <= w.total; ep++) {
        if (set.has(w.season + ":" + ep) !== markAll) changed++;
        set = setEpisodeWatched(showId, w.season, ep, markAll);
      }
      body.querySelectorAll("[data-ep-toggle]").forEach(b => {
        const [, sNum] = b.dataset.epToggle.split(":").map(Number);
        if (!(sNum > 0)) return;
        b.classList.toggle("is-on", markAll); b.setAttribute("aria-pressed", String(markAll));
        const eNum = b.dataset.epToggle.split(":")[2];
        b.setAttribute("aria-label", `${markAll ? "Desmarcar" : "Marcar"} episódio ${eNum} como visto`);
        b.title = markAll ? "Visto" : "Marcar como visto";
        const epRow = b.closest(".tv-episode");
        epRow?.classList.toggle("is-watched", markAll);
        if (epRow) syncEpisodeSpoiler(epRow);
      });
      refreshSeasonProgress(showId, wraps[0].season, set);
      applyEpisodeFilter();
      toast(markAll ? `Série marcada como vista (${changed} episódio(s) novo(s))` : `Série desmarcada (${changed} episódio(s))`);
      return;
    }
    const seasonMark = e.target.closest("[data-season-mark]");
    if (seasonMark) {
      const [showId, season, total] = seasonMark.dataset.seasonMark.split(":").map(Number);
      const current = watchedEpisodes(showId);
      const done = [...current].filter(k => Number(k.split(":")[0]) === season).length;
      const markAll = done < total;
      let set = current;
      for (let ep = 1; ep <= total; ep++) set = setEpisodeWatched(showId, season, ep, markAll);
      seasonMark.closest(".tv-season")?.querySelectorAll("[data-ep-toggle]").forEach(b => {
        b.classList.toggle("is-on", markAll); b.setAttribute("aria-pressed", String(markAll));
        const epRow = b.closest(".tv-episode");
        epRow?.classList.toggle("is-watched", markAll);
        syncEpisodeSpoiler(epRow);
      });
      refreshSeasonProgress(showId, season, set);
      applyEpisodeFilter();
      toast(markAll ? "Temporada marcada como vista" : "Temporada desmarcada");
      return;
    }
    const favBtn = e.target.closest("[data-fav-person]");
    if (favBtn) {
      const added = toggleFavPerson({ id: Number(favBtn.dataset.favPerson), name: favBtn.dataset.name,
        profile: favBtn.dataset.profile || null, dept: favBtn.dataset.dept || "" });
      favBtn.innerHTML = added ? tvIcon("check")+" Pessoa favorita" : tvIcon("plus")+" Favoritar pessoa";
      favBtn.setAttribute("aria-pressed", String(added));
      favBtn.classList.toggle("tv-btn-primary", added); favBtn.classList.toggle("tv-btn-ghost", !added);
      toast(added ? `“${favBtn.dataset.name}” entrou nas pessoas favoritas` : `“${favBtn.dataset.name}” saiu das pessoas favoritas`);
      return;
    }
    const providerBtn = e.target.closest("[data-provider]");
    if (providerBtn) {
      const modal = providerBtn.closest(".tv-modal"); if (modal) closeTvModal(modal);
      const [type, providerId] = providerBtn.dataset.provider.split(":");
      navigate(type === "movie" ? "movies" : "series", { providerId, providerName: providerBtn.dataset.providerName });
      return;
    }
    const unhideBtn = e.target.closest("[data-unhide-title]");
    if (unhideBtn) { const [type,id]=unhideBtn.dataset.unhideTitle.split(":");
      toggleHiddenTitle({id:Number(id),type,title:unhideBtn.dataset.title});
      toast(`“${unhideBtn.dataset.title}” voltou a aparecer`); profilePage(false); return; }
    const seeAllBtn = e.target.closest("[data-see-all]");
    if (seeAllBtn) { navigate(seeAllBtn.dataset.seeAll, { genre: seeAllBtn.dataset.seeGenre || "", sort: seeAllBtn.dataset.seeSort || "popularity.desc" }); return; }
    const rdcChannelBtn = e.target.closest("[data-rdc-channel]");
    if (rdcChannelBtn) { navigate("channel", { id: rdcChannelBtn.dataset.rdcChannel }); return; }
    const rdcEventBtn = e.target.closest("[data-rdc-event]");
    if (rdcEventBtn) { navigate("event", { id: rdcEventBtn.dataset.rdcEvent }); return; }
    const open = e.target.closest("[data-open]");
    if (open) { const parsed = parseOpenKey(open.dataset.open); if (parsed) navigate("detail", parsed); return; }
    const person = e.target.closest("[data-person]");
    if (person) { const id = validTmdbId(person.dataset.person); if (!id) return; const modal = person.closest(".tv-modal"); if (modal) closeTvModal(modal); navigate("person", { id }); return; }
    const genre = e.target.closest("[data-genre]");
    if (genre) { const [type, id] = genre.dataset.genre.split(":"); navigate(type === "movie" ? "movies" : "series", { genre: id }); return; }
    if (e.target.closest("[data-back]")) { back(); return; }
    const goBtn = e.target.closest("[data-nav-go]");
    if (goBtn) { navigate(goBtn.dataset.navGo, goBtn.dataset.aboutTab ? { tab: goBtn.dataset.aboutTab } : {}); return; }
    if (e.target.closest("[data-retry]")) { routeTo(currentRoute, false); return; }
    const arrow = e.target.closest("[data-scroll]");
    if (arrow) {
      const row = arrow.parentElement.querySelector(".tv-row");
      row?.scrollBy({ left: Number(arrow.dataset.scroll) * row.clientWidth * 0.85, behavior: scrollBehavior() });
      return;
    }
    const listBtn = e.target.closest("[data-list]");
    if (listBtn) {
      const [type, id] = listBtn.dataset.list.split(":");
      const added = toggleList({ id: Number(id), type, title: listBtn.dataset.title,
        poster: listBtn.dataset.poster || null, year: listBtn.dataset.year, rate: Number(listBtn.dataset.rate) || null });
      listBtn.innerHTML = added ? tvIcon("check")+" Na Minha lista" : tvIcon("plus")+" Minha lista";
      refreshListBadge();
      toast(added ? `“${listBtn.dataset.title}” entrou na Minha lista` : `“${listBtn.dataset.title}” saiu da Minha lista`);
      return;
    }
    const trailer = e.target.closest("[data-trailer]");
    if (trailer) {
      const modalBox = trailer.closest(".tv-modal-body");
      let slot = modalBox ? modalBox.querySelector(".tv-modal-trailer-slot") : body.querySelector("#tv-trailer-slot");
      if (modalBox && !slot) { slot = document.createElement("div"); slot.className = "tv-modal-trailer-slot"; modalBox.prepend(slot); }
      if (!slot) return;
      slot.innerHTML = `<div class="tv-player"><button type="button" class="tv-player-close" aria-label="Fechar trailer">${tvIcon("x",18)}</button><iframe title="Trailer" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-presentation" src="https://www.youtube-nocookie.com/embed/${validTrailerKey(trailer.dataset.trailer)}?autoplay=1&rel=0"
        allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe></div>
`;
      slot.querySelector(".tv-player-close")?.addEventListener("click", () => { slot.innerHTML = ""; if (document.contains(trailer)) trailer.focus(); });
      slot.scrollIntoView({ behavior: scrollBehavior(), block: "center" });
      return;
    }
  });

  loadTvHomeOnce();
}

/* ---------- conta global (Music + TV) ---------- */
const accountOriginalIcon = {};
function updateAccountButtons() {
  window.__moovStartRealtime?.();
  maybeSyncListOnSession();
  const session = authSession();
  const name = session?.displayName || "";
  for (const id of ["top-user", "mobile-user"]) {
    const btn = document.getElementById(id);
    if (!btn) continue;
    if (!(id in accountOriginalIcon)) accountOriginalIcon[id] = btn.innerHTML;
    btn.style.visibility = "";
    if (session) {
      const initial = (name.trim()[0] || "M").toUpperCase();
      btn.innerHTML = session.avatarUrl
        ? `<img class="moov-account-avatar moov-account-photo" src="${esc(session.avatarUrl)}" alt="" referrerpolicy="no-referrer">`
        : `<span class="moov-account-avatar" aria-hidden="true">${esc(initial)}</span>`;
      btn.setAttribute("aria-label", name ? `Conta Moov: ${name}` : "Conta Moov");
      btn.title = name ? `Conta Moov — ${name}` : "Conta Moov";
    } else {
      btn.innerHTML = accountOriginalIcon[id];
      btn.setAttribute("aria-label", "Entrar na conta Moov");
      btn.title = "Conta Moov";
    }
  }
}
async function signOutGlobal() {
  clearSocialCache();
  try { await window.MOOV_BACKEND?.auth?.signOut("local"); } catch {}
  await window.MOOV_BACKEND?.refreshSessionCache?.();
  updateAccountButtons();
  closeMessages();
  closeProfile();
  if (!screen.hidden && PRIVATE_ROUTES.has(currentRoute.name)) navigate("home");
}
function applyTvRoute(route, state = {}) {
  boot();
  if (route?.name === "messages" && msgModalKind && state.modal !== msgModalKind) {
    closeMsgModal(); return;
  }
  if (route?.name === "messages" && !msgModalKind && ["friend", "group", "members"].includes(state.modal) &&
      document.getElementById("moov-messages-page")) {
    msgModalReopen?.(); return;
  }
  if (!route || route.name === "messages" || route.name === "profile") {
    applyingGlobalRoute = true;
    try { route?.name === "messages" ? openMessages() : openProfile(); }
    finally { applyingGlobalRoute = false; }
    return;
  }
  closeMessages(); closeProfile(); closeGlobalAuth();
  pendingScrollRestore = typeof state.scroll === "number" ? state.scroll : null;
  routeTo(route, false);
}
window.addEventListener("moov-close-global-pages", () => {
  closeMessages(); closeProfile(); closeGlobalAuth();
});
/* Alternar TV/Music fecha somente Mensagens. */
window.addEventListener("moov-close-messages", () => closeMessages());
window.addEventListener("moov-close-profile", () => closeProfile());
window.MoovTv = Object.freeze({
  home: () => { boot(); navigate("home"); },
  search: (query = "") => { boot(); navigate("search", { query: String(query || "").trim() }); },
  go: (route) => { boot(); navigate(route); },
  applyRoute: applyTvRoute,
});
window.MoovAccount = Object.freeze({
  open: (target = "profile") => openGlobalAuth(target),
  openProfile: () => openProfile(),
  session: () => authSession(),
  signOut: signOutGlobal,
  refresh: updateAccountButtons,
});
(function injectGlobalAuthCss() {
  if (document.getElementById("moov-auth-global-css")) return;
  const style = document.createElement("style");
  style.id = "moov-auth-global-css";
  style.textContent = `
.tv-account-row{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.tv-account-photo{width:56px;height:56px;border-radius:50%;object-fit:cover}.tv-account-initial{display:grid;place-items:center;background:#e50914;color:#fff;font-weight:800;font-size:22px}.tv-avatar-label{cursor:pointer;display:inline-flex;align-items:center}
.moov-account-btn{min-width:44px;min-height:44px;flex:none}
`;
  document.head.appendChild(style);
})();
updateAccountButtons();
window.addEventListener("moov-backend-ready", updateAccountButtons);

/* Mensagens: dentro do modal grande unico do Moov (raiz, fora
   de TV e Music, por cima de todo o app). Envelope na barra do
   topo (PC e telefone) e a rota do TV abrem o mesmo modal, sem
   trocar de app: X, clique fora, Esc e voltar retornam a tela
   anterior, com foco de volta. Sem login, abre o login global
   (modal) sobre a tela atual. */
let msgPageState = null;
function closeMessages() {
  closeMsgModal();
  const page = document.getElementById("moov-messages-page");
  if (!page && !msgPageState) return;
  window.MoovGlobalPage?.closed("messages");
  if (page) window.MoovBigModal?.unmount(page);
  if (msgPageState) {
    body = msgPageState.body; currentRoute = msgPageState.route;
    lastTvTitle = msgPageState.tvTitle;
    lastAnnouncedTitle = msgPageState.announcedTitle;
    document.title = msgPageState.title;
    setActiveTab(currentRoute.tab || currentRoute.name);
    const focus = msgPageState.focus; msgPageState = null;
    if (focus && document.contains(focus)) focus.focus({ preventScroll: true });
    /* Carregamento do TV que terminou atras da pagina nao pintou:
       se a tela atras ficou no esqueleto, recarrega a rota dela. */
    if (currentRoute.name !== "messages" && body?.querySelector(".tv-skeleton"))
      routeTo(currentRoute, false);
  }
}
function openMessages(tab = "conversations") {
  if (!canAccessPrivate()) { openGlobalAuth("messages"); return; }
  if (document.getElementById("moov-messages-page")) return;
  msgUiState.tab = tab === "friends" ? "friends" : "conversations";
  msgUiState.options = false;
  /* Entrar em Mensagens abre so a lista: nenhuma conversa aberta,
     nenhuma marcada como lida, ate a pessoa escolher uma. */
  selectConversation(null); msgUiState.view = "list";
  pushGlobalRoute("messages");
  /* Substitui outra pagina global aberta (ex.: Painel do
     administrador), que restaura a tela do app antes da captura. */
  window.MoovGlobalPage?.open("messages", closeMessages);
  boot();
  const page = document.createElement("div");
  page.id = "moov-messages-page";
  page.className = [...screen.classList].filter(c => c.startsWith("tv-")).join(" ");
  page.setAttribute("role", "region");
  page.setAttribute("aria-label", "Social");
  const kb = screen.style.getPropertyValue("--kb-h");
  if (kb) page.style.setProperty("--kb-h", kb);
  window.MoovBigModal.mount(page, {
    label: "Social",
    onClose: () => { if (!msgModalKind) userCloseGlobal("messages", closeMessages); },
  });
  msgPageState = { body, route: currentRoute, focus: document.activeElement,
    title: document.title, tvTitle: lastTvTitle, announcedTitle: lastAnnouncedTitle };
  body = page;
  void messagesPage(false, { opening: true });
  document.title = "Social - Moov";
}
window.MoovOpenMessages = openMessages;

/* Perfil: dentro do modal grande unico do Moov, igual
   Mensagens e o Painel do administrador — por cima de todo o
   app, igual nos dois apps e no mobile, sem trocar de app e
   sem botao voltar ao lado do titulo. O conteudo e da conta
   Moov inteira (conta/foto, membro, codigo de amigo, atalhos
   globais, sobre), sem nada especifico de TV ou Music.
   X, clique fora, Esc e voltar retornam a tela anterior, com
   foco de volta. Sem login, abre o login global (modal) sobre
   a tela atual e, ao entrar, o Perfil. */
let profilePageState = null;
function closeProfile() {
  const page = document.getElementById("moov-profile-page");
  if (!page && !profilePageState) return;
  window.MoovGlobalPage?.closed("profile");
  if (page) window.MoovBigModal?.unmount(page);
  if (profilePageState) {
    body = profilePageState.body; currentRoute = profilePageState.route;
    lastTvTitle = profilePageState.tvTitle;
    lastAnnouncedTitle = profilePageState.announcedTitle;
    document.title = profilePageState.title;
    setActiveTab(currentRoute.tab || currentRoute.name);
    const focus = profilePageState.focus; profilePageState = null;
    if (focus && document.contains(focus)) focus.focus({ preventScroll: true });
    /* Carregamento do TV que terminou atras da pagina nao pintou:
       se a tela atras ficou no esqueleto, recarrega a rota dela. */
    if (currentRoute.name !== "profile" && body?.querySelector(".tv-skeleton"))
      routeTo(currentRoute, false);
  }
}
function openProfile() {
  if (!canAccessPrivate()) { openGlobalAuth("profile"); return; }
  if (document.getElementById("moov-profile-page")) return;
  pushGlobalRoute("profile");
  /* Substitui outra pagina global aberta (Mensagens/Painel do
     administrador), que restaura a tela do app antes da captura. */
  window.MoovGlobalPage?.open("profile", closeProfile);
  boot();
  const page = document.createElement("div");
  page.id = "moov-profile-page";
  page.setAttribute("role", "region");
  page.setAttribute("aria-label", "Perfil");
  window.MoovBigModal.mount(page, {
    label: "Perfil",
    onClose: () => userCloseGlobal("profile", closeProfile),
  });
  profilePageState = { body, route: currentRoute, focus: document.activeElement,
    title: document.title, tvTitle: lastTvTitle, announcedTitle: lastAnnouncedTitle };
  body = page;
  /* Links do conteudo (Sobre): fecham o Perfil e abrem o
     destino no TV, mesmo vindo do Music. */
  page.addEventListener("click", e => {
    const goTv = (route, extra = {}) => {
      /* Bloqueado: titulo do catalogo nao abre (fica no Perfil);
         Sobre/privacidade/termos abrem sem navegacao de catalogo. */
      if (!tvCatalogEnabled() && route !== "about" && route !== "profile") {
        window.MoovUI?.toast?.("Moov TV em breve");
        return;
      }
      closeProfile();
      if (screen.hidden)
        window.MoovShell?.show?.("tv", route === "about" ? { aboutOnly: true } : undefined);
      navigate(route, extra);
    };
    const open = e.target.closest("[data-open]");
    if (open) { const parsed = parseOpenKey(open.dataset.open); if (parsed) goTv("detail", parsed); return; }
    const person = e.target.closest("[data-person]");
    if (person) { const id = validTmdbId(person.dataset.person); if (id) goTv("person", { id }); return; }
    const arrow = e.target.closest("[data-scroll]");
    if (arrow) {
      const row = arrow.parentElement.querySelector(".tv-row");
      row?.scrollBy({ left: Number(arrow.dataset.scroll) * row.clientWidth * 0.85, behavior: scrollBehavior() });
      return;
    }
    const goBtn = e.target.closest("[data-nav-go]");
    if (goBtn) {
      if (goBtn.dataset.navGo === "profile") return;
      goTv(goBtn.dataset.navGo, goBtn.dataset.aboutTab ? { tab: goBtn.dataset.aboutTab } : {});
    }
  });
  /* Skeleton ao abrir, igual Mensagens/painel, com minimo
     breve para nao piscar: o conteudo e local e sincrono,
     entao sem a espera ele trocaria num piscão. Fechar antes
     do fim cancela a pintura (a pagina ja nao esta no modal). */
  page.innerHTML = `<div class="tv-main"><div class="moov-profile-skel" role="status" aria-label="Carregando">
    <span class="moov-profile-skel-line moov-profile-skel-title" aria-hidden="true"></span>
    <div class="moov-profile-skel-account" aria-hidden="true">
      <span class="moov-profile-skel-line moov-profile-skel-avatar"></span>
      <span class="moov-profile-skel-main">
        <span class="moov-profile-skel-line moov-profile-skel-name"></span>
        <span class="moov-profile-skel-line moov-profile-skel-meta"></span>
      </span>
    </div>
    <span class="moov-profile-skel-line moov-profile-skel-head" aria-hidden="true"></span>
    <div class="moov-profile-skel-cards" aria-hidden="true">${'<span class="moov-profile-skel-line moov-profile-skel-card"></span>'.repeat(2)}</div>
  </div></div>`;
  document.title = "Perfil - Moov";
  setTimeout(() => {
    if (document.getElementById("moov-profile-page") === page && body === page)
      profilePage(false);
  }, 300);
}
window.MoovOpenProfile = openProfile;
/* Tempo real redesenha a pagina aberta sem perder o que a pessoa
   esta fazendo: foco, selecao, buscas, membros marcados e rolagem
   do feed voltam ao lugar (aba/painel/conversa vivem em msgUiState). */
async function refreshMessagesPage() {
  const page = document.getElementById("moov-messages-page");
  if (!page) return;
  /* Pagina ja aberta: so repinta listas e feed no lugar (a
     reconciliacao do feed reaproveita os nos). Reconstruir a
     pagina inteira a cada aviso era parte do piscao. */
  if (messagesRepaint && messagesRepaint()) {
    document.title = "Social - Moov";
    return;
  }
  const active = document.activeElement;
  const focusId = active?.id || "";
  const sel = active && "selectionStart" in active
    ? [active.selectionStart, active.selectionEnd] : null;
  const values = {};
  page.querySelectorAll("input[id],textarea[id],select[id]").forEach(el => { values[el.id] = el.value; });
  const checked = {};
  for (const boxId of ["tv-group-members"])
    checked[boxId] = [...document.querySelectorAll(`#${boxId} .is-selected`)].map(i => i.dataset.memberId);
  const oldFeed = page.querySelector("#tv-msg-feed");
  const feedScroll = oldFeed?.scrollTop || 0;
  const feedAtBottom = !oldFeed
    || oldFeed.scrollHeight - oldFeed.scrollTop - oldFeed.clientHeight < 160;
  await messagesPage(false);
  document.title = "Social - Moov";
  for (const [id, value] of Object.entries(values)) {
    const el = document.getElementById(id);
    if (!el || el.value === value) continue;
    el.value = value;
    if (["tv-conv-search", "tv-friend-search"].includes(id))
      el.dispatchEvent(new Event("input", { bubbles: true }));
  }
  for (const [boxId, ids] of Object.entries(checked))
    document.querySelectorAll(`#${boxId} [data-member-id]`).forEach(i => {
      const on = ids.includes(i.dataset.memberId);
      i.classList.toggle("is-selected", on);
      i.setAttribute("aria-pressed", String(on));
    });
  const feed = document.getElementById("tv-msg-feed");
  if (feed) feed.scrollTop = feedAtBottom ? feed.scrollHeight : feedScroll;
  if (focusId) {
    const el = document.getElementById(focusId);
    if (el) {
      el.focus({ preventScroll: true });
      if (sel && el.setSelectionRange) { try { el.setSelectionRange(sel[0], sel[1]); } catch {} }
    }
  }
}
/* Tempo real: aviso mínimo do servidor (sem conteúdo); busca de
   verdade continua pela função social autenticada. */
let realtimeStarted = false;
let realtimeRefreshTimer = null;
function scheduleMessagesRefresh(work) {
  clearTimeout(realtimeRefreshTimer);
  realtimeRefreshTimer = setTimeout(async () => {
    await work().catch(() => {});
    if (document.getElementById("moov-messages-page")) refreshMessagesPage();
  }, 250);
}
function startRealtime() {
  if (realtimeStarted || !window.MOOV_BACKEND?.realtime || !authSession()) return;
  realtimeStarted = true;
  window.MOOV_BACKEND.realtime.subscribe((event) => {
    const pageOpen = Boolean(document.getElementById("moov-messages-page"));
    if (event.type === "friend_request.new") {
      toast("Novo pedido de amizade");
      if (pageOpen) scheduleMessagesRefresh(() => refreshSocialLists({ requests: true }));
    } else if (event.type === "friend_request.updated") {
      if (pageOpen) scheduleMessagesRefresh(() =>
        refreshSocialLists({ requests: true, friends: true }));
    } else if (event.type === "conversation.updated") {
      /* Imagem do grupo trocada/removida por outro membro: aviso
         mínimo; relê só a lista (metadados) e a pintura busca a
         imagem nova uma vez, pela versão. Sem página aberta,
         aparece na próxima abertura. */
      if (pageOpen) scheduleMessagesRefresh(() =>
        refreshSocialLists({ convs: true }));
    } else if (event.type === "message.new" || event.type === "message.updated") {
      if (!pageOpen) { toast("Nova mensagem"); return; }
      /* Aviso mínimo (só ids): busca a página nova da conversa e a
         lista de conversas — duas chamadas, sem polling. */
      scheduleMessagesRefresh(async () => {
        if (event.conversationId && socialState.messages.has(event.conversationId))
          await loadConversationMessages(event.conversationId, { refresh: true });
        await refreshSocialLists({ convs: true });
        const current = selectedConversation();
        if (current && event.conversationId === current.id)
          markConversationRead(current.id);
      });
    }
  });
  /* Reserva espaçada, só se o tempo real cair: com a página aberta e
     visível, uma conferência a cada 45 s. Com tempo real de pé, zero. */
  setInterval(() => {
    if (document.hidden || !document.getElementById("moov-messages-page")) return;
    if (window.MOOV_BACKEND?.realtime?.isConnected?.()) return;
    scheduleMessagesRefresh(async () => {
      await refreshSocialLists({ convs: true, requests: true });
      const current = selectedConversation();
      if (current) await loadConversationMessages(current.id, { refresh: true });
    });
  }, 45000);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden || !document.getElementById("moov-messages-page")) return;
    if (Date.now() - socialState.loadedAt < 60000) return;
    scheduleMessagesRefresh(() => refreshSocialLists({ convs: true, requests: true }));
  });
}
window.__moovStartRealtime = startRealtime;
window.addEventListener("moov-backend-ready", startRealtime);
startRealtime();
for (const anchorId of ["top-user", "mobile-user"]) {
  const anchor = document.getElementById(anchorId);
  if (!anchor || document.getElementById("moov-msg-" + anchorId)) continue;
  const btn = document.createElement("button");
  btn.type = "button"; btn.id = "moov-msg-" + anchorId; btn.className = "icon-btn moov-msg-btn";
  btn.innerHTML = tvIcon("users-filled", 20); btn.title = "Social";
  btn.setAttribute("aria-label", "Abrir Social com amigos e grupos");
  btn.addEventListener("click", openMessages);
  anchor.parentElement?.insertBefore(btn, anchor);
}
/* Conexão: avisa ao cair/voltar e recarrega sozinho a tela que
   estava em erro, sem mexer em rascunhos nem na navegação. */
let wasOffline = isOffline();
window.addEventListener("offline", () => { wasOffline = true; if (!screen.hidden) toast("Você está sem internet"); });
window.addEventListener("online", () => {
  if (!wasOffline) return;
  wasOffline = false;
  if (screen.hidden) return;
  toast("Internet de volta");
  if (body && body.querySelector(".tv-error [data-retry]")) routeTo(currentRoute, false);
});
new MutationObserver(() => { if (!screen.hidden) boot(); })
  .observe(screen, { attributes: true, attributeFilter: ["hidden"] });
if (!screen.hidden) boot();
})();
