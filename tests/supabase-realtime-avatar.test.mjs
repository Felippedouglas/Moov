import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseRealtimeFrame, realtimeTopic } from "../app/shared/realtime.js";
import {
  validateAvatarFile, avatarPath, avatarPublicUrl, createMoovAvatar,
  shrinkAvatar, AVATAR_SIZE, AVATAR_SIDES, AVATAR_QUALITIES,
  AVATAR_MAX_BYTES, AVATAR_INPUT_MAX_BYTES,
} from "../app/shared/avatar.js";

const tv = readFileSync(new URL("../app/tv.js", import.meta.url), "utf8");
const sw = readFileSync(new URL("../app/sw.js", import.meta.url), "utf8");
const uid = "123e4567-e89b-42d3-a456-426614174000";

test("realtime: canal privado por usuário e payload mínimo", () => {
  assert.equal(realtimeTopic(uid), `user:${uid}`);
  assert.equal(realtimeTopic("qualquer"), null);
  const frame = JSON.stringify({
    event: "broadcast",
    payload: {
      event: "message.new",
      payload: { conversationId: uid, messageId: uid, text: "segredo", sender: "x" },
    },
  });
  // Conteúdo nunca atravessa: só tipo e ids validados.
  assert.deepEqual(parseRealtimeFrame(frame), {
    type: "message.new", conversationId: uid, messageId: uid,
  });
  assert.equal(parseRealtimeFrame('{"event":"broadcast","payload":{"event":"outro"}}'), null);
  assert.equal(parseRealtimeFrame("lixo"), null);
  assert.match(tv, /realtime\.subscribe/);
  assert.match(tv, /Nova mensagem/);
  assert.match(tv, /Novo pedido de amizade/);
});

test("avatar: validação, caminho próprio e URL pública com versão", async () => {
  assert.match(validateAvatarFile({ type: "text/plain", size: 10 }), /JPG/);
  assert.match(validateAvatarFile({ type: "image/png", size: 99e6 }), /grande/);
  assert.equal(validateAvatarFile({ type: "image/png", size: 1000 }), null);
  assert.equal(avatarPath(uid), `${uid}/avatar.webp`);
  assert.equal(avatarPath("../outro"), null);
  assert.equal(
    avatarPublicUrl("https://x.supabase.co/", uid, 42),
    `https://x.supabase.co/storage/v1/object/public/avatars/${uid}/avatar.webp?v=42`,
  );

  const calls = [];
  const reduced = { type: "image/webp", size: 12_000 };
  const avatar = createMoovAvatar({
    url: "https://x.supabase.co", publishableKey: "sb_publishable_teste",
    getAccessToken: async () => "token", getUserId: async () => uid,
    shrink: async () => reduced,
    fetchImpl: async (url, init) => { calls.push([url, init]); return { ok: true }; },
  });
  const url = await avatar.upload({ type: "image/png", size: 500_000 });
  assert.match(url, /\/avatars\/123e4567/);
  assert.match(calls[0][0], new RegExp(`/storage/v1/object/avatars/${uid}/avatar\\.webp$`));
  assert.equal(calls[0][1].headers["x-upsert"], "true");
  assert.equal(calls[0][1].headers["Content-Type"], "image/webp");
  assert.match(calls[0][1].headers["cache-control"], /max-age=/);
  assert.equal(calls[0][1].body, reduced);
  assert.match(tv, /data-avatar-input/);
  assert.match(tv, /Trocar foto/);
});

// Canvas/bitmap de mentira: o tamanho do blob sai de lado² × qualidade
// × fator, para exercitar cada degrau da recompressão.
function fakeShrinkDeps(factor, attempts = []) {
  return {
    createImageBitmap: async () => ({ width: 1200, height: 800, close() {} }),
    document: {
      createElement: () => {
        const canvas = {
          width: 0, height: 0,
          getContext: () => ({ drawImage() {} }),
          toBlob(cb, type, quality) {
            attempts.push({ side: canvas.width, type, quality });
            cb({ type, size: Math.round(canvas.width ** 2 * quality * factor) });
          },
        };
        return canvas;
      },
    },
  };
}
const photo = { type: "image/jpeg", size: 3_000_000 };

