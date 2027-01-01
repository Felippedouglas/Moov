import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  clearDirectCap, directCapActive, fetchDirectAudio, fetchHlsAudio,
  noteDirectCap,
} from "../app/full-audio.js";
import { thumbnailOf } from "../app/shared/parser.js";

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), "utf8");
const app = read("../app/app.js");
const css = read("../app/styles.css");

test("range com 403 repete com URL fresca do mesmo cliente", async () => {
  const total = 600000;
  const data = new Uint8Array(total).map((_, i) => i % 251);
  let resolves = 0;
  let failed = false;
  const result = await fetchDirectAudio({
    clients: ["VISIONOS"],
    sleep: async () => {},
    resolve: async () => {
      resolves += 1;
      return {
        ok: true, url: `https://rr.googlevideo.com/v${resolves}`,
        contentLength: total, mimeType: "audio/webm; codecs=opus", itag: 251,
      };
    },
    fetchRange: async (url, start, end) => {
      // A primeira URL morre no segundo range (teto de ritmo);
      // a URL fresca do mesmo cliente entrega o resto.
      if (url.endsWith("/v1") && start >= 262144 && !failed) {
        failed = true;
        throw new Error("HTTP 403");
      }
      return data.slice(start, end + 1);
    },
  });
  assert.equal(result.buffer.byteLength, total);
  assert.deepEqual(new Uint8Array(result.buffer), data);
  assert.equal(resolves, 2);
});

test("erro do consumidor não tenta os outros clientes", async () => {
  let resolves = 0;
  await assert.rejects(fetchDirectAudio({
    sleep: async () => {},
    resolve: async () => {
      resolves += 1;
      return {
        ok: true, url: "https://rr.googlevideo.com/x",
        contentLength: 1000, mimeType: "audio/webm; codecs=opus", itag: 251,
      };
    },
    fetchRange: async (_url, start, end) =>
      new Uint8Array(end - start + 1),
    onChunk: async () => { throw new Error("troca de faixa"); },
  }), /troca de faixa/);
  assert.equal(resolves, 1);
});

test("teto aprendido: direto nem tenta, HLS baixa segmentos em paralelo", async () => {
  noteDirectCap();
  try {
    assert.equal(directCapActive(), true);
    let resolves = 0;
    await assert.rejects(fetchDirectAudio({
      sleep: async () => {},
      resolve: async () => { resolves += 1; return { ok: false }; },
      fetchRange: async () => new Uint8Array(0),
    }), (error) => error.capped === true && error.capLearned === true);
    assert.equal(resolves, 0, "sem tentar o direto faixa a faixa");
  } finally {
    clearDirectCap();
  }
  assert.equal(directCapActive(), false);

  const master = "#EXTM3U\n#EXT-X-MEDIA:URI=\"variant\",TYPE=AUDIO,GROUP-ID=\"234\"\n";
  const playlist = "#EXTM3U\n#EXT-X-MAP:URI=\"init\"\n"
    + Array.from({ length: 8 }, (_, i) => `#EXTINF:7,\nseg${i}`).join("\n") + "\n";
  let inFlight = 0;
  let maxInFlight = 0;
  const fetched = await fetchHlsAudio({
    resolveHls: async () => "master",
    sleep: async () => {},
    fetchUrl: async (url) => {
      if (url === "master") return new TextEncoder().encode(master);
      if (url === "variant") return new TextEncoder().encode(playlist);
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight -= 1;
      return new Uint8Array([url === "init" ? 0 : Number(url.slice(3)) + 1]);
    },
  });
  assert.ok(maxInFlight > 1, `segmentos em paralelo (máx ${maxInFlight})`);
  assert.deepEqual([...new Uint8Array(fetched.buffer)],
    [0, 1, 2, 3, 4, 5, 6, 7, 8], "ordem preservada na montagem");
});

test("fundo não baixa em paralelo com a faixa que toca", () => {
  assert.match(app, /const foregroundDownloads = new Map\(\)/);
  // Primeiro plano registrado seja direto ou HLS (teto aprendido).
  assert.match(app, /trackForegroundDownload\(track\.videoId, viaHls\s*\n?\s*\? fetchHlsTrack\(track, onChunk\)/);
  // Cache aos 10s espera o download da própria faixa.
  assert.match(app, /const foreground = foregroundDownloads\.get\(track\.videoId\)/);
  // Pré-carga da próxima espera o primeiro plano.
  assert.match(app, /while \(at === 0 && foregroundDownloads\.size/);
  // Intenção só resolve o link, não baixa a faixa inteira.
  assert.match(app, /urgent: true, buffer: false/);
  // Última tentativa do download direto antes de desistir/pular.
  assert.match(app, /async function retryDirectBlobOnce/);
});

test("um play só na linha numerada", () => {
  assert.doesNotMatch(app, /row-play-icon/);
  assert.doesNotMatch(css, /row-play-icon/);
  assert.match(app, /row-cover-overlay/);
});

test("botão play na Biblioteca toca direto", () => {
  assert.match(app, /class="library-play[^"]*" data-action="library-play"/);
  assert.match(app, /case "library-play": playLibraryEntry/);
  assert.match(app, /function playLibraryEntry\(kind, id, title = ""\)/);
  assert.match(css, /\.library-row:hover \.library-play/);
});

test("capa quadrada vence a larga e corte sem barras", () => {
  const url = thumbnailOf({
    thumbnails: [
      { url: "https://lh3.googleusercontent.com/larga=w1280-h720", width: 1280, height: 720 },
      { url: "https://lh3.googleusercontent.com/quadrada=w544-h544", width: 544, height: 544 },
    ],
  });
  assert.match(url, /quadrada/);
  assert.match(app, /-h\$\{wanted\}-c-l90-rj/);
});

test("Seguindo branco no cartão Sobre o artista", () => {
  assert.match(css, /\.player-section \.btn-ghost\.is-saved \{ color: #fff; \}/);
});
