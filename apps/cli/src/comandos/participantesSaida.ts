/**
 * Saída dos comandos `participantes` (frente M; S-24): o que pode ir ao terminal, legível ou em `--json`. Os serviços
 * já devolvem o CPF mascarado e nunca devolvem o caminho da foto; aqui a chave da nota sai só com os 6 últimos
 * caracteres (como na moderação) e a URL assinada da foto nunca é impressa.
 */
import { preencher, textosDaModeracao } from '@baly/core/mensagens'
import { ROTULOS_DO_CUPOM } from '@baly/core/leituras'
import { MOTIVOS_DA_DEVOLUCAO } from '@baly/core/moderacao'
import type {
  SaidaCorrecaoDePontos,
  SaidaCupomDaEquipe,
  SaidaParticipantesListar,
  SaidaParticipantesVer,
  SaidaReavaliacao,
} from '@baly/core/moderacao'
import { ErroDeUso } from '../saida.ts'
import { exigirOpcao } from './contaCli.ts'
import { lerItensCorrigidos } from './moderacao.ts'
import { chaveCurta } from './moderacaoSaida.ts'

const DATA_E_HORA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  dateStyle: 'short',
  timeStyle: 'short',
})
const DATA = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short' })
/** Instante ISO (UTC) → `25/10/2026, 10:00` no horário de São Paulo. */
const quando = (iso: string) => DATA_E_HORA.format(new Date(iso))
const dia = (iso: string) => DATA.format(new Date(iso))
const cupons = (n: number) => `${String(n)} ${n === 1 ? 'cupom' : 'cupons'}`

type Pessoa = SaidaParticipantesListar['itens'][number]
type DaEquipe = { readonly nome: string | null; readonly papel_texto: string } | null

const daEquipe = (p: DaEquipe) =>
  p === null ? 'alguém da equipe' : p.nome === null ? p.papel_texto : `${p.nome} (${p.papel_texto})`

function linhaDaPessoa(p: Pessoa): string {
  return [
    p.nome,
    `CPF ${p.cpf}`,
    p.uf ?? 'sem UF',
    textosDaModeracao.situacao[p.situacao],
    `desde ${dia(p.cadastro_em)}`,
    cupons(p.cupons),
    `id ${p.id}`,
  ].join(' · ')
}

/** A entrada da lista: a busca e o cursor só quando vieram. */
export function entradaDaLista(valores: { readonly busca?: string | undefined; readonly cursor?: string | undefined }) {
  return {
    ...(valores.busca === undefined ? {} : { busca: valores.busca }),
    ...(valores.cursor === undefined ? {} : { cursor: valores.cursor }),
  }
}

/** A lista; o "Mais" repete a busca (o cursor só continua a mesma lista: sem o termo, viria a lista inteira). */
export function textoDaLista(d: SaidaParticipantesListar, busca?: string): string {
  if (d.itens.length === 0) return 'Nenhum participante encontrado.'
  const comBusca = busca === undefined ? '' : `--busca ${JSON.stringify(busca)} `
  return [
    ...d.itens.map(linhaDaPessoa),
    ...(d.proximo_cursor === null ? [] : [`Mais: ${comBusca}--cursor ${d.proximo_cursor}`]),
  ].join('\n')
}

export function textoDaPessoa(d: SaidaParticipantesVer): string {
  const itens = d.cupons.itens.map((c) => {
    const partes = [`${String(c.pontos_declarados)} declarados`]
    if (c.pontos_aprovados !== null) partes.push(`${String(c.pontos_aprovados)} aprovados`)
    if (c.motivo_interno !== null) partes.push(`motivo interno: ${c.motivo_interno.texto}`)
    if (c.reavaliado) partes.push('reavaliado pela gestão')
    return `  ${c.protocolo}  ${quando(c.enviado_em)}  ${ROTULOS_DO_CUPOM[c.status]}  ${partes.join(' · ')}`
  })
  return [
    linhaDaPessoa(d.participante),
    '',
    'Cupons:',
    ...(itens.length === 0 ? ['  nenhum'] : itens),
    ...(d.cupons.proximo_cursor === null ? [] : [`Mais: --cursor ${d.cupons.proximo_cursor}`]),
    ...(itens.length === 0 ? [] : ['Abra um cupom: pnpm cli participantes cupom --protocolo <C-…>']),
  ].join('\n')
}

