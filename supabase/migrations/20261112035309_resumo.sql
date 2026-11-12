-- Resumo (12/11/2026, pedido do colega; contrato em packages/core/src/painel/resumoEsquemas.ts): a tela "Resumo" da
-- equipe, com indicadores e séries agregados, sem dado pessoal. Auditor, gestão e leitura veem a visão `completa`; a
-- logística, a visão `logistica` (pedidos, brindes por faixa com o estoque, prazos e a série de confirmações, envios e
-- entregas).
--
-- Desempenho (regra 10, skill escala-e-carga): nenhuma visita varre tabela grande.
-- - O "agora" (hoje, fila, brindes por faixa, prazos, pedidos) é um instantâneo de no máximo 60 s
--   (`private.resumo_minuto`), recalculado por quem chega primeiro (try lock), como o painel: as contagens de hoje
--   leem só o intervalo de hoje por índice; fila, pedidos e prazos leem só o que está pendente; a contagem por brinde
--   lê o índice (reward_product_id, status).
-- - Os dias fechados (`private.resumo_diario`) e as distribuições pesadas (`private.resumo_noturno`: totais, funil,
--   UFs, faixas de pontos, produtos, horários, documentos, análise da equipe) saem do job da madrugada (pg_cron, em
--   UTC; o dia do negócio é o de São Paulo).
-- - A visita lê no máximo 30 linhas do diário mais as duas linhas de instantâneo.
--
-- `admin_resumo` é `security definer`, `search_path = ''` e executável só por `service_role`; confere a sessão e o
-- papel no banco (`private.papel`) e limita a 30 consultas por minuto por pessoa (recusa devolvida, não lançada).
-- As funções de `private` não têm GRANT (os privilégios padrão já negam).

-- =====================================================================================================================
-- 1. Índices das contagens do dia
-- =====================================================================================================================
-- As tabelas da produção ainda são pequenas: create index normal (sem concurrently, que não roda em transação).
create index receipts_created_at_idx on public.receipts (created_at);
create index redemptions_created_at_idx on public.redemptions (created_at);
-- As confirmações, os envios e as entregas do dia são contados pelos eventos (não por `redemptions.confirmado_em`).
create index redemption_events_status_at_idx on public.redemption_events (status, at);
-- Contagem por brinde e situação no instantâneo: só o índice é lido (index-only), nunca as linhas com endereço cifrado.
create index redemptions_premio_status_idx on public.redemptions (reward_product_id, status);
-- O novo começa por `reward_product_id`: serve à chave estrangeira e às buscas por brinde, e o antigo só custaria escrita.
drop index public.redemptions_reward_idx;

-- =====================================================================================================================
-- 2. Tabelas internas (sem acesso pela API)
-- =====================================================================================================================
create table private.resumo_diario (
  dia                  date primary key,
  cadastros            integer not null default 0,
  cupons_enviados      integer not null default 0,
  cupons_aprovados     integer not null default 0,
  cupons_recusados     integer not null default 0,
  pontos_creditados    integer not null default 0,
  brindes_concedidos   integer not null default 0,
  resgates_confirmados integer not null default 0,
  resgates_enviados    integer not null default 0,
  resgates_entregues   integer not null default 0,
  calculado_em         timestamptz not null
);
comment on table private.resumo_diario is
  'Resumo: contagens de cada dia fechado (São Paulo), calculadas de madrugada. Sem dado pessoal.';
alter table private.resumo_diario enable row level security;

create table private.resumo_minuto (
  id           smallint primary key default 1 check (id = 1),
  calculado_em timestamptz not null,
  dados        jsonb not null
);
comment on table private.resumo_minuto is
  'Resumo: instantâneo do "agora" (hoje, fila, brindes por faixa, prazos, pedidos). Uma linha, de no máximo 60 s.';
alter table private.resumo_minuto enable row level security;

create table private.resumo_noturno (
  id           smallint primary key default 1 check (id = 1),
  calculado_em timestamptz not null,
  dados        jsonb not null
);
comment on table private.resumo_noturno is
  'Resumo: totais e distribuições até ontem (São Paulo), calculados de madrugada. Uma linha.';
alter table private.resumo_noturno enable row level security;

