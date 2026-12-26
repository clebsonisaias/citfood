import { inArray, lt } from "drizzle-orm";
import { GIG_RETENTION_DAYS } from "@citfood/shared";
import type { Database } from "./client.js";
import { gigApplications, gigs } from "./schema.js";

/** Apaga nome e telefone de quem se candidatou a diárias que terminaram há mais de 90 dias. */
export async function purgeGigApplications(db: Database, now = new Date()): Promise<number> {
  const limit = new Date(now.getTime() - GIG_RETENTION_DAYS * 86_400_000);
  const old = db.select({ id: gigs.id }).from(gigs).where(lt(gigs.endsAt, limit));
  return (await db.delete(gigApplications).where(inArray(gigApplications.gigId, old)).returning({ id: gigApplications.id })).length;
}
