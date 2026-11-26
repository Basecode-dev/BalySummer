-- fardo_comum (25/11/2026, spec S-15; P-338): o fardo de Baly Limão é uma peça comum às faixas de 45, 75 e 200, com
-- estoque próprio. Os contadores da peça andam junto com os da faixa que a leva: concessão e faixa retroativa reservam;
-- cancelamento e exclusão LGPD devolvem; a entrega soma ao entregue. A faixa sem peça não mexe nela. Repor
-- (idempotente), ajustar (nunca abaixo do reservado) e ler, com os papéis de cada um.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só a peça e as faixas que este arquivo
-- criou; as faixas ativas de antes saem do caminho dentro da transação (desfeita no fim).
begin;
create extension if not exists pgtap with schema extensions;
select plan(45);

-- ---------------------------------------------------------------------------------------------------------------------
-- Montagem
-- ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('fc000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('fardo-comum:' || p, 'sha256'), 'hex');
$$;
create function pg_temp.cifra(p text) returns text language sql immutable as $$
  select 'v1:aXY=:' || encode(convert_to(p, 'UTF8'), 'base64') || ':dGFn';
$$;

update public.reward_products set ativo = false where ativo;

-- Participantes 1 a 4 com endereço e celular (o brinde nasce em conferência). Equipe: 20 auditora, 21 logística,
-- 22 gestão, 23 auditora administradora (ativa a faixa).
insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 's15-' || n || '@teste.local', now() from unnest(array[1, 2, 3, 4, 20, 21, 22, 23]) as n;
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, status, origem, endereco_enc, endereco_hash,
                             endereco_em, telefone_enc, uf)
select pg_temp.u(n), 'Sintética S15 ' || n, pg_temp.h('cpf-' || n), 'v1:aXY=:Y2lmcmE=:dGFn', date '1990-01-15', 'ativo',
       'teste', pg_temp.cifra('end-' || n), pg_temp.h('end-' || n), now(), pg_temp.cifra('cel-' || n), 'SP'
  from unnest(array[1, 2, 3, 4]) as n;
insert into public.admin_roles (user_id, papel, nome, origem, ativado_em, adm) values
  (pg_temp.u(20), 'auditor', 'Ana S15', 'teste', now(), false),
  (pg_temp.u(21), 'logistica', 'Lia S15', 'teste', now(), false),
  (pg_temp.u(22), 'gestao', 'Gil S15', 'teste', now(), false),
  (pg_temp.u(23), 'auditor', 'Ada S15', 'teste', now(), true);
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s select 'p' || n, pg_temp.u(n), tests.sessao(pg_temp.u(n)) from unnest(array[1, 2, 3, 4]) as n;
insert into s values
  ('a', pg_temp.u(20), tests.sessao(pg_temp.u(20), 'aal2', interval '0', true)),
  ('l', pg_temp.u(21), tests.sessao(pg_temp.u(21), 'aal2', interval '0', true)),
  ('g', pg_temp.u(22), tests.sessao(pg_temp.u(22), 'aal2', interval '0', true)),
  ('adm', pg_temp.u(23), tests.sessao(pg_temp.u(23), 'aal2', interval '0', true));
create function pg_temp.uid(p text) returns uuid language sql stable as $$ select s.uid from s where s.nome = p $$;
create function pg_temp.sid(p text) returns uuid language sql stable as $$ select s.sid from s where s.nome = p $$;

-- A peça (3 no total) e três faixas: Kit e Kit2 levam a peça (Kit2 começa inativa, para a concessão retroativa); Solo
-- não leva.
insert into private.reward_parts (nome, estoque_total) values ('S15 Fardo', 3);
insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, ativo) values
  ('S15 Kit', 98910, 'Kit S15', 10, 5, true),
  ('S15 Kit2', 98920, 'Kit2 S15', 10, 5, false),
  ('S15 Solo', 98930, 'Solo S15', 10, 5, true);
create function pg_temp.peca() returns bigint language sql stable as $$
  select p.id from private.reward_parts p where p.nome = 'S15 Fardo';
$$;
create function pg_temp.w(p text) returns bigint language sql stable as $$
  select w.id from public.reward_products w where w.nome = 'S15 ' || p and w.created_at = now();
