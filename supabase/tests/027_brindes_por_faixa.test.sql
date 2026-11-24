-- brindes_por_faixa (S-09, frente R2; regulamento 2.4, 6.6, 6.9, 8, 9 e 10): teto de 200 pontos no crédito, concessão
-- automática por faixa (cumulativa, uma por faixa, sem débito, sem recusa por estoque, retroativa ao ativar), o pedido
-- de resgate desligado, o endereço no perfil, as leituras pelas faixas, o prazo de postagem na logística, o
-- administrador e os CPFs impedidos, e o endereço na LGPD.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou. As faixas
-- ativas do banco são desativadas dentro da transação (desfeita no fim) para só as deste arquivo valerem.
begin;
create extension if not exists pgtap with schema extensions;
select plan(116);

-- ---------------------------------------------------------------------------------------------------------------------
-- Montagem
-- ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('76000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('brindes-faixa:' || p, 'sha256'), 'hex');
$$;
-- Cifras fictícias no formato do `cripto/` (v1:iv:cifra:tag), sem endereço dentro.
create function pg_temp.cifra(p text) returns text language sql immutable as $$
  select 'v1:aXY=:' || encode(convert_to(p, 'UTF8'), 'base64') || ':dGFn';
$$;

update public.reward_products set ativo = false where ativo;

-- Participantes: P1 sem endereço, P2 com endereço, P3 perto do teto (190), P4 perto do teto (195, correção), PB
-- bloqueado, R1 a R3 com 90.000 pontos (retroativa), RX sinalizado e RI impedido (também com 90.000), PZ e PW (LGPD).
-- Equipe: A1 e A2 auditores, ADM auditor administrador, G gestão, L logística, GA gestão com `adm` (não vale).
insert into auth.users (id, email)
select pg_temp.u(n), 'faixa-' || n || '@teste.local'
  from unnest(array[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 20, 21, 22, 23, 24, 25]) as n;
insert into private.staff_impedidos (cpf_hash, origem) values (pg_temp.h('cpf-ri'), 'teste');
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, status, origem)
select pg_temp.u(x.n), x.nome, pg_temp.h('cpf-' || x.c), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', x.st, 'teste'
  from (values (1, 'Paula Faixa', 'p1', 'ativo'), (2, 'Pedro Faixa', 'p2', 'ativo'), (3, 'Tina Teto', 'p3', 'ativo'),
               (4, 'Caio Corrige', 'p4', 'ativo'), (5, 'Bia Bloqueada', 'pb', 'bloqueado'), (6, 'Rui Um', 'r1', 'ativo'),
               (7, 'Rui Dois', 'r2', 'ativo'), (8, 'Rui Três', 'r3', 'ativo'), (9, 'Rex Sinalizado', 'rx', 'sinalizado'),
               (10, 'Ivo Impedido', 'ri', 'ativo'), (11, 'Zeca Lgpd', 'pz', 'ativo'), (12, 'Wanda Lgpd', 'pw', 'ativo'))
       as x (n, nome, c, st);
insert into public.admin_roles (user_id, papel, nome, origem, ativado_em, adm) values
  (pg_temp.u(20), 'auditor', 'Ana Faixa', 'teste', now(), false),
  (pg_temp.u(21), 'auditor', 'Beto Faixa', 'teste', now(), false),
  (pg_temp.u(22), 'auditor', 'Ada Administradora', 'teste', now(), true),
  (pg_temp.u(23), 'gestao', 'Gil Faixa', 'teste', now(), false),
  (pg_temp.u(24), 'logistica', 'Lia Faixa', 'teste', now(), false),
  (pg_temp.u(25), 'gestao', 'Gabi Gestão Adm', 'teste', now(), true);
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s select 'p' || n, pg_temp.u(n), tests.sessao(pg_temp.u(n)) from generate_series(1, 12) as n;
insert into s values
  ('a1', pg_temp.u(20), tests.sessao(pg_temp.u(20), 'aal2', interval '0', true)),
  ('a2', pg_temp.u(21), tests.sessao(pg_temp.u(21), 'aal2', interval '0', true)),
  ('adm', pg_temp.u(22), tests.sessao(pg_temp.u(22), 'aal2', interval '0', true)),
  ('adm_aal1', pg_temp.u(22), tests.sessao(pg_temp.u(22), 'aal1', interval '0', false)),
  ('g', pg_temp.u(23), tests.sessao(pg_temp.u(23), 'aal2', interval '0', true)),
  ('l', pg_temp.u(24), tests.sessao(pg_temp.u(24), 'aal2', interval '0', true)),
  ('ga', pg_temp.u(25), tests.sessao(pg_temp.u(25), 'aal2', interval '0', true));
create function pg_temp.uid(p text) returns uuid language sql as $$ select s.uid from s where s.nome = p $$;
create function pg_temp.sid(p text) returns uuid language sql as $$ select s.sid from s where s.nome = p $$;

-- Pontos já creditados (direto no livro-razão, como um cupom aprovado antes desta migração).
create temp sequence chaves;
create function pg_temp.credito(p_dono integer, p_pontos integer) returns void language plpgsql as $$
declare
  v_n  bigint := nextval('chaves');
  v_id bigint;
begin
  insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, status, pontos_declarados,
                               pontos_aprovados, reviewed_at)
  values (pg_temp.u(p_dono), lpad(v_n::text, 44, '6'), '12345678000190', 'SP', '2611', '001', lpad(v_n::text, 9, '0'),
          'aprovado', p_pontos, p_pontos, now())
  returning id into v_id;
  insert into public.points_ledger (user_id, tipo, valor, receipt_id) values (pg_temp.u(p_dono), 'credito_cupom', p_pontos, v_id);
end $$;
select pg_temp.credito(3, 190), pg_temp.credito(4, 195);
select pg_temp.credito(n, 90000) from unnest(array[6, 7, 8, 9, 10]) as n;

-- Cupom em análise com item, foto e upload processado (como na 013); devolve o id.
create function pg_temp.cupom(p_dono integer, p_qtd integer, p_unit integer) returns bigint language plpgsql as $$
declare
  v_n    bigint := nextval('chaves');
  v_id   bigint;
  v_foto bigint;
  v_up   uuid := gen_random_uuid();
  v_path text := pg_temp.u(p_dono)::text || '/' || v_up::text || '.jpg';
