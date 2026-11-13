-- Atendimento LGPD pela gestão no painel (lgpd_gestao, 12/11, P-298, spec S-10; antes lgpd_atendimento, S6):
-- - acesso: a gestão libera (`lgpd_liberar`) e o titular baixa os próprios dados (`lgpd_meus_dados`) por 7 dias, com
--   as cifras para o serviço decifrar; a gestão nunca recebe os dados (`lgpd_export` saiu);
-- - exclusão (`lgpd_anonymize`): cancela os brindes que não saíram, apaga os dados pessoais do perfil e dos resgates,
--   bloqueia a conta e encerra as sessões; recusa caso de fraude, conta bloqueada, acesso pendente, cupom na fila e
--   brinde a caminho; `lgpd_login_encerrado` confere no Auth o e-mail trocado e o ban;
-- - resposta sem atender (`lgpd_responder`), com motivo de lista fixa; detalhe e lista da gestão; avisos, e-mails e
--   alertas sem dado pessoal.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(111);

-- ---------------------------------------------------------------------------------------------------------------------
-- Montagem
-- ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('78000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('lgpd-atendimento:' || p, 'sha256'), 'hex');
$$;
-- Participantes: P1 (acesso, com dados em tudo), P2 (exclusão com brindes em todos os estados que se resolvem), P3
-- (exclusão, brinde a caminho), P4 (exclusão e acesso pendentes), P5 (sinalizada, acesso e exclusão), P6 (exclusão,
-- cupom na fila), P7 (outra pessoa), P8 (bloqueada, exclusão). Equipe: G gestão, A auditor, L logística, R leitura,
-- G1 gestão sem MFA.
insert into auth.users (id, email)
select pg_temp.u(n), 'lgpd-' || n || '@teste.local' from unnest(array[1, 2, 3, 4, 5, 6, 7, 8, 9, 20, 21, 22, 23, 24]) as n;
insert into auth.identities (provider_id, user_id, identity_data, provider)
values (pg_temp.u(2)::text, pg_temp.u(2), jsonb_build_object('sub', pg_temp.u(2)::text, 'email', 'lgpd-2@teste.local'), 'email');
-- Como o Auth guarda quem se cadastrou por e-mail: o e-mail também no metadado, uma troca de e-mail pendente e um
-- token de recuperação não usado.
update auth.users set raw_user_meta_data = jsonb_build_object('sub', pg_temp.u(2)::text, 'email', 'lgpd-2@teste.local', 'email_verified', true),
                      email_change = 'lgpd-2-novo@teste.local'
 where id = pg_temp.u(2);
insert into auth.one_time_tokens (id, user_id, token_type, token_hash, relates_to)
values (gen_random_uuid(), pg_temp.u(2), 'recovery_token', 'hash-lgpd-2-a', 'lgpd-2@teste.local');
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, telefone_enc, uf, status, origem)
select pg_temp.u(x.n), x.nome, pg_temp.h('cpf-' || x.n), 'v1:aXY=:Y3Bm' || x.n || ':dGFn', '1990-01-15',
       'v1:aXY=:dGVs' || x.n || ':dGFn', 'SP', x.st, 'teste'
  from (values (1, 'Ana Acesso', 'ativo'), (2, 'Beto Exclui', 'ativo'), (3, 'Caio Caminho', 'ativo'),
               (4, 'Duda Dupla', 'ativo'), (5, 'Eva Esquiva', 'sinalizado'), (6, 'Fabio Fila', 'ativo'),
               (7, 'Gui Outro', 'ativo'), (8, 'Hugo Bloqueado', 'bloqueado'), (9, 'Ivo Vencido', 'ativo')) as x (n, nome, st);
insert into public.admin_roles (user_id, papel, nome, origem, ativado_em) values
  (pg_temp.u(20), 'gestao', 'Gil Gestão', 'teste', now()), (pg_temp.u(21), 'auditor', 'Ana Auditora', 'teste', now()),
  (pg_temp.u(22), 'logistica', 'Lia Logística', 'teste', now()), (pg_temp.u(23), 'leitura', 'Rita Leitura', 'teste', now()),
  (pg_temp.u(24), 'gestao', 'Gino Sem MFA', 'teste', now());
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s select 'p' || n, pg_temp.u(n), tests.sessao(pg_temp.u(n)) from generate_series(1, 9) as n;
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
select set_config('t.c6', pg_temp.cupom(6, 'em_analise', 8)::text, true);

-- O estoque reservado acompanha os brindes abertos (como a concessão de verdade faz).
insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, reservado, ativo)
values ('LGPD W1', 30, 'Modelo LGPD', 19.90, 100, 10, true);
create function pg_temp.w1() returns bigint language sql as $$ select w.id from public.reward_products w where w.nome = 'LGPD W1' $$;
create function pg_temp.resgate(p_dono integer, p_status text) returns bigint language plpgsql as $$
declare
  v_id bigint;
