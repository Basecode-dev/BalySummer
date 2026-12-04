-- cpf_na_logistica (04/12/2026, P-393; decisão do responsável a pedido da logística da Baly): a NF-e e a DACE do envio
-- exigem o CPF do destinatário (LGPD art. 7º, II, obrigação fiscal). O detalhe de Entregas
-- (`redemption_detail_logistics`) e a planilha (`logistics_sheet`) passam a devolver a cifra do CPF do participante
-- (`participante.cpf_enc`); o serviço decifra com a AAD da linha (`profiles.cpf_enc:<id>`), como na conferência.
-- Nada muda em quem executa (só `service_role`, só a logística), no teto de endereços, na auditoria nem no alerta à
-- gestão de cada planilha.

-- Troca um trecho da definição vigente de uma função, conferindo que ele aparece exatamente uma vez. Só desta migração.
create function private.p393_trocar(p_funcao regprocedure, p_de text, p_para text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_def text := pg_get_functiondef(p_funcao);
  v_n   integer := (char_length(v_def) - char_length(replace(v_def, p_de, ''))) / char_length(p_de);
begin
  if v_n <> 1 then
    raise exception 'cpf_na_logistica: % tem % ocorrência(s) do trecho (esperada 1): %', p_funcao, v_n, left(p_de, 80);
  end if;
  execute replace(v_def, p_de, p_para);
end
$$;

-- 1. O detalhe de Entregas
select private.p393_trocar('public.redemption_detail_logistics(uuid, uuid, bigint, bigint, integer)'::regprocedure,
  $t$'participante', jsonb_build_object('id', p.id, 'nome', p.nome),$t$,
  $t$'participante', jsonb_build_object('id', p.id, 'nome', p.nome, 'cpf_enc', p.cpf_enc),$t$);

-- 2. A planilha
select private.p393_trocar('public.logistics_sheet(uuid, uuid)'::regprocedure,
  $t$'participante', jsonb_build_object('id', x.user_id, 'nome', x.nome, 'email', x.email),$t$,
  $t$'participante', jsonb_build_object('id', x.user_id, 'nome', x.nome, 'email', x.email, 'cpf_enc', x.cpf_enc),$t$);
select private.p393_trocar('public.logistics_sheet(uuid, uuid)'::regprocedure,
  $t$m.nome as escolhido, p.nome, u.email::text as email,$t$,
  $t$m.nome as escolhido, p.nome, p.cpf_enc, u.email::text as email,$t$);

drop function private.p393_trocar(regprocedure, text, text);

comment on function public.logistics_sheet(uuid, uuid) is
  'S-19: a planilha da logística (os brindes a enviar, até 5.000; com a cifra do CPF desde 04/12, P-393); 5 por hora; '
  'alerta à gestão a cada uma.';

-- O `create or replace` do trecho mantém os GRANTs; conferido de novo, por segurança.
revoke execute on function public.redemption_detail_logistics(uuid, uuid, bigint, bigint, integer)
  from public, anon, authenticated;
grant execute on function public.redemption_detail_logistics(uuid, uuid, bigint, bigint, integer) to service_role;
revoke execute on function public.logistics_sheet(uuid, uuid) from public, anon, authenticated;
grant execute on function public.logistics_sheet(uuid, uuid) to service_role;
