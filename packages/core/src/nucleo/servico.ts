import type { z } from 'zod'
import type { Cripto } from '../cripto/index.ts'
import type { Sinais } from '../cripto/sinais.ts'
import type { AuthSessao, MfaDoUsuario } from '../db/authSessao.ts'
import type { RespostaSql } from '../db/dbAdmin.ts'
import type { DbUsuario } from '../db/dbUsuario.ts'
import type { TransporteDeEmail } from '../email/envio.ts'
import { CODIGOS_SO_EQUIPE, ehCodigoComum, falha, ok } from './erros.ts'
import type { CodigoErro, Falha, Ok, Resultado } from './erros.ts'
import type { IpConfiavel } from './ip.ts'
import { codigoDoErroSql, codigoDoMotivoSql, detalheDoBanco, falhaPassageiraDoBanco } from './mapaSql.ts'
import type { SobrescritaSql } from './mapaSql.ts'
import { ehCodigoErro } from './mensagens.ts'
import type { SessaoVerificada, VerificadorDeSessao } from './sessao.ts'
import type { AcaoTurnstile, VerificadorTurnstile } from './turnstile.ts'

/**
 * O pipeline de todo serviço (plano v3 §5; CONTRATO-TELAS §1.1):
 *
 *   Zod → Turnstile → SessaoVerificada → papel → limite → registro de acesso → função SQL → erro mapeado → Zod
 *
 * Cada etapa que recusa devolve o código do contrato e não chama a seguinte. O serviço não sabe se quem chama é a
 * CLI ou a tela: o adaptador entrega a entrada crua, o access token (do cookie ou da sessão da CLI) e o contexto.
 */

/** Criado só pelo adaptador (Next ou CLI). `aparelho`: o ID do cookie próprio; o serviço guarda só o HMAC dele. */
export interface Contexto {
  readonly ip: IpConfiavel
  readonly user_agent: string
  readonly aparelho: string | null
}

export type Papel = 'auditor' | 'logistica' | 'gestao' | 'leitura'

/** Um contador do limite: `uso` vira prefixo da chave e `valor` (e-mail, faixa de IP…) entra só como HMAC. */
export interface PedidoDeLimite {
  readonly uso: string
  readonly valor: string
  readonly maximo: number
  readonly janela_s: number
}

export type EtapaDoServico = 'entrada' | 'turnstile' | 'sessao' | 'papel' | 'limite' | 'acesso' | 'execucao' | 'saida'

/** Registro de falha sem dado pessoal: nome da exceção, SQLSTATE ou código, nunca `message`, `details` ou `hint`. */
export interface RegistroDeFalha {
  readonly servico: string
  readonly etapa: EtapaDoServico
  readonly detalhe: string
}

/**
 * Resultado do registro de acesso (Marco Civil, `log_access_srv`): `true` = gravado; `false` = falhou (a ação é
 * recusada com `tente_novamente`); `'sessao_encerrada'` = o banco não reconhece mais a sessão (sair, troca de senha),
 * e a ação é recusada com `sessao_encerrada`, para a tela mandar ao login (P-148). A string é verdadeira num `if`:
 * quem lê este valor trata `'sessao_encerrada'` antes, ou compara com `true`.
 */
export type RegistroDeAcesso = boolean | 'sessao_encerrada'

