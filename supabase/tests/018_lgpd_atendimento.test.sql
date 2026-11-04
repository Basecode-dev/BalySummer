-- lgpd_atendimento (S6; S-01, S-08; DECISOES-DIA-0 §4.2 S6, §4.4 e §4.5; skill lgpd-dados-pessoais §6; v2.0 LGPD-11):
-- atendimento dos pedidos LGPD pela gestão. `lgpd_export` devolve os dados do titular do pedido de acesso (campos
-- cifrados ainda cifrados: o serviço decifra) e `lgpd_anonymize` anonimiza a conta do pedido de exclusão, guardando o
-- livro-razão, os cupons fiscais e os registros de acesso (Marco Civil). O que não está decidido fica recusado.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(53);

-- ---------------------------------------------------------------------------------------------------------------------
-- Montagem
-- ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('78000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('lgpd-atendimento:' || p, 'sha256'), 'hex');
$$;
-- Participantes: P1 (pedido de acesso, com dados em tudo), P2 (exclusão, pode anonimizar), P3 (exclusão, resgate em
-- andamento), P4 (exclusão, prêmio entregue), P5 (sinalizada, acesso e exclusão), P6 (exclusão, cupom na fila), P7
-- (outra pessoa, que não pode aparecer na exportação de P1), P8 (bloqueada, exclusão). Equipe: G gestão, A auditor, L logística, R leitura,
-- G1 gestão sem MFA.
insert into auth.users (id, email)
select pg_temp.u(n), 'lgpd-' || n || '@teste.local' from unnest(array[1, 2, 3, 4, 5, 6, 7, 8, 20, 21, 22, 23, 24]) as n;
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, telefone_enc, uf, status, origem)
select pg_temp.u(x.n), x.nome, pg_temp.h('cpf-' || x.n), 'v1:aXY=:Y3Bm' || x.n || ':dGFn', '1990-01-15',
       'v1:aXY=:dGVs' || x.n || ':dGFn', 'SP', x.st, 'teste'
  from (values (1, 'Ana Acesso', 'ativo'), (2, 'Beto Exclui', 'ativo'), (3, 'Caio Pendente', 'ativo'),
               (4, 'Duda Entregue', 'ativo'), (5, 'Eva Esquiva', 'sinalizado'), (6, 'Fabio Fila', 'ativo'),
               (7, 'Gui Outro', 'ativo'), (8, 'Hugo Bloqueado', 'bloqueado')) as x (n, nome, st);
insert into public.admin_roles (user_id, papel, nome, origem, ativado_em) values
  (pg_temp.u(20), 'gestao', 'Gil Gestão', 'teste', now()), (pg_temp.u(21), 'auditor', 'Ana Auditora', 'teste', now()),
  (pg_temp.u(22), 'logistica', 'Lia Logística', 'teste', now()), (pg_temp.u(23), 'leitura', 'Rita Leitura', 'teste', now()),
  (pg_temp.u(24), 'gestao', 'Gino Sem MFA', 'teste', now());
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s select 'p' || n, pg_temp.u(n), tests.sessao(pg_temp.u(n)) from generate_series(1, 8) as n;
insert into s values
  ('g', pg_temp.u(20), tests.sessao(pg_temp.u(20), 'aal2', interval '0', true)),
  ('a', pg_temp.u(21), tests.sessao(pg_temp.u(21), 'aal2', interval '0', true)),
  ('l', pg_temp.u(22), tests.sessao(pg_temp.u(22), 'aal2', interval '0', true)),
  ('r', pg_temp.u(23), tests.sessao(pg_temp.u(23), 'aal2', interval '0', true)),
  ('g1', pg_temp.u(24), tests.sessao(pg_temp.u(24), 'aal1', interval '0', false)),
  ('g9h', pg_temp.u(20), tests.sessao(pg_temp.u(20), 'aal2', interval '9 hours', true));
create function pg_temp.uid(p text) returns uuid language sql as $$ select s.uid from s where s.nome = p $$;
create function pg_temp.sid(p text) returns uuid language sql as $$ select s.sid from s where s.nome = p $$;