test("avatar: 192px, teto de 48 KB e recompressão progressiva", async () => {
  assert.equal(AVATAR_SIZE, 192);
  assert.deepEqual([...AVATAR_SIDES], [192, 160, 128]);
  assert.deepEqual([...AVATAR_QUALITIES], [0.8, 0.65, 0.5, 0.4]);
  assert.equal(AVATAR_MAX_BYTES, 48 * 1024);
  assert.equal(AVATAR_INPUT_MAX_BYTES, 8 * 1024 * 1024);

  // Foto típica: cabe já na primeira qualidade, sem reduzir o lado.
  let attempts = [];
  let blob = await shrinkAvatar(photo, fakeShrinkDeps(0.5, attempts));
  assert.notEqual(blob, photo);
  assert.equal(blob.type, "image/webp");
  assert.ok(blob.size <= AVATAR_MAX_BYTES);
  assert.deepEqual(attempts, [{ side: 192, type: "image/webp", quality: 0.8 }]);

  // Foto pesada: baixa a qualidade antes de mexer no lado.
  attempts = [];
  blob = await shrinkAvatar(photo, fakeShrinkDeps(2.2, attempts));
  assert.ok(blob.size <= AVATAR_MAX_BYTES);
  assert.deepEqual(attempts.map((a) => a.side), [192, 192, 192]);
  assert.deepEqual(attempts.map((a) => a.quality), [0.8, 0.65, 0.5]);

  // Foto muito detalhada: esgota as qualidades e reduz o lado.
  attempts = [];
  blob = await shrinkAvatar(photo, fakeShrinkDeps(6, attempts));
  assert.ok(blob.size <= AVATAR_MAX_BYTES);
  assert.deepEqual([...new Set(attempts.map((a) => a.side))], [192, 160, 128]);
  assert.equal(attempts.at(-1).side, 128);
});

test("avatar: nunca sobe o original — falha de redução é erro, sem upload", async () => {
  // Sem canvas/bitmap no aparelho: erro claro, nada de original.
  await assert.rejects(
    shrinkAvatar(photo, { createImageBitmap: null, document: null }),
    /preparar a foto/,
  );
  // Imagem que não decodifica.
  await assert.rejects(
    shrinkAvatar(photo, {
      createImageBitmap: async () => { throw new Error("decode"); },
      document: { createElement: () => ({}) },
    }),
    /ler essa imagem/,
  );
  // Encoder sem WebP (devolve outro formato): erro, sem insistir.
  const noWebp = fakeShrinkDeps(0.5);
  const realDoc = noWebp.document;
  noWebp.document = {
    createElement: () => {
      const canvas = realDoc.createElement();
      canvas.toBlob = (cb) => cb({ type: "image/png", size: 1000 });
      return canvas;
    },
  };
  await assert.rejects(shrinkAvatar(photo, noWebp), /preparar a foto/);
  // Nem no menor lado/qualidade cabe: erro depois de todos os degraus.
  const attempts = [];
  await assert.rejects(shrinkAvatar(photo, fakeShrinkDeps(50, attempts)), /reduzir/);
  assert.equal(attempts.length, AVATAR_SIDES.length * AVATAR_QUALITIES.length);

  // Arquivo absurdo é recusado antes de decodificar.
  let decoded = false;
  await assert.rejects(
    shrinkAvatar({ type: "image/png", size: 99e6 }, {
      createImageBitmap: async () => { decoded = true; },
      document: { createElement: () => ({}) },
    }),
    /8 MB/,
  );
  assert.equal(decoded, false);
  assert.match(validateAvatarFile({ type: "image/png", size: AVATAR_INPUT_MAX_BYTES + 1 }), /8 MB/);
  assert.equal(validateAvatarFile({ type: "image/png", size: AVATAR_INPUT_MAX_BYTES }), null);

  // No upload, qualquer resultado fora do padrão barra antes do fetch:
  // o próprio original, blob acima do teto, formato errado ou falha.
  for (const shrink of [
    async (f) => f,
    async () => ({ type: "image/webp", size: AVATAR_MAX_BYTES + 1 }),
    async () => ({ type: "image/png", size: 1000 }),
    async () => { throw new Error("Não foi possível preparar a foto neste aparelho."); },
  ]) {
    let fetched = false;
    const avatar = createMoovAvatar({
      url: "https://x.supabase.co", publishableKey: "sb_publishable_teste",
      getAccessToken: async () => "token", getUserId: async () => uid,
      shrink,
      fetchImpl: async () => { fetched = true; return { ok: true }; },
    });
    await assert.rejects(avatar.upload(photo));
    assert.equal(fetched, false);
  }
});

test("módulos novos entram no cache do service worker", () => {
  assert.match(sw, /shared\/realtime\.js/);
  assert.match(sw, /shared\/avatar\.js/);
});
