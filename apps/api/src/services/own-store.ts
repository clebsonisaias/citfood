import type { FastifyRequest } from "fastify";
import { eq } from "drizzle-orm";
import { stores, type Database } from "@citfood/db";
import { HttpError } from "./http.js";
import type { StoreRow } from "./quote.js";

/** Loja do usuário logado (posse). */
export async function ownStoreOf(db: Database, req: FastifyRequest): Promise<StoreRow> {
  const [store] = await db.select().from(stores).where(eq(stores.ownerId, req.user!.id));
  if (!store) throw new HttpError(404, "NO_STORE");
  return store;
}
