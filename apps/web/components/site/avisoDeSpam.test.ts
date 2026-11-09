import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { rotulosDoSite } from '@/lib/mensagens'

/**
 * 08/11, decisão do responsável: o código de 10 números pode cair no spam (domínio de envio novo). As três telas onde a
 * pessoa digita o código avisam onde procurar.
 */
const RAIZ = join(import.meta.dirname, '..', '..')

describe('aviso de spam nas telas do código', () => {
  test('o texto manda conferir o spam e o lixo eletrônico', () => {
    expect(rotulosDoSite.confira_o_spam).toMatch(/spam/i)
    expect(rotulosDoSite.confira_o_spam).toMatch(/lixo eletrônico/i)
  })

  test.each([
    'components/site/FormVerificar.tsx',
    'components/site/FormRecuperar.tsx',
    'components/painel/FormConvite.tsx',
  ])('%s mostra o aviso', (arquivo) => {
    expect(readFileSync(join(RAIZ, arquivo), 'utf8')).toContain('rotulosDoSite.confira_o_spam')
  })
})
