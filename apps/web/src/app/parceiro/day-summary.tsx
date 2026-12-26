"use client";
import { useState } from "react";
import { DINING_METHODS, addDays, formatBRL, peakHours, type DaySummary, type DiningSummary, type HourCount } from "@citfood/shared";
import { IconArrowLeft } from "@/components/icons";
import { Button, EmptyState, ErrorNote, Skeleton } from "@/components/ui";
import { METHOD_LABEL } from "@/lib/dining";
import { useLive } from "@/lib/hooks";

const dayFormat = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const formatDay = (day: string) => dayFormat.format(new Date(`${day}T00:00:00Z`));
const orderCount = (n: number) => `${n} ${n === 1 ? "pedido" : "pedidos"}`;
const hourRange = (h: number) => `${h}h às ${(h + 1) % 24}h`;

export function DaySummaryView() {
  const [day, setDay] = useState<string | null>(null);
  const { data, error, reload } = useLive<DaySummary>(day ? `/merchant/summary?day=${day}` : "/merchant/summary", 60_000);
  // Ao trocar de dia, os números do anterior não podem ficar sob a data nova.
  const s = data && (!day || data.day === day) ? data : null;
  const shown = day ?? data?.today;
  const isToday = !!shown && shown === data?.today;
  const step = "grid h-11 w-11 flex-none place-items-center rounded-xl border border-line bg-white text-teal-deep hover:bg-teal/5 disabled:opacity-40";
  const go = (n: number) => {
    if (!shown || !data) return;
    const next = addDays(shown, n);
    setDay(next === data.today ? null : next);
  };

  return (
    <div className="flex max-w-3xl flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" aria-label="Dia anterior" title="Dia anterior" disabled={!shown} onClick={() => go(-1)} className={step}>
          <IconArrowLeft className="h-5 w-5" />
        </button>
        <button type="button" aria-label="Próximo dia" title="Próximo dia" disabled={!shown || isToday} onClick={() => go(1)} className={step}>
          <IconArrowLeft className="h-5 w-5 rotate-180" />
        </button>
        <h3 aria-live="polite" className="text-lg font-semibold first-letter:uppercase">
          {shown && (isToday ? `Hoje, ${formatDay(shown)}` : formatDay(shown))}
        </h3>
        {shown && !isToday && (
          <Button variant="quiet" onClick={() => setDay(null)}>
            Ver hoje
          </Button>
        )}
      </div>
      {error ? (
        <ErrorNote error={error}>
          <Button variant="secondary" onClick={() => void reload()}>
            Tentar de novo
          </Button>
        </ErrorNote>
      ) : null}
      {s ? <Numbers s={s} isToday={isToday} /> : !error && <Skeleton />}
      {s?.dining && <DiningNumbers d={s.dining} />}
      <p className="text-xs text-muted">O dia vai das 4h às 4h do dia seguinte. Cada pedido conta no dia em que foi feito, e o agendado, no dia da entrega. O total inclui a taxa de entrega e não desconta a comissão da CITmax.</p>
    </div>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-2xl border border-line bg-white p-4">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="text-2xl font-semibold">{value}</dd>
      {note && <dd className="text-sm text-muted">{note}</dd>}
    </div>
  );
}

