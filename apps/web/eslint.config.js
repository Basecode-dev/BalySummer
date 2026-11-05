import { defineConfig, globalIgnores } from 'eslint/config'
import tseslint from 'typescript-eslint'

/**
 * Lint do site (arquitetura do apps/web §3; guia do front §3.2). O ESLint 10 usa a configuração mais próxima de cada
 * arquivo: a da raiz **não vale aqui**, por isso as travas de segurança dela são repetidas (FORJAR_IP, FORJAR_SESSAO,
 * GENERATE_LINK e a chave secreta só no servidor), agora em `.ts` **e** `.tsx`.
 *
 * Quem importa o quê (de `@baly/core`):
 * - em qualquer lugar: os módulos puros (`mensagens`, `erros`, `nfce`, `*\/esquemas`) e **tipos** de qualquer módulo;
 * - `lib/acoes/**` e `lib/dados/**` (servidor): também os serviços (`conta`, `cupom`, `leituras`…), para dizer qual
 *   chamar pelo `lib/servicos`;
 * - `lib/servicos/**` (`server-only`): também a infraestrutura (`nucleo`, `adaptador`, `db`, `config`…);
 * - `@supabase/*`: em lugar nenhum (quem fala com o Supabase é o `@baly/core`).
 *
 * No flat config, a regra de um bloco posterior **substitui** a do anterior: cada bloco repete o que continua valendo.
 * Exceções por arquivo ficam num bloco próprio, nunca em comentário `eslint-disable`.
 */

// ── Copiado do eslint.config.js da raiz (plano v3 §6, itens 2 e 13) ───────────────────────────────────────────────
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

// ── Do site ────────────────────────────────────────────────────────────────────────────────────────────────────────
const HTML_CRU = {
  selector: ":matches(JSXAttribute[name.name='dangerouslySetInnerHTML'], Property[key.name='dangerouslySetInnerHTML'])",
  message: 'dangerouslySetInnerHTML é proibido (XSS): o React já escapa o texto; SVG vai num <img>.',
}
const RUNTIME_EDGE = {
  selector: "ExportNamedDeclaration VariableDeclarator[id.name='runtime'][init.value='edge']",
  message: 'Server Actions e serviços rodam só no runtime Node.',
}
const SINTAXE = ['error', FORJAR_IP, FORJAR_SESSAO, GENERATE_LINK, HTML_CRU, RUNTIME_EDGE]
// Detalhe do resgate: cada render chama `logistica ver` (auditado, `endereco_visto`, teto de 120 por hora). A Server
// Action já devolve a página relida; um `router.refresh()` depois dela seria um segundo render (e uma leitura a mais).
const REFRESH_NO_DETALHE = {
  selector: "CallExpression[callee.type='MemberExpression'][callee.property.name='refresh']",
  message:
    'Detalhe do resgate (leitura auditada de endereço): nada de refresh(); a Server Action já devolve a página relida.',
}

const SUPABASE = {
  group: ['@supabase/*', '@supabase/**'],
  message: 'O site não fala com o Supabase: quem fala é o @baly/core, atrás de lib/servicos.',
}
const CORE_POR_CAMINHO = {
  group: ['**/core/src/**', '**/packages/core/**'],
  message: 'Importe pelo pacote @baly/core (exports), nunca pelo caminho dos arquivos.',
}
const SINTETICO = {
  regex: '^@baly/core/.+/sintetico$',
  message: 'Geradores de dados sintéticos: só nos testes.',
}
// A chave secreta só existe no servidor, atrás de lib/servicos (P-144). Tipos podem ser importados de qualquer lugar.
// `email` (resgate_confirmado): a fila de e-mails e o SMTP (com a senha de app), só no job do cron.
const CORE_INFRA = {
  regex: '^@baly/core/(db|nucleo|adaptador|config|cripto|foto|diagnostico|email)(/.*)?$',
  allowTypeImports: true,
  message: 'Infraestrutura do @baly/core (chave secreta, IP, ambiente): só em lib/servicos/ (server-only).',
}
const CORE_SERVICOS = {
  regex: '^@baly/core/(conta|cupom|leituras|admin|moderacao|resgate|painel|endereco|catalogo)$',
  allowTypeImports: true,
  message:
    'Serviços do @baly/core: só em lib/acoes/ e lib/dados/ (no servidor), chamados por lib/servicos. No cliente, só ' +
    'os módulos puros (mensagens, erros, nfce, */esquemas).',
}

