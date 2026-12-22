-- resgate_v2 (S-07; DECISOES-DIA-0 §4.2 S8, §4.4 e §4.5) com a brindes_por_faixa (S-09): o pedido de resgate
-- desligado, o brinde da faixa (endereço cifrado, estoque baixo e insuficiente, sem débito), conferência e avanço pela
-- logística, cancelamento com motivo e alerta, sinalização pela gestão e as leituras da logística (lista e detalhe
-- com teto). A concessão pela aprovação, o teto e a retroativa estão em 027_brindes_por_faixa.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(71);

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
-- faixas_so_adm: só o administrador (auditor com a marca) ativa faixa.
update public.admin_roles set adm = true where user_id = pg_temp.u(21);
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
-- Brinde da faixa como a aprovação o concede (S-09: private.conceder_brinde, a reserva da unidade e o alerta de
-- estoque, como em private.conceder_faixas), com o endereço do perfil já cifrado pelo servidor e o HMAC dele.
create function pg_temp.conceder(p text, p_w integer, p_hash text default null) returns jsonb language plpgsql as $$
declare
  v_w    public.reward_products;
  v_id   bigint;
  v_disp integer;
begin
  select * into v_w from public.reward_products r where r.id = pg_temp.w(p_w);
  v_id := private.conceder_brinde(pg_temp.uid(p), v_w.id, v_w.nome, v_w.faixa_pontos, pg_temp.u(21));
  update public.reward_products r set reservado = r.reservado + 1 where r.id = v_w.id returning r.disponivel into v_disp;
  perform private.alertar_estoque_concessao(pg_temp.u(21), v_w.id, v_disp + 1, v_disp, v_w.estoque_total);
  -- Liberado para a entrega como a liberação grava (regulamento_vs3; testado no 042).
  update public.redemptions d
     set status = 'solicitado', endereco_enc = 'v1:aXY=:ZW5kZXJlY28=:dGFn', endereco_hash = coalesce(p_hash, pg_temp.h('end-' || p)),
         confirmado_em = now(), prazo_postagem_ate = now() + interval '30 days'
   where d.id = v_id;
  insert into public.redemption_events (redemption_id, user_id, status, por) values (v_id, pg_temp.uid(p), 'solicitado', pg_temp.uid(p));
  return (select jsonb_build_object('id', d.id, 'protocolo', d.protocolo, 'status', d.status, 'pontos', d.pontos)
            from public.redemptions d where d.id = v_id);
end $$;

-- =====================================================================================================================
-- Esquema e parâmetros (S07-P1)
-- =====================================================================================================================
select hasnt_function('public', 'redeem', array['bigint', 'uuid', 'text', 'text', 'text'], 'redeem antiga (com p_entrega) não existe');
select hasnt_function('public', 'advance_redemption', array['bigint', 'text'], 'advance_redemption antiga não existe');
select hasnt_function('public', 'cancel_redemption', array['bigint', 'text'], 'cancel_redemption antiga não existe');
select results_eq(
  $$ select chave::text, valor, so_migracao from public.settings where chave in ('resgates_hora', 'logistica_enderecos_hora') order by 1 $$,
  $$ values ('logistica_enderecos_hora', '600'::jsonb, true), ('resgates_hora', '10'::jsonb, true) $$,
  'parâmetros: 10 resgates por hora e 600 endereços por hora por pessoa da equipe (só migração)');

-- =====================================================================================================================
-- Resgate pedido desligado e a concessão por faixa (S-09; regulamento 8.1, 8.2.1 e 8.8)
-- =====================================================================================================================
select throws_ok($$ select public.redeem(pg_temp.uid('p1'), pg_temp.sid('p2'), pg_temp.w(1), gen_random_uuid(), 'v1:aXY=:ZW5k:dGFn', repeat('a', 64)) $$,
  '28000', 'not_authenticated', 'p_user_id de P1 com a sessão de P2 é recusado');
select throws_ok($$ select public.redeem(pg_temp.uid('p1'), pg_temp.sid('p1'), pg_temp.w(1), gen_random_uuid(), 'v1:aXY=:ZW5k:dGFn', repeat('a', 64)) $$,
  'P0001', 'resgate_desativado', 'com a própria sessão e saldo, o pedido de resgate é recusado: não existe mais');

