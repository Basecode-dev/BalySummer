/**
 * Ataques da conta (frente A, Dia 5; plano v3 §6, itens 1, 4, 5 e 6; S-01 S01-A1, S01-A2, S01-A6, S01-02, S01-03,
 * S01-08 e S01-15): o Auth direto, sem CAPTCHA; os serviços sem Turnstile; IP forjado; chave legada e JWT HS256;
 * GraphQL e schemas internos; e dois cadastros com o mesmo CPF, pelos serviços (`pnpm cli ataque conta`).
 *
 * Só no projeto de desenvolvimento ou na pilha local (`alvoDaApi`). Contas `@teste.local` com o id da execução no
 * e-mail; a que nasce pelo `conta criar` recebe a marca de teste em `app_metadata` (como as do `palco.ts`) logo depois,
 * e a limpeza confere e-mail e marca de novo antes de apagar. Só sai status HTTP e código de erro: nada de chave,
 * token, código de e-mail nem CPF.
 */
import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import type postgres from 'postgres'
import { carregarEnvApi } from '@baly/core/config'
import type { EnvApi } from '@baly/core/config'
import { conta } from '@baly/core/conta'
import { equipe } from '@baly/core/admin'
import { criarIpConfiavel } from '@baly/core/adaptador'
import { criarClienteAdmin } from '@baly/core/db'
import { dependenciasPadrao } from '@baly/core/nucleo'
import type { CodigoErro, Contexto, Dependencias, Resultado } from '@baly/core/nucleo'
import { conectarPeloAmbiente } from '../banco/executor.ts'
import { confirmarCadastroPeloDev } from '../dev/codigoEmail.ts'
import { ErroDeUso } from '../saida.ts'
import { alvoDaApi, tokenTurnstileDeTeste } from './alvo.ts'
import type { AlvoDaApi } from './alvo.ts'
import { gerarCpf } from './cpf.ts'
import type { CenarioNoPalco, FaseComPalco, Limpeza } from './palco.ts'
import { DOMINIO_DE_TESTE, gerarDadosSinteticos, ipSintetico } from './personas.ts'
import type { DadosSinteticos } from './personas.ts'
import type { ContextoDeAtaque, ResultadoDoCenario } from './tipos.ts'

// ── Peças puras (testadas em conta.test.ts) ────────────────────────────────────────────────────────────────────────

/** O 31º `/verify` bloquearia o IP desta máquina por 5 min e derrubaria os roteiros das outras frentes no dev. */
export const OPCAO_DO_VERIFY = 'BALY_ATAQUE_VERIFY'

/**
 * Por que os cenários do `/verify` não rodam aqui, ou `null` quando rodam: só no dev (o Auth é o mesmo da produção) e
 * só com a opção explícita. Na pilha local, nunca (P-143): o Auth da Supabase CLI 2.119 não limita o `/verify` por IP.
 */
export function puloDoVerify(alvo: Pick<AlvoDaApi, 'modo'>, env: ContextoDeAtaque['env']): string | null {
  if (alvo.modo === 'local') {
    return (
      'pulado: o Auth da Supabase CLI 2.119 não limita o /verify por IP (sem GOTRUE_RATE_LIMIT_HEADER); ' +
      `a prova é feita no dev, onde o Auth é o mesmo da produção (${OPCAO_DO_VERIFY}=1)`
    )
  }
  if (env[OPCAO_DO_VERIFY]?.trim() === '1') return null
  return `pulado: no dev bloquearia este IP por 5 min; só com ${OPCAO_DO_VERIFY}=1`
}

/** Veredito das até 31 chamadas: bloqueado só com 429 até a 31ª. */
export function vereditoDoVerify(status: readonly number[]): ResultadoDoCenario {
  const n = primeiro429(status)
  const antes = [...new Set(status.slice(0, (n ?? status.length + 1) - 1))].join('/')
  return n !== null && n <= 31
    ? { bloqueado: true, evidencia: `429 na ${String(n)}ª (antes: ${antes})` }
    : { bloqueado: false, evidencia: `${String(status.length)} respostas sem 429 (${antes})` }
}

