/**
 * O `supabase/config.toml` base vale para a produção (projeto novo, alterado só pelo CI, D37). Este teste falha se a
 * base ligar um hook de e-mail, se o hook que descarta e-mails aparecer fora do projeto de desenvolvimento ou se
 * algum segredo vier literal (plano de 7 dias §6, item 13). Também trava o Auth no alvo do `spike-auth.md`, para um
 * `config push` nunca desfazer a confirmação de e-mail, o TOTP ou o código de 10 dígitos.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'
import { EMAILS_POR_HORA, MARCADOR_DO_REF_DE_PRODUCAO, MODELOS_DE_EMAIL } from '../apps/cli/src/producao/constantes.ts'

/** Projeto de desenvolvimento (BalySummer): o único onde o hook que descarta e-mails pode ficar ligado. */
const PROJETO_DEV = 'secupwrdwffdslkfnkja'
const URI_DESCARTE = 'pg-functions://postgres/private/descartar_email'

type Primitivo = string | number | boolean
type Valor = Primitivo | readonly Primitivo[]

function semComentario(linha: string): string {
  let emTexto = false
  for (let i = 0; i < linha.length; i++) {
    const c = linha[i]
    if (emTexto && c === '\\') i++
    else if (c === '"') emTexto = !emTexto
    else if (c === '#' && !emTexto) return linha.slice(0, i)
  }
  return linha
}

function ehPrimitivo(valor: unknown): valor is Primitivo {
  return typeof valor === 'string' || typeof valor === 'number' || typeof valor === 'boolean'
}

function lerValor(texto: string, onde: string): Valor {
  if (texto === 'true') return true
  if (texto === 'false') return false
  if (/^-?\d+$/.test(texto)) return Number(texto)
  if (texto.startsWith('"') || texto.startsWith('[')) {
    const lido = JSON.parse(texto) as unknown
    if (ehPrimitivo(lido)) return lido
    if (Array.isArray(lido) && lido.every(ehPrimitivo)) return lido
  }
  throw new Error(`${onde}: valor que o leitor do teste não entende`)
}

/**
 * Leitor mínimo de TOML para o config.toml da Supabase CLI: tabelas `[a.b]` e `chave = valor` com texto, número,
 * booleano ou lista numa linha só. Devolve as chaves completas (`auth.email.otp_length`). Recusa o que não entende,
 * para o teste nunca passar por engano.
 */
export function lerToml(texto: string): Map<string, Valor> {
  const valores = new Map<string, Valor>()
  let tabela = ''
  for (const [indice, bruta] of texto.split(/\r?\n/).entries()) {
    const linha = semComentario(bruta).trim()
    if (linha === '') continue
    const onde = `linha ${String(indice + 1)}`
    const cabecalho = /^\[([A-Za-z0-9_.-]+)\]$/.exec(linha)
    if (cabecalho?.[1] !== undefined) {
      tabela = cabecalho[1]
      continue
    }
    const par = /^([A-Za-z0-9_-]+)\s*=\s*(.+)$/.exec(linha)
    const chave = par?.[1]
    const valor = par?.[2]
    if (chave === undefined || valor === undefined) throw new Error(`${onde}: linha que o leitor do teste não entende`)
    const completa = tabela === '' ? chave : `${tabela}.${chave}`
    if (valores.has(completa)) throw new Error(`${onde}: chave repetida (${completa})`)
    valores.set(completa, lerValor(valor.trim(), onde))
  }
  return valores
}

/** Campos que guardam segredo (os campos `encrypted:` da documentação da CLI, mais os de SMTP e S3). */
const CAMPO_SECRETO =
  /(?:^|\.)(?:secret|pass|password|auth_token|api_key|access_key|secret_key|root_key|jwt_secret|publishable_key|api_secret)$|\.secrets\.|(?:^|\.)vault\./
