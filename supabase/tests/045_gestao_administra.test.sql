-- gestao_administra_e_teto_300 (24/11/2026; P-332): a gestão faz o que o administrador faz (faixas, CPFs impedidos,
-- canal de atendimento), com as mesmas exigências de sessão; o teto de decisões da moderação é 300 por hora, por pessoa.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou; as faixas
-- ativas de antes saem do caminho dentro da transação (desfeita no fim).
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('ed000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('gestao-administra:' || p, 'sha256'), 'hex');
$$;

update public.reward_products set ativo = false where ativo;

-- 1 participante com 97.600 pontos (acima de qualquer participante do banco do projeto, para a faixa de teste); equipe: 20 gestão, 21 logística, 22 auditor sem a marca, 23 gestão com aal1.
insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 'gadm-' || n || '@teste.local', now() from unnest(array[1, 20, 21, 22, 23]) as n;
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, status, origem)
values (pg_temp.u(1), 'Sintética Gadm', pg_temp.h('cpf-1'), 'v1:aXY=:Y2lmcmE=:dGFn', date '1990-01-15', 'ativo', 'teste');
insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, status, pontos_declarados,
                             pontos_aprovados, reviewed_at)
values (pg_temp.u(1), lpad('9', 44, '6'), '12345678000190', 'SP', '2611', '001', '000000001', 'aprovado', 120, 120, now());
insert into public.points_ledger (user_id, tipo, valor, receipt_id)
select pg_temp.u(1), 'credito_cupom', 97600, r.id from public.receipts r where r.user_id = pg_temp.u(1);
insert into public.admin_roles (user_id, papel, nome, origem, ativado_em, adm) values
  (pg_temp.u(20), 'gestao', 'Gil Gadm', 'teste', now(), false),
  (pg_temp.u(21), 'logistica', 'Lia Gadm', 'teste', now(), false),
  (pg_temp.u(22), 'auditor', 'Ana Gadm', 'teste', now(), false),
  (pg_temp.u(23), 'gestao', 'Gal Gadm', 'teste', now(), false);
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s values
  ('g', pg_temp.u(20), tests.sessao(pg_temp.u(20), 'aal2', interval '0', true)),
  ('l', pg_temp.u(21), tests.sessao(pg_temp.u(21), 'aal2', interval '0', true)),
  ('a', pg_temp.u(22), tests.sessao(pg_temp.u(22), 'aal2', interval '0', true)),
  ('g_aal1', pg_temp.u(23), tests.sessao(pg_temp.u(23), 'aal1', interval '0', false));
create function pg_temp.uid(p text) returns uuid language sql stable as $$ select s.uid from s where s.nome = p $$;
create function pg_temp.sid(p text) returns uuid language sql stable as $$ select s.sid from s where s.nome = p $$;

-- =====================================================================================================================
select is((select valor from public.settings where chave = 'mod_decisoes_hora'), 'null'::jsonb,
  'sem teto de decisões por hora (era 300; a S-27 tirou, a pedido da Baly)');
select ok(pg_temp.u(22) is not null and position('reviewed_by = p_staff' in pg_get_functiondef('private.decisoes_na_hora(uuid)'::regprocedure)) > 0,
  'o teto conta só as decisões de quem decide (por pessoa)');

select results_eq(
  $$ select private.eh_adm(pg_temp.uid('g'), pg_temp.sid('g')), private.eh_adm(pg_temp.uid('g_aal1'), pg_temp.sid('g_aal1')),
            private.eh_adm(pg_temp.uid('l'), pg_temp.sid('l')), private.eh_adm(pg_temp.uid('a'), pg_temp.sid('a')) $$,
  $$ values (true, false, false, false) $$,
  'eh_adm: a gestão com papel válido administra; gestão sem TOTP, logística e auditor sem a marca, não');
select results_eq(
  $$ select (x ->> 'adm')::boolean, x -> 'telas' ? 'impedidos', x -> 'telas' ? 'atendimento', x -> 'telas' ? 'catalogo'
       from (select public.staff_me(pg_temp.uid('g'), pg_temp.sid('g')) as x) t $$,
  $$ values (true, true, true, true) $$,
  'admin eu: a gestão é administradora e vê prêmios, CPFs impedidos e atendimento');
select is((public.staff_me(pg_temp.uid('l'), pg_temp.sid('l')) ->> 'adm')::boolean, false, 'a logística não é administradora');

-- A gestão cria e ativa uma faixa: a ativação concede na hora a quem já passou dela.
select set_config('t.w', (public.create_reward(pg_temp.uid('g'), pg_temp.sid('g'), 'Gadm Faixa', 97500, 'Kit Gadm', 10, 5,
                                               'ed000000-0000-4000-8000-00000000a001', 0) ->> 'id'), true);
select ok(current_setting('t.w')::bigint > 0, 'a gestão cria a faixa (nasce inativa)');
select is(public.set_reward_active(pg_temp.uid('g'), pg_temp.sid('g'), current_setting('t.w')::bigint, true) -> 'retroativos' ->> 'concedidos',
  '1', 'a gestão ativa a faixa (97.500) e o participante que já passou dela recebe o brinde na hora');
select is((select count(*)::integer from public.redemptions d
            where d.user_id = pg_temp.u(1) and d.reward_product_id = current_setting('t.w')::bigint), 1, 'o brinde existe');
select throws_ok(format($$ select public.set_reward_active(pg_temp.uid('l'), pg_temp.sid('l'), %s, false) $$, current_setting('t.w')),
  '42501', 'forbidden', 'a logística não desativa faixa');
select throws_ok(format($$ select public.set_reward_active(pg_temp.uid('g_aal1'), pg_temp.sid('g_aal1'), %s, false) $$,
                        current_setting('t.w')),
  '42501', 'forbidden', 'a gestão sem TOTP (aal1) não desativa faixa');
select is(public.update_reward(pg_temp.uid('g'), pg_temp.sid('g'), current_setting('t.w')::bigint, null, null, null, 12, null, null) ->> 'ok',
  'true', 'a gestão edita o valor de mercado da faixa');

-- CPFs impedidos e canal de atendimento.
select is(public.impedido_add(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.h('cpf-impedido'), '***.111.222-**',
                              'funcionário da Baly informado') ->> 'ok', 'true', 'a gestão adiciona um CPF impedido');
select is(public.set_support_url(pg_temp.uid('g'), pg_temp.sid('g'), 'https://wa.me/5548999999999') ->> 'ok', 'true',
  'a gestão muda o canal de atendimento');
select throws_ok($$ select public.set_support_url(pg_temp.uid('a'), pg_temp.sid('a'), 'https://wa.me/5548999999999') $$,
  '42501', 'forbidden', 'o auditor sem a marca continua sem mudar o canal');

select * from finish();
rollback;
