-- Moderação e livro-razão: só auditor com MFA decide; cada cupom credita uma única vez; ninguém decide o próprio
-- cupom; o livro-razão é imutável e o saldo é derivado dele.
-- Os testes rodam no banco do projeto, que já tem dados (D28): cada conferência olha só o que este arquivo criou.
-- `at = now()` isola as linhas desta transação, porque `now()` é o instante em que ela começou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(65);

-- P1 e P2 participantes; AUD e AUD2 auditores (AUD também participa, para o teste de autoaprovação); GES gestão.
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-0000000000d1', 'p1@teste.local'),
  ('bbbbbbbb-0000-4000-8000-0000000000d2', 'p2@teste.local'),
  ('cccccccc-0000-4000-8000-0000000000d3', 'auditor@teste.local'),
  ('dddddddd-0000-4000-8000-0000000000d4', 'auditor2@teste.local'),
  ('eeeeeeee-0000-4000-8000-0000000000d5', 'gestao@teste.local');
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, telefone_enc, uf, origem) values
  ('aaaaaaaa-0000-4000-8000-0000000000d1', 'Paula Um', repeat('1', 64), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'v1:aXY=:Y2lmcmE=:dGFn', 'SP', 'teste'),
  ('bbbbbbbb-0000-4000-8000-0000000000d2', 'Pedro Dois', repeat('2', 64), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'v1:aXY=:Y2lmcmE=:dGFn', 'RJ', 'teste'),
  ('cccccccc-0000-4000-8000-0000000000d3', 'Ana Auditora', repeat('3', 64), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'v1:aXY=:Y2lmcmE=:dGFn', 'SP', 'teste');
-- Papel só vale ativado (migração d34_infra; S-02).
insert into public.admin_roles (user_id, papel, ativado_em) values
  ('cccccccc-0000-4000-8000-0000000000d3', 'auditor', now()),
  ('dddddddd-0000-4000-8000-0000000000d4', 'auditor', now()),
  ('eeeeeeee-0000-4000-8000-0000000000d5', 'gestao', now());

-- A fila é global. Para o teste ser determinístico, os cupons que já estavam em análise ficam reservados (para uma
-- conta que não audita) enquanto esta transação durar; ela é desfeita no fim.
update public.receipts
   set claimed_by = 'aaaaaaaa-0000-4000-8000-0000000000d1', claimed_until = now() + interval '1 hour'
 where status = 'em_analise';

-- Cupons em análise. R1 e R2 de P1; R3 e R5 de P2; R4 da própria auditora.
insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, pontos_declarados, risk_score, created_at) values
  ('aaaaaaaa-0000-4000-8000-0000000000d1', '35261112345678000190650010000502111476209132', '12345678000190', 'SP', '2611', '001', '000050211', 4, 10, now() - interval '5 hours'),
  ('aaaaaaaa-0000-4000-8000-0000000000d1', '35261112ABC34501DE35650010000502121476288322', '12ABC34501DE35', 'SP', '2611', '001', '000050212', 6, 80, now() - interval '1 hour'),
  ('bbbbbbbb-0000-4000-8000-0000000000d2', '33261223456789000101650020000610001430590051', '23456789000101', 'RJ', '2612', '002', '000061000', 2, 80, now() - interval '3 hours'),
  ('cccccccc-0000-4000-8000-0000000000d3', '41261145678901000123650010000700011243379258', '45678901000123', 'PR', '2611', '001', '000070001', 9, 99, now() - interval '4 hours'),
  ('bbbbbbbb-0000-4000-8000-0000000000d2', '41261145678901000123650010000700021243458449', '45678901000123', 'PR', '2611', '001', '000070002', 1, 5, now() - interval '2 hours');
select set_config('t.r' || row_number() over (order by id), id::text, true)
  from public.receipts where user_id in ('aaaaaaaa-0000-4000-8000-0000000000d1', 'bbbbbbbb-0000-4000-8000-0000000000d2', 'cccccccc-0000-4000-8000-0000000000d3');
