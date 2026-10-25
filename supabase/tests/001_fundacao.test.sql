-- Fundação: papéis do painel com MFA, trilha de auditoria imutável e configurações.
-- Os testes rodam no banco do projeto, que já tem dados (D28): cada conferência olha só o que este arquivo criou.
-- `at = now()` isola as linhas desta transação, porque `now()` é o instante em que ela começou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(43);

-- Pessoas fictícias: A gestão, B auditor, C leitura, D participante (sem papel), E logística.
-- Sem auditor sênior (DECISOES-DIA-0 R1): o papel saiu na migração d34_infra.
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'gestao@teste.local'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'auditor@teste.local'),
  ('cccccccc-0000-4000-8000-000000000003', 'leitura@teste.local'),
  ('dddddddd-0000-4000-8000-000000000004', 'participante@teste.local'),
  ('eeeeeeee-0000-4000-8000-000000000005', 'logistica@teste.local');

insert into public.admin_roles (user_id, papel, ativado_em) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'gestao', now()),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'auditor', now()),
  ('cccccccc-0000-4000-8000-000000000003', 'leitura', now()),
  ('eeeeeeee-0000-4000-8000-000000000005', 'logistica', now());

-- A RLS confere a sessão viva no banco (private.papel): sessões de teste com tests.sessao(uid, aal, idade, totp).
select set_config('t.s_gestao',      tests.sessao('aaaaaaaa-0000-4000-8000-000000000001', 'aal2', interval '0', true)::text, true);
select set_config('t.s_gestao_aal1', tests.sessao('aaaaaaaa-0000-4000-8000-000000000001', 'aal1', interval '0', false)::text, true);
select set_config('t.s_auditor',     tests.sessao('bbbbbbbb-0000-4000-8000-000000000002', 'aal2', interval '0', true)::text, true);

insert into public.audit_log (acao, entidade) values ('teste', 'teste');

-- =====================================================================================================================
-- Como anônimo
-- =====================================================================================================================
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;

select throws_ok($$ select private.has_role('gestao') $$, '42501', null, 'anon não alcança o schema private');
select throws_ok($$ select * from public.settings $$, '42501', null, 'anon não lê configurações');
select throws_ok($$ select * from public.audit_log $$, '42501', null, 'anon não lê a auditoria');
select throws_ok($$ select * from public.admin_roles $$, '42501', null, 'anon não lê papéis');
select throws_ok($$ select public.set_setting('captcha_ativo', 'false') $$, '42501', null, 'anon não altera configuração');

reset role;

-- =====================================================================================================================
-- Como participante (sem papel), mesmo com MFA e com "papel" forjado no metadata
-- =====================================================================================================================
select set_config('request.jwt.claims',
  '{"sub":"dddddddd-0000-4000-8000-000000000004","role":"authenticated","aal":"aal2","user_metadata":{"papel":"gestao"},"app_metadata":{"papel":"gestao"}}',
  true);
set local role authenticated;

select is(private.has_role('gestao'), false, 'papel no metadata do usuário não vale nada');
select is(private.has_role('auditor'), false, 'participante não é auditor');
select is_empty($$ select 1 from public.settings $$, 'participante não vê configurações');
select is_empty($$ select 1 from public.audit_log $$, 'participante não vê a auditoria');
select is_empty($$ select 1 from public.admin_roles $$, 'participante não vê papéis');
select throws_ok($$ select public.set_setting('captcha_ativo', 'false') $$, '42501', 'forbidden', 'participante não altera configuração');
select throws_ok(
  $$ insert into public.admin_roles (user_id, papel) values ('dddddddd-0000-4000-8000-000000000004', 'gestao') $$,
  '42501', null, 'participante não se dá um papel');
select throws_ok(
  $$ insert into public.audit_log (acao, entidade) values ('forjado', 'teste') $$,
  '42501', null, 'participante não escreve na auditoria');
select throws_ok(
  $$ select private.audit('forjado', 'teste', '1') $$,
  '42501', null, 'participante não chama a função interna de auditoria');

reset role;

-- =====================================================================================================================
-- Como auditor
-- =====================================================================================================================
select set_config('request.jwt.claims', json_build_object('sub', 'bbbbbbbb-0000-4000-8000-000000000002',
  'role', 'authenticated', 'aal', 'aal2', 'session_id', current_setting('t.s_auditor'))::text, true);
set local role authenticated;

select is(private.has_role('auditor'), true, 'auditor com MFA é auditor');
select is(private.has_role('gestao'), false, 'auditor não é gestão');
select is(private.has_role('logistica'), false, 'auditor não é logística');
select results_eq(
  $$ select user_id from public.admin_roles $$,
  $$ values ('bbbbbbbb-0000-4000-8000-000000000002'::uuid) $$,
  'auditor vê só o próprio papel');
select throws_ok(
  $$ update public.admin_roles set papel = 'gestao' where user_id = 'bbbbbbbb-0000-4000-8000-000000000002' $$,
  '42501', null, 'auditor não se promove a gestão');
