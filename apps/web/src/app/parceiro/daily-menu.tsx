"use client";
import { useState } from "react";
import { formatBRL, parseBRL, toBRLInput, unmetRules, type MealGroup } from "@citfood/shared";
import { Button, Dialog, EmptyState, ErrorNote, Field, SelectField } from "@/components/ui";
import { api, type DailyMenu, type MerchantCategory } from "@/lib/api";
import { useAction } from "@/lib/hooks";
import { DeleteDialog, newOption, type DialogProps, type OptionForm } from "./menu-editor";

const dayFormat = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit", timeZone: "UTC" });
const dayText = (day: string) => dayFormat.format(new Date(`${day}T00:00:00Z`));

export function DailyMenuEditor({ daily, menu, reload }: { daily: DailyMenu; menu: MerchantCategory[]; reload: () => Promise<void> }) {
  const { groups, days, previous } = daily;
  const [day, setDay] = useState(days[0]!.day);
  /** Marcações ainda não publicadas, por dia: trocar de dia não perde o que foi feito. */
  const [drafts, setDrafts] = useState<Record<string, string[]>>({});
  /** Porções digitadas e ainda não publicadas, por dia. Texto vazio = sem limite. */
  const [portionDrafts, setPortionDrafts] = useState<Record<string, Record<string, string>>>({});
  const [editing, setEditing] = useState<{ kind: "group"; group?: MealGroup } | { kind: "delete"; group: MealGroup } | null>(null);
  const { busy, error, run } = useAction();

  // Se o dia virou com a tela aberta, volta para o primeiro dia válido.
  const index = Math.max(0, days.findIndex((d) => d.day === day));
  const current = days[index]!;
  const known = new Set(groups.flatMap((g) => g.options.map((o) => o.id)));
  const saved = current.itemIds.filter((id) => known.has(id));
  const selected = new Set((drafts[current.day] ?? saved).filter((id) => known.has(id)));
  const portionText = (id: string) => portionDrafts[current.day]?.[id] ?? current.portions[id]?.toString() ?? "";
  const setPortions = (p: Record<string, string>) => setPortionDrafts((d) => ({ ...d, [current.day]: { ...d[current.day], ...p } }));
  const portionsChanged = [...selected].some((id) => portionText(id) !== (current.portions[id]?.toString() ?? ""));
  const dirty = selected.size !== saved.length || saved.some((id) => !selected.has(id)) || portionsChanged;
  const label = index === 0 ? "hoje" : index === 1 ? "amanhã" : dayText(current.day);

  const setSelected = (ids: Iterable<string>) => setDrafts((d) => ({ ...d, [current.day]: [...ids] }));
  const toggle = (id: string) => {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    setSelected(next);
  };
  const last = [...days.slice(0, index)].reverse().find((d) => d.itemIds.length > 0) ?? previous;

  const meals = menu.flatMap((c) => c.products).filter((p) => p.mealRules.length > 0);
  const short = meals.map((p) => ({ name: p.name, unmet: unmetRules(p.mealRules, groups, selected) })).filter((m) => m.unmet.length > 0);

  const close = () => setEditing(null);
  const done = async () => {
    await reload();
    close();
  };
  const publish = () =>
    void run(async () => {
      const limited = [...selected].filter((id) => portionText(id) !== "");
      const portions = Object.fromEntries(limited.map((id) => [id, Number(portionText(id))]));
      await api(`/merchant/daily-menu/${current.day}`, { method: "PUT", body: { itemIds: [...selected], portions } });
      await reload();
      setPortionDrafts(({ [current.day]: _typed, ...rest }) => rest);
      setDrafts(({ [current.day]: _saved, ...rest }) => rest);
    });

  if (groups.length === 0)
    return (
      <>
        <EmptyState
          title="Monte o cardápio do dia da marmita"
          text="Crie grupos como Arroz, Feijão, Proteína e Salada, com tudo o que você costuma servir. Depois, é só marcar o que sai em cada dia."
        >
          <Button onClick={() => setEditing({ kind: "group" })}>Criar grupo</Button>
        </EmptyState>
        {editing?.kind === "group" && <GroupDialog onClose={close} onDone={done} />}
      </>
    );

  return (
    <div className="flex max-w-3xl flex-col gap-5">
      <SelectField label="Cardápio de" value={current.day} onChange={(e) => setDay(e.target.value)}>
        {days.map((d, i) => (
          <option key={d.day} value={d.day}>
            {i === 0 ? "Hoje, " : i === 1 ? "Amanhã, " : ""}
            {dayText(d.day)}
            {d.itemIds.length > 0 ? " (publicado)" : ""}
          </option>
        ))}
      </SelectField>
      <p role="status" className="text-sm text-muted">
        {dirty
          ? "Você tem mudanças ainda não publicadas."
          : saved.length > 0
            ? `Publicado com ${saved.length} ${saved.length === 1 ? "item" : "itens"}.`
            : "Ainda sem cardápio: as marmitas aparecem como indisponíveis neste dia."}
      </p>
      <p className="text-sm text-muted">
        Em Porções, informe quantas você tem no dia, contando as já vendidas. Quando esgota, a comida some para o cliente. Deixe vazio se não tiver limite.
      </p>
      <div className="flex flex-wrap gap-2">
        {last && (
          <Button
            variant="secondary"
            onClick={() => {
              setSelected(last.itemIds);
              setPortions(Object.fromEntries(last.itemIds.map((id) => [id, last.portions[id]?.toString() ?? ""])));
            }}
          >
            Repetir cardápio de {dayText(last.day)}
          </Button>
        )}
        <Button variant="secondary" onClick={() => setEditing({ kind: "group" })}>
          Criar grupo
        </Button>
      </div>

      {groups.map((g) => (
        <fieldset key={g.id} className="min-w-0 rounded-2xl border border-line bg-white p-5">
          <legend className="sr-only">{g.name}</legend>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <h3 className="mr-auto text-lg font-semibold">{g.name}</h3>
            <Button variant="quiet" aria-label={`Editar ${g.name}`} onClick={() => setEditing({ kind: "group", group: g })}>
              Editar
            </Button>
            <Button variant="quiet" aria-label={`Apagar ${g.name}`} onClick={() => setEditing({ kind: "delete", group: g })}>
              Apagar
            </Button>
          </div>
          <div className="grid gap-x-4 sm:grid-cols-2">
            {g.options.map((o) => {
              const sold = current.sold[o.id] ?? 0;
              const total = portionText(o.id);
              return (
                <div key={o.id} className="flex items-center gap-2 rounded-xl px-2 hover:bg-surface">
                  <label className="flex min-h-12 min-w-0 flex-1 items-center gap-3">
                    <input type="checkbox" checked={selected.has(o.id)} onChange={() => toggle(o.id)} className="h-5 w-5 flex-none accent-teal" />
                    <span className="min-w-0">
                      {o.name}
                      {o.price > 0 && <span className="text-sm text-muted"> + {formatBRL(o.price)}</span>}
                      {sold > 0 && (
                        <span className="block text-xs text-muted">
                          {sold} {sold === 1 ? "vendida" : "vendidas"}
                          {selected.has(o.id) && total !== "" && (Number(total) > sold ? `, ${Number(total) === sold + 1 ? "resta" : "restam"} ${Number(total) - sold}` : ", esgotou")}
                        </span>
                      )}
                    </span>
                  </label>
                  {selected.has(o.id) && (
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={9999}
                      step={1}
                      aria-label={`Porções de ${o.name}`}
                      placeholder="Porções"
                      value={total}
                      onChange={(e) => setPortions({ [o.id]: e.target.value.replace(/\D/g, "").slice(0, 4) })}
                      className="h-11 w-24 flex-none rounded-xl border border-line bg-white px-3 text-base outline-none focus:border-teal"
                    />
                  )}
                </div>
              );
            })}
          </div>
        </fieldset>
      ))}

      {meals.length === 0 && (
        <p className="rounded-xl border border-line bg-white p-4 text-sm">
          Falta criar as marmitas. Na aba Cardápio, adicione um item (por exemplo, Marmita P) e escolha os grupos em “Montagem da marmita”.
        </p>
      )}
      {selected.size > 0 && short.length > 0 && (
        <div role="status" className="rounded-xl border border-line bg-white p-4 text-sm">
          <p className="font-semibold">Com essas marcações, ficam indisponíveis:</p>
          <ul className="mt-1 list-disc pl-5">
            {short.map((m) => (
              <li key={m.name}>
                {m.name}: {m.unmet.map((u) => `precisa de ${u.min} em ${u.group} e tem ${u.have}`).join("; ")}
              </li>
            ))}
          </ul>
        </div>
      )}
      <ErrorNote error={error} />
      <Button className="min-h-14 sm:self-start" busy={busy} disabled={!dirty || busy} onClick={publish}>
        {busy ? "Publicando…" : selected.size === 0 && saved.length > 0 ? `Tirar cardápio de ${label} do ar` : `Publicar cardápio de ${label}`}
      </Button>

      {editing?.kind === "group" && <GroupDialog group={editing.group} onClose={close} onDone={done} />}
      {editing?.kind === "delete" && (
        <DeleteDialog what={editing.group.name} path={`/merchant/meal-groups/${editing.group.id}`} onClose={close} onDone={done} />
      )}
    </div>
  );
}

