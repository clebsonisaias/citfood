"use client";
import { useEffect, useRef, useState } from "react";
import { formatAddress, type LatLng } from "@citfood/shared";
import { api, ApiError, type SavedAddress } from "@/lib/api";
import { useAction } from "@/lib/hooks";
import { chosenAddress } from "@/lib/storage";
import { Button, Dialog, ErrorNote, Field } from "./ui";

export interface AddressValues {
  street: string;
  number: string;
  complement: string;
  neighborhood: string;
  city: string;
  state: string;
  zip: string;
  coords: LatLng | null;
}
const EMPTY: AddressValues = { street: "", number: "", complement: "", neighborhood: "", city: "", state: "", zip: "", coords: null };

const GPS_ERROR: Record<number, string> = {
  1: "O aparelho não liberou a localização. Autorize nas configurações do navegador ou deixe que buscamos pelo endereço.",
  2: "O aparelho não conseguiu achar sua posição. Tente perto de uma janela.",
  3: "A localização demorou demais. Tente de novo.",
};

/** Campos de endereço: o CEP preenche o resto, e o GPS é opcional para quem está no local. */
export function AddressFields({ value, onChange, gpsLabel }: { value: AddressValues; onChange: (v: AddressValues) => void; gpsLabel: string }) {
  const [cepError, setCepError] = useState<unknown>(null);
  const [gps, setGps] = useState<"idle" | "busy" | string>("idle");
  const current = useRef(value);
  current.current = value;
  const set = (patch: Partial<AddressValues>) => onChange({ ...current.current, ...patch });
  const text = (key: Exclude<keyof AddressValues, "coords">) => ({
    value: value[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => set({ [key]: e.target.value }),
  });

  async function onZip(raw: string) {
    const digits = raw.replace(/\D/g, "").slice(0, 8);
    set({ zip: digits.length > 5 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits });
    setCepError(null);
    if (digits.length !== 8) return;
    try {
      const r = await api<{ street: string; neighborhood: string; city: string; state: string }>(`/geo/cep/${digits}`);
      if (current.current.zip.replace(/\D/g, "") !== digits) return;
      set({
        city: r.city,
        state: r.state,
        street: r.street || current.current.street,
        neighborhood: r.neighborhood || current.current.neighborhood,
      });
    } catch (e) {
      setCepError(e instanceof ApiError && e.code === "GEOCODER_UNAVAILABLE" ? "Não deu para buscar o CEP agora. Preencha o endereço à mão." : e);
    }
  }

  function locate() {
    if (!("geolocation" in navigator)) return setGps("Este navegador não informa a localização.");
    setGps("busy");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        set({ coords: { lat: p.coords.latitude, lng: p.coords.longitude } });
        setGps("idle");
      },
      (e) => setGps(GPS_ERROR[e.code] ?? GPS_ERROR[2]!),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <Field label="CEP" inputMode="numeric" autoComplete="postal-code" required value={value.zip} onChange={(e) => void onZip(e.target.value)} />
      <ErrorNote error={cepError} />
      <Field label="Rua" autoComplete="address-line1" required minLength={2} {...text("street")} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Número" required maxLength={20} {...text("number")} />
        <Field label="Complemento (opcional)" maxLength={120} {...text("complement")} />
      </div>
      <Field label="Bairro" required minLength={2} {...text("neighborhood")} />
      <div className="grid grid-cols-[1fr_5rem] gap-3">
        <Field label="Cidade" autoComplete="address-level2" required minLength={2} {...text("city")} />
        <Field label="UF" autoComplete="address-level1" required maxLength={2} pattern="[A-Za-z]{2}" {...text("state")} />
      </div>
      <div className="flex flex-col gap-2 rounded-xl bg-surface p-3 text-sm">
        {value.coords ? (
          <>
            <p role="status">Usaremos a localização do seu aparelho para calcular a distância.</p>
            <Button variant="quiet" className="self-start" onClick={() => set({ coords: null })}>
              Usar o endereço escrito
            </Button>
          </>
        ) : (
          <>
            <p className="text-muted">Só se você estiver no local: a localização do aparelho é mais precisa.</p>
            <Button variant="secondary" busy={gps === "busy"} onClick={locate}>
              {gps === "busy" ? "Localizando…" : gpsLabel}
            </Button>
          </>
        )}
        {gps !== "idle" && gps !== "busy" && <p role="alert" className="text-red-700">{gps}</p>}
        <p className="text-xs text-muted">
          Mapa: ©{" "}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="underline">
            colaboradores do OpenStreetMap
          </a>
        </p>
      </div>
    </div>
  );
}

/** Escolher um endereço salvo, adicionar outro ou remover. */
export function AddressDialog({ onClose }: { onClose: () => void }) {
  const [list, setList] = useState<SavedAddress[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const selected = chosenAddress.use();
  const { busy, error, setError, run } = useAction();

  useEffect(() => {
    api<{ addresses: SavedAddress[] }>("/me/addresses")
      .then((r) => {
        setList(r.addresses);
        setAdding(r.addresses.length === 0);
      })
      .catch(setError);
  }, [setError]);

  const choose = (id: string) => {
    chosenAddress.set(id);
    onClose();
  };

  if (adding)
    return (
      <Dialog title="Novo endereço" onClose={onClose}>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const r = await api<{ address: SavedAddress }>("/me/addresses", { method: "POST", body: form });
              choose(r.address.id);
            });
          }}
        >
          <AddressFields value={form} onChange={setForm} gpsLabel="Estou neste endereço agora" />
          <ErrorNote error={error} />
          <Button type="submit" busy={busy}>
            {busy ? "Salvando…" : "Salvar endereço"}
          </Button>
        </form>
      </Dialog>
    );

  return (
    <Dialog title="Entregar em" onClose={onClose}>
      <div className="flex flex-col gap-3">
        <ErrorNote error={error} />
        {list?.map((a) => (
          <div key={a.id} className={`flex items-center gap-2 rounded-xl border p-2 ${a.id === selected ? "border-teal bg-teal/5" : "border-line"}`}>
            <button type="button" aria-pressed={a.id === selected} onClick={() => choose(a.id)} className="min-h-11 flex-1 rounded-lg px-2 text-left text-sm">
              {formatAddress(a)}
            </button>
            <Button
              variant="quiet"
              busy={busy}
              onClick={() =>
                void run(async () => {
                  await api(`/me/addresses/${a.id}`, { method: "DELETE" });
                  if (a.id === selected) chosenAddress.set(null);
                  setList((l) => l?.filter((x) => x.id !== a.id) ?? null);
                })
              }
            >
              Remover
            </Button>
          </div>
        ))}
        <Button variant="secondary" onClick={() => setAdding(true)}>
          Adicionar endereço
        </Button>
      </div>
    </Dialog>
  );
}
