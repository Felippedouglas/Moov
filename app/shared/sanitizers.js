/**
 * Sanitizadores das coleções locais e do backup do Moov TV.
 *
 * Princípios:
 * - entrada externa/local nunca é confiável;
 * - somente campos conhecidos atravessam a fronteira;
 * - IDs/tipos são normalizados antes de qualquer uso em chave, URL ou DOM;
 * - toda coleção tem teto de itens e de tamanho textual;
 * - rejeições, duplicados, cortes e ajustes são contados num relatório,
 *   sem copiar o conteúdo rejeitado para o relatório.
 *
 * Este módulo é puro: não lê nem grava localStorage e não altera a entrada.
 */

export const BACKUP_APP = "Moov TV";
export const BACKUP_VERSION = 1;

export const LIMITS = Object.freeze({
  backupBytes: 5 * 1024 * 1024,
  mediaCollection: 2000,
  viewed: 20,
  favPeople: 500,
  reminders: 1000,
  customLists: 30,
  customItemsPerList: 500,
  customItemsTotal: 5000,
  mapEntries: 2000,
  titleChars: 200,
  noteChars: 600,
  tagsPerTitle: 20,
  tagChars: 40,
  customListNameChars: 48,
  filterPresetsPerType: 8,
  filterPresetNameChars: 40,
  filterValueChars: 80,
  favGenres: 100,
  homeRows: 64,
  recentSearches: 8,
  recentSearchChars: 120,
  likedChannels: 300,
  likedChannelIdChars: 80,
  episodeSeries: 1000,
  episodesPerSeries: 5000,
  episodesTotal: 20000,
  reportIssues: 100,
});

const MEDIA_TYPES = new Set(["movie", "tv"]);
const PRIORITIES = new Set(["alta", "media", "baixa"]);
const SEARCH_SORTS = new Set(["relevance", "rating", "newest", "az"]);
const GENRE_SORTS = new Set(["fav", "az", "count"]);
const CUSTOM_SORTS = new Set(["created", "name", "size", "progress", "remaining"]);
const DIARY_TYPES = new Set(["all", "movie", "tv"]);
const AGENDA_PERIODS = new Set(["all", "today", "week", "month"]);
const TOP10_PERIODS = new Set(["day", "week"]);
const FILTER_FIELDS = Object.freeze([
  "genre", "year", "sort", "minRate", "provider", "providerName",
  "lang", "decade", "runtime", "country", "cert", "hideWatched", "hideListed",
]);

const BACKUP_FIELDS = new Set([
  "app", "version", "exportedAt", "list", "watched", "ratings",
  "episodeProgress", "reminders", "favPeople", "viewed", "notes", "tags",
  "priorities", "spoilerFree", "hidden", "searchSort",
  "top10Period", "customLists", "customUnwatched", "customSort",
  "favGenres", "genreSort", "genreFavOnly", "homeHidden", "homeOrder",
  "filmoPrefs", "filterPresets",
  "diaryYear", "diaryType", "epUnwatched", "agendaPeriod", "searchPrefs",
  // Extensões locais já existentes, mas ainda fora do backup atual.
  "recentSearches", "likedChannels",
]);

const COLLECTION_FIELDS = Object.freeze([
  "list", "watched", "reminders", "hidden", "viewed",
]);
const MAP_FIELDS = Object.freeze(["ratings", "notes", "tags", "priorities"]);
const PREFERENCE_FIELDS = Object.freeze([
  "spoilerFree", "searchSort", "top10Period",
  "customSort", "genreSort", "genreFavOnly", "homeHidden", "homeOrder",
  "filmoPrefs", "diaryYear",
  "diaryType", "epUnwatched", "agendaPeriod", "searchPrefs",
]);

function isPlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function limitsWith(options = {}) {
  const out = { ...LIMITS };
  if (!isPlainObject(options.limits)) return out;
  for (const [key, value] of Object.entries(options.limits)) {
    if (!(key in LIMITS)) continue;
    const n = Number(value);
    // Opções podem reduzir tetos para testes/contextos menores, nunca ampliá-los.
    if (Number.isSafeInteger(n) && n >= 0) out[key] = Math.min(LIMITS[key], n);
  }
  return out;
}

function makeReport(limits) {
  return {
    ok: true,
    recognizedFields: [],
    unknownFields: [],
    sections: {},
    totals: {
      received: 0,
      accepted: 0,
      rejected: 0,
      duplicates: 0,
      truncated: 0,
      adjusted: 0,
      added: 0,
      conflicts: 0,
      skipped: 0,
    },
    issues: [],
    issuesTruncated: 0,
    _limits: limits,
  };
}

function section(report, name) {
  if (!report.sections[name]) {
    report.sections[name] = {
      received: 0,
      accepted: 0,
      rejected: 0,
      duplicates: 0,
      truncated: 0,
      adjusted: 0,
      added: 0,
      conflicts: 0,
      skipped: 0,
    };
  }
  return report.sections[name];
}

function count(report, sectionName, field, amount = 1) {
  if (!amount) return;
  section(report, sectionName)[field] += amount;
  report.totals[field] += amount;
}

function issue(report, path, reason) {
  if (report.issues.length < report._limits.reportIssues) {
    report.issues.push({ path: String(path).slice(0, 160), reason });
  } else {
    report.issuesTruncated += 1;
  }
}

function reject(report, sectionName, path, reason) {
  count(report, sectionName, "rejected");
  issue(report, path, reason);
}

function adjusted(report, sectionName, path, reason) {
  count(report, sectionName, "adjusted");
  issue(report, path, reason);
}

function finishReport(report) {
  const { _limits, ...publicReport } = report;
  return publicReport;
}

function cleanText(value, maxChars) {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, maxChars);
}

function cleanInlineText(value, maxChars) {
  return cleanText(value, maxChars).replace(/\s+/g, " ");
}