select set_config('t.r1', pg_temp.conceder('p1', 1)::text, true);
select results_eq(
  $$ select r ->> 'status', (r ->> 'pontos')::integer, r ->> 'protocolo' = 'BALY-2026-' || lpad(r ->> 'id', 6, '0'),
            (select count(*)::integer from public.redemption_events e where e.redemption_id = (r ->> 'id')::bigint)
       from (select current_setting('t.r1')::jsonb as r) x $$,
  $$ values ('solicitado', 30, true, 2) $$,
  'P1 recebe o brinde de 30 (disponível) e confirma o resgate: solicitado, com protocolo e linha do tempo');
select results_eq(
  $$ select b.saldo, b.acumulado, b.resgatado, (select count(*)::integer from public.points_ledger l where l.user_id = b.user_id and l.tipo = 'debito_resgate')
       from public.balances b where b.user_id = pg_temp.u(1) $$,
  $$ values (100, 100, 0, 0) $$, 'sem débito: o saldo continua o acumulado');
select results_eq(
  $$ select d.entrega, d.endereco_enc, d.endereco_hash, d.origem, w.reservado, w.disponivel
       from public.redemptions d join public.reward_products w on w.id = d.reward_product_id
      where d.id = (current_setting('t.r1')::jsonb ->> 'id')::bigint $$,
  $$ values ('casa', 'v1:aXY=:ZW5kZXJlY28=:dGFn', pg_temp.h('end-p1'), 'faixa', 1, 1) $$,
  'entrega em casa com a cifra e o hash do servidor; uma unidade reservada');
select results_eq(
  $$ select (select count(*)::integer from public.audit_log where acao = 'brinde_concedido' and actor = pg_temp.u(21) and at = now()),
            (select titulo from public.notifications where user_id = pg_temp.u(1) and tipo = 'brinde_concedido') $$,
  $$ values (1, 'Faixa de 30 pontos atingida!') $$, 'auditoria da concessão e aviso da faixa atingida');
select set_config('t.r2', pg_temp.conceder('p2', 1, pg_temp.h('end-p1'))::text, true);
select is(current_setting('t.r2')::jsonb ->> 'status', 'solicitado', 'P2 recebe a última unidade do brinde de 30');
select set_config('t.r7', pg_temp.conceder('p7', 1)::text, true);
select results_eq(
  $$ select w.disponivel, (select count(*)::integer from public.audit_log a where a.acao = 'estoque_insuficiente' and a.entidade_id = w.id::text and a.alerta)
       from public.reward_products w where w.id = pg_temp.w(1) $$,
  $$ values (-1, 1) $$, 'sem unidade, o brinde é concedido mesmo assim e a gestão recebe o alerta de estoque insuficiente');

-- Estoque baixo: W4 tem 2 de 40 (5% = 2): a concessão que deixa 1 cruza o limite e alerta; a seguinte não repete.
select pg_temp.conceder('p1', 4);
select is((select count(*)::integer from public.audit_log where acao = 'estoque_baixo' and entidade_id = pg_temp.w(4)::text and alerta),
  1, 'a concessão que cruza o limite de estoque baixo gera um alerta à gestão');
select pg_temp.conceder('p7', 4);
select is((select count(*)::integer from public.audit_log where acao = 'estoque_baixo' and entidade_id = pg_temp.w(4)::text and alerta),
  1, 'a concessão seguinte, já abaixo do limite, não repete o alerta');

-- =====================================================================================================================
-- Logística: conferência, avanço e cancelamento (S07-P6, P8)
-- =====================================================================================================================
select set_config('t.id1', current_setting('t.r1')::jsonb ->> 'id', true);
select set_config('t.id2', current_setting('t.r2')::jsonb ->> 'id', true);
create function pg_temp.conferir(p text, p_id text) returns jsonb language sql as $$
  select public.release_redemption(pg_temp.uid(p), pg_temp.sid(p), p_id::bigint);
$$;
create function pg_temp.avancar(p text, p_id text, p_rastreio text default null) returns jsonb language sql as $$
  select public.advance_redemption(pg_temp.uid(p), pg_temp.sid(p), p_id::bigint, p_rastreio, null,
                                   case when p_rastreio is not null then 'https://rastreamento.correios.com.br/app/index.php' end);
$$;
create function pg_temp.cancelar(p text, p_id text, p_motivo text default 'endereço fora da área de entrega') returns jsonb language sql as $$
  select public.cancel_redemption(pg_temp.uid(p), pg_temp.sid(p), p_id::bigint, p_motivo);
$$;
select throws_ok($$ select pg_temp.conferir('l', current_setting('t.id1')) $$, 'P0001', 'redemption_changed',
  'S-20: a logística também confere, e abre o pedido antes de confirmar (D30)');
