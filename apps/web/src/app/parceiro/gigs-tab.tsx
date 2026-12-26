"use client";
import { useState } from "react";
import {
  GIG_DAYS_AHEAD,
  GIG_ROLES,
  GIG_ROLE_LABEL,
  INTERMITTENT_NOTICE_DAYS,
  addDays,
  formatGigTime,
  formatMinute,
  localDay,
  localWeekMinute,
  parseBRL,
  parseMinute,
  storeTimeZone,
  toBRLInput,
  whatsappNumber,
  type GigContract,
  type GigRole,
} from "@citfood/shared";
import { GigFacts } from "@/components/gigs";
import { Button, Dialog, EmptyState, ErrorNote, Field, SelectField, Skeleton, Stepper, buttonClass } from "@/components/ui";
import { api, type MerchantGig, type OwnStore } from "@/lib/api";
import { useAction, usePolling } from "@/lib/hooks";
import { formatPhone } from "@/lib/order-text";

const CARD = "flex flex-col gap-4 rounded-2xl border border-line bg-white p-5";
type Application = MerchantGig["applications"][number];

export function GigsTab({ store }: { store: OwnStore }) {
  const { data, error, reload } = usePolling<{ gigs: MerchantGig[] }>("/merchant/gigs", 30_000);
  const [draft, setDraft] = useState<{ from: MerchantGig | null } | null>(null);
  if (!data)
    return error ? (
      <ErrorNote error={error}>
        <Button variant="secondary" onClick={() => void reload()}>
          Tentar de novo
        </Button>
      </ErrorNote>
    ) : (
      <Skeleton />
    );
  const now = new Date();
  const current = data.gigs.filter((g) => !g.cancelledAt && new Date(g.endsAt) > now);
  const past = data.gigs.filter((g) => g.cancelledAt || new Date(g.endsAt) <= now).reverse();
  return (
    <div className="flex max-w-2xl flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-md text-sm text-muted">Anuncie um dia de trabalho. A vaga aparece para quem usa o CITfood, e você escolhe entre quem se candidatar.</p>
        {store.status === "active" && <Button onClick={() => setDraft({ from: null })}>Anunciar vaga</Button>}
      </div>
      {error ? <ErrorNote error={error} /> : null}
      {current.length === 0 && (
        <EmptyState
          title="Nenhuma vaga aberta"
          text={store.status === "active" ? "Anuncie quando precisar de reforço, como no fim de ano." : "As vagas ficam disponíveis depois que a CITmax aprovar o restaurante."}
        />
      )}
      {current.map((g) => (
        <GigCard key={g.id} gig={g} store={store} reload={reload} onCopy={() => setDraft({ from: g })} />
      ))}
      {past.length > 0 && (
        <details className="rounded-2xl border border-line bg-white p-5">
          <summary className="min-h-11 cursor-pointer content-center font-semibold">Últimos 30 dias ({past.length})</summary>
          <div className="mt-4 flex flex-col gap-5">
            {past.map((g) => (
              <div key={g.id} className="flex flex-col gap-2 border-t border-line pt-4">
                {g.cancelledAt && <p className="text-sm font-semibold text-muted">Cancelada</p>}
                <GigFacts gig={g} state={store.state} />
                {g.applications
                  .filter((a) => a.status === "chosen")
                  .map((a) => (
                    <p key={a.id} className="text-sm">
                      {a.name}, {formatPhone(a.phone)}
                    </p>
                  ))}
                {store.status === "active" && (
                  <Button variant="quiet" className="self-start" onClick={() => setDraft({ from: g })}>
                    Anunciar outra igual
                  </Button>
                )}
              </div>
            ))}
          </div>
        </details>
      )}
      {draft && (
        <GigDialog
          store={store}
          from={draft.from}
          onClose={() => setDraft(null)}
          onSaved={() => {
            setDraft(null);
            void reload();
          }}
        />
      )}
    </div>
  );
}

