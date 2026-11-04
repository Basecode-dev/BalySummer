import { resolve } from 'node:path'
import { ESLint } from 'eslint'
import { beforeAll, describe, expect, test } from 'vitest'

/**
 * As travas do `apps/web/eslint.config.js` (arquitetura do apps/web §3) rodando de verdade sobre trechos proibidos,
 * em caminhos reais e inventados do site. Só as regras de restrição rodam (as de tipo precisariam do projeto).
 */

const WEB = resolve(import.meta.dirname, '..')
const REGRAS = new Set([
  '@typescript-eslint/no-restricted-imports',
  'no-restricted-syntax',
  'no-restricted-globals',
  'no-restricted-properties',
  'no-console',
])

let eslint: ESLint

beforeAll(() => {
  eslint = new ESLint({
    cwd: WEB,
    overrideConfig: { languageOptions: { parserOptions: { projectService: false, project: null } } },
    ruleFilter: ({ ruleId }) => REGRAS.has(ruleId),
  })
})

async function erros(arquivo: string, codigo: string): Promise<string[]> {
  const [resultado] = await eslint.lintText(codigo, { filePath: resolve(WEB, arquivo) })
  return (resultado?.messages ?? []).map((m) => `${m.ruleId ?? 'parse'}: ${m.message}`)
}

const COMPONENTE = 'components/qualquer/Tela.tsx'
const importa = (modulo: string, nome = 'x') => `import { ${nome} } from '${modulo}'\nexport const y = ${nome}\n`

describe('chave secreta e infraestrutura do core só em lib/servicos', () => {
  test.each(['@baly/core/db', '@baly/core/nucleo', '@baly/core/adaptador', '@baly/core/config', '@baly/core/cripto'])(
    'componente não importa %s',
    async (modulo) => {
      expect(await erros(COMPONENTE, importa(modulo))).toEqual([
        expect.stringMatching(/^@typescript-eslint\/no-restricted-imports: .*só em lib\/servicos/),
      ])
    },
  )

  test('nem pelo caminho dos arquivos do core', async () => {
    const codigo = importa('../../../packages/core/src/db/dbAdmin.ts', 'criarDbAdmin')
    expect(await erros(COMPONENTE, codigo)).toEqual([expect.stringMatching(/pacote @baly\/core/)])
  })

  test('lib/acoes também não importa a infraestrutura', async () => {
    expect(await erros('lib/acoes/conta.ts', importa('@baly/core/nucleo', 'dependenciasPadrao'))).toHaveLength(1)
  })

  test('(controle) lib/servicos importa', async () => {
    expect(await erros('lib/servicos/qualquer.ts', importa('@baly/core/db', 'criarDbAdmin'))).toEqual([])
    expect(await erros('lib/servicos/qualquer.ts', importa('@baly/core/adaptador', 'criarIpConfiavel'))).toEqual([])
  })
})

describe('serviços do core só no servidor (lib/acoes e lib/dados)', () => {
  test('componente não importa o serviço, mas importa o tipo', async () => {
    expect(await erros(COMPONENTE, importa('@baly/core/conta', 'conta'))).toHaveLength(1)
    expect(
      await erros(COMPONENTE, "import type { SessaoDoAuth } from '@baly/core/conta'\nexport type S = SessaoDoAuth\n"),
    ).toEqual([])
  })

  test('(controle) módulos puros em qualquer lugar', async () => {
    for (const modulo of ['@baly/core/mensagens', '@baly/core/nfce', '@baly/core/cupom/esquemas', '@baly/core/erros']) {
      expect(await erros(COMPONENTE, importa(modulo))).toEqual([])
    }
  })

  test('(controle) lib/acoes e lib/dados importam os serviços', async () => {
    expect(await erros('lib/acoes/conta.ts', importa('@baly/core/conta', 'conta'))).toEqual([])
    expect(await erros('lib/dados/participante.ts', importa('@baly/core/leituras', 'cartela'))).toEqual([])
  })

  test('geradores sintéticos só nos testes', async () => {
    expect(await erros(COMPONENTE, importa('@baly/core/nfce/sintetico', 'gerarChave'))).toHaveLength(1)
    expect(await erros('lib/qr/ler.test.ts', importa('@baly/core/nfce/sintetico', 'gerarChave'))).toEqual([])
  })
})

