import { z } from 'zod'
import { decifrarCelular } from '../cripto/celular.ts'
import { CPF_OCULTO, cpfCompletoDaCifra } from '../cripto/cpfDaEquipe.ts'
import { falha, ok } from '../nucleo/erros.ts'
import { servico } from '../nucleo/servico.ts'
import { decifrarEndereco } from './endereco.ts'
import { entradaPlanilha, saidaPlanilha, STATUS_DA_LOGISTICA } from './esquemas.ts'
import type { SaidaPlanilha, StatusDaLogistica } from './esquemas.ts'

/**
 * S-19 (P-341, 26/11): a planilha da logística, para separar e postar fora do painel. Desde a S-32 (P-397, 29/12), com
 * a situação do filtro da tela (sem ela, todas), o rastreio e a data do envio; o CPF, o celular e o endereço vêm só nos
 * brindes a enviar ("Endereço conferido" e "Separada"). O banco escolhe as linhas (os a enviar primeiro, até 5.000),
 * conta o limite (5 por hora) e alerta a gestão a cada exportação (`logistics_sheet`, pgTAP 051). Aqui: o celular e o
 * endereço decifrados com a AAD do dono (como no `logistica ver`; cifra que não abre → células vazias, registrada sem
 * o dado) e o CSV para o Excel em português: `;`, UTF-8 com BOM, CRLF, toda célula entre aspas e a que começa com `=`,
 * `+`, `-` ou `@` com um apóstrofo na frente (injeção de fórmula, OWASP). Com o CPF inteiro desde 04/12 (P-393: a
 * NF-e do envio exige). O arquivo não fica guardado em
 * lugar nenhum: vai direto para o navegador de quem pediu.
 */

export const COLUNAS_DA_PLANILHA = [
  'Protocolo',
  'Situação',
  'Brinde',
  'Faixa (pontos)',
  'Modelo',
  'Modelo escolhido',
  'Entrega',
  'Liberado em',
  'Prazo de postagem',
  'Atrasado',
  'Nome',
  'CPF',
  'E-mail',
  'Celular',
  'CEP',
  'Logradouro',
  'Número',
  'Complemento',
  'Bairro',
  'Cidade',
  'UF',
  'Ponto de referência',
  // S-32: no fim, para as outras não mudarem de lugar.
  'Código de rastreio',
  'Link de rastreio',
  'Enviada em',
] as const

/** Cada situação como a tela a escreve, e no nome do arquivo. */
const SITUACAO: Readonly<Record<StatusDaLogistica, { readonly rotulo: string; readonly arquivo: string }>> = {
  aprovado: { rotulo: 'Endereço conferido', arquivo: 'endereco-conferido' },
  separado: { rotulo: 'Separada', arquivo: 'separadas' },
  enviado: { rotulo: 'Enviada', arquivo: 'enviadas' },
  entregue: { rotulo: 'Entregue', arquivo: 'entregues' },
  nao_entregue: { rotulo: 'Não entregue', arquivo: 'nao-entregues' },
  cancelado: { rotulo: 'Cancelada', arquivo: 'canceladas' },
}
const ENTREGA = { casa: 'Em casa', retirada: 'Retirada' } as const

const LINHA = z.object({
  id: z.int().positive(),
  protocolo: z.string(),
  status: z.enum(STATUS_DA_LOGISTICA),
  premio: z.string(),
  faixa_pontos: z.int().nullable(),
  modelo: z.string(),
  modelo_escolhido: z.string().nullable(),
  entrega: z.enum(['casa', 'retirada']),
  confirmado_em: z.string().nullable(),
  prazo_postagem_ate: z.string().nullable(),
  atrasado: z.boolean(),
  participante: z.object({
    id: z.uuid(),
    /** Nulo em quem excluiu a conta depois da entrega. */
    nome: z.string().nullable(),
    email: z.string().nullable(),
    cpf_enc: z.string().nullable().default(null),
  }),
  telefone_enc: z.string().nullable(),
  endereco_enc: z.string().nullable(),
  rastreio: z.string().nullable(),
  rastreio_url: z.string().nullable(),
  enviada_em: z.string().nullable(),
})

const RESPOSTA = z.object({
  ok: z.literal(true),
  itens: z.array(LINHA).max(5000),
  cortado: z.boolean(),
  gerado_em: z.string(),
})

/** Fórmula no começo da célula (`=`, `+`, `-`, `@`): o Excel e o LibreOffice a executariam ao abrir. */
const FORMULA = /^[=+\-@]/

/**
 * Texto com cara de JWT (o mesmo padrão do `limpar` do site, `apps/web/lib/servicos/limpar.ts`, que tira da resposta
 * o texto inteiro onde ele aparece): digitado num campo do participante, apagaria a planilha toda. Sai da célula.
 */
const PARECE_JWT = /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g

/**
 * Uma célula do CSV: espaços e caracteres de controle (quebra de linha, tabulação) viram um espaço, sem espaço nas
 * pontas; texto com cara de JWT sai; fórmula no começo ganha um apóstrofo; entre aspas, com as aspas de dentro
 * dobradas.
 */
export function celulaDaPlanilha(valor: string): string {
  const limpo = valor
    .replace(/[\p{Cc}\s]+/gu, ' ')
    .trim()
    .replace(PARECE_JWT, '[removido]')
  const seguro = FORMULA.test(limpo) ? `'${limpo}` : limpo
  return `"${seguro.replaceAll('"', '""')}"`
}

