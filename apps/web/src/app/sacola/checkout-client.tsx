"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { formatAddress, formatBRL, formatDay, formatSlotTime, parseBRL, phoneSchema, storeTimeZone } from "@citfood/shared";
import { AddressDialog } from "@/components/address";
import { Button, EmptyState, ErrorNote, Field, PageHeader, SelectField, SignInPrompt, Skeleton, Stepper, buttonClass } from "@/components/ui";
import { ApiError, api, type PublicUser, type SavedAddress, type StorePage } from "@/lib/api";
import { cartSubtotal, clearCart, setQuantity, setSlot, useCart } from "@/lib/cart";
import { useAction, useSession } from "@/lib/hooks";
import { formatPhone } from "@/lib/order-text";
import { chosenAddress } from "@/lib/storage";

export interface Quote {
  subtotal: number;
  deliveryFee: number;
  /** O pedido de empresa não usa prêmio, então vem sem estes dois. */
  discount?: number;
  /** Prêmio de fidelidade disponível nesta loja. */
  reward?: { value: number } | null;
  total: number;
}
export interface DeliveryChoice {
  addressId: string;
  phone: string;
  changeFor: number | null;
  expectedTotal: number;
  useReward: boolean;
}

const card = "flex flex-col gap-3 rounded-2xl border border-line bg-white p-4";

interface CheckoutFormProps {
  user: PublicUser;
  /** Calcula o pedido no servidor para um endereço; null = ainda falta alguma escolha. Precisa ser estável (useCallback). */
  getQuote: ((addressId: string, useReward: boolean) => Promise<Quote>) | null;
  /** Texto do botão enquanto falta a escolha. */
  missing: string;
  subtotal: number;
  submit: (choice: DeliveryChoice) => Promise<void>;
  children?: React.ReactNode;
}

