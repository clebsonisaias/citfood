"use client";
import { useState } from "react";
import { WEEKDAYS, formatMinute, parseMinute, schedulingSchema, type Scheduling } from "@citfood/shared";
import { Button, ErrorNote, Field, SelectField } from "@/components/ui";
import { api, type OwnStore } from "@/lib/api";
import { useAction } from "@/lib/hooks";

const ORDER = [1, 2, 3, 4, 5, 6, 0];
const LEADS = [30, 60, 90, 120, 180, 240, 720, 1440];
const leadText = (m: number) => (m < 60 ? `${m} minutos` : m === 90 ? "1 hora e 30 minutos" : m === 60 ? "1 hora" : `${m / 60} horas`);
const DEFAULT: Scheduling = { days: [1, 2, 3, 4, 5], from: 660, to: 840, leadMinutes: 60, planDiscount: null, groups: true };

export function SchedulingForm({ store, onSaved }: { store: OwnStore; onSaved: () => Promise<void> }) {
  const start = store.scheduling ?? DEFAULT;
  const [on, setOn] = useState(!!store.scheduling);
  const [days, setDays] = useState(start.days);
  const [from, setFrom] = useState(formatMinute(start.from));
  const [to, setTo] = useState(formatMinute(start.to));
  const [lead, setLead] = useState(start.leadMinutes);
  const [plan, setPlan] = useState(start.planDiscount !== null);
  const [discount, setDiscount] = useState(String(start.planDiscount ?? 10));
  const [groups, setGroups] = useState(start.groups);
  const [saved, setSaved] = useState(false);
  const { busy, error, setError, run } = useAction();
  const check = "flex min-h-11 items-center gap-3";

  function submit(e: React.FormEvent) {
    e.preventDefault();
    let scheduling: Scheduling | null = null;
    if (on) {
      const r = schedulingSchema.safeParse({ days, from: parseMinute(from), to: parseMinute(to), leadMinutes: lead, planDiscount: plan ? Number(discount) : null, groups });
      if (!r.success) {
        const field = r.error.issues[0]?.path[0];
        return setError(
          field === "from" || field === "to"
            ? "Confira os horários: as entregas agendadas vão das 04:00 às 23:59."
            : field === "planDiscount"
              ? "O desconto do plano vai de 1% a 50%."
              : `${r.error.issues[0]!.message}.`,
        );
      }
      scheduling = r.data;
    }
    void run(async () => {
      await api("/merchant/store/scheduling", { method: "PUT", body: { scheduling } });
      setSaved(true);
      await onSaved();
    });
  }

  return (
    <form onSubmit={submit} onChange={() => setSaved(false)} className="flex max-w-2xl flex-col gap-4 rounded-2xl border border-line bg-white p-5" aria-labelledby="agendamento">
      <h3 id="agendamento" className="text-lg font-semibold">
        Como você aceita encomendas
      </h3>
      <label className={`${check} font-semibold`}>
        <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} className="h-5 w-5 accent-teal" />
        Aceitar marmita agendada
      </label>
      <p className="text-sm text-muted">O cliente escolhe o dia e uma janela de 30 minutos, mesmo com a loja fechada. Só aparecem os dias com o cardápio já publicado em Marmita do dia.</p>
      {on && (
        <>
          <fieldset className="flex flex-wrap gap-x-5">
            <legend className="text-sm font-semibold">Dias de entrega</legend>
            {ORDER.map((d) => (
              <label key={d} className={check}>
                <input type="checkbox" checked={days.includes(d)} onChange={() => setDays((l) => (l.includes(d) ? l.filter((x) => x !== d) : [...l, d]))} className="h-5 w-5 accent-teal" />
                {WEEKDAYS[d]}
              </label>
            ))}
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Primeira entrega" type="time" required value={from} onChange={(e) => setFrom(e.target.value)} />
            <Field label="Fim das entregas" type="time" required value={to} onChange={(e) => setTo(e.target.value)} />
            <SelectField label="Pedir com antecedência de" value={lead} onChange={(e) => setLead(Number(e.target.value))}>
              {[...new Set([...LEADS, lead])].sort((a, b) => a - b).map((m) => (
                <option key={m} value={m}>
                  {leadText(m)}
                </option>
              ))}
            </SelectField>
          </div>
          <div className="border-t border-line pt-3">
            <label className={`${check} font-semibold`}>
              <input type="checkbox" checked={plan} onChange={(e) => setPlan(e.target.checked)} className="h-5 w-5 accent-teal" />
              Vender plano semanal de 5 marmitas
            </label>
            <p className="text-sm text-muted">O cliente fecha 5 dias com desconto, monta cada marmita quando o cardápio sai e paga cada uma na entrega.</p>
            {plan && <Field className="mt-3 max-w-40" label="Desconto (%)" type="number" min={1} max={50} required value={discount} onChange={(e) => setDiscount(e.target.value)} />}
          </div>
          <div className="border-t border-line pt-3">
            <label className={`${check} font-semibold`}>
              <input type="checkbox" checked={groups} onChange={(e) => setGroups(e.target.checked)} className="h-5 w-5 accent-teal" />
              Aceitar pedido de empresa
            </label>
            <p className="text-sm text-muted">Cada funcionário monta a sua por um link, e você recebe um pedido só, com o nome de cada pessoa.</p>
          </div>
        </>
      )}
      <ErrorNote error={error} />
      {saved && !error && (
        <p role="status" className="text-sm font-semibold text-teal-deep">
          Encomendas salvas.
        </p>
      )}
      <Button type="submit" busy={busy} className="self-start">
        {busy ? "Salvando…" : "Salvar encomendas"}
      </Button>
    </form>
  );
}
