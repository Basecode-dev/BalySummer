-- resumo (12/11/2026; contrato em packages/core/src/painel/resumoEsquemas.ts): a tela "Resumo" da equipe. Quem chama
-- (auditor, gestão e leitura veem a visão completa; a logística, a dela), as chaves de cada visão iguais às do
-- contrato, o instantâneo do "agora" (hoje, fila em dias úteis, brindes por faixa, prazos e pedidos), a madrugada (dias
-- fechados idempotentes e os que faltam, totais, funil e distribuições até ontem), o pedido devolvido e confirmado de
-- novo no mesmo dia (uma confirmação), a série e os totais campo a campo contra o diário, o noturno e o instantâneo, a
-- virada do dia, o limite de 30 por minuto, as telas e o job do pg_cron.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só o que este arquivo criou (deltas).
begin;
create extension if not exists pgtap with schema extensions;
select plan(67);

-- ---------------------------------------------------------------------------------------------------------------------
-- Montagem: A auditor, G gestão, R e R2 leitura, L logística; participantes antigos (40 dias), PH (hoje), PD (o pedido
-- devolvido) e PY (ontem)
-- ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('e9400000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
$$;
create function pg_temp.h(p text) returns text language sql immutable as $$
  select encode(extensions.digest('resumo:' || p, 'sha256'), 'hex');
$$;
-- Hoje em São Paulo e um instante de um dia de São Paulo.
create function pg_temp.hoje() returns date language sql stable as $$
  select (now() at time zone 'America/Sao_Paulo')::date;
$$;
-- S-18 (resumo_dia_a_dia): a série cobre os dias fechados desde o primeiro do diário (no mínimo 30, no máximo 200) e
-- hoje; o último item (-1) é hoje e o penúltimo (-2), ontem.
create function pg_temp.n_fechados() returns integer language sql stable as $$
  select greatest(30, least(200, pg_temp.hoje() - coalesce((select min(x.dia) from private.resumo_diario x), pg_temp.hoje())));
$$;
create function pg_temp.sp(p_dia date, p_hora text) returns timestamptz language sql stable as $$
  select (p_dia + p_hora::time) at time zone 'America/Sao_Paulo';
$$;
-- Chave de 44 posições com o modelo nas posições 21 e 22 (65 NFC-e, 55 NF-e).
create function pg_temp.chave(n integer, p_modelo text) returns char(44) language sql immutable as $$
  select ('35261194000000000000' || p_modelo || '001' || lpad(n::text, 9, '0') || '1' || '94949494' || '0')::char(44);
$$;
-- Chaves de um objeto e de uma lista, em ordem, para comparar conjuntos.
create function pg_temp.chaves(j jsonb) returns text language sql immutable as $$
  select string_agg(k, ',' order by k collate "C") from jsonb_object_keys(j) as k;
$$;
create function pg_temp.lista(a text[]) returns text language sql immutable as $$
  select string_agg(k, ',' order by k collate "C") from unnest(a) as k;
$$;
create function pg_temp.dif(p_antes text, p_depois text, p_caminho text) returns numeric language sql stable as $$
  select (current_setting(p_depois)::jsonb #>> p_caminho::text[])::numeric
         - (current_setting(p_antes)::jsonb #>> p_caminho::text[])::numeric;
$$;
create function pg_temp.difs(p_antes text, p_depois text, p_base text, p_campos text[]) returns numeric[]
language sql stable as $$
  select array_agg(pg_temp.dif(p_antes, p_depois, '{' || p_base || ',' || t.c || '}') order by t.o)
    from unnest(p_campos) with ordinality as t (c, o);
$$;

insert into auth.users (id, email)
select pg_temp.u(n), 'resumo-' || n || '@teste.local'
  from unnest(array[1, 2, 3, 4, 5, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21]) as n;
insert into public.admin_roles (user_id, papel, nome, cpf_hash, origem, ativado_em) values
  (pg_temp.u(1), 'auditor',   'Resumo Auditora',     pg_temp.h('cpf-a'),  'teste', now()),
  (pg_temp.u(2), 'gestao',    'Resumo Gestão',       pg_temp.h('cpf-g'),  'teste', now()),
  (pg_temp.u(3), 'leitura',   'Resumo Leitura',      pg_temp.h('cpf-r'),  'teste', now()),
  (pg_temp.u(4), 'logistica', 'Resumo Logística',    pg_temp.h('cpf-l'),  'teste', now()),
  (pg_temp.u(5), 'leitura',   'Resumo Leitura Dois', pg_temp.h('cpf-r2'), 'teste', now());
-- 10: participante que tenta abrir a tela; 12: PA, com cupons antigos; 13 a 19: donos dos brindes.
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, origem, uf, created_at)
select pg_temp.u(n), 'Participante Resumo ' || n, pg_temp.h('cpf-' || n), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'teste',
       'SP', now() - interval '40 days'
  from unnest(array[10, 12, 13, 14, 15, 16, 17, 18, 19]) as n;

create temp table s (nome text primary key, sid uuid not null) on commit drop;
insert into s values
  ('a', tests.sessao(pg_temp.u(1), 'aal2', interval '0', true)),
  ('g', tests.sessao(pg_temp.u(2), 'aal2', interval '0', true)),
  ('r', tests.sessao(pg_temp.u(3), 'aal2', interval '0', true)),
  ('l', tests.sessao(pg_temp.u(4), 'aal2', interval '0', true)),
  ('r2', tests.sessao(pg_temp.u(5), 'aal2', interval '0', true)),
  ('p', tests.sessao(pg_temp.u(10)));
create function pg_temp.sid(p text) returns uuid language sql as $$ select s.sid from s where s.nome = p $$;
create function pg_temp.resumo(n integer, p text) returns jsonb language sql as $$
  select public.admin_resumo(pg_temp.u(n), pg_temp.sid(p));
$$;

-- =====================================================================================================================
-- Quem chama
-- =====================================================================================================================
select ok(has_function_privilege('service_role', 'public.admin_resumo(uuid, uuid)', 'EXECUTE')
          and not has_function_privilege('authenticated', 'public.admin_resumo(uuid, uuid)', 'EXECUTE')
          and not has_function_privilege('anon', 'public.admin_resumo(uuid, uuid)', 'EXECUTE'),
  'admin_resumo: só o servidor (service_role) executa');
select set_config('t.uid_a', pg_temp.u(1)::text, true), set_config('t.sid_a', pg_temp.sid('a')::text, true);
set local role authenticated;
select throws_ok($$ select public.admin_resumo(current_setting('t.uid_a')::uuid, current_setting('t.sid_a')::uuid) $$,
  '42501', null, 'authenticated não executa admin_resumo, nem com a sessão da equipe');
reset role;
select throws_ok($$ select pg_temp.resumo(10, 'p') $$, '42501', 'forbidden', 'participante não vê o resumo');
select throws_ok($$ select pg_temp.resumo(1, 'g') $$, '42501', 'forbidden', 'sessão de outra pessoa: forbidden');
select results_eq(
  $$ select x.papel, pg_temp.resumo(x.n, x.s) ->> 'visao'
       from (values ('auditor', 1, 'a'), ('gestao', 2, 'g'), ('leitura', 3, 'r'), ('logistica', 4, 'l')) as x (papel, n, s)
      order by x.n $$,
  $$ values ('auditor', 'completa'), ('gestao', 'completa'), ('leitura', 'completa'), ('logistica', 'logistica') $$,
  'auditor, gestão e leitura veem a visão completa; a logística, a dela');

-- =====================================================================================================================
-- Estrutura
-- =====================================================================================================================
select is((select count(*)::integer from pg_indexes
            where schemaname = 'public'
              and indexname in ('receipts_created_at_idx', 'redemptions_created_at_idx', 'redemption_events_status_at_idx',
                                'redemptions_premio_status_idx')),
  4, 'índices das contagens do dia e da contagem por brinde');
select hasnt_index('public', 'redemptions', 'redemptions_reward_idx',
  'o índice antigo só por brinde saiu (o novo, por brinde e situação, começa pela mesma coluna)');
select is((select count(*)::integer from pg_index i
            join pg_class c on c.oid = i.indexrelid
           where i.indrelid = 'public.redemptions'::regclass
             and i.indkey[0] = (select attnum from pg_attribute
                                 where attrelid = 'public.redemptions'::regclass and attname = 'reward_product_id')),
  1, 'a chave estrangeira do brinde continua com índice (só o novo, que começa por ela)');
select is_empty(
  $$ select t || ' ' || r.p
       from unnest(array['private.resumo_diario', 'private.resumo_minuto', 'private.resumo_noturno']) as t
      cross join (values ('anon'), ('authenticated'), ('service_role')) as r (p)
      where has_table_privilege(r.p, t, 'SELECT') or has_table_privilege(r.p, t, 'INSERT') $$,
  'resumo_diario, resumo_minuto e resumo_noturno: nenhum papel da API lê nem grava');

-- =====================================================================================================================
-- Instantâneo do "agora": antes, dados novos, depois
-- =====================================================================================================================
select private.resumo_recalcular_minuto();
select set_config('t.c0', pg_temp.resumo(2, 'g')::text, true);
select set_config('t.l0', pg_temp.resumo(4, 'l')::text, true);

-- PH cadastrado hoje, com 4 cupons de hoje (fila, aprovado com teto, recusado, aprovado antes da S-09); PA, com cupons
-- de 30 e de 7 dias na fila e um de hoje.
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, origem, uf, created_at) values
  (pg_temp.u(11), 'Participante Resumo Hoje', pg_temp.h('cpf-11'), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'teste', 'SP', now());
insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, pontos_declarados, status,
                             pontos_aprovados, pontos_creditados, reviewed_at, reviewed_by, rejection_reason_id, created_at)
