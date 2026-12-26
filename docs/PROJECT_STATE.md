# CITfood — Estado do projeto

**Estado atual:** o app faz o fluxo completo de um pedido pago em dinheiro (cadastro da loja → aprovação → cardápio → pedido → entrega). **Ainda não publicado.** No Coolify está a entrega 1 (projeto "CITfood": web https://citfood.187.53.114.79.sslip.io, API https://api-citfood.187.53.114.79.sslip.io).
**Última alteração (24/12/2026):** catálogo, sacola, pedidos, quadro da loja com som, admin e avisos em tempo real (migração `0001_catalogo_pedidos`, só cria tabelas).
**Decisões relevantes:** D-006 Mercado Pago; D-011 sessão/CSRF; D-012 Codex no Mac; D-013 a D-017 deste pedido em dinheiro. Ver `docs/DECISIONS.md`.
**Testes realizados (24/12/2026):** 50 testes automatizados (27 domínio, 1 migração, 22 API com Postgres/PostGIS e Redis reais, incluindo concorrência, isolamento entre lojas e tempo real); fluxo completo no navegador (loja e admin em 1280 px, cliente em iPhone 13), com CEP e mapa simulados. ViaCEP e Nominatim reais ainda não foram testados (a nuvem não os alcança).

**Também pronto e não publicado (24/12/2026):** horário automático, alerta de atraso, impressão automática e taxa por bairro (migração `0002_painel_da_loja`, só acrescenta colunas; D-018 a D-021). 63 testes automatizados e fluxo conferido no Chromium. **Falta testar:** impressora térmica real com o atalho do Chrome.

## Para o primeiro pedido real
1. Publicar api, worker e web (a API aplica a migração na subida). O **worker** precisa estar no ar: é ele que avisa a loja e recusa pedidos parados.
2. Criar o primeiro admin: a pessoa cria a conta no app e, no terminal do contêiner da API, roda `node dist/cli/grant-role.js <email> admin`.
3. Cadastrar o restaurante em `/parceiro`, aprovar e definir a comissão em `/admin`, abrir a loja e deixar o quadro aberto.
4. Conferir em produção: CEP, localização do endereço e som no aparelho da loja.

## Marmita com cardápio do dia (24/12/2026)
Pronta e testada em cima do painel da loja, sem publicar (D-030, D-031; migração `0003_cardapio_do_dia`). 72 testes automatizados passando e fluxo completo no navegador (loja em 1280 e 375 px, cliente em iPhone 13). Falta a revisão do Codex. Limite conhecido: o cliente não repete a mesma comida no mesmo grupo (ex.: duas porções de frango).

## Correções de segurança (24/12/2026)
Prontas e testadas, sem publicar (D-032 a D-035; migração `0004_seguranca`, só acrescenta colunas e um índice): limites contra pedidos falsos, limite de senhas por conta, conferência do GPS, nova análise de loja que muda nome ou endereço, bloqueio de contas, troca de senha e saída de todos os aparelhos. Antes de publicar, confira se há só um proxy na frente da API (`TRUST_PROXY_HOPS=1`).

## Marmita agendada, porções, plano semanal e pedido de empresa (24/12/2026)
Prontos e testados, sem publicar (D-040 a D-043; migração `0005_marmita_agendada`, só acrescenta). 96 testes automatizados passando e fluxo completo no navegador (loja em 1280 e 375 px, cliente em iPhone 13, colega sem conta). Falta a revisão do Codex. Limites conhecidos: o cliente não recebe aviso para montar o dia do plano; o plano é pago a cada entrega.

## Para o cliente voltar (24/12/2026)
Pedir de novo, cartão fidelidade e cardápio do dia no WhatsApp prontos e testados, sem publicar (D-050 a D-053; migração `0006_fidelidade_e_avisos`). Parte do branch das correções de segurança. O envio automático espera a conta da Meta (`docs/WHATSAPP.md`) e não foi testado com ela.

## Fotos, divulgação e resumo do dia (24/12/2026)
Prontos e testados sobre o PR 8, sem publicar (D-060 a D-062; migração `0007_fotos`, só cria a tabela `photos`). Falta a revisão do Codex. **Antes de imprimir QR codes, definir o domínio próprio.**

## Junção das 10 ideias (24/12/2026)
PRs 9, 10 e 11 juntos, para uma revisão só do Codex. Migrações 0005, 0006 e 0007 em ordem, conferidas também sobre um banco que já tinha a 0005. 120 testes automatizados passando. O prêmio de fidelidade vale no pedido agendado, mas não no de empresa. Limite conhecido: “Pedir de novo” usa o cardápio de hoje; com a loja fechada, a marmita aparece como indisponível e o cliente agenda pela página da loja.

## Salão: mesas, comandas, garçom e chamado (26/12/2026)
Pronto e testado sobre o PR 11, sem publicar (D-070 a D-074; migração `0008_salao`, só cria tabelas). App do garçom em `/garcom`, instalável no Android pelo navegador. 132 testes automatizados e fluxo completo no navegador (garçom em Pixel 7, cliente em iPhone 13, caixa em 375 px, loja em 1280 px). Localmente o teste da migração só confere no CI, que tem PostGIS. Falta a revisão do Codex. Limites conhecidos: o celular precisa estar com o app aberto para tocar o chamado; não separa bar e cozinha; não é documento fiscal; cobrança na maquininha ainda manual; nenhum botão físico nem impressora testados.

## Vagas de diária (26/12/2026)
Prontas e testadas sobre o PR 12, sem publicar (D-080 a D-082; migração `0009_vagas`, só cria tabelas). A loja anuncia na aba “Vagas de diária”; as pessoas veem em `/vagas` e na tela inicial. Fluxo completo conferido no navegador (loja em 1280 e 375 px, candidato em iPhone 13). Falta a revisão do Codex e a conferência dos textos por um contador. Limite conhecido: não há aviso com o app fechado; a loja avisa pelo botão do WhatsApp.

## Pendências
- Salão: confirmar o modelo da maquininha, integrar a API do Point e testar 1 ou 2 botões reais (`docs/BOTOES.md`).
- Segurança: confirmar telefone por código e recuperar senha (dependem de serviço de SMS/WhatsApp e de e-mail).
- Receber os SVGs do logo.
- Revisão do Codex da entrega 1 e do pedido em dinheiro (no Mac, fora do iCloud).
- Testar o cadastro pela tela Entrar em produção.
- Do catálogo, ficaram para depois: cupons e aviso com o app fechado (Web Push).
- Domínio próprio (hoje sslip.io). O Coolify publica a partir do branch `claude/project-thread-3g8c52`; trocar para `main` após o merge.

## Plano de entregas (Etapa 3)
1. ✅ **Base:** monorepo, CI, Docker, Postgres/PostGIS/Redis, auth e papéis, tokens da marca, health checks.
2. ✅ **Catálogo**: cadastro de restaurante (admin aprova), cardápio com adicionais, horários, área e taxa.
3. 🟡 **Cliente** (falta: cupom): home, busca, loja, sacola, endereço, cálculo de taxa, cupom.
4. ✅ **Pedido + quadro da loja:** máquina de estados, outbox, Socket.IO, alerta sonoro, acompanhar pedido.
5. **Pagamentos:** ✅ dinheiro (troco); falta Pix e cartão via gateway com split, webhooks, reembolso.
6. **Entregador:** cadastro/aprovação, online, oferta de corrida, fluxo de entrega, rastreio no mapa.
7. **Financeiro e admin:** comissão por loja, ledger, repasses, relatórios, cupons.
8. **Publicação:** staging no Coolify, E2E Playwright, revisão Codex, produção (com autorização).

Cada entrega: testes + revisão do Codex + atualização deste arquivo.

**Próximo passo:** revisão do Codex → publicar (com autorização) → primeiro pedido real → Pix pelo Mercado Pago (entrega 5).
