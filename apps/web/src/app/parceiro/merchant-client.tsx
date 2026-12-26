"use client";
import { useCallback, useEffect, useState } from "react";
import { Panel, Tabs } from "@/components/panel";
import { Button, ErrorNote, Skeleton } from "@/components/ui";
import { api, type DailyMenu, type MerchantCategory, type OwnStore } from "@/lib/api";
import { AgendaView } from "./agenda";
import { DailyMenuEditor } from "./daily-menu";
import { CustomersTab } from "./customers-tab";
import { DiningTab } from "./dining-tab";
import { DaySummaryView } from "./day-summary";
import { GigsTab } from "./gigs-tab";
import { HoursForm } from "./hours-form";
import { MenuEditor } from "./menu-editor";
import { NeighborhoodsForm } from "./neighborhoods-form";
import { OrderBoard } from "./order-board";
import { SchedulingForm } from "./scheduling-form";
import { ShareStore } from "./share-store";
import { StoreForm } from "./store-form";
import { StorePhoto } from "./store-photo";

interface Data {
  store: OwnStore | null;
  menu: MerchantCategory[];
  daily: DailyMenu | null;
  dining: boolean;
}

export function MerchantClient() {
  return (
    <Panel title="Portal do parceiro" path="/parceiro">
      {(user) => <Dashboard isMerchant={user.roles.includes("merchant")} />}
    </Panel>
  );
}

function Dashboard({ isMerchant }: { isMerchant: boolean }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [tab, setTab] = useState<"orders" | "agenda" | "dining" | "summary" | "menu" | "daily" | "hours" | "customers" | "store" | "share" | "gigs" | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<Data>("/merchant/store"));
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, []);
  useEffect(() => void load(), [load]);

  if (!data)
    return error ? (
      <ErrorNote error={error}>
        <Button variant="secondary" onClick={() => void load()}>
          Tentar de novo
        </Button>
      </ErrorNote>
    ) : (
      <Skeleton />
    );

  const { store, menu, daily, dining } = data;
  if (!store || !daily)
    return (
      <div className="mx-auto max-w-xl">
        <h2 className="text-2xl font-semibold">Cadastre seu restaurante</h2>
        <p className="mb-6 mt-1 text-sm text-muted">Depois de enviar, você já pode montar o cardápio. A CITmax confere os dados antes de liberar os pedidos.</p>
        <StoreForm store={null} onSaved={load} />
      </div>
    );

  const active = store.status === "active";
  // De volta à análise, a loja ainda precisa terminar os pedidos em andamento.
  const hasBoard = store.status !== "pending" || isMerchant;
  const current = tab ?? (active ? "orders" : "menu");
  return (
    <>
      <h2 className="mb-3 text-2xl font-semibold">{store.name}</h2>
      {store.status === "pending" && (
        <p role="status" className="mb-4 rounded-xl border border-line bg-white p-4 text-sm">
          <strong className="font-semibold">Aguardando aprovação da CITmax.</strong>{" "}
          {isMerchant
            ? "Novos pedidos voltam depois da aprovação. Termine normalmente os que já estão em andamento."
            : "Enquanto isso, monte o cardápio. Os pedidos são liberados depois da aprovação."}
        </p>
      )}
      {store.status === "blocked" && (
        <p role="status" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Restaurante bloqueado: ele não aparece para os clientes. Fale com a CITmax.
        </p>
      )}
      <Tabs
        value={current}
        onChange={setTab}
        tabs={[
          ...(hasBoard ? [{ id: "orders" as const, label: "Pedidos" }, { id: "agenda" as const, label: "Encomendas" }] : []),
          ...(isMerchant ? [{ id: "dining" as const, label: "Salão" }, { id: "summary" as const, label: "Resumo do dia" }] : []),
          { id: "menu", label: "Cardápio" },
          { id: "daily", label: "Marmita do dia" },
          { id: "hours", label: "Horários" },
          { id: "customers", label: "Fidelidade e WhatsApp" },
          { id: "store", label: "Dados e entrega" },
          { id: "share", label: "Divulgar" },
          ...(isMerchant ? [{ id: "gigs" as const, label: "Vagas de diária" }] : []),
        ]}
      />
      {/* O quadro continua montado nas outras abas para o alerta de pedido novo não parar. */}
      {hasBoard && (
        <div hidden={current !== "orders"}>
          <OrderBoard canOpen={active} storeId={store.id} dining={dining && isMerchant} storeName={store.name} schedules={!!store.scheduling} />
        </div>
      )}
      {current === "agenda" && (
        <div className="flex flex-col gap-8">
          <AgendaView />
          <SchedulingForm store={store} onSaved={load} />
        </div>
      )}
      {current === "dining" && <DiningTab store={store} onSaved={load} />}
      {current === "summary" && <DaySummaryView />}
      {current === "share" && <ShareStore store={store} />}
      {current === "gigs" && <GigsTab store={store} />}
      {current === "menu" && <MenuEditor menu={menu} mealGroups={daily.groups} reload={load} />}
      {current === "daily" && <DailyMenuEditor daily={daily} menu={menu} reload={load} />}
      {current === "hours" && <HoursForm store={store} onSaved={load} />}
      {current === "customers" && <CustomersTab store={store} />}
      {current === "store" && (
        <div className="flex max-w-xl flex-col gap-8">
          <StorePhoto store={store} reload={load} />
          <StoreForm store={store} onSaved={load} />
          <NeighborhoodsForm store={store} onSaved={load} />
        </div>
      )}
    </>
  );
}