/** O cupom para o terminal: tudo do serviço, com a chave encurtada ("Copiar chave" é da tela). */
export function cupomDaEquipeParaCli(d: SaidaCupomDaEquipe): SaidaCupomDaEquipe {
  return { ...d, chave: chaveCurta(d.chave) }
}

/** A foto em uso de menor ordem, para o `participantes foto` sem `--foto`. */
export function primeiraFoto(d: SaidaCupomDaEquipe): string | null {
  const [primeira] = [...d.fotos].sort((a, b) => a.ordem - b.ordem)
  return primeira?.foto_id ?? null
}

function linhasDosPontos(d: SaidaCupomDaEquipe): string {
  const partes = [`${String(d.pontos_declarados)} declarados`]
  if (d.pontos_aprovados !== null) partes.push(`${String(d.pontos_aprovados)} aprovados`)
  if (d.pontos_creditados !== null) partes.push(`${String(d.pontos_creditados)} creditados`)
  const teto = d.teto === null ? '' : ` (limitado de ${String(d.teto.de)} para ${String(d.teto.para)})`
  return `Pontos: ${partes.join(' · ')}${teto}`
}

function linhasDaDevolucao(d: SaidaCupomDaEquipe): string[] {
  const v = d.devolucao
  if (v === null) return []
  return [
    `Devolvido para correção por ${daEquipe(v.por)} em ${quando(v.devolvido_em)}: ${v.texto}` +
      (v.justificativa === null ? '' : ` Justificativa: "${v.justificativa}"`),
    ...(v.corrigido_em === null ? [] : [`Corrigido pelo participante em ${quando(v.corrigido_em)}.`]),
  ]
}

/** S-26: a correção dos pontos pela gestão (os itens corrigidos, os pontos, o lançamento, os brindes e a justificativa). */
function linhasDaCorrecaoDaGestao(d: SaidaCupomDaEquipe): string[] {
  const c = d.correcao_gestao
  if (c === null) return []
  const brindes = [
    c.brindes_concedidos === 0 ? null : `${String(c.brindes_concedidos)} concedido(s)`,
    c.brindes_cancelados === 0 ? null : `${String(c.brindes_cancelados)} cancelado(s)`,
    c.brindes_mantidos === 0 ? null : `${String(c.brindes_mantidos)} mantido(s), já enviado(s)`,
  ].filter((parte) => parte !== null)
  return [
    `Pontos corrigidos por ${daEquipe(c.por)} em ${quando(c.em)}: ${String(c.pontos_antes)} → ` +
      `${String(c.pontos_depois)} (lançamento ${lancamento(c.lancamento)}): "${c.justificativa}"`,
    ...(c.itens.length === 0
      ? ['  itens corrigidos: nenhum (cupom estornado)']
      : c.itens.map(
          (i) =>
            `  corrigido: ${i.sku} ${i.nome} ${i.embalagem} ${String(i.qtd)} × ${String(i.pontos_unit)} = ${String(i.pontos)}`,
        )),
    ...(brindes.length === 0 ? [] : [`  brindes: ${brindes.join(' · ')}`]),
  ]
}

/** O lançamento com o sinal: +30, -30 ou 0. */
const lancamento = (n: number) => (n > 0 ? `+${String(n)}` : String(n))

function linhasDaReavaliacao(d: SaidaCupomDaEquipe): string[] {
  const a = d.reavaliacao
  if (a === null) return []
  const interno = a.motivo_interno_antes === null ? '' : ` · motivo interno: ${a.motivo_interno_antes.texto}`
  return [
    `${a.decisao_texto} por ${daEquipe(a.por)} em ${quando(a.em)}: "${a.justificativa}"`,
    `Recusa desfeita: por ${daEquipe(a.recusado_por)} em ${quando(a.recusado_em)}${interno}`,
  ]
}