begin
  insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, pontos_declarados)
  values (pg_temp.u(p_dono), lpad(v_n::text, 44, '6'), '12345678000190', 'SP', '2611', '001', lpad(v_n::text, 9, '0'),
          p_qtd * p_unit)
  returning id into v_id;
  insert into public.receipt_items (receipt_id, user_id, sku, qtd, pontos_unit) values (v_id, pg_temp.u(p_dono), 'trad', p_qtd, p_unit);
  insert into private.receipt_photos (receipt_id, user_id, path, ordem, bytes, largura, altura, sha256)
  values (v_id, pg_temp.u(p_dono), v_path, 1, 1000, 100, 100, repeat('a', 64))
  returning id into v_foto;
  insert into private.uploads_emitidos (id, user_id, path, status, photo_id, ip_hash, expira_em, processado_em)
  values (v_up, pg_temp.u(p_dono), v_path, 'processado', v_foto, repeat('e', 64), now(), now());
  return v_id;
end $$;
-- Aprovar (ou corrigir) pelo caminho do auditor: abrir por protocolo, ver a foto e decidir.
create function pg_temp.aprovar(p text, p_id bigint, p_decisao text default 'aprovar', p_itens jsonb default null)
returns jsonb language plpgsql as $$
begin
  perform public.claim_receipt(pg_temp.uid(p), pg_temp.sid(p), p_id, 'conferência do teste de faixas');
  perform public.receipt_photo_view(pg_temp.uid(p), pg_temp.sid(p), p_id,
                                    (select up.id from private.uploads_emitidos up join private.receipt_photos f on f.id = up.photo_id
                                      where f.receipt_id = p_id));
  return public.review_receipt(pg_temp.uid(p), pg_temp.sid(p), p_id, p_decisao, null, p_itens, null);
end $$;

-- Faixas: T30 (1 unidade), T45 (5), T60 inativa, T90000 inativa (retroativa; ninguém do banco chega lá).
insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, ativo) values
  ('Faixa T30', 30, 'Ioiô de teste', 10, 1, true), ('Faixa T45', 45, 'Kit de teste', 50, 5, true),
  ('Faixa T60', 60, 'Ioiô de teste', 10, 5, false), ('Faixa T90000', 90000, 'Kit grande', 99, 10, false);
create function pg_temp.w(p text) returns bigint language sql as $$ select id from public.reward_products where nome = 'Faixa ' || p $$;
-- Concessão do participante na faixa (a última).
create function pg_temp.brinde(p text, p_w text) returns public.redemptions language sql as $$
  select d.* from public.redemptions d where d.user_id = pg_temp.uid(p) and d.reward_product_id = pg_temp.w(p_w)
   order by d.id desc limit 1;
$$;

-- =====================================================================================================================
-- Esquema e parâmetros
-- =====================================================================================================================
select results_eq(
  $$ select chave::text, valor, so_migracao from public.settings
      where chave in ('max_pontos_cpf', 'prazo_postagem_dias', 'faixas_lote') order by 1 $$,
  $$ values ('faixas_lote', '100'::jsonb, true), ('max_pontos_cpf', '200'::jsonb, true), ('prazo_postagem_dias', '30'::jsonb, true) $$,
  'parâmetros: teto de 200 pontos por CPF, postagem em 30 dias, lote de 100 desde a faixas_so_adm (só migração)');
select has_column('public', 'receipts', 'pontos_creditados', 'o cupom guarda o crédito de fato');
select has_column('public', 'profiles', 'endereco_enc', 'o perfil guarda o endereço cifrado');
select has_column('public', 'admin_roles', 'adm', 'admin_roles.adm existe');
select results_eq(
  $$ select i.indisunique, pg_get_expr(i.indpred, i.indrelid) ~ 'origem = ''faixa''' and pg_get_expr(i.indpred, i.indrelid) ~ 'cancelado'
       from pg_index i where i.indexrelid = 'public.redemptions_faixa_unica'::regclass $$,
  $$ values (true, true) $$, 'índice único parcial: uma concessão por (participante, faixa) não cancelada');

-- =====================================================================================================================
-- Concessão automática na aprovação (8.1 a 8.9)
-- =====================================================================================================================
select is(public.set_profile_address(pg_temp.uid('p2'), pg_temp.sid('p2'), pg_temp.cifra('end-p2'), pg_temp.h('end-p2')) - 'atualizado_em',
  '{"ok": true, "brindes_liberados": 0, "brindes_atualizados": 0, "brindes_com_a_logistica": 0}'::jsonb,
  'P2 cadastra o endereço antes de ter brinde');

select set_config('t.c1', pg_temp.cupom(1, 1, 50)::text, true);
select is(pg_temp.aprovar('a1', current_setting('t.c1')::bigint),
  jsonb_build_object('ok', true, 'id', current_setting('t.c1')::bigint, 'status', 'aprovado', 'pontos_creditados', 50, 'corrigido', false),
  'P1 aprovado com 50 pontos: a resposta da decisão não muda de forma');
select results_eq(
  $$ select w.nome, d.origem, d.status, d.pontos, d.entrega, d.endereco_enc is null, d.prazo_postagem_ate is null, d.confirmado_em is null
       from public.redemptions d join public.reward_products w on w.id = d.reward_product_id
      where d.user_id = pg_temp.u(1) order by w.faixa_pontos $$,
  $$ values ('Faixa T30', 'faixa', 'disponivel', 30, 'casa', true, true, true),
            ('Faixa T45', 'faixa', 'disponivel', 45, 'casa', true, true, true) $$,
  'as duas faixas cruzadas de uma vez viram concessões (cumulativas) aguardando, sem endereço nem prazo enquanto o perfil não tem endereço e celular (regulamento_vs3)');
select results_eq(
  $$ select b.saldo, b.acumulado, b.resgatado,
            (select count(*)::integer from public.points_ledger l where l.user_id = b.user_id and l.tipo = 'debito_resgate')
       from public.balances b where b.user_id = pg_temp.u(1) $$,
  $$ values (50, 50, 0, 0) $$, 'sem débito: o saldo continua igual ao acumulado');
