# S-23 · A tela do cupom para o participante e o "Ver mais" do aviso de recusa (P-347, P-348; 27/11/2026)

**Problema:** um participante teve o cupom devolvido para correção, corrigiu e depois recebeu no sino "Cupom
reprovado: O cupom não foi aprovado na análise." sem saber qual cupom era. Desde a `recusa_unica` (10/11) o aviso de
recusa leva só o texto genérico e é o único aviso de cupom sem o protocolo (recebido, aprovado e devolvido citam
`C-<id>`). O participante também não tem onde ver o cupom: o Histórico mostra só a linha com "Recusado".

## Decisões do responsável (27/11)

1. Uma tela nova com tudo do cupom do participante, aberta pelo **"Ver mais"** do aviso "Cupom reprovado" no sino.
2. A tela mostra a foto que ele enviou, por um link de poucos segundos, como o do auditor.
3. Os avisos de recusa **já existentes** também ganham o protocolo e o "Ver mais", sem voltar a "não lido".
4. O motivo real da recusa continua sem aparecer para o participante (a S-24 cria o motivo interno, só da equipe).

Também (do agente, sem regra nova): a linha do cupom recusado no Histórico ganha o mesmo "Ver mais", para quem já
apagou ou perdeu o aviso; a tela serve a qualquer cupom do próprio participante, mas só os recusados têm o link.

## Banco (migração `cupom_do_participante`)

- **`notifications.receipt_id`** (`bigint`, nulo, `references public.receipts (id) on delete cascade`, com índice): o
  cupom do aviso. A tabela já tem `grant select` inteiro ao `authenticated` com RLS do dono: a coluna entra nele (o
  participante só vê os próprios avisos). O `link` continua só para o rastreio (https externo, S-16).
- **`private.notify_cupom(p_user_id, p_tipo, p_titulo, p_texto, p_receipt_id)`**: como `private.notify`, com o cupom.
  Nome novo e sem `default` (um *overload* de `notify` deixaria ambíguas as chamadas de 4 argumentos).
- **`private.texto_da_recusa(p_id, p_motivo)`** (`immutable`): com o motivo genérico, `O cupom C-<id> não foi aprovado
  na análise.`; com um motivo antigo (anteriores a 10/11), `Cupom C-<id>: <motivo>` (mantém a instrução que ele trazia,
  como "envie uma nova foto").
- **`review_receipt`** (remendo por `pg_get_functiondef` + troca exatamente uma vez): o aviso de recusa passa a ser
  `notify_cupom(v_dono, 'cupom_reprovado', 'Cupom reprovado', private.texto_da_recusa(p_id, v_motivo.texto), p_id)`.
- **`notifications_list`** (remendo): cada aviso traz `cupom` (`'C-' || receipt_id` ou nulo).
- **Os avisos antigos:** `private.ligar_avisos_de_recusa()` (chamada pela migração e testada no pgTAP) liga cada aviso
  `cupom_reprovado` sem cupom ao cupom pela auditoria da mesma transação: `audit_log` com `acao = 'cupom_reprovado'`,
  `entidade = 'receipts'` e `at = n.created_at`, o cupom `entidade_id` do mesmo `user_id`, **exatamente um** casamento
  (senão o aviso fica como está). Grava o `receipt_id` e troca o texto por `texto_da_recusa(id, texto)`; `lida` não
  muda. Idempotente (só avisos com `receipt_id` nulo). Não usa `receipts.reviewed_at` (a devolução o zera). Roda sobre
  dados reais na produção: decisão 3 do responsável.
- **Acréscimos da revisão (28/11, P-351):** `historico_cupons` devolve `ver_mais` (só no recusado), e o "Ver mais" do
  Histórico depende dele: antes do `aplicar`, a linha fica como hoje. O gatilho `notifications_recusa_em_curso`
  (`private.ligar_recusa_em_curso`, BEFORE INSERT, só no aviso `cupom_reprovado` sem cupom) liga ao cupom a recusa que
  ainda corria com a definição antiga durante o `aplicar` (o único cupom do dono recusado na mesma transação); sai
  numa contração depois do `aplicar` (P-353).
