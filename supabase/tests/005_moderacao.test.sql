-- Moderação e livro-razão: só auditor com MFA decide; cada cupom credita uma única vez; ninguém decide o próprio
-- cupom; o livro-razão é imutável e o saldo é derivado dele.
-- Desde a moderacao_v2 (D34), as funções da moderação são só do servidor (service_role), com a sessão e o papel
-- conferidos no banco; a gestão não modera (R1); o "próximo" sorteia entre os primeiros da fila (aqui o sorteio é de 1,
-- para a ordem ficar visível); a decisão exige a foto vista. As regras novas da S-06 estão em 013_moderacao_v2.
-- Os testes rodam no banco do projeto, que já tem dados (D28): cada conferência olha só o que este arquivo criou.
-- `at = now()` isola as linhas desta transação, porque `now()` é o instante em que ela começou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(66);

-- P1 e P2 participantes; AUD e AUD2 auditores (AUD também tem conta de participante com o mesmo CPF, para o teste de
-- autoaprovação); GES gestão.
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
-- Papel só vale ativado (migração d34_infra; S-02). O CPF da auditora é o da conta de participante dela.
insert into public.admin_roles (user_id, papel, ativado_em, cpf_hash) values
  ('cccccccc-0000-4000-8000-0000000000d3', 'auditor', now(), repeat('3', 64)),
  ('dddddddd-0000-4000-8000-0000000000d4', 'auditor', now(), null),
  ('eeeeeeee-0000-4000-8000-0000000000d5', 'leitura', now(), null);
select set_config('t.s_aud',      tests.sessao('cccccccc-0000-4000-8000-0000000000d3', 'aal2', interval '0', true)::text, true);
select set_config('t.s_aud_aal1', tests.sessao('cccccccc-0000-4000-8000-0000000000d3', 'aal1', interval '0', false)::text, true);
select set_config('t.s_aud2',     tests.sessao('dddddddd-0000-4000-8000-0000000000d4', 'aal2', interval '0', true)::text, true);
select set_config('t.s_ges',      tests.sessao('eeeeeeee-0000-4000-8000-0000000000d5', 'aal2', interval '0', true)::text, true);
create function pg_temp.aud() returns uuid language sql as $$ select 'cccccccc-0000-4000-8000-0000000000d3'::uuid $$;
create function pg_temp.aud2() returns uuid language sql as $$ select 'dddddddd-0000-4000-8000-0000000000d4'::uuid $$;
create function pg_temp.r(n integer) returns bigint language sql as $$ select current_setting('t.r' || n)::bigint $$;

-- A fila é global. Para o teste ser determinístico, os cupons que já estavam em análise ficam reservados (para uma
-- conta que não audita) enquanto esta transação durar; ela é desfeita no fim. O sorteio vira de 1 cupom.
update public.receipts
   set claimed_by = 'aaaaaaaa-0000-4000-8000-0000000000d1', claimed_at = now(), claimed_until = now() + interval '1 hour'
 where status = 'em_analise';
update public.settings set valor = '1' where chave = 'mod_sorteio_k';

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
-- Uma foto por cupom, com o upload processado (o foto_id da moderação é o id do upload).
create temp table fotos (receipt_id bigint primary key, upload uuid not null) on commit drop;
insert into fotos select r.id, gen_random_uuid() from public.receipts r
 where r.user_id in ('aaaaaaaa-0000-4000-8000-0000000000d1', 'bbbbbbbb-0000-4000-8000-0000000000d2', 'cccccccc-0000-4000-8000-0000000000d3');
insert into private.receipt_photos (receipt_id, user_id, path, ordem, bytes, largura, altura, sha256)
select f.receipt_id, r.user_id, r.user_id::text || '/' || f.upload::text || '.jpg', 1, 1000, 100, 100, repeat('a', 64)
  from fotos f join public.receipts r on r.id = f.receipt_id;
insert into private.uploads_emitidos (id, user_id, path, status, photo_id, ip_hash, expira_em, processado_em)
select f.upload, p.user_id, p.path, 'processado', p.id, repeat('e', 64), now(), now()
  from fotos f join private.receipt_photos p on p.receipt_id = f.receipt_id;
create function pg_temp.ver(p_staff uuid, p_sessao text, p_id bigint) returns jsonb language sql as $$
  select public.receipt_photo_view(p_staff, current_setting(p_sessao)::uuid, p_id, (select upload from fotos where receipt_id = p_id));
$$;

-- =====================================================================================================================
-- Quem não é auditor
-- =====================================================================================================================
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select throws_ok($$ select public.claim_next_receipt('cccccccc-0000-4000-8000-0000000000d3', gen_random_uuid(), null) $$,
  '42501', null, 'anon não acessa a fila');