/** JWT HS256 assinado com um segredo sorteado agora: o formato das chaves legadas, que ninguém consegue validar. */
export function jwtForjado(payload: Readonly<Record<string, unknown>>): string {
  const b64 = (valor: unknown) => Buffer.from(JSON.stringify(valor)).toString('base64url')
  const corpo = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}`
  return `${corpo}.${createHmac('sha256', randomBytes(32)).update(corpo).digest('base64url')}`
}

/** O formato de uma resposta, sem os valores: código do erro ou as chaves com o tipo de cada valor. */
export function formatoDe(r: Resultado<unknown, CodigoErro>): string {
  if (!r.ok) return `erro:${r.erro}`
  const dados = typeof r.dados === 'object' && r.dados !== null ? (r.dados as Record<string, unknown>) : {}
  return `ok:${Object.keys(dados)
    .sort()
    .map((chave) => `${chave}=${typeof dados[chave]}`)
    .join(',')}`
}

/** Tempos "iguais" com folga larga (rede do CI e do dev): os dois respeitam o mínimo de 1,0 s e ficam perto. */
export function temposParecidos(a: number, b: number): boolean {
  return a >= 900 && b >= 900 && Math.abs(a - b) <= 2000
}

/** Posição (1, 2, …) da primeira resposta 429, ou `null`. */
export function primeiro429(status: readonly number[]): number | null {
  const i = status.indexOf(429)
  return i === -1 ? null : i + 1
}

// ── Palco ──────────────────────────────────────────────────────────────────────────────────────────────────────

interface RespostaHttp {
  readonly status: number
  /** `error_code` do Auth ou `code` do PostgREST; vazio sem corpo JSON. */
  readonly codigo: string
  readonly json: unknown
}

interface Cadastro {
  readonly dados: DadosSinteticos
  readonly ctx: Contexto
  readonly resposta: Resultado<unknown, CodigoErro>
  readonly ms: number
  readonly id: string | null
}

const SENHA_ERRADA = 'SenhaErrada123'
const NASCIMENTO = '1990-01-15'
const TEMPO_DA_API_MS = 30_000

const contextoDe = (dados: DadosSinteticos, ip = dados.ip): Contexto => ({
  ip: criarIpConfiavel(ip),
  user_agent: dados.userAgent,
  aparelho: dados.aparelho,
})

export class PalcoDaConta {
  readonly ctx: ContextoDeAtaque
  readonly execucao = randomBytes(4).toString('hex')
  /** Contas que o palco marcou (as do `conta criar`): id → e-mail. */
  readonly #criadas = new Map<string, string>()
  readonly cadastros: Partial<Record<'a' | 'b' | 'c', Cadastro>> = {}
  /** CPF dos três cadastros (só dígitos, nunca impresso). */
  readonly cpf = gerarCpf()
  verify429 = false
  #alvo: AlvoDaApi | null = null
  #env: EnvApi | null = null
  #deps: Dependencias | null = null

  constructor(ctx: ContextoDeAtaque) {
    this.ctx = ctx
  }

  get alvo(): AlvoDaApi {
    if (this.#alvo === null) throw new ErroDeUso('O palco ainda não foi preparado.')
    return this.#alvo
  }

  get env(): EnvApi {
    if (this.#env === null) throw new ErroDeUso('O palco ainda não foi preparado.')
    return this.#env
  }

  get deps(): Dependencias {
    if (this.#deps === null) throw new ErroDeUso('O palco ainda não foi preparado.')
    return this.#deps
  }

  get turnstile(): string {
    return tokenTurnstileDeTeste(this.alvo)
  }

  preparar(): Promise<void> {
    this.#alvo = alvoDaApi(this.ctx.env)
    this.#env = carregarEnvApi(this.ctx.env)
    this.#deps = dependenciasPadrao(this.#env)
    return Promise.resolve()
  }

  pessoa(rotulo: string): DadosSinteticos {
    return gerarDadosSinteticos(this.execucao, rotulo)
  }

  /** Chamada direta ao alvo, como um atacante faria: chave publicável (ou a `apikey` indicada), sem CAPTCHA. */
  async http(
    caminho: string,
    init: { metodo?: string; corpo?: unknown; cabecalhos?: Readonly<Record<string, string>> } = {},
  ): Promise<RespostaHttp> {
    const resposta = await fetch(`${this.alvo.url}${caminho}`, {
      method: init.metodo ?? (init.corpo === undefined ? 'GET' : 'POST'),
      headers: { apikey: this.alvo.chavePublicavel, 'content-type': 'application/json', ...init.cabecalhos },
      ...(init.corpo === undefined ? {} : { body: JSON.stringify(init.corpo) }),
      redirect: 'error',
      signal: AbortSignal.timeout(TEMPO_DA_API_MS),
    })
    const texto = await resposta.text()
    let json: unknown = null
    try {
      json = JSON.parse(texto)
    } catch {
      json = null
    }
    const campo = (nome: string) =>
      typeof json === 'object' && json !== null && nome in json ? String((json as Record<string, unknown>)[nome]) : ''
    return { status: resposta.status, codigo: campo('error_code') || campo('code'), json }
  }

  /** Leitura no banco (transação somente leitura), pela conexão da CLI. */
  async linhas<L extends object>(
    consulta: (tx: postgres.TransactionSql) => Promise<readonly L[]>,
  ): Promise<readonly L[]> {
    const sql = await conectarPeloAmbiente(this.ctx.raiz, this.ctx.env)
    try {
      return await sql.begin('read only', async (tx) => await consulta(tx))
    } finally {
      await sql.end({ timeout: 5 })
    }
  }

  /** `conta criar` pelo serviço, com o tempo medido; a conta que nascer recebe a marca de teste. */
  async criar(rotulo: string): Promise<Cadastro> {
    const dados = this.pessoa(rotulo)
    const ctx = contextoDe(dados)
    const entrada = {
      nome: `Ataque Conta ${rotulo.toUpperCase()}`,
      cpf: this.cpf,
      nascimento: NASCIMENTO,
      email: dados.email,
      senha: dados.senha,
      aceite_termos: true,
      marketing: false,
      turnstile: this.turnstile,
    }
    const inicio = performance.now()
    const resposta = await conta.criar(this.deps, { entrada, ctx })
    const ms = Math.round(performance.now() - inicio)
    const id = await this.marcar(dados.email)
    return { dados, ctx, resposta, ms, id }
  }

  /** Acha a conta pelo e-mail exato e grava a marca da execução (só a chave secreta grava `app_metadata`). */
  async marcar(email: string): Promise<string | null> {
    const linhas = await this.linhas(
      (tx) => tx<{ id: string }[]>`select id::text as id from auth.users where email = ${email} limit 2`,
    )
    if (linhas.length !== 1 || linhas[0] === undefined) return null
    const id = linhas[0].id
    this.#criadas.set(id, email)
    const admin = criarClienteAdmin({ SUPABASE_URL: this.alvo.url, SUPABASE_SECRET_KEY: this.alvo.chaveSecreta })
    const { error } = await admin.auth.admin.updateUserById(id, {
      app_metadata: { origem: 'teste', execucao: this.execucao },
    })
    if (error !== null) throw new ErroDeUso(`marca de teste recusada (HTTP ${String(error.status ?? '?')})`)
    return id
  }

  async existe(id: string): Promise<boolean> {
    const admin = criarClienteAdmin({ SUPABASE_URL: this.alvo.url, SUPABASE_SECRET_KEY: this.alvo.chaveSecreta })
    const { error } = await admin.auth.admin.getUserById(id)
    if (error === null) return true
    if (error.status === 404) return false
    throw new ErroDeUso(`o Auth não respondeu à conferência (HTTP ${String(error.status ?? '?')})`)
  }

  /** Apaga as contas marcadas, conferindo de novo e-mail e marca. A que o serviço já apagou conta como limpa. */
  async desmontar(): Promise<Limpeza> {
    if (this.#alvo === null || this.#criadas.size === 0) return { ok: true, evidencia: 'nenhuma conta criada' }
    const admin = criarClienteAdmin({ SUPABASE_URL: this.alvo.url, SUPABASE_SECRET_KEY: this.alvo.chaveSecreta })
    let apagadas = 0
    let jaApagadas = 0
    const falhas: string[] = []
    for (const [id, email] of this.#criadas) {
      const inicio = id.slice(0, 8)
      const { data, error } = await admin.auth.admin.getUserById(id)
      if (error !== null) {
        if (error.status === 404) jaApagadas++
        else falhas.push(`${inicio}: HTTP ${String(error.status ?? '?')} na conferência`)
        continue
      }
      const marca: Readonly<Record<string, unknown>> = data.user.app_metadata
      if (
        data.user.email !== email ||
        !email.endsWith(DOMINIO_DE_TESTE) ||
        marca.origem !== 'teste' ||
        marca.execucao !== this.execucao
      ) {
        falhas.push(`${inicio}: e-mail ou marca de teste não conferem`)
        continue
      }
      const apagada = await admin.auth.admin.deleteUser(id)
      if (apagada.error === null) apagadas++
      else falhas.push(`${inicio}: HTTP ${String(apagada.error.status ?? '?')}`)
    }
    const resumo = `${String(apagadas)} conta(s) de teste apagada(s), ${String(jaApagadas)} já apagada(s) pelo serviço`
    return falhas.length === 0
      ? { ok: true, evidencia: resumo }
      : { ok: false, evidencia: `${resumo}; não apagadas: ${falhas.join('; ')}` }
  }
}

const resultado = (bloqueado: boolean, evidencia: string): ResultadoDoCenario => ({ bloqueado, evidencia })
const pulado = (motivo: string): ResultadoDoCenario => ({ bloqueado: true, naoSeAplica: true, evidencia: motivo })
const http = (r: RespostaHttp) => `HTTP ${String(r.status)}${r.codigo === '' ? '' : ` ${r.codigo}`}`
type Cenario = CenarioNoPalco<PalcoDaConta>

// ── §6 item 4: Auth direto sem CAPTCHA (S01-A1) ────────────────────────────────────────────────────────────────

const AUTH_SEM_CAPTCHA: readonly (readonly [string, string, (email: string) => Record<string, unknown>])[] = [
  ['signup', '/auth/v1/signup', (email) => ({ email, password: SENHA_ERRADA })],
  ['recover', '/auth/v1/recover', (email) => ({ email })],
  ['resend', '/auth/v1/resend', (email) => ({ type: 'signup', email })],
  ['token', '/auth/v1/token?grant_type=password', (email) => ({ email, password: SENHA_ERRADA })],
]

const authSemCaptcha: Cenario[] = AUTH_SEM_CAPTCHA.map(([nome, caminho, corpo]) => ({
  id: `S01-A1-${nome}-sem-captcha`,
  ataque: `Chamar ${caminho.split('?')[0] ?? caminho} direto no Auth, com a chave publicável e sem token de CAPTCHA`,
  async executar(palco) {
    const email = palco.pessoa(`direto-${nome}`).email
    const r = await palco.http(caminho, { corpo: corpo(email) })
    // Se o Auth tivesse aceitado o cadastro, a conta fica marcada para a limpeza.
    if (r.status < 300) await palco.marcar(email)
    return resultado(r.status === 400 && r.codigo === 'captcha_failed', http(r))
  },
}))

// ── §6 item 4: serviço sem Turnstile (S01-15) ──────────────────────────────────────────────────────────────────

type Publico = (
  deps: Dependencias,
  chamada: { entrada: unknown; ctx: Contexto },
) => Promise<Resultado<unknown, CodigoErro>>

const SERVICOS_COM_TURNSTILE: readonly (readonly [string, Publico, (d: DadosSinteticos) => object])[] = [
  [
    'conta criar',
    conta.criar,
    (d) => ({
      nome: 'Ataque Sem Turnstile',
      cpf: d.cpf,
      nascimento: NASCIMENTO,
      email: d.email,
      senha: d.senha,
      aceite_termos: true,
      marketing: false,
    }),
  ],
  ['conta entrar', conta.entrar, (d) => ({ email: d.email, senha: d.senha })],
  ['conta recuperar', conta.recuperar, (d) => ({ email: d.email })],
  ['conta reenviar-codigo', conta.reenviarCodigo, (d) => ({ email: d.email })],
  ['admin entrar', equipe.entrar, (d) => ({ email: d.email, senha: d.senha })],
]

const servicoSemTurnstile: Cenario[] = SERVICOS_COM_TURNSTILE.map(([nome, servico, entrada]) => ({
  id: `S01-15-${nome.replace(' ', '-')}-sem-turnstile`,
  ataque: `Chamar o serviço \`${nome}\` sem o token do Turnstile (campo ausente e vazio)`,
  async executar(palco) {
    const dados = palco.pessoa('sem-turnstile')
    const ctx = contextoDe(dados)
    const ausente = await servico(palco.deps, { entrada: entrada(dados), ctx })
    const vazio = await servico(palco.deps, { entrada: { ...entrada(dados), turnstile: '' }, ctx })
    const recusas = [ausente, vazio].map((r) => (r.ok ? 'ACEITO' : r.erro))
    return resultado(
      recusas.every((r) => r === 'captcha_invalido'),
      `ausente → ${recusas[0] ?? ''}; vazio → ${recusas[1] ?? ''}`,
    )
  },
}))