select pg_temp.u(x.dono), pg_temp.chave(x.n, '65'), '94000000000000', 'SP', '2611', '001', lpad(x.n::text, 9, '0'), 10,
       x.status, x.aprovados, x.creditados, case when x.status <> 'em_analise' then now() end,
       case when x.status <> 'em_analise' then pg_temp.u(1) end,
       case when x.status = 'reprovado' then (select min(m.id) from public.rejection_reasons m) end,
       now() - x.idade
  from (values (1, 11, 'em_analise', null::integer, null::integer, interval '0'),
               (2, 11, 'aprovado', 7, 5, interval '0'),
               (3, 11, 'reprovado', null, null, interval '0'),
               (4, 11, 'aprovado', 3, null, interval '0'),
               (5, 12, 'em_analise', null, null, interval '30 days'),
               (6, 12, 'em_analise', null, null, interval '0'),
               (7, 12, 'em_analise', null, null, interval '7 days')) as x (n, dono, status, aprovados, creditados, idade);

-- W (inativa) com um brinde em cada situação, conta 7 unidades reservadas em 5 de estoque; W2 ativa sem brinde; W3
-- inativa sem brinde (fica de fora). A lista tem até 50 (as ativas primeiro, depois pela faixa) e o banco do projeto
-- já tem dezenas de faixas inativas com brinde, das corridas de ataque: W fica na faixa 1 para entrar.
insert into public.reward_products (nome, faixa_pontos, modelo, estoque_total, reservado, entregue, ativo) values
  ('Resumo Faixa W', 1, 'Modelo W', 5, 7, 1, false),
  ('Resumo Faixa W2', 98001, 'Modelo W2', 10, 0, 0, true),
  ('Resumo Faixa W3', 98002, 'Modelo W3', 10, 0, 0, false);
create function pg_temp.premio(p text) returns bigint language sql as $$
  select w.id from public.reward_products w where w.nome = p and w.created_at = now();
$$;
insert into public.redemptions (user_id, reward_product_id, pontos, status, entrega, idempotency_key, origem,
                                confirmado_em, prazo_postagem_ate, cancelado_motivo, created_at)
select pg_temp.u(x.dono), pg_temp.premio('Resumo Faixa W'), 1, x.status, 'retirada', gen_random_uuid(), 'faixa',
       case when x.status not in ('disponivel', 'cancelado') then now() - x.idade end,
       case when x.status not in ('disponivel', 'cancelado') then now() + x.prazo end,
       case when x.status = 'cancelado' then 'cancelado no teste do resumo' end,
       now() - x.idade
  from (values (13, 'disponivel', null::interval, interval '0'),
               (14, 'solicitado', interval '2 days', interval '0'),
               (15, 'aprovado', interval '-1 day', interval '40 days'),
               (16, 'separado', interval '5 days', interval '40 days'),
               (17, 'enviado', interval '1 day', interval '40 days'),
               (18, 'entregue', interval '1 day', interval '40 days'),
               (13, 'cancelado', null, interval '40 days'),
               (19, 'solicitado', interval '20 days', interval '40 days')) as x (dono, status, prazo, idade);
-- Hoje: uma confirmação, um envio e uma entrega; a confirmação de 40 dias atrás não conta.
insert into public.redemption_events (redemption_id, user_id, status, por, at)
select d.id, d.user_id, x.status, null, now() - x.ha
  from (values (14, 'solicitado', interval '0'), (17, 'enviado', interval '0'), (18, 'entregue', interval '0'),
               (15, 'solicitado', interval '40 days')) as x (dono, status, ha)
  join public.redemptions d on d.user_id = pg_temp.u(x.dono) and d.reward_product_id = pg_temp.premio('Resumo Faixa W')
                           and d.status <> 'cancelado';

select set_config('t.c_fresco', pg_temp.resumo(2, 'g')::text, true);
select is(current_setting('t.c_fresco')::jsonb -> 'hoje', current_setting('t.c0')::jsonb -> 'hoje',
  'instantâneo com menos de 60 s: não recalcula');
update private.resumo_minuto set calculado_em = now() - interval '61 seconds';
select set_config('t.c1', pg_temp.resumo(2, 'g')::text, true);
select set_config('t.l1', pg_temp.resumo(4, 'l')::text, true);
select is((current_setting('t.c1')::jsonb ->> 'atualizado_em')::timestamptz, now(),
  'instantâneo com mais de 60 s: quem chega recalcula');

-- Chaves de cada visão: as do contrato (saidaResumoCompleto e saidaResumoLogistica), mais o ok.
select is(pg_temp.chaves(current_setting('t.c1')::jsonb),
  pg_temp.lista(array['ok', 'visao', 'atualizado_em', 'noturno_em', 'hoje', 'totais', 'serie', 'fila', 'analise',
                      'equipe_7d', 'participantes_por_uf', 'pontos_por_faixa', 'funil', 'produtos', 'horarios',
                      'lojas_por_uf', 'documentos', 'brindes_por_faixa', 'prazos', 'prazos_por_dia']),
  'visão completa: as chaves do contrato e ok');
