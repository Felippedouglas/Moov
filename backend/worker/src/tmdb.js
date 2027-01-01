// Proxy fechado da TMDB: só rotas e parâmetros da lista abaixo passam.
// O cliente nunca manda URL arbitrária nem a chave; a chave vive no secret
// TMDB_API_READ_TOKEN (Bearer, preferido) ou TMDB_API_KEY (query, legado).

export const TMDB_BASE = "https://api.themoviedb.org/3";

// [padrão da rota, TTL de cache em segundos]
const ROUTES = [
  [/^trending\/(all|movie|tv|person)\/(day|week)$/, 300],
  [/^(movie|tv)\/(popular|top_rated)$/, 600],
  [/^movie\/(now_playing|upcoming)$/, 600],
  [/^tv\/(airing_today|on_the_air)$/, 600],
  [/^discover\/(movie|tv)$/, 600],
  [/^search\/(multi|movie|tv|person)$/, 60],
  [/^genre\/(movie|tv)\/list$/, 86400],
  [/^watch\/providers\/(movie|tv)$/, 86400],
  [/^configuration(\/countries|\/languages|\/timezones)?$/, 86400],
  [/^movie\/\d+$/, 3600],
  [
    /^movie\/\d+\/(credits|videos|images|recommendations|similar|reviews|keywords|external_ids|release_dates|alternative_titles|translations)$/,
    3600,
  ],
  [/^movie\/\d+\/watch\/providers$/, 3600],
  [/^tv\/\d+$/, 3600],
  [
    /^tv\/\d+\/(credits|aggregate_credits|videos|images|recommendations|similar|reviews|keywords|external_ids|content_ratings|alternative_titles|translations|episode_groups)$/,
    3600,
  ],
  [/^tv\/\d+\/watch\/providers$/, 3600],
  [/^tv\/\d+\/season\/\d+$/, 3600],
  [/^person\/\d+$/, 3600],
  [
    /^person\/\d+\/(combined_credits|movie_credits|tv_credits|images|external_ids|tagged_images)$/,
    3600,
  ],
  [/^collection\/\d+(\/images)?$/, 3600],
  [/^(company|network|keyword)\/\d+$/, 86400],
];

const ALLOWED_APPENDS = new Set([
  "credits",
  "aggregate_credits",
  "videos",
  "images",
  "recommendations",
  "similar",
  "reviews",
  "keywords",
  "watch/providers",
  "external_ids",
  "release_dates",
  "content_ratings",
  "alternative_titles",
  "translations",
  "episode_groups",
  "combined_credits",
  "movie_credits",
  "tv_credits",
  "tagged_images",
  "season/1",
]);

const SORT_OPTIONS = new Set([
  "popularity.asc",
  "popularity.desc",
  "revenue.asc",
  "revenue.desc",
  "primary_release_date.asc",
  "primary_release_date.desc",
  "first_air_date.asc",
  "first_air_date.desc",
  "vote_average.asc",
  "vote_average.desc",
  "vote_count.asc",
  "vote_count.desc",
  "original_title.asc",
  "original_title.desc",
  "title.asc",
  "title.desc",
]);

