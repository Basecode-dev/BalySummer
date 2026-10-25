-- resgate_v2 (S-07; DECISOES-DIA-0 §4.2 S8, §4.4 e §4.5): resgate pelo servidor (endereço cifrado, idempotência,
-- pré-checagem, travas, estoque baixo), conta bloqueada, impedida e sinalizada, conferência e avanço pela logística,
-- cancelamento com motivo e alerta, sinalização pela gestão e as leituras da logística (lista e detalhe com teto).
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(84);

-- ---------------------------------------------------------------------------------------------------------------------
-- Montagem
-- ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('75000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('resgate-v2:' || p, 'sha256'), 'hex');
$$;
-- Participantes: P1 (100), P2 (30), PB bloqueado, PS sinalizado, PI impedido (100 cada), P3 (0, com 100 em análise),
-- P5 (100, para o limite por hora), PQ (100, para a sinalização), PR (cupom na fila). Equipe: L logística, A auditor,
-- G gestão, R leitura, L1 logística sem MFA.
insert into auth.users (id, email)
select pg_temp.u(n), 'resg-' || n || '@teste.local' from unnest(array[1, 2, 3, 4, 5, 6, 7, 8, 9, 20, 21, 22, 23, 24]) as n;
insert into private.staff_impedidos (cpf_hash, origem) values (pg_temp.h('cpf-pi'), 'teste');
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, status, origem)
select pg_temp.u(x.n), x.nome, pg_temp.h('cpf-' || x.c), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', x.st, 'teste'
  from (values (1, 'Paula Um', 'p1', 'ativo'), (2, 'Pedro Dois', 'p2', 'ativo'), (3, 'Bia Bloqueada', 'pb', 'bloqueado'),
               (4, 'Sara Sinalizada', 'ps', 'sinalizado'), (5, 'Ivo Impedido', 'pi', 'ativo'), (6, 'Tito Três', 'p3', 'ativo'),
               (7, 'Cinco Cinco', 'p5', 'ativo'), (8, 'Quitéria Q', 'pq', 'ativo'), (9, 'Rui Recibo', 'pr', 'ativo')) as x (n, nome, c, st);
insert into public.admin_roles (user_id, papel, nome, origem, ativado_em) values
  (pg_temp.u(20), 'logistica', 'Lia Logística', 'teste', now()), (pg_temp.u(21), 'auditor', 'Ana Auditora', 'teste', now()),
  (pg_temp.u(22), 'gestao', 'Gil Gestão', 'teste', now()), (pg_temp.u(23), 'leitura', 'Rita Leitura', 'teste', now()),
  (pg_temp.u(24), 'logistica', 'Lino Sem MFA', 'teste', now());
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s select 'p' || n, pg_temp.u(n), tests.sessao(pg_temp.u(n)) from generate_series(1, 9) as n;
insert into s values
  ('l', pg_temp.u(20), tests.sessao(pg_temp.u(20), 'aal2', interval '0', true)),
  ('a', pg_temp.u(21), tests.sessao(pg_temp.u(21), 'aal2', interval '0', true)),
  ('g', pg_temp.u(22), tests.sessao(pg_temp.u(22), 'aal2', interval '0', true)),
  ('r', pg_temp.u(23), tests.sessao(pg_temp.u(23), 'aal2', interval '0', true)),
  ('l1', pg_temp.u(24), tests.sessao(pg_temp.u(24), 'aal1', interval '0', false));
create function pg_temp.uid(p text) returns uuid language sql as $$ select s.uid from s where s.nome = p $$;
create function pg_temp.sid(p text) returns uuid language sql as $$ select s.sid from s where s.nome = p $$;

-- Pontos: um cupom aprovado para quem tem saldo; P3 tem só um cupom em análise.
create temp sequence chaves;
create function pg_temp.cupom(p_dono integer, p_status text, p_pontos integer) returns bigint language plpgsql as $$
declare
  v_n  bigint := nextval('chaves');
  v_id bigint;
begin
  insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, status, pontos_declarados,
                               pontos_aprovados, reviewed_at)
  values (pg_temp.u(p_dono), lpad(v_n::text, 44, '5'), '12345678000190', 'SP', '2610', '001', lpad(v_n::text, 9, '0'), p_status,
          p_pontos, case when p_status = 'aprovado' then p_pontos end, case when p_status = 'aprovado' then now() end)
  returning id into v_id;
  if p_status = 'aprovado' then
    insert into public.points_ledger (user_id, tipo, valor, receipt_id) values (pg_temp.u(p_dono), 'credito_cupom', p_pontos, v_id);
  end if;
  return v_id;