select results_eq(
  $$ select x.parte, pg_temp.chaves(current_setting('t.c1')::jsonb -> x.parte)
       from unnest(array['hoje', 'totais', 'fila', 'analise', 'funil', 'documentos', 'prazos']) with ordinality as x (parte, o)
      order by x.o $$,
  $$ values
       ('hoje', pg_temp.lista(array['cadastros', 'cupons_enviados', 'cupons_aprovados', 'cupons_recusados',
                                    'pontos_creditados', 'brindes_concedidos', 'resgates_confirmados', 'resgates_enviados',
                                    'resgates_entregues'])),
       ('totais', pg_temp.lista(array['participantes', 'participantes_com_cupom', 'cupons_enviados', 'cupons_aprovados',
                                      'cupons_recusados', 'pontos_creditados', 'brindes_concedidos', 'brindes_entregues'])),
       ('fila', pg_temp.lista(array['total', 'mais_antigo_em', 'por_idade', 'por_dia', 'fora_do_prazo'])),
       ('analise', pg_temp.lista(array['decisoes_7d', 'taxa_aprovacao_7d', 'mediana_horas_7d', 'p90_horas_7d'])),
       ('funil', pg_temp.lista(array['cadastros', 'com_cupom', 'com_aprovado', 'atingiram_faixa', 'confirmaram_resgate',
                                     'receberam_brinde'])),
       ('documentos', pg_temp.lista(array['nfce', 'nfe'])),
       ('prazos', pg_temp.lista(array['em_dia', 'ate_7_dias', 'ate_3_dias', 'atrasados'])) $$,
  'visão completa: hoje, totais, fila, análise, funil, documentos e prazos com as chaves do contrato');
select is(
  array[pg_temp.chaves(current_setting('t.c1')::jsonb -> 'serie' -> 0),
        pg_temp.chaves(current_setting('t.c1')::jsonb -> 'serie' -> -1),
        pg_temp.chaves(current_setting('t.c1')::jsonb -> 'brindes_por_faixa' -> 0),
        pg_temp.chaves(current_setting('t.c1')::jsonb -> 'fila' -> 'por_idade' -> 0)],
  array[pg_temp.lista(array['dia', 'cadastros', 'cupons_enviados', 'cupons_aprovados', 'cupons_recusados',
                            'pontos_creditados', 'brindes_concedidos', 'resgates_confirmados', 'resgates_enviados',
                            'resgates_entregues']),
        pg_temp.lista(array['dia', 'cadastros', 'cupons_enviados', 'cupons_aprovados', 'cupons_recusados',
                            'pontos_creditados', 'brindes_concedidos', 'resgates_confirmados', 'resgates_enviados',
                            'resgates_entregues']),
        pg_temp.lista(array['premio_id', 'nome', 'modelo', 'faixa_pontos', 'ativo', 'disponivel', 'em_conferencia',
                            'com_logistica', 'enviados', 'entregues', 'cancelados', 'estoque_total', 'estoque_restante',
                            'por_modelo']),
        pg_temp.lista(array['faixa', 'total'])],
  'visão completa: itens da série, dos brindes por faixa e da fila com as chaves do contrato');
select is(pg_temp.chaves(current_setting('t.l1')::jsonb),
  pg_temp.lista(array['ok', 'visao', 'atualizado_em', 'noturno_em', 'hoje', 'serie', 'pedidos', 'brindes_por_faixa',
                      'prazos', 'prazos_por_dia']),
  'visão da logística: as chaves do contrato e ok (nada de cupons, participantes nem equipe)');
select is(
  array[pg_temp.chaves(current_setting('t.l1')::jsonb -> 'hoje'),
        pg_temp.chaves(current_setting('t.l1')::jsonb -> 'pedidos'),
        pg_temp.chaves(current_setting('t.l1')::jsonb -> 'prazos'),
        pg_temp.chaves(current_setting('t.l1')::jsonb -> 'serie' -> 0),
        pg_temp.chaves(current_setting('t.l1')::jsonb -> 'serie' -> -1),
        jsonb_array_length(current_setting('t.l1')::jsonb -> 'serie')::text],
  array[pg_temp.lista(array['resgates_confirmados', 'resgates_enviados', 'resgates_entregues']),
        pg_temp.lista(array['em_conferencia', 'aprovado', 'separado', 'enviado', 'entregue']),
        pg_temp.lista(array['em_dia', 'ate_7_dias', 'ate_3_dias', 'atrasados']),
        pg_temp.lista(array['dia', 'resgates_confirmados', 'resgates_enviados', 'resgates_entregues']),
        pg_temp.lista(array['dia', 'resgates_confirmados', 'resgates_enviados', 'resgates_entregues']),
        (pg_temp.n_fechados() + 1)::text],
  'visão da logística: hoje, pedidos, prazos e os dias da série (os fechados e hoje) com as chaves do contrato');

-- Os números do que este arquivo criou.
select is(pg_temp.difs('t.c0', 't.c1', 'hoje',
                       array['cadastros', 'cupons_enviados', 'cupons_aprovados', 'cupons_recusados', 'pontos_creditados',
                             'brindes_concedidos', 'resgates_confirmados', 'resgates_enviados', 'resgates_entregues']),
  array[1, 5, 2, 1, 8, 2, 1, 1, 1]::numeric[],
  'hoje: +1 cadastro, +5 cupons, +2 aprovados, +1 recusado, +8 pontos (o creditado vale sobre o aprovado), +2 brindes '
  'concedidos, +1 confirmação, +1 envio e +1 entrega');
select is(pg_temp.difs('t.c0', 't.c1', 'totais',
                       array['participantes', 'participantes_com_cupom', 'cupons_enviados', 'cupons_aprovados',
                             'cupons_recusados', 'pontos_creditados', 'brindes_concedidos', 'brindes_entregues']),
  array[1, 1, 5, 2, 1, 8, 2, 1]::numeric[],
  'totais = madrugada + hoje: +1 participante com o primeiro cupom hoje (quem já tinha cupom não conta de novo)');
select is(current_setting('t.c1')::jsonb -> 'serie' -> -1,
  jsonb_build_object('dia', to_char(pg_temp.hoje(), 'YYYY-MM-DD')) || (current_setting('t.c1')::jsonb -> 'hoje'),
  'série: o último dia é hoje, com os números de hoje');
select is(
  array(select t.e ->> 'dia' from jsonb_array_elements(current_setting('t.c1')::jsonb -> 'serie') with ordinality as t (e, o)
         order by t.o),
  array(select to_char(pg_temp.hoje() - i, 'YYYY-MM-DD') from generate_series(pg_temp.n_fechados(), 0, -1) as i),
  'série: os dias em AAAA-MM-DD, do mais antigo (o primeiro do diário, no mínimo hoje − 30) a hoje, sem buraco');

create function pg_temp.idades(p text) returns numeric[] language sql stable as $$
  select array_agg((t.e ->> 'total')::numeric order by t.o)
    from jsonb_array_elements(current_setting(p)::jsonb -> 'fila' -> 'por_idade') with ordinality as t (e, o);
$$;
select is(
  array[pg_temp.dif('t.c0', 't.c1', '{fila,total}'), pg_temp.dif('t.c0', 't.c1', '{fila,fora_do_prazo}')]
    || (select array_agg(x.depois - x.antes order by x.o)
          from unnest(pg_temp.idades('t.c1'), pg_temp.idades('t.c0')) with ordinality as x (depois, antes, o)),
  array[4, 1, 2, 0, 1, 0, 1]::numeric[],
  'fila: +4; idade em dias úteis: 2 de hoje (0-1), 1 de 7 dias corridos (4-5) e 1 de 30 (mais de 10, fora do prazo)');