begin
  insert into public.redemptions (user_id, reward_product_id, pontos, status, entrega, endereco_enc, endereco_hash,
                                  telefone_enc, idempotency_key, rastreio, cancelado_motivo)
  values (pg_temp.u(p_dono), pg_temp.w1(), 30, p_status, 'casa',
          'v1:aXY=:ZW5k' || p_dono || ':dGFn', pg_temp.h('end-' || p_dono), 'v1:aXY=:Y2Vs' || p_dono || ':dGFn',
          gen_random_uuid(), case when p_status in ('enviado', 'entregue') then 'AB123456789BR' end,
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
update public.redemptions set correcao_pedida = 'Falta o número da casa no endereço.' where id = current_setting('t.d1')::bigint;
select set_config('t.d2c', pg_temp.resgate(2, 'cancelado')::text, true);
select set_config('t.d2s', pg_temp.resgate(2, 'solicitado')::text, true);
select set_config('t.d2e', pg_temp.resgate(2, 'entregue')::text, true);
update public.redemptions set correcao_pedida = 'Falta o apartamento 12 no endereço.', correcao_pedida_em = now()
 where id = current_setting('t.d2e')::bigint;
select private.notify(pg_temp.u(2), 'resgate_status', 'Corrija o resgate do seu brinde', 'LGPD W1 · Falta o apartamento 12 no endereço.');
select set_config('t.d2a', pg_temp.resgate(2, 'aprovado')::text, true);
select set_config('t.d2p', pg_temp.resgate(2, 'separado')::text, true);
select set_config('t.d2d', private.conceder_brinde(pg_temp.u(2), pg_temp.w1(), 'LGPD W1', 30, pg_temp.u(20))::text, true);
select set_config('t.d3', pg_temp.resgate(3, 'enviado')::text, true);
select pg_temp.resgate(4, 'entregue');

select public.log_access_srv(pg_temp.uid(p), pg_temp.sid(p), 'v1:aXY=:aXAt' || p || ':dGFn', pg_temp.h('ip-' || p), 'conta.entrar', null, null)
  from unnest(array['p1', 'p2']) as p;

create temp table pedidos (nome text primary key, protocolo text not null, id bigint not null) on commit drop;
insert into pedidos
select x.p || '-' || x.tipo, r ->> 'protocolo', substr(r ->> 'protocolo', 6)::bigint
  from (values ('p1', 'acesso'), ('p2', 'exclusao'), ('p3', 'exclusao'), ('p4', 'acesso'), ('p4', 'exclusao'),
               ('p5', 'acesso'), ('p5', 'exclusao'), ('p6', 'exclusao'), ('p8', 'exclusao'), ('p9', 'acesso'),
               ('p9', 'exclusao')) as x (p, tipo)
 cross join lateral public.lgpd_request_create(pg_temp.uid(x.p), pg_temp.sid(x.p), x.tipo) as r;
create function pg_temp.prot(p text) returns text language sql as $$ select protocolo from pedidos where nome = p $$;
create function pg_temp.pid(p text) returns bigint language sql as $$ select id from pedidos where nome = p $$;
create function pg_temp.liberar(p text, p_pedido text) returns jsonb language sql as $$
  select public.lgpd_liberar(pg_temp.uid(p), pg_temp.sid(p), p_pedido);
$$;
create function pg_temp.baixar(p text, p_pedido text) returns jsonb language sql as $$
  select public.lgpd_meus_dados(pg_temp.uid(p), pg_temp.sid(p), p_pedido);
$$;
create function pg_temp.anonimizar(p text, p_pedido text) returns jsonb language sql as $$
  select public.lgpd_anonymize(pg_temp.uid(p), pg_temp.sid(p), p_pedido);
$$;
create function pg_temp.responder(p text, p_pedido text, p_motivo text) returns jsonb language sql as $$
  select public.lgpd_responder(pg_temp.uid(p), pg_temp.sid(p), p_pedido, p_motivo);
$$;
create function pg_temp.detalhe(p_pedido text) returns jsonb language sql as $$
  select public.lgpd_request_detail(pg_temp.uid('g'), pg_temp.sid('g'), p_pedido);
$$;
-- A cópia liberada vale até o fim do 7º dia em São Paulo (o titular vê só a data).
create function pg_temp.ate() returns timestamptz language sql stable as $$
  select (((now() at time zone 'America/Sao_Paulo')::date + 8)::timestamp at time zone 'America/Sao_Paulo') - interval '1 second';
$$;

-- =====================================================================================================================
-- As funções e quem atende: só a gestão, com MFA e sessão de no máximo 8 h
-- =====================================================================================================================
select hasnt_function('public', 'lgpd_export', array['uuid', 'uuid', 'text'], 'lgpd_export saiu: a gestão não recebe mais os dados do titular');
select has_function('public', 'lgpd_liberar', array['uuid', 'uuid', 'text'], 'lgpd_liberar existe');
select has_function('public', 'lgpd_meus_dados', array['uuid', 'uuid', 'text'], 'lgpd_meus_dados existe');
select has_function('public', 'lgpd_responder', array['uuid', 'uuid', 'text', 'text'], 'lgpd_responder existe');
select throws_ok($$ select pg_temp.liberar('p1', pg_temp.prot('p1-acesso')) $$, '42501', 'forbidden', 'o próprio titular não libera pelo atendimento');
select throws_ok($$ select pg_temp.liberar('a', pg_temp.prot('p1-acesso')) $$, '42501', 'forbidden', 'auditor não atende pedido LGPD');
select throws_ok($$ select pg_temp.liberar('l', pg_temp.prot('p1-acesso')) $$, '42501', 'forbidden', 'logística não atende pedido LGPD');
select throws_ok($$ select pg_temp.liberar('r', pg_temp.prot('p1-acesso')) $$, '42501', 'forbidden', 'leitura não atende pedido LGPD');
select throws_ok($$ select pg_temp.liberar('g1', pg_temp.prot('p1-acesso')) $$, '42501', 'forbidden', 'gestão sem MFA não atende');
select throws_ok($$ select pg_temp.liberar('g9h', pg_temp.prot('p1-acesso')) $$, '42501', 'forbidden', 'sessão da gestão com mais de 8 h é recusada');
select throws_ok($$ select public.lgpd_liberar(pg_temp.uid('g'), pg_temp.sid('p1'), pg_temp.prot('p1-acesso')) $$, '42501', 'forbidden',
  'a gestão com a sessão de outra pessoa é recusada');
select throws_ok($$ select pg_temp.anonimizar('a', pg_temp.prot('p2-exclusao')) $$, '42501', 'forbidden', 'auditor não exclui');
select throws_ok($$ select pg_temp.responder('l', pg_temp.prot('p5-exclusao'), 'analise_de_fraude') $$, '42501', 'forbidden', 'logística não responde');
select throws_ok($$ select public.lgpd_request_detail(pg_temp.uid('r'), pg_temp.sid('r'), pg_temp.prot('p2-exclusao')) $$, '42501', 'forbidden',
  'leitura não vê o detalhe');
select throws_ok($$ select public.lgpd_login_encerrado(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.prot('p2-exclusao')) $$, '42501', 'forbidden',
  'auditor não encerra o login');
select throws_ok($$ select pg_temp.liberar('g', 'LGPD-12AB') $$, '22023', 'invalid_input', 'protocolo fora do formato');
select throws_ok($$ select pg_temp.anonimizar('g', 'LGPD-' || lpad((pg_temp.pid('p2-exclusao') + 1)::text, 7, '0')) $$, '22023', 'invalid_input',
  'protocolo com zeros a mais não vale (só o protocolo exato)');
select throws_ok($$ select pg_temp.liberar('g', 'LGPD-999999999999') $$, 'P0002', 'lgpd_request_not_found', 'pedido inexistente');
select throws_ok($$ select pg_temp.liberar('g', pg_temp.prot('p2-exclusao')) $$, 'P0001', 'lgpd_wrong_type', 'liberar atende só pedido de acesso');
select throws_ok($$ select pg_temp.anonimizar('g', pg_temp.prot('p1-acesso')) $$, 'P0001', 'lgpd_wrong_type', 'excluir atende só pedido de exclusão');
select throws_ok($$ select pg_temp.responder('g', pg_temp.prot('p1-acesso'), 'obrigacao_legal') $$, 'P0001', 'lgpd_wrong_type',
  'responder sem atender vale só para exclusão (o acesso sempre é atendido)');
select throws_ok($$ select pg_temp.responder('g', pg_temp.prot('p5-exclusao'), 'nao_quero') $$, '22023', 'invalid_input',
  'motivo fora da lista fixa');

-- =====================================================================================================================
-- Detalhe da gestão: o que trava e o que a exclusão vai fazer, sem dado pessoal
-- =====================================================================================================================
select results_eq(
  $$ select d ->> 'tipo', d ->> 'status', d ->> 'conta', d ->> 'acesso_pendente', (d ->> 'prazo_ate')::date,
            jsonb_array_length(d -> 'brindes_a_cancelar'), (d ->> 'brindes_entregues')::integer, d -> 'cupons_na_fila',
            d -> 'brindes_a_caminho'
       from (select pg_temp.detalhe(pg_temp.prot('p2-exclusao')) as d) x $$,
  $$ values ('exclusao', 'pendente', 'ativa', null::text, (now() at time zone 'America/Sao_Paulo')::date + 15, 4, 1, '[]'::jsonb, '[]'::jsonb) $$,
  'P2: quatro brindes a cancelar (disponível, solicitado, aprovado e separado), um entregue, nada na fila nem a caminho');
select results_eq(
  $$ select b ->> 'protocolo', b ->> 'status' from jsonb_array_elements(pg_temp.detalhe(pg_temp.prot('p2-exclusao')) -> 'brindes_a_cancelar') as b $$,
  $$ values ('BALY-2026-' || lpad(current_setting('t.d2s'), 6, '0'), 'solicitado'),
            ('BALY-2026-' || lpad(current_setting('t.d2a'), 6, '0'), 'aprovado'),
            ('BALY-2026-' || lpad(current_setting('t.d2p'), 6, '0'), 'separado'),
            ('BALY-2026-' || lpad(current_setting('t.d2d'), 6, '0'), 'disponivel') $$,
  'os brindes a cancelar vêm pelo protocolo, em ordem');
select results_eq(
  $$ select d -> 'cupons_na_fila', (d ->> 'cupons_na_fila_total')::integer from (select pg_temp.detalhe(pg_temp.prot('p6-exclusao')) as d) x $$,
  $$ values (jsonb_build_array('C-' || current_setting('t.c6')), 1) $$, 'P6: o cupom na fila aparece pelo protocolo');
select is(pg_temp.detalhe(pg_temp.prot('p3-exclusao')) -> 'brindes_a_caminho',
  jsonb_build_array('BALY-2026-' || lpad(current_setting('t.d3'), 6, '0')), 'P3: o brinde a caminho aparece pelo protocolo');
select results_eq(
  $$ select d ->> 'acesso_pendente', e ->> 'conta', f ->> 'conta'
       from (select pg_temp.detalhe(pg_temp.prot('p4-exclusao')) as d, pg_temp.detalhe(pg_temp.prot('p5-exclusao')) as e,
                    pg_temp.detalhe(pg_temp.prot('p8-exclusao')) as f) x $$,
  $$ values (pg_temp.prot('p4-acesso'), 'sinalizada', 'bloqueada') $$,
  'o acesso pendente do mesmo titular e a situação da conta (sinalizada, bloqueada)');
select ok(pg_temp.detalhe(pg_temp.prot('p2-exclusao'))::text !~* '(user_id|beto|cpf|email|endereco|telefone|lgpd-2@)',
  'o detalhe não traz dado pessoal (nem o user_id)');

-- =====================================================================================================================
-- Acesso: liberar
-- =====================================================================================================================
select set_config('t.lib', pg_temp.liberar('g', pg_temp.prot('p1-acesso'))::text, true);
select results_eq(
  $$ select (e ->> 'ok')::boolean, e ->> 'protocolo', (e ->> 'disponivel_ate')::timestamptz, (e ->> 'repetido')::boolean
       from (select current_setting('t.lib')::jsonb as e) x $$,
  $$ values (true, pg_temp.prot('p1-acesso'), pg_temp.ate(), false) $$,
  'a gestão libera: o titular baixa até 7 dias depois');
select is(to_char((current_setting('t.lib')::jsonb ->> 'disponivel_ate')::timestamptz at time zone 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS'),
  to_char((now() at time zone 'America/Sao_Paulo')::date + 7, 'YYYY-MM-DD') || ' 23:59:59',
  'vale até o fim do 7º dia em São Paulo (o titular vê só a data)');
select ok(not (current_setting('t.lib')::jsonb ? 'dados') and not (current_setting('t.lib')::jsonb ? 'user_id'),
  'a liberação não devolve dado nenhum do titular à gestão');
select results_eq(
  $$ select r.status, r.executado_por, r.executado_em = now(), r.disponivel_ate = pg_temp.ate(), r.baixado_em
       from public.lgpd_requests r where r.id = pg_temp.pid('p1-acesso') $$,
  $$ values ('executado', pg_temp.u(20), true, true, null::timestamptz) $$,
  'o pedido fica atendido, com quem liberou e até quando');
select results_eq(
  $$ select n.tipo, n.titulo, n.texto from public.notifications n where n.user_id = pg_temp.u(1) and n.tipo = 'lgpd_liberado' $$,
  $$ values ('lgpd_liberado', 'Seus dados estão prontos',
             pg_temp.prot('p1-acesso') || ' · baixe a cópia em Regulamento > Seus dados até '
             || to_char((pg_temp.ate()) at time zone 'America/Sao_Paulo', 'DD/MM') || '.') $$,
  'aviso no sino só com o protocolo e a data');
select results_eq(
  $$ select e.modelo, e.dados ->> 'protocolo', (e.dados ->> 'disponivel_ate')::timestamptz, (select count(*) from jsonb_object_keys(e.dados))
       from private.email_saida e where e.user_id = pg_temp.u(1) $$,
  $$ values ('lgpd_liberado', pg_temp.prot('p1-acesso'), pg_temp.ate(), 2::bigint) $$,
  'e-mail na fila só com o protocolo e a data (o destinatário vem do Auth na hora de enviar)');
select results_eq(
  $$ select a.acao, a.dados, a.alerta from public.audit_log a
      where a.entidade = 'lgpd_requests' and a.entidade_id = pg_temp.pid('p1-acesso')::text and a.actor = pg_temp.u(20) $$,
  $$ values ('lgpd_liberado', '{}'::jsonb, true) $$, 'a liberação vira alerta à gestão, sem dado');
select is(pg_temp.liberar('g', pg_temp.prot('p1-acesso')) - 'disponivel_ate',
  jsonb_build_object('ok', true, 'protocolo', pg_temp.prot('p1-acesso'), 'repetido', true),
  'liberar de novo é idempotente');
select results_eq(
  $$ select (select count(*) from public.notifications where user_id = pg_temp.u(1) and tipo = 'lgpd_liberado'),
            (select count(*) from private.email_saida where user_id = pg_temp.u(1)) $$,
  $$ values (1::bigint, 1::bigint) $$, 'a repetição não manda outro aviso nem outro e-mail');

-- =====================================================================================================================
-- Acesso: o titular baixa os próprios dados
-- =====================================================================================================================
select throws_ok($$ select pg_temp.baixar('p7', pg_temp.prot('p1-acesso')) $$, 'P0002', 'lgpd_request_not_found',
  'pedido de outra pessoa responde como inexistente');
select throws_ok($$ select public.lgpd_meus_dados(pg_temp.uid('p1'), pg_temp.sid('p7'), pg_temp.prot('p1-acesso')) $$, '28000',
  'not_authenticated', 'com a sessão de outra pessoa, não');
select throws_ok($$ select pg_temp.baixar('p4', pg_temp.prot('p4-acesso')) $$, 'P0001', 'lgpd_request_not_released',
  'pedido ainda não liberado não baixa');
select throws_ok($$ select pg_temp.baixar('p2', pg_temp.prot('p2-exclusao')) $$, 'P0001', 'lgpd_wrong_type',
  'pedido de exclusão não baixa dados');
select set_config('t.bx', pg_temp.baixar('p1', pg_temp.prot('p1-acesso'))::text, true);
create function pg_temp.bx() returns jsonb language sql as $$ select current_setting('t.bx')::jsonb -> 'dados' $$;
select results_eq(
  $$ select (e ->> 'ok')::boolean, e ->> 'protocolo', (e ->> 'gerado_em')::timestamptz from (select current_setting('t.bx')::jsonb as e) x $$,
  $$ values (true, pg_temp.prot('p1-acesso'), now()) $$, 'o titular baixa: protocolo e quando foi gerado');
select results_eq(
  $$ select p ->> 'nome', p ->> 'cpf_enc', p ->> 'telefone_enc', p ->> 'nascimento', p ->> 'uf', p ->> 'email'
       from (select pg_temp.bx() -> 'perfil' as p) x $$,
  $$ values ('Ana Acesso', 'v1:aXY=:Y3Bm1:dGFn', 'v1:aXY=:dGVs1:dGFn', '1990-01-15', 'SP', 'lgpd-1@teste.local') $$,
  'perfil com CPF e celular ainda cifrados (o serviço decifra) e o e-mail do Auth');
select results_eq(
  $$ select c ->> 'tipo', c ->> 'versao', (c ->> 'concedido')::boolean from jsonb_array_elements(pg_temp.bx() -> 'consentimentos') as c order by 1 $$,
  $$ values ('marketing', '1.0', true), ('privacidade', '1.0', true), ('regulamento', '1.0', true) $$,
  'consentimentos com tipo, versão e valor');
select results_eq(
  $$ select c ->> 'protocolo', c ->> 'status', c ->> 'emissao', c -> 'itens' -> 0 ->> 'sku', (c -> 'itens' -> 0 ->> 'qtd')::integer,
            c ->> 'motivo_reprovacao' is not null
       from jsonb_array_elements(pg_temp.bx() -> 'cupons') as c order by c ->> 'status' $$,
  $$ values ('C-' || current_setting('t.c1'), 'aprovado', '10/2026', 'trad', 4, false),
            ('C-' || current_setting('t.c1r'), 'reprovado', '10/2026', 'trad', 4, true) $$,
  'só os 2 cupons do titular, com os itens e o motivo da reprovação');
select results_eq(
  $$ select l ->> 'tipo', (l ->> 'valor')::integer, l ->> 'cupom', l ->> 'resgate'
       from jsonb_array_elements(pg_temp.bx() -> 'pontos') as l order by (l ->> 'valor')::integer $$,
  $$ values ('debito_resgate', -30, null::text, 'BALY-2026-' || lpad(current_setting('t.d1'), 6, '0')),
            ('credito_cupom', 100, 'C-' || current_setting('t.c1'), null::text) $$,
  'livro-razão com a origem de cada lançamento');
select is(pg_temp.bx() -> 'saldo', '{"saldo": 70, "acumulado": 100, "resgatado": 30}'::jsonb, 'saldo do titular');
select results_eq(
  $$ select r ->> 'protocolo', r ->> 'status', r ->> 'endereco_enc', r ->> 'telefone_enc', r ->> 'rastreio', r ->> 'correcao_pedida',
            r -> 'premio' ->> 'modelo',
            (select array_agg(e ->> 'status' order by n) from jsonb_array_elements(r -> 'eventos') with ordinality as x (e, n))
       from jsonb_array_elements(pg_temp.bx() -> 'resgates') as r $$,
  $$ values ('BALY-2026-' || lpad(current_setting('t.d1'), 6, '0'), 'entregue', 'v1:aXY=:ZW5k1:dGFn', 'v1:aXY=:Y2Vs1:dGFn',
             'AB123456789BR', 'Falta o número da casa no endereço.', 'Modelo LGPD', array['solicitado', 'entregue']) $$,
  'resgates com endereço e celular ainda cifrados, rastreio, correção pedida e linha do tempo');
select ok(not (pg_temp.bx() ? 'acessos'), 'o arquivo não traz os registros de acesso (IP): só o encarregado, por pedido');
select results_eq(
  $$ select p ->> 'protocolo', p ->> 'status', (p ->> 'disponivel_ate')::timestamptz from jsonb_array_elements(pg_temp.bx() -> 'pedidos_lgpd') as p $$,
  $$ values (pg_temp.prot('p1-acesso'), 'executado', pg_temp.ate()) $$, 'pedidos LGPD do titular, com a liberação');
select ok(pg_temp.bx()::text !~ '"(cpf_hash|risk_score|signals|sinais|etiquetas|situacao|status_conta|endereco_hash|ip_hash|ip_enc|device_hash|user_agent_hash|path|cancelado_motivo|idempotency_key|pagina_obrigatoria|pagina_motivos|reviewed_by|created_by|login_encerrado_em)"',
  'nada interno sai: hashes, score, sinais, situação da conta, IP, caminho de foto, motivo interno do cancelamento');
select results_eq(
  $$ select r.baixado_em = now(), (select count(*) from public.audit_log a where a.acao = 'lgpd_baixado' and a.actor = pg_temp.u(1)
                                     and a.entidade_id = r.id::text and a.dados = '{}'::jsonb)
       from public.lgpd_requests r where r.id = pg_temp.pid('p1-acesso') $$,
  $$ values (true, 1::bigint) $$, 'o download fica registrado (quando e na auditoria, sem dado)');
select is((select count(*) from generate_series(1, 4) as g
            -- A linha de fora entra no WHERE: sem isso o Postgres chama a função uma vez só e repete o resultado.
            cross join lateral (select pg_temp.baixar('p1', pg_temp.prot('p1-acesso')) ->> 'ok' as ok where g.g is not null) x
           where x.ok = 'true'),
  4::bigint, 'baixa de novo dentro do prazo (até 5 por dia)');
select is(pg_temp.baixar('p1', pg_temp.prot('p1-acesso')), '{"ok": false, "motivo": "rate_limited"}'::jsonb,
  'a 6ª vez no dia é recusada e devolvida (fica o rastro do limite)');
select is(pg_temp.liberar('g', pg_temp.prot('p5-acesso')) ->> 'repetido', 'false', 'conta sinalizada também recebe a cópia dos dados');
update public.lgpd_requests set disponivel_ate = now() - interval '1 minute' where id = pg_temp.pid('p5-acesso');
select throws_ok($$ select pg_temp.baixar('p5', pg_temp.prot('p5-acesso')) $$, 'P0001', 'lgpd_download_expired',
  'depois do prazo, não baixa (o titular pode pedir de novo)');

-- =====================================================================================================================
-- Exclusão: recusas, sem mudar nada
-- =====================================================================================================================
select throws_ok($$ select pg_temp.anonimizar('g', pg_temp.prot('p3-exclusao')) $$, 'P0001', 'redemption_in_transit',
  'brinde a caminho: espera a entrega');
select throws_ok($$ select pg_temp.anonimizar('g', pg_temp.prot('p4-exclusao')) $$, 'P0001', 'lgpd_access_pending',
  'acesso pendente do mesmo titular: libere antes (depois da exclusão ele não entra para baixar)');
select throws_ok($$ select pg_temp.anonimizar('g', pg_temp.prot('p5-exclusao')) $$, 'P0001', 'lgpd_account_flagged',
  'conta sinalizada (caso de fraude aberto) não é excluída');
select throws_ok($$ select pg_temp.anonimizar('g', pg_temp.prot('p6-exclusao')) $$, 'P0001', 'receipt_pending',
  'cupom na fila: a gestão decide antes');
select throws_ok($$ select pg_temp.anonimizar('g', pg_temp.prot('p8-exclusao')) $$, 'P0001', 'lgpd_account_blocked',
  'conta já bloqueada (sem ser por exclusão) não é excluída');
select results_eq(
  $$ select p.nome, p.cpf_enc is not null, p.anonimizado_em, r.status,
            (select count(*) from public.redemptions d where d.user_id = p.id and d.endereco_enc is null and d.status <> 'disponivel')
       from public.profiles p join public.lgpd_requests r on r.user_id = p.id and r.tipo = 'exclusao'
      where r.id in (pg_temp.pid('p3-exclusao'), pg_temp.pid('p4-exclusao'), pg_temp.pid('p5-exclusao'),
                     pg_temp.pid('p6-exclusao'), pg_temp.pid('p8-exclusao'))
      order by p.nome $$,
  $$ values ('Caio Caminho', true, null::timestamptz, 'pendente', 0::bigint), ('Duda Dupla', true, null::timestamptz, 'pendente', 0::bigint),
            ('Eva Esquiva', true, null::timestamptz, 'pendente', 0::bigint), ('Fabio Fila', true, null::timestamptz, 'pendente', 0::bigint),
            ('Hugo Bloqueado', true, null::timestamptz, 'pendente', 0::bigint) $$,
  'nas recusas, o perfil e os resgates ficam intactos e o pedido continua pendente');
select set_config('t.ac0', (public.lgpd_requests_list(pg_temp.uid('g'), pg_temp.sid('g'), null, 1) ->> 'a_concluir'), true);
select is(pg_temp.liberar('g', pg_temp.prot('p4-acesso')) ->> 'repetido', 'false', 'P4: a gestão libera a cópia');
select throws_ok($$ select pg_temp.anonimizar('g', pg_temp.prot('p4-exclusao')) $$, 'P0001', 'lgpd_access_pending',
  'cópia liberada e ainda não baixada: a exclusão espera o download (ou o fim do prazo)');
select is(pg_temp.baixar('p4', pg_temp.prot('p4-acesso')) ->> 'ok', 'true', 'P4 baixa a cópia');
select is(pg_temp.anonimizar('g', pg_temp.prot('p4-exclusao')) ->> 'cancelados', '0',
  'depois do download, a exclusão anda (o brinde entregue fica só com o registro)');
select is(pg_temp.liberar('g', pg_temp.prot('p9-acesso')) ->> 'repetido', 'false', 'P9: a gestão libera a cópia');
update public.lgpd_requests set disponivel_ate = now() - interval '1 minute' where id = pg_temp.pid('p9-acesso');
select is(pg_temp.anonimizar('g', pg_temp.prot('p9-exclusao')) ->> 'repetido', 'false',
  'cópia liberada que venceu sem ser baixada não trava a exclusão');
select is((public.lgpd_requests_list(pg_temp.uid('g'), pg_temp.sid('g'), null, 1) ->> 'a_concluir')::integer,
  current_setting('t.ac0')::integer + 2,
  'as duas exclusões com o acesso ainda não encerrado (o Auth não foi trocado) contam em a_concluir');

-- =====================================================================================================================
-- Exclusão: o que muda e o que fica
-- =====================================================================================================================
select set_config('t.antes', jsonb_build_object(
  'livro', (select count(*) from public.points_ledger where user_id = pg_temp.u(2)),
  'cupons', (select jsonb_agg(access_key order by id) from public.receipts where user_id = pg_temp.u(2)),
  'itens', (select count(*) from public.receipt_items where user_id = pg_temp.u(2)),
  'resgates', (select count(*) from public.redemptions where user_id = pg_temp.u(2)),
  'acessos', (select count(*) from private.access_logs where user_id = pg_temp.u(2)))::text, true);
select set_config('t.reservado', (select reservado from public.reward_products where id = pg_temp.w1())::text, true);
select is(pg_temp.anonimizar('g', pg_temp.prot('p2-exclusao')),
  jsonb_build_object('ok', true, 'protocolo', pg_temp.prot('p2-exclusao'), 'user_id', pg_temp.u(2), 'repetido', false,
                     'login_encerrado', false, 'cancelados', 4),
  'a gestão exclui: quatro brindes cancelados; devolve o id para o serviço trocar o e-mail e banir no Auth');
select results_eq(
  $$ select d.status, d.cancelado_motivo,
            (select e.por from public.redemption_events e where e.redemption_id = d.id and e.status = 'cancelado')
       from public.redemptions d
      where d.id in (current_setting('t.d2s')::bigint, current_setting('t.d2a')::bigint, current_setting('t.d2p')::bigint,
                     current_setting('t.d2d')::bigint) $$,
  $$ select 'cancelado', 'Exclusão dos dados pedida pelo participante (' || pg_temp.prot('p2-exclusao') || ').', pg_temp.u(20) from generate_series(1, 4) $$,
  'disponível, solicitado, aprovado e separado são cancelados com motivo fixo e linha do tempo');
select is((select reservado from public.reward_products where id = pg_temp.w1()), current_setting('t.reservado')::integer - 4,
  'o estoque reservado dos quatro brindes volta');
select is((select valor from public.points_ledger where redemption_id = current_setting('t.d2s')::bigint and tipo = 'devolucao_resgate'), 30,
  'o resgate antigo (por pontos) devolve os pontos, como o cancelamento da logística');
select results_eq(
  $$ select d.status, d.endereco_enc, d.endereco_hash, d.telefone_enc, d.correcao_pedida, d.correcao_pedida_em, d.rastreio,
            d.dados_apagados_em = now()
       from public.redemptions d where d.id = current_setting('t.d2e')::bigint $$,
  $$ values ('entregue', null::text, null::text, null::text, null::text, null::timestamptz, 'AB123456789BR', true) $$,
  'do brinde entregue ficam o brinde, a situação, as datas e o rastreio; endereço, celular e texto de correção saem');
select is((select count(*) from public.redemptions where user_id = pg_temp.u(2)
            and (endereco_enc is not null or endereco_hash is not null or telefone_enc is not null or dados_apagados_em is null)), 0::bigint,
  'nenhum resgate do titular guarda endereço ou celular');
select throws_ok(format($$ update public.redemptions set status = 'solicitado' where id = %s $$, current_setting('t.d2e')),
  '23514', null, 'pedido apagado pela LGPD não volta a ficar aberto sem endereço');
select results_eq(
  $$ select nome, cpf_enc, nascimento, telefone_enc, uf, cpf_verificacao, status, anonimizado_em = now(), cpf_hash
       from public.profiles where id = pg_temp.u(2) $$,
  $$ values (null::text, null::text, null::date, null::text, null::text, null::text, 'bloqueado', true, pg_temp.h('cpf-2')) $$,
  'perfil sem nome, CPF cifrado, nascimento, celular e UF; conta bloqueada; anonimizado_em preenchido');
select is((select count(*)::integer from auth.sessions where user_id = pg_temp.u(2)), 0, 'as sessões do titular são encerradas');
select is(jsonb_build_object(
  'livro', (select count(*) from public.points_ledger where user_id = pg_temp.u(2)) - 3,
  'cupons', (select jsonb_agg(access_key order by id) from public.receipts where user_id = pg_temp.u(2)),
  'itens', (select count(*) from public.receipt_items where user_id = pg_temp.u(2)),
  'resgates', (select count(*) from public.redemptions where user_id = pg_temp.u(2)),
  'acessos', (select count(*) from private.access_logs where user_id = pg_temp.u(2))), current_setting('t.antes')::jsonb,
  'ficam o livro-razão (mais as 3 devoluções), os cupons com os itens, os resgates e os registros de acesso (Marco Civil)');
select results_eq(
  $$ select r.status, r.executado_por, r.executado_em = now(), r.login_encerrado_em,
            (select a.dados from public.audit_log a where a.acao = 'lgpd_anonimizado' and a.alerta and a.entidade_id = r.id::text and a.actor = pg_temp.u(20))
       from public.lgpd_requests r where r.id = pg_temp.pid('p2-exclusao') $$,
  $$ values ('executado', pg_temp.u(20), true, null::timestamptz, '{"cancelados": 4}'::jsonb) $$,
  'o pedido fica atendido, o login ainda não foi encerrado, e o alerta leva só quantos brindes saíram');
select is((select count(*) from public.notifications where user_id = pg_temp.u(2)), 0::bigint,
  'os avisos do sino saem com a conta (um trazia o texto de correção) e nenhum aviso novo de brinde cancelado');
select is((select count(*) from auth.one_time_tokens where user_id = pg_temp.u(2)), 0::bigint,
  'os tokens de uso único do Auth (com o e-mail) saem na exclusão');

-- Repetição: nada muda; o serviço recebe o id de novo para refazer o passo do Auth.
select is(pg_temp.anonimizar('g', pg_temp.prot('p2-exclusao')),
  jsonb_build_object('ok', true, 'protocolo', pg_temp.prot('p2-exclusao'), 'user_id', pg_temp.u(2), 'repetido', true,
                     'login_encerrado', false, 'cancelados', 0),
  'excluir de novo o mesmo pedido é idempotente');
select results_eq(
  $$ select (select count(*)::integer from public.audit_log a where a.acao = 'lgpd_anonimizado' and a.entidade_id = pg_temp.pid('p2-exclusao')::text),
            (select count(*)::integer from public.audit_log a where a.acao = 'lgpd_anonimizado_repetido' and a.entidade_id = pg_temp.pid('p2-exclusao')::text) $$,
  $$ values (1, 1) $$, 'a repetição fica registrada à parte e não refaz a exclusão');

-- O fim do login: o banco confere que o serviço trocou o e-mail e baniu.
select throws_ok($$ select public.lgpd_login_encerrado(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.prot('p2-exclusao')) $$, 'P0001',
  'lgpd_login_not_closed', 'sem a troca no Auth, o login não conta como encerrado');
update auth.users set email = 'excluido-' || pg_temp.u(2)::text || '@excluido.invalid', banned_until = now() + interval '1 day'
 where id = pg_temp.u(2);
select throws_ok($$ select public.lgpd_login_encerrado(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.prot('p2-exclusao')) $$, 'P0001',
  'lgpd_login_not_closed', 'ban curto não vale');
update auth.users set banned_until = now() + interval '876000 hours' where id = pg_temp.u(2);
-- Um pedido de recuperação de senha feito antes da troca deixou outro token com o e-mail antigo.
insert into auth.one_time_tokens (id, user_id, token_type, token_hash, relates_to)
values (gen_random_uuid(), pg_temp.u(2), 'recovery_token', 'hash-lgpd-2-b', 'lgpd-2@teste.local');
select is(public.lgpd_login_encerrado(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.prot('p2-exclusao')) - 'login_encerrado_em',
  jsonb_build_object('ok', true, 'protocolo', pg_temp.prot('p2-exclusao'), 'repetido', false),
  'com o e-mail trocado e o ban, o login fica encerrado');
select results_eq(
  $$ select (select i.identity_data ->> 'email' from auth.identities i where i.user_id = pg_temp.u(2)),
            (select u.raw_user_meta_data ->> 'email' from auth.users u where u.id = pg_temp.u(2)),
            (select u.email_change from auth.users u where u.id = pg_temp.u(2)),
            (select count(*) from auth.one_time_tokens t where t.user_id = pg_temp.u(2)),
            (select r.login_encerrado_em = now() from public.lgpd_requests r where r.id = pg_temp.pid('p2-exclusao')) $$,
  $$ values ('excluido-' || pg_temp.u(2)::text || '@excluido.invalid', 'excluido-' || pg_temp.u(2)::text || '@excluido.invalid',
             ''::varchar, 0::bigint, true) $$,
  'o e-mail antigo sai da identidade, do metadado, da troca pendente e dos tokens do Auth');
select is(pg_temp.anonimizar('g', pg_temp.prot('p2-exclusao')) ->> 'login_encerrado', 'true',
  'depois disso, repetir a exclusão diz que o login já foi encerrado (o serviço não chama o Auth de novo)');
select throws_ok($$ select public.lgpd_login_encerrado(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.prot('p6-exclusao')) $$, 'P0001',
  'lgpd_request_not_pending', 'só depois da exclusão');

-- Conta excluída: sem entrar, sem pedido novo e sem liberação de acesso.
insert into s values ('p2b', pg_temp.u(2), tests.sessao(pg_temp.u(2)));
select throws_ok($$ select public.lgpd_request_create(pg_temp.uid('p2b'), pg_temp.sid('p2b'), 'acesso') $$, '42501', 'profile_not_found',
  'conta excluída não abre pedido novo');
select throws_ok($$ select public.notifications_list(pg_temp.uid('p2'), pg_temp.sid('p2'), null, 20) $$, '28000', 'not_authenticated',
  'a sessão de antes da exclusão foi encerrada no banco');
insert into public.lgpd_requests (user_id, tipo) values (pg_temp.u(2), 'acesso');
select throws_ok(
  format($$ select pg_temp.liberar('g', %L) $$, (select protocolo from public.lgpd_requests where user_id = pg_temp.u(2) and tipo = 'acesso')),
  'P0001', 'lgpd_holder_deleted', 'acesso de conta já excluída não é liberado');

-- =====================================================================================================================
-- Responder sem atender
-- =====================================================================================================================
select is(pg_temp.responder('g', pg_temp.prot('p5-exclusao'), 'analise_de_fraude'),
  jsonb_build_object('ok', true, 'protocolo', pg_temp.prot('p5-exclusao'), 'motivo', 'analise_de_fraude'),
  'a gestão responde a exclusão da conta sinalizada com motivo fixo');
select results_eq(
  $$ select r.status, r.resposta_motivo, r.executado_por, r.executado_em = now() from public.lgpd_requests r where r.id = pg_temp.pid('p5-exclusao') $$,
  $$ values ('respondido', 'analise_de_fraude', pg_temp.u(20), true) $$, 'o pedido fica respondido, com o motivo e quem respondeu');
select results_eq(
  $$ select (select n.titulo || ' | ' || n.texto from public.notifications n where n.user_id = pg_temp.u(5) and n.tipo = 'lgpd_respondido'),
            (select e.dados from private.email_saida e where e.user_id = pg_temp.u(5) and e.modelo = 'lgpd_respondido'),
            (select a.dados from public.audit_log a where a.acao = 'lgpd_respondido' and a.alerta and a.entidade_id = pg_temp.pid('p5-exclusao')::text) $$,
  $$ values ('Resposta ao seu pedido | ' || pg_temp.prot('p5-exclusao') || ' · veja a resposta em Regulamento > Seus dados.',
             jsonb_build_object('protocolo', pg_temp.prot('p5-exclusao')), '{"motivo": "analise_de_fraude"}'::jsonb) $$,
  'aviso, e-mail só com o protocolo e alerta com o motivo');
select throws_ok($$ select pg_temp.responder('g', pg_temp.prot('p5-exclusao'), 'obrigacao_legal') $$, 'P0001', 'lgpd_request_not_pending',
  'pedido já respondido não responde de novo');
select throws_ok($$ select pg_temp.anonimizar('g', pg_temp.prot('p5-exclusao')) $$, 'P0001', 'lgpd_request_not_pending',
  'nem é excluído depois de respondido');

-- =====================================================================================================================
-- Lista da gestão, alertas, e-mails e GRANTs
-- =====================================================================================================================
select results_eq(
  $$ select i ->> 'protocolo', i ->> 'status', i ->> 'resposta_motivo', (i ->> 'disponivel_ate') is not null
       from jsonb_array_elements(public.lgpd_requests_list(pg_temp.uid('g'), pg_temp.sid('g'), null, 200) -> 'itens') as i
      where i ->> 'protocolo' in (pg_temp.prot('p1-acesso'), pg_temp.prot('p2-exclusao'), pg_temp.prot('p3-exclusao'), pg_temp.prot('p5-exclusao'))
      order by 1 $$,
  $$ values (pg_temp.prot('p1-acesso'), 'executado', null::text, true), (pg_temp.prot('p2-exclusao'), 'executado', null::text, false),
            (pg_temp.prot('p3-exclusao'), 'pendente', null::text, false), (pg_temp.prot('p5-exclusao'), 'respondido', 'analise_de_fraude', false) $$,
  'a lista mostra a situação, a liberação e o motivo da resposta');
select set_config('t.contas', (public.lgpd_requests_list(pg_temp.uid('g'), pg_temp.sid('g'), null, 1) - 'itens' - 'proximo_antes_de')::text, true);
insert into public.lgpd_requests (user_id, tipo, at) values (pg_temp.u(7), 'acesso', now() - interval '13 days'), (pg_temp.u(7), 'exclusao', now() - interval '20 days');
select is((public.lgpd_requests_list(pg_temp.uid('g'), pg_temp.sid('g'), null, 1) - 'itens' - 'proximo_antes_de'),
  jsonb_build_object('pendentes', (current_setting('t.contas')::jsonb ->> 'pendentes')::integer + 2,
                     'vencendo', (current_setting('t.contas')::jsonb ->> 'vencendo')::integer + 1,
                     'vencidos', (current_setting('t.contas')::jsonb ->> 'vencidos')::integer + 1,
                     'a_concluir', (current_setting('t.contas')::jsonb ->> 'a_concluir')::integer),
  'pendentes, vencendo em até 3 dias e vencidos (contados pela diferença: o banco tem outros pedidos)');
select is((select count(*) from public.audit_log a where a.acao = 'lgpd_pedido_criado' and a.alerta and a.at = now()
             and a.actor in (select pg_temp.u(n) from generate_series(1, 9) as n)), 11::bigint,
  'cada pedido novo vira alerta à gestão');
select ok(array['lgpd_pedido_criado', 'lgpd_liberado', 'lgpd_anonimizado', 'lgpd_respondido'] <@ private.acoes_de_alerta(),
  'as quatro ações do atendimento estão na lista de alertas');
select results_eq(
  $$ select private.audit_chaves('lgpd_anonimizado'), private.audit_chaves('lgpd_respondido'), private.audit_chaves('lgpd_liberado') $$,
  $$ values (array['cancelados'], array['motivo'], array[]::text[]) $$, 'o painel mostra só quantos brindes saíram e o motivo');
select ok(not exists (select 1 from public.audit_log a where a.at = now() and a.acao like 'lgpd_%'
                       and a.dados::text ~* '(beto|ana acesso|cpf|nome|email|telefone|endereco|lgpd-[0-9]+@)'),
  'nenhum registro de auditoria do atendimento leva dado pessoal');
select throws_ok(
  $$ insert into private.email_saida (user_id, modelo, dados) values (pg_temp.u(1), 'lgpd_liberado',
       jsonb_build_object('protocolo', 'LGPD-000001', 'disponivel_ate', '2026-12-01', 'email', 'lgpd-1@teste.local')) $$,
  '23514', null, 'a fila recusa chave a mais no e-mail da liberação');
select throws_ok(
  $$ insert into private.email_saida (user_id, modelo, dados) values (pg_temp.u(1), 'lgpd_respondido', '{"protocolo": "BALY-2026-000001"}') $$,
  '23514', null, 'a fila recusa protocolo fora da forma');

-- O titular lê a situação, o prazo e o motivo; não lê quem atendeu nem o fim do login.
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(5), 'role', 'authenticated', 'session_id', pg_temp.sid('p5'))::text, true);
set local role authenticated;
select results_eq(
  $$ select tipo, status, resposta_motivo, disponivel_ate is not null from public.lgpd_requests order by tipo $$,
  $$ values ('acesso', 'executado', null::text, true), ('exclusao', 'respondido', 'analise_de_fraude', false) $$,
  'o titular vê os próprios pedidos com a liberação e o motivo da resposta');
