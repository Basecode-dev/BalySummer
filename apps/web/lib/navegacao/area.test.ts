import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { AREA, documentoNasceuFora } from './area.ts'

/**
 * P-286 (10/11): a foto do cupom não subia na produção. O documento nascia numa página pública (CSP sem o Supabase em
 * `connect-src`) e o login levava ao `/app` sem recarregar, então o navegador bloqueava o envio ao Storage.
 */
describe('documento que nasceu fora da área', () => {
  test.each([
    ['https://promobaly.com.br/entrar', true],
    ['https://promobaly.com.br/', true],
    ['https://promobaly.com.br/verificar', true],
    ['https://promobaly.com.br/apple', true],
    ['https://promobaly.com.br/app', false],
    ['https://promobaly.com.br/app/', false],
    ['https://promobaly.com.br/app/cupom', false],
    ['https://promobaly.com.br/app/cupom?passo=2#foto', false],
    [undefined, false],
    ['', false],
    ['não é URL', false],
  ])('%j → %s', (url, esperado) => {
    expect(documentoNasceuFora(url)).toBe(esperado)
  })
})

const WEB = join(import.meta.dirname, '..', '..')

function arquivos(pasta: string): string[] {
  return readdirSync(pasta).flatMap((nome) => {
    const caminho = join(pasta, nome)
    if (statSync(caminho).isDirectory()) return arquivos(caminho)
    return /\.tsx?$/.test(nome) && !nome.includes('.test.') ? [caminho] : []
  })
}

describe('as páginas públicas entram na área recarregando a página', () => {
  // Site, telas de conta e os componentes delas: nada de `<Link>` nem `redirect`/`router` para o /app.
  const PUBLICAS = [join(WEB, 'app', '(site)'), join(WEB, 'app', '(acesso)'), join(WEB, 'components', 'site')]

  test.each(PUBLICAS.flatMap(arquivos).map((caminho) => [caminho.slice(WEB.length + 1), caminho]))(
    '%s',
    (_nome, caminho) => {
      const texto = readFileSync(caminho, 'utf8')
      expect(texto).not.toMatch(new RegExp(`<Link[^>]*href=["{'\`]+${AREA}(?:/|["'\`])`))
      expect(texto).not.toMatch(new RegExp(`(?:redirect|router\\.(?:push|replace))\\(\\s*['"\`]${AREA}(?:/|['"\`])`))
    },
  )

  test('o login e a confirmação do cadastro devolvem ok sem redirecionar, e a tela usa entrarNaArea', () => {
    const acoes = readFileSync(join(WEB, 'lib', 'acoes', 'conta.ts'), 'utf8')
    expect(acoes).not.toMatch(/\bredirect\(/)
    for (const form of ['FormEntrar.tsx', 'FormVerificar.tsx']) {
      expect(readFileSync(join(WEB, 'components', 'site', form), 'utf8'), form).toContain('entrarNaArea()')
    }
  })

  test('a área tem a rede de segurança que recarrega o documento que nasceu fora dela', () => {
    expect(readFileSync(join(WEB, 'app', 'app', 'layout.tsx'), 'utf8')).toContain('<DocumentoDaArea />')
  })
})
