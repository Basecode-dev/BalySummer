-- estoque_por_item (S-28, P-371 e P-372, 01/12/2026): o nome de cada item no estoque (`reward_products.nome_no_estoque`,
-- fora do GRANT do participante, preenchido nas faixas que levam o fardo e devolvido pela `stock_list`) e o ritmo das
-- concessões (`stock_pace`: as não canceladas dos últimos 14 dias, por faixa; leitura da logística, do auditor e da
-- gestão, só pelo servidor).
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só as faixas que este arquivo criou (o
-- prefixo `S28` dos nomes só existe aqui).
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('00000059-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('estoque-por-item:' || p, 'sha256'), 'hex');
$$;

-- Participantes 1 a 5 (um brinde por pessoa e faixa); equipe: A auditor, G gestão, L logística e R leitura.
insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 's28-' || n || '@teste.local', now() from unnest(array[1, 2, 3, 4, 5, 20, 22, 24, 25]) as n;
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, status, origem)
select pg_temp.u(n), 'Sintética S28 ' || n, pg_temp.h('cpf-' || n), 'v1:aXY=:Y2lmcmE=:dGFn', date '1990-01-15', 'ativo',
       'teste'
  from unnest(array[1, 2, 3, 4, 5]) as n;
insert into public.admin_roles (user_id, papel, nome, cpf_hash, origem, ativado_em, adm) values
  (pg_temp.u(20), 'auditor',   'Ana S28', pg_temp.h('cpf-a'), 'teste', now(), false),
  (pg_temp.u(22), 'gestao',    'Gil S28', pg_temp.h('cpf-g'), 'teste', now(), false),
  (pg_temp.u(24), 'logistica', 'Lia S28', pg_temp.h('cpf-l'), 'teste', now(), false),
  (pg_temp.u(25), 'leitura',   'Rui S28', pg_temp.h('cpf-r'), 'teste', now(), false);
create temp table s (nome text primary key, uid uuid not null, sid uuid not null) on commit drop;
insert into s values
  ('p1', pg_temp.u(1), tests.sessao(pg_temp.u(1))),
  ('a',  pg_temp.u(20), tests.sessao(pg_temp.u(20), 'aal2', interval '0', true)),
  ('g',  pg_temp.u(22), tests.sessao(pg_temp.u(22), 'aal2', interval '0', true)),
  ('l',  pg_temp.u(24), tests.sessao(pg_temp.u(24), 'aal2', interval '0', true)),
  ('r',  pg_temp.u(25), tests.sessao(pg_temp.u(25), 'aal2', interval '0', true));
create function pg_temp.uid(p text) returns uuid language sql as $$ select s.uid from s where s.nome = p $$;
create function pg_temp.sid(p text) returns uuid language sql as $$ select s.sid from s where s.nome = p $$;

-- Duas faixas inativas (fora do site): Com, com o nome no estoque e brindes; Sem, só com brindes fora da janela.
insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, ativo, nome_no_estoque)
values ('S28 Com + 01 Bola', 98281, 'Bola S28', 10, 50, false, 'S28 Bola'),
       ('S28 Sem', 98282, 'Sem S28', 10, 50, false, null);
create function pg_temp.w(p text) returns bigint language sql stable as $$
  select w.id from public.reward_products w where w.nome like 'S28 ' || p || '%' and w.created_at = now();
$$;

-- Os brindes (direto na tabela, com a data de concessão de cada caso): na faixa Com, dois na janela (hoje e há 13
-- dias), um cancelado na janela e um de 15 dias atrás; na faixa Sem, só um de 20 dias atrás.
insert into public.redemptions (user_id, reward_product_id, pontos, status, entrega, idempotency_key, origem,
                                cancelado_motivo, created_at)
values (pg_temp.u(1), pg_temp.w('Com'), 10, 'disponivel', 'casa', gen_random_uuid(), 'faixa', null, now()),
       (pg_temp.u(2), pg_temp.w('Com'), 10, 'disponivel', 'casa', gen_random_uuid(), 'faixa', null,
        now() - interval '13 days'),
       (pg_temp.u(3), pg_temp.w('Com'), 10, 'cancelado', 'casa', gen_random_uuid(), 'faixa', 'teste S28',
        now() - interval '1 day'),
       (pg_temp.u(4), pg_temp.w('Com'), 10, 'disponivel', 'casa', gen_random_uuid(), 'faixa', null,
        now() - interval '15 days'),
       (pg_temp.u(5), pg_temp.w('Sem'), 10, 'disponivel', 'casa', gen_random_uuid(), 'faixa', null,
        now() - interval '20 days');

create function pg_temp.ritmo(p text) returns jsonb language sql as $$
  select public.stock_pace(pg_temp.uid(p), pg_temp.sid(p));
