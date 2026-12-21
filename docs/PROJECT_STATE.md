# CITfood — Estado do projeto

**Estado atual:** Entrega 1 (base) implementada e testada localmente; aguardando repositório no GitHub e revisão do Codex.
**Última alteração (21/12/2026):** monorepo, PWA, API com auth e /health, banco com PostGIS, worker, Docker e CI.
**Decisões relevantes:** D-006 Mercado Pago; D-011 sessão/CSRF; D-012 Codex no Mac. Ver `docs/DECISIONS.md`.
**Testes realizados (21/12/2026):** 24 testes passando (15 domínio, 1 migração/PostGIS, 8 API com Postgres e Redis reais); lint e typecheck sem erros; build de todos os apps; `/health` da API e da web respondendo ok; teste no navegador (iPhone 13) do cadastro pela tela Entrar com cookie httpOnly; `pnpm audit --prod` sem vulnerabilidades. Imagens Docker **não** testadas (sem Docker no ambiente).

## Pendências
- Receber os SVGs do logo.
- Criar o repositório `clebsonisaias/citfood` e dar acesso ao app do Claude.
- Revisão do Codex da entrega 1 (no Mac, fora do iCloud).
- Testar as imagens Docker (CI ou Coolify staging).
- Domínio para o Coolify.

## Plano de entregas (Etapa 3)
1. ✅ **Base:** monorepo, CI, Docker, Postgres/PostGIS/Redis, auth e papéis, tokens da marca, health checks.
2. **Catálogo:** cadastro de restaurante (admin aprova), cardápio com adicionais, horários, área e taxa.
3. **Cliente:** home, busca, loja, sacola, endereço, cálculo de taxa, cupom.
4. **Pedido + quadro da loja:** máquina de estados, outbox, Socket.IO, alerta sonoro, acompanhar pedido.
5. **Pagamentos:** dinheiro (troco), Pix e cartão via gateway com split, webhooks, reembolso.
6. **Entregador:** cadastro/aprovação, online, oferta de corrida, fluxo de entrega, rastreio no mapa.
7. **Financeiro e admin:** comissão por loja, ledger, repasses, relatórios, cupons.
8. **Publicação:** staging no Coolify, E2E Playwright, revisão Codex, produção (com autorização).

Cada entrega: testes + revisão do Codex + atualização deste arquivo.

**Próximo passo:** revisão do Codex da entrega 1 → entrega 2 (catálogo: restaurantes, cardápio, horários, área e taxa).
