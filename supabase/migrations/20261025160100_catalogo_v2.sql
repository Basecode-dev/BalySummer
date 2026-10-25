-- Catálogo, prêmios e estoque na D34 (migração 4 do sprint, parte 2 de 2): pontos e ativação dos produtos, prêmios
-- (nasce inativo; apagar só o nunca usado), reposição e ajuste do estoque, listas da equipe. Com a última conversão,
-- saem a assinatura antiga de private.audit(text…) e o private.has_role (P-033): nenhuma função pendente de conversão.
-- Spec S-07 (G1 a G8, T1, T2); DECISOES-DIA-0 R2, §2 (S-07), §4.4 e §4.5; P-032 (catálogo e estoque).
--
-- Papéis (S-02): auditor e gestão editam produtos e prêmios e ajustam o estoque (R2), com alerta à gestão;
-- logística e gestão repõem; logística, auditor e gestão listam o estoque. Trava: só a linha do produto ou do prêmio.

-- =====================================================================================================================
-- 1. Parâmetros (na semana, só por migração)
-- =====================================================================================================================
insert into public.settings (chave, valor, tipo, aceita_nulo, minimo, maximo, inteiro, descricao) values
  ('reposicao_max', '10000', 'number', false, 1, 1000000, true,
   'Teto de unidades numa reposição de estoque.'),
  ('reposicao_alerta_acima', '500', 'number', false, 1, 1000000, true,
   'Reposição acima destas unidades gera alerta à gestão (§4.5). PROVISÓRIO até a Baly definir.');