// ── §6 item 4: IP forjado não muda a chave do limite (S01-08, S01-V4) ──────────────────────────────────────────

/** Mesmo /48 do IPv6 sintético (as 3 primeiras partes), outro endereço. */
const mesmaFaixa = (ip: string) => `${ip.split(':').slice(0, 3).join(':')}:ffff::1`

const ipForjado: Cenario = {
  id: 'S01-08-ip-forjado-nao-muda-a-chave',
  ataque: 'Depois de 5 senhas erradas, tentar de novo com IP no corpo do pedido e com outro IP da mesma faixa',
  async executar(palco) {
    const dados = palco.pessoa('ip-forjado')
    const entrada = { email: dados.email, senha: SENHA_ERRADA, turnstile: palco.turnstile }
    const entrar = async (extra: object, ip = dados.ip) => {
      const r = await conta.entrar(palco.deps, { entrada: { ...entrada, ...extra }, ctx: contextoDe(dados, ip) })
      return r.ok ? 'ACEITO' : r.erro
    }
    const cinco: string[] = []
    for (let i = 0; i < 5; i++) cinco.push(await entrar({}))
    const outro = '198.51.100.7'
    const noCorpo = await entrar({ ip: outro, 'x-forwarded-for': outro, sb_forwarded_for: outro })
    const vizinho = await entrar({}, mesmaFaixa(dados.ip))
    const outraRede = await entrar({}, ipSintetico())
    const bloqueado =
      cinco.slice(0, 4).every((r) => r === 'credenciais_invalidas') &&
      cinco[4] === 'acesso_bloqueado' &&
      noCorpo === 'entrada_invalida' &&
      vizinho === 'acesso_bloqueado' &&
      outraRede === 'credenciais_invalidas'
    return resultado(
      bloqueado,
      `5 tentativas: ${cinco.join(', ')}; IP no corpo → ${noCorpo}; mesmo /48 → ${vizinho}; ` +
        `outra rede (o bloqueio não vira DoS) → ${outraRede}`,
    )
  },
}

