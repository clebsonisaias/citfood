import type { DiningMethod, DiningRole, RoundStatus, SpotKind } from "@citfood/shared";
import type { MenuCategory, MenuProduct } from "./api";
import { persistent } from "./storage";

export const METHOD_LABEL: Record<DiningMethod, string> = { cash: "Dinheiro", pix: "Pix", card: "Cartão" };
export const DINING_ROLE_LABEL: Record<DiningRole, string> = { waiter: "Garçom", cashier: "Caixa", owner: "Dono" };
export const ROUND_LABEL: Record<RoundStatus, string> = { sent: "Na cozinha", ready: "Pronto para servir", served: "Servido" };

/** "Mesa 4", "Comanda 27" ou só o nome, quando não é número ("Varanda"). */
export const spotLabel = (s: { kind: SpotKind; name: string }) =>
  /^\d+$/.test(s.name) ? `${s.kind === "table" ? "Mesa" : "Comanda"} ${s.name}` : s.name;

/** "agora", "3 min" ou "1 h 20 min". */
export function elapsed(since: string, now: Date) {
  const min = Math.max(0, Math.floor((now.getTime() - Date.parse(since)) / 60_000));
  if (min < 1) return "agora";
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

export interface DraftLine {
  key: string;
  productId: string;
  name: string;
  optionIds: string[];
  quantity: number;
  notes: string;
}
export interface Draft {
  lines: DraftLine[];
  /** Repetir o envio do mesmo rascunho não lança duas vezes. */
  sendKey: string;
}
/** Itens escolhidos e ainda não enviados, por comanda: sobrevivem a uma ligação ou à tela bloqueada. */
export const drafts = persistent<Record<string, Draft>>("cf-drafts", {});

export function setDraft(tabId: string, lines: DraftLine[]) {
  const all = { ...drafts.get() };
  if (lines.length) all[tabId] = { lines, sendKey: crypto.randomUUID() };
  else delete all[tabId];
  drafts.set(all);
}

const sameLine = (a: Omit<DraftLine, "key">, b: DraftLine) =>
  a.productId === b.productId && a.notes === b.notes && a.optionIds.length === b.optionIds.length && a.optionIds.every((id) => b.optionIds.includes(id));

export function addToDraft(tabId: string, item: Omit<DraftLine, "key">) {
  const lines = drafts.get()[tabId]?.lines ?? [];
  const same = lines.find((l) => sameLine(item, l));
  setDraft(
    tabId,
    same
      ? lines.map((l) => (l === same ? { ...l, quantity: Math.min(50, l.quantity + item.quantity) } : l))
      : [...lines, { ...item, key: crypto.randomUUID() }],
  );
}

/** Preço de cada linha pelo cardápio de agora; `null` se o item ou a opção saiu dele. */
export function priceDraft(lines: DraftLine[], menu: MenuCategory[]) {
  const products = new Map<string, MenuProduct>(menu.flatMap((c) => c.products).map((p) => [p.id, p]));
  return lines.map((line) => {
    const p = products.get(line.productId);
    const options = p?.optionGroups.flatMap((g) => g.options) ?? [];
    const chosen = line.optionIds.map((id) => options.find((o) => o.id === id));
    if (!p?.available || chosen.some((o) => !o)) return { line, optionNames: [], total: null };
    return {
      line,
      optionNames: chosen.map((o) => o!.name),
      total: (p.price + chosen.reduce((n, o) => n + o!.price, 0)) * line.quantity,
    };
  });
}