export interface Dependencias {
  readonly verificarSessao: VerificadorDeSessao
  readonly turnstile: VerificadorTurnstile
  /** `private.papel` no banco: papel ativo, sessão ≤ 8 h, `aal2` e TOTP recente (S-02). */
  readonly conferirPapel: (sessao: SessaoVerificada, papeis: readonly Papel[]) => Promise<Resultado<null>>
  readonly consumirLimite: (pedidos: readonly PedidoDeLimite[]) => Promise<Resultado<null>>
  /** Marco Civil (`log_access_srv`); ver `RegistroDeAcesso`. */
  readonly registrarAcesso: (sessao: SessaoVerificada, ctx: Contexto, rota: string) => Promise<RegistroDeAcesso>
  readonly sql: { rpc(funcao: string, args: Readonly<Record<string, unknown>>): Promise<RespostaSql> }
  readonly auth: (ip: IpConfiavel) => AuthSessao
  /** MFA do Auth em nome do dono do token (S-02). Ausente: quem precisa falha fechado. */
  readonly mfa?: (ip: IpConfiavel, token: string) => MfaDoUsuario
  readonly dbUsuario: (token: string) => DbUsuario
  readonly falhou?: (registro: RegistroDeFalha) => void
  /** Cifra e HMAC do CPF (`APP_ENCRYPTION_KEY`, `CPF_HMAC_PEPPER`). Ausente: quem precisa falha fechado. */
  readonly cripto?: () => Cripto
  /** HMAC dos contadores e sinais (`SIGNALS_HMAC_KEY`), lido na hora. Ausente ou sem a chave: falha fechado. */
  readonly sinais?: () => Sinais
  /**
   * URL pública da foto do brinde (bucket `premios`), montada com o `SUPABASE_URL` do servidor a partir do caminho que
   * o banco devolve. Ausente: as leituras saem sem foto (`imagem_url: null`), nunca com erro.
   */
  readonly urlDaImagemDoPremio?: (caminho: string) => string | null
  /**
   * S-10: transporte de e-mail para o que sai direto do serviço, fora da fila (o e-mail da exclusão LGPD, que precisa
   * sair antes de o e-mail da conta ser trocado no Auth). Uma fábrica: um transporte novo por chamada, que o serviço
   * fecha depois de usar. Ausente ou `null` (CLI, dev, SMTP não configurado): o serviço não envia, sem erro.
   */
  readonly email?: () => TransporteDeEmail | null
}

export interface OpcoesDaChamada {
  /** Nome do parâmetro do usuário na função: `p_user_id` (padrão) ou `p_actor` (funções da equipe). */
  readonly ator?: 'p_user_id' | 'p_actor'
  readonly sobrescrita?: SobrescritaSql
  /**
   * S-23: o código quando a função ainda não existe no banco (o site sobe antes do `aplicar` da migração: PostgREST
   * `PGRST202`, Postgres `42883`), no lugar de `erro_interno`. Fica registrado do mesmo jeito.
   */
  readonly seAusente?: CodigoErro
}

/**
 * Resultado de uma função SQL. Na recusa devolvida (`{ok:false, motivo}`), `motivo` traz o código cru do banco
 * (validado como snake_case) para o serviço decidir o que fazer; ele nunca sai na resposta (o `normalizar` remonta a
 * falha só com `erro`, `campos` e `aguarde_s`).
 */
export type ResultadoSql = Ok<unknown> | (Falha<CodigoErro> & { readonly motivo?: string })

/** Chama funções `service_role` com `p_user_id` (ou `p_actor`) e `p_session_id` da sessão verificada (D34). */
export interface ChamadorSql {
  chamar(funcao: string, args?: Readonly<Record<string, unknown>>, opcoes?: OpcoesDaChamada): Promise<ResultadoSql>
}

export interface AjudaComSessao {
  readonly sessao: SessaoVerificada
  readonly ctx: Contexto
  readonly sql: ChamadorSql
  /**
   * Funções sem sessão (exceção declarada da D34), só as que o serviço listou em `semSessao` (ex.: o bloqueio do
   * login na reautenticação do resgate). Não declarada → lança, e o `servico()` responde `erro_interno`.
   */
  readonly semSessao: ChamadorSemSessao<FuncaoSemSessao>
  /** Auth com o `Sb-Forwarded-For` do contexto. */
  auth(): AuthSessao
  /** Leitura com RLS pelo token desta chamada. */
  dbUsuario(): DbUsuario
  /** MFA do Auth em nome do dono do token desta chamada (enroll, challenge, verify; S-02). */
  mfa(): MfaDoUsuario
  /**
   * Verifica um token que o Auth acabou de devolver (ex.: o `aal2` do verify do TOTP) pela mesma `getClaims` de
   * qualquer outro. A ajuda continua com a sessão desta chamada.
   */
  verificar(token: string): ReturnType<VerificadorDeSessao>
  /** Encerra no Auth a sessão desta chamada (`local`) ou todas as da conta (`global`). Falso se o Auth recusou. */
  encerrar(escopo: 'local' | 'global'): Promise<boolean>
  /**
   * Marco Civil, para quem registra no meio da execução (ex.: entrar, com a sessão que o Auth acabou de criar). Falso
   * = falhou ou a sessão já não vale: recuse a ação.
   */
  registrarAcesso(rota: string): Promise<boolean>
  cripto(): Cripto
  sinais(): Sinais
  /** URL pública da foto do brinde pelo caminho que o banco devolveu; `null` sem caminho ou sem a dependência. */
  urlDaImagemDoPremio(caminho: string | null | undefined): string | null
  /** S-10: o transporte de e-mail das dependências; `null` sem ele (não envia, sem erro). Fechar depois de usar. */
  email(): TransporteDeEmail | null
  /** Registro de falha sem dado pessoal (código do Auth, motivo do banco), para o `falhou` do adaptador. */
  registrar(detalhe: string): void
}

