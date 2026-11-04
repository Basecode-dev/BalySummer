-- Catálogo: público lê só o que é de vitrine; pontos mudam só pela equipe (servidor), com histórico; estoque coerente.
-- Os testes rodam no banco do projeto, que já tem dados (D28): cada conferência olha só o que este arquivo criou.
-- `at = now()` isola as linhas desta transação, porque `now()` é o instante em que ela começou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(42);

-- P participante, G gestão.
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-0000000000a1', 'participante@teste.local'),
  ('99999999-0000-4000-8000-0000000000a9', 'gestao@teste.local');
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, telefone_enc, origem) values
  ('aaaaaaaa-0000-4000-8000-0000000000a1', 'Ana Teste', repeat('1', 64), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'v1:aXY=:Y2lmcmE=:dGFn', 'teste');
insert into public.admin_roles (user_id, papel, ativado_em) values ('99999999-0000-4000-8000-0000000000a9', 'gestao', now());
-- A RLS da equipe confere a sessão viva no banco (private.papel, migração d34_infra).
select set_config('t.s_gestao', tests.sessao('99999999-0000-4000-8000-0000000000a9', 'aal2', interval '0', true)::text, true);
select set_config('t.s_gestao_aal1', tests.sessao('99999999-0000-4000-8000-0000000000a9', 'aal1', interval '0', false)::text, true);
select set_config('t.s_part', tests.sessao('aaaaaaaa-0000-4000-8000-0000000000a1')::text, true);
-- set_product_points na D34 desde a catalogo_v2 (só o servidor, com a sessão e o papel conferidos no banco).
create function pg_temp.pontos(p_ator text, p_sessao text, p_sku text, p_pontos integer) returns jsonb language sql as $$
  select public.set_product_points(p_ator::uuid, current_setting(p_sessao)::uuid, p_sku, p_pontos);
$$;

-- Produtos de resgate fictícios, um em cada estado de estoque.
insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, reservado) values
  ('Prêmio folgado',  30, 'Modelo A', 19.90, 100, 0),
  ('Prêmio no limite', 45, 'Modelo B', 29.90, 100, 92),
  ('Prêmio acabando', 60, 'Modelo C', 39.90, 100, 93),
  ('Prêmio esgotado', 75, 'Modelo D', 49.90, 10, 10);

-- =====================================================================================================================
-- Dados iniciais
-- =====================================================================================================================
-- Desde a regulamento_oficial (Anexo I), os provisórios ficam inativos e sem acelerador, com os pontos de 06/10.
select results_eq(
  $$ select sku, pontos, acelerador, ativo from public.products
      where sku in ('trad', 'trad2', 'trop', 'limao', 'mel', 'cer', 'zero', 'kids', 'fardo') order by ordem $$,
  $$ values ('trad', 1, false, false), ('trad2', 3, false, false), ('trop', 1, false, false), ('limao', 2, false, false),
            ('mel', 1, false, false), ('cer', 1, false, false), ('zero', 1, false, false), ('kids', 1, false, false),
            ('fardo', 6, false, false) $$,
  'os 9 produtos do protótipo continuam com os pontos provisórios, inativos e sem acelerador (regulamento oficial)');
select results_eq(
  $$ select permite_reenvio, sinaliza_conta from public.rejection_reasons where id <= 4 order by ordem $$,
  $$ values (true, false), (false, false), (false, false), (false, true) $$,
  'os 4 motivos de reprovação com as regras de reenvio: só "Foto ilegível" reenvia ("Itens não conferem" mudou na '
  'moderacao_v2, DECISOES-DIA-0 §2)');

-- Estado do estoque calculado pelo banco (abaixo de 8% = últimas unidades; zero = esgotado).
select results_eq(
  $$ select estado, disponivel from public.reward_products where nome like 'Prêmio %' and created_at = now()
      order by faixa_pontos $$,
  $$ values ('disponivel', 100), ('disponivel', 8), ('ultimas_unidades', 7), ('esgotado', 0) $$,
  'o estado do estoque segue a regra do protótipo');

-- =====================================================================================================================
-- Como anônimo (vitrine do site)
-- =====================================================================================================================
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;

select ok((select count(*) from public.products where ativo) >= 9, 'anon lê o catálogo');
select throws_ok($$ select qtd_alerta from public.products $$, '42501', null, 'anon não lê o limite do antifraude');
-- S-09 (brindes_por_faixa): o estoque é só controle interno; o visitante vê a faixa, nunca "Esgotado".
select throws_ok($$ select estado from public.reward_products $$, '42501', null, 'anon não lê o estado do estoque (S-09)');
select throws_ok($$ select disponivel from public.reward_products $$, '42501', null, 'anon não lê a quantidade em estoque');
select throws_ok($$ select estoque_total, reservado from public.reward_products $$, '42501', null, 'anon não lê os números internos do estoque');
select throws_ok($$ select valor_mercado from public.reward_products $$, '42501', null, 'anon não lê o valor de mercado');
select throws_ok($$ select texto from public.rejection_reasons $$, '42501', null, 'anon não lê motivos de reprovação');
select throws_ok($$ update public.products set pontos = 100 $$, '42501', null, 'anon não altera pontos');
select throws_ok($$ update public.reward_products set estoque_total = 0 $$, '42501', null, 'anon não altera estoque');
select throws_ok($$ select public.set_product_points(gen_random_uuid(), gen_random_uuid(), 'trad', 100) $$, '42501', null,
  'anon não chama a função de pontos');

reset role;

