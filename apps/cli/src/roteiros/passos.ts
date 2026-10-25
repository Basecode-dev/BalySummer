/**
 * Motor dos roteiros de aceite (plano v3 §8): uma sequência de chamadas à CLI, cada uma com a sua conferência. O
 * primeiro passo que falha encerra a sequência (os seguintes ficam como "pulado"); quem chama faz a limpeza sempre.
 */
import type { ChamadaDaCli, ExecutorDaCli, RespostaDaCli } from './executor.ts'

export type Objeto = Readonly<Record<string, unknown>>

export interface RespostaLida extends RespostaDaCli {
  /** Saída em JSON (`--json`), da saída padrão ou, se não houver, da de erro; nulo quando não é um objeto JSON. */
  readonly json: Objeto | null
  /** O que o serviço devolveu: `dados` quando a saída é `{ok: true, dados}` (contrato §1.1), senão o próprio JSON. */
  readonly dados: Objeto | null
  /** Saiu com 0 e o JSON não diz `ok: false`. */
  readonly ok: boolean
  /** Código estável do erro (`erro` ou `codigo`, como texto ou dentro de um objeto), quando houver. */
  readonly codigoDeErro: string | null
}

const ehObjeto = (valor: unknown): valor is Objeto =>
  typeof valor === 'object' && valor !== null && !Array.isArray(valor)

function objetoJson(texto: string): Objeto | null {
  try {
    const valor: unknown = JSON.parse(texto.trim())
    return ehObjeto(valor) ? valor : null
  } catch {
    return null
  }
}

const texto = (valor: unknown): string | null => (typeof valor === 'string' && valor !== '' ? valor : null)

function codigoDoErro(json: Objeto | null): string | null {
  if (json === null) return null
  const { erro, codigo } = json
  return texto(erro) ?? texto(codigo) ?? (ehObjeto(erro) ? (texto(erro.codigo) ?? texto(erro.erro)) : null)
}

export function lerResposta(resposta: RespostaDaCli): RespostaLida {
  const json = objetoJson(resposta.saida) ?? objetoJson(resposta.erro)
  const dados = json !== null && json.ok === true && ehObjeto(json.dados) ? json.dados : json
  return {
    ...resposta,
    json,
    dados,
    ok: resposta.codigo === 0 && json?.ok !== false,
    codigoDeErro: codigoDoErro(json),
  }
}

export interface Verificacao {
  readonly ok: boolean
  readonly evidencia: string
}

export interface DefinicaoDoPasso {
  /** Como aparece na saída (ex.: `conta criar`). */
  readonly comando: string
  readonly chamada: ChamadaDaCli
  verificar(resposta: RespostaLida): Verificacao
}

export type EstadoDoPasso = 'ok' | 'falhou' | 'pulado'

export interface PassoExecutado {
  readonly n: number
  readonly comando: string
  readonly estado: EstadoDoPasso
  /** Nulos quando o passo não rodou. */
  readonly ms: number | null
  readonly codigo_saida: number | null
  readonly codigo_erro: string | null
  readonly evidencia: string
}

/** Trechos que nenhuma saída da CLI pode trazer (plano v3 §6; CLAUDE.md, Modo de trabalho, item 3). */
export interface Proibidos {
  readonly senha: string
  /** Só dígitos. */
  readonly cpf: string
}

/** O que vazou, pelo nome: nunca o valor. */
export function vazamentos(saida: string, proibidos: Proibidos): string[] {
  const { cpf } = proibidos
  const cpfFormatado = `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`
  return [
    ...(proibidos.senha !== '' && saida.includes(proibidos.senha) ? ['a senha'] : []),
    ...(cpf !== '' && (saida.includes(cpf) || saida.includes(cpfFormatado)) ? ['o CPF completo'] : []),
    ...(/eyJ[\w-]{10,}\.[\w-]{10,}\./.test(saida) ? ['um JWT'] : []),
    ...(saida.includes('sb_secret_') ? ['a chave secreta'] : []),
  ]
}

/** 1ª linha da saída de erro, curta: a CLI só escreve ali mensagens seguras (`ErroDeUso`), já varridas antes. */
function primeiraLinha(texto: string): string {
  const linha = texto.trim().split('\n')[0]?.trim() ?? ''
  return linha.length > 120 ? `${linha.slice(0, 120)}…` : linha
}

function recusado(r: RespostaLida): string {
  if (r.codigo === null) return `a CLI não terminou (${r.erro === '' ? 'tempo esgotado' : primeiraLinha(r.erro)})`
  const base = `recusado: ${r.codigoDeErro ?? 'sem código de erro'} (saída ${String(r.codigo)})`
  return r.codigoDeErro === null && r.erro.trim() !== '' ? `${base}: ${primeiraLinha(r.erro)}` : base
}

/** Conferência padrão: o passo precisa dar certo; `extra` confere os dados devolvidos. */
export function exigirSucesso(r: RespostaLida, extra: (dados: Objeto) => Verificacao): Verificacao {
  if (!r.ok) return { ok: false, evidencia: recusado(r) }
  if (r.dados === null) return { ok: false, evidencia: 'saiu com 0, mas sem JSON na saída (faltou --json?)' }
  return extra(r.dados)
}

/** Conferência de uma recusa esperada, com um dos códigos aceitos. */
export function exigirRecusa(r: RespostaLida, codigos: readonly string[]): Verificacao {
  if (r.ok) return { ok: false, evidencia: `deu certo, mas devia ser recusado com ${codigos.join(' ou ')}` }
  if (r.codigo === null) return { ok: false, evidencia: recusado(r) }
  if (r.codigoDeErro === null || !codigos.includes(r.codigoDeErro)) {
    return { ok: false, evidencia: `${recusado(r)}, esperado ${codigos.join(' ou ')}` }
  }
  return { ok: true, evidencia: `recusado como esperado: ${r.codigoDeErro}` }
}

export async function executarPassos(
  executor: ExecutorDaCli,
  passos: readonly DefinicaoDoPasso[],
  proibidos: Proibidos,
): Promise<PassoExecutado[]> {
  const executados: PassoExecutado[] = []
  let parou = false
  for (const [i, passo] of passos.entries()) {
    const base = { n: i + 1, comando: passo.comando }
    if (parou) {
      executados.push({ ...base, estado: 'pulado', ms: null, codigo_saida: null, codigo_erro: null, evidencia: '' })
      continue
    }
    let resposta: RespostaDaCli
    try {
      resposta = await executor(passo.chamada)
    } catch {
      resposta = { codigo: null, saida: '', erro: 'falha ao chamar a CLI', ms: 0 }
    }
    const lida = lerResposta(resposta)
    const vazou = vazamentos(`${resposta.saida}\n${resposta.erro}`, proibidos)
    const verificacao: Verificacao =
      vazou.length > 0 ? { ok: false, evidencia: `a saída trouxe ${vazou.join(', ')}` } : passo.verificar(lida)
    executados.push({
      ...base,
      estado: verificacao.ok ? 'ok' : 'falhou',
      ms: resposta.ms,
      codigo_saida: resposta.codigo,
      codigo_erro: lida.codigoDeErro,
      evidencia: verificacao.evidencia,
    })
    if (!verificacao.ok) parou = true
  }
  return executados
}
