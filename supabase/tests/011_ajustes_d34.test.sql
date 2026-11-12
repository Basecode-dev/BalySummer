-- ajustes_d34: políticas de leitura no formato que o Performance Advisor aceita (P-045), papel conferido pelo servidor
-- com o motivo da recusa (P-025) e os jobs de limpeza no pg_cron (P-017).
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

-- =====================================================================================================================
-- P-045: `((select auth.jwt()) ->> 'session_id')::uuid` nas 5 políticas da d34_infra
-- =====================================================================================================================
select is(
  (select count(*) from pg_policies p
    where p.schemaname = 'public'
      and p.policyname in ('admin_roles_select', 'audit_log_select_gestao', 'settings_select_gestao', 'lgpd_requests_select',
                           'product_points_history_select')
      and p.qual ~ '\( SELECT auth\.jwt\(\) AS jwt\) ->> ''session_id''::text\)\)::uuid'),
  5::bigint, 'as 5 políticas leem o session_id de (select auth.jwt()), avaliado uma vez por consulta');
select is_empty(
  $$ select p.policyname from pg_policies p
      where p.schemaname = 'public' and p.qual ~ 'SELECT \(+auth\.jwt\(\) ->>' $$,
  'nenhuma política lê o JWT na forma antiga (select (auth.jwt() ->> …)), que o Advisor acusa');

-- =====================================================================================================================
-- P-025: papel_srv (o conferirPapel da frente A)
-- =====================================================================================================================
-- G gestão, A auditor, A3 auditor com fator desverificado, X revogado, N convidado sem ativação, P participante.
insert into auth.users (id, email) values
  ('71000000-0000-4000-8000-000000000001', 'aj-gestao@teste.local'),
  ('71000000-0000-4000-8000-000000000002', 'aj-auditor@teste.local'),
  ('71000000-0000-4000-8000-000000000003', 'aj-auditor3@teste.local'),
  ('71000000-0000-4000-8000-000000000007', 'aj-revogado@teste.local'),
  ('71000000-0000-4000-8000-000000000008', 'aj-convidado@teste.local'),
  ('71000000-0000-4000-8000-000000000006', 'aj-participante@teste.local');