select results_eq(
  $$ select r.pontos_aprovados, r.pontos_creditados from public.receipts r where r.id = current_setting('t.c1')::bigint $$,
  $$ values (50, 50) $$, 'abaixo do teto, o cupom credita tudo');
select results_eq(
  $$ select w.nome, w.reservado, w.disponivel from public.reward_products w where w.nome in ('Faixa T30', 'Faixa T45') order by 1 $$,
  $$ values ('Faixa T30', 1, 0), ('Faixa T45', 1, 4) $$, 'cada concessão reserva uma unidade (controle interno)');
select results_eq(
  $$ select (select count(*)::integer from public.notifications n where n.user_id = pg_temp.u(1) and n.tipo = 'brinde_concedido'),
            (select count(*)::integer from public.audit_log a where a.acao = 'brinde_concedido' and a.actor = pg_temp.u(20) and a.at = now()),
            (select count(*)::integer from public.redemption_events e join public.redemptions d on d.id = e.redemption_id
              where d.user_id = pg_temp.u(1) and e.status = 'disponivel' and e.por = pg_temp.u(20)) $$,
  $$ values (2, 2, 2) $$, 'um aviso, uma auditoria e um evento por concessão');
select ok((select texto from public.notifications n where n.user_id = pg_temp.u(1) and n.tipo = 'brinde_concedido' order by id limit 1)
            ~ 'Cadastre endereço e celular no Perfil', 'o aviso pede endereço e celular no Perfil (regulamento_vs3: sem confirmação)');
select is((select dados from public.audit_log a where a.acao = 'cupom_aprovado' and a.entidade_id = current_setting('t.c1')),
  '{"pontos": 50, "creditados": 50, "brindes": 2, "risco": 0, "pagina": null, "corrigido": false}'::jsonb,
  'a auditoria da aprovação traz o crédito e as concessões');

-- P2 (com endereço) cruza a faixa de 30, que já não tem unidade: o brinde é devido mesmo assim (8.2.1).
select set_config('t.c2', pg_temp.cupom(2, 1, 35)::text, true);
select is(pg_temp.aprovar('a2', current_setting('t.c2')::bigint) ->> 'pontos_creditados', '35', 'P2 aprovado com 35 pontos');
select results_eq(
  $$ select d.status, d.endereco_enc, d.endereco_hash from public.redemptions d
      where d.user_id = pg_temp.u(2) and d.reward_product_id = pg_temp.w('T30') $$,
  $$ values ('disponivel', null::text, null::text) $$,
  'com endereço e sem celular no perfil, a concessão nasce aguardando (regulamento_vs3: precisa dos dois)');
select is((select count(*)::integer from public.redemptions d where d.user_id = pg_temp.u(2)), 1, 'P2 (35 pontos) não recebe a faixa de 45');
select results_eq(
  $$ select w.disponivel, (select count(*)::integer from public.audit_log a
                             where a.acao = 'estoque_insuficiente' and a.entidade_id = w.id::text and a.alerta)
       from public.reward_products w where w.id = pg_temp.w('T30') $$,
  $$ values (-1, 1) $$, 'sem unidade, a concessão sai e a gestão recebe o alerta de estoque insuficiente');

select set_config('t.c3', pg_temp.cupom(1, 1, 20)::text, true);
select pg_temp.aprovar('a1', current_setting('t.c3')::bigint);
select is((select count(*)::integer from public.redemptions d where d.user_id = pg_temp.u(1)), 2,
  'P1 com 70 pontos: nenhuma faixa repetida e a inativa (60) não concede');
select throws_ok(
  $$ insert into public.redemptions (user_id, reward_product_id, pontos, status, entrega, idempotency_key, origem)
     values (pg_temp.u(1), pg_temp.w('T45'), 45, 'disponivel', 'casa', gen_random_uuid(), 'faixa') $$,
  '23505', null, 'o índice único barra a segunda concessão da mesma faixa');

-- Cancelamento da concessão: sem pontos a devolver; a cancelada não volta sozinha na aprovação seguinte.
create function pg_temp.cancelar(p_id bigint) returns jsonb language sql as $$
  select public.cancel_redemption(pg_temp.uid('l'), pg_temp.sid('l'), p_id, 'concessão cancelada pelo teste');
$$;
select set_config('t.b1_30', (pg_temp.brinde('p1', 'T30')).id::text, true);
select is(pg_temp.cancelar(current_setting('t.b1_30')::bigint),
  jsonb_build_object('ok', true, 'id', current_setting('t.b1_30')::bigint, 'status', 'cancelado', 'pontos_devolvidos', 0),
  'a logística cancela a concessão ainda disponível: nenhum ponto a devolver');
select results_eq(
  $$ select (select count(*)::integer from public.points_ledger l where l.user_id = pg_temp.u(1) and l.tipo = 'devolucao_resgate'),
            (select reservado from public.reward_products where id = pg_temp.w('T30')),
            (select titulo from public.notifications n where n.user_id = pg_temp.u(1) and n.tipo = 'resgate_cancelado') $$,
  $$ values (0, 1, 'Seu brinde foi cancelado') $$, 'sem lançamento no livro-razão, a unidade volta e o aviso fala do brinde');
select set_config('t.c4', pg_temp.cupom(1, 1, 5)::text, true);
select pg_temp.aprovar('a1', current_setting('t.c4')::bigint);
select is((select count(*)::integer from public.redemptions d where d.user_id = pg_temp.u(1) and d.reward_product_id = pg_temp.w('T30')),
  1, 'a concessão cancelada não é refeita pela aprovação seguinte');

-- =====================================================================================================================
-- Resgate pedido desligado (8.1)
-- =====================================================================================================================
select throws_ok($$ select public.redeem(pg_temp.uid('p1'), pg_temp.sid('p1'), pg_temp.w('T45'), gen_random_uuid(),
                                         pg_temp.cifra('x'), pg_temp.h('x')) $$,
  'P0001', 'resgate_desativado', 'redeem recusa sempre: não há pedido de resgate');
select throws_ok($$ select public.redeem(pg_temp.uid('p1'), pg_temp.sid('p2'), pg_temp.w('T45'), gen_random_uuid(), null, null) $$,
  '28000', 'not_authenticated', 'redeem ainda confere a sessão antes');

