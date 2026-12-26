"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { GIG_ROLES, GIG_ROLE_LABEL, formatBRL, whatsappNumber, type GigRole, type PublicUser } from "@citfood/shared";
import { GigFacts } from "@/components/gigs";
import { Button, Dialog, EmptyState, ErrorNote, Field, PageHeader, SelectField, Skeleton, buttonClass } from "@/components/ui";
import { api, type MyGigApplication, type OpenGig } from "@/lib/api";
import { useAction, useSession } from "@/lib/hooks";
import { formatPhone } from "@/lib/order-text";

const CARD = "flex flex-col gap-3 rounded-2xl border border-line bg-white p-4";

export function GigsClient() {
  const { user } = useSession();
  const [gigs, setGigs] = useState<OpenGig[] | null>(null);
  const [mine, setMine] = useState<MyGigApplication[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [city, setCity] = useState("");
  const [role, setRole] = useState("");
  const [applying, setApplying] = useState<OpenGig | null>(null);

  const load = useCallback(async () => {
    try {
      const [open, own] = await Promise.all([
        api<{ gigs: OpenGig[] }>("/gigs"),
        user ? api<{ applications: MyGigApplication[] }>("/me/gig-applications") : { applications: [] },
      ]);
      setGigs(open.gigs);
      setMine(own.applications);
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, [user]);
  useEffect(() => void load(), [load]);

  const cities = useMemo(() => [...new Set(gigs?.map((g) => `${g.store.city}, ${g.store.state}`))].sort(), [gigs]);
  const roles = GIG_ROLES.filter((r) => gigs?.some((g) => g.role === r));
  const applied = new Set(mine.map((m) => m.gig.id));
  const shown = gigs?.filter((g) => !applied.has(g.id) && (!city || `${g.store.city}, ${g.store.state}` === city) && (!role || g.role === role));

  return (
    <>
      <PageHeader title="Vagas de diária" back="/" />
      <div className="flex flex-col gap-4 p-5">
        {error ? (
          <ErrorNote error={error}>
            <Button variant="secondary" onClick={() => void load()}>
              Tentar de novo
            </Button>
          </ErrorNote>
        ) : !gigs || !shown ? (
          <Skeleton />
        ) : (
          <>
            {mine.length > 0 && (
              <section aria-labelledby="minhas" className="flex flex-col gap-3">
                <h2 id="minhas" className="text-lg font-semibold">
                  Suas candidaturas
                </h2>
                {mine.map((m) => (
                  <MyApplication key={m.id} application={m} reload={load} />
                ))}
              </section>
            )}
            <section aria-labelledby="abertas" className="flex flex-col gap-3">
              <h2 id="abertas" className="text-lg font-semibold">
                Vagas abertas
              </h2>
              {(cities.length > 1 || roles.length > 1) && (
                <div className="grid grid-cols-2 gap-3">
                  <SelectField label="Cidade" value={city} onChange={(e) => setCity(e.target.value)}>
                    <option value="">Todas</option>
                    {cities.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </SelectField>
                  <SelectField label="Função" value={role} onChange={(e) => setRole(e.target.value as GigRole)}>
                    <option value="">Todas</option>
                    {roles.map((r) => (
                      <option key={r} value={r}>
                        {GIG_ROLE_LABEL[r]}
                      </option>
                    ))}
                  </SelectField>
                </div>
              )}
              {shown.map((g) => (
                <article key={g.id} className={CARD}>
                  <GigFacts gig={g} state={g.store.state} />
                  <p className="text-sm text-muted">
                    {g.store.name}, {g.store.neighborhood}, {g.store.city}
                    {g.left > 1 && ` · ${g.left} vagas`}
                  </p>
                  {user ? (
                    <Button onClick={() => setApplying(g)}>Quero esta diária</Button>
                  ) : (
                    <Link href="/entrar?next=%2Fvagas" className={buttonClass()}>
                      Entrar para se candidatar
                    </Link>
                  )}
                </article>
              ))}
              {shown.length === 0 &&
                (city || role ? (
                  <EmptyState title="Nenhuma vaga com esses filtros" text="Veja as vagas das outras cidades e funções.">
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setCity("");
                        setRole("");
                      }}
                    >
                      Ver todas
                    </Button>
                  </EmptyState>
                ) : (
                  <EmptyState title="Nenhuma vaga nova agora" text="Quando um restaurante anunciar uma diária, ela aparece aqui.">
                    <Button variant="secondary" onClick={() => void load()}>
                      Atualizar
                    </Button>
                  </EmptyState>
                ))}
            </section>
          </>
        )}
      </div>
      {applying && user && (
        <ApplyDialog
          gig={applying}
          user={user}
          onClose={() => setApplying(null)}
          onDone={() => {
            setApplying(null);
            window.scrollTo({ top: 0 });
            void load();
          }}
        />
      )}
    </>
  );
}

function MyApplication({ application: a, reload }: { application: MyGigApplication; reload: () => Promise<void> }) {
  const [leaving, setLeaving] = useState(false);
  const { busy, error, run } = useAction();
  const over = new Date(a.gig.startsAt) <= new Date();
  const text = a.gig.cancelledAt
    ? "O restaurante cancelou esta vaga."
    : a.status === "chosen"
      ? "Esta diária é sua! O restaurante escolheu você."
      : a.status === "declined"
        ? "O restaurante não escolheu você desta vez."
        : over
          ? "A diária já começou e o restaurante não respondeu."
          : "Esperando a resposta do restaurante.";
  const whatsapp = a.contact && whatsappNumber(a.contact.phone);
  return (
    <article className={CARD}>
      <p role="status" className={`text-sm font-semibold ${a.contact ? "text-teal-deep" : "text-muted"}`}>
        {text}
      </p>
      <GigFacts gig={a.gig} state={a.store.state} />
      <p className="text-sm text-muted">
        {a.store.name}, {a.store.neighborhood}, {a.store.city}
      </p>
      {a.contact && (
        <>
          <p className="text-sm">
            Endereço: {a.contact.street}, {a.contact.number}
            {a.contact.complement && `, ${a.contact.complement}`}
            <br />
            Telefone: {formatPhone(a.contact.phone)}
          </p>
          <p className="text-sm text-muted">Combine por escrito o valor, o horário e a forma de pagamento.</p>
          {whatsapp && (
            <a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noopener noreferrer" className={buttonClass()}>
              Falar no WhatsApp
            </a>
          )}
        </>
      )}
      <ErrorNote error={error} />
      {!over && !a.gig.cancelledAt && a.status !== "declined" && (
        <Button variant="quiet" onClick={() => setLeaving(true)}>
          Desistir desta vaga
        </Button>
      )}
      {leaving && (
        <Dialog title="Desistir desta vaga?" onClose={() => setLeaving(false)}>
          <div className="flex flex-col gap-4">
            <p className="text-sm">{a.status === "chosen" ? "O restaurante conta com você neste dia. Avise também por telefone." : "O restaurante deixa de ver sua candidatura."}</p>
            <ErrorNote error={error} />
            <Button
              variant="danger"
              busy={busy}
              onClick={() =>
                void run(async () => {
                  await api(`/me/gig-applications/${a.id}`, { method: "DELETE" });
                  await reload();
                })
              }
            >
              Desistir da vaga
            </Button>
            <Button variant="secondary" onClick={() => setLeaving(false)}>
              Continuar na vaga
            </Button>
          </div>
        </Dialog>
      )}
    </article>
  );
}

function ApplyDialog({ gig, user, onClose, onDone }: { gig: OpenGig; user: PublicUser; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(user.name);
  const [phone, setPhone] = useState(user.phone ?? "");
  const [experience, setExperience] = useState("");
  const [invoice, setInvoice] = useState(gig.needsInvoice);
  const [adult, setAdult] = useState(false);
  const { busy, error, run } = useAction();
  return (
    <Dialog title={`${GIG_ROLE_LABEL[gig.role]}, ${formatBRL(gig.pay)}`} onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await api(`/gigs/${gig.id}/apply`, { method: "POST", body: { name, phone, experience, issuesInvoice: invoice, adult } });
            onDone();
          });
        }}
      >
        <Field label="Seu nome" required minLength={2} maxLength={80} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
        <Field label="Telefone com DDD" hint="De preferência com WhatsApp." type="tel" required autoComplete="tel-national" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <Field label="Sua experiência (opcional)" hint="Ex.: 2 anos como garçom em pizzaria." maxLength={300} value={experience} onChange={(e) => setExperience(e.target.value)} />
        {gig.contract === "autonomous" && (
          <fieldset>
            <legend className="mb-1 text-sm font-semibold">Você emite nota fiscal?</legend>
            {gig.needsInvoice ? (
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input type="checkbox" required checked={invoice} onChange={(e) => setInvoice(e.target.checked)} className="h-5 w-5 flex-none accent-teal" />
                Sim, tenho CNPJ e emito nota. Esta vaga exige.
              </label>
            ) : (
              [
                { value: false, label: "Não, trabalho como pessoa física." },
                { value: true, label: "Sim, tenho CNPJ (MEI ou outro)." },
              ].map((o) => (
                <label key={String(o.value)} className="flex min-h-11 items-center gap-3 text-sm">
                  <input type="radio" name="nota" checked={invoice === o.value} onChange={() => setInvoice(o.value)} className="h-5 w-5 flex-none accent-teal" />
                  {o.label}
                </label>
              ))
            )}
          </fieldset>
        )}
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" required checked={adult} onChange={(e) => setAdult(e.target.checked)} className="h-5 w-5 flex-none accent-teal" />
          Tenho 18 anos ou mais.
        </label>
        <p className="text-xs text-muted">{gig.store.name} vai ver seu nome, telefone e experiência. Apagamos esses dados 90 dias depois da diária.</p>
        <ErrorNote error={error} />
        <Button type="submit" busy={busy}>
          {busy ? "Enviando…" : "Enviar candidatura"}
        </Button>
      </form>
    </Dialog>
  );
}
