-- Ajustes da D34 (Dia 2 do sprint): políticas de leitura no formato que o Performance Advisor aceita (P-045), papel
-- conferido pelo servidor com o motivo da recusa (P-025) e os jobs de limpeza no pg_cron (P-017).
-- As sobras da SEFAZ (P-046) saíram na cupom_v2. Migração aplicada é imutável: a d34_infra não é editada.

-- =====================================================================================================================
-- 1. P-045: session_id lido de `(select auth.jwt())`, avaliado uma vez por consulta (lint 0003)
-- =====================================================================================================================
alter policy admin_roles_select on public.admin_roles
  using ((select auth.uid()) = user_id
         or (select private.papel((select auth.uid()), ((select auth.jwt()) ->> 'session_id')::uuid, 'gestao')));
alter policy audit_log_select_gestao on public.audit_log
  using ((select private.papel((select auth.uid()), ((select auth.jwt()) ->> 'session_id')::uuid, 'gestao')));
alter policy settings_select_gestao on public.settings
  using ((select private.papel((select auth.uid()), ((select auth.jwt()) ->> 'session_id')::uuid, 'gestao')));
alter policy lgpd_requests_select on public.lgpd_requests
  using ((select auth.uid()) = user_id
         or (select private.papel((select auth.uid()), ((select auth.jwt()) ->> 'session_id')::uuid, 'gestao')));
alter policy product_points_history_select on public.product_points_history
  using ((select private.papel((select auth.uid()), ((select auth.jwt()) ->> 'session_id')::uuid, 'gestao')));

-- =====================================================================================================================
-- 2. P-025: papel da equipe conferido pelo servidor (o `conferirPapel` do serviço), com o motivo da recusa
-- =====================================================================================================================
-- A decisão é sempre de private.papel (a mesma função da RLS). O resto só escolhe o motivo, para a tela mandar a
-- pessoa ao lugar certo: forbidden (sem o papel), not_authenticated (sessão encerrada ou alheia),
-- staff_session_expired (sessão da equipe com mais de 8 h) e mfa_required (aal1, TOTP antigo ou fator não verificado).
create function public.papel_srv(p_user_id uuid, p_session_id uuid, p_papeis text[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_papeis is null or cardinality(p_papeis) = 0 or array_position(p_papeis, null) is not null
     or not (p_papeis <@ array['auditor', 'logistica', 'gestao', 'leitura']::text[]) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if private.papel(p_user_id, p_session_id, variadic p_papeis) then
    return jsonb_build_object('ok', true);
  end if;

  if not exists (select 1 from public.admin_roles r
                  where r.user_id = p_user_id and r.papel = any (p_papeis)
                    and r.ativado_em is not null and r.revogado_em is null) then
    return jsonb_build_object('ok', false, 'motivo', 'forbidden');
  end if;
  if not exists (select 1 from auth.sessions s
                  where s.id = p_session_id and s.user_id = p_user_id and (s.not_after is null or s.not_after > now())) then
    return jsonb_build_object('ok', false, 'motivo', 'not_authenticated');
  end if;
  if not private.sessao_valida(p_user_id, p_session_id) then
    return jsonb_build_object('ok', false, 'motivo', 'staff_session_expired');
  end if;
  return jsonb_build_object('ok', false, 'motivo', 'mfa_required');
end
$$;
-- Lê auth.sessions: security definer com dono postgres, como private.sessao_valida e private.papel.
alter function public.papel_srv(uuid, uuid, text[]) owner to postgres;
revoke execute on function public.papel_srv(uuid, uuid, text[]) from public, anon, authenticated;
grant execute on function public.papel_srv(uuid, uuid, text[]) to service_role;
comment on function public.papel_srv(uuid, uuid, text[]) is
  'D34 (S-02): {ok} quando private.papel aceita; senão {ok: false, motivo} (forbidden, not_authenticated, '
  'staff_session_expired ou mfa_required). Só o servidor executa.';

-- =====================================================================================================================
-- 3. P-017: pg_cron e os jobs de limpeza. O pg_cron agenda em UTC; as regras "por dia" seguem no fuso de São Paulo.
-- =====================================================================================================================
create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

-- Cadastros pendentes vencidos há mais de 1 dia: os dados pessoais cifrados não ficam guardados à toa. O dia de folga
-- mantém a resposta "cadastro expirado" para quem confirmar logo depois do prazo. O usuário do Auth é apagado pelo
-- job do serviço (`job limpar-pendentes`, S-01), pela API de administração, nunca por SQL.
create function private.limpar_pendentes_vencidos(p_limite integer)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_total integer;
begin
  delete from private.cadastros_pendentes c
   where c.user_id in (select x.user_id
                         from private.cadastros_pendentes x
                        where x.expira_em < now() - interval '1 day'
                        order by x.expira_em
                        limit least(greatest(coalesce(p_limite, 1000), 1), 10000)
                          for update skip locked);
  get diagnostics v_total = row_count;
  return v_total;
end
$$;
comment on function private.limpar_pendentes_vencidos(integer) is
  'Job (pg_cron, diário): apaga cadastros pendentes vencidos há mais de 1 dia, em lotes. Não toca em auth.users.';

-- Uploads parados: emitidos e vencidos há mais de 1 h, ou em processamento há mais de 1 h (o serviço caiu no meio).
-- Os arquivos no Storage são apagados pela API do Storage (job do serviço), nunca por delete em storage.objects.
create function private.expirar_uploads(p_limite integer)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_limite        integer := least(greatest(coalesce(p_limite, 1000), 1), 10000);
  v_vencidos      integer;
  v_interrompidos integer;
begin
  update private.uploads_emitidos u
     set status = 'recusado', motivo = 'upload_expired', processado_em = now()
   where u.id in (select x.id
                    from private.uploads_emitidos x
                   where x.status = 'emitido' and x.expira_em < now() - interval '1 hour'
                   order by x.emitido_em
                   limit v_limite
                     for update skip locked);
  get diagnostics v_vencidos = row_count;

  update private.uploads_emitidos u
     set status = 'recusado', motivo = 'processamento_interrompido', processado_em = now()
   where u.id in (select x.id
                    from private.uploads_emitidos x
                   where x.status = 'processando' and coalesce(x.processando_em, x.emitido_em) < now() - interval '1 hour'
                   order by x.emitido_em
                   limit v_limite
                     for update skip locked);
  get diagnostics v_interrompidos = row_count;
  return jsonb_build_object('vencidos', v_vencidos, 'interrompidos', v_interrompidos);
end
$$;
comment on function private.expirar_uploads(integer) is
  'Job (pg_cron, a cada 15 min): uploads vencidos ou com processamento parado há mais de 1 h viram recusados.';

-- Agendamentos (UTC). Com o mesmo nome, cron.schedule atualiza o job em vez de duplicar.
select cron.schedule('baly_limpar_contadores', '7 * * * *', 'select public.limpar_contadores_srv(10000)');
select cron.schedule('baly_limpar_pendentes', '20 6 * * *', 'select private.limpar_pendentes_vencidos(1000)');
select cron.schedule('baly_expirar_uploads', '*/15 * * * *', 'select private.expirar_uploads(1000)');
