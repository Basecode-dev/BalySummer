-- estoque_por_modelo (23/11/2026, spec S-13; P-323): o estoque dos ioiôs por modelo, comum às faixas de ioiô. A
-- concessão reserva do estoque comum; a logística escolhe o modelo na separação (com saldo) e o pedido o guarda;
-- cancelamento e LGPD devolvem a unidade; as faixas por modelo não têm estoque próprio. Repor (idempotente), ajustar
-- (nunca abaixo do separado), criar e remover modelos, com os papéis de cada um.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou (o estoque
-- comum, por diferença); as faixas ativas de antes saem do caminho dentro da transação (desfeita no fim).
begin;
create extension if not exists pgtap with schema extensions;
select plan(68);

-- ---------------------------------------------------------------------------------------------------------------------
-- Montagem
-- ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('ec000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('estoque-por-modelo:' || p, 'sha256'), 'hex');
$$;
create function pg_temp.cifra(p text) returns text language sql immutable as $$
  select 'v1:aXY=:' || encode(convert_to(p, 'UTF8'), 'base64') || ':dGFn';
$$;

update public.reward_products set ativo = false where ativo;

-- Participantes 1 a 4 com endereço e celular (o brinde nasce em conferência). Equipe: 20 auditora, 21 logística,
-- 22 gestão.
insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 's13-' || n || '@teste.local', now() from unnest(array[1, 2, 3, 4, 20, 21, 22]) as n;
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, status, origem, endereco_enc, endereco_hash,
                             endereco_em, telefone_enc, uf)
select pg_temp.u(n), 'Sintética S13 ' || n, pg_temp.h('cpf-' || n), 'v1:aXY=:Y2lmcmE=:dGFn', date '1990-01-15', 'ativo',
       'teste', pg_temp.cifra('end-' || n), pg_temp.h('end-' || n), now(), pg_temp.cifra('cel-' || n), 'SP'
  from unnest(array[1, 2, 3, 4]) as n;
insert into public.admin_roles (user_id, papel, nome, origem, ativado_em, adm) values
  (pg_temp.u(20), 'auditor', 'Ana S13', 'teste', now(), false),
  (pg_temp.u(21), 'logistica', 'Lia S13', 'teste', now(), false),
  (pg_temp.u(22), 'gestao', 'Gil S13', 'teste', now(), false);
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s select 'p' || n, pg_temp.u(n), tests.sessao(pg_temp.u(n)) from unnest(array[1, 2, 3, 4]) as n;
insert into s values
  ('a', pg_temp.u(20), tests.sessao(pg_temp.u(20), 'aal2', interval '0', true)),
  ('l', pg_temp.u(21), tests.sessao(pg_temp.u(21), 'aal2', interval '0', true)),
  ('g', pg_temp.u(22), tests.sessao(pg_temp.u(22), 'aal2', interval '0', true));
create function pg_temp.uid(p text) returns uuid language sql stable as $$ select s.uid from s where s.nome = p $$;
create function pg_temp.sid(p text) returns uuid language sql stable as $$ select s.sid from s where s.nome = p $$;

-- Faixas: a de ioiô (por modelo) e uma comum, com estoque próprio.
insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, ativo, por_modelo) values
  ('S13 Ioiô', 98810, 'Ioiô S13', 10, 0, true, true),
  ('S13 Kit', 98820, 'Kit S13', 10, 5, true, false);
create function pg_temp.w(p text) returns bigint language sql stable as $$
  select w.id from public.reward_products w where w.nome = 'S13 ' || p and w.created_at = now();
$$;
create function pg_temp.brinde(p text, p_w text) returns bigint language sql stable as $$
  select d.id from public.redemptions d where d.user_id = pg_temp.uid(p) and d.reward_product_id = pg_temp.w(p_w)
   order by d.id desc limit 1;
$$;
-- Concede as faixas atingidas e leva o brinde até `aprovado` (a auditora abre e confere, D30).
create function pg_temp.conceder(p text, p_pontos integer) returns integer language sql as $$
  select private.conceder_faixas(pg_temp.uid(p), p_pontos, pg_temp.u(20));
$$;
create function pg_temp.conferir(p_id bigint) returns jsonb language plpgsql as $$
begin
  perform public.redemption_review_detail(pg_temp.uid('a'), pg_temp.sid('a'), p_id);
  return public.release_redemption(pg_temp.uid('a'), pg_temp.sid('a'), p_id);