/** O Excel mostraria estes códigos como `1,23E+13` ou cortaria o zero da frente. */
const CODIGO_NUMERICO = /^(?:0\d*|\d{12,})$/

/** S-32: o código de rastreio só com números vai como texto (`="0012…"`); só dígitos entram nessa forma. */
export function celulaDoRastreio(codigo: string): string {
  return CODIGO_NUMERICO.test(codigo) ? `"=""${codigo}"""` : celulaDaPlanilha(codigo)
}

const DATA_E_HORA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/** "20/11/2026 10:05", no horário de Brasília; data que não se lê, vazia. */
function dataEHora(valor: string | null): string {
  if (valor === null) return ''
  const ms = Date.parse(valor)
  return Number.isFinite(ms) ? DATA_E_HORA.format(ms).replace(', ', ' ') : ''
}

/** "01310-100": com o hífen, o Excel guarda o CEP como texto (só com dígitos, cortaria o zero da frente). */
function cepDaPlanilha(cep: string): string {
  const digitos = cep.replace(/\D/g, '')
  return digitos.length === 8 ? `${digitos.slice(0, 5)}-${digitos.slice(5)}` : cep
}

/** `entregas-enviadas-2026-12-29-1530.csv`: o instante em que o banco montou a lista, no horário de Brasília. */
function nomeDoArquivo(status: StatusDaLogistica | undefined, geradoEm: string): string {
  const ms = Date.parse(geradoEm)
  const partes = Number.isFinite(ms) ? DATA_E_HORA.formatToParts(ms) : DATA_E_HORA.formatToParts(0)
  const parte = (tipo: Intl.DateTimeFormatPartTypes) => partes.find((p) => p.type === tipo)?.value ?? '00'
  const situacao = status === undefined ? 'todas' : SITUACAO[status].arquivo
  return `entregas-${situacao}-${parte('year')}-${parte('month')}-${parte('day')}-${parte('hour')}${parte('minute')}.csv`
}

export const planilha = servico({
  nome: 'logistica.planilha',
  entrada: entradaPlanilha,
  saida: saidaPlanilha,
  papeis: ['logistica'],
  registrarAcesso: 'logistica.planilha',
  executar: async ({ status }, ajuda) => {
    // Antes do `aplicar` da planilha_com_filtro, a função com a situação não existe: instabilidade, não defeito.
    const r = await ajuda.sql.chamar('logistics_sheet', { p_status: status ?? null }, { seAusente: 'servico_pausado' })
    if (!r.ok) return r
    const lido = RESPOSTA.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const { itens, cortado, gerado_em } = lido.data
    let enderecosQueNaoAbrem = 0
    let cpfsQueNaoAbrem = 0
    // Um registro por planilha (não um por linha): conta e registra no fim.
    const contar = { cripto: () => ajuda.cripto(), registrar: () => (cpfsQueNaoAbrem += 1) }
    const cpfDaLinha = (dono: string, cifra: string | null) => {
      const cpf = cpfCompletoDaCifra(contar, dono, cifra)
      return cpf === CPF_OCULTO ? '' : cpf
    }
    const motivosDoCelular = new Set<string>()

    const linhas = itens.map((d): string => {
      const dono = d.participante.id
      const endereco = d.endereco_enc === null ? null : decifrarEndereco(ajuda.cripto(), dono, d.endereco_enc)
      if (d.endereco_enc !== null && endereco === null) enderecosQueNaoAbrem += 1
      let celular = ''
      if (d.telefone_enc !== null) {
        const aberto = decifrarCelular(ajuda.cripto(), dono, d.telefone_enc)
        if (aberto.ok) celular = aberto.celular
        else motivosDoCelular.add(aberto.motivo)
      }
      const celulas = [
        d.protocolo,
        SITUACAO[d.status].rotulo,
        d.premio,
        d.faixa_pontos === null ? '' : String(d.faixa_pontos),
        d.modelo,
        d.modelo_escolhido ?? '',
        ENTREGA[d.entrega],
        dataEHora(d.confirmado_em),
        dataEHora(d.prazo_postagem_ate),
        d.atrasado ? 'Sim' : 'Não',
        d.participante.nome ?? '',
        cpfDaLinha(dono, d.participante.cpf_enc),
        d.participante.email ?? '',
        celular,
        endereco === null ? '' : cepDaPlanilha(endereco.cep),
        endereco?.logradouro ?? '',
        endereco?.numero ?? '',
        endereco?.complemento ?? '',
        endereco?.bairro ?? '',
        endereco?.cidade ?? '',
        endereco?.uf ?? '',
        endereco?.referencia ?? '',
      ].map(celulaDaPlanilha)
      return [
        ...celulas,
        celulaDoRastreio(d.rastreio ?? ''),
        celulaDaPlanilha(d.rastreio_url ?? ''),
        celulaDaPlanilha(dataEHora(d.enviada_em)),
      ].join(';')
    })
    // Só o motivo, nunca o dado (nem quantos de quem).
    if (enderecosQueNaoAbrem > 0) ajuda.registrar('endereco_nao_decifrado')
    if (cpfsQueNaoAbrem > 0) ajuda.registrar('cpf_enc_nao_abre')
    for (const motivo of motivosDoCelular) ajuda.registrar(motivo)

    const csv = `﻿${[COLUNAS_DA_PLANILHA.map(celulaDaPlanilha).join(';'), ...linhas].join('\r\n')}\r\n`
    return ok<SaidaPlanilha>({ csv, linhas: linhas.length, cortado, arquivo: nomeDoArquivo(status, gerado_em) })
  },
})
