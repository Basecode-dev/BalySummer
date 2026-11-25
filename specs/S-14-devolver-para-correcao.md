# S-14 · Devolver o cupom para correção (P-334, pedido urgente da Baly, 25/11/2026)

**Problema:** quem manda o cupom com erro (itens ou foto) não tem o que fazer: não existe cancelar, a mesma nota não entra
de novo (`submit_receipt` barra a chave de qualquer cupom) e, desde a `recusa_unica` (10/11), toda recusa vale sem
reenvio. **Solução pedida:** o auditor devolve o cupom ao participante, que corrige e manda de novo. O participante não
reenvia por conta própria.

## Decisões do responsável (25/11)

1. O participante corrige **os itens e, se quiser, a foto** (uma foto nova substitui a anterior). Os pontos são
   recalculados pelos itens novos e podem subir ou descer; o auditor confere tudo de novo. A nota (chave) não muda.
2. O auditor escolhe **um motivo de uma lista curta**, que o participante vê: itens, foto ilegível ou cortada, foto de
   outra nota. Sem texto livre.
3. **Uma devolução por cupom.**
4. **Prazo para corrigir: o fim do cadastro** (`cadastro_fim`). Enquanto está devolvido, os pontos não contam.
5. O cupom corrigido **volta à fila com a data do envio original** (o mesmo cupom, o mesmo protocolo), marcado
   "Corrigido pelo participante", com o que mudou.
6. **Cupom já recusado:** a gestão devolve pelo protocolo, com o motivo da lista e uma justificativa (10 a 200
   caracteres, guardada fora da auditoria). **Cupom já aprovado: fora** (seria estorno, P-174).
7. **Aviso só no app** (sino), sem e-mail.

O regulamento não muda (12.4: correção de erros materiais e ajustes operacionais).

## Banco (migração `devolver_para_correcao`)

- `receipts.status` ganha **`devolvido`**. Fora da fila (`em_analise`), sem pontos (`pontos_do_cupom` → 0).
- **`private.receipt_returns`** (interna; uma linha por cupom = uma devolução): motivo (`itens`, `foto`, `outra_nota`),
  status anterior (`em_analise` ou `reprovado`), quem e quando, justificativa (só da gestão), itens e pontos de antes,
  e, na correção, quando, se veio foto nova e o `idem`.
- **`return_receipt`** (auditor e gestão): o cupom **reservado** por quem devolve, em análise, com a foto vista desde a
  reserva; conflito de interesse barrado (como na decisão); não conta no teto de decisões.
- **`return_rejected_receipt`** (só gestão): cupom **recusado** que ainda prende a chave e não teve reenvio, com
  justificativa; a decisão inteira sai do cupom (motivo, quem, quando e a página oficial), e a recusa fica na auditoria.
- Nas duas: conta bloqueada ou anonimizada não recebe devolução (`owner_restricted`: não teria como corrigir).
- **`correct_receipt`** (participante, pelo protocolo): só `devolvido` e até o fim do cadastro; itens validados como no
  envio (pontos do catálogo, teto por cupom); foto nova opcional, até o `max_fotos_cupom` (1 hoje) (a anterior sai da
  tela do auditor e não abre mais, mas fica guardada no cupom); refaz só os sinais que dependem dos itens e da foto nova (muitos itens, pontos altos, foto repetida, conta
  sinalizada) e a página obrigatória; volta a `em_analise` com a data original. Mesmo `idem` → mesma resposta. Não
  conta no limite diário (não é cupom novo).
- Todas: D34 (`service_role`, `p_user_id` + `p_session_id`), auditoria (`cupom_devolvido`, `cupom_corrigido`, sem dado
  pessoal) e aviso no sino (`cupom_devolvido`, `cupom_corrigido`).
- **Leituras:** `historico_cupons` ganha `devolucao` (motivo, texto, prazo) e `pode_corrigir`; `receipt_for_review`
  ganha `correcao` (motivo, quando, itens e pontos de antes, foto nova) e só mostra as fotos em uso.

## Serviços, CLI e telas

- `moderacao.devolver` (`id`, `motivo`), `moderacao.devolverRecusado` (`protocolo`, `motivo`, `justificativa`),
  `cupom.corrigir` (`protocolo`, `itens`, `fotos` de 0 ao `max_fotos_cupom`, `idem`). CLI: `moderacao devolver`,
  `moderacao devolver-recusado`, `cupom corrigir`.
- **Painel:** "Devolver para correção" no cupom aberto (folha com os 3 motivos); aviso "Corrigido pelo participante" com
  os itens de antes; na Moderação, só para a gestão, o cartão "Devolver cupom recusado".
- **Site:** em Histórico › Cupons, "Devolvido para correção" com o motivo e "Corrigir cupom"; a página
  `/app/cupom/corrigir/[protocolo]` com os itens (começam com os enviados) e a foto nova opcional.
- Os esquemas do núcleo aceitam o banco **sem** a migração (campos novos com padrão): o `aplicar` vem depois da
  publicação na Vercel (lição do P-333).

## Aceite (testes vistos falhar antes do código)

pgTAP `046_devolver_para_correcao`: devolver exige reserva própria, foto vista e motivo válido; logística e participante
barrados; segunda devolução recusada; gestão devolve recusado com justificativa, auditor não; aprovado não volta;
correção só do dono, só devolvido, troca itens e pontos, foto nova substitui, volta à fila com a data original, sinais
refeitos; prazo vencido recusa; `idem` repetido devolve o mesmo; matriz de funções (000). Vitest dos serviços, dos
esquemas (banco antigo e novo) e das telas; ataques de chamada direta.