export function validTmdbId(value) {
  if (typeof value === "string" && !/^\d+$/.test(value.trim())) return 0;
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

export function validMediaType(value) {
  return MEDIA_TYPES.has(value) ? value : "";
}

export function mediaKey(type, id) {
  const cleanType = validMediaType(type);
  const cleanId = validTmdbId(id);
  return cleanType && cleanId ? `${cleanType}:${cleanId}` : "";
}

export function parseMediaKey(value) {
  if (typeof value !== "string") return null;
  const match = /^(movie|tv):(\d+)$/.exec(value);
  if (!match) return null;
  const id = validTmdbId(match[2]);
  return id ? { type: match[1], id, key: `${match[1]}:${id}` } : null;
}

function validPosterPath(value) {
  return typeof value === "string"
    && value.length <= 300
    && /^\/[A-Za-z0-9._/-]+$/.test(value)
    && !value.includes("..")
    && !value.includes("//")
    ? value
    : null;
}

function validYear(value) {
  const text = typeof value === "number" ? String(value) : cleanText(value, 4);
  if (!/^\d{4}$/.test(text)) return "";
  const year = Number(text);
  return year >= 1870 && year <= 2200 ? text : "";
}

function validCatalogRate(value) {
  if (value === "" || value == null) return "";
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 10) return "";
  return Math.round(n * 10) / 10;
}

export function validDateKey(value) {
  if (typeof value !== "string") return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return "";
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1870 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return "";
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day
    ? value
    : "";
}

function sanitizeMediaItemInternal(raw, report, sectionName, path, options = {}) {
  if (!isPlainObject(raw)) {
    reject(report, sectionName, path, "item não é um objeto simples");
    return null;
  }

  const type = validMediaType(raw.type ?? raw.media_type);
  const id = validTmdbId(raw.id);
  if (!type || !id) {
    reject(report, sectionName, path, "tipo ou id inválido");
    return null;
  }

  const rawTitle = raw.title ?? raw.name;
  const title = cleanInlineText(rawTitle, report._limits.titleChars);
  if (!title) {
    reject(report, sectionName, path, "título ausente ou inválido");
    return null;
  }
  if (typeof rawTitle === "string" && rawTitle.trim() !== title) {
    adjusted(report, sectionName, `${path}.title`, "título normalizado ou cortado");
  }

  const item = { id, type, title };

  const rawPoster = raw.poster ?? raw.poster_path;
  const poster = validPosterPath(rawPoster);
  item.poster = poster;
  if (rawPoster != null && rawPoster !== "" && !poster) {
    adjusted(report, sectionName, `${path}.poster`, "caminho de imagem inválido removido");
  }

  const rawYear = raw.year ?? String(raw.release_date ?? raw.first_air_date ?? "").slice(0, 4);
  const year = validYear(rawYear);
  item.year = year;
  if (rawYear != null && rawYear !== "" && !year) {
    adjusted(report, sectionName, `${path}.year`, "ano inválido removido");
  }

  const rawRate = raw.rate ?? raw.vote_average;
  const rate = validCatalogRate(rawRate);
  item.rate = rate;
  if (rawRate != null && rawRate !== "" && rate === "") {
    adjusted(report, sectionName, `${path}.rate`, "nota do catálogo inválida removida");
  }

  if (options.watched) {
    const watchedAt = validDateKey(raw.watchedAt);
    if (watchedAt) item.watchedAt = watchedAt;
    else if (raw.watchedAt != null && raw.watchedAt !== "") {
      adjusted(report, sectionName, `${path}.watchedAt`, "data de visto inválida removida");
    }
  }

  if (options.reminder) {
    if (typeof raw.notify === "boolean") item.notify = raw.notify;
    const date = validDateKey(raw.date);
    if (date) item.date = date;
    else if (raw.date != null && raw.date !== "") {
      adjusted(report, sectionName, `${path}.date`, "data do lembrete inválida removida");
    }
  }

  const allowed = new Set([
    "id", "type", "media_type", "title", "name", "poster", "poster_path",
    "year", "release_date", "first_air_date", "rate", "vote_average",
    ...(options.watched ? ["watchedAt"] : []),
    ...(options.reminder ? ["date", "notify"] : []),
  ]);
  const extra = Object.keys(raw).filter(key => !allowed.has(key));
  if (extra.length) {
    adjusted(report, sectionName, path, `${extra.length} campo(s) desconhecido(s) removido(s)`);
  }

  return item;
}

function sanitizeMediaCollectionInternal(raw, report, sectionName, path, options = {}) {
  const cap = options.cap ?? report._limits.mediaCollection;
  if (!Array.isArray(raw)) {
    if (raw !== undefined) reject(report, sectionName, path, "coleção não é uma lista");
    return [];
  }

  count(report, sectionName, "received", raw.length);
  if (raw.length > cap) {
    count(report, sectionName, "truncated", raw.length - cap);
    issue(report, path, `coleção cortada no teto de ${cap} itens`);
  }

  const seen = new Set();
  const out = [];
  for (const [index, entry] of raw.slice(0, cap).entries()) {
    const item = sanitizeMediaItemInternal(entry, report, sectionName, `${path}[${index}]`, options);
    if (!item) continue;
    const key = mediaKey(item.type, item.id);
    if (seen.has(key)) {
      count(report, sectionName, "duplicates");
      issue(report, `${path}[${index}]`, "título duplicado removido");
      continue;
    }
    seen.add(key);
    out.push(item);
    count(report, sectionName, "accepted");
  }
  return out;
}

function sanitizePersonCollectionInternal(raw, report, sectionName, path) {
  const cap = report._limits.favPeople;
  if (!Array.isArray(raw)) {
    if (raw !== undefined) reject(report, sectionName, path, "coleção não é uma lista");
    return [];
  }
  count(report, sectionName, "received", raw.length);
  if (raw.length > cap) {
    count(report, sectionName, "truncated", raw.length - cap);
    issue(report, path, `coleção cortada no teto de ${cap} itens`);
  }

  const seen = new Set();
  const out = [];
  for (const [index, entry] of raw.slice(0, cap).entries()) {
    const itemPath = `${path}[${index}]`;
    if (!isPlainObject(entry)) {
      reject(report, sectionName, itemPath, "pessoa não é um objeto simples");
      continue;
    }
    const id = validTmdbId(entry.id);
    const title = cleanInlineText(entry.title ?? entry.name, report._limits.titleChars);
    if (!id || !title) {
      reject(report, sectionName, itemPath, "id ou nome de pessoa inválido");
      continue;
    }
    if (seen.has(id)) {
      count(report, sectionName, "duplicates");
      issue(report, itemPath, "pessoa duplicada removida");
      continue;
    }
    seen.add(id);
    const rawPoster = entry.poster ?? entry.profile_path;
    const poster = validPosterPath(rawPoster);
    if (rawPoster != null && rawPoster !== "" && !poster) {
      adjusted(report, sectionName, `${itemPath}.poster`, "caminho de imagem inválido removido");
    }
    out.push({ id, title, poster });
    count(report, sectionName, "accepted");
  }
  return out;
}