select throws_ok($$ select login_encerrado_em from public.lgpd_requests $$, '42501', null, 'o titular não lê o fim do login');
reset role;

-- =====================================================================================================================
-- Pela API, ninguém chama o atendimento
-- =====================================================================================================================
select is_empty(
  $$ select p.proname from pg_proc p
      where p.pronamespace = 'public'::regnamespace
        and p.proname in ('lgpd_anonymize', 'lgpd_liberar', 'lgpd_meus_dados', 'lgpd_login_encerrado', 'lgpd_responder', 'lgpd_request_detail')
        and (has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('anon', p.oid, 'EXECUTE')
             or not has_function_privilege('service_role', p.oid, 'EXECUTE')
             or not p.prosecdef or not coalesce(p.proconfig, '{}') @> array['search_path=""']) $$,
  'atendimento LGPD: security definer, search_path vazio, só service_role executa');
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(20), 'role', 'authenticated', 'session_id', pg_temp.sid('g'), 'aal', 'aal2')::text, true);
set local role authenticated;
select throws_ok($$ select public.lgpd_anonymize('78000000-0000-4000-8000-000000000020', gen_random_uuid(), 'LGPD-000001') $$,
  '42501', null, 'nem a gestão com aal2 chama lgpd_anonymize direto pela API');
select throws_ok($$ select public.lgpd_meus_dados('78000000-0000-4000-8000-000000000001', gen_random_uuid(), 'LGPD-000001') $$,
  '42501', null, 'ninguém chama lgpd_meus_dados direto pela API');
reset role;

select * from finish();
rollback;