/**
 * Exceções declaradas da D34 (DECISOES-DIA-0 §2, S-01): funções `service_role` **sem sessão**, cada uma com
 * conferências próprias e listada na matriz do `000_invariantes` (`sem_sessao_declaradas`). Nome novo só junto com a
 * linha da matriz.
 */
export const FUNCOES_SEM_SESSAO = [
  'cpf_impedido_srv',
  'signup_pending_save',
  'signup_pending_status',
  'signup_pending_expired',
  'rate_hit_srv',
  'login_check_srv',
  'login_fail_srv',
  'login_alerta_srv',
  'limpar_contadores_srv',
  // job `limpar-fotos` (frente U; funções da frente B do Dia 4)
  'storage_cleanup_candidates',
  'storage_cleanup_done',
] as const
export type FuncaoSemSessao = (typeof FUNCOES_SEM_SESSAO)[number]

export interface ChamadorSemSessao<F extends FuncaoSemSessao> {
  chamar(
    funcao: F,
    args?: Readonly<Record<string, unknown>>,
    opcoes?: Omit<OpcoesDaChamada, 'ator'>,
  ): Promise<ResultadoSql>
}

export interface AjudaPublica<F extends FuncaoSemSessao> {
  readonly ctx: Contexto
  readonly sql: ChamadorSemSessao<F>
  auth(): AuthSessao
  cripto(): Cripto
  sinais(): Sinais
  registrar(detalhe: string): void
  /**
   * Para os serviços públicos que criam a sessão (confirmar, entrar, redefinir a senha): o access token que o Auth
   * acabou de devolver passa pela mesma verificação de qualquer outro (`getClaims`), e a ajuda devolvida chama as
   * funções com `p_user_id` + `p_session_id` dele (D34).
   */
  comSessao(
    token: string,
  ): Promise<Resultado<AjudaComSessao, 'nao_autenticado' | 'sessao_encerrada' | 'servico_pausado'>>
}

interface DefinicaoBase<Entrada, S, C extends CodigoErro> {
  /** Nome estável para registros (ex.: `conta.resumo`). */
  readonly nome: string
  /** Esquema estrito da entrada (`z.strictObject`), **sem** o campo `turnstile`, que o pipeline separa. */
  readonly entrada: z.ZodType<Entrada>
  /** Esquema da saída: o que não estiver nele não sai (nada de linha inteira do banco). */
  readonly saida?: z.ZodType<S>
  /** Códigos próprios que o serviço pode devolver (a coluna "Erros" do contrato); os comuns valem sempre. */
  readonly erros?: readonly C[]
  readonly turnstile?: AcaoTurnstile
}

export interface DefinicaoServico<Entrada, S, C extends CodigoErro> extends DefinicaoBase<Entrada, S, C> {
  /** Serviço da equipe: exige `aal2` e um destes papéis no banco. Sem papéis = participante. */
  readonly papeis?: readonly [Papel, ...Papel[]]
  readonly limite?: (
    dados: Entrada,
    extra: { readonly ctx: Contexto; readonly sessao: SessaoVerificada },
  ) => readonly PedidoDeLimite[]
  /** Rota registrada em `access_logs` antes da função SQL (login, envio, resgate, decisões). */
  readonly registrarAcesso?: string
  /** As funções sem sessão que este serviço chama (exceção declarada da D34), pela `ajuda.semSessao`. */
  readonly semSessao?: readonly FuncaoSemSessao[]
  readonly executar: (dados: Entrada, ajuda: AjudaComSessao) => Promise<Resultado<S, CodigoErro>>
}