-- =====================================================================================================================
-- 3. Dias úteis (seg–sex) para a idade da fila: o regulamento dá 10 dias úteis para a análise (4.3 e 7.4.1)
-- =====================================================================================================================
-- Quantos dias de segunda a sexta há em (p_de, p_ate]: enviado na sexta, na segunda tem 1. Sem feriados (o
-- regulamento não os lista). Conta fechada a partir de uma segunda-feira (01/01/2001): f(x) = dias úteis de lá até x.
create function private.dias_uteis(p_de date, p_ate date)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case
    when p_de is null or p_ate is null or p_ate <= p_de then 0
    else ((5 * floor(a.n / 7.0) + least(a.n - 7 * floor(a.n / 7.0) + 1, 5))
          - (5 * floor(d.n / 7.0) + least(d.n - 7 * floor(d.n / 7.0) + 1, 5)))::integer
  end
  from (select p_ate - date '2001-01-01' as n) a, (select p_de - date '2001-01-01' as n) d;
$$;
comment on function private.dias_uteis(date, date) is
  'Resumo: dias de segunda a sexta em (p_de, p_ate]; 0 se p_ate <= p_de. Sem feriados.';

-- =====================================================================================================================
-- 4. Instantâneo do "agora" (no máximo 60 s; quem chega primeiro recalcula)
-- =====================================================================================================================
create function private.resumo_recalcular_minuto()
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_dia   date := (now() at time zone 'America/Sao_Paulo')::date;
  v_hoje  timestamptz := v_dia::timestamp at time zone 'America/Sao_Paulo';
  v_dados jsonb;
