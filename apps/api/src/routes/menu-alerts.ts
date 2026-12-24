import { createHmac, timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { menuAlerts, orders, stopMenuAlerts, stores, type Database } from "@citfood/db";
import { isStopRequest, menuAlertInputSchema, menuLine, menuOptInSchema, whatsappNumber } from "@citfood/shared";
import type { Config } from "../config.js";
import { dailyMenuOf } from "../services/daily-menu.js";
import { HttpError, parse, parseId } from "../services/http.js";

/** Só o que usamos do aviso da Meta; o resto é ignorado. */
const webhookSchema = z.object({
  entry: z.array(
    z.object({
      changes: z.array(
        z.object({
          value: z.object({
            messages: z
              .array(
                z.object({
                  from: z.string().optional(),
                  text: z.object({ body: z.string() }).optional(),
                  button: z.object({ text: z.string() }).optional(),
                }),
              )
              .optional(),
            user_preferences: z.array(z.object({ wa_id: z.string(), value: z.string() })).optional(),
          }),
        }),
      ),
    }),
  ),
});

export async function menuAlertRoutes(app: FastifyInstance, opts: { db: Database; config: Config }) {
  const { db, config } = opts;
  const auth = { preHandler: app.requireUser };
  const { WHATSAPP_APP_SECRET: secret, WHATSAPP_VERIFY_TOKEN: verifyToken } = config;
  /** Sem como receber o "SAIR", o envio não é oferecido a ninguém. */
  const available = !!secret && !!verifyToken;

  const ownStore = async (ownerId: string) => {
    const [store] = await db.select().from(stores).where(eq(stores.ownerId, ownerId));
    if (!store) throw new HttpError(404, "NO_STORE");
    return store;
  };

  app.get("/merchant/menu-alert", auth, async (req) => {
    const store = await ownStore(req.user!.id);
    const { groups, itemIds } = await dailyMenuOf(db, store);
    return {
      available,
      at: store.menuAlertAt,
      subscribers: await db.$count(menuAlerts, and(eq(menuAlerts.storeId, store.id), isNull(menuAlerts.revokedAt))),
      /** Cardápio de hoje, por grupo, para a loja compartilhar; vazio = ainda não publicado. */
      today: groups.flatMap((g) => {
        const line = menuLine([g], itemIds);
        return line ? [line] : [];
      }),
    };
  });

  app.put("/merchant/menu-alert", auth, async (req) => {
    const { at } = parse(menuAlertInputSchema, req.body);
    if (at !== null && !available) throw new HttpError(409, "WHATSAPP_UNAVAILABLE");
    const store = await ownStore(req.user!.id);
    await db.update(stores).set({ menuAlertAt: at, updatedAt: new Date() }).where(eq(stores.id, store.id));
    return { at };
  });

  /** Telefone do último pedido entregue nesta loja: a pessoa não digita um número, então não inscreve o de outra. */
  async function deliveredPhone(customerId: string, storeId: string) {
    const [last] = await db
      .select({ phone: orders.customerPhone })
      .from(orders)
      .where(and(eq(orders.customerId, customerId), eq(orders.storeId, storeId), eq(orders.status, "DELIVERED")))
      .orderBy(desc(orders.createdAt))
      .limit(1);
    return last ? whatsappNumber(last.phone) : null;
  }

  /** Lojas em que o cliente pode ligar ou desligar o aviso. */
  app.get("/me/menu-alerts", auth, async (req) => {
    const customerId = req.user!.id;
    const [delivered, mine] = await Promise.all([
      db
        .selectDistinctOn([orders.storeId], {
          storeId: orders.storeId,
          name: stores.name,
          slug: stores.slug,
          at: stores.menuAlertAt,
          phone: orders.customerPhone,
        })
        .from(orders)
        .innerJoin(stores, eq(stores.id, orders.storeId))
        .where(and(eq(orders.customerId, customerId), eq(orders.status, "DELIVERED"), eq(stores.status, "active")))
        .orderBy(orders.storeId, desc(orders.createdAt)),
      db.select().from(menuAlerts).where(and(eq(menuAlerts.customerId, customerId), isNull(menuAlerts.revokedAt))),
    ]);
    return {
      alerts: delivered.flatMap((d) => {
        const on = mine.find((m) => m.storeId === d.storeId);
        const phone = on?.phone ?? whatsappNumber(d.phone);
        // Quem já aceitou sempre consegue sair, mesmo se a loja desligou o envio.
        return phone && (on || (available && d.at !== null))
          ? [{ storeId: d.storeId, name: d.name, slug: d.slug, at: d.at, phone: phone.slice(2), on: !!on }]
          : [];
      }),
    };
  });

  app.put<{ Params: { storeId: string } }>("/me/menu-alerts/:storeId", auth, async (req) => {
    const { on } = parse(menuOptInSchema, req.body);
    const customerId = req.user!.id;
    const storeId = parseId(req.params.storeId);
    if (!on) {
      await db
        .update(menuAlerts)
        .set({ revokedAt: new Date() })
        .where(and(eq(menuAlerts.storeId, storeId), eq(menuAlerts.customerId, customerId), isNull(menuAlerts.revokedAt)));
      return { on };
    }
    const [store] = await db.select().from(stores).where(and(eq(stores.id, storeId), eq(stores.status, "active")));
    if (!store) throw new HttpError(404, "STORE_NOT_FOUND");
    if (!available || store.menuAlertAt === null) throw new HttpError(409, "WHATSAPP_UNAVAILABLE");
    const phone = await deliveredPhone(customerId, storeId);
    if (!phone) throw new HttpError(409, "NO_DELIVERED_ORDER");
    const consent = { phone, consentedAt: new Date(), revokedAt: null };
    await db
      .insert(menuAlerts)
      .values({ storeId, customerId, ...consent })
      .onConflictDoUpdate({ target: [menuAlerts.storeId, menuAlerts.customerId], set: consent });
    return { on };
  });

  if (!available) return;

  // A Meta confirma o endereço uma vez, com um GET.
  app.get<{ Querystring: Record<string, unknown> }>("/webhooks/whatsapp", async (req, reply) => {
    const q = req.query;
    if (q["hub.mode"] !== "subscribe" || q["hub.verify_token"] !== verifyToken) throw new HttpError(403, "FORBIDDEN");
    return reply.type("text/plain").send(String(q["hub.challenge"] ?? ""));
  });

  await app.register(async (hook) => {
    // A assinatura é sobre os bytes recebidos, então o corpo chega sem interpretar.
    hook.removeContentTypeParser("application/json");
    hook.addContentTypeParser("application/json", { parseAs: "buffer" }, (_req, body, done) => done(null, body));

    hook.post("/webhooks/whatsapp", async (req, reply) => {
      const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`);
      const given = Buffer.from(String(req.headers["x-hub-signature-256"] ?? ""));
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new HttpError(401, "BAD_SIGNATURE");
      let body: unknown = null;
      try {
        body = JSON.parse(raw.toString("utf8"));
      } catch {
        /* cai na validação abaixo */
      }
      const parsed = webhookSchema.safeParse(body);
      // Outros tipos de aviso são aceitos e ignorados, senão a Meta fica reenviando.
      for (const { value } of parsed.success ? parsed.data.entry.flatMap((e) => e.changes) : []) {
        for (const m of value.messages ?? [])
          if (m.from && isStopRequest(m.text?.body ?? m.button?.text ?? "")) await stopMenuAlerts(db, m.from);
        for (const p of value.user_preferences ?? []) if (p.value === "stop") await stopMenuAlerts(db, p.wa_id);
      }
      return reply.code(200).send({ ok: true });
    });
  });
}
