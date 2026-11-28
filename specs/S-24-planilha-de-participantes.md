# S-24 · Planilha de participantes, motivo interno da recusa e reavaliação pela gestão (P-349, P-350; 27/11/2026)

**Problema:** a equipe de auditoria e o SAC não têm onde ver um cupom já decidido nem os cupons de uma pessoa (a
abertura por protocolo da moderação só serve ao cupom em análise e o reserva). Desde a `recusa_unica` (10/11) o auditor
recusa sem escolher motivo: ninguém sabe depois por que um cupom foi recusado. E um cupom recusado por engano só volta
ao participante para corrigir (S-14), sem que a gestão possa aprová-lo.

## Decisões do responsável (27/11, combinadas com a Baly)

1. **Planilha de participantes** no painel (auditor, auditor administrador e gestão): todos os participantes, 50 por
   página em ordem alfabética, com busca pelo nome; clicar na pessoa mostra todos os cupons dela; clicar no cupom abre a
   visualização (com a foto). Atalho pelo protocolo do cupom.
2. Colunas: nome, CPF mascarado, UF, data do cadastro e número de cupons. Sem CPF completo (LGPD); cada abertura de
   pessoa e de cupom fica na auditoria; a lista paginada **sem** cache compartilhado; o termo da busca nunca na URL.
3. **Motivo interno:** ao recusar, o auditor escolhe um motivo de uma lista curta que só a equipe vê; o participante
   continua com o texto genérico. Lista: itens não conferem com o cupom; foto ilegível ou cortada; cupom fora do
   período; suspeita de fraude; produto não participante; outro.
4. **Reavaliação:** só a gestão aprova um cupom recusado, nessa visualização, com as proteções da moderação.

