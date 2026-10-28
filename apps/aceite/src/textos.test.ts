/**
 * As explicações da página precisam bater, passo a passo, com o que os roteiros da CLI de fato rodam: se um roteiro
 * ganhar, perder ou trocar um passo, este teste falha e o texto é ajustado junto.
 */
import { describe, expect, test } from 'vitest'
import { gerarDadosSinteticos } from '../../cli/src/ataques/personas.ts'
import { ator } from '../../cli/src/roteiros/comum.ts'
import type { EntradasDoRoteiro } from '../../cli/src/roteiros/comum.ts'
import { personaDoRoteiro, passosDoRoteiro1 } from '../../cli/src/roteiros/roteiro1.ts'
import { passosDoRoteiro2 } from '../../cli/src/roteiros/roteiro2.ts'
import { passosDoRoteiro3 } from '../../cli/src/roteiros/roteiro3.ts'
import { passosDoRoteiro4 } from '../../cli/src/roteiros/roteiro4.ts'
import { passosDoRoteiroPainel } from '../../cli/src/roteiros/roteiroPainel.ts'
import { idsDosComandos } from './comandos.ts'
import { TEXTOS, textosDoFront } from './textos/index.ts'

const EXECUCAO = 'textos00'
const CHAVE = '35261000000000000000650010000000011000000000'

function entradas(...rotulos: string[]): EntradasDoRoteiro {
  return {
    execucao: EXECUCAO,
    participante: ator(gerarDadosSinteticos(EXECUCAO, 'participante'), 'participante'),
    equipe: Object.fromEntries(rotulos.map((r) => [r, ator(gerarDadosSinteticos(EXECUCAO, r), r)])),
    turnstile: 'token-de-teste',
    chave: CHAVE,
    cpfMascarado: '***.000.000-**',
    fotos: ['foto-1.jpg', 'foto-2.jpg'],
  }
}

const DA_CLI: Readonly<Record<string, readonly string[]>> = {
  'roteiro-1': passosDoRoteiro1(personaDoRoteiro(EXECUCAO), 'token-de-teste', EXECUCAO).map((p) => p.comando),
  'roteiro-2': passosDoRoteiro2({
    execucao: EXECUCAO,
    personas: {
      participante: gerarDadosSinteticos(EXECUCAO, 'roteiro2'),
      auditor: gerarDadosSinteticos(EXECUCAO, 'auditor'),
    },
    turnstile: 'token-de-teste',
    chave: CHAVE,
    arquivoDaFoto: 'foto.jpg',
  }).map((p) => p.comando),
  'roteiro-3': passosDoRoteiro3(entradas('auditor', 'logistica')).map((p) => p.comando),
  'roteiro-4': passosDoRoteiro4(entradas('auditor')).map((p) => p.comando),
  'roteiro-painel': passosDoRoteiroPainel(entradas('auditor', 'leitura', 'gestao-a', 'gestao-b')).map((p) => p.comando),
}

describe('textos dos roteiros', () => {
  test.each(TEXTOS.roteiros.map((r) => [r.id, r] as const))(
    '%s: um texto por passo, na mesma ordem da CLI',
    (id, roteiro) => {
      expect(roteiro.passos.map((p) => p.comando)).toEqual(DA_CLI[id])
    },
  )

  test('cada passo responde às quatro perguntas', () => {
    for (const roteiro of TEXTOS.roteiros) {
      for (const passo of roteiro.passos) {
        expect(passo.titulo.trim(), `${roteiro.id} · ${passo.comando}`).not.toBe('')
        for (const campo of [passo.site, passo.dentro, passo.protecao, passo.conferir]) {
          expect(campo.trim().length, `${roteiro.id} · ${passo.comando}`).toBeGreaterThan(10)
        }
      }
    }
  })
})

describe('textos e lista branca', () => {
  test('todo roteiro, fase e botão da página existe na lista branca, e vice-versa', () => {
    const daPagina = [
      ...TEXTOS.roteiros.map((r) => r.id),
      ...TEXTOS.ataques.fases.map((f) => f.id),
      ...TEXTOS.explorar.passos.map((p) => p.id),
    ]
    expect([...daPagina].sort()).toEqual([...idsDosComandos()].sort())
  })

  test('a página recebe o comando equivalente de cada item', () => {
    const textos = textosDoFront()
    for (const item of [...textos.roteiros, ...textos.ataques.fases, ...textos.explorar.passos]) {
      expect(item.equivalente).toMatch(/^pnpm cli /)
    }
  })
})
