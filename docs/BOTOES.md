# Botão de mesa para chamar o garçom

O CITfood aceita qualquer botão, desde que uma central no restaurante mande o sinal no formato abaixo. **Nenhum botão físico foi testado ainda**; a entrada foi testada com sinais simulados.

## Sinal
`POST <API>/buttons/signal` com `Authorization: Bearer <chave>`. A chave é criada em Parceiro, aba Salão, "Criar chave da central". Ela aparece uma vez, fica no banco só como hash, e criar outra invalida a anterior.

| Campo | Uso |
|---|---|
| `button` | Identificador fixo do botão (até 64 caracteres: letras, números, `_ : . -`). Sem ele, o sinal só diz que a central está viva |
| `pressed` | `false` quando o botão só informou a pilha (padrão `true`) |
| `battery` | Pilha de 0 a 100, opcional |

Respostas: `called` (garçom avisado), `unassigned` (botão novo, falta ligar a uma mesa), `seen`, `alive`. Erros: 401 chave errada, 409 mais de 400 botões, 429 mais de 600 sinais por minuto.

## Regras para a central
- Mandar um sinal sem `button` a cada 1 ou 2 minutos. Sem sinal por 5 minutos, o app avisa que os botões podem não funcionar.
- Se a internet cair, repetir o envio por até 1 minuto. Apertar de novo não duplica o chamado.

## Equipamento sugerido (a confirmar em teste)
Botão Zigbee (ex.: SONOFF SNZB-01P) e um mini computador com antena Zigbee e Zigbee2MQTT no restaurante. Não passa pela nuvem da Tuya nem de outra marca. Falta escrever a ponte entre o Zigbee2MQTT e este sinal, o que deve ser feito com um botão real em mãos.
O QR code da mesa cai no mesmo lugar e serve de reserva.