function sanitizeCustomListsInternal(raw, report, sectionName, path) {
  if (!Array.isArray(raw)) {
    if (raw !== undefined) reject(report, sectionName, path, "coleções pessoais não são uma lista");
    return [];
  }

  const listCap = report._limits.customLists;
  count(report, sectionName, "received", raw.length);
  if (raw.length > listCap) {
    count(report, sectionName, "truncated", raw.length - listCap);
    issue(report, path, `coleções pessoais cortadas no teto de ${listCap}`);
  }

  const seenNames = new Set();
  const seenIds = new Set();
  const out = [];
  let totalItems = 0;

  for (const [index, entry] of raw.slice(0, listCap).entries()) {
    const listPath = `${path}[${index}]`;
    if (!isPlainObject(entry)) {
      reject(report, sectionName, listPath, "coleção pessoal não é um objeto simples");
      continue;
    }
    const name = cleanInlineText(entry.name, report._limits.customListNameChars);
    if (!name || !Array.isArray(entry.items)) {
      reject(report, sectionName, listPath, "nome ou itens da coleção inválidos");
      continue;
    }
    const nameKey = name.toLocaleLowerCase("pt-BR");
    if (seenNames.has(nameKey)) {
      count(report, sectionName, "duplicates");
      issue(report, listPath, "coleção pessoal com nome duplicado removida");
      continue;
    }

    let id = typeof entry.id === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(entry.id)
      ? entry.id
      : "";
    if (!id || seenIds.has(id)) {
      id = `imported-${index + 1}`;
      let suffix = 2;
      while (seenIds.has(id)) id = `imported-${index + 1}-${suffix++}`;
      adjusted(report, sectionName, `${listPath}.id`, "id da coleção normalizado");
    }

    const remainingTotal = Math.max(0, report._limits.customItemsTotal - totalItems);
    const itemCap = Math.min(report._limits.customItemsPerList, remainingTotal);
    const items = sanitizeMediaCollectionInternal(
      entry.items,
      report,
      sectionName,
      `${listPath}.items`,
      { cap: itemCap },
    );
    totalItems += items.length;

    seenNames.add(nameKey);
    seenIds.add(id);
    out.push({ id, name, items });
    count(report, sectionName, "accepted");
  }
  return out;
}

function mapEntries(raw, report, sectionName, path) {
  if (!isPlainObject(raw)) {
    if (raw !== undefined) reject(report, sectionName, path, "mapa não é um objeto simples");
    return [];
  }
  const entries = Object.entries(raw);
  count(report, sectionName, "received", entries.length);
  if (entries.length > report._limits.mapEntries) {
    count(report, sectionName, "truncated", entries.length - report._limits.mapEntries);
    issue(report, path, `mapa cortado no teto de ${report._limits.mapEntries} entradas`);
  }
  return entries.slice(0, report._limits.mapEntries);
}

function sanitizeRatingsInternal(raw, report, sectionName, path) {
  const out = {};
  for (const [key, value] of mapEntries(raw, report, sectionName, path)) {
    const parsed = parseMediaKey(key);
    const rating = Number(value);
    if (!parsed || !Number.isInteger(rating) || rating < 1 || rating > 5) {
      reject(report, sectionName, `${path}.${key}`, "avaliação ou chave inválida");
      continue;
    }
    if (parsed.key in out) {
      count(report, sectionName, "duplicates");
      continue;
    }
    out[parsed.key] = rating;
    count(report, sectionName, "accepted");
  }
  return out;
}

function sanitizeNotesInternal(raw, report, sectionName, path) {
  const out = {};
  for (const [key, value] of mapEntries(raw, report, sectionName, path)) {
    const parsed = parseMediaKey(key);
    const note = cleanText(value, report._limits.noteChars);
    if (!parsed || !note) {
      reject(report, sectionName, `${path}.${key}`, "anotação ou chave inválida");
      continue;
    }
    if (typeof value === "string" && value.trim() !== note) {
      adjusted(report, sectionName, `${path}.${key}`, "anotação normalizada ou cortada");
    }
    out[parsed.key] = note;
    count(report, sectionName, "accepted");
  }
  return out;
}

function sanitizeTagsInternal(raw, report, sectionName, path) {
  const out = {};
  for (const [key, value] of mapEntries(raw, report, sectionName, path)) {
    const parsed = parseMediaKey(key);
    if (!parsed || !Array.isArray(value)) {
      reject(report, sectionName, `${path}.${key}`, "etiquetas ou chave inválidas");
      continue;
    }
    if (value.length > report._limits.tagsPerTitle) {
      count(report, sectionName, "truncated", value.length - report._limits.tagsPerTitle);
      issue(report, `${path}.${key}`, "etiquetas cortadas no teto por título");
    }
    const seen = new Set();
    const tags = [];
    for (const rawTag of value.slice(0, report._limits.tagsPerTitle)) {
      const tag = cleanInlineText(rawTag, report._limits.tagChars);
      const tagKey = tag.toLocaleLowerCase("pt-BR");
      if (!tag) {
        reject(report, sectionName, `${path}.${key}`, "etiqueta inválida removida");
      } else if (seen.has(tagKey)) {
        count(report, sectionName, "duplicates");
      } else {
        seen.add(tagKey);
        tags.push(tag);
      }
    }
    if (!tags.length) continue;
    out[parsed.key] = tags;
    count(report, sectionName, "accepted");
  }
  return out;
}

function sanitizePrioritiesInternal(raw, report, sectionName, path) {
  const out = {};
  for (const [key, value] of mapEntries(raw, report, sectionName, path)) {
    const parsed = parseMediaKey(key);
    if (!parsed || !PRIORITIES.has(value)) {
      reject(report, sectionName, `${path}.${key}`, "prioridade ou chave inválida");
      continue;
    }
    out[parsed.key] = value;
    count(report, sectionName, "accepted");
  }
  return out;
}

