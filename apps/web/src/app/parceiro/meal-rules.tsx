"use client";
import type { MealGroup, MealRule } from "@citfood/shared";
import { Field } from "@/components/ui";

export interface RuleForm {
  min: string;
  max: string;
  excluded: string[];
}
/** Regras por id do grupo; grupo ausente = a marmita não leva. */
export type RulesForm = Record<string, RuleForm>;

export const toRulesForm = (rules: MealRule[]): RulesForm =>
  Object.fromEntries(rules.map((r) => [r.groupId, { min: String(r.min), max: String(r.max), excluded: r.excluded }]));

/** Devolve as regras na ordem dos grupos, ou a mensagem do que falta corrigir. */
export function readRules(form: RulesForm, groups: MealGroup[]): MealRule[] | string {
  const rules: MealRule[] = [];
  for (const g of groups) {
    const f = form[g.id];
    if (!f) continue;
    const min = Number(f.min);
    const max = Number(f.max);
    if (min > max) return `Em “${g.name}”, o mínimo não pode passar do máximo.`;
    if (g.options.length - f.excluded.length < Math.max(1, min)) return `Em “${g.name}”, sobraram poucas comidas para o mínimo.`;
    rules.push({ groupId: g.id, min, max, excluded: f.excluded });
  }
  return rules;
}

export function MealRulesFields({ groups, value, onChange }: { groups: MealGroup[]; value: RulesForm; onChange: (v: RulesForm) => void }) {
  if (groups.length === 0) return null;
  const patch = (id: string, p: Partial<RuleForm>) => onChange({ ...value, [id]: { ...value[id]!, ...p } });
  const toggle = (id: string) => {
    const { [id]: current, ...rest } = value;
    onChange(current ? rest : { ...value, [id]: { min: "1", max: "1", excluded: [] } });
  };
  return (
    <fieldset className="flex min-w-0 flex-col gap-3 rounded-2xl border border-line p-4">
      <legend className="px-1 text-sm font-semibold">Montagem da marmita</legend>
      <p className="text-sm text-muted">Se este item é uma marmita, marque o que ela leva. O cliente escolhe entre as comidas do dia.</p>
      {groups.map((g) => {
        const rule = value[g.id];
        return (
          <div key={g.id} className="flex flex-col gap-3 border-t border-line pt-2">
            <label className="flex min-h-11 items-center gap-3 font-medium">
              <input type="checkbox" checked={!!rule} onChange={() => toggle(g.id)} className="h-5 w-5 accent-teal" />
              Leva {g.name}
            </label>
            {rule && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Mínimo" type="number" min={0} max={10} required hint="0 = opcional" value={rule.min} onChange={(e) => patch(g.id, { min: e.target.value })} />
                  <Field label="Máximo" type="number" min={1} max={10} required value={rule.max} onChange={(e) => patch(g.id, { max: e.target.value })} />
                </div>
                <details open={rule.excluded.length > 0 || undefined}>
                  <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-teal-deep">
                    Comidas que podem ir ({g.options.length - rule.excluded.length} de {g.options.length})
                  </summary>
                  {g.options.map((o) => (
                    <label key={o.id} className="flex min-h-11 items-center gap-3 px-2">
                      <input
                        type="checkbox"
                        checked={!rule.excluded.includes(o.id)}
                        onChange={() =>
                          patch(g.id, {
                            excluded: rule.excluded.includes(o.id) ? rule.excluded.filter((x) => x !== o.id) : [...rule.excluded, o.id],
                          })
                        }
                        className="h-5 w-5 accent-teal"
                      />
                      {o.name}
                    </label>
                  ))}
                </details>
              </>
            )}
          </div>
        );
      })}
    </fieldset>
  );
}
