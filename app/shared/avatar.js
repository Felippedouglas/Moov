// Moov — foto de perfil no Supabase Storage (bucket `avatars`).
//
// Bucket público para leitura (foto aparece para amigos e ganha cache
// de CDN), escrita só na pasta do próprio usuário (políticas na
// migração 0010): caminho `<user_id>/avatar.webp`, um arquivo por
// pessoa, substituído no lugar (x-upsert) e com cache longo — a URL
// leva `?v=` novo a cada troca.
//
// A foto é exibida no máximo a ~56 px, então 192×192 já cobre telas
// retina com folga. Antes de subir, a imagem é cortada quadrada e
// recomprimida em WebP no aparelho até caber no teto duro de 48 KB
// (uma foto típica de 192 px em WebP fica entre 10 e 25 KB): primeiro
// baixando a qualidade, depois o lado. O arquivo original NUNCA sobe:
// se não der para reduzir, o envio falha com erro claro e nada é
// enviado — assim o storage fica leve mesmo no plano gratuito.
export const AVATAR_BUCKET = "avatars";
export const AVATAR_SIZE = 192;
export const AVATAR_SIDES = Object.freeze([192, 160, 128]);
export const AVATAR_QUALITIES = Object.freeze([0.8, 0.65, 0.5, 0.4]);
export const AVATAR_MAX_BYTES = 48 * 1024;
// Teto do arquivo escolhido, conferido antes de decodificar: foto de
// celular cabe com folga; arquivo absurdo é recusado sem gastar memória.
export const AVATAR_INPUT_MAX_BYTES = 8 * 1024 * 1024;
export const AVATAR_TYPES = Object.freeze(["image/jpeg", "image/png", "image/webp"]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function validateAvatarFile(file) {
  if (!file || typeof file !== "object") return "Escolha uma imagem.";
  if (!AVATAR_TYPES.includes(String(file.type || ""))) return "Use uma imagem JPG, PNG ou WebP.";
  if (!Number.isFinite(file.size) || file.size <= 0) return "Imagem vazia.";
  if (file.size > AVATAR_INPUT_MAX_BYTES) return "Imagem muito grande (máximo 8 MB).";
  return null;
}

export function avatarPath(userId) {
  return UUID_RE.test(String(userId || "")) ? `${userId}/avatar.webp` : null;
}

export function avatarPublicUrl(baseUrl, userId, version = "") {
  const path = avatarPath(userId);
  if (!path) return "";
  const base = String(baseUrl || "").replace(/\/$/, "");
  const v = version ? `?v=${encodeURIComponent(String(version).slice(0, 32))}` : "";
  return `${base}/storage/v1/object/public/${AVATAR_BUCKET}/${path}${v}`;
}

// Reduz/corta quadrado e recomprime em WebP até caber em
// AVATAR_MAX_BYTES. Lança erro (sem devolver o original) quando o
// aparelho não consegue preparar a foto ou ela não cabe no teto.
export async function shrinkAvatar(file, deps = {}) {
  const problem = validateAvatarFile(file);
  if (problem) throw new Error(problem);
  const createBitmap = "createImageBitmap" in deps
    ? deps.createImageBitmap : globalThis.createImageBitmap;
  const doc = "document" in deps ? deps.document : globalThis.document;
  if (!createBitmap || !doc?.createElement) {
    throw new Error("Não foi possível preparar a foto neste aparelho. Tente outra imagem.");
  }
  let bitmap;
  try {
    bitmap = await createBitmap(file);
  } catch {
    throw new Error("Não foi possível ler essa imagem. Tente outra foto.");
  }
  try {
    const side = Math.min(bitmap.width, bitmap.height);
    if (!side) throw new Error("Não foi possível ler essa imagem. Tente outra foto.");
    const canvas = doc.createElement("canvas");
    const ctx = canvas.getContext?.("2d");
    if (!ctx) {
      throw new Error("Não foi possível preparar a foto neste aparelho. Tente outra imagem.");
    }
    for (const target of AVATAR_SIDES) {
      canvas.width = canvas.height = target;
      ctx.drawImage(
        bitmap,
        (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side,
        0, 0, target, target,
      );
      for (const quality of AVATAR_QUALITIES) {
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", quality));
        // Sem WebP de verdade (encoder antigo devolve outro formato),
        // não adianta insistir: o bucket só aceita WebP.
        if (blob && blob.type && blob.type !== "image/webp") {
          throw new Error("Não foi possível preparar a foto neste aparelho. Tente outra imagem.");
        }
        if (blob && blob.size > 0 && blob.size <= AVATAR_MAX_BYTES) return blob;
      }
    }
    throw new Error("Não foi possível reduzir essa foto o suficiente. Tente outra imagem.");
  } finally {
    bitmap.close?.();
  }
}

export function createMoovAvatar({ url, publishableKey, getAccessToken, getUserId, fetchImpl, shrink = shrinkAvatar } = {}) {
  const base = String(url || "").replace(/\/$/, "");
  const doFetch = fetchImpl || ((...args) => fetch(...args));
  async function headers(extra = {}) {
    const token = await getAccessToken?.();
    if (!token) throw new Error("unauthenticated");
    return { apikey: publishableKey, Authorization: `Bearer ${token}`, ...extra };
  }
  return Object.freeze({
    publicUrl: (userId, version) => avatarPublicUrl(base, userId, version),
    async upload(file) {
      const problem = validateAvatarFile(file);
      if (problem) throw new Error(problem);
      const userId = await getUserId?.();
      const path = avatarPath(userId);
      if (!path) throw new Error("unauthenticated");
      const body = await shrink(file);
      // Última trava: só sobe a versão reduzida em WebP dentro do
      // teto — nunca o arquivo original, mesmo se a redução falhar.
      if (!body || body === file || body.type !== "image/webp"
          || !Number.isFinite(body.size) || body.size <= 0
          || body.size > AVATAR_MAX_BYTES) {
        throw new Error("Não foi possível reduzir essa foto o suficiente. Tente outra imagem.");
      }
      const response = await doFetch(`${base}/storage/v1/object/${AVATAR_BUCKET}/${path}`, {
        method: "POST", credentials: "omit", referrerPolicy: "no-referrer",
        headers: await headers({
          "Content-Type": "image/webp",
          "x-upsert": "true",
          // Cache longo no CDN; a URL leva ?v= novo a cada troca.
          "cache-control": "max-age=31536000",
        }),
        body,
      });
      if (!response.ok) throw new Error("Não foi possível enviar a foto.");
      return avatarPublicUrl(base, userId, Date.now());
    },
    async remove() {
      const userId = await getUserId?.();
      const path = avatarPath(userId);
      if (!path) throw new Error("unauthenticated");
      const response = await doFetch(`${base}/storage/v1/object/${AVATAR_BUCKET}/${path}`, {
        method: "DELETE", credentials: "omit", referrerPolicy: "no-referrer",
        headers: await headers(),
      });
      if (!response.ok && response.status !== 404) throw new Error("Não foi possível remover a foto.");
    },
  });
}
