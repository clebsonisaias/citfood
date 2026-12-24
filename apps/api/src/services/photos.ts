import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import sharp from "sharp";
import { photos, type Database } from "@citfood/db";
import { HttpError } from "./http.js";

// Memória previsível num servidor pequeno: sem cache e com uma linha de processamento por imagem.
sharp.cache(false);
sharp.concurrency(1);

const FORMATS = new Set(["jpeg", "png", "webp"]);
const MAX_PIXELS = 40_000_000;

/** Regrava a imagem do zero: confere que é mesmo uma foto, corrige a rotação e descarta os metadados (como o GPS). */
export async function processPhoto(input: Buffer) {
  try {
    const { format } = await sharp(input, { limitInputPixels: MAX_PIXELS }).metadata();
    if (!format || !FORMATS.has(format)) throw new Error("formato não aceito");
    const large = await sharp(input, { limitInputPixels: MAX_PIXELS })
      .rotate()
      .resize(1200, 1200, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 80, mozjpeg: true })
      .timeout({ seconds: 15 })
      .toBuffer();
    const thumb = await sharp(large).resize(320, 320, { fit: "cover" }).webp({ quality: 75 }).toBuffer();
    return { large, thumb };
  } catch {
    throw new HttpError(422, "PHOTO_INVALID");
  }
}

/** Foto de cada item da loja, por id do item. */
export async function productPhotos(db: Database, storeId: string): Promise<Map<string, string>> {
  const rows = await db
    .select({ id: photos.id, productId: photos.productId })
    .from(photos)
    .where(and(eq(photos.storeId, storeId), isNotNull(photos.productId)));
  return new Map(rows.map((r) => [r.productId!, r.id]));
}

/** Foto principal de cada loja, por id da loja. */
export async function storePhotos(db: Database, storeIds: string[]): Promise<Map<string, string>> {
  if (!storeIds.length) return new Map();
  const rows = await db
    .select({ id: photos.id, storeId: photos.storeId })
    .from(photos)
    .where(and(inArray(photos.storeId, storeIds), isNull(photos.productId)));
  return new Map(rows.map((r) => [r.storeId, r.id]));
}
