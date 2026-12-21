# CITfood

Delivery dos restaurantes da sua cidade, do grupo CITmax. Um PWA para clientes, parceiros (restaurantes), entregadores e administração.

## Rodando localmente
Requisitos: Node 22+, pnpm 10, Docker.

1. Copie `.env.example` para um arquivo `.env` e preencha as senhas.
2. Suba a infraestrutura: `docker compose up -d` (Postgres + PostGIS e Redis).
3. `pnpm install && pnpm build && pnpm db:migrate`
4. `pnpm dev` (web em :3000, api em :4000)

Verificação: `GET http://localhost:4000/health` e `GET http://localhost:3000/api/health`.

Primeiro admin: crie uma conta pelo app e rode
`node apps/api/dist/cli/grant-role.js seu@email admin` (com `DATABASE_URL` definida).

## Estrutura
- `apps/web` — PWA (Next.js)
- `apps/api` — API (Fastify)
- `apps/worker` — tarefas em segundo plano (BullMQ)
- `packages/db` — schema e migrações (Drizzle)
- `packages/shared` — regras de domínio e validação
- `packages/ui` — tokens da marca
- `docs/` — arquitetura, decisões, estado e pesquisa

## Publicação
Coolify com as imagens de `docker/`. Veja `docs/ARCHITECTURE.md` (seção Publicação).
