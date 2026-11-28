import {
  BUSCA_MAXIMA,
  BUSCA_MINIMA,
  MOTIVO_MAXIMO,
  MOTIVO_MINIMO,
  MOTIVOS_INTERNOS,
  REGEX_PROTOCOLO_DO_CUPOM,
  ROTULOS_DA_REAVALIACAO,
  TEXTOS_DOS_MOTIVOS_INTERNOS,
} from '@baly/core/moderacao/esquemas'
import type { MotivoInterno, ResultadoPagina } from '@baly/core/moderacao/esquemas'
import { preencher, rotulosDaPlanilha as R, textosDaModeracao } from '@/lib/mensagens'

/**
 * Regras de tela da planilha de participantes (S-24), puras e testadas. **Quem barra é o servidor** (o Zod do serviço
 * e o banco: papel, conflito de interesse, foto vista, página oficial, correção só para menos): aqui só se decide o que
 * a tela oferece e como ela fala, para a gestão não clicar no que vai ser recusado.
 */

/** O selo de cada situação do cupom para a equipe (as palavras do painel: "Recusado", desde a recusa única). */
export const SELO_DO_CUPOM = {
  em_analise: { rotulo: 'Em análise', classe: 'status--analise' },
  aprovado: { rotulo: 'Aprovado', classe: 'status--ok' },
  reprovado: { rotulo: 'Recusado', classe: 'status--erro' },
  estornado: { rotulo: 'Estornado', classe: 'status--erro' },
  // S-14: devolvido ao participante para correção.
  devolvido: { rotulo: 'Devolvido para correção', classe: 'status--alerta' },
} as const

export const SELO_DA_CONTA = { ativo: 'status--ok', sinalizado: 'status--erro', bloqueado: 'status--erro' } as const

// ── O protocolo do atalho e da rota ────────────────────────────────────────────────────────────────────────────────

/** O protocolo digitado (" c-123 ") vira a rota do cupom na planilha; fora do formato `C-<id>`, `null`. */
export function rotaDoCupom(texto: string): `/admin/participantes/cupom/C-${string}` | null {
  const protocolo = texto.trim().toUpperCase()
  return REGEX_PROTOCOLO_DO_CUPOM.test(protocolo) ? `/admin/participantes/cupom/C-${protocolo.slice(2)}` : null
}

/** O protocolo do segmento da URL (`C-12`, `c-12` ou codificado); fora do formato, `null`. */
export function protocoloDaRota(segmento: string): string | null {
  let texto: string
  try {
    texto = decodeURIComponent(segmento)
  } catch {
    return null
  }
  const protocolo = texto.trim().toUpperCase()
  return REGEX_PROTOCOLO_DO_CUPOM.test(protocolo) ? protocolo : null
}

// ── A busca ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A busca pelo nome: vazia volta à lista inteira; de 3 a 60 caracteres depois de aparar, busca; o resto, recusa. */
export function termoDaBusca(
  texto: string,
): { readonly ok: true; readonly termo: string | null } | { readonly ok: false } {
  const termo = texto.trim()
  if (termo === '') return { ok: true, termo: null }
  return termo.length >= BUSCA_MINIMA && termo.length <= BUSCA_MAXIMA ? { ok: true, termo } : { ok: false }
}

/**
 * Os argumentos do "Carregar mais" (`listarParticipantes(termo, cursor)`): o termo da lista que está na tela (o
 * aplicado, não o que está digitado agora: o cursor só continua a mesma lista) e o cursor; sem cursor, nada a pedir.
 */
export function argumentosDoCarregarMais(estado: {
  readonly aplicada: string | null
  readonly valor: string
  readonly cursor: string | null
}): readonly [termo: string, cursor: string] | null {
  return estado.cursor === null ? null : [estado.aplicada ?? '', estado.cursor]
}

// ── Reavaliar ───────────────────────────────────────────────────────────────────────────────────────────────────────
// A página oficial exigida na reavaliação (obrigatória, ou "diverge" registrado na recusa) vem do banco
// (`pagina.exigida_na_reavaliacao`), com a regra da `reapprove_receipt`: a tela só a mostra.