end $$;
create function pg_temp.avancar(p_id bigint, p_rastreio text default null, p_modelo bigint default null) returns jsonb
language sql as $$
  select public.advance_redemption(pg_temp.uid('l'), pg_temp.sid('l'), p_id, p_rastreio, p_modelo,
                                   case when p_rastreio is not null then 'https://rastreamento.correios.com.br/app/index.php' end);
$$;
create function pg_temp.criar(p text, p_nome text) returns jsonb language sql as $$
  select public.create_reward_model(pg_temp.uid(p), pg_temp.sid(p), p_nome);
$$;
create function pg_temp.m(p_nome text) returns bigint language sql stable as $$
  select m.id from private.reward_models m where m.nome = 'S13 ' || p_nome order by m.id desc limit 1;
$$;
create function pg_temp.modelo(p_nome text) returns private.reward_models language sql stable as $$
  select m.* from private.reward_models m where m.id = pg_temp.m(p_nome);
$$;
create function pg_temp.repor(p text, p_nome text, p_qtd integer, p_idem uuid) returns jsonb language sql as $$
  select public.restock_model(pg_temp.uid(p), pg_temp.sid(p), pg_temp.m(p_nome), p_qtd, p_idem);
$$;
create function pg_temp.ajustar(p text, p_nome text, p_total integer) returns jsonb language sql as $$
  select public.adjust_model_stock(pg_temp.uid(p), pg_temp.sid(p), pg_temp.m(p_nome), p_total, 'contagem');
$$;
create function pg_temp.remover(p text, p_nome text) returns jsonb language sql as $$
  select public.remove_reward_model(pg_temp.uid(p), pg_temp.sid(p), pg_temp.m(p_nome));
$$;
-- O estoque comum, por diferença do que já havia no banco.
create function pg_temp.comum(p_chave text) returns integer language sql stable as $$
  select (private.estoque_dos_modelos() ->> p_chave)::integer;
$$;

-- =====================================================================================================================
-- Estrutura
-- =====================================================================================================================
select has_table('private', 'reward_models', 'private.reward_models existe');
select ok((select c.relrowsecurity from pg_class c where c.oid = 'private.reward_models'::regclass), 'com RLS');
select ok(not has_table_privilege('authenticated', 'private.reward_models', 'SELECT')
          and not has_table_privilege('anon', 'private.reward_models', 'SELECT'), 'sem acesso pela API');
select has_column('public', 'reward_products', 'por_modelo', 'reward_products.por_modelo');
select has_column('public', 'redemptions', 'reward_model_id', 'redemptions.reward_model_id');
select ok(not has_column_privilege('authenticated', 'public.redemptions', 'reward_model_id', 'SELECT'),
  'o modelo do pedido não vai para a API do participante');
select is((select count(*)::integer from private.reward_models
            where nome in ('Tradicional', 'Melancia', 'Morango e Pêssego', 'Cereja', 'Limão')), 5,
  'os 5 modelos iniciais');
select hasnt_function('public', 'advance_redemption', array['uuid', 'uuid', 'bigint', 'text'],
  'a assinatura de quatro argumentos do advance_redemption saiu (DROP)');
select results_eq(
  $$ select p.proname::text collate "default", has_function_privilege('anon', p.oid, 'EXECUTE'),
            has_function_privilege('authenticated', p.oid, 'EXECUTE'), has_function_privilege('service_role', p.oid, 'EXECUTE'),
            p.prosecdef
       from pg_proc p
      where p.oid in ('public.stock_models(uuid, uuid)'::regprocedure,
                      'public.create_reward_model(uuid, uuid, text)'::regprocedure,
                      'public.remove_reward_model(uuid, uuid, bigint)'::regprocedure,
                      'public.restock_model(uuid, uuid, bigint, integer, uuid)'::regprocedure,
                      'public.adjust_model_stock(uuid, uuid, bigint, integer, text)'::regprocedure,
                      'public.advance_redemption(uuid, uuid, bigint, text, bigint, text)'::regprocedure)
      order by 1 $$,
  $$ values ('adjust_model_stock', false, false, true, true), ('advance_redemption', false, false, true, true),
            ('create_reward_model', false, false, true, true), ('remove_reward_model', false, false, true, true),
            ('restock_model', false, false, true, true), ('stock_models', false, false, true, true) $$,
  'funções novas: só service_role, security definer');