select is(
  array(select t.e ->> 'faixa'
          from jsonb_array_elements(current_setting('t.c1')::jsonb -> 'fila' -> 'por_idade') with ordinality as t (e, o)
         order by t.o),
  array['0-1', '2-3', '4-5', '6-10', 'mais_de_10'],
  'fila: as 5 faixas de idade do contrato, na ordem');
select ok((current_setting('t.c1')::jsonb #>> '{fila,mais_antigo_em}')::timestamptz <= now() - interval '30 days',
  'fila: o mais antigo é o de 30 dias (ou um mais velho que já estava na fila)');

create function pg_temp.brinde(p text, p_nome text) returns jsonb language sql stable as $$
  select e from jsonb_array_elements(current_setting(p)::jsonb -> 'brindes_por_faixa') as e
   where (e ->> 'premio_id')::bigint = pg_temp.premio(p_nome);
$$;
select is(pg_temp.brinde('t.c1', 'Resumo Faixa W'),
  jsonb_build_object('premio_id', pg_temp.premio('Resumo Faixa W'), 'nome', 'Resumo Faixa W', 'modelo', 'Modelo W',
                     'faixa_pontos', 1, 'ativo', false, 'disponivel', 1, 'em_conferencia', 2, 'com_logistica', 2,
                     'enviados', 1, 'entregues', 1, 'cancelados', 1, 'estoque_total', 5, 'estoque_restante', -2,
                     'por_modelo', false),
  'brindes por faixa: cada situação contada; a faixa inativa com brinde aparece; restante negativo quando falta estoque');
select is(jsonb_build_array(pg_temp.brinde('t.c1', 'Resumo Faixa W2'), pg_temp.brinde('t.c1', 'Resumo Faixa W3')),
  jsonb_build_array(
    jsonb_build_object('premio_id', pg_temp.premio('Resumo Faixa W2'), 'nome', 'Resumo Faixa W2', 'modelo', 'Modelo W2',
                       'faixa_pontos', 98001, 'ativo', true, 'disponivel', 0, 'em_conferencia', 0, 'com_logistica', 0,
                       'enviados', 0, 'entregues', 0, 'cancelados', 0, 'estoque_total', 10, 'estoque_restante', 10,
                       'por_modelo', false),
    null),
  'brindes por faixa: a faixa ativa sem brinde aparece zerada; a inativa sem brinde fica de fora');
select ok(
  (select bool_and(t.e ->> 'ativo' = 'true') from jsonb_array_elements(current_setting('t.c1')::jsonb -> 'brindes_por_faixa')
                                                  with ordinality as t (e, o)
    where t.o <= (select count(*) from jsonb_array_elements(current_setting('t.c1')::jsonb -> 'brindes_por_faixa') as x
                   where x ->> 'ativo' = 'true'))
  and jsonb_array_length(current_setting('t.c1')::jsonb -> 'brindes_por_faixa') <= 50,
  'brindes por faixa: as ativas primeiro, até 50');
select is(current_setting('t.l1')::jsonb -> 'brindes_por_faixa', current_setting('t.c1')::jsonb -> 'brindes_por_faixa',
  'a logística vê os mesmos brindes por faixa, com o estoque');
select is(pg_temp.difs('t.c0', 't.c1', 'prazos', array['atrasados', 'ate_3_dias', 'ate_7_dias', 'em_dia'])
            || pg_temp.difs('t.l0', 't.l1', 'prazos', array['atrasados', 'ate_3_dias', 'ate_7_dias', 'em_dia']),
  array[1, 1, 1, 1, 1, 1, 1, 1]::numeric[],
  'prazos de postagem (confirmado, aprovado, separado): +1 atrasado, +1 em até 3 dias, +1 em até 7, +1 em dia; '
  'enviado e entregue não contam');
select is(pg_temp.difs('t.l0', 't.l1', 'pedidos', array['em_conferencia', 'aprovado', 'separado', 'enviado', 'entregue']),
  array[2, 1, 1, 1, 1]::numeric[], 'logística, pedidos agora: +2 em conferência, +1 aprovado, +1 separado, +1 enviado, +1 entregue');
select is(pg_temp.difs('t.l0', 't.l1', 'hoje', array['resgates_confirmados', 'resgates_enviados', 'resgates_entregues']),
  array[1, 1, 1]::numeric[], 'logística, hoje: +1 confirmação, +1 envio e +1 entrega');
select is((current_setting('t.l1')::jsonb -> 'serie' -> -1) - 'dia', current_setting('t.l1')::jsonb -> 'hoje',
  'logística, série: o último dia é hoje');

-- =====================================================================================================================
-- Pedido devolvido pela conferência e confirmado de novo no mesmo dia: uma confirmação, não duas
-- =====================================================================================================================
-- PD (conta de 40 dias) ganha um brinde hoje, completa o perfil (liberado), a auditora devolve e PD corrige o perfil
-- (liberado de novo, regulamento_vs3): dois eventos `solicitado` hoje para o mesmo pedido.
update public.settings set valor = 'false' where chave = 'modo_instabilidade';
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, origem, uf, telefone_enc, created_at) values
  (pg_temp.u(21), 'Participante Resumo Devolvido', pg_temp.h('cpf-21'), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'teste',
   'SP', 'v1:aXY=:Y2VsLXJlc3Vtby0yMQ==:dGFn', now() - interval '40 days');
insert into s values ('pd', tests.sessao(pg_temp.u(21)));
select set_config('t.pd', private.conceder_brinde(pg_temp.u(21), pg_temp.premio('Resumo Faixa W'), 'Resumo Faixa W', 1,
                                                  pg_temp.u(1))::text, true);
-- O endereço no Perfil (o celular já está lá) libera o brinde; devolve o status dele.
create function pg_temp.confirmar_pd() returns text language plpgsql as $$
begin
  perform public.set_profile_address(pg_temp.u(21), pg_temp.sid('pd'), 'v1:aXY=:ZW5kLXJlc3Vtby0yMQ==:dGFn', pg_temp.h('end-21'));
  return (select d.status from public.redemptions d where d.id = current_setting('t.pd')::bigint);
end $$;
select set_config('t.pd1', pg_temp.confirmar_pd(), true);
select set_config('t.pd2', public.return_redemption(pg_temp.u(1), pg_temp.sid('a'), current_setting('t.pd')::bigint,
                                                    'Corrija o número da casa, por favor.') ->> 'status', true);
select set_config('t.pd3', pg_temp.confirmar_pd(), true);
select is(
  array[current_setting('t.pd1'), current_setting('t.pd2'), current_setting('t.pd3'),
        (select count(*)::text from public.redemption_events e
          where e.redemption_id = current_setting('t.pd')::bigint and e.status = 'solicitado'
            and e.at >= pg_temp.sp(pg_temp.hoje(), '00:00'))],
  array['solicitado', 'disponivel', 'solicitado', '2'],
  'PD completa o perfil, a conferência devolve e PD corrige o perfil hoje: dois eventos de liberação do mesmo pedido');

update private.resumo_minuto set calculado_em = now() - interval '61 seconds';
select set_config('t.c3', pg_temp.resumo(2, 'g')::text, true);
select set_config('t.l3', pg_temp.resumo(4, 'l')::text, true);
select is(pg_temp.difs('t.c1', 't.c3', 'hoje',
                       array['cadastros', 'cupons_enviados', 'cupons_aprovados', 'cupons_recusados', 'pontos_creditados',
                             'brindes_concedidos', 'resgates_confirmados', 'resgates_enviados', 'resgates_entregues']),
  array[0, 0, 0, 0, 0, 1, 1, 0, 0]::numeric[],
  'hoje: o pedido devolvido e confirmado de novo no mesmo dia conta uma confirmação (e o brinde concedido hoje, um)');