end $$;
select pg_temp.cupom(x.n, 'aprovado', x.p) from (values (1, 100), (2, 30), (3, 100), (4, 100), (5, 100), (7, 100), (8, 100)) as x (n, p);
select pg_temp.cupom(6, 'em_analise', 100);
select set_config('t.c_pq', pg_temp.cupom(8, 'em_analise', 4)::text, true);
select set_config('t.c_pr', pg_temp.cupom(9, 'em_analise', 4)::text, true);

-- Prêmios: W1 (30, 2 unid.), W2 (45, 1), W3 inativo, W4 (10, 40 com 38 reservadas: 2 disponíveis), W5 (1, 100).
insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, reservado, ativo) values
  ('Resg W1', 30, 'Modelo W1', 19.90, 2, 0, true), ('Resg W2', 45, 'Modelo W2', 89.90, 1, 0, true),
  ('Resg W3', 30, 'Modelo W3', 9.90, 10, 0, false), ('Resg W4', 10, 'Modelo W4', 5.00, 40, 38, true),
  ('Resg W5', 1, 'Modelo W5', 1.00, 100, 0, true);
create function pg_temp.w(n integer) returns bigint language sql as $$ select id from public.reward_products where nome = 'Resg W' || n $$;
create function pg_temp.resgatar(p text, p_w integer, p_idem uuid default null, p_hash text default null) returns jsonb language sql as $$
  select public.redeem(pg_temp.uid(p), pg_temp.sid(p), pg_temp.w(p_w), coalesce(p_idem, gen_random_uuid()),
                       'v1:aXY=:ZW5kZXJlY28=:dGFn', coalesce(p_hash, pg_temp.h('end-' || p)));
$$;

-- =====================================================================================================================
-- Esquema e parâmetros (S07-P1)
-- =====================================================================================================================
select hasnt_function('public', 'redeem', array['bigint', 'uuid', 'text', 'text', 'text'], 'redeem antiga (com p_entrega) não existe');
select hasnt_function('public', 'advance_redemption', array['bigint', 'text'], 'advance_redemption antiga não existe');
select hasnt_function('public', 'cancel_redemption', array['bigint', 'text'], 'cancel_redemption antiga não existe');
select results_eq(
  $$ select chave::text, valor, so_migracao from public.settings where chave in ('resgates_hora', 'logistica_enderecos_hora') order by 1 $$,
  $$ values ('logistica_enderecos_hora', '120'::jsonb, true), ('resgates_hora', '10'::jsonb, true) $$,
  'parâmetros: 10 resgates por hora e 120 endereços por hora na logística (só migração)');

-- =====================================================================================================================
-- Resgate (S07-P2 a P5, P9)
-- =====================================================================================================================
select throws_ok($$ select public.redeem(pg_temp.uid('p1'), pg_temp.sid('p2'), pg_temp.w(1), gen_random_uuid(), 'v1:aXY=:ZW5k:dGFn', repeat('a', 64)) $$,
  '28000', 'not_authenticated', 'p_user_id de P1 com a sessão de P2 é recusado');
select throws_ok($$ select public.redeem(pg_temp.uid('p1'), pg_temp.sid('p1'), pg_temp.w(1), null, 'v1:aXY=:ZW5k:dGFn', repeat('a', 64)) $$,
  '22023', 'idempotency_required', 'pedido sem chave de idempotência');
select throws_ok($$ select public.redeem(pg_temp.uid('p1'), pg_temp.sid('p1'), pg_temp.w(1), gen_random_uuid(), null, null) $$,
  '22023', 'address_required', 'resgate sem endereço (só "Receber em casa")');
select throws_ok($$ select public.redeem(pg_temp.uid('p1'), pg_temp.sid('p1'), pg_temp.w(1), gen_random_uuid(), 'Rua X, 10', repeat('a', 64)) $$,
  '22023', 'invalid_input', 'endereço em claro (sem a cifra do servidor) é recusado');