function GigCard({ gig: g, store, reload, onCopy }: { gig: MerchantGig; store: OwnStore; reload: () => Promise<void>; onCopy: () => void }) {
  const [cancelling, setCancelling] = useState(false);
  const { busy, error, run } = useAction();
  const chosen = g.applications.filter((a) => a.status === "chosen").length;
  const started = new Date(g.startsAt) <= new Date();
  const order = { chosen: 0, applied: 1, declined: 2, withdrawn: 3 };
  return (
    <section aria-label={GIG_ROLE_LABEL[g.role]} className={CARD}>
      <GigFacts gig={g} state={store.state} />
      <p className="text-sm font-semibold">
        {chosen} de {g.slots} {g.slots === 1 ? "vaga preenchida" : "vagas preenchidas"}
      </p>
      {g.applications.length === 0 ? (
        <p className="rounded-xl bg-surface p-3 text-sm text-muted">Ninguém se candidatou ainda.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line border-y border-line">
          {[...g.applications]
            .sort((a, b) => order[a.status] - order[b.status])
            .map((a) => (
              <Applicant key={a.id} application={a} gig={g} store={store} full={chosen >= g.slots} reload={reload} />
            ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={onCopy}>
          Anunciar outra igual
        </Button>
        {!started && (
          <Button variant="danger" onClick={() => setCancelling(true)}>
            Cancelar vaga
          </Button>
        )}
      </div>
      {cancelling && (
        <Dialog title="Cancelar esta vaga?" onClose={() => setCancelling(false)}>
          <div className="flex flex-col gap-4">
            <p className="text-sm">
              Ela sai do ar e não volta.{" "}
              {chosen > 0 && `Avise por telefone ${chosen === 1 ? "a pessoa escolhida" : `as ${chosen} pessoas escolhidas`}: o app só mostra o cancelamento a quem abrir a página de vagas.`}
            </p>
            <ErrorNote error={error} />
            <Button
              variant="danger"
              busy={busy}
              onClick={() =>
                void run(async () => {
                  await api(`/merchant/gigs/${g.id}/cancel`, { method: "POST" });
                  await reload();
                })
              }
            >
              Cancelar vaga
            </Button>
            <Button variant="secondary" onClick={() => setCancelling(false)}>
              Manter vaga
            </Button>
          </div>
        </Dialog>
      )}
    </section>
  );
}

function Applicant({ application: a, gig, store, full, reload }: { application: Application; gig: MerchantGig; store: OwnStore; full: boolean; reload: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  const decide = (status: "applied" | "chosen" | "declined") =>
    void run(async () => {
      try {
        await api(`/merchant/gig-applications/${a.id}`, { method: "PUT", body: { status } });
      } finally {
        await reload();
      }
    });
  const chosen = a.status === "chosen";
  const whatsapp = whatsappNumber(a.phone);
  const message = `Olá, ${a.name}! Aqui é do ${store.name}. Você foi escolhido(a) para a diária de ${GIG_ROLE_LABEL[gig.role].toLowerCase()}: ${formatGigTime(new Date(gig.startsAt), new Date(gig.endsAt), store.state)}. Endereço: ${store.street}, ${store.number}, ${store.neighborhood}. Pode confirmar?`;
  return (
    <li className="flex flex-col gap-2 py-4">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 break-words font-semibold">{a.name}</p>
        {chosen && <span className="flex-none rounded-full bg-mint/15 px-2.5 py-0.5 text-xs font-semibold text-teal-deep">Escolhido(a)</span>}
        {a.status === "declined" && <span className="flex-none text-xs font-semibold text-muted">Recusado(a)</span>}
      </div>
      <p className="text-sm text-muted">
        {formatPhone(a.phone)}
        {gig.contract === "autonomous" && (a.issuesInvoice ? " · Emite nota fiscal" : " · Pessoa física, sem nota")}
      </p>
      {a.experience && <p className="break-words text-sm">{a.experience}</p>}
      {a.otherDays > 0 && gig.contract === "autonomous" && a.status !== "declined" && (
        <p className="rounded-xl bg-surface p-3 text-sm">
          <strong className="font-semibold">
            Já tem {a.otherDays === 1 ? "outra diária" : `outras ${a.otherDays} diárias`} com você em 30 dias.
          </strong>{" "}
          Trabalho que se repete pode virar vínculo de emprego. Se a escala é fixa, use o contrato intermitente ou registre.
        </p>
      )}
      {chosen && gig.contract === "autonomous" && (
        <p className="text-sm text-muted">
          {a.issuesInvoice ? "Peça a nota fiscal do serviço ao pagar." : "Pague com recibo de autônomo (RPA). Seu contador calcula o INSS."}
        </p>
      )}
      {chosen && gig.contract === "intermittent" && <p className="text-sm text-muted">Peça ao contador o contrato por escrito e o registro antes do primeiro dia.</p>}
      <ErrorNote error={error} />
      <div className="flex flex-wrap gap-2">
        {chosen ? (
          <>
            {whatsapp && (
              <a href={`https://wa.me/${whatsapp}?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer" className={buttonClass()}>
                Avisar no WhatsApp
              </a>
            )}
            <Button variant="quiet" busy={busy} onClick={() => decide("applied")}>
              Desfazer escolha
            </Button>
          </>
        ) : (
          <>
            {!full && (
              <Button busy={busy} aria-label={`Escolher ${a.name}`} onClick={() => decide("chosen")}>
                Escolher
              </Button>
            )}
            {a.status === "applied" && (
              <Button variant="quiet" busy={busy} aria-label={`Recusar ${a.name}`} onClick={() => decide("declined")}>
                Recusar
              </Button>
            )}
          </>
        )}
      </div>
    </li>
  );
}

function GigDialog({ store, from, onClose, onSaved }: { store: OwnStore; from: MerchantGig | null; onClose: () => void; onSaved: () => void }) {
  const today = localDay(new Date(), store.state);
  const clock = (iso: string) => formatMinute(localWeekMinute(new Date(iso), storeTimeZone(store.state)) % 1440);
  const [role, setRole] = useState<GigRole>(from?.role ?? "waiter");
  const [contract, setContract] = useState<GigContract>(from?.contract ?? "autonomous");
  const [day, setDay] = useState("");
  const [start, setStart] = useState(from ? clock(from.startsAt) : "18:00");
  const [end, setEnd] = useState(from ? clock(from.endsAt) : "23:00");
  const [pay, setPay] = useState(from ? toBRLInput(from.pay) : "");
  const [slots, setSlots] = useState(from?.slots ?? 1);
  const [meal, setMeal] = useState(from?.meal ?? true);
  const [transport, setTransport] = useState(from?.transport ?? false);
  const [needsInvoice, setNeedsInvoice] = useState(from?.needsInvoice ?? false);
  const [notes, setNotes] = useState(from?.notes ?? "");
  const { busy, error, setError, run } = useAction();
  const overnight = (parseMinute(end) ?? 0) <= (parseMinute(start) ?? 0);
  const short = contract === "intermittent" && !!day && day < addDays(today, INTERMITTENT_NOTICE_DAYS);

  return (
    <Dialog title="Anunciar vaga de diária" onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          const value = parseBRL(pay);
          const [f, t] = [parseMinute(start), parseMinute(end)];
          if (value === null) return setError("Digite o valor da diária, como 150,00.");
          if (f === null || t === null) return setError("Informe o início e o fim.");
          void run(async () => {
            await api("/merchant/gigs", {
              method: "POST",
              body: { role, contract, day, from: f, to: t, pay: value, slots, meal, transport, needsInvoice: contract === "autonomous" && needsInvoice, notes },
            });
            onSaved();
          });
        }}
      >
        <SelectField label="Função" value={role} onChange={(e) => setRole(e.target.value as GigRole)}>
          {GIG_ROLES.map((r) => (
            <option key={r} value={r}>
              {GIG_ROLE_LABEL[r]}
            </option>
          ))}
        </SelectField>
        <Field label="Dia" type="date" required min={today} max={addDays(today, GIG_DAYS_AHEAD)} value={day} onChange={(e) => setDay(e.target.value)} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Início" type="time" required value={start} onChange={(e) => setStart(e.target.value)} />
          <Field label="Fim" type="time" required hint={overnight ? "Termina no dia seguinte." : undefined} value={end} onChange={(e) => setEnd(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 items-start gap-3">
          <Field label="Valor por pessoa (R$)" inputMode="decimal" required value={pay} onChange={(e) => setPay(e.target.value)} />
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold">Vagas</span>
            <Stepper value={slots} onChange={setSlots} max={30} label="vagas" />
          </div>
        </div>
        <fieldset>
          <legend className="mb-1 text-sm font-semibold">Como vai contratar?</legend>
          {[
            { value: "autonomous" as const, label: "Diária avulsa", text: "Para um dia ou outro, sem escala fixa. A pessoa pode recusar e não tem carteira assinada." },
            { value: "intermittent" as const, label: "Contrato intermitente", text: "Para quem você vai chamar várias vezes. Tem carteira assinada e paga por dia trabalhado." },
          ].map((o) => (
            <label key={o.value} className="flex min-h-11 items-start gap-3 py-2">
              <input type="radio" name="contrato" checked={contract === o.value} onChange={() => setContract(o.value)} className="mt-0.5 h-5 w-5 flex-none accent-teal" />
              <span className="flex flex-col">
                <span className="font-semibold">{o.label}</span>
                <span className="text-sm text-muted">{o.text}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {short && (
          <p role="status" className="rounded-xl bg-surface p-3 text-sm">
            No contrato intermitente, a convocação é feita com pelo menos 3 dias corridos de antecedência. Confirme com seu contador.
          </p>
        )}
        <div className="flex flex-col">
          <Check checked={meal} onChange={setMeal} label="Refeição inclusa" />
          <Check checked={transport} onChange={setTransport} label="Ajuda de transporte" />
          {contract === "autonomous" && <Check checked={needsInvoice} onChange={setNeedsInvoice} label="Só aceito quem emite nota fiscal" />}
        </div>
        {contract === "autonomous" && needsInvoice && (
          <p role="status" className="rounded-xl bg-surface p-3 text-sm">
            Menos gente vai poder se candidatar. A nota não evita vínculo de emprego, e garçom não está na lista de ocupações do MEI.
          </p>
        )}
        <Field
          label={role === "other" ? "Qual é a função?" : "Detalhes (opcional)"}
          hint="Não peça sexo, idade, cor, religião ou aparência: a lei proíbe."
          required={role === "other"}
          maxLength={500}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
        <ErrorNote error={error} />
        <Button type="submit" busy={busy}>
          {busy ? "Publicando…" : "Publicar vaga"}
        </Button>
      </form>
    </Dialog>
  );
}

function Check({ checked, onChange, label }: { checked: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <label className="flex min-h-11 items-center gap-3">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5 flex-none accent-teal" />
      {label}
    </label>
  );
}
