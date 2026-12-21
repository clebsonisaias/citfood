# CITfood — Decisões técnicas

Formato: ID · data · decisão · motivo · status.

- **D-001 · 21/12/2026 · PWA único (Next.js) para cliente, parceiro, entregador e admin.** Pedido do Clebson; um código, instalável, sem lojas de app no início. Limitação: GPS em segundo plano no iOS. · *Proposta*
- **D-002 · 21/12/2026 · Monólito modular (Fastify) em vez de microsserviços.** Menos custo e operação no Coolify; módulos com fronteiras claras permitem separar depois. Projetos como Delivery Plus mostram a divisão, mas com Kafka é caro demais para o MVP. · *Proposta*
- **D-003 · 21/12/2026 · PostgreSQL + PostGIS; Redis só para cache, filas e tempo real.** Transações para dinheiro; distância e área nativas. · *Proposta*
- **D-004 · 21/12/2026 · Dinheiro em centavos inteiros e ledger de lançamentos.** Evita erro de arredondamento; repasse auditável. Comissão copiada para o pedido. · *Proposta*
- **D-005 · 21/12/2026 · Eventos via outbox transacional + Socket.IO.** Nenhum evento perdido se o processo cair. · *Proposta*
- **D-006 · 21/12/2026 · Gateway: Mercado Pago (Pix + cartão, split de marketplace) atrás de `PaymentProvider`.** Escolha do Clebson. Cada restaurante vincula a conta MP via OAuth; comissão da CITmax via `marketplace_fee`. Asaas e Pagar.me ficam como alternativas. · *Aceita*
- **D-007 · 21/12/2026 · Mapas com MapLibre + OpenStreetMap; taxa por distância em linha reta × fator no MVP, OSRM depois.** Sem custo por requisição. · *Proposta*
- **D-008 · 21/12/2026 · Identidade visual: tokens da marca prevalecem sobre o design.** O design usa #0E5E63 e Bricolage Grotesque; a implementação usa #008B87, #036271, #00C896, branco, laranja só em promoções/cupons/selos, e Righteous no nome. Layouts seguem o design. · *Proposta*
- **D-009 · 21/12/2026 · Só ideias dos projetos pesquisados; nada de código copiado.** Enatega tem backend proprietário; order-ms não tem licença; NearbyShops é GPL. · *Aceita*
- **D-010 · 21/12/2026 · Versões da entrega 1:** Next.js 16, React 19, Fastify 5, Drizzle 0.45 com postgres.js 3, Zod 4, Tailwind 4, Vitest 4, TypeScript 5.9 (o 7.x ainda não é suportado por todo o ecossistema de lint), ESLint 9. · *Aceita*
- **D-011 · 21/12/2026 · Sessão por cookie httpOnly com token aleatório; o banco guarda só o SHA-256 do token.** Senhas com Argon2id (parâmetros OWASP). CSRF: SameSite=Lax + checagem de `Origin` em requisições que alteram estado. · *Aceita*
- **D-012 · 21/12/2026 · Código escrito na nuvem e revisado pelo Codex no Mac do Clebson.** O Claude Code não iniciou na pasta ~/Documents/github (iCloud). A revisão do Codex fica pendente até rodar numa pasta local do Mac. · *Aceita (escolha do Clebson)*
