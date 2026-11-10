import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { motivoDaRecusa, TEXTO_DA_RECUSA } from './esquemas.ts'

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
