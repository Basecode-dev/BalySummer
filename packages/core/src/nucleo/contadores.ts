import type { Cripto } from '../cripto/index.ts'
import type { Sinais } from '../cripto/sinais.ts'
import type { RespostaSql } from '../db/dbAdmin.ts'
import { falha, ok } from './erros.ts'
import type { Resultado } from './erros.ts'
import type { IpConfiavel } from './ip.ts'
import { codigoDoErroSql, detalheDoBanco, falhaPassageiraDoBanco } from './mapaSql.ts'
import type { Contexto, PedidoDeLimite, RegistroDeAcesso } from './servico.ts'
import type { SessaoVerificada } from './sessao.ts'

/**
 * Limite (`rate_hit_srv`) e registro de acesso (`log_access_srv`) de verdade (P-028). Os dois falham fechado: sem a
 * chave dos sinais, com erro do banco ou resposta inesperada, o limite recusa (`erro_interno`) e o registro devolve
 * falso (a ação é recusada com `tente_novamente`); com a sessão encerrada, o registro diz isso (P-148).
 */

interface ChamadorRpc {
  rpc(funcao: string, args: Readonly<Record<string, unknown>>): Promise<RespostaSql>
}

/** Origem das janelas no banco (`private.inicio_janela`): meia-noite de São Paulo (-03, sem horário de verão). */
const ORIGEM_DAS_JANELAS_MS = Date.parse('2000-01-01T00:00:00-03:00')
const USO = /^[a-z_]{1,40}$/
const JANELA_MAXIMA_S = 86_400

/** Segundos até a janela alinhada (como a `date_bin` do banco) virar. */
export function segundosAteVirar(janela_s: number, agora: number = Date.now()): number {
  const decorrido = Math.floor((agora - ORIGEM_DAS_JANELAS_MS) / 1000)
  const resto = ((decorrido % janela_s) + janela_s) % janela_s
  return janela_s - resto
}

function pedidoValido(p: PedidoDeLimite): boolean {
  return (
    USO.test(p.uso) &&
    Number.isInteger(p.maximo) &&
    p.maximo >= 1 &&
    Number.isInteger(p.janela_s) &&
    p.janela_s >= 1 &&
    p.janela_s <= JANELA_MAXIMA_S
  )
}

/**
 * Um `rate_hit_srv` por contador, com a chave `uso:<HMAC(uso:valor)>`: o valor (e-mail, faixa de IP…) nunca vai cru.
 * Todos os contadores são consumidos; se algum estourou, `limite_excedido` com a espera do maior deles. Erro do banco:
 * falha passageira (P-154) vira `tente_novamente` ou `servico_pausado`; o resto, `erro_interno`. Os dois vão ao
 * `registrar` com o SQLSTATE (sem dado pessoal), porque o `servico()` só vê o código da recusa.
 */
export function criarConsumidorDeLimite(
  sql: ChamadorRpc,
  sinais: () => Sinais,
  registrar?: (detalhe: string) => void,
): (pedidos: readonly PedidoDeLimite[]) => Promise<Resultado<null, 'limite_excedido'>> {
  return async (pedidos) => {
    if (!pedidos.every(pedidoValido)) return falha('erro_interno')
    let chaves: string[]
    try {
      const s = sinais()
      chaves = pedidos.map((p) => s.chave(p.uso, p.valor))
    } catch {
      return falha('erro_interno')
    }
    const respostas = await Promise.all(
      pedidos.map((p, i) =>
        sql.rpc('rate_hit_srv', { p_chave: chaves[i], p_limite: p.maximo, p_janela: `${String(p.janela_s)} seconds` }),
      ),
    )
    const erro = respostas.find((r) => r.error !== null)?.error
    if (erro !== undefined && erro !== null) {
      registrar?.(`rate_hit_srv: ${detalheDoBanco(erro)}`)
      return falha(falhaPassageiraDoBanco(erro) ?? 'erro_interno')
    }
    if (respostas.some((r) => typeof r.data !== 'boolean')) return falha('erro_interno')
    const estourados = pedidos.filter((_p, i) => respostas[i]?.data === false)
    if (estourados.length === 0) return ok(null)
    return falha('limite_excedido', { aguarde_s: Math.max(...estourados.map((p) => segundosAteVirar(p.janela_s))) })
  }
}

/**
 * HMAC do contexto com os usos fixos de `SIGNALS_HMAC_KEY`. É a única derivação do sistema: o registro de acesso, o
 * cadastro pendente (aparelho) e o `cupom url` (frente U, `uploads_emitidos`) usam estes mesmos hashes, e é isso que
 * permite ligar contas pelo aparelho.
 */
export interface HashesDoContexto {
  ip(ip: IpConfiavel): string
  aparelho(aparelho: string): string
  userAgent(userAgent: string): string
}

/** Lê a chave a cada uso (lança sem ela: o `servico()` transforma em `erro_interno`). */
export function criarHashesDoContexto(sinais: () => Sinais): HashesDoContexto {
  return {
    ip: (ip) => sinais().hash('ip', ip),
    aparelho: (aparelho) => sinais().hash('aparelho', aparelho),
    userAgent: (userAgent) => sinais().hash('user_agent', userAgent),
  }
}

/**
 * Marco Civil (art. 15): uma linha por usuário, IP e hora, com o IP cifrado (AAD da linha) e em HMAC. A função confere
 * a sessão antes de gravar: `not_authenticated` quer dizer token encerrado (P-148), e não falha do registro.
 */
export function criarRegistroDeAcesso(
  sql: ChamadorRpc,
  cripto: () => Cripto,
  sinais: () => Sinais,
): (sessao: SessaoVerificada, ctx: Contexto, rota: string) => Promise<RegistroDeAcesso> {
  const hashes = criarHashesDoContexto(sinais)
  return async (sessao, ctx, rota) => {
    try {
      const args = {
        p_user_id: sessao.user_id,
        p_session_id: sessao.session_id,
        p_ip_enc: cripto().cifrar(ctx.ip, `access_logs.ip_enc:${sessao.user_id}`),
        p_ip_hash: hashes.ip(ctx.ip),
        p_rota: rota,
        p_ua_hash: ctx.user_agent === '' ? null : hashes.userAgent(ctx.user_agent),
        p_device_hash: ctx.aparelho === null ? null : hashes.aparelho(ctx.aparelho),
      }
      const resposta = await sql.rpc('log_access_srv', args)
      if (resposta.error !== null && codigoDoErroSql(resposta.error) === 'nao_autenticado') return 'sessao_encerrada'
      const dados: unknown = resposta.data
      return (
        resposta.error === null && typeof dados === 'object' && dados !== null && 'ok' in dados && dados.ok === true
      )
    } catch {
      return false
    }
  }
}
