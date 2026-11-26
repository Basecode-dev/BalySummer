-- embalagem_produto (S-17, P-331; lista de demandas da Baly e decisão do responsável de 26/11): o auditor e a gestão
-- editam o nome **e a embalagem** do produto no painel (Catálogo → Produtos participantes → "Editar"). Até aqui só o nome
-- mudava (`set_product_name`, produto_nome de 09/11) e a embalagem ficava fixa; o pedido veio do Baly Kids, cadastrado
-- como "200 ml" e que no cupom vem como 220 ml.
--
-- - `edit_product` (D34): só o servidor executa, com a sessão e o papel conferidos no banco; a linha do produto é
--   travada; o nome segue a regra do `set_product_name` (2 a 80 caracteres) e a embalagem a da tabela (1 a 40), ambos
--   sem espaço nas pontas nem repetido e sem caractere de controle. Cada campo que muda gera o seu alerta à gestão com o
--   antes e o depois (`produto_renomeado`, que já existe, e `produto_embalagem_alterada`, novo); nada muda, nada alerta.
-- - `set_product_name` continua (a CLI `produtos nome` e o site antes do deploy); o SKU, os pontos e os cupons já
--   enviados não mudam (os itens do cupom guardam o SKU e as telas leem o nome e a embalagem do catálogo).
-- - O Kids passa a 220 ml (decisão do responsável de 26/11; se estiver errado, a Baly corrige pela tela). Só as duas
--   entradas do Anexo I e só se ainda estiverem com 200 ml.

-- Troca um trecho da definição vigente de uma função, conferindo que ele aparece exatamente uma vez. Só desta migração.
create function private.s17_trocar(p_funcao regprocedure, p_de text, p_para text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_def text := pg_get_functiondef(p_funcao);
  v_n   integer := (char_length(v_def) - char_length(replace(v_def, p_de, ''))) / char_length(p_de);
begin
  if v_n <> 1 then
    raise exception 'embalagem_produto: % tem % ocorrência(s) do trecho (esperada 1): %', p_funcao, v_n, left(p_de, 80);
  end if;
  execute replace(v_def, p_de, p_para);
end
$$;

-- =====================================================================================================================
-- 1. A ação nova de alerta e as chaves que ela mostra no painel
-- =====================================================================================================================
select private.s17_trocar('private.acoes_de_alerta()'::regprocedure,
  $t$'brinde_nao_entregue', 'brinde_reenvio', 'modelo_removido']::text[];$t$,
  $t$'brinde_nao_entregue', 'brinde_reenvio', 'modelo_removido', 'produto_embalagem_alterada']::text[];$t$);

select private.s17_trocar('private.audit_chaves(text)'::regprocedure,
  $t$    when 'produto_renomeado'          then array['antes', 'depois']$t$,
  $t$    when 'produto_renomeado'          then array['antes', 'depois']
    when 'produto_embalagem_alterada' then array['antes', 'depois']$t$);

drop function private.s17_trocar(regprocedure, text, text);

-- =====================================================================================================================
-- 2. Editar o nome e a embalagem do produto
-- =====================================================================================================================
create function public.edit_product(p_user_id uuid, p_session_id uuid, p_sku text, p_nome text, p_embalagem text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_nome      text := btrim(regexp_replace(coalesce(p_nome, ''), '\s+', ' ', 'g'));
  v_embalagem text := btrim(regexp_replace(coalesce(p_embalagem, ''), '\s+', ' ', 'g'));
  v_antes     record;
begin
  if not private.papel(p_user_id, p_session_id, 'auditor', 'gestao') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if char_length(v_nome) not between 2 and 80 or v_nome ~ '[[:cntrl:]]' then
    raise exception 'invalid_product_name' using errcode = '22023';
  end if;
  if char_length(v_embalagem) not between 1 and 40 or v_embalagem ~ '[[:cntrl:]]' then
    raise exception 'invalid_product_packaging' using errcode = '22023';
  end if;
  select pr.nome, pr.embalagem into v_antes from public.products pr where pr.sku = p_sku for update;
  if not found then
    raise exception 'product_not_found' using errcode = 'P0002';
  end if;
  if v_antes.nome <> v_nome or v_antes.embalagem <> v_embalagem then
    update public.products pr set nome = v_nome, embalagem = v_embalagem, updated_at = now() where pr.sku = p_sku;
  end if;
  if v_antes.nome <> v_nome then
    perform private.alertar_gestao(p_user_id, 'produto_renomeado', 'products', p_sku,
                                   jsonb_build_object('antes', v_antes.nome, 'depois', v_nome));
  end if;
  if v_antes.embalagem <> v_embalagem then
    perform private.alertar_gestao(p_user_id, 'produto_embalagem_alterada', 'products', p_sku,
                                   jsonb_build_object('antes', v_antes.embalagem, 'depois', v_embalagem));
  end if;
  return jsonb_build_object('ok', true, 'sku', p_sku, 'nome_antes', v_antes.nome, 'nome_depois', v_nome,
                            'embalagem_antes', v_antes.embalagem, 'embalagem_depois', v_embalagem);
end
$$;

comment on function public.edit_product(uuid, uuid, text, text, text) is
  'S-17: o auditor e a gestão editam o nome e a embalagem do produto; um alerta à gestão por campo que muda.';

-- Quem executa: só o servidor
revoke execute on function public.edit_product(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.edit_product(uuid, uuid, text, text, text) to service_role;

-- =====================================================================================================================
-- 3. O Baly Kids em 220 ml (decisão do responsável de 26/11)
-- =====================================================================================================================
update public.products pr
   set embalagem = '220 ml', updated_at = now()
 where pr.sku in ('kids_sabores_200', 'kids_limao_200') and pr.embalagem = '200 ml';
