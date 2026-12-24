# CITfood — Pesquisa de referência (GitHub)

> Data: 21/12/2026. Fonte: busca na API do GitHub (`food delivery`, `multi vendor`, `multi restaurant`, `ifood clone`, `sistema delivery restaurante`, `delivery app` + Next.js/Flutter/Supabase).
> Regra: **usamos só ideias**. Nenhum código destes projetos será copiado. Se algo for reaproveitado no futuro, citar origem e licença aqui e no arquivo de código.

## 1. Projetos analisados

| # | Projeto | Stack | Licença | Último push | ★ | Por que importa |
|---|---|---|---|---|---|---|
| 1 | [enatega/food-delivery-multivendor](https://github.com/enatega/food-delivery-multivendor) | TypeScript, React Native (Expo), Next.js, GraphQL, MongoDB | MIT (apps). **Backend/API proprietário** | 2026-11 | 1.449 | Referência de produto mais completa: 3 apps + site + admin, multi-região |
| 2 | [tastyigniter/TastyIgniter](https://github.com/tastyigniter/TastyIgniter) | PHP 8, Laravel, Bootstrap 5 | MIT | 2026-12 | 3.940 | Pedido online + reservas, maduro, sistema de extensões. Bom para cardápio e horários |
| 3 | [Delivery-Plus0/delivery-plus](https://github.com/Delivery-Plus0/delivery-plus) | NestJS, PostgreSQL, Redis, Kafka, Docker | MIT | 2026-12 | 24 | Decomposição de domínios (pedido, entrega, rastreio, notificação) e eventos |
| 4 | [shariarfaisal/order-ms](https://github.com/shariarfaisal/order-ms) | Go, Gin, GORM, PostgreSQL | **Sem licença** (só leitura de ideias) | 2026-07 | 6 | Modelo de dados de marketplace muito realista: pickups por loja, timeline, cupons, penalidades |
| 5 | [manishshres/dishpatch](https://github.com/manishshres/dishpatch) | Java 21, Spring Boot, PostgreSQL + PostGIS | MIT | 2026-12 | 10 | Multi-tenant, PostGIS, disciplina de qualidade (cobertura 90% em pagamento/pedido) |
| 6 | [ferasshita/Shita-Multivendor-Food-Delivery](https://github.com/ferasshita/Shita-Multivendor-Food-Delivery) | React Native (Expo), Node | MIT | 2026-09 | 27 | Derivado do Enatega com backend aberto; mostra o conjunto mínimo de apps |
| 7 | [NearbyShops/Nearby-Shops-Android-app](https://github.com/NearbyShops/Nearby-Shops-Android-app) | Java/Android | GPL-3.0 (incompatível com código fechado) | 2022-09 | 182 | Descoberta de lojas por proximidade; só ideias |

Descartados: clones de iFood só de interface (ex.: `andrecampll/next-ifood`, `RenanBorba/react-native-ifood`) — sem backend; templates Flutter só de UI; soluções "Laravel + Flutter" vendidas no CodeCanyon (licença comercial).

### Melhores funções por projeto
- **Enatega:** seções dinâmicas na home, descoberta por mapa, variações de item + observações, retirada ou entrega, agendamento, avaliações, favoritos, chat cliente–entregador, multi-idioma.
- **TastyIgniter:** horários por dia e pausas, áreas de entrega por polígono/raio com taxa por área, valor mínimo por área, painel de pedidos com status configuráveis.
- **Delivery Plus:** pedido → evento → entrega → rastreio → notificação desacoplados; `/health` por serviço; localização ao vivo em Redis.
- **order-ms:** linha do tempo (auditoria) de cada mudança de status; quebra do total (subtotal, descontos, taxa de entrega, taxa de serviço); motor de cupons (mín., teto, dias/horários, escopo); validação antes de aceitar pedido (disponibilidade, horário, estoque); reembolso ligado a "ocorrência".
- **dishpatch:** PostGIS para distância e área; cobertura de testes mais alta nos domínios de dinheiro; segredos só em `.env`.

## 2. Funções por perfil

Legenda: **E** = essencial (MVP) · **D** = desejável (logo após o MVP) · **F** = futuro

### Cliente (PWA)
| Função | Nível |
|---|---|
| Cadastro/login por e-mail ou telefone (código) | E |
| Endereços salvos com geolocalização | E |
| Home: categorias, destaques, lojas próximas (abertas primeiro) | E |
| Busca por prato e loja | E |
| Página da loja: cardápio por categoria, adicionais/variações, observação | E |
| Sacola de uma loja por vez, taxa de entrega e tempo estimado | E |
| Cupom de desconto | E |
| Pagamento Pix, cartão (online) e dinheiro (com troco) | E |
| Acompanhar pedido em tempo real (status + entregador no mapa) | E |
| Histórico e "pedir de novo" | E |
| Notificações push (PWA) | E |
| Avaliar pedido (loja e entregador) | D |
| Favoritos | D |
| Retirada no local | D |
| Agendar pedido | F |
| Chat com loja/entregador | F |
| Programa de fidelidade / cashback | F |
| Mercados e bebidas (aba já prevista no design) | F |

### Restaurante (portal do parceiro)
| Função | Nível |
|---|---|
| Quadro de pedidos (Novos → Em preparo → Prontos → Saiu) com alerta sonoro | E |
| Aceitar/recusar com motivo; tempo de preparo | E |
| Abrir/fechar loja, pausar por X min, horários por dia | E |
| Cardápio: categorias, itens, fotos, adicionais, disponibilidade | E |
| Área e taxa de entrega (raio/faixas de km) e pedido mínimo | E |
| Financeiro: vendas, comissão, valor líquido, repasses | E |
| Impressão do pedido (cupom 80 mm via navegador) | D |
| Promoções e cupons próprios | D |
| Desempenho (ticket médio, tempo de preparo) | D |
| Responder avaliações | D |
| Entregador próprio da loja | D |
| Multiusuário com papéis (dono, atendente) | D |
| Integração com PDV / impressora térmica dedicada | F |

### Entregador (PWA)
| Função | Nível |
|---|---|
| Cadastro com aprovação do admin (documentos, veículo) | E |
| Ficar online/offline | E |
| Receber oferta de corrida (valor, distância), aceitar/recusar | E |
| Fluxo: chegar na loja → retirar → entregar (código de confirmação) | E |
| Envio de localização enquanto em corrida | E |
| Navegação (abrir Google Maps/Waze) | E |
| Ganhos do dia/semana | E |
| Recebimento em dinheiro registrado | E |
| Corridas agrupadas (2 pedidos) | F |
| Saque/repasse automático | F |

### Admin (CITmax)
| Função | Nível |
|---|---|
| Aprovar/editar/bloquear restaurantes e entregadores | E |
| Comissão por restaurante (%) e taxa de serviço | E |
| Regras de taxa de entrega e remuneração do entregador | E |
| Ver todos os pedidos, cancelar, reembolsar com motivo | E |
| Cupons da plataforma | E |
| Relatório financeiro e de repasses | E |
| Banners/destaques da home | D |
| Cidades/regiões de atendimento | D |
| Mapa ao vivo de entregadores | D |
| Antifraude e penalidades (loja/entregador) | F |
| Relatórios avançados / BI | F |

## 3. Soluções técnicas que valem a pena

### Pedidos em tempo real
- **WebSocket (Socket.IO) com salas por papel**: `order:{id}` (cliente), `store:{id}` (quadro da loja), `courier:{id}` (ofertas), `admin`.
- O servidor é a fonte da verdade: o cliente recebe eventos, mas **sempre recarrega o estado via API** ao reconectar (evita estado perdido).
- **Outbox no banco**: a mudança de status e o evento são gravados na mesma transação; um worker publica. Nada de evento perdido se o processo cair.
- Redis como adaptador do Socket.IO para poder ter mais de uma instância depois.
- Máquina de estados explícita do pedido (transições válidas no código, com teste).

### Taxa por distância
- PostGIS: `ST_DWithin` para "lojas que entregam aqui" e `ST_Distance` para km.
- MVP: distância em linha reta × fator de rota (~1,3) e faixas de preço por loja (ex.: até 3 km R$ 5, +R$ 1,50/km). Raio máximo por loja.
- Futuro: distância real por rota com OSRM próprio (open source) no Coolify.
- A taxa é **calculada no servidor** e gravada no pedido (o cliente nunca envia o valor).

### Repasse aos restaurantes
- Valores em **centavos (inteiro)**. Comissão copiada para o pedido no momento da compra (alterar o % não muda pedidos antigos).
- **Livro-razão (ledger)** de lançamentos: venda, comissão, taxa de entrega, reembolso, ajuste. Saldo = soma.
- Pagamento online com **split no gateway** (o restaurante recebe direto a parte dele; a plataforma, a comissão) — reduz risco fiscal de a CITmax receber tudo. Candidatos com split + Pix + cartão: Mercado Pago (marketplace), Asaas, Pagar.me. Dinheiro: entra no ledger como "a receber da loja/entregador".
- Integração atrás de uma interface `PaymentProvider` para trocar de gateway sem mexer no pedido.
- Webhooks idempotentes (chave do evento única) e conferência do valor recebido.

### Rastreio do entregador
- PWA envia posição a cada 5–10 s **só durante a corrida** (Geolocation API `watchPosition`), com throttle.
- Última posição em Redis (TTL); histórico resumido no Postgres para auditoria.
- Limitação real: em PWA o iOS para o GPS com a tela bloqueada. Mitigação no MVP: tela "em corrida" com Wake Lock; futuro: app nativo (Capacitor) para entregador.
- Mapa: MapLibre GL + tiles OpenStreetMap (sem custo por requisição).

### Notificações
- Web Push (VAPID) no PWA para cliente, loja e entregador; funciona no iOS 16.4+ com o app instalado na tela inicial.
- Alerta sonoro contínuo no quadro da loja até aceitar o pedido.
- Futuro: WhatsApp (status do pedido) e e-mail transacional.

## 4. Fontes complementares
- Split de pagamento Asaas: https://docs.asaas.com/docs/split-de-pagamentos
- Comparativo de gateways com split (BR): https://hackceleration.com/pt/labs/funcionalidades/gateway-de-pagamento-com-split

## 5. Segunda rodada (24/12/2026)

> Fonte: busca do GitHub e leitura dos READMEs e da documentação, sem rodar os projetos nem ler o código. Estrelas e último push consultados em 24/12/2026. Continua valendo a D-009: só ideias.

| Projeto | O que é | Licença | Último push | ★ |
|---|---|---|---|---|
| [CoopCycle](https://github.com/coopcycle/coopcycle-web) | Marketplace e despacho de entregas | Coopyleft: uso comercial só para cooperativas | 2026-12 | 607 |
| [Fleetbase](https://github.com/fleetbase/fleetbase) e [Storefront](https://github.com/fleetbase/storefront) | Logística, com extensão de lojas | AGPL-3.0 | 2026-12 | 5.185 / 13 |
| [siam-cloud](https://github.com/siam1026/siam-cloud) | Delivery chinês com vários lojistas (estilo Meituan) | Apache-2.0 | 2026-12 | 353 |
| [nextorders/food](https://github.com/nextorders/food) | Vitrine de delivery para marca própria | MIT | 2026-12 | 95 |
| [TavoloFlow](https://github.com/lorenzoyang/TavoloFlow) | Pedido na mesa por QR, um restaurante | AGPL-3.0 | 2026-12 | 40 |
| [OpenPDV](https://github.com/hpgestaodigital/openpdv) | PDV brasileiro com cardápio e despacho | MIT | 2026-12 | 0 |
| [Comandiva](https://github.com/MayconMeneses/Comandiva) | Pedidos para restaurante brasileiro | Não identificada | 2026-12 | 1 |
| [espetinho-vitoria](https://github.com/Alan-silva01/espetinho-vitoria) | Delivery brasileiro de uma loja | Não identificada | não consultado | não consultado |

OpenPDV, Comandiva e espetinho-vitoria quase não têm uso público: servem como lista de funções para o Brasil, não como prova de que funcionam em escala.
Não lidos (limite de acesso): OpenEats, mesa-livre e moca-delivery.

### Ideias para o CITfood, por prioridade (avaliação nossa)

**Antes ou logo depois do primeiro pedido real**
1. **Horário automático**, da loja e também por item (Storefront). O espetinho-vitoria bloqueia pedidos sozinho quando a loja está fechada.
2. **Alerta de pedido atrasado** no quadro: limite de tempo por etapa (OpenPDV) e barra de tempo de preparo (Comandiva).
3. **Impressão automática** do pedido em impressora térmica, com um programa pequeno no computador da loja; sem ele, usa a impressão do navegador (OpenPDV).
4. **Taxa por bairro**, além da taxa por km (OpenPDV, espetinho-vitoria).

**Com Pix e crescimento da base**
5. **WhatsApp por etapa do pedido** (OpenPDV). Ele usa o WAHA, servidor não oficial; para o CITfood, preferir a API oficial, pelo risco de bloqueio do número.
6. **"Quem pediu isso também levou"** na sacola (nextorders).
7. **Convide um amigo e ganhe** e pontos (siam-cloud, espetinho-vitoria).
8. **Pedido agendado** com limite de horário (CoopCycle); o OpenPDV cobra 50% adiantado.

**Com o app do entregador**
9. **Entregador pega a corrida** numa lista (siam-cloud), como alternativa a oferecer ao mais próximo. Mais simples para começar com poucos entregadores.
10. **Rota numerada** com várias entregas (OpenPDV) e painel para arrastar a corrida até o entregador (CoopCycle).
11. **Entrega falhou, com motivo** (CoopCycle) e **prova de entrega** por foto (Fleetbase).
12. **Fila sem internet**: a etapa concluída sem sinal é enviada depois (Fleetbase, ainda em desenvolvimento lá).
13. **Área de entrega desenhada no mapa** (CoopCycle, arquivo GeoJSON).

**Já temos:** proteção contra pedido duplicado (também destacada no TavoloFlow), som no quadro e grupos de adicionais (PR 4).
