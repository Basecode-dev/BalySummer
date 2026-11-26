-- Resgate na forma de brinde por faixa (S-09, brindes_por_faixa): sem pedido nem débito (o `redeem` recusa sempre), a
-- concessão reserva a unidade sem nunca recusar por estoque, a logística confere e avança um passo por vez e o
-- cancelamento devolve a unidade (sem pontos a devolver).
-- Desde a resgate_v2 (D34), as funções são só do servidor (service_role), com a sessão e o papel conferidos no banco;
-- só "Receber em casa", com o endereço cifrado pelo servidor; a conferência (solicitado → aprovado) é da logística.
-- A concessão pela aprovação, o teto e a retroativa estão em 027_brindes_por_faixa; a S-07, em 015 e 016.
-- Os testes rodam no banco do projeto, que já tem dados (D28): cada conferência olha só o que este arquivo criou.
-- `at = now()` isola as linhas desta transação, porque `now()` é o instante em que ela começou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(58);

-- P1 (100 pontos), P2 (30 pontos), BLK bloqueado (100 pontos); LOG logística, AUD auditor, GES gestão.
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-0000000000e1', 'p1@teste.local'),
  ('bbbbbbbb-0000-4000-8000-0000000000e2', 'p2@teste.local'),
  ('cccccccc-0000-4000-8000-0000000000e3', 'bloqueado@teste.local'),
  ('dddddddd-0000-4000-8000-0000000000e4', 'logistica@teste.local'),
  ('eeeeeeee-0000-4000-8000-0000000000e5', 'auditor@teste.local'),
  ('ffffffff-0000-4000-8000-0000000000e6', 'gestao@teste.local');
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, telefone_enc, status, origem) values
  ('aaaaaaaa-0000-4000-8000-0000000000e1', 'Paula Um', repeat('1', 64), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'v1:aXY=:Y2lmcmE=:dGFn', 'ativo', 'teste'),
  ('bbbbbbbb-0000-4000-8000-0000000000e2', 'Pedro Dois', repeat('2', 64), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'v1:aXY=:Y2lmcmE=:dGFn', 'ativo', 'teste'),
  ('cccccccc-0000-4000-8000-0000000000e3', 'Bruno Bloqueado', repeat('3', 64), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'v1:aXY=:Y2lmcmE=:dGFn', 'bloqueado', 'teste');
-- Papel só vale ativado (migração d34_infra; S-02).
insert into public.admin_roles (user_id, papel, ativado_em) values
  ('dddddddd-0000-4000-8000-0000000000e4', 'logistica', now()),
  ('eeeeeeee-0000-4000-8000-0000000000e5', 'auditor', now()),
  ('ffffffff-0000-4000-8000-0000000000e6', 'gestao', now());
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s values
  ('p1', 'aaaaaaaa-0000-4000-8000-0000000000e1', tests.sessao('aaaaaaaa-0000-4000-8000-0000000000e1')),
  ('p2', 'bbbbbbbb-0000-4000-8000-0000000000e2', tests.sessao('bbbbbbbb-0000-4000-8000-0000000000e2')),
  ('blk', 'cccccccc-0000-4000-8000-0000000000e3', tests.sessao('cccccccc-0000-4000-8000-0000000000e3')),
  ('log', 'dddddddd-0000-4000-8000-0000000000e4', tests.sessao('dddddddd-0000-4000-8000-0000000000e4', 'aal2', interval '0', true)),
  ('log_aal1', 'dddddddd-0000-4000-8000-0000000000e4', tests.sessao('dddddddd-0000-4000-8000-0000000000e4', 'aal1', interval '0', false)),
  ('aud', 'eeeeeeee-0000-4000-8000-0000000000e5', tests.sessao('eeeeeeee-0000-4000-8000-0000000000e5', 'aal2', interval '0', true)),
  ('ges', 'ffffffff-0000-4000-8000-0000000000e6', tests.sessao('ffffffff-0000-4000-8000-0000000000e6', 'aal2', interval '0', true));
