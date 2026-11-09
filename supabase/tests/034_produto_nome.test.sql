-- produto_nome (09/11/2026): o auditor e a gestão mudam o nome do produto (só o nome; a embalagem fica). Só o servidor
-- executa, com a sessão e o papel conferidos no banco, e cada mudança gera um alerta à gestão com o antes e o depois.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('34000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
insert into auth.users (id, email) select pg_temp.u(n), 'nome-' || n || '@teste.local' from generate_series(1, 4) as n;
insert into public.admin_roles (user_id, papel, nome, origem, ativado_em) values
  (pg_temp.u(1), 'auditor', 'Ana Auditora', 'teste', now()), (pg_temp.u(2), 'gestao', 'Gil Gestão', 'teste', now()),
  (pg_temp.u(3), 'logistica', 'Lia Logística', 'teste', now()), (pg_temp.u(4), 'leitura', 'Rita Leitura', 'teste', now());
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s values
  ('a', pg_temp.u(1), tests.sessao(pg_temp.u(1), 'aal2', interval '0', true)),
  ('g', pg_temp.u(2), tests.sessao(pg_temp.u(2), 'aal2', interval '0', true)),
  ('l', pg_temp.u(3), tests.sessao(pg_temp.u(3), 'aal2', interval '0', true)),
  ('r', pg_temp.u(4), tests.sessao(pg_temp.u(4), 'aal2', interval '0', true));
create function pg_temp.nome(p text, p_sku text, p_nome text) returns jsonb language sql as $$
  select public.set_product_name((select s.uid from s where s.nome = p), (select s.sid from s where s.nome = p), p_sku, p_nome);
$$;
create function pg_temp.alertas(p_sku text) returns integer language sql as $$
  select count(*)::integer from public.audit_log a
   where a.acao = 'produto_renomeado' and a.entidade_id = p_sku and a.alerta and a.at = now();
$$;
update public.products set nome = 'Baly Limão', embalagem = '473 ml', pontos = 2 where sku = 'limao';

-- Quem executa
select has_function('public', 'set_product_name', array['uuid', 'uuid', 'text', 'text'], 'set_product_name existe');
select ok(not has_function_privilege('authenticated', 'public.set_product_name(uuid, uuid, text, text)', 'execute'),
  'o participante não chama a função direto');
select ok(not has_function_privilege('anon', 'public.set_product_name(uuid, uuid, text, text)', 'execute'),
  'o visitante não chama a função');
select ok(has_function_privilege('service_role', 'public.set_product_name(uuid, uuid, text, text)', 'execute'),
  'só o servidor executa');
select throws_ok($$ select public.set_product_name(gen_random_uuid(), gen_random_uuid(), 'limao', 'Outro Nome') $$,
  '42501', 'forbidden', 'sem sessão da equipe, recusa');
select throws_ok($$ select pg_temp.nome('l', 'limao', 'Outro Nome') $$, '42501', 'forbidden', 'logística não muda o nome');
select throws_ok($$ select pg_temp.nome('r', 'limao', 'Outro Nome') $$, '42501', 'forbidden', 'leitura não muda o nome');

-- Mudar
select is(pg_temp.nome('a', 'limao', 'Baly Limão Siciliano'),
  '{"ok": true, "sku": "limao", "nome_antes": "Baly Limão", "nome_depois": "Baly Limão Siciliano"}'::jsonb,
  'o auditor muda o nome');
select results_eq($$ select nome, embalagem, pontos from public.products where sku = 'limao' $$,
  $$ values ('Baly Limão Siciliano'::text, '473 ml'::text, 2) $$, 'só o nome muda: a embalagem e os pontos ficam');
select results_eq(
  $$ select a.actor, a.dados from public.audit_log a where a.acao = 'produto_renomeado' and a.entidade_id = 'limao' and a.at = now() $$,
  $$ values (pg_temp.u(1), '{"antes": "Baly Limão", "depois": "Baly Limão Siciliano"}'::jsonb) $$,
  'um alerta à gestão com quem mudou, o antes e o depois');
select ok('produto_renomeado' = any (private.acoes_de_alerta()), 'produto_renomeado é uma ação de alerta');
select is(private.audit_chaves('produto_renomeado'), array['antes', 'depois'], 'o painel mostra o antes e o depois');
select is(pg_temp.nome('g', 'limao', '  Baly   Limão  Siciliano ') ->> 'nome_depois', 'Baly Limão Siciliano',
  'a gestão também muda; espaços nas pontas e repetidos saem');
select is(pg_temp.alertas('limao'), 1, 'o mesmo nome (depois de arrumar os espaços) não gera outro alerta');
select is(pg_temp.nome('g', 'limao', 'Baly Limão') ->> 'nome_depois', 'Baly Limão', 'a gestão volta o nome');
select is(pg_temp.alertas('limao'), 2, 'cada mudança gera o seu alerta');

-- Recusas
select throws_ok($$ select pg_temp.nome('a', 'limao', 'B') $$, '22023', 'invalid_product_name', 'nome de 1 letra');
select throws_ok($$ select pg_temp.nome('a', 'limao', repeat('a', 81)) $$, '22023', 'invalid_product_name',
  'nome com mais de 80 caracteres');
select throws_ok($$ select pg_temp.nome('a', 'limao', '    ') $$, '22023', 'invalid_product_name', 'nome só de espaços');
select throws_ok($$ select pg_temp.nome('a', 'limao', 'Baly' || chr(7) || 'Limão') $$, '22023', 'invalid_product_name',
  'caractere de controle no nome');
select throws_ok($$ select pg_temp.nome('a', 'inexistente', 'Baly Novo') $$, 'P0002', 'product_not_found',
  'produto desconhecido');

select * from finish();
rollback;