const importsRestritos = (...padroes) => ['error', { patterns: padroes }]

export default defineConfig(
  globalIgnores([
    '.next/',
    'node_modules/',
    'next-env.d.ts',
    'public/',
    'coverage/',
    'playwright-report/',
    'test-results/',
  ]),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.strictTypeChecked, tseslint.configs.stylisticTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      eqeqeq: 'error',
      // Dado pessoal vaza por log: nada de console (o servidor registra pelo `registrarFalha`, sem dado pessoal).
      'no-console': 'error',
      'no-eval': 'error',
      'no-new-func': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      'no-restricted-syntax': SINTAXE,
      '@typescript-eslint/no-restricted-imports': importsRestritos(
        SUPABASE,
        CORE_POR_CAMINHO,
        SINTETICO,
        CORE_INFRA,
        CORE_SERVICOS,
      ),
      // Token, sessão e dado pessoal nunca no armazenamento do navegador nem em cookie escrito por JS.
      'no-restricted-globals': ['error', 'localStorage', 'sessionStorage'],
      'no-restricted-properties': [
        'error',
        { object: 'window', property: 'localStorage' },
        { object: 'window', property: 'sessionStorage' },
        { object: 'globalThis', property: 'localStorage' },
        { object: 'globalThis', property: 'sessionStorage' },
        { object: 'document', property: 'cookie' },
      ],
    },
  },
  {
    // Servidor: as ações e as leituras dizem qual serviço chamar; a infraestrutura continua só em lib/servicos.
    files: ['lib/acoes/**/*.{ts,tsx}', 'lib/dados/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-restricted-imports': importsRestritos(SUPABASE, CORE_POR_CAMINHO, SINTETICO, CORE_INFRA),
    },
  },
  {
    // A porta: monta o núcleo e o adaptador (server-only). O Supabase continua proibido.
    files: ['lib/servicos/**/*.{ts,tsx}'],
    rules: { '@typescript-eslint/no-restricted-imports': importsRestritos(SUPABASE, CORE_POR_CAMINHO, SINTETICO) },
  },
  {
    // Script do desenvolvimento (Node, fora do Next): lê o ambiente pelo @baly/core/config.
    files: ['scripts/**/*.ts'],
    rules: { '@typescript-eslint/no-restricted-imports': importsRestritos(SUPABASE, CORE_POR_CAMINHO, SINTETICO) },
  },
  {
    // Leitura auditada: o detalhe do resgate e os passos da logística não pedem outro render ao servidor.
    files: ['components/painel/AcoesDoResgate.tsx', 'app/admin/(painel)/resgates/\\[id\\]/**/*.{ts,tsx}'],
    rules: { 'no-restricted-syntax': [...SINTAXE, REFRESH_NO_DETALHE] },
  },
  {
    // Guia do front §6.2 (S6): única leitura de document.cookie, só para o marcador sem dado (`lib/marcador.ts`).
    files: ['components/site/MenuSessao.tsx'],
    rules: {
      'no-restricted-properties': [
        'error',
        { object: 'window', property: 'localStorage' },
        { object: 'window', property: 'sessionStorage' },
        { object: 'globalThis', property: 'localStorage' },
        { object: 'globalThis', property: 'sessionStorage' },
      ],
    },
  },
  {
    // Guia do front §6.5 (A8): única leitura e escrita de localStorage (o último selo visto da cartela, sem dado pessoal).
    files: ['lib/cartela/ultimoVisto.ts'],
    rules: {
      'no-restricted-globals': ['error', 'sessionStorage'],
      'no-restricted-properties': [
        'error',
        { object: 'window', property: 'sessionStorage' },
        { object: 'globalThis', property: 'sessionStorage' },
        { object: 'document', property: 'cookie' },
      ],
    },
  },
  {
    // Testes montam o contexto como um adaptador e podem usar os geradores sintéticos.
    files: ['**/*.test.{ts,tsx}', 'test/**/*.ts'],
    rules: { '@typescript-eslint/no-restricted-imports': importsRestritos(SUPABASE, CORE_POR_CAMINHO) },
  },
)
