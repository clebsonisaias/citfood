"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { WEEKDAYS, formatBRL, formatDay, formatMinute, formatMoment, resolveOptions, storeTimeZone, type Shift } from "@citfood/shared";
import { CartBar } from "@/components/cart-bar";
import { StoreLoyalty } from "@/components/loyalty";
import { Button, Dialog, EmptyState, ErrorNote, PageHeader, SelectField, Skeleton, Stepper, buttonClass } from "@/components/ui";
import { ApiError, api, type MenuProduct, type StorePage } from "@/lib/api";
import { addToCart, sameCart, useCart, type CartItem } from "@/lib/cart";
import { useAction, useSession } from "@/lib/hooks";
import { photoUrl } from "@/lib/photos";
import { chosenAddress } from "@/lib/storage";
import { GroupDialog } from "./group-dialog";
import { PlanDialog } from "./plan-dialog";

function groupRule(min: number, max: number) {
  if (min === max) return `Escolha ${min}`;
  if (min === 0) return `Escolha até ${max} (opcional)`;
  return `Escolha de ${min} a ${max}`;
}

interface ProductDialogProps {
  store: { id: string; slug: string; name: string };
  product: MenuProduct;
  /** Dia agendado; null = hoje, o quanto antes. */
  day: string | null;
  left: Record<string, number>;
  onClose: () => void;
  /** Sem ação, o item vai para a sacola. O plano e o pedido de empresa usam a mesma montagem com outro destino. */
  action?: { label: (total: number) => string; maxQuantity: number; run: (item: Omit<CartItem, "key">) => Promise<void> };
  children?: React.ReactNode;
}

