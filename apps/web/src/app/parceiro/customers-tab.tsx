"use client";
import { useCallback, useEffect, useState } from "react";
import { MENU_ALERT_FROM, MENU_ALERT_TO, formatBRL, formatMinute, parseBRL, toBRLInput, type LoyaltyProgram } from "@citfood/shared";
import { Button, ErrorNote, Field, SelectField, Skeleton, buttonClass } from "@/components/ui";
import { api, type OwnStore } from "@/lib/api";
import { useAction } from "@/lib/hooks";

interface Loyalty {
  loyalty: LoyaltyProgram | null;
  customers: number;
  openRewards: number;
  openValue: number;
}
interface MenuAlert {
  available: boolean;
  at: number | null;
  subscribers: number;
  today: string[];
}
const card = "flex flex-col gap-4 rounded-2xl border border-line bg-white p-5";

function Saved({ show, children }: { show: boolean; children: string }) {
  return show ? (
    <p role="status" className="text-sm font-semibold text-teal-deep">
      {children}
    </p>
  ) : null;
}

/** Aba com o que faz o cliente voltar: cartão fidelidade e cardápio do dia no WhatsApp. */
export function CustomersTab({ store }: { store: OwnStore }) {
  const [data, setData] = useState<{ loyalty: Loyalty; alert: MenuAlert } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(async () => {
    try {
      const [loyalty, alert] = await Promise.all([api<Loyalty>("/merchant/loyalty"), api<MenuAlert>("/merchant/menu-alert")]);
      setData({ loyalty, alert });
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, []);
  useEffect(() => void load(), [load]);

  if (!data)
    return error ? (
      <ErrorNote error={error}>
        <Button variant="secondary" onClick={() => void load()}>
          Tentar de novo
        </Button>
      </ErrorNote>
    ) : (
      <Skeleton rows={2} />
    );
  return (
    <div className="flex max-w-xl flex-col gap-8">
      <LoyaltyForm data={data.loyalty} onSaved={load} />
      <ShareMenu store={store} today={data.alert.today} />
      {data.alert.available && <MenuAlertForm data={data.alert} onSaved={load} />}
    </div>
  );
}

function LoyaltyForm({ data, onSaved }: { data: Loyalty; onSaved: () => Promise<void> }) {
  const [on, setOn] = useState(!!data.loyalty);
  const [orders, setOrders] = useState(String(data.loyalty?.ordersNeeded ?? 10));
  const [reward, setReward] = useState(data.loyalty ? toBRLInput(data.loyalty.reward) : "");
  const [saved, setSaved] = useState(false);
  const { busy, error, setError, run } = useAction();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaved(false);
    let loyalty: LoyaltyProgram | null = null;
    if (on) {
      const value = parseBRL(reward);
      if (value === null) return setError("Digite o valor do prêmio, como 20,00.");
      loyalty = { ordersNeeded: Number(orders), reward: value };
    }
    void run(async () => {
      await api("/merchant/loyalty", { method: "PUT", body: { loyalty } });
      await onSaved();
      setSaved(true);
    });
  }

  return (
    <form onSubmit={submit} onChange={() => setSaved(false)} aria-labelledby="fidelidade" className={card}>
      <div>
        <h3 id="fidelidade" className="font-semibold">
          Cartão fidelidade
        </h3>
        <p className="mt-1 text-sm text-muted">
          Cada pedido entregue conta um. Ao completar, o cliente ganha um desconto para usar quando quiser. O desconto vale só para os itens, não para a entrega, e é pago pelo restaurante.
        </p>
      </div>
      <label className="flex min-h-11 items-center gap-3">
        <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} className="h-5 w-5 accent-teal" />
        Oferecer cartão fidelidade
      </label>
      {on && (
        <div className="flex flex-wrap gap-3">
          <Field className="min-w-32 flex-1" label="Pedidos para ganhar" type="number" inputMode="numeric" min={2} max={50} required value={orders} onChange={(e) => setOrders(e.target.value)} />
          <Field className="min-w-32 flex-1" label="Prêmio de até (R$)" inputMode="decimal" required hint="Por exemplo, o preço de uma marmita." value={reward} onChange={(e) => setReward(e.target.value)} />
        </div>
      )}
      {(data.customers > 0 || data.openRewards > 0) && (
        <p className="text-sm text-muted">
          {data.customers === 1 ? "1 cliente tem cartão" : `${data.customers} clientes têm cartão`}.{" "}
          {data.openRewards > 0 &&
            `${data.openRewards === 1 ? "Há 1 prêmio ganho" : `Há ${data.openRewards} prêmios ganhos`} e ainda não ${data.openRewards === 1 ? "usado" : "usados"}, de até ${formatBRL(data.openValue)} no total. ${data.openRewards === 1 ? "Ele continua valendo" : "Eles continuam valendo"} mesmo se você desligar o cartão.`}
        </p>
      )}
      <ErrorNote error={error} />
      <Saved show={saved && !error}>Cartão salvo.</Saved>
      <Button type="submit" busy={busy}>
        {busy ? "Salvando…" : "Salvar cartão"}
      </Button>
    </form>
  );
}

