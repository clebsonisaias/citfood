import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { sessions, userRoles, users, type Database, type Tx } from "@citfood/db";
import type { PublicUser, Role } from "@citfood/shared";

export const SESSION_COOKIE = "cf_session";

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export async function createSession(db: Database | Tx, userId: string, ttlDays: number, userAgent?: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + ttlDays * 86_400_000);
  await db.insert(sessions).values({ tokenHash: hashToken(token), userId, expiresAt, userAgent: userAgent?.slice(0, 300) });
  return { token, expiresAt };
}

export async function deleteSession(db: Database, token: string) {
  await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}

/** Encerra todas as sessões da conta, em todos os aparelhos. */
export async function deleteUserSessions(db: Database | Tx, userId: string) {
  await db.delete(sessions).where(eq(sessions.userId, userId));
}

export async function loadUserBySession(db: Database, token: string): Promise<PublicUser | null> {
  const rows = await db
    .select({ id: users.id, name: users.name, email: users.email, phone: users.phone, status: users.status })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, new Date())))
    .limit(1);
  const u = rows[0];
  if (!u || u.status !== "active") return null;
  return { id: u.id, name: u.name, email: u.email, phone: u.phone, roles: await loadRoles(db, u.id) };
}

export async function loadRoles(db: Database, userId: string): Promise<Role[]> {
  const rows = await db.select({ role: userRoles.role }).from(userRoles).where(eq(userRoles.userId, userId));
  return rows.map((r) => r.role).sort();
}
