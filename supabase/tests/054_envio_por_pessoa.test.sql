-- envio_por_pessoa (S-22, P-346, 26/11/2026): um envio só por pessoa em Entregas. A lista tem uma linha por grupo
-- (dono, situação, entrega, endereço e rastreio); o envio de um brinde (em preparo: aprovados e separados do mesmo
-- dono, entrega e endereço; enviado: o mesmo rastreio); separar (o modelo de cada ioiô, com saldo), enviar (um código
-- e um link, um aviso e um e-mail com a lista) e marcar como entregue (contadores do prêmio e do fardo) de uma vez,
-- tudo ou nada. Só a logística avança; a gestão lista; a leitura fica fora.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(54);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('54000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('envio-por-pessoa:' || p, 'sha256'), 'hex');
$$;
create function pg_temp.cifra(p text) returns text language sql immutable as $$
  select 'v1:aXY=:' || encode(convert_to(p, 'UTF8'), 'base64') || ':dGFn';
$$;

update public.settings set valor = 'false' where chave = 'modo_instabilidade';

-- P1 (a e b ioiôs, c kit com o fardo), P2 (e, kit; h fica em conferência), P3 (f e g, kits; g fica com outro
-- endereço). L logística; G gestão; R leitura.
insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 'envio-pessoa-' || n || '@teste.local', now() from unnest(array[1, 2, 3, 20, 21, 22]) as n;
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, status, origem)
select pg_temp.u(n), 'Pessoa ' || n || ' Envio', pg_temp.h('cpf-p' || n), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'ativo', 'teste'
  from unnest(array[1, 2, 3]) as n;
insert into public.admin_roles (user_id, papel, nome, cpf_hash, origem, ativado_em) values
  (pg_temp.u(20), 'logistica', 'Lia Logística', pg_temp.h('cpf-l'), 'teste', now()),
  (pg_temp.u(21), 'gestao',    'Gil Gestão',    pg_temp.h('cpf-g'), 'teste', now()),
  (pg_temp.u(22), 'leitura',   'Rui Leitura',   pg_temp.h('cpf-r'), 'teste', now());
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s select 'p' || n, pg_temp.u(n), tests.sessao(pg_temp.u(n)) from unnest(array[1, 2, 3]) as n;
insert into s values
  ('l', pg_temp.u(20), tests.sessao(pg_temp.u(20), 'aal2', interval '0', true)),
  ('g', pg_temp.u(21), tests.sessao(pg_temp.u(21), 'aal2', interval '0', true)),
  ('r', pg_temp.u(22), tests.sessao(pg_temp.u(22), 'aal2', interval '0', true));
create function pg_temp.uid(p text) returns uuid language sql as $$ select s.uid from s where s.nome = p $$;
create function pg_temp.sid(p text) returns uuid language sql as $$ select s.sid from s where s.nome = p $$;

-- Os modelos de ioiô (Azul com 5, Verde com 1) e o fardo.
insert into private.reward_models (nome, estoque_total, ativo) values ('S22 Azul', 5, true), ('S22 Verde', 1, true),
  ('S22 Cinza', 3, false);
create function pg_temp.m(p text) returns bigint language sql as $$
  select m.id from private.reward_models m where m.nome = 'S22 ' || p order by m.id desc limit 1
$$;
insert into private.reward_parts (nome, estoque_total) values ('S22 Fardo', 10);
create function pg_temp.peca() returns bigint language sql as $$
  select p.id from private.reward_parts p where p.nome = 'S22 Fardo' order by p.id desc limit 1
$$;

-- Uma faixa por brinde: a e b de ioiô (por modelo); as outras, kits; c com o fardo.
insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, ativo, por_modelo)
select 'Faixa Envio ' || x.nome, 98900 + x.n, 'Modelo ' || x.nome, 10, 10, false, x.nome in ('a', 'b')
  from unnest(array['a', 'b', 'c', 'e', 'f', 'g', 'h']) with ordinality as x (nome, n);
