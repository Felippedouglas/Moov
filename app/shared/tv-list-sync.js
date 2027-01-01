// Moov TV — sincronização da Minha lista com a conta.
//
// A lista continua local (localStorage) para funcionar sem login e
// offline; logado, ela também vive na tabela `tv_list_items`, com
// RLS de dono único: o servidor só aceita linhas do próprio usuário
// (auth.uid() = user_id), então nenhum ID vindo do cliente concede
// acesso à lista de outra pessoa.
//
// Mescla (sem perder nada na primeira sincronização):
// - aparelho que nunca sincronizou: união da lista local com a da
//   conta;
// - aparelho que já sincronizou com esta conta: o que foi adicionado
//   localmente entra, o que foi removido localmente sai, e o resto
//   segue a conta (remoção feita em outro aparelho não ressuscita);
// - lista local que pertencia a outra conta não vaza para a nova:
//   só entram itens adicionados depois, fora daquela sincronização.
export const TV_LIST_TABLE = "tv_list_items";
export const TV_LIST_MAX = 2000;

const keyOf = (item) => `${item.type}:${item.id}`;

export function normalizeListItem(raw) {
  if (!raw || typeof raw !== "object") return null;
  const type = raw.type ?? raw.media_type;
  const id = Number(raw.id ?? raw.tmdb_id);
  if ((type !== "movie" && type !== "tv") || !Number.isInteger(id) || id <= 0)
    return null;
  const title = String(raw.title ?? raw.name ?? "").trim().slice(0, 300);
  if (!title) return null;
  const posterRaw = raw.poster ?? raw.poster_path ?? null;
  const poster = typeof posterRaw === "string" &&
      /^\/[A-Za-z0-9._/-]{1,299}$/.test(posterRaw) ? posterRaw : null;
  const yearNum = Number(raw.year);
  const year = Number.isInteger(yearNum) && yearNum >= 1800 && yearNum <= 2200
    ? yearNum : null;
  const rateNum = Number(raw.rate);
  const rate = Number.isFinite(rateNum) && rateNum > 0 && rateNum <= 10
    ? Math.round(rateNum * 10) / 10 : null;
  return { id, type, title, poster, year: year ? String(year) : "", rate: rate ?? "" };
}

function normalizeList(raw) {
  const seen = new Set();
  const out = [];
  for (const entry of Array.isArray(raw) ? raw : []) {
    const item = normalizeListItem(entry);
    if (!item || seen.has(keyOf(item))) continue;
    seen.add(keyOf(item));
    out.push(item);
    if (out.length >= TV_LIST_MAX) break;
  }
  return out;
}

// marker: { userId, keys } da última sincronização deste aparelho.
export function mergeTvList({ local, remote, marker, userId } = {}) {
  const localItems = normalizeList(local);
  const remoteItems = normalizeList(remote);
  const remoteKeys = new Set(remoteItems.map(keyOf));
  let merged;
  if (marker && marker.userId === userId && Array.isArray(marker.keys)) {
    const base = new Set(marker.keys.filter((k) => typeof k === "string"));
    const localKeys = new Set(localItems.map(keyOf));
    const additions = localItems.filter((i) => !base.has(keyOf(i)));
    const keptRemote = remoteItems.filter((i) => !(base.has(keyOf(i)) && !localKeys.has(keyOf(i))));
    const keptKeys = new Set(keptRemote.map(keyOf));
    merged = [...additions.filter((i) => !keptKeys.has(keyOf(i))), ...keptRemote];
  } else if (marker && marker.userId && marker.userId !== userId &&
      Array.isArray(marker.keys)) {
    const previous = new Set(marker.keys.filter((k) => typeof k === "string"));
    const candidates = localItems.filter((i) => !previous.has(keyOf(i)));
    merged = [...candidates,
      ...remoteItems.filter((i) => !candidates.some((c) => keyOf(c) === keyOf(i)))];
  } else {
    merged = [...localItems,
      ...remoteItems.filter((i) => !localItems.some((c) => keyOf(c) === keyOf(i)))];
  }
  void remoteKeys;
  return merged.slice(0, TV_LIST_MAX);
}

export function createMoovTvListSync({
  url, publishableKey, getAccessToken, getUserId,
  fetchImpl = (...args) => fetch(...args),
} = {}) {
  const base = String(url || "").replace(/\/$/, "");
  async function call(path, { method = "GET", body, prefer } = {}) {
    const token = await getAccessToken();
    if (!token) throw new Error("unauthenticated");
    const response = await fetchImpl(`${base}/rest/v1/${path}`, {
      method,
      credentials: "omit",
      referrerPolicy: "no-referrer",
      headers: {
        "Content-Type": "application/json",
        apikey: publishableKey,
        Authorization: `Bearer ${token}`,
        ...(prefer ? { Prefer: prefer } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
      const error = new Error("tv_list_sync_failed");
      error.status = response.status;
      throw error;
    }
    if (response.status === 204) return null;
    try { return await response.json(); } catch { return null; }
  }

  return Object.freeze({
    // Devolve { list, marker } já mesclados e gravados na conta.
    async sync({ local, marker } = {}) {
      const userId = await getUserId();
      if (!userId) throw new Error("unauthenticated");
      const rows = await call(
        `${TV_LIST_TABLE}?select=media_type,tmdb_id,title,poster,year,rate,position` +
        `&order=position.asc&limit=${TV_LIST_MAX}`);
      const remote = normalizeList(rows);
      const merged = mergeTvList({ local, remote, marker, userId });
      const mergedKeys = new Set(merged.map(keyOf));
      const remoteByKey = new Map(remote.map((item, index) => [keyOf(item), { item, index }]));
      const upserts = merged
        .map((item, position) => ({ item, position }))
        .filter(({ item, position }) => {
          const before = remoteByKey.get(keyOf(item));
          return !before || before.index !== position ||
            before.item.title !== item.title ||
            before.item.poster !== item.poster ||
            before.item.year !== item.year ||
            before.item.rate !== item.rate;
        })
        .map(({ item, position }) => ({
          user_id: userId,
          media_type: item.type,
          tmdb_id: item.id,
          title: item.title,
          poster: item.poster,
          year: item.year ? Number(item.year) : null,
          rate: item.rate === "" ? null : item.rate,
          position,
        }));
      for (let i = 0; i < upserts.length; i += 200) {
        await call(TV_LIST_TABLE, {
          method: "POST",
          prefer: "resolution=merge-duplicates,return=minimal",
          body: upserts.slice(i, i + 200),
        });
      }
      const removals = remote.filter((item) => !mergedKeys.has(keyOf(item)));
      for (let i = 0; i < removals.length; i += 100) {
        const filter = removals.slice(i, i + 100)
          .map((item) => `and(media_type.eq.${item.type},tmdb_id.eq.${item.id})`)
          .join(",");
        await call(`${TV_LIST_TABLE}?or=(${filter})`, {
          method: "DELETE", prefer: "return=minimal",
        });
      }
      return {
        list: merged,
        marker: { userId, keys: merged.map(keyOf) },
      };
    },
  });
}
