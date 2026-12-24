"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { formatAddress, formatBRL, parseBRL, phoneSchema } from "@citfood/shared";
import { AddressDialog } from "@/components/address";
import { Button, EmptyState, ErrorNote, Field, PageHeader, SignInPrompt, Skeleton, Stepper, buttonClass } from "@/components/ui";
import { ApiError, api, type SavedAddress } from "@/lib/api";
import { cartSubtotal, clearCart, setQuantity, useCart } from "@/lib/cart";
import { useAction, useSession } from "@/lib/hooks";
import { formatPhone } from "@/lib/order-text";
import { chosenAddress } from "@/lib/storage";

interface Quote {
  subtotal: number;
  deliveryFee: number;
  discount: number;
  /** Prêmio de fidelidade disponível nesta loja. */
  reward: { value: number } | null;
  total: number;
}

export function CheckoutClient() {
  const router = useRouter();
  const { user, offline, retry } = useSession();
  const cart = useCart();
  const addressId = chosenAddress.use();
  const [address, setAddress] = useState<SavedAddress | null>(null);
  const [picking, setPicking] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteError, setQuoteError] = useState<unknown>(null);
  const [phone, setPhone] = useState("");
  const [needsChange, setNeedsChange] = useState(false);
  const [change, setChange] = useState("");
  const [useReward, setUseReward] = useState(true);
  const [sent, setSent] = useState(false);
  const { busy, error, setError, run } = useAction();

  useEffect(() => {
    if (user?.phone) setPhone((p) => p || formatPhone(user.phone!));
  }, [user]);

  useEffect(() => {
    if (!user) return;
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
  }, [user, addressId]);

  const request = useMemo(
    () =>
      cart.store && address
        ? {
            storeId: cart.store.id,
            addressId: address.id,
            useReward,
            items: cart.items.map((i) => ({ productId: i.productId, quantity: i.quantity, optionIds: i.optionIds, notes: i.notes || null })),
          }
        : null,
    [cart, address, useReward],
  );

  // Continua na tela enquanto o novo total é calculado, senão a caixa pisca a cada toque.
  const [reward, setReward] = useState<Quote["reward"]>(null);
  useEffect(() => {
    if (quote) setReward(quote.reward);
  }, [quote]);

  const refreshQuote = useCallback(async () => {
    if (!request) return null;
    return api<Quote>("/orders/quote", { method: "POST", body: request });
  }, [request]);

  useEffect(() => {
    setQuote(null);
    setQuoteError(null);
    if (sent) return;
    let live = true;
    // Espera a pessoa terminar de mexer na quantidade.
    const timer = setTimeout(() => {
      refreshQuote()
        .then((q) => live && setQuote(q))
        .catch((e) => live && setQuoteError(e));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [refreshQuote, sent]);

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

  function confirm(e: React.FormEvent) {
    e.preventDefault();
    if (!request || !quote) return;
    if (!phoneSchema.safeParse(phone).success) return setError("Digite um telefone com DDD, como (98) 99123-4567.");
    let changeFor: number | null = null;
    if (needsChange) {
      changeFor = parseBRL(change);
      if (changeFor === null) return setError("Digite o valor da nota para o troco, como 50,00.");
      if (changeFor < quote.total) return setError(`O valor para troco precisa ser de pelo menos ${formatBRL(quote.total)}.`);
    }
    void run(async () => {
      try {
        const r = await api<{ order: { id: string } }>("/orders", {
          method: "POST",
          body: { ...request, phone, changeFor, expectedTotal: quote.total, idempotencyKey: cart.orderKey },
        });
        setSent(true);
        clearCart();
        router.replace(`/pedido/${r.order.id}`);
      } catch (err) {
        if (err instanceof ApiError && err.code === "PRICE_CHANGED") setQuote(err.details.quote as Quote);
        throw err;
      }
    });
  }

  const card = "flex flex-col gap-3 rounded-2xl border border-line bg-white p-4";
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
                <p className="font-medium">{i.name}</p>
                {i.optionNames.length > 0 && <p className="text-sm text-muted">{i.optionNames.join(", ")}</p>}
                {i.notes && <p className="text-sm text-muted">Obs.: {i.notes}</p>}
                <p className="text-sm">{formatBRL(i.unitPrice * i.quantity)}</p>
              </div>
              <Stepper min={0} value={i.quantity} onChange={(n) => setQuantity(i.key, n)} label={i.name} />
            </li>
          ))}
        </ul>
      </section>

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
        <form onSubmit={confirm} className="flex flex-col gap-4">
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
              <dd className="text-right tabular-nums">{formatBRL(quote?.subtotal ?? cartSubtotal(cart))}</dd>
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
            {busy ? "Enviando pedido…" : quote ? `Fazer pedido de ${formatBRL(quote.total)}` : address ? "Fazer pedido" : "Escolha o endereço para continuar"}
          </Button>
        </form>
      )}
      {picking && <AddressDialog onClose={() => setPicking(false)} />}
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
