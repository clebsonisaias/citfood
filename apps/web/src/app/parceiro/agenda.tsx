"use client";
import { useState } from "react";
import { formatDay, formatSlotTime, storeTimeZone } from "@citfood/shared";
import { Button, Dialog, ErrorNote, SelectField, Skeleton } from "@/components/ui";
import { api, type Agenda } from "@/lib/api";
import { useAction, useLive } from "@/lib/hooks";
import { formatPhone } from "@/lib/order-text";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Quanto preparar em cada dia, somando todos os pedidos que não foram recusados nem cancelados. */
export function AgendaView() {
  const [day, setDay] = useState<string | null>(null);
  const { data, error, reload } = useLive<Agenda>(`/merchant/agenda${day ? `?day=${day}` : ""}`, 30_000);
  const [ending, setEnding] = useState<Agenda["plans"][number] | null>(null);
  const { busy, error: endError, run } = useAction();

  if (!data)
    return error ? (
      <ErrorNote error={error}>
        <Button variant="secondary" onClick={() => (day ? setDay(null) : void reload())}>
          Ver hoje
        </Button>
      </ErrorNote>
    ) : (
      <Skeleton rows={2} />
    );
  const zone = storeTimeZone(data.state);
  const card = "rounded-2xl border border-line bg-white p-5";
  return (
    <div className="flex flex-col gap-5">
      <div className="max-w-md">
        <SelectField label="Preparar para" value={day ?? data.days[0]!.day} onChange={(e) => setDay(e.target.value)}>
          {data.days.map((d, i) => (
            <option key={d.day} value={d.day}>
              {i === 0 ? "Hoje, " : i === 1 ? "Amanhã, " : ""}
              {formatDay(d.day)}
              {d.orders > 0 ? ` (${plural(d.orders, "pedido", "pedidos")})` : ""}
            </option>
          ))}
        </SelectField>
      </div>
      {!!error && <ErrorNote error="Sem conexão: os números podem estar desatualizados." />}
      {data.items.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line p-4 text-sm text-muted">Nenhum pedido para este dia ainda.</p>
      ) : (
        <div className="grid items-start gap-5 md:grid-cols-2 lg:grid-cols-3">
          <section className={card} aria-labelledby="itens-dia">
            <h3 id="itens-dia" className="mb-2 font-semibold">
              Itens
            </h3>
            <Counts list={data.items} />
          </section>
          <section className={card} aria-labelledby="comidas-dia">
            <h3 id="comidas-dia" className="mb-2 font-semibold">
              Porções de cada comida
            </h3>
            <div className="flex flex-col gap-4">
              {data.foods.map((f) => (
                <div key={f.group}>
                  <p className="text-sm font-medium text-muted">{f.group}</p>
                  <Counts list={f.items} />
                </div>
              ))}
            </div>
          </section>
          <section className={card} aria-labelledby="horarios-dia">
            <h3 id="horarios-dia" className="mb-2 font-semibold">
              Por horário de entrega
            </h3>
            <Counts
              list={data.slots.map((s) => ({
                name: `${s.scheduledFor ? formatSlotTime(new Date(s.scheduledFor), zone) : "Sem agendamento"} · ${plural(s.orders, "pedido", "pedidos")}`,
                quantity: s.items,
              }))}
            />
          </section>
        </div>
      )}
      {data.plansWaiting > 0 && (
        <p className="text-sm">
          {data.plansWaiting === 1
            ? "Mais 1 cliente do plano semanal tem este dia combinado e ainda não montou a marmita."
            : `Mais ${data.plansWaiting} clientes do plano semanal têm este dia combinado e ainda não montaram a marmita.`}
        </p>
      )}
      {data.plans.length > 0 && (
        <section className={card} aria-labelledby="planos">
          <h3 id="planos" className="mb-2 font-semibold">
            Planos semanais ativos ({data.plans.length})
          </h3>
          <ul className="divide-y divide-line">
            {data.plans.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
                <span className="text-sm">
                  <span className="block font-semibold">{p.customerName}</span>
                  {p.productName} · {p.made.length} de {p.days.length} montadas · até {formatDay(p.days.at(-1)!)}
                  {p.customerPhone && ` · ${formatPhone(p.customerPhone)}`}
                </span>
                <Button variant="quiet" aria-label={`Encerrar plano de ${p.customerName}`} onClick={() => setEnding(p)}>
                  Encerrar
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {ending && (
        <Dialog title={`Encerrar plano de ${ending.customerName}?`} onClose={() => setEnding(null)}>
          <div className="flex flex-col gap-4">
            <p className="text-sm text-muted">O cliente perde o preço do plano nos dias que faltam. As marmitas já pedidas seguem normalmente.</p>
            <ErrorNote error={endError} />
            <Button
              variant="danger"
              busy={busy}
              onClick={() =>
                void run(async () => {
                  await api(`/plans/${ending.id}/end`, { method: "POST" });
                  await reload();
                  setEnding(null);
                })
              }
            >
              Encerrar plano
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function Counts({ list }: { list: { name: string; quantity: number }[] }) {
  return (
    <ul className="divide-y divide-line text-sm">
      {list.map((i) => (
        <li key={i.name} className="flex justify-between gap-3 py-1.5">
          <span className="min-w-0">{i.name}</span>
          <span className="font-semibold tabular-nums">{i.quantity}</span>
        </li>
      ))}
    </ul>
  );
}
