/**
 * Palco dos ataques que passam pela API e pelos serviços (P-083: cenários S03, S04 e S05 que a frente U rodou em
 * scripts descartáveis, agora repetidos pelo CI): participantes de teste com sessão real (Auth do alvo) e perfil, os
 * serviços do cupom com as dependências reais, a API REST e o PUT na URL assinada. Montado uma vez por fase e
 * desmontado sempre no fim.
 *
 * Só no projeto de desenvolvimento ou na pilha local (`alvoDaApi` recusa o resto). Contas `@teste.local` com a marca
 * da execução; o perfil é gravado pela conexão do dono do banco, como nos outros ataques. Conta com cupom ou foto fica
 * no dev, marcada como teste (P-076): só as outras são apagadas, conferindo e-mail e marca de novo.
 */
import { createHash, randomUUID } from 'node:crypto'
import { carregarEnvApi } from '@baly/core/config'
import type { EnvApi } from '@baly/core/config'
import { criarArmazemDeFotos, criarServicosDoCupom } from '@baly/core/cupom'
import type { ServicosDoCupom } from '@baly/core/cupom'
import { criarAuthSessao, criarDbAdmin } from '@baly/core/db'
import { criarIpConfiavel } from '@baly/core/adaptador'
import { dependenciasPadrao, hashesDoContextoPadrao } from '@baly/core/nucleo'
import type { Contexto, Dependencias } from '@baly/core/nucleo'
import { conectarPeloAmbiente } from '../banco/executor.ts'
import type { Sql } from '../banco/executor.ts'
import { enviarArquivo, fotoSinteticaVariada } from '../comandos/cupomArquivo.ts'
import type { EnvioDoArquivo, TipoDeArquivo } from '../comandos/cupomArquivo.ts'
import { registrosPeloBanco } from '../dev/contaDeTeste.ts'
import { ErroDeUso } from '../saida.ts'
import { alvoDaApi } from './alvo.ts'
import type { AlvoDaApi } from './alvo.ts'
import { DOMINIO_DE_TESTE, gerarDadosSinteticos, provedorSupabase } from './personas.ts'
import type { DadosSinteticos, ProvedorDeContas } from './personas.ts'
import { dependenciasObservadas, detalhesDosInesperados, RegistrosDoServico } from './registros.ts'
import type { ContextoDeAtaque, ResultadoDoCenario } from './tipos.ts'

// ── Fase com palco: preparo e limpeza em volta dos cenários ─────────────────────────────────────────────────────────

export interface Limpeza {
  readonly ok: boolean
  readonly evidencia: string
}

export interface CenarioNoPalco<P> {
  readonly id: string
  readonly ataque: string
  executar(palco: P): Promise<ResultadoDoCenario>
}

export interface FaseComPalco<P> {
  /** Sem I/O: o palco vazio, que registra o que for criando (a limpeza apaga só isso). */
  criar(ctx: ContextoDeAtaque): P
  preparar(palco: P): Promise<void>
  readonly cenarios: readonly CenarioNoPalco<P>[]
  /** Roda sempre, mesmo com o preparo pela metade. Nunca lança. */
  desmontar(palco: P): Promise<Limpeza>
}

export interface CenarioExecutado extends ResultadoDoCenario {
  readonly id: string
  readonly ataque: string
}

export interface ExecucaoDaFase {
  readonly executados: readonly CenarioExecutado[]
  readonly limpeza: Limpeza
}

const motivoSeguro = (erro: unknown) => (erro instanceof ErroDeUso ? erro.message : 'erro inesperado')

/** Preparo e cenários, um por vez. Nunca lança: se o preparo falhar, nenhum cenário conta como bloqueado. */
async function executarNoPalco<P>(fase: FaseComPalco<P>, palco: P): Promise<CenarioExecutado[]> {
  try {
    await fase.preparar(palco)
  } catch (erro) {
    const evidencia = `preparo do palco falhou (${motivoSeguro(erro)}): o ataque não foi tentado`
    return fase.cenarios.map((c) => ({ id: c.id, ataque: c.ataque, bloqueado: false, evidencia }))
  }
  const executados: CenarioExecutado[] = []
  for (const cenario of fase.cenarios) {
    let resultado: ResultadoDoCenario
    try {
      resultado = await cenario.executar(palco)
    } catch (erro) {
      resultado = { bloqueado: false, evidencia: `o cenário falhou antes de concluir (${motivoSeguro(erro)})` }
    }
    executados.push({ id: cenario.id, ataque: cenario.ataque, ...resultado })
  }
  return executados
}

