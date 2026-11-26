# S-15 · Fardo de Baly com estoque próprio (P-338, pedido urgente da Baly, 25/11/2026)

**Problema:** as faixas de 45 ("FD Baly Limão + Energito"), 75 ("FD Baly + Cooler") e 200 ("Kit Caixa Baly Verão") têm,
cada uma, um estoque de **kits**. O fardo de Baly Limão vai nas três, e a Baly entregou à logística **um palete de
fardos**: a logística precisa ver no site quantos fardos tem, quantos já estão comprometidos e quantos foram entregues.
**Pedido:** no Estoque, separar o fardo dos demais produtos ("[URGENTE] No estoque, separar o fardo de baly dos demais
produtos").

## Decisões do responsável (25/11)

1. O fardo das faixas 45, 75 e 200 é o **mesmo** (Baly Limão): um estoque só, comum às três.
2. O estoque atual de cada faixa passa a contar a **outra peça** (Energito, Cooler, caixa do kit); a Baly corrige os
   números pela tela quando quiser (Repor e Ajustar total).
3. O Kit Caixa Baly Verão (200) também leva o fardo.
4. O fardo começa com **360** no total; a equipe ajusta depois.

Uma concessão leva **1 fardo**. O participante não vê diferença (o brinde tem o mesmo nome), e o regulamento não muda.

## Banco (migração `fardo_comum`)

- **`private.reward_parts`** (interna, sem acesso pela API): a peça comum a várias faixas, com `estoque_total`
  (recebido), `reservado` (concessões não canceladas das faixas que a levam, inclusive as entregues), `entregue` e
  `disponivel = estoque_total − reservado` (pode ficar negativo, como nas faixas: o direito não depende de estoque, 2.5).
- **`reward_products.peca_id`**: a faixa leva 1 unidade da peça. A migração cria "Fardo Baly Limão" (total 360), liga as
  faixas de 45, 75 e 200 que não são por modelo e começa o `reservado` e o `entregue` da peça pela soma dos das faixas.
- **Os contadores andam junto com os da faixa**, nas mesmas funções e depois da trava do produto (perfil → resgate →
  produto → peça): concessão (`conceder_faixas`) e faixa retroativa (`set_reward_active`) somam ao `reservado`;
  cancelamento (`cancel_redemption`) e exclusão LGPD (`lgpd_anonymize`) tiram; a entrega (`advance_redemption`) soma ao
  `entregue`. Faixa sem peça: nada muda.
- **Funções novas** (só `service_role`, D34): `stock_parts` (leitura: as peças e as faixas que as levam; logística,
  auditor e gestão); `restock_part` (repor, logística e gestão, idempotente como o `restock`); `adjust_part_stock`
  (ajustar o total, auditor e gestão, nunca abaixo do reservado, alerta à gestão). A auditoria mostra o nome da peça.
- **Pode cair:** alerta de estoque baixo ou insuficiente do fardo na concessão, e o fardo no Resumo e no Painel (a tela
  do Estoque mostra o nível e quanto falta).
- **Limites (revisão de 25/11):** a ligação faixa → fardo é feita só pela migração; uma faixa criada depois (por exemplo,
  um brinde novo no lugar do de 75) não leva o fardo, e não há tela para ligar: pede migração nova. A trava `baly:faixas`
  segura as aprovações durante o `aplicar`, mas um cancelamento, uma exclusão LGPD ou uma entrega já em andamento naquele
  segundo terminaria com o código antigo: depois do `aplicar`, conferir que o reservado e o entregue do fardo batem com a
  soma das faixas.

## Serviços, CLI e tela

- `estoque.pecas`, `estoque.pecaRepor` (`peca_id`, `quantidade`, `idem`), `estoque.pecaAjustar` (`peca_id`,
  `estoque_total`, `motivo`). CLI: `estoque pecas`, `estoque peca-repor`, `estoque peca-ajustar`.
- **Estoque:** o fardo aparece numa linha própria, no topo da tabela, com Total, Reservado, Entregue, Disponível,
  Restante, Nível, Repor e Ajustar total, e "Estoque comum às faixas de 45, 75 e 200 pontos". As faixas que levam o fardo
  dizem "+ 1 Fardo Baly Limão (estoque comum)"; os números delas são da outra peça.
- A tela aceita o banco **sem** a migração (sem a linha do fardo e com um aviso), porque o `aplicar` vem depois da
  publicação na Vercel (lição do P-333).

## Aceite (testes vistos falhar antes do código)

pgTAP `047_fardo_comum`: tabela interna com RLS e sem acesso pela API, coluna fora do GRANT, o fardo criado; concessão,
faixa retroativa, cancelamento, LGPD e entrega movem a peça junto com a faixa, e a faixa sem peça não mexe nela; repor
idempotente; ajustar não abaixo do reservado; papéis; matriz de funções (000). Vitest dos serviços, dos esquemas e da
tela do Estoque; ataques de chamada direta.