update public.reward_products set peca_id = pg_temp.peca() where nome = 'Faixa Envio c' and created_at = now();
create temp table b (nome text primary key, id bigint not null) on commit drop;
insert into b
select x.nome, private.conceder_brinde(pg_temp.u(x.dono), w.id, w.nome, w.faixa_pontos, pg_temp.u(x.dono))
  from (values ('a', 1), ('b', 1), ('c', 1), ('e', 2), ('h', 2), ('f', 3), ('g', 3)) as x (nome, dono)
  join public.reward_products w on w.nome = 'Faixa Envio ' || x.nome and w.created_at = now()
 order by x.nome;
update public.reward_products set reservado = 1 where nome like 'Faixa Envio %' and created_at = now();
update private.reward_parts set reservado = 1 where id = pg_temp.peca();
select public.set_profile_address(pg_temp.uid('p' || n), pg_temp.sid('p' || n), pg_temp.cifra('end-' || n), pg_temp.h('end-' || n))
  from unnest(array[1, 2, 3]) as n;
select public.set_profile_data(pg_temp.uid('p' || n), pg_temp.sid('p' || n), 'Pessoa ' || n || ' Envio', '1990-01-15',
                               pg_temp.cifra('cel-' || n), 'SP')
  from unnest(array[1, 2, 3]) as n;
create function pg_temp.b(p text) returns bigint language sql as $$ select b.id from b where b.nome = p $$;
create function pg_temp.ids(variadic p text[]) returns bigint[] language sql as $$
  select array_agg(pg_temp.b(x) order by pg_temp.b(x)) from unnest(p) as x
$$;
create function pg_temp.status(variadic p text[]) returns text language sql as $$
  select string_agg(d.status, ',' order by d.id) from public.redemptions d where d.id = any (pg_temp.ids(variadic p))
$$;
create function pg_temp.avancar(p_ids bigint[], p_para text, p_rastreio text default null, p_link text default null,
                                p_modelos jsonb default null) returns jsonb language sql as $$
  select public.advance_redemptions(pg_temp.uid('l'), pg_temp.sid('l'), p_ids, p_para, p_rastreio, p_link, p_modelos)
$$;
create function pg_temp.fila(p_status text, p_protocolo text default null, p_cursor bigint default null) returns jsonb
language sql as $$
  select coalesce(jsonb_agg(i), '[]'::jsonb) from jsonb_array_elements(
    public.redemptions_for_logistics_by_shipment(pg_temp.uid('l'), pg_temp.sid('l'), p_status, p_protocolo,
                                                 -- Em ordem crescente (aprovado, separado, enviado), a partir dos
                                                 -- deste arquivo; nas outras, dos mais novos (os deste arquivo).
                                                 case when p_status in ('aprovado', 'separado', 'enviado')
                                                      then coalesce(p_cursor, (select min(id) from b) - 1)
                                                      else p_cursor end, 200) -> 'itens') as i
   where (i ->> 'id')::bigint in (select id from b)
$$;
-- A logística confere os grupos (S-20 e S-21): abre e confirma; g passa a outro endereço depois (o pedido guarda o da
-- época, e a pessoa trocou o do perfil).
select public.redemption_review_person(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.b(x)) from unnest(array['a', 'e', 'f']) as x;
select public.release_redemptions(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.ids('a', 'b', 'c'));
select public.release_redemptions(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.ids('e'));
select public.release_redemptions(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.ids('f', 'g'));
update public.redemptions set endereco_hash = pg_temp.h('end-3-novo') where id = pg_temp.b('g');