/** Monta o palco, roda os cenários e desmonta sempre (inclusive com o preparo pela metade). */
export async function rodarFaseComPalco<P>(fase: FaseComPalco<P>, ctx: ContextoDeAtaque): Promise<ExecucaoDaFase> {
  const palco = fase.criar(ctx)
  const executados = await executarNoPalco(fase, palco)
  let limpeza: Limpeza
  try {
    limpeza = await fase.desmontar(palco)
  } catch (erro) {
    limpeza = { ok: false, evidencia: `a limpeza falhou (${motivoSeguro(erro)})` }
  }
  return { executados, limpeza }
}

// ── Palco dos participantes ─────────────────────────────────────────────────────────────────────────────────────────

export interface Participante {
  readonly rotulo: string
  readonly uid: string
  readonly sid: string
  readonly token: string
  readonly ctx: Contexto
}

export interface RespostaRest {
  readonly status: number
  /** `code` do PostgREST ou `statusCode` do Storage; vazio sem corpo JSON. */
  readonly codigo: string
  readonly json: unknown
}

/** Token de teste do Turnstile, que o segredo de teste do dev e da pilha local aceita (P-047). */
const TURNSTILE_DE_TESTE = { turnstile: 'XXXX.DUMMY.TOKEN.XXXX' }
const TEMPO_DA_API_MS = 30_000

/** CPF fictício do perfil de teste: o HMAC real nunca é de ninguém, então serve o SHA-256 do id da conta. */
export const cpfHashDeTeste = (id: string) => createHash('sha256').update(id).digest('hex')

interface ContaCriada {
  readonly id: string
  readonly email: string
}

export class PalcoDeParticipantes {
  readonly ctx: ContextoDeAtaque
  readonly execucao = randomUUID().slice(0, 8)
  /** O que o `servico()` registrou em cada resposta das chamadas do palco (P-154). */
  readonly registros = new RegistrosDoServico()
  readonly #criadas: ContaCriada[] = []
  readonly #participantes = new Map<string, Participante>()
  readonly #senhas = new Map<string, string>()
  #alvo: AlvoDaApi | null = null
  #env: EnvApi | null = null
  #deps: Dependencias | null = null
  #cupom: ServicosDoCupom | null = null
  #provedor: ProvedorDeContas | null = null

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