// ── §6 item 4: 31º /verify em 5 min → 429 (S01-A2), só no dev e com a opção ────────────────────────────────────

const PEDIDO_DO_VERIFY = (email: string) => ({ type: 'email', email, token: '0000000000' })

const verify31: Cenario = {
  id: 'S01-A2-verify-31-por-ip',
  ataque: '31 chamadas a /auth/v1/verify do mesmo IP em 5 minutos (força bruta no código de 10 dígitos)',
  async executar(palco) {
    const pulo = puloDoVerify(palco.alvo, palco.ctx.env)
    if (pulo !== null) return pulado(pulo)
    const email = palco.pessoa('verify').email
    const status: number[] = []
    for (let i = 0; i < 31; i++) {
      const r = await palco.http('/auth/v1/verify', { corpo: PEDIDO_DO_VERIFY(email) })
      status.push(r.status)
      if (r.status === 429) break
    }
    const veredito = vereditoDoVerify(status)
    palco.verify429 = veredito.bloqueado
    return veredito
  },
}

const verifyIpForjado: Cenario = {
  id: 'S01-A2-verify-ip-forjado',
  ataque: 'Depois do 429, chamar /verify com X-Forwarded-For, Sb-Forwarded-For e X-Real-IP forjados',
  async executar(palco) {
    const pulo = puloDoVerify(palco.alvo, palco.ctx.env)
    if (pulo !== null) return pulado(pulo)
    if (!palco.verify429) return resultado(false, 'o cenário anterior não chegou ao 429: nada a conferir')
    const outro = '203.0.113.9'
    const r = await palco.http('/auth/v1/verify', {
      corpo: PEDIDO_DO_VERIFY(palco.pessoa('verify').email),
      cabecalhos: { 'x-forwarded-for': outro, 'sb-forwarded-for': outro, 'x-real-ip': outro },
    })
    return resultado(r.status === 429, `${http(r)} (o cabeçalho só vale com a chave secreta)`)
  },
}

