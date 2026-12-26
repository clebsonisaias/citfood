# CITfood — Arquitetura

Status: **proposta, aguardando aprovação** (21/12/2026). Versões exatas das bibliotecas serão fixadas no início da implementação, conferindo a documentação oficial.

## Visão geral
Um **monólito modular** em TypeScript, num monorepo, publicado no Coolify em contêineres Docker. Um único PWA atende os quatro perfis por rotas e papéis.

```
                ┌──────────────────────── Coolify (VPS) ─────────────────────────┐
 Celular/PC ──► │  web (Next.js PWA)  ──HTTP──►  api (Fastify + Socket.IO)        │
  (PWA)  ◄─WS── │                                  │        │        │            │
                │                                  ▼        ▼        ▼            │
                │                          PostgreSQL+PostGIS  Redis   MinIO (S3)  │
                │                                  ▲                               │
                │                         worker (BullMQ: outbox, push, repasses)  │
                └──────────────────────────────────┬──────────────────────────────┘
                                                   ▼
                              Gateway de pagamento (Pix/cartão + split) · Web Push
```

## Stack
| Camada | Escolha | Motivo |
|---|---|---|
| Linguagem | TypeScript em tudo | Um time, tipos compartilhados |
| Monorepo | pnpm workspaces + Turborepo | Builds incrementais |
| Front | Next.js (App Router) + Tailwind CSS, PWA (manifest + service worker) | SSR para a vitrine, PWA instalável para os 4 perfis |
| API | Fastify + Socket.IO | Leve, rápido, WebSocket nativo; processo de longa duração (ideal no Coolify) |
| Validação | Zod (schemas compartilhados front/back) | Uma fonte de verdade |
| Banco | PostgreSQL 17 + PostGIS | Distância/área, transações para dinheiro |
| ORM | Drizzle ORM + migrações SQL versionadas | SQL explícito, suporte a PostGIS |
| Cache/filas | Redis + BullMQ | Socket.IO adapter, posição do entregador, jobs |
| Arquivos | MinIO (S3) no Coolify | Fotos de cardápio e logos |
| Auth | Sessão com cookie httpOnly + código por e-mail/SMS; senhas com argon2 | Sem token no localStorage |
| Mapas | MapLibre GL + OpenStreetMap; geocodificação Nominatim (self-host depois) | Sem custo por uso |
| Pagamentos | Interface `PaymentProvider`; 1º adaptador: Mercado Pago (D-006) | Trocar gateway sem mexer no domínio |
| Notificações | Web Push (VAPID) | Grátis, funciona no PWA |
| Testes | Vitest (unidade/integração com Postgres em contêiner) + Playwright (E2E) | |
| Qualidade | ESLint, Prettier, `tsc --noEmit`, `pnpm audit`, GitHub Actions | |

## Estrutura do repositório
```
apps/
  web/        Next.js PWA: (cliente) /, /loja/[slug], /sacola, /pedido/[id]
              /parceiro/*  /entregador/*  /admin/*
  api/        Fastify: módulos auth, catalog, store, order, payment, delivery,
              courier, ledger, coupon, notification, admin
  worker/     BullMQ: outbox → socket/push, expiração de pedidos, conciliação
packages/
  db/         schema Drizzle, migrações, seeds
  shared/     schemas Zod, máquina de estados, cálculo de preço/taxa (puro, testado)
  ui/         componentes e tokens da marca
docker/       Dockerfiles; docker-compose para dev local
docs/         ARCHITECTURE, DECISIONS, PROJECT_STATE, RESEARCH
```

## Modelo de dados (resumo)
Dinheiro sempre em **centavos (int)**. Datas em UTC (`timestamptz`), exibidas em America/Sao_Paulo.