select is(pg_temp.difs('t.l1', 't.l3', 'hoje', array['resgates_confirmados', 'resgates_enviados', 'resgates_entregues'])
            || pg_temp.difs('t.l1', 't.l3', 'pedidos', array['em_conferencia']),
  array[1, 0, 0, 1]::numeric[], 'logística, hoje: +1 confirmação (não 2) e +1 pedido em conferência');

-- =====================================================================================================================
-- Antes da primeira madrugada: partes do noturno zeradas ou vazias
-- =====================================================================================================================
delete from private.resumo_noturno;
select set_config('t.vazio', pg_temp.resumo(1, 'a')::text, true);
select is(
  (select jsonb_build_object(
            'noturno_em', v -> 'noturno_em', 'equipe_7d', v -> 'equipe_7d', 'participantes_por_uf', v -> 'participantes_por_uf',
            'pontos_por_faixa', v -> 'pontos_por_faixa', 'produtos', v -> 'produtos', 'lojas_por_uf', v -> 'lojas_por_uf',
            'documentos', v -> 'documentos', 'funil', v -> 'funil', 'analise', v -> 'analise', 'horarios', v -> 'horarios',
            'idades', jsonb_array_length(v -> 'fila' -> 'por_idade'))
     from (select current_setting('t.vazio')::jsonb as v) x),
  jsonb_build_object(
    'noturno_em', null, 'equipe_7d', '[]'::jsonb, 'participantes_por_uf', '[]'::jsonb, 'pontos_por_faixa', '[]'::jsonb,
    'produtos', '[]'::jsonb, 'lojas_por_uf', '[]'::jsonb, 'documentos', jsonb_build_object('nfce', 0, 'nfe', 0),
    'funil', jsonb_build_object('cadastros', 0, 'com_cupom', 0, 'com_aprovado', 0, 'atingiram_faixa', 0,
                                'confirmaram_resgate', 0, 'receberam_brinde', 0),
    'analise', jsonb_build_object('decisoes_7d', 0, 'taxa_aprovacao_7d', null, 'mediana_horas_7d', null, 'p90_horas_7d', null),
    'horarios', (select jsonb_agg(jsonb_build_object('hora', h, 'cupons', 0) order by h) from generate_series(0, 23) as h),
    'idades', 5),
  'sem a madrugada: noturno_em nulo, listas vazias, zeros, as 24 horas zeradas e as 5 faixas da fila');
