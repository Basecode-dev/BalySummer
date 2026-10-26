import { resolve } from 'node:path'
import { ESLint } from 'eslint'
import { beforeAll, describe, expect, test } from 'vitest'

/**
 * As travas de lint do plano v3 §6 (itens 2 e 13), rodando o `eslint.config.js` de verdade sobre trechos proibidos:
 * o `dbAdmin` (chave secreta) só no servidor e o `generateLink` só em `apps/cli/src/dev/`. Só as duas regras de
 * restrição rodam (as de tipo precisariam do projeto inteiro), sobre caminhos reais e inventados do repositório.
 */

const RAIZ = resolve(import.meta.dirname, '..', '..', '..', '..')

let eslint: ESLint

beforeAll(() => {
  eslint = new ESLint({
    cwd: RAIZ,
    // Sem o serviço de projeto do TypeScript: os trechos não existem em disco. As regras de restrição não usam tipos.
    overrideConfig: { languageOptions: { parserOptions: { projectService: false, project: null } } },
    ruleFilter: ({ ruleId }) => ruleId === 'no-restricted-imports' || ruleId === 'no-restricted-syntax',
  })
})

async function erros(arquivo: string, codigo: string): Promise<string[]> {
  const [resultado] = await eslint.lintText(codigo, { filePath: resolve(RAIZ, arquivo) })
  return (resultado?.messages ?? []).map((m) => `${m.ruleId ?? 'parse'}: ${m.message}`)
}

const IMPORTA_DB = "import { criarDbAdmin } from '@baly/core/db'\nexport const db = criarDbAdmin\n"
const IMPORTA_DB_RELATIVO =
  "import { criarDbAdmin } from '../packages/core/src/db/dbAdmin.ts'\nexport const db = criarDbAdmin\n"
const GERA_LINK = 'export const gerar = (admin: { generateLink: () => void }) => admin.generateLink()\n'
const GERA_LINK_TEXTO = "export const gerar = (admin: Record<string, () => void>) => admin['generateLink']?.()\n"

describe('§6 item 2: o dbAdmin (chave secreta) só no servidor', () => {
  test.each(['scripts/qualquer.ts', 'supabase/qualquer.ts', 'e2e/fluxo.test.ts'])(
    '%s não importa @baly/core/db (nem pelo caminho relativo)',
    async (arquivo) => {
      expect(await erros(arquivo, IMPORTA_DB)).toEqual([expect.stringMatching(/^no-restricted-imports: .*server-only/)])
      expect(await erros(arquivo, IMPORTA_DB_RELATIVO)).toEqual([
        expect.stringMatching(/^no-restricted-imports: .*server-only/),
      ])
    },
  )

  test.each(['scripts/qualquer.ts', 'e2e/fluxo.test.ts'])(
    '%s não importa o núcleo, que monta os clientes com a chave secreta (dependenciasPadrao)',
    async (arquivo) => {
      const codigo = "import { dependenciasPadrao } from '@baly/core/nucleo'\nexport const d = dependenciasPadrao\n"
      expect(await erros(arquivo, codigo)).toEqual([expect.stringMatching(/^no-restricted-imports: .*O núcleo cria/)])
    },
  )

  test.each(['packages/core/src/conta/qualquer.ts', 'apps/cli/src/comandos/qualquer.ts'])(
    '(controle) %s, que roda no servidor, importa',
    async (arquivo) => {
      expect(await erros(arquivo, IMPORTA_DB)).toEqual([])
    },
  )
})

describe('§6 item 13: generateLink só em apps/cli/src/dev/', () => {
  test.each([
    'packages/core/src/conta/qualquer.ts',
    'packages/core/src/nucleo/adaptador.ts',
    'apps/cli/src/comandos/qualquer.ts',
    'apps/cli/src/ataques/qualquer.ts',
    'scripts/qualquer.ts',
  ])('%s não usa generateLink (nem como texto)', async (arquivo) => {
    for (const codigo of [GERA_LINK, GERA_LINK_TEXTO]) {
      const achados = await erros(arquivo, codigo)
      expect(achados.length).toBeGreaterThan(0)
      const esperado = 'no-restricted-syntax: generateLink só existe em apps/cli/src/dev/'
      expect(achados.every((a) => a.startsWith(esperado))).toBe(true)
    }
  })

  test('(controle) apps/cli/src/dev/ usa', async () => {
    expect(await erros('apps/cli/src/dev/codigoEmail.ts', GERA_LINK)).toEqual([])
  })
})
