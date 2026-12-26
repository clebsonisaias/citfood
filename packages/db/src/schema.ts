import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import {
  CALL_KINDS,
  DINING_METHODS,
  GIG_APPLICATION_STATUSES,
  GIG_CONTRACTS,
  ORDER_STATUSES,
  ROUND_STATUSES,
  SPOT_KINDS,
  STAFF_ROLES,
  STORE_STATUSES,
  type AddressSnapshot,
  type DiningMethod,
  type GigRole,
  type LateLimits,
  type LoyaltyProgram,
  type MealRule,
  type MenuOption,
  type NeighborhoodFee,
  type OptionGroup,
  type Portions,
  type PricedLine,
  type Scheduling,
  type Shift,
} from "@citfood/shared";

export const roleEnum = pgEnum("role", ["customer", "merchant", "courier", "admin"]);
export const userStatusEnum = pgEnum("user_status", ["active", "blocked"]);

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    phone: text("phone"),
    passwordHash: text("password_hash"),
    status: userStatusEnum("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("users_email_lower_uq").on(sql`lower(${t.email})`)],
);

export const userRoles = pgTable(
  "user_roles",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: roleEnum("role").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.role] })],
);

/** Sessões: guardamos só o hash SHA-256 do token; o token em si fica apenas no cookie httpOnly. */
export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tokenHash: text("token_hash").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    userAgent: text("user_agent"),
  },
  (t) => [uniqueIndex("sessions_token_hash_uq").on(t.tokenHash), index("sessions_user_idx").on(t.userId)],
);

/** Outbox transacional: eventos de domínio gravados na mesma transação da mudança de estado. */
export const outbox = pgTable(
  "outbox",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    topic: text("topic").notNull(),
    payload: text("payload").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
  },
  (t) => [index("outbox_unpublished_idx").on(t.createdAt).where(sql`${t.publishedAt} is null`)],
);

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

const addressColumns = () => ({
  street: text("street").notNull(),
  number: text("number").notNull(),
  complement: text("complement"),
  neighborhood: text("neighborhood").notNull(),
  city: text("city").notNull(),
  state: text("state").notNull(),
  zip: text("zip").notNull(),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
});

export const addresses = pgTable(
  "addresses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    ...addressColumns(),
    /** O mapa confirmou o endereço escrito. Falso = só há a posição do aparelho. */
    locationVerified: boolean("location_verified").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("addresses_user_idx").on(t.userId)],
);

export const storeStatusEnum = pgEnum("store_status", STORE_STATUSES);

export const stores = pgTable(
  "stores",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Uma loja por conta no MVP. */
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    description: text("description"),
    category: text("category").notNull(),
    phone: text("phone").notNull(),
    document: text("document").notNull(),
    ...addressColumns(),
    status: storeStatusEnum("status").notNull().default("pending"),
    /** Último uso do botão abrir/fechar. Com horários, só vale até `manualUntil`: use sempre `openStatus`. */
    isOpen: boolean("is_open").notNull().default(false),
    hours: jsonb("hours").$type<Shift[]>(),
    manualUntil: timestamp("manual_until", { withTimezone: true }),
    minOrder: integer("min_order").notNull().default(0),
    /** Tempo médio do pedido aceito até a entrega. */
    etaMinutes: integer("eta_minutes").notNull().default(40),
    feeBaseKm: doublePrecision("fee_base_km").notNull(),
    feeBase: integer("fee_base").notNull(),
    feePerKm: integer("fee_per_km").notNull(),
    maxKm: doublePrecision("max_km").notNull(),
    neighborhoodFees: jsonb("neighborhood_fees").$type<NeighborhoodFee[]>().notNull().default([]),
    /** Limites do alerta de atraso; null = padrão. */
    lateLimits: jsonb("late_limits").$type<LateLimits>(),
    /** Entrega agendada, plano semanal e pedido de empresa (D-040); null = a loja não agenda. */
    scheduling: jsonb("scheduling").$type<Scheduling>(),
    /** Cartão fidelidade; null = desligado (D-051). */
    loyalty: jsonb("loyalty").$type<LoyaltyProgram>(),
    /** Horário do cardápio do dia no WhatsApp, em minutos desde a meia-noite; null = não envia (D-053). */
    menuAlertAt: integer("menu_alert_at"),
    commissionBps: integer("commission_bps").notNull().default(0),
    /** Número do último pedido da loja (sequência por loja). */
    lastOrderNumber: integer("last_order_number").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("stores_slug_uq").on(t.slug),
    uniqueIndex("stores_owner_uq").on(t.ownerId),
    index("stores_status_idx").on(t.status),
    check("stores_money_ck", sql`${t.minOrder} >= 0 and ${t.feeBase} >= 0 and ${t.feePerKm} >= 0`),
  ],
);

