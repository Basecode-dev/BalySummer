import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

/**
 * 08/11: a arte da campanha do colega no quadro das telas de conta (entrar, cadastro, verificar, recuperar a senha), em
 * WebP e em dois tamanhos por tela, para o celular comum não baixar a versão grande.
 */
const RAIZ = join(import.meta.dirname, '..', '..')
const IMAGENS = [
  ['capa-desktop-1000.webp', 300_000],
  ['capa-desktop-1800.webp', 900_000],
  ['capa-mobile-860.webp', 120_000],
  ['capa-mobile-1290.webp', 250_000],
] as const

describe('arte da campanha nas telas de conta', () => {
  test.each(IMAGENS)('%s existe, é WebP e cabe no orçamento de bytes', (nome, teto) => {
    const arquivo = join(RAIZ, 'public', 'img', 'acesso', nome)
    const cabecalho = readFileSync(arquivo).subarray(0, 12)
    expect(cabecalho.subarray(0, 4).toString('latin1')).toBe('RIFF')
    expect(cabecalho.subarray(8, 12).toString('latin1')).toBe('WEBP')
    expect(statSync(arquivo).size).toBeLessThan(teto)
  })

  test('o layout usa as quatro versões e não tem mais o quadro reservado', () => {
    const layout = readFileSync(join(RAIZ, 'app', '(acesso)', 'layout.tsx'), 'utf8')
    for (const [nome] of IMAGENS) expect(layout).toContain(`/img/acesso/${nome}`)
    expect(layout).not.toContain('Espaço reservado')
  })
})