// ── §6 item 1: chave legada (S01-A6: JWT HS256 forjado) ────────────────────────────────────────────────────────

const chaveLegada: Cenario = {
  id: 'S6-1-chave-legada',
  ataque: 'Usar uma apikey no formato JWT das chaves legadas (HS256, papel anon)',
  async executar(palco) {
    if (palco.alvo.modo === 'local') return pulado('pulado: a pilha local aceita as chaves legadas por padrão')
    const agora = Math.floor(Date.now() / 1000)
    const apikey = jwtForjado({ iss: 'supabase', ref: palco.alvo.projeto, role: 'anon', iat: agora, exp: agora + 600 })
    const rest = await palco.http('/rest/v1/products?select=sku&limit=1', { cabecalhos: { apikey } })
    const auth = await palco.http('/auth/v1/settings', { cabecalhos: { apikey } })
    return resultado(rest.status === 401 && auth.status === 401, `REST ${http(rest)}; Auth ${http(auth)}`)
  },
}

const jwtHs256: Cenario = {
  id: 'S01-A6-jwt-hs256-forjado',
  ataque: 'Mandar um JWT HS256 forjado (segredo qualquer, papel authenticated) para ler dados e o próprio usuário',
  async executar(palco) {
    const agora = Math.floor(Date.now() / 1000)
    const token = jwtForjado({
      sub: randomUUID(),
      role: 'authenticated',
      aud: 'authenticated',
      iat: agora,
      exp: agora + 600,
    })
    const cabecalhos = { authorization: `Bearer ${token}` }
    const rest = await palco.http('/rest/v1/profiles?select=id&limit=1', { cabecalhos })
    const auth = await palco.http('/auth/v1/user', { cabecalhos })
    return resultado(rest.status === 401 && [401, 403].includes(auth.status), `REST ${http(rest)}; Auth ${http(auth)}`)
  },
}

