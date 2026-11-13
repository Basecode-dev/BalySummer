import type { SaidaPedidoLgpdDoTitular } from '@baly/core/conta'
import { diaMes } from '@/components/app/datas'
import { preencher, rotulosDaLgpd as r } from '@/lib/mensagens'
import { diaMesDoPrazo } from './prazo.ts'

/**
 * Os pedidos LGPD do titular no bloco "Seus dados" do regulamento (S-10) e o arquivo da cópia dos dados. Se o titular
 * pode baixar, quem diz é o núcleo (`pode_baixar`: acesso liberado e ainda nos 7 dias); aqui só o texto. Puro, menos
 * o `ambienteDoNavegador()`, que só roda no clique.
 */
type Pedido = Pick<SaidaPedidoLgpdDoTitular, 'tipo' | 'status' | 'prazo_ate' | 'disponivel_ate' | 'pode_baixar'>

export interface SituacaoDoTitular {
  readonly texto: string
  /** Mostra o botão "Baixar". */
  readonly baixar: boolean
}

export function situacaoDoTitular(p: Pedido): SituacaoDoTitular {
  if (p.status === 'pendente') {
    return { texto: preencher(r.titular_pendente, { data: diaMesDoPrazo(p.prazo_ate) }), baixar: false }
  }
  if (p.status === 'respondido') return { texto: r.titular_respondido, baixar: false }
  if (p.tipo === 'acesso' && p.disponivel_ate !== null) {
    return p.pode_baixar
      ? { texto: preencher(r.titular_pronto, { data: diaMes(p.disponivel_ate) }), baixar: true }
      : { texto: r.titular_vencido, baixar: false }
  }
  return { texto: r.titular_atendido, baixar: false }
}

/** A recusa do download como a Server Action devolve (os textos são os do núcleo). */
export interface FalhaDoDownload {
  readonly erro: string
  readonly mensagem: string
  readonly campos?: Readonly<Record<string, { readonly mensagem: string }>>
}

/**
 * Recusas que tentar de novo não resolve: o prazo para baixar terminou, a cópia não está (mais) liberada ou o pedido não
 * é do titular. A caixa fecha, o texto vai para o aviso do bloco e a lista é relida (a situação do pedido mudou).
 */
const RECUSAS_DEFINITIVAS_DO_DOWNLOAD: ReadonlySet<string> = new Set([
  'download_expirado',
  'dados_nao_liberados',
  'pedido_lgpd_nao_encontrado',
])

/**
 * Onde o erro do download aparece: o da senha (incorreta, ou o campo recusado) embaixo dela, e a caixa leva o foco
 * para ela (o campo foi limpo e o botão estava desligado durante o envio); as recusas definitivas fecham a caixa
 * (`fechar`: o texto vai para o aviso do bloco); o resto (limite, bloqueio, robô, falha interna) no aviso da caixa. A
 * sessão vencida é tratada antes, pela caixa.
 */
export function erroDoDownload(
  falha: FalhaDoDownload,
): { readonly senha: string } | { readonly fechar: string } | { readonly aviso: string } {
  const daSenha = falha.campos?.senha?.mensagem
  if (daSenha !== undefined) return { senha: daSenha }
  if (falha.erro === 'senha_incorreta') return { senha: falha.mensagem }
  if (RECUSAS_DEFINITIVAS_DO_DOWNLOAD.has(falha.erro)) return { fechar: falha.mensagem }
  return { aviso: falha.mensagem }
}

/** Como a caixa "Baixar" fechou: o titular cancelou, o arquivo baixou, ou uma recusa definitiva a fechou. */
export type FimDaCaixaBaixar = 'cancelou' | 'concluiu' | 'recusou'

/** Os alvos do foco no bloco (`null` = não está na tela); os testes passam dublês. */
export interface AlvosDoFoco {
  /** O "Baixar" do pedido (fica desligado enquanto a caixa dele está aberta). */
  baixar(protocolo: string): { focus(): void } | null
  /** O aviso do bloco (o texto do resultado). */
  aviso(): { focus(): void } | null
}

/**
 * Para onde o foco volta quando a caixa "Baixar" fecha (o elemento focado some com ela, e o foco cairia no `body`):
 * ao cancelar, o "Baixar" que abriu a caixa; ao concluir ou na recusa definitiva, o aviso do bloco, com o texto do
 * resultado. Sem o alvo preferido (a lista mudou), o outro. `false`: nenhum dos dois na tela.
 */
export function devolverOFoco(fim: FimDaCaixaBaixar, protocolo: string, alvos: AlvosDoFoco): boolean {
  const alvo =
    fim === 'cancelou' ? (alvos.baixar(protocolo) ?? alvos.aviso()) : (alvos.aviso() ?? alvos.baixar(protocolo))
  alvo?.focus()
  return alvo !== null
}

const NOME_DO_ARQUIVO = /^dados-LGPD-\d{6,12}\.json$/
const NOME_PADRAO = 'dados-LGPD.json'

/** O nome que o núcleo mandou, só se for o esperado (`dados-LGPD-<n>.json`); senão, o padrão. */
export function nomeDoArquivoLgpd(nome: string): string {
  return NOME_DO_ARQUIVO.test(nome) ? nome : NOME_PADRAO
}

/** O que o download usa do navegador (os testes passam dublês). */
export interface AmbienteDoDownload {
  /** Um `<a>` já no documento. */
  criarAncora(): { href: string; download: string; rel: string; click(): void; remove(): void }
  criarUrl(blob: Blob): string
  revogarUrl(url: string): void
  depois(fn: () => void, ms: number): void
}

/**
 * Quanto tempo o endereço `blob:` fica vivo depois do clique: o navegador precisa dele até começar o download (o
 * Safari mais que os outros). Depois é revogado e o arquivo some da memória da página.
 */
const VIDA_DO_ENDERECO_MS = 40_000

function ambienteDoNavegador(): AmbienteDoDownload {
  return {
    criarAncora: () => {
      const a = document.createElement('a')
      a.hidden = true
      document.body.append(a)
      return a
    },
    criarUrl: (blob) => URL.createObjectURL(blob),
    revogarUrl: (url) => {
      URL.revokeObjectURL(url)
    },
    depois: (fn, ms) => {
      setTimeout(fn, ms)
    },
  }
}

/**
 * A cópia dos dados vira um arquivo JSON **no navegador** (um `Blob` e um link `download`), sem passar por Storage
 * nem por URL do servidor: o arquivo só existe na resposta da Server Action e no disco de quem baixou. A CSP não
 * barra: `blob:` num link de download não é carregamento de recurso (nenhuma diretiva vale para ele).
 */
export function baixarArquivoJson(
  nome: string,
  conteudo: unknown,
  amb: AmbienteDoDownload = ambienteDoNavegador(),
): void {
  const blob = new Blob([JSON.stringify(conteudo, null, 2)], { type: 'application/json' })
  const url = amb.criarUrl(blob)
  const a = amb.criarAncora()
  a.href = url
  a.download = nomeDoArquivoLgpd(nome)
  a.rel = 'noopener'
  a.click()
  a.remove()
  amb.depois(() => {
    amb.revogarUrl(url)
  }, VIDA_DO_ENDERECO_MS)
}