select throws_ok($$ select pg_temp.resgatar('p3', 1) $$, '42501', 'account_blocked', 'conta bloqueada não resgata, mesmo com saldo');
select throws_ok($$ select pg_temp.resgatar('p4', 1) $$, '42501', 'account_flagged', 'conta sinalizada não resgata (o serviço devolve conta_restrita)');
select throws_ok($$ select pg_temp.resgatar('p5', 1) $$, '42501', 'account_blocked', 'conta impedida pelo regulamento não resgata (código neutro)');
select throws_ok($$ select pg_temp.resgatar('p1', 3) $$, 'P0002', 'reward_not_found', 'prêmio desativado não é resgatado');
select throws_ok($$ select public.redeem(pg_temp.uid('p1'), pg_temp.sid('p1'), -1, gen_random_uuid(), 'v1:aXY=:ZW5k:dGFn', repeat('a', 64)) $$,
  'P0002', 'reward_not_found', 'prêmio inexistente');

select set_config('t.r1', pg_temp.resgatar('p1', 1, '75000000-0000-4000-8000-0000000000a1')::text, true);
select results_eq(
  $$ select r ->> 'status', (r ->> 'pontos')::integer, (r ->> 'repetido')::boolean, (r ->> 'saldo_apos')::integer,
            r ->> 'protocolo' = 'BALY-2026-' || lpad(r ->> 'id', 6, '0'), r -> 'eventos' -> 0 ->> 'status', jsonb_array_length(r -> 'eventos')
       from (select current_setting('t.r1')::jsonb as r) x $$,
  $$ values ('solicitado', 30, false, 70, true, 'solicitado', 1) $$,
  'P1 resgata o prêmio de 30: nasce solicitado, com protocolo, linha do tempo e saldo depois');
select is(pg_temp.resgatar('p1', 1, '75000000-0000-4000-8000-0000000000a1') - 'repetido', current_setting('t.r1')::jsonb - 'repetido',
  'o mesmo pedido (mesmo idem) devolve o mesmo resgate');
select results_eq(
  $$ select b.saldo, b.acumulado, b.resgatado, (select count(*)::integer from public.points_ledger l where l.user_id = b.user_id and l.tipo = 'debito_resgate')
       from public.balances b where b.user_id = pg_temp.u(1) $$,
  $$ values (70, 100, 30, 1) $$, 'um débito só: o saldo cai 30 pontos uma vez');
select results_eq(
  $$ select d.entrega, d.endereco_enc, d.endereco_hash, d.status, w.reservado, w.disponivel
       from public.redemptions d join public.reward_products w on w.id = d.reward_product_id
      where d.id = (current_setting('t.r1')::jsonb ->> 'id')::bigint $$,
  $$ values ('casa', 'v1:aXY=:ZW5kZXJlY28=:dGFn', pg_temp.h('end-p1'), 'solicitado', 1, 1) $$,
  'entrega em casa com a cifra e o hash do servidor; uma unidade reservada');
select results_eq(
  $$ select (select count(*)::integer from public.audit_log where acao = 'resgate_criado' and actor = pg_temp.u(1) and at = now()),
            (select titulo from public.notifications where user_id = pg_temp.u(1) and tipo = 'resgate_solicitado') $$,
  $$ values (1, 'Resgate confirmado') $$, 'auditoria do resgate e aviso "Resgate confirmado"');
select throws_ok($$ select pg_temp.resgatar('p2', 2) $$, 'P0001', 'insufficient_points', 'P2 (30 pontos) não resgata o prêmio de 45');
select throws_ok($$ select pg_temp.resgatar('p2', 1, '75000000-0000-4000-8000-0000000000a1') $$, '42501', 'idempotency_conflict',
  'a chave de idempotência de outra pessoa não devolve o resgate dela');
select throws_ok($$ select pg_temp.resgatar('p6', 2) $$, 'P0001', 'insufficient_points', 'pontos em análise não contam no saldo');
select set_config('t.r2', pg_temp.resgatar('p2', 1, null, pg_temp.h('end-p1'))::text, true);
select is(current_setting('t.r2')::jsonb ->> 'status', 'solicitado', 'P2 resgata a última unidade do prêmio de 30');
select throws_ok($$ select pg_temp.resgatar('p1', 1) $$, 'P0001', 'out_of_stock', 'P1 tem saldo, mas o prêmio acabou de esgotar');
update public.settings set valor = 'true' where chave = 'modo_instabilidade';
select throws_ok($$ select pg_temp.resgatar('p1', 4) $$, 'P0001', 'service_paused', 'com o modo instabilidade, o resgate pausa');
update public.settings set valor = 'false' where chave = 'modo_instabilidade';