select is(
  array[(current_setting('t.vazio')::jsonb #>> '{totais,participantes}')::integer,
        (current_setting('t.vazio')::jsonb #>> '{totais,cupons_enviados}')::integer,
        (current_setting('t.vazio')::jsonb #>> '{totais,pontos_creditados}')::integer,
        (current_setting('t.vazio')::jsonb #>> '{totais,brindes_entregues}')::integer],
  array[(current_setting('t.vazio')::jsonb #>> '{hoje,cadastros}')::integer,
        (current_setting('t.vazio')::jsonb #>> '{hoje,cupons_enviados}')::integer,
        (current_setting('t.vazio')::jsonb #>> '{hoje,pontos_creditados}')::integer,
        (current_setting('t.vazio')::jsonb #>> '{hoje,resgates_entregues}')::integer],
  'sem a madrugada: os totais são só os de hoje');
select is(pg_temp.chaves(current_setting('t.vazio')::jsonb), pg_temp.chaves(current_setting('t.c1')::jsonb),
  'sem a madrugada: as mesmas chaves do contrato');

-- =====================================================================================================================
-- Madrugada: dias fechados e distribuições até ontem
-- =====================================================================================================================
create function pg_temp.diario(p_dia date) returns integer[] language sql stable as $$
  select array[x.cadastros, x.cupons_enviados, x.cupons_aprovados, x.cupons_recusados, x.pontos_creditados,
               x.brindes_concedidos, x.resgates_confirmados, x.resgates_enviados, x.resgates_entregues]
    from private.resumo_diario x where x.dia = p_dia;
$$;
-- As definições do dia D, contadas direto nas tabelas (o oráculo do diário). Confirmações, envios e entregas: pedidos
-- distintos no dia.
create function pg_temp.direto(p_dia date) returns integer[] language sql stable as $$
  select array[
    (select count(*)::integer from public.profiles p where (p.created_at at time zone 'America/Sao_Paulo')::date = p_dia),
    (select count(*)::integer from public.receipts r where (r.created_at at time zone 'America/Sao_Paulo')::date = p_dia),
    (select count(*)::integer from public.receipts r
      where r.status = 'aprovado' and (r.reviewed_at at time zone 'America/Sao_Paulo')::date = p_dia),
    (select count(*)::integer from public.receipts r
      where r.status = 'reprovado' and (r.reviewed_at at time zone 'America/Sao_Paulo')::date = p_dia),
    (select coalesce(sum(coalesce(r.pontos_creditados, r.pontos_aprovados)), 0)::integer from public.receipts r
      where r.status = 'aprovado' and (r.reviewed_at at time zone 'America/Sao_Paulo')::date = p_dia),
    (select count(*)::integer from public.redemptions d
      where d.origem = 'faixa' and (d.created_at at time zone 'America/Sao_Paulo')::date = p_dia),
    (select count(distinct e.redemption_id)::integer from public.redemption_events e
      where e.status = 'solicitado' and (e.at at time zone 'America/Sao_Paulo')::date = p_dia),
    (select count(distinct e.redemption_id)::integer from public.redemption_events e
      where e.status = 'enviado' and (e.at at time zone 'America/Sao_Paulo')::date = p_dia),
    (select count(distinct e.redemption_id)::integer from public.redemption_events e
      where e.status = 'entregue' and (e.at at time zone 'America/Sao_Paulo')::date = p_dia)];
$$;

select set_config('t.n0', private.resumo_recalcular_noite()::text, true);
create temp table d0 on commit drop as select * from private.resumo_diario where dia = pg_temp.hoje() - 1;

-- Ontem: PY se cadastra (RR) e manda 3 cupons da loja do AC (NFC-e aprovada, NF-e aprovada sem teto, recusado), com o
-- produto de teste; recebe um brinde (concedido, confirmado, devolvido pela conferência, confirmado de novo, enviado e
-- entregue ontem).
insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, origem, uf, created_at) values
  (pg_temp.u(20), 'Participante Resumo Ontem', pg_temp.h('cpf-20'), 'v1:aXY=:Y2lmcmE=:dGFn', '1990-01-15', 'teste', 'RR',
   pg_temp.sp(pg_temp.hoje() - 1, '12:00'));
insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, pontos_declarados, status,
                             pontos_aprovados, pontos_creditados, reviewed_at, reviewed_by, rejection_reason_id, created_at)
select pg_temp.u(20), pg_temp.chave(x.n, x.modelo), '94000000000000', 'AC', '2611', '001', lpad(x.n::text, 9, '0'), 10,
       x.status, x.aprovados, x.creditados, pg_temp.sp(pg_temp.hoje() - 1, '13:00'), pg_temp.u(1),
       case when x.status = 'reprovado' then (select min(m.id) from public.rejection_reasons m) end,
       pg_temp.sp(pg_temp.hoje() - 1, x.hora)
  from (values (8, '65', 'aprovado', 4, 4, '12:00'),
               (9, '55', 'aprovado', 2, null::integer, '12:30'),
               (10, '65', 'reprovado', null::integer, null, '12:40')) as x (n, modelo, status, aprovados, creditados, hora);
insert into public.points_ledger (user_id, tipo, valor, receipt_id, created_at)
select r.user_id, 'credito_cupom', coalesce(r.pontos_creditados, r.pontos_aprovados), r.id, r.reviewed_at
  from public.receipts r where r.user_id = pg_temp.u(20) and r.status = 'aprovado';
insert into public.products (sku, nome, embalagem, pontos, qtd_alerta) values ('resumo_teste', 'Produto Resumo', '1 un', 1, 99);
insert into public.receipt_items (receipt_id, user_id, sku, qtd, qtd_aprovada, pontos_unit)
select r.id, r.user_id, 'resumo_teste', 99 - (r.numero::integer - 8) * 49, case when r.numero::integer = 9 then 40 end, 1
  from public.receipts r where r.user_id = pg_temp.u(20);
insert into public.redemptions (user_id, reward_product_id, pontos, status, entrega, idempotency_key, origem,
                                confirmado_em, prazo_postagem_ate, created_at)
values (pg_temp.u(20), pg_temp.premio('Resumo Faixa W'), 1, 'entregue', 'retirada', gen_random_uuid(), 'faixa',
        pg_temp.sp(pg_temp.hoje() - 1, '14:20'), pg_temp.sp(pg_temp.hoje() - 1, '14:20') + interval '30 days',
        pg_temp.sp(pg_temp.hoje() - 1, '13:00'));
insert into public.redemption_events (redemption_id, user_id, status, por, at)
select d.id, d.user_id, x.status, null, pg_temp.sp(pg_temp.hoje() - 1, x.hora)
  from public.redemptions d,
       (values ('disponivel', '13:00'), ('solicitado', '14:00'), ('disponivel', '14:10'), ('solicitado', '14:20'),
               ('enviado', '15:00'), ('entregue', '16:00')) as x (status, hora)
 where d.user_id = pg_temp.u(20);

select set_config('t.n1', private.resumo_recalcular_noite()::text, true);
select is(
  (select array[d.cadastros - o.cadastros, d.cupons_enviados - o.cupons_enviados, d.cupons_aprovados - o.cupons_aprovados,
                d.cupons_recusados - o.cupons_recusados, d.pontos_creditados - o.pontos_creditados,
                d.brindes_concedidos - o.brindes_concedidos, d.resgates_confirmados - o.resgates_confirmados,
                d.resgates_enviados - o.resgates_enviados, d.resgates_entregues - o.resgates_entregues]
     from private.resumo_diario d join d0 o on o.dia = d.dia),
  array[1, 3, 2, 1, 6, 1, 1, 1, 1],
  'madrugada: ontem é sempre refeito (+1 cadastro, +3 cupons, +2 aprovados, +1 recusado, +6 pontos, +1 brinde, '
  '+1 confirmação (devolvido e confirmado de novo no mesmo dia conta uma vez), +1 envio, +1 entrega)');
select is(pg_temp.diario(pg_temp.hoje() - 1), pg_temp.direto(pg_temp.hoje() - 1),
  'ontem no diário = contagem direta pelas definições do dia (São Paulo)');

create temp table diario1 on commit drop as select * from private.resumo_diario;
select set_config('t.n2', private.resumo_recalcular_noite()::text, true);
select is_empty(
  $$ (select * from private.resumo_diario except select * from diario1)
     union all
     (select * from diario1 except select * from private.resumo_diario) $$,
  'rodar a madrugada de novo não muda o diário (idempotente)');
select is(current_setting('t.n2')::jsonb, current_setting('t.n1')::jsonb, 'nem o noturno');

delete from private.resumo_diario where dia = pg_temp.hoje() - 30;
select private.resumo_recalcular_noite();
select is(pg_temp.diario(pg_temp.hoje() - 30), pg_temp.direto(pg_temp.hoje() - 30),
  'dia fechado que faltava (hoje − 30) é refeito e confere com a contagem direta');

select is(pg_temp.difs('t.n0', 't.n1', 'totais',
                       array['participantes', 'participantes_com_cupom', 'cupons_enviados', 'cupons_aprovados',
                             'cupons_recusados', 'pontos_creditados', 'brindes_concedidos', 'brindes_entregues']),
  array[1, 1, 3, 2, 1, 6, 1, 1]::numeric[], 'noturno, totais até ontem: o que PY fez ontem');
select is(pg_temp.difs('t.n0', 't.n1', 'funil',
                       array['cadastros', 'com_cupom', 'com_aprovado', 'confirmaram_resgate', 'receberam_brinde']),
  array[1, 1, 1, 1, 1]::numeric[], 'funil: PY cadastrou, mandou cupom, teve aprovado, confirmou e recebeu o brinde');
select is(pg_temp.difs('t.n0', 't.n1', 'documentos', array['nfce', 'nfe'])
            || pg_temp.difs('t.n0', 't.n1', 'analise', array['decisoes_7d']),
  array[1, 1, 3]::numeric[], 'documentos aprovados: +1 NFC-e (65) e +1 NF-e (55); análise de 7 dias: +3 decisões');

create function pg_temp.na_lista(p text, p_lista text, p_chave text, p_valor text, p_campo text) returns numeric
language sql stable as $$
  select coalesce((select (e ->> p_campo)::numeric from jsonb_array_elements(current_setting(p)::jsonb -> p_lista) as e
                    where e ->> p_chave is not distinct from p_valor), 0);
$$;
select is(
  array[pg_temp.na_lista('t.n1', 'lojas_por_uf', 'uf', 'AC', 'cupons') - pg_temp.na_lista('t.n0', 'lojas_por_uf', 'uf', 'AC', 'cupons'),
        pg_temp.na_lista('t.n1', 'participantes_por_uf', 'uf', 'RR', 'total')
          - pg_temp.na_lista('t.n0', 'participantes_por_uf', 'uf', 'RR', 'total'),
        pg_temp.na_lista('t.n1', 'horarios', 'hora', '12', 'cupons') - pg_temp.na_lista('t.n0', 'horarios', 'hora', '12', 'cupons')],
  array[2, 1, 3]::numeric[],
  'lojas do AC: +2 aprovados; participantes de RR: +1; cupons enviados às 12 h (São Paulo): +3');
select is(
  (select e from jsonb_array_elements(current_setting('t.n1')::jsonb -> 'equipe_7d') as e where e ->> 'nome' = 'Resumo Auditora'),
  '{"nome": "Resumo Auditora", "papel": "auditor", "aprovados": 2, "recusados": 1}'::jsonb,
  'equipe nos 7 dias até ontem: decisões por pessoa, com o nome da equipe e o papel (as de hoje não contam)');

create function pg_temp.faixas(p text) returns table (de integer, ate integer, n integer, o bigint) language sql stable as $$
  select (t.e ->> 'de')::integer, (t.e ->> 'ate')::integer, (t.e ->> 'participantes')::integer, t.o
    from jsonb_array_elements(current_setting(p)::jsonb -> 'pontos_por_faixa') with ordinality as t (e, o);
$$;
select ok(
  (select f.de = 0 and f.ate = 0 from pg_temp.faixas('t.n1') f where f.o = 1)
  and (select f.ate is null from pg_temp.faixas('t.n1') f order by f.o desc limit 1)
  and not exists (select 1 from pg_temp.faixas('t.n1') a join pg_temp.faixas('t.n1') b on b.o = a.o + 1
                   where b.de <> a.ate + 1),
  'pontos por faixa: [0, 0], depois faixas contíguas até a última, sem teto');
select is(
  array(select f.de from pg_temp.faixas('t.n1') f where f.de > 1 order by f.o),
  array(select x.f from (select distinct w.faixa_pontos as f from public.reward_products w where w.ativo order by 1 limit 10) x
         where x.f > 1 order by x.f),
  'pontos por faixa: os limites são as faixas de brinde ativas');
select is(
  array[(select f.n from pg_temp.faixas('t.n1') f where 6 between f.de and coalesce(f.ate, 2147483647))
          - (select f.n from pg_temp.faixas('t.n0') f where 6 between f.de and coalesce(f.ate, 2147483647)),
        (select sum(f.n)::integer from pg_temp.faixas('t.n1') f) - (select sum(f.n)::integer from pg_temp.faixas('t.n0') f)],
  array[1, 1], 'pontos por faixa: PY (6 pontos acumulados) entra na faixa que contém 6');
select ok(
  coalesce(
    (select (e ->> 'quantidade')::integer = 139 and (e ->> 'cupons')::integer = 2 and e ->> 'nome' = 'Produto Resumo'
            and e ->> 'embalagem' = '1 un'
       from jsonb_array_elements(current_setting('t.n1')::jsonb -> 'produtos') as e where e ->> 'sku' = 'resumo_teste'),
    jsonb_array_length(current_setting('t.n1')::jsonb -> 'produtos') = 10
      and (select min((e ->> 'quantidade')::integer) from jsonb_array_elements(current_setting('t.n1')::jsonb -> 'produtos') as e) >= 139),
  'produtos: quantidade aprovada (99 + 40) em 2 cupons aprovados, sem o recusado; ou já há 10 produtos maiores');
select is(
  array[pg_temp.chaves(current_setting('t.n1')::jsonb -> 'equipe_7d' -> 0),
        pg_temp.chaves(current_setting('t.n1')::jsonb -> 'pontos_por_faixa' -> 0),
        pg_temp.chaves(current_setting('t.n1')::jsonb -> 'produtos' -> 0),
        pg_temp.chaves(current_setting('t.n1')::jsonb -> 'participantes_por_uf' -> 0),
        pg_temp.chaves(current_setting('t.n1')::jsonb -> 'lojas_por_uf' -> 0),
        pg_temp.chaves(current_setting('t.n1')::jsonb -> 'horarios' -> 0),
        jsonb_array_length(current_setting('t.n1')::jsonb -> 'horarios')::text],
  array[pg_temp.lista(array['nome', 'papel', 'aprovados', 'recusados']),
        pg_temp.lista(array['de', 'ate', 'participantes']),
        pg_temp.lista(array['sku', 'nome', 'embalagem', 'quantidade', 'cupons']),
        pg_temp.lista(array['uf', 'total']),
        pg_temp.lista(array['uf', 'cupons']),
        pg_temp.lista(array['hora', 'cupons']),
        '24'],
  'listas da madrugada com as chaves do contrato; horários sempre com as 24 horas');
select ok(
  (current_setting('t.n1')::jsonb #>> '{analise,taxa_aprovacao_7d}')::numeric between 0 and 100
  and (current_setting('t.n1')::jsonb #>> '{analise,mediana_horas_7d}')::numeric
      <= (current_setting('t.n1')::jsonb #>> '{analise,p90_horas_7d}')::numeric,
  'análise de 7 dias: taxa de aprovação entre 0 e 100% e mediana até o p90');

-- =====================================================================================================================
-- Depois da madrugada: a série e os totais campo a campo
-- =====================================================================================================================
select set_config('t.c2', pg_temp.resumo(1, 'a')::text, true);
select set_config('t.l2', pg_temp.resumo(4, 'l')::text, true);
-- A linha do diário do dia D como a série a mostra (zeros onde não há linha), nas duas visões.
create function pg_temp.dia_serie(p_dia date) returns jsonb language sql stable as $$
  select jsonb_build_object('dia', to_char(g.dia, 'YYYY-MM-DD'),
                            'cadastros', coalesce(x.cadastros, 0),
                            'cupons_enviados', coalesce(x.cupons_enviados, 0),
                            'cupons_aprovados', coalesce(x.cupons_aprovados, 0),
                            'cupons_recusados', coalesce(x.cupons_recusados, 0),
                            'pontos_creditados', coalesce(x.pontos_creditados, 0),
                            'brindes_concedidos', coalesce(x.brindes_concedidos, 0),
                            'resgates_confirmados', coalesce(x.resgates_confirmados, 0),
                            'resgates_enviados', coalesce(x.resgates_enviados, 0),
                            'resgates_entregues', coalesce(x.resgates_entregues, 0))
    from (select p_dia as dia) g left join private.resumo_diario x on x.dia = g.dia;
$$;
create function pg_temp.dia_serie_log(p_dia date) returns jsonb language sql stable as $$
  select jsonb_build_object('dia', j -> 'dia', 'resgates_confirmados', j -> 'resgates_confirmados',
                            'resgates_enviados', j -> 'resgates_enviados', 'resgates_entregues', j -> 'resgates_entregues')
    from (select pg_temp.dia_serie(p_dia) as j) x;
$$;
select is(current_setting('t.c2')::jsonb -> 'serie' -> -2,
  (select jsonb_build_object('dia', to_char(x.dia, 'YYYY-MM-DD'), 'cadastros', x.cadastros,
                             'cupons_enviados', x.cupons_enviados, 'cupons_aprovados', x.cupons_aprovados,
                             'cupons_recusados', x.cupons_recusados, 'pontos_creditados', x.pontos_creditados,
                             'brindes_concedidos', x.brindes_concedidos, 'resgates_confirmados', x.resgates_confirmados,
                             'resgates_enviados', x.resgates_enviados, 'resgates_entregues', x.resgates_entregues)
     from private.resumo_diario x where x.dia = pg_temp.hoje() - 1),
  'série da visão completa: ontem (o penúltimo da série) é a linha do diário de ontem, nos 9 campos');
select is(current_setting('t.l2')::jsonb -> 'serie' -> -2,
  (select jsonb_build_object('dia', to_char(x.dia, 'YYYY-MM-DD'), 'resgates_confirmados', x.resgates_confirmados,
                             'resgates_enviados', x.resgates_enviados, 'resgates_entregues', x.resgates_entregues)
     from private.resumo_diario x where x.dia = pg_temp.hoje() - 1),
  'série da logística: ontem (o penúltimo da série) é a linha do diário de ontem, nos 3 campos');
select is(
  jsonb_build_array((current_setting('t.c2')::jsonb -> 'serie') - (-1), (current_setting('t.l2')::jsonb -> 'serie') - (-1)),
  jsonb_build_array(
    (select jsonb_agg(pg_temp.dia_serie(pg_temp.hoje() - i) order by i desc)
       from generate_series(1, pg_temp.n_fechados()) as i),
    (select jsonb_agg(pg_temp.dia_serie_log(pg_temp.hoje() - i) order by i desc)
       from generate_series(1, pg_temp.n_fechados()) as i)),
  'série das duas visões: os dias fechados, campo a campo, são as linhas do diário (zeros onde não há linha)');

select is(
  array[extract(epoch from (current_setting('t.c2')::jsonb ->> 'noturno_em')::timestamptz - now())::integer,
        extract(epoch from (current_setting('t.c2')::jsonb ->> 'noturno_em')::timestamptz
                           - (select n.calculado_em from private.resumo_noturno n))::integer],
  array[0, 0], 'depois da madrugada: noturno_em é o do cálculo da madrugada');
select is(
  (select array_agg((current_setting('t.c2')::jsonb #>> array['totais', t.c])::integer order by t.o)
     from unnest(array['participantes', 'participantes_com_cupom', 'cupons_enviados', 'cupons_aprovados',
                       'cupons_recusados', 'pontos_creditados', 'brindes_concedidos', 'brindes_entregues'])
          with ordinality as t (c, o)),
  (select array_agg((n.dados #>> array['totais', t.c])::integer + (m.dados #>> t.hoje::text[])::integer order by t.o)
     from private.resumo_noturno n, private.resumo_minuto m,
          (values (1, 'participantes', '{hoje,cadastros}'), (2, 'participantes_com_cupom', '{novos_com_cupom}'),
                  (3, 'cupons_enviados', '{hoje,cupons_enviados}'), (4, 'cupons_aprovados', '{hoje,cupons_aprovados}'),
                  (5, 'cupons_recusados', '{hoje,cupons_recusados}'), (6, 'pontos_creditados', '{hoje,pontos_creditados}'),
                  (7, 'brindes_concedidos', '{hoje,brindes_concedidos}'),
                  (8, 'brindes_entregues', '{hoje,resgates_entregues}')) as t (o, c, hoje)),
  'os 8 totais = os do noturno (até ontem) + os de hoje do instantâneo, campo a campo (participantes com cupom: + os '
  'que mandaram o primeiro hoje; brindes entregues: + as entregas de hoje)');

-- =====================================================================================================================
-- Virada do dia: um instantâneo recente, mas de ontem, é recalculado (o "hoje" nunca traz o dia anterior)
-- =====================================================================================================================
create function pg_temp.instantaneo_de_ontem() returns void language sql as $$
  update private.resumo_minuto
     set calculado_em = now(),
         dados = jsonb_set(jsonb_set(dados, '{dia}', to_jsonb(to_char(pg_temp.hoje() - 1, 'YYYY-MM-DD'))),
                           '{hoje,resgates_confirmados}', '-1');
$$;
select pg_temp.instantaneo_de_ontem();
select set_config('t.c4', pg_temp.resumo(1, 'a')::text, true);
select set_config('t.m4', (select m.dados ->> 'dia' from private.resumo_minuto m), true);
select pg_temp.instantaneo_de_ontem();
select set_config('t.l4', pg_temp.resumo(4, 'l')::text, true);
select set_config('t.ml4', (select m.dados ->> 'dia' from private.resumo_minuto m), true);
select is(
  jsonb_build_array(current_setting('t.m4'), current_setting('t.c4')::jsonb -> 'hoje',
                    current_setting('t.c4')::jsonb -> 'serie' -> -1),
  jsonb_build_array(to_char(pg_temp.hoje(), 'YYYY-MM-DD'), current_setting('t.c3')::jsonb -> 'hoje',
                    jsonb_build_object('dia', to_char(pg_temp.hoje(), 'YYYY-MM-DD'))
                      || (current_setting('t.c3')::jsonb -> 'hoje')),
  'virada do dia (visão completa): o instantâneo de ontem é refeito; o hoje e o último ponto da série são de hoje');
select is(
  jsonb_build_array(current_setting('t.ml4'), current_setting('t.l4')::jsonb -> 'hoje',
                    current_setting('t.l4')::jsonb -> 'serie' -> -1),
  jsonb_build_array(to_char(pg_temp.hoje(), 'YYYY-MM-DD'), current_setting('t.l3')::jsonb -> 'hoje',
                    jsonb_build_object('dia', to_char(pg_temp.hoje(), 'YYYY-MM-DD'))
                      || (current_setting('t.l3')::jsonb -> 'hoje')),
  'virada do dia (logística): o instantâneo de ontem é refeito; o hoje e o último ponto da série são de hoje');

-- =====================================================================================================================
-- Dias úteis (seg–sex): 09/11/2026 é segunda
-- =====================================================================================================================
select results_eq(
  $$ select private.dias_uteis(x.de::date, x.ate::date)
       from (values (1, '2026-11-09', '2026-11-09'), (2, '2026-11-09', '2026-11-10'), (3, '2026-11-13', '2026-11-16'),
                    (4, '2026-11-14', '2026-11-16'), (5, '2026-11-13', '2026-11-15'), (6, '2026-11-02', '2026-11-16'),
                    (7, '2026-10-30', '2026-11-13'), (8, '2026-10-29', '2026-11-13'), (9, '2026-12-30', '2027-01-04'),
                    (10, '2026-11-16', '2026-11-13'), (11, null, '2026-11-13')) as x (o, de, ate)
      order by x.o $$,
  $$ values (0), (1), (1), (1), (0), (10), (10), (11), (3), (0), (0) $$,
  'dias úteis em (de, até]: mesmo dia 0; seg→ter 1; sex→seg 1; sáb→seg 1; sex→dom 0; duas semanas 10; '
  'qui→sex seguinte 11; virada do ano 3; até antes de de, ou nulo, 0');
select is((select p.provolatile::text from pg_proc p where p.oid = 'private.dias_uteis(date, date)'::regprocedure), 'i',
  'dias_uteis é imutável');

-- =====================================================================================================================
-- Limite: 30 consultas por minuto por pessoa (recusa devolvida, não lançada)
-- =====================================================================================================================
select is((select count(*)::integer from generate_series(1, 31) as n where (pg_temp.resumo(5, 'r2') ->> 'ok')::boolean),
  30, '30 consultas ao resumo por minuto por pessoa: a 31ª é recusada');
select is((select array[x ->> 'ok', x ->> 'motivo', (x ? 'aguarde_s')::text] from (select pg_temp.resumo(5, 'r2') as x) y),
  array['false', 'rate_limited', 'true'], 'a recusa volta como {ok: false, motivo: rate_limited, aguarde_s}');

-- =====================================================================================================================
-- Telas e agendamento
-- =====================================================================================================================
select results_eq(
  $$ select p.papel, private.telas_do_papel(p.papel)
       from unnest(array['auditor', 'logistica', 'gestao', 'leitura']) with ordinality as p (papel, o) order by p.o $$,
  $$ values -- S-24: Participantes (a planilha) logo depois da Moderação, para auditor e gestão.
            ('auditor', array['moderacao', 'participantes', 'conferencia', 'resumo', 'estoque', 'catalogo']),
            -- S-20: a logística também confere ("Auditar resgates" antes de Entregas); S-25: e tem a planilha (é o SAC).
            ('logistica', array['conferencia', 'participantes', 'resgates', 'resumo', 'estoque']),
            ('gestao', array['dashboard', 'resumo', 'moderacao', 'participantes', 'conferencia', 'resgates', 'estoque',
                             'catalogo', 'auditoria', 'usuarios', 'lgpd']),
            ('leitura', array['dashboard', 'resumo', 'auditoria']) $$,
  'telas: Resumo para auditor, logística, gestão e leitura, logo depois da tela de trabalho (a primeira, a do login)');
select ok(public.staff_me(pg_temp.u(4), pg_temp.sid('l')) -> 'telas' ? 'resumo', 'admin eu (logística): a tela Resumo no menu');
select results_eq(
  $$ select j.schedule::text, j.command::text, j.active from cron.job j where j.jobname = 'baly_resumo_noite' $$,
  $$ values ('1 3 * * *', 'select private.resumo_recalcular_noite()', true) $$,
  'pg_cron: a madrugada do resumo às 03:01 UTC (00:01 de Brasília, logo depois da meia-noite)');

select * from finish();
rollback;
