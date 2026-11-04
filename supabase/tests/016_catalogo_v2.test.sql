-- catalogo_v2 (S-07 G1 a G8, T1, T2; DECISOES-DIA-0 R2, §4.4 e §4.5): pontos e ativação dos produtos, prêmios
-- (nasce inativo, apagar só o nunca usado), reposição e ajuste do estoque, listas da equipe, alertas à gestão e a
-- saída das funções da Fase 1 (P-033: private.audit sem ator e private.has_role).
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(54);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('76000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
insert into auth.users (id, email) select pg_temp.u(n), 'cat-' || n || '@teste.local' from generate_series(1, 6) as n;
insert into public.admin_roles (user_id, papel, nome, origem, ativado_em) values
  (pg_temp.u(1), 'auditor', 'Ana Auditora', 'teste', now()), (pg_temp.u(2), 'gestao', 'Gil Gestão', 'teste', now()),
  (pg_temp.u(3), 'logistica', 'Lia Logística', 'teste', now()), (pg_temp.u(4), 'leitura', 'Rita Leitura', 'teste', now());
-- faixas_so_adm: os prêmios (faixas) só o administrador (auditor com a marca) cria, edita, ativa e apaga.
update public.admin_roles set adm = true where user_id = pg_temp.u(1);
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, origem) values
  (pg_temp.u(5), 'Paula Prêmio', encode(extensions.digest('cat-p', 'sha256'), 'hex'), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'teste');
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s values
  ('a', pg_temp.u(1), tests.sessao(pg_temp.u(1), 'aal2', interval '0', true)),
  ('g', pg_temp.u(2), tests.sessao(pg_temp.u(2), 'aal2', interval '0', true)),
  ('l', pg_temp.u(3), tests.sessao(pg_temp.u(3), 'aal2', interval '0', true)),
  ('r', pg_temp.u(4), tests.sessao(pg_temp.u(4), 'aal2', interval '0', true));
create function pg_temp.uid(p text) returns uuid language sql as $$ select s.uid from s where s.nome = p $$;
create function pg_temp.sid(p text) returns uuid language sql as $$ select s.sid from s where s.nome = p $$;
create function pg_temp.alertas(p_acao text, p_entidade_id text) returns integer language sql as $$
  select count(*)::integer from public.audit_log a where a.acao = p_acao and a.entidade_id = p_entidade_id and a.alerta and a.at = now();
$$;

-- =====================================================================================================================
-- P-033 e assinaturas antigas (S07-P1)
-- =====================================================================================================================
select hasnt_function('public', 'set_product_points', array['text', 'integer'], 'set_product_points antiga não existe');
select hasnt_function('public', 'restock', array['bigint', 'integer'], 'restock antiga não existe');
select hasnt_function('private', 'audit', array['text', 'text', 'text', 'jsonb'], 'private.audit sem ator não existe (P-033)');
select hasnt_function('private', 'has_role', array['text'], 'private.has_role não existe (P-033)');

-- =====================================================================================================================
-- Produtos (G1 a G3; S07-P12)
-- =====================================================================================================================
update public.products set pontos = 2, ativo = true where sku = 'limao';
create function pg_temp.pontos(p text, p_sku text, p_pontos integer) returns jsonb language sql as $$
  select public.set_product_points(pg_temp.uid(p), pg_temp.sid(p), p_sku, p_pontos);
$$;
select throws_ok($$ select pg_temp.pontos('l', 'limao', 3) $$, '42501', 'forbidden', 'logística não muda pontos');
select throws_ok($$ select pg_temp.pontos('r', 'limao', 3) $$, '42501', 'forbidden', 'leitura não muda pontos');
select is(pg_temp.pontos('a', 'limao', 3) - 'vale_desde', '{"ok": true, "sku": "limao", "pontos_antes": 2, "pontos_depois": 3}'::jsonb,
  'o auditor muda os pontos (R2): vale só para cupons enviados a partir de agora');
select results_eq(
  $$ select h.pontos_antes, h.pontos_depois, h.alterado_por, pg_temp.alertas('pontos_produto_alterados', 'limao')
       from public.product_points_history h where h.sku = 'limao' and h.at = now() $$,
  $$ values (2, 3, pg_temp.u(1), 1) $$, 'histórico com quem mudou e um alerta à gestão');
