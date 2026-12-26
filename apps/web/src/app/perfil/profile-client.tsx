"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AddressDialog } from "@/components/address";
import { Button, ErrorNote, PageHeader, SignInPrompt, Skeleton, buttonClass } from "@/components/ui";
import { api } from "@/lib/api";
import { useAction, useSession } from "@/lib/hooks";
import { chosenAddress } from "@/lib/storage";
import { PasswordDialog } from "./password-dialog";

export function ProfileClient() {
  const { user, offline, retry } = useSession();
  const [addresses, setAddresses] = useState(false);
  const [password, setPassword] = useState(false);
  const { busy, error, run } = useAction();
  const leave = (path: string) =>
    void run(async () => {
      await api(path, { method: "POST" });
      chosenAddress.set(null);
      window.location.assign("/");
    });
  return (
    <>
      <PageHeader title="Perfil" back="/" />
      <div className="flex flex-col gap-3 p-5">
        {offline ? (
          <ErrorNote error="Sem conexão com o servidor.">
            <Button variant="secondary" onClick={retry}>
              Tentar de novo
            </Button>
          </ErrorNote>
        ) : user === undefined ? (
          <Skeleton rows={2} />
        ) : user === null ? (
          <SignInPrompt next="/perfil" text="Entre para ver seus dados e endereços." />
        ) : (
          <>
            <div className="rounded-2xl border border-line bg-white p-4">
              <p className="font-semibold">{user.name}</p>
              <p className="break-all text-sm text-muted">{user.email}</p>
            </div>
            <Button variant="secondary" onClick={() => setAddresses(true)}>
              Ver meus endereços
            </Button>
            <Button variant="secondary" onClick={() => setPassword(true)}>
              Trocar senha
            </Button>
            <Link href="/fidelidade" className={buttonClass("secondary")}>
              Ver fidelidade e avisos
            </Link>
            <Link href="/vagas" className={buttonClass("secondary")}>
              Ver vagas de diária
            </Link>
            <Link href="/parceiro" className={buttonClass("secondary")}>
              {user.roles.includes("merchant") ? "Abrir painel do restaurante" : "Cadastrar meu restaurante"}
            </Link>
            <SalonLink />
            {user.roles.includes("admin") && (
              <Link href="/admin" className={buttonClass("secondary")}>
                Abrir administração
              </Link>
            )}
            <ErrorNote error={error} />
            <Button variant="danger" busy={busy} onClick={() => leave("/auth/logout")}>
              Sair da conta
            </Button>
            <Button variant="quiet" busy={busy} onClick={() => leave("/auth/logout-all")}>
              Sair de todos os aparelhos
            </Button>
          </>
        )}
      </div>
      {password && <PasswordDialog onClose={() => setPassword(false)} />}
      {addresses && <AddressDialog onClose={() => setAddresses(false)} />}
    </>
  );
}

/** Aparece só para quem trabalha no salão de algum restaurante. */
function SalonLink() {
  const [works, setWorks] = useState(false);
  useEffect(() => {
    api<{ stores: unknown[] }>("/dining/stores")
      .then((r) => setWorks(r.stores.length > 0))
      .catch(() => {});
  }, []);
  return works ? (
    <Link href="/garcom" className={buttonClass("secondary")}>
      Abrir comandas do salão
    </Link>
  ) : null;
}