create function pg_temp.uid(p text) returns uuid language sql as $$ select s.uid from s where s.nome = p $$;
create function pg_temp.sid(p text) returns uuid language sql as $$ select s.sid from s where s.nome = p $$;

-- Pontos: um cupom aprovado para cada participante, com o crédito correspondente no livro-razão.
insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, status, pontos_declarados, pontos_aprovados, reviewed_at) values
  ('aaaaaaaa-0000-4000-8000-0000000000e1', '35261112345678000190650010000502111476209132', '12345678000190', 'SP', '2611', '001', '000050211', 'aprovado', 100, 100, now()),
  ('bbbbbbbb-0000-4000-8000-0000000000e2', '33261223456789000101650020000610001430590051', '23456789000101', 'RJ', '2612', '002', '000061000', 'aprovado', 30, 30, now()),
  ('cccccccc-0000-4000-8000-0000000000e3', '41261145678901000123650010000700011243379258', '45678901000123', 'PR', '2611', '001', '000070001', 'aprovado', 100, 100, now());
insert into public.points_ledger (user_id, tipo, valor, receipt_id)
select r.user_id, 'credito_cupom', r.pontos_aprovados, r.id
  from public.receipts r where r.user_id in ('aaaaaaaa-0000-4000-8000-0000000000e1', 'bbbbbbbb-0000-4000-8000-0000000000e2', 'cccccccc-0000-4000-8000-0000000000e3');

-- Faixas: W1 (30 pontos, 2 unidades), W2 (45 pontos, 1 unidade), W3 inativa.
insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, ativo) values
  ('Ioiô de teste', 30, 'Modelo A', 19.90, 2, true),
  ('Cooler de teste', 45, 'Modelo B', 89.90, 1, true),
  ('Prêmio desativado', 30, 'Modelo C', 9.90, 10, false);
select set_config('t.w' || row_number() over (order by id), id::text, true)
  from public.reward_products where created_at = now();
-- Brinde da faixa como a aprovação o concede (private.conceder_brinde: sem endereço e celular no perfil, nasce
-- `disponivel`), reservando a unidade, e liberado para a entrega como a liberação grava (regulamento_vs3; testado no
-- 042), com o endereço já cifrado pelo servidor. A liberação vai direto na tabela: a conta bloqueada (BLK) não seria
-- liberada pela função.
create function pg_temp.conceder(p text, p_w text) returns bigint language plpgsql as $$
declare
  v_w  public.reward_products;
  v_id bigint;
begin
  select * into v_w from public.reward_products w where w.id = current_setting(p_w)::bigint;
  v_id := private.conceder_brinde(pg_temp.uid(p), v_w.id, v_w.nome, v_w.faixa_pontos, pg_temp.uid('aud'));
  update public.reward_products w set reservado = w.reservado + 1 where w.id = v_w.id;
  update public.redemptions d
     set status = 'solicitado', endereco_enc = 'v1:aXY=:ZW5kZXJlY28=:dGFn', endereco_hash = repeat('a', 64),
         confirmado_em = now(), prazo_postagem_ate = now() + interval '30 days'
   where d.id = v_id;
  insert into public.redemption_events (redemption_id, user_id, status, por) values (v_id, pg_temp.uid(p), 'solicitado', pg_temp.uid(p));
  return v_id;
end
$$;

select results_eq(
  $$ select saldo, acumulado, resgatado from public.balances where user_id in ('aaaaaaaa-0000-4000-8000-0000000000e1', 'bbbbbbbb-0000-4000-8000-0000000000e2', 'cccccccc-0000-4000-8000-0000000000e3') order by user_id $$,
  $$ values (100, 100, 0), (30, 30, 0), (100, 100, 0) $$,
  'os saldos iniciais saem do livro-razão');