select pg_temp.pontos('g', 'limao', 3);
select is((select count(*)::integer from public.product_points_history where sku = 'limao' and at = now()), 1,
  'repetir o mesmo valor não gera histórico nem alerta');
select throws_ok($$ select pg_temp.pontos('a', 'limao', 0) $$, '22023', 'invalid_points', 'zero ponto é recusado');
select throws_ok($$ select pg_temp.pontos('a', 'inexistente', 2) $$, 'P0002', 'product_not_found', 'produto desconhecido');
select is(public.set_product_active(pg_temp.uid('a'), pg_temp.sid('a'), 'limao', false) ->> 'ativo', 'false', 'o auditor desativa o produto');
select public.set_product_active(pg_temp.uid('a'), pg_temp.sid('a'), 'limao', false);
select is(pg_temp.alertas('produto_desativado', 'limao'), 1, 'desativar gera um alerta (repetir não gera outro)');
select is(public.set_product_active(pg_temp.uid('g'), pg_temp.sid('g'), 'limao', true) ->> 'ativo', 'true', 'a gestão reativa');
select is(pg_temp.alertas('produto_ativado', 'limao'), 1, 'ativar gera alerta');
select throws_ok($$ select public.set_product_active(pg_temp.uid('l'), pg_temp.sid('l'), 'limao', false) $$, '42501', 'forbidden',
  'logística não ativa nem desativa produto');
select results_eq(
  $$ select x ->> 'pontos', x ? 'qtd_alerta', x -> 'pontos_alterados' ->> 'por'
       from jsonb_array_elements(public.catalog_staff_list(pg_temp.uid('a'), pg_temp.sid('a'))) as x where x ->> 'sku' = 'limao' $$,
  $$ values ('3', true, 'Ana Auditora') $$, 'produtos da equipe: pontos, limite de alerta e a última mudança com o autor');
select is(public.product_points_history_list(pg_temp.uid('g'), pg_temp.sid('g'), 'limao') -> 0,
  jsonb_build_object('pontos_antes', 2, 'pontos_depois', 3, 'por', 'Ana Auditora',
                     'em', (select at from public.product_points_history where sku = 'limao' and at = now())),
  'histórico de pontos, do mais novo para o mais antigo');

-- =====================================================================================================================
-- Prêmios (G5 a G7, apagar; S07-P10)
-- =====================================================================================================================
create function pg_temp.criar(p text, p_nome text default 'Prêmio Cat', p_faixa integer default 50) returns jsonb language sql as $$
  select public.create_reward(pg_temp.uid(p), pg_temp.sid(p), p_nome, p_faixa, 'Modelo Cat', 39.90, 100, gen_random_uuid(), 7);
$$;
select throws_ok($$ select pg_temp.criar('l') $$, '42501', 'forbidden', 'logística não cria prêmio');
select throws_ok($$ select pg_temp.criar('a', 'X') $$, '22023', 'invalid_input', 'nome de 1 caractere é recusado');
select throws_ok($$ select pg_temp.criar('a', 'Prêmio Cat', 0) $$, '22023', 'invalid_input', 'faixa zero é recusada');
select set_config('t.w', (pg_temp.criar('a') ->> 'id'), true);
select results_eq(
  $$ select w.ativo, w.estoque_total, w.valor_mercado, w.ordem, pg_temp.alertas('premio_criado', current_setting('t.w'))
       from public.reward_products w where w.id = current_setting('t.w')::bigint $$,
  $$ values (false, 100, 39.90::numeric, 7, 1) $$, 'o prêmio nasce inativo, com alerta à gestão');
select throws_ok($$ select public.update_reward(pg_temp.uid('a'), pg_temp.sid('a'), current_setting('t.w')::bigint, null, null, null, null, null) $$,
  '22023', 'invalid_input', 'editar sem nenhum campo é recusado');
select is(public.update_reward(pg_temp.uid('a'), pg_temp.sid('a'), current_setting('t.w')::bigint, 'Prêmio Novo', 60, null, null, null) ->> 'ok',
  'true', 'editar nome e faixa de prêmio nunca resgatado');
