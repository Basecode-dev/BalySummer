-- Marco Civil, art. 15 (plano v3 §6, item 11; AC-3): login, envio de cupom, resgate e decisões gravam uma linha em
-- private.access_logs, deduplicada por pessoa, IP e hora. Quem chama é o `servico()` (registrarAcesso), com o código
-- da rota de cada serviço: aqui entram os códigos que os serviços usam de verdade (conta.entrar, admin.entrar,
-- cupom.enviar, resgate.pedir, moderacao.decidir, logistica.avancar). A recusa da sessão alheia ou vencida está no
-- 020_sessao_em_toda_funcao; o formato do IP e da rota, no 008_conta.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('7b000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('marco-civil:' || p, 'sha256'), 'hex');
$$;
create function pg_temp.hora(p timestamptz) returns timestamptz language sql immutable as $$
  select date_bin(interval '1 hour', p, timestamptz '2000-01-01 00:00:00+00');
$$;

-- P participante, A auditor, L logística.
insert into auth.users (id, email, email_confirmed_at, created_at, updated_at) values
  (pg_temp.u(1), 'mc-participante@teste.local', now(), now(), now()),
  (pg_temp.u(2), 'mc-auditor@teste.local', now(), now(), now()),
  (pg_temp.u(3), 'mc-logistica@teste.local', now(), now(), now());
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, origem) values
  (pg_temp.u(1), 'Paula Sintética', pg_temp.h('cpf-p'), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'teste');
insert into public.admin_roles (user_id, papel, nome, cpf_hash, origem, ativado_em) values
  (pg_temp.u(2), 'auditor',   'Ana Sintética',  pg_temp.h('cpf-a'), 'teste', now()),
  (pg_temp.u(3), 'logistica', 'Luís Sintético', pg_temp.h('cpf-l'), 'teste', now());

-- Uma ação por linha, cada uma de um IP diferente (a mesma pessoa no mesmo IP e na mesma hora vira uma linha só).
create temp table acoes (
  rota  text primary key,
  uid   uuid not null,
  sid   uuid not null,
  ip    text not null,
  novo  text,
  novo2 text
) on commit drop;
insert into acoes (rota, uid, sid, ip) values
  ('conta.entrar',      pg_temp.u(1), tests.sessao(pg_temp.u(1), 'aal1', interval '0', false), pg_temp.h('ip-1')),
  ('cupom.enviar',      pg_temp.u(1), tests.sessao(pg_temp.u(1), 'aal1', interval '0', false), pg_temp.h('ip-2')),
  ('resgate.pedir',     pg_temp.u(1), tests.sessao(pg_temp.u(1), 'aal1', interval '0', false), pg_temp.h('ip-3')),
  ('admin.entrar',      pg_temp.u(2), tests.sessao(pg_temp.u(2), 'aal2', interval '0', true),  pg_temp.h('ip-4')),
  ('moderacao.decidir', pg_temp.u(2), tests.sessao(pg_temp.u(2), 'aal2', interval '0', true),  pg_temp.h('ip-5')),
  ('logistica.avancar', pg_temp.u(3), tests.sessao(pg_temp.u(3), 'aal2', interval '0', true),  pg_temp.h('ip-6'));
-- As chamadas rodam como service_role (o papel do servidor), que só alcança o auxiliar do teste com GRANT.
grant select, update on acoes to service_role;
grant execute on function pg_temp.u(integer), pg_temp.h(text) to service_role;

-- Um acesso de P na hora anterior, pelo IP 1 (o banco não volta o relógio: a linha antiga entra direto na tabela).
insert into private.access_logs (user_id, ip_enc, ip_hash, hora, ocorrido_em, rota)
values (pg_temp.u(1), 'v1:aXY=:aXA=:dGFn', pg_temp.h('ip-1'), pg_temp.hora(now()) - interval '1 hour',
        now() - interval '1 hour', 'conta.entrar');