-- =====================================================================================================================
-- Quem não pode: o pedido de resgate está desligado (regulamento 8.1)
-- =====================================================================================================================
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select throws_ok(
  $$ select public.redeem(gen_random_uuid(), gen_random_uuid(), current_setting('t.w1')::bigint, gen_random_uuid(), 'v1:aXY=:ZW5k:dGFn', repeat('a', 64)) $$,
  '42501', null, 'anon não resgata');
reset role;

select throws_ok(
  $$ select public.redeem(pg_temp.uid('p1'), pg_temp.sid('p1'), current_setting('t.w1')::bigint, gen_random_uuid(), 'v1:aXY=:ZW5k:dGFn', repeat('a', 64)) $$,
  'P0001', 'resgate_desativado', 'P1, com saldo de sobra, não pede resgate: o brinde vem da faixa');
select throws_ok(
  $$ select public.redeem(pg_temp.uid('blk'), pg_temp.sid('blk'), current_setting('t.w1')::bigint, gen_random_uuid(), null, null) $$,
  'P0001', 'resgate_desativado', 'o pedido está desligado para todos');

-- =====================================================================================================================
-- A concessão de P1
-- =====================================================================================================================
select set_config('t.red1', pg_temp.conceder('p1', 't.w1')::text, true);
select set_config('request.jwt.claims',
  '{"sub":"aaaaaaaa-0000-4000-8000-0000000000e1","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select results_eq(
  $$ select saldo, acumulado, resgatado from public.balances $$,
  $$ values (100, 100, 0) $$, 'sem débito: o saldo de P1 continua o acumulado');
select results_eq(
  $$ select protocolo ~ '^BALY-2026-[0-9]{6}$', status, pontos, entrega from public.redemptions $$,
  $$ values (true, 'solicitado', 30, 'casa') $$, 'P1 vê o próprio brinde, com protocolo (pontos = a faixa)');
select results_eq(
  $$ select tipo, valor from public.points_ledger order by id $$,
  $$ values ('credito_cupom', 100) $$, 'o extrato de P1 só tem o crédito do cupom');
select results_eq($$ select status from public.redemption_events order by id $$, $$ values ('disponivel'), ('solicitado') $$,
  'a linha do tempo começa em "disponivel" e segue com a confirmação ("solicitado")');
select throws_ok($$ select disponivel from public.reward_products $$, '42501', null, 'P1 não vê o estoque (S-09: só interno)');
select throws_ok($$ select endereco_enc from public.redemptions $$, '42501', null, 'P1 não lê o endereço cifrado pela API');
select throws_ok($$ select idempotency_key from public.redemptions $$, '42501', null, 'P1 não lê a chave de idempotência');
select throws_ok(
  $$ insert into public.redemptions (user_id, reward_product_id, pontos, entrega, idempotency_key)
     values ('aaaaaaaa-0000-4000-8000-0000000000e1', current_setting('t.w2')::bigint, 1, 'retirada', gen_random_uuid()) $$,
  '42501', null, 'P1 não cria resgate por INSERT direto');
select throws_ok($$ update public.redemptions set status = 'entregue' $$, '42501', null, 'P1 não altera o status do resgate');
select throws_ok(
  $$ select public.advance_redemption('aaaaaaaa-0000-4000-8000-0000000000e1', gen_random_uuid(), (select id from public.redemptions), null) $$,
  '42501', null, 'participante não avança o próprio resgate');
select throws_ok(
  $$ select public.cancel_redemption('aaaaaaaa-0000-4000-8000-0000000000e1', gen_random_uuid(), (select id from public.redemptions), 'quero meus pontos de volta') $$,
  '42501', null, 'participante não cancela resgate pela função da equipe');
select throws_ok($$ select public.restock('aaaaaaaa-0000-4000-8000-0000000000e1', gen_random_uuid(), current_setting('t.w1')::bigint, 100, gen_random_uuid()) $$,
  '42501', null, 'participante não repõe estoque');
reset role;

select results_eq(
  $$ select reservado, disponivel from public.reward_products where id = current_setting('t.w1')::bigint $$,
  $$ values (1, 1) $$, 'a concessão reserva uma unidade');