select is((select dados from public.audit_log where acao = 'premio_editado' and entidade_id = current_setting('t.w') and alerta),
  '{"antes": {"nome": "Prêmio Cat", "faixa_pontos": 50}, "depois": {"nome": "Prêmio Novo", "faixa_pontos": 60}}'::jsonb,
  'editar gera alerta com antes e depois só do que mudou');
select is(public.set_reward_active(pg_temp.uid('a'), pg_temp.sid('a'), current_setting('t.w')::bigint, true) ->> 'ativo', 'true', 'ativar é outro passo');
select is(pg_temp.alertas('premio_ativado', current_setting('t.w')), 1, 'ativar gera alerta');
-- Um resgate (cancelado) basta para o prêmio ser "usado".
insert into public.redemptions (user_id, reward_product_id, pontos, status, entrega, idempotency_key, cancelado_motivo)
values (pg_temp.u(5), current_setting('t.w')::bigint, 60, 'cancelado', 'retirada', gen_random_uuid(), 'motivo de teste');
-- S-09: faixa ativa não muda de pontos (desativar, editar e ativar de novo, para a concessão retroativa valer).
select throws_ok($$ select public.update_reward(pg_temp.uid('a'), pg_temp.sid('a'), current_setting('t.w')::bigint, null, 70, null, null, null) $$,
  'P0001', 'reward_active', 'a faixa de prêmio ativo não muda');
select throws_ok($$ select public.delete_reward(pg_temp.uid('a'), pg_temp.sid('a'), current_setting('t.w')::bigint) $$,
  'P0001', 'reward_in_use', 'prêmio com resgate (mesmo cancelado) não é apagado');
select is(public.set_reward_active(pg_temp.uid('a'), pg_temp.sid('a'), current_setting('t.w')::bigint, false) ->> 'ativo', 'false',
  'prêmio usado se desativa');
select is(pg_temp.alertas('premio_desativado', current_setting('t.w')), 1, 'desativar gera alerta');
select throws_ok($$ select public.update_reward(pg_temp.uid('a'), pg_temp.sid('a'), current_setting('t.w')::bigint, null, 70, null, null, null) $$,
  'P0001', 'reward_in_use', 'a faixa de prêmio que já teve resgate não muda (nem desativado)');
select set_config('t.w2', (pg_temp.criar('a', 'Prêmio Sem Uso') ->> 'id'), true);
select is(public.delete_reward(pg_temp.uid('a'), pg_temp.sid('a'), current_setting('t.w2')::bigint) - 'id', '{"ok": true, "apagado": true}'::jsonb,
  'prêmio nunca usado é apagado');
select results_eq(
  $$ select (select count(*)::integer from public.reward_products where id = current_setting('t.w2')::bigint),
            (select dados from public.audit_log where acao = 'premio_apagado' and entidade_id = current_setting('t.w2') and alerta) $$,
  $$ values (0, '{"nome": "Prêmio Sem Uso", "modelo": "Modelo Cat"}'::jsonb) $$, 'apagar gera alerta com o nome do prêmio');
select throws_ok($$ select public.delete_reward(pg_temp.uid('a'), pg_temp.sid('a'), -1) $$, 'P0002', 'reward_not_found', 'prêmio inexistente');

-- =====================================================================================================================
-- Estoque (T1, T2, G8; S07-P9, P11)
-- =====================================================================================================================
insert into public.reward_products (nome, faixa_pontos, modelo, estoque_total, reservado, ativo) values ('Prêmio Estoque', 10, 'Modelo E', 100, 10, true);
select set_config('t.e', (select id::text from public.reward_products where nome = 'Prêmio Estoque'), true);
create function pg_temp.repor(p text, p_qtd integer) returns jsonb language sql as $$
  select public.restock(pg_temp.uid(p), pg_temp.sid(p), current_setting('t.e')::bigint, p_qtd, gen_random_uuid());
$$;
create function pg_temp.ajustar(p text, p_total integer, p_motivo text default 'contagem') returns jsonb language sql as $$
  select public.adjust_stock(pg_temp.uid(p), pg_temp.sid(p), current_setting('t.e')::bigint, p_total, p_motivo);