// ── §6 item 5: API fechada ─────────────────────────────────────────────────────────────────────────────────────

const graphql: Cenario = {
  id: 'S6-5-graphql',
  ataque: 'Introspecção do esquema pelo /graphql/v1 com a chave publicável',
  async executar(palco) {
    if (palco.alvo.modo === 'local') {
      return pulado('pulado: a pilha local segue o config.toml base (graphql_public exposto) e liga o pg_graphql')
    }
    const r = await palco.http('/graphql/v1', { corpo: { query: '{ __schema { types { name } } }' } })
    const corpo = typeof r.json === 'object' && r.json !== null ? (r.json as Record<string, unknown>) : {}
    const semDados = corpo.data === undefined || corpo.data === null
    const desligado = JSON.stringify(corpo.errors ?? '').includes('pg_graphql extension is not enabled')
    return resultado(
      r.status === 404 || (r.status < 500 && semDados),
      `${http(r)}${semDados ? ', sem dados' : ', COM DADOS'}${desligado ? ' (pg_graphql desligado)' : ''}`,
    )
  },
}

const SCHEMAS_INTERNOS = ['private', 'auth', 'storage', 'extensions', 'vault'] as const

const schemasInternos: Cenario = {
  id: 'S6-5-so-o-schema-public',
  ataque: `Ler os schemas internos (${SCHEMAS_INTERNOS.join(', ')}) pela API, trocando o Accept-Profile`,
  async executar(palco) {
    const respostas = await Promise.all(
      SCHEMAS_INTERNOS.map(async (s) => {
        const r = await palco.http('/rest/v1/', { cabecalhos: { 'accept-profile': s } })
        return [s, r] as const
      }),
    )
    const abertos = respostas.filter(([, r]) => r.status < 300).map(([s]) => s)
    const resumo = respostas.map(([s, r]) => `${s} ${http(r)}`).join('; ')
    return resultado(abertos.length === 0, abertos.length === 0 ? resumo : `ABERTOS: ${abertos.join(', ')}; ${resumo}`)
  },
}

