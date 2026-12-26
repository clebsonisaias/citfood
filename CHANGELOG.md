# Changelog

## [Não publicado]
### Publicado
- 21/12/2026: entrega 1 no Coolify (web, api, worker, Postgres/PostGIS e Redis).

### Segurança
- 24/12/2026: limites para contas novas e por telefone; um pedido falso sem resposta não fecha mais a loja.
- 24/12/2026: limite de senhas erradas por conta, e o IP informado pelo próprio cliente é ignorado.
- 24/12/2026: GPS longe do endereço escrito é recusado; endereço que o mapa não confirma aparece com aviso para a loja.
- 24/12/2026: loja aprovada que muda nome ou endereço volta para análise.
- 24/12/2026: admin busca conta, bloqueia e tira acessos; usuário troca a senha e sai de todos os aparelhos.
- 24/12/2026: no docker-compose, API e web só atendem pelo proxy.

### Corrigido
- 24/12/2026: no quadro da loja, o primeiro toque num botão podia se perder quando o aviso de som desligado sumia.
- 24/12/2026: a tela de criar conta quebrava ao sair de um campo preenchido.

### Alterado
- 24/12/2026: retirado da home o aviso “Frete grátis no seu 1º pedido” até existirem cupons.
- 21/12/2026: revisão de UI (skills de UX): ícones nas categorias e na barra inferior (texto saiu de 11px para 12px, aba ativa marcada), endereço com ícone e seta, busca com rótulo e fonte de 16px (sem zoom no iPhone), estado vazio com ação “Cadastrar meu restaurante”, formulário de entrar com validação ao sair do campo e foco no primeiro erro, tela de sucesso com próximo passo, botão “Voltar”, “Tentar de novo” na página offline e “Em breve” no lugar de “Próxima entrega” nos painéis.

### Adicionado
- 26/12/2026: vagas de diária (migração `0009_vagas`): a loja anuncia dia, horário e valor, como diária avulsa ou contrato intermitente; a pessoa se candidata pelo app; a loja escolhe e avisa pelo WhatsApp. Aviso quando a mesma pessoa repete diárias.
- 26/12/2026: salão (migração `0008_salao`):
  - App do garçom para celular: mesas e comandas numeradas, pedido com adicionais e observação, conta enviada ao caixa.
  - Caixa: receber em dinheiro, Pix ou cartão, dividir a conta e estornar. A loja decide se o garçom também recebe.
  - Pedidos do salão no quadro da loja, com impressão para a cozinha, e números do salão no resumo do dia.
  - Chamar o garçom pelo QR code da mesa ou por um botão físico (`docs/BOTOES.md`).
- 24/12/2026: encomendas (migração `0005_marmita_agendada`):
  - Marmita agendada: o cliente escolhe o dia e a janela de 30 minutos, mesmo com a loja fechada.
  - Porções por comida no cardápio do dia; ao esgotar, a opção some para o cliente.
  - Plano semanal de 5 marmitas com desconto, montadas dia a dia e pagas na entrega.
  - Pedido de empresa: cada pessoa monta a sua por um link e sai tudo num pedido só, com os nomes no recibo.
  - Aba Encomendas no painel, com o que preparar por dia, por comida e por horário.
- 24/12/2026: para o cliente voltar a pedir (migração `0006_fidelidade_e_avisos`):
  - “Pedir de novo” na tela inicial, no histórico e no pedido, com aviso do que mudou no cardápio.
  - Cartão fidelidade por loja, com prêmio em desconto usado na sacola.
  - Cardápio do dia no WhatsApp: texto pronto para a loja compartilhar e envio automático a quem aceitar (desligado até haver conta da Meta).
- 24/12/2026: fotos no cardápio e foto da loja, guardadas no banco (migração `0007_fotos`); aba “Divulgar” com link, QR code, cartaz A4 e prévia do link em redes sociais; aba “Resumo do dia” com total vendido, mais pedidos e horário de pico.
- 24/12/2026: marmita montada pelo cliente com o cardápio do dia: grupos de comida, publicação por dia (com repetição do anterior), limites e exceções por marmita, preço a mais por comida e “Na marmita de hoje” na página da loja (migração `0003_cardapio_do_dia`).
- 24/12/2026: funções do painel da loja (migração `0002_painel_da_loja`):
  - Horários por dia da semana: a loja abre e fecha sozinha, e o cliente vê quando ela abre.
  - Alerta de pedido atrasado, com limites ajustáveis por etapa.
  - Impressão do pedido em papel de 80 ou 58 mm, automática ao aceitar.
  - Taxa de entrega por bairro, além da taxa por km.
- 24/12/2026: primeiro pedido em dinheiro, de ponta a ponta:
  - Parceiro: cadastro do restaurante, cardápio com adicionais, taxa por distância, pedido mínimo, botão de abrir e fechar, quadro de pedidos em tempo real com alerta sonoro.
  - Cliente: lista de restaurantes, cardápio, sacola, endereços (CEP ou GPS), troco, acompanhamento e histórico de pedidos.
  - Admin: aprovação e bloqueio de restaurantes, comissão por loja, lista e cancelamento de pedidos.
  - Worker: publica os avisos (outbox → Socket.IO) e recusa pedidos sem resposta em 8 minutos.
- Entrega 1 (base): monorepo pnpm/Turborepo; PWA Next.js com manifest, service worker e página offline; home do cliente seguindo o design; telas provisórias de parceiro, entregador e admin.
- API Fastify com `/health` (Postgres + Redis), cadastro, login e logout com sessão em cookie httpOnly, papéis (cliente, parceiro, entregador, admin), proteção por origem (CSRF) e limite de tentativas.
- Banco PostgreSQL + PostGIS com migração inicial (users, user_roles, sessions, outbox), aplicada na subida da API.
- Regras de domínio testadas: máquina de estados do pedido, taxa de entrega por distância, dinheiro em centavos.
- Worker BullMQ (esqueleto), Dockerfiles, docker-compose e CI no GitHub Actions.
- Documentação: pesquisa, arquitetura, decisões e estado do projeto.