select throws_ok($$ select pg_temp.conferir('r', current_setting('t.id1')) $$, '42501', 'forbidden', 'a leitura não confere resgate (o auditor e a gestão conferem)');
select throws_ok($$ select pg_temp.conferir('l1', current_setting('t.id1')) $$, '42501', 'forbidden', 'logística sem MFA não confere');
select throws_ok($$ select pg_temp.avancar('l', current_setting('t.id1')) $$, 'P0001', 'not_released',
  'em solicitado, avançar é recusado: passa antes pela conferência');
-- D30 (regulamento_vs3): o auditor abre o pedido antes de conferir.
select public.redemption_review_detail(pg_temp.uid('a'), pg_temp.sid('a'), current_setting('t.id1')::bigint);
select is(pg_temp.conferir('a', current_setting('t.id1')),
  jsonb_build_object('ok', true, 'id', current_setting('t.id1')::bigint, 'status', 'aprovado'), 'a logística confere: solicitado → aprovado');
select results_eq(
  $$ select (select por from public.redemption_events where redemption_id = current_setting('t.id1')::bigint and status = 'aprovado'),
            (select count(*)::integer from public.notifications where user_id = pg_temp.u(1) and tipo = 'resgate_aprovado'),
            (select count(*)::integer from public.audit_log where acao = 'resgate_conferido' and entidade_id = current_setting('t.id1')) $$,
  $$ values (pg_temp.u(21), 1, 1) $$, 'evento com quem conferiu (o auditor), aviso "Seu brinde foi conferido" e auditoria');
select throws_ok($$ select pg_temp.conferir('a', current_setting('t.id1')) $$, 'P0001', 'not_in_review', 'conferir fora de solicitado');
select is(pg_temp.avancar('l', current_setting('t.id1')) ->> 'status', 'separado', 'aprovado → separado');
select throws_ok($$ select pg_temp.avancar('l', current_setting('t.id1')) $$, '22023', 'tracking_required', '"enviado" exige o rastreio');
select throws_ok($$ select pg_temp.avancar('l', current_setting('t.id1'), 'AB') $$, '22023', 'invalid_input', 'rastreio curto demais');
select is(pg_temp.avancar('l', current_setting('t.id1'), 'AB123456789BR') - 'id',
  '{"ok": true, "status": "enviado", "rastreio": "AB123456789BR",
    "rastreio_url": "https://rastreamento.correios.com.br/app/index.php"}'::jsonb,
  'separado → enviado, com rastreio (e, desde a S-16, o link)');
select throws_ok($$ select pg_temp.cancelar('l', current_setting('t.id1')) $$, 'P0001', 'redemption_not_cancellable', 'resgate enviado não é cancelado');
select is(pg_temp.avancar('l', current_setting('t.id1')) ->> 'status', 'entregue', 'enviado → entregue');
select throws_ok($$ select pg_temp.avancar('l', current_setting('t.id1')) $$, 'P0001', 'redemption_final', 'entregue não avança mais');
select throws_ok($$ select pg_temp.avancar('l', '999999999') $$, 'P0002', 'redemption_not_found', 'resgate inexistente');
select results_eq(
  $$ select status from public.redemption_events where redemption_id = current_setting('t.id1')::bigint order by id $$,
  $$ values ('disponivel'), ('solicitado'), ('aprovado'), ('separado'), ('enviado'), ('entregue') $$,
  'a linha do tempo tem os 6 passos, na ordem');
select is((select texto from public.notifications where user_id = pg_temp.u(1) and tipo = 'resgate_enviado'),
  'BALY-2026-' || lpad(current_setting('t.id1'), 6, '0') || ' · AB123456789BR', 'o aviso de envio traz o protocolo e o rastreio');

select throws_ok($$ select pg_temp.cancelar('l', current_setting('t.id2'), '123456789') $$, '22023', 'reason_required', 'motivo com 9 caracteres');
select throws_ok(format($$ select pg_temp.cancelar('l', current_setting('t.id2'), %L) $$, repeat('m', 201)), '22023', 'reason_required',
  'motivo com 201 caracteres');
select throws_ok($$ select pg_temp.cancelar('l1', current_setting('t.id2')) $$, '42501', 'forbidden',
  'logística sem MFA não cancela (S-20: com MFA, ela cancela em conferência, pgTAP 052)');
select throws_ok($$ select pg_temp.cancelar('r', current_setting('t.id2')) $$, '42501', 'forbidden', 'a leitura não cancela resgate');
select is(pg_temp.cancelar('a', current_setting('t.id2')),
  jsonb_build_object('ok', true, 'id', current_setting('t.id2')::bigint, 'status', 'cancelado', 'pontos_devolvidos', 0),
  'o auditor cancela com motivo o pedido em conferência: o brinde não debitou, nada volta ao livro-razão');