export const menuCategories = pgTable(
  "menu_categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    storeId: uuid("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("menu_categories_store_idx").on(t.storeId)],
);

export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    storeId: uuid("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => menuCategories.id),
    name: text("name").notNull(),
    description: text("description"),
    price: integer("price").notNull(),
    available: boolean("available").notNull().default(true),
    /** Grupos de adicionais (D-013): editados sempre junto com o item, por isso ficam na mesma linha. */
    optionGroups: jsonb("option_groups").$type<OptionGroup[]>().notNull().default([]),
    /** Preenchido só em marmitas (D-030): quantos itens de cada grupo do cardápio do dia ela leva. */
    mealRules: jsonb("meal_rules").$type<MealRule[]>().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("products_store_idx").on(t.storeId),
    index("products_category_idx").on(t.categoryId),
    check("products_price_ck", sql`${t.price} >= 0`),
  ],
);

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

/**
 * Fotos da loja (`productId` nulo) e dos itens, uma de cada (D-060). Ficam no banco para entrar no mesmo backup e
 * sobreviver a cada publicação. Trocar a foto troca o `id`, então o endereço dela pode ficar em cache para sempre.
 */
export const photos = pgTable(
  "photos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    storeId: uuid("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    productId: uuid("product_id").references(() => products.id, { onDelete: "cascade" }),
    /** JPEG de até 1200 px, também usado na prévia do link em redes sociais. */
    large: bytea("large").notNull(),
    /** WebP quadrado de 320 px, para as listas. */
    thumb: bytea("thumb").notNull(),
    createdAt: createdAt(),
  },
  (t) => [unique("photos_owner_uq").on(t.storeId, t.productId).nullsNotDistinct(), index("photos_product_idx").on(t.productId)],
);

/** Comidas que a loja serve na marmita, por grupo ("Feijão": preto, carioca, branco). */
export const mealGroups = pgTable(
  "meal_groups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    storeId: uuid("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    options: jsonb("options").$type<MenuOption[]>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("meal_groups_store_idx").on(t.storeId)],
);

/** O que sai em cada dia. Sem linha para o dia, as marmitas ficam indisponíveis. */
export const dailyMenus = pgTable(
  "daily_menus",
  {
    storeId: uuid("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    itemIds: jsonb("item_ids").$type<string[]>().notNull(),
    /** Total de porções do dia por comida; ausente = sem limite. O que já saiu vem dos pedidos (D-041). */
    portions: jsonb("portions").$type<Portions>().notNull().default({}),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.day] })],
);

/**
 * Plano semanal (D-042): dias combinados e preço travado. Cada dia vira um pedido agendado quando o cliente monta a
 * marmita; o pagamento é na entrega de cada uma.
 */
export const mealPlans = pgTable(
  "meal_plans",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    storeId: uuid("store_id")
      .notNull()
      .references(() => stores.id),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => users.id),
    productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
    productName: text("product_name").notNull(),
    /** Preço de cada marmita já com o desconto; adicionais são somados na montagem. */
    unitPrice: integer("unit_price").notNull(),
    fullPrice: integer("full_price").notNull(),
    days: jsonb("days").$type<string[]>().notNull(),
    lastDay: date("last_day").notNull(),
    /** Horário preferido, em minutos desde a meia-noite. */
    minute: integer("minute").notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("meal_plans_store_idx").on(t.storeId, t.lastDay), index("meal_plans_customer_idx").on(t.customerId, t.lastDay)],
);