-- ---------------------------------------------------------------------------------------------------------------------
-- Quem executa
-- ---------------------------------------------------------------------------------------------------------------------
select ok(has_function_privilege('service_role', 'public.redemptions_for_logistics_by_shipment(uuid, uuid, text, text, bigint, integer)', 'execute')
          and has_function_privilege('service_role', 'public.shipment_for_logistics(uuid, uuid, bigint)', 'execute')
          and has_function_privilege('service_role', 'public.advance_redemptions(uuid, uuid, bigint[], text, text, text, jsonb)', 'execute')
          and not has_function_privilege('authenticated', 'public.advance_redemptions(uuid, uuid, bigint[], text, text, text, jsonb)', 'execute')
          and not has_function_privilege('service_role', 'private.avisar_envio_grupo(uuid, bigint[])', 'execute'),
  'as três funções novas: só service_role; a auxiliar, ninguém de fora');

-- ---------------------------------------------------------------------------------------------------------------------
-- A lista por envio
-- ---------------------------------------------------------------------------------------------------------------------
select is(jsonb_array_length(pg_temp.fila('aprovado')), 4, 'aprovados: P1 num envio, P2 noutro e P3 em dois (endereços diferentes)');
select results_eq(
  $$ select (i ->> 'id')::bigint, jsonb_array_length(i -> 'brindes')
       from jsonb_array_elements(pg_temp.fila('aprovado')) as i where i ->> 'participante' = 'Pessoa 1 Envio' $$,
  $$ values (pg_temp.b('a'), 3) $$,
  'P1: uma linha com os três, pelo brinde mais antigo');
select results_eq(
  $$ select (i ->> 'id')::bigint from jsonb_array_elements(pg_temp.fila('aprovado')) as i
      where i ->> 'participante' = 'Pessoa 3 Envio' order by 1 $$,
  $$ values (pg_temp.b('f')), (pg_temp.b('g')) $$,
  'P3: dois envios (o mesmo dono, endereços diferentes)');
select results_eq(
  $$ select (i ->> 'id')::bigint, jsonb_array_length(i -> 'brindes')
       from jsonb_array_elements(pg_temp.fila(null, (select protocolo from public.redemptions where id = pg_temp.b('b')))) as i $$,
  $$ values (pg_temp.b('a'), 3) $$,
  'a busca pelo protocolo de b traz o envio inteiro de P1');
select ok(not exists (select 1 from jsonb_array_elements(pg_temp.fila('aprovado', null, pg_temp.b('a'))) as i
                       where (i ->> 'id')::bigint = pg_temp.b('a')),
  'o cursor é a cabeça do grupo: a página seguinte começa depois de P1');
select results_eq(
  $$ select (i ->> 'id')::bigint from jsonb_array_elements(pg_temp.fila('aprovado', null, pg_temp.b('a'))) as i order by 1 $$,
  $$ select x from unnest(pg_temp.ids('e', 'f', 'g')) as x order by 1 $$,
  'a página seguinte traz só as cabeças (b e c, de P1, não voltam)');
select results_eq(
  $$ select (i ->> 'id')::bigint from jsonb_array_elements(pg_temp.fila(null, null, pg_temp.b('g'))) as i order by 1 desc $$,
  $$ select x from unnest(pg_temp.ids('a', 'e', 'f')) as x order by 1 desc $$,
  'em "todos" (do mais novo), o cursor traz as cabeças menores que ele');
select ok(public.redemptions_for_logistics_by_shipment(pg_temp.uid('g'), pg_temp.sid('g'), null, null, null, 20) ? 'itens',
  'a gestão lista');
select throws_ok($$ select public.redemptions_for_logistics_by_shipment(pg_temp.uid('r'), pg_temp.sid('r'), null, null, null, 20) $$,
  '42501', 'forbidden', 'a leitura não lista');

-- ---------------------------------------------------------------------------------------------------------------------
-- O envio de um brinde
-- ---------------------------------------------------------------------------------------------------------------------
select results_eq(
  $$ select (x ->> 'id')::bigint, (x ->> 'por_modelo')::boolean
       from jsonb_array_elements(public.shipment_for_logistics(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.b('c')) -> 'brindes') as x $$,
  $$ values (pg_temp.b('a'), true), (pg_temp.b('b'), true), (pg_temp.b('c'), false) $$,
  'o envio de c: os três de P1, com os ioiôs marcados');
