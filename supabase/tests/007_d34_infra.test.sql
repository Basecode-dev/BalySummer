-- D34, infraestrutura: sessão e papel conferidos no banco, auditoria com ator, papéis sem auditor sênior, celular
-- opcional, impedidos, hook de e-mail que descarta e o auxiliar `tests.sessao()`.
-- Specs S-01 (P2), S-02 (P1 a P5, P8) e S-08; DECISOES-DIA-0 R1, R3 e R5.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(59);

-- Pessoas fictícias: G gestão, A auditor, A3 auditor (fator a desverificar), L logística, R leitura, P participante,
-- X auditor revogado, N auditor convidado (sem ativação).
insert into auth.users (id, email) values
  ('70000000-0000-4000-8000-000000000001', 'd34-gestao@teste.local'),
  ('70000000-0000-4000-8000-000000000002', 'd34-auditor@teste.local'),
  ('70000000-0000-4000-8000-000000000003', 'd34-auditor3@teste.local'),
  ('70000000-0000-4000-8000-000000000004', 'd34-logistica@teste.local'),
  ('70000000-0000-4000-8000-000000000005', 'd34-leitura@teste.local'),
  ('70000000-0000-4000-8000-000000000006', 'd34-participante@teste.local'),
  ('70000000-0000-4000-8000-000000000007', 'd34-revogado@teste.local'),
  ('70000000-0000-4000-8000-000000000008', 'd34-convidado@teste.local'),
  ('70000000-0000-4000-8000-000000000009', 'd34-sem-celular@teste.local');

insert into public.admin_roles (user_id, papel, nome, origem, ativado_em, revogado_em, convite_expira_em) values
  ('70000000-0000-4000-8000-000000000001', 'gestao',    'Gestão Teste',    'teste', now(), null,  null),
  ('70000000-0000-4000-8000-000000000002', 'auditor',   'Auditor Teste',   'teste', now(), null,  null),
  ('70000000-0000-4000-8000-000000000003', 'auditor',   'Auditor Três',    'teste', now(), null,  null),
  ('70000000-0000-4000-8000-000000000004', 'logistica', 'Logística Teste', 'teste', now(), null,  null),
  ('70000000-0000-4000-8000-000000000005', 'leitura',   'Leitura Teste',   'teste', now(), null,  null),
  ('70000000-0000-4000-8000-000000000007', 'auditor',   'Revogado Teste',  'teste', now(), now(), null),
  ('70000000-0000-4000-8000-000000000008', 'auditor',   'Convidado Teste', 'teste', null,  null,  now() + interval '1 day');

insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, telefone_enc, uf, origem) values
  ('70000000-0000-4000-8000-000000000006', 'Paula Teste', repeat('7', 64), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15',
   'v1:aXY=:Y2lmcmE=:dGFn', 'SP', 'teste');

-- Sessões de teste (tests.sessao(uid, aal, criada_ha, totp)), guardadas em variáveis da transação.
select set_config('t.s_g',       tests.sessao('70000000-0000-4000-8000-000000000001', 'aal2', interval '1 hour', true)::text, true);
select set_config('t.s_a',       tests.sessao('70000000-0000-4000-8000-000000000002', 'aal2', interval '0', true)::text, true);
select set_config('t.s_a_aal1',  tests.sessao('70000000-0000-4000-8000-000000000002', 'aal1', interval '0', false)::text, true);
select set_config('t.s_a_velha', tests.sessao('70000000-0000-4000-8000-000000000002', 'aal2', interval '8 hours 1 minute', true)::text, true);
select set_config('t.s_a_quase', tests.sessao('70000000-0000-4000-8000-000000000002', 'aal2', interval '7 hours 59 minutes', true)::text, true);
select set_config('t.s_a_sem_totp', tests.sessao('70000000-0000-4000-8000-000000000002', 'aal2', interval '0', false)::text, true);
select set_config('t.s_a_totp_velho', tests.sessao('70000000-0000-4000-8000-000000000002', 'aal2', interval '0', true)::text, true);
select set_config('t.s_a3',      tests.sessao('70000000-0000-4000-8000-000000000003', 'aal2', interval '0', true)::text, true);
select set_config('t.s_l',       tests.sessao('70000000-0000-4000-8000-000000000004', 'aal2', interval '0', true)::text, true);
select set_config('t.s_r',       tests.sessao('70000000-0000-4000-8000-000000000005', 'aal2', interval '0', true)::text, true);
select set_config('t.s_p',       tests.sessao('70000000-0000-4000-8000-000000000006', 'aal1', interval '9 hours', false)::text, true);
select set_config('t.s_p_fim',   tests.sessao('70000000-0000-4000-8000-000000000006', 'aal1', interval '0', false)::text, true);
select set_config('t.s_p_venc',  tests.sessao('70000000-0000-4000-8000-000000000006', 'aal1', interval '0', false)::text, true);
select set_config('t.s_x',       tests.sessao('70000000-0000-4000-8000-000000000007', 'aal2', interval '0', true)::text, true);
select set_config('t.s_n',       tests.sessao('70000000-0000-4000-8000-000000000008', 'aal2', interval '0', true)::text, true);
select set_config('t.s_g_fim',   tests.sessao('70000000-0000-4000-8000-000000000001', 'aal2', interval '0', true)::text, true);

