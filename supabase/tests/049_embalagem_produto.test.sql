-- embalagem_produto (S-17, 26/11/2026): o auditor e a gestão editam o nome e a embalagem do produto. Só o servidor
-- executa, com a sessão e o papel conferidos no banco; cada campo que muda gera o seu alerta à gestão com o antes e o
-- depois. O Baly Kids passa a 220 ml.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(31);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('49000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
insert into auth.users (id, email) select pg_temp.u(n), 'embalagem-' || n || '@teste.local' from generate_series(1, 4) as n;
insert into public.admin_roles (user_id, papel, nome, origem, ativado_em) values
  (pg_temp.u(1), 'auditor', 'Ana Auditora', 'teste', now()), (pg_temp.u(2), 'gestao', 'Gil Gestão', 'teste', now()),
  (pg_temp.u(3), 'logistica', 'Lia Logística', 'teste', now()), (pg_temp.u(4), 'leitura', 'Rita Leitura', 'teste', now());
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s values
  ('a', pg_temp.u(1), tests.sessao(pg_temp.u(1), 'aal2', interval '0', true)),
  ('g', pg_temp.u(2), tests.sessao(pg_temp.u(2), 'aal2', interval '0', true)),
  ('l', pg_temp.u(3), tests.sessao(pg_temp.u(3), 'aal2', interval '0', true)),
  ('r', pg_temp.u(4), tests.sessao(pg_temp.u(4), 'aal2', interval '0', true));
create function pg_temp.editar(p text, p_sku text, p_nome text, p_embalagem text) returns jsonb language sql as $$
  select public.edit_product((select s.uid from s where s.nome = p), (select s.sid from s where s.nome = p),
                             p_sku, p_nome, p_embalagem);
$$;
create function pg_temp.alertas(p_acao text, p_sku text) returns integer language sql as $$
  select count(*)::integer from public.audit_log a
   where a.acao = p_acao and a.entidade_id = p_sku and a.alerta and a.at = now();
$$;
update public.products set nome = 'Baly Limão', embalagem = '473 ml', pontos = 2 where sku = 'limao';

-- Quem executa
select has_function('public', 'edit_product', array['uuid', 'uuid', 'text', 'text', 'text'], 'edit_product existe');
select ok(not has_function_privilege('authenticated', 'public.edit_product(uuid, uuid, text, text, text)', 'execute'),
  'o participante não chama a função direto');
select ok(not has_function_privilege('anon', 'public.edit_product(uuid, uuid, text, text, text)', 'execute'),
  'o visitante não chama a função');
select ok(has_function_privilege('service_role', 'public.edit_product(uuid, uuid, text, text, text)', 'execute'),
  'só o servidor executa');
select throws_ok($$ select public.edit_product(gen_random_uuid(), gen_random_uuid(), 'limao', 'Baly Limão', '2 L') $$,
  '42501', 'forbidden', 'sem sessão da equipe, recusa');
select throws_ok($$ select pg_temp.editar('l', 'limao', 'Baly Limão', '2 L') $$, '42501', 'forbidden',
  'logística não edita o produto');
select throws_ok($$ select pg_temp.editar('r', 'limao', 'Baly Limão', '2 L') $$, '42501', 'forbidden',
  'leitura não edita o produto');
select has_function('public', 'set_product_name', array['uuid', 'uuid', 'text', 'text'],
  'set_product_name continua (a CLI e o site antes do deploy)');

-- Só a embalagem
select is(pg_temp.editar('a', 'limao', 'Baly Limão', '1 L'),
  '{"ok": true, "sku": "limao", "nome_antes": "Baly Limão", "nome_depois": "Baly Limão", "embalagem_antes": "473 ml", "embalagem_depois": "1 L"}'::jsonb,
  'o auditor muda a embalagem');
select results_eq($$ select nome, embalagem, pontos from public.products where sku = 'limao' $$,
  $$ values ('Baly Limão'::text, '1 L'::text, 2) $$, 'só a embalagem muda: o nome e os pontos ficam');
select results_eq(
  $$ select a.actor, a.dados from public.audit_log a
      where a.acao = 'produto_embalagem_alterada' and a.entidade_id = 'limao' and a.at = now() $$,
  $$ values (pg_temp.u(1), '{"antes": "473 ml", "depois": "1 L"}'::jsonb) $$,
  'um alerta à gestão com quem mudou, o antes e o depois da embalagem');
select is(pg_temp.alertas('produto_renomeado', 'limao'), 0, 'o nome igual não gera alerta de nome');
select ok('produto_embalagem_alterada' = any (private.acoes_de_alerta()), 'produto_embalagem_alterada é uma ação de alerta');
select is(private.audit_chaves('produto_embalagem_alterada'), array['antes', 'depois'], 'o painel mostra o antes e o depois');
select is(private.audit_chaves('produto_renomeado'), array['antes', 'depois'], 'o nome continua mostrando o antes e o depois');

-- O nome e a embalagem juntos
select is(pg_temp.editar('g', 'limao', 'Baly Limão Siciliano', '2 L') - 'sku' - 'ok',
  '{"nome_antes": "Baly Limão", "nome_depois": "Baly Limão Siciliano", "embalagem_antes": "1 L", "embalagem_depois": "2 L"}'::jsonb,
  'a gestão muda o nome e a embalagem de uma vez');
select is(pg_temp.alertas('produto_renomeado', 'limao'), 1, 'um alerta pelo nome');
select is(pg_temp.alertas('produto_embalagem_alterada', 'limao'), 2, 'e outro pela embalagem');
select is(pg_temp.editar('a', 'limao', '  Baly   Limão  Siciliano ', E' 2\tL ') ->> 'embalagem_depois', '2 L',
  'espaços nas pontas e repetidos saem (também a tabulação)');
select is(pg_temp.alertas('produto_renomeado', 'limao') + pg_temp.alertas('produto_embalagem_alterada', 'limao'), 3,
  'nada mudou (depois de arrumar os espaços): nenhum alerta novo');
select is((select updated_at from public.products where sku = 'limao'), now(), 'a linha do produto marca a mudança');

-- Recusas
select throws_ok($$ select pg_temp.editar('a', 'limao', 'Baly Limão', '') $$, '22023', 'invalid_product_packaging',
  'embalagem vazia');
select throws_ok($$ select pg_temp.editar('a', 'limao', 'Baly Limão', '   ') $$, '22023', 'invalid_product_packaging',
  'embalagem só de espaços');
select throws_ok($$ select pg_temp.editar('a', 'limao', 'Baly Limão', repeat('a', 41)) $$, '22023',
  'invalid_product_packaging', 'embalagem com mais de 40 caracteres');
select throws_ok($$ select pg_temp.editar('a', 'limao', 'Baly Limão', '2' || chr(7) || 'L') $$, '22023',
  'invalid_product_packaging', 'caractere de controle na embalagem');
select throws_ok($$ select pg_temp.editar('a', 'limao', 'Baly Limão', null) $$, '22023', 'invalid_product_packaging',
  'embalagem nula');
select throws_ok($$ select pg_temp.editar('a', 'limao', 'B', '2 L') $$, '22023', 'invalid_product_name',
  'nome de 1 letra');
select throws_ok($$ select pg_temp.editar('a', 'limao', 'Baly' || chr(7) || 'Limão', '2 L') $$, '22023',
  'invalid_product_name', 'caractere de controle no nome');
select throws_ok($$ select pg_temp.editar('a', 'inexistente', 'Baly Novo', '2 L') $$, 'P0002', 'product_not_found',
  'produto desconhecido');
select results_eq($$ select nome, embalagem from public.products where sku = 'limao' $$,
  $$ values ('Baly Limão Siciliano'::text, '2 L'::text) $$, 'a recusa não muda nada');

-- O Baly Kids em 220 ml (as duas entradas do Anexo I); o SKU e os pontos ficam
select results_eq(
  $$ select sku, embalagem, pontos from public.products where sku in ('kids_sabores_200', 'kids_limao_200') order by sku $$,
  $$ values ('kids_limao_200'::text, '220 ml'::text, 3), ('kids_sabores_200'::text, '220 ml'::text, 2) $$,
  'o Baly Kids está em 220 ml, com os mesmos pontos');

select * from finish();
rollback;
