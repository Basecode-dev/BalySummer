-- Contas: cada participante lê só o que é dele e só as colunas previstas; nada é escrito fora das funções.
-- Os testes rodam no banco do projeto, que já tem dados (D28): cada conferência olha só o que este arquivo criou.
-- `at = now()` isola as linhas desta transação, porque `now()` é o instante em que ela começou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(48);

-- Pessoas fictícias: A e B participantes, C cadastro recém-criado (será removido), G gestão.
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'ana@teste.local'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'bia@teste.local'),
  ('cccccccc-0000-4000-8000-00000000000c', 'caio@teste.local'),
  ('99999999-0000-4000-8000-000000000009', 'gestao@teste.local');

insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, telefone_enc, uf, status, origem) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'Ana Teste', repeat('a', 64), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'v1:aXY=:Y2lmcmE=:dGFn', 'SP', 'sinalizado', 'teste'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'Bia Teste', repeat('b', 64), 'v1:aXY=:Y2lmcmE=:dGFn', '1985-06-30', 'v1:aXY=:Y2lmcmE=:dGFn', 'RJ', 'ativo', 'teste'),
  ('cccccccc-0000-4000-8000-00000000000c', 'Caio Teste', repeat('c', 64), 'v1:aXY=:Y2lmcmE=:dGFn', '2000-12-01', 'v1:aXY=:Y2lmcmE=:dGFn', 'MG', 'ativo', 'teste');

insert into public.admin_roles (user_id, papel, ativado_em) values ('99999999-0000-4000-8000-000000000009', 'gestao', now());
-- A RLS da equipe confere a sessão viva no banco (private.papel, migração d34_infra).
select set_config('t.s_gestao', tests.sessao('99999999-0000-4000-8000-000000000009', 'aal2', interval '0', true)::text, true);
-- Sessão de A para as funções do servidor (D34: escrita só por service_role, com a sessão conferida no banco).
select set_config('t.s_a', tests.sessao('aaaaaaaa-0000-4000-8000-00000000000a', 'aal1', interval '0', false)::text, true);

insert into public.consents (user_id, tipo, versao, concedido) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'regulamento', '1.0', true),
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'marketing', '1.0', false),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'regulamento', '1.0', true),
  ('cccccccc-0000-4000-8000-00000000000c', 'regulamento', '1.0', true);

insert into public.lgpd_requests (user_id, tipo) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'exclusao'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'exclusao');

insert into public.notifications (user_id, tipo, titulo, texto) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'cupom_aprovado', '+3 pontos confirmados', 'Cupom validado.'),
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'cupom_recebido', 'Cupom recebido', 'Em análise.'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'cupom_recebido', 'Cupom recebido', 'Em análise.');

insert into private.devices (device_hash, user_id) values (repeat('d', 64), 'aaaaaaaa-0000-4000-8000-00000000000a');

-- =====================================================================================================================
-- Como anônimo
-- =====================================================================================================================
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;

select throws_ok($$ select id from public.profiles $$, '42501', null, 'anon não lê perfis');
select throws_ok($$ select id from public.consents $$, '42501', null, 'anon não lê consentimentos');
select throws_ok($$ select id from public.notifications $$, '42501', null, 'anon não lê avisos');
select throws_ok(
  $$ select public.log_access_srv('aaaaaaaa-0000-4000-8000-00000000000a', current_setting('t.s_a')::uuid,
       'v1:aXY=:Y2lmcmE=:dGFn', repeat('1', 64), 'conta.entrar', null, null) $$,
  '42501', null, 'anon não grava registro de acesso');
select throws_ok(
  $$ select public.mark_notifications_read('aaaaaaaa-0000-4000-8000-00000000000a', current_setting('t.s_a')::uuid, null) $$,
  '42501', null, 'anon não marca avisos');

reset role;