function sanitizeEpisodeProgressInternal(raw, report, sectionName, path) {
  if (!isPlainObject(raw)) {
    if (raw !== undefined) reject(report, sectionName, path, "progresso não é um objeto simples");
    return {};
  }
  const entries = Object.entries(raw);
  count(report, sectionName, "received", entries.length);
  if (entries.length > report._limits.episodeSeries) {
    count(report, sectionName, "truncated", entries.length - report._limits.episodeSeries);
    issue(report, path, "séries do progresso cortadas no teto");
  }

  const out = {};
  let total = 0;
  for (const [rawId, rawEpisodes] of entries.slice(0, report._limits.episodeSeries)) {
    const id = validTmdbId(rawId);
    if (!id || !Array.isArray(rawEpisodes)) {
      reject(report, sectionName, `${path}.${rawId}`, "série ou episódios inválidos");
      continue;
    }
    const cap = Math.min(
      report._limits.episodesPerSeries,
      Math.max(0, report._limits.episodesTotal - total),
    );
    if (rawEpisodes.length > cap) {
      count(report, sectionName, "truncated", rawEpisodes.length - cap);
      issue(report, `${path}.${id}`, "episódios cortados no teto");
    }
    const seen = new Set();
    const episodes = [];
    for (const rawEpisode of rawEpisodes.slice(0, cap)) {
      const match = typeof rawEpisode === "string"
        ? /^(\d{1,3}):(\d{1,4})$/.exec(rawEpisode)
        : null;
      const season = match ? Number(match[1]) : -1;
      const episode = match ? Number(match[2]) : 0;
      if (!match || season > 100 || episode < 1 || episode > 1000) {
        reject(report, sectionName, `${path}.${id}`, "episódio inválido removido");
        continue;
      }
      const key = `${season}:${episode}`;
      if (seen.has(key)) {
        count(report, sectionName, "duplicates");
        continue;
      }
      seen.add(key);
      episodes.push(key);
    }
    episodes.sort((a, b) => {
      const [as, ae] = a.split(":").map(Number);
      const [bs, be] = b.split(":").map(Number);
      return as - bs || ae - be;
    });
    if (!episodes.length) continue;
    out[String(id)] = episodes;
    total += episodes.length;
    count(report, sectionName, "accepted");
  }
  return out;
}

function sanitizeStringSetInternal(raw, report, sectionName, path, options) {
  if (!Array.isArray(raw)) {
    if (raw !== undefined) reject(report, sectionName, path, "coleção não é uma lista");
    return [];
  }
  count(report, sectionName, "received", raw.length);
  if (raw.length > options.cap) {
    count(report, sectionName, "truncated", raw.length - options.cap);
    issue(report, path, `coleção cortada no teto de ${options.cap} itens`);
  }
  const seen = new Set();
  const out = [];
  for (const [index, entry] of raw.slice(0, options.cap).entries()) {
    const value = options.clean(entry);
    if (!value) {
      reject(report, sectionName, `${path}[${index}]`, options.reason);
      continue;
    }
    const key = options.key ? options.key(value) : value;
    if (seen.has(key)) {
      count(report, sectionName, "duplicates");
      continue;
    }
    seen.add(key);
    out.push(value);
    count(report, sectionName, "accepted");
  }
  return out;
}

function sanitizeFilterPreset(raw, report, sectionName, path) {
  if (!isPlainObject(raw) || !isPlainObject(raw.filters)) {
    reject(report, sectionName, path, "combinação de filtros inválida");
    return null;
  }
  const name = cleanInlineText(raw.name, report._limits.filterPresetNameChars);
  if (!name) {
    reject(report, sectionName, path, "nome da combinação inválido");
    return null;
  }
  const filters = {};
  for (const field of FILTER_FIELDS) {
    filters[field] = field === "hideWatched" || field === "hideListed"
      ? raw.filters[field] === true
      : cleanInlineText(
          typeof raw.filters[field] === "number"
            ? String(raw.filters[field])
            : raw.filters[field],
          report._limits.filterValueChars,
        );
  }
  return { name, filters };
}

function sanitizeFilterPresetsInternal(raw, report, sectionName, path) {
  const out = { movie: [], tv: [] };
  if (!isPlainObject(raw)) {
    if (raw !== undefined) reject(report, sectionName, path, "combinações não são um objeto simples");
    return out;
  }
  for (const type of ["movie", "tv"]) {
    const list = raw[type];
    if (!Array.isArray(list)) {
      if (list !== undefined) reject(report, sectionName, `${path}.${type}`, "combinações não são uma lista");
      continue;
    }
    count(report, sectionName, "received", list.length);
    if (list.length > report._limits.filterPresetsPerType) {
      count(report, sectionName, "truncated", list.length - report._limits.filterPresetsPerType);
      issue(report, `${path}.${type}`, "combinações cortadas no teto");
    }
    const seen = new Set();
    for (const [index, entry] of list.slice(0, report._limits.filterPresetsPerType).entries()) {
      const preset = sanitizeFilterPreset(entry, report, sectionName, `${path}.${type}[${index}]`);
      if (!preset) continue;
      const key = preset.name.toLocaleLowerCase("pt-BR");
      if (seen.has(key)) {
        count(report, sectionName, "duplicates");
        continue;
      }
      seen.add(key);
      out[type].push(preset);
      count(report, sectionName, "accepted");
    }
  }
  return out;
}

function enumPreference(raw, allowed, report, sectionName, path) {
  if (raw === undefined) return undefined;
  count(report, sectionName, "received");
  if (!allowed.has(raw)) {
    reject(report, sectionName, path, "preferência fora dos valores permitidos");
    return undefined;
  }
  count(report, sectionName, "accepted");
  return raw;
}

function booleanPreference(raw, report, sectionName, path) {
  if (raw === undefined) return undefined;
  count(report, sectionName, "received");
  if (typeof raw !== "boolean") {
    reject(report, sectionName, path, "preferência não é booleana");
    return undefined;
  }
  count(report, sectionName, "accepted");
  return raw;
}

