-- recusa_unica (10/11/2026, pedido da Baly): o auditor só recusa, sem escolher motivo. Um motivo genérico, sem reenvio e
-- sem sinalizar a conta, que o painel manda em toda recusa; o texto é o do aviso ao participante. Os motivos antigos
-- continuam como estavam (cupons já recusados com eles, CLI e testes).
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

select is((select count(*)::integer from public.rejection_reasons where texto = 'O cupom não foi aprovado na análise.'),
  1, 'o motivo genérico da recusa existe, uma vez');
select results_eq(
  $$ select permite_reenvio, sinaliza_conta, ativo from public.rejection_reasons
      where texto = 'O cupom não foi aprovado na análise.' $$,
  $$ values (false, false, true) $$,
  'sem reenvio (a chave fica bloqueada), sem sinalizar a conta, ativo');
select is((select ordem from public.rejection_reasons where texto = 'O cupom não foi aprovado na análise.'), 0,
  'o primeiro da lista dos motivos ativos');
select results_eq(
  $$ select permite_reenvio, sinaliza_conta, ativo from public.rejection_reasons
      where texto in ('Foto ilegível: envie uma nova foto com o cupom inteiro.',
                      'Suspeita de fraude: imagem repetida ou adulterada.')
      order by ordem $$,
  $$ values (true, false, true), (false, true, true) $$,
  'os motivos antigos não mudam (os cupons já recusados com eles continuam como estavam)');
select ok(not has_column_privilege('authenticated', 'public.rejection_reasons', 'sinaliza_conta', 'select'),
  'o participante continua sem ver se o motivo sinaliza a conta');

select * from finish();
rollback;
