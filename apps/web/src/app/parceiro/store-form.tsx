"use client";
import { useId, useState } from "react";
import { STORE_CATEGORIES, formatBRL, isValidDocument, parseBRL, phoneSchema, quoteDeliveryFee, toBRLInput } from "@citfood/shared";
import { AddressFields, type AddressValues } from "@/components/address";
import { Button, ErrorNote, Field, SelectField } from "@/components/ui";
import { api, type OwnStore } from "@/lib/api";
import { useAction } from "@/lib/hooks";
import { formatPhone } from "@/lib/order-text";

const decimal = (s: string) => (/^\d+([.,]\d+)?$/.test(s.trim()) ? Number(s.trim().replace(",", ".")) : NaN);
const km = (n: number) => String(n).replace(".", ",");

export function StoreForm({ store, onSaved }: { store: OwnStore | null; onSaved: () => Promise<void> }) {
  const descriptionId = useId();
  const [f, setF] = useState({
    name: store?.name ?? "",
    description: store?.description ?? "",
    category: store?.category ?? "Lanches",
    phone: store ? formatPhone(store.phone) : "",
    document: store?.document ?? "",
    minOrder: toBRLInput(store?.minOrder ?? 0),
    etaMinutes: String(store?.etaMinutes ?? 45),
    feeBaseKm: km(store?.feeBaseKm ?? 2),
    feeBase: store ? toBRLInput(store.feeBase) : "",
    feePerKm: store ? toBRLInput(store.feePerKm) : "",
    maxKm: km(store?.maxKm ?? 6),
  });
  const [address, setAddress] = useState<AddressValues>({
    street: store?.street ?? "",
    number: store?.number ?? "",
    complement: store?.complement ?? "",
    neighborhood: store?.neighborhood ?? "",
    city: store?.city ?? "",
    state: store?.state ?? "",
    zip: store?.zip ?? "",
    coords: null,
  });
  const [saved, setSaved] = useState(false);
  const { busy, error, setError, run } = useAction();

  const bind = (key: keyof typeof f) => ({
    value: f[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
      setSaved(false);
      setF((p) => ({ ...p, [key]: e.target.value }));
    },
  });

  const fee = { baseKm: decimal(f.feeBaseKm), baseFee: parseBRL(f.feeBase), perKmFee: parseBRL(f.feePerKm), maxKm: decimal(f.maxKm) };
  const feeReady = fee.baseFee !== null && fee.perKmFee !== null && Number.isFinite(fee.baseKm) && Number.isFinite(fee.maxKm);

  /** Exemplo calculado com a mesma regra do servidor, para a loja conferir a própria taxa. */
  function example() {
    if (!feeReady) return null;
    const rule = { baseKm: fee.baseKm, baseFee: fee.baseFee!, perKmFee: fee.perKmFee!, maxKm: fee.maxKm, routeFactor: 1 };
    const parts = [1, 3, 5].flatMap((n) => {
      const q = quoteDeliveryFee(n * 1000, rule);
      return q.available ? [`${n} km: ${formatBRL(q.fee)}`] : [];
    });
    return parts.length ? `Exemplos: ${parts.join(" · ")}` : null;
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const minOrder = parseBRL(f.minOrder);
    if (!phoneSchema.safeParse(f.phone).success) return setError("Digite um telefone com DDD, como (98) 99123-4567.");
    if (!isValidDocument(f.document)) return setError("Confira o CNPJ ou CPF: os números não batem.");
    if (minOrder === null) return setError("Digite o pedido mínimo em reais, como 20,00. Use 0 se não houver.");
    if (!feeReady) return setError("Confira a taxa de entrega: use valores como 5,00 e distâncias como 2,5.");
    void run(async () => {
      await api("/merchant/store", {
        method: store ? "PUT" : "POST",
        body: {
          ...f,
          minOrder,
          etaMinutes: Number(f.etaMinutes),
          feeBaseKm: fee.baseKm,
          feeBase: fee.baseFee,
          feePerKm: fee.perKmFee,
          maxKm: fee.maxKm,
          address,
        },
      });
      setSaved(true);
      await onSaved();
    });
  }

  const review =
    store?.status === "active" &&
    (f.name.trim() !== store.name || !!address.coords || (["street", "number", "city", "state"] as const).some((k) => address[k].trim() !== store[k]));

  const section = "flex flex-col gap-4 rounded-2xl border border-line bg-white p-5";
  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <section className={section} aria-labelledby="dados">
        <h3 id="dados" className="font-semibold">
          Restaurante
        </h3>
        <Field label="Nome" required minLength={2} maxLength={80} {...bind("name")} />
        <SelectField label="Categoria" {...bind("category")}>
          {STORE_CATEGORIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </SelectField>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={descriptionId} className="text-sm font-semibold">
            Descrição (opcional)
          </label>
          <textarea id={descriptionId} rows={2} maxLength={300} className="rounded-xl border border-line px-4 py-3 text-base outline-none focus:border-teal" {...bind("description")} />
        </div>
        <Field label="Telefone" type="tel" required hint="Aparece para o cliente que fez um pedido." {...bind("phone")} />
        <Field
          label="CNPJ ou CPF"
          required
          disabled={!!store && store.status !== "pending"}
          hint={store && store.status !== "pending" ? "Para mudar, fale com a CITmax." : "Só a CITmax vê este dado."}
          {...bind("document")}
        />
      </section>

      <section className={section} aria-labelledby="endereco">
        <h3 id="endereco" className="font-semibold">
          Endereço
        </h3>
        <AddressFields
          value={address}
          onChange={(v) => {
            setSaved(false);
            setAddress(v);
          }}
          gpsLabel="Estou no restaurante agora"
        />
      </section>

      <section className={section} aria-labelledby="entrega">
        <h3 id="entrega" className="font-semibold">
          Entrega e pedido mínimo
        </h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Taxa inicial (R$)" inputMode="decimal" required {...bind("feeBase")} />
          <Field label="Vale até (km)" inputMode="decimal" required {...bind("feeBaseKm")} />
          <Field label="Cada km a mais (R$)" inputMode="decimal" required {...bind("feePerKm")} />
          <Field label="Distância máxima (km)" inputMode="decimal" required {...bind("maxKm")} />
          <Field label="Pedido mínimo (R$)" inputMode="decimal" required hint="Sem contar a entrega." {...bind("minOrder")} />
          <Field label="Tempo até entregar (min)" type="number" min={5} max={180} required {...bind("etaMinutes")} />
        </div>
        {example() && <p className="text-sm text-muted">{example()}</p>}
      </section>

      <ErrorNote error={error} />
      {saved && !error && (
        <p role="status" className="text-sm font-semibold text-teal-deep">
          Dados salvos.
        </p>
      )}
      {review && (
        <p role="status" className="rounded-xl border border-line bg-white p-4 text-sm">
          <strong className="font-semibold">Mudar o nome ou o endereço exige nova aprovação.</strong> O restaurante fecha até a CITmax conferir os dados. Se você usou
          a localização do aparelho e o lugar é o mesmo, ele continua aberto.
        </p>
      )}
      <Button type="submit" busy={busy}>
        {busy ? "Salvando…" : store ? "Salvar dados" : "Enviar cadastro"}
      </Button>
    </form>
  );
}
