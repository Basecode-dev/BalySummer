import { describe, expect, test } from 'vitest'
import { formatarAtaques } from '../comandos/ataque.ts'
import { ErroDeUso } from '../saida.ts'
import { faseCupom } from './cupom.ts'
import { faseLeituras } from './leituras.ts'
import { rodarFaseComPalco } from './palco.ts'
import type { FaseComPalco } from './palco.ts'

interface PalcoFalso {
  readonly eventos: string[]
}

const CTX = { raiz: '.', env: {} }

function fase(opcoes: { prepararFalha?: boolean; cenarioLanca?: boolean } = {}): FaseComPalco<PalcoFalso> {
  return {
    criar: () => ({ eventos: ['criado'] }),
    preparar: (palco) => {
      palco.eventos.push('preparado')
      return opcoes.prepararFalha === true ? Promise.reject(new ErroDeUso('sem conta de teste')) : Promise.resolve()
    },
    cenarios: [
      {
        id: 'a',
        ataque: 'Ataque A',
        executar: (palco) => {
          palco.eventos.push('a')
          return opcoes.cenarioLanca === true
            ? Promise.reject(new Error('token=segredo'))
            : Promise.resolve({ bloqueado: true, evidencia: 'HTTP 403 42501' })
        },
      },
      {
        id: 'b',
        ataque: 'Ataque B',
        executar: (palco) => {
          palco.eventos.push('b')
          return Promise.resolve({ bloqueado: true, evidencia: 'HTTP 404 PGRST202' })
        },
      },
    ],
    desmontar: (palco) => {
      palco.eventos.push('desmontado')
      return Promise.resolve({ ok: true, evidencia: `eventos: ${palco.eventos.join(',')}` })
    },
  }
}

describe('fase com palco (P-083): contas de teste divididas pelos cenários, limpeza sempre', () => {
  test('prepara uma vez, roda os cenários em ordem e desmonta no fim', async () => {
    const { executados, limpeza } = await rodarFaseComPalco(fase(), CTX)
    expect(executados.map((c) => [c.id, c.bloqueado])).toEqual([
      ['a', true],
      ['b', true],
    ])
    expect(limpeza).toEqual({ ok: true, evidencia: 'eventos: criado,preparado,a,b,desmontado' })
  })

  test('preparo que falha: nenhum cenário conta como bloqueado, e a limpeza roda mesmo assim', async () => {
    const { executados, limpeza } = await rodarFaseComPalco(fase({ prepararFalha: true }), CTX)
    expect(executados.every((c) => !c.bloqueado)).toBe(true)
    expect(executados[0]?.evidencia).toBe('preparo do palco falhou (sem conta de teste): o ataque não foi tentado')
    expect(limpeza.evidencia).toBe('eventos: criado,preparado,desmontado')
  })

  test('cenário que lança não passa como bloqueado e não vaza a mensagem da exceção', async () => {
    const { executados } = await rodarFaseComPalco(fase({ cenarioLanca: true }), CTX)
    expect(executados[0]).toMatchObject({
      bloqueado: false,
      evidencia: 'o cenário falhou antes de concluir (erro inesperado)',
    })
    expect(JSON.stringify(executados)).not.toContain('segredo')
    expect(executados[1]?.bloqueado).toBe(true)
  })

  test('a saída legível mostra a limpeza antes do resumo', async () => {
    const { executados, limpeza } = await rodarFaseComPalco(fase(), CTX)
    const linhas = formatarAtaques('cupom', executados, limpeza).split('\n')
    expect(linhas.at(-2)).toBe('Limpeza: ✓ eventos: criado,preparado,a,b,desmontado')
    expect(linhas.at(-1)).toBe('Todos os 2 ataques tentados foram bloqueados.')
  })

  test('cupom e leituras cobrem os cenários das specs (S03-A1 a A7, S04-A1 a A5, A7, A8, S05-A1 a A3), sem id repetido', () => {
    const ids = [...faseCupom.cenarios, ...faseLeituras.cenarios].map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
    const prefixos = [
      'S03-A1',
      'S03-A2',
      'S03-A3',
      'S03-A4',
      'S03-A5',
      'S03-A6',
      'S03-A7',
      'S04-A1',
      'S04-A2',
      'S04-A3',
      'S04-A4',
      'S04-A5',
      'S04-A7',
      'S04-A8',
      'S05-A1',
      'S05-A2',
      'S05-A3',
      // S-14: a correção e as devoluções direto na API
      'S14-A1',
      // S-24: a planilha, a recusa com o motivo interno e a reavaliação direto na API; o motivo interno fora do GRANT
      'S24-A1',
      'S04-A3-receipts-motivo_interno',
    ]
    for (const prefixo of prefixos) expect(ids.some((id) => id.includes(prefixo))).toBe(true)
  })
})