- **users** (id, nome, email, telefone, senha_hash?, status) · **user_roles** (user, papel: customer | merchant | courier | admin, store_id?)
- **addresses** (user, rótulo, logradouro, número, complemento, bairro, cidade, CEP, `geom` point)
- **stores** (nome, slug, CNPJ, categoria, logo, capa, `geom`, raio_max_km, pedido_min, tempo_preparo, status: pending|active|blocked, aberta, pausada_ate, **commission_bps**, gateway_account_id)
- **store_hours** (store, dia_semana, abre, fecha) · **delivery_fee_rules** (store, até_km, taxa_base, por_km)
- **menu_categories** · **products** (store, categoria, nome, descrição, preço, disponível, `option_groups` jsonb: nome, min, max, opções com preço; D-013) · **photos** (store, product?, large, thumb; D-060)
- **orders** (código curto, customer, store, address snapshot + `geom`, status, subtotal, desconto, taxa_entrega, taxa_serviço, total, **commission_bps snapshot**, forma_pagamento, troco_para, distância_m, previsto_em, timestamps por etapa)
- **order_items** (snapshot de nome/preço, qtd, observação) com `options` jsonb (snapshot)
- **order_events** (pedido, de→para, ator, motivo, criado_em) — linha do tempo/auditoria
- **payments** (pedido, provedor, id_externo, método, status, valor, payload_hash) · **payment_webhooks** (id_evento único → idempotência)
- **couriers** (user, veículo, documentos, status: pending|approved|blocked, online) · **courier_locations** (amostras; última posição no Redis)
- **deliveries** (pedido, courier, status: offered|accepted|at_store|picked_up|delivered|cancelled, valor_entregador, código_confirmação, timestamps)
- **coupons** (código, escopo: plataforma|loja, tipo %, fixo, frete grátis, mínimo, teto, validade, limite por usuário) · **coupon_redemptions**
- **ledger_entries** (conta: store|courier|platform, pedido?, tipo: sale|commission|delivery_fee|refund|cash_collected|payout|adjust, valor ±, criado_em)
- **payouts** (conta, período, valor, status) · **reviews** (pedido, nota loja, nota entregador, comentário)
- **loyalty_cards** (loja, cliente, pedidos contados) · **loyalty_rewards** (valor, pedido que gerou, pedido que usou; D-051)
- **menu_alerts** (aceite do cardápio no WhatsApp por loja, com data de entrada e saída) · **menu_alert_sends** (um envio por pessoa, loja e dia; D-053)
- **dining_settings** · **dining_staff** (waiter | cashier) · **dining_spots** (mesa ou comanda, token do QR) · **tabs** → **tab_rounds** → **tab_items** · **tab_payments** · **dining_calls** · **dining_buttons** (salão; D-070 a D-073)
- **gigs** → **gig_applications** (vagas de diária; D-080 a D-082)
- **push_subscriptions** · **outbox** (tópico, payload, publicado_em) · **audit_log** (ações de admin)

### Máquina de estados do pedido
```
PENDING_PAYMENT ──pago──► PLACED ──loja aceita──► ACCEPTED ──► PREPARING ──► READY
      │ (expira 15 min)      │ loja recusa / 8 min sem resposta                    │
      ▼                      ▼                                                    ▼
   EXPIRED               REJECTED (reembolso automático)            PICKED_UP ──► DELIVERED
                       CANCELLED (cliente antes de ACCEPTED; admin a qualquer momento, com motivo)
```
Sem app do entregador, a própria loja marca `PICKED_UP` e `DELIVERED` (D-014).
Dinheiro na entrega pula `PENDING_PAYMENT` (vai direto a `PLACED`).

### Despacho da corrida (MVP)
Quando o pedido fica `ACCEPTED`, o worker oferece a corrida ao entregador online mais próximo (Redis GEO) por 30 s; sem aceite, passa ao próximo; após N tentativas, alerta o admin. Valor do entregador = regra base + por km (configurável pelo admin).

## Tempo real
Socket.IO autenticado pelo cookie de sessão, só de origens permitidas. Salas: `user:{id}` e `store:{id}` (depois, `courier:{id}`). O evento `order` só avisa que o pedido mudou; os dados vêm da API. As telas também buscam a cada 10 a 15 s, caso o aviso falhe. Eventos de domínio gravados na tabela `outbox` na mesma transação; o worker publica no Socket.IO (via Redis) e dispara Web Push. Clientes refazem `GET` do estado ao reconectar.

## Segurança
- Segredos só em variáveis de ambiente (Coolify); `.env.example` sem valores.
- Autorização por papel **e** por posse (loja só vê os próprios pedidos) testada.
- Preço, taxa, desconto e total recalculados no servidor; nunca confiar no cliente.
- Webhooks de pagamento validados por assinatura + consulta ao gateway; idempotentes.
- Rate limit em login/código e criação de pedido; CSRF via SameSite + header.
- Dados de cartão nunca passam pelo nosso servidor (tokenização/checkout do gateway).
- LGPD: mínimo de dados pessoais, posição do entregador só durante corrida, retenção definida.

## Publicação (Coolify)
Serviços: `web`, `api`, `worker`, `postgres` (PostGIS), `redis`, `minio`. Domínios sugeridos: `citfood.<domínio>` (web), `api.citfood.<domínio>`. Health checks: `GET /health` (api: banco + Redis), `GET /api/health` (web). Ambiente de **staging** separado antes de produção. Backup diário do Postgres. Rollback = reimplantar a imagem anterior; migrações sempre compatíveis com a versão anterior (expand/contract).