describe('Supabase em lugar nenhum', () => {
  test.each([COMPONENTE, 'lib/servicos/qualquer.ts', 'lib/acoes/conta.ts', 'app/app/page.tsx'])(
    '%s',
    async (arquivo) => {
      expect(await erros(arquivo, importa('@supabase/supabase-js', 'createClient'))).toEqual([
        expect.stringMatching(/não fala com o Supabase/),
      ])
    },
  )
})

describe('XSS, armazenamento do navegador e travas copiadas da raiz', () => {
  test('dangerouslySetInnerHTML', async () => {
    const codigo = "export const T = () => <div dangerouslySetInnerHTML={{ __html: '<b>x</b>' }} />\n"
    expect(await erros(COMPONENTE, codigo)).toEqual([expect.stringMatching(/dangerouslySetInnerHTML é proibido/)])
  })

  test('localStorage, sessionStorage e document.cookie', async () => {
    const codigo = [
      "localStorage.setItem('t', 'x')",
      "window.sessionStorage.setItem('t', 'x')",
      "document.cookie = 'a=1'",
      'export {}',
    ].join('\n')
    const achados = await erros(COMPONENTE, codigo)
    expect(achados).toHaveLength(3)
  })

  test('(exceção por arquivo do guia) ultimoVisto.ts usa localStorage; MenuSessao.tsx lê document.cookie', async () => {
    expect(await erros('lib/cartela/ultimoVisto.ts', "localStorage.getItem('selo')\nexport {}\n")).toEqual([])
    expect(await erros('components/site/MenuSessao.tsx', 'export const c = document.cookie\n')).toEqual([])
  })

  test('as IpConfiavel, as SessaoVerificada e generateLink', async () => {
    const codigo = [
      "import type { IpConfiavel, SessaoVerificada } from '@baly/core/nucleo'",
      "export const ip = '1.1.1.1' as IpConfiavel",
      'export const s = {} as SessaoVerificada',
      'export const g = (a: { generateLink: () => void }) => a.generateLink()',
    ].join('\n')
    const achados = await erros('lib/servicos/qualquer.ts', codigo)
    expect(achados.filter((a) => a.includes('não force o tipo'))).toHaveLength(2)
    expect(achados.filter((a) => a.includes('generateLink só existe'))).toHaveLength(2)
  })

  test('console e runtime edge', async () => {
    expect(await erros(COMPONENTE, "console.log('cpf')\nexport {}\n")).toEqual([expect.stringMatching(/^no-console/)])
    expect(await erros('app/qualquer/page.tsx', "export const runtime = 'edge'\n")).toEqual([
      expect.stringMatching(/runtime Node/),
    ])
  })
})

describe('detalhe do resgate (leitura auditada de endereço): um passo, um render', () => {
  const refresh = 'declare const router: { refresh: () => void }\nrouter.refresh()\nexport {}\n'

  test.each(['components/painel/AcoesDoResgate.tsx', 'app/admin/(painel)/resgates/[id]/page.tsx'])(
    '%s não chama refresh()',
    async (arquivo) => {
      expect(await erros(arquivo, refresh)).toEqual([expect.stringMatching(/leitura auditada de endereço/)])
    },
  )

  test('o AcoesDoResgate de verdade passa (nenhum refresh() depois das ações)', async () => {
    const resultados = await eslint.lintFiles([resolve(WEB, 'components/painel/AcoesDoResgate.tsx')])
    expect(resultados.flatMap((r) => r.messages.map((m) => m.message))).toEqual([])
  })

  test('(controle) as outras telas do painel podem reler', async () => {
    expect(await erros('components/painel/Premios.tsx', refresh)).toEqual([])
    expect(await erros('app/admin/(painel)/resgates/page.tsx', refresh)).toEqual([])
  })
})