insert into public.admin_roles (user_id, papel, nome, origem, ativado_em, revogado_em, convite_expira_em) values
  ('71000000-0000-4000-8000-000000000001', 'gestao',  'Gestão Teste',    'teste', now(), null,  null),
  ('71000000-0000-4000-8000-000000000002', 'auditor', 'Auditor Teste',   'teste', now(), null,  null),
  ('71000000-0000-4000-8000-000000000003', 'auditor', 'Auditor Três',    'teste', now(), null,  null),
  ('71000000-0000-4000-8000-000000000007', 'auditor', 'Revogado Teste',  'teste', now(), now(), null),
  ('71000000-0000-4000-8000-000000000008', 'auditor', 'Convidado Teste', 'teste', null,  null,  now() + interval '1 day');
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, origem) values
  ('71000000-0000-4000-8000-000000000006', 'Paula Teste', encode(extensions.digest('aj-participante', 'sha256'), 'hex'),
   'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'teste');

select set_config('t.s_g',         tests.sessao('71000000-0000-4000-8000-000000000001', 'aal2', interval '1 hour', true)::text, true);
select set_config('t.s_a',         tests.sessao('71000000-0000-4000-8000-000000000002', 'aal2', interval '0', true)::text, true);
select set_config('t.s_a_aal1',    tests.sessao('71000000-0000-4000-8000-000000000002', 'aal1', interval '0', false)::text, true);
select set_config('t.s_a_velha',   tests.sessao('71000000-0000-4000-8000-000000000002', 'aal2', interval '8 hours 1 minute', true)::text, true);
select set_config('t.s_a_totp',    tests.sessao('71000000-0000-4000-8000-000000000002', 'aal2', interval '0', true)::text, true);
select set_config('t.s_a_fim',     tests.sessao('71000000-0000-4000-8000-000000000002', 'aal2', interval '0', true)::text, true);
select set_config('t.s_a3',        tests.sessao('71000000-0000-4000-8000-000000000003', 'aal2', interval '0', true)::text, true);
select set_config('t.s_x',         tests.sessao('71000000-0000-4000-8000-000000000007', 'aal2', interval '0', true)::text, true);
select set_config('t.s_n',         tests.sessao('71000000-0000-4000-8000-000000000008', 'aal2', interval '0', true)::text, true);
select set_config('t.s_p',         tests.sessao('71000000-0000-4000-8000-000000000006', 'aal1', interval '0', false)::text, true);
update auth.mfa_amr_claims set created_at = now() - interval '8 hours 1 minute'
 where session_id = current_setting('t.s_a_totp')::uuid;
delete from auth.sessions where id = current_setting('t.s_a_fim')::uuid;
update auth.mfa_factors set status = 'unverified' where user_id = '71000000-0000-4000-8000-000000000003';

create function pg_temp.papel(p_uid text, p_sessao text, p_papeis text[]) returns jsonb language sql as $$
  select public.papel_srv(p_uid::uuid, current_setting('t.' || p_sessao)::uuid, p_papeis);
$$;

set local role service_role;
select is(public.papel_srv('71000000-0000-4000-8000-000000000001', current_setting('t.s_g')::uuid, array['gestao']),
  '{"ok": true}'::jsonb, 'gestão com sessão viva, aal2 e TOTP recente: papel confirmado');
reset role;
select is(pg_temp.papel('71000000-0000-4000-8000-000000000002', 's_a', array['auditor', 'gestao']), '{"ok": true}'::jsonb,
  'auditor numa ação de auditor ou gestão: confirmado');
select is(pg_temp.papel('71000000-0000-4000-8000-000000000001', 's_g', array['auditor']),
  '{"ok": false, "motivo": "forbidden"}'::jsonb, 'a gestão não audita: sem permissão');
select is(pg_temp.papel('71000000-0000-4000-8000-000000000002', 's_a_aal1', array['auditor']),
  '{"ok": false, "motivo": "mfa_required"}'::jsonb, 'sessão aal1: falta o TOTP');
select is(pg_temp.papel('71000000-0000-4000-8000-000000000002', 's_a_velha', array['auditor']),
  '{"ok": false, "motivo": "staff_session_expired"}'::jsonb, 'sessão da equipe com mais de 8 h: expirada');
select is(pg_temp.papel('71000000-0000-4000-8000-000000000002', 's_a_totp', array['auditor']),
  '{"ok": false, "motivo": "mfa_required"}'::jsonb, 'TOTP de mais de 8 h: pede o código de novo');
select is(pg_temp.papel('71000000-0000-4000-8000-000000000003', 's_a3', array['auditor']),
  '{"ok": false, "motivo": "mfa_required"}'::jsonb, 'fator TOTP que deixou de ser verificado: pede o TOTP');
select is(pg_temp.papel('71000000-0000-4000-8000-000000000002', 's_a_fim', array['auditor']),
  '{"ok": false, "motivo": "not_authenticated"}'::jsonb, 'sessão encerrada: não autenticado');
select is(pg_temp.papel('71000000-0000-4000-8000-000000000002', 's_g', array['auditor']),
  '{"ok": false, "motivo": "not_authenticated"}'::jsonb, 'sessão de outra pessoa: não autenticado');
select is(pg_temp.papel('71000000-0000-4000-8000-000000000007', 's_x', array['auditor']),
  '{"ok": false, "motivo": "forbidden"}'::jsonb, 'papel revogado: sem permissão, na hora');
select is(pg_temp.papel('71000000-0000-4000-8000-000000000008', 's_n', array['auditor']),
  '{"ok": false, "motivo": "forbidden"}'::jsonb, 'convite ainda não ativado: sem permissão');
select is(pg_temp.papel('71000000-0000-4000-8000-000000000006', 's_p', array['auditor', 'logistica', 'gestao', 'leitura']),
  '{"ok": false, "motivo": "forbidden"}'::jsonb, 'participante não tem papel na equipe');
select throws_ok($$ select pg_temp.papel('71000000-0000-4000-8000-000000000001', 's_g', '{}') $$,
  '22023', 'invalid_input', 'lista de papéis vazia é recusada');
select throws_ok($$ select pg_temp.papel('71000000-0000-4000-8000-000000000001', 's_g', array['auditor_senior']) $$,
  '22023', 'invalid_input', 'papel que não existe (auditor sênior saiu) é recusado');
select is_empty(
  $$ select u.uid, s.nome
       from (values ('71000000-0000-4000-8000-000000000001'::uuid), ('71000000-0000-4000-8000-000000000002'::uuid),
                    ('71000000-0000-4000-8000-000000000003'::uuid), ('71000000-0000-4000-8000-000000000007'::uuid),
                    ('71000000-0000-4000-8000-000000000008'::uuid), ('71000000-0000-4000-8000-000000000006'::uuid)) as u (uid)
      cross join (values ('s_g'), ('s_a'), ('s_a_aal1'), ('s_a_velha'), ('s_a_totp'), ('s_a_fim'), ('s_a3'), ('s_x'), ('s_n'),
                         ('s_p')) as s (nome)
      cross join (values (array['gestao']), (array['auditor']), (array['logistica', 'leitura'])) as q (papeis)
      where (public.papel_srv(u.uid, current_setting('t.' || s.nome)::uuid, q.papeis) ->> 'ok')::boolean
            is distinct from private.papel(u.uid, current_setting('t.' || s.nome)::uuid, variadic q.papeis) $$,
  'papel_srv decide sempre igual a private.papel (só acrescenta o motivo)');

select set_config('request.jwt.claims', format('{"sub":"71000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2","session_id":"%s"}',
                                               current_setting('t.s_g')), true);
set local role authenticated;
select throws_ok($$ select public.papel_srv('71000000-0000-4000-8000-000000000001', current_setting('t.s_g')::uuid, array['gestao']) $$,
  '42501', null, 'papel_srv é só do servidor: authenticated não executa');
reset role;

-- =====================================================================================================================
-- P-017: pg_cron e os jobs de limpeza (UTC)
-- =====================================================================================================================
select is((select count(*) from pg_extension where extname = 'pg_cron'), 1::bigint, 'pg_cron instalado');
select schema_privs_are('cron', 'anon', array[]::text[], 'anon não entra no schema cron');
select schema_privs_are('cron', 'authenticated', array[]::text[], 'authenticated não entra no schema cron (não agenda nada)');
select results_eq(
  $$ select j.jobname::text, j.schedule::text, j.command::text, j.username::text, j.active
       from cron.job j where j.jobname like 'baly\_%' order by j.jobname $$,
  $$ values ('baly_expirar_uploads',   '*/15 * * * *', 'select private.expirar_uploads(1000)',             'postgres', true),
            ('baly_limpar_contadores', '*/5 * * * *',  'select public.limpar_contadores_srv(25000)',       'postgres', true),
            ('baly_limpar_cron',       '50 6 * * *',   'delete from cron.job_run_details where end_time < now() - interval ''7 days''',
             'postgres', true),
            ('baly_limpar_pendentes',  '20 6 * * *',   'select private.limpar_pendentes_vencidos(1000)',   'postgres', true),
            ('baly_painel',            '* * * * *',    'select private.painel_recalcular()',               'postgres', true),
            ('baly_resumo_noite',      '1 3 * * *',    'select private.resumo_recalcular_noite()',         'postgres', true),
            ('baly_reter_acessos',    '25 * * * *',   'select private.reter_acessos(50000)',              'postgres', true),
            ('baly_reter_emails',      '45 6 * * *',   'select private.email_saida_reter(10000)',          'postgres', true),
            ('baly_reter_uploads',     '40 6 * * *',   'select private.reter_uploads(10000)',              'postgres', true) $$,
  'jobs agendados em UTC: uploads a cada 15 min, contadores a cada 5 min, acessos de 6 meses de hora em hora, pendentes '
  'às 03:20, retenção dos uploads às 03:40 e da fila de e-mails às 03:45, histórico do pg_cron às 03:50 de Brasília, '
  'painel a cada minuto e resumo da madrugada às 00:01 de Brasília (equipe_painel, leituras_participante, '
  'retencao_dados, resgate_confirmado e resumo)');

-- Cadastros pendentes: só os vencidos há mais de 1 dia saem (os dados pessoais cifrados não ficam guardados à toa).
insert into auth.users (id, email, created_at) values
  ('71000000-0000-4000-8000-000000000021', 'aj-pend1@teste.local', now() - interval '3 days'),
  ('71000000-0000-4000-8000-000000000022', 'aj-pend2@teste.local', now() - interval '25 hours'),
  ('71000000-0000-4000-8000-000000000023', 'aj-pend3@teste.local', now());
insert into private.cadastros_pendentes (user_id, email_hash, cpf_hash, dados_enc, marketing, versao_regulamento,
                                         versao_privacidade, versao_marketing, created_at, expira_em) values
  ('71000000-0000-4000-8000-000000000021', repeat('1', 64), repeat('2', 64), 'v1:aXY=:Y2lmcmE=:dGFn', false, '1.0', '1.0', '1.0',
   now() - interval '3 days', now() - interval '2 days'),
  ('71000000-0000-4000-8000-000000000022', repeat('3', 64), repeat('4', 64), 'v1:aXY=:Y2lmcmE=:dGFn', false, '1.0', '1.0', '1.0',
   now() - interval '25 hours', now() - interval '1 hour'),
  ('71000000-0000-4000-8000-000000000023', repeat('5', 64), repeat('6', 64), 'v1:aXY=:Y2lmcmE=:dGFn', false, '1.0', '1.0', '1.0',
   now(), now() + interval '1 day');
select ok(private.limpar_pendentes_vencidos(1000) >= 1, 'a limpeza de pendentes apaga os vencidos há mais de 1 dia');
select results_eq(
  $$ select c.user_id::text from private.cadastros_pendentes c
      where c.user_id in ('71000000-0000-4000-8000-000000000021', '71000000-0000-4000-8000-000000000022',
                          '71000000-0000-4000-8000-000000000023') order by 1 $$,
  $$ values ('71000000-0000-4000-8000-000000000022'), ('71000000-0000-4000-8000-000000000023') $$,
  'fica o vencido há pouco (a tela ainda diz "cadastro expirado") e o válido; o usuário do Auth fica para o job do serviço');
select is((select count(*) from auth.users where id = '71000000-0000-4000-8000-000000000021'), 1::bigint,
  'o banco não apaga usuário do Auth (isso é do serviço, pela API de administração)');

-- Uploads parados: vencidos há mais de 1 h e processamentos interrompidos há mais de 1 h viram recusados.
insert into private.uploads_emitidos (id, user_id, path, status, ip_hash, emitido_em, expira_em, processando_em) values
  ('71000000-0000-4000-8000-0000000000a1', '71000000-0000-4000-8000-000000000006',
   '71000000-0000-4000-8000-000000000006/71000000-0000-4000-8000-0000000000a1.jpg', 'emitido', repeat('e', 64),
   now() - interval '2 hours', now() - interval '115 minutes', null),
  ('71000000-0000-4000-8000-0000000000a2', '71000000-0000-4000-8000-000000000006',
   '71000000-0000-4000-8000-000000000006/71000000-0000-4000-8000-0000000000a2.jpg', 'emitido', repeat('e', 64),
   now() - interval '15 minutes', now() - interval '10 minutes', null),
  ('71000000-0000-4000-8000-0000000000a3', '71000000-0000-4000-8000-000000000006',
   '71000000-0000-4000-8000-000000000006/71000000-0000-4000-8000-0000000000a3.jpg', 'processando', repeat('e', 64),
   now() - interval '3 hours', now() - interval '175 minutes', now() - interval '2 hours'),
  ('71000000-0000-4000-8000-0000000000a4', '71000000-0000-4000-8000-000000000006',
   '71000000-0000-4000-8000-000000000006/71000000-0000-4000-8000-0000000000a4.jpg', 'processando', repeat('e', 64),
   now() - interval '6 minutes', now() - interval '1 minute', now() - interval '5 minutes');
select ok((private.expirar_uploads(1000) ->> 'vencidos')::integer >= 1, 'o job de uploads marca os vencidos');
select results_eq(
  $$ select u.id::text, u.status, u.motivo from private.uploads_emitidos u
      where u.user_id = '71000000-0000-4000-8000-000000000006' order by u.id $$,
  $$ values ('71000000-0000-4000-8000-0000000000a1', 'recusado', 'upload_expired'),
            ('71000000-0000-4000-8000-0000000000a2', 'emitido', null),
            ('71000000-0000-4000-8000-0000000000a3', 'recusado', 'processamento_interrompido'),
            ('71000000-0000-4000-8000-0000000000a4', 'processando', null) $$,
  'vencido há mais de 1 h e processamento parado há mais de 1 h ficam recusados; os recentes ficam como estão');
select is(private.expirar_uploads(1000), '{"vencidos": 0, "interrompidos": 0}'::jsonb,
  'rodar de novo não muda nada (job idempotente)');
select results_eq(
  $$ select p.proname::text collate "default", p.prosecdef from pg_proc p
      where p.oid in ('private.expirar_uploads(integer)'::regprocedure, 'private.limpar_pendentes_vencidos(integer)'::regprocedure)
      order by 1 $$,
  $$ values ('expirar_uploads', false), ('limpar_pendentes_vencidos', false) $$,
  'as funções dos jobs ficam em private, sem security definer (rodam como o dono do agendamento)');

select * from finish();
rollback;