insert into public.receipt_items (receipt_id, user_id, sku, qtd, pontos_unit)
select r.id, r.user_id, 'trad', r.pontos_declarados, 1
  from public.receipts r where r.user_id in ('aaaaaaaa-0000-4000-8000-0000000000d1', 'bbbbbbbb-0000-4000-8000-0000000000d2', 'cccccccc-0000-4000-8000-0000000000d3');

-- =====================================================================================================================
-- Quem não é auditor
-- =====================================================================================================================
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select throws_ok($$ select public.claim_next_receipt() $$, '42501', null, 'anon não acessa a fila');
select throws_ok($$ select public.review_receipt(1, 'aprovar') $$, '42501', null, 'anon não decide cupom');
reset role;

select set_config('request.jwt.claims',
  '{"sub":"aaaaaaaa-0000-4000-8000-0000000000d1","role":"authenticated","aal":"aal2","user_metadata":{"papel":"auditor"}}', true);
set local role authenticated;
select throws_ok($$ select public.claim_next_receipt() $$, '42501', 'forbidden', 'participante não acessa a fila de moderação');
select throws_ok($$ select public.claim_receipt(current_setting('t.r1')::bigint) $$, '42501', 'forbidden', 'participante não reserva cupom');
select throws_ok(
  $$ select public.review_receipt(current_setting('t.r1')::bigint, 'aprovar') $$,
  '42501', 'forbidden', 'participante não aprova o próprio cupom pela função');
select throws_ok($$ select private.receipt_for_review(current_setting('t.r1')::bigint) $$, '42501', null,
  'participante não chama a função interna que monta o cupom para o auditor');
select throws_ok(
  $$ insert into public.points_ledger (user_id, tipo, valor, receipt_id)
     values ('aaaaaaaa-0000-4000-8000-0000000000d1', 'credito_cupom', 999, current_setting('t.r1')::bigint) $$,
  '42501', null, 'participante não credita pontos direto no livro-razão');
select throws_ok(
  $$ insert into public.balances (user_id, saldo) values ('aaaaaaaa-0000-4000-8000-0000000000d1', 999) $$,
  '42501', null, 'participante não cria saldo');
reset role;

