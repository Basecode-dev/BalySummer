-- catalogo_sem_summer_loko_sa_250 (P-257, decisão do responsável de 07/11/2026): mais uma apresentação do Anexo I que
-- não existe no mercado, apontada pelo responsável depois da `catalogo_fora_de_linha`: o Baly Summer Loko Sem Açúcar
-- não tem lata de 250 ml (o 473 ml e o 1 L ficam). Migração própria porque as existentes não mudam.
-- Desativada, não apagada, sem mexer nos pontos; falha se não achar exatamente esta, ativa.
do $$
declare
  v_desativadas integer;
begin
  update public.products
     set ativo = false
   where sku = 'summer_loko_sa_250'
     and ativo;
  get diagnostics v_desativadas = row_count;
  if v_desativadas <> 1 then
    raise exception 'catalogo_sem_summer_loko_sa_250: esperava desativar 1 apresentação ativa, desativou %',
      v_desativadas;
  end if;
end;
$$;
