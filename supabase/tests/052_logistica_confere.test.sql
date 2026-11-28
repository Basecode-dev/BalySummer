-- logistica_confere (S-20, P-345, 26/11/2026): a logística também confere os pedidos de resgate (fila, pedido,
-- confirmar, devolver e cancelar o que está em conferência), com as mesmas regras do auditor e da gestão (conflito de
-- interesse, abrir antes de confirmar, auditoria). O `cancel_redemption` decide pela situação do pedido: em
-- conferência, quem confere; depois dela, só a logística. A leitura continua fora; a logística continua sem moderar.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou.
begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('52000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('logistica-confere:' || p, 'sha256'), 'hex');
$$;
create function pg_temp.cifra(p text) returns text language sql immutable as $$
  select 'v1:aXY=:' || encode(convert_to(p, 'UTF8'), 'base64') || ':dGFn';
$$;

update public.settings set valor = 'false' where chave = 'modo_instabilidade';

-- P1 e P2 participantes; L logística; M logística e N auditor no mesmo aparelho de P2 (conflito); A auditor; G gestão;
-- R leitura.
insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 'logistica-confere-' || n || '@teste.local', now() from unnest(array[1, 2, 20, 21, 22, 23, 24, 25]) as n;
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, status, origem) values
  (pg_temp.u(1), 'Paula Confere', pg_temp.h('cpf-p1'), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'ativo', 'teste'),
  (pg_temp.u(2), 'Pedro Confere', pg_temp.h('cpf-p2'), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'ativo', 'teste');
insert into public.admin_roles (user_id, papel, nome, cpf_hash, origem, ativado_em) values
  (pg_temp.u(20), 'logistica', 'Lia Logística', pg_temp.h('cpf-l'), 'teste', now()),
  (pg_temp.u(21), 'logistica', 'Mel Logística', pg_temp.h('cpf-m'), 'teste', now()),
  (pg_temp.u(22), 'auditor',   'Ana Auditora',  pg_temp.h('cpf-a'), 'teste', now()),
  (pg_temp.u(23), 'gestao',    'Gil Gestão',    pg_temp.h('cpf-g'), 'teste', now()),
  (pg_temp.u(24), 'leitura',   'Rui Leitura',   pg_temp.h('cpf-r'), 'teste', now()),
  (pg_temp.u(25), 'auditor',   'Noé Auditor',   pg_temp.h('cpf-n'), 'teste', now());
insert into private.staff_devices (device_hash, user_id) values
  (pg_temp.h('aparelho-m'), pg_temp.u(21)), (pg_temp.h('aparelho-n'), pg_temp.u(25));
insert into private.devices (device_hash, user_id) values
  (pg_temp.h('aparelho-m'), pg_temp.u(2)), (pg_temp.h('aparelho-n'), pg_temp.u(2));
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s values
  ('p1', pg_temp.u(1), tests.sessao(pg_temp.u(1))),
  ('p2', pg_temp.u(2), tests.sessao(pg_temp.u(2))),
  ('l', pg_temp.u(20), tests.sessao(pg_temp.u(20), 'aal2', interval '0', true)),
  ('m', pg_temp.u(21), tests.sessao(pg_temp.u(21), 'aal2', interval '0', true)),
  ('a', pg_temp.u(22), tests.sessao(pg_temp.u(22), 'aal2', interval '0', true)),
  ('g', pg_temp.u(23), tests.sessao(pg_temp.u(23), 'aal2', interval '0', true)),
  ('r', pg_temp.u(24), tests.sessao(pg_temp.u(24), 'aal2', interval '0', true)),
  ('n', pg_temp.u(25), tests.sessao(pg_temp.u(25), 'aal2', interval '0', true));
create function pg_temp.uid(p text) returns uuid language sql as $$ select s.uid from s where s.nome = p $$;
create function pg_temp.sid(p text) returns uuid language sql as $$ select s.sid from s where s.nome = p $$;

-- Cinco brindes de P1 (a confirmar, b devolver, c cancelar na conferência, d confirmar sem abrir, e para o auditor e a
-- gestão tentarem cancelar depois da conferência) e dois de P2 (p2 fica em conferência; p2b é confirmado pela L, para
-- o conflito depois da conferência). Com o endereço e o celular no Perfil, vão sozinhos para a conferência
-- (regulamento_vs3).
insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, ativo)
select 'Faixa Confere ' || x, 98700 + n, 'Modelo C' || x, 10, 10, false
  from unnest(array['a', 'b', 'c', 'd', 'e', 'p2', 'p2b']) with ordinality as t (x, n);