-- Sessão encerrada (sair), sessão com prazo vencido, TOTP antigo e fator que deixou de ser verificado.
delete from auth.sessions where id in (current_setting('t.s_p_fim')::uuid, current_setting('t.s_g_fim')::uuid);
update auth.sessions set not_after = now() - interval '1 second' where id = current_setting('t.s_p_venc')::uuid;
update auth.mfa_amr_claims set created_at = now() - interval '8 hours 1 minute'
 where session_id = current_setting('t.s_a_totp_velho')::uuid;
update auth.mfa_factors set status = 'unverified' where user_id = '70000000-0000-4000-8000-000000000003';

-- =====================================================================================================================
-- tests.sessao()
-- =====================================================================================================================
select results_eq(
  $$ select aal::text, created_at from auth.sessions where id = current_setting('t.s_a_velha')::uuid $$,
  $$ values ('aal2', now() - interval '8 hours 1 minute') $$,
  'tests.sessao cria a sessão com o aal e a idade pedidos');
select ok(
  exists (select 1 from auth.mfa_amr_claims where session_id = current_setting('t.s_g')::uuid and authentication_method = 'totp')
  and exists (select 1 from auth.mfa_factors where user_id = '70000000-0000-4000-8000-000000000001'
                                               and factor_type = 'totp' and status = 'verified'),
  'com totp, tests.sessao grava o amr e o fator verificado');
select is_empty(
  $$ select 1 from auth.mfa_amr_claims where session_id = current_setting('t.s_a_aal1')::uuid $$,
  'sem totp, a sessão não tem amr de TOTP');

-- =====================================================================================================================
-- private.sessao_valida (S01-P2, S02-P2)
-- =====================================================================================================================
select is(private.sessao_valida('70000000-0000-4000-8000-000000000006', current_setting('t.s_p')::uuid), true,
  'participante com a própria sessão de 9 h: válida (o limite de 8 h é só da equipe)');
select is(private.sessao_valida('70000000-0000-4000-8000-000000000006', current_setting('t.s_g')::uuid), false,
  'sessão de outro usuário: recusada');
select is(private.sessao_valida('70000000-0000-4000-8000-000000000006', current_setting('t.s_p_fim')::uuid), false,
  'sessão encerrada (apagada pelo Auth): recusada');
select is(private.sessao_valida('70000000-0000-4000-8000-000000000006', current_setting('t.s_p_venc')::uuid), false,
  'sessão com not_after no passado: recusada');
select is(private.sessao_valida('70000000-0000-4000-8000-000000000002', current_setting('t.s_a_velha')::uuid), false,
  'equipe com sessão de 8 h e 1 min: recusada');
select is(private.sessao_valida('70000000-0000-4000-8000-000000000002', current_setting('t.s_a_quase')::uuid), true,
  'equipe com sessão de 7 h e 59 min: válida');
select is(private.sessao_valida(null, current_setting('t.s_p')::uuid), false, 'usuário nulo: recusado');
select is(private.sessao_valida('70000000-0000-4000-8000-000000000006', null), false, 'sessão nula: recusada');
select is(private.sessao_valida('70000000-0000-4000-8000-000000000006', gen_random_uuid()), false,
  'sessão inexistente: recusada');

