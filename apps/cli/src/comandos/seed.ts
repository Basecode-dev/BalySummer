import { parseArgs } from 'node:util'
import { Ambiente } from '../ataques/ambiente.ts'
import type { Comando } from '../comando.ts'
import { ErroDeUso, escrever, escreverJson } from '../saida.ts'

/**
 * Dados de teste para as fases de backend: participantes fictícios com saldo e um cupom na fila de moderação.
 * Tudo fica marcado como teste (`origem = 'teste'`, e-mail `@teste.local`) para a limpeza da Fase 11 (D28).
 */
export const seed: Comando = {
  uso: 'seed [--participantes N] [--json]',
  resumo: 'Cria participantes de teste com 60 pontos e 1 cupom em análise cada (padrão: 5)',
  async executar({ raiz, args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { participantes: { type: 'string', default: '5' }, json: { type: 'boolean', default: false } },
    })
    const quantidade = Number(values.participantes)
    if (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > 50) {
      throw new ErroDeUso('--participantes precisa ser um número inteiro de 1 a 50.')
    }

    const amb = await Ambiente.abrir({ raiz, env: process.env }, 1)
    try {
      const ids = await amb.criarParticipantes(quantidade)
      await amb.creditar(ids, 60)
      for (const id of ids) await amb.criarCupom(id, 3, 'em_analise')

      const resultado = {
        execucao: amb.execucao,
        participantes: ids.length,
        pontos_cada: 60,
        cupons_em_analise: ids.length,
      }
      if (values.json) escreverJson(resultado)
      else {
        escrever(
          `${String(ids.length)} participantes de teste criados (execução ${amb.execucao}): 60 pontos e 1 cupom em ` +
            'análise cada.',
        )
      }
      return 0
    } finally {
      await amb.encerrar()
    }
  },
}
