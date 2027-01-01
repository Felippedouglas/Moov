// Cache apenas da interface (arquivos do próprio Moov Music). As respostas do
// catálogo têm cache próprio com TTL em app/cache.js (localStorage).
const CACHE = "muux-4.0.1";
const FILES = ["./", "index.html", "tv/index.html", "music/index.html", "styles.css", "colors.css", "app.js", "api.js", "parser.js", "pages/player/lyrics.js", "pages/library/library.js", "pages/library/import-link.js", "pages/player/listen-relay.js", "pages/player/listen-webrtc.js", "pages/settings/settings.js", "icons.js", "player-helpers.js", "color.js", "library.js", "cache.js", "home-feed.js", "stream.js", "settings.js", "embed.js", "import.js", "downloads.js", "listen.js", "listen-webrtc.js", "data-saver.js", "bugs.js", "version.js", "tv.js", "full-audio.js", "audio-version.js", "listen-relay.js", "listen-peer.js", "qr.js", "updater.js", "discord-rate.js", "insights.js", "canvas.js", "lyrics.js", "shared/api.js", "shared/parser.js", "shared/updater.js", "shared/backend-config.js", "shared/auth-client.js", "shared/social-client.js", "shared/backend.js", "shared/realtime.js", "shared/avatar.js", "shared/tv-list-sync.js", "shared/navigation.js", "shared/sanitizers.js", "shared/tv-modules.js", "shared/icons.js", "shared/global-ui.js", "shared/router.js", "shared/shell.js", "shared/global.css", "shared/buttons.css", "auth-art.png", "icon.png", "icon.svg", "symbol.svg", "manifest.webmanifest"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) =>
    // reload: nunca montar o cache novo com arquivo velho do
    // cache HTTP do navegador.
    cache.addAll(FILES.map((file) => new Request(file, { cache: "reload" })))));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return; // rede normal p/ o resto
  if (event.request.method !== "GET") return;
  // Só assets estáticos da lista entram no cache. API, auth e qualquer
  // resposta privada/dinâmica da mesma origem nunca são guardadas:
  // persistir isso vazaria dados entre sessões e contas.
  const scopePath = new URL(self.registration.scope).pathname;
  const rel = url.pathname.startsWith(scopePath)
    ? url.pathname.slice(scopePath.length) : url.pathname.replace(/^\//, "");
  const isNavigation = event.request.mode === "navigate";
  const isStatic = FILES.includes(rel) || rel === "" ||
    rel === "tv" || rel === "music" || rel === "tv/" || rel === "music/";
  if (!isStatic && !isNavigation) return;
  event.respondWith(
    caches.open(CACHE).then((cache) => cache.match(event.request).then((cached) =>
      cached || fetch(event.request).then((res) => {
        const control = (res.headers.get("cache-control") || "").toLowerCase();
        if (isStatic && res.status === 200 &&
            !control.includes("private") && !control.includes("no-store")) {
          cache.put(event.request, res.clone());
        }
        return res;
      }).catch((err) => {
        // Sem rede, abrir o app (inclusive /music e /tv) mostra a
        // interface guardada em vez da tela de erro do navegador.
        if (isNavigation) return cache.match("index.html");
        throw err;
      })))
  );
});