-- =====================================================================================================================
-- Como a participante A
-- =====================================================================================================================
select set_config('request.jwt.claims',
  '{"sub":"aaaaaaaa-0000-4000-8000-00000000000a","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;

-- Perfil: só o próprio, e só as colunas previstas.
select results_eq(
  $$ select id, nome, uf from public.profiles $$,
  $$ values ('aaaaaaaa-0000-4000-8000-00000000000a'::uuid, 'Ana Teste', 'SP') $$,
  'A lê só o próprio perfil');
select throws_ok($$ select status from public.profiles $$, '42501', null, 'A não descobre que a conta está sinalizada');
select throws_ok($$ select cpf_hash from public.profiles $$, '42501', null, 'A não lê o hash do CPF');
select throws_ok($$ select origem, anonimizado_em from public.profiles $$, '42501', null, 'A não lê colunas internas');
select throws_ok($$ select * from public.profiles $$, '42501', null, 'select * no perfil é recusado (há colunas internas)');
select throws_ok(
  $$ update public.profiles set nome = 'Outro Nome' where id = 'aaaaaaaa-0000-4000-8000-00000000000a' $$,
  '42501', null, 'A não altera o próprio perfil por UPDATE direto');
select throws_ok(
  $$ update public.profiles set status = 'ativo' where id = 'aaaaaaaa-0000-4000-8000-00000000000a' $$,
  '42501', null, 'A não tira a própria sinalização');
select throws_ok($$ delete from public.profiles $$, '42501', null, 'A não apaga perfis');

-- Consentimentos: só os próprios, só leitura.
select is((select count(*) from public.consents), 2::bigint, 'A vê só os próprios consentimentos');
select throws_ok($$ select ip_hash from public.consents $$, '42501', null, 'A não lê o hash de IP do consentimento');
select throws_ok(
  $$ insert into public.consents (user_id, tipo, versao, concedido)
     values ('aaaaaaaa-0000-4000-8000-00000000000a', 'marketing', '1.0', true) $$,
  '42501', null, 'A não grava consentimento por INSERT direto');

-- Tabelas internas.
select throws_ok($$ select * from private.devices $$, '42501', null, 'A não lê a tabela de aparelhos');
select throws_ok($$ select * from private.access_logs $$, '42501', null, 'A não lê os registros de acesso');
select throws_ok($$ select private.notify('aaaaaaaa-0000-4000-8000-00000000000a', 'x', 'y', 'z') $$, '42501', null,
  'A não cria aviso pela função interna');

-- Pedidos LGPD: só os próprios.
select results_eq(
  $$ select user_id, status from public.lgpd_requests $$,
  $$ values ('aaaaaaaa-0000-4000-8000-00000000000a'::uuid, 'pendente') $$,
  'A vê só o próprio pedido de exclusão');
select throws_ok($$ select executado_por from public.lgpd_requests $$, '42501', null, 'A não lê quem executou o pedido');

-- Avisos: só os próprios; marcar como lido e gravar registro de acesso só pelo servidor (D34, migração conta_v2).
select is((select count(*) from public.notifications), 2::bigint, 'A vê só os próprios avisos');
select throws_ok($$ update public.notifications set lida = true $$, '42501', null, 'A não altera avisos por UPDATE direto');
select throws_ok(
  $$ select public.mark_notifications_read('aaaaaaaa-0000-4000-8000-00000000000a', current_setting('t.s_a')::uuid, null) $$,
  '42501', null, 'A não marca avisos chamando a função direto, nem com a própria sessão');
select throws_ok(
  $$ select public.log_access_srv('aaaaaaaa-0000-4000-8000-00000000000a', current_setting('t.s_a')::uuid,
       'v1:aXY=:Y2lmcmE=:dGFn', repeat('1', 64), 'conta.entrar', null, null) $$,
  '42501', null, 'A não grava registro de acesso chamando a função direto');

reset role;
set local role service_role;
select is(
  public.mark_notifications_read('aaaaaaaa-0000-4000-8000-00000000000a', current_setting('t.s_a')::uuid, null) ->> 'marcadas',
  '2', 'o servidor marca os 2 avisos de A e devolve a contagem');
reset role;
select is((select count(*) from public.notifications where user_id = 'aaaaaaaa-0000-4000-8000-00000000000a' and not lida),
  0::bigint, 'os avisos de A ficaram lidos');
set local role service_role;
select is(
  public.mark_notifications_read('aaaaaaaa-0000-4000-8000-00000000000a', current_setting('t.s_a')::uuid, null) ->> 'marcadas',
  '0', 'chamar de novo não marca nada');

-- Registro de acesso.
select lives_ok(
  $$ select public.log_access_srv('aaaaaaaa-0000-4000-8000-00000000000a', current_setting('t.s_a')::uuid,
       'v1:aXY=:Y2lmcmE=:dGFn', repeat('1', 64), 'cupom.enviar', repeat('e', 64), null) $$,
  'o servidor grava o registro de acesso de A');
select throws_ok(
  $$ select public.log_access_srv('aaaaaaaa-0000-4000-8000-00000000000a', current_setting('t.s_a')::uuid,
       '203.0.113.7', repeat('1', 64), 'conta.entrar', null, null) $$,
  '22023', 'invalid_input', 'IP em claro é recusado pelo banco');
select throws_ok(
  $$ select public.log_access_srv('aaaaaaaa-0000-4000-8000-00000000000a', current_setting('t.s_a')::uuid,
       'v1:aXY=:Y2lmcmE=:dGFn', repeat('2', 64), '/app/perfil?cpf=12345678909', null, null) $$,
  '22023', 'invalid_input', 'rota com parâmetros é recusada (evita dado pessoal no registro)');

reset role;

select results_eq(
  $$ select user_id, rota from private.access_logs where ocorrido_em = now() $$,
  $$ values ('aaaaaaaa-0000-4000-8000-00000000000a'::uuid, 'cupom.enviar') $$,
  'o registro sai com o usuário da sessão conferida no banco');
select is(
  (select count(*) from public.notifications where user_id = 'bbbbbbbb-0000-4000-8000-00000000000b' and not lida),
  1::bigint, 'o aviso de B continua não lido');

-- =====================================================================================================================
-- Como a participante B
-- =====================================================================================================================
select set_config('request.jwt.claims',
  '{"sub":"bbbbbbbb-0000-4000-8000-00000000000b","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;

select is_empty(
  $$ select 1 from public.profiles where id = 'aaaaaaaa-0000-4000-8000-00000000000a' $$,
  'B não vê o perfil de A');
select is_empty(
  $$ select 1 from public.consents where user_id = 'aaaaaaaa-0000-4000-8000-00000000000a' $$,
  'B não vê os consentimentos de A');
select is_empty(
  $$ select 1 from public.notifications where user_id = 'aaaaaaaa-0000-4000-8000-00000000000a' $$,
  'B não vê os avisos de A');
select is_empty(
  $$ select 1 from public.lgpd_requests where user_id = 'aaaaaaaa-0000-4000-8000-00000000000a' $$,
  'B não vê o pedido de A');

reset role;

-- =====================================================================================================================
-- Como gestão (com MFA)
-- =====================================================================================================================
select set_config('request.jwt.claims',
  json_build_object('sub', '99999999-0000-4000-8000-000000000009', 'role', 'authenticated', 'aal', 'aal2',
                    'session_id', current_setting('t.s_gestao'))::text, true);
set local role authenticated;

select is((select count(*) from public.lgpd_requests where at = now()), 2::bigint, 'a gestão vê a fila de pedidos de exclusão');
select is_empty($$ select 1 from public.profiles $$, 'nem a gestão lê perfis direto na tabela (só por função)');

reset role;

-- =====================================================================================================================
-- Regras gravadas no banco, mesmo para o dono
-- =====================================================================================================================
select throws_ok(
  $$ insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, telefone_enc)
     values ('99999999-0000-4000-8000-000000000009', 'Clone', repeat('a', 64), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-01', 'v1:aXY=:Y2lmcmE=:dGFn') $$,
  '23505', null, 'o mesmo CPF não entra duas vezes');
select throws_ok(
  $$ update public.profiles set cpf_enc = '12345678909' where id = 'bbbbbbbb-0000-4000-8000-00000000000b' $$,
  '23514', null, 'CPF em claro é recusado pelo banco');
select throws_ok(
  $$ update public.profiles set nome = null where id = 'bbbbbbbb-0000-4000-8000-00000000000b' $$,
  '23514', null, 'perfil ativo não fica sem nome');
select lives_ok(
  $$ update public.profiles
        set nome = null, cpf_enc = null, nascimento = null, telefone_enc = null, anonimizado_em = now()
      where id = 'bbbbbbbb-0000-4000-8000-00000000000b' $$,
  'perfil anonimizado pode ficar sem os dados pessoais');
select throws_ok(
  $$ insert into public.lgpd_requests (user_id, tipo) values ('aaaaaaaa-0000-4000-8000-00000000000a', 'exclusao') $$,
  '23505', null, 'só um pedido de exclusão pendente por conta');

select throws_ok($$ update public.consents set concedido = true $$, '42501', null, 'consents recusa UPDATE');
select throws_ok($$ delete from public.consents $$, '42501', null, 'consents recusa DELETE direto');
select throws_ok($$ truncate public.consents cascade $$, '42501', null, 'consents recusa TRUNCATE');

-- Cadastro removido por inteiro (ex.: não confirmado em 7 dias): leva junto perfil e consentimentos.
delete from auth.users where id = 'cccccccc-0000-4000-8000-00000000000c';
select is(
  (select count(*) from public.profiles where id = 'cccccccc-0000-4000-8000-00000000000c')
    + (select count(*) from public.consents where user_id = 'cccccccc-0000-4000-8000-00000000000c'),
  0::bigint, 'remover a conta inteira leva o perfil e os consentimentos em cascata');

select * from finish();
rollback;