begin
  with
  cad as (select count(*)::integer as n from public.profiles p where p.created_at >= v_hoje),
  env as (select count(*)::integer as n from public.receipts r where r.created_at >= v_hoje),
  -- Quem mandou o primeiro cupom hoje: somado aos "participantes com cupom" da madrugada.
  novos as (select count(*)::integer as n
              from (select distinct r.user_id from public.receipts r where r.created_at >= v_hoje) u
             where not exists (select 1 from public.receipts a where a.user_id = u.user_id and a.created_at < v_hoje)),
  decididos as (select count(*) filter (where r.status = 'aprovado')::integer as aprovados,
                       count(*) filter (where r.status = 'reprovado')::integer as recusados,
                       coalesce(sum(coalesce(r.pontos_creditados, r.pontos_aprovados))
                                  filter (where r.status = 'aprovado'), 0)::integer as pontos
                  from public.receipts r where r.reviewed_at >= v_hoje),
  brindes as (select count(*)::integer as n from public.redemptions d where d.created_at >= v_hoje and d.origem = 'faixa'),
  -- Pedidos distintos, não eventos: o pedido devolvido pela conferência e confirmado de novo no mesmo dia conta uma vez.
  eventos as (select count(distinct e.redemption_id) filter (where e.status = 'solicitado')::integer as confirmados,
                     count(distinct e.redemption_id) filter (where e.status = 'enviado')::integer as enviados,
                     count(distinct e.redemption_id) filter (where e.status = 'entregue')::integer as entregues
                from public.redemption_events e
               where e.status in ('solicitado', 'enviado', 'entregue') and e.at >= v_hoje),
  -- Fila agrupada pelo dia do envio (poucas linhas): a idade em dias úteis sai uma vez por dia, não por cupom.
  fila as (select private.dias_uteis(f.dia, v_dia) as idade, f.n, f.mais_antigo
             from (select (r.created_at at time zone 'America/Sao_Paulo')::date as dia, count(*)::integer as n,
                          min(r.created_at) as mais_antigo
                     from public.receipts r where r.status = 'em_analise' group by 1) f),
  premio as (select d.reward_product_id as id,
                    count(*) filter (where d.status = 'disponivel')::integer as disponivel,
                    count(*) filter (where d.status = 'solicitado')::integer as solicitado,
                    count(*) filter (where d.status = 'aprovado')::integer as aprovado,
                    count(*) filter (where d.status = 'separado')::integer as separado,
                    count(*) filter (where d.status = 'enviado')::integer as enviado,
                    count(*) filter (where d.status = 'entregue')::integer as entregue,
                    count(*) filter (where d.status = 'cancelado')::integer as cancelado
               from public.redemptions d group by d.reward_product_id)
  select jsonb_build_object(
    'dia', to_char(v_dia, 'YYYY-MM-DD'),
    'hoje', jsonb_build_object(
      'cadastros', (select c.n from cad c),
      'cupons_enviados', (select e.n from env e),
      'cupons_aprovados', (select x.aprovados from decididos x),
      'cupons_recusados', (select x.recusados from decididos x),
      'pontos_creditados', (select x.pontos from decididos x),
      'brindes_concedidos', (select b.n from brindes b),
      'resgates_confirmados', (select v.confirmados from eventos v),
      'resgates_enviados', (select v.enviados from eventos v),
      'resgates_entregues', (select v.entregues from eventos v)),
    'novos_com_cupom', (select n.n from novos n),
    'fila', jsonb_build_object(
      'total', (select coalesce(sum(f.n), 0) from fila f),
      'mais_antigo_em', (select min(f.mais_antigo) from fila f),
      'por_idade', (select jsonb_agg(jsonb_build_object(
                                       'faixa', x.faixa,
                                       'total', (select coalesce(sum(f.n), 0) from fila f where f.idade between x.de and x.ate))
                                     order by x.de)
                      from (values ('0-1', 0, 1), ('2-3', 2, 3), ('4-5', 4, 5), ('6-10', 6, 10),
                                   ('mais_de_10', 11, 2147483647)) as x (faixa, de, ate)),
      'fora_do_prazo', (select coalesce(sum(f.n), 0) from fila f where f.idade > 10)),
    -- As faixas ativas e as que já têm brinde, até 50: as ativas primeiro, depois pela faixa.
    'brindes_por_faixa', (select coalesce(jsonb_agg(jsonb_build_object(
                                   'premio_id', w.id, 'nome', w.nome, 'modelo', w.modelo, 'faixa_pontos', w.faixa_pontos,
                                   'ativo', w.ativo,
                                   'disponivel', coalesce(c.disponivel, 0),
                                   'em_conferencia', coalesce(c.solicitado, 0),
                                   'com_logistica', coalesce(c.aprovado + c.separado, 0),
                                   'enviados', coalesce(c.enviado, 0),
                                   'entregues', coalesce(c.entregue, 0),
                                   'cancelados', coalesce(c.cancelado, 0),
                                   'estoque_total', w.estoque_total,
                                   'estoque_restante', w.estoque_total - w.reservado)
                                 order by w.ativo desc, w.faixa_pontos, w.ordem, w.id), '[]'::jsonb)
                            from (select w1.id, w1.nome, w1.modelo, w1.faixa_pontos, w1.ativo, w1.ordem, w1.estoque_total,
                                         w1.reservado
                                    from public.reward_products w1
                                   where w1.ativo or exists (select 1 from premio c1 where c1.id = w1.id)
                                   order by w1.ativo desc, w1.faixa_pontos, w1.ordem, w1.id
                                   limit 50) w
                            left join premio c on c.id = w.id),
    'pedidos', (select jsonb_build_object('em_conferencia', coalesce(sum(c.solicitado), 0),
                                          'aprovado', coalesce(sum(c.aprovado), 0),
                                          'separado', coalesce(sum(c.separado), 0),
                                          'enviado', coalesce(sum(c.enviado), 0),
                                          'entregue', coalesce(sum(c.entregue), 0))
                  from premio c),
    -- Prazo de postagem do que ainda depende da equipe, em faixas que não se sobrepõem.
    'prazos', (select jsonb_build_object(
                        'em_dia', count(*) filter (where d.prazo_postagem_ate >= now() + interval '7 days'),
                        'ate_7_dias', count(*) filter (where d.prazo_postagem_ate >= now() + interval '3 days'
                                                         and d.prazo_postagem_ate < now() + interval '7 days'),
                        'ate_3_dias', count(*) filter (where d.prazo_postagem_ate >= now()
                                                         and d.prazo_postagem_ate < now() + interval '3 days'),
                        'atrasados', count(*) filter (where d.prazo_postagem_ate < now()))
                 from public.redemptions d
                where d.status in ('solicitado', 'aprovado', 'separado') and d.prazo_postagem_ate is not null))
    into v_dados;

  insert into private.resumo_minuto as s (id, calculado_em, dados) values (1, now(), v_dados)
  on conflict (id) do update set calculado_em = excluded.calculado_em, dados = excluded.dados;
  return v_dados;
end
$$;
comment on function private.resumo_recalcular_minuto() is
  'Resumo: recalcula o instantâneo do "agora" (chamado por admin_resumo quando ele tem mais de 60 s).';

