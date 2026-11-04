-- Conta do participante na D34 (S-01, migração conta_v2): cadastro pendente, criação do perfil, contadores, bloqueio
-- de login, registro de acesso (Marco Civil), perfil, consentimento, pedidos LGPD, resumo e avisos.
-- Aceite S01-P1 a S01-P10. As funções são executáveis só por service_role; a sessão é conferida no banco.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(99);

-- Pessoas fictícias (auth.users). A, B, F, Y, S, I e Z acabaram de se cadastrar (sem confirmação); C já tem perfil;
-- D se cadastrou há 10 min; E já confirmou; V tem pendente vencido; O é antigo e sem perfil; K tem convite da equipe;
-- G é gestão; T é auditor.
insert into auth.users (id, email, created_at, email_confirmed_at) values
  ('80000000-0000-4000-8000-000000000001', 'conta-a@teste.local', now(), null),
  ('80000000-0000-4000-8000-000000000002', 'conta-b@teste.local', now(), null),
  ('80000000-0000-4000-8000-000000000003', 'conta-c@teste.local', now() - interval '2 days', now() - interval '2 days'),
  ('80000000-0000-4000-8000-000000000004', 'conta-d@teste.local', now() - interval '10 minutes', null),
  ('80000000-0000-4000-8000-000000000005', 'conta-e@teste.local', now(), now()),
  ('80000000-0000-4000-8000-000000000006', 'conta-f@teste.local', now(), null),
  ('80000000-0000-4000-8000-000000000007', 'conta-y@teste.local', now(), null),
  ('80000000-0000-4000-8000-000000000008', 'conta-s@teste.local', now(), null),
  ('80000000-0000-4000-8000-000000000009', 'conta-i@teste.local', now(), null),
  ('80000000-0000-4000-8000-000000000010', 'conta-v@teste.local', now() - interval '25 hours', now() - interval '25 hours'),
  ('80000000-0000-4000-8000-000000000011', 'conta-o@teste.local', now() - interval '25 hours', null),
  ('80000000-0000-4000-8000-000000000012', 'conta-k@teste.local', now() - interval '25 hours', null),
  ('80000000-0000-4000-8000-000000000013', 'conta-g@teste.local', now(), now()),
  ('80000000-0000-4000-8000-000000000014', 'conta-z@teste.local', now(), null),
  ('80000000-0000-4000-8000-000000000015', 'conta-t@teste.local', now(), now());

insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, telefone_enc, uf, origem) values
  ('80000000-0000-4000-8000-000000000003', 'Carla Teste', repeat('3', 64), 'v1:aXY=:Y2lmcmE=:dGFn', '1980-05-05',
   'v1:aXY=:Y2lmcmE=:dGFn', 'SP', 'teste');
insert into public.admin_roles (user_id, papel, ativado_em, convite_expira_em) values
  ('80000000-0000-4000-8000-000000000008', 'auditor', now(), null),
  ('80000000-0000-4000-8000-000000000012', 'auditor', null, now() + interval '1 day'),
  ('80000000-0000-4000-8000-000000000013', 'gestao', now(), null),
  ('80000000-0000-4000-8000-000000000015', 'auditor', now(), null);
insert into private.staff_impedidos (cpf_hash, origem) values (repeat('e', 64), 'teste');

-- Datas de nascimento no fuso de São Paulo: 18 anos hoje (passa) e 18 anos amanhã (ainda não).
select set_config('t.hoje_sp', ((now() at time zone 'America/Sao_Paulo')::date)::text, true);
select set_config('t.nasc_18', ((current_setting('t.hoje_sp')::date - interval '18 years')::date)::text, true);
select set_config('t.nasc_17', ((current_setting('t.hoje_sp')::date - interval '18 years')::date + 1)::text, true);

-- =====================================================================================================================
-- Matriz (S01-P1): nada desta spec é executável por authenticated nem anon; as antigas sumiram
-- =====================================================================================================================
select hasnt_function('public', 'log_access', array['text', 'text', 'text', 'text'], 'log_access antiga não existe mais (DROP)');
select hasnt_function('public', 'mark_notifications_read', array[]::text[], 'mark_notifications_read() sem sessão não existe mais (DROP)');
select is_empty(
  $$ select p.proname from pg_proc p
      where p.pronamespace = 'public'::regnamespace
        and p.proname in ('cpf_impedido_srv', 'signup_pending_save', 'signup_pending_status', 'signup_pending_get',
                          'signup_pending_expired', 'create_profile', 'rate_hit_srv', 'login_check_srv',
                          'login_fail_srv', 'login_alerta_srv', 'limpar_contadores_srv', 'log_access_srv',
                          'profile_read', 'consent_set', 'lgpd_request_create', 'lgpd_requests_list',
                          'account_summary', 'notifications_list', 'mark_notifications_read',
                          'aviso_senha_alterada')
        and (has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('anon', p.oid, 'EXECUTE')
             or not has_function_privilege('service_role', p.oid, 'EXECUTE')) $$,
  'funções da conta: só service_role executa');