$$;
select throws_ok($$ select pg_temp.repor('a', 5) $$, '42501', 'forbidden', 'auditor não repõe estoque');
select is(pg_temp.repor('l', 5) - 'id', '{"ok": true, "estoque_total": 105, "disponivel": 95, "estado": "disponivel", "repetido": false}'::jsonb,
  'a logística repõe 5 unidades');
select is((select count(*)::integer from public.audit_log where acao = 'estoque_reposto' and entidade_id = current_setting('t.e') and not alerta), 1,
  'reposição pequena vai só para a auditoria');
select is((pg_temp.repor('g', 501) ->> 'estoque_total')::integer, 606, 'a gestão repõe 501');
select is(pg_temp.alertas('estoque_reposto', current_setting('t.e')), 1, 'reposição acima do parâmetro (500) gera alerta');
select throws_ok($$ select pg_temp.repor('l', 0) $$, '22023', 'invalid_quantity', 'repor zero');
select throws_ok($$ select pg_temp.repor('l', 10001) $$, '22023', 'invalid_quantity', 'repor acima do teto (10.000)');
select throws_ok($$ select public.restock(pg_temp.uid('l'), pg_temp.sid('l'), -1, 5, gen_random_uuid()) $$, 'P0002', 'reward_not_found', 'repor prêmio inexistente');
select throws_ok($$ select pg_temp.ajustar('l', 50) $$, '42501', 'forbidden', 'logística não ajusta o total');
select throws_ok($$ select pg_temp.ajustar('a', 9) $$, 'P0001', 'stock_below_reserved', 'total abaixo do reservado (10)');
select throws_ok($$ select pg_temp.ajustar('a', 50, 'porque sim') $$, '22023', 'invalid_input', 'motivo fora da lista fechada');
select is(pg_temp.ajustar('a', 200) - 'id', '{"ok": true, "estoque_total": 200, "disponivel": 190, "estado": "disponivel"}'::jsonb,
  'o auditor ajusta o total');
select is((select dados from public.audit_log where acao = 'estoque_ajustado' and entidade_id = current_setting('t.e') and alerta),
  '{"antes": 606, "depois": 200, "motivo": "contagem"}'::jsonb, 'o ajuste gera alerta com antes, depois e motivo');
select pg_temp.ajustar('g', 11, 'avaria');
select is(pg_temp.alertas('estoque_baixo', current_setting('t.e')), 0, 'com 1 de 11 (9%), ainda acima do limite: sem estoque_baixo');
select pg_temp.ajustar('g', 10, 'avaria');
select is(pg_temp.alertas('estoque_baixo', current_setting('t.e')), 1, 'o ajuste que deixa o disponível abaixo de 5% gera estoque_baixo');
select pg_temp.ajustar('g', 10, 'correcao');
select is(pg_temp.alertas('estoque_baixo', current_setting('t.e')), 1, 'outro ajuste ainda abaixo do limite não repete o alerta');
select results_eq(
  $$ select (x ->> 'estoque_total')::integer, (x ->> 'reservado')::integer, (x ->> 'disponivel')::integer, (x ->> 'pct_restante')::numeric,
            x ->> 'estado', (x ->> 'teve_resgate')::boolean, x ? 'valor_mercado'
       from jsonb_array_elements(public.stock_list(pg_temp.uid('l'), pg_temp.sid('l'))) as x where (x ->> 'premio_id') = current_setting('t.e') $$,
  $$ values (10, 10, 0, 0::numeric, 'esgotado', false, true) $$, 'estoque da equipe: total, reservado, disponível, %, estado e se teve resgate');
select throws_ok($$ select public.stock_list(pg_temp.uid('r'), pg_temp.sid('r')) $$, '42501', 'forbidden', 'leitura não lista o estoque');
select is((select (x ->> 'teve_resgate')::boolean from jsonb_array_elements(public.stock_list(pg_temp.uid('a'), pg_temp.sid('a'))) as x
            where (x ->> 'premio_id') = current_setting('t.w')), true, 'o auditor lista o estoque; o prêmio com resgate aparece marcado');

select * from finish();
rollback;
