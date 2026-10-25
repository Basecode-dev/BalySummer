/**
 * `pnpm cli roteiro <n> [--json]`: os roteiros de aceite do plano v3 §8, um passo por linha, com o resultado. O mesmo
 * comando roda no CI (pilha local, `BALY_MODO=local`). Existem o 1 (conta) e o 2 (cupom e moderação); o 3 e o 4
 * chegam no Dia 4.
 */
import { parseArgs } from 'node:util'
import { alvoDaApi } from '../ataques/alvo.ts'
import type { Comando } from '../comando.ts'
import { ErroDeUso, escrever, escreverJson } from '../saida.ts'
import { fonteDeEquipeDoAlvo } from './equipe.ts'
import { executorDaCli } from './executor.ts'
import { fonteDeContasDoAlvo } from './limpeza.ts'
import { formatarRoteiro, rodarRoteiro1 } from './roteiro1.ts'
import { arquivosDoSistema, formatarRoteiro2, rodarRoteiro2 } from './roteiro2.ts'

const DISPONIVEIS = ['1', '2'] as const

export const roteiro: Comando = {
  uso: 'roteiro <n> [--json]',
  resumo: 'Roteiro de aceite pela própria CLI (1: conta; 2: cupom → moderação → cartela)',
  async executar({ raiz, args }) {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { json: { type: 'boolean', default: false } },
    })
    const numero = positionals[0]
    if (numero !== '1' && numero !== '2') {
      const qual = numero === undefined ? 'Informe o roteiro.' : `O roteiro ${numero} ainda não existe.`
      throw new ErroDeUso(`${qual} Disponíveis: ${DISPONIVEIS.join(', ')} (o 3 e o 4 chegam no Dia 4).`)
    }
    const alvo = alvoDaApi(process.env)
    const executor = executorDaCli(raiz)
    const contas = fonteDeContasDoAlvo(raiz, process.env, alvo)
    if (numero === '1') {
      const resultado = await rodarRoteiro1({ alvo, executor, contas })
      if (values.json) escreverJson(resultado)
      else escrever(formatarRoteiro(resultado))
      return resultado.ok ? 0 : 1
    }
    const resultado = await rodarRoteiro2({
      alvo,
      executor,
      contas,
      equipe: fonteDeEquipeDoAlvo(raiz, process.env, alvo),
      arquivos: arquivosDoSistema(process.env),
    })
    if (values.json) escreverJson(resultado)
    else escrever(formatarRoteiro2(resultado))
    return resultado.ok ? 0 : 1
  },
}
