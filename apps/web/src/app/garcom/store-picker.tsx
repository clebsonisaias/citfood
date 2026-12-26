"use client";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { DiningRole } from "@citfood/shared";
import { Button, EmptyState, ErrorNote, PageHeader, SignInPrompt, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { DINING_ROLE_LABEL } from "@/lib/dining";
import { useSession } from "@/lib/hooks";

type Job = { id: string; name: string; role: DiningRole };

/** Quem trabalha num restaurante só vai direto para o salão dele. */
export function StorePicker() {
  const router = useRouter();
  const { user, offline, retry } = useSession();
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    if (!user) return;
    api<{ stores: Job[] }>("/dining/stores")
      .then(({ stores }) => (stores.length === 1 ? router.replace(`/garcom/${stores[0]!.id}`) : setJobs(stores)))
      .catch(setError);
  }, [user, router]);

  return (
    <>
      <PageHeader title="Comandas do salão" back="/" />
      <div className="mx-auto flex max-w-md flex-col gap-3 p-5">
        {offline || error ? (
          <ErrorNote error={error ?? "Sem conexão com o servidor."}>
            <Button variant="secondary" onClick={() => (offline ? retry() : window.location.reload())}>
              Tentar de novo
            </Button>
          </ErrorNote>
        ) : user === null ? (
          <SignInPrompt next="/garcom" text="Use a conta em que você aceitou o convite do restaurante." />
        ) : !jobs ? (
          <Skeleton />
        ) : jobs.length === 0 ? (
          <EmptyState title="Nenhum salão nesta conta" text="Peça ao dono do restaurante o convite de garçom ou caixa e abra o link neste aparelho. Se o restaurante é seu, ligue o salão no painel, na aba Salão." />
        ) : (
          jobs.map((j) => (
            <Link key={j.id} href={`/garcom/${j.id}`} className="flex min-h-16 items-center justify-between gap-3 rounded-2xl border border-line bg-white p-4 hover:border-teal">
              <span className="font-semibold">{j.name}</span>
              <span className="text-sm text-muted">{DINING_ROLE_LABEL[j.role]}</span>
            </Link>
          ))
        )}
      </div>
    </>
  );
}
