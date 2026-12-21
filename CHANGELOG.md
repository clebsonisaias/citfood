# Changelog

## [Não publicado]
### Publicado
- 21/12/2026: entrega 1 no Coolify (web, api, worker, Postgres/PostGIS e Redis).

### Adicionado
- Entrega 1 (base): monorepo pnpm/Turborepo; PWA Next.js com manifest, service worker e página offline; home do cliente seguindo o design; telas provisórias de parceiro, entregador e admin.
- API Fastify com `/health` (Postgres + Redis), cadastro, login e logout com sessão em cookie httpOnly, papéis (cliente, parceiro, entregador, admin), proteção por origem (CSRF) e limite de tentativas.
- Banco PostgreSQL + PostGIS com migração inicial (users, user_roles, sessions, outbox), aplicada na subida da API.
- Regras de domínio testadas: máquina de estados do pedido, taxa de entrega por distância, dinheiro em centavos.
- Worker BullMQ (esqueleto), Dockerfiles, docker-compose e CI no GitHub Actions.
- Documentação: pesquisa, arquitetura, decisões e estado do projeto.