-- Estoque baixo: W4 tem 2 de 40 (5% = 2): o resgate que deixa 1 cruza o limite e alerta; o seguinte não repete.
select pg_temp.resgatar('p1', 4);
select is((select count(*)::integer from public.audit_log where acao = 'estoque_baixo' and entidade_id = pg_temp.w(4)::text and alerta),
  1, 'o resgate que cruza o limite de estoque baixo gera um alerta à gestão');
select pg_temp.resgatar('p1', 4);
select is((select count(*)::integer from public.audit_log where acao = 'estoque_baixo' and entidade_id = pg_temp.w(4)::text and alerta),
  1, 'o resgate seguinte, já abaixo do limite, não repete o alerta');
select is((select count(*)::integer from generate_series(1, 11) as n where (pg_temp.resgatar('p7', 5) ->> 'ok')::boolean), 10,
  '10 resgates por hora por participante: o 11º é recusado (devolvido)');
select is(pg_temp.resgatar('p7', 5) - 'aguarde_s', '{"ok": false, "motivo": "rate_limited"}'::jsonb, 'a recusa do limite é devolvida, com aguarde_s');

-- =====================================================================================================================
-- Logística: conferência, avanço e cancelamento (S07-P6, P8)
-- =====================================================================================================================
select set_config('t.id1', current_setting('t.r1')::jsonb ->> 'id', true);
select set_config('t.id2', current_setting('t.r2')::jsonb ->> 'id', true);
create function pg_temp.conferir(p text, p_id text) returns jsonb language sql as $$
  select public.release_redemption(pg_temp.uid(p), pg_temp.sid(p), p_id::bigint);
$$;
create function pg_temp.avancar(p text, p_id text, p_rastreio text default null) returns jsonb language sql as $$
  select public.advance_redemption(pg_temp.uid(p), pg_temp.sid(p), p_id::bigint, p_rastreio);
$$;
create function pg_temp.cancelar(p text, p_id text, p_motivo text default 'endereço fora da área de entrega') returns jsonb language sql as $$
  select public.cancel_redemption(pg_temp.uid(p), pg_temp.sid(p), p_id::bigint, p_motivo);
$$;
select throws_ok($$ select pg_temp.conferir('a', current_setting('t.id1')) $$, '42501', 'forbidden', 'auditor não confere resgate');
select throws_ok($$ select pg_temp.conferir('g', current_setting('t.id1')) $$, '42501', 'forbidden', 'a gestão não confere resgate (só a logística)');
select throws_ok($$ select pg_temp.conferir('l1', current_setting('t.id1')) $$, '42501', 'forbidden', 'logística sem MFA não confere');
select throws_ok($$ select pg_temp.avancar('l', current_setting('t.id1')) $$, 'P0001', 'not_released',
  'em solicitado, avançar é recusado: passa antes pela conferência');
select is(pg_temp.conferir('l', current_setting('t.id1')),
  jsonb_build_object('ok', true, 'id', current_setting('t.id1')::bigint, 'status', 'aprovado'), 'a logística confere: solicitado → aprovado');
select results_eq(
  $$ select (select por from public.redemption_events where redemption_id = current_setting('t.id1')::bigint and status = 'aprovado'),
            (select count(*)::integer from public.notifications where user_id = pg_temp.u(1) and tipo = 'resgate_aprovado'),
            (select count(*)::integer from public.audit_log where acao = 'resgate_conferido' and entidade_id = current_setting('t.id1')) $$,
  $$ values (pg_temp.u(20), 1, 1) $$, 'evento com quem conferiu, aviso "Seu resgate foi aprovado" e auditoria');
select throws_ok($$ select pg_temp.conferir('l', current_setting('t.id1')) $$, 'P0001', 'not_in_review', 'conferir fora de solicitado');
select is(pg_temp.avancar('l', current_setting('t.id1')) ->> 'status', 'separado', 'aprovado → separado');
select throws_ok($$ select pg_temp.avancar('l', current_setting('t.id1')) $$, '22023', 'tracking_required', '"enviado" exige o rastreio');
select throws_ok($$ select pg_temp.avancar('l', current_setting('t.id1'), 'AB') $$, '22023', 'invalid_input', 'rastreio curto demais');
select is(pg_temp.avancar('l', current_setting('t.id1'), 'AB123456789BR') - 'id',
  '{"ok": true, "status": "enviado", "rastreio": "AB123456789BR"}'::jsonb, 'separado → enviado, com rastreio');