-- =====================================================================================================================
-- 5. Madrugada: dias fechados e distribuições até ontem (São Paulo)
-- =====================================================================================================================
-- (a) Dias fechados: os que faltam desde o primeiro dia com dado (até 120 dias para trás) e sempre ontem e anteontem
-- (cupom decidido ou evento gravado perto da meia-noite). Idempotente (upsert).
-- (b) Totais, funil e distribuições com corte na meia-noite de hoje. Participante é perfil não anonimizado.
create function private.resumo_recalcular_noite()
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_dia      date := (now() at time zone 'America/Sao_Paulo')::date;
  v_corte    timestamptz := v_dia::timestamp at time zone 'America/Sao_Paulo';
  v_7d       timestamptz := (v_dia - 7)::timestamp at time zone 'America/Sao_Paulo';
  v_30d      timestamptz := (v_dia - 30)::timestamp at time zone 'America/Sao_Paulo';
  v_primeiro date;
  v_dias     date[];
  v_ini      timestamptz;
  v_faixas   integer[];
  v_dados    jsonb;
begin
  -- (a) Dias fechados
  v_primeiro := (least((select min(p.created_at) from public.profiles p),
                       (select min(r.created_at) from public.receipts r)) at time zone 'America/Sao_Paulo')::date;
  if v_primeiro is not null then
    v_primeiro := greatest(v_primeiro, v_dia - 120);
  end if;
  select array_agg(t.dia order by t.dia) into v_dias
    from (select v_primeiro + i as dia
            from generate_series(0, (v_dia - 1) - v_primeiro) as i
           where not exists (select 1 from private.resumo_diario x where x.dia = v_primeiro + i)
          union
          select v_dia - 1
          union
          select v_dia - 2) t;
  v_ini := v_dias[1]::timestamp at time zone 'America/Sao_Paulo';

  insert into private.resumo_diario as x (dia, cadastros, cupons_enviados, cupons_aprovados, cupons_recusados,
                                          pontos_creditados, brindes_concedidos, resgates_confirmados,
                                          resgates_enviados, resgates_entregues, calculado_em)
  select g.dia, coalesce(c.n, 0), coalesce(e.n, 0), coalesce(dc.aprovados, 0), coalesce(dc.recusados, 0),
         coalesce(dc.pontos, 0), coalesce(b.n, 0), coalesce(v.confirmados, 0), coalesce(v.enviados, 0),
         coalesce(v.entregues, 0), now()
    from unnest(v_dias) as g (dia)
    left join (select (p.created_at at time zone 'America/Sao_Paulo')::date as dia, count(*)::integer as n
                 from public.profiles p where p.created_at >= v_ini and p.created_at < v_corte group by 1) c
           on c.dia = g.dia
    left join (select (r.created_at at time zone 'America/Sao_Paulo')::date as dia, count(*)::integer as n
                 from public.receipts r where r.created_at >= v_ini and r.created_at < v_corte group by 1) e
           on e.dia = g.dia
    left join (select (r.reviewed_at at time zone 'America/Sao_Paulo')::date as dia,
                      count(*) filter (where r.status = 'aprovado')::integer as aprovados,
                      count(*) filter (where r.status = 'reprovado')::integer as recusados,
                      coalesce(sum(coalesce(r.pontos_creditados, r.pontos_aprovados))
                                 filter (where r.status = 'aprovado'), 0)::integer as pontos
                 from public.receipts r where r.reviewed_at >= v_ini and r.reviewed_at < v_corte group by 1) dc
           on dc.dia = g.dia
    left join (select (d.created_at at time zone 'America/Sao_Paulo')::date as dia, count(*)::integer as n
                 from public.redemptions d
                where d.created_at >= v_ini and d.created_at < v_corte and d.origem = 'faixa' group by 1) b
           on b.dia = g.dia
    -- Pedidos distintos por dia (devolvido e confirmado de novo no mesmo dia conta uma vez), como no instantâneo.
    left join (select (ev.at at time zone 'America/Sao_Paulo')::date as dia,
                      count(distinct ev.redemption_id) filter (where ev.status = 'solicitado')::integer as confirmados,
                      count(distinct ev.redemption_id) filter (where ev.status = 'enviado')::integer as enviados,
                      count(distinct ev.redemption_id) filter (where ev.status = 'entregue')::integer as entregues
                 from public.redemption_events ev
                where ev.status in ('solicitado', 'enviado', 'entregue') and ev.at >= v_ini and ev.at < v_corte
                group by 1) v
           on v.dia = g.dia
  on conflict (dia) do update
    set cadastros = excluded.cadastros, cupons_enviados = excluded.cupons_enviados,
        cupons_aprovados = excluded.cupons_aprovados, cupons_recusados = excluded.cupons_recusados,
        pontos_creditados = excluded.pontos_creditados, brindes_concedidos = excluded.brindes_concedidos,
        resgates_confirmados = excluded.resgates_confirmados, resgates_enviados = excluded.resgates_enviados,
        resgates_entregues = excluded.resgates_entregues, calculado_em = excluded.calculado_em;

  -- (b) Faixas de pontos: as faixas ativas (as 10 menores, para caber nas 12 linhas do contrato).
  select (array_agg(distinct w.faixa_pontos order by w.faixa_pontos))[1:10] into v_faixas
    from public.reward_products w where w.ativo;

  with
  base as (select p.id, p.uf, coalesce(b.acumulado, 0) as acumulado
             from public.profiles p left join public.balances b on b.user_id = p.id
            where p.anonimizado_em is null and p.created_at < v_corte),
  cupons as (select r.user_id, bool_or(r.status = 'aprovado' and r.reviewed_at < v_corte) as aprovado
               from public.receipts r where r.created_at < v_corte group by r.user_id),
  resgates as (select d.user_id, bool_or(d.confirmado_em < v_corte) as confirmou, bool_or(d.status = 'entregue') as recebeu
                 from public.redemptions d group by d.user_id),
  aprovados as (select r.id, r.uf, r.access_key
                  from public.receipts r where r.status = 'aprovado' and r.reviewed_at < v_corte),
  totais as (select count(*) filter (where r.created_at < v_corte)::integer as enviados,
                    count(*) filter (where r.status = 'aprovado' and r.reviewed_at < v_corte)::integer as aprovados,
                    count(*) filter (where r.status = 'reprovado' and r.reviewed_at < v_corte)::integer as recusados,
                    coalesce(sum(coalesce(r.pontos_creditados, r.pontos_aprovados))
                               filter (where r.status = 'aprovado' and r.reviewed_at < v_corte), 0)::integer as pontos
               from public.receipts r),
  funil as (select count(*)::integer as cadastros,
                   count(c.user_id)::integer as com_cupom,
                   count(*) filter (where c.aprovado)::integer as com_aprovado,
                   count(*) filter (where b.acumulado >= v_faixas[1])::integer as atingiram_faixa,
                   count(*) filter (where s.confirmou)::integer as confirmaram_resgate,
                   count(*) filter (where s.recebeu)::integer as receberam_brinde
              from base b
              left join cupons c on c.user_id = b.id
              left join resgates s on s.user_id = b.id),
  -- [0, 0], [1, f1 − 1], [f1, f2 − 1], …, [fn, sem teto]; sem faixa ativa: [0, 0] e [1, sem teto].
  limites as (select l.de, l.ate
                from (select 0 as de, 0 as ate
                      union all
                      select coalesce(v_faixas[i - 1], 1), v_faixas[i] - 1 from generate_subscripts(v_faixas, 1) as i
                      union all
                      select coalesce(v_faixas[cardinality(v_faixas)], 1), null) l
               where l.ate is null or l.ate >= l.de),
  decisoes as (select r.status, r.reviewed_by,
                      greatest(extract(epoch from r.reviewed_at - r.created_at), 0)::double precision / 3600 as horas
                 from public.receipts r
                where r.reviewed_at >= v_7d and r.reviewed_at < v_corte and r.status in ('aprovado', 'reprovado'))
  select jsonb_build_object(
    'dia', to_char(v_dia - 1, 'YYYY-MM-DD'),
    'totais', (select jsonb_build_object(
                        'participantes', f.cadastros,
                        'participantes_com_cupom', f.com_cupom,
                        'cupons_enviados', t.enviados,
                        'cupons_aprovados', t.aprovados,
                        'cupons_recusados', t.recusados,
                        'pontos_creditados', t.pontos,
                        'brindes_concedidos', (select count(*) from public.redemptions d
                                                where d.origem = 'faixa' and d.created_at < v_corte),
                        'brindes_entregues', (select count(distinct ev.redemption_id) from public.redemption_events ev
                                               where ev.status = 'entregue' and ev.at < v_corte))
                 from funil f, totais t),
    'funil', (select to_jsonb(f) from funil f),
    'participantes_por_uf', (select coalesce(jsonb_agg(jsonb_build_object('uf', q.uf, 'total', q.n)
                                                       order by q.n desc, q.uf nulls last), '[]'::jsonb)
                               from (select b.uf, count(*)::integer as n from base b
                                      group by b.uf order by 2 desc, 1 nulls last limit 28) q),
    'pontos_por_faixa', (select coalesce(jsonb_agg(jsonb_build_object('de', q.de, 'ate', q.ate, 'participantes', q.n)
                                                   order by q.de), '[]'::jsonb)
                           from (select l.de, l.ate, count(b.id)::integer as n
                                   from limites l
                                   left join base b on greatest(b.acumulado, 0) >= l.de
                                                   and (l.ate is null or greatest(b.acumulado, 0) <= l.ate)
                                  group by l.de, l.ate) q),
    'produtos', (select coalesce(jsonb_agg(jsonb_build_object('sku', q.sku, 'nome', p.nome, 'embalagem', p.embalagem,
                                                              'quantidade', q.quantidade, 'cupons', q.cupons)
                                           order by q.quantidade desc, q.sku), '[]'::jsonb)
                   from (select i.sku, sum(coalesce(i.qtd_aprovada, i.qtd))::integer as quantidade,
                                count(*)::integer as cupons
                           from aprovados a join public.receipt_items i on i.receipt_id = a.id
                          where coalesce(i.qtd_aprovada, i.qtd) > 0
                          group by i.sku order by 2 desc, 1 limit 10) q
                   join public.products p on p.sku = q.sku),
    'horarios', (select jsonb_agg(jsonb_build_object('hora', h.hora, 'cupons', coalesce(c.n, 0)) order by h.hora)
                   from generate_series(0, 23) as h (hora)
                   left join (select extract(hour from r.created_at at time zone 'America/Sao_Paulo')::integer as hora,
                                     count(*)::integer as n
                                from public.receipts r where r.created_at >= v_30d and r.created_at < v_corte
                               group by 1) c on c.hora = h.hora),
    'lojas_por_uf', (select coalesce(jsonb_agg(jsonb_build_object('uf', q.uf, 'cupons', q.n) order by q.n desc, q.uf),
                                     '[]'::jsonb)
                       from (select a.uf, count(*)::integer as n from aprovados a
                              group by a.uf order by 2 desc, 1 limit 27) q),
    -- Modelo do documento na chave (posições 21 e 22): 65 é NFC-e, 55 é NF-e.
    'documentos', (select jsonb_build_object('nfce', count(*) filter (where substr(a.access_key, 21, 2) = '65'),
                                             'nfe', count(*) filter (where substr(a.access_key, 21, 2) = '55'))
                     from aprovados a),
    'analise', (select jsonb_build_object(
                         'decisoes_7d', count(*),
                         'taxa_aprovacao_7d', case when count(*) > 0
                                                   then round(100.0 * count(*) filter (where d.status = 'aprovado')
                                                              / count(*), 1) end,
                         'mediana_horas_7d', round((percentile_cont(0.5) within group (order by d.horas))::numeric, 1),
                         'p90_horas_7d', round((percentile_cont(0.9) within group (order by d.horas))::numeric, 1))
                  from decisoes d),
    -- Nome da equipe, nunca de participante.
    'equipe_7d', (select coalesce(jsonb_agg(jsonb_build_object('nome', coalesce(a.nome, 'Sem nome'), 'papel', a.papel,
                                                               'aprovados', q.aprovados, 'recusados', q.recusados)
                                            order by q.aprovados + q.recusados desc, coalesce(a.nome, 'Sem nome'),
                                                     q.reviewed_by), '[]'::jsonb)
                    from (select d.reviewed_by,
                                 count(*) filter (where d.status = 'aprovado')::integer as aprovados,
                                 count(*) filter (where d.status = 'reprovado')::integer as recusados
                            from decisoes d where d.reviewed_by is not null
                           group by d.reviewed_by order by count(*) desc, d.reviewed_by limit 50) q
                    join public.admin_roles a on a.user_id = q.reviewed_by))
    into v_dados;

  insert into private.resumo_noturno as s (id, calculado_em, dados) values (1, now(), v_dados)
  on conflict (id) do update set calculado_em = excluded.calculado_em, dados = excluded.dados;
  return v_dados;
