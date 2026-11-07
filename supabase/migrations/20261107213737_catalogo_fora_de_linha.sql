-- catalogo_fora_de_linha (P-257, decisão do responsável de 07/11/2026): apresentações do Anexo I que não existem no
-- mercado, conferidas pelo responsável na ficha técnica da Baly. Desses quatro sabores Sem Açúcar só existe a lata de
-- 473 ml; as latas de 250 ml e as garrafas de 1 L saem do passo dos itens do cupom e de qualquer pontuação nova.
-- Desativadas, não apagadas: o catálogo é referência do histórico (como os 9 SKUs provisórios da `regulamento_oficial`).
-- Os pontos não mudam (o histórico de pontos não é tocado). Falha se não achar exatamente as 8, para não passar em
-- silêncio num catálogo diferente.
do $$
declare
  v_desativadas integer;
begin
  update public.products
     set ativo = false
   where sku in ('abacaxi_hortela_sa_250', 'abacaxi_hortela_sa_1l', 'limao_sa_250', 'limao_sa_1l',
                 'jabuticaba_sa_250', 'jabuticaba_sa_1l', 'bergamota_sa_250', 'bergamota_sa_1l')
     and ativo;
  get diagnostics v_desativadas = row_count;
  if v_desativadas <> 8 then
    raise exception 'catalogo_fora_de_linha: esperava desativar 8 apresentações ativas, desativou %', v_desativadas;
  end if;
end;
$$;