-- =====================================================================================================================
-- Endereço no perfil (9.6)
-- =====================================================================================================================
select throws_ok($$ select public.set_profile_address(pg_temp.uid('p1'), pg_temp.sid('p2'), pg_temp.cifra('a'), pg_temp.h('a')) $$,
  '28000', 'not_authenticated', 'endereço com a sessão de outra pessoa');
select throws_ok($$ select public.set_profile_address(pg_temp.uid('p1'), pg_temp.sid('p1'), null, null) $$,
  '22023', 'address_required', 'sem endereço');
select throws_ok($$ select public.set_profile_address(pg_temp.uid('p1'), pg_temp.sid('p1'), 'Rua X, 10', pg_temp.h('a')) $$,
  '22023', 'invalid_input', 'endereço em claro (sem a cifra do servidor)');
select throws_ok($$ select public.set_profile_address(pg_temp.uid('p5'), pg_temp.sid('p5'), pg_temp.cifra('b'), pg_temp.h('b')) $$,
  '42501', 'account_blocked', 'conta bloqueada não grava endereço');
select is(public.set_profile_address(pg_temp.uid('p1'), pg_temp.sid('p1'), pg_temp.cifra('end-p1-a'), pg_temp.h('end-p1-a')) - 'atualizado_em',
  '{"ok": true, "brindes_liberados": 0, "brindes_atualizados": 0, "brindes_com_a_logistica": 0}'::jsonb,
  'P1 cadastra o endereço: sem celular no perfil, nada é liberado (regulamento_vs3)');
select results_eq(
  $$ select (pg_temp.brinde('p1', 'T45')).status, (pg_temp.brinde('p1', 'T45')).endereco_enc, (pg_temp.brinde('p1', 'T30')).status $$,
  $$ values ('disponivel', null::text, 'cancelado') $$,
  'só o endereço não libera nem endereça a concessão');
-- Com o celular, o perfil fica completo e o brinde é liberado (regulamento_vs3; mais casos em 042_regulamento_vs3).
select is(public.set_profile_data(pg_temp.uid('p1'), pg_temp.sid('p1'), 'Paula Faixa', '1990-01-15', 'v1:Y2Vs:Y2VsdWxhcg==:dGFn', 'SP') ->> 'brindes_liberados',
  '1', 'P1 cadastra o celular: o brinde da faixa de 45 vai para a conferência com o endereço do perfil');
select results_eq(
  $$ select (pg_temp.brinde('p1', 'T45')).status, (pg_temp.brinde('p1', 'T45')).endereco_enc, (pg_temp.brinde('p1', 'T45')).endereco_hash,
            (pg_temp.brinde('p1', 'T45')).prazo_postagem_ate = now() + interval '30 days' $$,
  $$ values ('solicitado', pg_temp.cifra('end-p1-a'), pg_temp.h('end-p1-a'), true) $$,
  'a concessão liberada passa a solicitada, com a cifra e o hash do perfil e a postagem em 30 dias da liberação (9.2)');
select results_eq(
  $$ select e.status, e.por from public.redemption_events e where e.redemption_id = (pg_temp.brinde('p1', 'T45')).id order by e.id $$,
  $$ values ('disponivel', pg_temp.u(20)), ('solicitado', pg_temp.u(1)) $$,
  'a linha do tempo ganha o "solicitado" do participante');
select results_eq(
  $$ select p.endereco_enc, p.endereco_hash, p.endereco_em = now() from public.profiles p where p.id = pg_temp.u(1) $$,
  $$ values (pg_temp.cifra('end-p1-a'), pg_temp.h('end-p1-a'), true) $$, 'o perfil guarda a cifra, o hash e a data');
select is((select dados from public.audit_log a where a.acao = 'endereco_definido' and a.actor = pg_temp.u(1)),
  '{"brindes_atualizados": 0, "brindes_liberados": 0}'::jsonb,
  'auditoria sem o endereço (perfil_editavel e regulamento_vs3: só quantos brindes mudaram e foram liberados)');
select is(public.profile_address(pg_temp.uid('p1'), pg_temp.sid('p1')),
  jsonb_build_object('endereco_enc', pg_temp.cifra('end-p1-a'), 'atualizado_em', now()), 'conta endereco: a cifra só para o serviço');
select is(public.profile_address(pg_temp.uid('p3'), pg_temp.sid('p3')),
  '{"endereco_enc": null, "atualizado_em": null}'::jsonb, 'sem endereço cadastrado: nulo');
select throws_ok($$ select public.profile_address(pg_temp.uid('p1'), pg_temp.sid('p2')) $$, '28000', 'not_authenticated',
  'ler o endereço com a sessão de outra pessoa');

-- Trocar o endereço do perfil: o brinde já com a logística não muda; o confirmado e ainda em conferência (`solicitado`)
-- recebe o endereço novo (perfil_editavel, S-11, decisão de 13/11; mais casos em 041_perfil_editavel).
-- D30 (regulamento_vs3): o auditor abre o pedido antes de conferir.
select public.redemption_review_detail(pg_temp.uid('a1'), pg_temp.sid('a1'), (pg_temp.brinde('p1', 'T45')).id);
select is(public.release_redemption(pg_temp.uid('a1'), pg_temp.sid('a1'), (pg_temp.brinde('p1', 'T45')).id) ->> 'status', 'aprovado',
  'a logística confere a concessão (solicitado → aprovado)');
select is(public.set_profile_address(pg_temp.uid('p1'), pg_temp.sid('p1'), pg_temp.cifra('end-p1-b'), pg_temp.h('end-p1-b')) - 'atualizado_em',
  '{"ok": true, "brindes_liberados": 0, "brindes_atualizados": 0, "brindes_com_a_logistica": 1}'::jsonb,
  'P1 troca o endereço: o brinde aprovado conta como já com a logística');
select is((pg_temp.brinde('p1', 'T45')).endereco_enc, pg_temp.cifra('end-p1-a'), 'a concessão aprovada fica com o endereço de antes');
select is(public.set_profile_data(pg_temp.uid('p2'), pg_temp.sid('p2'), 'Pedro Faixa', '1990-01-15', 'v1:Y2Vs:Y2VsdWxhcg==:dGFn', 'SP') ->> 'brindes_liberados',
  '1', 'P2 cadastra o celular: o brinde é liberado com o endereço do perfil');
