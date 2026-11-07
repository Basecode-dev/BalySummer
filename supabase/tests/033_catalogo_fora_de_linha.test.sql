-- P-257 (decisão do responsável, 07/11/2026, pela ficha técnica da Baly): estão no Anexo I, mas não existem no mercado,
-- as latas de 250 ml e as garrafas de 1 L de Abacaxi com Hortelã, Limão, Jabuticaba e Bergamota Sem Açúcar e a lata de
-- 250 ml do Summer Loko Sem Açúcar. Ficam inativas (fora do passo dos itens do cupom e de qualquer pontuação nova), sem
-- apagar: o catálogo é referência do histórico. As outras apresentações desses sabores continuam ativas, com os mesmos
-- pontos. Migrações: `catalogo_fora_de_linha` (as 8 primeiras) e `catalogo_sem_summer_loko_sa_250`.
-- Os testes rodam no banco do projeto, que já tem dados: cada conferência olha só os SKUs do catálogo oficial.
begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

select results_eq(
  $$ select sku::text, nome, embalagem, pontos, ativo from public.products
      where sku in ('abacaxi_hortela_sa_250', 'abacaxi_hortela_sa_1l', 'limao_sa_250', 'limao_sa_1l',
                    'jabuticaba_sa_250', 'jabuticaba_sa_1l', 'bergamota_sa_250', 'bergamota_sa_1l',
                    'summer_loko_sa_250')
      order by sku $$,
  $$ values ('abacaxi_hortela_sa_1l', 'Baly Abacaxi com Hortelã Sem Açúcar', '1 L', 1, false),
            ('abacaxi_hortela_sa_250', 'Baly Abacaxi com Hortelã Sem Açúcar', '250 ml', 2, false),
            ('bergamota_sa_1l', 'Baly Bergamota Sem Açúcar', '1 L', 1, false),
            ('bergamota_sa_250', 'Baly Bergamota Sem Açúcar', '250 ml', 2, false),
            ('jabuticaba_sa_1l', 'Baly Jabuticaba Sem Açúcar', '1 L', 1, false),
            ('jabuticaba_sa_250', 'Baly Jabuticaba Sem Açúcar', '250 ml', 2, false),
            ('limao_sa_1l', 'Baly Limão Sem Açúcar', '1 L', 3, false),
            ('limao_sa_250', 'Baly Limão Sem Açúcar', '250 ml', 3, false),
            ('summer_loko_sa_250', 'Baly Summer Loko Sem Açúcar', '250 ml', 2, false) $$,
  'as 9 apresentações fora de linha continuam no catálogo (nome, embalagem e pontos), mas inativas');

select results_eq(
  $$ select sku::text, pontos, ativo from public.products
      where sku in ('abacaxi_hortela_sa_473', 'limao_sa_473', 'jabuticaba_sa_473', 'bergamota_sa_473',
                    'summer_loko_sa_473', 'summer_loko_sa_1l')
      order by sku $$,
  $$ values ('abacaxi_hortela_sa_473', 2, true), ('bergamota_sa_473', 2, true), ('jabuticaba_sa_473', 2, true),
            ('limao_sa_473', 3, true), ('summer_loko_sa_1l', 1, true), ('summer_loko_sa_473', 2, true) $$,
  'as outras apresentações desses sabores continuam ativas, com os pontos do regulamento');

-- O passo dos itens do cupom e o site leem o catálogo como o participante (só os ativos entram na lista).
set local role anon;
select is_empty(
  $$ select sku from public.products
      where ativo and sku in ('abacaxi_hortela_sa_250', 'abacaxi_hortela_sa_1l', 'limao_sa_250', 'limao_sa_1l',
                              'jabuticaba_sa_250', 'jabuticaba_sa_1l', 'bergamota_sa_250', 'bergamota_sa_1l',
                              'summer_loko_sa_250') $$,
  'quem lê o catálogo como o site não encontra nenhuma das 9 entre os ativos');
reset role;

select is((select count(*) from public.products where ativo), 75::bigint,
  'ativos: as 84 apresentações do Anexo I e da resposta da Promotora, menos as 9 fora de linha');

select * from finish();
rollback;
