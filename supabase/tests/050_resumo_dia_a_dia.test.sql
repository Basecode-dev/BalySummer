-- resumo_dia_a_dia (S-18, 26/11/2026): no Resumo, dias únicos no lugar das faixas. A fila de moderação por dia útil
-- (de 0 até o cupom mais antigo), os prazos de postagem por dia corrido (negativo: atrasado) e a série da campanha
-- inteira (no mínimo 30 dias fechados, no máximo 200), com as faixas antigas mantidas para o site de antes do `aplicar`.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou (deltas) ou
-- regras que valem para qualquer dado (contíguo, somas, faixas).
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

-- O instantâneo já sai com as chaves novas (a migração o refaz no fim).
select ok((select (m.dados -> 'fila') ? 'por_dia' and m.dados ? 'prazos_por_dia' from private.resumo_minuto m where m.id = 1),
  'o instantâneo já tem a fila por dia útil e os prazos por dia');

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('50000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('resumo50:' || p, 'sha256'), 'hex');
$$;
create function pg_temp.hoje() returns date language sql stable as $$
  select (now() at time zone 'America/Sao_Paulo')::date;
$$;
create function pg_temp.chave(n integer) returns char(44) language sql immutable as $$
  select ('35261195000000000000' || '65' || '001' || lpad(n::text, 9, '0') || '1' || '95959595' || '0')::char(44);
$$;
create function pg_temp.chaves(j jsonb) returns text language sql immutable as $$
  select string_agg(k, ',' order by k collate "C") from jsonb_object_keys(j) as k;
$$;
-- Os itens de uma lista por dia de uma resposta guardada: (chave do dia, total).
create function pg_temp.itens(p text, p_caminho text[], p_campo text) returns table (k integer, n integer)
language sql stable as $$
  select (e ->> p_campo)::integer, (e ->> 'total')::integer
    from jsonb_array_elements(current_setting(p)::jsonb #> p_caminho) as e;
$$;
-- O que mudou de uma resposta para outra, dia a dia (só os dias que mudaram).
create function pg_temp.delta(p_antes text, p_depois text, p_caminho text[], p_campo text) returns jsonb
language sql stable as $$
  select coalesce(jsonb_object_agg(x.k, x.d), '{}'::jsonb)
    from (select coalesce(a.k, b.k) as k, coalesce(b.n, 0) - coalesce(a.n, 0) as d
            from pg_temp.itens(p_antes, p_caminho, p_campo) a
            full join pg_temp.itens(p_depois, p_caminho, p_campo) b on b.k = a.k) x
   where x.d <> 0;
$$;
-- A série cobre os dias fechados desde o primeiro do diário (no mínimo 30, no máximo 200) e hoje.
create function pg_temp.n_fechados() returns integer language sql stable as $$
  select greatest(30, least(200, pg_temp.hoje() - coalesce((select min(x.dia) from private.resumo_diario x), pg_temp.hoje())));
$$;

insert into auth.users (id, email)
select pg_temp.u(n), 'resumo50-' || n || '@teste.local' from unnest(array[1, 2, 10, 11, 12, 13, 14, 15]) as n;
insert into public.admin_roles (user_id, papel, nome, origem, ativado_em) values
  (pg_temp.u(1), 'gestao', 'Resumo50 Gestão', 'teste', now()),
  (pg_temp.u(2), 'logistica', 'Resumo50 Logística', 'teste', now());
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, origem, uf, created_at)
select pg_temp.u(n), 'Participante Resumo50 ' || n, pg_temp.h('cpf-' || n), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'teste',
       'SP', now() - interval '60 days'
  from unnest(array[10, 11, 12, 13, 14, 15]) as n;
create temp table s (nome text primary key, sid uuid not null) on commit drop;
insert into s values
  ('g', tests.sessao(pg_temp.u(1), 'aal2', interval '0', true)),
  ('l', tests.sessao(pg_temp.u(2), 'aal2', interval '0', true));
create function pg_temp.resumo(n integer, p text) returns jsonb language sql as $$
  select public.admin_resumo(pg_temp.u(n), (select s.sid from s where s.nome = p));
$$;

-- Antes
select private.resumo_recalcular_minuto();
select set_config('t.c0', pg_temp.resumo(1, 'g')::text, true);
select set_config('t.l0', pg_temp.resumo(2, 'l')::text, true);

-- Quatro cupons na fila (hoje, 3, 7 e 30 dias corridos) e cinco pedidos: atrasado há meio dia (−1), dois com 1,5 dia
-- (2), um com 29,5 dias (30) e um enviado (não conta).
create temp table idades (n integer, idade interval) on commit drop;
insert into idades values (50001, interval '0'), (50002, interval '3 days'), (50003, interval '7 days'),
                          (50004, interval '30 days');
insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, pontos_declarados, status,
                             created_at)