select is(public.set_profile_address(pg_temp.uid('p2'), pg_temp.sid('p2'), pg_temp.cifra('end-p2-b'), pg_temp.h('end-p2-b')) ->> 'brindes_atualizados',
  '1', 'P2 troca o endereço do perfil depois da liberação, antes da conferência');
select is((pg_temp.brinde('p2', 'T30')).endereco_enc, pg_temp.cifra('end-p2-b'),
  'o brinde liberado e ainda em conferência recebe o endereço novo (S-11)');

-- =====================================================================================================================
-- Teto de 200 pontos por CPF no crédito (6.6, 6.9)
-- =====================================================================================================================
select set_config('t.t1', pg_temp.cupom(3, 1, 8)::text, true);
select set_config('t.t2', pg_temp.cupom(3, 1, 8)::text, true);
select set_config('t.t3', pg_temp.cupom(3, 1, 4)::text, true);
select is(pg_temp.aprovar('a1', current_setting('t.t1')::bigint) ->> 'pontos_creditados', '8', 'P3 (190) recebe 8: fica em 198');
select is((select count(*)::integer from public.redemptions d where d.user_id = pg_temp.u(3) and d.origem = 'faixa'), 2,
  'a primeira aprovação depois da migração concede as faixas que P3 já tinha passado (30 e 45)');
select is(pg_temp.aprovar('a2', current_setting('t.t2')::bigint),
  jsonb_build_object('ok', true, 'id', current_setting('t.t2')::bigint, 'status', 'aprovado', 'pontos_creditados', 2, 'corrigido', false),
  'cupom de 8 com 198 acumulados: só 2 são creditados');
select results_eq(
  $$ select r.pontos_aprovados, r.pontos_creditados, (select l.valor from public.points_ledger l where l.receipt_id = r.id)
       from public.receipts r where r.id = current_setting('t.t2')::bigint $$,
  $$ values (8, 2, 2) $$, 'o cupom registra os 8 aprovados e os 2 creditados; o livro-razão leva só os 2');
select ok((select n.texto from public.notifications n where n.user_id = pg_temp.u(3) and n.tipo = 'cupom_aprovado'
            and n.texto like 'Cupom C-' || current_setting('t.t2') || '%') ~ 'Creditados 2 de 8 pontos \(limite de 200',
  'o aviso explica o limite');
select is(pg_temp.aprovar('a1', current_setting('t.t3')::bigint) ->> 'pontos_creditados', '0', 'no teto, o cupom é aprovado com 0 creditado');
select results_eq(
  $$ select r.status, r.pontos_creditados, (select count(*)::integer from public.points_ledger l where l.receipt_id = r.id),
            (select b.acumulado from public.balances b where b.user_id = r.user_id)
       from public.receipts r where r.id = current_setting('t.t3')::bigint $$,
  $$ values ('aprovado', 0, 0, 200) $$, 'sem lançamento no livro-razão; o acumulado para em 200');
select set_config('t.t4', pg_temp.cupom(4, 3, 3)::text, true);
select is(pg_temp.aprovar('a2', current_setting('t.t4')::bigint, 'corrigir', '[{"sku": "trad", "qtd_aprovada": 2}]'),
  jsonb_build_object('ok', true, 'id', current_setting('t.t4')::bigint, 'status', 'aprovado', 'pontos_creditados', 5, 'corrigido', true),
  'correção (9 → 6) com 195 acumulados: 5 creditados');
select results_eq(
  $$ select r.pontos_aprovados, r.pontos_creditados, r.corrigido from public.receipts r where r.id = current_setting('t.t4')::bigint $$,
  $$ values (6, 5, true) $$, 'a correção também respeita o teto');
select is((public.account_summary(pg_temp.uid('p3'), pg_temp.sid('p3')) ->> 'saldo')::integer, 200, 'conta resumo: o acumulado até o teto');

-- =====================================================================================================================
-- Faixa ativada depois: concessão retroativa, em lote (8.2.1)
-- =====================================================================================================================
update public.settings set valor = '2' where chave = 'faixas_lote';
create function pg_temp.ativar(p text, p_ativo boolean default true) returns jsonb language sql as $$
  select public.set_reward_active(pg_temp.uid(p), pg_temp.sid(p), pg_temp.w('T90000'), p_ativo);
$$;
select throws_ok($$ select pg_temp.ativar('l') $$, '42501', 'forbidden', 'a logística não ativa faixa');
select is(pg_temp.ativar('adm'),
  jsonb_build_object('ok', true, 'id', pg_temp.w('T90000'), 'ativo', true, 'retroativos', '{"concedidos": 2, "restantes": 1}'::jsonb),
  'ativar concede retroativamente em lote: 2 de 3 (lote de 2), 1 fica para a próxima chamada');
select results_eq(
  $$ select n, (select count(*)::integer from public.redemptions d
                 where d.user_id = pg_temp.u(n) and d.reward_product_id = pg_temp.w('T90000') and d.status = 'disponivel')
       from unnest(array[6, 7, 8, 9, 10]) as n order by n $$,
  $$ values (6, 1), (7, 1), (8, 0), (9, 0), (10, 0) $$, 'R1 e R2 recebem; R3 no próximo lote; sinalizado e impedido ficam de fora');
select is(pg_temp.ativar('adm') -> 'retroativos', '{"concedidos": 1, "restantes": 0}'::jsonb, 'a segunda chamada conclui o lote');
select is(pg_temp.ativar('adm') -> 'retroativos', '{"concedidos": 0, "restantes": 0}'::jsonb, 'a terceira não concede nada');
select results_eq(
  $$ select w.reservado,
            (select count(*)::integer from public.audit_log a where a.acao = 'faixa_retroativa' and a.entidade_id = w.id::text),
            (select count(*)::integer from public.audit_log a where a.acao = 'premio_ativado' and a.entidade_id = w.id::text and a.alerta)
       from public.reward_products w where w.id = pg_temp.w('T90000') $$,
  $$ values (3, 2, 1) $$, '3 unidades reservadas, 2 auditorias de concessão retroativa e um alerta de ativação');
select is(pg_temp.ativar('adm', false) - 'id', '{"ok": true, "ativo": false, "retroativos": {"concedidos": 0, "restantes": 0}}'::jsonb,
  'desativar não concede nada');
