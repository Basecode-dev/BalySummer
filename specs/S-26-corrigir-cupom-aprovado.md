# S-26 · Corrigir os pontos de um cupom aprovado, para mais ou para menos (P-363, P-174; 30/11/2026)

**Problema:** um cupom aprovado com os itens errados fica errado para sempre:
- a correção da moderação e da reavaliação só diminui, antes da aprovação (`private.corrigir_itens`, com teto nos
  pontos declarados);
- o livro-razão aceita um crédito por cupom (`points_ledger_um_credito_por_cupom`);
- o estorno existe no banco (o tipo `estorno_cupom` e o status `estornado`), mas nenhuma função o usa (P-174);
- a devolução para correção exclui o aprovado (S-14, decisão 6).

O caso que originou a P-363: o participante declarou o Coco e Açaí de 2 L (1 ponto por unidade), a foto mostra o de
250 ml (2 pontos), e o cupom foi aprovado com a metade. Um SQL manual na produção furaria a D37, a auditoria e as
faixas.

## Decisões

1. **Para mais e para menos** (o responsável, 30/11). Para menos, até zero: o cupom zerado fica **Estornado** (o
   status e as telas já existem). Com isso, a P-174 (o estorno pela gestão, regulamento 7.7, 7.8, 10.3 e 10.4) fecha
   junto.
2. **Quem corrige: só a gestão** (o responsável, 30/11), como o Reavaliar: mexer em pontos é o ponto mais sensível a
   fraude interna.
3. **Brinde que deixa de ser devido: cancelado na hora** (o responsável, 30/11), quando a correção para menos tira o
   participante de uma faixa.
   - A tela avisa antes de confirmar, com o brinde e a situação dele.
   - Ao confirmar, o brinde ainda não enviado (disponível, em conferência, aprovado ou separado) é cancelado na mesma
     operação: volta ao estoque (faixa, peça comum e modelo) e o participante recebe o aviso de cancelamento que já
     existe.
   - O já enviado, entregue ou não entregue fica, com alerta à gestão.
4. **Uma correção por cupom**, com justificativa de 10 a 200 caracteres (sem dado pessoal) e **alerta à gestão** em
   cada uma.
5. Os pontos de cada produto são os **vigentes no envio do cupom** (D14), lidos do catálogo e do
   `product_points_history`.
6. **Teto de 200:**
   - para mais, credita a diferença até o teto;
   - para menos, tira só o que este cupom creditou de fato: se ele bateu no teto, o estorno é menor;
   - os outros cupons não são recalculados, e o excedente que outro cupom perdeu no teto não volta.

O regulamento não muda: 12.4 (correção de erros materiais e ajustes operacionais) e as cláusulas de regularização.

## Passo a passo de quem corrige

1. Abrir Participantes, a pessoa e o cupom aprovado.
2. Abrir a foto e conferir o produto, o tamanho, a quantidade e a data da compra.
3. Clicar em **Corrigir pontos** (só aparece num cupom aprovado e ainda não corrigido).
4. Deixar os itens como estão na foto (zerar tudo estorna o cupom). A tela mostra os pontos novos e a diferença (+N ou
   −N). Se a correção tirar a pessoa de uma faixa, mostra também o que acontece com o brinde.
5. Escrever a justificativa e confirmar.
   - **Para mais:** a diferença entra no saldo, até o teto, e as faixas alcançadas viram brinde na hora.
   - **Para menos:** a diferença sai do saldo.
   - Nos dois casos, o participante recebe o aviso no sino e a correção fica na auditoria.

## Banco (migração `corrigir_cupom_aprovado`)

- **Livro-razão:**
  - tipo novo **`complemento_cupom`** (valor > 0, com `receipt_id`, um por cupom por índice único);
  - para menos, o `estorno_cupom` que já existe (um por cupom);
  - os CHECKs de sinal e de origem são trocados (`not valid`, depois `validate`), e `private.apply_ledger_entry` passa
    a somar o complemento no `acumulado`.
- **`private.receipt_correcoes`** (interna; uma linha por cupom), com:
  - os itens de antes e os corrigidos (sku, quantidade e pontos por unidade);
  - os pontos de antes e os de depois, e o lançamento feito (+N, −N ou nenhum, quando o teto absorve);
  - os brindes concedidos ou cancelados, a justificativa e quem corrigiu e quando.

  Os itens declarados (`receipt_items`) e os pontos aprovados do cupom não mudam: o que o participante mandou e a
  decisão da moderação ficam como vieram. Só o zerado muda o status para `estornado`.
