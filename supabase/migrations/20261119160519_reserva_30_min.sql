-- reserva_30_min (19/11/2026; P-326): a reserva do cupom aberto pelo auditor passa de 5 para 30 minutos. Decisão do
-- responsável: 5 minutos é pouco para auditar uma nota (a consulta da SEFAZ, com captcha, passa disso), e a tela trava
-- as opções da página oficial quando a reserva acaba no relógio do computador, o que a Baly via como "não consigo
-- clicar em Confere".
--
-- Só o valor muda. A reserva continua valendo para tudo o que já valia: um cupom com um auditor só, `claim_active` para
-- pegar outro, e "Liberar" devolve o cupom à fila na hora. O custo é que um cupom abandonado sem "Liberar" fica fora da
-- fila por até 30 minutos. O parâmetro continua só por migração (`so_migracao`), entre 1 e 60.
update public.settings
   set valor = '30', updated_at = now(),
       descricao = 'Minutos de reserva do cupom aberto pelo auditor (30 desde 19/11/2026: 5 era pouco para auditar a nota).'
 where chave = 'mod_reserva_min';
