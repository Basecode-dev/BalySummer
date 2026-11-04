import { falha } from '../nucleo/erros.ts'
import type { CodigoErro, Resultado } from '../nucleo/erros.ts'
import { servico } from '../nucleo/servico.ts'
import { entradaPedirResgate } from './esquemas.ts'

/**
 * `resgate pedir` (S-07), **desligado** na S-09: pelo regulamento oficial (8.1, 8.8), os pontos só identificam as
 * faixas e os brindes são concedidos automaticamente, sem pedido nem débito. O serviço continua existindo para que um
 * cliente antigo receba o código claro (`resgate_desativado`) em vez de um erro genérico: a função `redeem` confere a
 * sessão no banco (sessão encerrada → `sessao_encerrada`) e recusa sempre. Sem senha, Turnstile nem endereço: não há
 * o que proteger. O endereço de entrega mora no perfil (`conta endereco definir`).
 */
export const pedir = servico({
  nome: 'resgate.pedir',
  entrada: entradaPedirResgate,
  erros: ['resgate_desativado'],
  executar: async (dados, { sql }): Promise<Resultado<never, CodigoErro>> => {
    const r = await sql.chamar('redeem', {
      p_reward_id: dados.premio_id,
      p_idem: null,
      p_endereco_enc: null,
      p_endereco_hash: null,
    })
    return r.ok ? falha('resgate_desativado') : r
  },
})
