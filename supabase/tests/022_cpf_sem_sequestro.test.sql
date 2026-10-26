-- Cadastro sem sequestro de CPF (plano v3 §6, item 6, no banco; S-01): dois cadastros pendentes com o mesmo CPF; o
-- pendente não reserva nada, e só o primeiro que CONFIRMAR (create_profile) fica com o CPF. O outro recebe a recusa
-- neutra `cpf_indisponivel`, devolvida (sem exceção, para o rastro ficar), e a dona do CPF é avisada no sino.
-- A igualdade de tempos das respostas é do serviço (frente A); aqui, a igualdade das respostas do banco.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('7c000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('cpf-sem-sequestro:' || p, 'sha256'), 'hex');
$$;

-- A se cadastra primeiro, B depois e C por último, todos com o mesmo CPF (HMAC sintético) e ainda sem confirmar.
insert into auth.users (id, email, created_at, email_confirmed_at) values
  (pg_temp.u(1), 'cpf-a@teste.local', now(), null),
  (pg_temp.u(2), 'cpf-b@teste.local', now(), null),
  (pg_temp.u(3), 'cpf-c@teste.local', now(), null);
grant execute on function pg_temp.u(integer), pg_temp.h(text) to service_role;

create temp table resp (quem text primary key, r jsonb) on commit drop;
grant select, insert on resp to service_role;

set local role service_role;
insert into resp
select x.quem, public.signup_pending_save(x.uid, pg_temp.h('email-' || x.quem), pg_temp.h('cpf'), 'v1:aXY=:Y2lmcmE=:dGFn',
                                          '1990-01-01', false, null, null)
  from (values ('a', pg_temp.u(1)), ('b', pg_temp.u(2)), ('c', pg_temp.u(3))) as x (quem, uid);
reset role;

-- =====================================================================================================================
-- O pendente não reserva o CPF, e a resposta não diz se o CPF já está pendente noutra conta
-- =====================================================================================================================
select is_empty(
  $$ select quem from resp where r ->> 'ok' is distinct from 'true' $$,
  'os três pendentes com o mesmo CPF são aceitos (o pendente não reserva o CPF)');
select is(
  (select count(distinct (select array_agg(k order by k) from jsonb_object_keys(r) as k))::integer from resp),
  1, 'as três respostas têm a mesma forma: o 2º e o 3º não ficam sabendo do 1º');
select is(
  (select count(*)::integer from private.cadastros_pendentes
    where user_id in (pg_temp.u(1), pg_temp.u(2), pg_temp.u(3)) and cpf_hash = pg_temp.h('cpf')),
  3, 'três pendentes gravados com o mesmo CPF');
select is_empty(
  $$ select id from public.profiles where cpf_hash = pg_temp.h('cpf') $$,
  'ninguém fica com o CPF antes de confirmar');

-- A e B confirmam o e-mail; C não.
update auth.users set email_confirmed_at = now() where id in (pg_temp.u(1), pg_temp.u(2));
create temp table s (quem text primary key, sid uuid not null) on commit drop;
insert into s values
  ('a', tests.sessao(pg_temp.u(1), 'aal1', interval '0', false)),
  ('b', tests.sessao(pg_temp.u(2), 'aal1', interval '0', false)),
  ('c', tests.sessao(pg_temp.u(3), 'aal1', interval '0', false));
grant select on s to service_role;

-- =====================================================================================================================
-- Quem confirma primeiro fica com o CPF (B, que se cadastrou depois de A)
-- =====================================================================================================================
set local role service_role;
select is(
  public.create_profile(pg_temp.u(2), (select sid from s where quem = 'b'), 'Beatriz Sintética', pg_temp.h('cpf'),
                        'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-01', null, null),
  '{"ok": true}'::jsonb, 'B confirma primeiro e fica com o CPF (a ordem do cadastro não importa)');
select is(
  public.create_profile(pg_temp.u(1), (select sid from s where quem = 'a'), 'Ana Sintética', pg_temp.h('cpf'),
                        'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-01', null, null),
  '{"ok": false, "motivo": "cpf_indisponivel"}'::jsonb,
  'A confirma depois: recusa neutra, devolvida sem exceção e sem dizer de quem é o CPF');
-- C ainda não confirmou o e-mail: não descobre se o CPF está tomado (a conferência do e-mail vem antes da do CPF).
select is(
  public.create_profile(pg_temp.u(3), (select sid from s where quem = 'c'), 'Caio Sintético', pg_temp.h('cpf'),
                        'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-01', null, null),
  '{"ok": false, "motivo": "email_nao_confirmado"}'::jsonb,
  'C, sem e-mail confirmado, recebe email_nao_confirmado: sem confirmar, ninguém sonda se o CPF está tomado');
reset role;

select results_eq(
  $$ select id from public.profiles where cpf_hash = pg_temp.h('cpf') $$,
  $$ values (pg_temp.u(2)) $$,
  'o CPF fica só com B; A e C ficam sem perfil');
select is(
  (select count(*)::integer from public.notifications where user_id = pg_temp.u(2) and tipo = 'cpf_tentativa'),
  1, 'a dona do CPF (B) é avisada no sino da tentativa de A');
select results_eq(
  $$ select actor, dados from public.audit_log where acao = 'cadastro_cpf_indisponivel' and at = now() and actor = pg_temp.u(1) $$,
  $$ values (pg_temp.u(1), '{}'::jsonb) $$,
  'a tentativa fica na auditoria, com o ator e sem dado pessoal');
-- A pode refazer o cadastro? O pendente dele segue com o CPF de B e só vence em 24 h: a confirmação de novo é recusada
-- do mesmo jeito (sem sequestro na segunda tentativa).
set local role service_role;
select is(
  public.create_profile(pg_temp.u(1), (select sid from s where quem = 'a'), 'Ana Sintética', pg_temp.h('cpf'),
                        'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-01', null, null),
  '{"ok": false, "motivo": "cpf_indisponivel"}'::jsonb, 'A insiste: a mesma recusa');
reset role;

select * from finish();
rollback;
