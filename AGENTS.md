# AGENTS.md — regras compartilhadas (Claude e Codex)

CITfood: plataforma de delivery multi-restaurante do grupo CITmax. PWA para cliente, parceiro, entregador e admin.

## Contexto (ler sob demanda, não tudo)
- Estado e próximo passo: `docs/PROJECT_STATE.md`
- Arquitetura e modelo de dados: `docs/ARCHITECTURE.md`
- Decisões: `docs/DECISIONS.md` (registre novas decisões lá)
- Pesquisa de referência: `docs/RESEARCH.md`

## Stack
pnpm + Turborepo · TypeScript estrito · Next.js (apps/web) · Fastify (apps/api) · BullMQ (apps/worker) · Drizzle + PostgreSQL/PostGIS (packages/db) · Zod e regras de domínio puras (packages/shared) · tokens da marca (packages/ui).

## Comandos
```
pnpm install
pnpm build | pnpm lint | pnpm typecheck
pnpm test            # precisa de DATABASE_URL e REDIS_URL (Postgres com PostGIS)
pnpm --filter @citfood/db generate   # nova migração a partir do schema
```

## Regras
- **Dinheiro sempre em centavos inteiros.** Preço, taxa, desconto e total são calculados no servidor.
- **Transições de pedido só via `assertTransition`** (`packages/shared/src/order-state.ts`), com teste.
- Regras de negócio puras ficam em `packages/shared`, com teste unitário.
- Toda rota nova: validação Zod, autorização por papel **e** por posse do recurso, teste de integração.
- Migrações compatíveis com a versão anterior (expand/contract). Nunca edite migração já publicada.
- **Segredos nunca no código nem nos docs.** Só variáveis de ambiente; documente o nome em `.env.example`.
- Marca: #008B87, #036271, #00C896, branco; laranja só em promoções, cupons e selos; Righteous só no nome CITfood.
- Textos e mensagens de commit em português claro; nomes no código em inglês.
- Alterações pequenas, com testes. Não reescreva trabalho do outro agente sem motivo registrado.
- Não copie código dos projetos de `docs/RESEARCH.md`; só ideias.

## Revisão (Codex)
Saída compacta, um achado por linha: `[crítico|alto|médio|baixo] arquivo:linha — problema — sugestão`. Baseie-se no diff e em evidências; no máximo 3 rodadas.
