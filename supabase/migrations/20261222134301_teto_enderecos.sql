-- teto_enderecos (22/12/2026; P-394): o teto de aberturas de endereço por pessoa da equipe passa de 120 para 600 por
-- hora. Decisão do responsável, a pedido da logística da Baly: com as postagens a partir de 24/12, a separação parava
-- em "Muitas tentativas". A conferência (`redemption_review_person`) e Entregas (`redemption_detail_logistics`) somam
-- na mesma conta, e cada passo dado em Entregas relê o detalhe: um envio gasta de 3 a 4 leituras, e 120 davam uns 30 a
-- 40 envios por hora.
--
-- Só o valor muda. Cada leitura continua na auditoria (`endereco_visto`), a conta segue por pessoa e zera na hora
-- cheia, e a planilha mantém o próprio limite (5 por hora). O parâmetro continua só por migração (`so_migracao`).
update public.settings
   set valor = '600', updated_at = now(),
       descricao = 'Endereços abertos por pessoa da equipe por hora, somando a conferência e Entregas (600 desde '
                   '22/12/2026: 120 parava a separação dos brindes).'
 where chave = 'logistica_enderecos_hora';