export const orderStatusEnum = pgEnum("order_status", ORDER_STATUSES);
export const paymentMethodEnum = pgEnum("payment_method", ["cash"]);

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    storeId: uuid("store_id")
      .notNull()
      .references(() => stores.id),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => users.id),
    number: integer("number").notNull(),
    status: orderStatusEnum("status").notNull(),
    customerName: text("customer_name").notNull(),
    customerPhone: text("customer_phone").notNull(),
    address: jsonb("address").$type<AddressSnapshot>().notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    locationVerified: boolean("location_verified").notNull().default(false),
    distanceM: integer("distance_m").notNull(),
    subtotal: integer("subtotal").notNull(),
    deliveryFee: integer("delivery_fee").notNull(),
    /** Desconto do prêmio de fidelidade, pago pela loja. */
    discount: integer("discount").notNull().default(0),
    total: integer("total").notNull(),
    commissionBps: integer("commission_bps").notNull(),
    paymentMethod: paymentMethodEnum("payment_method").notNull(),
    changeFor: integer("change_for"),
    etaMinutes: integer("eta_minutes").notNull(),
    /** Sem resposta da loja até aqui, o pedido é recusado pelo sistema. */
    respondBy: timestamp("respond_by", { withTimezone: true }).notNull(),
    /** Início da janela de entrega; null = o quanto antes. */
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }),
    /** Dia do cardápio usado: soma as porções vendidas e o que a cozinha prepara. */
    menuDay: date("menu_day"),
    planId: uuid("plan_id").references(() => mealPlans.id),
    /** Nome da empresa, em pedido feito por várias pessoas. */
    groupName: text("group_name"),
    cancelReason: text("cancel_reason"),
    idempotencyKey: uuid("idempotency_key").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("orders_store_number_uq").on(t.storeId, t.number),
    uniqueIndex("orders_idempotency_uq").on(t.customerId, t.idempotencyKey),
    index("orders_customer_idx").on(t.customerId, t.createdAt),
    index("orders_store_idx").on(t.storeId, t.createdAt),
    index("orders_phone_idx").on(t.customerPhone),
    index("orders_menu_day_idx").on(t.storeId, t.menuDay),
    /** Uma marmita por dia do plano; recusada ou cancelada, o dia pode ser montado de novo. */
    uniqueIndex("orders_plan_day_uq")
      .on(t.planId, t.menuDay)
      .where(sql`${t.planId} is not null and ${t.status} not in ('REJECTED', 'CANCELLED', 'EXPIRED')`),
    index("orders_unanswered_idx").on(t.respondBy).where(sql`${t.status} = 'PLACED'`),
    check("orders_total_ck", sql`${t.total} = ${t.subtotal} + ${t.deliveryFee} - ${t.discount}`),
    check("orders_discount_ck", sql`${t.discount} >= 0 and ${t.discount} <= ${t.subtotal}`),
    check("orders_change_ck", sql`${t.changeFor} is null or ${t.changeFor} >= ${t.total}`),
  ],
);

/** Cópia do item no momento da compra: mudar o cardápio não altera pedidos antigos. */
export const orderItems = pgTable(
  "order_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
    position: integer("position").notNull(),
    name: text("name").notNull(),
    quantity: integer("quantity").notNull(),
    unitPrice: integer("unit_price").notNull(),
    total: integer("total").notNull(),
    options: jsonb("options").$type<PricedLine["options"]>().notNull(),
    /** Comidas da marmita, pelo id do cardápio do dia: cada unidade gasta uma porção de cada. */
    foodIds: jsonb("food_ids").$type<string[]>().notNull().default([]),
    notes: text("notes"),
    /** De quem é a marmita, em pedido de empresa. */
    person: text("person"),
  },
  (t) => [index("order_items_order_idx").on(t.orderId)],
);

export const groupStatusEnum = pgEnum("group_status", ["open", "sent", "cancelled"]);

/** Pedido de empresa (D-043): cada pessoa monta a sua pelo link, e o organizador envia tudo num pedido só. */
export const groupOrders = pgTable(
  "group_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Segredo do link: quem tem o link pode incluir uma marmita. */
    token: text("token").notNull(),
    storeId: uuid("store_id")
      .notNull()
      .references(() => stores.id),
    organizerId: uuid("organizer_id")
      .notNull()
      .references(() => users.id),
    title: text("title").notNull(),
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }).notNull(),
    menuDay: date("menu_day").notNull(),
    status: groupStatusEnum("status").notNull().default("open"),
    orderId: uuid("order_id").references(() => orders.id),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("group_orders_token_uq").on(t.token), index("group_orders_organizer_idx").on(t.organizerId, t.scheduledFor)],
);

