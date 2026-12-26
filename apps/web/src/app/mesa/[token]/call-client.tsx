"use client";
import type { CallKind, SpotKind } from "@citfood/shared";
import { IconBell } from "@/components/icons";
import { Logo } from "@/components/logo";
import { Button, ErrorNote, Skeleton } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import { spotLabel } from "@/lib/dining";
import { useAction, usePolling } from "@/lib/hooks";

interface TablePage {
  storeName: string;
  spot: { kind: SpotKind; name: string };
  call: { kind: CallKind; createdAt: string } | null;
}

/** Página do QR code da mesa: funciona sem conta e sem instalar nada. */
export function CallClient({ token }: { token: string }) {
  const path = `/calls/${encodeURIComponent(token)}`;
  const { data, error, reload } = usePolling<TablePage>(path, 5_000);
  const action = useAction();
  const call = (kind: CallKind) =>
    void action.run(async () => {
      await api(path, { method: "POST", body: { kind } });
      navigator.vibrate?.(100);
      await reload();
    });
  const gone = error instanceof ApiError && error.status === 404;

  return (
    <div className="flex flex-1 flex-col gap-6 p-6">
      <Logo tone="dark" size="text-2xl" />
      {!data || gone ? (
        error ? <ErrorNote error={error} /> : <Skeleton rows={2} />
      ) : (
        <>
          <div>
            <p className="text-muted">{data.storeName}</p>
            <h1 className="text-4xl font-semibold">{spotLabel(data.spot)}</h1>
          </div>
          <p role="status" className={`rounded-2xl border p-4 ${data.call ? "border-teal bg-teal/10 text-teal-deep" : "border-line bg-white"}`}>
            {data.call ? (
              <>
                <strong className="block text-lg font-semibold">{data.call.kind === "bill" ? "Você pediu a conta" : "O garçom foi avisado"}</strong>
                Já já alguém vem até você. Pode deixar o celular de lado.
              </>
            ) : (
              "Toque para avisar a equipe. Não precisa levantar a mão."
            )}
          </p>
          <div className="flex flex-col gap-3">
            <Button className="min-h-20 text-xl" busy={action.busy} variant={data.call ? "secondary" : "primary"} onClick={() => call("waiter")}>
              <IconBell className="h-6 w-6" />
              {data.call ? "Chamar de novo" : "Chamar o garçom"}
            </Button>
            {data.call?.kind !== "bill" && (
              <Button className="min-h-14" variant="secondary" busy={action.busy} onClick={() => call("bill")}>
                Pedir a conta
              </Button>
            )}
          </div>
          <ErrorNote error={action.error ?? (error ? "Sem conexão. Confira o Wi-Fi ou chame o garçom com um aceno." : null)} />
        </>
      )}
    </div>
  );
}
