// Uso: node dist/cli/grant-role.js <email> <customer|merchant|courier|admin>
// Necessário para criar o primeiro admin (não existe rota pública para isso).
import { sql } from "drizzle-orm";
import { createDb, userRoles, users } from "@citfood/db";
import { roleSchema } from "@citfood/shared";

const [email, roleArg] = process.argv.slice(2);
const role = roleSchema.safeParse(roleArg);
if (!email || !role.success || !process.env.DATABASE_URL) {
  console.error("Uso: DATABASE_URL=... node dist/cli/grant-role.js <email> <papel>");
  process.exit(1);
}
const { db, close } = createDb(process.env.DATABASE_URL, { max: 1 });
const [u] = await db.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = ${email.toLowerCase()}`);
if (!u) {
  console.error("Usuário não encontrado");
  await close();
  process.exit(1);
}
await db.insert(userRoles).values({ userId: u.id, role: role.data }).onConflictDoNothing();
console.log(`Papel ${role.data} concedido.`);
await close();
