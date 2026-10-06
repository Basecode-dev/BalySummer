-- Catálogo: público lê só o que é de vitrine; pontos mudam só pela gestão, com histórico; estoque coerente.
begin;
create extension if not exists pgtap with schema extensions;
select plan(41);

-- P participante, G gestão.
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-0000000000a1', 'participante@teste.local'),
  ('99999999-0000-4000-8000-0000000000a9', 'gestao@teste.local');
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, telefone_enc, origem) values
  ('aaaaaaaa-0000-4000-8000-0000000000a1', 'Ana Teste', repeat('1', 64), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'v1:aXY=:Y2lmcmE=:dGFn', 'teste');
insert into public.admin_roles (user_id, papel) values ('99999999-0000-4000-8000-0000000000a9', 'gestao');

-- Produtos de resgate fictícios, um em cada estado de estoque.
insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, reservado) values
  ('Prêmio folgado',  30, 'Modelo A', 19.90, 100, 0),
  ('Prêmio no limite', 45, 'Modelo B', 29.90, 100, 92),
  ('Prêmio acabando', 60, 'Modelo C', 39.90, 100, 93),
  ('Prêmio esgotado', 75, 'Modelo D', 49.90, 10, 10);

-- =====================================================================================================================
-- Dados iniciais
-- =====================================================================================================================
select results_eq(
  $$ select sku, pontos, acelerador from public.products order by ordem $$,
  $$ values ('trad', 1, false), ('trad2', 3, false), ('trop', 1, false), ('limao', 2, true), ('mel', 1, false),
            ('cer', 1, false), ('zero', 1, false), ('kids', 1, false), ('fardo', 6, false) $$,
  'os 9 produtos do protótipo entram com os pontos provisórios');
select results_eq(
  $$ select permite_reenvio, sinaliza_conta from public.rejection_reasons order by ordem $$,
  $$ values (true, false), (true, false), (false, false), (false, true) $$,
  'os 4 motivos de reprovação entram com as regras de reenvio do plano');

-- Estado do estoque calculado pelo banco (abaixo de 8% = últimas unidades; zero = esgotado).
select results_eq(
  $$ select estado, disponivel from public.reward_products order by faixa_pontos $$,
  $$ values ('disponivel', 100), ('disponivel', 8), ('ultimas_unidades', 7), ('esgotado', 0) $$,
  'o estado do estoque segue a regra do protótipo');

-- =====================================================================================================================
-- Como anônimo (vitrine do site)
-- =====================================================================================================================
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;

select is((select count(*) from public.products where ativo), 9::bigint, 'anon lê o catálogo');
select throws_ok($$ select qtd_alerta from public.products $$, '42501', null, 'anon não lê o limite do antifraude');
select is((select count(*) from public.reward_products where estado = 'esgotado'), 1::bigint, 'anon lê o estado do estoque');
select throws_ok($$ select disponivel from public.reward_products $$, '42501', null, 'anon não lê a quantidade em estoque');
select throws_ok($$ select estoque_total, reservado from public.reward_products $$, '42501', null, 'anon não lê os números internos do estoque');
select throws_ok($$ select valor_mercado from public.reward_products $$, '42501', null, 'anon não lê o valor de mercado');
select throws_ok($$ select texto from public.rejection_reasons $$, '42501', null, 'anon não lê motivos de reprovação');
select throws_ok($$ update public.products set pontos = 100 $$, '42501', null, 'anon não altera pontos');
select throws_ok($$ update public.reward_products set estoque_total = 0 $$, '42501', null, 'anon não altera estoque');
select throws_ok($$ select public.set_product_points('trad', 100) $$, '42501', null, 'anon não chama a função de pontos');

reset role;