-- Consentimentos, cupons (com itens), livro-razão, resgates, acessos e os pedidos (criados pela função do participante).
insert into public.consents (user_id, tipo, versao, concedido)
select pg_temp.u(1), t, '1.0', true from unnest(array['regulamento', 'privacidade', 'marketing']) as t;
create temp sequence chaves;
create function pg_temp.cupom(p_dono integer, p_status text, p_pontos integer) returns bigint language plpgsql as $$
declare
  v_n  bigint := nextval('chaves');
  v_id bigint;
begin
  insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, status, pontos_declarados,
                               pontos_aprovados, reviewed_at, rejection_reason_id, risk_score, sinais, device_hash, ip_hash)
  values (pg_temp.u(p_dono), lpad(v_n::text, 44, '7'), '12345678000190', 'SP', '2610', '001', lpad(v_n::text, 9, '0'),
          p_status, p_pontos, case when p_status = 'aprovado' then p_pontos end,
          case when p_status in ('aprovado', 'reprovado') then now() end,
          case when p_status = 'reprovado' then (select m.id from public.rejection_reasons m order by m.id limit 1) end,
          40, '{conta_sinalizada}', pg_temp.h('dev-' || p_dono), pg_temp.h('ip-' || p_dono))
  returning id into v_id;
  insert into public.receipt_items (receipt_id, user_id, sku, qtd, pontos_unit) values (v_id, pg_temp.u(p_dono), 'trad', 4, p_pontos / 4);
  if p_status = 'aprovado' then
    insert into public.points_ledger (user_id, tipo, valor, receipt_id) values (pg_temp.u(p_dono), 'credito_cupom', p_pontos, v_id);
  end if;
  return v_id;
end $$;
select set_config('t.c1', pg_temp.cupom(1, 'aprovado', 100)::text, true);
select set_config('t.c1r', pg_temp.cupom(1, 'reprovado', 8)::text, true);
select pg_temp.cupom(x.n, 'aprovado', 100) from unnest(array[2, 3, 4, 5, 7]) as x (n);
select pg_temp.cupom(6, 'em_analise', 8);

insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, reservado, ativo)
values ('LGPD W1', 30, 'Modelo LGPD', 19.90, 100, 0, true);
create function pg_temp.resgate(p_dono integer, p_status text) returns bigint language plpgsql as $$
declare
  v_id bigint;
begin
  insert into public.redemptions (user_id, reward_product_id, pontos, status, entrega, endereco_enc, endereco_hash,
                                  idempotency_key, rastreio, cancelado_motivo)
  values (pg_temp.u(p_dono), (select w.id from public.reward_products w where w.nome = 'LGPD W1'), 30, p_status, 'casa',
          'v1:aXY=:ZW5k' || p_dono || ':dGFn', pg_temp.h('end-' || p_dono), gen_random_uuid(),
          case when p_status = 'entregue' then 'AB123456789BR' end,
          case when p_status = 'cancelado' then 'conta suspeita na conferência' end)
  returning id into v_id;
  insert into public.points_ledger (user_id, tipo, valor, redemption_id) values (pg_temp.u(p_dono), 'debito_resgate', -30, v_id);
  insert into public.redemption_events (redemption_id, user_id, status, por) values (v_id, pg_temp.u(p_dono), 'solicitado', pg_temp.u(p_dono));
  if p_status <> 'solicitado' then
    insert into public.redemption_events (redemption_id, user_id, status, por) values (v_id, pg_temp.u(p_dono), p_status, pg_temp.u(22));
  end if;
  return v_id;
end $$;
select set_config('t.d1', pg_temp.resgate(1, 'entregue')::text, true);
select pg_temp.resgate(2, 'cancelado');
select pg_temp.resgate(3, 'solicitado');
select pg_temp.resgate(4, 'entregue');

select public.log_access_srv(pg_temp.uid(p), pg_temp.sid(p), 'v1:aXY=:aXAt' || p || ':dGFn', pg_temp.h('ip-' || p), 'conta.entrar', null, null)
  from unnest(array['p1', 'p2']) as p;