- **`public.receipt_for_owner(p_user_id, p_session_id, p_id)`** (`stable`, só `service_role`): o cupom do próprio
  participante (`sessao_valida`; de outro dono ou inexistente → `receipt_not_found`, sem distinguir). Devolve o
  protocolo, a situação, a nota (loja ou CNPJ, UF, emissão, série e número, da chave), enviado em, decidido em, os
  pontos (declarados, aprovados e creditados), `corrigido`, os itens (nome, embalagem, qtd, qtd aprovada, pontos), o
  `motivo` que o participante já recebia no aviso (`rejection_reasons.texto`), a devolução (texto do motivo, devolvido
  em, corrigido em, `pode_corrigir`), `pode_reenviar` (as mesmas regras do histórico) e o **caminho da foto em uso**
  (`ordem` não nula). O caminho só vai ao servidor: o núcleo assina a URL e o descarta. Nunca devolve sinais, risco,
  página oficial, quem decidiu nem o motivo interno da S-24.

## Núcleo, CLI e telas

- Núcleo: `leituras.cupom` (entrada `{protocolo}` no formato `C-<id>`; saída sem caminho, com `foto_url` de 60 s
  assinada pelo `criarAssinadorDeFotos` ou nula se a assinatura falhar; limite por participante;
  `registrarAcesso`). Os avisos ganham `cupom` (protocolo ou nulo; o esquema aceita a falta do campo até o `aplicar`).
- CLI: `cupom ver --protocolo C-123 [--json]` (sessão do participante; nunca imprime a URL nem o caminho da foto,
  só se ela existe). O roteiro 4 (reprovação) confere o aviso com o protocolo e o cupom, e a tela sem dado da equipe.
- Site:
  - **Sino:** no aviso com `cupom`, um link interno **"Ver mais"** para `/app/historico/cupom/C-<id>` (o "Acompanhar
    entrega" do rastreio continua igual).
  - **Histórico:** a linha do cupom recusado ganha "Ver mais" para a mesma tela.
  - **Tela nova** `/app/historico/cupom/[protocolo]` (acende "Histórico" na navegação), no visual do colega
    (`cx()`, `colega.module.css`): cabeçalho com o protocolo e a situação; a nota e as datas; os itens e os pontos; no
    recusado, o texto do aviso e o caminho do atendimento (`suporte_url`, se houver); no devolvido, o motivo e "Corrigir
    cupom"; no recusado com reenvio, "Enviar nova foto"; a foto (`<img referrerPolicy="no-referrer">`); "Voltar ao
    histórico". Cupom que não é dele: a mesma mensagem de não encontrado. Textos novos em `mensagens`, para aprovação.
- Até o `aplicar`, o sino e o histórico ficam como hoje (sem `cupom`, sem link) e a tela nova responde "não
  encontrado": o deploy pode vir antes.

## Aceite (testes vistos falhar antes do código)

pgTAP `055_cupom_do_participante`: a matriz da `000` (funções novas só `service_role`; `notify_cupom` e
`texto_da_recusa` no `private`); `texto_da_recusa` nos dois casos; a recusa grava o aviso com `receipt_id` e o
protocolo; `notifications_list` devolve `cupom`; `ligar_avisos_de_recusa` liga o aviso antigo certo, deixa intacto o
que não casa (ou casa com dois), não mexe em `lida` e é idempotente; `receipt_for_owner` do dono, de outro dono e
inexistente, só a foto em uso e nada de dado da equipe; o gatilho da recusa em curso e o `ver_mais`. Os testes 005 e 013
passam a esperar o texto com o protocolo.
Vitest: o serviço (assina e descarta o caminho; falha da assinatura → `foto_url` nula; protocolo inválido), os avisos
com e sem `cupom`, o comando da CLI (não imprime URL nem caminho), o Sino com "Ver mais", a linha do Histórico e a tela
(cada situação, sem motivo interno, não encontrado). Roteiro 4 em `--json` no dev depois do `db push`.
