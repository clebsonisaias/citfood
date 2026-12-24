"use client";
import { useEffect, useId, useRef, useState } from "react";
import { formatBRL, parseBRL, toBRLInput, type MealGroup, type ProductInputForm } from "@citfood/shared";
import { IconPlus } from "@/components/icons";
import { Button, Dialog, EmptyState, ErrorNote, Field, SelectField } from "@/components/ui";
import { api, type MerchantCategory, type MerchantProduct } from "@/lib/api";
import { useAction } from "@/lib/hooks";
import { photoUrl, sendPhoto } from "@/lib/photos";
import { MealRulesFields, readRules, toRulesForm } from "./meal-rules";
import { PhotoPicker } from "./photo-picker";

export interface OptionForm {
  key: string;
  id?: string;
  name: string;
  price: string;
}
interface GroupForm {
  key: string;
  id?: string;
  name: string;
  min: string;
  max: string;
  options: OptionForm[];
}
export const newOption = (): OptionForm => ({ key: crypto.randomUUID(), name: "", price: "0,00" });
const newGroup = (): GroupForm => ({ key: crypto.randomUUID(), name: "", min: "0", max: "1", options: [newOption()] });

type Editing =
  | { kind: "category"; category?: MerchantCategory }
  | { kind: "product"; categoryId: string; product?: MerchantProduct }
  | { kind: "delete"; what: string; path: string };