create temp table pedidos (nome text primary key, protocolo text not null, id bigint not null) on commit drop;
insert into pedidos
select x.p || '-' || x.tipo, r ->> 'protocolo', substr(r ->> 'protocolo', 6)::bigint
  from (values ('p1', 'acesso'), ('p2', 'exclusao'), ('p3', 'exclusao'), ('p4', 'exclusao'), ('p5', 'acesso'),
               ('p5', 'exclusao'), ('p6', 'exclusao'), ('p8', 'exclusao')) as x (p, tipo)
 cross join lateral public.lgpd_request_create(pg_temp.uid(x.p), pg_temp.sid(x.p), x.tipo) as r;
create function pg_temp.prot(p text) returns text language sql as $$ select protocolo from pedidos where nome = p $$;
create function pg_temp.pid(p text) returns bigint language sql as $$ select id from pedidos where nome = p $$;
create function pg_temp.exportar(p text, p_pedido text) returns jsonb language sql as $$
  select public.lgpd_export(pg_temp.uid(p), pg_temp.sid(p), p_pedido);
$$;
create function pg_temp.anonimizar(p text, p_pedido text) returns jsonb language sql as $$
  select public.lgpd_anonymize(pg_temp.uid(p), pg_temp.sid(p), p_pedido);
$$;

-- =====================================================================================================================
-- Quem atende: só a gestão, com MFA e sessão de no máximo 8 h
-- =====================================================================================================================
select has_function('public', 'lgpd_export', array['uuid', 'uuid', 'text'], 'lgpd_export(p_actor, p_session_id, p_protocolo) existe');
select has_function('public', 'lgpd_anonymize', array['uuid', 'uuid', 'text'], 'lgpd_anonymize(p_actor, p_session_id, p_protocolo) existe');
select throws_ok($$ select pg_temp.exportar('p1', pg_temp.prot('p1-acesso')) $$, '42501', 'forbidden', 'o próprio titular não exporta pelo atendimento');
select throws_ok($$ select pg_temp.exportar('a', pg_temp.prot('p1-acesso')) $$, '42501', 'forbidden', 'auditor não atende pedido LGPD');
select throws_ok($$ select pg_temp.exportar('l', pg_temp.prot('p1-acesso')) $$, '42501', 'forbidden', 'logística não atende pedido LGPD');
select throws_ok($$ select pg_temp.exportar('r', pg_temp.prot('p1-acesso')) $$, '42501', 'forbidden', 'leitura não atende pedido LGPD');
select throws_ok($$ select pg_temp.exportar('g1', pg_temp.prot('p1-acesso')) $$, '42501', 'forbidden', 'gestão sem MFA não atende');
select throws_ok($$ select pg_temp.exportar('g9h', pg_temp.prot('p1-acesso')) $$, '42501', 'forbidden', 'sessão da gestão com mais de 8 h é recusada');
select throws_ok($$ select public.lgpd_export(pg_temp.uid('g'), pg_temp.sid('p1'), pg_temp.prot('p1-acesso')) $$, '42501', 'forbidden',
  'a gestão com a sessão de outra pessoa é recusada');
select throws_ok($$ select pg_temp.anonimizar('a', pg_temp.prot('p2-exclusao')) $$, '42501', 'forbidden', 'auditor não anonimiza');
select throws_ok($$ select pg_temp.anonimizar('g1', pg_temp.prot('p2-exclusao')) $$, '42501', 'forbidden', 'gestão sem MFA não anonimiza');
select throws_ok($$ select pg_temp.exportar('g', 'LGPD-12AB') $$, '22023', 'invalid_input', 'protocolo fora do formato');
select throws_ok($$ select pg_temp.anonimizar('g', 'LGPD-' || lpad((pg_temp.pid('p2-exclusao') + 1)::text, 7, '0')) $$, '22023', 'invalid_input',
  'protocolo com zeros a mais não vale (só o protocolo exato)');
select throws_ok($$ select pg_temp.exportar('g', 'LGPD-999999999999') $$, 'P0002', 'lgpd_request_not_found', 'pedido inexistente');
select throws_ok($$ select pg_temp.exportar('g', pg_temp.prot('p2-exclusao')) $$, 'P0001', 'lgpd_wrong_type', 'exportar atende só pedido de acesso');
select throws_ok($$ select pg_temp.anonimizar('g', pg_temp.prot('p1-acesso')) $$, 'P0001', 'lgpd_wrong_type', 'anonimizar atende só pedido de exclusão');

