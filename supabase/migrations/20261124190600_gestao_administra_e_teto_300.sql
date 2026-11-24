-- gestao_administra_e_teto_300 (24/11/2026; P-332). Decisões do responsável, com urgência:
--
--   1. O teto de decisões da moderação passa de 90 para 300 por hora. Ele já era por pessoa (`decisoes_na_hora` conta
--      só as decisões de quem decide); só o valor muda. O parâmetro continua só por migração.
--   2. A gestão faz tudo o que o administrador faz: criar, editar, ativar, desativar e apagar as faixas de brinde (e a
--      foto delas), os CPFs impedidos e o canal de atendimento. Até aqui só o auditor com `admin_roles.adm` podia, e a
--      Baly descobriu que a gestão não conseguia ativar as faixas (por isso nenhum brinde foi concedido, P-332).
--      `private.eh_adm` (a única conferência dessas funções no banco) passa a aceitar o papel gestão, com as mesmas
--      exigências de sessão (aal2, TOTP recente, até 8 h); `staff_me` devolve `adm` verdadeiro para a gestão, para a tela
--      mostrar os botões e as telas de CPFs impedidos e de atendimento.
set lock_timeout = '5s';

update public.settings
   set valor = '300', updated_at = now(),
       descricao = 'Teto de decisões (aprovar, corrigir, reprovar) por pessoa da equipe na última hora (300 desde '
                   '24/11/2026).'
 where chave = 'mod_decisoes_hora';

create or replace function private.eh_adm(p_uid uuid, p_sid uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(private.sessao_valida(p_uid, p_sid)
                  and (private.papel(p_uid, p_sid, 'gestao')
                       or (private.papel(p_uid, p_sid, 'auditor')
                           and exists (select 1 from public.admin_roles r
                                        where r.user_id = p_uid and r.adm and r.papel = 'auditor'
                                          and r.ativado_em is not null and r.revogado_em is null))), false);
$$;
comment on function private.eh_adm(uuid, uuid) is
  'Pode administrar (faixas, CPFs impedidos, canal de atendimento): a gestão ou o auditor com admin_roles.adm, com '
  'papel válido (aal2, TOTP recente, sessão de até 8 h). Gestão desde 24/11/2026.';

create or replace function public.staff_me(p_user_id uuid, p_session_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_r       public.admin_roles;
  v_s       record;
  v_valido  boolean;
  v_adm     boolean;
begin
  if not private.sessao_valida(p_user_id, p_session_id) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select * into v_r from public.admin_roles r where r.user_id = p_user_id;
  if not found or v_r.revogado_em is not null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select s.aal::text as aal, s.created_at into v_s from auth.sessions s where s.id = p_session_id;
  v_valido := private.papel(p_user_id, p_session_id, v_r.papel);
  -- 24/11: a gestão administra como o auditor com a marca (gestao_administra_e_teto_300).
  v_adm := (v_r.adm and v_r.papel = 'auditor') or v_r.papel = 'gestao';
  return jsonb_build_object(
    'nome', v_r.nome,
    'papel', v_r.papel,
    'adm', v_adm,
    'ativado_em', v_r.ativado_em,
    'papel_valido', v_valido,
    'mfa', jsonb_build_object(
      'aal', v_s.aal,
      'fatores', (select count(*) from auth.mfa_factors f
                   where f.user_id = p_user_id and f.factor_type = 'totp' and f.status = 'verified'),
      'totp_em', (select max(c.created_at) from auth.mfa_amr_claims c
                   where c.session_id = p_session_id and c.authentication_method = 'totp')),
    'sessao', jsonb_build_object('criada_em', v_s.created_at, 'expira_em', v_s.created_at + interval '8 hours'),
    'telas', to_jsonb(case when not v_valido then array[]::text[]
                           when v_adm then private.telas_do_papel(v_r.papel) || array['impedidos', 'atendimento']
                           else private.telas_do_papel(v_r.papel) end));
end
$$;
