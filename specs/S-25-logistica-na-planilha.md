# S-25 · A logística na planilha de participantes (P-361; 28/11/2026)

**Problema:** a Baly pediu que a logística também tenha o caminho planilha → pessoa → cupom da S-24, porque "a
logística também é o SAC". Hoje a logística só tem Auditar resgates, Entregas, Resumo e Estoque; as cinco leituras da
planilha aceitam só auditor e gestão.

## Decisões do responsável (28/11)

1. A logística vê a **foto** do cupom (a URL de 60 s, com a vista registrada em `private.photo_views`).
2. A logística vê o **motivo interno** da recusa. O participante continua vendo só o texto genérico.
3. A logística vê os **sinais e o risco** do antifraude. O agente recomendou não mostrar (necessidade, LGPD art. 6º,
   III, e o risco de ensinar a burlar o antifraude); o responsável decidiu que sim.

Ou seja: a logística vê a planilha, a pessoa e o cupom **exatamente como o auditor**, só para consultar. Recusar
(auditor e gestão), reavaliar e devolver para correção (só gestão) e a moderação não mudam. Valem as proteções da S-24:
cada abertura de pessoa e de cupom na auditoria, o CPF sempre mascarado, o conflito de interesse barrado com alerta à
gestão e os limites por hora da equipe.

## Banco (migração `logistica_na_planilha`)

- `private.telas_do_papel('logistica')`: `participantes` logo depois de `conferencia` (Auditar resgates continua a tela
  de entrada).
- `participants_list`, `participant_for_staff`, `receipt_for_staff`, `receipt_photo_path_for_staff` e
  `receipt_photo_view_for_staff`: `private.papel(…, 'auditor', 'logistica', 'gestao')`, pela troca do trecho na
  definição vigente (conferindo que aparece uma vez só, como na S-24). Nada mais muda nelas.

## Núcleo, CLI e telas

- `participantes.listar`, `ver`, `cupom` e `foto` aceitam `logistica` (os mesmos limites por pessoa da equipe);
  `participantes.reavaliar` continua só da gestão.
- As telas já mostram Reavaliar e Devolver só para a gestão (`admin eu`); nada muda nelas além do menu, que vem do banco.
- Ordem de subida: **o deploy antes do `aplicar`**. Até o `aplicar`, o menu da logística fica como hoje (vem do banco).
  Com o `aplicar` antes, o menu mostraria Participantes à logística e o núcleo antigo responderia `sem_permissao`
  (nenhum dado sai, mas a tela quebra).

## Aceite (testes vistos falhar antes do código)

pgTAP: na 056, a logística passa a ver a planilha, a pessoa (com a abertura na auditoria), o cupom igual ao do auditor
(com a abertura na auditoria) e a foto (o caminho e a vista); a leitura continua recusada em todas (a vista também); a
logística continua sem recusar, sem reavaliar e sem devolver, e a definição das funções confere que ela entrou só nas
cinco leituras. As telas da logística na 039, na 040 e na 052. Vitest do núcleo (os papéis de cada serviço e as telas
da logística), da tela do cupom (a logística sem Reavaliar nem Devolver) e do roteiro 4, que ganha a logística de
teste. Roteiro 4 em `--json` no dev depois do `db push`.

**Pendência do responsável (P-362):** registrar no inventário de dados (LGPD) a nova finalidade de acesso da logística
(SAC).