-- =====================================================================================================================
-- Exportação (pedido de acesso)
-- =====================================================================================================================
select set_config('t.exp', pg_temp.exportar('g', pg_temp.prot('p1-acesso'))::text, true);
create function pg_temp.exp() returns jsonb language sql as $$ select current_setting('t.exp')::jsonb $$;
select results_eq(
  $$ select (e ->> 'ok')::boolean, e ->> 'protocolo', e ->> 'tipo', (e ->> 'user_id')::uuid from (select pg_temp.exp() as e) x $$,
  $$ values (true, pg_temp.prot('p1-acesso'), 'acesso', pg_temp.u(1)) $$,
  'devolve o protocolo, o tipo e o id do titular (AAD das cifras, só para o serviço)');
select results_eq(
  $$ select p ->> 'nome', p ->> 'cpf_enc', p ->> 'telefone_enc', p ->> 'nascimento', p ->> 'uf', p ->> 'email', p ->> 'anonimizado_em'
       from (select pg_temp.exp() -> 'perfil' as p) x $$,
  $$ values ('Ana Acesso', 'v1:aXY=:Y3Bm1:dGFn', 'v1:aXY=:dGVs1:dGFn', '1990-01-15', 'SP', 'lgpd-1@teste.local', null::text) $$,
  'perfil com CPF e celular ainda cifrados (o serviço decifra) e o e-mail do Auth');
select results_eq(
  $$ select c ->> 'tipo', c ->> 'versao', (c ->> 'concedido')::boolean from jsonb_array_elements(pg_temp.exp() -> 'consentimentos') as c order by 1 $$,
  $$ values ('marketing', '1.0', true), ('privacidade', '1.0', true), ('regulamento', '1.0', true) $$,
  'consentimentos com tipo, versão e valor');
select results_eq(
  $$ select c ->> 'protocolo', c ->> 'status', c ->> 'emissao', c -> 'itens' -> 0 ->> 'sku', (c -> 'itens' -> 0 ->> 'qtd')::integer,
            c ->> 'motivo_reprovacao' is not null
       from jsonb_array_elements(pg_temp.exp() -> 'cupons') as c order by c ->> 'status' $$,
  $$ values ('C-' || current_setting('t.c1'), 'aprovado', '10/2026', 'trad', 4, false),
            ('C-' || current_setting('t.c1r'), 'reprovado', '10/2026', 'trad', 4, true) $$,
  'só os 2 cupons do titular, com os itens e o motivo da reprovação (nenhum cupom de outra pessoa)');
select results_eq(
  $$ select l ->> 'tipo', (l ->> 'valor')::integer, l ->> 'cupom', l ->> 'resgate'
       from jsonb_array_elements(pg_temp.exp() -> 'pontos') as l order by (l ->> 'valor')::integer $$,
  $$ values ('debito_resgate', -30, null::text, 'BALY-2026-' || lpad(current_setting('t.d1'), 6, '0')),
            ('credito_cupom', 100, 'C-' || current_setting('t.c1'), null::text) $$,
  'livro-razão com a origem de cada lançamento');
select is(pg_temp.exp() -> 'saldo', '{"saldo": 70, "acumulado": 100, "resgatado": 30}'::jsonb, 'saldo do titular');
select results_eq(
  $$ select r ->> 'protocolo', r ->> 'status', r ->> 'endereco_enc', r ->> 'rastreio', r -> 'premio' ->> 'modelo',
            (select array_agg(e ->> 'status' order by n) from jsonb_array_elements(r -> 'eventos') with ordinality as x (e, n))
       from jsonb_array_elements(pg_temp.exp() -> 'resgates') as r $$,
  $$ values ('BALY-2026-' || lpad(current_setting('t.d1'), 6, '0'), 'entregue', 'v1:aXY=:ZW5k1:dGFn', 'AB123456789BR', 'Modelo LGPD',
             array['solicitado', 'entregue']) $$,
  'resgates com o endereço ainda cifrado, o rastreio e a linha do tempo');