export interface DefinicaoServicoPublico<
  Entrada,
  S,
  C extends CodigoErro,
  F extends FuncaoSemSessao,
> extends DefinicaoBase<Entrada, S, C> {
  /** As funções sem sessão que este serviço chama (exceção declarada da D34). */
  readonly semSessao?: readonly F[]
  readonly limite?: (dados: Entrada, extra: { readonly ctx: Contexto }) => readonly PedidoDeLimite[]
  readonly executar: (dados: Entrada, ajuda: AjudaPublica<F>) => Promise<Resultado<S, CodigoErro>>
}

export interface ChamadaComSessao {
  readonly entrada: unknown
  /** Access token do usuário, como o adaptador o guardou; `null` sem login. */
  readonly token: string | null
  readonly ctx: Contexto
}

export interface ChamadaPublica {
  readonly entrada: unknown
  readonly ctx: Contexto
}

export type Servico<S, C extends CodigoErro = never> = (
  deps: Dependencias,
  chamada: ChamadaComSessao,
) => Promise<Resultado<S, C>>
export type ServicoPublico<S, C extends CodigoErro = never> = (
  deps: Dependencias,
  chamada: ChamadaPublica,
) => Promise<Resultado<S, C>>

// ── Etapas ─────────────────────────────────────────────────────────────────────────────────────────────────────

const PARAMETROS_DA_SESSAO = ['p_user_id', 'p_actor', 'p_session_id']
const MAXIMO_DE_CAMPOS = 20

function ehObjetoSimples(valor: unknown): valor is Record<string, unknown> {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) return false
  const prototipo: unknown = Object.getPrototypeOf(valor)
  return prototipo === Object.prototype || prototipo === null
}

/** Um código por campo, a partir da mensagem do Zod quando ela é um código do contrato (`{ error: 'cpf_invalido' }`). */
function camposDoErro(erro: z.ZodError): Partial<Record<string, CodigoErro>> {
  const campos: Partial<Record<string, CodigoErro>> = {}
  for (const problema of erro.issues) {
    const campo = problema.path.map(String).join('.')
    if (campo === '' || campo.length > 64 || Object.hasOwn(campos, campo)) continue
    if (Object.keys(campos).length >= MAXIMO_DE_CAMPOS) break
    campos[campo] = ehCodigoErro(problema.message) ? problema.message : 'entrada_invalida'
  }
  return campos
}

type EntradaLida<Entrada> = { readonly ok: true; readonly dados: Entrada; readonly turnstile: unknown } | Falha

function lerEntrada<Entrada>(
  esquema: z.ZodType<Entrada>,
  entrada: unknown,
  comTurnstile: boolean,
): EntradaLida<Entrada> {
  let bruta = entrada
  let turnstile: unknown
  if (comTurnstile) {
    if (!ehObjetoSimples(entrada)) return falha('entrada_invalida')
    const { turnstile: token, ...resto } = entrada
    turnstile = token
    bruta = resto
  }
  const lida = esquema.safeParse(bruta)
  if (lida.success) return { ok: true, dados: lida.data, turnstile }
  const campos = camposDoErro(lida.error)
  return Object.keys(campos).length === 0 ? falha('entrada_invalida') : falha('entrada_invalida', { campos })
}

function ehRecusaDevolvida(dados: unknown): dados is { ok: false; motivo: string; aguarde_s?: unknown } {
  return ehObjetoSimples(dados) && dados.ok === false && typeof dados.motivo === 'string'
}

type Registrar = (etapa: EtapaDoServico, detalhe: string) => void

/** A função que o banco não tem: o PostgREST sem ela no cache do esquema, ou o Postgres sem ela (`undefined_function`). */
const FUNCAO_INEXISTENTE: ReadonlySet<string> = new Set(['PGRST202', '42883'])

