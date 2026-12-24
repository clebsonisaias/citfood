# Cardápio do dia no WhatsApp

Duas formas, na aba "Fidelidade e WhatsApp" do painel da loja:

1. **Compartilhar (já funciona, sem conta nem custo).** Abre o WhatsApp da própria loja com o texto pronto.
2. **Envio automático (desligado até existir a conta da Meta).** Uma mensagem por dia, no máximo, para quem já recebeu um pedido da loja e aceitou.

## Para ligar o envio automático
1. Criar a conta da empresa na Meta com a API oficial (Cloud API) e um número só para isso.
2. Criar e aprovar o modelo (categoria **Marketing**, idioma `pt_BR`):
   - Corpo: `Oi, {{1}}! Hoje na {{2}} tem: {{3}}. Peça pelo app.` (nome, loja, cardápio)
   - Rodapé: `Responda SAIR para não receber mais.`
   - Botão de link "Ver cardápio": `https://<domínio do app>/loja/{{1}}`
3. No app da Meta, apontar o webhook para `https://<domínio da API>/webhooks/whatsapp` e assinar `messages` e `user_preferences`.
4. Preencher as variáveis `WHATSAPP_*` (`.env.example`): as duas primeiras na **API**, as demais no **worker**. Preencha todas juntas.

## Custo
A Meta cobra por mensagem entregue. Marketing no Brasil: cerca de R$ 0,32 (R$ 0,3217, consultado em 24/12/2026 em https://www.useinvent.com/whatsapp-pricing/brazil, que cita a tabela de 01/10/2026; confira a tabela oficial em https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing). `WHATSAPP_MAX_PER_DAY` (padrão 200) limita o gasto somando todas as lojas.

## Regras no código
- O telefone vem do último pedido entregue; ninguém digita o número de outra pessoa.
- Sai a partir do horário da loja (6h às 14h), por até 3 horas, e só com o cardápio do dia publicado.
- SAIR, a tela do app e o bloqueio de marketing do WhatsApp tiram a pessoa da lista. SAIR vale para todas as lojas, porque o número que envia é um só.
- O envio é registrado antes de sair: uma queda pode fazer faltar uma mensagem, nunca repetir. Erros ficam em `menu_alert_sends.error`.
- **Ainda não testado com a Meta de verdade**: os testes usam respostas simuladas.