/** Endereço, telefone, troco e total. Serve à sacola e ao pedido de empresa. */
export function CheckoutForm({ user, getQuote, missing, subtotal, submit, children }: CheckoutFormProps) {
  const addressId = chosenAddress.use();
  const [address, setAddress] = useState<SavedAddress | null>(null);
  const [picking, setPicking] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteError, setQuoteError] = useState<unknown>(null);
  const [phone, setPhone] = useState(user.phone ? formatPhone(user.phone) : "");
  const [needsChange, setNeedsChange] = useState(false);
  const [change, setChange] = useState("");
  const [useReward, setUseReward] = useState(true);
  const { busy, error, setError, run } = useAction();

  useEffect(() => {
    let live = true;
    api<{ addresses: SavedAddress[] }>("/me/addresses")
      .then(({ addresses }) => {
        if (!live) return;
        const found = addresses.find((a) => a.id === addressId) ?? addresses[0] ?? null;
        setAddress(found);
        if ((found?.id ?? null) !== addressId) chosenAddress.set(found?.id ?? null);
      })
      .catch((e) => live && setQuoteError(e));
    return () => {
      live = false;
    };
  }, [addressId]);

  // Continua na tela enquanto o novo total é calculado, senão a caixa pisca a cada toque.
  const [reward, setReward] = useState<Quote["reward"]>(null);
  useEffect(() => {
    if (quote) setReward(quote.reward ?? null);
  }, [quote]);

  const placeId = address?.id;
  useEffect(() => {
    setQuote(null);
    setQuoteError(null);
    if (!getQuote || !placeId) return;
    let live = true;
    // Espera a pessoa terminar de mexer na quantidade.
    const timer = setTimeout(() => {
      getQuote(placeId, useReward)
        .then((q) => live && setQuote(q))
        .catch((e) => live && setQuoteError(e));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [getQuote, placeId, useReward]);

  function confirm(e: React.FormEvent) {
    e.preventDefault();
    if (!placeId || !quote) return;
    if (!phoneSchema.safeParse(phone).success) return setError("Digite um telefone com DDD, como (98) 99123-4567.");
    let changeFor: number | null = null;
    if (needsChange) {
      changeFor = parseBRL(change);
      if (changeFor === null) return setError("Digite o valor da nota para o troco, como 50,00.");
      if (changeFor < quote.total) return setError(`O valor para troco precisa ser de pelo menos ${formatBRL(quote.total)}.`);
    }
    void run(async () => {
      try {
        await submit({ addressId: placeId, phone, changeFor, expectedTotal: quote.total, useReward });
      } catch (err) {
        if (err instanceof ApiError && err.code === "PRICE_CHANGED") setQuote(err.details.quote as Quote);
        throw err;
      }
    });
  }

  return (
    <>
      <form onSubmit={confirm} className="flex flex-col gap-4">
        {children}
        <section className={card} aria-labelledby="entrega">
          <h2 id="entrega" className="font-semibold">
            Entrega
          </h2>
          {address && <p className="text-sm">{formatAddress(address)}</p>}
          <Button variant="secondary" onClick={() => setPicking(true)}>
            {address ? "Trocar endereço" : "Escolher endereço"}
          </Button>
          <Field
            label="Telefone para contato"
            type="tel"
            autoComplete="tel-national"
            hint="O restaurante usa só para falar sobre este pedido."
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </section>

        <section className={card} aria-labelledby="pagamento">
          <h2 id="pagamento" className="font-semibold">
            Pagamento em dinheiro na entrega
          </h2>
          <label className="flex min-h-11 items-center gap-3">
            <input type="checkbox" checked={needsChange} onChange={(e) => setNeedsChange(e.target.checked)} className="h-5 w-5 accent-teal" />
            Preciso de troco
          </label>
          {needsChange && (
            <Field label="Troco para quanto?" inputMode="decimal" hint="Valor da nota que você vai entregar, como 50,00." value={change} onChange={(e) => setChange(e.target.value)} />
          )}
        </section>

        {reward && (
          <label className="flex min-h-11 items-center gap-3 rounded-2xl bg-promo/15 p-4 text-sm font-semibold text-promo-ink">
            <input type="checkbox" checked={useReward} onChange={(e) => setUseReward(e.target.checked)} className="h-5 w-5 flex-none accent-teal" />
            Usar meu prêmio de fidelidade: até {formatBRL(reward.value)} de desconto nos itens
          </label>
        )}

        <section className={card} aria-label="Resumo de valores">
          <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-sm">
            <dt>Itens</dt>
            <dd className="text-right tabular-nums">{formatBRL(quote?.subtotal ?? subtotal)}</dd>
            <dt>Entrega</dt>
            <dd className="text-right tabular-nums">{quote ? formatBRL(quote.deliveryFee) : "—"}</dd>
            {!!quote?.discount && (
              <>
                <dt>Prêmio fidelidade</dt>
                <dd className="text-right tabular-nums">− {formatBRL(quote.discount)}</dd>
              </>
            )}
            <dt className="pt-2 text-base font-semibold">Total</dt>
            <dd className="pt-2 text-right text-base font-semibold tabular-nums">{quote ? formatBRL(quote.total) : "—"}</dd>
          </dl>
        </section>

        <ErrorNote error={quoteError} />
        <ErrorNote error={error} />
        <Button type="submit" busy={busy} disabled={!quote} className="min-h-14">
          {busy ? "Enviando pedido…" : quote ? `Fazer pedido de ${formatBRL(quote.total)}` : !address ? "Escolha o endereço para continuar" : getQuote ? "Fazer pedido" : missing}
        </Button>
      </form>
      {picking && <AddressDialog onClose={() => setPicking(false)} />}
    </>
  );
}

/** Dia e horário de uma sacola agendada. */
function SlotPicker({ slug, day, slot }: { slug: string; day: string; slot: string | null }) {
  const [page, setPage] = useState<StorePage | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    let live = true;
    api<StorePage>(`/stores/${encodeURIComponent(slug)}`)
      .then((p) => live && setPage(p))
      .catch((e) => live && setError(e));
    return () => {
      live = false;
    };
  }, [slug]);
  const slots = page?.schedule?.days.find((d) => d.day === day)?.slots;
  useEffect(() => {
    if (slots?.length && !(slot && slots.includes(slot))) setSlot(slots[0]!);
  }, [slots, slot]);

  return (
    <section className={card} aria-labelledby="quando">
      <h2 id="quando" className="font-semibold">
        Entrega agendada para {formatDay(day)}
      </h2>
      <ErrorNote error={error} />
      {page && !slots && (
        <ErrorNote error="Este dia não aceita mais pedidos.">
          <Link href={`/loja/${slug}`} className={buttonClass("secondary")}>
            Escolher outro dia
          </Link>
        </ErrorNote>
      )}
      {slots && (
        <SelectField label="Horário" value={slot ?? ""} onChange={(e) => setSlot(e.target.value)}>
          {slots.map((s) => (
            <option key={s} value={s}>
              {formatSlotTime(new Date(s), storeTimeZone(page!.store.state))}
            </option>
          ))}
        </SelectField>
      )}
    </section>
  );
}

