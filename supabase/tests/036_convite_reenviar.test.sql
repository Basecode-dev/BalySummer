-- convite_reenviar (10/11/2026, pedido da Baly): "Reenviar convite" na tela Equipe. Só a gestão, só o servidor, só
-- para convite pendente (nem aceito, nem revogado, e-mail ainda não confirmado), vencido ou não: renova as 24 h, avisa
-- a gestão e devolve o e-mail ao servidor, que reenvia o código pelo Auth. Conta no mesmo limite dos convites.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('36000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('convite-reenviar:' || p, 'sha256'), 'hex');
$$;
-- G gestão; A auditor ativo; N convite pendente; V convite vencido; X revogado; C convidado que já confirmou o e-mail.
insert into auth.users (id, email, email_confirmed_at, invited_at, created_at) values
  (pg_temp.u(1), 'cr-gestao@teste.local', now(), null, now()),
  (pg_temp.u(2), 'cr-auditor@teste.local', now(), null, now()),
  (pg_temp.u(10), 'cr-pendente@teste.local', null, now() - interval '3 hours', now() - interval '3 hours'),
  (pg_temp.u(11), 'cr-vencido@teste.local', null, now() - interval '2 days', now() - interval '2 days'),
  (pg_temp.u(12), 'cr-revogado@teste.local', now() - interval '9 days', now() - interval '10 days', now() - interval '10 days'),
  (pg_temp.u(13), 'cr-confirmado@teste.local', now(), now() - interval '1 day', now() - interval '1 day');
insert into public.admin_roles (user_id, papel, nome, cpf_hash, origem, ativado_em, revogado_em, convite_expira_em) values
  (pg_temp.u(1), 'gestao', 'Gestão Teste', pg_temp.h('g'), 'teste', now(), null, null),
  (pg_temp.u(2), 'auditor', 'Auditor Ativo', pg_temp.h('a'), 'teste', now(), null, null),
  (pg_temp.u(10), 'auditor', 'Nina Pendente', pg_temp.h('n'), 'teste', null, null, now() + interval '20 hours'),
  (pg_temp.u(11), 'logistica', 'Vera Vencida', pg_temp.h('v'), 'teste', null, null, now() - interval '1 day'),
  (pg_temp.u(12), 'auditor', 'Xavier Revogado', pg_temp.h('x'), 'teste', now() - interval '9 days', now() - interval '1 day', null),
  (pg_temp.u(13), 'auditor', 'Caio Confirmado', pg_temp.h('c'), 'teste', null, null, now() + interval '10 hours');
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s values
  ('g', pg_temp.u(1), tests.sessao(pg_temp.u(1), 'aal2', interval '0', true)),
  ('a', pg_temp.u(2), tests.sessao(pg_temp.u(2), 'aal2', interval '0', true));
create function pg_temp.reenviar(p text, p_user integer) returns jsonb language sql as $$
  select public.staff_invite_resend((select s.uid from s where s.nome = p), (select s.sid from s where s.nome = p),
                                    pg_temp.u(p_user));
$$;

-- Quem executa
select ok(not has_function_privilege('authenticated', 'public.staff_invite_resend(uuid, uuid, uuid)', 'execute'),
  'o participante não chama a função direto');
select ok(has_function_privilege('service_role', 'public.staff_invite_resend(uuid, uuid, uuid)', 'execute'),
  'só o servidor executa');
select throws_ok($$ select pg_temp.reenviar('a', 10) $$, '42501', 'forbidden', 'só a gestão reenvia convite');
select throws_ok($$ select public.staff_invite_resend(pg_temp.u(1), gen_random_uuid(), pg_temp.u(10)) $$, '42501',
  'forbidden', 'sem a sessão da gestão, recusa');

-- Convite pendente: renova as 24 h e devolve o e-mail
select is(pg_temp.reenviar('g', 10) - 'expira_em', '{"ok": true, "email": "cr-pendente@teste.local"}'::jsonb,
  'convite pendente: ok, com o e-mail para o servidor reenviar pelo Auth');
select ok((select convite_expira_em between now() + interval '23 hours 59 minutes' and now() + interval '24 hours 1 minute'
             from public.admin_roles where user_id = pg_temp.u(10)),
  'o prazo do convite volta a ser de 24 h');
select results_eq(
  $$ select a.actor, a.dados from public.audit_log a
      where a.acao = 'convite_criado' and a.entidade_id = pg_temp.u(10)::text and a.alerta and a.at = now() $$,
  $$ values (pg_temp.u(1), '{"papel": "auditor", "reconvite": "reenvio"}'::jsonb) $$,
  'alerta à gestão, com o papel e o reenvio (sem dado pessoal)');
select is(pg_temp.reenviar('g', 11) ->> 'ok', 'true', 'convite vencido também se reenvia (e volta a valer 24 h)');
select is((select papel || ' ' || nome from public.admin_roles where user_id = pg_temp.u(11)), 'logistica Vera Vencida',
  'o papel e o nome continuam os do convite');

-- O que não é convite pendente
select is(pg_temp.reenviar('g', 2), '{"ok": false, "motivo": "invite_not_pending"}'::jsonb, 'quem já está na equipe');
select is(pg_temp.reenviar('g', 12), '{"ok": false, "motivo": "invite_not_pending"}'::jsonb, 'revogado: só convidando de novo');
select is(pg_temp.reenviar('g', 13), '{"ok": false, "motivo": "invite_not_pending"}'::jsonb,
  'e-mail já confirmado (conta que não é mais convite)');
select is(pg_temp.reenviar('g', 99), '{"ok": false, "motivo": "invite_not_pending"}'::jsonb, 'pessoa desconhecida');

select * from finish();
rollback;