$$;
update public.reward_products w set peca_id = pg_temp.peca() where w.id in (pg_temp.w('Kit'), pg_temp.w('Kit2'));
create function pg_temp.brinde(p text, p_w text) returns bigint language sql stable as $$
  select d.id from public.redemptions d where d.user_id = pg_temp.uid(p) and d.reward_product_id = pg_temp.w(p_w)
   order by d.id desc limit 1;
$$;
create function pg_temp.conceder(p text, p_pontos integer) returns integer language sql as $$
  select private.conceder_faixas(pg_temp.uid(p), p_pontos, pg_temp.u(20));
$$;
create function pg_temp.conferir(p_id bigint) returns jsonb language plpgsql as $$
begin
  perform public.redemption_review_detail(pg_temp.uid('a'), pg_temp.sid('a'), p_id);
  return public.release_redemption(pg_temp.uid('a'), pg_temp.sid('a'), p_id);
end $$;
create function pg_temp.avancar(p_id bigint, p_rastreio text default null) returns jsonb language sql as $$
  select public.advance_redemption(pg_temp.uid('l'), pg_temp.sid('l'), p_id, p_rastreio, null,
                                   case when p_rastreio is not null then 'https://rastreamento.correios.com.br/app/index.php' end);
$$;
-- A peça: reservado, entregue e disponível.
create function pg_temp.conta() returns table (reservado integer, entregue integer, disponivel integer)
language sql stable as $$
  select p.reservado, p.entregue, p.disponivel from private.reward_parts p where p.id = pg_temp.peca();
$$;
-- Pontos direto no livro-razão (como no 042), para a concessão retroativa.
create function pg_temp.credito(p text, p_pontos integer) returns void language plpgsql as $$
declare
  v_id bigint;
begin
  insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, status, pontos_declarados,
                               pontos_aprovados, reviewed_at)
  values (pg_temp.uid(p), lpad('15', 44, '7'), '12345678000190', 'SP', '2611', '001', lpad('15', 9, '0'),
          'aprovado', p_pontos, p_pontos, now())
  returning id into v_id;
  insert into public.points_ledger (user_id, tipo, valor, receipt_id) values (pg_temp.uid(p), 'credito_cupom', p_pontos, v_id);
end $$;
create function pg_temp.repor(p text, p_qtd integer, p_idem uuid) returns jsonb language sql as $$
  select public.restock_part(pg_temp.uid(p), pg_temp.sid(p), pg_temp.peca(), p_qtd, p_idem);
$$;
create function pg_temp.ajustar(p text, p_total integer) returns jsonb language sql as $$
  select public.adjust_part_stock(pg_temp.uid(p), pg_temp.sid(p), pg_temp.peca(), p_total, 'contagem');
$$;

-- =====================================================================================================================
-- Estrutura e o fardo criado pela migração
-- =====================================================================================================================
select has_table('private', 'reward_parts', 'private.reward_parts existe');
select ok((select c.relrowsecurity from pg_class c where c.oid = 'private.reward_parts'::regclass), 'com RLS');
select ok(not has_table_privilege('authenticated', 'private.reward_parts', 'SELECT')
          and not has_table_privilege('anon', 'private.reward_parts', 'SELECT'), 'sem acesso pela API');
select has_column('public', 'reward_products', 'peca_id', 'reward_products.peca_id');
select ok(not has_column_privilege('authenticated', 'public.reward_products', 'peca_id', 'SELECT')
          and not has_column_privilege('anon', 'public.reward_products', 'peca_id', 'SELECT'),
  'a peça da faixa não vai para a API');
select is((select count(*)::integer from private.reward_parts where nome = 'Fardo Baly Limão'), 1,
  'a migração criou o Fardo Baly Limão');
select results_eq(
  $$ select p.reservado, p.entregue from private.reward_parts p where p.nome = 'Fardo Baly Limão' $$,
  $$ select coalesce(sum(w.reservado), 0)::integer, coalesce(sum(w.entregue), 0)::integer
       from public.reward_products w
      where w.peca_id = (select p.id from private.reward_parts p where p.nome = 'Fardo Baly Limão') $$,
  'o fardo conta o reservado e o entregue das faixas que o levam');