export const groupEntries = pgTable(
  "group_entries",
  {
    /** Também é a chave de quem incluiu: só essa pessoa e o organizador conhecem. */
    id: uuid("id").primaryKey().defaultRandom(),
    groupId: uuid("group_id")
      .notNull()
      .references(() => groupOrders.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    productName: text("product_name").notNull(),
    quantity: integer("quantity").notNull(),
    optionIds: jsonb("option_ids").$type<string[]>().notNull(),
    optionNames: jsonb("option_names").$type<string[]>().notNull(),
    notes: text("notes"),
    createdAt: createdAt(),
  },
  (t) => [index("group_entries_group_idx").on(t.groupId, t.createdAt)],
);

export const orderEvents = pgTable(
  "order_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    from: orderStatusEnum("from_status"),
    to: orderStatusEnum("to_status").notNull(),
    actor: text("actor").notNull(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    reason: text("reason"),
    createdAt: createdAt(),
  },
  (t) => [index("order_events_order_idx").on(t.orderId, t.createdAt)],
);

const storeAndCustomer = () => ({
  storeId: uuid("store_id")
    .notNull()
    .references(() => stores.id, { onDelete: "cascade" }),
  customerId: uuid("customer_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
});

/** Pedidos entregues que contam para o próximo prêmio do cliente em cada loja. */
export const loyaltyCards = pgTable(
  "loyalty_cards",
  { ...storeAndCustomer(), stamps: integer("stamps").notNull().default(0), updatedAt: updatedAt() },
  (t) => [primaryKey({ columns: [t.storeId, t.customerId] }), index("loyalty_cards_customer_idx").on(t.customerId)],
);

/** Prêmios ganhos. O valor é o do momento em que o cartão foi completado: mudar o programa não altera a promessa. */
export const loyaltyRewards = pgTable(
  "loyalty_rewards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ...storeAndCustomer(),
    value: integer("value").notNull(),
    earnedOrderId: uuid("earned_order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    /** Pedido que usou o prêmio; volta a null se ele for recusado ou cancelado. */
    usedOrderId: uuid("used_order_id").references(() => orders.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("loyalty_rewards_earned_uq").on(t.earnedOrderId),
    uniqueIndex("loyalty_rewards_used_uq").on(t.usedOrderId),
    index("loyalty_rewards_customer_idx").on(t.customerId, t.storeId),
    check("loyalty_rewards_value_ck", sql`${t.value} > 0`),
  ],
);

/** Quem aceitou receber o cardápio do dia de uma loja. A linha fica depois da saída, como registro do aceite. */
export const menuAlerts = pgTable(
  "menu_alerts",
  {
    ...storeAndCustomer(),
    /** Formato do WhatsApp (55 + DDD + número), vindo de um pedido entregue. */
    phone: text("phone").notNull(),
    consentedAt: timestamp("consented_at", { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.storeId, t.customerId] }),
    index("menu_alerts_customer_idx").on(t.customerId),
    index("menu_alerts_phone_idx").on(t.phone),
  ],
);

/** Um envio por pessoa, loja e dia. A linha é gravada antes de enviar, para uma queda não gerar mensagem repetida. */
export const menuAlertSends = pgTable(
  "menu_alert_sends",
  {
    ...storeAndCustomer(),
    day: date("day").notNull(),
    status: text("status").$type<"sending" | "sent" | "failed">().notNull().default("sending"),
    error: text("error"),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.customerId, t.day] }), index("menu_alert_sends_created_idx").on(t.createdAt)],
);

const ofStore = () =>
  uuid("store_id")
    .notNull()
    .references(() => stores.id, { onDelete: "cascade" });
const byUser = (column: string) => uuid(column).references(() => users.id, { onDelete: "set null" });

/** Atendimento no salão (D-070). Sem linha, a loja só faz entrega. */
export const diningSettings = pgTable(
  "dining_settings",
  {
    storeId: ofStore().primaryKey(),
    enabled: boolean("enabled").notNull().default(true),
    /** O que o garçom pode receber na mesa; vazio = manda para o caixa. */
    waiterMethods: jsonb("waiter_methods").$type<DiningMethod[]>().notNull().default([]),
    serviceBps: integer("service_bps").notNull().default(0),
    /** Chave da central dos botões de mesa: só o SHA-256. */
    buttonKeyHash: text("button_key_hash"),
    buttonsSeenAt: timestamp("buttons_seen_at", { withTimezone: true }),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("dining_settings_button_key_uq").on(t.buttonKeyHash)],
);

