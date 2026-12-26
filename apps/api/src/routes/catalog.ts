import type { FastifyInstance } from "fastify";
import { and, asc, desc, eq } from "drizzle-orm";
import { addresses, menuCategories, products, stores, type Database } from "@citfood/db";
import { addressInputSchema, openStatus, planDays, resolveMeal, slotMinutes, storeTimeZone } from "@citfood/shared";
import { dailyMenuOf, schedulableDays } from "../services/daily-menu.js";
import type { Geocoder } from "../services/geocoder.js";
import { GeocoderUnavailableError } from "../services/geocoder.js";
import { HttpError, parse, parseId, resolveDeliveryPoint } from "../services/http.js";
import { storePhotos, productPhotos } from "../services/photos.js";
import { deliveryQuote, ownAddress, type AddressRow, type StoreRow } from "../services/quote.js";

const MAX_ADDRESSES = 10;
/** Só avisa "restam N" quando está acabando. */
const LOW_PORTIONS = 5;

const publicAddress = ({ userId: _u, lat: _la, lng: _ln, createdAt: _c, ...a }: AddressRow) => a;

/** Dados da loja que qualquer pessoa pode ver (sem documento, dono, comissão ou coordenadas). */
const publicStore = (s: StoreRow, to: AddressRow | null, photoId: string | null) => {
  const { open, changesAt } = openStatus(s);
  return {
    id: s.id,
    slug: s.slug,
    name: s.name,
    description: s.description,
    category: s.category,
    photoId,
    neighborhood: s.neighborhood,
    city: s.city,
    state: s.state,
    isOpen: open,
    /** Próxima abertura pelos horários; null se a loja abre só pelo botão. */
    opensAt: open ? null : changesAt,
    hours: s.hours,
    minOrder: s.minOrder,
    loyalty: s.loyalty,
    etaMinutes: s.etaMinutes,
    /** Aceita marmita agendada, mesmo fechada agora. */
    schedules: !!s.scheduling,
    feeFrom: Math.min(s.feeBase, ...s.neighborhoodFees.map((f) => f.fee)),
    delivery: to ? deliveryQuote(s, to) : null,
  };
};

export async function loadMenu(db: Database, storeId: string) {
  const [categories, items, photoOf] = await Promise.all([
    db.select().from(menuCategories).where(eq(menuCategories.storeId, storeId)).orderBy(asc(menuCategories.createdAt)),
    db.select().from(products).where(eq(products.storeId, storeId)).orderBy(asc(products.createdAt)),
    productPhotos(db, storeId),
  ]);
  return categories.map((c) => ({
    id: c.id,
    name: c.name,
    products: items
      .filter((p) => p.categoryId === c.id)
      .map((p) => ({
        id: p.id,
        categoryId: p.categoryId,
        name: p.name,
        description: p.description,
        price: p.price,
        photoId: photoOf.get(p.id) ?? null,
        available: p.available,
        optionGroups: p.optionGroups,
        mealRules: p.mealRules,
      })),
  }));
}

/** Cardápio que se vende no dia (hoje, se não informado), com as marmitas já montadas com as comidas dele. */
export async function dayMenu(db: Database, store: StoreRow, day?: string) {
  const [all, daily] = await Promise.all([loadMenu(db, store.id), dailyMenuOf(db, store, day)]);
  return {
    daily,
    menu: all
      .filter((c) => c.products.length > 0)
      .map((c) => ({
        ...c,
        products: c.products.map((p) => {
          const { mealRules, ...item } = resolveMeal(p, daily.groups, daily.itemIds);
          return { ...item, isMeal: mealRules.length > 0 };
        }),
      })),
    /** Comidas do dia que estão acabando, pelo id da opção. */
    left: Object.fromEntries([...daily.left].filter(([id, n]) => n > 0 && n <= LOW_PORTIONS && daily.itemIds.has(id))),
  };
}