select ok((select bool_or(a ->> 'titulo' = 'Pedido recebido') from jsonb_array_elements(pg_temp.exp() -> 'avisos') as a),
  'avisos do sino');
select results_eq(
  $$ select a ->> 'rota', a ->> 'ip_enc', a ->> 'fuso' from jsonb_array_elements(pg_temp.exp() -> 'acessos') as a $$,
  $$ values ('conta.entrar', 'v1:aXY=:aXAtp1:dGFn', 'UTC') $$,
  'registros de acesso com o IP ainda cifrado');
select results_eq(
  $$ select p ->> 'protocolo', p ->> 'tipo' from jsonb_array_elements(pg_temp.exp() -> 'pedidos_lgpd') as p $$,
  $$ values (pg_temp.prot('p1-acesso'), 'acesso') $$, 'pedidos LGPD do titular');
select ok(pg_temp.exp()::text !~ '"(cpf_hash|risk_score|signals|sinais|etiquetas|situacao|status_conta|endereco_hash|ip_hash|device_hash|user_agent_hash|path|cancelado_motivo|idempotency_key|pagina_obrigatoria|pagina_motivos|reviewed_by|created_by)"',
  'nada interno sai: hashes, score, sinais, situação da conta, caminho de foto, motivo interno do cancelamento');
select results_eq(
  $$ select r.status, r.executado_por, r.executado_em = now(),
            (select a.dados from public.audit_log a where a.acao = 'lgpd_exportado' and a.entidade_id = r.id::text and a.actor = pg_temp.u(20))
       from public.lgpd_requests r where r.id = pg_temp.pid('p1-acesso') $$,
  $$ values ('executado', pg_temp.u(20), true, '{}'::jsonb) $$,
  'o pedido fica atendido, com quem atendeu, e a auditoria não leva dado pessoal');
select throws_ok($$ select pg_temp.exportar('g', pg_temp.prot('p1-acesso')) $$, 'P0001', 'lgpd_request_not_pending',
  'pedido já atendido não exporta de novo (os dados não saem duas vezes pelo mesmo pedido)');
select set_config('t.exp5', pg_temp.exportar('g', pg_temp.prot('p5-acesso'))::text, true);
select ok(current_setting('t.exp5') !~ '(sinaliz|risk|score)' and jsonb_array_length(current_setting('t.exp5')::jsonb -> 'cupons') = 1,
  'conta sinalizada exporta sem revelar sinalização, score nem sinais (§4.4, §4.5)');

-- =====================================================================================================================
-- Anonimização (pedido de exclusão): recusas, sem mudar nada
-- =====================================================================================================================
select throws_ok($$ select pg_temp.anonimizar('g', pg_temp.prot('p3-exclusao')) $$, 'P0001', 'redemption_pending',
  'resgate em andamento bloqueia a anonimização (LGPD-11)');
select throws_ok($$ select pg_temp.anonimizar('g', pg_temp.prot('p4-exclusao')) $$, 'P0001', 'redemption_delivered',
  'quem já recebeu prêmio fica para a decisão sobre o registro fiscal (LGPD-12): recusado');
select throws_ok($$ select pg_temp.anonimizar('g', pg_temp.prot('p5-exclusao')) $$, '42501', 'account_flagged',
  'conta sinalizada (caso de fraude aberto) não é anonimizada');
select throws_ok($$ select pg_temp.anonimizar('g', pg_temp.prot('p6-exclusao')) $$, 'P0001', 'receipt_pending',
  'cupom na fila bloqueia a anonimização');
select throws_ok($$ select pg_temp.anonimizar('g', pg_temp.prot('p8-exclusao')) $$, '42501', 'account_blocked',
  'conta já bloqueada (sem ser por anonimização) não é anonimizada');
select results_eq(
  $$ select p.nome, p.cpf_enc is not null, p.anonimizado_em, r.status
       from public.profiles p join public.lgpd_requests r on r.user_id = p.id
      where r.id in (pg_temp.pid('p3-exclusao'), pg_temp.pid('p4-exclusao'), pg_temp.pid('p5-exclusao'), pg_temp.pid('p6-exclusao'))
      order by p.nome $$,
  $$ values ('Caio Pendente', true, null::timestamptz, 'pendente'), ('Duda Entregue', true, null::timestamptz, 'pendente'),
            ('Eva Esquiva', true, null::timestamptz, 'pendente'), ('Fabio Fila', true, null::timestamptz, 'pendente') $$,
  'nas recusas, o perfil fica intacto e o pedido continua pendente');