-- =====================================================================================================================
-- Como participante
-- =====================================================================================================================
select set_config('request.jwt.claims',
  '{"sub":"aaaaaaaa-0000-4000-8000-0000000000a1","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;

select is((select count(*) from public.products), 9::bigint, 'participante lê o catálogo');
select is((select disponivel from public.reward_products where faixa_pontos = 60), 7, 'participante vê a quantidade disponível');
select throws_ok($$ select estoque_total from public.reward_products $$, '42501', null, 'participante não lê o estoque total');
select throws_ok($$ select valor_mercado from public.reward_products $$, '42501', null, 'participante não lê o valor de mercado');
select is((select count(*) from public.rejection_reasons), 4::bigint, 'participante lê os motivos (para entender uma reprovação)');
select throws_ok($$ select sinaliza_conta from public.rejection_reasons $$, '42501', null, 'participante não vê qual motivo sinaliza a conta');
select is_empty($$ select 1 from public.product_points_history $$, 'participante não vê o histórico de pontos');
select throws_ok($$ select * from private.stores $$, '42501', null, 'participante não lê o cache de lojas');
select throws_ok($$ update public.products set pontos = 100 where sku = 'trad' $$, '42501', null, 'participante não altera pontos por UPDATE');
select throws_ok($$ select public.set_product_points('trad', 100) $$, '42501', 'forbidden', 'participante não altera pontos pela função');
select throws_ok($$ update public.reward_products set reservado = 0 $$, '42501', null, 'participante não mexe no estoque');

reset role;

-- =====================================================================================================================
-- Como gestão
-- =====================================================================================================================
select set_config('request.jwt.claims',
  '{"sub":"99999999-0000-4000-8000-0000000000a9","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$ select public.set_product_points('limao', 3) $$, '42501', 'forbidden', 'gestão sem MFA não altera pontos');
reset role;

select set_config('request.jwt.claims',
  '{"sub":"99999999-0000-4000-8000-0000000000a9","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;

select lives_ok($$ select public.set_product_points('limao', 3) $$, 'gestão altera os pontos do Baly Limão');
select is((select pontos from public.products where sku = 'limao'), 3, 'o produto passa a valer 3 pontos');
select results_eq(
  $$ select sku, pontos_antes, pontos_depois, alterado_por from public.product_points_history $$,
  $$ values ('limao', 2, 3, '99999999-0000-4000-8000-0000000000a9'::uuid) $$,
  'a alteração fica no histórico, com quem alterou');
select results_eq(
  $$ select entidade_id, dados from public.audit_log where acao = 'pontos_do_produto_alterados' $$,
  $$ values ('limao', '{"antes": 2, "depois": 3}'::jsonb) $$,
  'a alteração vai para a auditoria');
select lives_ok($$ select public.set_product_points('limao', 3) $$, 'repetir o mesmo valor é aceito');
select is((select count(*) from public.product_points_history), 1::bigint, 'repetir o mesmo valor não gera histórico novo');
select throws_ok($$ select public.set_product_points('limao', 0) $$, '22023', 'invalid_points', 'zero ponto é recusado');
select throws_ok($$ select public.set_product_points('limao', null) $$, '22023', 'invalid_points', 'valor nulo é recusado');
select throws_ok($$ select public.set_product_points('inexistente', 2) $$, 'P0002', 'product_not_found', 'produto desconhecido é recusado');
select throws_ok($$ update public.products set pontos = 9 where sku = 'limao' $$, '42501', null, 'nem a gestão altera pontos por UPDATE direto');

reset role;

-- =====================================================================================================================
-- Regras gravadas no banco, mesmo para o dono
-- =====================================================================================================================
select throws_ok($$ update public.reward_products set reservado = 101 where faixa_pontos = 30 $$, '23514', null,
  'o estoque não fica negativo');
select throws_ok($$ update public.reward_products set entregue = 1 where faixa_pontos = 30 $$, '23514', null,
  'não se entrega mais do que foi reservado');
select throws_ok($$ update public.products set pontos = 0 where sku = 'trad' $$, '23514', null, 'produto não vale zero ponto');
select throws_ok(
  $$ insert into public.products (sku, nome, embalagem, pontos, qtd_alerta) values ('SKU Inválido', 'X Y', '1 L', 1, 12) $$,
  '23514', null, 'SKU fora do formato é recusado');
select throws_ok($$ update public.product_points_history set pontos_depois = 99 $$, '42501', null, 'o histórico de pontos recusa UPDATE');
select throws_ok($$ delete from public.product_points_history $$, '42501', null, 'o histórico de pontos recusa DELETE');

select * from finish();
rollback;