  get cupom(): ServicosDoCupom {
    if (this.#cupom === null) throw new ErroDeUso('O palco ainda não foi preparado.')
    return this.#cupom
  }

  /** Alvo, serviços e participantes com sessão real e perfil de teste. */
  async preparar(rotulos: readonly string[]): Promise<void> {
    this.#alvo = alvoDaApi(this.ctx.env)
    const env = carregarEnvApi(this.ctx.env)
    this.#env = env
    // O `falhou` nas opções: o contador do limite registra o SQLSTATE do `rate_hit_srv` por ele (P-154).
    this.#deps = dependenciasObservadas(this.registros, (falhou) => dependenciasPadrao(env, { falhou }))
    this.#cupom = criarServicosDoCupom({
      fotos: criarArmazemDeFotos(criarDbAdmin(this.#env).storage),
      hashes: hashesDoContextoPadrao(),
    })
    this.#provedor = provedorSupabase(this.#alvo)
    for (const rotulo of rotulos) await this.adicionarParticipante(rotulo)
  }

  /** Participante novo, com perfil de teste. `aparelho` repete o de outra persona (conta ligada, S-06). */
  async adicionarParticipante(rotulo: string, aparelho?: string): Promise<Participante> {
    const { id, dados } = await this.novaConta(rotulo)
    // O CPF sintético cifrado de verdade (como o `conta confirmar` grava): a moderação o decifra e mascara.
    const cripto = this.deps.cripto?.()
    if (cripto === undefined) throw new ErroDeUso('As dependências não trazem a cifra do CPF.')
    const cpfEnc = cripto.cifrar(dados.cpf, `profiles.cpf_enc:${id}`)
    await this.noBanco(
      (sql) => sql`
        insert into public.profiles (id, nome, cpf_hash, cpf_enc, nascimento, telefone_enc, origem)
        values (${id}, ${`[teste] Ataque ${rotulo}`}, ${cpfHashDeTeste(id)}, ${cpfEnc}, '1990-01-15', null, 'teste')`,
    )
    const participante = await this.entrar(rotulo, id, dados, aparelho)
    this.#participantes.set(rotulo, participante)
    return participante
  }

  /** Conta nova pela API de administração, registrada para a limpeza antes de qualquer outro passo. */
  protected async novaConta(rotulo: string): Promise<{ readonly id: string; readonly dados: DadosSinteticos }> {
    const provedor = this.#provedor
    if (provedor === null) throw new ErroDeUso('O palco ainda não foi preparado.')
    const dados = gerarDadosSinteticos(this.execucao, rotulo)
    const id = await provedor.criar(dados.email, dados.senha, { origem: 'teste', execucao: this.execucao })
    this.#criadas.push({ id, email: dados.email })
    this.#senhas.set(id, dados.senha)
    return { id, dados }
  }

  /**
   * Sessão real pelo Auth do servidor, como o `conta entrar`: chave secreta e o IP sintético da persona no
   * `Sb-Forwarded-For` (o limite de entradas por IP do Auth vale por persona, não por esta máquina). O JWT passa pela
   * mesma `getClaims` dos serviços.
   */
  protected async entrar(rotulo: string, id: string, dados: DadosSinteticos, aparelho?: string): Promise<Participante> {
    const ip = criarIpConfiavel(dados.ip)
    const { data, error } = await criarAuthSessao(this.env, ip).signInWithPassword({
      email: dados.email,
      password: dados.senha,
    })
    if (error !== null) {
      throw new ErroDeUso(`${rotulo} não entrou (HTTP ${String(error.status ?? '?')}, ${error.code ?? 'sem código'}).`)
    }
    const verificada = await this.deps.verificarSessao(data.session.access_token)
    if (!verificada.ok || verificada.dados.user_id !== id) {
      throw new ErroDeUso(`A sessão de ${rotulo} não é da conta de teste criada.`)
    }
    return {
      rotulo,
      uid: id,
      sid: verificada.dados.session_id,
      token: data.session.access_token,
      ctx: { ip, user_agent: dados.userAgent, aparelho: aparelho ?? dados.aparelho },
    }
  }

  /** O e-mail da persona, só para entrar pelo serviço (`conta entrar`). Nunca sai na evidência. */
  emailDe(p: Participante): string {
    const conta = this.#criadas.find((c) => c.id === p.uid)
    if (conta === undefined) throw new ErroDeUso(`E-mail de ${p.rotulo} desconhecido.`)
    return conta.email
  }

  /** A senha da persona, só para a reautenticação (`conta endereco definir`, S-09). Nunca sai na evidência. */
  senhaDe(p: Participante): string {
    const senha = this.#senhas.get(p.uid)
    if (senha === undefined) throw new ErroDeUso(`Senha de ${p.rotulo} desconhecida.`)
    return senha
  }

  /** Conexão do dono do banco (dados de teste do palco), aberta e fechada a cada uso. */
  async noBanco<T>(consulta: (sql: Sql) => Promise<T>, conexoes = 1): Promise<T> {
    const sql = await conectarPeloAmbiente(this.ctx.raiz, this.ctx.env, conexoes)
    try {
      return await consulta(sql)
    } finally {
      await sql.end({ timeout: 5 })
    }
  }

  participante(rotulo: string): Participante {
    const p = this.#participantes.get(rotulo)
    if (p === undefined) throw new ErroDeUso(`Participante ${rotulo} não preparado.`)
    return p
  }

  /** Chamada direta à API (PostgREST ou Storage), com a chave publicável e, se houver, o JWT do participante. */
  async rest(
    caminho: string,
    token: string | null,
    init: { metodo?: string; corpo?: unknown; cabecalhos?: Readonly<Record<string, string>> } = {},
  ): Promise<RespostaRest> {
    const corpo = init.corpo
    const pedido: RequestInit = {
      method: init.metodo ?? (corpo === undefined ? 'GET' : 'POST'),
      headers: {
        apikey: this.alvo.chavePublicavel,
        'content-type': 'application/json',
        ...(token === null ? {} : { authorization: `Bearer ${token}` }),
        ...init.cabecalhos,
      },
      redirect: 'error',
      signal: AbortSignal.timeout(TEMPO_DA_API_MS),
    }
    if (corpo !== undefined) pedido.body = corpo instanceof Uint8Array ? corpo : JSON.stringify(corpo)
    const resposta = await fetch(`${this.alvo.url}${caminho}`, pedido)
    const texto = await resposta.text()
    let json: unknown = null
    try {
      json = JSON.parse(texto)
    } catch {
      json = null
    }
    const campo = (nome: string) =>
      typeof json === 'object' && json !== null && nome in json ? String((json as Record<string, unknown>)[nome]) : ''
    return { status: resposta.status, codigo: campo('code') || campo('statusCode'), json }
  }

  /**
   * Para a evidência das fases que contam códigos: o detalhe que o serviço registrou em cada resposta com código fora
   * de `esperados` (vazio quando não há nenhum). Só funciona com respostas das chamadas observadas pelo palco.
   */
  inesperados(respostas: readonly { readonly ok: boolean; readonly erro?: string }[], esperados: readonly string[]) {
    const texto = detalhesDosInesperados(respostas, esperados, (r) => this.registros.de(r))
    return texto === '' ? '' : `; ${texto}`
  }

  async pedirUrl(p: Participante): Promise<{ readonly foto_id: string; readonly url_upload: string }> {
    const r = await this.registros.observar(() =>
      this.cupom.pedirUpload(this.deps, { entrada: TURNSTILE_DE_TESTE, token: p.token, ctx: p.ctx }),
    )
    if (!r.ok) throw new ErroDeUso(`cupom url recusado: ${r.erro}`)
    return { foto_id: r.dados.foto_id, url_upload: r.dados.url_upload }
  }

  put(url: string, bytes: Uint8Array, tipo: TipoDeArquivo = 'image/jpeg'): Promise<EnvioDoArquivo> {
    return enviarArquivo(url, bytes, { origem: this.alvo.url, apikey: this.alvo.chavePublicavel, tipo })
  }

  processar(p: Participante, foto_id: string) {
    return this.registros.observar(() =>
      this.cupom.processarFoto(this.deps, { entrada: { foto_id }, token: p.token, ctx: p.ctx }),
    )
  }

  /** URL → PUT → processar: o `foto_id` pronto para o envio. */
  async fotoPronta(p: Participante): Promise<string> {
    const u = await this.pedirUrl(p)
    const e = await this.put(u.url_upload, fotoSinteticaVariada())
    if (!e.enviado) throw new ErroDeUso(`PUT da foto recusado (HTTP ${String(e.status_http)})`)
    const r = await this.processar(p, u.foto_id)
    if (!r.ok) throw new ErroDeUso(`cupom processar recusado: ${r.erro}`)
    return u.foto_id
  }

  /**
   * Apaga as contas criadas por este palco, conferindo de novo e-mail e marca; a conta com cupom ou foto fica (P-076).
   * Nunca lança: o que sobrar vem na evidência, pelo início do id.
   */
  async desmontar(): Promise<Limpeza> {
    const provedor = this.#provedor
    if (provedor === null || this.#criadas.length === 0) return { ok: true, evidencia: 'nenhuma conta criada' }
    const registros = registrosPeloBanco(this.ctx.raiz, this.ctx.env)
    let apagadas = 0
    let mantidas = 0
    const falhas: string[] = []
    for (const { id, email } of this.#criadas) {
      const inicio = id.slice(0, 8)
      try {
        const atual = await provedor.conta(id)
        const marca =
          typeof atual.marca === 'object' && atual.marca !== null ? (atual.marca as Record<string, unknown>) : {}
        if (
          atual.email !== email ||
          !email.endsWith(DOMINIO_DE_TESTE) ||
          marca.origem !== 'teste' ||
          marca.execucao !== this.execucao
        ) {
          falhas.push(`${inicio}: e-mail ou marca de teste não conferem`)
          continue
        }
        if (await registros.temCupomOuFoto(id)) {
          mantidas++
          continue
        }
        await provedor.apagar(id)
        apagadas++
      } catch (erro) {
        falhas.push(`${inicio}: ${motivoSeguro(erro)}`)
      }
    }
    const resumo = `${String(apagadas)} conta(s) de teste apagada(s), ${String(mantidas)} mantida(s) no dev com cupom ou foto (P-076)`
    return falhas.length === 0
      ? { ok: true, evidencia: resumo }
      : { ok: false, evidencia: `${resumo}; não apagadas: ${falhas.join('; ')}` }
  }
}