export function CheckoutClient() {
  const router = useRouter();
  const { user, offline, retry } = useSession();
  const cart = useCart();
  const [sent, setSent] = useState(false);

  const { orderKey, day, slot, planId } = cart;
  const order = {
    storeId: cart.store?.id,
    items: cart.items.map((i) => ({ productId: i.productId, quantity: i.quantity, optionIds: i.optionIds, notes: i.notes || null })),
    scheduledFor: day ? slot : null,
    planId,
  };
  const body = JSON.stringify(order);
  const getQuote = useCallback(
    (addressId: string, useReward: boolean) => api<Quote>("/orders/quote", { method: "POST", body: { ...(JSON.parse(body) as object), addressId, useReward } }),
    [body],
  );

  if (sent) return <Shell><Skeleton rows={2} /></Shell>;
  if (!cart.store)
    return (
      <Shell>
        <EmptyState title="Sua sacola está vazia" text="Escolha um restaurante e adicione o que quiser pedir.">
          <Link href="/" className={buttonClass()}>
            Ver restaurantes
          </Link>
        </EmptyState>
      </Shell>
    );

  return (
    <Shell>
      <section className={card} aria-labelledby="itens">
        <div className="flex items-center justify-between gap-3">
          <h2 id="itens" className="font-semibold">
            {cart.store.name}
          </h2>
          <Link href={`/loja/${cart.store.slug}`} className="inline-flex min-h-11 items-center text-sm font-semibold text-teal-deep hover:underline">
            Adicionar itens
          </Link>
        </div>
        <ul className="flex flex-col divide-y divide-line">
          {cart.items.map((i) => (
            <li key={i.key} className="flex items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {i.name}
                  {i.plan && <span className="ml-2 inline-block whitespace-nowrap rounded-full bg-promo px-2 py-0.5 text-xs font-semibold text-promo-ink">Plano semanal</span>}
                </p>
                {i.optionNames.length > 0 && <p className="text-sm text-muted">{i.optionNames.join(", ")}</p>}
                {i.notes && <p className="text-sm text-muted">Obs.: {i.notes}</p>}
                <p className="text-sm">{formatBRL(i.unitPrice * i.quantity)}</p>
              </div>
              <Stepper min={0} max={i.plan ? 1 : undefined} value={i.quantity} onChange={(n) => setQuantity(i.key, n)} label={i.name} />
            </li>
          ))}
        </ul>
      </section>

      {day && <SlotPicker slug={cart.store.slug} day={day} slot={slot} />}

      {offline ? (
        <ErrorNote error="Sem conexão com o servidor.">
          <Button variant="secondary" onClick={retry}>
            Tentar de novo
          </Button>
        </ErrorNote>
      ) : user === undefined ? (
        <Skeleton rows={2} />
      ) : user === null ? (
        <SignInPrompt next="/sacola" text="Sua sacola fica guardada. Entre para informar o endereço e fazer o pedido." />
      ) : (
        <CheckoutForm
          user={user}
          getQuote={day && !slot ? null : getQuote}
          missing="Escolha o horário"
          subtotal={cartSubtotal(cart)}
          submit={async (choice) => {
            const r = await api<{ order: { id: string } }>("/orders", { method: "POST", body: { ...order, ...choice, idempotencyKey: orderKey } });
            setSent(true);
            clearCart();
            router.replace(`/pedido/${r.order.id}`);
          }}
        />
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <>
      <PageHeader title="Sacola" back="/" />
      <div className="flex flex-col gap-4 p-5">{children}</div>
    </>
  );
}
