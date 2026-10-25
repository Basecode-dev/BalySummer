/**
 * Peças comuns dos comandos `conta` e `avisos` (frente A): dependências reais, sessão da CLI, senha pela entrada
 * padrão e a saída. A saída nunca leva token, sessão, token do cadastro, senha, código nem CPF completo: os serviços
 * já devolvem tudo mascarado, e `paraImprimir` tira o que é só do adaptador (`sessao`, `token_cadastro`).
 */
import { carregarEnvApi, ehAmbienteDeDesenvolvimento } from '@baly/core/config'
import type { EnvApi } from '@baly/core/config'
import { dependenciasPadrao, mensagem } from '@baly/core/nucleo'
import type { CodigoErro, Contexto, Dependencias, Resultado } from '@baly/core/nucleo'
import { escrever, escreverErro, escreverJson, ErroDeUso } from '../saida.ts'
import { contextoDaSessao, contextoDoServico, lerSessao, pastaDeSessoes, ROTULO_PADRAO } from './contaSessao.ts'
import type { SessaoDaCli } from './contaSessao.ts'

/** Token de teste oficial do Turnstile (documentação da Cloudflare): só passa com o segredo de teste do dev. */
export const TOKEN_DE_TESTE_TURNSTILE = 'XXXX.DUMMY.TOKEN.XXXX'

/** Opções que todo comando da conta aceita. */
export const OPCOES_COMUNS = {
  sessao: { type: 'string', default: ROTULO_PADRAO },
  json: { type: 'boolean', default: false },
} as const

export const OPCOES_TURNSTILE = {
  turnstile: { type: 'string' },
  'sem-turnstile': { type: 'boolean', default: false },
} as const

export interface AmbienteDaCli {
  readonly env: EnvApi
  readonly deps: Dependencias
  readonly pasta: string
}

export function ambienteDaCli(): AmbienteDaCli {
  const env = carregarEnvApi(process.env)
  const deps = dependenciasPadrao(env, {
    // Os registros não têm dado pessoal (etapa, SQLSTATE, código do Auth); só aparecem com BALY_DEPURAR=1.
    falhou: (r) => {
      if (process.env.BALY_DEPURAR === '1') escreverErro(`[registro] ${r.servico} · ${r.etapa} · ${r.detalhe}`)
    },
  })
  return { env, deps, pasta: pastaDeSessoes(process.env) }
}

/**
 * O token do Turnstile: o de `--turnstile`; nenhum com `--sem-turnstile`; senão, no desenvolvimento, o token de teste
 * da Cloudflare (o segredo de teste aprova qualquer token; fora do dev, o serviço recusa a chave de teste).
 */
export function tokenTurnstile(
  valores: { turnstile?: string | undefined; 'sem-turnstile'?: boolean | undefined },
  env: EnvApi,
): { turnstile?: string } {
  if (valores['sem-turnstile'] === true) return {}
  if (valores.turnstile !== undefined) return { turnstile: valores.turnstile }
  return ehAmbienteDeDesenvolvimento(env) ? { turnstile: TOKEN_DE_TESTE_TURNSTILE } : {}
}

/** Lê a entrada padrão inteira (senha, código). Num terminal interativo, não há o que ler: devolve vazio. */
export async function lerEntradaPadrao(): Promise<string> {
  if (process.stdin.isTTY) return ''
  const partes: Buffer[] = []
  for await (const parte of process.stdin) partes.push(Buffer.isBuffer(parte) ? parte : Buffer.from(String(parte)))
  return Buffer.concat(partes).toString('utf8')
}

/** Linhas da entrada padrão, sem o fim de linha. */
export async function linhasDaEntrada(): Promise<string[]> {
  const texto = await lerEntradaPadrao()
  return texto === '' ? [] : texto.replace(/\r?\n$/, '').split(/\r?\n/)
}

/** A sessão gravada só vale para o mesmo e-mail (outra conta começa um registro novo). */
export function sessaoDoEmail(sessao: SessaoDaCli | null, email: string): SessaoDaCli | null {
  return sessao !== null && sessao.email === email ? sessao : null
}