select ok((select count(*) from jsonb_array_elements(public.shipment_for_logistics(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.b('a')) -> 'modelos_disponiveis') as m
            where (m ->> 'id')::bigint in (pg_temp.m('Azul'), pg_temp.m('Verde'))) = 2,
  'com ioiô a separar, os modelos com saldo');
select results_eq(
  $$ select (x ->> 'id')::bigint
       from jsonb_array_elements(public.shipment_for_logistics(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.b('f')) -> 'brindes') as x $$,
  $$ values (pg_temp.b('f')) $$,
  'o envio de f não leva g (outro endereço)');
select throws_ok($$ select public.shipment_for_logistics(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.b('a')) $$,
  '42501', 'forbidden', 'a gestão não abre o envio (só a logística avança)');

-- ---------------------------------------------------------------------------------------------------------------------
-- Separar: tudo ou nada
-- ---------------------------------------------------------------------------------------------------------------------
select throws_ok(format($$ select pg_temp.avancar(pg_temp.ids('a', 'b', 'c'), 'separado', p_modelos => %L) $$,
                        jsonb_build_object(pg_temp.b('a')::text, pg_temp.m('Azul'))),
  '22023', 'model_required', 'falta o modelo de um ioiô');
select throws_ok(format($$ select pg_temp.avancar(pg_temp.ids('a', 'b', 'c'), 'separado', p_modelos => %L) $$,
                        jsonb_build_object(pg_temp.b('a')::text, pg_temp.m('Azul'), pg_temp.b('b')::text, pg_temp.m('Azul'),
                                           pg_temp.b('c')::text, pg_temp.m('Azul'))),
  '22023', 'invalid_input', 'modelo para um brinde que não é ioiô');
select throws_ok(format($$ select pg_temp.avancar(pg_temp.ids('a', 'b', 'c'), 'separado', p_modelos => %L) $$,
                        jsonb_build_object(pg_temp.b('a')::text, pg_temp.m('Verde'), pg_temp.b('b')::text, pg_temp.m('Verde'))),
  'model_out_of_stock', 'dois ioiôs no Verde, que só tem um');
select throws_ok($$ select pg_temp.avancar(pg_temp.ids('c', 'e'), 'separado') $$,
  '22023', 'redemptions_not_grouped', 'donos diferentes');
select throws_ok($$ select pg_temp.avancar(pg_temp.ids('f', 'g'), 'separado') $$,
  '22023', 'redemptions_not_grouped', 'endereços diferentes');
select throws_ok($$ select pg_temp.avancar(pg_temp.ids('e'), 'separado', 'AB123456789BR') $$,
  '22023', 'invalid_input', 'rastreio só no envio');
select throws_ok($$ select pg_temp.avancar(pg_temp.ids('e', 'h'), 'separado') $$,
  'not_released', 'um ainda em conferência');
select throws_ok($$ select pg_temp.avancar(array[pg_temp.b('c'), pg_temp.b('c')], 'separado') $$,
  '22023', 'invalid_input', 'pedido repetido');
select throws_ok($$ select pg_temp.avancar(array[pg_temp.b('c'), -1], 'separado') $$,
  'P0002', 'redemption_not_found', 'pedido que não existe');
select throws_ok(format($$ select pg_temp.avancar(pg_temp.ids('c'), 'separado', p_modelos => %L) $$,
                        jsonb_build_object(pg_temp.b('a')::text, pg_temp.m('Azul'))),
  '22023', 'invalid_input', 'modelo para um pedido de fora do envio');
select throws_ok(format($$ select pg_temp.avancar(pg_temp.ids('a', 'b', 'c'), 'separado', p_modelos => %L) $$,
                        jsonb_build_object(pg_temp.b('a')::text, pg_temp.m('Cinza'), pg_temp.b('b')::text, pg_temp.m('Azul'))),
  'P0002', 'model_not_found', 'modelo inativo');
