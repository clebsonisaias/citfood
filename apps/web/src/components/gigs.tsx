"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { GIG_ROLE_LABEL, formatBRL, formatGigTime } from "@citfood/shared";
import { api, type Gig, type OpenGig } from "@/lib/api";

/** O que a pessoa precisa saber para decidir: função, valor, dia e o que está incluído. */
export function GigFacts({ gig: g, state }: { gig: Gig; state: string }) {
  const extras = [g.meal && "Refeição inclusa", g.transport && "Ajuda de transporte", g.needsInvoice && "Pede nota fiscal"].filter(Boolean);
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex items-start justify-between gap-3">
        <h3 className="font-semibold">{GIG_ROLE_LABEL[g.role]}</h3>
        <p className="flex-none font-semibold text-teal-deep">{formatBRL(g.pay)}</p>
      </div>
      <p className="text-sm first-letter:uppercase">{formatGigTime(new Date(g.startsAt), new Date(g.endsAt), state)}</p>
      <p className="text-sm text-muted">
        {g.contract === "intermittent" ? "Contrato intermitente, com carteira assinada" : "Diária avulsa, sem carteira assinada"}
        {extras.length > 0 && ` · ${extras.join(" · ")}`}
      </p>
      {g.notes && <p className="whitespace-pre-line break-words text-sm">{g.notes}</p>}
    </div>
  );
}

/** Na tela inicial, só quando há vaga aberta. */
export function GigsBanner() {
  const [gigs, setGigs] = useState<OpenGig[]>([]);
  useEffect(() => {
    api<{ gigs: OpenGig[] }>("/gigs")
      .then((r) => setGigs(r.gigs))
      .catch(() => {});
  }, []);
  if (!gigs.length) return null;
  const stores = new Set(gigs.map((g) => g.store.slug)).size;
  return (
    <section aria-label="Vagas de diária" className="px-5 pt-7">
      <Link href="/vagas" className="flex min-h-11 items-center justify-between gap-4 rounded-2xl border border-line bg-white p-4 hover:border-teal">
        <span className="flex flex-col">
          <span className="font-semibold">Trabalhe por um dia</span>
          <span className="text-sm text-muted">{stores === 1 ? "1 restaurante está contratando" : `${stores} restaurantes estão contratando`}</span>
        </span>
        <span className="flex-none text-sm font-semibold text-teal-deep">Ver vagas</span>
      </Link>
    </section>
  );
}
