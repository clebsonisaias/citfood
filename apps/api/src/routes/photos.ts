import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, eq, isNull } from "drizzle-orm";
import { photos, products, stores, type Database } from "@citfood/db";
import { HttpError, parseId } from "../services/http.js";
import { processPhoto } from "../services/photos.js";

/** O app reduz a foto antes de enviar; a folga atende navegadores que não conseguem. */
const MAX_UPLOAD = 8 * 1024 * 1024;

const SIZES = {
  large: { column: photos.large, type: "image/jpeg" },
  thumb: { column: photos.thumb, type: "image/webp" },
} as const;

/** Fotos da loja e dos itens. Encapsulado: só estas rotas aceitam imagem no corpo. */
export async function photoRoutes(app: FastifyInstance, opts: { db: Database }) {
  const { db } = opts;
  app.addContentTypeParser(/^image\//, { parseAs: "buffer", bodyLimit: MAX_UPLOAD }, (_req, body, done) => done(null, body));

  // onRequest: quem não entrou na conta é recusado antes de o servidor receber o arquivo.
  const upload = {
    bodyLimit: MAX_UPLOAD,
    onRequest: app.requireUser,
    config: { rateLimit: { max: 40, timeWindow: "1 minute" } },
  };
  const owner = { onRequest: app.requireUser };

  async function ownStoreId(req: FastifyRequest): Promise<string> {
    const [store] = await db.select({ id: stores.id }).from(stores).where(eq(stores.ownerId, req.user!.id));
    if (!store) throw new HttpError(404, "NO_STORE");
    return store.id;
  }
  async function ownProduct(req: FastifyRequest, rawId: string) {
    const storeId = await ownStoreId(req);
    const productId = parseId(rawId);
    if (!(await db.$count(products, and(eq(products.id, productId), eq(products.storeId, storeId)))))
      throw new HttpError(404, "NOT_FOUND");
    return { storeId, productId };
  }

  async function save(body: unknown, target: { storeId: string; productId: string | null }) {
    if (!Buffer.isBuffer(body) || body.length === 0) throw new HttpError(422, "PHOTO_INVALID");
    const next = { ...(await processPhoto(body)), id: randomUUID(), createdAt: new Date() };
    await db
      .insert(photos)
      .values({ ...next, ...target })
      .onConflictDoUpdate({ target: [photos.storeId, photos.productId], set: next });
    return { photoId: next.id };
  }

  app.put("/merchant/store/photo", upload, async (req) => save(req.body, { storeId: await ownStoreId(req), productId: null }));

  app.delete("/merchant/store/photo", owner, async (req, reply) => {
    await db.delete(photos).where(and(eq(photos.storeId, await ownStoreId(req)), isNull(photos.productId)));
    return reply.code(204).send();
  });

  app.put<{ Params: { id: string } }>("/merchant/products/:id/photo", upload, async (req) =>
    save(req.body, await ownProduct(req, req.params.id)),
  );

  app.delete<{ Params: { id: string } }>("/merchant/products/:id/photo", owner, async (req, reply) => {
    const { productId } = await ownProduct(req, req.params.id);
    await db.delete(photos).where(eq(photos.productId, productId));
    return reply.code(204).send();
  });

  /** Público: são as fotos do cardápio. O id muda a cada troca, por isso o cache não vence. */
  app.get<{ Params: { id: string; size: string } }>("/photos/:id/:size", async (req, reply) => {
    const id = parseId(req.params.id);
    if (req.params.size !== "large" && req.params.size !== "thumb") throw new HttpError(404, "NOT_FOUND");
    const { column, type } = SIZES[req.params.size];
    const [photo] = await db.select({ data: column }).from(photos).where(eq(photos.id, id));
    if (!photo) throw new HttpError(404, "NOT_FOUND");
    return reply
      .header("content-type", type)
      .header("cache-control", "public, max-age=31536000, immutable")
      .header("cross-origin-resource-policy", "cross-origin")
      .send(photo.data);
  });
}
