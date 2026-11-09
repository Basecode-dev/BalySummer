-- produto_nome (09/11/2026, pedido do responsável): o auditor e a gestão editam o nome do produto no painel
-- (Catálogo → Produtos participantes → "Mudar nome"). Só o nome: a embalagem (473 ml, 2 L…) fica fixa, por decisão do
-- responsável. Mesmo molde do `set_product_points` (catalogo_v2, D34): só o servidor executa, com a sessão e o papel
-- conferidos no banco; a linha do produto é travada; cada mudança gera um alerta à gestão com o antes e o depois
-- (`produto_renomeado`). O nome segue a regra da tabela (2 a 80 caracteres), sem espaço nas pontas nem repetido, e sem
-- caractere de controle. Os pontos, o SKU e os cupons já enviados não mudam (os itens do cupom guardam o SKU).

-- =====================================================================================================================
-- 1. A ação nova de alerta e as chaves que ela mostra no painel (cópia das versões vigentes, mais `produto_renomeado`)
-- =====================================================================================================================
create or replace function private.acoes_de_alerta()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['premio_criado', 'premio_editado', 'premio_ativado', 'premio_desativado', 'premio_apagado',
               'produto_ativado', 'produto_desativado', 'pontos_produto_alterados', 'estoque_ajustado',
               'estoque_reposto', 'estoque_baixo', 'resgate_cancelado', 'convite_criado', 'papel_alterado',
               'fator_cadastrado', 'totp_falhas', 'configuracao_alterada', 'conflito_interesse_barrado',
               'teto_decisoes_atingido', 'estoque_insuficiente', 'impedido_adicionado', 'impedido_removido',
               'produto_renomeado']::text[];
$$;

create or replace function private.audit_chaves(p_acao text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case p_acao
    when 'cupom_recebido'             then array['pontos', 'score', 'pagina_obrigatoria', 'reenvio_de']
    when 'cupom_aprovado'             then array['pontos', 'creditados', 'brindes', 'risco', 'pagina', 'corrigido']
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
    when 'produto_renomeado'          then array['antes', 'depois']
    when 'estoque_reposto'            then array['quantidade', 'total']
    when 'estoque_ajustado'           then array['antes', 'depois', 'motivo']
    when 'estoque_baixo'              then array['disponivel', 'total']
    when 'estoque_insuficiente'       then array['disponivel', 'total']
    when 'premio_criado'              then array['faixa_pontos', 'estoque_total']
    when 'premio_editado'             then array['antes', 'depois']
    when 'premio_ativado'             then array['ativo']
    when 'premio_desativado'          then array['ativo']
    when 'premio_apagado'             then array['nome', 'modelo']
    when 'faixa_retroativa'           then array['concedidos', 'restantes']
    when 'brinde_concedido'           then array['faixa_pontos', 'status']
    when 'resgate_confirmado'         then array['faixa_pontos', 'endereco', 'salvo_no_perfil']
    when 'endereco_definido'          then array['brindes_liberados', 'brindes_atualizados']
    when 'resgate_criado'             then array['produto', 'pontos']
    when 'resgate_conferido'          then array['de', 'para']
    when 'resgate_avancado'           then array['de', 'para']
    when 'resgate_cancelado'          then array['de', 'pontos']
    when 'conta_sinalizada'           then array['origem', 'cupons_marcados']
    when 'impedido_adicionado'        then array['ja_cadastrado']
    when 'lgpd_pedido_criado'         then array['tipo']
    when 'termos_aceitos'             then array['regulamento', 'privacidade']
    else array[]::text[]
  end;
$$;

-- =====================================================================================================================
-- 2. Mudar o nome do produto
-- =====================================================================================================================
create function public.set_product_name(p_user_id uuid, p_session_id uuid, p_sku text, p_nome text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_nome  text := regexp_replace(btrim(coalesce(p_nome, '')), '\s+', ' ', 'g');
  v_antes text;
begin
  if not private.papel(p_user_id, p_session_id, 'auditor', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if char_length(v_nome) not between 2 and 80 or v_nome ~ '[[:cntrl:]]' then
    raise exception 'invalid_product_name' using errcode = '22023';
  end if;
  select pr.nome into v_antes from public.products pr where pr.sku = p_sku for update;
  if not found then
    raise exception 'product_not_found' using errcode = 'P0002';
  end if;
  if v_antes <> v_nome then
    update public.products pr set nome = v_nome, updated_at = now() where pr.sku = p_sku;
    perform private.alertar_gestao(p_user_id, 'produto_renomeado', 'products', p_sku,
                                   jsonb_build_object('antes', v_antes, 'depois', v_nome));
  end if;
  return jsonb_build_object('ok', true, 'sku', p_sku, 'nome_antes', v_antes, 'nome_depois', v_nome);
end
$$;

-- =====================================================================================================================
-- 3. Quem executa: só o servidor
-- =====================================================================================================================
revoke execute on function public.set_product_name(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.set_product_name(uuid, uuid, text, text) to service_role;