-- Auditor sem MFA.
select set_config('request.jwt.claims',
  '{"sub":"cccccccc-0000-4000-8000-0000000000d3","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$ select public.claim_next_receipt() $$, '42501', 'forbidden', 'auditor sem MFA não acessa a fila');
reset role;

-- =====================================================================================================================
-- Fila: maior risco primeiro, depois o mais antigo; cada auditor recebe um cupom diferente
-- =====================================================================================================================
select set_config('request.jwt.claims',
  '{"sub":"cccccccc-0000-4000-8000-0000000000d3","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;

-- R4 (risco 99) é da própria auditora: a fila pula. Entre R2 e R3 (risco 80), sai o mais antigo: R3.
select is((public.claim_next_receipt() ->> 'id')::bigint, current_setting('t.r3')::bigint,
  'a fila entrega o cupom de maior risco e mais antigo, pulando o da própria auditora');
select is((public.claim_next_receipt() ->> 'id')::bigint, current_setting('t.r3')::bigint,
  'pedir de novo devolve o cupom que a auditora já tem reservado');
reset role;

select results_eq(
  $$ select claimed_by, claimed_until > now() + interval '4 minutes' and claimed_until <= now() + interval '5 minutes'
       from public.receipts where id = current_setting('t.r3')::bigint $$,
  $$ values ('cccccccc-0000-4000-8000-0000000000d3'::uuid, true) $$,
  'o cupom fica reservado por 5 minutos para quem abriu');

select set_config('request.jwt.claims',
  '{"sub":"dddddddd-0000-4000-8000-0000000000d4","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((public.claim_next_receipt() ->> 'id')::bigint, current_setting('t.r4')::bigint,
  'o segundo auditor recebe outro cupom (o de risco 99, que não é dele)');
select throws_ok($$ select public.claim_receipt(current_setting('t.r3')::bigint) $$, 'P0001', 'receipt_claimed',
  'o segundo auditor não reserva o cupom que está com a primeira');
select throws_ok(
  $$ select public.review_receipt(current_setting('t.r3')::bigint, 'aprovar') $$,
  'P0001', 'receipt_not_claimed', 'o segundo auditor não decide o cupom reservado pela primeira');
reset role;

-- =====================================================================================================================
-- Aprovar: credita uma vez, com os pontos congelados
-- =====================================================================================================================
select set_config('request.jwt.claims',
  '{"sub":"cccccccc-0000-4000-8000-0000000000d3","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;

select throws_ok(
  $$ select public.review_receipt(current_setting('t.r3')::bigint, 'talvez') $$,
  '22023', 'invalid_decision', 'decisão desconhecida é recusada');
select is(
  public.review_receipt(current_setting('t.r3')::bigint, 'aprovar') - 'id',
  '{"status": "aprovado", "pontos": 2}'::jsonb, 'a auditora aprova o cupom de P2');
select throws_ok(
  $$ select public.review_receipt(current_setting('t.r3')::bigint, 'aprovar') $$,
  'P0001', 'receipt_not_pending', 'aprovar de novo (duplo clique) é recusado');
select throws_ok(
  $$ select public.review_receipt(current_setting('t.r3')::bigint, 'reprovar', 1) $$,
  'P0001', 'receipt_not_pending', 'cupom aprovado não é reprovado depois pela mesma função');
select throws_ok($$ select public.claim_receipt(current_setting('t.r3')::bigint) $$, 'P0001', 'receipt_not_pending',
  'cupom já decidido não é reservado de novo');
select throws_ok($$ select public.review_receipt(999999999, 'aprovar') $$, 'P0002', 'receipt_not_found',
  'cupom inexistente é recusado');
reset role;

select results_eq(
  $$ select status, pontos_aprovados, reviewed_by, claimed_by from public.receipts where id = current_setting('t.r3')::bigint $$,
  $$ values ('aprovado', 2, 'cccccccc-0000-4000-8000-0000000000d3'::uuid, null::uuid) $$,
  'o cupom fica aprovado, com quem decidiu e sem reserva');
select results_eq(
  $$ select user_id, tipo, valor, created_by from public.points_ledger where receipt_id = current_setting('t.r3')::bigint $$,
  $$ values ('bbbbbbbb-0000-4000-8000-0000000000d2'::uuid, 'credito_cupom', 2, 'cccccccc-0000-4000-8000-0000000000d3'::uuid) $$,
  'um único crédito no livro-razão, com os pontos do cupom');
select results_eq(
  $$ select saldo, acumulado, resgatado from public.balances where user_id = 'bbbbbbbb-0000-4000-8000-0000000000d2' $$,
  $$ values (2, 2, 0) $$, 'o saldo de P2 passa a 2 pontos');
select is(
  (select titulo from public.notifications where user_id = 'bbbbbbbb-0000-4000-8000-0000000000d2' and tipo = 'cupom_aprovado'),
  '+2 pontos confirmados', 'P2 recebe o aviso da aprovação');
select is((select count(*) from public.audit_log where acao = 'cupom_aprovado' and at = now()), 1::bigint,
  'a aprovação vai para a auditoria');
select throws_ok(
  $$ insert into public.points_ledger (user_id, tipo, valor, receipt_id)
     values ('bbbbbbbb-0000-4000-8000-0000000000d2', 'credito_cupom', 2, current_setting('t.r3')::bigint) $$,
  '23505', null, 'o banco recusa um segundo crédito para o mesmo cupom');

-- =====================================================================================================================
-- Ninguém decide o próprio cupom
-- =====================================================================================================================
-- R4 está reservado para o segundo auditor; ele libera e a dona (auditora) tenta decidir.
select set_config('request.jwt.claims',
  '{"sub":"dddddddd-0000-4000-8000-0000000000d4","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$ select public.release_receipt(current_setting('t.r4')::bigint) $$, 'o segundo auditor devolve o cupom à fila');
reset role;
select is((select claimed_by from public.receipts where id = current_setting('t.r4')::bigint), null, 'o cupom devolvido fica sem reserva');

select set_config('request.jwt.claims',
  '{"sub":"cccccccc-0000-4000-8000-0000000000d3","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$ select public.claim_receipt(current_setting('t.r4')::bigint) $$, 'a auditora abre o próprio cupom');
select throws_ok(
  $$ select public.review_receipt(current_setting('t.r4')::bigint, 'aprovar') $$,
  '42501', 'self_review', 'a auditora não aprova o próprio cupom');
select throws_ok(
  $$ select public.review_receipt(current_setting('t.r4')::bigint, 'reprovar', 1) $$,
  '42501', 'self_review', 'nem reprova o próprio cupom');
reset role;
select is((select status from public.receipts where id = current_setting('t.r4')::bigint), 'em_analise',
  'o cupom da auditora continua em análise');

-- =====================================================================================================================
-- Reprovar: motivo obrigatório; reenvio e sinalização conforme o motivo
-- =====================================================================================================================
select set_config('request.jwt.claims',
  '{"sub":"dddddddd-0000-4000-8000-0000000000d4","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;

select lives_ok($$ select public.claim_receipt(current_setting('t.r2')::bigint) $$, 'o segundo auditor abre R2');
select throws_ok(
  $$ select public.review_receipt(current_setting('t.r2')::bigint, 'reprovar') $$,
  '22023', 'reason_required', 'reprovar sem motivo é recusado');
select throws_ok(
  $$ select public.review_receipt(current_setting('t.r2')::bigint, 'reprovar', 999) $$,
  '22023', 'reason_required', 'motivo inexistente é recusado');
-- Motivo 1: "Foto ilegível" (permite reenvio).
select is(
  public.review_receipt(current_setting('t.r2')::bigint, 'reprovar', 1) - 'id',
  '{"status": "reprovado", "permite_reenvio": true}'::jsonb, 'reprovado por foto ilegível');

select lives_ok($$ select public.claim_receipt(current_setting('t.r1')::bigint) $$, 'o segundo auditor abre R1');
-- Motivo 4: "Suspeita de fraude" (não permite reenvio e sinaliza a conta).
select is(
  public.review_receipt(current_setting('t.r1')::bigint, 'reprovar', 4) - 'id',
  '{"status": "reprovado", "permite_reenvio": false}'::jsonb, 'reprovado por suspeita de fraude');
reset role;

select results_eq(
  $$ select status, bloqueia_chave, rejection_reason_id::integer from public.receipts
      where id in (current_setting('t.r2')::bigint, current_setting('t.r1')::bigint) order by id $$,
  $$ values ('reprovado', true, 4), ('reprovado', false, 1) $$,
  '"foto ilegível" libera a chave para reenvio; "suspeita de fraude" mantém a chave bloqueada');
select is((select status from public.profiles where id = 'aaaaaaaa-0000-4000-8000-0000000000d1'), 'sinalizado',
  'a conta de P1 fica sinalizada depois da suspeita de fraude');
select is((select count(*) from public.points_ledger where user_id = 'aaaaaaaa-0000-4000-8000-0000000000d1'), 0::bigint,
  'cupom reprovado não gera crédito');
select is_empty($$ select 1 from public.balances where user_id = 'aaaaaaaa-0000-4000-8000-0000000000d1' $$,
  'P1 continua sem saldo');
select results_eq(
  $$ select texto from public.notifications
      where user_id = 'aaaaaaaa-0000-4000-8000-0000000000d1' and tipo = 'cupom_reprovado' order by id $$,
  $$ values ('Foto ilegível: envie uma nova foto com o cupom inteiro.'),
            ('Suspeita de fraude: imagem repetida ou adulterada.') $$,
  'P1 recebe o motivo de cada reprovação');
select is((select count(*) from public.audit_log where acao = 'cupom_reprovado' and at = now()), 2::bigint,
  'as reprovações vão para a auditoria');

-- =====================================================================================================================
-- Reserva vencida
-- =====================================================================================================================
select set_config('request.jwt.claims',
  '{"sub":"cccccccc-0000-4000-8000-0000000000d3","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select lives_ok($$ select public.claim_receipt(current_setting('t.r5')::bigint) $$, 'a auditora abre R5');
reset role;
update public.receipts set claimed_until = now() - interval '1 minute' where id = current_setting('t.r5')::bigint;

select set_config('request.jwt.claims',
  '{"sub":"cccccccc-0000-4000-8000-0000000000d3","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok(
  $$ select public.review_receipt(current_setting('t.r5')::bigint, 'aprovar') $$,
  'P0001', 'receipt_not_claimed', 'com a reserva vencida, a decisão é recusada');
reset role;

select set_config('request.jwt.claims',
  '{"sub":"dddddddd-0000-4000-8000-0000000000d4","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((public.claim_next_receipt() ->> 'id')::bigint, current_setting('t.r5')::bigint,
  'o cupom com reserva vencida volta para a fila e vai para outro auditor');
select is(
  public.claim_next_receipt() -> 'participante' ->> 'nome', 'Pedro Dois',
  'o auditor recebe o nome do participante, os itens e as fotos do cupom');
select ok(
  (public.claim_next_receipt() ?& array['itens', 'fotos', 'sinais', 'risco', 'sefaz', 'chave']),
  'o cupom para análise traz itens, fotos, sinais, risco, SEFAZ e chave');
reset role;

-- A gestão também modera (hierarquia de papéis). A reserva que a auditora fez do próprio cupom já venceu.
update public.receipts set claimed_until = now() - interval '1 minute' where id = current_setting('t.r4')::bigint;
select set_config('request.jwt.claims',
  '{"sub":"eeeeeeee-0000-4000-8000-0000000000d5","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is((public.claim_next_receipt() ->> 'id')::bigint, current_setting('t.r4')::bigint,
  'a gestão recebe o próximo cupom livre da fila');
select is(public.review_receipt(current_setting('t.r4')::bigint, 'aprovar') ->> 'status', 'aprovado',
  'a gestão aprova o cupom da auditora (outra pessoa decide)');
reset role;

-- =====================================================================================================================
-- Cada participante vê só o próprio extrato
-- =====================================================================================================================
select set_config('request.jwt.claims',
  '{"sub":"bbbbbbbb-0000-4000-8000-0000000000d2","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select results_eq($$ select tipo, valor from public.points_ledger $$, $$ values ('credito_cupom', 2) $$, 'P2 vê o próprio extrato');
select is((select saldo from public.balances), 2, 'P2 vê o próprio saldo');
select throws_ok($$ select created_by from public.points_ledger $$, '42501', null, 'P2 não vê quem lançou o crédito');
select throws_ok($$ update public.balances set saldo = 9999 $$, '42501', null, 'P2 não altera o próprio saldo');
select throws_ok($$ update public.points_ledger set valor = 9999 $$, '42501', null, 'P2 não altera o livro-razão');
reset role;

select set_config('request.jwt.claims',
  '{"sub":"aaaaaaaa-0000-4000-8000-0000000000d1","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select is_empty($$ select 1 from public.points_ledger $$, 'P1 não vê o extrato de P2');
select is_empty($$ select 1 from public.balances $$, 'P1 não vê o saldo de P2');
reset role;

-- =====================================================================================================================
-- Livro-razão imutável e coerente, mesmo para o dono do banco
-- =====================================================================================================================
select throws_ok($$ update public.points_ledger set valor = 9999 $$, '42501', null, 'o livro-razão recusa UPDATE');
select throws_ok($$ delete from public.points_ledger $$, '42501', null, 'o livro-razão recusa DELETE');
select throws_ok($$ truncate public.points_ledger cascade $$, '42501', null, 'o livro-razão recusa TRUNCATE');
select throws_ok(
  $$ insert into public.points_ledger (user_id, tipo, valor, receipt_id)
     values ('aaaaaaaa-0000-4000-8000-0000000000d1', 'credito_cupom', -5, current_setting('t.r1')::bigint) $$,
  '23514', null, 'crédito com valor negativo é recusado');
select throws_ok(
  $$ insert into public.points_ledger (user_id, tipo, valor)
     values ('aaaaaaaa-0000-4000-8000-0000000000d1', 'credito_cupom', 5) $$,
  '23514', null, 'crédito sem cupom de origem é recusado');
select is(
  (select sum(valor) from public.points_ledger where user_id = 'cccccccc-0000-4000-8000-0000000000d3'),
  (select saldo::bigint from public.balances where user_id = 'cccccccc-0000-4000-8000-0000000000d3'),
  'o saldo é igual à soma dos lançamentos');

select * from finish();
rollback;