select is((select count(*)::integer from public.redemptions d where d.reward_product_id = pg_temp.w('T90000') and d.status <> 'cancelado'),
  3, 'as concessões feitas continuam depois da desativação (direito adquirido)');
select throws_ok($$ select public.update_reward(pg_temp.uid('adm'), pg_temp.sid('adm'), pg_temp.w('T45'), null, 50, null, null, null) $$,
  'P0001', 'reward_active', 'faixa ativa não muda de pontos');
select throws_ok($$ select public.update_reward(pg_temp.uid('adm'), pg_temp.sid('adm'), pg_temp.w('T90000'), null, 80000, null, null, null) $$,
  'P0001', 'reward_in_use', 'faixa com concessão não muda de pontos');
select is(public.update_reward(pg_temp.uid('adm'), pg_temp.sid('adm'), pg_temp.w('T60'), null, 61, null, null, null) ->> 'ok', 'true',
  'faixa inativa e nunca usada muda de pontos');

-- =====================================================================================================================
-- Logística: prazo de postagem, atraso e o filtro de quem espera o endereço (9.2)
-- =====================================================================================================================
create function pg_temp.lista(p_status text, p_protocolo text default null) returns jsonb language sql as $$
  select public.redemptions_for_logistics(pg_temp.uid('l'), pg_temp.sid('l'), p_status, p_protocolo, null, 200);
$$;
select set_config('t.r1', (pg_temp.brinde('p6', 'T90000')).protocolo, true);
select throws_ok($$ select pg_temp.lista('disponivel') $$, '22023', 'invalid_input',
  'disponivel não é estado da logística (resgate_confirmado): o filtro é recusado');
select is(pg_temp.lista(null, current_setting('t.r1')) -> 'itens', '[]'::jsonb,
  'a concessão ainda não confirmada não entra na fila da logística');
-- auditoria_resgates: a logística só vê o que o auditor aprovou. perfil_editavel (S-11): P2 trocou o endereço do
-- pedido em conferência, e o auditor só confirma depois de abrir o pedido com o endereço novo.
select public.redemption_review_detail(pg_temp.uid('a1'), pg_temp.sid('a1'), (pg_temp.brinde('p2', 'T30')).id);
select public.release_redemption(pg_temp.uid('a1'), pg_temp.sid('a1'), (pg_temp.brinde('p2', 'T30')).id);
select results_eq(
  $$ select x ->> 'origem', x ->> 'prazo_postagem_ate' is not null, (x ->> 'atrasado')::boolean
       from jsonb_array_elements(pg_temp.lista(null, (pg_temp.brinde('p2', 'T30')).protocolo) -> 'itens') as x $$,
  $$ values ('faixa', true, false) $$, 'cada item traz a origem, o prazo de postagem e se está atrasado');
update public.redemptions set prazo_postagem_ate = now() - interval '1 day' where id = (pg_temp.brinde('p2', 'T30')).id;
select results_eq(
  $$ select (x ->> 'atrasado')::boolean
       from jsonb_array_elements(pg_temp.lista(null, (pg_temp.brinde('p2', 'T30')).protocolo) -> 'itens') as x $$,
  $$ values (true) $$, 'prazo vencido no resgate confirmado: atrasado');
select is(private.postagem_atrasada('disponivel', null), false, 'a concessão disponível não atrasa (o prazo conta da confirmação)');
select throws_ok($$ select public.redemption_detail_logistics(pg_temp.uid('l'), pg_temp.sid('l'), (pg_temp.brinde('p6', 'T90000')).id, null, 20) $$,
  'P0002', 'redemption_not_found', 'o detalhe da concessão não confirmada não existe para a logística');
select throws_ok($$ select public.release_redemption(pg_temp.uid('a1'), pg_temp.sid('a1'), (pg_temp.brinde('p6', 'T90000')).id) $$,
  'P0001', 'not_in_review', 'sem confirmação, o auditor não confere');

-- =====================================================================================================================
-- Leituras do participante pelas faixas
-- =====================================================================================================================
select set_config('t.cartela', public.cartela(pg_temp.uid('p1'), pg_temp.sid('p1'))::text, true);
select is((select array_agg(k order by k) from jsonb_object_keys(current_setting('t.cartela')::jsonb) as k),
  array['acumulado', 'atividade', 'em_analise', 'faixas', 'pontos_perdidos', 'proxima_faixa', 'teto'],
  'cartela: acumulado, teto, perdidos, em análise, faixas, próxima e atividade (sem disponível nem usados)');
select results_eq(
  $$ select (c ->> 'acumulado')::integer, (c ->> 'teto')::integer, (c ->> 'pontos_perdidos')::integer, (c ->> 'em_analise')::integer
       from (select current_setting('t.cartela')::jsonb as c) x $$,
  $$ values (75, 200, 0, 0) $$, 'P1: 75 acumulados, teto 200');
select results_eq(
  $$ select f ->> 'nome', (f ->> 'atingida')::boolean, f -> 'brinde' ->> 'status', f -> 'brinde' ->> 'prazo_postagem_ate' is not null,
            f ? 'disponivel' or f ? 'estado'
       from jsonb_array_elements(current_setting('t.cartela')::jsonb -> 'faixas') as f
      where f ->> 'nome' like 'Faixa T%' order by (f ->> 'faixa_pontos')::integer $$,
  $$ values ('Faixa T30', true, 'cancelado', false, false), ('Faixa T45', true, 'aprovado', true, false) $$,
  'as faixas ativas, com atingida e o brinde de cada uma; nada de estoque');
select is(current_setting('t.cartela')::jsonb -> 'proxima_faixa', 'null'::jsonb, 'P1 já passou de todas as faixas ativas');
select is(public.cartela(pg_temp.uid('p2'), pg_temp.sid('p2')) -> 'proxima_faixa',
  jsonb_build_object('id', pg_temp.w('T45'), 'nome', 'Faixa T45', 'faixa_pontos', 45, 'faltam', 10), 'P2 (35): faltam 10 para a faixa de 45');
select is((public.cartela(pg_temp.uid('p3'), pg_temp.sid('p3')) ->> 'pontos_perdidos')::integer, 10,
  'P3: 10 pontos perdidos pelo teto (6 + 4)');
