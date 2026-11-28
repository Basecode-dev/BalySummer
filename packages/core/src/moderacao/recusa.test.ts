import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { MOTIVOS_INTERNOS, motivoDaRecusa, TEXTO_DA_RECUSA, TEXTOS_DOS_MOTIVOS_INTERNOS } from './esquemas.ts'

/** 10/11 (pedido da Baly): o auditor só recusa, sem escolher motivo; o painel manda sempre o motivo genérico. */
const ANTIGOS = [
  {
    id: 1,
    texto: 'Foto ilegível: envie uma nova foto com o cupom inteiro.',
    permite_reenvio: true,
    sinaliza_conta: false,
  },
  { id: 4, texto: 'Suspeita de fraude: imagem repetida ou adulterada.', permite_reenvio: false, sinaliza_conta: true },
  { id: 3, texto: 'Cupom fora do período da campanha.', permite_reenvio: false, sinaliza_conta: false },
]
const GENERICO = { id: 9, texto: TEXTO_DA_RECUSA, permite_reenvio: false, sinaliza_conta: false }

describe('motivo da recusa única', () => {
  test('acha o genérico na lista, em qualquer posição', () => {
    expect(motivoDaRecusa([...ANTIGOS, GENERICO])).toEqual(GENERICO)
    expect(motivoDaRecusa([GENERICO, ...ANTIGOS])).toEqual(GENERICO)
  })

  test('sem o genérico (migração ainda não aplicada), nada: nunca cai num motivo antigo', () => {
    expect(motivoDaRecusa(ANTIGOS)).toBeNull()
    expect(motivoDaRecusa([])).toBeNull()
  })

  test('com o mesmo texto mas com reenvio ou sinalizando a conta, não serve', () => {
    expect(motivoDaRecusa([{ ...GENERICO, permite_reenvio: true }])).toBeNull()
    expect(motivoDaRecusa([{ ...GENERICO, sinaliza_conta: true }])).toBeNull()
  })

  test('o texto é o mesmo da migração recusa_unica', () => {
    const pasta = join(import.meta.dirname, '..', '..', '..', '..', 'supabase', 'migrations')
    const migracao = readdirSync(pasta).find((nome) => nome.endsWith('_recusa_unica.sql'))
    expect(migracao).toBeDefined()
    expect(readFileSync(join(pasta, migracao ?? ''), 'utf8')).toContain(`'${TEXTO_DA_RECUSA}'`)
  })
})

/**
 * S-24 (27/11, decisão do responsável com a Baly): ao recusar, o auditor escolhe o motivo interno, que só a equipe vê. A
 * lista e os textos são os da migração `planilha_de_participantes` (CHECK e `private.texto_do_motivo_interno`).
 */
describe('motivo interno da recusa (S-24)', () => {
  const pasta = join(import.meta.dirname, '..', '..', '..', '..', 'supabase', 'migrations')
  const migracao = readdirSync(pasta).find((nome) => nome.endsWith('_planilha_de_participantes.sql'))
  const sql = readFileSync(join(pasta, migracao ?? ''), 'utf8')

  test('a lista curta, na ordem da spec', () => {
    expect(MOTIVOS_INTERNOS).toEqual(['itens', 'foto', 'periodo', 'fraude', 'produto', 'outro'])
  })

  test('a mesma lista do CHECK da migração', () => {
    expect(migracao).toBeDefined()
    const lista = MOTIVOS_INTERNOS.map((m) => `'${m}'`).join(', ')
    expect(sql).toContain(`check (motivo_interno in (${lista}))`)
  })

  test.each(MOTIVOS_INTERNOS)('%s: o mesmo texto de private.texto_do_motivo_interno', (motivo) => {
    expect(sql).toMatch(new RegExp(`when '${motivo}' +then '${TEXTOS_DOS_MOTIVOS_INTERNOS[motivo]}'`))
  })

  test('o texto do motivo interno nunca é o genérico que o participante vê', () => {
    for (const motivo of MOTIVOS_INTERNOS) expect(TEXTOS_DOS_MOTIVOS_INTERNOS[motivo]).not.toBe(TEXTO_DA_RECUSA)
  })
})