function sanitizePreferencesInternal(raw, report) {
  const out = {};
  const sectionName = "preferences";

  const enums = [
    ["searchSort", SEARCH_SORTS],
    ["top10Period", TOP10_PERIODS],
    ["customSort", CUSTOM_SORTS],
    ["genreSort", GENRE_SORTS],
    ["diaryType", DIARY_TYPES],
    ["agendaPeriod", AGENDA_PERIODS],
  ];
  for (const [field, allowed] of enums) {
    const value = enumPreference(raw[field], allowed, report, sectionName, field);
    if (value !== undefined) out[field] = value;
  }

  const booleans = [
    "spoilerFree", "genreFavOnly", "epUnwatched",
  ];
  for (const field of booleans) {
    const value = booleanPreference(raw[field], report, sectionName, field);
    if (value !== undefined) out[field] = value;
  }

  if (raw.diaryYear !== undefined) {
    count(report, sectionName, "received");
    if (raw.diaryYear === "all" || /^\d{4}$/.test(String(raw.diaryYear))) {
      out.diaryYear = String(raw.diaryYear);
      count(report, sectionName, "accepted");
    } else {
      reject(report, sectionName, "diaryYear", "ano do diário inválido");
    }
  }

  for (const field of ["homeHidden", "homeOrder"]) {
    if (raw[field] === undefined) continue;
    out[field] = sanitizeStringSetInternal(raw[field], report, sectionName, field, {
      cap: report._limits.homeRows,
      clean: value => (
        typeof value === "string" && /^[a-z0-9-]{1,40}$/.test(value) ? value : ""
      ),
      reason: "linha da página inicial inválida",
    });
  }

  for (const field of ["filmoPrefs", "searchPrefs"]) {
    if (raw[field] === undefined) continue;
    count(report, sectionName, "received");
    if (!isPlainObject(raw[field])) {
      reject(report, sectionName, field, "preferências inválidas");
      continue;
    }
    out[field] = field === "filmoPrefs"
      ? { unwatched: raw[field].unwatched === true, listed: raw[field].listed === true }
      : { hideWatched: raw[field].hideWatched === true, onlyListed: raw[field].onlyListed === true };
    count(report, sectionName, "accepted");
  }

  return out;
}

function withReport(options, fn) {
  const limits = limitsWith(options);
  const report = makeReport(limits);
  const value = fn(report);
  return { value, report: finishReport(report) };
}

export function sanitizeMediaItem(raw, options = {}) {
  return withReport(options, report => {
    count(report, "item", "received");
    const item = sanitizeMediaItemInternal(raw, report, "item", "item", options);
    if (item) count(report, "item", "accepted");
    return item;
  });
}

export function sanitizeMediaCollection(raw, options = {}) {
  return withReport(options, report => sanitizeMediaCollectionInternal(
    raw,
    report,
    options.section || "collection",
    options.path || "collection",
    options,
  ));
}

export function sanitizeCustomLists(raw, options = {}) {
  return withReport(options, report => sanitizeCustomListsInternal(
    raw,
    report,
    "customLists",
    "customLists",
  ));
}

export function sanitizeRatings(raw, options = {}) {
  return withReport(options, report => sanitizeRatingsInternal(raw, report, "ratings", "ratings"));
}

export function sanitizeNotes(raw, options = {}) {
  return withReport(options, report => sanitizeNotesInternal(raw, report, "notes", "notes"));
}

export function sanitizeTags(raw, options = {}) {
  return withReport(options, report => sanitizeTagsInternal(raw, report, "tags", "tags"));
}

export function sanitizePriorities(raw, options = {}) {
  return withReport(options, report => sanitizePrioritiesInternal(
    raw,
    report,
    "priorities",
    "priorities",
  ));
}

export function sanitizeEpisodeProgress(raw, options = {}) {
  return withReport(options, report => sanitizeEpisodeProgressInternal(
    raw,
    report,
    "episodeProgress",
    "episodeProgress",
  ));
}

export function sanitizeRecentSearches(raw, options = {}) {
  return withReport(options, report => sanitizeStringSetInternal(
    raw,
    report,
    "recentSearches",
    "recentSearches",
    {
      cap: report._limits.recentSearches,
      clean: value => cleanInlineText(value, report._limits.recentSearchChars),
      key: value => value.toLocaleLowerCase("pt-BR"),
      reason: "pesquisa recente inválida",
    },
  ));
}

export function sanitizeLikedChannels(raw, options = {}) {
  return withReport(options, report => sanitizeStringSetInternal(
    raw,
    report,
    "likedChannels",
    "likedChannels",
    {
      cap: report._limits.likedChannels,
      clean: value => (
        typeof value === "string" || typeof value === "number"
          ? cleanInlineText(String(value), report._limits.likedChannelIdChars)
          : ""
      ),
      reason: "canal curtido inválido",
    },
  ));
}

/**
 * Sanitiza um backup completo ou os formatos legados:
 * - lista pura de títulos;
 * - { moovTvList: [...] }.
 */