select results_eq(
  $$ select a ->> 'tipo', (a ->> 'pontos')::integer
       from jsonb_array_elements(current_setting('t.cartela')::jsonb -> 'atividade') with ordinality as x (a, i)
      where a ->> 'tipo' = 'brinde' order by i $$,
  $$ values ('brinde', 0), ('brinde', 0) $$, 'na atividade, os brindes aparecem sem pontos (não há débito)');
select is(public.premios_logado(pg_temp.uid('p1'), pg_temp.sid('p1')), current_setting('t.cartela')::jsonb -> 'faixas',
  'premios listar logado = as faixas da cartela');
select set_config('t.hist', public.historico_resgates(pg_temp.uid('p1'), pg_temp.sid('p1'), null, null, 20)::text, true);
select results_eq(
  $$ select h ->> 'origem', (h ->> 'faixa_pontos')::integer, h ->> 'status', h ->> 'prazo_postagem_ate' is not null, h ? 'pontos',
            (select array_agg(e ->> 'status' order by j) from jsonb_array_elements(h -> 'eventos') with ordinality as y (e, j))
       from jsonb_array_elements(current_setting('t.hist')::jsonb -> 'itens') as h order by (h ->> 'faixa_pontos')::integer $$,
  $$ values ('faixa', 30, 'cancelado', false, false, array['disponivel', 'cancelado']),
            ('faixa', 45, 'aprovado', true, false, array['disponivel', 'solicitado', 'aprovado']) $$,
  'historico resgates: as concessões, com a faixa, o prazo e a linha do tempo (sem custo em pontos)');
select ok(current_setting('t.hist') !~ '"(endereco_enc|endereco_hash|idempotency_key|cancelado_motivo)"',
  'o histórico não traz endereço nem motivo interno');

-- =====================================================================================================================
-- Administrador e CPFs impedidos (decisão 4; D6)
-- =====================================================================================================================
select results_eq(
  $$ select (x ->> 'adm')::boolean, x -> 'telas' ? 'impedidos'
       from (values (public.staff_me(pg_temp.uid('adm'), pg_temp.sid('adm'))), (public.staff_me(pg_temp.uid('a1'), pg_temp.sid('a1'))),
                    (public.staff_me(pg_temp.uid('ga'), pg_temp.sid('ga')))) as t (x) $$,
  $$ values (true, true), (false, false), (true, true) $$,
  'admin eu: o administrador e a gestão (24/11) veem a tela impedidos; o auditor comum, não');
select is(public.staff_me(pg_temp.uid('adm'), pg_temp.sid('adm_aal1')) -> 'telas', '[]'::jsonb, 'administrador com aal1: nenhuma tela');
select results_eq(
  $$ select private.eh_adm(pg_temp.uid('adm'), pg_temp.sid('adm')), private.eh_adm(pg_temp.uid('adm'), pg_temp.sid('adm_aal1')),
            private.eh_adm(pg_temp.uid('a1'), pg_temp.sid('a1')), private.eh_adm(pg_temp.uid('ga'), pg_temp.sid('ga')),
            private.eh_adm(pg_temp.uid('adm'), pg_temp.sid('a1')) $$,
  $$ values (true, false, false, true, false) $$,
  'eh_adm: auditor com papel válido (aal2, TOTP, sessão dele) e a marca, ou a gestão (24/11)');

create function pg_temp.adicionar(p text, p_cpf text, p_mascara text default '***.123.456-**',
                                  p_motivo text default 'funcionário da Baly informado') returns jsonb language sql as $$
  select public.impedido_add(pg_temp.uid(p), pg_temp.sid(p), pg_temp.h(p_cpf), p_mascara, p_motivo);
$$;
select throws_ok($$ select pg_temp.adicionar('a1', 'cpf-novo') $$, '42501', 'forbidden', 'auditor comum não adiciona');
select ok(private.eh_adm(pg_temp.uid('ga'), pg_temp.sid('ga')),
  'a gestão pode adicionar CPF impedido (24/11: a gestão administra)');
select throws_ok($$ select pg_temp.adicionar('adm', 'cpf-novo', '123.456.789-09') $$, '22023', 'invalid_input', 'CPF completo não é guardado');
select throws_ok($$ select pg_temp.adicionar('adm', 'cpf-novo', '***.123.456-**', 'curto') $$, '22023', 'reason_required', 'motivo curto');
select set_config('t.imp1', pg_temp.adicionar('adm', 'cpf-novo')::text, true);
select is(current_setting('t.imp1')::jsonb - 'id', '{"ok": true, "ja_cadastrado": false}'::jsonb, 'o administrador adiciona um CPF novo');
select throws_ok($$ select pg_temp.adicionar('adm', 'cpf-novo') $$, 'P0001', 'cpf_already_impeded', 'o mesmo CPF duas vezes');
select set_config('t.imp2', pg_temp.adicionar('adm', 'cpf-p2', '***.222.333-**')::text, true);
select is((current_setting('t.imp2')::jsonb ->> 'ja_cadastrado')::boolean, true, 'CPF de quem já tem conta: ja_cadastrado');
select is(private.conta_impedida(pg_temp.u(2)), true, 'a conta com o CPF adicionado passa a ser impedida');
select results_eq(
  $$ select i.cpf_mascarado, i.motivo, i.origem, i.incluido_por from private.staff_impedidos i
      where i.id = (current_setting('t.imp1')::jsonb ->> 'id')::bigint $$,
  $$ values ('***.123.456-**', 'funcionário da Baly informado', 'painel', pg_temp.u(22)) $$, 'guarda o HMAC, o mascarado, o motivo e quem');
select set_config('t.lista', public.impedidos_list(pg_temp.uid('adm'), pg_temp.sid('adm'), null, 2)::text, true);
select results_eq(
  $$ select (x ->> 'id')::bigint, x ->> 'cpf', x ->> 'criado_por'
       from jsonb_array_elements(current_setting('t.lista')::jsonb -> 'itens') with ordinality as a (x, i) order by i $$,
  $$ values ((current_setting('t.imp2')::jsonb ->> 'id')::bigint, '***.222.333-**', 'Ada Administradora'),
            ((current_setting('t.imp1')::jsonb ->> 'id')::bigint, '***.123.456-**', 'Ada Administradora') $$,
  'impedidos listar: o mais novo primeiro, mascarado e com quem incluiu');