select throws_ok($$ select pg_temp.cancelar('l', current_setting('t.id1')) $$, 'P0001', 'redemption_not_cancellable', 'resgate enviado não é cancelado');
select is(pg_temp.avancar('l', current_setting('t.id1')) ->> 'status', 'entregue', 'enviado → entregue');
select throws_ok($$ select pg_temp.avancar('l', current_setting('t.id1')) $$, 'P0001', 'redemption_final', 'entregue não avança mais');
select throws_ok($$ select pg_temp.avancar('l', '999999999') $$, 'P0002', 'redemption_not_found', 'resgate inexistente');
select results_eq(
  $$ select status from public.redemption_events where redemption_id = current_setting('t.id1')::bigint order by id $$,
  $$ values ('solicitado'), ('aprovado'), ('separado'), ('enviado'), ('entregue') $$, 'a linha do tempo tem os 5 passos, na ordem');
select is((select texto from public.notifications where user_id = pg_temp.u(1) and tipo = 'resgate_enviado'),
  'BALY-2026-' || lpad(current_setting('t.id1'), 6, '0') || ' · AB123456789BR', 'o aviso de envio traz o protocolo e o rastreio');

select throws_ok($$ select pg_temp.cancelar('l', current_setting('t.id2'), '123456789') $$, '22023', 'reason_required', 'motivo com 9 caracteres');
select throws_ok(format($$ select pg_temp.cancelar('l', current_setting('t.id2'), %L) $$, repeat('m', 201)), '22023', 'reason_required',
  'motivo com 201 caracteres');
select throws_ok($$ select pg_temp.cancelar('a', current_setting('t.id2')) $$, '42501', 'forbidden', 'auditor não cancela resgate');
select throws_ok($$ select pg_temp.cancelar('g', current_setting('t.id2')) $$, '42501', 'forbidden', 'a gestão não cancela resgate (só a logística)');
select is(pg_temp.cancelar('l', current_setting('t.id2')),
  jsonb_build_object('ok', true, 'id', current_setting('t.id2')::bigint, 'status', 'cancelado', 'pontos_devolvidos', 30),
  'a logística cancela com motivo: devolve os 30 pontos');
select results_eq(
  $$ select d.cancelado_motivo, w.reservado, b.saldo,
            (select count(*)::integer from public.audit_log a where a.acao = 'resgate_cancelado' and a.entidade_id = current_setting('t.id2') and a.alerta)
       from public.redemptions d join public.reward_products w on w.id = d.reward_product_id join public.balances b on b.user_id = d.user_id
      where d.id = current_setting('t.id2')::bigint $$,
  $$ values ('endereço fora da área de entrega', 1, 30, 1) $$,
  'motivo guardado no resgate, estoque e pontos de volta e um alerta à gestão');
select throws_ok($$ select pg_temp.cancelar('l', current_setting('t.id2')) $$, 'P0001', 'redemption_not_cancellable', 'cancelar duas vezes');
select throws_ok($$ select pg_temp.avancar('l', current_setting('t.id2')) $$, 'P0001', 'redemption_final', 'resgate cancelado não avança');
select is((select dados from public.audit_log where acao = 'resgate_cancelado' and entidade_id = current_setting('t.id2')),
  '{"de": "solicitado", "pontos": 30}'::jsonb, 'o alerta não leva o motivo (fica no resgate, fora da auditoria)');

-- =====================================================================================================================
-- Sinalização pela gestão (S07-P3, S07-06)
-- =====================================================================================================================
select set_config('t.q1', (pg_temp.resgatar('p8', 5) ->> 'id'), true);
select set_config('t.q2', (pg_temp.resgatar('p8', 5) ->> 'id'), true);
select pg_temp.conferir('l', current_setting('t.q2'));
create function pg_temp.sinalizar(p text, p_protocolo text, p_motivo text default 'cancelamento na conferência') returns jsonb language sql as $$
  select public.flag_participant(pg_temp.uid(p), pg_temp.sid(p), p_protocolo, p_motivo);
