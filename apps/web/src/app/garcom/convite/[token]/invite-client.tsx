"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { StaffRole } from "@citfood/shared";
import { Button, ErrorNote, PageHeader, SignInPrompt, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { DINING_ROLE_LABEL } from "@/lib/dining";
import { useAction, useSession } from "@/lib/hooks";

export function InviteClient({ token }: { token: string }) {
  const router = useRouter();
  const { user, offline } = useSession();
  const [invite, setInvite] = useState<{ name: string; role: StaffRole; storeName: string } | null>(null);
  const { busy, error, setError, run } = useAction();
  const path = `/dining/invites/${encodeURIComponent(token)}`;
  useEffect(() => {
    if (user) api<typeof invite>(path).then(setInvite).catch(setError);
  }, [user, path, setError]);

  return (
    <>
      <PageHeader title="Convite da equipe" back="/" />
      <div className="mx-auto flex max-w-md flex-col gap-4 p-5">
        {user === null ? (
          <SignInPrompt next={`/garcom/convite/${token}`} text="Entre ou crie sua conta para aceitar o convite do restaurante." />
        ) : invite ? (
          <section className="flex flex-col gap-4 rounded-2xl border border-line bg-white p-5">
            <h2 className="text-xl font-semibold">
              {invite.storeName} convidou {invite.name}
            </h2>
            <p>
              Função: <strong className="font-semibold">{DINING_ROLE_LABEL[invite.role]}</strong>. O que você lançar nas comandas fica registrado com esse nome.
            </p>
            <Button
              busy={busy}
              onClick={() =>
                void run(async () => {
                  const { storeId } = await api<{ storeId: string }>(path, { method: "POST" });
                  router.replace(`/garcom/${storeId}`);
                })
              }
            >
              Aceitar convite
            </Button>
          </section>
        ) : (
          !error && !offline && <Skeleton rows={1} />
        )}
        <ErrorNote error={offline ? "Sem conexão com o servidor. Recarregue a página." : error} />
      </div>
    </>
  );
}
