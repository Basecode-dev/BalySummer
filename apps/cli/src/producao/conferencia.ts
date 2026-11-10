/**
 * Conferência só de leitura da produção, depois do `db push` e do `config push` (workflow de produção): o banco está
 * nas migrações do repositório, sem o schema `tests` (P-122) e com as invariantes da D34 que o pgTAP prova no CI; o
 * Auth está como o `config.toml` declara mais o que o arquivo não cobre (encaminhamento de IP e senha vazada). Nada
 * aqui grava, e a saída nunca traz segredo, e-mail ou conteúdo de configuração sensível: só nomes e números.
 */
import { HOSTS_SMTP_DO_GOOGLE, lerConfigSmtp, lerProvedorDoSmtp, SMTP_HOST_RESEND } from '@baly/core/config'
import type { FonteDeEnv, ProvedorDoSmtp } from '@baly/core/config'
import { mascararEmail } from '@baly/core/cripto'
import type { Sql } from '../banco/executor.ts'
import { versoesAplicadas } from '../banco/executor.ts'
import { ErroDeUso } from '../saida.ts'
import type { AlvoDaProducao } from './alvo.ts'
import { EMAILS_POR_HORA, MODELOS_DE_EMAIL } from './constantes.ts'

export { EMAILS_POR_HORA }

export interface Achado {
  readonly item: string
  readonly ok: boolean
  readonly detalhe: string
}

export const API_DE_GESTAO = 'https://api.supabase.com/v1/projects'

/** Token de gestão da Supabase (`sbp_…`), só do environment `producao`. A mensagem nunca traz o valor. */
export function tokenDeGestao(token: string | undefined): string {
  if (!/^sbp_\S{10,}$/.test(token ?? ''))
    throw new ErroDeUso('SUPABASE_ACCESS_TOKEN ausente no environment de produção.')
  return token ?? ''
}

function ehObjeto(valor: unknown): valor is Readonly<Record<string, unknown>> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor)
}

// ── Banco ─────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface DadosDoBanco {
  readonly aplicadas: readonly string[]
  readonly schemaTests: boolean
  /** Funções de public/private que usam `auth.uid()`, `auth.jwt()`, `auth.role()`, `auth.email()` ou as claims. */
  readonly comAuthDoUsuario: readonly string[]
  readonly definerSemSearchPath: readonly string[]
  readonly tabelasSemRls: readonly string[]
}

/** O mesmo padrão do `000_invariantes.test.sql` (com a chave secreta, essas funções devolvem nulo). */
const AUTH_DO_USUARIO = String.raw`auth"?\s*\.\s*"?(uid|jwt|role|email)"?\s*\(`
const CLAIMS = String.raw`request\.jwt`

export async function lerDadosDoBanco(sql: Sql): Promise<DadosDoBanco> {
  const aplicadas = await versoesAplicadas(sql)
  return sql.begin('read only', async (tx) => {
    const [tests] = await tx<{ existe: boolean }[]>`select to_regnamespace('tests') is not null as existe`
    const comAuth = await tx<{ nome: string }[]>`
      select p.pronamespace::regnamespace::text || '.' || p.proname as nome
        from pg_proc p
       where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
         and (p.prosrc ~* ${AUTH_DO_USUARIO} or p.prosrc ~* ${CLAIMS})
       order by 1`
    const semSearchPath = await tx<{ nome: string }[]>`
      select p.pronamespace::regnamespace::text || '.' || p.proname as nome
        from pg_proc p
       where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
         and p.prosecdef
         and not coalesce(p.proconfig, '{}') @> array['search_path=""']
       order by 1`
    const semRls = await tx<{ nome: string }[]>`
      select c.relnamespace::regnamespace::text || '.' || c.relname as nome
        from pg_class c
       where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace)
         and c.relkind in ('r', 'p')
         and not c.relrowsecurity
       order by 1`
    return {
      aplicadas,
      schemaTests: tests?.existe === true,
      comAuthDoUsuario: comAuth.map((l) => l.nome),
      definerSemSearchPath: semSearchPath.map((l) => l.nome),
      tabelasSemRls: semRls.map((l) => l.nome),
    }
  })
}

function lista(nomes: readonly string[]): string {
  return nomes.length <= 5 ? nomes.join(', ') : `${nomes.slice(0, 5).join(', ')} e mais ${String(nomes.length - 5)}`
}

