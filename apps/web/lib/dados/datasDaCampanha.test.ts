import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, test } from 'vitest'
import { PERIODO } from '@/components/site/conteudo'

/**
 * P-259 (08/11): o mockup do colega trazia datas de exemplo (03/11/2026 a 26/02/2027) na cartela, no cadastro do
 * cupom, no aceite do regulamento e no erro "Compra fora do período". As datas valem as do regulamento (4.1), lidas do
 * `regras` com a reserva do regulamento; nenhum texto fixo com as de exemplo pode voltar.
 */
const RAIZ = join(import.meta.dirname, '..', '..')
const PASTAS = ['app', 'components', 'lib']
const DATAS_DO_MOCKUP = ['03/11/2026', '26/02/2027', '2026-11-03', '2027-02-26']

function fontes(pasta: string): string[] {
  return readdirSync(pasta, { withFileTypes: true }).flatMap((item) => {
    const caminho = join(pasta, item.name)
    if (item.isDirectory()) return fontes(caminho)
    return /\.(ts|tsx)$/.test(item.name) && !/\.test\.tsx?$/.test(item.name) ? [caminho] : []
  })
}

describe('datas da campanha na área do participante (P-259)', () => {
  test('a reserva é a do regulamento: 05/11/2026 a 28/02/2027', () => {
    expect(PERIODO).toEqual({ inicio: '05/11/2026', fim: '28/02/2027' })
  })

  test('nenhum texto fixo com as datas de exemplo do mockup', () => {
    const achados = PASTAS.flatMap((pasta) => fontes(join(RAIZ, pasta)))
      .filter((arquivo) => DATAS_DO_MOCKUP.some((data) => readFileSync(arquivo, 'utf8').includes(data)))
      .map((arquivo) => relative(RAIZ, arquivo))
    expect(achados).toEqual([])
  })
})

/**
 * P-263 (08/11): o mockup prometia "entrega em até 90 dias" (no painel, contados do desbloqueio). O regulamento (9.2)
 * diz postagem em até 30 dias corridos, contados da confirmação do resgate pelo participante, sem custo de frete (9.5).
 */
describe('prazo dos brindes nas telas (P-263)', () => {
  test('nenhuma tela promete o prazo de 90 dias do mockup', () => {
    const achados = PASTAS.flatMap((pasta) => fontes(join(RAIZ, pasta)))
      .filter((arquivo) => /\b90\s+dias\b|noventa/i.test(readFileSync(arquivo, 'utf8')))
      .map((arquivo) => relative(RAIZ, arquivo))
    expect(achados).toEqual([])
  })
})