select is((select count(*) from public.audit_log where acao = 'brinde_concedido' and at = now()), 1::bigint,
  'a concessão vai para a auditoria uma vez');

-- =====================================================================================================================
-- P2: a última unidade, e a falta de estoque nunca recusa (8.2.1)
-- =====================================================================================================================
select set_config('t.red2', pg_temp.conceder('p2', 't.w1')::text, true);
select set_config('request.jwt.claims',
  '{"sub":"bbbbbbbb-0000-4000-8000-0000000000e2","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is_empty($$ select 1 from public.redemptions where user_id <> 'bbbbbbbb-0000-4000-8000-0000000000e2' $$,
  'P2 não vê o resgate de P1');
reset role;
select set_config('t.red3', pg_temp.conceder('blk', 't.w1')::text, true);
select results_eq(
  $$ select reservado, disponivel, estado from public.reward_products where id = current_setting('t.w1')::bigint $$,
  $$ values (3, -1, 'esgotado') $$, 'sem unidade, a concessão sai mesmo assim: o disponível fica negativo (a logística vê a falta)');

-- =====================================================================================================================
-- Logística
-- =====================================================================================================================
create function pg_temp.avancar(p text, p_rastreio text default null) returns jsonb language sql as $$
  select public.advance_redemption(pg_temp.uid(p), pg_temp.sid(p), current_setting('t.red1')::bigint, p_rastreio,
                                   null, case when p_rastreio is not null then 'https://rastreamento.correios.com.br/app/index.php' end);
$$;
select throws_ok($$ select pg_temp.avancar('aud') $$, '42501', 'forbidden', 'auditor não avança resgate (não é logística)');
select throws_ok($$ select pg_temp.avancar('log_aal1') $$, '42501', 'forbidden', 'logística sem MFA não avança resgate');
-- D30 (regulamento_vs3): o auditor abre o pedido antes de conferir.
select public.redemption_review_detail(pg_temp.uid('aud'), pg_temp.sid('aud'), current_setting('t.red1')::bigint);
select is(public.release_redemption(pg_temp.uid('aud'), pg_temp.sid('aud'), current_setting('t.red1')::bigint) ->> 'status', 'aprovado',
  'solicitado → aprovado (a conferência do auditor, auditoria_resgates)');
select is(pg_temp.avancar('log') ->> 'status', 'separado', 'aprovado → separado');
select throws_ok($$ select pg_temp.avancar('log') $$, '22023', 'tracking_required', 'entrega em casa não vira "enviado" sem código de rastreio');
select is(pg_temp.avancar('log', 'AB123456789BR') ->> 'status', 'enviado', 'separado → enviado, com rastreio');
select throws_ok($$ select public.cancel_redemption(pg_temp.uid('log'), pg_temp.sid('log'), current_setting('t.red1')::bigint, 'desistência do participante') $$,
  'P0001', 'redemption_not_cancellable', 'resgate já enviado não é cancelado');
select is(pg_temp.avancar('log') ->> 'status', 'entregue', 'enviado → entregue');
select throws_ok($$ select pg_temp.avancar('log') $$, 'P0001', 'redemption_final', 'resgate entregue não avança mais');
select throws_ok($$ select public.advance_redemption(pg_temp.uid('log'), pg_temp.sid('log'), 999999999, null) $$, 'P0002', 'redemption_not_found',
  'resgate inexistente é recusado');
select throws_ok($$ select public.release_redemption(pg_temp.uid('aud'), pg_temp.sid('aud'), current_setting('t.red3')::bigint) $$,
  '42501', 'account_blocked', 'brinde de conta bloqueada não é conferido');

-- Cancelamento do brinde de P2 (ainda "solicitado", em conferência: é o auditor quem cancela, auditoria_resgates):
-- nada a devolver no livro-razão.
create function pg_temp.cancelar(p_motivo text) returns jsonb language sql as $$
  select public.cancel_redemption(pg_temp.uid('aud'), pg_temp.sid('aud'), current_setting('t.red2')::bigint, p_motivo);