-- =====================================================================================================================
-- private.papel (S02-P1, S02-P3)
-- =====================================================================================================================
select is(private.papel('70000000-0000-4000-8000-000000000002', current_setting('t.s_a')::uuid, 'auditor'), true,
  'auditor ativo, sessão viva, aal2, TOTP recente e fator verificado: tem o papel');
select is(private.papel('70000000-0000-4000-8000-000000000002', current_setting('t.s_a_aal1')::uuid, 'auditor'), false,
  'sem aal2: sem papel');
select is(private.papel('70000000-0000-4000-8000-000000000002', current_setting('t.s_a_velha')::uuid, 'auditor'), false,
  'sessão da equipe com mais de 8 h: sem papel');
select is(private.papel('70000000-0000-4000-8000-000000000002', current_setting('t.s_a_sem_totp')::uuid, 'auditor'), false,
  'aal2 sem TOTP no amr: sem papel');
select is(private.papel('70000000-0000-4000-8000-000000000002', current_setting('t.s_a_totp_velho')::uuid, 'auditor'), false,
  'TOTP com mais de 8 h: sem papel');
select is(private.papel('70000000-0000-4000-8000-000000000003', current_setting('t.s_a3')::uuid, 'auditor'), false,
  'fator não verificado: sem papel');
select is(private.papel('70000000-0000-4000-8000-000000000007', current_setting('t.s_x')::uuid, 'auditor'), false,
  'papel revogado: sem papel, na hora');
select is(private.papel('70000000-0000-4000-8000-000000000008', current_setting('t.s_n')::uuid, 'auditor'), false,
  'convite ainda não ativado: sem papel');
select is(private.papel('70000000-0000-4000-8000-000000000002', current_setting('t.s_g')::uuid, 'auditor'), false,
  'sessão de outra pessoa: sem papel');
select is(private.papel('70000000-0000-4000-8000-000000000002', null, 'auditor'), false, 'sessão nula: sem papel');
select is(private.papel('70000000-0000-4000-8000-000000000001', current_setting('t.s_g')::uuid, 'auditor'), false,
  'a gestão não audita (sem hierarquia)');
select is(private.papel('70000000-0000-4000-8000-000000000002', current_setting('t.s_a')::uuid, 'gestao'), false,
  'o auditor não é gestão');
select is(private.papel('70000000-0000-4000-8000-000000000001', current_setting('t.s_g')::uuid, 'auditor', 'gestao')
          and private.papel('70000000-0000-4000-8000-000000000002', current_setting('t.s_a')::uuid, 'auditor', 'gestao'),
  true, 'papel(…, auditor, gestao) aceita os dois');
select is(private.papel('70000000-0000-4000-8000-000000000005', current_setting('t.s_r')::uuid, 'gestao', 'auditor', 'logistica'),
  false, 'leitura não passa em gestão, auditor nem logística');

-- =====================================================================================================================
-- admin_roles (S02-P4, S02-P5)
-- =====================================================================================================================
select throws_ok(
  $$ insert into public.admin_roles (user_id, papel) values ('70000000-0000-4000-8000-000000000006', 'auditor_senior') $$,
  '23514', null, 'o papel auditor_senior não existe mais (todos os auditores no mesmo nível)');
select is_empty($$ select 1 from public.admin_roles where papel = 'auditor_senior' $$, 'nenhuma conta ficou com auditor_senior');
update public.admin_roles set cpf_hash = repeat('c', 64) where user_id = '70000000-0000-4000-8000-000000000002';
select throws_ok(
  $$ update public.admin_roles set cpf_hash = repeat('c', 64) where user_id = '70000000-0000-4000-8000-000000000004' $$,
  '23505', null, 'o mesmo CPF não tem duas contas ativas na equipe');
select lives_ok(
  $$ update public.admin_roles set cpf_hash = repeat('c', 64) where user_id = '70000000-0000-4000-8000-000000000007' $$,
  'conta revogada pode ter o CPF de uma conta ativa (a pessoa voltou com outra conta)');
