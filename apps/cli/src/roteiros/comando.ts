/**
 * `pnpm cli roteiro <n> [--json]`: os roteiros de aceite do plano v3 §8, um passo por linha, com o resultado. O mesmo
 * comando roda no CI (pilha local, `BALY_MODO=local`). Hoje existe o 1 (conta); os 2 a 4 chegam nos Dias 3 e 4.
 */
import { parseArgs } from 'node:util'
import { alvoDaApi } from '../ataques/alvo.ts'
import type { Comando } from '../comando.ts'
import { ErroDeUso, escrever, escreverJson } from '../saida.ts'
import { executorDaCli } from './executor.ts'
import { fonteDeContasDoAlvo } from './limpeza.ts'
import { formatarRoteiro, rodarRoteiro1 } from './roteiro1.ts'

const DISPONIVEIS = ['1'] as const

export const roteiro: Comando = {
  uso: 'roteiro <n> [--json]',
  resumo: 'Roteiro de aceite pela própria CLI (1: conta criar → confirmar → entrar → resumo → sair)',
  async executar({ raiz, args }) {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { json: { type: 'boolean', default: false } },
    })
    const numero = positionals[0]
    if (numero !== '1') {
      const qual = numero === undefined ? 'Informe o roteiro.' : `O roteiro ${numero} ainda não existe.`
      throw new ErroDeUso(`${qual} Disponíveis: ${DISPONIVEIS.join(', ')} (os 2, 3 e 4 chegam nos Dias 3 e 4).`)
    }
    const alvo = alvoDaApi(process.env)
    const resultado = await rodarRoteiro1({
      alvo,
      executor: executorDaCli(raiz),
      contas: fonteDeContasDoAlvo(raiz, process.env, alvo),
    })
    if (values.json) escreverJson(resultado)
    else escrever(formatarRoteiro(resultado))
    return resultado.ok ? 0 : 1
  },
}