select throws_ok($$ select pg_temp.avancar(pg_temp.ids('a', 'b', 'c'), 'enviado', 'AB123456789BR',
                                          'https://rastreamento.correios.com.br/app/index.php') $$,
  'shipment_changed', 'enviar o que ainda não foi separado: a situação não é a do passo');
select results_eq(
  $$ select pg_temp.status('a', 'b', 'c'), (select separado from private.reward_models where id = pg_temp.m('Verde')) $$,
  $$ values ('aprovado,aprovado,aprovado'::text, 0) $$,
  'nada mudou com as recusas');
select is(pg_temp.avancar(pg_temp.ids('a', 'b', 'c'), 'separado',
                          p_modelos => jsonb_build_object(pg_temp.b('a')::text, pg_temp.m('Azul'), pg_temp.b('b')::text, pg_temp.m('Verde'))) ->> 'status',
  'separado', 'os três separados de uma vez, cada ioiô com o seu modelo');
select results_eq(
  $$ select (select separado from private.reward_models where id = pg_temp.m('Azul')),
            (select separado from private.reward_models where id = pg_temp.m('Verde')),
            (select reward_model_id from public.redemptions where id = pg_temp.b('a')),
            (select reward_model_id from public.redemptions where id = pg_temp.b('c')) $$,
  $$ values (1, 1, pg_temp.m('Azul'), null::bigint) $$,
  'o saldo de cada modelo e o modelo de cada ioiô; o kit sem modelo');
select is((select count(*)::integer from public.audit_log a
            where a.acao = 'resgate_avancado' and a.actor = pg_temp.u(20) and a.at = now()
              and a.entidade_id in (select x::text from unnest(pg_temp.ids('a', 'b', 'c')) as x)
              and a.dados ->> 'para' = 'separado'),
  3, 'um registro de auditoria por brinde');
select throws_ok($$ select pg_temp.avancar(pg_temp.ids('a', 'b', 'c'), 'entregue') $$,
  'shipment_changed', 'marcar como entregue o que nem foi enviado: recusado (o contador não anda duas vezes)');

-- ---------------------------------------------------------------------------------------------------------------------
-- Enviar: um código, um aviso e um e-mail com a lista
-- ---------------------------------------------------------------------------------------------------------------------
select throws_ok($$ select pg_temp.avancar(pg_temp.ids('a', 'b', 'c'), 'enviado', 'AB123456789BR') $$,
  '22023', 'tracking_link_required', 'enviar à casa pede o link');
select is(pg_temp.avancar(pg_temp.ids('a', 'b', 'c'), 'enviado', 'AB123456789BR',
                          'https://rastreamento.correios.com.br/app/index.php') ->> 'status',
  'enviado', 'os três enviados com um código só');
select is((select count(distinct rastreio)::integer from public.redemptions where id = any (pg_temp.ids('a', 'b', 'c')) and rastreio = 'AB123456789BR'),
  1, 'o mesmo código nos três');
select results_eq(
  $$ select tipo, titulo, link from public.notifications
      where user_id = pg_temp.u(1) and tipo in ('resgate_separado', 'resgate_enviado') and created_at = now() order by id $$,
  $$ values ('resgate_separado'::text, 'Seus 3 brindes estão sendo separados'::text, null::text),
            ('resgate_enviado', 'Seus 3 brindes foram enviados', 'https://rastreamento.correios.com.br/app/index.php') $$,
  'um aviso por passo, para o envio inteiro (o do envio com o link)');
select results_eq(
  $$ select e.dados ->> 'protocolo', jsonb_array_length(e.dados -> 'junto'), e.dados ->> 'rastreio'
       from private.email_saida e where e.user_id = pg_temp.u(1) and e.modelo = 'brinde_enviado' $$,
  $$ values ((select protocolo from public.redemptions where id = pg_temp.b('a')), 2, 'AB123456789BR'::text) $$,
  'um e-mail só: o primeiro brinde e os outros dois em junto');
