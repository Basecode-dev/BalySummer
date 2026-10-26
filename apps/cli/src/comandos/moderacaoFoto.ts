/**
 * O papel do navegador do auditor na CLI (S-06 M5 e M8; "pode cair"): baixar a foto pela URL de 60 s e entregá-la
 * ao visualizador do sistema ou a um arquivo, e copiar a chave para a área de transferência. Nada daqui imprime a URL,
 * o caminho no Storage nem a chave: as mensagens de erro são fixas.
 */
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as esperar } from 'node:timers/promises'
import { FOTO_MAX_BYTES } from '@baly/core/foto'
import { ErroDeUso } from '../saida.ts'

export type Buscar = (url: string, opcoes: RequestInit) => Promise<Response>

const TEMPO_LIMITE_MS = 15_000

/**
 * Baixa a foto da URL assinada, só se ela for do próprio projeto (mesma origem do `SUPABASE_URL`), sem seguir
 * redirecionamento, até 3 MB e só JPEG (o servidor não decodifica; quem abre é o visualizador do sistema).
 */
export async function baixarFoto(url: string, origemDoProjeto: string, buscar: Buscar = fetch): Promise<Uint8Array> {
  if (!URL.canParse(url) || new URL(url).origin !== new URL(origemDoProjeto).origin) {
    throw new ErroDeUso('A URL da foto não é do Storage do projeto: nada foi baixado.')
  }
  let resposta: Response
  try {
    resposta = await buscar(url, { redirect: 'error', signal: AbortSignal.timeout(TEMPO_LIMITE_MS) })
  } catch {
    throw new ErroDeUso('Não foi possível baixar a foto agora (rede ou tempo esgotado).')
  }
  if (!resposta.ok) throw new ErroDeUso(`O Storage recusou a foto (HTTP ${String(resposta.status)}).`)
  const tamanho = Number(resposta.headers.get('content-length') ?? '0')
  if (tamanho > FOTO_MAX_BYTES) throw new ErroDeUso('A foto é maior que 3 MB: nada foi salvo.')
  const bytes = new Uint8Array(await resposta.arrayBuffer())
  if (bytes.length > FOTO_MAX_BYTES) throw new ErroDeUso('A foto é maior que 3 MB: nada foi salvo.')
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw new ErroDeUso('O arquivo recebido não é JPEG.')
  return bytes
}

/** Grava no arquivo pedido, sem sobrescrever um que já exista. */
export function salvarFoto(arquivo: string, bytes: Uint8Array): void {
  try {
    writeFileSync(arquivo, bytes, { flag: 'wx', mode: 0o600 })
  } catch (erro) {
    const existe = erro instanceof Error && 'code' in erro && erro.code === 'EEXIST'
    throw new ErroDeUso(
      existe ? 'O arquivo indicado já existe: escolha outro nome.' : 'Não foi possível gravar o arquivo.',
    )
  }
}

function abrirNoSistema(arquivo: string): void {
  const programa = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open'
  const filho = spawn(programa, [arquivo], { detached: true, stdio: 'ignore', windowsHide: false })
  filho.on('error', () => undefined)
  filho.unref()
}

const FOTO_TEMPORARIA = /^baly-foto-[0-9a-f]{16}\.jpg$/
/** Quanto o visualizador tem para ler o arquivo antes de ele ser apagado (a CLI espera esse tempo). */
export const ESPERA_ANTES_DE_APAGAR_MS = 15_000
/** Sobra de uma execução interrompida: apagada na próxima `--abrir`. */
const IDADE_DA_SOBRA_MS = 10 * 60_000

export interface OpcoesDeAbrir {
  readonly pasta?: string
  readonly esperaMs?: number
  readonly abrir?: (arquivo: string) => void
  readonly agora?: () => number
}

/** Apaga, sem lançar, um arquivo temporário de foto (o visualizador pode ainda segurá-lo no Windows). */
function apagarSemFalhar(arquivo: string): void {
  try {
    rmSync(arquivo, { force: true })
  } catch {
    // Fica para a varredura da próxima execução.
  }
}

/** As fotos temporárias de execuções anteriores (interrompidas, ou com o arquivo preso) mais velhas que 10 min. */
export function limparFotosTemporarias(pasta: string, agora: number): void {
  for (const nome of readdirSync(pasta)) {
    if (!FOTO_TEMPORARIA.test(nome)) continue
    const arquivo = join(pasta, nome)
    try {
      if (agora - statSync(arquivo).mtimeMs > IDADE_DA_SOBRA_MS) apagarSemFalhar(arquivo)
    } catch {
      // Sumiu entre a listagem e o stat: nada a fazer.
    }
  }
}

/**
 * Grava num arquivo temporário com nome sorteado, entrega ao visualizador de imagens do sistema e o apaga depois de
 * `ESPERA_ANTES_DE_APAGAR_MS` (a foto do cupom não fica no `%TEMP%`); antes, varre as sobras de execuções anteriores.
 */
export async function abrirFoto(bytes: Uint8Array, opcoes: OpcoesDeAbrir = {}): Promise<void> {
  const pasta = opcoes.pasta ?? tmpdir()
  limparFotosTemporarias(pasta, (opcoes.agora ?? Date.now)())
  const arquivo = join(pasta, `baly-foto-${randomBytes(8).toString('hex')}.jpg`)
  salvarFoto(arquivo, bytes)
  try {
    ;(opcoes.abrir ?? abrirNoSistema)(arquivo)
    await esperar(opcoes.esperaMs ?? ESPERA_ANTES_DE_APAGAR_MS)
  } finally {
    apagarSemFalhar(arquivo)
  }
}

/** Copia a chave para a área de transferência pela entrada padrão do programa do sistema (nunca em argumento). */
export function copiarParaAreaDeTransferencia(texto: string): Promise<boolean> {
  const [programa, args]: readonly [string, readonly string[]] =
    process.platform === 'win32'
      ? ['clip', []]
      : process.platform === 'darwin'
        ? ['pbcopy', []]
        : ['xclip', ['-selection', 'clipboard']]
  return new Promise((resolve) => {
    const filho = spawn(programa, args, { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true })
    filho.on('error', () => {
      resolve(false)
    })
    filho.on('close', (codigo) => {
      resolve(codigo === 0)
    })
    filho.stdin.on('error', () => undefined)
    filho.stdin.end(texto)
  })
}
