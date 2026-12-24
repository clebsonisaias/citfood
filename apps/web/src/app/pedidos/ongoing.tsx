"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { formatSlot, storeTimeZone } from "@citfood/shared";
import { api, type PlanView } from "@/lib/api";

interface OpenGroup {
  token: string;
  title: string;
  scheduledFor: string;
  storeName: string;
  state: string;
  entries: number;
}

/** Planos ativos e pedidos de empresa ainda não enviados, no topo de Meus pedidos. */
export function Ongoing() {
  const [plans, setPlans] = useState<PlanView[]>([]);
  const [groups, setGroups] = useState<OpenGroup[]>([]);
  useEffect(() => {
    // É um atalho: se falhar, a lista de pedidos logo abaixo já mostra o erro.
    api<{ plans: PlanView[] }>("/plans").then((r) => setPlans(r.plans), () => {});
    api<{ groups: OpenGroup[] }>("/groups").then((r) => setGroups(r.groups), () => {});
  }, []);
  const item = "flex flex-col gap-1 rounded-2xl border-2 border-teal bg-white p-4 hover:border-teal-deep";
  return (
    <>
      {plans.map((p) => {
        const ready = p.days.filter((d) => d.state === "open").length;
        return (
          <Link key={p.id} href={`/plano/${p.id}`} className={item}>
            <span className="font-semibold">Plano semanal · {p.store.name}</span>
            <span className="text-sm text-muted">
              {p.days.filter((d) => d.state === "ordered").length} de {p.days.length} montadas
            </span>
            {ready > 0 && <span className="text-sm font-semibold text-teal-deep">{ready === 1 ? "1 dia pronto para montar" : `${ready} dias prontos para montar`}</span>}
          </Link>
        );
      })}
      {groups.map((g) => (
        <Link key={g.token} href={`/grupo/${g.token}`} className={item}>
          <span className="font-semibold">Pedido de empresa · {g.title}</span>
          <span className="text-sm text-muted">
            {g.storeName} · {formatSlot(new Date(g.scheduledFor), storeTimeZone(g.state))}
          </span>
          <span className="text-sm font-semibold text-teal-deep">{g.entries === 0 ? "Ninguém incluiu ainda" : `${g.entries} ${g.entries === 1 ? "inclusão" : "inclusões"}. Falta enviar.`}</span>
        </Link>
      ))}
    </>
  );
}
