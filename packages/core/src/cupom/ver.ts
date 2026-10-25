import { itemHistoricoCupom } from '../leituras/esquemas.ts'
import type { ItemHistoricoCupom } from '../leituras/esquemas.ts'
import { chamarHistoricoCupons } from '../leituras/logadas.ts'
import { falha, ok } from '../nucleo/erros.ts'
import type { CodigoErro, Resultado } from '../nucleo/erros.ts'
import { servico } from '../nucleo/servico.ts'
import { entradaVerCupom } from './esquemas.ts'

/**
 * `cupom ver --id <C-123>` (S-04; contrato H2): um item do `historico cupons`, pela mesma função
 * (`historico_cupons(…, p_id)`). O banco só lê cupons do próprio participante: o de outro volta vazio e responde
 * `cupom_nao_encontrado`, igual a um inexistente (S04-A4).
 */
export const verCupom = servico({
  nome: 'cupom.ver',
  entrada: entradaVerCupom,
  saida: itemHistoricoCupom,
  erros: ['cupom_nao_encontrado'],
  executar: async ({ id }, { sql }): Promise<Resultado<ItemHistoricoCupom, CodigoErro>> => {
    const lida = await chamarHistoricoCupons(sql, { antes: null, limite: 1, id })
    if (!lida.ok) return lida
    const [item, ...resto] = lida.dados.itens
    if (item === undefined) return falha('cupom_nao_encontrado')
    if (resto.length > 0 || item.id !== id) return falha('erro_interno')
    return ok(item)
  },
})
