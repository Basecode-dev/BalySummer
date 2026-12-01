-- estoque_por_item (01/12/2026, spec S-28; P-371 e P-372): a seção "Estoque por item" da tela do Estoque mostra cada
-- item físico uma vez (o fardo, as faixas com estoque próprio e o ioiô), com um farol e por quanto tempo o livre dá no
-- ritmo recente. O banco só ganha duas leituras; não há escrita nova.
--
--   1. `reward_products.nome_no_estoque`: o nome do item que a faixa tem em estoque (a faixa de 75, "1 FD Baly +
--      Cooler", guarda o Minicooler). Opcional; sem ele, o núcleo tira o nome do da faixa. Fica fora do GRANT do
--      participante, e a `stock_list` passa a devolvê-lo (mesma assinatura).
--   2. `stock_pace`: as concessões não canceladas dos últimos 14 dias, por faixa (logística, auditor e gestão).
set lock_timeout = '5s';

-- =====================================================================================================================
-- 1. O nome do item no estoque
-- =====================================================================================================================
alter table public.reward_products
  add column nome_no_estoque text
    constraint reward_products_nome_no_estoque_check
      check (char_length(nome_no_estoque) between 2 and 40 and nome_no_estoque = btrim(nome_no_estoque));
comment on column public.reward_products.nome_no_estoque is
  'Nome do item que a faixa tem em estoque, na seção Estoque por item (S-28): na faixa que leva o fardo, a outra peça. '
  'Nulo: o nome sai do da faixa (o que vem depois do último "+"). Só a equipe lê, pela stock_list.';

-- As faixas que levam o fardo (fardo_comum): na produção, 45, 75 e 200 pontos.
update public.reward_products w
   set nome_no_estoque = case w.faixa_pontos when 45 then 'Energito' when 75 then 'Minicooler'
                                             else 'Kit Caixa Baly Verão' end
 where w.peca_id is not null and not w.por_modelo and w.faixa_pontos in (45, 75, 200);

-- A versão da estoque_por_modelo, com o nome no estoque.
create or replace function public.stock_list(p_user_id uuid, p_session_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.papel(p_user_id, p_session_id, 'logistica', 'auditor', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
                   'premio_id', w.id, 'nome', w.nome, 'modelo', w.modelo, 'faixa_pontos', w.faixa_pontos,
                   'descricao', w.descricao, 'imagem_path', w.imagem_path,
                   'estoque_total', w.estoque_total, 'reservado', w.reservado, 'entregue', w.entregue,
                   'disponivel', w.disponivel,
                   'pct_restante', case when w.estoque_total = 0 then 0 else round(w.disponivel * 100.0 / w.estoque_total, 1) end,
                   'estado', w.estado, 'ativo', w.ativo, 'valor_mercado', w.valor_mercado,
                   'teve_resgate', exists (select 1 from public.redemptions d where d.reward_product_id = w.id),
                   'por_modelo', w.por_modelo,
                   'nome_no_estoque', w.nome_no_estoque)
                   order by w.faixa_pontos, w.ordem, w.id), '[]'::jsonb)
            from (select * from public.reward_products r order by r.faixa_pontos, r.ordem, r.id limit 500) w);
end
$$;

-- =====================================================================================================================
-- 2. O ritmo das concessões (logística, auditor e gestão)
-- =====================================================================================================================
-- A janela de 14 dias lê só o fim da tabela.
create index redemptions_created_idx on public.redemptions (created_at);

-- As concessões não canceladas (inclusive as entregues) criadas nos últimos 14 dias, por faixa; só as faixas com pelo
-- menos uma. O núcleo soma as faixas de cada item (o fardo, as cinco do ioiô) e divide o livre pelo ritmo.
create function public.stock_pace(p_user_id uuid, p_session_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_desde timestamptz := now() - interval '14 days';
begin
  if not private.papel(p_user_id, p_session_id, 'logistica', 'auditor', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'dias', 14,
    'desde', v_desde,
    'faixas', (select coalesce(jsonb_agg(jsonb_build_object('premio_id', c.premio_id, 'concedidos', c.n)
                                         order by c.premio_id), '[]'::jsonb)
                 from (select d.reward_product_id as premio_id, count(*)::integer as n
                         from public.redemptions d
                        where d.created_at >= v_desde and d.status <> 'cancelado'
                        group by d.reward_product_id) c));
end
$$;
comment on function public.stock_pace(uuid, uuid) is
  'Ritmo do estoque (S-28): concessões não canceladas dos últimos 14 dias, por faixa. Logística, auditor e gestão.';

revoke execute on function public.stock_pace(uuid, uuid) from public, anon, authenticated;
grant execute on function public.stock_pace(uuid, uuid) to service_role;