-- =====================================================================================================================
-- Anonimização: o que muda e o que fica
-- =====================================================================================================================
select set_config('t.antes', jsonb_build_object(
  'livro', (select count(*) from public.points_ledger where user_id = pg_temp.u(2)),
  'cupons', (select jsonb_agg(access_key order by id) from public.receipts where user_id = pg_temp.u(2)),
  'itens', (select count(*) from public.receipt_items where user_id = pg_temp.u(2)),
  'resgates', (select count(*) from public.redemptions where user_id = pg_temp.u(2)),
  'acessos', (select count(*) from private.access_logs where user_id = pg_temp.u(2)),
  'saldo', (select saldo from public.balances where user_id = pg_temp.u(2)))::text, true);
select is(pg_temp.anonimizar('g', pg_temp.prot('p2-exclusao')),
  jsonb_build_object('ok', true, 'protocolo', pg_temp.prot('p2-exclusao'), 'user_id', pg_temp.u(2), 'repetido', false),
  'a gestão anonimiza: devolve o id do titular para o serviço banir o usuário no Auth');
select results_eq(
  $$ select nome, cpf_enc, nascimento, telefone_enc, uf, cpf_verificacao, status, anonimizado_em = now(), cpf_hash
       from public.profiles where id = pg_temp.u(2) $$,
  $$ values (null::text, null::text, null::date, null::text, null::text, null::text, 'bloqueado', true, pg_temp.h('cpf-2')) $$,
  'perfil sem nome, CPF cifrado, nascimento, celular e UF; conta bloqueada; anonimizado_em preenchido');
select is((select count(*)::integer from auth.sessions where user_id = pg_temp.u(2)), 0, 'as sessões do titular são encerradas');
select is_empty(
  $$ select c.conrelid::regclass::text from pg_constraint c
      where c.contype = 'f' and c.confrelid = 'auth.sessions'::regclass and c.confdeltype <> 'c' $$,
  'tudo o que aponta para auth.sessions (refresh tokens, amr) cai em cascata: encerrar a sessão não falha');
select is(jsonb_build_object(
  'livro', (select count(*) from public.points_ledger where user_id = pg_temp.u(2)),
  'cupons', (select jsonb_agg(access_key order by id) from public.receipts where user_id = pg_temp.u(2)),
  'itens', (select count(*) from public.receipt_items where user_id = pg_temp.u(2)),
  'resgates', (select count(*) from public.redemptions where user_id = pg_temp.u(2)),
  'acessos', (select count(*) from private.access_logs where user_id = pg_temp.u(2)),
  'saldo', (select saldo from public.balances where user_id = pg_temp.u(2))), current_setting('t.antes')::jsonb,
  'ficam o livro-razão, os cupons fiscais com os itens, os resgates e os registros de acesso (Marco Civil, 6 meses)');
select results_eq(
  $$ select r.status, r.executado_por, r.executado_em = now(),
            (select a.dados from public.audit_log a where a.acao = 'lgpd_anonimizado' and a.entidade_id = r.id::text and a.actor = pg_temp.u(20))
       from public.lgpd_requests r where r.id = pg_temp.pid('p2-exclusao') $$,
  $$ values ('executado', pg_temp.u(20), true, '{}'::jsonb) $$,
  'o pedido fica atendido e a auditoria não leva dado pessoal');
select ok(not exists (select 1 from public.audit_log a where a.at = now() and a.acao like 'lgpd_%'
                       and a.dados::text ~* '(beto|cpf|nome|email|telefone|endereco|lgpd-2@)'),
  'nenhum registro de auditoria do atendimento leva dado pessoal');