export interface SituacaoDaReavaliacao {
  /** A foto carregou nesta tela (o banco exige a foto vista por quem reavalia nos últimos 30 minutos). */
  readonly fotoVista: boolean
  readonly decisao: 'aprovar' | 'corrigir'
  /** Na correção: algo diminuiu, nada inválido e o total acima de zero (`correcaoEnviavel` da moderação). */
  readonly correcaoEnviavel: boolean
  readonly paginaExigida: boolean
  readonly confere: boolean
  readonly justificativa: string
  /** A caixa "não tem volta". */
  readonly confirmado: boolean
  readonly enviando: boolean
}

export function reavaliacaoEnviavel(s: SituacaoDaReavaliacao): boolean {
  const tamanho = s.justificativa.trim().length
  return (
    s.fotoVista &&
    s.confirmado &&
    !s.enviando &&
    tamanho >= MOTIVO_MINIMO &&
    tamanho <= MOTIVO_MAXIMO &&
    (!s.paginaExigida || s.confere) &&
    (s.decisao === 'aprovar' || s.correcaoEnviavel)
  )
}

/**
 * O texto de cada recusa da reavaliação: o do serviço, menos os da moderação que mandam reprovar ou liberar o cupom
 * (aqui ele já está recusado e não há reserva).
 */
export function textoDaFalhaDaReavaliacao(erro: string, mensagemDoServico: string): string {
  switch (erro) {
    case 'foto_nao_vista':
      return R.erro_foto_nao_vista
    case 'correcao_zera':
      return R.erro_correcao_zera
    case 'conta_impedida':
      return R.erro_conta_impedida
    case 'pagina_pendente':
      return R.erro_pagina_pendente
    case 'motivo_obrigatorio':
      return R.reavaliar_justificativa_erro
    default:
      return mensagemDoServico
  }
}

// ── O histórico do cupom ────────────────────────────────────────────────────────────────────────────────────────────

type Dados = Readonly<Record<string, string | number | boolean | null>>

function ehMotivoInterno(valor: unknown): valor is MotivoInterno {
  return typeof valor === 'string' && (MOTIVOS_INTERNOS as readonly string[]).includes(valor)
}

function ehResultadoPagina(valor: unknown): valor is ResultadoPagina {
  return valor === 'confere' || valor === 'diverge' || valor === 'nao_consegui'
}

function numero(valor: unknown): number | null {
  return typeof valor === 'number' && Number.isFinite(valor) ? valor : null
}

/**
 * O detalhe de uma linha do histórico, pelas chaves que o banco manda de cada ação (`private.audit_chaves`): pontos,
 * crédito, a correção, o motivo interno e a página oficial. O resto (ids, risco, sinais) fica fora da tela.
 */
export function detalheDoHistorico(acao: string, dados: Dados): string | null {
  const partes: string[] = []
  const pontos = numero(dados.pontos)
  const creditados = numero(dados.creditados)
  if (acao === 'cupom_motivo_interno')
    return ehMotivoInterno(dados.motivo) ? TEXTOS_DOS_MOTIVOS_INTERNOS[dados.motivo] : null
  if (acao === 'cupom_reavaliado' && (dados.decisao === 'aprovar' || dados.decisao === 'corrigir'))
    partes.push(ROTULOS_DA_REAVALIACAO[dados.decisao])
  if (acao === 'cupom_recebido' && pontos !== null) partes.push(preencher(R.h_declarados, { n: pontos }))
  if ((acao === 'cupom_aprovado' || acao === 'cupom_reavaliado') && pontos !== null)
    partes.push(preencher(R.h_aprovados, { n: pontos }))
  if (creditados !== null) partes.push(preencher(R.h_creditados, { n: creditados }))
  if (dados.corrigido === true) partes.push(R.h_com_correcao)
  if (ehResultadoPagina(dados.pagina))
    partes.push(preencher(R.h_pagina, { resultado: textosDaModeracao.pagina[dados.pagina] }))
  return partes.length === 0 ? null : partes.join(' · ')
}