select pg_temp.u(10), pg_temp.chave(i.n), '95000000000000', 'SP', '2611', '001', lpad(i.n::text, 9, '0'), 10, 'em_analise',
       now() - i.idade
  from idades i;
insert into public.reward_products (nome, faixa_pontos, modelo, estoque_total, reservado, entregue, ativo) values
  ('Resumo50 Faixa', 98101, 'Modelo R50', 10, 5, 0, false);
insert into public.redemptions (user_id, reward_product_id, pontos, status, entrega, idempotency_key, origem,
                                confirmado_em, prazo_postagem_ate, created_at)
select pg_temp.u(x.dono), (select w.id from public.reward_products w where w.nome = 'Resumo50 Faixa' and w.created_at = now()),
       1, x.status, 'retirada', gen_random_uuid(), 'faixa', now() - interval '10 days', now() + x.prazo,
       now() - interval '10 days'
  from (values (11, 'solicitado', interval '36 hours'), (12, 'aprovado', interval '-12 hours'),
               (13, 'separado', interval '29 days 12 hours'), (14, 'enviado', interval '1 day'),
               (15, 'separado', interval '36 hours')) as x (dono, status, prazo);

-- Depois (o instantâneo com mais de 60 s é refeito por quem chega)
update private.resumo_minuto set calculado_em = now() - interval '61 seconds';
select set_config('t.c1', pg_temp.resumo(1, 'g')::text, true);
select set_config('t.l1', pg_temp.resumo(2, 'l')::text, true);

-- =====================================================================================================================
-- Fila por dia útil
-- =====================================================================================================================
select is(pg_temp.chaves(current_setting('t.c1')::jsonb -> 'fila'), 'fora_do_prazo,mais_antigo_em,por_dia,por_idade,total',
  'a fila tem as faixas (do site de antes do aplicar) e o por_dia');
