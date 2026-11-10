-- recusa_unica (10/11/2026, pedido da Baly, decisão do responsável): o auditor só recusa, sem escolher motivo. O painel
-- passa a mandar sempre este motivo genérico em toda recusa: sem reenvio (a chave do cupom fica bloqueada) e sem
-- sinalizar a conta. O participante não vê motivo no histórico; o aviso dele ("Cupom reprovado") leva este texto.
-- Só acrescenta: os quatro motivos antigos ficam como estão (cupons já recusados com eles, CLI e testes), e o painel não
-- os oferece mais. O texto é o mesmo de `TEXTO_DA_RECUSA` em `packages/core/src/moderacao/esquemas.ts`.
insert into public.rejection_reasons (texto, permite_reenvio, sinaliza_conta, ordem)
values ('O cupom não foi aprovado na análise.', false, false, 0)
on conflict (texto) do nothing;
