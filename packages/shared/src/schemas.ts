import { z } from "zod";

export const ROLES = ["customer", "merchant", "courier", "admin"] as const;
export const roleSchema = z.enum(ROLES);
export type Role = z.infer<typeof roleSchema>;

export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email({ error: "E-mail inválido" }));

export const passwordSchema = z
  .string()
  .min(10, { error: "A senha precisa ter pelo menos 10 caracteres" })
  .max(200);

/** Telefone com DDD; aceita máscara e guarda só dígitos (e o + inicial). */
export const phoneSchema = z
  .string()
  .trim()
  .max(30)
  .transform((s) => s.replace(/[\s().-]/g, ""))
  .pipe(z.string().regex(/^\+?\d{10,14}$/, { error: "Telefone inválido" }));

/** Formas de gravar o mesmo telefone brasileiro (com ou sem +55), para contar pedidos por número. */
export function phoneVariants(phone: string): string[] {
  const local = phone.replace(/^(\+?55(?=\d{10,11}$)|\+)/, "");
  return [local, `+${local}`, `55${local}`, `+55${local}`];
}

export const registerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: emailSchema,
  password: passwordSchema,
  phone: phoneSchema.optional(),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({ email: emailSchema, password: z.string().min(1).max(200) });
export type LoginInput = z.infer<typeof loginSchema>;

export const changePasswordSchema = z.object({ current: z.string().min(1).max(200), next: passwordSchema });

export const USER_STATUSES = ["active", "blocked"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];
export const userStatusSchema = z.object({ status: z.enum(USER_STATUSES) });

export const publicUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  phone: z.string().nullish(),
  roles: z.array(roleSchema),
});
export type PublicUser = z.infer<typeof publicUserSchema>;