const ID_LIST = /^\d+([,|]\d+)*$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function isValidDate(value) {
  if (!DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

function intInRange(min, max) {
  return (value) => /^\d+$/.test(value) && Number(value) >= min && Number(value) <= max;
}

function floatInRange(min, max) {
  return (value) => {
    if (!/^\d+(\.\d+)?$/.test(value)) return false;
    const number = Number(value);
    return number >= min && number <= max;
  };
}

function idList(value) {
  return ID_LIST.test(value) && value.split(/[,|]/).length <= 20;
}

const PARAM_VALIDATORS = {
  language: (v) => /^[a-z]{2}(-[A-Z]{2})?$/.test(v),
  region: (v) => /^[A-Z]{2}$/.test(v),
  watch_region: (v) => /^[A-Z]{2}$/.test(v),
  certification_country: (v) => /^[A-Z]{2}$/.test(v),
  certification: (v) => /^[A-Za-z0-9 -]{1,10}$/.test(v),
  "certification.gte": (v) => /^[A-Za-z0-9 -]{1,10}$/.test(v),
  "certification.lte": (v) => /^[A-Za-z0-9 -]{1,10}$/.test(v),
  page: intInRange(1, 500),
  query: (v) => v.trim().length >= 1 && v.length <= 200,
  sort_by: (v) => SORT_OPTIONS.has(v),
  append_to_response: (v) => {
    const parts = v.split(",");
    return parts.length <= 12 && parts.every((part) => ALLOWED_APPENDS.has(part));
  },
  include_image_language: (v) =>
    v.split(",").length <= 5 &&
    v.split(",").every((part) => part === "null" || /^[a-z]{2}$/.test(part)),
  include_video_language: (v) =>
    v.split(",").length <= 5 &&
    v.split(",").every((part) => part === "null" || /^[a-z]{2}$/.test(part)),
  with_genres: idList,
  without_genres: idList,
  with_keywords: idList,
  without_keywords: idList,
  with_watch_providers: idList,
  with_companies: idList,
  with_networks: idList,
  with_people: idList,
  with_cast: idList,
  with_crew: idList,
  with_status: idList,
  with_type: idList,
  with_original_language: (v) => /^[a-z]{2}$/.test(v),
  with_watch_monetization_types: (v) =>
    v.split("|").every((part) => ["flatrate", "free", "ads", "rent", "buy"].includes(part)),
  primary_release_year: intInRange(1900, 2100),
  first_air_date_year: intInRange(1900, 2100),
  year: intInRange(1900, 2100),
  "primary_release_date.gte": isValidDate,
  "primary_release_date.lte": isValidDate,
  "first_air_date.gte": isValidDate,
  "first_air_date.lte": isValidDate,
  "air_date.gte": isValidDate,
  "air_date.lte": isValidDate,
  "release_date.gte": isValidDate,
  "release_date.lte": isValidDate,
  "vote_average.gte": floatInRange(0, 10),
  "vote_average.lte": floatInRange(0, 10),
  "vote_count.gte": intInRange(0, 1000000),
  "vote_count.lte": intInRange(0, 1000000),
  "with_runtime.gte": intInRange(0, 10000),
  "with_runtime.lte": intInRange(0, 10000),
  timezone: (v) => v === "UTC" || /^[A-Za-z_]+\/[A-Za-z_]+$/.test(v),
};

// Valida rota + parâmetros vindos do cliente.
// Retorna { ok:true, path, params:URLSearchParams, ttl } ou { ok:false, status, code, message }.
export function validateTmdbRequest(rawPath, searchParams) {
  const path = String(rawPath ?? "").replace(/^\/+|\/+$/g, "");

  if (!path || path.includes("..") || path.includes("\\") || path.includes("%")) {
    return { ok: false, status: 400, code: "invalid_path", message: "Rota inválida." };
  }

  const route = ROUTES.find(([pattern]) => pattern.test(path));
  if (!route) {
    return { ok: false, status: 404, code: "route_not_allowed", message: "Rota não permitida." };
  }

  const params = new URLSearchParams();
  for (const [key, value] of searchParams.entries()) {
    if (key === "api_key" || key === "access_token") {
      return {
        ok: false,
        status: 400,
        code: "credentials_not_accepted",
        message: "Credenciais não são aceitas do cliente.",
      };
    }
    if (key === "include_adult") continue; // forçado para false abaixo
    const validator = PARAM_VALIDATORS[key];
    if (!validator) {
      return {
        ok: false,
        status: 400,
        code: "param_not_allowed",
        message: `Parâmetro não permitido: ${key}`,
      };
    }
    if (params.has(key)) {
      return {
        ok: false,
        status: 400,
        code: "duplicate_param",
        message: `Parâmetro duplicado: ${key}`,
      };
    }
    if (!validator(value)) {
      return {
        ok: false,
        status: 400,
        code: "invalid_param",
        message: `Valor inválido para ${key}.`,
      };
    }
    params.set(key, value);
  }

  if (path.startsWith("search/") && !params.has("query")) {
    return { ok: false, status: 400, code: "missing_query", message: "Busca sem termo." };
  }

  if (!params.has("language")) params.set("language", "pt-BR");
  params.set("include_adult", "false");
  params.sort();

  return { ok: true, path, params, ttl: route[1] };
}

export function buildUpstreamUrl(validated, env) {
  const url = new URL(`${TMDB_BASE}/${validated.path}`);
  for (const [key, value] of validated.params.entries()) {
    url.searchParams.set(key, value);
  }
  // Legado: chave v3 vai na query. Com token de leitura (Bearer), não vai.
  if (!env?.TMDB_API_READ_TOKEN && env?.TMDB_API_KEY) {
    url.searchParams.set("api_key", env.TMDB_API_KEY);
  }
  return url;
}

export function upstreamHeaders(env) {
  const headers = { accept: "application/json" };
  if (env?.TMDB_API_READ_TOKEN) {
    headers.authorization = `Bearer ${env.TMDB_API_READ_TOKEN}`;
  }
  return headers;
}

export function hasTmdbCredentials(env) {
  return Boolean(env?.TMDB_API_READ_TOKEN || env?.TMDB_API_KEY);
}