function Numbers({ s, isToday }: { s: DaySummary; isToday: boolean }) {
  const lost = s.lost.orders > 0 && `${orderCount(s.lost.orders)} (${formatBRL(s.lost.total)})`;
  if (s.orders === 0)
    return (
      <EmptyState
        title={isToday ? "Nenhum pedido do app hoje ainda" : "Nenhum pedido do app neste dia"}
        text={lost ? `Recusados ou cancelados: ${lost}.` : isToday ? "Os números aparecem aqui assim que chegar um pedido." : "Escolha outro dia para comparar."}
      />
    );
  return (
    <>
      <dl className="grid gap-3 sm:grid-cols-3">
        <Tile label="Total vendido" value={formatBRL(s.total)} note={`${formatBRL(s.deliveryFees)} são de entrega`} />
        <Tile label="Pedidos" value={String(s.orders)} note={s.open.orders ? `${s.open.orders} ainda em andamento (${formatBRL(s.open.total)})` : "Todos entregues"} />
        <Tile label="Média por pedido" value={formatBRL(Math.round(s.total / s.orders))} />
      </dl>
      {lost && <p className="text-sm">Fora do total, recusados ou cancelados: {lost}.</p>}
      <HoursChart hours={s.hours} />
      <section aria-labelledby="mais-pedidos" className="rounded-2xl border border-line bg-white p-5">
        <h4 id="mais-pedidos" className="mb-2 font-semibold">
          Mais pedidos
        </h4>
        <table className="w-full text-sm">
          <thead className="text-left text-muted">
            <tr>
              <th className="py-2 font-normal">Item</th>
              <th className="py-2 pl-3 text-right font-normal">Quantidade</th>
              <th className="py-2 pl-3 text-right font-normal">Vendido</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line border-t border-line">
            {s.items.map((i) => (
              <tr key={i.name}>
                <th scope="row" className="break-words py-2.5 text-left font-medium">
                  {i.name}
                </th>
                <td className="py-2.5 pl-3 text-right tabular-nums">{i.quantity}</td>
                <td className="whitespace-nowrap py-2.5 pl-3 text-right tabular-nums">{formatBRL(i.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}

/** O salão fica à parte: não tem taxa de entrega nem comissão. */
function DiningNumbers({ d }: { d: DiningSummary }) {
  const methods = DINING_METHODS.map((m) => `${METHOD_LABEL[m]} ${formatBRL(d.methods[m])}`).join(" · ");
  return (
    <section aria-labelledby="resumo-salao" className="flex flex-col gap-3">
      <h4 id="resumo-salao" className="font-semibold">
        No salão
      </h4>
      <dl className="grid gap-3 sm:grid-cols-3">
        <Tile label="Recebido no salão" value={formatBRL(d.total)} note={d.service > 0 ? `${formatBRL(d.service)} são de serviço` : undefined} />
        <Tile label="Comandas pagas" value={String(d.tabs)} />
        <Tile label="Ainda em aberto" value={formatBRL(d.open.total)} note={`${d.open.tabs} ${d.open.tabs === 1 ? "comanda" : "comandas"}`} />
      </dl>
      {d.total > 0 && <p className="text-sm">{methods}</p>}
      <p className="text-xs text-muted">A comanda conta no dia em que foi paga. Os números acima desta parte são só da entrega.</p>
    </section>
  );
}

function HoursChart({ hours }: { hours: HourCount[] }) {
  const [active, setActive] = useState<number | null>(null);
  const peaks = peakHours(hours);
  const max = Math.max(...hours.map((h) => h.orders));
  const picked = hours.find((h) => h.hour === active);
  // Em telas estreitas, muitas horas: mostra o rótulo de uma sim, uma não.
  const every = hours.length > 12 ? 2 : 1;
  return (
    <section aria-labelledby="por-hora" className="rounded-2xl border border-line bg-white p-5">
      <h4 id="por-hora" className="font-semibold">
        Pedidos por hora
      </h4>
      <p aria-live="polite" className="mb-4 text-sm text-muted">
        {picked
          ? `${hourRange(picked.hour)}: ${orderCount(picked.orders)}`
          : `Horário de pico: ${peaks.slice(0, 3).map(hourRange).join(", ")}, com ${orderCount(max)}${peaks.length > 1 ? " em cada" : ""}`}
      </p>
      <div className="flex border-b border-line" onMouseLeave={() => setActive(null)}>
        {hours.map((h) => (
          <button
            key={h.hour}
            type="button"
            aria-label={`${hourRange(h.hour)}: ${orderCount(h.orders)}`}
            onMouseEnter={() => setActive(h.hour)}
            onFocus={() => setActive(h.hour)}
            onBlur={() => setActive(null)}
            onClick={() => setActive(h.hour)}
            className="flex h-40 min-w-0 flex-1 flex-col items-center justify-end px-px"
          >
            {peaks.includes(h.hour) && <span className="text-xs font-semibold tabular-nums">{h.orders}</span>}
            <span
              style={{ height: `${(h.orders / max) * 85}%` }}
              className={`w-full max-w-6 rounded-t ${active === h.hour ? "bg-teal-deep" : "bg-teal"}`}
            />
          </button>
        ))}
      </div>
      <div aria-hidden className="flex text-xs text-muted">
        {hours.map((h, i) => (
          <span key={h.hour} className="min-w-0 flex-1 overflow-visible whitespace-nowrap pt-1 text-center">
            {i % every === 0 ? `${h.hour}h` : ""}
          </span>
        ))}
      </div>
    </section>
  );
}
