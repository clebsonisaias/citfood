"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { BUTTON_HUB_SILENT_MINUTES, DINING_METHODS, LOW_BATTERY, type DiningMethod, type SpotKind, type StaffRole } from "@citfood/shared";
import { Logo } from "@/components/logo";
import { QrCode } from "@/components/qr-code";
import { Button, ErrorNote, Field, SelectField, Skeleton, buttonClass } from "@/components/ui";
import { API, api, type DiningSetup, type OwnStore } from "@/lib/api";
import { DINING_ROLE_LABEL, METHOD_LABEL, elapsed, spotLabel } from "@/lib/dining";
import { useAction } from "@/lib/hooks";

const CARD = "flex flex-col gap-4 rounded-2xl border border-line bg-white p-5";

export function DiningTab({ store, onSaved }: { store: OwnStore; onSaved: () => Promise<void> }) {
  const [data, setData] = useState<DiningSetup | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(async () => {
    try {
      setData(await api<DiningSetup>("/merchant/dining"));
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
  const { enabled } = data.settings;
  return (
    <div className="flex max-w-xl flex-col gap-5">
      {enabled && (
        <Link href={`/garcom/${store.id}`} className={buttonClass()}>
          Abrir mesas e comandas
        </Link>
      )}
      <Settings
        data={data}
        onSaved={async () => {
          await Promise.all([load(), onSaved()]);
        }}
      />
      {enabled && (
        <>
          <Spots data={data} storeName={store.name} reload={load} />
          <Staff data={data} storeName={store.name} reload={load} />
          <Buttons data={data} reload={load} />
        </>
      )}
    </div>
  );
}

function Settings({ data, onSaved }: { data: DiningSetup; onSaved: () => Promise<void> }) {
  const { settings: s } = data;
  const [enabled, setEnabled] = useState(s.enabled);
  const [receives, setReceives] = useState(s.waiterMethods.length > 0);
  const [methods, setMethods] = useState<DiningMethod[]>(s.waiterMethods);
  const [service, setService] = useState(s.serviceBps ? String(s.serviceBps / 100) : "");
  const [saved, setSaved] = useState(false);
  const { busy, error, setError, run } = useAction();
  const touch = () => setSaved(false);
  return (
    <form
      aria-labelledby="salao-regras"
      className={CARD}
      onChange={touch}
      onSubmit={(e) => {
        e.preventDefault();
        const percent = service.trim() ? Number(service.replace(",", ".")) : 0;
        if (!(percent >= 0 && percent <= 20)) return setError("A taxa de serviço vai de 0 a 20%.");
        if (receives && methods.length === 0) return setError("Marque ao menos uma forma que o garçom pode receber.");
        void run(async () => {
          await api("/merchant/dining/settings", { method: "PUT", body: { enabled, waiterMethods: receives ? methods : [], serviceBps: Math.round(percent * 100) } });
          await onSaved();
          setSaved(true);
        });
      }}
    >
      <div>
        <h3 id="salao-regras" className="font-semibold">
          Atendimento no salão
        </h3>
        <p className="text-sm text-muted">O garçom anota no celular, a cozinha vê no quadro de pedidos e o caixa recebe.</p>
      </div>
      <label className="flex min-h-11 items-center gap-3">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="h-5 w-5 accent-teal" />
        Usar mesas e comandas
      </label>
      {enabled && (
        <>
          <fieldset>
            <legend className="mb-1 text-sm font-semibold">Quem recebe o pagamento?</legend>
            {[
              { value: false, label: "Só o caixa. O garçom manda a conta para lá." },
              { value: true, label: "O garçom também recebe na mesa." },
            ].map((o) => (
              <label key={String(o.value)} className="flex min-h-11 items-center gap-3">
                <input type="radio" name="quem-recebe" checked={receives === o.value} onChange={() => setReceives(o.value)} className="h-5 w-5 accent-teal" />
                {o.label}
              </label>
            ))}
            {receives && (
              <div className="ml-8 flex flex-wrap gap-x-5">
                {DINING_METHODS.map((m) => (
                  <label key={m} className="flex min-h-11 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={methods.includes(m)}
                      onChange={(e) => setMethods((list) => (e.target.checked ? [...list, m] : list.filter((x) => x !== m)))}
                      className="h-5 w-5 accent-teal"
                    />
                    {METHOD_LABEL[m]}
                  </label>
                ))}
              </div>
            )}
          </fieldset>
          <Field label="Taxa de serviço (%)" hint="Deixe vazio para não cobrar. Ela é opcional: o garçom pode tirar se o cliente pedir." inputMode="decimal" value={service} onChange={(e) => setService(e.target.value)} />
        </>
      )}
      <ErrorNote error={error} />
      <p role="status" className="text-sm font-semibold text-teal-deep empty:hidden">
        {saved && "Regras salvas."}
      </p>
      <Button type="submit" busy={busy}>
        Salvar regras do salão
      </Button>
    </form>
  );
}

function Spots({ data, storeName, reload }: { data: DiningSetup; storeName: string; reload: () => Promise<void> }) {
  const [kind, setKind] = useState<SpotKind>("table");
  const [names, setNames] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const { busy, error, setError, run } = useAction();
  useEffect(() => {
    if (!printing) return;
    const t = setTimeout(() => {
      window.print();
      setPrinting(false);
    }, 200);
    return () => clearTimeout(t);
  }, [printing]);
  const tables = data.spots.filter((s) => s.kind === "table");
  const cards = data.spots.filter((s) => s.kind === "card");

  return (
    <section aria-labelledby="salao-mesas" className={CARD}>
      <div>
        <h3 id="salao-mesas" className="font-semibold">
          Mesas e comandas
        </h3>
        <p className="text-sm text-muted">Use mesas, comandas numeradas que ficam com o cliente, ou as duas.</p>
      </div>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const text = names.trim();
          const range = /^(\d+)\s*(?:a|-|até)\s*(\d+)$/i.exec(text);
          if (!text) return setError("Informe os números. Exemplo: 1 a 20.");
          void run(async () => {
            await api("/merchant/dining/spots", { method: "POST", body: range ? { kind, from: Number(range[1]), to: Number(range[2]) } : { kind, name: text } });
            setNames("");
            await reload();
          });
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField label="Tipo" value={kind} onChange={(e) => setKind(e.target.value as SpotKind)}>
            <option value="table">Mesa</option>
            <option value="card">Comanda numerada</option>
          </SelectField>
          <Field label="Números ou nome" hint="Exemplo: 1 a 20, ou Varanda" value={names} onChange={(e) => setNames(e.target.value)} />
        </div>
        <ErrorNote error={error} />
        <Button type="submit" variant="secondary" busy={busy}>
          Cadastrar
        </Button>
      </form>
      {[
        { title: "Mesas", list: tables },
        { title: "Comandas", list: cards },
      ]
        .filter((g) => g.list.length > 0)
        .map((g) => (
          <details key={g.title} className="rounded-xl bg-surface px-4 py-2">
            <summary className="flex min-h-11 cursor-pointer items-center font-semibold">
              {g.title} ({g.list.length})
            </summary>
            <ul className="divide-y divide-line">
              {g.list.map((s) => (
                <li key={s.id} className="flex min-h-12 items-center justify-between gap-3">
                  <span>{spotLabel(s)}</span>
                  <Button
                    variant={removing === s.id ? "danger" : "quiet"}
                    busy={busy}
                    aria-label={`Apagar ${spotLabel(s)}`}
                    onClick={() =>
                      removing === s.id
                        ? void run(async () => {
                            await api(`/merchant/dining/spots/${s.id}`, { method: "DELETE" });
                            setRemoving(null);
                            await reload();
                          })
                        : setRemoving(s.id)
                    }
                  >
                    {removing === s.id ? "Confirmar: apagar" : "Apagar"}
                  </Button>
                </li>
              ))}
            </ul>
          </details>
        ))}
      {tables.length > 0 && (
        <div className="flex flex-col gap-2 border-t border-line pt-4">
          <h4 className="font-semibold">QR code para chamar o garçom</h4>
          <p className="text-sm text-muted">Cole um em cada mesa. O cliente aponta a câmera e toca em “Chamar o garçom”, sem instalar nada. Defina o endereço definitivo do app antes de imprimir muitos.</p>
          <Button variant="secondary" onClick={() => setPrinting(true)}>
            Imprimir QR das mesas
          </Button>
        </div>
      )}
      {printing && <TableCards spots={tables} storeName={storeName} />}
    </section>
  );
}

/** Folha A4 com seis cartões por página, para recortar. Existe só durante a impressão. */
function TableCards({ spots, storeName }: { spots: DiningSetup["spots"]; storeName: string }) {
  return createPortal(
    <div id="cartoes" className="bg-white text-ink">
      <style>{`@media screen{#cartoes{display:none}}
@media print{@page{size:A4;margin:10mm}html,body{background:#fff!important;overflow:visible!important}body>*:not(#cartoes){display:none!important}#cartoes{display:grid;grid-template-columns:1fr 1fr}}`}</style>
      {spots.map((s) => (
        <div key={s.id} className="flex h-[90mm] break-inside-avoid flex-col items-center justify-center gap-[2mm] border border-dashed border-line text-center">
          <p className="text-[13px]">{storeName}</p>
          <p className="text-[26px] font-bold leading-none">{spotLabel(s)}</p>
          <QrCode text={`${window.location.origin}/mesa/${s.token}`} label={`QR code da ${spotLabel(s)}`} className="h-[45mm] w-[45mm]" />
          <p className="text-[15px] font-semibold">Aponte a câmera e chame o garçom</p>
          <Logo tone="dark" size="text-base" />
        </div>
      ))}
    </div>,
    document.body,
  );
}

function Staff({ data, storeName, reload }: { data: DiningSetup; storeName: string; reload: () => Promise<void> }) {
  const [name, setName] = useState("");
  const [role, setRole] = useState<StaffRole>("waiter");
  const [invite, setInvite] = useState<{ name: string; link: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const { busy, error, setError, run } = useAction();
  const text = invite && `${invite.name}, este é seu acesso às comandas de ${storeName}: ${invite.link}`;
  return (
    <section aria-labelledby="salao-equipe" className={CARD}>
      <div>
        <h3 id="salao-equipe" className="font-semibold">
          Equipe
        </h3>
        <p className="text-sm text-muted">Cada pessoa entra com a própria conta, e tudo que ela lança fica com o nome dela. O caixa recebe em qualquer forma e corrige pagamentos.</p>
      </div>
      {data.staff.length > 0 && (
        <ul className="divide-y divide-line">
          {data.staff.map((s) => (
            <li key={s.id} className="flex min-h-14 items-center justify-between gap-3">
              <span>
                <span className="font-semibold">{s.name}</span>
                <span className="block text-sm text-muted">
                  {DINING_ROLE_LABEL[s.role]}
                  {!s.joined && (s.inviteExpiresAt && s.inviteExpiresAt < data.now ? " · convite vencido" : " · ainda não aceitou o convite")}
                </span>
              </span>
              <Button
                variant={removing === s.id ? "danger" : "quiet"}
                busy={busy}
                aria-label={`Tirar ${s.name} da equipe`}
                onClick={() =>
                  removing === s.id
                    ? void run(async () => {
                        await api(`/merchant/dining/staff/${s.id}`, { method: "DELETE" });
                        setRemoving(null);
                        setInvite(null);
                        await reload();
                      })
                    : setRemoving(s.id)
                }
              >
                {removing === s.id ? "Confirmar: tirar" : "Tirar"}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {invite && (
        <div role="status" className="flex flex-col gap-3 rounded-xl border-2 border-teal p-4">
          <p className="text-sm">
            <strong className="font-semibold">Envie este link para {invite.name}.</strong> Ele aparece só agora, vale por 48 horas e uma vez.
          </p>
          <p className="select-all break-all rounded-lg bg-surface p-2 text-sm">{invite.link}</p>
          <div className="flex flex-wrap gap-2">
            <a href={`https://wa.me/?text=${encodeURIComponent(text!)}`} target="_blank" rel="noopener noreferrer" className={buttonClass()}>
              Enviar no WhatsApp
            </a>
            <Button
              variant="secondary"
              onClick={() =>
                navigator.clipboard.writeText(invite.link).then(
                  () => setCopied(true),
                  () => setError("Este navegador não deixou copiar. Selecione o link e copie à mão."),
                )
              }
            >
              {copied ? "Link copiado" : "Copiar link"}
            </Button>
          </div>
        </div>
      )}
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const { invite: token } = await api<{ invite: string }>("/merchant/dining/staff", { method: "POST", body: { name, role } });
            setInvite({ name: name.trim(), link: `${window.location.origin}/garcom/convite/${token}` });
            setCopied(false);
            setName("");
            await reload();
          });
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nome" maxLength={60} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
          <SelectField label="Função" value={role} onChange={(e) => setRole(e.target.value as StaffRole)}>
            <option value="waiter">Garçom</option>
            <option value="cashier">Caixa</option>
          </SelectField>
        </div>
        <ErrorNote error={error} />
        <Button type="submit" variant="secondary" busy={busy}>
          Criar convite
        </Button>
      </form>
    </section>
  );
}

/** Botões físicos: a central manda o sinal e a loja diz em que mesa cada um fica. */
function Buttons({ data, reload }: { data: DiningSetup; reload: () => Promise<void> }) {
  const { settings: s, buttons, spots, now } = data;
  const [key, setKey] = useState<string | null>(null);
  const [replacing, setReplacing] = useState(false);
  const { busy, error, run } = useAction();
  const clock = new Date(now);
  const silent = !s.buttonsSeenAt || clock.getTime() - Date.parse(s.buttonsSeenAt) > BUTTON_HUB_SILENT_MINUTES * 60_000;
  const create = () =>
    void run(async () => {
      setKey((await api<{ key: string }>("/merchant/dining/button-key", { method: "POST" })).key);
      setReplacing(false);
      await reload();
    });
  return (
    <section aria-labelledby="salao-botoes" className={CARD}>
      <div>
        <h3 id="salao-botoes" className="font-semibold">
          Botões de mesa
        </h3>
        <p className="text-sm text-muted">Para quem quer um botão físico em cada mesa. Ele precisa de uma central ligada à internet do restaurante.</p>
      </div>
      {s.hasButtonKey && (
        <p className="text-sm">
          Central:{" "}
          <strong className={`font-semibold ${silent ? "text-red-700" : "text-teal-deep"}`}>
            {!s.buttonsSeenAt ? "ainda não deu sinal" : silent ? `sem sinal há ${elapsed(s.buttonsSeenAt, clock)}` : "funcionando"}
          </strong>
        </p>
      )}
      {key && (
        <div role="status" className="flex flex-col gap-2 rounded-xl border-2 border-teal p-4 text-sm">
          <p>
            <strong className="font-semibold">Copie agora: a chave não aparece de novo.</strong> Ela vai na configuração da central, com o endereço abaixo.
          </p>
          <p className="select-all break-all rounded-lg bg-surface p-2">{key}</p>
          <p className="select-all break-all rounded-lg bg-surface p-2">{API}/buttons/signal</p>
        </div>
      )}
      {buttons.length > 0 && (
        <ul className="flex flex-col gap-3">
          {buttons.map((b) => (
            <li key={b.buttonId} className="flex flex-col gap-1 rounded-xl bg-surface p-3">
              <SelectField
                label={`Botão ${b.buttonId}`}
                value={b.spotId ?? ""}
                disabled={busy}
                onChange={(e) =>
                  void run(async () => {
                    await api(`/merchant/dining/buttons/${encodeURIComponent(b.buttonId)}`, { method: "PUT", body: { spotId: e.target.value || null } });
                    await reload();
                  })
                }
              >
                <option value="">{b.spotId ? "Esquecer este botão" : "Escolha a mesa"}</option>
                {spots.map((x) => (
                  <option key={x.id} value={x.id}>
                    {spotLabel(x)}
                  </option>
                ))}
              </SelectField>
              <p className="text-sm text-muted">
                Último sinal: {elapsed(b.seenAt, clock)}
                {b.battery !== null && <span className={b.battery <= LOW_BATTERY ? "font-semibold text-red-700" : ""}> · pilha {b.battery}%</span>}
              </p>
            </li>
          ))}
        </ul>
      )}
      {s.hasButtonKey && <p className="text-sm text-muted">Para cadastrar um botão, aperte-o uma vez e toque em “Procurar botões”.</p>}
      <ErrorNote error={error} />
      <div className="flex flex-wrap gap-2">
        {s.hasButtonKey && (
          <Button variant="secondary" onClick={() => void reload()}>
            Procurar botões
          </Button>
        )}
        {!s.hasButtonKey || replacing ? (
          <Button variant={replacing ? "danger" : "secondary"} busy={busy} onClick={create}>
            {replacing ? "Confirmar: a central atual vai parar" : "Criar chave da central"}
          </Button>
        ) : (
          <Button variant="quiet" onClick={() => setReplacing(true)}>
            Trocar a chave
          </Button>
        )}
      </div>
    </section>
  );
}
