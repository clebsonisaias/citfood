"use client";
import { useState } from "react";
import { WEEKDAYS, formatMinute, parseMinute, shiftsOverlap, type Shift } from "@citfood/shared";
import { Button, ErrorNote, Field } from "@/components/ui";
import { api, type OwnStore } from "@/lib/api";
import { useAction } from "@/lib/hooks";

interface ShiftForm {
  key: string;
  day: number;
  open: string;
  close: string;
}
/** Segunda primeiro, como se lê uma semana de trabalho. */
const ORDER = [1, 2, 3, 4, 5, 6, 0];
const newShift = (day: number, open = "18:00", close = "23:00"): ShiftForm => ({ key: crypto.randomUUID(), day, open, close });

export function HoursForm({ store, onSaved }: { store: OwnStore; onSaved: () => Promise<void> }) {
  const [auto, setAuto] = useState(!!store.hours);
  const [shifts, setShifts] = useState<ShiftForm[]>(() => (store.hours ?? []).map((s) => newShift(s.day, formatMinute(s.open), formatMinute(s.close))));
  const [saved, setSaved] = useState(false);
  const { busy, error, setError, run } = useAction();

  const change = (next: ShiftForm[]) => {
    setSaved(false);
    setShifts(next);
  };
  const patch = (key: string, p: Partial<ShiftForm>) => change(shifts.map((s) => (s.key === key ? { ...s, ...p } : s)));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    let hours: Shift[] | null = null;
    if (auto) {
      hours = [];
      for (const s of shifts) {
        const open = parseMinute(s.open);
        const close = parseMinute(s.close);
        if (open === null || close === null) return setError(`Preencha os horários de ${WEEKDAYS[s.day]!.toLowerCase()}.`);
        if (open === close && open !== 0) return setError(`Em ${WEEKDAYS[s.day]!.toLowerCase()}, a abertura e o fechamento estão iguais. Para 24 horas, use 00:00 às 00:00.`);
        hours.push({ day: s.day, open, close });
      }
      if (!hours.length) return setError("Adicione o horário de pelo menos um dia.");
      if (shiftsOverlap(hours)) return setError("Há horários que se cruzam. Confira também os que passam da meia-noite.");
    }
    void run(async () => {
      await api("/merchant/store/hours", { method: "PUT", body: { hours } });
      setSaved(true);
      await onSaved();
    });
  }

  if (store.status !== "active")
    return <p className="rounded-2xl border border-line bg-white p-5 text-sm">Os horários são liberados depois que a CITmax aprovar o restaurante.</p>;

  return (
    <form onSubmit={submit} className="flex max-w-2xl flex-col gap-5">
      <section className="flex flex-col gap-2 rounded-2xl border border-line bg-white p-5">
        <label className="flex min-h-11 items-center gap-3 font-semibold">
          <input
            type="checkbox"
            checked={auto}
            onChange={(e) => {
              setSaved(false);
              setAuto(e.target.checked);
            }}
            className="h-5 w-5 accent-teal"
          />
          Abrir e fechar sozinha
        </label>
        <p className="text-sm text-muted">
          {auto
            ? "A loja abre no horário mesmo com esta tela fechada. Deixe o quadro de pedidos aberto: pedido sem resposta em 8 minutos é recusado e a loja fecha até o próximo horário."
            : "Hoje a loja abre e fecha só pelo botão no quadro de pedidos."}
        </p>
      </section>

      {auto && (
        <ul className="divide-y divide-line rounded-2xl border border-line bg-white px-5">
          {ORDER.map((day) => {
            const list = shifts.filter((s) => s.day === day);
            const name = WEEKDAYS[day]!;
            return (
              <li key={day} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:gap-5">
                <h3 className="w-24 flex-none pt-2.5 font-semibold">{name}</h3>
                <div className="flex flex-1 flex-col gap-3">
                  {list.length === 0 && <p className="pt-2.5 text-sm text-muted">Fechado</p>}
                  {list.map((s) => {
                    const open = parseMinute(s.open);
                    const close = parseMinute(s.close);
                    return (
                      <div key={s.key} className="flex flex-wrap items-end gap-2">
                        <Field className="w-36" label="Abre" aria-label={`${name}, abre`} type="time" required value={s.open} onChange={(e) => patch(s.key, { open: e.target.value })} />
                        <Field className="w-36" label="Fecha" aria-label={`${name}, fecha`} type="time" required value={s.close} onChange={(e) => patch(s.key, { close: e.target.value })} />
                        <Button variant="quiet" aria-label={`Remover horário de ${name}`} onClick={() => change(shifts.filter((x) => x.key !== s.key))}>
                          Remover
                        </Button>
                        {open !== null && close !== null && close <= open && <p className="w-full text-xs text-muted">Fecha no dia seguinte.</p>}
                      </div>
                    );
                  })}
                  <div className="flex flex-wrap gap-2">
                    {list.length < 3 && (
                      <Button variant="quiet" aria-label={`Adicionar horário em ${name}`} onClick={() => change([...shifts, list.length ? newShift(day, "", "") : newShift(day)])}>
                        Adicionar horário
                      </Button>
                    )}
                    {list.length > 0 && (
                      <Button
                        variant="quiet"
                        aria-label={`Repetir ${name} em todos os dias`}
                        onClick={() => change(ORDER.flatMap((d) => (d === day ? list : list.map((s) => newShift(d, s.open, s.close)))))}
                      >
                        Repetir em todos os dias
                      </Button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <ErrorNote error={error} />
      {saved && !error && (
        <p role="status" className="text-sm font-semibold text-teal-deep">
          Horários salvos.
        </p>
      )}
      <Button type="submit" busy={busy} className="self-start">
        {busy ? "Salvando…" : "Salvar horários"}
      </Button>
    </form>
  );
}