async function chamarFuncao(
  deps: Dependencias,
  funcao: string,
  args: Readonly<Record<string, unknown>>,
  opcoes: Omit<OpcoesDaChamada, 'ator'>,
  registrar: Registrar,
): Promise<ResultadoSql> {
  const { sobrescrita, seAusente } = opcoes
  const resposta = await deps.sql.rpc(funcao, args)
  if (resposta.error !== null) {
    if (seAusente !== undefined && FUNCAO_INEXISTENTE.has(resposta.error.code ?? '')) {
      registrar('execucao', detalheDoBanco(resposta.error))
      return falha(seAusente)
    }
    const codigo = codigoDoErroSql(resposta.error, sobrescrita)
    // A falha passageira (P-154) também fica registrada: a recusa é legítima, mas a causa precisa aparecer.
    if (codigo === 'erro_interno' || falhaPassageiraDoBanco(resposta.error) !== null) {
      registrar('execucao', detalheDoBanco(resposta.error))
    }
    return falha(codigo)
  }
  if (!ehRecusaDevolvida(resposta.data)) return ok(resposta.data)
  const { motivo, aguarde_s } = resposta.data
  const codigo = codigoDoMotivoSql(motivo, sobrescrita)
  const motivoSeguro = /^[a-z_]{3,60}$/.test(motivo) ? motivo : undefined
  if (codigo === 'erro_interno') registrar('execucao', `motivo sem mapa: ${motivoSeguro ?? '?'}`)
  const recusa =
    typeof aguarde_s === 'number' && Number.isFinite(aguarde_s) && aguarde_s >= 0
      ? falha(codigo, { aguarde_s: Math.ceil(aguarde_s) })
      : falha(codigo)
  return motivoSeguro === undefined ? recusa : { ...recusa, motivo: motivoSeguro }
}

/** Uma dependência opcional que o serviço precisa: ausente, lança (o `servico()` responde `erro_interno`). */
function exigir<T>(fabrica: (() => T) | undefined, nome: string): T {
  if (fabrica === undefined) throw new Error(`dependencia_ausente_${nome}`)
  return fabrica()
}

/** Com a sessão verificada no banco, `not_authenticated` quer dizer sessão encerrada (sair, troca de senha). */
const PADRAO_COM_SESSAO: SobrescritaSql = { not_authenticated: 'sessao_encerrada' }

/** Só as funções sem sessão declaradas pelo serviço, e nunca com `p_session_id` (D34). */
function chamadorSemSessao<F extends FuncaoSemSessao>(
  deps: Dependencias,
  permitidas: readonly string[],
  registrar: Registrar,
): ChamadorSemSessao<F> {
  return {
    chamar: (funcao, args = {}, opcoes = {}) => {
      if (!permitidas.includes(funcao)) throw new Error('funcao_sem_sessao_nao_declarada')
      if (Object.hasOwn(args, 'p_session_id')) throw new Error('parametro_de_sessao_no_servico')
      return chamarFuncao(deps, funcao, args, opcoes, registrar)
    },
  }
}

function ajudaComSessao(
  deps: Dependencias,
  sessao: SessaoVerificada,
  token: string,
  ctx: Contexto,
  registrar: Registrar,
  permitidas: readonly string[] = [],
): AjudaComSessao {
  return {
    sessao,
    ctx,
    sql: {
      chamar: (funcao, args = {}, opcoes = {}) => {
        semParametrosDeSessao(args, opcoes.ator ?? 'p_user_id')
        const comSessao = { ...args, [opcoes.ator ?? 'p_user_id']: sessao.user_id, p_session_id: sessao.session_id }
        const sobrescrita = { ...PADRAO_COM_SESSAO, ...opcoes.sobrescrita }
        return chamarFuncao(deps, funcao, comSessao, { ...opcoes, sobrescrita }, registrar)
      },
    },
    semSessao: chamadorSemSessao(deps, permitidas, registrar),
    auth: () => deps.auth(ctx.ip),
    dbUsuario: () => deps.dbUsuario(token),
    mfa: () => {
      if (deps.mfa === undefined) throw new Error('dependencia_ausente_mfa')
      return deps.mfa(ctx.ip, token)
    },
    verificar: (novo) => deps.verificarSessao(novo),
    encerrar: async (escopo) => {
      const { error } = await deps.auth(ctx.ip).admin.signOut(token, escopo)
      // Sessão que o Auth já não conhece (401, 403, 404) já está encerrada.
      if (error === null || [401, 403, 404].includes(error.status ?? 0)) return true
      registrar('execucao', `signOut ${String(error.status ?? '?')} ${error.code ?? 'sem codigo'}`)
      return false
    },
    registrarAcesso: async (rota) => (await deps.registrarAcesso(sessao, ctx, rota)) === true,
    cripto: () => exigir(deps.cripto, 'cripto'),
    sinais: () => exigir(deps.sinais, 'sinais'),
    urlDaImagemDoPremio: (caminho) =>
      caminho === null || caminho === undefined || deps.urlDaImagemDoPremio === undefined
        ? null
        : deps.urlDaImagemDoPremio(caminho),
    email: () => deps.email?.() ?? null,
    registrar: (detalhe) => {
      registrar('execucao', detalhe)
    },
  }
}

