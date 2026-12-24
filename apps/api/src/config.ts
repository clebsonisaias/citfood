import { z } from "zod";

/** Variável vazia no painel conta como não preenchida. */
const optional = z
  .string()
  .optional()
  .transform((s) => s?.trim() || undefined);

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  WEB_ORIGIN: z
    .string()
    .min(1)
    .transform((s) => s.split(",").map((o) => o.trim()).filter(Boolean)),
  /** Proxies na frente da API. O IP do cliente é lido só do que eles acrescentam; o resto pode ser forjado. */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(1),
  COOKIE_DOMAIN: z.string().optional(),
  /** Trocáveis sem mexer no código (exigência do Nominatim público). */
  NOMINATIM_URL: z.url().default("https://nominatim.openstreetmap.org"),
  VIACEP_URL: z.url().default("https://viacep.com.br"),
  /** Aviso da Meta (respostas "SAIR"). Sem os dois, o cardápio no WhatsApp não é oferecido. */
  WHATSAPP_APP_SECRET: optional,
  WHATSAPP_VERIFY_TOKEN: optional,
  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(30),
});

export type Config = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Configuração inválida ou ausente: ${fields}`);
  }
  return parsed.data;
}