$$;
create function pg_temp.concedidos(p_faixa text) returns integer language sql as $$
  select (f ->> 'concedidos')::integer
    from jsonb_array_elements(pg_temp.ritmo('l') -> 'faixas') f
   where (f ->> 'premio_id')::bigint = pg_temp.w(p_faixa);
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 1. O nome no estoque
-- ---------------------------------------------------------------------------------------------------------------------
select has_column('public', 'reward_products', 'nome_no_estoque', 'a faixa tem o nome do item no estoque');
select throws_ok(format('update public.reward_products set nome_no_estoque = %L where id = %s', ' Bola',
                        pg_temp.w('Com')),
                 '23514', null, 'o nome no estoque não começa nem termina com espaço');
select throws_ok(format('update public.reward_products set nome_no_estoque = %L where id = %s', repeat('x', 41),
                        pg_temp.w('Com')),
                 '23514', null, 'e tem até 40 caracteres');
select ok(not has_column_privilege('anon', 'public.reward_products', 'nome_no_estoque', 'SELECT'),
          'o visitante não lê o nome no estoque');
select ok(not has_column_privilege('authenticated', 'public.reward_products', 'nome_no_estoque', 'SELECT'),
          'nem o participante');
select is((select count(*)::integer
             from public.reward_products w
            where w.peca_id is not null and not w.por_modelo and w.faixa_pontos in (45, 75, 200)
              and w.nome_no_estoque is distinct from
                  case w.faixa_pontos when 45 then 'Energito' when 75 then 'Minicooler' else 'Kit Caixa Baly Verão' end),
          0, 'as faixas de 45, 75 e 200 que levam o fardo têm o nome do item (Energito, Minicooler e o kit)');
select is((select f ->> 'nome_no_estoque'
             from jsonb_array_elements(public.stock_list(pg_temp.uid('l'), pg_temp.sid('l'))) f
            where (f ->> 'premio_id')::bigint = pg_temp.w('Com')),
          'S28 Bola', 'a stock_list devolve o nome no estoque');
select ok((select f ? 'nome_no_estoque' and f -> 'nome_no_estoque' = 'null'::jsonb
             from jsonb_array_elements(public.stock_list(pg_temp.uid('l'), pg_temp.sid('l'))) f
            where (f ->> 'premio_id')::bigint = pg_temp.w('Sem')),
          'e nulo na faixa sem o nome');

-- ---------------------------------------------------------------------------------------------------------------------
-- 2. O ritmo das concessões
-- ---------------------------------------------------------------------------------------------------------------------
select has_index('public', 'redemptions', 'redemptions_created_at_idx',
                 'a janela de 14 dias usa o índice de created_at (o da migração resumo)');
select hasnt_index('public', 'redemptions', 'redemptions_created_idx',
                   'sem o índice repetido que a estoque_por_item criou (o Performance Advisor acusou)');
select is((pg_temp.ritmo('l') ->> 'dias')::integer, 14, 'o ritmo é dos últimos 14 dias');
select ok((pg_temp.ritmo('l') ->> 'desde')::timestamptz = now() - interval '14 days', 'a partir de agora menos 14 dias');
select is(pg_temp.concedidos('Com'), 2, 'contam só as concessões não canceladas criadas na janela');
select is(pg_temp.concedidos('Sem'), null, 'a faixa sem concessão na janela não aparece');
select is((select count(*)::integer
             from jsonb_array_elements(pg_temp.ritmo('l') -> 'faixas') f
            where (f ->> 'concedidos')::integer <= 0),
          0, 'nenhuma faixa com zero na lista');

-- ---------------------------------------------------------------------------------------------------------------------
-- 3. Quem lê: logística, auditor e gestão, só pelo servidor
-- ---------------------------------------------------------------------------------------------------------------------
select is(jsonb_typeof(pg_temp.ritmo('a') -> 'faixas'), 'array', 'o auditor lê o ritmo');
select is(jsonb_typeof(pg_temp.ritmo('g') -> 'faixas'), 'array', 'a gestão lê o ritmo');
select throws_ok($$ select pg_temp.ritmo('r') $$, '42501', 'forbidden', 'o papel de leitura, não');
select throws_ok($$ select pg_temp.ritmo('p1') $$, '42501', 'forbidden', 'nem o participante');
select ok(not has_function_privilege('anon', 'public.stock_pace(uuid, uuid)', 'EXECUTE'), 'o visitante não chama');
select ok(not has_function_privilege('authenticated', 'public.stock_pace(uuid, uuid)', 'EXECUTE'),
          'o participante não chama pela API');
select ok(has_function_privilege('service_role', 'public.stock_pace(uuid, uuid)', 'EXECUTE'), 'o servidor chama');

select * from finish();
rollback;
