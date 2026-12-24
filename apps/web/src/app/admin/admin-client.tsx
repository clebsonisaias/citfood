"use client";
import { useState } from "react";
import { TERMINAL_STATUSES, formatAddress, formatBRL, type StoreStatus } from "@citfood/shared";
import { Panel, Tabs } from "@/components/panel";
import { Button, Dialog, EmptyState, ErrorNote, Field, Skeleton } from "@/components/ui";
import { api, type OrderView, type OwnStore } from "@/lib/api";
import { useAction, useLive } from "@/lib/hooks";
import { Users } from "./users";
import { STATUS_LABEL, formatDateTime, formatPhone } from "@/lib/order-text";

type AdminStore = OwnStore & { ownerName: string; ownerEmail: string; orderCount: number };
type AdminOrder = OrderView & { storeName: string };

const STORE_LABEL: Record<StoreStatus, string> = { pending: "Aguardando aprovação", active: "Aprovado", blocked: "Bloqueado" };

export function AdminClient() {
  const [tab, setTab] = useState<"stores" | "orders" | "users">("stores");
  return (
    <Panel title="Administração CITmax" path="/admin" role="admin">
      {() => (
        <>
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { id: "stores", label: "Restaurantes" },
              { id: "orders", label: "Pedidos" },
              { id: "users", label: "Contas" },
            ]}
          />
          {tab === "stores" ? <Stores /> : tab === "orders" ? <Orders /> : <Users />}
        </>
      )}
    </Panel>
  );
}

function Stores() {
  const { data, error, reload } = useLive<{ stores: AdminStore[] }>("/admin/stores", 60_000);
  if (!data) return error ? <ErrorNote error={error} /> : <Skeleton />;
  if (!data.stores.length) return <EmptyState title="Nenhum restaurante cadastrado" text="Os cadastros feitos no Portal do parceiro aparecem aqui para aprovação." />;
  const order: Record<StoreStatus, number> = { pending: 0, active: 1, blocked: 2 };
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {[...data.stores]
        .sort((a, b) => order[a.status] - order[b.status])
        .map((s) => (
          <StoreCard key={s.id} store={s} reload={reload} />
        ))}
    </div>
  );
}

function StoreCard({ store: s, reload }: { store: AdminStore; reload: () => Promise<void> }) {
  const [percent, setPercent] = useState(String(s.commissionBps / 100).replace(".", ","));
  const { busy, error, setError, run } = useAction();
  const value = Number(percent.replace(",", "."));
  const bps = Math.round(value * 100);

  function save(status?: "active" | "blocked") {
    if (status !== "blocked" && (!percent.trim() || !(value >= 0 && value <= 50))) return setError("Digite a comissão entre 0 e 50%.");
    void run(async () => {
      const seenAt = status === "active" ? s.updatedAt : undefined;
      try {
        await api(`/admin/stores/${s.id}`, { method: "PATCH", body: { status, seenAt, ...(status === "blocked" ? {} : { commissionBps: bps }) } });
      } finally {
        await reload(); // se o cadastro mudou, mostra os dados novos junto do aviso
      }
    });
  }

  return (
    <article className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-5">
      <header className="flex items-start justify-between gap-3">
        <h2 className="text-lg font-semibold">{s.name}</h2>
        <span className={`flex-none text-sm font-semibold ${s.status === "blocked" ? "text-red-700" : "text-teal-deep"}`}>{STORE_LABEL[s.status]}</span>
      </header>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm [&_dt]:text-muted [&_dd]:break-words">
        <dt>Categoria</dt>
        <dd>{s.category}</dd>
        <dt>CNPJ ou CPF</dt>
        <dd>{s.document}</dd>
        <dt>Responsável</dt>
        <dd>
          {s.ownerName} ({s.ownerEmail})
        </dd>
        <dt>Telefone</dt>
        <dd>{formatPhone(s.phone)}</dd>
        <dt>Endereço</dt>
        <dd>{formatAddress(s)}</dd>
        <dt>Pedidos</dt>
        <dd>
          {s.orderCount} · {s.isOpen ? "aberto agora" : "fechado agora"}
        </dd>
      </dl>
      <Field label="Comissão (%)" inputMode="decimal" hint="Vale para os próximos pedidos." value={percent} onChange={(e) => setPercent(e.target.value)} />
      <ErrorNote error={error} />
      <div className="flex flex-wrap gap-2">
        {s.status === "active" ? (
          <>
            <Button variant="secondary" busy={busy} disabled={bps === s.commissionBps} onClick={() => save()}>
              Salvar comissão
            </Button>
            <Button variant="danger" busy={busy} onClick={() => save("blocked")}>
              Bloquear restaurante
            </Button>
          </>
        ) : (
          <Button busy={busy} onClick={() => save("active")}>
            {s.status === "pending" ? "Aprovar restaurante" : "Desbloquear restaurante"}
          </Button>
        )}
      </div>
    </article>
  );
}

function Orders() {
  const { data, error, reload } = useLive<{ orders: AdminOrder[] }>("/admin/orders", 15_000);
  const [cancelling, setCancelling] = useState<AdminOrder | null>(null);
  if (!data) return error ? <ErrorNote error={error} /> : <Skeleton />;
  if (!data.orders.length) return <EmptyState title="Nenhum pedido ainda" text="Os 100 pedidos mais recentes aparecem aqui." />;
  return (
    <>
      <ul className="divide-y divide-line rounded-2xl border border-line bg-white">
        {data.orders.map((o) => (
          <li key={o.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 p-4 text-sm">
            <div className="min-w-56 flex-1">
              <p className="font-semibold">
                {o.storeName} · nº {o.number}
              </p>
              <p className="text-muted">
                {formatDateTime(o.createdAt)} · {o.customerName} · {formatPhone(o.customerPhone)}
              </p>
              {o.cancelReason && <p className="text-muted">Motivo: {o.cancelReason}</p>}
            </div>
            <span className="font-medium">{STATUS_LABEL[o.status]}</span>
            <span className="tabular-nums">{formatBRL(o.total)}</span>
            {!TERMINAL_STATUSES.has(o.status) && (
              <Button variant="danger" onClick={() => setCancelling(o)}>
                Cancelar pedido
              </Button>
            )}
          </li>
        ))}
      </ul>
      {cancelling && <CancelDialog order={cancelling} onClose={() => setCancelling(null)} reload={reload} />}
    </>
  );
}

function CancelDialog({ order, onClose, reload }: { order: AdminOrder; onClose: () => void; reload: () => Promise<void> }) {
  const [reason, setReason] = useState("");
  const { busy, error, run } = useAction();
  return (
    <Dialog title={`Cancelar pedido nº ${order.number} de ${order.storeName}?`} onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await api(`/admin/orders/${order.id}/cancel`, { method: "POST", body: { reason } });
            await reload();
            onClose();
          });
        }}
      >
        <p className="text-sm text-muted">Não dá para desfazer. O cliente e o restaurante são avisados.</p>
        <Field label="Motivo" required minLength={3} maxLength={200} hint="O cliente vai ver este texto." value={reason} onChange={(e) => setReason(e.target.value)} />
        <ErrorNote error={error} />
        <Button type="submit" variant="danger" busy={busy}>
          Cancelar pedido nº {order.number}
        </Button>
      </form>
    </Dialog>
  );
}
