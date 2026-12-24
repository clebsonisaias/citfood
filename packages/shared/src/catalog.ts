import { z } from "zod";
import { isValidDocument, normalizeDocument } from "./document.js";
import { phoneSchema } from "./schemas.js";

export const STORE_CATEGORIES = ["Lanches", "Pizza", "Açaí", "Japonesa", "Marmita", "Doces", "Bebidas", "Outros"] as const;
export type StoreCategory = (typeof STORE_CATEGORIES)[number];

export const STORE_STATUSES = ["pending", "active", "blocked"] as const;
export type StoreStatus = (typeof STORE_STATUSES)[number];

const MAX_PRICE = 1_000_000; // R$ 10.000,00
export const centsSchema = z.number().int().min(0).max(MAX_PRICE);

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((s) => s || null);

export const coordsSchema = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });

export const addressInputSchema = z.object({
  street: z.string().trim().min(2, { error: "Informe a rua" }).max(160),
  number: z.string().trim().min(1, { error: "Informe o número" }).max(20),
  complement: optionalText(120),
  neighborhood: z.string().trim().min(2, { error: "Informe o bairro" }).max(120),
  city: z.string().trim().min(2, { error: "Informe a cidade" }).max(120),
  state: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, { error: "Informe a UF" }),
  zip: z
    .string()
    .transform((s) => s.replace(/\D/g, ""))
    .pipe(z.string().regex(/^\d{8}$/, { error: "CEP inválido" })),
  /** Posição do GPS do aparelho; sem ela, o servidor localiza pelo endereço. */
  coords: coordsSchema.nullish(),
});
export type AddressInput = z.infer<typeof addressInputSchema>;

export interface AddressSnapshot {
  street: string;
  number: string;
  complement: string | null;
  neighborhood: string;
  city: string;
  state: string;
  zip: string;
}

export const formatAddress = (a: AddressSnapshot) =>
  `${a.street}, ${a.number}${a.complement ? ` (${a.complement})` : ""} - ${a.neighborhood}, ${a.city}/${a.state}`;

export const storeInputSchema = z.object({
  name: z.string().trim().min(2, { error: "Informe o nome do restaurante" }).max(80),
  description: optionalText(300),
  category: z.enum(STORE_CATEGORIES),
  phone: phoneSchema,
  document: z.string().max(30).refine(isValidDocument, { error: "CNPJ ou CPF inválido" }).transform(normalizeDocument),
  address: addressInputSchema,
  minOrder: centsSchema,
  etaMinutes: z.number().int().min(5).max(180),
  feeBaseKm: z.number().min(0).max(50),
  feeBase: centsSchema,
  feePerKm: centsSchema,
  maxKm: z.number().min(0.5).max(50),
});
export type StoreInput = z.infer<typeof storeInputSchema>;

export const adminStoreSchema = z.object({
  status: z.enum(["active", "blocked"]).optional(),
  commissionBps: z.number().int().min(0).max(5000).optional(),
  /** Versão do cadastro que o admin viu: se a loja mudou depois, a aprovação é recusada. */
  seenAt: z.iso.datetime().optional(),
});

export const categoryInputSchema = z.object({ name: z.string().trim().min(1, { error: "Informe o nome" }).max(60) });

export interface MenuOption {
  id: string;
  name: string;
  price: number;
}
export interface OptionGroup {
  id: string;
  name: string;
  min: number;
  max: number;
  options: MenuOption[];
}

/** Opções com preço a mais, iguais em grupos de um item e em grupos da marmita. */
export const optionListSchema = z
  .array(
    z.object({
      id: z.uuid().optional(),
      name: z.string().trim().min(1, { error: "Informe o nome da opção" }).max(60),
      price: centsSchema,
    }),
  )
  .min(1, { error: "Inclua ao menos uma opção" })
  .max(40);

export const optionGroupInputSchema = z
  .object({
    id: z.uuid().optional(),
    name: z.string().trim().min(1, { error: "Informe o nome do grupo" }).max(60),
    min: z.number().int().min(0).max(20),
    max: z.number().int().min(1).max(20),
    options: optionListSchema,
  })
  .refine((g) => g.min <= g.max, { error: "O mínimo não pode passar do máximo" })
  .refine((g) => g.min <= g.options.length, { error: "O mínimo é maior que o número de opções" });

/** Quantos itens de um grupo do cardápio do dia a marmita leva (ver meal.ts). */
export const mealRuleSchema = z
  .object({
    groupId: z.uuid(),
    min: z.number().int().min(0).max(10),
    max: z.number().int().min(1).max(10),
    /** Itens do grupo que esta marmita nunca leva. */
    excluded: z.array(z.uuid()).max(40).default([]),
  })
  .refine((r) => r.min <= r.max, { error: "O mínimo não pode passar do máximo" });
export type MealRule = z.infer<typeof mealRuleSchema>;

export const mealRulesSchema = z
  .array(mealRuleSchema)
  .max(10)
  .refine((rules) => new Set(rules.map((r) => r.groupId)).size === rules.length, { error: "Grupo repetido na marmita" });

export const productInputSchema = z.object({
  categoryId: z.uuid(),
  name: z.string().trim().min(2, { error: "Informe o nome do item" }).max(80),
  description: optionalText(400),
  price: centsSchema,
  optionGroups: z.array(optionGroupInputSchema).max(10).default([]),
  /** Com regras, o item é uma marmita montada com o cardápio do dia. */
  mealRules: mealRulesSchema.default([]),
});
export type ProductInput = z.infer<typeof productInputSchema>;
/** Formato enviado pela tela, antes da validação. */
export type ProductInputForm = z.input<typeof productInputSchema>;

/** Endereço amigável da loja: "Açaí do Zé" → "acai-do-ze". */
export const slugify = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "loja";