-- =====================================================================================================================
-- Cada ação grava a sua linha
-- =====================================================================================================================
set local role service_role;
update acoes a
   set novo = public.log_access_srv(a.uid, a.sid, 'v1:aXY=:aXA=:dGFn', a.ip, a.rota, pg_temp.h('ua'), null) ->> 'novo';
reset role;

select is_empty(
  $$ select rota || ': ' || coalesce(novo, 'nulo') from acoes where novo is distinct from 'true' $$,
  'login, envio, resgate e decisões: a primeira chamada da hora grava uma linha nova (novo = true)');
select results_eq(
  $$ select l.rota, l.user_id, l.ip_enc, l.hora, l.user_agent_hash
       from private.access_logs l
       join acoes a on a.uid = l.user_id and a.ip = l.ip_hash
      where l.ocorrido_em = now()
      order by l.rota $$,
  $$ select a.rota, a.uid, 'v1:aXY=:aXA=:dGFn'::text, pg_temp.hora(now()), pg_temp.h('ua')
       from acoes a order by a.rota $$,
  'uma linha por ação, com o código da rota, o IP só cifrado, a hora cheia e o HMAC do navegador');

-- =====================================================================================================================
-- Deduplicada por hora
-- =====================================================================================================================
set local role service_role;
update acoes a
   set novo2 = public.log_access_srv(a.uid, a.sid, 'v1:aXY=:aXA=:dGFn', a.ip, 'conta.resumo', null, null) ->> 'novo';
reset role;

select is_empty(
  $$ select rota || ': ' || coalesce(novo2, 'nulo') from acoes where novo2 is distinct from 'false' $$,
  'mesma pessoa, mesmo IP e mesma hora: a segunda ação não grava outra linha (novo = false)');
select is(
  (select count(*)::integer from private.access_logs l join acoes a on a.uid = l.user_id and a.ip = l.ip_hash
    where l.ocorrido_em = now()),
  6, 'continuam 6 linhas na hora: uma por pessoa e IP');
select is_empty(
  $$ select l.rota from private.access_logs l join acoes a on a.uid = l.user_id and a.ip = l.ip_hash
      where l.ocorrido_em = now() and l.rota = 'conta.resumo' $$,
  'a linha da hora guarda a primeira ação (a repetida não sobrescreve)');
select results_eq(
  $$ select l.hora from private.access_logs l
      where l.user_id = pg_temp.u(1) and l.ip_hash = pg_temp.h('ip-1') order by l.hora $$,
  $$ values (pg_temp.hora(now()) - interval '1 hour'), (pg_temp.hora(now())) $$,
  'mesmo IP em outra hora: outra linha (a deduplicação é por hora, não para sempre)');
select is(
  (select count(distinct l.ip_hash)::integer from private.access_logs l
    where l.user_id = pg_temp.u(1) and l.ocorrido_em = now()),
  3, 'mesma pessoa e mesma hora, outro IP: outra linha');

-- Duas chamadas simultâneas da mesma pessoa, IP e hora: o índice único deixa uma linha só (on conflict do nothing).
select throws_ok(
  $$ insert into private.access_logs (user_id, ip_enc, ip_hash, hora, rota)
     values (pg_temp.u(1), 'v1:aXY=:aXA=:dGFn', pg_temp.h('ip-2'), pg_temp.hora(now()), 'cupom.enviar') $$,
  '23505', null, 'o índice único (pessoa, IP, hora) barra a linha duplicada mesmo fora da função');

-- A trilha legal não depende de sessão alheia: a recusa não grava nada.
set local role service_role;
select throws_ok(
  $$ select public.log_access_srv(pg_temp.u(1), (select sid from acoes where rota = 'admin.entrar'),
       'v1:aXY=:aXA=:dGFn', pg_temp.h('ip-9'), 'cupom.enviar', null, null) $$,
  '28000', 'not_authenticated', 'sessão de outra pessoa: recusada, sem linha nova');
reset role;

select * from finish();
rollback;