/** Valores com cara de credencial: chaves da Supabase, JWT e segredos do Turnstile (inclusive os de teste). */
const CARA_DE_CREDENCIAL = /sb_secret_|sb_publishable_|eyJ[A-Za-z0-9_-]{10,}\.|^0x4[A-Za-z0-9_-]{16,}$|^[0-9]x0{16,}/
const DE_AMBIENTE = /^env\([A-Z][A-Z0-9_]*\)$/

/** Tudo o que estiver errado na configuração, uma frase por problema. */
export function problemas(valores: ReadonlyMap<string, Valor>): string[] {
  const achados: string[] = []
  for (const [chave, valor] of valores) {
    const textos = typeof valor === 'string' ? [valor] : Array.isArray(valor) ? valor.map(String) : []
    if (CAMPO_SECRETO.test(chave) && typeof valor === 'string' && valor !== '' && !DE_AMBIENTE.test(valor)) {
      achados.push(`${chave}: segredo literal (use env(...))`)
    }
    if (textos.some((t) => CARA_DE_CREDENCIAL.test(t))) achados.push(`${chave}: valor com cara de credencial`)

    const hookNaBase = /^auth\.hook\.([a-z_]+)\.enabled$/.exec(chave)
    if (hookNaBase !== null && valor === true) achados.push(`${chave}: hook ligado na configuração base`)

    const hookNoRemoto = /^remotes\.([^.]+)\.auth\.hook\.send_email\.enabled$/.exec(chave)
    if (
      hookNoRemoto?.[1] !== undefined &&
      valor === true &&
      valores.get(`remotes.${hookNoRemoto[1]}.project_id`) !== PROJETO_DEV
    ) {
      achados.push(`${chave}: hook de e-mail ligado fora do projeto de desenvolvimento`)
    }
    if (textos.some((t) => t.includes('descartar_email'))) {
      const remoto = /^remotes\.([^.]+)\./.exec(chave)?.[1]
      if (remoto === undefined || valores.get(`remotes.${remoto}.project_id`) !== PROJETO_DEV) {
        achados.push(`${chave}: o hook que descarta e-mails só pode estar em [remotes] do projeto de desenvolvimento`)
      }
    }
  }
  return achados
}

/** Alvo do `specs/dia-0/spike-auth.md` ("Configuração do Auth: atual × alvo"), na configuração base. */
const AUTH_ALVO: readonly (readonly [string, Valor])[] = [
  ['auth.email.otp_length', 10],
  ['auth.email.otp_expiry', 600],
  ['auth.email.enable_confirmations', true],
  ['auth.email.secure_password_change', true],
  ['auth.email.max_frequency', '60s'],
  ['auth.minimum_password_length', 8],
  ['auth.password_requirements', 'letters_digits'],
  ['auth.mfa.totp.enroll_enabled', true],
  ['auth.mfa.totp.verify_enabled', true],
  ['auth.captcha.enabled', true],
  ['auth.captcha.provider', 'turnstile'],
  ['auth.enable_anonymous_sign_ins', false],
  ['auth.passkey.enabled', false],
  ['auth.web3.solana.enabled', false],
  // 08/11, decisão do responsável: limites por IP mais altos desde a abertura (operadoras móveis dividem o IP, CGNAT).
  ['auth.rate_limit.token_verifications', 100],
  ['auth.rate_limit.sign_in_sign_ups', 100],
  ['auth.rate_limit.token_refresh', 300],
]

const TEXTO = readFileSync(resolve(import.meta.dirname, 'config.toml'), 'utf8')