- **`correct_approved_receipt(p_actor, p_session_id, p_id, p_itens, p_justificativa)`**, só `service_role`, na ordem da
  `reapprove_receipt`:
  - papel (decisão 2), com TOTP e sessão de até 8 h por `private.papel`, e a entrada: de 0 a 50 itens, SKUs do
    catálogo, quantidades de 1 a 99 e a justificativa;
  - as travas (BD-04): faixas, perfil do dono `for update`, cupom `for update`, e então resgates e produtos de resgate,
    por id;
  - o cupom precisa estar aprovado e sem correção (`receipt_already_corrected`);
  - conflito de interesse (`barrar_conflito`, devolvido e com alerta);
  - foto vista por quem corrige nos últimos 30 minutos (`photo_not_viewed`);
  - conta ativa e não impedida;
  - pontos diferentes dos de agora (`correction_unchanged`);
  - para mais, com o teto já atingido, a recusa é devolvida (`teto_atingido`);
  - para mais, `private.conceder_faixas` sobre o novo acumulado e depois o lançamento, como em `aprovar_cupom`;
  - para menos, o estorno e o brinde que deixa de ser devido (decisão 3);
  - o aviso ao participante ("+N" ou "−N pontos: cupom C-x corrigido pela equipe");
  - a auditoria `cupom_corrigido_aprovado` (pontos de antes e de depois, lançamento, brindes, sem a justificativa) e
    `private.alertar_gestao`.
- **Leituras:**
  - `receipt_for_staff` devolve a correção e `pode_corrigir`;
  - o cupom do participante (S-23) mostra a correção da equipe (itens, pontos e data, sem quem corrigiu nem a
    justificativa);
  - o "Baixar meus dados" lista o lançamento novo.

## Núcleo, CLI e telas

- `participantes.corrigirPontos` (Zod → sessão → papel → limite de 60 por hora por pessoa → função → erros mapeados).
- CLI: `participantes corrigir-pontos --protocolo C-x --itens sku:qtd[,sku:qtd] --justificativa "…" [--json]`, com
  `--itens ""` para zerar.
- **Tela do cupom na planilha:** o quadro **Corrigir pontos** fica abaixo da decisão, só com `pode_corrigir`. Tem:
  - os itens com o produto (lista do catálogo) e a quantidade;
  - os pontos novos e a diferença;
  - o aviso do brinde, quando houver;
  - a justificativa e o botão.

  Depois de corrigido, o cupom mostra "Corrigido pela gestão em dd/mm: +N (ou −N) pontos".
- **Cupom do participante:** uma linha "Corrigido pela equipe: +N (ou −N) pontos". O zerado aparece como Estornado.
- **Ordem de subida:** o deploy antes do `aplicar`. O botão depende do `pode_corrigir`, que só vem com o banco novo.
- **Pode cair:** o resumo do painel somar a correção no dia em que foi feita (hoje ele soma os pontos no dia da
  decisão).

## Aceite (testes vistos falhar antes do código)

**pgTAP (arquivo novo):** recusa a cada caso:
- os papéis sem permissão;
- cupom em análise, recusado, estornado ou já corrigido;
- sem foto vista, com conflito, conta impedida;
- itens inválidos, pontos iguais, teto atingido para mais.

**Para mais:** o lançamento e o saldo, e a faixa de 45 concedida ao passar de 30 para 60.

**Para menos:**
- o estorno e o saldo;
- o estorno limitado ao que o cupom creditou;
- o zerado vira estornado;
- o brinde de uma faixa que deixou de ser devida, ainda não enviado e já enviado (decisão 3).

**Nos dois sentidos:** o aviso, a auditoria, o alerta e uma correção só.

Matriz da `000_invariantes` (função só `service_role`) e a `025_consistencia_global` com o tipo novo.

**Vitest:** o serviço, a CLI e as telas. O quadro aparece só para quem pode, num aprovado, e o participante vê a
correção sem a justificativa.

**Roteiro 4:** a gestão de teste corrige um cupom para mais (saldo e brinde) e outro para menos (saldo).

Depois do `aplicar`, a gestão corrige pela tela o caso que originou a P-363.
