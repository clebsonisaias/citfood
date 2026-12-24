import { z } from "zod";
import type { MealGroup } from "./meal.js";
import { phoneVariants } from "./schemas.js";

/** Horário do aviso do cardápio, em minutos desde a meia-noite: só de manhã e no começo da tarde (D-053). */
export const MENU_ALERT_FROM = 6 * 60;
export const MENU_ALERT_TO = 14 * 60;
/** Se a loja publica o cardápio depois do horário, o aviso ainda sai dentro desta janela. */
export const MENU_ALERT_WINDOW = 3 * 60;

export const menuAlertInputSchema = z.object({
  at: z
    .number()
    .int()
    .min(MENU_ALERT_FROM, { error: "Escolha um horário a partir das 6h" })
    .max(MENU_ALERT_TO, { error: "Escolha um horário até as 14h" })
    .nullable(),
});
export const menuOptInSchema = z.object({ on: z.boolean() });

/** Número no formato do WhatsApp (55 + DDD + número); `null` se não for um celular ou fixo brasileiro. */
export function whatsappNumber(phone: string): string | null {
  const local = phoneVariants(phone)[0]!;
  return /^[1-9]\d{9,10}$/.test(local) ? `55${local}` : null;
}

/** O WhatsApp pode informar celulares brasileiros sem o nono dígito. Devolve as duas formas do número. */
export function whatsappForms(number: string): string[] {
  const m = /^55(\d{2})(9?)(\d{8})$/.exec(number);
  return m ? [`55${m[1]}9${m[3]}`, `55${m[1]}${m[3]}`] : [number];
}

/** Cardápio do dia numa linha só: a API do WhatsApp não aceita quebra de linha dentro do modelo. */
export function menuLine(groups: Pick<MealGroup, "name" | "options">[], itemIds: ReadonlySet<string>, max = 600): string {
  const text = groups
    .flatMap((g) => {
      const names = g.options.filter((o) => itemIds.has(o.id)).map((o) => o.name);
      return names.length ? [`${g.name}: ${names.join(", ")}`] : [];
    })
    .join(" · ")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

const STOP_WORDS = new Set(["sair", "parar", "pare", "cancelar", "stop", "descadastrar", "parar de receber"]);
/** A pessoa respondeu pedindo para não receber mais? */
export const isStopRequest = (text: string) =>
  STOP_WORDS.has(
    text
      .normalize("NFD")
      .replace(/[^a-zA-Z ]/g, "")
      .trim()
      .toLowerCase(),
  );