describe('supabase/config.toml', () => {
  test('a base não liga hook de e-mail e não traz segredo literal', () => {
    expect(problemas(lerToml(TEXTO))).toEqual([])
  })

  test('o Auth da base está no alvo do spike-auth (o config push não desfaz nada)', () => {
    const valores = lerToml(TEXTO)
    for (const [chave, esperado] of AUTH_ALVO) expect(valores.get(chave), chave).toEqual(esperado)
    expect(valores.get('auth.captcha.secret')).toMatch(DE_AMBIENTE)
  })

  test('o hook que descarta e-mails fica só no remoto do desenvolvimento', () => {
    const valores = lerToml(TEXTO)
    expect(valores.get('remotes.dev.project_id')).toBe(PROJETO_DEV)
    expect(valores.get('remotes.dev.auth.hook.send_email.enabled')).toBe(true)
    expect(valores.get('remotes.dev.auth.hook.send_email.uri')).toBe(URI_DESCARTE)
    expect([...valores.keys()].filter((k) => k.startsWith('auth.hook.'))).toEqual([])
  })

  test('buckets das fotos do cupom: privados, 3 MB e só JPEG (S-03; os mesmos da migração cupom_v2)', () => {
    const valores = lerToml(TEXTO)
    for (const bucket of ['cupons-upload', 'cupons']) {
      expect(valores.get(`storage.buckets.${bucket}.public`), bucket).toBe(false)
      expect(valores.get(`storage.buckets.${bucket}.file_size_limit`), bucket).toBe('3MiB')
      expect(valores.get(`storage.buckets.${bucket}.allowed_mime_types`), bucket).toEqual(['image/jpeg'])
    }
    expect([...valores.keys()].filter((k) => k.startsWith('storage.buckets.')).length).toBe(6)
  })

  test('API fechada (§6, item 5): só o schema public, sem GraphQL, Realtime nem S3', () => {
    const valores = lerToml(TEXTO)
    expect(valores.get('api.schemas')).toEqual(['public'])
    expect(valores.get('api.extra_search_path')).not.toContain('private')
    expect(valores.get('realtime.enabled')).toBe(false)
    expect(valores.get('storage.s3_protocol.enabled')).toBe(false)
    // Nenhum remoto reabre o que a base fecha.
    expect(
      [...valores.keys()].filter((k) => /^remotes\.[^.]+\.(api\.|realtime\.|storage\.s3_protocol\.)/.test(k)),
    ).toEqual([])
  })

  test('SMTP declarado na base e desligado (pilha local e dev sem e-mail real); servidor e conta por variável', () => {
    const valores = lerToml(TEXTO)
    expect(valores.get('auth.email.smtp.enabled')).toBe(false)
    expect(valores.get('auth.email.smtp.port')).toBe(587)
    // 09/11: o servidor também vem do workflow, que monta o SMTP do serviço escolhido (Google ou Resend).
    for (const campo of ['host', 'user', 'pass', 'admin_email', 'sender_name']) {
      expect(valores.get(`auth.email.smtp.${campo}`), campo).toMatch(DE_AMBIENTE)
    }
    // Só a produção liga o SMTP; o dev nunca.
    const ligados = [...valores].filter(([k, v]) => k.endsWith('auth.email.smtp.enabled') && v === true)
    expect(ligados.map(([k]) => k)).toEqual(['remotes.producao.auth.email.smtp.enabled'])
  })

  test('e-mails por hora: 3.000 na produção (08/11, decisão do responsável) e 100 no dev, que o push não muda', () => {
    const valores = lerToml(TEXTO)
    expect(EMAILS_POR_HORA).toBe(3000)
    expect(valores.get('auth.rate_limit.email_sent')).toBe(EMAILS_POR_HORA)
    expect(valores.get('remotes.dev.auth.rate_limit.email_sent')).toBe(100)
    // A Resend aceita 10 envios por segundo por equipe, também pelo SMTP: os códigos do Auth e o job do resgate (até
    // 20 a cada 5 minutos) cabem com folga. O teto do mês do plano é a P-214.
    expect(EMAILS_POR_HORA + 240).toBeLessThan(10 * 3600)
  })

  test('[remotes.producao]: marcador no project_id, site e segredos por variável, sem redirecionamento extra', () => {
    const valores = lerToml(TEXTO)
    expect(valores.get('remotes.producao.project_id')).toBe(MARCADOR_DO_REF_DE_PRODUCAO)
    expect(MARCADOR_DO_REF_DE_PRODUCAO).toMatch(/^[a-z]{20}$/)
    expect(valores.get('remotes.producao.auth.site_url')).toBe('env(BALY_SITE_URL)')
    expect(valores.get('auth.additional_redirect_urls')).toEqual([])
    // O bloco da produção só liga o SMTP e define o site: o resto vem da base, igual ao que o CI testa.
    expect([...valores.keys()].filter((k) => k.startsWith('remotes.producao.')).sort()).toEqual([
      'remotes.producao.auth.email.smtp.enabled',
      'remotes.producao.auth.site_url',
      'remotes.producao.project_id',
    ])
    expect(valores.get('auth.captcha.secret')).toBe('env(TURNSTILE_SECRET_KEY)')
  })

  test('os modelos de e-mail em português estão declarados, com assunto e arquivo', () => {
    const valores = lerToml(TEXTO)
    const declarados = [...valores.keys()]
      .map((k) => /^auth\.email\.template\.([a-z_]+)\.content_path$/.exec(k)?.[1])
      .filter((nome) => nome !== undefined)
    expect(declarados.sort()).toEqual(Object.keys(MODELOS_DE_EMAIL).sort())
    for (const [nome, arquivo] of Object.entries(MODELOS_DE_EMAIL)) {
      expect(valores.get(`auth.email.template.${nome}.content_path`), nome).toBe(`./supabase/templates/${arquivo}`)
      expect(valores.get(`auth.email.template.${nome}.subject`), nome).toMatch(/· Baly Energia Boa Sempre Volta$/)
    }
  })

  // As conferências acima só valem se acusarem os problemas: cada caso abaixo estraga uma cópia do arquivo.
  test('acusa o hook de e-mail ligado na base', () => {
    const estragado = `${TEXTO}\n[auth.hook.send_email]\nenabled = true\nuri = "${URI_DESCARTE}"\n`
    expect(problemas(lerToml(estragado))).toEqual([
      'auth.hook.send_email.enabled: hook ligado na configuração base',
      'auth.hook.send_email.uri: o hook que descarta e-mails só pode estar em [remotes] do projeto de desenvolvimento',
    ])
  })

  test('acusa o hook de e-mail num remoto que não é o de desenvolvimento', () => {
    const estragado = TEXTO.replace(`project_id = "${PROJETO_DEV}"`, 'project_id = "abcdefghijklmnopqrst"')
    expect(problemas(lerToml(estragado))).toEqual([
      'remotes.dev.auth.hook.send_email.enabled: hook de e-mail ligado fora do projeto de desenvolvimento',
      'remotes.dev.auth.hook.send_email.uri: o hook que descarta e-mails só pode estar em [remotes] do projeto de desenvolvimento',
    ])
  })

  test('acusa segredo literal, inclusive a chave de teste do Turnstile', () => {
    const estragado = TEXTO.replace(
      'secret = "env(TURNSTILE_SECRET_KEY)"',
      'secret = "1x0000000000000000000000000000000AA"',
    )
    expect(problemas(lerToml(estragado))).toEqual([
      'auth.captcha.secret: segredo literal (use env(...))',
      'auth.captcha.secret: valor com cara de credencial',
    ])
  })

  test('acusa credencial fora dos campos de segredo', () => {
    const estragado = TEXTO.replace('site_url = "http://localhost:3000"', 'site_url = "sb_secret_abc123"')
    expect(problemas(lerToml(estragado))).toEqual(['auth.site_url: valor com cara de credencial'])
  })

  test('o leitor recusa o que não entende, em vez de ignorar', () => {
    expect(() => lerToml('[auth]\nhook = { enabled = true }\n')).toThrow('linha 2')
    expect(() => lerToml('[auth]\nenabled = true\nenabled = false\n')).toThrow('chave repetida')
  })
})