select ok(not exists (select 1 from public.reward_products w
                       where w.peca_id = (select p.id from private.reward_parts p where p.nome = 'Fardo Baly Limão')
                         and (w.por_modelo or w.faixa_pontos not in (45, 75, 200))),
  'só as faixas de 45, 75 e 200 (fora as por modelo) levam o fardo');
select results_eq(
  $$ select p.proname::text collate "default", has_function_privilege('anon', p.oid, 'EXECUTE'),
            has_function_privilege('authenticated', p.oid, 'EXECUTE'), has_function_privilege('service_role', p.oid, 'EXECUTE'),
            p.prosecdef
       from pg_proc p
      where p.oid in ('public.stock_parts(uuid, uuid)'::regprocedure,
                      'public.restock_part(uuid, uuid, bigint, integer, uuid)'::regprocedure,
                      'public.adjust_part_stock(uuid, uuid, bigint, integer, text)'::regprocedure)
      order by 1 $$,
  $$ values ('adjust_part_stock', false, false, true, true), ('restock_part', false, false, true, true),
            ('stock_parts', false, false, true, true) $$,
  'funções novas: só service_role, security definer');
select ok(not exists (select 1 from pg_proc p where p.proname = 's15_trocar'), 'a função auxiliar da migração saiu');

-- =====================================================================================================================
-- A peça anda junto com a faixa
-- =====================================================================================================================
select is(pg_temp.conceder('p1', 98910), 1, 'p1 atinge a faixa do Kit');
select results_eq($$ select * from pg_temp.conta() $$, $$ values (1, 0, 2) $$, 'a concessão reserva 1 da peça');
select is((select reservado from public.reward_products where id = pg_temp.w('Kit')), 1, 'e 1 do estoque do Kit');
select is(pg_temp.conceder('p2', 98930), 2, 'p2 atinge o Kit e o Solo');
select results_eq($$ select * from pg_temp.conta() $$, $$ values (2, 0, 1) $$,
  'só o Kit reserva da peça; o Solo não a leva');
select is((select reservado from public.reward_products where id = pg_temp.w('Solo')), 1, 'o Solo reserva do próprio estoque');

select pg_temp.credito('p3', 98950);
select is(public.set_reward_active(pg_temp.uid('adm'), pg_temp.sid('adm'), pg_temp.w('Kit2'), true) -> 'retroativos' ->> 'concedidos',
  '1', 'ativar o Kit2 concede a p3, que já tinha passado da faixa');
select results_eq($$ select * from pg_temp.conta() $$, $$ values (3, 0, 0) $$, 'a faixa retroativa também reserva da peça');
select is(pg_temp.conceder('p4', 98930), 3, 'p4 atinge o Kit, o Kit2 e o Solo');
select results_eq($$ select * from pg_temp.conta() $$, $$ values (5, 0, -2) $$,
  'a peça pode ficar negativa (o direito não depende do estoque, 2.5)');

select is(public.cancel_redemption(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.brinde('p2', 'Kit'),
                                   'cancelado no teste da S-15') ->> 'status', 'cancelado', 'a auditora cancela o Kit de p2');
select results_eq($$ select * from pg_temp.conta() $$, $$ values (4, 0, -1) $$, 'o cancelamento devolve a peça');
select is((select reservado from public.reward_products where id = pg_temp.w('Solo')), 2,
  'o Solo de p2 continua (só o Kit foi cancelado)');

select is(pg_temp.conferir(pg_temp.brinde('p1', 'Kit')) ->> 'status', 'aprovado', 'a auditora confere o Kit de p1');
select pg_temp.avancar(pg_temp.brinde('p1', 'Kit'));
select pg_temp.avancar(pg_temp.brinde('p1', 'Kit'), 'BR123456789BR');
select is(pg_temp.avancar(pg_temp.brinde('p1', 'Kit')) ->> 'status', 'entregue', 'a logística separa, envia e entrega');
select results_eq($$ select * from pg_temp.conta() $$, $$ values (4, 1, -1) $$, 'a entrega soma ao entregue da peça');
select is((select entregue from public.reward_products where id = pg_temp.w('Kit')), 1, 'e ao do Kit');

select set_config('t.lgpd4', public.lgpd_request_create(pg_temp.uid('p4'), pg_temp.sid('p4'), 'exclusao') ->> 'protocolo', true);
select is(public.lgpd_anonymize(pg_temp.uid('g'), pg_temp.sid('g'), current_setting('t.lgpd4')) ->> 'cancelados', '3',
  'a exclusão dos dados cancela os três brindes de p4');
