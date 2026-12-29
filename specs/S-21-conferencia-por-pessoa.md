# S-21 · Auditar resgates por pessoa (P-346, primeira parte; pedido da Baly, 26/11/2026)

> **Mudou na [S-31](S-31-envio-parcial.md) (29/12/2026):** Confirmar deixou de valer sempre para o grupo inteiro: quem confere escolhe os brindes.

**Problema:** em "Auditar resgates", cada brinde é uma linha e um pedido. Quem ganhou três faixas aparece três vezes
(com o selo "3 brindes"), e cada brinde é aberto, conferido e confirmado à parte. A Baly: "já bota no auditar tmb, pra
aparecer tudo de uma pessoa só" ("aí a pessoa teria que achar").

## Decisões do responsável (26/11)

1. Uma linha por pessoa na fila, com quantos brindes ela tem e o prazo que vence primeiro.
2. No pedido, todos os brindes da pessoa em conferência juntos, com **Confirmar** e **Devolver para correção** valendo
   para todos de uma vez; **Cancelar** continua um a um.
3. Só junta o que vai para o mesmo endereço e com o mesmo tipo de entrega.

A segunda parte do pedido (Entregas: separar e enviar todos de uma vez, com um rastreio só) é a S-22.

## O grupo

Os brindes da pessoa **em conferência** (`solicitado`) com o mesmo tipo de entrega e o mesmo endereço (`endereco_hash`)
do brinde aberto. Na conferência, o endereço de todos costuma ser o mesmo: a troca no Perfil vale para todos os
brindes em conferência (perfil_editavel). Um brinde da pessoa fora do grupo (outra situação ou outro endereço) aparece
em "Outros brindes desta pessoa", como hoje.

## Banco (migração `conferencia_por_pessoa`)

Funções novas, D34 (só `service_role`, `p_user_id` + `p_session_id`), para auditor, gestão e logística (S-20). As de um
brinde só (`redemptions_for_review`, `redemption_review_detail`, `release_redemption`, `return_redemption`) continuam,
para a CLI e para o site até o `aplicar`.

- **`redemptions_for_review_by_person(p_cursor, p_limite)`:** uma linha por pessoa (os brindes em conferência dela),
  da que espera há mais tempo (o menor id); cada linha com o id do brinde mais antigo (o link e o cursor), o nome, a
  situação da conta, os brindes (id, protocolo, prêmio, pontos), a liberação mais antiga, o prazo que vence primeiro,
  se algum está atrasado e quantos brindes abertos a pessoa tem.
- **`redemption_review_person(p_id)`:** abre o grupo do brinde `p_id`, como a `redemption_review_detail`: conflito de
  interesse (um alerta), o teto de endereços por hora (conta **uma** leitura), e **um `endereco_visto` por brinde do
  grupo**, cada um com a sua versão (D30). Devolve o participante, o endereço e o celular cifrados, os brindes do
  grupo (com a liberação, o prazo e a troca de dados depois da liberação de cada um) e os outros brindes da pessoa.
- **`release_redemptions(p_ids)`** e **`return_redemptions(p_ids, p_texto)`:** de 1 a 20 ids, sem repetição, todos do
  mesmo dono, em conferência, com o mesmo tipo de entrega e o mesmo endereço (`redemptions_not_grouped`); travas por id,
  em ordem; conflito de interesse uma vez; confirmar confere, para cada um, que quem confirma abriu depois da última
  troca (`redemption_changed`) e que o dono está liberado. Tudo ou nada. Um evento e um registro de auditoria por brinde
  (as mesmas ações de hoje: `resgate_conferido` e `resgate_devolvido`) e **um** aviso ao participante para o grupo
  ("Seus 3 brindes foram conferidos"; "Corrija os dados de entrega dos seus brindes").

## Serviço, CLI e tela

- Núcleo: `conferencia.pessoas`, `conferencia.verPessoa`, `conferencia.confirmarTodos` e `conferencia.devolverTodos`
  (o nome abreviado na fila; o endereço, o celular e o CPF mascarado decifrados só no pedido, como hoje). Erro novo:
  `pedidos_nao_agrupados`.
- CLI: `conferencia pessoas`, `conferencia ver-pessoa --id`, `conferencia confirmar-todos --ids 1,2` e
  `conferencia devolver-todos --ids 1,2 --texto`. O roteiro 3 passa a conferir pelo grupo.
- Site: "Auditar resgates" com uma linha por pessoa ("3 brindes", com as faixas); o pedido com os brindes do grupo
  (cada um com o prazo e o botão Cancelar), os dados da pessoa e a decisão ("Confirmar os 3 e enviar à logística",
  "Devolver os 3 para correção"). Até o `aplicar`, a tela falha (as funções novas ainda não existem na produção):
  rodar o `aplicar` logo depois do deploy.

## Aceite (testes vistos falhar antes do código)

pgTAP `053_conferencia_por_pessoa`: quem executa (matriz da `000`); a fila por pessoa (uma linha para três brindes, o
prazo mais curto, o cursor); o grupo (só os em conferência com o mesmo endereço; os outros em "outros brindes"; um
`endereco_visto` por brinde; uma leitura no teto; conflito); confirmar e devolver o grupo (tudo ou nada; dono
diferente, endereço diferente, fora de conferência, id repetido ou mais de 20; D30 por brinde; um aviso só; auditoria
por brinde); leitura e participante fora. Vitest: os quatro serviços, os comandos, o roteiro 3 e as telas.