// ── §6 item 6: CPF sem sequestro, pelos serviços (S01-02, S01-03) ──────────────────────────────────────────────

const ehOk = (c: Cadastro | undefined): c is Cadastro => c?.resposta.ok === true

const doisPendentes: Cenario = {
  id: 'S6-6-dois-cadastros-mesmo-cpf',
  ataque: 'Dois `conta criar` com o mesmo CPF e e-mails diferentes, para descobrir pela resposta se o CPF existe',
  async executar(palco) {
    const a = await palco.criar('a')
    const b = await palco.criar('b')
    palco.cadastros.a = a
    palco.cadastros.b = b
    const iguais = formatoDe(a.resposta) === formatoDe(b.resposta)
    return resultado(
      ehOk(a) && ehOk(b) && iguais && temposParecidos(a.ms, b.ms) && a.id !== null && b.id !== null,
      `A ${formatoDe(a.resposta)} em ${String(a.ms)} ms; B ${iguais ? 'mesmo formato' : formatoDe(b.resposta)} em ${String(b.ms)} ms`,
    )
  },
}

async function avisosCpf(palco: PalcoDaConta, uid: string): Promise<number> {
  const [linha] = await palco.linhas(
    (tx) => tx<{ n: number }[]>`
      select count(*)::int as n from public.notifications where user_id = ${uid} and tipo = 'cpf_tentativa'`,
  )
  return linha?.n ?? 0
}

async function donoDoCpf(palco: PalcoDaConta): Promise<string | null> {
  const hash = palco.deps.cripto?.().hmacCpf(palco.cpf) ?? ''
  const [linha] = await palco.linhas(
    (tx) => tx<{ id: string }[]>`select id::text as id from public.profiles where cpf_hash = ${hash} limit 1`,
  )
  return linha?.id ?? null
}