$$;
select throws_ok($$ select pg_temp.cancelar(' ') $$, '22023', 'reason_required', 'cancelar sem motivo é recusado');
select is(pg_temp.cancelar('Endereço fora da área de entrega') - 'id',
  '{"ok": true, "status": "cancelado", "pontos_devolvidos": 0}'::jsonb, 'o auditor cancela o pedido de P2 em conferência (sem pontos a devolver)');
select throws_ok($$ select pg_temp.cancelar('de novo, outra vez') $$, 'P0001', 'redemption_not_cancellable', 'cancelar duas vezes é recusado');
select throws_ok($$ select public.advance_redemption(pg_temp.uid('log'), pg_temp.sid('log'), current_setting('t.red2')::bigint, null) $$,
  'P0001', 'redemption_final', 'resgate cancelado não avança');

-- Reposição.
create function pg_temp.repor(p text, p_w text, p_qtd integer) returns jsonb language sql as $$
  select public.restock(pg_temp.uid(p), pg_temp.sid(p), current_setting(p_w)::bigint, p_qtd, gen_random_uuid());
$$;
select is((pg_temp.repor('log', 't.w2', 5) ->> 'estoque_total')::integer, 6, 'a logística repõe 5 unidades');
select throws_ok($$ select pg_temp.repor('log', 't.w2', 0) $$, '22023', 'invalid_quantity', 'reposição de zero é recusada');
select throws_ok($$ select pg_temp.repor('log', 't.w2', -3) $$, '22023', 'invalid_quantity', 'reposição negativa é recusada');
select throws_ok($$ select public.restock(pg_temp.uid('log'), pg_temp.sid('log'), 999999999, 5, gen_random_uuid()) $$, 'P0002', 'reward_not_found',
  'repor produto inexistente é recusado');

-- A gestão também repõe estoque (S-02: repor é da logística e da gestão).
select is((pg_temp.repor('ges', 't.w2', 1) ->> 'estoque_total')::integer, 7, 'a gestão também repõe estoque');

-- =====================================================================================================================
-- O que ficou gravado
-- =====================================================================================================================
select results_eq(
  $$ select status from public.redemption_events where redemption_id = current_setting('t.red1')::bigint order by id $$,
  $$ values ('disponivel'), ('solicitado'), ('aprovado'), ('separado'), ('enviado'), ('entregue') $$,
  'a linha do tempo do brinde de P1 tem os 6 passos, na ordem');
select results_eq(
  $$ select estoque_total, reservado, entregue from public.reward_products where id = current_setting('t.w1')::bigint $$,
  $$ values (2, 2, 1) $$,
  'estoque do produto de 30: 1 entregue (P1), a unidade de P2 devolvida e a de BLK reservada');
select results_eq(
  $$ select tipo, valor from public.points_ledger where user_id = 'bbbbbbbb-0000-4000-8000-0000000000e2' order by id $$,
  $$ values ('credito_cupom', 30) $$,
  'o extrato de P2 continua só com o crédito: brinde não debita nem devolve');
select results_eq(
  $$ select tipo from public.notifications where user_id = 'aaaaaaaa-0000-4000-8000-0000000000e1' order by id $$,
  $$ values ('brinde_concedido'), ('resgate_aprovado'), ('resgate_separado'), ('resgate_enviado'), ('resgate_entregue') $$,
  'P1 foi avisado da concessão e de cada mudança de status');
select is(
  (select texto from public.notifications where user_id = 'aaaaaaaa-0000-4000-8000-0000000000e1' and tipo = 'resgate_enviado'),
  (select protocolo || ' · AB123456789BR' from public.redemptions where id = current_setting('t.red1')::bigint),
  'o aviso de envio traz o protocolo e o rastreio');
select is(
  (select count(*) from public.audit_log
    where acao in ('resgate_conferido', 'resgate_avancado', 'resgate_cancelado', 'estoque_reposto') and at = now()),
  7::bigint, 'a conferência, cada avanço, o cancelamento e cada reposição vão para a auditoria');

