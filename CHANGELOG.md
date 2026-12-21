# Changelog

## [Não publicado]
### Publicado
- 21/12/2026: entrega 1 no Coolify (web, api, worker, Postgres/PostGIS e Redis).

### Alterado
- 21/12/2026: revisão de UI (skills de UX): ícones nas categorias e na barra inferior (texto saiu de 11px para 12px, aba ativa marcada), endereço com ícone e seta, busca com rótulo e fonte de 16px (sem zoom no iPhone), estado vazio com ação “Cadastrar meu restaurante”, formulário de entrar com validação ao sair do campo e foco no primeiro erro, tela de sucesso com próximo passo, botão “Voltar”, “Tentar de novo” na página offline e “Em breve” no lugar de “Próxima entrega” nos painéis.

### Adicionado
- Entrega 1 (base): monorepo pnpm/Turborepo; PWA Next.js com manifest, service worker e página offline; home do cliente seguindo o design; telas provisórias de parceiro, entregador e admin.
- API Fastify com `/health` (Postgres + Redis), cadastro, login e logout com sessão em cookie httpOnly, papéis (cliente, parceiro, entregador, admin), proteção por origem (CSRF) e limite de tentativas.
- Banco PostgreSQL + PostGIS com migração inicial (users, user_roles, sessions, outbox), aplicada na subida da API.
- Regras de domínio testadas: máquina de estados do pedido, taxa de entrega por distância, dinheiro em centavos.
- Worker BullMQ (esqueleto), Dockerfiles, docker-compose e CI no GitHub Actions.
- Documentação: pesquisa, arquitetura, decisões e estado do projeto.
