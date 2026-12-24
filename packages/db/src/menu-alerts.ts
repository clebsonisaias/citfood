import { and, asc, eq, gte, inArray, isNotNull, isNull } from "drizzle-orm";
import { MENU_ALERT_WINDOW, localWeekMinute, menuDay, menuLine, storeTimeZone, whatsappForms } from "@citfood/shared";
import type { Database } from "./client.js";
import { dailyMenus, mealGroups, menuAlertSends, menuAlerts, stores, users } from "./schema.js";

export interface MenuAlertMessage {
  to: string;
  customerName: string;
  storeName: string;
  storeSlug: string;
  menu: string;
}
/**
 * `failed`: esta pessoa não recebe hoje. `stopped`: ela bloqueou mensagens de marketing.
 * `retry`: com certeza não saiu e o problema é geral (credencial, limite); tenta de novo na próxima rodada.
 */
export type SendResult = { status: "sent" } | { status: "failed" | "stopped" | "retry"; error: string };
export type SendMenuAlert = (m: MenuAlertMessage) => Promise<SendResult>;

const BATCH = 20;
const DAY_MS = 86_400_000;

/**
 * Envia o cardápio de hoje a quem aceitou, a partir do horário de cada loja. Só sai se o cardápio foi publicado.
 * `maxPerDay` soma todas as lojas em 24 horas: cada mensagem é cobrada.
 */
export async function sendMenuAlerts(
  db: Database,
  send: SendMenuAlert,
  { maxPerDay, now = new Date() }: { maxPerDay: number; now?: Date },
): Promise<number> {
  let budget = maxPerDay - (await db.$count(menuAlertSends, gte(menuAlertSends.createdAt, new Date(now.getTime() - DAY_MS))));
  let handled = 0;
  const due = await db.select().from(stores).where(and(eq(stores.status, "active"), isNotNull(stores.menuAlertAt)));
  for (const store of due) {
    if (budget <= 0) break;
    const timeZone = storeTimeZone(store.state);
    const minute = localWeekMinute(now, timeZone) % 1440;
    if (minute < store.menuAlertAt! || minute >= store.menuAlertAt! + MENU_ALERT_WINDOW) continue;
    const day = menuDay(now, timeZone);
    const [published] = await db
      .select({ itemIds: dailyMenus.itemIds })
      .from(dailyMenus)
      .where(and(eq(dailyMenus.storeId, store.id), eq(dailyMenus.day, day)));
    if (!published) continue;
    const groups = await db.select().from(mealGroups).where(eq(mealGroups.storeId, store.id)).orderBy(asc(mealGroups.createdAt));
    const menu = menuLine(groups, new Set(published.itemIds));
    if (!menu) continue;

    const people = await db
      .select({ customerId: menuAlerts.customerId, phone: menuAlerts.phone, name: users.name })
      .from(menuAlerts)
      .innerJoin(users, eq(users.id, menuAlerts.customerId))
      .leftJoin(
        menuAlertSends,
        and(
          eq(menuAlertSends.storeId, menuAlerts.storeId),
          eq(menuAlertSends.customerId, menuAlerts.customerId),
          eq(menuAlertSends.day, day),
        ),
      )
      .where(
        and(
          eq(menuAlerts.storeId, store.id),
          isNull(menuAlerts.revokedAt),
          eq(users.status, "active"),
          isNull(menuAlertSends.customerId),
        ),
      )
      .orderBy(asc(menuAlerts.consentedAt))
      .limit(Math.min(BATCH, budget));

    for (const p of people) {
      const [claimed] = await db
        .insert(menuAlertSends)
        .values({ storeId: store.id, customerId: p.customerId, day, createdAt: now })
        .onConflictDoNothing()
        .returning();
      if (!claimed) continue; // outro processo pegou
      const row = and(
        eq(menuAlertSends.storeId, store.id),
        eq(menuAlertSends.customerId, p.customerId),
        eq(menuAlertSends.day, day),
      );
      const result = await send({ to: p.phone, customerName: p.name, storeName: store.name, storeSlug: store.slug, menu }).catch(
        // Sem resposta, não dá para saber se saiu: não repete.
        (e: unknown): SendResult => ({ status: "failed", error: (e as Error).message }),
      );
      if (result.status === "retry") {
        await db.delete(menuAlertSends).where(row);
        throw new Error(result.error);
      }
      budget--;
      handled++;
      await db
        .update(menuAlertSends)
        .set(result.status === "sent" ? { status: "sent" } : { status: "failed", error: result.error.slice(0, 300) })
        .where(row);
      if (result.status === "stopped") await stopMenuAlerts(db, p.phone);
    }
  }
  return handled;
}

/** A pessoa pediu para sair pelo WhatsApp: vale para todas as lojas, porque o número que envia é um só. */
export async function stopMenuAlerts(db: Database, number: string): Promise<void> {
  await db
    .update(menuAlerts)
    .set({ revokedAt: new Date() })
    .where(and(inArray(menuAlerts.phone, whatsappForms(number)), isNull(menuAlerts.revokedAt)));
}