/** Para os serviços com sessão: o token e o contexto que a CLI guardou (ou nenhum token, e o serviço recusa). */
export function chamadaComSessao(
  pasta: string,
  rotulo: string,
): { sessao: SessaoDaCli | null; token: string | null; ctx: Contexto } {
  const sessao = lerSessao(pasta, rotulo)
  return {
    sessao,
    token: sessao?.sessao?.access_token ?? null,
    ctx: contextoDoServico(contextoDaSessao(sessao)),
  }
}

/** `qr_svg` (S-02, `admin mfa iniciar`): o QR do TOTP carrega o segredo; a tela mostra uma vez, a CLI nunca imprime. */
const SO_DO_ADAPTADOR = new Set(['sessao', 'token_cadastro', 'qr_svg'])

/** O que pode sair no terminal: tira a sessão, o token do cadastro e o QR do TOTP (são do adaptador). */
export function paraImprimir(dados: unknown): unknown {
  if (typeof dados !== 'object' || dados === null || Array.isArray(dados)) return dados
  return Object.fromEntries(Object.entries(dados).filter(([chave]) => !SO_DO_ADAPTADOR.has(chave)))
}

/** Texto do erro, com os parâmetros que o protótipo usa ({s}, {idade}). */
export function textoDoErro(erro: CodigoErro, aguarde_s?: number): string {
  return mensagem(erro, { s: aguarde_s, idade: 18 })
}

/**
 * Imprime o resultado: `--json` no formato `{ok:true, dados}` ou `{ok:false, erro, mensagem, campos?, aguarde_s?}`
 * (stdout, código de saída 1 na falha); legível, o texto do produto. Devolve o código de saída.
 */
export function imprimirResultado<T>(
  resultado: Resultado<T, CodigoErro>,
  json: boolean,
  legivel: (dados: T) => string,
): number {
  if (resultado.ok) {
    const imprimivel = paraImprimir(resultado.dados)
    if (json) escreverJson({ ok: true, dados: imprimivel })
    // O texto legível também só vê o que pode sair (um `JSON.stringify(d)` descuidado não leva sessão nem QR).
    else escrever(legivel(imprimivel as T))
    return 0
  }
  const { erro, campos, aguarde_s } = resultado
  if (json) {
    escreverJson({
      ok: false,
      erro,
      mensagem: textoDoErro(erro, aguarde_s),
      ...(campos === undefined ? {} : { campos }),
      ...(aguarde_s === undefined ? {} : { aguarde_s }),
    })
    return 1
  }
  const linhas = [`✗ ${textoDoErro(erro, aguarde_s)} (${erro})`]
  for (const [campo, codigo] of Object.entries(campos ?? {})) {
    if (codigo !== undefined) linhas.push(`  ${campo}: ${textoDoErro(codigo)}`)
  }
  escreverErro(linhas.join('\n'))
  return 1
}

/** `conta apagar-teste` com conta que tem cupom ou foto (P-076): código só da CLI de desenvolvimento. */
export const CONTA_DE_TESTE_MANTIDA = 'conta_teste_mantida'
export const CODIGO_DE_SAIDA_CONTA_MANTIDA = 3
const MENSAGEM_CONTA_MANTIDA = 'Conta de teste com cupom fica no dev (decisão P-076): não foi apagada.'

export function imprimirContaMantida(json: boolean): number {
  if (json) escreverJson({ ok: false, erro: CONTA_DE_TESTE_MANTIDA, mensagem: MENSAGEM_CONTA_MANTIDA })
  else escreverErro(`✗ ${MENSAGEM_CONTA_MANTIDA} (${CONTA_DE_TESTE_MANTIDA})`)
  return CODIGO_DE_SAIDA_CONTA_MANTIDA
}

export function exigirOpcao(valor: string | undefined, nome: string): string {
  if (valor === undefined || valor.trim() === '') throw new ErroDeUso(`Informe ${nome}.`)
  return valor
}
