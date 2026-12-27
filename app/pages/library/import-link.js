// Importar por link público, sem chave de API.
export function parseImportLink(input) {
  const text = String(input || "").trim();
  let url;
  try { url = new URL(text); } catch { return null; }
  const host = url.hostname.replace(/^www\./, "");
  const parts = url.pathname.split("/").filter(Boolean);
  if (host === "open.spotify.com" && parts[0] === "playlist" && parts[1])
    return { provider: "spotify", kind: "playlist", id: parts[1] };
  if ((host === "youtube.com" || host === "music.youtube.com") && url.searchParams.get("list"))
    return { provider: "youtube", kind: "playlist", id: url.searchParams.get("list") };
  if (host === "deezer.com" && parts.includes("playlist"))
    return { provider: "deezer", kind: "playlist", id: parts[parts.indexOf("playlist") + 1] };
  if (host === "music.apple.com" && parts.includes("playlist"))
    return { provider: "apple", kind: "playlist", id: parts[parts.length - 1] };
  if (host === "tidal.com" && parts.includes("playlist"))
    return { provider: "tidal", kind: "playlist", id: parts[parts.indexOf("playlist") + 1] };
  return null;
}