export function ProductDialog({ store, product, day, left, onClose, action, children }: ProductDialogProps) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState("");
  const [confirmSwap, setConfirmSwap] = useState(false);
  const [missing, setMissing] = useState(false);
  const cart = useCart();
  const { busy, error, run } = useAction();

  const resolved = resolveOptions(product.optionGroups, chosen);
  const all = product.optionGroups.flatMap((g) => g.options);
  const unitPrice = product.price + all.filter((o) => chosen.includes(o.id)).reduce((n, o) => n + o.price, 0);

  function toggle(groupIndex: number, id: string) {
    const g = product.optionGroups[groupIndex]!;
    const inGroup = g.options.map((o) => o.id);
    setMissing(false);
    setChosen((prev) => {
      if (prev.includes(id)) return g.min === 1 && g.max === 1 ? prev : prev.filter((x) => x !== id);
      if (g.max === 1) return [...prev.filter((x) => !inGroup.includes(x)), id];
      return prev.filter((x) => inGroup.includes(x)).length >= g.max ? prev : [...prev, id];
    });
  }

  function add() {
    if (!resolved) return setMissing(true);
    const item = {
      productId: product.id,
      name: product.name,
      optionIds: resolved.map((r) => r.option.id),
      optionNames: resolved.map((r) => r.option.name),
      unitPrice,
      quantity,
      notes: notes.trim(),
    };
    if (action) return void run(() => action.run(item));
    const target = { store: { id: store.id, slug: store.slug, name: store.name }, day };
    if (cart.store && !sameCart(cart, target) && !confirmSwap) return setConfirmSwap(true);
    addToCart(target, item);
    onClose();
  }

  return (
    <Dialog title={product.name} onClose={onClose}>
      <div className="flex flex-col gap-5">
        {product.photoId && <img src={photoUrl(product.photoId, "large")} alt={`Foto de ${product.name}`} className="aspect-[4/3] w-full rounded-2xl bg-surface object-cover" />}
        {product.description && <p className="text-sm text-muted">{product.description}</p>}
        {children}
        {product.optionGroups.map((g, gi) => {
          const count = g.options.filter((o) => chosen.includes(o.id)).length;
          return (
            <fieldset key={g.id} className="flex flex-col gap-1">
              <legend className="mb-1 font-semibold">
                {g.name}{" "}
                <span className={`text-sm font-normal ${missing && count < g.min ? "text-red-700" : "text-muted"}`}>{groupRule(g.min, g.max)}
                  {g.max > 1 && ` · ${count} de ${g.max}`}
                </span>
              </legend>
              {g.options.map((o) => {
                const on = chosen.includes(o.id);
                return (
                  <label key={o.id} className="flex min-h-11 items-center gap-3 rounded-xl px-2 hover:bg-surface">
                    <input
                      type={g.min === 1 && g.max === 1 ? "radio" : "checkbox"}
                      name={g.id}
                      checked={on}
                      disabled={!on && g.max > 1 && count >= g.max}
                      onChange={() => toggle(gi, o.id)}
                      className="h-5 w-5 accent-teal"
                    />
                    <span className="flex-1">
                      {o.name}
                      {left[o.id] && <span className="ml-2 text-sm font-semibold text-red-700">{left[o.id] === 1 ? "Resta 1" : `Restam ${left[o.id]}`}</span>}
                    </span>
                    {o.price > 0 && <span className="text-sm text-muted">+ {formatBRL(o.price)}</span>}
                  </label>
                );
              })}
            </fieldset>
          );
        })}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="obs" className="text-sm font-semibold">
            Observação (opcional)
          </label>
          <textarea
            id="obs"
            rows={2}
            maxLength={200}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="rounded-xl border border-line px-4 py-3 text-base outline-none focus:border-teal"
          />
        </div>
        {missing && <ErrorNote error="Faltou escolher uma opção obrigatória." />}
        <ErrorNote error={error} />
        {confirmSwap && (
          <p role="alert" className="rounded-xl border border-line bg-surface p-3 text-sm">
            {cart.store?.id === store.id
              ? `Sua sacola é ${cart.day ? `de ${formatDay(cart.day)}` : "para agora"}. Ao continuar, ela será esvaziada para começar um pedido ${day ? `de ${formatDay(day)}` : "para agora"}.`
              : `Sua sacola tem itens de ${cart.store?.name}. Ao continuar, ela será esvaziada para começar um pedido em ${store.name}.`}
          </p>
        )}
        <div className="flex items-center gap-3">
          {action?.maxQuantity !== 1 && <Stepper value={quantity} max={action?.maxQuantity} onChange={setQuantity} label={product.name} />}
          <Button className="flex-1" busy={busy} onClick={add}>
            {action ? action.label(unitPrice * quantity) : confirmSwap ? "Esvaziar e adicionar" : `Adicionar ${formatBRL(unitPrice * quantity)}`}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function Hours({ hours }: { hours: Shift[] }) {
  return (
    <details>
      <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-teal-deep">Ver horários</summary>
      <dl className="grid max-w-sm grid-cols-[6rem_1fr] gap-y-1 pb-2">
        {[1, 2, 3, 4, 5, 6, 0].map((day) => {
          const list = hours.filter((h) => h.day === day).sort((a, b) => a.open - b.open);
          return (
            <div key={day} className="contents">
              <dt>{WEEKDAYS[day]}</dt>
              <dd>{list.length ? list.map((h) => `${formatMinute(h.open)} às ${formatMinute(h.close)}`).join(", ") : "Fechado"}</dd>
            </div>
          );
        })}
      </dl>
    </details>
  );
}

export function StoreClient({ slug }: { slug: string }) {
  const { user } = useSession();
  const addressId = chosenAddress.use();
  const cart = useCart();
  const [data, setData] = useState<StorePage | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [open, setOpen] = useState<MenuProduct | null>(null);
  const [dialog, setDialog] = useState<"plan" | "group" | null>(null);
  /** undefined = ainda não escolheu nesta visita: segue o dia da sacola desta loja. */
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  const day = picked !== undefined ? picked : cart.store?.slug === slug ? cart.day : null;

  useEffect(() => {
    if (user === undefined) return;
    let live = true;
    const load = (address: string | null) => {
      const query = new URLSearchParams({ ...(address ? { addressId: address } : {}), ...(day ? { day } : {}) }).toString();
      return api<StorePage>(`/stores/${encodeURIComponent(slug)}${query ? `?${query}` : ""}`);
    };
    load(user ? addressId : null)
      .catch((e) => {
        if (e instanceof ApiError && e.code === "ADDRESS_NOT_FOUND") return load(null);
        throw e;
      })
      .then((d) => live && setData(d))
      .catch((e) => {
        if (!live) return;
        if (e instanceof ApiError && e.code === "DAY_UNAVAILABLE") setPicked(null);
        else setError(e);
      });
    return () => {
      live = false;
    };
  }, [slug, user, addressId, day]);

  if (error)
    return (
      <>
        <PageHeader title="Cardápio" back="/" />
        <div className="p-5">
          <ErrorNote error={error}>
            <Link href="/" className={buttonClass("secondary")}>
              Ver restaurantes
            </Link>
          </ErrorNote>
        </div>
      </>
    );
  if (!data)
    return (
      <>
        <PageHeader title="Cardápio" back="/" />
        <div className="p-5">
          <Skeleton rows={4} />
        </div>
      </>
    );

  const { store: s, menu, today, schedule, left } = data;
  const canSchedule = !!schedule?.days.length;
  return (
    <>
      <PageHeader title={s.name} back="/" />
      {s.photoId && <img src={photoUrl(s.photoId, "large")} alt={`Foto de ${s.name}`} className="aspect-[2/1] w-full bg-line object-cover" />}
      <section className="flex flex-col gap-1 border-b border-line bg-white px-5 py-4 text-sm text-muted">
        <p>
          {s.category} · {s.neighborhood}, {s.city}
        </p>
        {s.description && <p>{s.description}</p>}
        <p>
          {s.delivery?.available ? `Entrega ${formatBRL(s.delivery.fee)}` : `Entrega a partir de ${formatBRL(s.feeFrom)}`} · cerca de {s.etaMinutes} min
          {s.minOrder > 0 && ` · mínimo ${formatBRL(s.minOrder)}`}
        </p>
        <p>Pagamento em dinheiro na entrega.</p>
        {!s.isOpen && <p className="mt-2 rounded-xl bg-surface p-3 font-semibold text-ink">Fechado agora. {s.opensAt ? `Abre ${formatMoment(new Date(s.opensAt), new Date(), storeTimeZone(s.state))}.` : "Você pode ver o cardápio, mas o pedido só sai quando a loja abrir."}{canSchedule && " Para deixar sua marmita agendada, escolha um dia abaixo."}</p>}
        {s.hours && <Hours hours={s.hours} />}
        {s.delivery && !s.delivery.available && (
          <p className="mt-2 rounded-xl bg-surface p-3 font-semibold text-ink">Este restaurante não entrega no endereço escolhido.</p>
        )}
      </section>
      <div className="flex flex-col gap-7 px-5 pt-6">
        {menu.length === 0 && <EmptyState title="Cardápio em preparação" text="Este restaurante ainda não publicou itens." />}
        {schedule && (canSchedule || schedule.planDiscount || schedule.groups) && (
          <section aria-label="Agendamento" className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-4">
            {canSchedule && (
              <SelectField label="Para quando é o pedido?" value={day ?? ""} onChange={(e) => setPicked(e.target.value || null)}>
                <option value="">{s.isOpen ? "Agora, o quanto antes" : "Para quando a loja abrir"}</option>
                {schedule.days.map((d) => (
                  <option key={d.day} value={d.day}>
                    Agendar para {formatDay(d.day)}
                  </option>
                ))}
              </SelectField>
            )}
            {day && <p className="text-sm text-muted">O cardápio abaixo é o desse dia. Você escolhe o horário na sacola.</p>}
            {schedule.planDiscount && schedule.planDays.length > 0 && (
              <Button variant="secondary" onClick={() => setDialog("plan")}>
                Fechar plano com {schedule.planDiscount}% de desconto
              </Button>
            )}
            {schedule.groups && canSchedule && (
              <Button variant="secondary" onClick={() => setDialog("group")}>
                Fazer pedido de empresa
              </Button>
            )}
          </section>
        )}
        {today && (
          <section aria-labelledby="hoje" className="rounded-2xl border border-line bg-white p-4">
            <h2 id="hoje" className="mb-2 text-lg font-semibold">
              {day ? `Na marmita de ${formatDay(day)}` : "Na marmita de hoje"}
            </h2>
            {today.length === 0 ? (
              <p className="text-sm text-muted">O cardápio de hoje ainda não foi publicado.</p>
            ) : (
              <dl className="flex flex-col gap-2 text-sm">
                {today.map((g) => (
                  <div key={g.name}>
                    <dt className="font-semibold">{g.name}</dt>
                    <dd className="text-muted">{g.items.join(", ")}</dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
        )}
        <StoreLoyalty store={s} signedIn={!!user} />
        {menu.map((c) => (
          <section key={c.id} aria-labelledby={c.id}>
            <h2 id={c.id} className="mb-3 text-lg font-semibold">
              {c.name}
            </h2>
            <ul className="flex flex-col gap-3">
              {c.products.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    disabled={!p.available}
                    onClick={() => setOpen(p)}
                    className="flex w-full items-start gap-4 rounded-2xl border border-line bg-white p-4 text-left enabled:hover:border-teal disabled:opacity-60"
                  >
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="font-semibold">{p.name}</span>
                      {p.description && <span className="text-sm text-muted">{p.description}</span>}
                      <span className="text-sm font-semibold text-teal-deep">{!p.available ? (p.isMeal ? (day ? "Indisponível neste dia" : "Indisponível hoje") : "Esgotado") : p.isMeal ? `Montar por ${formatBRL(p.price)}` : formatBRL(p.price)}</span>
                    </span>
                    {p.photoId && <img src={photoUrl(p.photoId, "thumb")} alt="" width={96} height={96} loading="lazy" className="h-24 w-24 flex-none rounded-xl bg-surface object-cover" />}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <CartBar />
      {open && <ProductDialog store={s} product={open} day={day} left={left} onClose={() => setOpen(null)} />}
      {dialog === "plan" && schedule && (
        <PlanDialog store={s} meals={menu.flatMap((c) => c.products).filter((p) => p.isMeal)} schedule={schedule} signedIn={!!user} onClose={() => setDialog(null)} />
      )}
      {dialog === "group" && schedule && <GroupDialog store={s} schedule={schedule} signedIn={!!user} onClose={() => setDialog(null)} />}
    </>
  );
}