export const staffRoleEnum = pgEnum("staff_role", STAFF_ROLES);

/** Garçons e caixas. Cada um entra com a própria conta, depois de aceitar o convite. */
export const diningStaff = pgTable(
  "dining_staff",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    storeId: ofStore(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    role: staffRoleEnum("role").notNull(),
    /** SHA-256 do convite; vale uma vez e some ao ser aceito. */
    inviteHash: text("invite_hash"),
    inviteExpiresAt: timestamp("invite_expires_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("dining_staff_user_uq").on(t.storeId, t.userId),
    uniqueIndex("dining_staff_invite_uq").on(t.inviteHash),
    index("dining_staff_user_idx").on(t.userId),
  ],
);

export const spotKindEnum = pgEnum("spot_kind", SPOT_KINDS);

/** Mesas e comandas numeradas. */
export const diningSpots = pgTable(
  "dining_spots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    storeId: ofStore(),
    kind: spotKindEnum("kind").notNull(),
    name: text("name").notNull(),
    /** Vai no QR code da mesa e só serve para chamar o garçom. */
    token: text("token").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("dining_spots_token_uq").on(t.token), uniqueIndex("dining_spots_name_uq").on(t.storeId, t.kind, t.name)],
);

/** Botões que já deram sinal. Sem mesa, estão esperando a loja dizer onde ficam. */
export const diningButtons = pgTable(
  "dining_buttons",
  {
    storeId: ofStore(),
    /** Identificação que a central informa. */
    buttonId: text("button_id").notNull(),
    spotId: uuid("spot_id").references(() => diningSpots.id, { onDelete: "set null" }),
    battery: integer("battery"),
    seenAt: timestamp("seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.buttonId] })],
);

export const tabStatusEnum = pgEnum("tab_status", ["open", "closed"]);

/** Conta de uma mesa ou comanda. Os totais são calculados enquanto aberta e gravados no fechamento. */
export const tabs = pgTable(
  "tabs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    storeId: ofStore(),
    /** Fica nulo se a mesa for apagada depois; `spotName` guarda como ela se chamava. */
    spotId: uuid("spot_id").references(() => diningSpots.id, { onDelete: "set null" }),
    spotKind: spotKindEnum("spot_kind").notNull(),
    spotName: text("spot_name").notNull(),
    note: text("note"),
    status: tabStatusEnum("status").notNull().default("open"),
    serviceBps: integer("service_bps").notNull(),
    billRequestedAt: timestamp("bill_requested_at", { withTimezone: true }),
    subtotal: integer("subtotal").notNull().default(0),
    service: integer("service").notNull().default(0),
    openedBy: byUser("opened_by"),
    openedByName: text("opened_by_name").notNull(),
    createdAt: createdAt(),
    closedBy: byUser("closed_by"),
    closedAt: timestamp("closed_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("tabs_open_spot_uq").on(t.spotId).where(sql`${t.status} = 'open'`),
    index("tabs_store_idx").on(t.storeId, t.status, t.closedAt),
  ],
);

export const roundStatusEnum = pgEnum("round_status", ROUND_STATUSES);

/** Cada envio do garçom para a cozinha. */
export const tabRounds = pgTable(
  "tab_rounds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    storeId: ofStore(),
    tabId: uuid("tab_id")
      .notNull()
      .references(() => tabs.id, { onDelete: "cascade" }),
    status: roundStatusEnum("status").notNull().default("sent"),
    /** Dia do cardápio, para descontar as porções da marmita. */
    menuDay: date("menu_day").notNull(),
    sentBy: byUser("sent_by"),
    sentByName: text("sent_by_name").notNull(),
    idempotencyKey: uuid("idempotency_key").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("tab_rounds_idempotency_uq").on(t.tabId, t.idempotencyKey),
    index("tab_rounds_tab_idx").on(t.tabId),
    index("tab_rounds_kitchen_idx").on(t.storeId, t.createdAt).where(sql`${t.status} <> 'served'`),
    index("tab_rounds_menu_day_idx").on(t.storeId, t.menuDay),
  ],
);

export const tabItems = pgTable(
  "tab_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    roundId: uuid("round_id")
      .notNull()
      .references(() => tabRounds.id, { onDelete: "cascade" }),
    productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
    position: integer("position").notNull(),
    name: text("name").notNull(),
    quantity: integer("quantity").notNull(),
    unitPrice: integer("unit_price").notNull(),
    total: integer("total").notNull(),
    options: jsonb("options").$type<PricedLine["options"]>().notNull(),
    foodIds: jsonb("food_ids").$type<string[]>().notNull().default([]),
    notes: text("notes"),
    /** O item cancelado continua na conta, riscado, com quem tirou e por quê. */
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelledByName: text("cancelled_by_name"),
    cancelReason: text("cancel_reason"),
  },
  (t) => [index("tab_items_round_idx").on(t.roundId)],
);