export function sanitizeBackup(raw, options = {}) {
  const limits = limitsWith(options);
  const report = makeReport(limits);

  let source = raw;
  if (Array.isArray(raw)) source = { list: raw };
  else if (isPlainObject(raw) && Array.isArray(raw.moovTvList) && raw.list === undefined) {
    source = { ...raw, list: raw.moovTvList };
    delete source.moovTvList;
  }

  if (!isPlainObject(source)) {
    report.ok = false;
    reject(report, "backup", "backup", "backup não é um objeto simples nem uma lista legada");
    return { ok: false, value: null, report: finishReport(report) };
  }

  report.recognizedFields = Object.keys(source).filter(key => BACKUP_FIELDS.has(key));
  report.unknownFields = Object.keys(source)
    .filter(key => !BACKUP_FIELDS.has(key))
    .slice(0, 50)
    .map(key => cleanInlineText(key, 80));
  if (report.unknownFields.length) {
    adjusted(
      report,
      "backup",
      "backup",
      `${report.unknownFields.length} campo(s) desconhecido(s) ignorado(s)`,
    );
  }

  const dataFields = report.recognizedFields.filter(
    field => !["app", "version", "exportedAt"].includes(field),
  );
  if (!dataFields.length) {
    report.ok = false;
    reject(report, "backup", "backup", "nenhum campo reconhecido de dados");
    return { ok: false, value: null, report: finishReport(report) };
  }

  if (source.app !== undefined && source.app !== BACKUP_APP) {
    adjusted(report, "backup", "app", "identificação do aplicativo divergente");
  }
  if (source.version !== undefined && source.version !== BACKUP_VERSION) {
    // Versões futuras não são aceitas silenciosamente: os campos conhecidos
    // ainda são validados um a um, mas o chamador recebe o aviso no relatório.
    adjusted(report, "backup", "version", "versão de backup diferente da suportada");
  }

  const value = {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: typeof source.exportedAt === "string"
      && !Number.isNaN(Date.parse(source.exportedAt))
      ? new Date(source.exportedAt).toISOString()
      : null,
  };

  const collectionOptions = {
    list: {},
    watched: { watched: true },
    reminders: { reminder: true },
    hidden: {},
    viewed: { cap: limits.viewed },
  };
  for (const field of COLLECTION_FIELDS) {
    if (source[field] === undefined) continue;
    value[field] = sanitizeMediaCollectionInternal(
      source[field],
      report,
      field,
      field,
      collectionOptions[field],
    );
  }

  if (source.favPeople !== undefined) {
    value.favPeople = sanitizePersonCollectionInternal(
      source.favPeople,
      report,
      "favPeople",
      "favPeople",
    );
  }
  if (source.customLists !== undefined) {
    value.customLists = sanitizeCustomListsInternal(
      source.customLists,
      report,
      "customLists",
      "customLists",
    );
  }
  if (source.customUnwatched !== undefined) {
    value.customUnwatched = sanitizeStringSetInternal(
      source.customUnwatched,
      report,
      "customUnwatched",
      "customUnwatched",
      {
        cap: limits.customLists,
        clean: entry => (
          typeof entry === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(entry) ? entry : ""
        ),
        reason: "referência de coleção inválida",
      },
    );
  }
  if (source.ratings !== undefined) {
    value.ratings = sanitizeRatingsInternal(source.ratings, report, "ratings", "ratings");
  }
  if (source.notes !== undefined) {
    value.notes = sanitizeNotesInternal(source.notes, report, "notes", "notes");
  }
  if (source.tags !== undefined) {
    value.tags = sanitizeTagsInternal(source.tags, report, "tags", "tags");
  }
  if (source.priorities !== undefined) {
    value.priorities = sanitizePrioritiesInternal(
      source.priorities,
      report,
      "priorities",
      "priorities",
    );
  }
  if (source.episodeProgress !== undefined) {
    value.episodeProgress = sanitizeEpisodeProgressInternal(
      source.episodeProgress,
      report,
      "episodeProgress",
      "episodeProgress",
    );
  }
  if (source.favGenres !== undefined) {
    value.favGenres = sanitizeStringSetInternal(
      source.favGenres,
      report,
      "favGenres",
      "favGenres",
      {
        cap: limits.favGenres,
        clean: entry => {
          const parsed = parseMediaKey(entry);
          return parsed ? parsed.key : "";
        },
        reason: "gênero favorito inválido",
      },
    );
  }
  if (source.filterPresets !== undefined) {
    value.filterPresets = sanitizeFilterPresetsInternal(
      source.filterPresets,
      report,
      "filterPresets",
      "filterPresets",
    );
  }
  if (source.recentSearches !== undefined) {
    value.recentSearches = sanitizeStringSetInternal(
      source.recentSearches,
      report,
      "recentSearches",
      "recentSearches",
      {
        cap: limits.recentSearches,
        clean: entry => cleanInlineText(entry, limits.recentSearchChars),
        key: entry => entry.toLocaleLowerCase("pt-BR"),
        reason: "pesquisa recente inválida",
      },
    );
  }
  if (source.likedChannels !== undefined) {
    value.likedChannels = sanitizeStringSetInternal(
      source.likedChannels,
      report,
      "likedChannels",
      "likedChannels",
      {
        cap: limits.likedChannels,
        clean: entry => (
          typeof entry === "string" || typeof entry === "number"
            ? cleanInlineText(String(entry), limits.likedChannelIdChars)
            : ""
        ),
        reason: "canal curtido inválido",
      },
    );
  }

  Object.assign(value, sanitizePreferencesInternal(source, report));

  return { ok: true, value, report: finishReport(report) };
}

/**
 * Analisa o texto de um arquivo de backup já com teto de bytes.
 * Não aceita comentários, funções nem qualquer sintaxe além de JSON.
 */
export function parseBackupText(text, options = {}) {
  const limits = limitsWith(options);
  if (typeof text !== "string") {
    const report = makeReport(limits);
    report.ok = false;
    reject(report, "backup", "backup", "conteúdo do backup não é texto");
    return { ok: false, value: null, report: finishReport(report) };
  }

  const bytes = new TextEncoder().encode(text).byteLength;
  if (bytes > limits.backupBytes) {
    const report = makeReport(limits);
    report.ok = false;
    count(report, "backup", "received");
    reject(report, "backup", "backup", `arquivo acima do teto de ${limits.backupBytes} bytes`);
    return { ok: false, value: null, report: finishReport(report) };
  }

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    const report = makeReport(limits);
    report.ok = false;
    count(report, "backup", "received");
    reject(report, "backup", "backup", "JSON inválido");
    return { ok: false, value: null, report: finishReport(report) };
  }
  return sanitizeBackup(parsed, options);
}

function mergeMediaCollection(current, incoming, report, sectionName, cap) {
  const out = [...current];
  const seen = new Set(out.map(item => mediaKey(item.type, item.id)));
  for (const item of incoming) {
    const key = mediaKey(item.type, item.id);
    if (seen.has(key)) {
      count(report, sectionName, "duplicates");
      count(report, sectionName, "skipped");
      continue;
    }
    if (out.length >= cap) {
      count(report, sectionName, "truncated");
      count(report, sectionName, "skipped");
      continue;
    }
    seen.add(key);
    out.push(item);
    count(report, sectionName, "added");
  }
  return out;
}