-- =====================================================================================================================
-- Como participante
-- =====================================================================================================================
select set_config('request.jwt.claims',
  '{"sub":"aaaaaaaa-0000-4000-8000-0000000000a1","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;

select ok((select count(*) from public.products) >= 9, 'participante lê o catálogo');
select throws_ok($$ select disponivel, estado from public.reward_products $$, '42501', null,
  'participante não lê a quantidade nem o estado do estoque (S-09: só interno)');
select throws_ok($$ select estoque_total from public.reward_products $$, '42501', null, 'participante não lê o estoque total');
select throws_ok($$ select valor_mercado from public.reward_products $$, '42501', null, 'participante não lê o valor de mercado');
select ok((select count(*) from public.rejection_reasons) >= 4, 'participante lê os motivos (para entender uma reprovação)');
select throws_ok($$ select sinaliza_conta from public.rejection_reasons $$, '42501', null, 'participante não vê qual motivo sinaliza a conta');
select throws_ok($$ select 1 from public.product_points_history $$, '42501', null,
  'participante não lê o histórico de pontos (a equipe lê por função, S-08)');
select throws_ok($$ select * from private.stores $$, '42501', null, 'participante não lê o cache de lojas');
select throws_ok($$ update public.products set pontos = 100 where sku = 'trad' $$, '42501', null, 'participante não altera pontos por UPDATE');
select throws_ok($$ select public.set_product_points('aaaaaaaa-0000-4000-8000-0000000000a1', current_setting('t.s_part')::uuid, 'trad', 100) $$,
  '42501', null, 'participante não altera pontos pela função (nem a chama pela API)');
select throws_ok($$ update public.reward_products set reservado = 0 $$, '42501', null, 'participante não mexe no estoque');

reset role;

-- =====================================================================================================================
-- Como gestão
-- =====================================================================================================================
select throws_ok($$ select pg_temp.pontos('aaaaaaaa-0000-4000-8000-0000000000a1', 't.s_part', 'limao', 3) $$, '42501', 'forbidden',
  'participante não altera pontos nem pelo servidor');
select throws_ok($$ select pg_temp.pontos('99999999-0000-4000-8000-0000000000a9', 't.s_gestao_aal1', 'limao', 3) $$, '42501', 'forbidden',
  'gestão sem MFA não altera pontos');

select lives_ok($$ select pg_temp.pontos('99999999-0000-4000-8000-0000000000a9', 't.s_gestao', 'limao', 3) $$,
  'gestão altera os pontos do Baly Limão');
select is((select pontos from public.products where sku = 'limao'), 3, 'o produto passa a valer 3 pontos');
select results_eq(
  $$ select sku, pontos_antes, pontos_depois, alterado_por from public.product_points_history where at = now() $$,
  $$ values ('limao', 2, 3, '99999999-0000-4000-8000-0000000000a9'::uuid) $$,
  'a alteração fica no histórico, com quem alterou');
select results_eq(
  $$ select entidade_id, dados from public.audit_log where acao = 'pontos_produto_alterados' and at = now() $$,
  $$ values ('limao', '{"antes": 2, "depois": 3}'::jsonb) $$,
  'a alteração vai para a auditoria (como alerta à gestão, §4.5)');
select lives_ok($$ select pg_temp.pontos('99999999-0000-4000-8000-0000000000a9', 't.s_gestao', 'limao', 3) $$, 'repetir o mesmo valor é aceito');
select is((select count(*) from public.product_points_history where at = now()), 1::bigint,
  'repetir o mesmo valor não gera histórico novo');
select throws_ok($$ select pg_temp.pontos('99999999-0000-4000-8000-0000000000a9', 't.s_gestao', 'limao', 0) $$, '22023', 'invalid_points',
  'zero ponto é recusado');
select throws_ok($$ select pg_temp.pontos('99999999-0000-4000-8000-0000000000a9', 't.s_gestao', 'limao', null) $$, '22023', 'invalid_points',
  'valor nulo é recusado');
select throws_ok($$ select pg_temp.pontos('99999999-0000-4000-8000-0000000000a9', 't.s_gestao', 'inexistente', 2) $$, 'P0002', 'product_not_found',
  'produto desconhecido é recusado');
select set_config('request.jwt.claims',
  json_build_object('sub', '99999999-0000-4000-8000-0000000000a9', 'role', 'authenticated', 'aal', 'aal2',
                    'session_id', current_setting('t.s_gestao'))::text, true);
set local role authenticated;
select throws_ok($$ update public.products set pontos = 9 where sku = 'limao' $$, '42501', null, 'nem a gestão altera pontos por UPDATE direto');
reset role;

-- =====================================================================================================================
-- Regras gravadas no banco, mesmo para o dono
-- =====================================================================================================================
-- S-09 (brindes_por_faixa): o brinde devido nunca é recusado por estoque; o disponível pode ficar negativo (a falta).
select lives_ok($$ update public.reward_products set reservado = 101 where nome = 'Prêmio folgado' $$,
  'o disponível pode ficar negativo (brinde devido sem unidade: a logística vê a falta)');
select throws_ok($$ update public.reward_products set entregue = 102 where nome = 'Prêmio folgado' $$, '23514', null,
  'não se entrega mais do que foi reservado');
select throws_ok($$ update public.products set pontos = 0 where sku = 'trad' $$, '23514', null, 'produto não vale zero ponto');
select throws_ok(
  $$ insert into public.products (sku, nome, embalagem, pontos, qtd_alerta) values ('SKU Inválido', 'X Y', '1 L', 1, 12) $$,
  '23514', null, 'SKU fora do formato é recusado');
select throws_ok($$ update public.product_points_history set pontos_depois = 99 $$, '42501', null, 'o histórico de pontos recusa UPDATE');
select throws_ok($$ delete from public.product_points_history $$, '42501', null, 'o histórico de pontos recusa DELETE');

select * from finish();
rollback;
