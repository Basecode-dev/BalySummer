import { defineConfig, globalIgnores } from 'eslint/config'
import tseslint from 'typescript-eslint'

// ── Regras de segurança do núcleo (frente A; plano v3 §6, itens 2 e 13) ──────────────────────────────────────────
// `no-restricted-syntax` de um bloco substitui o do bloco anterior: por isso os seletores são compostos por arquivo.
const forjarTipoMarcado = (tipo, ondeNasce) => ({
  selector: `:matches(TSAsExpression, TSTypeAssertion)[typeAnnotation.typeName.name='${tipo}']`,
  message: `${tipo} só nasce em ${ondeNasce}: não force o tipo com "as".`,
})
const FORJAR_IP = forjarTipoMarcado('IpConfiavel', 'criarIpConfiavel (adaptador)')
const FORJAR_SESSAO = forjarTipoMarcado('SessaoVerificada', 'criarVerificadorDeSessao (getClaims verificado)')
const GENERATE_LINK = {
  selector: ":matches(Identifier[name='generateLink'], Literal[value='generateLink'])",
  message: 'generateLink só existe em apps/cli/src/dev/ (cria usuário e entrega código de qualquer conta).',
}

export default defineConfig(
  globalIgnores([
    '**/node_modules/',
    '**/dist/',
    'coverage/',
    'supabase/.temp/',
    'supabase/.branches/',
    'prototipo-baly.html',
    // Worktrees dos agentes (Claude Code): cada uma tem o próprio lint; o checkout principal não as varre (P-136).
    '.claude/worktrees/',
  ]),
  {
    files: ['**/*.ts'],
    extends: [tseslint.configs.strictTypeChecked, tseslint.configs.stylisticTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      eqeqeq: 'error',
      // Toda saída passa por apps/cli/src/saida.ts: é o que permite garantir que nada sensível é impresso.
      'no-console': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      'no-restricted-syntax': ['error', FORJAR_IP, FORJAR_SESSAO, GENERATE_LINK],
    },
  },
  {
    files: ['packages/core/**/*.ts'],
    rules: { 'no-restricted-syntax': ['error', FORJAR_IP, FORJAR_SESSAO, GENERATE_LINK] },
  },
  {
    // P-030: o único lugar com generateLink (atalho do código de e-mail, só no projeto de desenvolvimento).
    files: ['apps/cli/src/dev/**/*.ts'],
    rules: { 'no-restricted-syntax': ['error', FORJAR_IP, FORJAR_SESSAO] },
  },
  {
    files: ['packages/core/src/nucleo/adaptador.ts'],
    rules: { 'no-restricted-syntax': ['error', FORJAR_SESSAO, GENERATE_LINK] },
  },
  {
    files: ['packages/core/src/nucleo/sessao.ts'],
    rules: { 'no-restricted-syntax': ['error', FORJAR_IP, GENERATE_LINK] },
  },
  {
    // A chave secreta só existe no servidor: os clientes do Supabase (dbAdmin) só em packages/core e apps/cli, e
    // também o que os cria (`dependenciasPadrao` do núcleo) e o IP do adaptador. Teste: packages/core/src/db/lint.test.ts.
    // O ESLint 10 procura a configuração a partir de cada arquivo: apps/web terá a sua (guia do front §2), que vale no
    // lugar desta para os arquivos de lá, e precisa repetir esta restrição. Em qualquer lugar, os clientes com a chave
    // secreta também recusam rodar num navegador (`exigirServidor`, em db/clientes.ts).
    files: ['**/*.ts'],
    ignores: ['packages/core/**', 'apps/cli/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@baly/core/db', '@baly/core/db/*', '**/core/src/db/*'],
              message: 'Clientes do Supabase (chave secreta) são server-only: use os serviços de @baly/core.',
            },
            {
              group: ['@baly/core/nucleo', '@baly/core/adaptador', '**/core/src/nucleo/*'],
              message: 'O núcleo cria os clientes com a chave secreta (dependenciasPadrao): server-only.',
            },
          ],
        },
      ],
    },
  },
  {
    // Front provisório de aceite (apps/aceite, descartável): JavaScript do navegador, sem build. Só acrescenta regras
    // (globais do navegador e as básicas); ao descartar o front, apagar este bloco.
    files: ['apps/aceite/publico/**/*.js'],
    languageOptions: {
      sourceType: 'module',
      globals: {
        document: 'readonly',
        window: 'readonly',
        navigator: 'readonly',
        localStorage: 'readonly',
        fetch: 'readonly',
        setTimeout: 'readonly',
        setInterval: 'readonly',
        Node: 'readonly',
      },
    },
    rules: { eqeqeq: 'error', 'no-console': 'error', 'no-undef': 'error', 'no-unused-vars': 'error' },
  },
  {
    // App provisório (apps/cli/src/provisorio, cliente e auditor; descartável, P-169): JavaScript do navegador, sem
    // build. Só acrescenta regras (globais do navegador e as básicas); ao descartar o app, apagar este bloco.
    files: ['apps/cli/src/provisorio/publico/**/*.js'],
    languageOptions: {
      sourceType: 'module',
      globals: {
        document: 'readonly',
        navigator: 'readonly',
        localStorage: 'readonly',
        fetch: 'readonly',
        crypto: 'readonly',
        performance: 'readonly',
        URL: 'readonly',
        Node: 'readonly',
      },
    },
    rules: { eqeqeq: 'error', 'no-console': 'error', 'no-undef': 'error', 'no-unused-vars': 'error' },
  },
  {
    // Só o adaptador (CLI ou Next.js) cria o IpConfiavel: um serviço nunca decide qual é o IP do cliente.
    files: ['packages/core/src/**/*.ts'],
    // Testes e dublês de teste (`*.fixture.ts`, que só os testes importam) montam o contexto como um adaptador.
    ignores: ['**/*.test.ts', '**/*.fixture.ts', 'packages/core/src/nucleo/adaptador.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/nucleo/adaptador*', '@baly/core/adaptador'],
              message: 'criarIpConfiavel é só dos adaptadores (apps/cli e, depois, apps/web).',
            },
          ],
        },
      ],
    },
  },
)