export function textoDoCupomDaEquipe(d: SaidaCupomDaEquipe): string {
  const p = d.participante
  const loja = [d.loja.nome, d.loja.cidade].filter((parte) => parte !== null)
  const fotos = [...d.fotos].sort((a, b) => a.ordem - b.ordem)
  const pagina = d.pagina
  return [
    `${d.protocolo} · ${d.status_texto} · enviado em ${quando(d.enviado_em)}`,
    `Participante: ${p.nome ?? '(dados excluídos a pedido do titular)'} · CPF ${p.cpf} · ${p.uf ?? 'sem UF'} · ` +
      `${p.situacao_texto} · conta há ${String(p.conta_dias)} dias · ${String(p.cupons_aprovados)} cupons aprovados · ` +
      `id ${p.id}`,
    [
      `Loja ${d.loja.cnpj}`,
      ...loja,
      d.loja.uf,
      `emissão ${d.emissao}`,
      `chave ${d.chave}`,
      `risco ${String(d.risco)}`,
    ].join(' · '),
    ...(d.reenvio_de === null ? [] : [`Reenvio de ${d.reenvio_de}`]),
    ...(d.reenviado_como === null ? [] : [`Reenviado pelo participante como ${d.reenviado_como}`]),
    'Itens:',
    ...d.itens.map(
      (i) =>
        `  ${i.sku} ${i.nome} ${i.embalagem} ${String(i.qtd)} × ${String(i.pontos_unit)} = ${String(i.pontos)}` +
        (i.qtd_aprovada === null ? '' : ` · aprovados: ${String(i.qtd_aprovada)}`) +
        (i.acima_limite ? ' (acima do limite)' : ''),
    ),
    linhasDosPontos(d),
    `Sinais: ${d.sinais.length === 0 ? 'nenhum' : d.sinais.map((s) => s.texto).join(' · ')}`,
    `Página oficial: ${pagina.obrigatoria ? 'OBRIGATÓRIA' : 'opcional'} · ` +
      (pagina.url ?? textosDaModeracao.pagina_sem_endereco) +
      (pagina.resultado_texto === null ? '' : ` · registrada: ${pagina.resultado_texto}`),
    ...(d.reservado_ate === null ? [] : [`Reservado na moderação até ${quando(d.reservado_ate)}`]),
    ...linhasDaDevolucao(d),
    ...(d.decidido_em === null ? [] : [`Decidido por ${daEquipe(d.decidido_por)} em ${quando(d.decidido_em)}`]),
    ...(d.motivo_recusa === null ? [] : [`Motivo que o participante vê: ${d.motivo_recusa}`]),
    ...(d.motivo_interno === null ? [] : [`Motivo interno: ${d.motivo_interno.texto}`]),
    ...linhasDaReavaliacao(d),
    ...linhasDaCorrecaoDaGestao(d),
    `Fotos: ${fotos.length === 0 ? 'nenhuma' : fotos.map((f) => `${String(f.ordem)}) ${f.foto_id}`).join(' · ')}`,
    'Histórico:',
    ...(d.historico.length === 0
      ? ['  nada registrado']
      : d.historico.map((h) => `  ${quando(h.em)} · ${h.rotulo} · ${h.autor.texto}`)),
    ...linhasDasDicas(d),
  ].join('\n')
}

/**
 * As dicas da gestão, pelo que o banco oferece (`pode_reavaliar`, `pode_devolver` e a página exigida na reavaliação):
 * nunca um comando que o banco sempre recusaria. O papel o serviço e o banco conferem.
 */
function linhasDasDicas(d: SaidaCupomDaEquipe): string[] {
  const exigida = d.pagina.exigida_na_reavaliacao
  return [
    ...(d.pode_reavaliar
      ? [
          `Reavaliar (só a gestão, depois de ver a foto${exigida ? ' e conferir a página oficial' : ''}): ` +
            `pnpm cli participantes reavaliar --protocolo ${d.protocolo} --decisao aprovar ` +
            `${exigida ? '--pagina confere ' : ''}--justificativa "…"`,
        ]
      : []),
    ...(d.pode_devolver
      ? [
          `Devolver para correção (só a gestão): pnpm cli moderacao devolver-recusado --protocolo ${d.protocolo} ` +
            `--motivo (${MOTIVOS_DA_DEVOLUCAO.join(' | ')}) --justificativa "…"`,
        ]
      : []),
    ...(d.pode_corrigir
      ? [
          `Corrigir os pontos (só a gestão, depois de ver a foto; uma vez): pnpm cli participantes corrigir-pontos ` +
            `--protocolo ${d.protocolo} --itens sku:qtd[,sku:qtd] --justificativa "…"`,
        ]
      : []),
  ]
}

interface ValoresDaReavaliacao {
  readonly protocolo?: string | undefined
  readonly decisao?: string | undefined
  readonly itens?: string | undefined
  readonly pagina?: string | undefined
  readonly justificativa?: string | undefined
}

/**
 * `participantes reavaliar`: aprovar, ou corrigir só para menos (`--itens sku:qtd,…`), com a justificativa e, quando a
 * página oficial é obrigatória, `--pagina confere`. O serviço e o banco conferem o resto.
 */