select throws_ok($$ select public.review_receipt('cccccccc-0000-4000-8000-0000000000d3', gen_random_uuid(), 1, 'aprovar', null, null, null) $$,
  '42501', null, 'anon não decide cupom');
reset role;

select set_config('request.jwt.claims',
  '{"sub":"aaaaaaaa-0000-4000-8000-0000000000d1","role":"authenticated","aal":"aal2","user_metadata":{"papel":"auditor"}}', true);
set local role authenticated;
select throws_ok($$ select public.claim_next_receipt('aaaaaaaa-0000-4000-8000-0000000000d1', gen_random_uuid(), null) $$,
  '42501', null, 'participante não acessa a fila de moderação (nem com papel forjado no metadata)');
select throws_ok($$ select public.claim_receipt('aaaaaaaa-0000-4000-8000-0000000000d1', gen_random_uuid(), current_setting('t.r1')::bigint, 'motivo do teste') $$,
  '42501', null, 'participante não reserva cupom');
select throws_ok(
  $$ select public.review_receipt('aaaaaaaa-0000-4000-8000-0000000000d1', gen_random_uuid(), current_setting('t.r1')::bigint, 'aprovar', null, null, null) $$,
  '42501', null, 'participante não aprova o próprio cupom pela função');
select throws_ok($$ select public.receipt_for_review('aaaaaaaa-0000-4000-8000-0000000000d1', gen_random_uuid(), current_setting('t.r1')::bigint) $$,
  '42501', null, 'participante não chama a leitura que monta o cupom para o auditor');
select throws_ok(
  $$ insert into public.points_ledger (user_id, tipo, valor, receipt_id)
     values ('aaaaaaaa-0000-4000-8000-0000000000d1', 'credito_cupom', 999, current_setting('t.r1')::bigint) $$,
  '42501', null, 'participante não credita pontos direto no livro-razão');
select throws_ok(
  $$ insert into public.balances (user_id, saldo) values ('aaaaaaaa-0000-4000-8000-0000000000d1', 999) $$,
  '42501', null, 'participante não cria saldo');
reset role;

-- Auditor sem MFA (pelo servidor, com a sessão aal1 dele).
select throws_ok($$ select public.claim_next_receipt(pg_temp.aud(), current_setting('t.s_aud_aal1')::uuid, null) $$,
  '42501', 'forbidden', 'auditor sem MFA não acessa a fila');

-- =====================================================================================================================
-- Fila: maior risco primeiro, depois o mais antigo; cada auditor recebe um cupom diferente
-- =====================================================================================================================
-- R4 (risco 99) é da própria auditora (mesmo CPF): a fila pula. Entre R2 e R3 (risco 80), sai o mais antigo: R3.
select is((public.claim_next_receipt(pg_temp.aud(), current_setting('t.s_aud')::uuid, null) ->> 'id')::bigint, pg_temp.r(3),
  'a fila entrega o cupom de maior risco e mais antigo, pulando o da própria auditora');
select throws_ok($$ select public.claim_next_receipt(pg_temp.aud(), current_setting('t.s_aud')::uuid, null) $$, 'P0001', 'claim_active',
  'pedir de novo, com a reserva vigente, é recusado (decida ou libere antes)');
select results_eq(
  $$ select claimed_by, claimed_until > now() + interval '29 minutes' and claimed_until <= now() + interval '30 minutes'
       from public.receipts where id = current_setting('t.r3')::bigint $$,
  $$ values ('cccccccc-0000-4000-8000-0000000000d3'::uuid, true) $$,
  'o cupom fica reservado por 30 minutos para quem abriu (reserva_30_min)');
select is((public.claim_next_receipt(pg_temp.aud2(), current_setting('t.s_aud2')::uuid, null) ->> 'id')::bigint, pg_temp.r(4),
  'o segundo auditor recebe outro cupom (o de risco 99, que não é dele)');
select throws_ok(
  $$ select public.review_receipt(pg_temp.aud2(), current_setting('t.s_aud2')::uuid, current_setting('t.r3')::bigint, 'aprovar', null, null, null) $$,
  'P0001', 'receipt_not_claimed', 'o segundo auditor não decide o cupom reservado pela primeira');
select lives_ok($$ select public.release_receipt(pg_temp.aud2(), current_setting('t.s_aud2')::uuid, current_setting('t.r4')::bigint, null) $$,
  'o segundo auditor devolve o cupom à fila');
select throws_ok($$ select public.claim_receipt(pg_temp.aud2(), current_setting('t.s_aud2')::uuid, current_setting('t.r3')::bigint, 'motivo do teste') $$,
  'P0001', 'receipt_claimed', 'o segundo auditor não reserva o cupom que está com a primeira');