-- Lista branca da auditoria (S9) com as ações do resgate e do catálogo. Ação nova = linha nova aqui.
create or replace function private.audit_chaves(p_acao text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case p_acao
    when 'cupom_recebido'             then array['pontos', 'score', 'pagina_obrigatoria', 'reenvio_de']
    when 'cupom_aprovado'             then array['pontos', 'risco', 'pagina', 'corrigido']
    when 'cupom_reprovado'            then array['motivo', 'risco', 'pagina', 'sinaliza_conta']
    when 'cupom_liberado'             then array['pagina', 'adiado']
    when 'conflito_interesse_barrado' then array['etapa', 'ligacao']
    when 'teto_decisoes_atingido'     then array['decisoes', 'teto']
    when 'configuracao_alterada'      then array['antes', 'depois']
    when 'convite_criado'             then array['papel', 'reconvite']
    when 'papel_alterado'             then array['antes', 'depois']
    when 'totp_falhas'                then array['falhas']
    when 'pontos_do_produto_alterados' then array['antes', 'depois']
    when 'pontos_produto_alterados'   then array['antes', 'depois']
    when 'produto_ativado'            then array['ativo']
    when 'produto_desativado'         then array['ativo']
    when 'estoque_reposto'            then array['quantidade', 'total']
    when 'estoque_ajustado'           then array['antes', 'depois', 'motivo']
    when 'estoque_baixo'              then array['disponivel', 'total']
    when 'premio_criado'              then array['faixa_pontos', 'estoque_total']
    when 'premio_editado'             then array['antes', 'depois']
    when 'premio_ativado'             then array['ativo']
    when 'premio_desativado'          then array['ativo']
    when 'premio_apagado'             then array['nome', 'modelo']
    when 'resgate_criado'             then array['produto', 'pontos']
    when 'resgate_conferido'          then array['de', 'para']
    when 'resgate_avancado'           then array['de', 'para']
    when 'resgate_cancelado'          then array['de', 'pontos']
    when 'conta_sinalizada'           then array['origem', 'cupons_marcados']
    when 'lgpd_pedido_criado'         then array['tipo']
    when 'termos_aceitos'             then array['regulamento', 'privacidade']
    else array[]::text[]
  end;
$$;

-- =====================================================================================================================
-- 2. Produtos (G1 a G3)
-- =====================================================================================================================
drop function public.set_product_points(text, integer);

-- Mudar pontos: vale só para cupons enviados depois (os pontos do cupom são congelados no envio).
create function public.set_product_points(p_user_id uuid, p_session_id uuid, p_sku text, p_pontos integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_antes integer;
begin
  if not private.papel(p_user_id, p_session_id, 'auditor', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_pontos is null or p_pontos not between 1 and 1000 then
    raise exception 'invalid_points' using errcode = '22023';
  end if;
  select pr.pontos into v_antes from public.products pr where pr.sku = p_sku for update;
  if not found then
    raise exception 'product_not_found' using errcode = 'P0002';
  end if;
  if v_antes <> p_pontos then
    update public.products pr set pontos = p_pontos, updated_at = now() where pr.sku = p_sku;
    insert into public.product_points_history (sku, pontos_antes, pontos_depois, alterado_por)
    values (p_sku, v_antes, p_pontos, p_user_id);
    perform private.alertar_gestao(p_user_id, 'pontos_produto_alterados', 'products', p_sku,
                                   jsonb_build_object('antes', v_antes, 'depois', p_pontos));
  end if;
  return jsonb_build_object('ok', true, 'sku', p_sku, 'pontos_antes', v_antes, 'pontos_depois', p_pontos, 'vale_desde', now());
end
$$;

create function public.set_product_active(p_user_id uuid, p_session_id uuid, p_sku text, p_ativo boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_antes boolean;
begin
  if not private.papel(p_user_id, p_session_id, 'auditor', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_ativo is null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  select pr.ativo into v_antes from public.products pr where pr.sku = p_sku for update;
  if not found then
    raise exception 'product_not_found' using errcode = 'P0002';
  end if;
  if v_antes <> p_ativo then
    update public.products pr set ativo = p_ativo, updated_at = now() where pr.sku = p_sku;
    perform private.alertar_gestao(p_user_id, case when p_ativo then 'produto_ativado' else 'produto_desativado' end,
                                   'products', p_sku, jsonb_build_object('ativo', p_ativo));
  end if;
  return jsonb_build_object('ok', true, 'sku', p_sku, 'ativo', p_ativo);
end
$$;

-- `produtos listar` da equipe (G1): com o limite de alerta e a última mudança de pontos.
create function public.catalog_staff_list(p_user_id uuid, p_session_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.papel(p_user_id, p_session_id, 'auditor', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
                   'sku', pr.sku, 'nome', pr.nome, 'embalagem', pr.embalagem, 'pontos', pr.pontos,
                   'acelerador', pr.acelerador, 'ativo', pr.ativo, 'qtd_alerta', pr.qtd_alerta, 'ordem', pr.ordem,
                   'imagem_url', null,
                   'pontos_alterados', (select jsonb_build_object('em', h.at, 'por', r.nome)
                                          from public.product_points_history h
                                          left join public.admin_roles r on r.user_id = h.alterado_por
                                         where h.sku = pr.sku
                                         order by h.at desc, h.id desc
                                         limit 1))
                   order by pr.ordem, pr.sku), '[]'::jsonb)
            from public.products pr);
end
$$;

-- `produtos historico` (G2; pode cair): as últimas 200 mudanças de pontos do produto.
create function public.product_points_history_list(p_user_id uuid, p_session_id uuid, p_sku text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.papel(p_user_id, p_session_id, 'auditor', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('pontos_antes', x.pontos_antes, 'pontos_depois', x.pontos_depois,
                                                       'por', x.nome, 'em', x.at) order by x.at desc, x.id desc), '[]'::jsonb)
            from (select h.id, h.pontos_antes, h.pontos_depois, h.at, r.nome
                    from public.product_points_history h
                    left join public.admin_roles r on r.user_id = h.alterado_por
                   where h.sku = p_sku
                   order by h.at desc, h.id desc
                   limit 200) x);
end
$$;

-- =====================================================================================================================
-- 3. Prêmios (G5 a G7 e apagar): nasce inativo; criar, editar, ativar, desativar e apagar geram alerta (§4.5)
-- =====================================================================================================================
create function private.premio_valido(p_nome text, p_faixa integer, p_modelo text, p_valor numeric, p_ordem integer)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select (p_nome is null or char_length(btrim(p_nome)) between 2 and 80)
     and (p_faixa is null or p_faixa between 1 and 100000)
     and (p_modelo is null or char_length(btrim(p_modelo)) between 2 and 80)
     and (p_valor is null or (p_valor between 0 and 99999.99 and p_valor = round(p_valor, 2)))
     and (p_ordem is null or p_ordem between 0 and 100000);
$$;

create function public.create_reward(p_user_id uuid, p_session_id uuid, p_nome text, p_faixa_pontos integer, p_modelo text,
                                     p_valor_mercado numeric, p_estoque_inicial integer, p_ordem integer default 0)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  if not private.papel(p_user_id, p_session_id, 'auditor', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_nome is null or p_faixa_pontos is null or p_modelo is null or p_valor_mercado is null or p_estoque_inicial is null
     or not private.premio_valido(p_nome, p_faixa_pontos, p_modelo, p_valor_mercado, coalesce(p_ordem, 0))
     or p_estoque_inicial not between 0 and 1000000 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  insert into public.reward_products (nome, faixa_pontos, modelo, valor_mercado, estoque_total, ativo, ordem)
  values (btrim(p_nome), p_faixa_pontos, btrim(p_modelo), p_valor_mercado, p_estoque_inicial, false, coalesce(p_ordem, 0))
  returning id into v_id;
  perform private.alertar_gestao(p_user_id, 'premio_criado', 'reward_products', v_id::text,
                                 jsonb_build_object('faixa_pontos', p_faixa_pontos, 'estoque_total', p_estoque_inicial));
  return jsonb_build_object('ok', true, 'id', v_id, 'ativo', false);
end
$$;

-- Editar (nulo = não muda; pelo menos um campo). A faixa só muda se o prêmio nunca teve resgate (nem cancelado).
create function public.update_reward(p_user_id uuid, p_session_id uuid, p_id bigint, p_nome text, p_faixa_pontos integer,
                                     p_modelo text, p_valor_mercado numeric, p_ordem integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_w     public.reward_products;
  v_antes jsonb;
  v_depois jsonb;
begin
  if not private.papel(p_user_id, p_session_id, 'auditor', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if (p_nome is null and p_faixa_pontos is null and p_modelo is null and p_valor_mercado is null and p_ordem is null)
     or not private.premio_valido(p_nome, p_faixa_pontos, p_modelo, p_valor_mercado, p_ordem) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  select * into v_w from public.reward_products w where w.id = p_id for update;
  if not found then
    raise exception 'reward_not_found' using errcode = 'P0002';
  end if;
  if p_faixa_pontos is not null and p_faixa_pontos <> v_w.faixa_pontos
     and exists (select 1 from public.redemptions d where d.reward_product_id = p_id) then
    raise exception 'reward_in_use';
  end if;

  update public.reward_products w
     set nome = coalesce(btrim(p_nome), w.nome), faixa_pontos = coalesce(p_faixa_pontos, w.faixa_pontos),
         modelo = coalesce(btrim(p_modelo), w.modelo), valor_mercado = coalesce(p_valor_mercado, w.valor_mercado),
         ordem = coalesce(p_ordem, w.ordem)
   where w.id = p_id;
  -- Antes e depois só dos campos que mudaram (nome e modelo do prêmio não são dado pessoal).
  select coalesce(jsonb_object_agg(k.campo, k.antes), '{}'::jsonb), coalesce(jsonb_object_agg(k.campo, k.depois), '{}'::jsonb)
    into v_antes, v_depois
    from (values ('nome', to_jsonb(v_w.nome), to_jsonb(coalesce(btrim(p_nome), v_w.nome))),
                 ('faixa_pontos', to_jsonb(v_w.faixa_pontos), to_jsonb(coalesce(p_faixa_pontos, v_w.faixa_pontos))),
                 ('modelo', to_jsonb(v_w.modelo), to_jsonb(coalesce(btrim(p_modelo), v_w.modelo))),
                 ('valor_mercado', to_jsonb(v_w.valor_mercado), to_jsonb(coalesce(p_valor_mercado, v_w.valor_mercado))),
                 ('ordem', to_jsonb(v_w.ordem), to_jsonb(coalesce(p_ordem, v_w.ordem)))) as k (campo, antes, depois)
   where k.antes is distinct from k.depois;
  if v_antes <> '{}'::jsonb then
    perform private.alertar_gestao(p_user_id, 'premio_editado', 'reward_products', p_id::text,
                                   jsonb_build_object('antes', v_antes, 'depois', v_depois));
  end if;
  return jsonb_build_object('ok', true, 'id', p_id);
end
$$;

create function public.set_reward_active(p_user_id uuid, p_session_id uuid, p_id bigint, p_ativo boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_antes boolean;
begin
  if not private.papel(p_user_id, p_session_id, 'auditor', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_ativo is null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  select w.ativo into v_antes from public.reward_products w where w.id = p_id for update;
  if not found then
    raise exception 'reward_not_found' using errcode = 'P0002';
  end if;
  if v_antes <> p_ativo then
    update public.reward_products w set ativo = p_ativo where w.id = p_id;
    perform private.alertar_gestao(p_user_id, case when p_ativo then 'premio_ativado' else 'premio_desativado' end,
                                   'reward_products', p_id::text, jsonb_build_object('ativo', p_ativo));
  end if;
  return jsonb_build_object('ok', true, 'id', p_id, 'ativo', p_ativo);
end
$$;

-- Apagar só o prêmio nunca usado: nenhum resgate (nem cancelado), nada reservado nem entregue. A FK de
-- redemptions.reward_product_id é a última linha. Prêmio usado se desativa.
create function public.delete_reward(p_user_id uuid, p_session_id uuid, p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_w public.reward_products;
begin
  if not private.papel(p_user_id, p_session_id, 'auditor', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_w from public.reward_products w where w.id = p_id for update;
  if not found then
    raise exception 'reward_not_found' using errcode = 'P0002';
  end if;
  if v_w.reservado > 0 or v_w.entregue > 0 or exists (select 1 from public.redemptions d where d.reward_product_id = p_id) then
    raise exception 'reward_in_use';
  end if;
  delete from public.reward_products w where w.id = p_id;
  perform private.alertar_gestao(p_user_id, 'premio_apagado', 'reward_products', p_id::text,
                                 jsonb_build_object('nome', v_w.nome, 'modelo', v_w.modelo));
  return jsonb_build_object('ok', true, 'id', p_id, 'apagado', true);
end
$$;

-- =====================================================================================================================
-- 4. Estoque (T1, T2, G8)
-- =====================================================================================================================
drop function public.restock(bigint, integer);

-- `estoque repor` (logística e gestão): até o teto; acima do parâmetro de reposição grande, alerta à gestão.
create function public.restock(p_user_id uuid, p_session_id uuid, p_reward_id bigint, p_quantidade integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_w public.reward_products;
begin
  if not private.papel(p_user_id, p_session_id, 'logistica', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_quantidade is null or p_quantidade not between 1 and (private.setting('reposicao_max') #>> '{}')::integer then
    raise exception 'invalid_quantity' using errcode = '22023';
  end if;
  perform 1 from public.reward_products w where w.id = p_reward_id for update;
  if not found then
    raise exception 'reward_not_found' using errcode = 'P0002';
  end if;
  update public.reward_products w set estoque_total = w.estoque_total + p_quantidade where w.id = p_reward_id
  returning * into v_w;
  if p_quantidade > (private.setting('reposicao_alerta_acima') #>> '{}')::integer then
    perform private.alertar_gestao(p_user_id, 'estoque_reposto', 'reward_products', p_reward_id::text,
                                   jsonb_build_object('quantidade', p_quantidade, 'total', v_w.estoque_total));
  else
    perform private.audit(p_user_id, 'estoque_reposto', 'reward_products', p_reward_id::text,
                          jsonb_build_object('quantidade', p_quantidade, 'total', v_w.estoque_total));
  end if;
  return jsonb_build_object('ok', true, 'id', p_reward_id, 'estoque_total', v_w.estoque_total, 'disponivel', v_w.disponivel,
                            'estado', v_w.estado);
end
$$;

-- `estoque ajustar` (auditor e gestão): o total nunca abaixo do reservado; motivo da lista fechada (sem texto
-- livre na auditoria). Alerta sempre; estoque baixo quando o disponível cruza o limite.
create function public.adjust_stock(p_user_id uuid, p_session_id uuid, p_reward_id bigint, p_total integer, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_antes  public.reward_products;
  v_depois public.reward_products;
begin
  if not private.papel(p_user_id, p_session_id, 'auditor', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_total is null or p_total not between 0 and 1000000 then
    raise exception 'invalid_quantity' using errcode = '22023';
  end if;
  if p_motivo is not null and p_motivo not in ('avaria', 'contagem', 'devolucao_fornecedor', 'correcao') then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  select * into v_antes from public.reward_products w where w.id = p_reward_id for update;
  if not found then
    raise exception 'reward_not_found' using errcode = 'P0002';
  end if;
  if p_total < v_antes.reservado then
    raise exception 'stock_below_reserved';
  end if;
  update public.reward_products w set estoque_total = p_total where w.id = p_reward_id returning * into v_depois;
  perform private.alertar_gestao(p_user_id, 'estoque_ajustado', 'reward_products', p_reward_id::text,
                                 jsonb_build_object('antes', v_antes.estoque_total, 'depois', p_total, 'motivo', p_motivo));
  perform private.alertar_estoque_baixo(p_user_id, p_reward_id, v_antes.disponivel, v_antes.estoque_total,
                                        v_depois.disponivel, v_depois.estoque_total);
  return jsonb_build_object('ok', true, 'id', p_reward_id, 'estoque_total', v_depois.estoque_total,
                            'disponivel', v_depois.disponivel, 'estado', v_depois.estado);
end
$$;

-- `estoque listar` (T1; logística, auditor e gestão), também a lista de prêmios da equipe (G4).
create function public.stock_list(p_user_id uuid, p_session_id uuid)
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
                   'premio_id', w.id, 'nome', w.nome, 'modelo', w.modelo, 'faixa_pontos', w.faixa_pontos, 'imagem_url', null,
                   'estoque_total', w.estoque_total, 'reservado', w.reservado, 'entregue', w.entregue,
                   'disponivel', w.disponivel,
                   'pct_restante', case when w.estoque_total = 0 then 0 else round(w.disponivel * 100.0 / w.estoque_total, 1) end,
                   'estado', w.estado, 'ativo', w.ativo, 'valor_mercado', w.valor_mercado,
                   'teve_resgate', exists (select 1 from public.redemptions d where d.reward_product_id = w.id))
                   order by w.faixa_pontos, w.ordem, w.id), '[]'::jsonb)
            from (select * from public.reward_products r order by r.faixa_pontos, r.ordem, r.id limit 500) w);
end
$$;

-- =====================================================================================================================
-- 5. P-033: nenhuma função usa mais a auditoria sem ator nem o papel lido do JWT
-- =====================================================================================================================
drop function private.audit(text, text, text, jsonb);
drop function private.has_role(text);

-- =====================================================================================================================
-- 6. Quem executa: só o servidor
-- =====================================================================================================================
revoke execute on function
  public.set_product_points(uuid, uuid, text, integer),
  public.set_product_active(uuid, uuid, text, boolean),
  public.catalog_staff_list(uuid, uuid),
  public.product_points_history_list(uuid, uuid, text),
  public.create_reward(uuid, uuid, text, integer, text, numeric, integer, integer),
  public.update_reward(uuid, uuid, bigint, text, integer, text, numeric, integer),
  public.set_reward_active(uuid, uuid, bigint, boolean),
  public.delete_reward(uuid, uuid, bigint),
  public.restock(uuid, uuid, bigint, integer),
  public.adjust_stock(uuid, uuid, bigint, integer, text),
  public.stock_list(uuid, uuid)
  from public, anon, authenticated;

grant execute on function
  public.set_product_points(uuid, uuid, text, integer),
  public.set_product_active(uuid, uuid, text, boolean),
  public.catalog_staff_list(uuid, uuid),
  public.product_points_history_list(uuid, uuid, text),
  public.create_reward(uuid, uuid, text, integer, text, numeric, integer, integer),
  public.update_reward(uuid, uuid, bigint, text, integer, text, numeric, integer),
  public.set_reward_active(uuid, uuid, bigint, boolean),
  public.delete_reward(uuid, uuid, bigint),
  public.restock(uuid, uuid, bigint, integer),
  public.adjust_stock(uuid, uuid, bigint, integer, text),
  public.stock_list(uuid, uuid)
  to service_role;