export function entradaDaReavaliacao(valores: ValoresDaReavaliacao): Readonly<Record<string, unknown>> {
  const protocolo = exigirOpcao(valores.protocolo, '--protocolo')
  const decisao = exigirOpcao(valores.decisao, '--decisao (aprovar | corrigir)')
  if (decisao !== 'aprovar' && decisao !== 'corrigir') throw new ErroDeUso('--decisao aceita aprovar ou corrigir.')
  if (decisao === 'aprovar' && valores.itens !== undefined) throw new ErroDeUso('--itens só com --decisao corrigir.')
  if (valores.pagina !== undefined && valores.pagina !== 'confere') {
    throw new ErroDeUso('--pagina aceita só confere (a página oficial que confere com o cupom).')
  }
  const justificativa = exigirOpcao(valores.justificativa, '--justificativa (10 a 200 caracteres, sem dado pessoal)')
  return {
    protocolo,
    decisao,
    ...(decisao === 'corrigir' ? { itens: lerItensCorrigidos(exigirOpcao(valores.itens, '--itens')) } : {}),
    ...(valores.pagina === undefined ? {} : { pagina: valores.pagina }),
    justificativa,
  }
}

interface ValoresDaCorrecao {
  readonly protocolo?: string | undefined
  readonly itens?: string | undefined
  readonly justificativa?: string | undefined
}

/**
 * S-26 `participantes corrigir-pontos`: os itens como estão na foto (`--itens sku:qtd,…`; `--itens ""` zera e estorna o
 * cupom) e a justificativa. O serviço e o banco conferem o resto (os pontos de cada produto são os do envio).
 */
export function entradaDaCorrecao(valores: ValoresDaCorrecao): Readonly<Record<string, unknown>> {
  const protocolo = exigirOpcao(valores.protocolo, '--protocolo')
  if (valores.itens === undefined) {
    throw new ErroDeUso('Informe --itens sku:qtd[,sku:qtd] (os itens como estão na foto; --itens "" zera o cupom).')
  }
  const justificativa = exigirOpcao(valores.justificativa, '--justificativa (10 a 200 caracteres, sem dado pessoal)')
  const itens =
    valores.itens.trim() === ''
      ? []
      : lerItensCorrigidos(valores.itens).map(({ sku, qtd_aprovada }) => ({ sku, qtd: qtd_aprovada }))
  return { protocolo, itens, justificativa }
}

/** S-27: o resultado da preparação da busca por celular (só as contagens; nunca um número). */
export function textoDaPreparacao(d: {
  readonly gravados: number
  readonly ignorados: number
  readonly faltam: number
}) {
  return [
    `${String(d.gravados)} celular(es) preparado(s) para a busca`,
    ...(d.ignorados === 0 ? [] : [`${String(d.ignorados)} cifra(s) que não abrem (registradas, sem o número)`]),
    d.faltam === 0 ? 'nada mais a preparar' : `faltam ${String(d.faltam)}`,
  ].join(' · ')
}

export function textoDaCorrecao(d: SaidaCorrecaoDePontos): string {
  const brindes = [
    d.brindes_concedidos === 0 ? null : `${String(d.brindes_concedidos)} brinde(s) concedido(s)`,
    d.brindes_cancelados === 0 ? null : `${String(d.brindes_cancelados)} brinde(s) cancelado(s)`,
    d.brindes_mantidos === 0 ? null : `${String(d.brindes_mantidos)} brinde(s) já enviado(s), mantido(s)`,
  ].filter((parte) => parte !== null)
  return [
    `${d.protocolo} corrigido pela gestão: ${String(d.pontos_antes)} → ${String(d.pontos_depois)} pontos`,
    `lançamento ${lancamento(d.lancamento)}`,
    ...(d.status === 'estornado' ? ['cupom estornado'] : []),
    ...brindes,
  ].join(' · ')
}

export function textoDaReavaliacao(d: SaidaReavaliacao): string {
  const como = d.corrigido ? 'aprovado com correção na reavaliação' : 'aprovado na reavaliação'
  const brindes =
    d.brindes_concedidos === 0
      ? ''
      : ` · ${String(d.brindes_concedidos)} ${d.brindes_concedidos === 1 ? 'brinde concedido' : 'brindes concedidos'}`
  return `${preencher('{protocolo} {como} · {n} pontos creditados', { protocolo: d.protocolo, como, n: d.pontos_creditados })}${brindes}`
}
