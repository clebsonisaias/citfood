"use client";
import { useState } from "react";
import { formatBRL, parseBRL, toBRLInput, type DiningMethod } from "@citfood/shared";
import { Button, Dialog, ErrorNote, Field, Stepper } from "@/components/ui";
import { ApiError, api, type TabView } from "@/lib/api";
import { METHOD_LABEL, spotLabel } from "@/lib/dining";
import { useAction } from "@/lib/hooks";
import { useSalon } from "../../salon";

/** Recebe a conta inteira ou uma parte. O valor é registrado: quem cobra no cartão e no Pix é a maquininha. */
export function PayDialog({ tab, onClose, onPaid }: { tab: TabView; onClose: () => void; onPaid: (tab: TabView) => Promise<void> }) {
  const { floor, base } = useSalon();
  const { methods } = floor.me;
  const { balance } = tab.totals;
  const [method, setMethod] = useState<DiningMethod | null>(methods.length === 1 ? methods[0]! : null);
  const [amount, setAmount] = useState(toBRLInput(balance));
  const [people, setPeople] = useState(1);
  const [received, setReceived] = useState("");
  const [key, setKey] = useState(() => crypto.randomUUID());
  const { busy, error, setError, run } = useAction();

  const value = parseBRL(amount);
  const given = received.trim() ? parseBRL(received) : null;
  const change = method === "cash" && value && given && given > value ? given - value : 0;

  const split = (n: number) => {
    setPeople(n);
    setAmount(toBRLInput(Math.ceil(balance / n)));
  };
  const confirm = () => {
    if (!method) return setError("Escolha a forma de pagamento.");
    if (!value) return setError("Confira o valor. Exemplo: 25,90.");
    if (value > balance) return setError(`Falta só ${formatBRL(balance)} nesta comanda. Confira o valor.`);
    if (method === "cash" && received.trim() && (!given || given < value)) return setError("O dinheiro recebido é menor que o pagamento. Confira os valores.");
    void run(async () => {
      try {
        const { tab: next } = await api<{ tab: TabView }>(`${base}/tabs/${tab.id}/payments`, {
          method: "POST",
          body: { method, amount: value, received: method === "cash" ? given : null, idempotencyKey: key },
        });
        await onPaid(next);
        if (next.status === "closed") return onClose();
        // Conta dividida: já deixa pronta a parte da próxima pessoa.
        const left = Math.max(1, people - 1);
        setPeople(left);
        setAmount(toBRLInput(Math.ceil(next.totals.balance / left)));
        setReceived("");
        setMethod(methods.length === 1 ? methods[0]! : null);
        setKey(crypto.randomUUID());
      } catch (e) {
        if (e instanceof ApiError && e.code === "PAYMENT_OVER") setAmount(toBRLInput(Math.max(0, Number(e.details.balance))));
        throw e;
      }
    });
  };

  return (
    <Dialog title={`Receber da ${spotLabel(tab.spot)}`} onClose={onClose}>
      <div className="flex flex-col gap-5">
        <p className="flex items-baseline justify-between">
          <span>Falta pagar</span>
          <span className="text-2xl font-semibold tabular-nums">{formatBRL(balance)}</span>
        </p>
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm">Dividir igual por quantas pessoas?</span>
          <Stepper value={people} max={30} onChange={split} label="pessoas" />
        </div>
        <Field label={people > 1 ? "Valor desta pessoa" : "Valor deste pagamento"} inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <fieldset>
          <legend className="mb-1.5 text-sm font-semibold">Forma de pagamento</legend>
          <div className="grid grid-cols-3 gap-2">
            {methods.map((m) => (
              <Button key={m} variant={method === m ? "primary" : "secondary"} aria-pressed={method === m} onClick={() => setMethod(m)}>
                {METHOD_LABEL[m]}
              </Button>
            ))}
          </div>
        </fieldset>
        {method === "cash" && (
          <div>
            <Field label="Dinheiro recebido (opcional)" inputMode="decimal" autoComplete="off" value={received} onChange={(e) => setReceived(e.target.value)} />
            <p role="status" className="mt-1 font-semibold empty:hidden">
              {change > 0 && `Troco: ${formatBRL(change)}`}
            </p>
          </div>
        )}
        {(method === "card" || method === "pix") && value && (
          <p className="rounded-xl bg-surface p-3 text-sm">
            Cobre {formatBRL(value)} na maquininha{method === "pix" && " ou no Pix do restaurante"}. Confirme aqui só depois de aprovado.
          </p>
        )}
        <ErrorNote error={error} />
        <Button busy={busy} onClick={confirm}>
          Confirmar {value ? formatBRL(value) : "pagamento"} recebido
        </Button>
      </div>
    </Dialog>
  );
}
