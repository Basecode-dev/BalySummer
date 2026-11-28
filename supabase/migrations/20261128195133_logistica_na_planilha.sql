-- logistica_na_planilha (S-25, P-361, 28/11/2026; decisão do responsável, a pedido da Baly: "a logística também é o
-- SAC"): o papel `logistica` passa a usar a planilha de participantes da S-24 (planilha → pessoa → cupom), só para
-- consultar, com o mesmo conteúdo que o auditor vê: a foto, o motivo interno da recusa, os sinais e o risco do
-- antifraude (decisões 1 a 3 do responsável; a 3 contra a recomendação do agente, registrada na P-361). Recusar
-- (auditor e gestão), reavaliar e devolver para correção (só gestão) e a moderação não mudam. O resto da S-24 vale
-- igual para a logística: cada abertura de pessoa e de cupom na auditoria, a foto vista em `private.photo_views`, o
-- conflito de interesse barrado com alerta à gestão.
--
-- Só trechos das definições vigentes, pela troca do texto conferindo que o trecho aparece exatamente uma vez (como a
-- planilha_de_participantes): o papel nas cinco funções de leitura da planilha e a tela na `telas_do_papel`. O
-- `create or replace` da troca mantém os GRANTs (só `service_role`), o dono, o `security definer` e o `search_path`.
set lock_timeout = '5s';

-- Troca um trecho da definição vigente de uma função, conferindo que ele aparece exatamente uma vez. Só desta migração.
create function private.s25_trocar(p_funcao regprocedure, p_de text, p_para text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_def text := pg_get_functiondef(p_funcao);
  v_n   integer := (char_length(v_def) - char_length(replace(v_def, p_de, ''))) / char_length(p_de);
begin
  if v_n <> 1 then
    raise exception 'logistica_na_planilha: % tem % ocorrência(s) do trecho (esperada 1): %', p_funcao, v_n,
      left(p_de, 80);
  end if;
  execute replace(v_def, p_de, p_para);
end
$$;

-- A tela Participantes no menu da logística, logo depois de Auditar resgates (`conferencia`, que continua a tela de
-- entrada dela).
select private.s25_trocar('private.telas_do_papel(text)'::regprocedure,
  $t$when 'logistica' then array['conferencia', 'resgates', 'resumo', 'estoque']$t$,
  $t$when 'logistica' then array['conferencia', 'participantes', 'resgates', 'resumo', 'estoque']$t$);

-- As cinco leituras da planilha aceitam a logística. `reject_receipt` e `reapprove_receipt` ficam como estão.
select private.s25_trocar(f,
  $t$private.papel(p_actor, p_session_id, 'auditor', 'gestao')$t$,
  $t$private.papel(p_actor, p_session_id, 'auditor', 'logistica', 'gestao')$t$)
  from unnest(array[
    'public.participants_list(uuid, uuid, text, text, uuid, integer)',
    'public.participant_for_staff(uuid, uuid, uuid, timestamptz, bigint, integer)',
    'public.receipt_for_staff(uuid, uuid, bigint)',
    'public.receipt_photo_path_for_staff(uuid, uuid, bigint, uuid)',
    'public.receipt_photo_view_for_staff(uuid, uuid, bigint, uuid)'
  ]::regprocedure[]) as f;

drop function private.s25_trocar(regprocedure, text, text);