function mergePersonCollection(current, incoming, report, cap) {
  const out = [...current];
  const seen = new Set(out.map(item => item.id));
  for (const item of incoming) {
    if (seen.has(item.id)) {
      count(report, "favPeople", "duplicates");
      count(report, "favPeople", "skipped");
      continue;
    }
    if (out.length >= cap) {
      count(report, "favPeople", "truncated");
      count(report, "favPeople", "skipped");
      continue;
    }
    seen.add(item.id);
    out.push(item);
    count(report, "favPeople", "added");
  }
  return out;
}

function mergeMap(current, incoming, report, sectionName, combine) {
  const out = { ...current };
  for (const [key, value] of Object.entries(incoming)) {
    if (!(key in out)) {
      if (Object.keys(out).length >= report._limits.mapEntries) {
        count(report, sectionName, "truncated");
        count(report, sectionName, "skipped");
        continue;
      }
      out[key] = Array.isArray(value) ? [...value] : value;
      count(report, sectionName, "added");
    } else if (combine) {
      const before = JSON.stringify(out[key]);
      out[key] = combine(out[key], value);
      if (JSON.stringify(out[key]) !== before) count(report, sectionName, "added");
      else {
        count(report, sectionName, "duplicates");
        count(report, sectionName, "skipped");
      }
    } else if (JSON.stringify(out[key]) === JSON.stringify(value)) {
      count(report, sectionName, "duplicates");
      count(report, sectionName, "skipped");
    } else {
      // Dado já existente neste aparelho vence; importação não sobrescreve.
      count(report, sectionName, "conflicts");
      count(report, sectionName, "skipped");
    }
  }
  return out;
}

function mergeCustomLists(current, incoming, report) {
  const out = current.map(list => ({ ...list, items: [...list.items] }));
  const byName = new Map(out.map(list => [list.name.toLocaleLowerCase("pt-BR"), list]));
  const idMap = new Map();
  let totalItems = out.reduce((sum, list) => sum + list.items.length, 0);

  for (const incomingList of incoming) {
    const nameKey = incomingList.name.toLocaleLowerCase("pt-BR");
    let target = byName.get(nameKey);
    if (!target) {
      if (out.length >= report._limits.customLists) {
        count(report, "customLists", "truncated");
        count(report, "customLists", "skipped");
        continue;
      }
      target = { id: incomingList.id, name: incomingList.name, items: [] };
      if (out.some(list => list.id === target.id)) {
        target.id = `imported-${out.length + 1}`;
        let suffix = 2;
        while (out.some(list => list.id === target.id)) {
          target.id = `imported-${out.length + 1}-${suffix++}`;
        }
      }
      out.push(target);
      byName.set(nameKey, target);
      count(report, "customLists", "added");
    }
    idMap.set(incomingList.id, target.id);

    const seen = new Set(target.items.map(item => mediaKey(item.type, item.id)));
    for (const item of incomingList.items) {
      const key = mediaKey(item.type, item.id);
      if (seen.has(key)) {
        count(report, "customLists", "duplicates");
        count(report, "customLists", "skipped");
        continue;
      }
      if (
        target.items.length >= report._limits.customItemsPerList
        || totalItems >= report._limits.customItemsTotal
      ) {
        count(report, "customLists", "truncated");
        count(report, "customLists", "skipped");
        continue;
      }
      seen.add(key);
      target.items.push(item);
      totalItems += 1;
      count(report, "customLists", "added");
    }
  }
  return { lists: out, idMap };
}

/**
 * Mescla um backup importado sobre o estado atual.
 *
 * Regras:
 * - coleções são unidas sem duplicar;
 * - avaliações/anotações/prioridades existentes vencem conflitos;
 * - etiquetas e progresso de episódios são unidos;
 * - preferências importadas só preenchem campos ausentes no estado atual;
 * - coleções pessoais são unidas pelo nome, preservando o id local.
 */
