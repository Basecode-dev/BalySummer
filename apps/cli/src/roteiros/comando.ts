/**
 * `pnpm cli roteiro <n> [--json]`: os roteiros de aceite do plano v3 §8, um passo por linha, com o resultado. O mesmo
 * comando roda no CI (pilha local, `BALY_MODO=local`): 1 (conta), 2 (cupom e moderação), 3 (resgate e logística) e 4
 * (S-24: reprovação com o motivo interno, a planilha e a reavaliação pela gestão); e 5 (S-14: devolver para correção,
 * corrigir e aprovar).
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
import { formatarRoteiro3, rodarRoteiro3 } from './roteiro3.ts'
import { formatarRoteiro4, rodarRoteiro4 } from './roteiro4.ts'
import { formatarRoteiro5, rodarRoteiro5 } from './roteiro5.ts'
import { formatarRoteiroPainel, rodarRoteiroPainel } from './roteiroPainel.ts'

const DISPONIVEIS = ['1', '2', '3', '4', '5', 'painel'] as const
type Disponivel = (typeof DISPONIVEIS)[number]

const ehDisponivel = (valor: string | undefined): valor is Disponivel =>
  (DISPONIVEIS as readonly (string | undefined)[]).includes(valor)

export const roteiro: Comando = {
  uso: 'roteiro <n> [--json]',
  resumo:
    'Roteiro de aceite pela CLI (1 conta; 2 cupom e moderação; 3 resgate; 4 reprovação e reavaliação; 5 devolver para correção; painel: S-08)',
  async executar({ raiz, args }) {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { json: { type: 'boolean', default: false } },
    })
    const numero = positionals[0]
    if (!ehDisponivel(numero)) {
      const qual = numero === undefined ? 'Informe o roteiro.' : `O roteiro ${numero} não existe.`
      throw new ErroDeUso(`${qual} Disponíveis: ${DISPONIVEIS.join(', ')}.`)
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
    const deps = {
      alvo,
      executor,
      contas,
      equipe: fonteDeEquipeDoAlvo(raiz, process.env, alvo),
      arquivos: arquivosDoSistema(process.env),
    }
    const [resultado, formatado] =
      numero === '2'
        ? await rodarRoteiro2(deps).then((r) => [r, formatarRoteiro2(r)] as const)
        : numero === '3'
          ? await rodarRoteiro3(deps).then((r) => [r, formatarRoteiro3(r)] as const)
          : numero === '4'
            ? await rodarRoteiro4(deps).then((r) => [r, formatarRoteiro4(r)] as const)
            : numero === '5'
              ? await rodarRoteiro5(deps).then((r) => [r, formatarRoteiro5(r)] as const)
              : await rodarRoteiroPainel(deps).then((r) => [r, formatarRoteiroPainel(r)] as const)
    if (values.json) escreverJson(resultado)
    else escrever(formatado)
    return resultado.ok ? 0 : 1
  },
}