-- =====================================================================================================================
-- Aprovar: credita uma vez, com os pontos congelados
-- =====================================================================================================================
select throws_ok(
  $$ select public.review_receipt(pg_temp.aud(), current_setting('t.s_aud')::uuid, current_setting('t.r3')::bigint, 'talvez', null, null, null) $$,
  '22023', 'invalid_decision', 'decisão desconhecida é recusada');
select throws_ok(
  $$ select public.review_receipt(pg_temp.aud(), current_setting('t.s_aud')::uuid, current_setting('t.r3')::bigint, 'aprovar', null, null, null) $$,
  'P0001', 'photo_not_viewed', 'aprovar sem abrir a foto é recusado');
select pg_temp.ver(pg_temp.aud(), 't.s_aud', pg_temp.r(3));
select is(
  public.review_receipt(pg_temp.aud(), current_setting('t.s_aud')::uuid, pg_temp.r(3), 'aprovar', null, null, null) - 'id',
  '{"ok": true, "status": "aprovado", "pontos_creditados": 2, "corrigido": false}'::jsonb, 'a auditora aprova o cupom de P2');
select throws_ok(
  $$ select public.review_receipt(pg_temp.aud(), current_setting('t.s_aud')::uuid, current_setting('t.r3')::bigint, 'aprovar', null, null, null) $$,
  'P0001', 'receipt_not_pending', 'aprovar de novo (duplo clique) é recusado');
select throws_ok(
  $$ select public.review_receipt(pg_temp.aud(), current_setting('t.s_aud')::uuid, current_setting('t.r3')::bigint, 'reprovar', 1, null, null) $$,
  'P0001', 'receipt_not_pending', 'cupom aprovado não é reprovado depois pela mesma função');
select throws_ok($$ select public.claim_receipt(pg_temp.aud(), current_setting('t.s_aud')::uuid, current_setting('t.r3')::bigint, 'motivo do teste') $$,
  'P0001', 'receipt_not_pending', 'cupom já decidido não é reservado de novo');
select throws_ok($$ select public.review_receipt(pg_temp.aud(), current_setting('t.s_aud')::uuid, 999999999, 'aprovar', null, null, null) $$,
  'P0002', 'receipt_not_found', 'cupom inexistente é recusado');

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
-- Ninguém decide o próprio cupom (mesmo CPF da auditora noutra conta)
-- =====================================================================================================================
select is((select claimed_by from public.receipts where id = current_setting('t.r4')::bigint), null, 'o cupom devolvido fica sem reserva');
select is(public.claim_receipt(pg_temp.aud(), current_setting('t.s_aud')::uuid, pg_temp.r(4), 'motivo do teste'),
  '{"ok": false, "motivo": "conflict_of_interest"}'::jsonb, 'a auditora não abre o próprio cupom (conflito de interesse)');
-- Mesmo que a reserva exista (forçada aqui), decidir o próprio cupom é recusado.
create function pg_temp.forcar_reserva_r4() returns void language sql as $$
  update public.receipts set claimed_by = pg_temp.aud(), claimed_at = now(), claimed_until = now() + interval '5 minutes'
   where id = pg_temp.r(4);
  insert into private.photo_views (receipt_id, photo_id, staff_id)
  select pg_temp.r(4), p.id, pg_temp.aud() from private.receipt_photos p where p.receipt_id = pg_temp.r(4);
$$;
select pg_temp.forcar_reserva_r4();
select is(public.review_receipt(pg_temp.aud(), current_setting('t.s_aud')::uuid, pg_temp.r(4), 'aprovar', null, null, null) ->> 'motivo',
  'conflict_of_interest', 'a auditora não aprova o próprio cupom');
select pg_temp.forcar_reserva_r4();
select is(public.review_receipt(pg_temp.aud(), current_setting('t.s_aud')::uuid, pg_temp.r(4), 'reprovar', 1, null, null) ->> 'motivo',
  'conflict_of_interest', 'nem reprova o próprio cupom');
select is((select status from public.receipts where id = current_setting('t.r4')::bigint), 'em_analise',
  'o cupom da auditora continua em análise');

-- =====================================================================================================================
-- Reprovar: motivo obrigatório; reenvio e sinalização conforme o motivo
-- =====================================================================================================================
select lives_ok($$ select public.claim_receipt(pg_temp.aud2(), current_setting('t.s_aud2')::uuid, current_setting('t.r2')::bigint, 'motivo do teste')
                  || pg_temp.ver(pg_temp.aud2(), 't.s_aud2', current_setting('t.r2')::bigint) $$,
  'o segundo auditor abre R2 e a foto');
select throws_ok(
  $$ select public.review_receipt(pg_temp.aud2(), current_setting('t.s_aud2')::uuid, current_setting('t.r2')::bigint, 'reprovar', null, null, null) $$,
  '22023', 'reason_required', 'reprovar sem motivo é recusado');
