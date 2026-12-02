import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

/**
 * S-29 (P-344): nas telas do cupom, toda Server Action passa pelo `semQueda`. Uma chamada que falha inteira não pode
 * derrubar a tela na página de erro de `/app`, nem perder o que foi preenchido. Guarda de texto: um `xxxAcao(` fora de
 * `semQueda(() => xxxAcao(` (com ou sem quebra de linha depois da seta) falha aqui. A única exceção é o `pedirUploadAcao` do `PassoFoto`, que já fica num
 * `try/catch` com a mensagem da foto que não subiu.
 */
const PASTA = import.meta.dirname
const TELAS = readdirSync(PASTA).filter((arquivo) => arquivo.endsWith('.tsx') && !arquivo.includes('.test.'))
const EXCECOES: ReadonlySet<string> = new Set(['PassoFoto.tsx: pedirUploadAcao'])

function chamadasFora(arquivo: string): string[] {
  const codigo = readFileSync(join(PASTA, arquivo), 'utf8')
  const fora: string[] = []
  for (const achado of codigo.matchAll(/\b(\w+Acao)\(/g)) {
    const nome = `${arquivo}: ${achado[1] ?? ''}`
    // O Prettier pode quebrar a linha depois da seta.
    const antes = codigo.slice(Math.max(0, achado.index - 40), achado.index)
    if (!/semQueda\(\(\) =>\s*$/.test(antes) && !EXCECOES.has(nome)) fora.push(nome)
  }
  return fora
}

describe('telas do cupom: nenhuma Server Action fora do semQueda (S-29, P-344)', () => {
  test('as cinco telas que chamam o servidor estão aqui', () => {
    for (const tela of [
      'AssistenteCupom.tsx',
      'PassoChave.tsx',
      'PassoFoto.tsx',
      'CorrecaoCupom.tsx',
      'ReenvioCupom.tsx',
    ]) {
      expect(TELAS).toContain(tela)
    }
  })

  test('toda chamada xxxAcao( passa pelo semQueda', () => {
    expect(TELAS.flatMap(chamadasFora)).toEqual([])
  })
})