select ok(not has_function_privilege('authenticated', 'private.estoque_dos_modelos()', 'EXECUTE'),
  'o estoque comum não é chamável pela API');
select ok(not exists (select 1 from pg_proc p where p.proname = 's13_trocar'), 'a função auxiliar da migração saiu');

-- =====================================================================================================================
-- Criar, repor e ajustar
-- =====================================================================================================================
select is(pg_temp.criar('l', 'S13 Azul') ->> 'nome', 'S13 Azul', 'a logística cria um modelo');
select is(pg_temp.criar('a', '  S13   Verde ') ->> 'nome', 'S13 Verde', 'a auditora cria; o nome vem sem espaços sobrando');
select is(pg_temp.criar('g', 'S13 Vazio') ->> 'ok', 'true', 'a gestão cria');
select throws_ok($$ select pg_temp.criar('l', 's13 azul') $$, 'P0001', 'model_exists', 'nome repetido (sem diferenciar maiúsculas)');
select throws_ok($$ select pg_temp.criar('l', 'X') $$, '22023', 'invalid_input', 'nome curto demais');
select throws_ok($$ select pg_temp.criar('p1', 'S13 Participante') $$, '42501', 'forbidden', 'participante não cria modelo');
select results_eq($$ select estoque_total, separado, disponivel, ativo from private.reward_models where id = pg_temp.m('Azul') $$,
  $$ values (0, 0, 0, true) $$, 'o modelo começa com estoque zero');

select is(pg_temp.repor('l', 'Azul', 10, 'ec000000-0000-4000-8000-00000000a001') ->> 'estoque_total', '10',
  'a logística repõe 10');
select is(pg_temp.repor('l', 'Azul', 10, 'ec000000-0000-4000-8000-00000000a001') ->> 'estoque_total', '10',
  'repetir a mesma reposição não soma de novo (idempotente)');
select is(pg_temp.repor('g', 'Verde', 3, 'ec000000-0000-4000-8000-00000000a002') ->> 'disponivel', '3', 'a gestão repõe');
select throws_ok($$ select pg_temp.repor('a', 'Azul', 1, 'ec000000-0000-4000-8000-00000000a003') $$, '42501', 'forbidden',
  'a auditora não repõe (como no restock)');
select throws_ok($$ select pg_temp.repor('l', 'Azul', 0, 'ec000000-0000-4000-8000-00000000a004') $$, '22023',
  'invalid_quantity', 'reposição de zero recusada');
select is(pg_temp.ajustar('a', 'Azul', 8) ->> 'estoque_total', '8', 'a auditora ajusta o total para 8 (desconta 2)');
select throws_ok($$ select pg_temp.ajustar('l', 'Azul', 9) $$, '42501', 'forbidden', 'a logística não ajusta o total');
select is((select count(*)::integer from public.audit_log a
            where a.acao = 'estoque_ajustado' and a.entidade = 'reward_models' and a.entidade_id = pg_temp.m('Azul')::text
              and a.alerta and a.at = now()), 1, 'o ajuste fica na auditoria com alerta à gestão');
select is(private.audit_alvo('reward_models', pg_temp.m('Azul')::text), 'Modelo S13 Azul', 'a auditoria mostra o modelo');

-- =====================================================================================================================
-- Concessão, separação com modelo e estoque comum
-- =====================================================================================================================
select set_config('t.pend', pg_temp.comum('pendentes')::text, true);
select set_config('t.maos', pg_temp.comum('em_maos')::text, true);
select is(pg_temp.conceder('p1', 98810), 1, 'p1 atinge a faixa de ioiô');
select is((select status from public.redemptions where id = pg_temp.brinde('p1', 'Ioiô')), 'solicitado',
  'o brinde nasce em conferência (perfil completo)');
select is(pg_temp.comum('pendentes') - current_setting('t.pend')::integer, 1,
  'o estoque comum reserva a concessão (um pendente a mais)');
select is((select reservado from public.reward_products where id = pg_temp.w('Ioiô')), 1,
  'a faixa por modelo continua contando a concessão');
select is(pg_temp.conferir(pg_temp.brinde('p1', 'Ioiô')) ->> 'status', 'aprovado', 'a auditora confere');

