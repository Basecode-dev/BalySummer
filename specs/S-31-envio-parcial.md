# S-31 · Enviar só parte dos brindes da pessoa (P-396; pedido da logística da Baly, 29/12/2026)

**Problema:** a logística separa e posta a caixa com os brindes que a pessoa tinha naquele dia. Antes de lançar o
rastreio, a pessoa ganha faixas novas. "Auditar resgates" só confirma todos juntos (S-21), e "Neste envio", em Entregas,
só avança todos (S-22). Lançar o rastreio marcaria como enviado o que não foi na caixa. Em 29/12 eram 172 participantes
com a caixa postada e sem rastreio.

**Regulamento:** os brindes de faixas diferentes podem ir em uma única remessa ou em remessas distintas, cada um no seu
prazo. O envio parcial não muda regra nenhuma.

## Decisão do responsável (29/12)

Quem confere e quem envia escolhe os brindes, em qualquer brinde. Os desmarcados ficam onde estão, para outro envio.

## O que muda (só as telas)

O banco já aceita parte do grupo: `release_redemptions` e `advance_redemptions` conferem dono, situação, entrega e
endereço dos ids que recebem, não o grupo inteiro. **Sem migração e sem `aplicar`.**

- **Auditar resgates (o pedido):** com mais de um brinde, uma caixa por brinde na "Decisão", todas marcadas. O botão diz
  quantos vão: "Confirmar os 8 e enviar à logística" ou "Confirmar 3 de 8 e enviar à logística". Sem nenhum marcado,
  fica desligado. "Devolver" continua valendo para todos (o endereço é o mesmo) e "Cancelar", para um.
- **Entregas ("Neste envio"):** com o envio em preparo (`aprovado` e `separado`), uma caixa por brinde, todas marcadas.
  O passo vale só para os marcados: separar os marcados que faltam e, com todos os marcados separados, enviar com um
  código e um link. Depois de separar, a escolha continua, para enviar os mesmos. Depois de enviar, ela zera.
- **Enviado:** o pacote é um só; "Marcar como entregue" continua valendo para todos.
- **Os desmarcados:** continuam na mesma situação, com o próprio prazo. Os que ficaram na conferência voltam à fila; os
  de Entregas aparecem em "Outros brindes desta pessoa" e na lista.

**Limite conhecido:** a data do envio é a do lançamento no painel, não a da postagem. O comprovante é o dos Correios.

## Aceite (testes vistos falhar antes do código)

- **Vitest:** o texto do botão (todos, parte, um, nenhum) e as caixas nas duas telas; o passo só com os marcados
  (separar parte; enviar os separados com aprovados desmarcados; nenhum marcado); um brinde só, como antes; enviado, sem
  caixas.
- **pgTAP (o banco já faz; os testes travam o comportamento):** 053, confirmar um de dois e o outro continua em
  conferência; 054, separar e enviar uma parte do grupo, com o resto aprovado, sem rastreio e fora do aviso e do e-mail.
- **No navegador do dev:** confirmar parte, separar e enviar os mesmos, e depois o resto noutro envio.