select throws_ok(
  $$ update public.admin_roles set cpf_hash = '123' where user_id = '70000000-0000-4000-8000-000000000005' $$,
  '23514', null, 'cpf_hash fora do formato HMAC é recusado');

-- =====================================================================================================================
-- private.audit com ator explícito
-- =====================================================================================================================
select throws_ok($$ select private.audit(null::uuid, 'teste_d34', 'teste', '1') $$, '22004', 'audit_sem_ator',
  'auditoria sem ator é recusada');
select lives_ok(
  $$ select private.audit('70000000-0000-4000-8000-000000000001'::uuid, 'teste_d34', 'teste', '1', '{"campo": 1}') $$,
  'auditoria com ator');
select results_eq(
  $$ select actor, entidade_id, dados from public.audit_log where acao = 'teste_d34' and at = now() $$,
  $$ values ('70000000-0000-4000-8000-000000000001'::uuid, '1', '{"campo": 1}'::jsonb) $$,
  'a linha da auditoria leva o ator informado');
select set_config('request.jwt.claims', '', true);
select throws_ok($$ select private.audit('teste_d34_legado', 'teste', '1') $$, '22004', 'audit_sem_ator',
  'a assinatura antiga (pendente de conversão) não grava sem um usuário logado');

-- =====================================================================================================================
-- RLS com private.papel (S02-P8, S02-A2, S02-A6)
-- =====================================================================================================================
select is_empty(
  $$ select 1 from pg_policies where schemaname = 'public' and (qual ~ 'has_role' or with_check ~ 'has_role') $$,
  'nenhuma política usa has_role');

select set_config('request.jwt.claims', json_build_object('sub', '70000000-0000-4000-8000-000000000001',
  'role', 'authenticated', 'aal', 'aal2', 'session_id', current_setting('t.s_g'))::text, true);
set local role authenticated;
-- Configurações e auditoria: só por função desde a moderacao_v2 (S-08); a RLS com private.papel segue nos papéis.
select throws_ok($$ select 1 from public.settings $$, '42501', null, 'nem a gestão com sessão viva lê settings direto na tabela');
select throws_ok($$ select 1 from public.audit_log where acao = 'teste_d34' $$, '42501', null,
  'nem a gestão com sessão viva lê a auditoria direto na tabela');
select is((select count(*) from public.admin_roles where created_at = now()), 7::bigint, 'gestão lê os papéis de todos');
select throws_ok($$ select cpf_hash from public.admin_roles $$, '42501', null, 'nem a gestão lê o hash do CPF da equipe');
reset role;

select set_config('request.jwt.claims', json_build_object('sub', '70000000-0000-4000-8000-000000000001',
  'role', 'authenticated', 'aal', 'aal2', 'session_id', current_setting('t.s_g_fim'))::text, true);
set local role authenticated;
select is_empty($$ select 1 from public.admin_roles where user_id <> '70000000-0000-4000-8000-000000000001' $$,
  'token da gestão depois de sair (sessão apagada): não lê os papéis dos outros');
select is((select count(*) from public.admin_roles where created_at = now()), 1::bigint,
  'token da gestão depois de sair: só a própria linha (a RLS confere a sessão viva)');
reset role;