select is((select (r -> 'por_modelo')::boolean
             from (select public.redemption_detail_logistics(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.brinde('p1', 'Ioiô'),
                                                              null, null) as r) x), true,
  'o detalhe da logística diz que a faixa é por modelo');
select ok((select r -> 'modelos_disponiveis' @> jsonb_build_array(jsonb_build_object('nome', 'S13 Azul', 'disponivel', 8))
             and not (r -> 'modelos_disponiveis' @> jsonb_build_array(jsonb_build_object('nome', 'S13 Vazio')))
             from (select public.redemption_detail_logistics(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.brinde('p1', 'Ioiô'),
                                                              null, null) as r) x),
  'antes da separação, o detalhe lista só os modelos com saldo');

select throws_ok($$ select pg_temp.avancar(pg_temp.brinde('p1', 'Ioiô')) $$, '22023', 'model_required',
  'separar o ioiô sem modelo é recusado');
select throws_ok($$ select pg_temp.avancar(pg_temp.brinde('p1', 'Ioiô'), null, pg_temp.m('Vazio')) $$, 'P0001',
  'model_out_of_stock', 'modelo sem saldo é recusado');
select throws_ok($$ select pg_temp.avancar(pg_temp.brinde('p1', 'Ioiô'), null, -1) $$, 'P0002', 'model_not_found',
  'modelo que não existe é recusado');
select is(pg_temp.avancar(pg_temp.brinde('p1', 'Ioiô'), null, pg_temp.m('Azul')) -> 'modelo' ->> 'nome', 'S13 Azul',
  'a logística separa com o modelo Azul');
select results_eq(
  $$ select d.status, d.reward_model_id from public.redemptions d where d.id = pg_temp.brinde('p1', 'Ioiô') $$,
  $$ values ('separado', pg_temp.m('Azul')) $$, 'o pedido guarda o modelo');
select results_eq($$ select separado, disponivel from private.reward_models where id = pg_temp.m('Azul') $$,
  $$ values (1, 7) $$, 'o modelo baixa uma unidade');
select ok(pg_temp.comum('pendentes') = current_setting('t.pend')::integer
          and pg_temp.comum('em_maos') - current_setting('t.maos')::integer = -1,
  'no estoque comum, o pendente virou separado');
select is((select (r -> 'modelo_escolhido' ->> 'nome')
             from (select public.redemption_detail_logistics(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.brinde('p1', 'Ioiô'),
                                                              null, null) as r) x), 'S13 Azul',
  'depois da separação, o detalhe mostra o modelo');
select throws_ok($$ select pg_temp.avancar(pg_temp.brinde('p1', 'Ioiô'), 'BR123456789BR', pg_temp.m('Azul')) $$, '22023',
  'invalid_input', 'mandar modelo no envio é entrada inválida');
select is(pg_temp.avancar(pg_temp.brinde('p1', 'Ioiô'), 'BR123456789BR') ->> 'status', 'enviado', 'o envio segue sem modelo');
select is((select separado from private.reward_models where id = pg_temp.m('Azul')), 1, 'o envio não mexe no modelo');
select throws_ok($$ select pg_temp.ajustar('g', 'Azul', 0) $$, 'P0001', 'stock_below_reserved',
  'o total não fica abaixo do que já foi separado');

-- A faixa comum: separação sem modelo; modelo nela é entrada inválida.
select is(pg_temp.conceder('p2', 98820), 2, 'p2 atinge as duas faixas');
select is(pg_temp.conferir(pg_temp.brinde('p2', 'Kit')) ->> 'status', 'aprovado', 'a auditora confere o kit');
select throws_ok($$ select pg_temp.avancar(pg_temp.brinde('p2', 'Kit'), null, pg_temp.m('Azul')) $$, '22023',
  'invalid_input', 'faixa comum não leva modelo');
select is(pg_temp.avancar(pg_temp.brinde('p2', 'Kit')) ->> 'status', 'separado', 'a faixa comum separa como antes');

-- =====================================================================================================================
-- Devolução: cancelamento e LGPD
-- =====================================================================================================================
select pg_temp.conceder('p3', 98810);
select pg_temp.conferir(pg_temp.brinde('p3', 'Ioiô'));
select pg_temp.avancar(pg_temp.brinde('p3', 'Ioiô'), null, pg_temp.m('Verde'));
select is((select separado from private.reward_models where id = pg_temp.m('Verde')), 1, 'p3 separado com o Verde');
select is(public.cancel_redemption(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.brinde('p3', 'Ioiô'),
                                   'cancelado no teste da S-13') ->> 'status', 'cancelado', 'a logística cancela o separado');