select results_eq($$ select * from pg_temp.conta() $$, $$ values (2, 1, 1) $$, 'e devolve as duas peças (Kit e Kit2)');
select results_eq(
  $$ select reservado, entregue from pg_temp.conta() $$,
  $$ select sum(w.reservado)::integer, sum(w.entregue)::integer from public.reward_products w
      where w.id in (pg_temp.w('Kit'), pg_temp.w('Kit2')) $$,
  'no fim, a peça bate com a soma das faixas que a levam');

-- =====================================================================================================================
-- Repor, ajustar e ler
-- =====================================================================================================================
select is(pg_temp.repor('l', 5, 'fc000000-0000-4000-8000-00000000a001') ->> 'estoque_total', '8', 'a logística repõe 5');
select is(pg_temp.repor('l', 5, 'fc000000-0000-4000-8000-00000000a001') ->> 'estoque_total', '8',
  'repetir a mesma reposição não soma de novo (idempotente)');
select is((select count(*)::integer from public.audit_log a
            where a.acao = 'estoque_reposto' and a.entidade = 'reward_parts' and a.entidade_id = pg_temp.peca()::text
              and a.at = now()), 1, 'a reposição fica na auditoria uma vez');
select is(pg_temp.repor('g', 1, 'fc000000-0000-4000-8000-00000000a002') ->> 'disponivel', '7', 'a gestão repõe');
select throws_ok($$ select pg_temp.repor('a', 1, 'fc000000-0000-4000-8000-00000000a003') $$, '42501', 'forbidden',
  'a auditora não repõe (como no restock)');
select throws_ok($$ select pg_temp.repor('l', 0, 'fc000000-0000-4000-8000-00000000a004') $$, '22023',
  'invalid_quantity', 'reposição de zero recusada');
select throws_ok($$ select public.restock_part(pg_temp.uid('l'), pg_temp.sid('l'), -1, 1, 'fc000000-0000-4000-8000-00000000a005') $$,
  'P0002', 'part_not_found', 'peça que não existe');

select is(pg_temp.ajustar('a', 2) ->> 'disponivel', '0', 'a auditora ajusta o total para o reservado');
select throws_ok($$ select pg_temp.ajustar('g', 1) $$, 'P0001', 'stock_below_reserved',
  'o total não fica abaixo do reservado');
select throws_ok($$ select pg_temp.ajustar('l', 9) $$, '42501', 'forbidden', 'a logística não ajusta o total');
select is((select count(*)::integer from public.audit_log a
            where a.acao = 'estoque_ajustado' and a.entidade = 'reward_parts' and a.entidade_id = pg_temp.peca()::text
              and a.alerta and a.at = now()), 1, 'o ajuste fica na auditoria com alerta à gestão');
select is(private.audit_alvo('reward_parts', pg_temp.peca()::text), 'S15 Fardo', 'a auditoria mostra a peça');

select ok((select r @> jsonb_build_array(jsonb_build_object(
                    'nome', 'S15 Fardo', 'estoque_total', 2, 'reservado', 2, 'entregue', 1, 'disponivel', 0,
                    'estado', 'esgotado',
                    'faixas', jsonb_build_array(jsonb_build_object('nome', 'S15 Kit', 'faixa_pontos', 98910),
                                                jsonb_build_object('nome', 'S15 Kit2', 'faixa_pontos', 98920))))
             and not (r @> jsonb_build_array(jsonb_build_object(
                    'nome', 'S15 Fardo', 'faixas', jsonb_build_array(jsonb_build_object('nome', 'S15 Solo')))))
             from (select public.stock_parts(pg_temp.uid('l'), pg_temp.sid('l')) as r) x),
  'stock_parts: a peça, os números e as faixas que a levam');
select ok(public.stock_parts(pg_temp.uid('a'), pg_temp.sid('a')) @> '[{"nome": "S15 Fardo"}]'::jsonb,
  'a auditora também lê');
select throws_ok($$ select public.stock_parts(pg_temp.uid('p1'), pg_temp.sid('p1')) $$, '42501', 'forbidden',
  'participante não lê o estoque');

select * from finish();
rollback;
