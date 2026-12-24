import { createHash } from "node:crypto";
import type { Redis } from "ioredis";
import { HttpError } from "../services/http.js";

const MAX_ATTEMPTS = 20;
const WINDOW_S = 15 * 60;

/**
 * Limite de senhas erradas por conta, somando todos os IPs. Conta antes de conferir a senha, para que tentativas
 * simultâneas não passem, e vale também para e-mail sem conta, para não revelar quem está cadastrado.
 * Devolve a função que zera a contagem depois do acerto.
 */
export async function countAttempt(redis: Redis, email: string): Promise<() => Promise<unknown>> {
  const key = `cf-rl:senha:${createHash("sha256").update(email.toLowerCase()).digest("hex")}`;
  const replies = await redis.multi().incr(key).expire(key, WINDOW_S, "NX").exec();
  const [err, count] = replies?.[0] ?? [new Error("Redis sem resposta"), 0];
  if (err) throw err;
  if (Number(count) > MAX_ATTEMPTS) throw new HttpError(429, "TOO_MANY_ATTEMPTS");
  return () => redis.del(key);
}