select results_eq(
  $$ select (i ->> 'id')::bigint, jsonb_array_length(i -> 'brindes'), i ->> 'rastreio'
       from jsonb_array_elements(pg_temp.fila('enviado')) as i where i ->> 'participante' = 'Pessoa 1 Envio' $$,
  $$ values (pg_temp.b('a'), 3, 'AB123456789BR'::text) $$,
  'em Enviadas, o envio numa linha, com o rastreio');
select throws_ok($$ insert into private.email_saida (user_id, modelo, dados) values (pg_temp.u(1), 'brinde_enviado',
                      jsonb_build_object('protocolo', 'BALY-2026-000001', 'nome', 'Ioiô', 'rastreio', 'AB123456789BR',
                                         'link', 'https://rastreamento.correios.com.br/app/index.php', 'corrigido', false,
                                         'junto', jsonb_build_array(jsonb_build_object('protocolo', 'X', 'nome', 'Ioiô')))) $$,
  '23514', null, 'a fila recusa a lista junto fora do formato');

-- ---------------------------------------------------------------------------------------------------------------------
-- Um brinde só, pelo mesmo caminho; e entregue
-- ---------------------------------------------------------------------------------------------------------------------
select pg_temp.avancar(pg_temp.ids('e'), 'separado');
select is(pg_temp.avancar(pg_temp.ids('e'), 'enviado', 'BR987654321BR', 'https://rastreamento.correios.com.br/app/index.php') ->> 'status',
  'enviado', 'um envio de um brinde só');
select is((select titulo from public.notifications where user_id = pg_temp.u(2) and tipo = 'resgate_enviado' and created_at = now()),
  'Seu brinde foi enviado', 'com o aviso de sempre');
select is(pg_temp.avancar(pg_temp.ids('a', 'b', 'c'), 'entregue') ->> 'status', 'entregue', 'os três entregues de uma vez');
select results_eq(
  $$ select (select entregue from private.reward_parts where id = pg_temp.peca()),
            (select sum(entregue)::integer from public.reward_products where nome like 'Faixa Envio %' and created_at = now()) $$,
  $$ values (1, 3) $$,
  'os contadores de entregue: o fardo de c e um por prêmio');
select throws_ok($$ select public.advance_redemptions(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.ids('f'), 'separado', null, null, null) $$,
  '42501', 'forbidden', 'a gestão não avança');

-- Enviados para endereços diferentes com o mesmo código (como antes da S-22, sem conferir o endereço): não são o mesmo
-- envio, nem no detalhe nem na entrega.
select pg_temp.avancar(pg_temp.ids(x), 'separado') from unnest(array['f', 'g']) as x;
select pg_temp.avancar(pg_temp.ids(x), 'enviado', 'FF111111111BR', 'https://rastreamento.correios.com.br/app/index.php')
  from unnest(array['f', 'g']) as x;
select results_eq(
  $$ select (x ->> 'id')::bigint
       from jsonb_array_elements(public.shipment_for_logistics(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.b('f')) -> 'brindes') as x $$,
  $$ values (pg_temp.b('f')) $$,
  'o envio de f (enviado) não leva g, do mesmo código e outro endereço');
select throws_ok($$ select pg_temp.avancar(pg_temp.ids('f', 'g'), 'entregue') $$,
  '22023', 'redemptions_not_grouped', 'nem a entrega junta os dois');
update public.profiles set status = 'sinalizado' where id = pg_temp.u(2);
select throws_ok($$ select pg_temp.avancar(pg_temp.ids('e'), 'entregue') $$,
  '42501', 'account_flagged', 'conta sinalizada: o envio não avança');