-- Como participante logado, chamar direto pela API é recusado (D34), mesmo com a própria sessão.
select set_config('t.s_c', tests.sessao('80000000-0000-4000-8000-000000000003', 'aal1', interval '0', false)::text, true);
select set_config('request.jwt.claims', json_build_object('sub', '80000000-0000-4000-8000-000000000003',
  'role', 'authenticated', 'session_id', current_setting('t.s_c'))::text, true);
set local role authenticated;
select throws_ok(
  $$ select public.account_summary('80000000-0000-4000-8000-000000000003', current_setting('t.s_c')::uuid) $$,
  '42501', null, 'participante não chama account_summary direto');
select throws_ok(
  $$ select public.rate_hit_srv('teste:' || repeat('0', 64), 1000, interval '1 minute') $$,
  '42501', null, 'participante não chama o contador direto');
reset role;
select set_config('request.jwt.claims', '', true);

set local role service_role;

-- =====================================================================================================================
-- CPF impedido e cadastro pendente (S01-P5)
-- =====================================================================================================================
select is(public.cpf_impedido_srv(repeat('e', 64)), true, 'CPF da lista de impedidos é reconhecido');
select is(public.cpf_impedido_srv(repeat('1', 64)), false, 'CPF fora da lista passa');
select throws_ok($$ select public.cpf_impedido_srv('12345678909') $$, '22023', null, 'CPF em claro é recusado');

select is(
  public.signup_pending_save('80000000-0000-4000-8000-000000000001', repeat('a', 64), repeat('1', 64),
    'v1:aXY=:Y2lmcmE=:dGFn', current_setting('t.nasc_18')::date, true, repeat('b', 64), repeat('d', 64)) ->> 'ok',
  'true', 'pendente gravado para quem acabou de se cadastrar (18 anos hoje, no fuso de SP)');
select is(
  public.signup_pending_save('80000000-0000-4000-8000-000000000001', repeat('a', 64), repeat('2', 64),
    'v1:bm92bw==:Y2lmcmE=:dGFn', current_setting('t.nasc_18')::date, false, null, null),
  '{"ok": false, "motivo": "pendente_existente"}'::jsonb, 'pendente nunca é sobrescrito');
reset role;
select results_eq(
  $$ select cpf_hash, dados_enc, marketing, versao_regulamento, versao_privacidade, versao_marketing, envios
       from private.cadastros_pendentes where user_id = '80000000-0000-4000-8000-000000000001' $$,
  $$ values (repeat('1', 64), 'v1:aXY=:Y2lmcmE=:dGFn', true, '2026-11-05', '1.0', '1.0', 1::smallint) $$,
  'o pendente guarda o primeiro envio e as versões vigentes dos termos');
select is_empty(
  $$ select 1 from information_schema.columns
      where table_schema = 'private' and table_name = 'cadastros_pendentes' and column_name in ('nascimento', 'cpf', 'email') $$,
  'nascimento, CPF e e-mail não ficam em claro no pendente');
set local role service_role;
select is(
  public.signup_pending_save('80000000-0000-4000-8000-000000000005', repeat('a', 64), repeat('5', 64),
    'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-01', false, null, null),
  '{"ok": false, "motivo": "usuario_invalido"}'::jsonb, 'usuário já confirmado não recebe pendente');
select is(
  public.signup_pending_save('80000000-0000-4000-8000-000000000004', repeat('a', 64), repeat('4', 64),
    'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-01', false, null, null),
  '{"ok": false, "motivo": "usuario_invalido"}'::jsonb, 'usuário criado há mais de 5 min não recebe pendente');
select is(
  public.signup_pending_save('80000000-0000-4000-8000-000000000007', repeat('a', 64), repeat('7', 64),
    'v1:aXY=:Y2lmcmE=:dGFn', current_setting('t.nasc_17')::date, false, null, null),
  '{"ok": false, "motivo": "inelegivel"}'::jsonb, '18 anos só amanhã (fuso de SP): inelegível');