$$;
select throws_ok($$ select pg_temp.sinalizar('a', 'C-1') $$, '42501', 'forbidden', 'auditor não sinaliza conta');
select throws_ok($$ select pg_temp.sinalizar('l', 'C-1') $$, '42501', 'forbidden', 'logística não sinaliza conta');
select throws_ok($$ select pg_temp.sinalizar('g', 'C-1', '123456789') $$, '22023', 'reason_required', 'motivo com 9 caracteres');
select throws_ok(format($$ select pg_temp.sinalizar('g', 'C-1', %L) $$, repeat('m', 201)), '22023', 'reason_required', 'motivo com 201 caracteres');
select throws_ok($$ select pg_temp.sinalizar('g', 'X-1') $$, '22023', 'invalid_input', 'protocolo fora do formato');
select throws_ok($$ select pg_temp.sinalizar('g', 'C-999999999999') $$, 'P0002', 'receipt_not_found', 'cupom inexistente');
select throws_ok($$ select pg_temp.sinalizar('g', 'BALY-2026-999999999') $$, 'P0002', 'redemption_not_found', 'resgate inexistente');
select is(pg_temp.sinalizar('g', 'BALY-2026-' || lpad(current_setting('t.q1'), 6, '0')),
  '{"ok": true, "situacao": "sinalizado", "novo": true}'::jsonb, 'a gestão sinaliza a conta pelo protocolo do resgate');
select results_eq(
  $$ select p.status, f.motivo, f.origem, f.por, (select 'conta_sinalizada' = any (r.sinais) from public.receipts r where r.id = current_setting('t.c_pq')::bigint)
       from public.profiles p join private.account_flags f on f.user_id = p.id where p.id = pg_temp.u(8) $$,
  $$ values ('sinalizado', 'cancelamento na conferência', 'resgate', pg_temp.u(22), true) $$,
  'perfil sinalizado, motivo na tabela própria e o cupom dele na fila com o sinal conta_sinalizada');
select results_eq(
  $$ select a.dados, (select count(*)::integer from public.notifications n where n.user_id = pg_temp.u(8) and n.created_at = now()
                                                                   and n.tipo not in ('resgate_solicitado', 'resgate_aprovado'))
       from public.audit_log a where a.acao = 'conta_sinalizada' and a.actor = pg_temp.u(22) $$,
  $$ values ('{"origem": "resgate", "cupons_marcados": 1}'::jsonb, 0) $$,
  'auditoria sem o motivo, e nenhum aviso ao participante');
select is(pg_temp.sinalizar('g', 'C-' || current_setting('t.c_pq')) ->> 'novo', 'false', 'sinalizar de novo é idempotente');
select is((select count(*)::integer from private.account_flags where user_id = pg_temp.u(8)), 1, 'sem linha nova na repetição');
select throws_ok($$ select pg_temp.conferir('l', current_setting('t.q1')) $$, '42501', 'account_flagged',
  'resgate aberto antes da sinalização: a conferência é recusada (conta_sinalizada para a equipe)');
select throws_ok($$ select pg_temp.avancar('l', current_setting('t.q2')) $$, '42501', 'account_flagged',
  'resgate já aprovado: o avanço também é recusado');
select is(pg_temp.cancelar('l', current_setting('t.q1')) ->> 'status', 'cancelado', 'só resta cancelar: funciona com a conta sinalizada');
select throws_ok($$ select pg_temp.resgatar('p8', 5) $$, '42501', 'account_flagged', 'a conta sinalizada não faz resgate novo');
select is(pg_temp.sinalizar('g', 'C-' || current_setting('t.c_pr')) ->> 'situacao', 'sinalizado', 'sinalizar pelo protocolo de um cupom');
select throws_ok($$ update private.account_flags set motivo = 'outro motivo qualquer' where user_id = pg_temp.u(8) $$, '42501', null,
  'account_flags recusa UPDATE (só inserção)');

-- =====================================================================================================================
-- Leituras da logística (S07-P7, P13)
-- =====================================================================================================================
create function pg_temp.lista(p text, p_status text default null, p_protocolo text default null, p_cursor bigint default null,
                              p_limite integer default 200) returns jsonb language sql as $$
  select public.redemptions_for_logistics(pg_temp.uid(p), pg_temp.sid(p), p_status, p_protocolo, p_cursor, p_limite);