/** Compartilhamento manual, sem custo: abre o WhatsApp da loja com o texto pronto. */
function ShareMenu({ store, today }: { store: OwnStore; today: string[] }) {
  const [copied, setCopied] = useState(false);
  const { error, run } = useAction();
  const text = `Cardápio de hoje na ${store.name}:\n\n${today.map((l) => `• ${l}`).join("\n")}\n\nPeça aqui: ${window.location.origin}/loja/${store.slug}`;
  return (
    <section aria-labelledby="compartilhar" className={card}>
      <div>
        <h3 id="compartilhar" className="font-semibold">
          Compartilhar o cardápio de hoje
        </h3>
        <p className="mt-1 text-sm text-muted">
          {today.length
            ? "Abre o seu WhatsApp com o texto pronto. Você escolhe para quem enviar, ou publica no Status."
            : "Publique o cardápio de hoje na aba Marmita do dia para compartilhar."}
        </p>
      </div>
      {today.length > 0 && (
        <>
          <p className="whitespace-pre-line break-words rounded-xl bg-surface p-3 text-sm">{text}</p>
          <ErrorNote error={error} />
          <div className="flex flex-wrap gap-2">
            <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer" className={buttonClass()}>
              Abrir no WhatsApp
            </a>
            <Button
              variant="secondary"
              onClick={() =>
                void run(async () => {
                  await navigator.clipboard.writeText(text);
                  setCopied(true);
                })
              }
            >
              {copied ? "Texto copiado" : "Copiar texto"}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}

const TIMES = Array.from({ length: (MENU_ALERT_TO - MENU_ALERT_FROM) / 30 + 1 }, (_, i) => MENU_ALERT_FROM + i * 30);

function MenuAlertForm({ data, onSaved }: { data: MenuAlert; onSaved: () => Promise<void> }) {
  const [at, setAt] = useState(data.at === null ? "" : String(data.at));
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();
  function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaved(false);
    void run(async () => {
      await api("/merchant/menu-alert", { method: "PUT", body: { at: at === "" ? null : Number(at) } });
      await onSaved();
      setSaved(true);
    });
  }
  return (
    <form onSubmit={submit} aria-labelledby="aviso" className={card}>
      <div>
        <h3 id="aviso" className="font-semibold">
          Envio automático no WhatsApp
        </h3>
        <p className="mt-1 text-sm text-muted">
          O CITfood envia o cardápio de hoje para quem já recebeu um pedido seu e aceitou o aviso. Só sai nos dias em que o cardápio foi publicado.{" "}
          {data.subscribers === 1 ? "1 cliente aceitou" : `${data.subscribers} clientes aceitaram`} receber.
        </p>
      </div>
      <SelectField
        label="Enviar a partir das"
        value={at}
        onChange={(e) => {
          setSaved(false);
          setAt(e.target.value);
        }}
      >
        <option value="">Não enviar</option>
        {TIMES.map((m) => (
          <option key={m} value={m}>
            {formatMinute(m)}
          </option>
        ))}
      </SelectField>
      <ErrorNote error={error} />
      <Saved show={saved && !error}>Envio salvo.</Saved>
      <Button type="submit" busy={busy}>
        {busy ? "Salvando…" : "Salvar envio"}
      </Button>
    </form>
  );
}