select is(
  public.signup_pending_save('80000000-0000-4000-8000-000000000014', repeat('a', 64), repeat('e', 64),
    'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-01', false, null, null),
  '{"ok": false, "motivo": "cpf_impedido"}'::jsonb, 'CPF impedido não vira pendente');
select throws_ok(
  $$ select public.signup_pending_save('80000000-0000-4000-8000-000000000006', 'nao-e-hash', repeat('6', 64),
       'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-01', false, null, null) $$,
  '22023', null, 'hash fora do formato é recusado');
reset role;
select is_empty(
  $$ select 1 from private.cadastros_pendentes
      where user_id in ('80000000-0000-4000-8000-000000000004', '80000000-0000-4000-8000-000000000005',
                        '80000000-0000-4000-8000-000000000007', '80000000-0000-4000-8000-000000000014') $$,
  'nenhuma recusa deixou pendente gravado');

-- Pendentes que os próximos testes usam.
set local role service_role;
select public.signup_pending_save('80000000-0000-4000-8000-000000000002', repeat('c', 64), repeat('3', 64),
  'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-01', false, null, null);
select public.signup_pending_save('80000000-0000-4000-8000-000000000006', repeat('f', 64), repeat('6', 64),
  'v1:aXY=:Y2lmcmE=:dGFn', current_setting('t.nasc_18')::date, false, null, null);
select public.signup_pending_save('80000000-0000-4000-8000-000000000008', repeat('8', 64), repeat('8', 64),
  'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-01', false, null, null);
select public.signup_pending_save('80000000-0000-4000-8000-000000000009', repeat('9', 64), repeat('9', 64),
  'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-01', false, null, null);
reset role;
insert into private.cadastros_pendentes (user_id, email_hash, cpf_hash, dados_enc, marketing, versao_regulamento,
                                         versao_privacidade, versao_marketing, created_at, expira_em)
values ('80000000-0000-4000-8000-000000000010', repeat('0', 64), repeat('0', 64), 'v1:aXY=:Y2lmcmE=:dGFn', false,
        '1.0', '1.0', '1.0', now() - interval '25 hours', now() - interval '1 hour');

-- =====================================================================================================================
-- Situação do pendente (reenvio) e leitura com sessão
-- =====================================================================================================================
set local role service_role;
select is(public.signup_pending_status(repeat('a', 64)), '{"pendente": true, "envios": 1}'::jsonb,
  'situação do pendente, sem dado pessoal');
select is(public.signup_pending_status(repeat('a', 64), true), '{"pendente": true, "envios": 2}'::jsonb,
  'novo envio conta mais um (o nº do envio compõe a chave das tentativas do código)');
select is(public.signup_pending_status(repeat('7', 64)), '{"pendente": false, "envios": null}'::jsonb,
  'e-mail sem pendente: mesma forma de resposta');
select is(public.signup_pending_status(repeat('0', 64)), '{"pendente": false, "envios": null}'::jsonb,
  'pendente vencido não conta como pendente');
reset role;

select set_config('t.s_a', tests.sessao('80000000-0000-4000-8000-000000000001', 'aal1', interval '0', false)::text, true);
select set_config('t.s_b', tests.sessao('80000000-0000-4000-8000-000000000002', 'aal1', interval '0', false)::text, true);
select set_config('t.s_f', tests.sessao('80000000-0000-4000-8000-000000000006', 'aal1', interval '0', false)::text, true);
select set_config('t.s_s', tests.sessao('80000000-0000-4000-8000-000000000008', 'aal1', interval '0', false)::text, true);
select set_config('t.s_i', tests.sessao('80000000-0000-4000-8000-000000000009', 'aal1', interval '0', false)::text, true);
select set_config('t.s_v', tests.sessao('80000000-0000-4000-8000-000000000010', 'aal1', interval '0', false)::text, true);
select set_config('t.s_g', tests.sessao('80000000-0000-4000-8000-000000000013', 'aal2', interval '0', true)::text, true);
select set_config('t.s_t', tests.sessao('80000000-0000-4000-8000-000000000015', 'aal2', interval '0', true)::text, true);