$$;
select throws_ok($$ select pg_temp.lista('a') $$, '42501', 'forbidden', 'auditor não lista a logística');
select throws_ok($$ select pg_temp.lista('r') $$, '42501', 'forbidden', 'leitura não lista a logística');
select throws_ok($$ select pg_temp.lista('l', 'perdido') $$, '22023', 'invalid_input', 'estado desconhecido');
select ok(
  (select bool_and(x ->> 'status' = 'solicitado') from jsonb_array_elements(pg_temp.lista('g', 'solicitado') -> 'itens') as x)
  and (select array_agg((x ->> 'id')::bigint order by n) = array_agg((x ->> 'id')::bigint order by (x ->> 'id')::bigint)
         from jsonb_array_elements(pg_temp.lista('g', 'solicitado') -> 'itens') with ordinality as a (x, n)),
  'a gestão lista; com estado aberto, só esse estado, do mais antigo para o mais novo');
select results_eq(
  $$ select x ->> 'participante', x -> 'premio' ->> 'modelo', x ->> 'status'
       from jsonb_array_elements(pg_temp.lista('l', null, 'BALY-2026-' || lpad(current_setting('t.id1'), 6, '0')) -> 'itens') as x $$,
  $$ values ('Paula Um', 'Modelo W1', 'entregue') $$, 'busca pelo protocolo; o nome completo vai só ao serviço, que abrevia');
select ok(pg_temp.lista('l')::text !~ '"(endereco_enc|endereco_hash|idempotency_key|cancelado_motivo)"', 'a lista não traz endereço nem motivo');
select throws_ok($$ select public.redemption_detail_logistics(pg_temp.uid('g'), pg_temp.sid('g'), current_setting('t.id1')::bigint, null, 20) $$,
  '42501', 'forbidden', 'só a logística vê o endereço (nem a gestão)');
select set_config('t.det', public.redemption_detail_logistics(pg_temp.uid('l'), pg_temp.sid('l'), current_setting('t.id1')::bigint, null, 20)::text, true);
select results_eq(
  $$ select d ->> 'endereco_enc', (d -> 'participante' ->> 'id')::uuid, d -> 'participante' ->> 'nome', (d ->> 'enderecos_outras_contas')::integer,
            (select array_agg(c ->> 'pontos' order by c ->> 'id') from jsonb_array_elements(d -> 'cupons_aprovados' -> 'itens') as c),
            d -> 'eventos' -> 1 ->> 'por'
       from (select current_setting('t.det')::jsonb as d) x $$,
  $$ values ('v1:aXY=:ZW5kZXJlY28=:dGFn', pg_temp.u(1), 'Paula Um', 1, array['100'], 'Lia Logística') $$,
  'detalhe: endereço cifrado e o id (AAD) só para o serviço, só os cupons aprovados do dono, outra conta com o mesmo endereço');
select is((select count(*)::integer from public.audit_log where acao = 'endereco_visto' and entidade_id = current_setting('t.id1')
            and actor = pg_temp.u(20)), 1, 'cada leitura do endereço vai para a auditoria');
update public.settings set valor = '2' where chave = 'logistica_enderecos_hora';
select public.redemption_detail_logistics(pg_temp.uid('l'), pg_temp.sid('l'), current_setting('t.id2')::bigint, null, 20);
select is(public.redemption_detail_logistics(pg_temp.uid('l'), pg_temp.sid('l'), current_setting('t.id2')::bigint, null, 20) - 'aguarde_s',
  '{"ok": false, "motivo": "address_cap"}'::jsonb, 'acima do teto de endereços por hora: address_cap (devolvido)');

-- Pela API, ninguém chama as funções do resgate.
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(1), 'role', 'authenticated', 'session_id', pg_temp.sid('p1'))::text, true);
set local role authenticated;
select throws_ok($$ select public.redeem('75000000-0000-4000-8000-000000000001', gen_random_uuid(), 1, gen_random_uuid(), 'v1:aXY=:ZW5k:dGFn', repeat('a', 64)) $$,
  '42501', null, 'participante não chama redeem direto pela API');
select throws_ok($$ select endereco_enc, endereco_hash from public.redemptions $$, '42501', null, 'participante não lê a cifra nem o hash do endereço');
reset role;

select * from finish();
rollback;
