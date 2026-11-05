/**
 * O ambiente do processo do Next no desenvolvimento (`scripts/dev.ts`), por **lista de permissão**: do arquivo de
 * ambiente (`BALY_ENV_FILE` ou o `.env.local` da raiz) só entram os nomes que o servidor do site lê; do terminal, esses
 * mesmos e o mínimo do sistema para o Node e o Next rodarem. Senha do banco, token de gestão, tokens de outras
 * ferramentas e `NEXT_PUBLIC_*` desconhecidas nunca chegam ao Next (nem ao bundle do navegador). Nenhum valor é
 * impresso: em erro, só nomes de variáveis. Testes: `ambiente.test.ts` (com arquivo fictício e um processo filho).
 */
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { arquivoDeAmbiente, carregarEnvApi, EnvInvalidoError, REF_DESENVOLVIMENTO } from '@baly/core/config'
import type { FonteDeEnv } from '@baly/core/config'

/** Chave pública **de teste** da Cloudflare (sempre aprova): só no desenvolvimento, nunca em produção. */
export const SITE_KEY_DE_TESTE = '1x00000000000000000000AA'

/**
 * O que o servidor do site lê: `carregarEnvApi` nos dois modos (projeto ligado: `SUPABASE_*`, chaveiro e pepper;
 * pilha local: `BALY_MODO`, `BALY_API_URL`, `BALY_PUBLISHABLE_KEY`, `BALY_SECRET_KEY`), os leitores do Turnstile e dos
 * sinais do núcleo (`lerSegredoTurnstile`, `lerHostnamesTurnstile`, `lerChaveSinais`) e a chave pública do Turnstile.
 */
export const VARIAVEIS_DO_SITE = [
  'SUPABASE_PROJECT_REF',
  'SUPABASE_URL',
  'SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_SECRET_KEY',
  'APP_ENCRYPTION_KEY',
  'CPF_HMAC_PEPPER',
  'BALY_MODO',
  'BALY_API_URL',
  'BALY_PUBLISHABLE_KEY',
  'BALY_SECRET_KEY',
  'TURNSTILE_SECRET_KEY',
  'TURNSTILE_HOSTNAMES',
  'SIGNALS_HMAC_KEY',
  'NEXT_PUBLIC_TURNSTILE_SITE_KEY',
  // P-137: o segredo das rotas do Vercel Cron (`lib/servicos/cron.ts`); sem ele, as rotas respondem 503.
  'CRON_SECRET',
] as const

/**
 * Do terminal, só para o Node e o Next rodarem: caminhos e pasta temporária, perfil do usuário (cache do Next e do
 * pnpm), sistema (no Windows, sem `SystemRoot` a rede e o `crypto` falham), idioma, cores do terminal, CI, a porta e
 * certificados extras de uma rede corporativa. Comparados sem caixa (no Windows: `Path`, `SystemRoot`, `ComSpec`).
 * Nunca daqui: `NODE_OPTIONS` (injeta código), `npm_*`, tokens e credenciais.
 */
export const VARIAVEIS_DO_SISTEMA = [
  'PATH',
  'PATHEXT',
  'SYSTEMROOT',
  'SYSTEMDRIVE',
  'WINDIR',
  'COMSPEC',
  'OS',
  'NUMBER_OF_PROCESSORS',
  'PROCESSOR_ARCHITECTURE',
  'TEMP',
  'TMP',
  'TMPDIR',
  'HOME',
  'USERPROFILE',
  'HOMEDRIVE',
  'HOMEPATH',
  'APPDATA',
  'LOCALAPPDATA',
  'PROGRAMDATA',
  'PROGRAMFILES',
  'USER',
  'USERNAME',
  'LOGNAME',
  'SHELL',
  'LANG',
  'LANGUAGE',
  'LC_ALL',
  'LC_CTYPE',
  'TZ',
  'TERM',
  'COLORTERM',
  'FORCE_COLOR',
  'NO_COLOR',
  'CI',
  'PORT',
  'NODE_EXTRA_CA_CERTS',
] as const

const DO_SITE: ReadonlySet<string> = new Set(VARIAVEIS_DO_SITE)
const DO_SISTEMA: ReadonlySet<string> = new Set(VARIAVEIS_DO_SISTEMA)

/**
 * O ambiente do filho: do terminal, as do sistema e as do site; do arquivo, só as do site, sem sobrescrever o terminal
 * (a mesma precedência do `process.loadEnvFile`). Mais `NEXT_TELEMETRY_DISABLED` e, sem chave pública do Turnstile, a
 * de teste da Cloudflare.
 */
export function ambienteDoNext(herdado: FonteDeEnv, arquivo: FonteDeEnv): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [nome, valor] of Object.entries(herdado)) {
    if (valor !== undefined && (DO_SITE.has(nome) || DO_SISTEMA.has(nome.toUpperCase()))) env[nome] = valor
  }
  for (const nome of VARIAVEIS_DO_SITE) {
    const valor = arquivo[nome]
    if (valor !== undefined && env[nome] === undefined) env[nome] = valor
  }
  env.NEXT_TELEMETRY_DISABLED = '1'
  if ((env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '').trim() === '') env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = SITE_KEY_DE_TESTE
  return env
}

export type Preparo =
  { readonly ok: true; readonly env: NodeJS.ProcessEnv } | { readonly ok: false; readonly mensagem: string }

const falha = (mensagem: string): Preparo => ({ ok: false, mensagem })

/**
 * O tipo do `env` do `spawn`. Os tipos do Next declaram `NODE_ENV` obrigatório em `NodeJS.ProcessEnv`, mas quem o
 * define é o próprio `next` (dev → development; build e start → production): ele não vai daqui para o filho.
 */
function paraOSpawn(env: Record<string, string>): NodeJS.ProcessEnv {
  return env as NodeJS.ProcessEnv
}

/**
 * Lê o arquivo de ambiente (sem carregá-lo no processo do script), monta o ambiente do Next, confere as variáveis dos
 * serviços nele e recusa projeto que não seja o de desenvolvimento (a pilha local do CI, `BALY_MODO=local`, também
 * vale). `comArquivo: false` (o `typegen`): nada do arquivo, que nem é aberto.
 */
export function prepararAmbiente(herdado: FonteDeEnv, raiz: string, comArquivo: boolean): Preparo {
  if (!comArquivo) return { ok: true, env: paraOSpawn(ambienteDoNext(herdado, {})) }
  let caminho: string
  try {
    caminho = arquivoDeAmbiente(raiz, herdado).caminho
  } catch {
    return falha('BALY_ENV_FILE precisa ser um caminho absoluto.')
  }
  let arquivo: FonteDeEnv
  try {
    arquivo = parseEnv(readFileSync(caminho, 'utf8'))
  } catch {
    return falha(
      'Não foi possível ler o arquivo de ambiente: defina BALY_ENV_FILE (caminho absoluto) antes de subir o site.',
    )
  }
  const env = ambienteDoNext(herdado, arquivo)
  let api: ReturnType<typeof carregarEnvApi>
  try {
    api = carregarEnvApi(env)
  } catch (erro) {
    return falha(
      erro instanceof EnvInvalidoError
        ? `variáveis ausentes ou inválidas: ${erro.variaveis.join(', ')}`
        : 'arquivo de ambiente inválido.',
    )
  }
  if (api.modo === 'ligado' && api.ref !== REF_DESENVOLVIMENTO) {
    return falha(
      'ambiente_nao_permitido: este script só sobe o site contra o projeto de desenvolvimento ou a pilha local.',
    )
  }
  return { ok: true, env: paraOSpawn(env) }
}
