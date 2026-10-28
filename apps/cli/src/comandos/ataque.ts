import { parseArgs } from 'node:util'
import { faseAcessos } from '../ataques/acessos.ts'
import { faseCorridas } from '../ataques/corridas.ts'
import { faseConta } from '../ataques/conta.ts'
import { faseCupom } from '../ataques/cupom.ts'
import { fase0 } from '../ataques/fase0.ts'
import { fase1 } from '../ataques/fase1.ts'
import { foto } from '../ataques/foto.ts'
import { faseIdor } from '../ataques/idor.ts'
import { faseModeracao } from '../ataques/moderacao.ts'
import { fasePainel } from '../ataques/painel.ts'
import { faseLeituras } from '../ataques/leituras.ts'
import { formatarMatriz, rodarMatriz } from '../ataques/matriz.ts'
import { rodarFaseComPalco } from '../ataques/palco.ts'
import type { CenarioExecutado, ExecucaoDaFase, Limpeza } from '../ataques/palco.ts'
import type { Cenario, ContextoDeAtaque } from '../ataques/tipos.ts'
import type { Comando } from '../comando.ts'
import { ErroDeUso, escrever, escreverJson } from '../saida.ts'

export type { CenarioExecutado } from '../ataques/palco.ts'

type Fase = readonly Cenario[] | ((ctx: ContextoDeAtaque) => Promise<ExecucaoDaFase>)

/**
 * Cenários do portão de cada fase (plano §8). Cada fase acrescenta os seus. Frente M: `foto` (P-031) e, com contas de
 * teste pela API e pelos serviços (P-083), `cupom` (S03, S04) e `leituras` (S05).
 */
const FASES: Readonly<Record<string, Fase>> = {
  fase0,
  fase1,
  foto,
  cupom: (ctx) => rodarFaseComPalco(faseCupom, ctx),
  leituras: (ctx) => rodarFaseComPalco(faseLeituras, ctx),
  // Frente M, Dia 5 (plano v3 §6, itens 3, 8, 9 e 12; P-106, P-109): pelos serviços, com a equipe de teste em aal2.
  idor: (ctx) => rodarFaseComPalco(faseIdor, ctx),
  moderacao: (ctx) => rodarFaseComPalco(faseModeracao, ctx),
  corridas: (ctx) => rodarFaseComPalco(faseCorridas, ctx),
  painel: (ctx) => rodarFaseComPalco(fasePainel, ctx),
  // Frente M, Dia 6 (plano v3 §6, item 11; P-149): login, envio, resgate e decisão gravam a linha de `access_logs`.
  acessos: (ctx) => rodarFaseComPalco(faseAcessos, ctx),
  // Frente A (Dia 5): Auth endurecido, chave legada, API fechada e CPF sem sequestro (plano v3 §6, itens 1, 4, 5, 6)
  conta: (ctx) => rodarFaseComPalco(faseConta, ctx),
}

/** Um cenário por vez: os de corrida abrem dezenas de sessões cada um e não podem disputar conexões entre si. */
async function rodarFase(
  fase: Fase,
  ctx: ContextoDeAtaque,
): Promise<{ executados: readonly CenarioExecutado[]; limpeza: Limpeza | null }> {
  if (typeof fase === 'function') return fase(ctx)
  const executados: CenarioExecutado[] = []
  for (const cenario of fase) {
    const resultado = await cenario.executar(ctx)
    executados.push({ id: cenario.id, ataque: cenario.ataque, ...resultado })
  }
  return { executados, limpeza: null }
}

export function formatarAtaques(
  fase: string,
  executados: readonly CenarioExecutado[],
  limpeza: Limpeza | null = null,
): string {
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
  const contas = limpeza === null ? [] : [`Limpeza: ${limpeza.ok ? '✓' : '✗'} ${limpeza.evidencia}`]
  return [`Ataques da ${fase}`, ...linhas, '', ...contas, resumo].join('\n')
}

export const ataque: Comando = {
  uso: 'ataque <fase> [--json]',
  resumo: 'Roda os cenários de ataque de uma fase (fase0, fase1, foto, cupom, leituras)',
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

    const { executados, limpeza } = await rodarFase(cenarios, { raiz, env: process.env })
    const bloqueados = executados.every((c) => c.bloqueado)
    if (values.json) {
      escreverJson({ fase, bloqueados, cenarios: executados, ...(limpeza === null ? {} : { limpeza }) })
    } else {
      escrever(formatarAtaques(fase, executados, limpeza))
    }
    // Conta de teste que sobrou sem motivo (fora da P-076) também reprova: a limpeza é parte do portão.
    return bloqueados && (limpeza?.ok ?? true) ? 0 : 1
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
