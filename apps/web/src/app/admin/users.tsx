"use client";
import { useState } from "react";
import type { Role, UserStatus } from "@citfood/shared";
import { Button, Dialog, ErrorNote, Field } from "@/components/ui";
import { api, type PublicUser } from "@/lib/api";
import { useAction } from "@/lib/hooks";
import { formatDateTime, formatPhone } from "@/lib/order-text";

type Account = PublicUser & { status: UserStatus; createdAt: string };
type Removable = Exclude<Role, "customer">;

const ROLE_LABEL: Record<Role, string> = { customer: "Cliente", merchant: "Parceiro", courier: "Entregador", admin: "Admin" };

/** Busca uma conta pelo e-mail para bloquear ou tirar acessos. */
export function Users() {
  const [email, setEmail] = useState("");
  const [account, setAccount] = useState<Account | null>(null);
  const [confirm, setConfirm] = useState<"block" | Removable | null>(null);
  const { busy, error, run } = useAction();

  return (
    <div className="flex max-w-xl flex-col gap-4">
      <form
        className="flex flex-col gap-4 rounded-2xl border border-line bg-white p-5"
        onSubmit={(e) => {
          e.preventDefault();
          setAccount(null);
          void run(async () => setAccount((await api<{ user: Account }>("/admin/users/find", { method: "POST", body: { email } })).user));
        }}
      >
        <Field label="E-mail da conta" type="email" autoCapitalize="none" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <Button type="submit" busy={busy}>
          Buscar conta
        </Button>
      </form>
      <ErrorNote error={error} />
      {account && (
        <article className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-5">
          <header className="flex items-start justify-between gap-3">
            <h2 className="text-lg font-semibold">{account.name}</h2>
            <span className={`flex-none text-sm font-semibold ${account.status === "blocked" ? "text-red-700" : "text-teal-deep"}`}>
              {account.status === "blocked" ? "Bloqueada" : "Ativa"}
            </span>
          </header>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm [&_dt]:text-muted [&_dd]:break-words">
            <dt>E-mail</dt>
            <dd>{account.email}</dd>
            <dt>Telefone</dt>
            <dd>{account.phone ? formatPhone(account.phone) : "Não informado"}</dd>
            <dt>Acessos</dt>
            <dd>{account.roles.map((r) => ROLE_LABEL[r]).join(", ")}</dd>
            <dt>Criada em</dt>
            <dd>{formatDateTime(account.createdAt)}</dd>
          </dl>
          <div className="flex flex-wrap gap-2">
            {account.roles.map(
              (r) =>
                r !== "customer" && (
                  <Button key={r} variant="danger" onClick={() => setConfirm(r)}>
                    Tirar acesso de {ROLE_LABEL[r].toLowerCase()}
                  </Button>
                ),
            )}
            {account.status === "active" ? (
              <Button variant="danger" onClick={() => setConfirm("block")}>
                Bloquear conta
              </Button>
            ) : (
              <Button
                busy={busy}
                onClick={() =>
                  void run(async () => {
                    await api(`/admin/users/${account.id}`, { method: "PATCH", body: { status: "active" } });
                    setAccount({ ...account, status: "active" });
                  })
                }
              >
                Desbloquear conta
              </Button>
            )}
          </div>
        </article>
      )}
      {account && confirm && <ConfirmDialog account={account} action={confirm} onClose={() => setConfirm(null)} onDone={setAccount} />}
    </div>
  );
}

function ConfirmDialog(props: { account: Account; action: "block" | Removable; onClose: () => void; onDone: (a: Account) => void }) {
  const { account, action, onClose, onDone } = props;
  const { busy, error, run } = useAction();
  const role = action === "block" ? null : action;
  const verb = role ? `Tirar acesso de ${ROLE_LABEL[role].toLowerCase()}` : "Bloquear conta";
  const store = !role || role === "merchant" ? " Se a conta tem restaurante, ele também é bloqueado e só volta quando você o desbloquear." : "";
  return (
    <Dialog title={`${verb}: ${account.name}?`} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted">
          {role ? "A pessoa perde este acesso na hora." : "A pessoa sai de todos os aparelhos e não consegue mais entrar."}
          {store}
        </p>
        <ErrorNote error={error} />
        <Button
          variant="danger"
          busy={busy}
          onClick={() =>
            void run(async () => {
              if (role) {
                const { roles } = await api<{ roles: Role[] }>(`/admin/users/${account.id}/roles/${role}`, { method: "DELETE" });
                onDone({ ...account, roles });
              } else {
                await api(`/admin/users/${account.id}`, { method: "PATCH", body: { status: "blocked" } });
                onDone({ ...account, status: "blocked" });
              }
              onClose();
            })
          }
        >
          {verb}
        </Button>
      </div>
    </Dialog>
  );
}