function GroupDialog({ group, onClose, onDone }: DialogProps & { group?: MealGroup }) {
  const [name, setName] = useState(group?.name ?? "");
  const [options, setOptions] = useState<OptionForm[]>(
    () => group?.options.map((o) => ({ key: o.id, id: o.id, name: o.name, price: toBRLInput(o.price) })) ?? [newOption()],
  );
  const { busy, error, setError, run } = useAction();
  const patch = (key: string, p: Partial<OptionForm>) => setOptions((os) => os.map((o) => (o.key === key ? { ...o, ...p } : o)));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const body: { name: string; options: { id?: string; name: string; price: number }[] } = { name, options: [] };
    for (const o of options) {
      const price = parseBRL(o.price);
      if (price === null) return setError(`Confira o preço de “${o.name}”, como 2,50 ou 0.`);
      body.options.push({ id: o.id, name: o.name, price });
    }
    void run(async () => {
      await api(group ? `/merchant/meal-groups/${group.id}` : "/merchant/meal-groups", { method: group ? "PUT" : "POST", body });
      await onDone();
    });
  }

  return (
    <Dialog title={group ? `Editar ${group.name}` : "Criar grupo"} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Nome do grupo" required maxLength={60} hint="Por exemplo: Feijão ou Proteína." value={name} onChange={(e) => setName(e.target.value)} />
        <p className="text-sm text-muted">Liste tudo o que você costuma servir neste grupo. O que sai em cada dia você marca depois.</p>
        {options.map((o) => (
          <div key={o.key} className="flex flex-wrap items-end gap-2 border-t border-line pt-3">
            <Field className="min-w-32 flex-[2]" label="Comida" required maxLength={60} value={o.name} onChange={(e) => patch(o.key, { name: e.target.value })} />
            <Field className="min-w-24 flex-1" label="A mais (R$)" inputMode="decimal" required value={o.price} onChange={(e) => patch(o.key, { price: e.target.value })} />
            {options.length > 1 && (
              <Button variant="quiet" aria-label={`Remover ${o.name}`} onClick={() => setOptions((os) => os.filter((x) => x.key !== o.key))}>
                Remover
              </Button>
            )}
          </div>
        ))}
        {options.length < 40 && (
          <Button variant="secondary" onClick={() => setOptions((os) => [...os, newOption()])}>
            Adicionar comida
          </Button>
        )}
        <ErrorNote error={error} />
        <Button type="submit" busy={busy}>
          {busy ? "Salvando…" : "Salvar grupo"}
        </Button>
      </form>
    </Dialog>
  );
}