export const diningMethodEnum = pgEnum("dining_method", DINING_METHODS);

/** Pagamentos registrados. Uma conta pode ser dividida em vários. */
export const tabPayments = pgTable(
  "tab_payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tabId: uuid("tab_id")
      .notNull()
      .references(() => tabs.id, { onDelete: "cascade" }),
    method: diningMethodEnum("method").notNull(),
    amount: integer("amount").notNull(),
    received: integer("received"),
    takenBy: byUser("taken_by"),
    takenByName: text("taken_by_name").notNull(),
    idempotencyKey: uuid("idempotency_key").notNull(),
    createdAt: createdAt(),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedByName: text("voided_by_name"),
    voidReason: text("void_reason"),
  },
  (t) => [
    uniqueIndex("tab_payments_idempotency_uq").on(t.tabId, t.idempotencyKey),
    check("tab_payments_amount_ck", sql`${t.amount} > 0`),
  ],
);

export const callKindEnum = pgEnum("call_kind", CALL_KINDS);

/** Chamados do garçom, pelo QR code ou pelo botão. Fica aberto até alguém atender. */
export const diningCalls = pgTable(
  "dining_calls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    storeId: ofStore(),
    spotId: uuid("spot_id")
      .notNull()
      .references(() => diningSpots.id, { onDelete: "cascade" }),
    kind: callKindEnum("kind").notNull(),
    source: text("source").$type<"qr" | "button">().notNull(),
    /** Vezes que apertaram enquanto esperavam. */
    presses: integer("presses").notNull().default(1),
    createdAt: createdAt(),
    answeredAt: timestamp("answered_at", { withTimezone: true }),
    answeredByName: text("answered_by_name"),
  },
  (t) => [
    uniqueIndex("dining_calls_open_uq").on(t.spotId).where(sql`${t.answeredAt} is null`),
    index("dining_calls_store_idx").on(t.storeId, t.createdAt),
  ],
);

export const gigContractEnum = pgEnum("gig_contract", GIG_CONTRACTS);

/** Vagas de diária anunciadas pelas lojas (D-080). */
export const gigs = pgTable(
  "gigs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    storeId: ofStore(),
    role: text("role").$type<GigRole>().notNull(),
    contract: gigContractEnum("contract").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    /** Valor da diária, por pessoa. */
    pay: integer("pay").notNull(),
    slots: integer("slots").notNull(),
    meal: boolean("meal").notNull(),
    transport: boolean("transport").notNull(),
    needsInvoice: boolean("needs_invoice").notNull(),
    notes: text("notes"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index("gigs_open_idx").on(t.startsAt).where(sql`${t.cancelledAt} is null`),
    index("gigs_store_idx").on(t.storeId, t.endsAt),
    check("gigs_values_ck", sql`${t.pay} > 0 and ${t.slots} > 0 and ${t.endsAt} > ${t.startsAt}`),
  ],
);

export const gigApplicationStatusEnum = pgEnum("gig_application_status", GIG_APPLICATION_STATUSES);

export const gigApplications = pgTable(
  "gig_applications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    gigId: uuid("gig_id")
      .notNull()
      .references(() => gigs.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    phone: text("phone").notNull(),
    issuesInvoice: boolean("issues_invoice").notNull(),
    experience: text("experience"),
    status: gigApplicationStatusEnum("status").notNull().default("applied"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("gig_applications_person_uq").on(t.gigId, t.userId), index("gig_applications_user_idx").on(t.userId, t.status)],
);