/** `locais`: as versões de `supabase/migrations` (prefixo de 14 dígitos de cada arquivo). */
export function avaliarBanco(dados: DadosDoBanco, locais: readonly string[]): Achado[] {
  const faltam = locais.filter((v) => !dados.aplicadas.includes(v))
  const sobram = dados.aplicadas.filter((v) => !locais.includes(v))
  const migracoes =
    faltam.length === 0 && sobram.length === 0
      ? `${String(locais.length)} aplicadas, iguais às do repositório`
      : [
          faltam.length > 0 ? `faltam ${lista(faltam)}` : '',
          sobram.length > 0 ? `aplicadas fora do repositório: ${lista(sobram)}` : '',
        ]
          .filter((parte) => parte !== '')
          .join('; ')
  const vazia = (nomes: readonly string[], certo: string) => (nomes.length === 0 ? certo : lista(nomes))
  return [
    {
      item: 'banco.migracoes',
      ok: faltam.length === 0 && sobram.length === 0 && locais.length > 0,
      detalhe: migracoes,
    },
    {
      item: 'banco.schema_tests',
      ok: !dados.schemaTests,
      detalhe: dados.schemaTests ? 'o schema tests existe (P-122): rode o passo "producao ajustar"' : 'ausente',
    },
    {
      item: 'banco.auth_do_usuario',
      ok: dados.comAuthDoUsuario.length === 0,
      detalhe: vazia(dados.comAuthDoUsuario, 'nenhuma função usa auth.uid(), auth.jwt() nem as claims'),
    },
    {
      item: 'banco.search_path',
      ok: dados.definerSemSearchPath.length === 0,
      detalhe: vazia(dados.definerSemSearchPath, 'toda função security definer fixa search_path vazio'),
    },
    {
      item: 'banco.rls',
      ok: dados.tabelasSemRls.length === 0,
      detalhe: vazia(dados.tabelasSemRls, 'toda tabela de public e private tem RLS'),
    },
  ]
}

// ── Auth (Management API, só leitura) ───────────────────────────────────────────────────────────────────────────

export async function lerAuth(alvo: AlvoDaProducao, token: string, buscar: typeof fetch = fetch) {
  const resposta = await buscar(`${API_DE_GESTAO}/${alvo.ref}/config/auth`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  })
  if (!resposta.ok) {
    throw new ErroDeUso(`A Management API recusou a leitura do Auth (HTTP ${String(resposta.status)}).`)
  }
  const corpo: unknown = await resposta.json()
  if (!ehObjeto(corpo)) throw new ErroDeUso('Resposta inesperada da Management API.')
  return corpo
}

/** Descreve só valores que podem sair no registro: booleano, número e texto curto de campos não sensíveis. */
function valor(v: unknown): string {
  if (v === undefined) return 'ausente'
  if (v === null) return 'nulo'
  if (typeof v === 'boolean' || typeof v === 'number') return String(v)
  return typeof v === 'string' ? `"${v.slice(0, 60)}"` : typeof v
}

/** O servidor SMTP que a produção deve ter (09/11): o do serviço escolhido em `SMTP_PROVEDOR`. */
export interface SmtpEsperado {
  readonly provedor: ProvedorDoSmtp
  readonly host: string
}

const RESEND: SmtpEsperado = { provedor: 'resend', host: SMTP_HOST_RESEND }

/**
 * Lê só as variáveis (sem segredo): `SMTP_PROVEDOR` e `SMTP_HOST_GOOGLE`. `null` quando a escolha está fora do
 * formato: a conferência acusa, em vez de cobrar o servidor errado.
 */
export function smtpEsperado(env: FonteDeEnv): SmtpEsperado | null {
  const escolha = lerProvedorDoSmtp(env)
  if (!escolha.ok) return null
  if (escolha.provedor === 'resend') return RESEND
  const host = HOSTS_SMTP_DO_GOOGLE.find((h) => h === env.SMTP_HOST_GOOGLE)
  return host === undefined ? null : { provedor: 'google', host }
}

/**
 * `producao smtp` (09/11): antes do `config diff` e do `config push`, confere as variáveis do serviço escolhido (o
 * workflow monta o SMTP com elas). Diz o serviço, o servidor e o remetente mascarado; nunca a senha.
 */