create temp table b (nome text primary key, id bigint not null) on commit drop;
insert into b
select substr(w.nome, 15), private.conceder_brinde(case when w.nome like 'Faixa Confere p2%' then pg_temp.u(2) else pg_temp.u(1) end,
                                                   w.id, w.nome, w.faixa_pontos,
                                                   case when w.nome like 'Faixa Confere p2%' then pg_temp.u(2) else pg_temp.u(1) end)
  from public.reward_products w where w.nome like 'Faixa Confere %' and w.created_at = now();
update public.reward_products set reservado = 1 where nome like 'Faixa Confere %' and created_at = now();
select public.set_profile_address(pg_temp.uid('p1'), pg_temp.sid('p1'), pg_temp.cifra('end-1'), pg_temp.h('end-1'));
select public.set_profile_data(pg_temp.uid('p1'), pg_temp.sid('p1'), 'Paula Confere', '1990-01-15', pg_temp.cifra('cel-1'), 'SP');
select public.set_profile_address(pg_temp.uid('p2'), pg_temp.sid('p2'), pg_temp.cifra('end-2'), pg_temp.h('end-2'));
select public.set_profile_data(pg_temp.uid('p2'), pg_temp.sid('p2'), 'Pedro Confere', '1990-01-15', pg_temp.cifra('cel-2'), 'SP');
create function pg_temp.b(p text) returns bigint language sql as $$ select b.id from b where b.nome = p $$;
create function pg_temp.status(p text) returns text language sql as $$
  select d.status from public.redemptions d where d.id = pg_temp.b(p)
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- As funções e as telas
-- ---------------------------------------------------------------------------------------------------------------------
select is((select count(*)::integer from pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and p.proname = any (array['redemptions_for_review', 'redemption_review_detail', 'release_redemption',
                                         'return_redemption', 'cancel_redemption'])
              and pg_get_functiondef(p.oid)
                  like '%private.papel(p_user_id, p_session_id, ''auditor'', ''gestao'', ''logistica'')%'),
  5, 'as 5 funções da conferência aceitam auditor, gestão e logística');
select is(private.telas_do_papel('logistica'), array['conferencia', 'participantes', 'resgates', 'resumo', 'estoque'],
  'a logística ganha "Auditar resgates", antes de Entregas');
select ok(not private.telas_do_papel('leitura') && array['moderacao', 'conferencia']
          and not private.telas_do_papel('logistica') && array['moderacao'],
  'a leitura continua sem conferir; a logística, sem moderar (a planilha de participantes ela tem desde a S-25)');
select is((select count(*)::integer from public.redemptions d where d.id in (select id from b) and d.status = 'solicitado'),
  7, 'os sete brindes estão em conferência');

-- ---------------------------------------------------------------------------------------------------------------------
-- A conferência pela logística
-- ---------------------------------------------------------------------------------------------------------------------
select is((select count(*)::integer from jsonb_array_elements(
             public.redemptions_for_review(pg_temp.uid('l'), pg_temp.sid('l'), (select min(id) from b) - 1, 200) -> 'itens') as i
            where (i ->> 'id')::bigint in (select id from b)),
  7, 'a logística vê a fila da conferência');
select is(public.redemption_review_detail(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.b('a')) ->> 'endereco_enc',
  pg_temp.cifra('end-1'), 'a logística abre o pedido');
select ok(exists (select 1 from public.audit_log a
                   where a.actor = pg_temp.u(20) and a.acao = 'endereco_visto'
                     and a.entidade_id = pg_temp.b('a')::text and a.at = now()),
  'a abertura fica auditada com o nome dela');
select is(public.release_redemption(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.b('a')) ->> 'status', 'aprovado',
  'a logística confirma o pedido (vai para Entregas)');
select results_eq(
  $$ select e.status, e.por from public.redemption_events e where e.redemption_id = pg_temp.b('a') and e.status = 'aprovado' $$,
  $$ values ('aprovado'::text, pg_temp.u(20)) $$,
  'a confirmação fica com o nome de quem conferiu');
select throws_ok($$ select public.release_redemption(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.b('d')) $$,
  'redemption_changed', 'confirmar sem abrir o pedido continua recusado (D30)');
select is(public.return_redemption(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.b('b'), 'O CEP não bate com a cidade.') ->> 'status',
  'disponivel', 'a logística devolve o pedido para correção');