-- Conta bloqueada para resgate e para as funções do participante; a sessão antiga não vale mais.
insert into s values ('p2b', pg_temp.u(2), tests.sessao(pg_temp.u(2)));
-- S-09: o resgate pedido foi desligado (brinde por faixa); o que a conta anonimizada não faz é gravar endereço novo.
select throws_ok($$ select public.set_profile_address(pg_temp.uid('p2b'), pg_temp.sid('p2b'), 'v1:aXY=:ZW5k:dGFn', repeat('a', 64)) $$,
  '42501', 'profile_not_found', 'conta anonimizada não grava endereço de entrega');
select throws_ok($$ select public.lgpd_request_create(pg_temp.uid('p2b'), pg_temp.sid('p2b'), 'acesso') $$, '42501', 'profile_not_found',
  'conta anonimizada não abre pedido novo');
select throws_ok($$ select public.notifications_list(pg_temp.uid('p2'), pg_temp.sid('p2'), null, 20) $$, '28000', 'not_authenticated',
  'a sessão de antes da anonimização foi encerrada no banco');

-- Repetição: nada muda; o serviço recebe o id de novo para refazer o passo do Auth, se tiver falhado.
select is(pg_temp.anonimizar('g', pg_temp.prot('p2-exclusao')),
  jsonb_build_object('ok', true, 'protocolo', pg_temp.prot('p2-exclusao'), 'user_id', pg_temp.u(2), 'repetido', true),
  'anonimizar de novo o mesmo pedido é idempotente');
select results_eq(
  $$ select (select count(*)::integer from public.audit_log a where a.acao = 'lgpd_anonimizado' and a.entidade_id = pg_temp.pid('p2-exclusao')::text),
            (select count(*)::integer from public.audit_log a where a.acao = 'lgpd_anonimizado_repetido' and a.entidade_id = pg_temp.pid('p2-exclusao')::text),
            (select executado_em = now() from public.lgpd_requests where id = pg_temp.pid('p2-exclusao')) $$,
  $$ values (1, 1, true) $$, 'a repetição fica registrada à parte e não refaz a anonimização');
select throws_ok($$ select pg_temp.anonimizar('g', pg_temp.prot('p1-acesso')) $$, 'P0001', 'lgpd_wrong_type',
  'pedido de acesso atendido continua sem anonimizar');

-- A lista da gestão mostra os dois atendidos, sem dado pessoal.
select results_eq(
  $$ select i ->> 'protocolo', i ->> 'status'
       from jsonb_array_elements(public.lgpd_requests_list(pg_temp.uid('g'), pg_temp.sid('g'), null, 200) -> 'itens') as i
      where i ->> 'protocolo' in (pg_temp.prot('p1-acesso'), pg_temp.prot('p2-exclusao'), pg_temp.prot('p3-exclusao'))
      order by 1 $$,
  $$ values (pg_temp.prot('p1-acesso'), 'executado'), (pg_temp.prot('p2-exclusao'), 'executado'), (pg_temp.prot('p3-exclusao'), 'pendente') $$,
  'admin lgpd listar mostra os atendidos como executados');

-- =====================================================================================================================
-- Pela API, ninguém chama o atendimento
-- =====================================================================================================================
select is_empty(
  $$ select p.proname from pg_proc p
      where p.pronamespace = 'public'::regnamespace and p.proname in ('lgpd_export', 'lgpd_anonymize')
        and (has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('anon', p.oid, 'EXECUTE')
             or not has_function_privilege('service_role', p.oid, 'EXECUTE')
             or not p.prosecdef or not coalesce(p.proconfig, '{}') @> array['search_path=""']) $$,
  'atendimento LGPD: security definer, search_path vazio, só service_role executa');
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(20), 'role', 'authenticated', 'session_id', pg_temp.sid('g'), 'aal', 'aal2')::text, true);
set local role authenticated;
select throws_ok($$ select public.lgpd_export('78000000-0000-4000-8000-000000000020', gen_random_uuid(), 'LGPD-000001') $$,
  '42501', null, 'nem a gestão com aal2 chama lgpd_export direto pela API');
select throws_ok($$ select public.lgpd_anonymize('78000000-0000-4000-8000-000000000020', gen_random_uuid(), 'LGPD-000001') $$,
  '42501', null, 'nem a gestão com aal2 chama lgpd_anonymize direto pela API');
reset role;

select * from finish();
rollback;