select results_eq($$ select separado, disponivel from private.reward_models where id = pg_temp.m('Verde') $$,
  $$ values (0, 3) $$, 'o cancelamento devolve a unidade ao modelo');
select is((select reward_model_id from public.redemptions where id = pg_temp.brinde('p3', 'Ioiô')), pg_temp.m('Verde'),
  'o pedido cancelado guarda o modelo no histórico');

select pg_temp.conceder('p4', 98810);
select pg_temp.conferir(pg_temp.brinde('p4', 'Ioiô'));
select pg_temp.avancar(pg_temp.brinde('p4', 'Ioiô'), null, pg_temp.m('Azul'));
select set_config('t.lgpd4', public.lgpd_request_create(pg_temp.uid('p4'), pg_temp.sid('p4'), 'exclusao') ->> 'protocolo', true);
select is(public.lgpd_anonymize(pg_temp.uid('g'), pg_temp.sid('g'), current_setting('t.lgpd4')) ->> 'cancelados', '1',
  'a exclusão dos dados cancela o ioiô separado');
select is((select separado from private.reward_models where id = pg_temp.m('Azul')), 1,
  'e devolve a unidade ao modelo (fica só o de p1, enviado)');

-- =====================================================================================================================
-- Faixas por modelo no resto do estoque; remover modelos; leituras
-- =====================================================================================================================
select throws_ok($$ select public.restock(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.w('Ioiô'), 5, 'ec000000-0000-4000-8000-00000000a005') $$,
  'P0001', 'stock_by_model', 'repor a faixa por modelo é recusado');
select throws_ok($$ select public.adjust_stock(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.w('Ioiô'), 5, 'contagem') $$,
  'P0001', 'stock_by_model', 'ajustar a faixa por modelo é recusado');
select is(public.restock(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.w('Kit'), 5, 'ec000000-0000-4000-8000-00000000a006')
            ->> 'estoque_total', '10', 'a faixa comum repõe como antes');

select is(pg_temp.remover('l', 'Vazio') ->> 'removido', 'apagado', 'modelo nunca usado e sem saldo é apagado');
select throws_ok($$ select pg_temp.remover('l', 'Azul') $$, 'P0001', 'model_has_stock', 'modelo com saldo não é removido');
select is(pg_temp.ajustar('a', 'Azul', 1) ->> 'disponivel', '0', 'o saldo do Azul vai a zero (só o enviado de p1)');
select is(pg_temp.remover('a', 'Azul') ->> 'removido', 'desativado', 'modelo já usado é desativado, não apagado');
select throws_ok($$ select pg_temp.avancar(pg_temp.brinde('p2', 'Ioiô'), null, pg_temp.m('Azul')) $$, 'P0001',
  'not_released', 'o ioiô de p2 ainda não foi conferido');

select ok((select r -> 'modelos' @> jsonb_build_array(jsonb_build_object('nome', 'S13 Verde', 'disponivel', 3))
             and not (r -> 'modelos' @> jsonb_build_array(jsonb_build_object('nome', 'S13 Azul')))
             and r -> 'estoque' ? 'restante'
             and r -> 'faixas' @> jsonb_build_array(jsonb_build_object('nome', 'S13 Ioiô'))
             from (select public.stock_models(pg_temp.uid('l'), pg_temp.sid('l')) as r) x),
  'stock_models: os modelos ativos, o estoque comum e as faixas por modelo');
select throws_ok($$ select public.stock_models(pg_temp.uid('p1'), pg_temp.sid('p1')) $$, '42501', 'forbidden',
  'participante não lê o estoque');
select ok(public.stock_list(pg_temp.uid('l'), pg_temp.sid('l'))
            @> jsonb_build_array(jsonb_build_object('nome', 'S13 Ioiô', 'por_modelo', true)),
  'stock_list diz que a faixa de ioiô é por modelo');
select ok(private.resumo_recalcular_minuto() -> 'brindes_por_faixa' @> jsonb_build_array(jsonb_build_object(
            'nome', 'S13 Ioiô', 'por_modelo', true, 'estoque_restante', pg_temp.comum('restante'))),
  'o Resumo mostra o estoque comum na faixa por modelo');

select * from finish();
rollback;