export function conferirSmtpEscolhido(env: FonteDeEnv): Achado {
  const lida = lerConfigSmtp(env)
  if (lida.estado === 'ok') {
    const { provedor, host, remetente } = lida.config
    return {
      item: 'smtp.escolhido',
      ok: true,
      detalhe: `${provedor} · ${host} · remetente ${mascararEmail(remetente)}`,
    }
  }
  const detalhe =
    lida.estado === 'ausente'
      ? 'nenhuma variável do SMTP (SMTP_PROVEDOR e as do serviço escolhido)'
      : `fora do formato ou faltando: ${lida.variaveis.join(', ')}`
  return { item: 'smtp.escolhido', ok: false, detalhe }
}

export function avaliarAuth(config: Readonly<Record<string, unknown>>, smtp: SmtpEsperado | null = RESEND): Achado[] {
  const igual = (item: string, campo: string, esperado: boolean | number | string): Achado => ({
    item,
    ok: config[campo] === esperado,
    detalhe: `${campo} = ${valor(config[campo])} (esperado ${String(esperado)})`,
  })
  const site = config.site_url
  const remetente = config.smtp_admin_email
  const porta = config.smtp_port
  const achados: Achado[] = [
    igual('auth.codigo_10_digitos', 'mailer_otp_length', 10),
    igual('auth.codigo_10_minutos', 'mailer_otp_exp', 600),
    igual('auth.confirmacao_de_email', 'mailer_autoconfirm', false),
    igual('auth.cadastro_por_email', 'external_email_enabled', true),
    igual('auth.sem_anonimo', 'external_anonymous_users_enabled', false),
    igual('auth.captcha', 'security_captcha_enabled', true),
    igual('auth.captcha_turnstile', 'security_captcha_provider', 'turnstile'),
    igual('auth.encaminhamento_de_ip', 'security_sb_forwarded_for_enabled', true),
    igual('auth.senha_vazada', 'password_hibp_enabled', true),
    igual('auth.senha_minima', 'password_min_length', 8),
    igual('auth.totp_cadastro', 'mfa_totp_enroll_enabled', true),
    igual('auth.totp_verificacao', 'mfa_totp_verify_enabled', true),
    {
      item: 'auth.sem_hook_de_email',
      ok: config.hook_send_email_enabled !== true,
      detalhe: `hook_send_email_enabled = ${valor(config.hook_send_email_enabled)} (o hook que descarta e-mails é só do dev)`,
    },
    {
      item: 'auth.smtp_servidor',
      ok: smtp !== null && config.smtp_host === smtp.host,
      detalhe:
        smtp === null
          ? 'SMTP_PROVEDOR ou SMTP_HOST_GOOGLE fora do formato'
          : `smtp_host = ${valor(config.smtp_host)} (esperado ${smtp.host}, ${smtp.provedor})`,
    },
    {
      item: 'auth.smtp_porta',
      ok: String(porta) === '587',
      detalhe: `smtp_port = ${valor(porta)} (esperado 587)`,
    },
    {
      item: 'auth.smtp_remetente',
      ok: typeof remetente === 'string' && remetente.includes('@'),
      detalhe: typeof remetente === 'string' && remetente.includes('@') ? 'definido' : 'ausente',
    },
    igual('auth.emails_por_hora', 'rate_limit_email_sent', EMAILS_POR_HORA),
    {
      item: 'auth.site',
      ok: typeof site === 'string' && site.startsWith('https://') && !site.includes('localhost'),
      detalhe: `site_url = ${valor(site)} (esperado https://…)`,
    },
  ]
  for (const modelo of Object.keys(MODELOS_DE_EMAIL)) {
    const conteudo = config[`mailer_templates_${modelo}_content`]
    const assunto = config[`mailer_subjects_${modelo}`]
    const certo =
      typeof conteudo === 'string' &&
      conteudo.includes('{{ .Token }}') &&
      !conteudo.includes('ConfirmationURL') &&
      typeof assunto === 'string' &&
      assunto.includes('Baly Energia Boa Sempre Volta')
    achados.push({
      item: `auth.modelo_${modelo}`,
      ok: certo,
      detalhe: certo ? 'em português, só com o código' : 'ausente ou diferente do supabase/templates',
    })
  }
  return achados
}
