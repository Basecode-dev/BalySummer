/**
 * Peças dos comandos do painel da gestão (frente M; S-08): `admin painel`, `auditoria listar`, `alerta visto` e
 * `admin config`. Usam a sessão da equipe que o `admin entrar` guardou (`aal2`, TOTP, até 8 h), na pasta da equipe.
 * A saída passa pelo `imprimirResultado` da conta; os serviços já devolvem só agregados e nomes abreviados.
 */
import type { CodigoErro, Resultado, Servico } from '@baly/core/nucleo'
import { ErroDeUso } from '../saida.ts'
import { ambienteDaEquipe } from './adminCli.ts'
import { chamadaComSessao } from './contaCli.ts'

/** Chama o serviço com a sessão da equipe gravada em `rotulo` (sem sessão, o serviço responde `nao_autenticado`). */
export async function comSessaoDaEquipe<S, C extends CodigoErro>(
  servico: Servico<S, C>,
  rotulo: string,
  entrada: unknown,
): Promise<Resultado<S, C>> {
  const amb = ambienteDaEquipe()
  const { token, ctx } = chamadaComSessao(amb.pasta, rotulo)
  return servico(amb.deps, { entrada, token, ctx })
}

const FUSO = 'America/Sao_Paulo'

const HORA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: FUSO,
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})

/** `25/10 14:02`, no fuso de São Paulo (a tela mostra assim; o JSON fica em UTC). */
export function quando(ts: string): string {
  const data = new Date(ts)
  return Number.isNaN(data.getTime()) ? ts : HORA.format(data).replace(',', '')
}

/** O dia de hoje em São Paulo, `AAAA-MM-DD` (`en-CA` formata assim). */
export function hojeEmSaoPaulo(agora: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: FUSO }).format(agora)
}

/** `--de`/`--ate`: `AAAA-MM-DD` ou `hoje` (o serviço confere a data de verdade). */
export function lerDia(valor: string | undefined, nome: string, agora: Date = new Date()): string | undefined {
  if (valor === undefined) return undefined
  if (valor === 'hoje') return hojeEmSaoPaulo(agora)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) throw new ErroDeUso(`${nome} no formato AAAA-MM-DD (ou "hoje").`)
  return valor
}

export function lerInteiroPositivo(valor: string | undefined, nome: string): number | undefined {
  if (valor === undefined) return undefined
  if (!/^[1-9]\d{0,14}$/.test(valor)) throw new ErroDeUso(`${nome} precisa ser um número inteiro positivo.`)
  return Number(valor)
}
