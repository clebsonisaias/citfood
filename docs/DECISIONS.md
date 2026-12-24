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
- **D-013 · 24/12/2026 · Grupos de adicionais em `jsonb` dentro do item do cardápio.** Substitui as tabelas `option_groups`/`options` da proposta: são sempre lidos e salvos junto com o item, e o pedido guarda uma cópia. O formato é validado por Zod e os ids são gerados no servidor. · *Aceita*
- **D-014 · 24/12/2026 · Sem app do entregador, a loja marca “saiu para entrega” e “entregue”.** Escopo do primeiro pedido em dinheiro. Quando houver entregador vinculado, a confirmação passa a ser dele. · *Aceita*
- **D-015 · 24/12/2026 · Pedido sem resposta em 8 minutos é recusado e a loja é fechada.** Evita que outros clientes peçam a quem não está atendendo. A loja abre e fecha por um botão; horários automáticos ficam para depois. · *Aceita*
- **D-016 · 24/12/2026 · CEP pelo ViaCEP e coordenadas pelo Nominatim público, sempre pela API.** Seguimos a política (https://operations.osmfoundation.org/policies/nominatim/): 1 consulta por segundo no total, cache de 30 dias, User-Agent do app, sem autocompletar e com crédito ao OpenStreetMap. Só vão rua, número, cidade e UF, nunca nome, telefone ou complemento. O serviço serve para volume moderado; com crescimento, trocar `NOMINATIM_URL` por servidor próprio. O GPS do aparelho é a alternativa quando a rua não está no mapa. · *Aceita*
- **D-017 · 24/12/2026 · Qualquer conta cadastra um restaurante, mas só o admin libera.** A aprovação dá o papel de parceiro; antes dela, o dono prepara cadastro e cardápio. Um restaurante por conta no MVP. · *Aceita*
