-- Resgate: saldo e estoque conferidos na mesma transação, pedido repetido não debita duas vezes, logística avança
-- um passo por vez e o cancelamento devolve pontos e estoque.
-- Os testes rodam no banco do projeto, que já tem dados (D28): cada conferência olha só o que este arquivo criou.
-- `at = now()` isola as linhas desta transação, porque `now()` é o instante em que ela começou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(69);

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

-- Pontos: um cupom aprovado para cada participante, com o crédito correspondente no livro-razão.
insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, status, pontos_declarados, pontos_aprovados, reviewed_at) values
  ('aaaaaaaa-0000-4000-8000-0000000000e1', '35261112345678000190650010000502111476209132', '12345678000190', 'SP', '2611', '001', '000050211', 'aprovado', 100, 100, now()),
  ('bbbbbbbb-0000-4000-8000-0000000000e2', '33261223456789000101650020000610001430590051', '23456789000101', 'RJ', '2612', '002', '000061000', 'aprovado', 30, 30, now()),
  ('cccccccc-0000-4000-8000-0000000000e3', '41261145678901000123650010000700011243379258', '45678901000123', 'PR', '2611', '001', '000070001', 'aprovado', 100, 100, now());
insert into public.points_ledger (user_id, tipo, valor, receipt_id)
select r.user_id, 'credito_cupom', r.pontos_aprovados, r.id
  from public.receipts r where r.user_id in ('aaaaaaaa-0000-4000-8000-0000000000e1', 'bbbbbbbb-0000-4000-8000-0000000000e2', 'cccccccc-0000-4000-8000-0000000000e3');

-- Produtos de resgate: W1 (30 pontos, 2 unidades), W2 (45 pontos, 1 unidade), W3 inativo.
insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, ativo) values
  ('Ioiô de teste', 30, 'Modelo A', 19.90, 2, true),
  ('Cooler de teste', 45, 'Modelo B', 89.90, 1, true),
  ('Prêmio desativado', 30, 'Modelo C', 9.90, 10, false);
select set_config('t.w' || row_number() over (order by id), id::text, true)
  from public.reward_products where created_at = now();

select results_eq(
  $$ select saldo, acumulado, resgatado from public.balances where user_id in ('aaaaaaaa-0000-4000-8000-0000000000e1', 'bbbbbbbb-0000-4000-8000-0000000000e2', 'cccccccc-0000-4000-8000-0000000000e3') order by user_id $$,
  $$ values (100, 100, 0), (30, 30, 0), (100, 100, 0) $$,
  'os saldos iniciais saem do livro-razão');

-- =====================================================================================================================
-- Quem não pode
-- =====================================================================================================================
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select throws_ok(
  $$ select public.redeem(current_setting('t.w1')::bigint, gen_random_uuid(), 'retirada') $$,
  '42501', null, 'anon não resgata');
reset role;

select set_config('request.jwt.claims',
  '{"sub":"cccccccc-0000-4000-8000-0000000000e3","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok(
  $$ select public.redeem(current_setting('t.w1')::bigint, gen_random_uuid(), 'retirada') $$,
  '42501', 'account_blocked', 'conta bloqueada não resgata, mesmo com saldo');
reset role;