**Ajuste do agente (para confirmar no PR):** não existe cidade em claro (só no endereço cifrado, opcional e "só para a
logística", com teto de 120 por hora): a planilha mostra a **UF** do perfil (a do DDD do celular), sem cidade.

## Banco (migração `planilha_de_participantes`)

- **Busca:** `create extension if not exists pg_trgm with schema extensions`; `private.nome_chave(text)` (`immutable`:
  minúsculas e sem acento por `translate`, sem a extensão `unaccent`); índices em `profiles` (só os não anonimizados):
  btree `(private.nome_chave(nome), id)` para a ordem e o cursor e GIN trigrama em `private.nome_chave(nome)` para a
  busca por trecho. `%`, `_` e `\` do termo escapados; termo de 3 a 60 caracteres depois de aparar.
- **Motivo interno:** `receipts.motivo_interno` (`text`, nulo, CHECK na lista `itens`, `foto`, `periodo`, `fraude`,
  `produto`, `outro`), **fora do GRANT de coluna** do participante (o `rejection_reason_id` continua o genérico, que o
  CHECK exige no recusado; uma linha nova em `rejection_reasons` vazaria pela API e mudaria o reenvio).
  `private.texto_do_motivo_interno(código)`.
- **`public.reject_receipt(p_user_id, p_session_id, p_id, p_motivo, p_pagina)`** (auditor e gestão): confere o motivo e
  chama `public.review_receipt(…, 'reprovar', <id do motivo genérico>, null, p_pagina)` (todas as checagens da
  moderação, sem duplicar), grava `motivo_interno` e audita `cupom_motivo_interno`. Mesma transação. O "Suspeita de
  fraude" **não** sinaliza a conta (como desde 10/11). O `review_receipt` continua inteiro (CLI, testes).
- **`public.participants_list(p_actor, p_session_id, p_busca, p_cursor_chave, p_cursor_id, p_limite)`** (auditor e
  gestão): até 50 por vez, por `(nome_chave, id)`; sem anonimizados; cada linha com id, nome, `cpf_enc` (o núcleo
  mascara e descarta), UF, situação da conta, cadastro e número de cupons (contado só para a página).
- **`public.participant_for_staff(p_actor, p_session_id, p_user_id, p_cursor_em, p_cursor_id, p_limite)`** (auditor e
  gestão): o cabeçalho da pessoa (como na lista) e os cupons dela, do mais novo, 50 por vez (protocolo, situação,
  enviado, decidido, pontos declarados e aprovados, motivo interno). Na primeira página, audita
  `participante_consultado`.
- **`public.receipt_for_staff(p_actor, p_session_id, p_id)`** (auditor e gestão): o cupom em **qualquer** situação, sem
  reserva e sem decisão: o mesmo conteúdo da visualização da moderação (itens, pontos, sinais, risco, página oficial e
  `consulta_uf`, a correção e a devolução) mais quem decidiu, o motivo interno, a reavaliação, se houve, e o histórico
  do cupom (a auditoria, sem `dados` livres). Aplica o conflito de interesse como a moderação ao abrir. Audita
  `cupom_consultado`.
- **Foto:** `receipt_photo_path`/`receipt_photo_view` da moderação exigem a reserva; aqui, o par equivalente sem
  reserva (caminho da foto em uso, com o conflito de interesse; depois da assinatura, `private.photo_views`).
- **`public.reapprove_receipt(p_actor, p_session_id, p_id, p_decisao, p_itens, p_pagina, p_justificativa)`** (só
  **gestão**), `aprovar` ou `corrigir` (só para menos), tudo ou nada:
  - justificativa de 10 a 200 caracteres, guardada em `private.receipt_reavaliacoes` (uma por cupom, fora da
    auditoria, como a da S-14), com quem e quando recusou e o motivo interno de antes;
  - travas na ordem da moderação (trava consultiva das faixas, perfil, cupom);
  - o cupom `reprovado` (senão `receipt_not_rejected`); sem reenvio dele (`receipt_resubmitted`); a chave sem outro cupom
    que a prenda (`key_in_use`);
  - conflito de interesse (`decidir`); a foto vista por quem reavalia nos últimos 30 minutos (`photo_not_viewed`);
    conta ativa (`owner_restricted`; a conta sinalizada não é aprovada) e não impedida (`owner_impeded`); a página
    oficial `confere` quando obrigatória (`page_pending`);
  - `rejection_reason_id` nulo, `bloqueia_chave` verdadeiro e `private.aprovar_cupom` (o mesmo crédito da moderação:
    teto de 200, faixas concedidas na hora, o aviso de aprovação e `cupom_aprovado`); audita `cupom_reavaliado`.
- `telas_do_papel`: `participantes` para auditor e gestão. As ações novas entram em `private.audit_chaves`.
- **Acréscimos da implementação e da revisão (28/11, para confirmar no PR, P-354):**
  - o motivo interno só existe no recusado (CHECK): a devolução (S-14, remendo de `private.devolver`) e a reavaliação o
    apagam; o de antes fica na auditoria e em `receipt_reavaliacoes`;
  - a reavaliação também respeita o teto de decisões por hora e pede "confere" quando a recusa registrou a página como
    "diverge";
  - **toda** abertura da pessoa vai para a auditoria (`participante_consultado` com `{pagina}`), não só a primeira
    página (um cursor forjado não abre sem registro);
  - abrir a pessoa também barra o conflito de interesse (`private.barrar_conflito_pessoa`, com alerta à gestão);
  - o histórico do cupom não traz as linhas de alerta (conflito de interesse de um colega, teto de decisões), que
    continuam na tela Auditoria;
  - do dono anonimizado (exclusão pelo titular), o cupom abre sem foto e o passo da foto é recusado (P-360);
  - o banco devolve `pode_reavaliar`, `pode_devolver` e `pagina.exigida_na_reavaliacao` com as condições de quem
    executa, e a tela e a CLI só oferecem o que o banco aceitaria;
  - o `eu` do painel ignora tela que o site não conhece (um rollback do site depois do `aplicar` não derruba o painel).

## Núcleo, CLI e telas

- Núcleo (`moderacao/`): `participantes.listar` (limite por pessoa da equipe), `participantes.ver`,
  `participantes.cupom`, `participantes.foto` (URL de 60 s), `participantes.reavaliar`; `moderacao.decidir` com
  `reprovar` exige o motivo interno e chama `reject_receipt`; a máscara do CPF vira compartilhada. `TELAS` ganha
  `participantes` **antes** do `aplicar` (o deploy vem primeiro).
- CLI: `participantes listar [--busca] [--cursor]`, `participantes ver --id`, `participantes cupom --protocolo`,
  `participantes foto --protocolo`, `participantes reavaliar --protocolo --decisao [--itens] [--pagina]
  --justificativa`; `moderacao decidir --decisao reprovar --motivo <código>`. Nunca imprime CPF completo, URL nem
  caminho de foto. O roteiro 4 recusa com motivo, consulta pela planilha e reavalia (a gestão aprova).
- Site (visual das telas de gestão do colega, `px()`):
  - menu **Participantes**;
  - `/admin/participantes`: a planilha (busca por Server Action, "Carregar mais" no cliente) e o atalho do protocolo;
  - `/admin/participantes/[id]`: a pessoa e a tabela de cupons;
  - `/admin/participantes/cupom/[protocolo]`: a visualização (foto, itens, histórico, motivo interno); para a gestão,
    num cupom recusado, o quadro **Reavaliar** (aprovar ou corrigir, página oficial quando obrigatória, justificativa,
    confirmação: não tem volta) e o "Devolver para correção" da S-14 com o protocolo;
  - moderação: o "Recusar" pede o motivo interno (obrigatório).
- Até o `aplicar`, Participantes responde com erro e o "Recusar" da moderação também (a função nova não existe na
  produção): rodar o `aplicar` logo depois do deploy.

## Aceite (testes vistos falhar antes do código)

pgTAP `056_planilha_de_participantes`: a matriz da `000`; `motivo_interno` fora do GRANT do participante; a busca (com
acento, maiúsculas, `%` e `_`, termo curto), a ordem e o cursor, sem anonimizados, a contagem; papéis (auditor e gestão
sim; logística e leitura não); auditoria de pessoa e de cupom; o cupom em cada situação sem reserva; a foto sem reserva
e com o conflito; `reject_receipt` (motivo obrigatório e válido, grava e audita, o participante não vê); a reavaliação
(só gestão; cada recusa da lista acima; crédito, teto e faixa como na moderação; uma por cupom; corrigir só para menos).
Vitest do núcleo, da CLI e das telas (sem CPF completo nem caminho; o "Reavaliar" só para gestão e recusado).
`telas` nos testes 039, 040 e 052. Roteiro 4 em `--json` no dev depois do `db push`.