end
$$;
comment on function private.resumo_recalcular_noite() is
  'Resumo (pg_cron, 00:01 de Brasília): dias fechados que faltam, ontem e anteontem, e as distribuições até ontem.';

-- =====================================================================================================================
-- 6. `admin resumo` (auditor, gestão, leitura e logística)
-- =====================================================================================================================
create function public.admin_resumo(p_actor uuid, p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dia   date := (now() at time zone 'America/Sao_Paulo')::date;
  v_min   private.resumo_minuto;
  v_noite private.resumo_noturno;
  v_n     jsonb;
  v_hoje  jsonb;
  v_tot   jsonb;
  v_serie jsonb;
begin
  if not private.papel(p_actor, p_session_id, 'auditor', 'gestao', 'leitura', 'logistica') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not private.contar('resumo:' || p_actor::text, 30, interval '1 minute') then
    return jsonb_build_object('ok', false, 'motivo', 'rate_limited', 'aguarde_s', private.aguarde_janela(interval '1 minute'));
  end if;

  -- Instantâneo com mais de 60 s: quem chega primeiro recalcula, sem fila (try lock). De outro dia (virou a meia-noite):
  -- recalcula sempre, para "hoje" nunca trazer o dia anterior.
  select * into v_min from private.resumo_minuto m where m.id = 1;
  if v_min.calculado_em is null
     or v_min.dados ->> 'dia' is distinct from to_char(v_dia, 'YYYY-MM-DD')
     or (v_min.calculado_em < now() - interval '60 seconds'
         and pg_try_advisory_xact_lock(hashtextextended('baly:resumo_minuto', 0))) then
    perform private.resumo_recalcular_minuto();
    select * into v_min from private.resumo_minuto m where m.id = 1;
  end if;
  v_hoje := v_min.dados -> 'hoje';

  -- Antes da primeira madrugada: partes do noturno zeradas ou vazias.
  select * into v_noite from private.resumo_noturno n where n.id = 1;
  v_n := coalesce(v_noite.dados, jsonb_build_object(
    'totais', jsonb_build_object('participantes', 0, 'participantes_com_cupom', 0, 'cupons_enviados', 0,
                                 'cupons_aprovados', 0, 'cupons_recusados', 0, 'pontos_creditados', 0,
                                 'brindes_concedidos', 0, 'brindes_entregues', 0),
    'funil', jsonb_build_object('cadastros', 0, 'com_cupom', 0, 'com_aprovado', 0, 'atingiram_faixa', 0,
                                'confirmaram_resgate', 0, 'receberam_brinde', 0),
    'participantes_por_uf', '[]'::jsonb,
    'pontos_por_faixa', '[]'::jsonb,
    'produtos', '[]'::jsonb,
    'horarios', (select jsonb_agg(jsonb_build_object('hora', h, 'cupons', 0) order by h) from generate_series(0, 23) as h),
    'lojas_por_uf', '[]'::jsonb,
    'documentos', jsonb_build_object('nfce', 0, 'nfe', 0),
    'analise', jsonb_build_object('decisoes_7d', 0, 'taxa_aprovacao_7d', null, 'mediana_horas_7d', null,
                                  'p90_horas_7d', null),
    'equipe_7d', '[]'::jsonb));

  -- Série: os 30 dias fechados (zeros onde não há linha) e hoje, do mais antigo para o mais novo.
  select jsonb_agg(jsonb_build_object(
           'dia', to_char(g.dia, 'YYYY-MM-DD'),
           'cadastros', coalesce(x.cadastros, 0),
           'cupons_enviados', coalesce(x.cupons_enviados, 0),
           'cupons_aprovados', coalesce(x.cupons_aprovados, 0),
           'cupons_recusados', coalesce(x.cupons_recusados, 0),
           'pontos_creditados', coalesce(x.pontos_creditados, 0),
           'brindes_concedidos', coalesce(x.brindes_concedidos, 0),
           'resgates_confirmados', coalesce(x.resgates_confirmados, 0),
           'resgates_enviados', coalesce(x.resgates_enviados, 0),
           'resgates_entregues', coalesce(x.resgates_entregues, 0))
         order by g.dia)
    into v_serie
    from (select v_dia - i as dia from generate_series(1, 30) as i) g
    left join private.resumo_diario x on x.dia = g.dia;
  v_serie := v_serie || jsonb_build_array(jsonb_build_object('dia', to_char(v_dia, 'YYYY-MM-DD')) || v_hoje);

  if exists (select 1 from public.admin_roles r where r.user_id = p_actor and r.papel = 'logistica') then
    return jsonb_build_object(
      'ok', true,
      'visao', 'logistica',
      'atualizado_em', v_min.calculado_em,
      'noturno_em', v_noite.calculado_em,
      'hoje', jsonb_build_object('resgates_confirmados', v_hoje -> 'resgates_confirmados',
                                 'resgates_enviados', v_hoje -> 'resgates_enviados',
                                 'resgates_entregues', v_hoje -> 'resgates_entregues'),
      'serie', (select jsonb_agg(jsonb_build_object('dia', t.e -> 'dia',
                                                    'resgates_confirmados', t.e -> 'resgates_confirmados',
                                                    'resgates_enviados', t.e -> 'resgates_enviados',
                                                    'resgates_entregues', t.e -> 'resgates_entregues')
                                 order by t.n)
                  from jsonb_array_elements(v_serie) with ordinality as t (e, n)),
      'pedidos', v_min.dados -> 'pedidos',
      'brindes_por_faixa', v_min.dados -> 'brindes_por_faixa',
      'prazos', v_min.dados -> 'prazos');
  end if;

  -- Totais: até ontem (madrugada) + hoje (instantâneo).
  v_tot := v_n -> 'totais';
  return jsonb_build_object(
    'ok', true,
    'visao', 'completa',
    'atualizado_em', v_min.calculado_em,
    'noturno_em', v_noite.calculado_em,
    'hoje', v_hoje,
    'totais', jsonb_build_object(
      'participantes', (v_tot ->> 'participantes')::integer + (v_hoje ->> 'cadastros')::integer,
      'participantes_com_cupom', (v_tot ->> 'participantes_com_cupom')::integer
                                 + (v_min.dados ->> 'novos_com_cupom')::integer,
      'cupons_enviados', (v_tot ->> 'cupons_enviados')::integer + (v_hoje ->> 'cupons_enviados')::integer,
      'cupons_aprovados', (v_tot ->> 'cupons_aprovados')::integer + (v_hoje ->> 'cupons_aprovados')::integer,
      'cupons_recusados', (v_tot ->> 'cupons_recusados')::integer + (v_hoje ->> 'cupons_recusados')::integer,
      'pontos_creditados', (v_tot ->> 'pontos_creditados')::integer + (v_hoje ->> 'pontos_creditados')::integer,
      'brindes_concedidos', (v_tot ->> 'brindes_concedidos')::integer + (v_hoje ->> 'brindes_concedidos')::integer,
      'brindes_entregues', (v_tot ->> 'brindes_entregues')::integer + (v_hoje ->> 'resgates_entregues')::integer),
    'serie', v_serie,
    'fila', v_min.dados -> 'fila',
    'analise', v_n -> 'analise',
    'equipe_7d', v_n -> 'equipe_7d',
    'participantes_por_uf', v_n -> 'participantes_por_uf',
    'pontos_por_faixa', v_n -> 'pontos_por_faixa',
    'funil', v_n -> 'funil',
    'produtos', v_n -> 'produtos',
    'horarios', v_n -> 'horarios',
    'lojas_por_uf', v_n -> 'lojas_por_uf',
    'documentos', v_n -> 'documentos',
    'brindes_por_faixa', v_min.dados -> 'brindes_por_faixa',
    'prazos', v_min.dados -> 'prazos');
end
$$;
comment on function public.admin_resumo(uuid, uuid) is
  'admin resumo: visão completa (auditor, gestão, leitura) ou da logística, sem dado pessoal. 30 por minuto.';

revoke execute on function public.admin_resumo(uuid, uuid) from public, anon, authenticated;
grant execute on function public.admin_resumo(uuid, uuid) to service_role;

-- =====================================================================================================================
-- 7. Telas do menu: "Resumo" para os quatro papéis (a versão em vigor era a da gestao_audita)
-- =====================================================================================================================
-- A primeira tela de cada papel é a de trabalho, para onde ele entra no login; o "Resumo" vem logo depois.
create or replace function private.telas_do_papel(p_papel text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case p_papel
    when 'auditor'   then array['moderacao', 'conferencia', 'resumo', 'estoque', 'catalogo']
    when 'logistica' then array['resgates', 'resumo', 'estoque']
    when 'gestao'    then array['dashboard', 'resumo', 'moderacao', 'conferencia', 'resgates', 'estoque', 'catalogo',
                                'auditoria', 'usuarios', 'lgpd']
    when 'leitura'   then array['dashboard', 'resumo', 'auditoria']
    else array[]::text[]
  end;
$$;

-- =====================================================================================================================
-- 8. Madrugada no pg_cron (UTC): 03:01 UTC = 00:01 de Brasília, logo depois da meia-noite, para os totais não ficarem
-- sem o dia que acabou de fechar. E o primeiro cálculo agora.
-- =====================================================================================================================
select cron.schedule('baly_resumo_noite', '1 3 * * *', 'select private.resumo_recalcular_noite()');
select private.resumo_recalcular_noite();