export function mergeBackup(currentRaw, incomingRaw, options = {}) {
  const limits = limitsWith(options);
  const report = makeReport(limits);

  const currentResult = sanitizeBackup(
    isPlainObject(currentRaw) && Object.keys(currentRaw).length ? currentRaw : { list: [] },
    options,
  );
  const incomingResult = sanitizeBackup(incomingRaw, options);

  report.current = currentResult.report;
  report.incoming = incomingResult.report;

  if (!incomingResult.ok) {
    report.ok = false;
    return {
      ok: false,
      value: currentResult.ok ? currentResult.value : null,
      report: finishReport(report),
    };
  }

  const current = currentResult.ok ? currentResult.value : { app: BACKUP_APP, version: BACKUP_VERSION };
  const incoming = incomingResult.value;
  const value = { ...current, app: BACKUP_APP, version: BACKUP_VERSION };

  const caps = {
    list: limits.mediaCollection,
    watched: limits.mediaCollection,
    reminders: limits.reminders,
    hidden: limits.mediaCollection,
    viewed: limits.viewed,
  };
  for (const field of COLLECTION_FIELDS) {
    if (incoming[field] === undefined) continue;
    value[field] = mergeMediaCollection(
      current[field] || [],
      incoming[field],
      report,
      field,
      caps[field],
    );
  }

  if (incoming.favPeople !== undefined) {
    value.favPeople = mergePersonCollection(
      current.favPeople || [],
      incoming.favPeople,
      report,
      limits.favPeople,
    );
  }

  let customIdMap = new Map();
  if (incoming.customLists !== undefined) {
    const merged = mergeCustomLists(current.customLists || [], incoming.customLists, report);
    value.customLists = merged.lists;
    customIdMap = merged.idMap;
  }
  if (incoming.customUnwatched !== undefined) {
    const mapped = incoming.customUnwatched
      .map(id => customIdMap.get(id))
      .filter(Boolean);
    const before = new Set(current.customUnwatched || []);
    value.customUnwatched = [...new Set([...before, ...mapped])]
      .slice(0, limits.customLists);
    count(report, "customUnwatched", "added", value.customUnwatched.length - before.size);
    count(
      report,
      "customUnwatched",
      "skipped",
      incoming.customUnwatched.length - (value.customUnwatched.length - before.size),
    );
  }

  for (const field of ["ratings", "notes", "priorities"]) {
    if (incoming[field] === undefined) continue;
    value[field] = mergeMap(current[field] || {}, incoming[field], report, field);
  }
  if (incoming.tags !== undefined) {
    value.tags = mergeMap(current.tags || {}, incoming.tags, report, "tags", (a, b) => {
      const seen = new Set(a.map(tag => tag.toLocaleLowerCase("pt-BR")));
      const out = [...a];
      for (const tag of b) {
        const key = tag.toLocaleLowerCase("pt-BR");
        if (seen.has(key)) continue;
        if (out.length >= limits.tagsPerTitle) break;
        seen.add(key);
        out.push(tag);
      }
      return out;
    });
  }
  if (incoming.episodeProgress !== undefined) {
    const currentProgress = current.episodeProgress || {};
    const out = Object.fromEntries(
      Object.entries(currentProgress).map(([id, episodes]) => [id, [...episodes]]),
    );
    let total = Object.values(out).reduce((sum, episodes) => sum + episodes.length, 0);
    for (const [id, episodes] of Object.entries(incoming.episodeProgress)) {
      if (!(id in out)) {
        if (Object.keys(out).length >= limits.episodeSeries) {
          count(report, "episodeProgress", "truncated");
          count(report, "episodeProgress", "skipped");
          continue;
        }
        out[id] = [];
      }
      const seen = new Set(out[id]);
      let addedHere = 0;
      for (const episode of episodes) {
        if (seen.has(episode)) {
          count(report, "episodeProgress", "duplicates");
          count(report, "episodeProgress", "skipped");
          continue;
        }
        if (out[id].length >= limits.episodesPerSeries || total >= limits.episodesTotal) {
          count(report, "episodeProgress", "truncated");
          count(report, "episodeProgress", "skipped");
          continue;
        }
        seen.add(episode);
        out[id].push(episode);
        total += 1;
        addedHere += 1;
      }
      out[id].sort((a, b) => {
        const [as, ae] = a.split(":").map(Number);
        const [bs, be] = b.split(":").map(Number);
        return as - bs || ae - be;
      });
      if (addedHere) count(report, "episodeProgress", "added", addedHere);
    }
    value.episodeProgress = out;
  }

  if (incoming.favGenres !== undefined) {
    const before = new Set(current.favGenres || []);
    value.favGenres = [...new Set([...before, ...incoming.favGenres])]
      .slice(0, limits.favGenres);
    count(report, "favGenres", "added", value.favGenres.length - before.size);
    count(report, "favGenres", "skipped", incoming.favGenres.length - (value.favGenres.length - before.size));
  }
  if (incoming.likedChannels !== undefined) {
    const before = new Set(current.likedChannels || []);
    value.likedChannels = [...new Set([...before, ...incoming.likedChannels])]
      .slice(0, limits.likedChannels);
    count(report, "likedChannels", "added", value.likedChannels.length - before.size);
    count(report, "likedChannels", "skipped", incoming.likedChannels.length - (value.likedChannels.length - before.size));
  }
  if (incoming.recentSearches !== undefined) {
    // Pesquisas recentes importadas não substituem as deste aparelho.
    if (!Array.isArray(current.recentSearches) || !current.recentSearches.length) {
      value.recentSearches = incoming.recentSearches;
      count(report, "recentSearches", "added", incoming.recentSearches.length);
    } else {
      count(report, "recentSearches", "skipped", incoming.recentSearches.length);
    }
  }

  if (incoming.filterPresets !== undefined) {
    const currentPresets = current.filterPresets || { movie: [], tv: [] };
    const out = {
      movie: [...(currentPresets.movie || [])],
      tv: [...(currentPresets.tv || [])],
    };
    for (const type of ["movie", "tv"]) {
      const seen = new Set(out[type].map(p => p.name.toLocaleLowerCase("pt-BR")));
      for (const preset of incoming.filterPresets[type] || []) {
        const key = preset.name.toLocaleLowerCase("pt-BR");
        if (seen.has(key)) {
          count(report, "filterPresets", "duplicates");
          count(report, "filterPresets", "skipped");
        } else if (out[type].length >= limits.filterPresetsPerType) {
          count(report, "filterPresets", "truncated");
          count(report, "filterPresets", "skipped");
        } else {
          seen.add(key);
          out[type].push(preset);
          count(report, "filterPresets", "added");
        }
      }
    }
    value.filterPresets = out;
  }

  for (const field of PREFERENCE_FIELDS) {
    if (incoming[field] === undefined) continue;
    if (current[field] === undefined) {
      value[field] = incoming[field];
      count(report, "preferences", "added");
    } else if (JSON.stringify(current[field]) === JSON.stringify(incoming[field])) {
      count(report, "preferences", "duplicates");
      count(report, "preferences", "skipped");
    } else {
      count(report, "preferences", "conflicts");
      count(report, "preferences", "skipped");
    }
  }

  return { ok: true, value, report: finishReport(report) };
}

/**
 * Cria um backup exportável já sanitizado. Campos ausentes continuam ausentes,
 * para a importação distinguir "não informado" de "vazio de propósito".
 */
export function createBackup(data, options = {}) {
  const result = sanitizeBackup(data, options);
  if (!result.ok) return result;
  return {
    ok: true,
    value: {
      ...result.value,
      app: BACKUP_APP,
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
    },
    report: result.report,
  };
}

/** Resumo curto e seguro para mostrar à pessoa após importar. */
export function summarizeImportReport(report) {
  if (!report || report.ok === false) return "Arquivo inválido: nada foi importado.";
  const incoming = report.incoming?.totals || report.totals || {};
  const merge = report.totals || {};
  const parts = [];
  if (merge.added) parts.push(`${merge.added} item(ns) adicionado(s)`);
  if (merge.duplicates) parts.push(`${merge.duplicates} já existente(s)`);
  if (merge.conflicts) parts.push(`${merge.conflicts} conflito(s) mantendo o dado atual`);
  if (incoming.rejected) parts.push(`${incoming.rejected} item(ns) inválido(s) ignorado(s)`);
  if (incoming.truncated || merge.truncated) {
    parts.push(`${(incoming.truncated || 0) + (merge.truncated || 0)} acima do limite ignorado(s)`);
  }
  return parts.length ? `Backup importado: ${parts.join(", ")}.` : "Backup válido, sem itens novos.";
}