-- =====================================================================================================================
-- P1 resgata
-- =====================================================================================================================
select set_config('request.jwt.claims',
  '{"sub":"aaaaaaaa-0000-4000-8000-0000000000e1","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;

select throws_ok(
  $$ select public.redeem(current_setting('t.w1')::bigint, null, 'retirada') $$,
  '22023', 'idempotency_required', 'pedido sem chave de idempotência é recusado');
select throws_ok(
  $$ select public.redeem(current_setting('t.w1')::bigint, gen_random_uuid(), 'drone') $$,
  '22023', 'invalid_delivery', 'forma de entrega desconhecida é recusada');
select throws_ok(
  $$ select public.redeem(current_setting('t.w1')::bigint, gen_random_uuid(), 'casa') $$,
  '22023', 'address_required', 'entrega em casa sem endereço é recusada');
select throws_ok(
  $$ select public.redeem(current_setting('t.w3')::bigint, gen_random_uuid(), 'retirada') $$,
  'P0002', 'reward_not_found', 'produto desativado não é resgatado');
select throws_ok(
  $$ select public.redeem(999999999, gen_random_uuid(), 'retirada') $$,
  'P0002', 'reward_not_found', 'produto inexistente é recusado');

select is(
  public.redeem(current_setting('t.w1')::bigint, '11111111-1111-4111-8111-111111111111', 'casa',
                'v1:aXY=:ZW5kZXJlY28=:dGFn', repeat('a', 64)) - 'id' - 'protocolo',
  '{"status": "solicitado", "pontos": 30, "repetido": false}'::jsonb,
  'P1 resgata o produto de 30 pontos, com entrega em casa');
select is(
  public.redeem(current_setting('t.w1')::bigint, '11111111-1111-4111-8111-111111111111', 'casa',
                'v1:aXY=:ZW5kZXJlY28=:dGFn', repeat('a', 64)) ->> 'repetido',
  'true', 'o mesmo pedido repetido (duplo clique) devolve o resgate que já existe');
select results_eq(
  $$ select saldo, acumulado, resgatado from public.balances $$,
  $$ values (70, 100, 30) $$, 'o saldo de P1 caiu 30 pontos, uma vez só');
select results_eq(
  $$ select protocolo ~ '^BALY-2026-[0-9]{6}$', status, pontos, entrega from public.redemptions $$,
  $$ values (true, 'solicitado', 30, 'casa') $$, 'P1 vê o próprio resgate, com protocolo');
select results_eq(
  $$ select tipo, valor from public.points_ledger order by id $$,
  $$ values ('credito_cupom', 100), ('debito_resgate', -30) $$, 'o extrato de P1 mostra o crédito e um único débito');
select results_eq($$ select status from public.redemption_events $$, $$ values ('solicitado') $$, 'a linha do tempo começa em "solicitado"');
select is((select disponivel from public.reward_products where id = current_setting('t.w1')::bigint), 1,
  'sobrou 1 unidade do produto');
select throws_ok($$ select endereco_enc from public.redemptions $$, '42501', null, 'P1 não lê o endereço cifrado pela API');
select throws_ok($$ select idempotency_key from public.redemptions $$, '42501', null, 'P1 não lê a chave de idempotência');
select throws_ok(
  $$ insert into public.redemptions (user_id, reward_product_id, pontos, entrega, idempotency_key)
     values ('aaaaaaaa-0000-4000-8000-0000000000e1', current_setting('t.w2')::bigint, 1, 'retirada', gen_random_uuid()) $$,
  '42501', null, 'P1 não cria resgate por INSERT direto');
select throws_ok($$ update public.redemptions set status = 'entregue' $$, '42501', null, 'P1 não altera o status do resgate');
select throws_ok(
  $$ select public.advance_redemption((select id from public.redemptions)) $$,
  '42501', 'forbidden', 'participante não avança o próprio resgate');
select throws_ok(
  $$ select public.cancel_redemption((select id from public.redemptions), 'quero meus pontos de volta') $$,
  '42501', 'forbidden', 'participante não cancela resgate pela função da equipe');
select throws_ok($$ select public.restock(current_setting('t.w1')::bigint, 100) $$, '42501', 'forbidden', 'participante não repõe estoque');
reset role;

select set_config('t.red1', (select id::text from public.redemptions where user_id = 'aaaaaaaa-0000-4000-8000-0000000000e1'), true);
select is((select count(*) from public.audit_log where acao = 'resgate_criado' and at = now()), 1::bigint,
  'o resgate vai para a auditoria uma vez');

-- =====================================================================================================================
-- P2: saldo insuficiente, última unidade e produto esgotado
-- =====================================================================================================================
select set_config('request.jwt.claims',
  '{"sub":"bbbbbbbb-0000-4000-8000-0000000000e2","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok(
  $$ select public.redeem(current_setting('t.w2')::bigint, gen_random_uuid(), 'retirada') $$,
  'P0001', 'insufficient_points', 'P2 (30 pontos) não resgata o produto de 45');
select throws_ok(
  $$ select public.redeem(current_setting('t.w1')::bigint, '11111111-1111-4111-8111-111111111111', 'retirada') $$,
  '42501', 'idempotency_conflict', 'a chave de idempotência de outra pessoa não devolve o resgate dela');
select is(
  public.redeem(current_setting('t.w1')::bigint, '22222222-2222-4222-8222-222222222222', 'retirada') ->> 'status',
  'solicitado', 'P2 resgata a última unidade do produto de 30');
select is_empty($$ select 1 from public.redemptions where user_id <> 'bbbbbbbb-0000-4000-8000-0000000000e2' $$,
  'P2 não vê o resgate de P1');
reset role;
select set_config('t.red2', (select id::text from public.redemptions where user_id = 'bbbbbbbb-0000-4000-8000-0000000000e2'), true);

select set_config('request.jwt.claims',
  '{"sub":"aaaaaaaa-0000-4000-8000-0000000000e1","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select estado from public.reward_products where id = current_setting('t.w1')::bigint), 'esgotado',
  'o produto aparece como esgotado');
select throws_ok(
  $$ select public.redeem(current_setting('t.w1')::bigint, gen_random_uuid(), 'retirada') $$,
  'P0001', 'out_of_stock', 'P1 tem saldo, mas o produto acabou de esgotar');
reset role;

-- Pausa (modo instabilidade).
update public.settings set valor = 'true' where chave = 'modo_instabilidade';
select set_config('request.jwt.claims',
  '{"sub":"aaaaaaaa-0000-4000-8000-0000000000e1","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok(
  $$ select public.redeem(current_setting('t.w2')::bigint, gen_random_uuid(), 'retirada') $$,
  'P0001', 'service_paused', 'com o modo instabilidade ligado, o resgate fica pausado');
reset role;
update public.settings set valor = 'false' where chave = 'modo_instabilidade';

-- =====================================================================================================================
-- Logística
-- =====================================================================================================================
select set_config('request.jwt.claims',
  '{"sub":"eeeeeeee-0000-4000-8000-0000000000e5","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok($$ select public.advance_redemption(current_setting('t.red1')::bigint) $$, '42501', 'forbidden',
  'auditor não avança resgate (não é logística)');
reset role;

select set_config('request.jwt.claims',
  '{"sub":"dddddddd-0000-4000-8000-0000000000e4","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$ select public.advance_redemption(current_setting('t.red1')::bigint) $$, '42501', 'forbidden',
  'logística sem MFA não avança resgate');
reset role;

select set_config('request.jwt.claims',
  '{"sub":"dddddddd-0000-4000-8000-0000000000e4","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(public.advance_redemption(current_setting('t.red1')::bigint) ->> 'status', 'aprovado', 'solicitado → aprovado');
select is(public.advance_redemption(current_setting('t.red1')::bigint) ->> 'status', 'separado', 'aprovado → separado');
select throws_ok($$ select public.advance_redemption(current_setting('t.red1')::bigint) $$, '22023', 'tracking_required',
  'entrega em casa não vira "enviado" sem código de rastreio');
select is(public.advance_redemption(current_setting('t.red1')::bigint, 'AB123456789BR') ->> 'status', 'enviado',
  'separado → enviado, com rastreio');
select throws_ok($$ select public.cancel_redemption(current_setting('t.red1')::bigint, 'desistência') $$,
  'P0001', 'redemption_not_cancellable', 'resgate já enviado não é cancelado');
select is(public.advance_redemption(current_setting('t.red1')::bigint) ->> 'status', 'entregue', 'enviado → entregue');
select throws_ok($$ select public.advance_redemption(current_setting('t.red1')::bigint) $$, 'P0001', 'redemption_final',
  'resgate entregue não avança mais');
select throws_ok($$ select public.advance_redemption(999999999) $$, 'P0002', 'redemption_not_found', 'resgate inexistente é recusado');

-- Cancelamento do resgate de P2 (ainda "solicitado").
select throws_ok($$ select public.cancel_redemption(current_setting('t.red2')::bigint, ' ') $$, '22023', 'reason_required',
  'cancelar sem motivo é recusado');
select is(
  public.cancel_redemption(current_setting('t.red2')::bigint, 'Endereço fora da área de entrega') - 'id',
  '{"status": "cancelado", "pontos_devolvidos": 30}'::jsonb, 'a logística cancela o resgate de P2');
select throws_ok($$ select public.cancel_redemption(current_setting('t.red2')::bigint, 'de novo') $$,
  'P0001', 'redemption_not_cancellable', 'cancelar duas vezes é recusado');
select throws_ok($$ select public.advance_redemption(current_setting('t.red2')::bigint) $$, 'P0001', 'redemption_final',
  'resgate cancelado não avança');

-- Reposição.
select is((public.restock(current_setting('t.w2')::bigint, 5) ->> 'estoque_total')::integer, 6, 'a logística repõe 5 unidades');
select throws_ok($$ select public.restock(current_setting('t.w2')::bigint, 0) $$, '22023', 'invalid_quantity', 'reposição de zero é recusada');
select throws_ok($$ select public.restock(current_setting('t.w2')::bigint, -3) $$, '22023', 'invalid_quantity', 'reposição negativa é recusada');
select throws_ok($$ select public.restock(999999999, 5) $$, 'P0002', 'reward_not_found', 'repor produto inexistente é recusado');
reset role;

-- A gestão também opera a logística (hierarquia de papéis).
select set_config('request.jwt.claims',
  '{"sub":"ffffffff-0000-4000-8000-0000000000e6","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((public.restock(current_setting('t.w2')::bigint, 1) ->> 'estoque_total')::integer, 7, 'a gestão também repõe estoque');
reset role;

-- =====================================================================================================================
-- O que ficou gravado
-- =====================================================================================================================
select results_eq(
  $$ select status from public.redemption_events where redemption_id = current_setting('t.red1')::bigint order by id $$,
  $$ values ('solicitado'), ('aprovado'), ('separado'), ('enviado'), ('entregue') $$,
  'a linha do tempo do resgate de P1 tem os 5 passos, na ordem');
select results_eq(
  $$ select estoque_total, reservado, entregue, estado from public.reward_products where id = current_setting('t.w1')::bigint $$,
  $$ values (2, 1, 1, 'disponivel') $$,
  'estoque do produto de 30: 1 entregue (P1) e a unidade de P2 devolvida');
select results_eq(
  $$ select saldo, acumulado, resgatado from public.balances where user_id = 'bbbbbbbb-0000-4000-8000-0000000000e2' $$,
  $$ values (30, 30, 0) $$, 'P2 recebeu os 30 pontos de volta');
select results_eq(
  $$ select tipo, valor from public.points_ledger where user_id = 'bbbbbbbb-0000-4000-8000-0000000000e2' order by id $$,
  $$ values ('credito_cupom', 30), ('debito_resgate', -30), ('devolucao_resgate', 30) $$,
  'o extrato de P2 mostra crédito, débito e devolução');
select results_eq(
  $$ select tipo from public.notifications where user_id = 'aaaaaaaa-0000-4000-8000-0000000000e1' order by id $$,
  $$ values ('resgate_solicitado'), ('resgate_aprovado'), ('resgate_separado'), ('resgate_enviado'), ('resgate_entregue') $$,
  'P1 foi avisado a cada mudança de status');
select is(
  (select texto from public.notifications where user_id = 'aaaaaaaa-0000-4000-8000-0000000000e1' and tipo = 'resgate_enviado'),
  (select protocolo || ' · AB123456789BR' from public.redemptions where id = current_setting('t.red1')::bigint),
  'o aviso de envio traz o protocolo e o rastreio');
select is(
  (select count(*) from public.audit_log
    where acao in ('resgate_avancado', 'resgate_cancelado', 'estoque_reposto') and at = now()),
  7::bigint, 'cada avanço, cancelamento e reposição vai para a auditoria');

-- P1 vê a própria linha do tempo; P2 não vê a de P1.
select set_config('request.jwt.claims',
  '{"sub":"aaaaaaaa-0000-4000-8000-0000000000e1","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*) from public.redemption_events), 5::bigint, 'P1 vê os 5 eventos do próprio resgate');
select throws_ok($$ select por from public.redemption_events $$, '42501', null, 'P1 não vê quem da equipe mexeu no resgate');
-- Com a unidade devolvida por P2, P1 consegue resgatar de novo.
select is(
  public.redeem(current_setting('t.w1')::bigint, '33333333-3333-4333-8333-333333333333', 'retirada') ->> 'status',
  'solicitado', 'com o estoque devolvido, P1 resgata de novo');
select is((select saldo from public.balances), 40, 'saldo de P1: 100 − 30 − 30 = 40');
reset role;

select set_config('request.jwt.claims',
  '{"sub":"bbbbbbbb-0000-4000-8000-0000000000e2","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is((select count(*) from public.redemption_events where redemption_id = current_setting('t.red1')::bigint), 0::bigint,
  'P2 não vê a linha do tempo do resgate de P1');
reset role;

-- =====================================================================================================================
-- Saldo negativo depois de um estorno: o resgate fica bloqueado
-- =====================================================================================================================
insert into public.points_ledger (user_id, tipo, valor, receipt_id)
select user_id, 'estorno_cupom', -100, id from public.receipts where user_id = 'aaaaaaaa-0000-4000-8000-0000000000e1';
select results_eq(
  $$ select saldo, acumulado, resgatado from public.balances where user_id = 'aaaaaaaa-0000-4000-8000-0000000000e1' $$,
  $$ values (-60, 0, 60) $$, 'depois do estorno, o saldo de P1 fica negativo');
select set_config('request.jwt.claims',
  '{"sub":"aaaaaaaa-0000-4000-8000-0000000000e1","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok(
  $$ select public.redeem(current_setting('t.w2')::bigint, gen_random_uuid(), 'retirada') $$,
  'P0001', 'insufficient_points', 'com saldo negativo, P1 não resgata');
reset role;

-- =====================================================================================================================
-- Regras gravadas no banco, mesmo para o dono
-- =====================================================================================================================
select throws_ok(
  $$ insert into public.points_ledger (user_id, tipo, valor, redemption_id)
     values ('aaaaaaaa-0000-4000-8000-0000000000e1', 'debito_resgate', -30, current_setting('t.red1')::bigint) $$,
  '23505', null, 'o banco recusa um segundo débito para o mesmo resgate');
select throws_ok(
  $$ insert into public.redemptions (user_id, reward_product_id, pontos, entrega, idempotency_key)
     values ('bbbbbbbb-0000-4000-8000-0000000000e2', current_setting('t.w2')::bigint, 45, 'retirada', '11111111-1111-4111-8111-111111111111') $$,
  '23505', null, 'a chave de idempotência é única');
select throws_ok(
  $$ insert into public.redemptions (user_id, reward_product_id, pontos, entrega, idempotency_key)
     values ('bbbbbbbb-0000-4000-8000-0000000000e2', current_setting('t.w2')::bigint, 45, 'casa', gen_random_uuid()) $$,
  '23514', null, 'entrega em casa sem endereço é recusada pela tabela');
select throws_ok($$ update public.redemption_events set status = 'entregue' $$, '42501', null, 'a linha do tempo recusa UPDATE');
select throws_ok($$ delete from public.redemption_events $$, '42501', null, 'a linha do tempo recusa DELETE direto');
select is(
  (select coalesce(sum(valor), 0) from public.points_ledger),
  (select sum(saldo)::bigint from public.balances),
  'a soma dos saldos é igual à soma do livro-razão');

select * from finish();
rollback;