-- ---------------------------------------------------------------------------------------------------------------------
-- S-31 (P-396): só parte do envio. P4 tem m (ioiô), n e o aprovados no mesmo endereço: m e n vão na caixa; o fica
-- para outro envio.
-- ---------------------------------------------------------------------------------------------------------------------
insert into auth.users (id, email, email_confirmed_at) values (pg_temp.u(4), 'envio-pessoa-4@teste.local', now());
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, status, origem)
values (pg_temp.u(4), 'Pessoa 4 Envio', pg_temp.h('cpf-p4'), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'ativo', 'teste');
insert into s values ('p4', pg_temp.u(4), tests.sessao(pg_temp.u(4)));
insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, reservado, ativo, por_modelo)
select 'Faixa Envio ' || x.nome, 98950 + x.n, 'Modelo ' || x.nome, 10, 10, 1, false, x.nome = 'm'
  from unnest(array['m', 'n', 'o']) with ordinality as x (nome, n);
insert into b
select x.nome, private.conceder_brinde(pg_temp.u(4), w.id, w.nome, w.faixa_pontos, pg_temp.u(4))
  from unnest(array['m', 'n', 'o']) as x (nome)
  join public.reward_products w on w.nome = 'Faixa Envio ' || x.nome and w.created_at = now()
 order by x.nome;
select public.set_profile_address(pg_temp.uid('p4'), pg_temp.sid('p4'), pg_temp.cifra('end-4'), pg_temp.h('end-4'));
select public.set_profile_data(pg_temp.uid('p4'), pg_temp.sid('p4'), 'Pessoa 4 Envio', '1990-01-15', pg_temp.cifra('cel-4'), 'SP');
select public.redemption_review_person(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.b('m'));
select public.release_redemptions(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.ids('m', 'n', 'o'));
select is(pg_temp.avancar(pg_temp.ids('m', 'n'), 'separado',
                          p_modelos => jsonb_build_object(pg_temp.b('m')::text, pg_temp.m('Azul'))) ->> 'status',
  'separado', 'S-31: separa dois dos três');
select is(pg_temp.status('m', 'n', 'o'), 'separado,separado,aprovado', 'S-31: o terceiro continua aprovado');
select is(pg_temp.avancar(pg_temp.ids('m', 'n'), 'enviado', 'DD444444444BR',
                          'https://rastreamento.correios.com.br/app/index.php') ->> 'status',
  'enviado', 'S-31: envia os dois separados, sem esperar o terceiro');
select results_eq(
  $$ select d.status, d.rastreio, d.prazo_postagem_ate is not null from public.redemptions d where d.id = pg_temp.b('o') $$,
  $$ values ('aprovado'::text, null::text, true) $$,
  'S-31: o terceiro sem rastreio, com o próprio prazo');
select results_eq(
  $$ select titulo from public.notifications
      where user_id = pg_temp.u(4) and tipo = 'resgate_enviado' and created_at = now() order by id $$,
  $$ values ('Seus 2 brindes foram enviados'::text) $$,
  'S-31: o aviso fala só dos dois enviados');
select results_eq(
  $$ select e.dados ->> 'protocolo', jsonb_array_length(e.dados -> 'junto')
       from private.email_saida e where e.user_id = pg_temp.u(4) and e.modelo = 'brinde_enviado' $$,
  $$ values ((select protocolo from public.redemptions where id = pg_temp.b('m')), 1) $$,
  'S-31: e o e-mail também');
select results_eq(
  $$ select (x ->> 'id')::bigint
       from jsonb_array_elements(public.shipment_for_logistics(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.b('o')) -> 'brindes') as x $$,
  $$ values (pg_temp.b('o')) $$,
  'S-31: o terceiro abre num envio só dele');
select pg_temp.avancar(pg_temp.ids('o'), 'separado');
select pg_temp.avancar(pg_temp.ids('o'), 'enviado', 'EE555555555BR', 'https://rastreamento.correios.com.br/app/index.php');
select results_eq(
  $$ select d.status, d.rastreio from public.redemptions d where d.id = any (pg_temp.ids('m', 'n', 'o')) order by d.id $$,
  $$ values ('enviado'::text, 'DD444444444BR'::text), ('enviado', 'DD444444444BR'), ('enviado', 'EE555555555BR') $$,
  'S-31: e sai depois, com o próprio código');

select * from finish();
rollback;
