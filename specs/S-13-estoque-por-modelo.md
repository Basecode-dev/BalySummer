# S-13 · Estoque por modelo de ioiô (P-323, entrega do contrato até 29/11/2026)

**Problema:** cada faixa que dá ioiô (30, 60, 90, 120 e 150 pontos) tem um estoque próprio em `reward_products`, mas os
ioiôs são os mesmos para todas: o estoque aparece duplicado e não diz quantos de cada modelo há.

## Decisões do responsável (23/11)

1. Os modelos começam com estoque **zero**; a equipe repõe e desconta pela tela, e pode **criar e remover modelos**.
2. O ioiô continua **reservado na concessão** (ao atingir a faixa), de um **estoque comum** a todos os modelos; o modelo
   é escolhido pela logística **na separação**, entre os que têm saldo. O sistema não sorteia (regra de ouro 15).
3. Modelos iniciais (editáveis), os 5 ioiôs do pedido e do contrato (Anexo II): Tradicional; Melancia; Morango e
   Pêssego; Cereja; Limão.

## Banco (migração `estoque_por_modelo`, frente B)

- **`private.reward_models`** (interna, sem acesso pela API): `nome` (único, sem diferenciar maiúsculas), `estoque_total`
  (unidades recebidas), `separado` (unidades já atribuídas a pedidos não cancelados: separados, enviados, entregues e não
  entregues), `disponivel = estoque_total − separado` (em mãos, sem dono), `ativo`, `ordem`. `separado ≤ estoque_total`.
- **`reward_products.por_modelo`**: marca as faixas de ioiô (a migração marca as que têm "ioiô" no nome). O estoque
  próprio dessas faixas deixa de valer (fica guardado, sem uso); `reservado` continua contando as concessões não canceladas.
- **`redemptions.reward_model_id`**: o modelo escolhido na separação (fica no histórico, mesmo cancelado).
- **Estoque comum:** `total = Σ estoque_total`, `pendentes` = pedidos de faixa por modelo não cancelados e ainda sem
  modelo (`disponivel`, `solicitado`, `aprovado`), `restante = Σ disponivel − pendentes` (`private.estoque_dos_modelos()`).
- **Funções novas** (só `service_role`, D34, auditoria): `stock_models` (leitura: modelos e estoque comum; logística,
  auditor e gestão); `create_reward_model` e `remove_reward_model` (logística, auditor e gestão; remover só com
  `disponivel = 0`; modelo já usado em pedido é desativado, não apagado); `restock_model` (repor, logística e gestão,
  idempotente como o `restock`); `adjust_model_stock` (ajustar o total, auditor e gestão, nunca abaixo do `separado`,
  alerta à gestão).
- **`advance_redemption`** ganha `p_modelo_id` (assinatura antiga sai com `DROP`): na separação (`aprovado → separado`) de
  uma faixa por modelo, o modelo é obrigatório, ativo e com saldo; trava o modelo (perfil → resgate → produto → modelo),
  grava no pedido e soma 1 ao `separado`. Fora disso, mandar modelo é entrada inválida.
- **Devolução:** `cancel_redemption` e `lgpd_anonymize` devolvem a unidade ao modelo quando o pedido já tinha modelo. O
  não entregue (9.5) e o reenvio (9.10) não mexem no estoque, como hoje.
- **Faixas por modelo:** `adjust_stock` e `restock` recusam (`stock_by_model`); `stock_list` e o detalhe da logística
  dizem `por_modelo`; o detalhe traz o modelo escolhido e, antes da separação, os modelos com saldo; os alertas de
  estoque da concessão usam o estoque comum; o Resumo mostra o estoque comum nas faixas por modelo; o Painel não lista
  essas faixas no "estoque baixo".

## Núcleo, CLI e telas

- Serviços e CLI: `estoque modelos`, `estoque modelo-criar`, `estoque modelo-remover`, `estoque modelo-repor`,
  `estoque modelo-ajustar`; `logistica avancar --modelo <id>` na separação.
- **Estoque:** as faixas por modelo aparecem como "estoque por modelo"; abaixo, a tabela dos modelos (total, separados
  ou enviados, saldo) e o estoque comum (concedidos à espera de separação e o que resta), com Repor, Ajustar total,
  Novo modelo e Remover.
- **Logística:** "Marcar como separada" pede o modelo (só os com saldo) nas faixas por modelo; o detalhe mostra o modelo.

## Aceite (testes vistos falhar antes)

- pgTAP: tabela e colunas (RLS, sem acesso pela API), modelos iniciais, faixas marcadas, estoque comum; criar, repor
  (idempotente), ajustar (não abaixo do separado), remover (com e sem uso); separação exige modelo com saldo e baixa o
  estoque; cancelamento e LGPD devolvem; recusas nas faixas por modelo; papéis; matrizes do `000_invariantes`.
- Vitest: serviços, esquemas, tela de Estoque e ações da logística.
- Dev: `db push`; ponta a ponta com um brinde de ioiô (repor → conceder → separar com modelo → saldo).
