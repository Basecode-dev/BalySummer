import { parseArgs } from 'node:util'
import { fase0 } from '../ataques/fase0.ts'
import { fase1 } from '../ataques/fase1.ts'
import { foto } from '../ataques/foto.ts'
import { formatarMatriz, rodarMatriz } from '../ataques/matriz.ts'
import type { Cenario, ResultadoDoCenario } from '../ataques/tipos.ts'
import type { Comando } from '../comando.ts'
import { ErroDeUso, escrever, escreverJson } from '../saida.ts'

/** Cenários do portão de cada fase (plano §8). Cada fase acrescenta os seus. Frente M: `foto` (P-031). */
const FASES: Readonly<Record<string, readonly Cenario[]>> = { fase0, fase1, foto }

export interface CenarioExecutado extends ResultadoDoCenario {
  readonly id: string
  readonly ataque: string
}

export function formatarAtaques(fase: string, executados: readonly CenarioExecutado[]): string {
  const marca = (c: CenarioExecutado) =>
    c.naoSeAplica === true ? '– não se aplica' : c.bloqueado ? '✓ bloqueado' : '✗ PASSOU'
  const linhas = executados.flatMap((c) => [`  ${marca(c)}  ${c.ataque}`, `      ${c.evidencia}`])
  const tentados = executados.filter((c) => c.naoSeAplica !== true)
  const passaram = tentados.filter((c) => !c.bloqueado).length
  const fora = executados.length - tentados.length
  const aParte = fora === 0 ? '' : ` (${String(fora)} não se aplica${fora === 1 ? '' : 'm'} a este ambiente)`
  const resumo =
    passaram === 0
      ? `Todos os ${String(tentados.length)} ataques tentados foram bloqueados${aParte}.`
      : `${String(passaram)} de ${String(tentados.length)} ataques PASSARAM${aParte}. A fase não avança assim.`
  return [`Ataques da ${fase}`, ...linhas, '', resumo].join('\n')
}

export const ataque: Comando = {
  uso: 'ataque <fase> [--json]',
  resumo: 'Roda os cenários de ataque de uma fase (fase0, fase1, foto)',
  async executar({ raiz, args }) {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { json: { type: 'boolean', default: false } },
    })
    const fase = positionals[0] ?? ''
    const cenarios = FASES[fase]
    if (cenarios === undefined) {
      throw new ErroDeUso(`Informe a fase. Disponíveis: ${Object.keys(FASES).join(', ')}`)
    }

    // Um cenário por vez: os de corrida abrem dezenas de sessões cada um e não podem disputar conexões entre si.
    const executados: CenarioExecutado[] = []
    for (const cenario of cenarios) {
      const resultado = await cenario.executar({ raiz, env: process.env })
      executados.push({ id: cenario.id, ataque: cenario.ataque, ...resultado })
    }
    if (values.json) escreverJson({ fase, bloqueados: executados.every((c) => c.bloqueado), cenarios: executados })
    else escrever(formatarAtaques(fase, executados))
    return executados.every((c) => c.bloqueado) ? 0 : 1
  },
}

// ---------------------------------------------------------------------------------------------------------------------
// Frente M: matriz de chamada direta (plano v3 §6, item 3)
// ---------------------------------------------------------------------------------------------------------------------

export const ataqueMatriz: Comando = {
  uso: 'ataque matriz [--json]',
  resumo: 'Matriz de chamada direta: anônimo e participantes contra cada função e tabela de public',
  async executar({ raiz, args }) {
    const { values } = parseArgs({ args: [...args], options: { json: { type: 'boolean', default: false } } })
    const resultado = await rodarMatriz({ raiz, env: process.env })
    if (values.json) escreverJson(resultado)
    else escrever(formatarMatriz(resultado))
    return resultado.ok ? 0 : 1
  },
}