select is((current_setting('t.lista')::jsonb ->> 'proximo')::bigint, (current_setting('t.imp1')::jsonb ->> 'id')::bigint,
  'página cheia: o cursor é o último id');
select ok(current_setting('t.lista') !~ pg_temp.h('cpf-novo') and current_setting('t.lista') !~ 'cpf_hash',
  'a lista nunca traz o HMAC');
select throws_ok($$ select public.impedidos_list(pg_temp.uid('a1'), pg_temp.sid('a1'), null, 20) $$, '42501', 'forbidden',
  'auditor comum não lista');
select throws_ok(format($$ select public.impedido_remove(pg_temp.uid('a1'), pg_temp.sid('a1'), %s) $$,
                        current_setting('t.imp1')::jsonb ->> 'id'), '42501', 'forbidden', 'auditor comum não remove');
select is(public.impedido_remove(pg_temp.uid('adm'), pg_temp.sid('adm'), (current_setting('t.imp2')::jsonb ->> 'id')::bigint),
  jsonb_build_object('ok', true, 'id', (current_setting('t.imp2')::jsonb ->> 'id')::bigint), 'o administrador remove');
select is(private.conta_impedida(pg_temp.u(2)), false, 'removido da lista, a conta deixa de ser impedida');
select throws_ok(format($$ select public.impedido_remove(pg_temp.uid('adm'), pg_temp.sid('adm'), %s) $$,
                        current_setting('t.imp2')::jsonb ->> 'id'), 'P0002', 'impeded_not_found', 'remover de novo');
select results_eq(
  $$ select a.acao, a.dados, a.alerta from public.audit_log a
      where a.actor = pg_temp.u(22) and a.entidade = 'staff_impedidos' order by a.id $$,
  $$ values ('impedido_adicionado', '{"ja_cadastrado": false}'::jsonb, true), ('impedido_adicionado', '{"ja_cadastrado": true}'::jsonb, true),
            ('impedido_removido', '{}'::jsonb, true) $$,
  'tudo auditado, com alerta à gestão e sem o CPF');
select is(private.audit_alvo('staff_impedidos', current_setting('t.imp1')::jsonb ->> 'id'),
  'IMP-' || lpad(current_setting('t.imp1')::jsonb ->> 'id', 6, '0'), 'o alvo legível é o número do registro');

-- =====================================================================================================================
-- LGPD: o endereço do perfil sai na exportação e é apagado na anonimização
-- =====================================================================================================================
select is(private.lgpd_dados_titular(pg_temp.u(1)) -> 'perfil' ->> 'endereco_enc', pg_temp.cifra('end-p1-b'),
  'a exportação traz o endereço do perfil (cifrado: o serviço decifra)');
-- A concessão de verdade reserva o estoque junto (conceder_faixas); aqui, à mão.
update public.reward_products set reservado = reservado + 1 where id = pg_temp.w('T60');
select private.conceder_brinde(pg_temp.u(11), pg_temp.w('T60'), 'Faixa T60', 61, pg_temp.u(20));
select set_config('t.lz', public.lgpd_request_create(pg_temp.uid('p11'), pg_temp.sid('p11'), 'exclusao') ->> 'protocolo', true);
-- lgpd_gestao (S-10, decisão de 12/11): o brinde que ainda não saiu é cancelado no próprio atendimento.
select is(public.lgpd_anonymize(pg_temp.uid('g'), pg_temp.sid('g'), current_setting('t.lz')) ->> 'cancelados', '1',
  'brinde disponível (sem confirmação) é cancelado pela exclusão');
select public.set_profile_address(pg_temp.uid('p12'), pg_temp.sid('p12'), pg_temp.cifra('end-pw'), pg_temp.h('end-pw'));
select set_config('t.lw', public.lgpd_request_create(pg_temp.uid('p12'), pg_temp.sid('p12'), 'exclusao') ->> 'protocolo', true);
select is(public.lgpd_anonymize(pg_temp.uid('g'), pg_temp.sid('g'), current_setting('t.lw')) ->> 'repetido', 'false', 'anonimização de PW');
select results_eq(
  $$ select p.endereco_enc, p.endereco_hash, p.endereco_em from public.profiles p where p.id = pg_temp.u(12) $$,
  $$ values (null::text, null::text, null::timestamptz) $$, 'o endereço do perfil é apagado com os outros dados pessoais');

-- =====================================================================================================================
-- Pela API, ninguém chama as funções novas; o estoque sai do alcance do participante e do visitante
-- =====================================================================================================================
select results_eq(
  $$ select p.proname::text collate "default", has_function_privilege('anon', p.oid, 'EXECUTE'), has_function_privilege('authenticated', p.oid, 'EXECUTE'),
            has_function_privilege('service_role', p.oid, 'EXECUTE')
       from pg_proc p
      where p.pronamespace = 'public'::regnamespace
        and p.proname in ('profile_address', 'set_profile_address', 'impedidos_list', 'impedido_add', 'impedido_remove')
      order by 1 $$,
  $$ values ('impedido_add', false, false, true), ('impedido_remove', false, false, true), ('impedidos_list', false, false, true),
            ('profile_address', false, false, true), ('set_profile_address', false, false, true) $$,
  'funções novas: só service_role executa');
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(1), 'role', 'authenticated', 'session_id', pg_temp.sid('p1'))::text, true);
set local role authenticated;
select throws_ok($$ select public.set_profile_address('76000000-0000-4000-8000-000000000001', gen_random_uuid(), 'v1:aXY=:ZW5k:dGFn', repeat('a', 64)) $$,
  '42501', null, 'participante não grava endereço direto pela API');
select throws_ok($$ select endereco_enc from public.profiles $$, '42501', null, 'participante não lê a cifra do endereço do perfil');
select throws_ok($$ select disponivel from public.reward_products $$, '42501', null, 'participante não lê o estoque');
select throws_ok($$ select estado from public.reward_products $$, '42501', null, 'participante não lê o estado do estoque');
reset role;
set local role anon;
select throws_ok($$ select estado from public.reward_products $$, '42501', null, 'visitante não lê o estado do estoque');
select lives_ok($$ select id, nome, faixa_pontos, modelo, ativo, ordem from public.reward_products limit 1 $$,
  'visitante ainda lê as faixas (nome, pontos, modelo)');
reset role;

select * from finish();
rollback;
