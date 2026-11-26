# S-20 · A logística também confere os resgates (P-345, pedido da Baly, 26/11/2026)

**Problema:** a tela "Auditar resgates" (a conferência de cada brinde liberado antes de ir para Entregas) é só do
auditor e da gestão (`auditoria_resgates`, 10/11; `gestao_audita`, 12/11). A Baly quer que a logística faça esse
trabalho: "consegue habilitar rapidão pra logística poder auditar os resgates? esse trampo vai ficar com eles".

## Decisões do responsável (26/11)

1. A logística passa a conferir: listar, abrir, confirmar, devolver para correção e cancelar o que está em conferência.
2. O auditor e a gestão **continuam** conferindo.
3. A moderação de cupons continua fora da logística (não foi pedida).

Consequências aceitas:
- A mesma pessoa pode confirmar um brinde e depois enviá-lo (a P-294, de 10/11, tinha tirado o "Conferir" da logística
  para separar as duas coisas). Cada confirmação continua auditada com o nome de quem fez.
- Na conferência, a logística passa a ver o que o auditor vê: o e-mail, o CPF mascarado, os pontos acumulados e a
  contagem de cupons do participante (em Entregas, ela via o nome, o endereço e o celular). Cada abertura é auditada.
- O "Cancelar" da conferência, para a logística, não se limita ao pedido em conferência: se outra pessoa confirmou o
  pedido enquanto a tela estava aberta, ele cancela o pedido já com a logística (como ela já podia em Entregas; a
  gestão recebe o alerta com a situação de origem).

## Banco (migração `logistica_confere`)

- As 4 funções da conferência (`redemptions_for_review`, `redemption_review_detail`, `release_redemption` e
  `return_redemption`) passam a aceitar `logistica`, como a `gestao_audita` fez com a gestão: lê a definição em vigor,
  troca a conferência do papel (exatamente uma vez em cada uma) e recria. As regras não mudam: conflito de interesse,
  abrir antes de confirmar (D30, `resgate_alterado`), teto de endereços por hora, auditoria e avisos.
- **`cancel_redemption`** decide pela situação do pedido, depois da trava: em conferência (`solicitado`), quem confere
  (auditor, gestão ou logística) cancela, com o conflito de interesse; depois dela (`disponivel`, `aprovado` ou
  `separado`), só a logística, como antes. Hoje ela decide pelo papel (o auditor e a gestão só cancelam em
  conferência, a logística só depois); com a logística nos dois, a regra antiga a impediria de cancelar o que já é dela.
  O conflito de interesse vem antes da recusa: para o auditor e a gestão, em qualquer situação (como antes, a tentativa
  vira alerta); para a logística, no pedido em conferência.
- `private.telas_do_papel('logistica')`: `conferencia`, `resgates`, `resumo` e `estoque`, na ordem do menu dos outros
  papéis (a conferência antes de Entregas); a tela de entrada da logística passa a ser "Auditar resgates".
- O teto de endereços por hora é por pessoa e o mesmo nas duas telas (abrir um pedido na conferência e em Entregas
  conta duas vezes).

## Serviço, CLI e tela

- Núcleo: `conferencia.*` com os papéis auditor, gestão e logística. A CLI (`conferencia …`) não muda.
- Site: nada além do menu, que vem do banco. Até o `aplicar`, a logística não vê a tela (o banco manda as telas).

## Aceite (testes vistos falhar antes do código)

pgTAP `052_logistica_confere`: as 4 funções e o `cancel_redemption` aceitam a logística; as telas; a logística lista,
abre, confirma, devolve e cancela em conferência; confirmar sem abrir é recusado; o conflito de interesse vale para
ela; ela continua cancelando o que já está com ela; o auditor e a gestão continuam sem cancelar depois da conferência;
a leitura continua fora e a logística continua sem moderar. `039` ajustado (a logística deixa de ficar fora da
conferência). Vitest: `conferencia.*` aceita a logística e continua recusando a leitura e o participante.