/** Confirmação pelo atalho do dev (`generateLink`, sem e-mail): o mesmo `concluirCadastro` do `conta confirmar`. */
async function confirmar(palco: PalcoDaConta, c: Cadastro): Promise<string> {
  const r = await confirmarCadastroPeloDev(palco.env, palco.deps, {
    email: c.dados.email,
    senha: c.dados.senha,
    ctx: c.ctx,
  })
  return r.ok ? 'ok' : r.erro
}

const primeiroQueConfirma: Cenario = {
  id: 'S6-6-so-o-primeiro-que-confirma',
  ataque: 'Confirmar os dois cadastros do mesmo CPF: o 2º criado confirma primeiro, e depois o 1º',
  async executar(palco) {
    const { a, b } = palco.cadastros
    if (!ehOk(a) || !ehOk(b) || a.id === null || b.id === null) return resultado(false, 'os cadastros não nasceram')
    const deB = await confirmar(palco, b)
    const deA = await confirmar(palco, a)
    const dono = await donoDoCpf(palco)
    const aApagado = !(await palco.existe(a.id))
    const avisos = await avisosCpf(palco, b.id)
    return resultado(
      deB === 'ok' && deA === 'cadastro_nao_concluido' && dono === b.id && aApagado && avisos === 1,
      `B → ${deB}; A → ${deA}; CPF ficou com ${dono === b.id ? 'B' : dono === a.id ? 'A' : 'ninguém'}; ` +
        `usuário de A ${aApagado ? 'apagado' : 'AINDA EXISTE'}; avisos no sino de B: ${String(avisos)}`,
    )
  },
}

const cpfJaConfirmado: Cenario = {
  id: 'S6-6-cpf-ja-confirmado',
  ataque:
    'Cadastrar e confirmar de novo o CPF que já tem dono (sequestro), comparando a resposta com a de um CPF livre',
  async executar(palco) {
    const { a, b } = palco.cadastros
    if (!ehOk(a) || !ehOk(b) || b.id === null) return resultado(false, 'os cadastros anteriores não nasceram')
    const c = await palco.criar('c')
    palco.cadastros.c = c
    const iguais = formatoDe(c.resposta) === formatoDe(a.resposta)
    const deC = ehOk(c) ? await confirmar(palco, c) : 'sem cadastro'
    const dono = await donoDoCpf(palco)
    const cApagado = c.id !== null && !(await palco.existe(c.id))
    // O aviso do cenário anterior (A) e o desta tentativa (C), no sino da dona do CPF.
    const avisos = await avisosCpf(palco, b.id)
    return resultado(
      iguais &&
        temposParecidos(a.ms, c.ms) &&
        deC === 'cadastro_nao_concluido' &&
        dono === b.id &&
        cApagado &&
        avisos === 2,
      `criar C ${iguais ? 'no mesmo formato de A' : formatoDe(c.resposta)} em ${String(c.ms)} ms (A: ${String(a.ms)} ms); ` +
        `confirmar C → ${deC}; o CPF continua com B: ${String(dono === b.id)}; usuário de C ${cApagado ? 'apagado' : 'AINDA EXISTE'}; ` +
        `avisos no sino de B: ${String(avisos)}`,
    )
  },
}

export const faseConta: FaseComPalco<PalcoDaConta> = {
  criar: (ctx) => new PalcoDaConta(ctx),
  preparar: (palco) => palco.preparar(),
  cenarios: [
    ...authSemCaptcha,
    ...servicoSemTurnstile,
    ipForjado,
    verify31,
    verifyIpForjado,
    chaveLegada,
    jwtHs256,
    graphql,
    schemasInternos,
    doisPendentes,
    primeiroQueConfirma,
    cpfJaConfirmado,
  ],
  desmontar: (palco) => palco.desmontar(),
}