select results_eq(
  $$ select d.cancelado_motivo, w.reservado, b.saldo,
            (select count(*)::integer from public.audit_log a where a.acao = 'resgate_cancelado' and a.entidade_id = current_setting('t.id2') and a.alerta)
       from public.redemptions d join public.reward_products w on w.id = d.reward_product_id join public.balances b on b.user_id = d.user_id
      where d.id = current_setting('t.id2')::bigint $$,
  $$ values ('endereço fora da área de entrega', 2, 30, 1) $$,
  'motivo guardado no resgate, a unidade de volta (sobram as de P1 e P7), o saldo intacto e um alerta à gestão');
select throws_ok($$ select pg_temp.cancelar('l', current_setting('t.id2')) $$, 'P0001', 'redemption_not_cancellable', 'cancelar duas vezes');
select throws_ok($$ select pg_temp.avancar('l', current_setting('t.id2')) $$, 'P0001', 'redemption_final', 'resgate cancelado não avança');
select is((select dados from public.audit_log where acao = 'resgate_cancelado' and entidade_id = current_setting('t.id2')),
  '{"de": "solicitado", "pontos": 0}'::jsonb, 'o alerta não leva o motivo (fica no resgate, fora da auditoria)');

-- =====================================================================================================================
-- Sinalização pela gestão (S07-P3, S07-06)
-- =====================================================================================================================
select set_config('t.q1', (pg_temp.conceder('p8', 5) ->> 'id'), true);
select set_config('t.q2', (pg_temp.conceder('p8', 2) ->> 'id'), true);
select public.redemption_review_detail(pg_temp.uid('a'), pg_temp.sid('a'), current_setting('t.q2')::bigint);
select pg_temp.conferir('a', current_setting('t.q2'));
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
                                                                   and n.tipo not in ('brinde_concedido', 'resgate_aprovado'))
       from public.audit_log a where a.acao = 'conta_sinalizada' and a.actor = pg_temp.u(22) $$,
  $$ values ('{"origem": "resgate", "cupons_marcados": 1}'::jsonb, 0) $$,
  'auditoria sem o motivo, e nenhum aviso ao participante');
select is(pg_temp.sinalizar('g', 'C-' || current_setting('t.c_pq')) ->> 'novo', 'false', 'sinalizar de novo é idempotente');
select is((select count(*)::integer from private.account_flags where user_id = pg_temp.u(8)), 1, 'sem linha nova na repetição');
select throws_ok($$ select pg_temp.conferir('a', current_setting('t.q1')) $$, '42501', 'account_flagged',
  'resgate aberto antes da sinalização: a conferência é recusada (conta_sinalizada para a equipe)');
select throws_ok($$ select pg_temp.avancar('l', current_setting('t.q2')) $$, '42501', 'account_flagged',
  'resgate já aprovado: o avanço também é recusado');
select is(pg_temp.cancelar('a', current_setting('t.q1')) ->> 'status', 'cancelado',
  'só resta cancelar (o auditor, no pedido em conferência): funciona com a conta sinalizada');
select set_config('t.w3', public.set_reward_active(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.w(3), true)::text, true);
select is((select count(*)::integer from public.redemptions d where d.user_id = pg_temp.u(8) and d.reward_product_id = pg_temp.w(3)), 0,
  'a conta sinalizada não recebe brinde novo (nem retroativo, ao ativar uma faixa)');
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
select throws_ok($$ select pg_temp.lista('l', 'solicitado') $$, '22023', 'invalid_input',
  'em conferência não é estado da logística (auditoria_resgates: ela só vê o que o auditor aprovou)');
select ok(
  (select bool_and(x ->> 'status' = 'aprovado') from jsonb_array_elements(pg_temp.lista('g', 'aprovado') -> 'itens') as x)
  and (select array_agg((x ->> 'id')::bigint order by n) = array_agg((x ->> 'id')::bigint order by (x ->> 'id')::bigint)
         from jsonb_array_elements(pg_temp.lista('g', 'aprovado') -> 'itens') with ordinality as a (x, n)),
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
            d -> 'eventos' -> 2 ->> 'por'
       from (select current_setting('t.det')::jsonb as d) x $$,
  $$ values ('v1:aXY=:ZW5kZXJlY28=:dGFn', pg_temp.u(1), 'Paula Um', 1, array['100'], 'Ana Auditora') $$,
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