select is(pg_temp.chaves(current_setting('t.c1')::jsonb #> '{fila,por_dia,0}'), 'dias_uteis,total',
  'cada dia da fila: dias_uteis e total');
select is(pg_temp.delta('t.c0', 't.c1', '{fila,por_dia}', 'dias_uteis'),
  (select jsonb_object_agg(x.k, x.n)
     from (select private.dias_uteis(((now() - i.idade) at time zone 'America/Sao_Paulo')::date, pg_temp.hoje()) as k,
                  count(*)::integer as n
             from idades i group by 1) x),
  'fila: +1 no dia útil de cada cupom criado (de segunda a sexta, desde o envio)');
select is(
  array(select (e ->> 'dias_uteis')::integer
          from jsonb_array_elements(current_setting('t.c1')::jsonb #> '{fila,por_dia}') with ordinality as t (e, o)
         order by t.o),
  array(select generate_series(0, jsonb_array_length(current_setting('t.c1')::jsonb #> '{fila,por_dia}') - 1)),
  'fila: um item por dia útil, de 0 em diante, sem buraco (os dias sem cupom com zero)');
select is((select sum(i.n)::integer from pg_temp.itens('t.c1', '{fila,por_dia}', 'dias_uteis') i),
  (current_setting('t.c1')::jsonb #>> '{fila,total}')::integer, 'fila: a soma dos dias é o total da fila');
select is(
  (select array[(e ->> 'dias_uteis')::integer, least((e ->> 'total')::integer, 1)]
     from jsonb_array_elements(current_setting('t.c1')::jsonb #> '{fila,por_dia}') with ordinality as t (e, o)
    order by t.o desc limit 1),
  array[private.dias_uteis(((current_setting('t.c1')::jsonb #>> '{fila,mais_antigo_em}')::timestamptz
                             at time zone 'America/Sao_Paulo')::date, pg_temp.hoje()), 1],
  'fila: o último dia é o do cupom mais antigo, com pelo menos um cupom');
select is(
  (select array_agg((e ->> 'total')::integer order by t.o)
     from jsonb_array_elements(current_setting('t.c1')::jsonb #> '{fila,por_idade}') with ordinality as t (e, o))
    || (current_setting('t.c1')::jsonb #>> '{fila,fora_do_prazo}')::integer,
  (select array[coalesce(sum(i.n) filter (where i.k between 0 and 1), 0), coalesce(sum(i.n) filter (where i.k between 2 and 3), 0),
                coalesce(sum(i.n) filter (where i.k between 4 and 5), 0), coalesce(sum(i.n) filter (where i.k between 6 and 10), 0),
                coalesce(sum(i.n) filter (where i.k > 10), 0), coalesce(sum(i.n) filter (where i.k > 10), 0)]::integer[]
     from pg_temp.itens('t.c1', '{fila,por_dia}', 'dias_uteis') i),
  'fila: as faixas antigas e o fora do prazo batem com os dias');

-- =====================================================================================================================
-- Prazos de postagem por dia
-- =====================================================================================================================
select is(pg_temp.chaves(current_setting('t.c1')::jsonb -> 'prazos_por_dia' -> 0), 'dias,total',
  'cada dia de prazo: dias e total');
select is(pg_temp.delta('t.c0', 't.c1', '{prazos_por_dia}', 'dias'), '{"-1": 1, "2": 2, "30": 1}'::jsonb,
  'prazos: atrasado há meio dia em −1, 1,5 dia em 2 (o de hoje conta), 29,5 dias em 30; o enviado não conta');
select is(
  array(select (e ->> 'dias')::integer
          from jsonb_array_elements(current_setting('t.c1')::jsonb -> 'prazos_por_dia') with ordinality as t (e, o)
         order by t.o),
  array(select generate_series((current_setting('t.c1')::jsonb #>> '{prazos_por_dia,0,dias}')::integer,
                               (current_setting('t.c1')::jsonb #>> '{prazos_por_dia,-1,dias}')::integer)),
  'prazos: um item por dia, do mais atrasado ao mais longe, sem buraco');
select is(
  (select array[sum(i.n), coalesce(sum(i.n) filter (where i.k < 0), 0)]::integer[]
     from pg_temp.itens('t.c1', '{prazos_por_dia}', 'dias') i),
  (select array[(p ->> 'em_dia')::integer + (p ->> 'ate_7_dias')::integer + (p ->> 'ate_3_dias')::integer
                + (p ->> 'atrasados')::integer, (p ->> 'atrasados')::integer]
     from (select current_setting('t.c1')::jsonb -> 'prazos' as p) x),
  'prazos: a soma dos dias é a das faixas, e os dias negativos são os atrasados');
select is(
  array[current_setting('t.l1')::jsonb -> 'prazos_por_dia', to_jsonb(current_setting('t.l1')::jsonb ? 'prazos_por_dia')],
  array[current_setting('t.c1')::jsonb -> 'prazos_por_dia', 'true'::jsonb],
  'a logística vê os mesmos prazos por dia');

-- =====================================================================================================================
-- Série da campanha
-- =====================================================================================================================
select is(
  array[jsonb_array_length(current_setting('t.c1')::jsonb -> 'serie'), jsonb_array_length(current_setting('t.l1')::jsonb -> 'serie')],
  array[pg_temp.n_fechados() + 1, pg_temp.n_fechados() + 1],
  'série: os dias fechados desde o primeiro do diário (no mínimo 30) e hoje, nas duas visões');
insert into private.resumo_diario (dia, calculado_em) values (pg_temp.hoje() - 150, now()) on conflict (dia) do nothing;
select set_config('t.c2', pg_temp.resumo(1, 'g')::text, true);
select is(
  array[(pg_temp.n_fechados() >= 150)::text, current_setting('t.c2')::jsonb #>> '{serie,0,dia}',
        current_setting('t.c2')::jsonb #>> '{serie,-1,dia}'],
  array['true', to_char(pg_temp.hoje() - pg_temp.n_fechados(), 'YYYY-MM-DD'), to_char(pg_temp.hoje(), 'YYYY-MM-DD')],
  'série: com um dia de 150 dias atrás no diário, ela começa nele (ou antes) e vai até hoje');
insert into private.resumo_diario (dia, calculado_em) values (pg_temp.hoje() - 250, now()) on conflict (dia) do nothing;
select set_config('t.c3', pg_temp.resumo(1, 'g')::text, true);
select set_config('t.l3', pg_temp.resumo(2, 'l')::text, true);
select is(
  array[jsonb_array_length(current_setting('t.c3')::jsonb -> 'serie')::text,
        jsonb_array_length(current_setting('t.l3')::jsonb -> 'serie')::text,
        current_setting('t.c3')::jsonb #>> '{serie,0,dia}'],
  array['201', '201', to_char(pg_temp.hoje() - 200, 'YYYY-MM-DD')],
  'série: no máximo 200 dias fechados e hoje (201), a partir de hoje − 200');

select * from finish();
rollback;
