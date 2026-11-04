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

/**
 * O que um passo guardou para os seguintes (ex.: `foto_id`, `protocolo`, `pontos`), lido da saída `--json` de
 * passos anteriores. Nunca guarda segredo: só ids, protocolos e números que a própria CLI pode imprimir.
 */
export type Memoria = Readonly<Record<string, string | number>>

/** Um trecho que não pode aparecer na saída de um passo, com o nome que vai para a evidência (nunca o valor). */
export interface Proibido {
  readonly nome: string
  readonly valor: string
}

export interface DefinicaoDoPasso {
  /** Como aparece na saída (ex.: `conta criar`). */
  readonly comando: string
  /** Fixa, ou montada com o que os passos anteriores guardaram. */
  readonly chamada: ChamadaDaCli | ((memoria: Memoria) => ChamadaDaCli)
  verificar(resposta: RespostaLida, memoria: Memoria): Verificacao
  /** Depois de um passo certo: o que ele deixa para os seguintes (com a memória até aqui, para achar um item). */
  guardar?(dados: Objeto, memoria: Memoria): Memoria
  /** Trechos proibidos só neste passo (ex.: a chave inteira na saída do auditor). */
  readonly proibidos?: readonly Proibido[]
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
  /** Outros valores da execução (ex.: a senha do auditor de teste). */
  readonly outros?: readonly Proibido[]
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
/** `{uid}/{uuid}.jpg`, o caminho das fotos nos buckets (S-03). */
const CAMINHO_DE_FOTO = new RegExp(`${UUID}/${UUID}\\.jpg`, 'i')
/** URL assinada do Storage (leitura ou upload) ou qualquer `token=` numa URL. */
const URL_ASSINADA = /\/storage\/v1\/object\/(upload\/)?sign\/|[?&]token=/

/** O que vazou, pelo nome: nunca o valor. */
export function vazamentos(saida: string, proibidos: Proibidos): string[] {
  const { cpf } = proibidos
  const cpfFormatado = `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`
  return [
    ...(proibidos.senha !== '' && saida.includes(proibidos.senha) ? ['a senha'] : []),
    ...(cpf !== '' && (saida.includes(cpf) || saida.includes(cpfFormatado)) ? ['o CPF completo'] : []),
    ...(proibidos.outros ?? []).filter((p) => p.valor !== '' && saida.includes(p.valor)).map((p) => p.nome),
    ...(/eyJ[\w-]{10,}\.[\w-]{10,}\./.test(saida) ? ['um JWT'] : []),
    ...(saida.includes('sb_secret_') ? ['a chave secreta'] : []),
    ...(URL_ASSINADA.test(saida) ? ['uma URL assinada'] : []),
    ...(CAMINHO_DE_FOTO.test(saida) ? ['um caminho de foto'] : []),
    ...(/otpauth:\/\/|<svg/i.test(saida) ? ['o segredo ou o QR do TOTP'] : []),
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

const MARCA: Readonly<Record<EstadoDoPasso, string>> = { ok: '✓', falhou: '✗', pulado: '–' }

/** Uma linha por passo, com a marca, o tempo e a evidência (a saída legível de todos os roteiros). */
export function linhasDosPassos(passos: readonly PassoExecutado[]): string[] {
  const largura = Math.max(...passos.map((p) => `${String(p.n)}. ${p.comando}`.length))
  return passos.map((p) => {
    const nome = `${String(p.n)}. ${p.comando}`.padEnd(largura)
    if (p.estado === 'pulado') return `  ${MARCA.pulado} ${nome}  ${' '.repeat(9)}  não executado`
    return `  ${MARCA[p.estado]} ${nome}  ${String(p.ms ?? 0).padStart(6)} ms  ${p.evidencia}`
  })
}

export async function executarPassos(
  executor: ExecutorDaCli,
  passos: readonly DefinicaoDoPasso[],
  proibidos: Proibidos,
): Promise<PassoExecutado[]> {
  return (await executarPassosComMemoria(executor, passos, proibidos)).passos
}

/** Como `executarPassos`, devolvendo também o que os passos guardaram (para a limpeza desfazer o que eles criaram). */
export async function executarPassosComMemoria(
  executor: ExecutorDaCli,
  passos: readonly DefinicaoDoPasso[],
  proibidos: Proibidos,
): Promise<{ readonly passos: PassoExecutado[]; readonly memoria: Memoria }> {
  const executados: PassoExecutado[] = []
  let memoria: Memoria = {}
  let parou = false
  for (const [i, passo] of passos.entries()) {
    const base = { n: i + 1, comando: passo.comando }
    if (parou) {
      executados.push({ ...base, estado: 'pulado', ms: null, codigo_saida: null, codigo_erro: null, evidencia: '' })
      continue
    }
    let resposta: RespostaDaCli
    try {
      resposta = await executor(typeof passo.chamada === 'function' ? passo.chamada(memoria) : passo.chamada)
    } catch {
      resposta = { codigo: null, saida: '', erro: 'falha ao chamar a CLI', ms: 0 }
    }
    const lida = lerResposta(resposta)
    const doPasso = { ...proibidos, outros: [...(proibidos.outros ?? []), ...(passo.proibidos ?? [])] }
    const vazou = vazamentos(`${resposta.saida}\n${resposta.erro}`, doPasso)
    const verificacao: Verificacao =
      vazou.length > 0 ? { ok: false, evidencia: `a saída trouxe ${vazou.join(', ')}` } : passo.verificar(lida, memoria)
    if (verificacao.ok && passo.guardar !== undefined && lida.dados !== null) {
      memoria = { ...memoria, ...passo.guardar(lida.dados, memoria) }
    }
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
  return { passos: executados, memoria }
}
