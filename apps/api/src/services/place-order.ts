import { and, count, eq, inArray, isNotNull, isNull, notExists, notInArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { hasDeliveredOrder, orderItems, orders, recordOrderEvent, stores, users, type Order, type Tx } from "@citfood/db";
import {
  MERCHANT_RESPONSE_MINUTES,
  TERMINAL_STATUSES,
  orderDeadline,
  phoneVariants,
  type CreateOrderInput,
  type PublicUser,
} from "@citfood/shared";
import { HttpError } from "./http.js";
import { spendReward, withReward } from "./loyalty.js";
import { ownAddress, quoteOrder, type OrderLine } from "./quote.js";

/** Pedidos em andamento por cliente: limita trote, já que dinheiro não exige pagamento antes. */
const MAX_OPEN_ORDERS = 3;
/** Quem nunca recebeu um pedido faz um de cada vez (D-032). */
const MAX_OPEN_ORDERS_NEW = 1;
/** Pedidos sem resposta de contas novas que uma loja acumula: contém uma enxurrada de contas falsas. */
const MAX_UNANSWERED_NEW = 10;
/** O mesmo para agendados, contados à parte: eles esperam resposta por horas, inclusive com a loja fechada. */
const MAX_UNANSWERED_NEW_SCHEDULED = 30;
export const FINISHED = [...TERMINAL_STATUSES];

export type OrderDraft = Omit<CreateOrderInput, "items"> & { items: OrderLine[]; groupName?: string | null };

/** Único caminho para criar um pedido: agora, agendado, do plano semanal ou de empresa. */
export async function placeOrder(tx: Tx, user: PublicUser, input: OrderDraft): Promise<{ order: Order; created: boolean }> {
  // A trava na loja ordena os números dos pedidos e a venda das porções; a do cliente faz valer o limite e o reenvio.
  const [store] = await tx.select().from(stores).where(eq(stores.id, input.storeId)).for("update");
  await tx.select({ id: users.id }).from(users).where(eq(users.id, user.id)).for("update");

  const [repeated] = await tx
    .select()
    .from(orders)
    .where(and(eq(orders.customerId, user.id), eq(orders.idempotencyKey, input.idempotencyKey)));
  if (repeated) return { order: repeated, created: false };

  const known = await hasDeliveredOrder(tx, user.id);
  const mine = and(eq(orders.customerId, user.id), notInArray(orders.status, FINISHED));
  if (!known && (await tx.$count(orders, mine)) >= MAX_OPEN_ORDERS_NEW) throw new HttpError(409, "FIRST_ORDER_OPEN");
  // Quem tem histórico pode deixar as marmitas do plano montadas: elas já são limitadas a uma por dia do plano.
  if (!(known && input.planId)) {
    if ((await tx.$count(orders, and(mine, isNull(orders.planId)))) >= MAX_OPEN_ORDERS) throw new HttpError(409, "TOO_MANY_OPEN_ORDERS");
    const phones = phoneVariants(input.phone);
    // Contas diferentes com o mesmo telefone dividem o limite; a trava faz valer com envios simultâneos.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${phones[0]!}, 0))`);
    const samePhone = await tx.$count(
      orders,
      and(inArray(orders.customerPhone, phones), notInArray(orders.status, FINISHED), known ? isNull(orders.planId) : undefined),
    );
    if (samePhone >= MAX_OPEN_ORDERS) throw new HttpError(409, "TOO_MANY_OPEN_ORDERS");
  }
  if (!known) {
    const past = alias(orders, "past");
    const received = tx
      .select({ id: past.id })
      .from(past)
      .where(and(eq(past.customerId, orders.customerId), eq(past.status, "DELIVERED")));
    const [waiting] = await tx
      .select({ n: count() })
      .from(orders)
      .where(
        and(
          eq(orders.storeId, input.storeId),
          eq(orders.status, "PLACED"),
          input.scheduledFor ? isNotNull(orders.scheduledFor) : isNull(orders.scheduledFor),
          notExists(received),
        ),
      );
    if (waiting!.n >= (input.scheduledFor ? MAX_UNANSWERED_NEW_SCHEDULED : MAX_UNANSWERED_NEW)) throw new HttpError(409, "STORE_BUSY");
  }

  const address = await ownAddress(tx, user.id, input.addressId);
  const quote = await withReward(tx, user.id, input, await quoteOrder(tx, store, address, input.items, { ...input, userId: user.id }));
  if (quote.total !== input.expectedTotal) throw new HttpError(409, "PRICE_CHANGED", { quote });
  if (input.changeFor && input.changeFor < quote.total) throw new HttpError(400, "CHANGE_TOO_LOW", { total: quote.total });

  const [numbered] = await tx
    .update(stores)
    .set({ lastOrderNumber: sql`${stores.lastOrderNumber} + 1` })
    .where(eq(stores.id, store!.id))
    .returning({ number: stores.lastOrderNumber });
  await tx.update(users).set({ phone: input.phone, updatedAt: new Date() }).where(eq(users.id, user.id));

  const soon = new Date(Date.now() + MERCHANT_RESPONSE_MINUTES * 60_000);
  // Agendado: a loja pode estar fechada agora, então responde até o prazo dos pedidos daquele horário.
  const deadline = quote.scheduledFor && orderDeadline(quote.scheduledFor, store!.scheduling!.leadMinutes);
  const { street, number, complement, neighborhood, city, state, zip } = address;
  const [row] = await tx
    .insert(orders)
    .values({
      storeId: store!.id,
      customerId: user.id,
      number: numbered!.number,
      status: "PLACED", // dinheiro na entrega não passa por PENDING_PAYMENT
      customerName: user.name,
      customerPhone: input.phone,
      address: { street, number, complement, neighborhood, city, state, zip },
      lat: address.lat,
      lng: address.lng,
      locationVerified: address.locationVerified,
      distanceM: quote.distanceM,
      subtotal: quote.subtotal,
      deliveryFee: quote.deliveryFee,
      discount: quote.discount,
      total: quote.total,
      commissionBps: store!.commissionBps,
      paymentMethod: "cash",
      changeFor: input.changeFor ?? null,
      etaMinutes: store!.etaMinutes,
      respondBy: deadline && deadline > soon ? deadline : soon,
      scheduledFor: quote.scheduledFor,
      menuDay: quote.menuDay,
      planId: input.planId ?? null,
      groupName: input.groupName ?? null,
      idempotencyKey: input.idempotencyKey,
    })
    .returning();
  await tx.insert(orderItems).values(quote.lines.map((l, position) => ({ ...l, orderId: row!.id, position })));
  if (quote.reward && quote.discount) await spendReward(tx, quote.reward.id, row!.id);
  await recordOrderEvent(tx, row!, { from: null, to: "PLACED", actor: "customer", actorUserId: user.id });
  return { order: row!, created: true };
}