select is(public.cancel_redemption(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.b('c'), 'cadastro com sinais de fraude') ->> 'status',
  'cancelado', 'a logística cancela o pedido em conferência');

-- ---------------------------------------------------------------------------------------------------------------------
-- Conflito de interesse (M no mesmo aparelho de P2)
-- ---------------------------------------------------------------------------------------------------------------------
select is(public.redemption_review_detail(pg_temp.uid('m'), pg_temp.sid('m'), pg_temp.b('p2')),
  '{"ok": false, "motivo": "conflict_of_interest"}'::jsonb, 'o conflito de interesse vale para a logística (abrir)');
select is(public.cancel_redemption(pg_temp.uid('m'), pg_temp.sid('m'), pg_temp.b('p2'), 'cancelamento pela colega'),
  '{"ok": false, "motivo": "conflict_of_interest"}'::jsonb, 'e para cancelar em conferência');
select is((select count(*)::integer from public.audit_log a
            where a.acao = 'conflito_interesse_barrado' and a.actor = pg_temp.u(21) and a.at = now()
              and a.entidade_id = pg_temp.b('p2')::text and a.dados ->> 'etapa' = 'cancelar'),
  1, 'a tentativa de cancelar vira alerta à gestão');
select is(public.release_redemption(pg_temp.uid('m'), pg_temp.sid('m'), pg_temp.b('p2')),
  '{"ok": false, "motivo": "conflict_of_interest"}'::jsonb, 'e para confirmar');
select is(public.cancel_redemption(pg_temp.uid('n'), pg_temp.sid('n'), pg_temp.b('p2'), 'cancelamento pelo colega'),
  '{"ok": false, "motivo": "conflict_of_interest"}'::jsonb, 'o conflito também barra o auditor ao cancelar em conferência');
select is(pg_temp.status('p2'), 'solicitado', 'o pedido barrado continua em conferência');
select public.redemption_review_detail(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.b('p2b'));
select public.release_redemption(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.b('p2b'));
select is(public.cancel_redemption(pg_temp.uid('n'), pg_temp.sid('n'), pg_temp.b('p2b'), 'cancelamento pelo colega'),
  '{"ok": false, "motivo": "conflict_of_interest"}'::jsonb,
  'depois da conferência, o auditor ligado ao participante continua barrado pelo conflito (e vira alerta), como antes');
select is(pg_temp.status('p2b'), 'aprovado', 'e o pedido segue com a logística');

-- ---------------------------------------------------------------------------------------------------------------------
-- Depois da conferência: só a logística cancela
-- ---------------------------------------------------------------------------------------------------------------------
select is(public.redemption_review_detail(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.b('e')) ->> 'ok', 'true',
  'a logística abre o pedido e');
select is(public.release_redemption(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.b('e')) ->> 'status', 'aprovado',
  'e o confirma');
select throws_ok($$ select public.cancel_redemption(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.b('e'), 'cancelamento pelo auditor') $$,
  'redemption_not_cancellable', 'o auditor continua sem cancelar o que já está com a logística');
select throws_ok($$ select public.cancel_redemption(pg_temp.uid('g'), pg_temp.sid('g'), pg_temp.b('e'), 'cancelamento pela gestão') $$,
  'redemption_not_cancellable', 'a gestão também');
select is(public.cancel_redemption(pg_temp.uid('l'), pg_temp.sid('l'), pg_temp.b('a'), 'participante desistiu do brinde') ->> 'status',
  'cancelado', 'a logística continua cancelando o que já está com ela');
select is(public.cancel_redemption(pg_temp.uid('a'), pg_temp.sid('a'), pg_temp.b('d'), 'cancelamento pelo auditor') ->> 'status',
  'cancelado', 'o auditor continua cancelando em conferência');

-- ---------------------------------------------------------------------------------------------------------------------
-- Quem continua fora
-- ---------------------------------------------------------------------------------------------------------------------
select throws_ok($$ select public.redemptions_for_review(pg_temp.uid('r'), pg_temp.sid('r'), null, 20) $$, '42501', 'forbidden',
  'a leitura continua sem conferir');
select throws_ok($$ select public.cancel_redemption(pg_temp.uid('r'), pg_temp.sid('r'), pg_temp.b('p2'), 'cancelamento pela leitura') $$,
  '42501', 'forbidden', 'nem cancelar');
select throws_ok($$ select public.moderation_queue_stats(pg_temp.uid('l'), pg_temp.sid('l')) $$, '42501', 'forbidden',
  'a logística continua sem moderar cupons');

select * from finish();
rollback;