function semParametrosDeSessao(args: Readonly<Record<string, unknown>>, ator: 'p_user_id' | 'p_actor'): void {
  // Quem passa o ator e o p_session_id é a sessão verificada, nunca o serviço (evita IDOR por engano). Nas funções
  // da equipe (ator `p_actor`), `p_user_id` é o alvo da ação (ex.: o convidado do `staff_invite`, S-02); `p_actor`
  // continua proibido em qualquer caso.
  const proibidos = ator === 'p_actor' ? PARAMETROS_DA_SESSAO.filter((p) => p !== 'p_user_id') : PARAMETROS_DA_SESSAO
  if (proibidos.some((parametro) => Object.hasOwn(args, parametro))) {
    throw new Error('parametro_de_sessao_no_servico')
  }
}

function declarado<C extends CodigoErro>(erros: readonly C[] | undefined, codigo: CodigoErro): codigo is C {
  return (erros ?? ([] as readonly CodigoErro[])).includes(codigo)
}

/** A resposta final: só os campos do contrato, só códigos comuns ou declarados, e saída filtrada pelo esquema. */
function normalizar<S, C extends CodigoErro>(
  def: DefinicaoBase<unknown, S, C>,
  resultado: Resultado<S, CodigoErro>,
  equipe: boolean,
  registrar: Registrar,
): Resultado<S, C> {
  if (resultado.ok) {
    if (def.saida === undefined) return ok(resultado.dados)
    const saida = def.saida.safeParse(resultado.dados)
    if (saida.success) return ok(saida.data)
    registrar('saida', 'saida_fora_do_esquema')
    return falha('erro_interno')
  }
  // O participante nunca recebe um código só da equipe: a recusa vira a neutra `conta_restrita` (§4.5).
  const erro = !equipe && CODIGOS_SO_EQUIPE.has(resultado.erro) ? 'conta_restrita' : resultado.erro
  if (!ehCodigoComum(erro) && !declarado(def.erros, erro)) {
    registrar('saida', erro)
    return falha('erro_interno')
  }
  const extras: { campos?: Partial<Record<string, CodigoErro>>; aguarde_s?: number } = {}
  if (erro === 'entrada_invalida' && resultado.campos !== undefined) extras.campos = resultado.campos
  if (resultado.aguarde_s !== undefined) extras.aguarde_s = resultado.aguarde_s
  return falha(erro, extras)
}

/** Estourar o limite é recusa normal; qualquer outra falha do contador (banco) fica registrada com o serviço (P-154). */
function recusaDoLimite(limite: Falha, registrar: Registrar): Falha {
  if (limite.erro !== 'limite_excedido') registrar('limite', limite.erro)
  return limite
}

function registrador(deps: Dependencias, servico: string): Registrar {
  return (etapa, detalhe) => {
    deps.falhou?.({ servico, etapa, detalhe })
  }
}

// ── Fábricas ───────────────────────────────────────────────────────────────────────────────────────────────────

