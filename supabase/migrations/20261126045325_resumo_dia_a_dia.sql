-- resumo_dia_a_dia (S-18, P-342; lista de demandas da Baly e decisões do responsável de 26/11): no Resumo, dias únicos
-- no lugar das faixas ("3 a 4 dias") e a série da campanha inteira.
--
-- - Fila de moderação: `fila.por_dia`, um item por **dia útil** (de segunda a sexta, sem feriados, `private.dias_uteis`)
--   desde o envio, de 0 até o cupom mais antigo, com os dias sem cupom. As faixas (`por_idade`) continuam, para o site
--   de antes do `aplicar`.
-- - Prazos de postagem: `prazos_por_dia`, os mesmos pedidos de `prazos` (solicitado, aprovado, separado), um item por
--   dia **corrido** (o prazo do regulamento, 9.2, é de 30 dias corridos, e a barra da tela de Entregas conta assim): os
--   dias que faltam, arredondados para cima (o de hoje conta), ou negativo depois do prazo; do mais atrasado ao mais
--   longe, com os dias sem pedido. `prazos` continua.
-- - Série: os dias fechados desde o primeiro do diário (no mínimo 30, como antes; no máximo 200) e hoje.
-- - O instantâneo é refeito no fim, para já sair com as chaves novas.

-- Troca um trecho da definição vigente de uma função, conferindo que ele aparece exatamente uma vez. Só desta migração.
create function private.s18_trocar(p_funcao regprocedure, p_de text, p_para text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_def text := pg_get_functiondef(p_funcao);
  v_n   integer := (char_length(v_def) - char_length(replace(v_def, p_de, ''))) / char_length(p_de);
begin
  if v_n <> 1 then
    raise exception 'resumo_dia_a_dia: % tem % ocorrência(s) do trecho (esperada 1): %', p_funcao, v_n, left(p_de, 80);
  end if;
  execute replace(v_def, p_de, p_para);
end
$$;

-- =====================================================================================================================
-- 1. O instantâneo do "agora": a fila por dia útil e os prazos por dia
-- =====================================================================================================================
-- Os dias de prazo de cada pedido que ainda depende da equipe (uma linha por pedido, só os pendentes).
select private.s18_trocar('private.resumo_recalcular_minuto()'::regprocedure,
  $t$               from public.redemptions d group by d.reward_product_id)
  select jsonb_build_object($t$,
  $t$               from public.redemptions d group by d.reward_product_id),
  -- S-18: os dias de prazo de cada pedido pendente, como na tela de Entregas (o de hoje conta; negativo: atrasado).
  prazo_dias as (select case when d.prazo_postagem_ate >= now()
                             then ceil(extract(epoch from d.prazo_postagem_ate - now()) / 86400)::integer
                             else -ceil(extract(epoch from now() - d.prazo_postagem_ate) / 86400)::integer end as dias
                   from public.redemptions d
                  where d.status in ('solicitado', 'aprovado', 'separado') and d.prazo_postagem_ate is not null)
  select jsonb_build_object($t$);

select private.s18_trocar('private.resumo_recalcular_minuto()'::regprocedure,
  $t$      'fora_do_prazo', (select coalesce(sum(f.n), 0) from fila f where f.idade > 10)),$t$,
  $t$      -- S-18: um item por dia útil, de 0 até o cupom mais antigo (os dias sem cupom com zero).
      'por_dia', (select coalesce(jsonb_agg(jsonb_build_object(
                                     'dias_uteis', g.d,
                                     'total', (select coalesce(sum(f.n), 0) from fila f where f.idade = g.d))
                                   order by g.d), '[]'::jsonb)
                    from generate_series(0, (select max(f.idade) from fila f)) as g (d)),
      'fora_do_prazo', (select coalesce(sum(f.n), 0) from fila f where f.idade > 10)),$t$);

select private.s18_trocar('private.resumo_recalcular_minuto()'::regprocedure,
  $t$                where d.status in ('solicitado', 'aprovado', 'separado') and d.prazo_postagem_ate is not null))
    into v_dados;$t$,
  $t$                where d.status in ('solicitado', 'aprovado', 'separado') and d.prazo_postagem_ate is not null),
    -- S-18: os mesmos pedidos, um item por dia, do mais atrasado ao prazo mais longe (os dias sem pedido com zero).
    'prazos_por_dia', (select coalesce(jsonb_agg(jsonb_build_object('dias', g.d, 'total', coalesce(c.n, 0))
                                                 order by g.d), '[]'::jsonb)
                         from (select min(p.dias) as de, max(p.dias) as ate from prazo_dias p) l
                        cross join lateral generate_series(l.de, l.ate) as g (d)
                         left join (select p.dias, count(*)::integer as n from prazo_dias p group by p.dias) c
                                on c.dias = g.d))
    into v_dados;$t$);

-- =====================================================================================================================
-- 2. `admin_resumo`: a série da campanha e os prazos por dia nas duas visões
-- =====================================================================================================================
select private.s18_trocar('public.admin_resumo(uuid, uuid)'::regprocedure,
  $t$  -- Série: os 30 dias fechados (zeros onde não há linha) e hoje, do mais antigo para o mais novo.$t$,
  $t$  -- Série (S-18): os dias fechados desde o primeiro do diário (no mínimo 30, no máximo 200; zeros onde não há
  -- linha) e hoje, do mais antigo para o mais novo.$t$);

select private.s18_trocar('public.admin_resumo(uuid, uuid)'::regprocedure,
  $t$    from (select v_dia - i as dia from generate_series(1, 30) as i) g$t$,
  $t$    from (select v_dia - i as dia
            from generate_series(1, greatest(30, least(200, v_dia - coalesce((select min(x0.dia)
                                                                                  from private.resumo_diario x0),
                                                                                 v_dia)))) as i) g$t$);

select private.s18_trocar('public.admin_resumo(uuid, uuid)'::regprocedure,
  $t$'prazos', v_min.dados -> 'prazos');
  end if;$t$,
  $t$'prazos', v_min.dados -> 'prazos',
      'prazos_por_dia', v_min.dados -> 'prazos_por_dia');
  end if;$t$);

select private.s18_trocar('public.admin_resumo(uuid, uuid)'::regprocedure,
  $t$'prazos', v_min.dados -> 'prazos');
end$t$,
  $t$'prazos', v_min.dados -> 'prazos',
    'prazos_por_dia', v_min.dados -> 'prazos_por_dia');
end$t$);

drop function private.s18_trocar(regprocedure, text, text);

-- O instantâneo já sai com a fila por dia útil e os prazos por dia.
select private.resumo_recalcular_minuto();