select throws_ok($$ select public.set_setting('captcha_ativo', 'false') $$, '42501', 'forbidden', 'auditor não altera configuração');
select is_empty($$ select 1 from public.audit_log $$, 'auditor não vê a trilha de auditoria');

reset role;

-- Sem MFA (aal1), o papel não vale.
select set_config('request.jwt.claims',
  '{"sub":"bbbbbbbb-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is(private.has_role('auditor'), false, 'auditor sem MFA não tem papel');
reset role;

-- =====================================================================================================================
-- Sem auditor sênior (R1); leitura e logística
-- =====================================================================================================================
select throws_ok(
  $$ insert into public.admin_roles (user_id, papel) values ('dddddddd-0000-4000-8000-000000000004', 'auditor_senior') $$,
  '23514', null, 'o papel auditor_senior não existe mais');
select is_empty($$ select 1 from public.admin_roles where papel = 'auditor_senior' $$, 'nenhuma conta tem auditor_senior');

select set_config('request.jwt.claims',
  '{"sub":"cccccccc-0000-4000-8000-000000000003","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(private.has_role('gestao'), false, 'leitura não é gestão');
reset role;

select set_config('request.jwt.claims',
  '{"sub":"eeeeeeee-0000-4000-8000-000000000005","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(private.has_role('logistica'), true, 'logística é logística');
select is(private.has_role('auditor'), false, 'logística não é auditor');
reset role;

-- =====================================================================================================================
-- Como gestão
-- =====================================================================================================================
-- Sem MFA: nada (a sessão existe, mas é aal1).
select set_config('request.jwt.claims', json_build_object('sub', 'aaaaaaaa-0000-4000-8000-000000000001',
  'role', 'authenticated', 'aal', 'aal1', 'session_id', current_setting('t.s_gestao_aal1'))::text, true);
set local role authenticated;
select is_empty($$ select 1 from public.settings $$, 'gestão sem MFA não vê configurações');
select throws_ok($$ select public.set_setting('captcha_ativo', 'false') $$, '42501', 'forbidden', 'gestão sem MFA não altera configuração');
reset role;

select set_config('request.jwt.claims', json_build_object('sub', 'aaaaaaaa-0000-4000-8000-000000000001',
  'role', 'authenticated', 'aal', 'aal2', 'session_id', current_setting('t.s_gestao'))::text, true);
set local role authenticated;

-- has_role é pendente de conversão (funções da Fase 1) e mantém a hierarquia até os domínios converterem as funções.
-- private.papel, que a substitui, não tem hierarquia (007_d34_infra).
select is(private.has_role('auditor') and private.has_role('logistica') and private.has_role('leitura'), true,
  'gestão pode tudo nas funções ainda não convertidas');
select is((select count(*) from public.admin_roles where created_at = now()), 4::bigint, 'gestão vê os papéis de todos');
select isnt_empty($$ select 1 from public.audit_log $$, 'gestão vê a trilha de auditoria');
select throws_ok(
  $$ update public.settings set valor = 'false' where chave = 'captcha_ativo' $$,
  '42501', null, 'nem a gestão altera configuração por UPDATE direto');

select lives_ok($$ select public.set_setting('captcha_ativo', 'false') $$, 'gestão desliga o captcha pela função');
select results_eq(
  $$ select valor, updated_by from public.settings where chave = 'captcha_ativo' $$,
  $$ values ('false'::jsonb, 'aaaaaaaa-0000-4000-8000-000000000001'::uuid) $$,
  'o valor novo e quem alterou ficam gravados');
select results_eq(
  $$ select actor, entidade_id, dados from public.audit_log where acao = 'configuracao_alterada' and at = now() $$,
  $$ values ('aaaaaaaa-0000-4000-8000-000000000001'::uuid, 'captcha_ativo', '{"antes": true, "depois": false}'::jsonb) $$,
  'a alteração vai para a auditoria com o antes e o depois');

select throws_ok($$ select public.set_setting('chave_inexistente', 'true') $$, 'P0002', 'setting_not_found', 'chave desconhecida é recusada');
select throws_ok($$ select public.set_setting('captcha_ativo', '"sim"') $$, '22023', 'setting_invalid_type', 'valor de tipo errado é recusado');
select throws_ok($$ select public.set_setting('captcha_ativo', null) $$, '22023', 'setting_invalid_type', 'valor nulo é recusado');

reset role;

-- =====================================================================================================================
-- Trilha imutável e integridade das configurações, mesmo para o dono do banco
-- =====================================================================================================================
select throws_ok($$ update public.audit_log set acao = 'adulterado' $$, '42501', null, 'audit_log recusa UPDATE');
select throws_ok($$ delete from public.audit_log $$, '42501', null, 'audit_log recusa DELETE');
select throws_ok($$ truncate public.audit_log $$, '42501', null, 'audit_log recusa TRUNCATE');
select throws_ok(
  $$ insert into public.settings (chave, valor, tipo, descricao) values ('sonda', '"texto"', 'boolean', 'x') $$,
  '23514', null, 'configuração com valor fora do tipo declarado é recusada pelo banco');

select * from finish();
rollback;