select set_config('request.jwt.claims', json_build_object('sub', '70000000-0000-4000-8000-000000000001',
  'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
select is_empty($$ select 1 from public.admin_roles where user_id <> '70000000-0000-4000-8000-000000000001' $$,
  'token sem session_id: não lê os papéis dos outros');
reset role;

select set_config('request.jwt.claims', json_build_object('sub', '70000000-0000-4000-8000-000000000002',
  'role', 'authenticated', 'aal', 'aal2', 'session_id', current_setting('t.s_a'))::text, true);
set local role authenticated;
select results_eq($$ select user_id, papel, nome from public.admin_roles $$,
  $$ values ('70000000-0000-4000-8000-000000000002'::uuid, 'auditor', 'Auditor Teste') $$,
  'auditor lê só a própria linha de admin_roles');
select throws_ok($$ select 1 from public.settings $$, '42501', null, 'auditor não lê as configurações');
reset role;

select set_config('request.jwt.claims', json_build_object('sub', '70000000-0000-4000-8000-000000000005',
  'role', 'authenticated', 'aal', 'aal2', 'session_id', current_setting('t.s_r'))::text, true);
set local role authenticated;
select throws_ok($$ select 1 from public.audit_log $$, '42501', null, 'leitura não lê a auditoria direto na tabela');
reset role;

-- O papel pendente de conversão também respeita a revogação.
select set_config('request.jwt.claims', json_build_object('sub', '70000000-0000-4000-8000-000000000007',
  'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
select is(private.has_role('auditor'), false, 'has_role (pendente de conversão) recusa papel revogado');
reset role;
select set_config('request.jwt.claims', json_build_object('sub', '70000000-0000-4000-8000-000000000008',
  'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
select is(private.has_role('auditor'), false, 'has_role (pendente de conversão) recusa convite ainda não ativado');
reset role;
select set_config('request.jwt.claims', '', true);

-- =====================================================================================================================
-- Celular opcional (R5)
-- =====================================================================================================================
select lives_ok(
  $$ insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, origem)
     values ('70000000-0000-4000-8000-000000000009', 'Sem Celular', repeat('8', 64), 'v1:aXY=:Y2lmcmE=:dGFn', '1991-02-03', 'teste') $$,
  'perfil sem celular (telefone_enc e uf nulos) é aceito');
select throws_ok(
  $$ update public.profiles set telefone_enc = '11999998888' where id = '70000000-0000-4000-8000-000000000006' $$,
  '23514', null, 'celular em claro continua recusado (o formato vale quando há valor)');
select throws_ok(
  $$ update public.profiles set nascimento = null where id = '70000000-0000-4000-8000-000000000006' $$,
  '23514', null, 'perfil ativo continua exigindo nome, CPF e nascimento');

-- =====================================================================================================================
-- Configurações novas
-- =====================================================================================================================
select results_eq(
  $$ select chave, valor, tipo from public.settings
      where chave in ('idade_minima', 'versao_regulamento', 'versao_privacidade', 'versao_marketing') order by chave $$,
  $$ values ('idade_minima', '18'::jsonb, 'number'), ('versao_marketing', '"1.0"'::jsonb, 'string'),
            ('versao_privacidade', '"1.0"'::jsonb, 'string'), ('versao_regulamento', '"1.0"'::jsonb, 'string') $$,
  'idade mínima e versões vigentes dos termos em settings');
select throws_ok($$ update public.settings set valor = '17' where chave = 'idade_minima' $$, '23514', null,
  'idade mínima abaixo de 18 é recusada');
select throws_ok($$ update public.settings set valor = '"1 0"' where chave = 'versao_marketing' $$, '23514', null,
  'versão fora do formato é recusada');

-- =====================================================================================================================
-- Impedidos (R3) e aparelhos da equipe
-- =====================================================================================================================
select lives_ok(
  $$ insert into private.staff_impedidos (cpf_hash, origem) values (repeat('e', 64), 'teste') $$,
  'CPF de funcionário entra na lista de impedidos pelo HMAC');
select throws_ok(
  $$ insert into private.staff_impedidos (cpf_hash, origem) values ('12345678909', 'teste') $$,
  '23514', null, 'CPF em claro não entra na lista de impedidos');
select lives_ok(
  $$ insert into private.staff_devices (device_hash, user_id) values (repeat('d', 64), '70000000-0000-4000-8000-000000000002') $$,
  'aparelho da equipe registrado');

-- =====================================================================================================================
-- Send Email Hook que descarta (só ligado no dev)
-- =====================================================================================================================
select is(private.descartar_email('{"user": {"email": "x@teste.local"}, "email_data": {"token": "0123456789"}}'::jsonb),
  '{}'::jsonb, 'o hook descarta a mensagem e devolve {}');
select results_eq(
  $$ select p.prosecdef, p.provolatile::text collate "default", l.lanname::text collate "default"
       from pg_proc p join pg_language l on l.oid = p.prolang
      where p.oid = 'private.descartar_email(jsonb)'::regprocedure $$,
  $$ values (false, 'i', 'sql') $$,
  'o hook não é security definer e é imutável em SQL (não grava nada)');

select * from finish();
rollback;