export async function catalogRoutes(app: FastifyInstance, opts: { db: Database; geocoder: Geocoder }) {
  const { db, geocoder } = opts;
  const geoLimit = { config: { rateLimit: { max: 20, timeWindow: "1 minute" } }, preHandler: app.requireUser };

  /** O endereço escolhido vai por id: coordenadas do cliente não aparecem em URL nem em log. */
  const destination = async (userId: string | undefined, addressId: unknown) =>
    userId && typeof addressId === "string" && addressId ? ownAddress(db, userId, parseId(addressId)) : null;

  app.get<{ Querystring: { addressId?: string } }>("/stores", async (req) => {
    const to = await destination(req.user?.id, req.query.addressId);
    const rows = await db.select().from(stores).where(eq(stores.status, "active")).orderBy(asc(stores.name));
    const photoOf = await storePhotos(db, rows.map((s) => s.id));
    const list = rows.map((s) => publicStore(s, to, photoOf.get(s.id) ?? null));
    // Abertas e dentro da área primeiro; depois, a mais próxima.
    const rank = (s: (typeof list)[number]) => (s.isOpen ? 0 : 2) + (s.delivery && !s.delivery.available ? 1 : 0);
    return {
      stores: list.sort((a, b) => rank(a) - rank(b) || (a.delivery?.distanceM ?? 0) - (b.delivery?.distanceM ?? 0)),
    };
  });

  /** `day` mostra o cardápio de outro dia, para agendar; sem ele, o de hoje. */
  app.get<{ Params: { slug: string }; Querystring: { addressId?: string; day?: string } }>("/stores/:slug", async (req) => {
    const [store] = await db
      .select()
      .from(stores)
      .where(and(eq(stores.slug, req.params.slug), eq(stores.status, "active")));
    if (!store) throw new HttpError(404, "STORE_NOT_FOUND");
    const to = await destination(req.user?.id, req.query.addressId);
    const days = await schedulableDays(db, store);
    const { day } = req.query;
    if (day && !days.some((d) => d.day === day)) throw new HttpError(409, "DAY_UNAVAILABLE");
    const [{ menu, daily, left }, photoOf] = await Promise.all([dayMenu(db, store, day), storePhotos(db, [store.id])]);
    const hasMeals = menu.some((c) => c.products.some((p) => p.isMeal));
    return {
      store: publicStore(store, to, photoOf.get(store.id) ?? null),
      menu,
      left,
      schedule:
        hasMeals && store.scheduling
          ? {
              days,
              minutes: slotMinutes(store.scheduling),
              leadMinutes: store.scheduling.leadMinutes,
              groups: store.scheduling.groups,
              planDiscount: store.scheduling.planDiscount,
              planDays: store.scheduling.planDiscount ? planDays(store.scheduling, new Date(), storeTimeZone(store.state)) : [],
            }
          : null,
      /** O que sai no dia na marmita; lista vazia = ainda não publicado, null = a loja não tem marmita. */
      today: hasMeals
        ? daily.groups.flatMap((g) => {
            const items = g.options.filter((o) => daily.itemIds.has(o.id)).map((o) => o.name);
            return items.length ? [{ name: g.name, items }] : [];
          })
        : null,
    };
  });

  app.get<{ Params: { cep: string } }>("/geo/cep/:cep", geoLimit, async (req) => {
    if (!/^\d{8}$/.test(req.params.cep)) throw new HttpError(400, "VALIDATION");
    try {
      const found = await geocoder.lookupCep(req.params.cep);
      if (!found) throw new HttpError(404, "CEP_NOT_FOUND");
      return found;
    } catch (e) {
      if (e instanceof GeocoderUnavailableError) throw new HttpError(503, "GEOCODER_UNAVAILABLE");
      throw e;
    }
  });

  app.get("/me/addresses", { preHandler: app.requireUser }, async (req) => {
    const rows = await db
      .select()
      .from(addresses)
      .where(eq(addresses.userId, req.user!.id))
      .orderBy(desc(addresses.createdAt));
    return { addresses: rows.map(publicAddress) };
  });

  app.post("/me/addresses", geoLimit, async (req, reply) => {
    const input = parse(addressInputSchema, req.body);
    const userId = req.user!.id;
    if ((await db.$count(addresses, eq(addresses.userId, userId))) >= MAX_ADDRESSES)
      throw new HttpError(409, "TOO_MANY_ADDRESSES");
    const point = await resolveDeliveryPoint(geocoder, input);
    const { street, number, complement, neighborhood, city, state, zip } = input;
    const [row] = await db
      .insert(addresses)
      .values({ street, number, complement, neighborhood, city, state, zip, ...point, userId })
      .returning();
    return reply.code(201).send({ address: publicAddress(row!) });
  });

  app.delete<{ Params: { id: string } }>("/me/addresses/:id", { preHandler: app.requireUser }, async (req, reply) => {
    const id = parseId(req.params.id);
    await db.delete(addresses).where(and(eq(addresses.id, id), eq(addresses.userId, req.user!.id)));
    return reply.code(204).send();
  });
}
