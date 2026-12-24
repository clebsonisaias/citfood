"use client";
import { useState } from "react";
import { parseBRL, toBRLInput } from "@citfood/shared";
import { Button, ErrorNote, Field } from "@/components/ui";
import { api, type OwnStore } from "@/lib/api";
import { useAction } from "@/lib/hooks";

export function NeighborhoodsForm({ store, onSaved }: { store: OwnStore; onSaved: () => Promise<void> }) {
  const [rows, setRows] = useState(() => store.neighborhoodFees.map((f) => ({ key: crypto.randomUUID(), name: f.name, fee: toBRLInput(f.fee) })));
  const [saved, setSaved] = useState(false);
  const { busy, error, setError, run } = useAction();
  const change = (next: typeof rows) => {
    setSaved(false);
    setRows(next);
  };

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const fees: { name: string; fee: number }[] = [];
    for (const r of rows) {
      const fee = parseBRL(r.fee);
      if (fee === null) return setError(`Confira a taxa de “${r.name}”, como 6,00. Use 0 para entrega grátis.`);
      fees.push({ name: r.name, fee });
    }
    void run(async () => {
      await api("/merchant/store/neighborhoods", { method: "PUT", body: { fees } });
      setSaved(true);
      await onSaved();
    });
  }

  return (
    <form onSubmit={submit} aria-labelledby="bairros" className="flex flex-col gap-4 rounded-2xl border border-line bg-white p-5">
      <div>
        <h3 id="bairros" className="font-semibold">
          Taxa por bairro (opcional)
        </h3>
        <p className="mt-1 text-sm text-muted">
          Nestes bairros de {store.city}, vale a taxa fixa. Nos outros, vale a taxa por km. A distância máxima continua valendo para todos.
        </p>
      </div>
      {rows.map((r) => (
        <div key={r.key} className="flex flex-wrap items-end gap-2">
          <Field
            className="min-w-40 flex-[2]"
            label="Bairro"
            required
            minLength={2}
            maxLength={120}
            value={r.name}
            onChange={(e) => change(rows.map((x) => (x.key === r.key ? { ...x, name: e.target.value } : x)))}
          />
          <Field
            className="min-w-24 flex-1"
            label="Taxa (R$)"
            inputMode="decimal"
            required
            value={r.fee}
            onChange={(e) => change(rows.map((x) => (x.key === r.key ? { ...x, fee: e.target.value } : x)))}
          />
          <Button variant="quiet" aria-label={`Remover bairro ${r.name}`} onClick={() => change(rows.filter((x) => x.key !== r.key))}>
            Remover
          </Button>
        </div>
      ))}
      <Button variant="secondary" className="self-start" onClick={() => change([...rows, { key: crypto.randomUUID(), name: "", fee: "" }])}>
        Adicionar bairro
      </Button>
      <ErrorNote error={error} />
      {saved && !error && (
        <p role="status" className="text-sm font-semibold text-teal-deep">
          Taxas salvas.
        </p>
      )}
      <Button type="submit" busy={busy}>
        {busy ? "Salvando…" : "Salvar bairros"}
      </Button>
    </form>
  );
}