export function MenuEditor({ menu, mealGroups, reload }: { menu: MerchantCategory[]; mealGroups: MealGroup[]; reload: () => Promise<void> }) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const { busy, error, run } = useAction();
  const close = () => setEditing(null);
  const done = async () => {
    await reload();
    close();
  };

  return (
    <div className="flex flex-col gap-6">
      <ErrorNote error={error} />
      {menu.length === 0 ? (
        <EmptyState title="Comece pela primeira categoria" text="Por exemplo: Lanches, Bebidas ou Sobremesas. Depois, adicione os itens.">
          <Button onClick={() => setEditing({ kind: "category" })}>Criar categoria</Button>
        </EmptyState>
      ) : (
        <Button variant="secondary" className="self-start" onClick={() => setEditing({ kind: "category" })}>
          Criar categoria
        </Button>
      )}
      {menu.map((c) => (
        <section key={c.id} aria-labelledby={`c-${c.id}`} className="rounded-2xl border border-line bg-white p-5">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <h3 id={`c-${c.id}`} className="mr-auto text-lg font-semibold">
              {c.name}
            </h3>
            <Button variant="quiet" onClick={() => setEditing({ kind: "category", category: c })}>
              Renomear
            </Button>
            {c.products.length === 0 && (
              <Button variant="quiet" onClick={() => setEditing({ kind: "delete", what: c.name, path: `/merchant/categories/${c.id}` })}>
                Apagar
              </Button>
            )}
            <Button variant="secondary" onClick={() => setEditing({ kind: "product", categoryId: c.id })}>
              <IconPlus className="h-4 w-4" />
              Adicionar item
            </Button>
          </div>
          {c.products.length === 0 ? (
            <p className="text-sm text-muted">Nenhum item nesta categoria.</p>
          ) : (
            <ul className="divide-y divide-line">
              {c.products.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                  {p.photoId && <img src={photoUrl(p.photoId, "thumb")} alt="" width={56} height={56} loading="lazy" className="h-14 w-14 flex-none rounded-xl object-cover" />}
                  <div className="min-w-40 flex-1">
                    <p className={`font-medium ${p.available ? "" : "text-muted"}`}>{p.name}</p>
                    <p className="text-sm text-muted">
                      {formatBRL(p.price)}
                      {!p.photoId && " · Sem foto"}
                      {p.mealRules.length > 0 && " · Marmita com o cardápio do dia"}
                      {p.optionGroups.length > 0 && ` · ${p.optionGroups.map((g) => g.name).join(", ")}`}
                    </p>
                  </div>
                  <label className="flex min-h-11 items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={p.available}
                      disabled={busy}
                      onChange={(e) => {
                        const available = e.target.checked;
                        void run(async () => {
                          await api(`/merchant/products/${p.id}/available`, { method: "POST", body: { available } });
                          await reload();
                        });
                      }}
                      className="h-5 w-5 accent-teal"
                    />
                    Disponível
                  </label>
                  <Button variant="quiet" aria-label={`Editar ${p.name}`} onClick={() => setEditing({ kind: "product", categoryId: c.id, product: p })}>
                    Editar
                  </Button>
                  <Button variant="quiet" aria-label={`Apagar ${p.name}`} onClick={() => setEditing({ kind: "delete", what: p.name, path: `/merchant/products/${p.id}` })}>
                    Apagar
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
      {editing?.kind === "category" && <CategoryDialog category={editing.category} onClose={close} onDone={done} />}
      {editing?.kind === "product" && <ProductDialog menu={menu} mealGroups={mealGroups} categoryId={editing.categoryId} product={editing.product} reload={reload} onClose={close} onDone={done} />}
      {editing?.kind === "delete" && <DeleteDialog what={editing.what} path={editing.path} onClose={close} onDone={done} />}
    </div>
  );
}

export interface DialogProps {
  onClose: () => void;
  onDone: () => Promise<void>;
}

export function DeleteDialog({ what, path, onClose, onDone }: DialogProps & { what: string; path: string }) {
  const { busy, error, run } = useAction();
  return (
    <Dialog title={`Apagar ${what}?`} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted">Some do cardápio e não dá para desfazer. Os pedidos já feitos não mudam.</p>
        <ErrorNote error={error} />
        <Button
          variant="danger"
          busy={busy}
          onClick={() =>
            void run(async () => {
              await api(path, { method: "DELETE" });
              await onDone();
            })
          }
        >
          Apagar {what}
        </Button>
      </div>
    </Dialog>
  );
}

function CategoryDialog({ category, onClose, onDone }: DialogProps & { category?: MerchantCategory }) {
  const [name, setName] = useState(category?.name ?? "");
  const { busy, error, run } = useAction();
  return (
    <Dialog title={category ? "Renomear categoria" : "Criar categoria"} onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await api(category ? `/merchant/categories/${category.id}` : "/merchant/categories", { method: category ? "PUT" : "POST", body: { name } });
            await onDone();
          });
        }}
      >
        <Field label="Nome da categoria" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        <ErrorNote error={error} />
        <Button type="submit" busy={busy}>
          Salvar categoria
        </Button>
      </form>
    </Dialog>
  );
}

function ProductDialog({ menu, mealGroups, categoryId, product, reload, onClose, onDone }: DialogProps & { menu: MerchantCategory[]; mealGroups: MealGroup[]; categoryId: string; product?: MerchantProduct; reload: () => Promise<void> }) {
  const descriptionId = useId();
  const [name, setName] = useState(product?.name ?? "");
  const [description, setDescription] = useState(product?.description ?? "");
  const [price, setPrice] = useState(product ? toBRLInput(product.price) : "");
  const [category, setCategory] = useState(categoryId);
  const [groups, setGroups] = useState<GroupForm[]>(
    () =>
      product?.optionGroups.map((g) => ({
        key: g.id,
        id: g.id,
        name: g.name,
        min: String(g.min),
        max: String(g.max),
        options: g.options.map((o) => ({ key: o.id, id: o.id, name: o.name, price: toBRLInput(o.price) })),
      })) ?? [],
  );
  const [rules, setRules] = useState(() => toRulesForm(product?.mealRules ?? []));
  /** Foto escolhida agora; `null` = remover a atual, `undefined` = não mexer. */
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null | undefined>(undefined);
  useEffect(() => () => void (photo && URL.revokeObjectURL(photo.url)), [photo]);
  /** Item já salvo nesta janela: se só a foto falhar, tentar de novo não cria outro item. */
  const savedId = useRef(product?.id);
  const { busy, error, setError, run } = useAction();

  const patchGroup = (key: string, patch: Partial<GroupForm>) => setGroups((gs) => gs.map((g) => (g.key === key ? { ...g, ...patch } : g)));
  const patchOption = (g: GroupForm, key: string, patch: Partial<OptionForm>) =>
    patchGroup(g.key, { options: g.options.map((o) => (o.key === key ? { ...o, ...patch } : o)) });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const cents = parseBRL(price);
    if (cents === null) return setError("Digite o preço em reais, como 18,90.");
    const optionGroups: NonNullable<ProductInputForm["optionGroups"]> = [];
    for (const g of groups) {
      const min = Number(g.min);
      const max = Number(g.max);
      if (min > max) return setError(`Em “${g.name}”, o mínimo não pode passar do máximo.`);
      if (min > g.options.length) return setError(`Em “${g.name}”, o mínimo é maior que o número de opções.`);
      const options: { id?: string; name: string; price: number }[] = [];
      for (const o of g.options) {
        const p = parseBRL(o.price);
        if (p === null) return setError(`Confira o preço de “${o.name}”, como 2,50 ou 0.`);
        options.push({ id: o.id, name: o.name, price: p });
      }
      optionGroups.push({ id: g.id, name: g.name, min, max, options });
    }
    const mealRules = readRules(rules, mealGroups);
    if (typeof mealRules === "string") return setError(mealRules);
    void run(async () => {
      const id = savedId.current;
      const saved = await api<{ product: { id: string } }>(id ? `/merchant/products/${id}` : "/merchant/products", {
        method: id ? "PUT" : "POST",
        body: { categoryId: category, name, description, price: cents, optionGroups, mealRules },
      });
      savedId.current = saved.product.id;
      if (photo !== undefined)
        try {
          await sendPhoto(`/merchant/products/${saved.product.id}/photo`, photo && photo.blob);
        } catch (e) {
          await reload();
          throw e;
        }
      await onDone();
    });
  }

  return (
    <Dialog title={product ? `Editar ${product.name}` : "Adicionar item"} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Nome do item" required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        <div className="flex flex-col gap-1.5">
          <label htmlFor={descriptionId} className="text-sm font-semibold">
            Descrição (opcional)
          </label>
          <textarea
            id={descriptionId}
            rows={2}
            maxLength={400}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="rounded-xl border border-line px-4 py-3 text-base outline-none focus:border-teal"
          />
        </div>
        <PhotoPicker
          label="Foto do item"
          hint="Tire de perto, com luz do dia. Nas listas, ela aparece quadrada."
          src={photo ? photo.url : photo === undefined && product?.photoId ? photoUrl(product.photoId, "thumb") : null}
          busy={busy}
          onPick={(blob) => setPhoto({ blob, url: URL.createObjectURL(blob) })}
          onRemove={() => setPhoto(product?.photoId ? null : undefined)}
        />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Preço (R$)" inputMode="decimal" required value={price} onChange={(e) => setPrice(e.target.value)} />
          <SelectField label="Categoria" value={category} onChange={(e) => setCategory(e.target.value)}>
            {menu.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectField>
        </div>

        <MealRulesFields groups={mealGroups} value={rules} onChange={setRules} />

        {groups.map((g) => (
          <fieldset key={g.key} className="flex min-w-0 flex-col gap-3 rounded-2xl border border-line p-4">
            <legend className="px-1 text-sm font-semibold">Grupo de opções</legend>
            <Field label="Nome do grupo" required maxLength={60} hint="Por exemplo: Tamanho ou Adicionais." value={g.name} onChange={(e) => patchGroup(g.key, { name: e.target.value })} />
            <div className="grid grid-cols-2 gap-3">
              <Field label="Mínimo" type="number" min={0} max={20} required hint="0 = opcional" value={g.min} onChange={(e) => patchGroup(g.key, { min: e.target.value })} />
              <Field label="Máximo" type="number" min={1} max={20} required value={g.max} onChange={(e) => patchGroup(g.key, { max: e.target.value })} />
            </div>
            {g.options.map((o) => (
              <div key={o.key} className="flex flex-wrap items-end gap-2 border-t border-line pt-3">
                <Field className="min-w-32 flex-[2]" label="Opção" required maxLength={60} value={o.name} onChange={(e) => patchOption(g, o.key, { name: e.target.value })} />
                <Field className="min-w-24 flex-1" label="A mais (R$)" inputMode="decimal" required value={o.price} onChange={(e) => patchOption(g, o.key, { price: e.target.value })} />
                {g.options.length > 1 && (
                  <Button variant="quiet" aria-label={`Remover opção ${o.name}`} onClick={() => patchGroup(g.key, { options: g.options.filter((x) => x.key !== o.key) })}>
                    Remover
                  </Button>
                )}
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <Button variant="quiet" onClick={() => patchGroup(g.key, { options: [...g.options, newOption()] })}>
                Adicionar opção
              </Button>
              <Button variant="quiet" onClick={() => setGroups((gs) => gs.filter((x) => x.key !== g.key))}>
                Remover grupo
              </Button>
            </div>
          </fieldset>
        ))}
        <Button variant="secondary" onClick={() => setGroups((gs) => [...gs, newGroup()])}>
          Adicionar grupo de opções
        </Button>
        <ErrorNote error={error} />
        <Button type="submit" busy={busy}>
          {busy ? "Salvando…" : "Salvar item"}
        </Button>
      </form>
    </Dialog>
  );
}