set local role service_role;
select is(public.signup_pending_get('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid),
  '{"ok": false, "motivo": "email_nao_confirmado"}'::jsonb, 'sem e-mail confirmado, o pendente não é entregue');
reset role;
update auth.users set email_confirmed_at = now()
 where id in ('80000000-0000-4000-8000-000000000001', '80000000-0000-4000-8000-000000000002',
              '80000000-0000-4000-8000-000000000006', '80000000-0000-4000-8000-000000000008',
              '80000000-0000-4000-8000-000000000009');
set local role service_role;
select is(public.signup_pending_get('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid),
  jsonb_build_object('ok', true, 'dados_enc', 'v1:aXY=:Y2lmcmE=:dGFn', 'cpf_hash', repeat('1', 64)),
  'com sessão e e-mail confirmado, o pendente é entregue ao servidor');
select throws_ok(
  $$ select public.signup_pending_get('80000000-0000-4000-8000-000000000001', current_setting('t.s_b')::uuid) $$,
  '28000', 'not_authenticated', 'sessão de outra pessoa é recusada');
select is(public.signup_pending_get('80000000-0000-4000-8000-000000000010', current_setting('t.s_v')::uuid),
  '{"ok": false, "motivo": "cadastro_expirado"}'::jsonb, 'pendente vencido: cadastro expirado');

-- =====================================================================================================================
-- create_profile (S01-P3, S01-P4)
-- =====================================================================================================================
select throws_ok(
  $$ select public.create_profile('80000000-0000-4000-8000-000000000001', current_setting('t.s_b')::uuid, 'Ana Teste',
       repeat('1', 64), 'v1:aXY=:Y2lmcmE=:dGFn', current_setting('t.nasc_18')::date, null, null) $$,
  '28000', 'not_authenticated', 'create_profile com sessão alheia é recusado');
select is(
  public.create_profile('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid, 'Ana Teste',
    repeat('2', 64), 'v1:aXY=:Y2lmcmE=:dGFn', current_setting('t.nasc_18')::date, null, null),
  '{"ok": false, "motivo": "cpf_divergente"}'::jsonb, 'CPF diferente do pendente é recusado');
select is(
  public.create_profile('80000000-0000-4000-8000-000000000010', current_setting('t.s_v')::uuid, 'Vera Teste',
    repeat('0', 64), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-01', null, null),
  '{"ok": false, "motivo": "cadastro_expirado"}'::jsonb, 'pendente vencido é recusado');
select is(
  public.create_profile('80000000-0000-4000-8000-000000000006', current_setting('t.s_f')::uuid, 'Fabio Teste',
    repeat('6', 64), 'v1:aXY=:Y2lmcmE=:dGFn', current_setting('t.nasc_17')::date, null, null),
  '{"ok": false, "motivo": "inelegivel"}'::jsonb, '18 anos só amanhã (fuso de SP): inelegível de novo na confirmação');
select is(
  public.create_profile('80000000-0000-4000-8000-000000000008', current_setting('t.s_s')::uuid, 'Sergio Teste',
    repeat('8', 64), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-01', null, null),
  '{"ok": false, "motivo": "conta_equipe"}'::jsonb, 'quem tem papel na equipe não vira participante');
reset role;
insert into private.staff_impedidos (cpf_hash, origem) values (repeat('9', 64), 'teste');
set local role service_role;
select is(
  public.create_profile('80000000-0000-4000-8000-000000000009', current_setting('t.s_i')::uuid, 'Iris Teste',
    repeat('9', 64), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-01', null, null),
  '{"ok": false, "motivo": "cpf_impedido"}'::jsonb, 'CPF que entrou na lista de impedidos depois do cadastro é recusado');
select is(
  public.create_profile('80000000-0000-4000-8000-000000000002', current_setting('t.s_b')::uuid, 'Bruno Teste',
    repeat('3', 64), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-01', null, null),
  '{"ok": false, "motivo": "cpf_indisponivel"}'::jsonb, 'CPF já confirmado por outra conta: recusa sem exceção');
select throws_ok(
  $$ select public.create_profile('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid, 'Ana Teste',
       repeat('1', 64), 'v1:aXY=:Y2lmcmE=:dGFn', current_setting('t.nasc_18')::date, null, 'SP') $$,
  '22023', 'invalid_input', 'UF sem celular é recusada (R5)');
select is(
  public.create_profile('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid, 'Ana Teste',
    repeat('1', 64), 'v1:aXY=:Y2lmcmE=:dGFn', current_setting('t.nasc_18')::date, 'v1:dGVs:Y2lmcmE=:dGFn', 'SP'),
  '{"ok": true}'::jsonb, 'perfil criado na confirmação');
select is(
  public.create_profile('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid, 'Ana Teste',
    repeat('1', 64), 'v1:aXY=:Y2lmcmE=:dGFn', current_setting('t.nasc_18')::date, 'v1:dGVs:Y2lmcmE=:dGFn', 'SP'),
  '{"ok": false, "motivo": "sem_pendente"}'::jsonb, 'confirmar duas vezes não cria outro perfil');
reset role;

select is_empty($$ select 1 from public.profiles where id in ('80000000-0000-4000-8000-000000000002',
  '80000000-0000-4000-8000-000000000006', '80000000-0000-4000-8000-000000000008', '80000000-0000-4000-8000-000000000009',
  '80000000-0000-4000-8000-000000000010') $$, 'nenhuma recusa criou perfil');
select is(
  (select texto from public.notifications where user_id = '80000000-0000-4000-8000-000000000003' and tipo = 'cpf_tentativa'),
  'Alguém tentou criar uma conta com o seu CPF. Sua conta continua segura. Se não foi você, fale com o suporte.',
  'a dona do CPF recebe aviso no sino');
select results_eq(
  $$ select nome, cpf_hash, telefone_enc, uf, origem, status from public.profiles where id = '80000000-0000-4000-8000-000000000001' $$,
  $$ values ('Ana Teste', repeat('1', 64), 'v1:dGVs:Y2lmcmE=:dGFn', 'SP', 'teste', 'ativo') $$,
  'perfil com CPF cifrado e origem teste (e-mail @teste.local)');
select results_eq(
  $$ select tipo, versao, concedido, ip_hash from public.consents where user_id = '80000000-0000-4000-8000-000000000001' order by tipo $$,
  $$ values ('marketing', '1.0', true, repeat('b', 64)), ('privacidade', '1.0', true, repeat('b', 64)),
            ('regulamento', '2026-11-05', true, repeat('b', 64)) $$,
  'consentimentos com as versões aceitas no cadastro');
select is_empty($$ select 1 from private.cadastros_pendentes where user_id = '80000000-0000-4000-8000-000000000001' $$,
  'o pendente é apagado');
select ok(exists (select 1 from private.devices where user_id = '80000000-0000-4000-8000-000000000001'
                                                   and device_hash = repeat('d', 64)), 'o aparelho do cadastro é registrado');
select results_eq(
  $$ select actor, dados from public.audit_log where acao = 'conta_criada' and at = now() $$,
  $$ values ('80000000-0000-4000-8000-000000000001'::uuid, '{}'::jsonb) $$,
  'auditoria com o ator e sem CPF nem e-mail');

-- =====================================================================================================================
-- Contadores e bloqueio de login (S01-P6, S01-P7)
-- =====================================================================================================================
select is(private.inicio_janela(interval '1 day', '2026-10-25 02:59:59+00'), '2026-10-24 03:00:00+00'::timestamptz,
  'a janela diária ainda é do dia anterior às 23:59:59 de SP');
select is(private.inicio_janela(interval '1 day', '2026-10-25 03:00:00+00'), '2026-10-25 03:00:00+00'::timestamptz,
  'a janela diária vira à meia-noite de SP (03:00 UTC)');
set local role service_role;
select throws_ok($$ select public.rate_hit_srv('chave-em-claro@teste.local', 3, interval '1 hour') $$, '22023', null,
  'chave fora do formato HMAC é recusada');
select is(
  array[public.rate_hit_srv('teste:' || repeat('a', 64), 2, interval '1 hour'),
        public.rate_hit_srv('teste:' || repeat('a', 64), 2, interval '1 hour'),
        public.rate_hit_srv('teste:' || repeat('a', 64), 2, interval '1 hour')],
  array[true, true, false], 'o 3º acerto com limite 2 é recusado');

select is(public.login_check_srv('login:' || repeat('b', 64)), '{"bloqueado": false}'::jsonb, 'consultar não conta');
select is((public.login_fail_srv('login:' || repeat('b', 64)) ->> 'bloqueado')::boolean, false, '1ª falha');
select public.login_fail_srv('login:' || repeat('b', 64));
select public.login_fail_srv('login:' || repeat('b', 64));
select is((public.login_fail_srv('login:' || repeat('b', 64)) ->> 'bloqueado')::boolean, false, '4ª falha ainda não bloqueia');
select is((public.login_fail_srv('login:' || repeat('b', 64)) ->> 'bloqueado')::boolean, true, 'a 5ª falha em 15 min bloqueia');
select is((public.login_check_srv('login:' || repeat('b', 64)) ->> 'ate')::timestamptz, now() + interval '15 minutes',
  'bloqueio de 15 minutos');
reset role;
update private.login_bloqueios set bloqueado_ate = now() - interval '1 second' where chave = 'login:' || repeat('b', 64);
set local role service_role;
select is(public.login_check_srv('login:' || repeat('b', 64)), '{"bloqueado": false}'::jsonb, 'bloqueio vencido libera');
select is(public.login_fail_srv('login:' || repeat('b', 64)) ->> 'falhas', '1', 'depois do bloqueio, a contagem recomeça');

-- =====================================================================================================================
-- Registro de acesso (S01-P8, Marco Civil)
-- =====================================================================================================================
select lives_ok(
  $$ select public.log_access_srv('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid,
       'v1:aXY=:aXA=:dGFn', repeat('1', 64), 'conta.entrar', repeat('2', 64), repeat('3', 64)) $$,
  'registro de acesso com sessão');
select is(
  public.log_access_srv('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid,
    'v1:aXY=:aXA=:dGFn', repeat('1', 64), 'conta.resumo', repeat('2', 64), repeat('3', 64)) ->> 'novo',
  'false', 'mesma pessoa, mesmo IP, mesma hora: não duplica');
select public.log_access_srv('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid,
  'v1:aXY=:aXA=:dGFn', repeat('4', 64), 'conta.resumo', null, null);
select public.log_access_srv('80000000-0000-4000-8000-000000000015', current_setting('t.s_t')::uuid,
  'v1:aXY=:aXA=:dGFn', repeat('5', 64), 'equipe.entrarTotp', null, repeat('6', 64));
select throws_ok(
  $$ select public.log_access_srv('80000000-0000-4000-8000-000000000001', current_setting('t.s_b')::uuid,
       'v1:aXY=:aXA=:dGFn', repeat('1', 64), 'conta.entrar', null, null) $$,
  '28000', 'not_authenticated', 'registro com sessão alheia é recusado');
select throws_ok(
  $$ select public.log_access_srv('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid,
       '203.0.113.7', repeat('1', 64), 'conta.entrar', null, null) $$,
  '22023', 'invalid_input', 'IP em claro é recusado');
select throws_ok(
  $$ select public.log_access_srv('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid,
       'v1:aXY=:aXA=:dGFn', repeat('1', 64), 'conta.perfil?cpf=1', null, null) $$,
  '22023', 'invalid_input', 'rota com parâmetro é recusada');
reset role;
select results_eq(
  $$ select ip_hash, rota from private.access_logs
      where user_id = '80000000-0000-4000-8000-000000000001' and ocorrido_em = now() order by ip_hash $$,
  $$ values (repeat('1', 64), 'conta.entrar'), (repeat('4', 64), 'conta.resumo') $$,
  'uma linha por pessoa, IP e hora; outro IP gera nova linha');
select ok(
  exists (select 1 from private.devices where user_id = '80000000-0000-4000-8000-000000000001' and device_hash = repeat('3', 64))
  and exists (select 1 from private.staff_devices where user_id = '80000000-0000-4000-8000-000000000015' and device_hash = repeat('6', 64)),
  'o aparelho vai para devices (participante) ou staff_devices (equipe)');

-- =====================================================================================================================
-- Perfil, consentimento, LGPD, resumo e avisos (S01-P9)
-- =====================================================================================================================
set local role service_role;
select is(
  public.profile_read('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid)
    - 'email_confirmado_em' - 'marketing',
  jsonb_build_object('nome', 'Ana Teste', 'cpf_enc', 'v1:aXY=:Y2lmcmE=:dGFn', 'nascimento', current_setting('t.nasc_18'),
                     'telefone_enc', 'v1:dGVs:Y2lmcmE=:dGFn', 'email', 'conta-a@teste.local'),
  'perfil para o servidor decifrar e mascarar');
select is(
  public.profile_read('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid) #>> '{marketing,concedido}',
  'true', 'o perfil traz o último consentimento de marketing');
select throws_ok(
  $$ select public.profile_read('80000000-0000-4000-8000-000000000001', current_setting('t.s_b')::uuid) $$,
  '28000', 'not_authenticated', 'perfil com sessão alheia é recusado');

select is(public.consent_set('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid, true, null) ->> 'gravado',
  'false', 'repetir o valor atual não grava');
select is(public.consent_set('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid, false, repeat('b', 64)) ->> 'gravado',
  'true', 'desligar o marketing grava uma linha nova');
select is(public.consent_set('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid, true, repeat('b', 64)) ->> 'gravado',
  'true', 'religar grava outra linha');
reset role;
select results_eq(
  $$ select concedido, versao from public.consents
      where user_id = '80000000-0000-4000-8000-000000000001' and tipo = 'marketing' order by id $$,
  $$ values (true, '1.0'), (false, '1.0'), (true, '1.0') $$,
  'histórico do marketing com a versão de settings');
insert into private.rate_limits (chave, janela, contador)
values ('consentimento:80000000-0000-4000-8000-000000000001', private.inicio_janela(interval '1 day', now()), 20)
on conflict (chave, janela) do update set contador = 20;
set local role service_role;
select is(public.consent_set('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid, false, null),
  '{"ok": false, "motivo": "rate_limited"}'::jsonb, 'no máximo 20 mudanças de consentimento por dia');

select is(public.lgpd_request_create('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid, 'exclusao') ->> 'novo',
  'true', 'pedido de exclusão registrado');
select is(
  public.lgpd_request_create('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid, 'exclusao') - 'novo',
  public.lgpd_request_create('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid, 'exclusao') - 'novo',
  'pedido repetido devolve o mesmo protocolo, sem erro');
select is(public.lgpd_request_create('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid, 'acesso') ->> 'tipo',
  'acesso', 'pedido de acesso também é aceito');
select throws_ok(
  $$ select public.lgpd_request_create('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid, 'portabilidade') $$,
  '22023', 'invalid_input', 'tipo fora da lista é recusado');
select throws_ok(
  $$ select public.lgpd_request_create('80000000-0000-4000-8000-000000000001', current_setting('t.s_b')::uuid, 'acesso') $$,
  '28000', 'not_authenticated', 'pedido com sessão alheia é recusado');
reset role;
select results_eq(
  $$ select tipo, count(*)::integer from public.notifications
      where user_id = '80000000-0000-4000-8000-000000000001' and tipo = 'lgpd_pedido' group by tipo $$,
  $$ values ('lgpd_pedido', 2) $$,
  'um aviso "Pedido recebido" por pedido novo (o repetido não avisa)');
select is_empty(
  $$ select 1 from public.audit_log where acao = 'lgpd_pedido_criado' and at = now()
      and (dados ?| array['cpf', 'email', 'nome', 'telefone', 'endereco', 'ip']) $$,
  'auditoria do pedido sem dado pessoal');

set local role service_role;
select is(
  (public.lgpd_requests_list('80000000-0000-4000-8000-000000000013', current_setting('t.s_g')::uuid, null, 2) -> 'itens' -> 0)
    ?& array['protocolo', 'tipo', 'status', 'em', 'prazo_ate'],
  true, 'a gestão vê protocolo, tipo, situação, data e prazo');
select is(
  (select count(*) from jsonb_array_elements(
     public.lgpd_requests_list('80000000-0000-4000-8000-000000000013', current_setting('t.s_g')::uuid, null, 50) -> 'itens') i
    where i ?| array['user_id', 'nome', 'cpf', 'email']),
  0::bigint, 'a lista dos pedidos não traz dado pessoal');
select throws_ok(
  $$ select public.lgpd_requests_list('80000000-0000-4000-8000-000000000015', current_setting('t.s_t')::uuid, null, 20) $$,
  '42501', 'forbidden', 'auditor não vê os pedidos LGPD');
select throws_ok(
  $$ select public.lgpd_requests_list('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid, null, 20) $$,
  '42501', 'forbidden', 'participante não vê os pedidos LGPD');

select is(
  public.account_summary('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid),
  jsonb_build_object('nome', 'Ana Teste', 'saldo', 0, 'nao_lidas', 2, 'em_analise', 0, 'total_cupons', 0, 'total_resgates', 0,
                     'termos_pendentes', false),
  'resumo: nome, saldo (0 sem lançamento), não lidas e os campos do A1 que vieram com a leituras_participante (P-066)');
select throws_ok(
  $$ select public.account_summary('80000000-0000-4000-8000-000000000001', current_setting('t.s_b')::uuid) $$,
  '28000', 'not_authenticated', 'resumo com sessão alheia é recusado');
reset role;

-- 45 avisos para paginar (S01-14).
insert into public.notifications (user_id, tipo, titulo, texto)
select '80000000-0000-4000-8000-000000000001', 'teste', 'Aviso ' || n, 'Texto ' || n from generate_series(1, 45) as n;
set local role service_role;
select set_config('t.p1', public.notifications_list('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid, null, 20)::text, true);
select set_config('t.p2', public.notifications_list('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid,
  (current_setting('t.p1')::jsonb ->> 'proximo_antes_de')::bigint, 20)::text, true);
select set_config('t.p3', public.notifications_list('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid,
  (current_setting('t.p2')::jsonb ->> 'proximo_antes_de')::bigint, 20)::text, true);
select is(
  array[jsonb_array_length(current_setting('t.p1')::jsonb -> 'itens'), jsonb_array_length(current_setting('t.p2')::jsonb -> 'itens'),
        jsonb_array_length(current_setting('t.p3')::jsonb -> 'itens')],
  array[20, 20, 7], '47 avisos em páginas de 20, 20 e 7');
select is(
  (select count(distinct i ->> 'id') from (
     select jsonb_array_elements(current_setting('t.p1')::jsonb -> 'itens') as i
     union all select jsonb_array_elements(current_setting('t.p2')::jsonb -> 'itens')
     union all select jsonb_array_elements(current_setting('t.p3')::jsonb -> 'itens')) x),
  47::bigint, 'nenhum aviso repetido entre as páginas');
select is(jsonb_array_length(
  public.notifications_list('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid, null, 500) -> 'itens'), 47,
  'o limite pedido acima de 50 vira 50');
select is(
  public.mark_notifications_read('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid,
    ((current_setting('t.p1')::jsonb -> 'itens' -> 0 ->> 'id')::bigint)) ->> 'marcadas',
  '47', 'marcar até o último aviso visto');
reset role;
insert into public.notifications (user_id, tipo, titulo, texto)
values ('80000000-0000-4000-8000-000000000001', 'teste', 'Chegou depois', 'Texto');
set local role service_role;
select is(
  public.mark_notifications_read('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid,
    ((current_setting('t.p1')::jsonb -> 'itens' -> 0 ->> 'id')::bigint)) ->> 'marcadas',
  '0', 'o aviso que chegou depois do último visto não é marcado');
select is(
  (public.account_summary('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid) ->> 'nao_lidas'), '1',
  'só o aviso novo continua não lido');
select throws_ok(
  $$ select public.mark_notifications_read('80000000-0000-4000-8000-000000000001', current_setting('t.s_b')::uuid, null) $$,
  '28000', 'not_authenticated', 'marcar avisos com sessão alheia é recusado');

-- Avisos de segurança no sino.
select is(public.aviso_senha_alterada('80000000-0000-4000-8000-000000000001', current_setting('t.s_a')::uuid),
  '{"ok": true}'::jsonb, 'aviso de senha alterada');
select is(public.login_alerta_srv('conta-a@teste.local'), '{"avisado": true}'::jsonb,
  'tentativas distribuídas de login: aviso ao titular');
select is(public.login_alerta_srv('conta-a@teste.local'), '{"avisado": false}'::jsonb, 'no máximo um aviso por hora');
select is(public.login_alerta_srv('ninguem@teste.local'), '{"avisado": false}'::jsonb, 'e-mail sem conta: nada');
reset role;
select results_eq(
  $$ select tipo from public.notifications
      where user_id = '80000000-0000-4000-8000-000000000001' and tipo in ('senha_alterada', 'login_tentativas') order by id $$,
  $$ values ('senha_alterada'), ('login_tentativas') $$,
  'os avisos de segurança chegam ao sino');

-- =====================================================================================================================
-- Limpeza de pendentes vencidos (S01-P10) e dos contadores
-- =====================================================================================================================
set local role service_role;
select set_config('t.vencidos', (public.signup_pending_expired(1000) -> 'usuarios')::text, true);
reset role;
select ok(current_setting('t.vencidos')::jsonb @> '["80000000-0000-4000-8000-000000000010", "80000000-0000-4000-8000-000000000011"]',
  'devolve o pendente vencido e o usuário antigo sem perfil');
select ok(not (current_setting('t.vencidos')::jsonb ?| array['80000000-0000-4000-8000-000000000003',
  '80000000-0000-4000-8000-000000000012', '80000000-0000-4000-8000-000000000001']),
  'nunca devolve quem tem perfil, papel ou convite aberto');
select is_empty($$ select 1 from private.cadastros_pendentes where user_id = '80000000-0000-4000-8000-000000000010' $$,
  'o pendente vencido é apagado');

insert into private.rate_limits (chave, janela, contador) values ('teste:' || repeat('c', 64), now() - interval '3 days', 1);
set local role service_role;
select lives_ok($$ select public.limpar_contadores_srv(10000) $$, 'limpeza dos contadores');
reset role;
select ok(
  not exists (select 1 from private.rate_limits where chave = 'teste:' || repeat('c', 64))
  and exists (select 1 from private.rate_limits where chave = 'teste:' || repeat('a', 64)),
  'a limpeza tira as janelas antigas e mantém as vigentes');

select * from finish();
rollback;