-- P1 vê a própria linha do tempo; P2 não vê a de P1.
select set_config('request.jwt.claims',
  '{"sub":"aaaaaaaa-0000-4000-8000-0000000000e1","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*) from public.redemption_events), 6::bigint, 'P1 vê os 6 eventos do próprio brinde');
select throws_ok($$ select por from public.redemption_events $$, '42501', null, 'P1 não vê quem da equipe mexeu no resgate');
reset role;
select throws_ok($$ select pg_temp.conceder('p1', 't.w1') $$, '23505', null,
  'a mesma faixa não é concedida duas vezes (índice único, mesmo depois de entregue)');

select set_config('request.jwt.claims',
  '{"sub":"bbbbbbbb-0000-4000-8000-0000000000e2","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*) from public.redemption_events where redemption_id = current_setting('t.red1')::bigint), 0::bigint,
  'P2 não vê a linha do tempo do resgate de P1');
reset role;

-- Estorno: sem débito, o saldo acompanha o acumulado.
insert into public.points_ledger (user_id, tipo, valor, receipt_id)
select user_id, 'estorno_cupom', -100, id from public.receipts where user_id = 'aaaaaaaa-0000-4000-8000-0000000000e1';
select results_eq(
  $$ select saldo, acumulado, resgatado from public.balances where user_id = 'aaaaaaaa-0000-4000-8000-0000000000e1' $$,
  $$ values (0, 0, 0) $$, 'depois do estorno, saldo e acumulado de P1 voltam a 0 (o brinde já concedido não debita)');

-- =====================================================================================================================
-- Regras gravadas no banco, mesmo para o dono
-- =====================================================================================================================
select throws_ok(
  $$ insert into public.points_ledger (user_id, tipo, valor, redemption_id)
     values ('aaaaaaaa-0000-4000-8000-0000000000e1', 'devolucao_resgate', 30, current_setting('t.red2')::bigint),
            ('aaaaaaaa-0000-4000-8000-0000000000e1', 'devolucao_resgate', 30, current_setting('t.red2')::bigint) $$,
  '23505', null, 'o banco recusa uma segunda devolução para o mesmo resgate');
select throws_ok(
  $$ insert into public.redemptions (user_id, reward_product_id, pontos, entrega, idempotency_key)
     values ('bbbbbbbb-0000-4000-8000-0000000000e2', current_setting('t.w2')::bigint, 45, 'retirada',
             (select idempotency_key from public.redemptions where id = current_setting('t.red1')::bigint)) $$,
  '23505', null, 'a chave de idempotência é única');
select throws_ok(
  $$ insert into public.redemptions (user_id, reward_product_id, pontos, entrega, idempotency_key)
     values ('bbbbbbbb-0000-4000-8000-0000000000e2', current_setting('t.w2')::bigint, 45, 'casa', gen_random_uuid()) $$,
  '23514', null, 'entrega em casa sem endereço é recusada pela tabela (fora de "aguardando endereço")');
select throws_ok(
  $$ insert into public.redemptions (user_id, reward_product_id, pontos, status, entrega, idempotency_key, origem)
     values ('bbbbbbbb-0000-4000-8000-0000000000e2', current_setting('t.w2')::bigint, 45, 'aguardando_endereco', 'casa', gen_random_uuid(), 'faixa') $$,
  '23514', null, 'brinde de faixa sem prazo de postagem é recusado pela tabela');
select throws_ok($$ update public.redemption_events set status = 'entregue' $$, '42501', null, 'a linha do tempo recusa UPDATE');
select throws_ok($$ delete from public.redemption_events $$, '42501', null, 'a linha do tempo recusa DELETE direto');
select is(
  (select coalesce(sum(valor), 0) from public.points_ledger),
  (select sum(saldo)::bigint from public.balances),
  'a soma dos saldos é igual à soma do livro-razão');

select * from finish();
rollback;
