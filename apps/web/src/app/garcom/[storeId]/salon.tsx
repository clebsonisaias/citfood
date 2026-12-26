"use client";
import { createContext, useContext, useEffect, useRef, type ReactNode } from "react";
import { CALL_LATE_SECONDS } from "@citfood/shared";
import { IconBell } from "@/components/icons";
import { Button, EmptyState, ErrorNote, SignInPrompt, Skeleton } from "@/components/ui";
import { useAlarm, useWakeLock } from "@/lib/alarm";
import { ApiError, api, type Floor, type OpenCall } from "@/lib/api";
import { elapsed, spotLabel } from "@/lib/dining";
import { useAction, useLive, useServerNow } from "@/lib/hooks";

interface Salon {
  floor: Floor;
  now: Date;
  /** Início dos endereços da API deste salão. */
  base: string;
  /** Início dos endereços das telas deste salão. */
  home: string;
  reload: () => Promise<void>;
}
const Context = createContext<Salon | null>(null);
export function useSalon(): Salon {
  const s = useContext(Context);
  if (!s) throw new Error("useSalon fora do SalonProvider");
  return s;
}

/** Dados e alertas do salão. Fica acima das telas, para o chamado tocar também com uma comanda aberta. */
export function SalonProvider({ storeId, children }: { storeId: string; children: ReactNode }) {
  const base = `/dining/${encodeURIComponent(storeId)}`;
  const { data: floor, error, reload } = useLive<Floor>(base, 10_000, "dining");
  const now = useServerNow(floor?.now);
  const calls = floor?.calls ?? [];
  // Toca na hora e repete devagar até alguém atender.
  const alarm = useAlarm(calls.length > 0, 8_000);
  useWakeLock(!!floor);

  const ready = floor?.tabs.reduce((n, t) => n + t.ready, 0) ?? 0;
  const before = useRef<{ ready: number; calls: number } | null>(null);
  const { chime } = alarm;
  useEffect(() => {
    if (!floor) return;
    const last = before.current;
    if (last && (ready > last.ready || (last.calls > 0 && calls.length > last.calls))) chime();
    before.current = { ready, calls: calls.length };
  }, [floor, ready, calls.length, chime]);

  if (!floor) {
    if (!error) return <div className="mx-auto max-w-3xl p-5"><Skeleton /></div>;
    const code = error instanceof ApiError ? error.code : null;
    return (
      <div className="mx-auto max-w-md p-5">
        {code === "UNAUTHENTICATED" ? (
          <SignInPrompt next={`/garcom/${storeId}`} text="Use a conta em que você aceitou o convite do restaurante." />
        ) : code === "NOT_FOUND" ? (
          <EmptyState title="Você não está nesta equipe" text="Peça um convite novo ao dono do restaurante." />
        ) : (
          <ErrorNote error={error}>
            <Button variant="secondary" onClick={() => void reload()}>
              Tentar de novo
            </Button>
          </ErrorNote>
        )}
      </div>
    );
  }

  return (
    <Context.Provider value={{ floor, now, base, home: `/garcom/${storeId}`, reload }}>
      {(calls.length > 0 || !alarm.ready || !!error) && (
        <div className="mx-auto flex max-w-3xl flex-col gap-2 px-4 pt-4">
          {!!error && <ErrorNote error="Sem conexão: chamados e contas podem estar desatualizados." />}
          {!alarm.ready && (
            <Button variant="secondary" onClick={() => void alarm.enable(true)}>
              <IconBell className="h-5 w-5" />
              Ativar som dos chamados
            </Button>
          )}
          {calls.map((c) => (
            <CallCard key={c.id} call={c} floor={floor} now={now} base={base} reload={reload} />
          ))}
        </div>
      )}
      {children}
    </Context.Provider>
  );
}

function CallCard({ call: c, floor, now, base, reload }: { call: OpenCall; floor: Floor; now: Date; base: string; reload: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  const spot = floor.spots.find((s) => s.id === c.spotId);
  const late = now.getTime() - Date.parse(c.createdAt) > CALL_LATE_SECONDS * 1000;
  return (
    <div role="alert" className={`flex flex-wrap items-center gap-3 rounded-2xl border-2 bg-white p-3 pl-4 ${late ? "border-red-600" : "border-teal"}`}>
      <p className="mr-auto">
        <span className={`block text-lg font-semibold ${late ? "text-red-700" : "text-teal-deep"}`}>{spot ? spotLabel(spot) : "Mesa"}</span>
        <span className="text-sm">
          {c.kind === "bill" ? "Pediu a conta" : "Está chamando"} · {elapsed(c.createdAt, now)}
          {c.presses > 1 && ` · chamou ${c.presses} vezes`}
        </span>
      </p>
      <Button
        busy={busy}
        onClick={() =>
          void run(async () => {
            await api(`${base}/calls/${c.id}/answer`, { method: "POST" });
            await reload();
          })
        }
      >
        Atender
      </Button>
      <ErrorNote error={error} />
    </div>
  );
}
