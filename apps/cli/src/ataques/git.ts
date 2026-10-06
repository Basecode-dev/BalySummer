import { execFile } from 'node:child_process'

const SAIDA_MAXIMA = 1024 * 1024 * 1024

interface RespostaDoGit {
  readonly codigo: number
  readonly saida: Buffer
}

/** Roda o git e devolve o código de saída e a saída bruta. Nunca recebe segredo como argumento. */
export function git(raiz: string, args: readonly string[]): Promise<RespostaDoGit> {
  return new Promise((resolver, rejeitar) => {
    execFile(
      'git',
      [...args],
      { cwd: raiz, encoding: 'buffer', maxBuffer: SAIDA_MAXIMA, windowsHide: true },
      (erro, saida) => {
        if (erro === null) resolver({ codigo: 0, saida })
        else if (typeof erro.code === 'number') resolver({ codigo: erro.code, saida })
        else rejeitar(new Error(`não foi possível rodar o git (${args[0] ?? ''})`))
      },
    )
  })
}

export async function linhasDoGit(raiz: string, args: readonly string[]): Promise<string[]> {
  const { saida } = await git(raiz, args)
  return saida
    .toString('utf8')
    .split('\n')
    .filter((linha) => linha !== '')
}

export interface ObjetoDoGit {
  readonly sha: string
  readonly tipo: string
  readonly conteudo: Buffer
}

/**
 * Todo objeto guardado no repositório local: mensagens de commit, árvores e arquivos de todas as branches, do
 * histórico inteiro e do que está preparado para commit. Um segredo apagado num commit posterior continua aqui.
 */
export async function objetosDoRepositorio(raiz: string): Promise<ObjetoDoGit[]> {
  const { saida } = await git(raiz, ['cat-file', '--batch', '--batch-all-objects'])
  const objetos: ObjetoDoGit[] = []
  let posicao = 0
  while (posicao < saida.length) {
    const fimDoCabecalho = saida.indexOf(0x0a, posicao)
    if (fimDoCabecalho === -1) break
    const [sha = '', tipo = '', tamanho = '0'] = saida.toString('latin1', posicao, fimDoCabecalho).split(' ')
    const inicio = fimDoCabecalho + 1
    const fim = inicio + Number(tamanho)
    objetos.push({ sha, tipo, conteudo: saida.subarray(inicio, fim) })
    posicao = fim + 1
  }
  return objetos
}

/** Caminho de cada arquivo conhecido pelo Git (histórico e área de preparação), por SHA do conteúdo. */
export async function caminhosPorSha(raiz: string): Promise<Map<string, string>> {
  const [doHistorico, daPreparacao] = await Promise.all([
    linhasDoGit(raiz, ['rev-list', '--all', '--objects']),
    linhasDoGit(raiz, ['ls-files', '--stage']),
  ])
  const caminhos = new Map<string, string>()
  for (const linha of doHistorico) {
    const separador = linha.indexOf(' ')
    if (separador !== -1) caminhos.set(linha.slice(0, separador), linha.slice(separador + 1))
  }
  for (const linha of daPreparacao) {
    const partes = /^\d+ ([0-9a-f]+) \d+\t(.+)$/.exec(linha)
    if (partes?.[1] !== undefined && partes[2] !== undefined) caminhos.set(partes[1], partes[2])
  }
  return caminhos
}