select throws_ok(
  $$ select public.review_receipt(pg_temp.aud2(), current_setting('t.s_aud2')::uuid, current_setting('t.r2')::bigint, 'reprovar', 999, null, null) $$,
  '22023', 'reason_required', 'motivo inexistente é recusado');
-- Motivo 1: "Foto ilegível" (permite reenvio).
select is(
  public.review_receipt(pg_temp.aud2(), current_setting('t.s_aud2')::uuid, pg_temp.r(2), 'reprovar', 1, null, null) - 'id',
  '{"ok": true, "status": "reprovado", "permite_reenvio": true}'::jsonb, 'reprovado por foto ilegível');

select lives_ok($$ select public.claim_receipt(pg_temp.aud2(), current_setting('t.s_aud2')::uuid, current_setting('t.r1')::bigint, 'motivo do teste')
                  || pg_temp.ver(pg_temp.aud2(), 't.s_aud2', current_setting('t.r1')::bigint) $$,
  'o segundo auditor abre R1 e a foto');
-- Motivo 4: "Suspeita de fraude" (não permite reenvio e sinaliza a conta).
select is(
  public.review_receipt(pg_temp.aud2(), current_setting('t.s_aud2')::uuid, pg_temp.r(1), 'reprovar', 4, null, null) - 'id',
  '{"ok": true, "status": "reprovado", "permite_reenvio": false}'::jsonb, 'reprovado por suspeita de fraude');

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
  $$ values ('Cupom C-' || pg_temp.r(2) || ': Foto ilegível: envie uma nova foto com o cupom inteiro.'),
            ('Cupom C-' || pg_temp.r(1) || ': Suspeita de fraude: imagem repetida ou adulterada.') $$,
  'P1 recebe o protocolo e o motivo de cada reprovação (S-23)');
select is((select count(*) from public.audit_log where acao = 'cupom_reprovado' and at = now()), 2::bigint,
  'as reprovações vão para a auditoria');

-- =====================================================================================================================
-- Reserva vencida
-- =====================================================================================================================
select lives_ok($$ select public.claim_receipt(pg_temp.aud(), current_setting('t.s_aud')::uuid, current_setting('t.r5')::bigint, 'motivo do teste') $$,
  'a auditora abre R5');
update public.receipts set claimed_until = now() - interval '1 minute' where id = current_setting('t.r5')::bigint;
select throws_ok(
  $$ select public.review_receipt(pg_temp.aud(), current_setting('t.s_aud')::uuid, current_setting('t.r5')::bigint, 'aprovar', null, null, null) $$,
  'P0001', 'receipt_not_claimed', 'com a reserva vencida, a decisão é recusada');
-- R4 (da auditora) segue com outra pessoa, para a fila mostrar só o cupom vencido.
update public.receipts set claimed_by = 'aaaaaaaa-0000-4000-8000-0000000000d1', claimed_at = now(), claimed_until = now() + interval '1 hour'
 where id = current_setting('t.r4')::bigint;
select is((public.claim_next_receipt(pg_temp.aud2(), current_setting('t.s_aud2')::uuid, null) ->> 'id')::bigint, pg_temp.r(5),
  'o cupom com reserva vencida volta para a fila e vai para outro auditor');
select is(
  public.receipt_for_review(pg_temp.aud2(), current_setting('t.s_aud2')::uuid, pg_temp.r(5)) -> 'participante' ->> 'nome', 'Pedro Dois',
  'o auditor recebe o nome do participante, os itens e as fotos do cupom');
select ok(
  (public.receipt_for_review(pg_temp.aud2(), current_setting('t.s_aud2')::uuid, pg_temp.r(5)) ?& array['itens', 'fotos', 'sinais', 'risco', 'pagina', 'chave'])
  and not (public.receipt_for_review(pg_temp.aud2(), current_setting('t.s_aud2')::uuid, pg_temp.r(5)) ? 'sefaz'),
  'o cupom para análise traz itens, fotos, sinais, risco, página oficial e chave (a SEFAZ saiu, D30)');

-- Quem não é auditor nem gestão não modera (sem hierarquia de papéis; a gestão modera desde a gestao_audita).
select throws_ok($$ select public.claim_next_receipt('eeeeeeee-0000-4000-8000-0000000000d5', current_setting('t.s_ges')::uuid, null) $$,
  '42501', 'forbidden', 'a leitura não recebe cupom da fila');
select throws_ok(
  $$ select public.review_receipt('eeeeeeee-0000-4000-8000-0000000000d5', current_setting('t.s_ges')::uuid, current_setting('t.r4')::bigint, 'aprovar', null, null, null) $$,
  '42501', 'forbidden', 'a leitura não aprova cupom');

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
