"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PLAN_SIZE, formatBRL, formatDay, formatMinute, menuDay, planPrice, storeTimeZone, SLOT_MINUTES } from "@citfood/shared";
import { Button, Dialog, ErrorNote, SelectField, SignInPrompt } from "@/components/ui";
import { api, type MenuProduct, type PublicStore, type StoreSchedule } from "@/lib/api";
import { useAction } from "@/lib/hooks";

/** O horário mais perto do meio-dia é o palpite inicial. */
const nearNoon = (minutes: number[]) => [...minutes].sort((a, b) => Math.abs(a - 720) - Math.abs(b - 720))[0]!;

export function PlanDialog({ store, meals, schedule, signedIn, onClose }: { store: PublicStore; meals: MenuProduct[]; schedule: StoreSchedule; signedIn: boolean; onClose: () => void }) {
  const router = useRouter();
  const today = menuDay(new Date(), storeTimeZone(store.state));
  const days = schedule.planDays.filter((d) => d !== today);
  const [productId, setProductId] = useState(meals[0]?.id ?? "");
  const [chosen, setChosen] = useState(() => days.slice(0, PLAN_SIZE));
  const [minute, setMinute] = useState(() => nearNoon(schedule.minutes));
  const { busy, error, setError, run } = useAction();

  const meal = meals.find((m) => m.id === productId);
  const price = meal ? planPrice(meal.price, schedule.planDiscount!) : 0;
  const toggle = (d: string) => {
    setError(null);
    setChosen((c) => (c.includes(d) ? c.filter((x) => x !== d) : [...c, d]));
  };

  if (!signedIn)
    return (
      <Dialog title="Plano semanal" onClose={onClose}>
        <SignInPrompt next={`/loja/${store.slug}`} text="O plano fica na sua conta, para você montar a marmita de cada dia." />
      </Dialog>
    );
  return (
    <Dialog title="Plano semanal" onClose={onClose}>
      <form
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (chosen.length !== PLAN_SIZE) return setError(`Escolha ${PLAN_SIZE} dias. Você marcou ${chosen.length}.`);
          void run(async () => {
            const { plan } = await api<{ plan: { id: string } }>("/plans", {
              method: "POST",
              body: { storeId: store.id, productId, days: chosen, minute, expectedPrice: price },
            });
            router.push(`/plano/${plan.id}`);
          });
        }}
      >
        <SelectField label="Marmita" value={productId} onChange={(e) => setProductId(e.target.value)}>
          {meals.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </SelectField>
        {meal && (
          <p className="rounded-xl bg-surface p-3 text-sm">
            <span className="text-base font-semibold">{formatBRL(price)} cada</span>, em vez de {formatBRL(meal.price)}. O preço fica travado nos {PLAN_SIZE} dias. Adicionais e entrega são à parte.
          </p>
        )}
        <fieldset className="flex flex-col">
          <legend className="mb-1 text-sm font-semibold">
            Dias{" "}
            <span className="font-normal text-muted">
              · {chosen.length} de {PLAN_SIZE}
            </span>
          </legend>
          {days.map((d) => (
            <label key={d} className="flex min-h-11 items-center gap-3 rounded-xl px-2 hover:bg-surface">
              <input type="checkbox" checked={chosen.includes(d)} disabled={!chosen.includes(d) && chosen.length >= PLAN_SIZE} onChange={() => toggle(d)} className="h-5 w-5 accent-teal" />
              {formatDay(d)}
            </label>
          ))}
        </fieldset>
        <SelectField label="Horário da entrega" value={minute} onChange={(e) => setMinute(Number(e.target.value))}>
          {schedule.minutes.map((m) => (
            <option key={m} value={m}>
              {formatMinute(m)} às {formatMinute(m + SLOT_MINUTES)}
            </option>
          ))}
        </SelectField>
        <p className="text-sm text-muted">
          Você monta a marmita de cada dia quando o cardápio sair e paga cada uma na entrega, em dinheiro. O dia que você não montar não é entregue nem cobrado.
        </p>
        <ErrorNote error={error} />
        <Button type="submit" busy={busy} disabled={!meal || days.length < PLAN_SIZE}>
          {busy ? "Fechando plano…" : `Fechar plano de ${PLAN_SIZE} marmitas`}
        </Button>
      </form>
    </Dialog>
  );
}