/** Serviço com usuário (participante ou equipe). */
export function servico<Entrada, S, C extends CodigoErro = never>(def: DefinicaoServico<Entrada, S, C>): Servico<S, C> {
  const permitidas: readonly string[] = def.semSessao ?? []
  return async (deps, { entrada, token, ctx }) => {
    const registrar = registrador(deps, def.nome)
    let etapa: EtapaDoServico = 'entrada'
    try {
      const lida = lerEntrada(def.entrada, entrada, def.turnstile !== undefined)
      if (!lida.ok) return lida

      etapa = 'turnstile'
      if (def.turnstile !== undefined) {
        const captcha = await deps.turnstile({ token: lida.turnstile, acao: def.turnstile, ip: ctx.ip })
        if (!captcha.ok) return captcha
      }

      etapa = 'sessao'
      if (token === null || token === '') return falha('nao_autenticado')
      const verificada = await deps.verificarSessao(token)
      if (!verificada.ok) return verificada
      const sessao = verificada.dados

      etapa = 'papel'
      if (def.papeis !== undefined) {
        if (sessao.aal !== 'aal2') return falha('mfa_obrigatorio')
        const papel = await deps.conferirPapel(sessao, def.papeis)
        if (!papel.ok) return papel
      }

      etapa = 'limite'
      const pedidos = def.limite?.(lida.dados, { ctx, sessao }) ?? []
      if (pedidos.length > 0) {
        const limite = await deps.consumirLimite(pedidos)
        if (!limite.ok) return recusaDoLimite(limite, registrar)
      }

      etapa = 'acesso'
      if (def.registrarAcesso !== undefined) {
        const registro = await deps.registrarAcesso(sessao, ctx, def.registrarAcesso)
        // P-148: token encerrado (sair, troca de senha) vai ao login, como no `PADRAO_COM_SESSAO` da função SQL.
        if (registro === 'sessao_encerrada') return falha('sessao_encerrada')
        if (!registro) return falha('tente_novamente')
      }

      etapa = 'execucao'
      const resultado = await def.executar(lida.dados, ajudaComSessao(deps, sessao, token, ctx, registrar, permitidas))

      etapa = 'saida'
      return normalizar(def, resultado, def.papeis !== undefined, registrar)
    } catch (erro) {
      registrar(etapa, erro instanceof Error ? erro.name : 'desconhecido')
      return falha('erro_interno')
    }
  }
}

/** Serviço sem usuário: catálogo, regras, cadastro, entrar, recuperar, `admin entrar`, `admin ativar`. */
export function servicoPublico<Entrada, S, C extends CodigoErro = never, F extends FuncaoSemSessao = never>(
  def: DefinicaoServicoPublico<Entrada, S, C, F>,
): ServicoPublico<S, C> {
  const permitidas: readonly string[] = def.semSessao ?? []
  return async (deps, { entrada, ctx }) => {
    const registrar = registrador(deps, def.nome)
    let etapa: EtapaDoServico = 'entrada'
    try {
      const lida = lerEntrada(def.entrada, entrada, def.turnstile !== undefined)
      if (!lida.ok) return lida

      etapa = 'turnstile'
      if (def.turnstile !== undefined) {
        const captcha = await deps.turnstile({ token: lida.turnstile, acao: def.turnstile, ip: ctx.ip })
        if (!captcha.ok) return captcha
      }

      etapa = 'limite'
      const pedidos = def.limite?.(lida.dados, { ctx }) ?? []
      if (pedidos.length > 0) {
        const limite = await deps.consumirLimite(pedidos)
        if (!limite.ok) return recusaDoLimite(limite, registrar)
      }

      etapa = 'execucao'
      const sql = chamadorSemSessao<F>(deps, permitidas, registrar)
      const resultado = await def.executar(lida.dados, {
        ctx,
        sql,
        auth: () => deps.auth(ctx.ip),
        cripto: () => exigir(deps.cripto, 'cripto'),
        sinais: () => exigir(deps.sinais, 'sinais'),
        registrar: (detalhe) => {
          registrar('execucao', detalhe)
        },
        comSessao: async (novo) => {
          const verificada = await deps.verificarSessao(novo)
          if (!verificada.ok) return verificada
          return ok(ajudaComSessao(deps, verificada.dados, novo, ctx, registrar, permitidas))
        },
      })

      etapa = 'saida'
      return normalizar(def, resultado, false, registrar)
    } catch (erro) {
      registrar(etapa, erro instanceof Error ? erro.name : 'desconhecido')
      return falha('erro_interno')
    }
  }
}
