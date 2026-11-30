import type { z } from 'zod'
import { aadDoCelular } from '../cripto/celular.ts'
import { cpfMascaradoDaCifra } from '../cripto/cpfDaEquipe.ts'
import { rotuloDoCupom, semCpf } from '../leituras/formatos.ts'
import { decomporChave } from '../nfce/chave.ts'
import { falha, ok } from '../nucleo/erros.ts'
import type { CodigoErro } from '../nucleo/erros.ts'
import { textosDaModeracao } from '../nucleo/mensagens.ts'
import { servico } from '../nucleo/servico.ts'
import type { Contexto, PedidoDeLimite, Servico } from '../nucleo/servico.ts'
import type { SessaoVerificada } from '../nucleo/sessao.ts'
import {
  celularDaBusca,
  entradaCelularesPendentes,
  entradaCorrigirPontos,
  entradaParticipantesCupom,
  entradaParticipantesFoto,
  entradaParticipantesListar,
  entradaParticipantesVer,
  entradaPreparoDosCelulares,
  entradaReavaliar,
  PAGINA_DA_PLANILHA,
  pareceCelular,
  protocoloDoCupom,
  ROTULOS_DA_REAVALIACAO,
  ROTULOS_DOS_PAPEIS,
  rotuloDaAcaoDoCupom,
  saidaCelularesPendentes,
  saidaCorrecaoDePontos,
  saidaCupomDaEquipe,
  saidaFoto,
  saidaParticipantesListar,
  saidaParticipantesVer,
  saidaPreparoDosCelulares,
  saidaReavaliacao,
  TEXTOS_DOS_MOTIVOS_INTERNOS,
} from './esquemas.ts'
import type {
  MotivoInterno,
  PapelDaEquipe,
  SaidaCelularesPendentes,
  SaidaCorrecaoDePontos,
  SaidaCupomDaEquipe,
  SaidaFoto,
  SaidaParticipantesListar,
  SaidaParticipantesVer,
  SaidaPreparoDosCelulares,
  SaidaReavaliacao,
} from './esquemas.ts'
import type { AssinadorDeFotos } from './fotos.ts'
import { fotoEmDoisPassos, urlDaPagina } from './leitura.ts'
import {
  ATOR_DA_PLANILHA,
  FUNCOES_SQL_DA_PLANILHA as F,
  respostaCelularesPendentes,
  respostaCelularesPreenchidos,
  respostaCorrecaoDePontos,
  respostaCupomDaEquipe,
  respostaListar,
  respostaPessoa,
  respostaReavaliacao,
  tsCruDoBanco,
} from './planilhaSql.ts'
import { ehSinal, gravidadeDoSinal, parametrosSeguros, textoDoSinal } from './textos.ts'

/**
 * S-24 (27/11, decisão do responsável com a Baly): a planilha de participantes do painel (auditor, auditor
 * administrador e gestão; desde a S-25, de 28/11, também a logística, que é o SAC, só para consultar) e a reavaliação
 * do cupom recusado (só a gestão). As regras ficam no banco (papel, sessão, conflito de interesse, auditoria de cada
 * abertura de pessoa e de cupom, as proteções da moderação na reavaliação); o serviço valida a forma, limita por pessoa
 * da equipe, mascara e monta a saída campo a campo. O `cpf_enc` e o caminho da foto chegam só aqui: o CPF sai mascarado
 * e o caminho nunca sai (nem no registro).
 */

/** S-25: a logística consulta como o auditor (a foto, o motivo interno, os sinais e o risco); reavaliar, só a gestão. */
const PAPEIS = ['auditor', 'logistica', 'gestao'] as const
/** Antes do `aplicar` da migração as funções não existem: instabilidade (registrada), não defeito. */
const COM_ATOR = { ator: ATOR_DA_PLANILHA, seAusente: 'servico_pausado' } as const

/**
 * As leituras, por pessoa da equipe, por hora (contra a raspagem de dados pessoais): a lista e a pessoa como o teto de
 * endereços da logística (120; cada página traz 50 nomes, e a lista não vai à auditoria); o cupom como era o teto de
 * decisões (300); a foto em dobro (600: a tela pede uma URL por exibição, e o cupom pode ter duas fotos). As decisões
 * (reavaliar e corrigir os pontos) ficaram sem limite por hora desde a S-27 (30/11, a pedido da Baly), como a
 * moderação.
 */
export const LIMITES_DA_PLANILHA = {
  listar: 120,
  ver: 120,
  cupom: 300,
  foto: 600,
} as const

function porPessoa(uso: keyof typeof LIMITES_DA_PLANILHA) {
  return (_dados: unknown, { sessao }: { readonly ctx: Contexto; readonly sessao: SessaoVerificada }) =>
    [
      { uso: `planilha_${uso}`, valor: sessao.user_id, maximo: LIMITES_DA_PLANILHA[uso], janela_s: 3600 },
    ] satisfies PedidoDeLimite[]
}

export const ERROS_DO_VER_PARTICIPANTE = [
  'participante_nao_encontrado',
  'conflito_interesse',
] as const satisfies readonly CodigoErro[]
export const ERROS_DO_CUPOM_DA_EQUIPE = [
  'cupom_nao_encontrado',
  'conflito_interesse',
] as const satisfies readonly CodigoErro[]
export const ERROS_DA_FOTO_DA_EQUIPE = [
  'cupom_nao_encontrado',
  'conflito_interesse',
  'foto_indisponivel',
] as const satisfies readonly CodigoErro[]
export const ERROS_DO_REAVALIAR = [
  'cupom_nao_encontrado',
  'cupom_nao_recusado',
  'cupom_reenviado',
  'chave_em_uso',
  'conflito_interesse',
  'teto_decisoes',
  'foto_nao_vista',
  'conta_nao_aprovavel',
  'conta_impedida',
  'pagina_pendente',
  'correcao_invalida',
  'correcao_zera',
  'motivo_obrigatorio',
] as const satisfies readonly CodigoErro[]
export const ERROS_DO_CORRIGIR_PONTOS = [
  'cupom_nao_encontrado',
  'cupom_nao_aprovado',
  'cupom_ja_corrigido',
  'conflito_interesse',
  'foto_nao_vista',
  'conta_nao_aprovavel',
  'conta_impedida',
  'correcao_invalida',
  'correcao_sem_mudanca',
  'teto_de_pontos',
  'motivo_obrigatorio',
] as const satisfies readonly CodigoErro[]

// ── Cursores opacos (o da lista carrega o nome: nunca na URL nem no registro) ───────────────────────────────────────

const CURSOR = /^[A-Za-z0-9_-]{1,800}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

function embalar(prefixo: 'l' | 'p', valor: readonly [string, string | number]): string {
  return Buffer.from(`${prefixo}${JSON.stringify(valor)}`).toString('base64url')
}

function desembalar(prefixo: 'l' | 'p', cursor: string): readonly unknown[] | null {
  if (!CURSOR.test(cursor)) return null
  const texto = Buffer.from(cursor, 'base64url').toString('utf8')
  if (!texto.startsWith(prefixo)) return null
  try {
    const valor: unknown = JSON.parse(texto.slice(1))
    return Array.isArray(valor) && valor.length === 2 ? valor : null
  } catch {
    return null
  }
}

function cursorDaLista(cursor: string): { chave: string; id: string } | null {
  const [chave, id] = desembalar('l', cursor) ?? []
  return typeof chave === 'string' && chave.length <= 400 && typeof id === 'string' && UUID.test(id)
    ? { chave, id }
    : null
}

function cursorDaPessoa(cursor: string): { em: string; id: number } | null {
  const [em, id] = desembalar('p', cursor) ?? []
  const valido =
    typeof em === 'string' && tsCruDoBanco.safeParse(em).success && Number.isSafeInteger(id) && Number(id) > 0
  return valido ? { em, id: Number(id) } : null
}

const cursorInvalido = () => falha('entrada_invalida', { campos: { cursor: 'entrada_invalida' } })

// ── participantes listar e ver ──────────────────────────────────────────────────────────────────────────────────

type Pessoa = z.output<typeof respostaListar>['itens'][number]

function linhaDaPlanilha(ajuda: Parameters<typeof cpfMascaradoDaCifra>[0], p: Pessoa) {
  return {
    id: p.id,
    nome: p.nome ?? '',
    cpf: cpfMascaradoDaCifra(ajuda, p.id, p.cpf_enc),
    uf: p.uf,
    situacao: p.situacao,
    cadastro_em: p.cadastro_em,
    cupons: p.cupons,
  }
}

function motivoInterno(m: { readonly codigo: MotivoInterno } | null) {
  return m === null ? null : { codigo: m.codigo, texto: TEXTOS_DOS_MOTIVOS_INTERNOS[m.codigo] }
}

/**
 * A planilha: 50 por vez, por nome (sem acento nem maiúsculas) e id; a busca é por trecho do nome. S-27: a busca com
 * cara de celular (só dígitos e separadores) vai pelo hash do número completo, sem paginação (até 20, auditada no
 * banco sem o número); o número nunca sai do serviço (nem para o banco nem para o registro).
 */
export const listar = servico({
  nome: 'participantes.listar',
  entrada: entradaParticipantesListar,
  saida: saidaParticipantesListar,
  papeis: PAPEIS,
  limite: porPessoa('listar'),
  registrarAcesso: 'participantes.listar',
  executar: async ({ busca, cursor }, ajuda) => {
    if (busca !== undefined && pareceCelular(busca)) {
      const celular = celularDaBusca(busca)
      if (celular === null || cursor !== undefined) {
        return falha('entrada_invalida', { campos: { busca: 'celular_invalido' } })
      }
      const r = await ajuda.sql.chamar(F.porCelular, { p_hash: ajuda.cripto().hmacCelular(celular) }, COM_ATOR)
      if (!r.ok) return r
      const lido = respostaListar.safeParse(r.dados)
      if (!lido.success) return falha('erro_interno')
      return ok<SaidaParticipantesListar>({
        itens: lido.data.itens.map((p) => linhaDaPlanilha(ajuda, p)),
        proximo_cursor: null,
      })
    }
    const depois = cursor === undefined ? null : cursorDaLista(cursor)
    if (cursor !== undefined && depois === null) return cursorInvalido()
    const r = await ajuda.sql.chamar(
      F.listar,
      {
        p_busca: busca ?? null,
        p_cursor_chave: depois?.chave ?? null,
        p_cursor_id: depois?.id ?? null,
        p_limite: PAGINA_DA_PLANILHA,
      },
      COM_ATOR,
    )
    if (!r.ok) return r
    const lido = respostaListar.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const { itens, proximo } = lido.data
    return ok<SaidaParticipantesListar>({
      itens: itens.map((p) => linhaDaPlanilha(ajuda, p)),
      proximo_cursor: proximo === null ? null : embalar('l', [proximo.chave, proximo.id]),
    })
  },
})

/**
 * A pessoa e os cupons dela, do mais novo. Cada chamada vai para a auditoria no banco (o cursor não tem assinatura);
 * a conta ligada a quem consulta não abre (`conflito_interesse`, com alerta à gestão).
 */
export const ver = servico({
  nome: 'participantes.ver',
  entrada: entradaParticipantesVer,
  saida: saidaParticipantesVer,
  erros: ERROS_DO_VER_PARTICIPANTE,
  papeis: PAPEIS,
  limite: porPessoa('ver'),
  registrarAcesso: 'participantes.ver',
  executar: async ({ id, cursor }, ajuda) => {
    const antes = cursor === undefined ? null : cursorDaPessoa(cursor)
    if (cursor !== undefined && antes === null) return cursorInvalido()
    const r = await ajuda.sql.chamar(
      F.ver,
      { p_user_id: id, p_cursor_em: antes?.em ?? null, p_cursor_id: antes?.id ?? null, p_limite: PAGINA_DA_PLANILHA },
      COM_ATOR,
    )
    if (!r.ok) return r
    const lido = respostaPessoa.safeParse(r.dados)
    if (!lido.success || lido.data.participante.id.toLowerCase() !== id) return falha('erro_interno')
    const { participante, cupons, proximo } = lido.data
    return ok<SaidaParticipantesVer>({
      participante: linhaDaPlanilha(ajuda, participante),
      cupons: {
        itens: cupons.map((c) => ({
          id: c.id,
          protocolo: protocoloDoCupom(c.id),
          status: c.status,
          enviado_em: c.enviado_em,
          decidido_em: c.decidido_em,
          pontos_declarados: c.pontos_declarados,
          pontos_aprovados: c.pontos_aprovados,
          motivo_interno: motivoInterno(c.motivo_interno),
          reavaliado: c.reavaliado,
        })),
        proximo_cursor: proximo === null ? null : embalar('p', [proximo.em, proximo.id]),
      },
    })
  },
})

// ── participantes cupom ─────────────────────────────────────────────────────────────────────────────────────────

type CupomDoBanco = z.output<typeof respostaCupomDaEquipe>
type PessoaDaEquipeDoBanco = { readonly nome: string | null; readonly papel: PapelDaEquipe } | null

function daEquipe(p: PessoaDaEquipeDoBanco) {
  return p === null ? null : { nome: p.nome, papel: p.papel, papel_texto: ROTULOS_DOS_PAPEIS[p.papel] }
}

function autorDoHistorico(autor: CupomDoBanco['historico'][number]['autor']) {
  if (autor === 'participante') return { tipo: 'participante', nome: null, papel: null, texto: 'Participante' } as const
  if (autor === 'sistema') return { tipo: 'sistema', nome: null, papel: null, texto: 'Sistema' } as const
  const papel = ROTULOS_DOS_PAPEIS[autor.papel]
  return {
    tipo: 'equipe',
    nome: autor.nome,
    papel: autor.papel,
    texto: autor.nome === null ? papel : `${autor.nome} (${papel})`,
  } as const
}

/** Só valores simples, com chave de código e texto curto: listas, objetos e textos longos ficam de fora. */
function dadosSimples(dados: Readonly<Record<string, unknown>>): Record<string, string | number | boolean | null> {
  const simples: Record<string, string | number | boolean | null> = {}
  for (const [chave, valor] of Object.entries(dados)) {
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(chave)) continue
    if (typeof valor === 'string' ? valor.length <= 80 : ['number', 'boolean'].includes(typeof valor) || valor === null)
      simples[chave] = valor as string | number | boolean | null
  }
  return simples
}

function montarCupom(c: CupomDoBanco, ajuda: Parameters<typeof cpfMascaradoDaCifra>[0]): SaidaCupomDaEquipe | null {
  const chave = decomporChave(c.chave)
  if (chave === null) return null
  const p = c.participante
  const pagina = c.pagina.resultado
  return {
    id: c.id,
    protocolo: protocoloDoCupom(c.id),
    status: c.status,
    status_texto: rotuloDoCupom(c.status, c.corrigido),
    enviado_em: c.enviado_em,
    emissao: chave.emissao,
    chave: c.chave,
    modelo: chave.documento,
    reenvio_de: c.reenvio_de === null ? null : protocoloDoCupom(c.reenvio_de),
    reenviado_como: c.reenviado_como === null ? null : protocoloDoCupom(c.reenviado_como),
    participante: {
      id: p.id,
      nome: p.nome,
      cpf: cpfMascaradoDaCifra(ajuda, p.id, p.cpf_enc),
      uf: p.uf,
      situacao: p.situacao,
      situacao_texto: textosDaModeracao.situacao[p.situacao],
      conta_dias: p.conta_dias,
      email_confirmado_dias: p.email_confirmado_dias,
      cupons_aprovados: p.cupons_aprovados,
      anonimizado: p.anonimizado,
    },
    loja: {
      cnpj: chave.cnpjFormatado,
      nome: semCpf(c.loja?.nome ?? null),
      cidade: c.loja?.cidade ?? null,
      uf: chave.uf,
    },
    risco: c.risco,
    sinais: (c.sinais ?? []).flatMap(({ codigo, peso, params }) => {
      if (!ehSinal(codigo)) return []
      const seguros = parametrosSeguros(params)
      return [
        { codigo, gravidade: gravidadeDoSinal(codigo, peso), params: seguros, texto: textoDoSinal(codigo, seguros) },
      ]
    }),
    pontos_declarados: c.pontos_declarados,
    pontos_aprovados: c.pontos_aprovados,
    pontos_creditados: c.pontos_creditados,
    corrigido: c.corrigido,
    itens: c.itens.map(({ sku, nome, embalagem, qtd, qtd_aprovada, pontos_unit, pontos, acima_limite }) => ({
      sku,
      nome,
      embalagem,
      qtd,
      qtd_aprovada,
      pontos_unit,
      pontos,
      acima_limite,
    })),
    teto: c.teto,
    fotos: c.fotos.map(({ foto_id, ordem }) => ({ foto_id: foto_id.toLowerCase(), ordem })),
    pagina: {
      obrigatoria: c.pagina.obrigatoria,
      url: urlDaPagina(c.pagina.url),
      resultado: pagina,
      resultado_texto: pagina === null ? null : textosDaModeracao.pagina[pagina],
      exigida_na_reavaliacao: c.pagina.exigida_na_reavaliacao,
    },
    reservado_ate: c.reservado_ate,
    correcao: c.correcao,
    devolucao: c.devolucao === null ? null : { ...c.devolucao, por: daEquipe(c.devolucao.por) },
    decidido_por: daEquipe(c.decidido_por),
    decidido_em: c.decidido_em,
    motivo_recusa: c.status === 'reprovado' ? c.motivo_recusa : null,
    motivo_interno: motivoInterno(c.motivo_interno),
    reavaliacao:
      c.reavaliacao === null
        ? null
        : {
            decisao: c.reavaliacao.decisao,
            decisao_texto: ROTULOS_DA_REAVALIACAO[c.reavaliacao.decisao],
            justificativa: c.reavaliacao.justificativa,
            por: daEquipe(c.reavaliacao.por),
            em: c.reavaliacao.em,
            recusado_por: daEquipe(c.reavaliacao.recusado_por),
            recusado_em: c.reavaliacao.recusado_em,
            motivo_interno_antes: motivoInterno(c.reavaliacao.motivo_interno_antes),
          },
    historico: c.historico.map(({ em, acao, autor, dados }) => ({
      em,
      acao,
      rotulo: rotuloDaAcaoDoCupom(acao),
      autor: autorDoHistorico(autor),
      dados: dadosSimples(dados),
    })),
    // O que a tela oferece vem do banco, com as condições de quem executa (o papel de gestão a tela confere).
    pode_reavaliar: c.pode_reavaliar,
    pode_devolver: c.pode_devolver,
    // S-26: antes do `aplicar`, o banco não devolve a correção nem o quadro (nulo e falso).
    correcao_gestao:
      c.correcao_gestao === null || c.correcao_gestao === undefined
        ? null
        : { ...c.correcao_gestao, por: daEquipe(c.correcao_gestao.por) },
    pode_corrigir: c.pode_corrigir ?? false,
    correcao_previa:
      c.correcao_previa === null || c.correcao_previa === undefined
        ? null
        : {
            produtos: c.correcao_previa.produtos.map(({ sku, nome, embalagem, pontos }) => ({
              sku,
              nome,
              embalagem,
              pontos,
            })),
            acumulado: c.correcao_previa.acumulado,
            creditados: c.correcao_previa.creditados,
            teto: c.correcao_previa.teto,
            teto_cupom: c.correcao_previa.teto_cupom,
            brindes: c.correcao_previa.brindes.map(({ nome, faixa_pontos, status }) => ({
              nome,
              faixa_pontos,
              status,
            })),
          },
  }
}

/** O cupom em qualquer situação, sem reserva nem decisão (cada abertura vai para a auditoria no banco). */
export const cupom = servico({
  nome: 'participantes.cupom',
  entrada: entradaParticipantesCupom,
  saida: saidaCupomDaEquipe,
  erros: ERROS_DO_CUPOM_DA_EQUIPE,
  papeis: PAPEIS,
  limite: porPessoa('cupom'),
  registrarAcesso: 'participantes.cupom',
  executar: async ({ protocolo: id }, ajuda) => {
    const r = await ajuda.sql.chamar(F.cupom, { p_id: id }, COM_ATOR)
    if (!r.ok) return r
    const lido = respostaCupomDaEquipe.safeParse(r.dados)
    if (!lido.success || lido.data.id !== id) return falha('erro_interno')
    const montado = montarCupom(lido.data, ajuda)
    return montado === null ? falha('erro_interno') : ok<SaidaCupomDaEquipe>(montado)
  },
})

// ── participantes foto e reavaliar ──────────────────────────────────────────────────────────────────────────────

/** A foto do cupom da planilha, sem reserva, em dois passos como a moderação (a vista vale para a reavaliação). */
export function criarFotoDaPlanilha(
  fotos: AssinadorDeFotos,
): Servico<SaidaFoto, (typeof ERROS_DA_FOTO_DA_EQUIPE)[number]> {
  return servico({
    nome: 'participantes.foto',
    entrada: entradaParticipantesFoto,
    saida: saidaFoto,
    erros: ERROS_DA_FOTO_DA_EQUIPE,
    papeis: PAPEIS,
    limite: porPessoa('foto'),
    registrarAcesso: 'participantes.foto',
    executar: ({ protocolo: id, foto_id }, ajuda) => {
      const args = { p_id: id, p_foto_id: foto_id }
      return fotoEmDoisPassos(fotos, ajuda, foto_id, {
        caminho: () => ajuda.sql.chamar(F.foto, args, COM_ATOR),
        vista: () => ajuda.sql.chamar(F.fotoVista, args, COM_ATOR),
      })
    },
  })
}

/**
 * Só a gestão: o recusado vira aprovado, tudo ou nada, com as proteções da moderação (o banco confere estado, reenvio,
 * chave livre, conflito, teto, foto vista por quem reavalia, conta, página e a correção só para menos) e o mesmo
 * crédito (teto de 200 e faixas na hora). A justificativa fica fora da auditoria.
 */
export const reavaliar = servico({
  nome: 'participantes.reavaliar',
  entrada: entradaReavaliar,
  saida: saidaReavaliacao,
  erros: ERROS_DO_REAVALIAR,
  papeis: ['gestao'],
  registrarAcesso: 'participantes.reavaliar',
  executar: async (dados, ajuda) => {
    const r = await ajuda.sql.chamar(
      F.reavaliar,
      {
        p_id: dados.protocolo,
        p_decisao: dados.decisao,
        p_itens: dados.decisao === 'corrigir' ? dados.itens : null,
        p_pagina: dados.pagina ?? null,
        p_justificativa: dados.justificativa,
      },
      COM_ATOR,
    )
    if (!r.ok) return r
    const lido = respostaReavaliacao.safeParse(r.dados)
    if (!lido.success || lido.data.id !== dados.protocolo) return falha('erro_interno')
    const { id, pontos_aprovados, pontos_creditados, brindes_concedidos, corrigido } = lido.data
    return ok<SaidaReavaliacao>({
      id,
      protocolo: protocoloDoCupom(id),
      status: 'aprovado',
      pontos_aprovados,
      pontos_creditados,
      brindes_concedidos,
      corrigido,
    })
  },
})

/**
 * S-26 (30/11, decisões do responsável): só a gestão corrige os pontos de um cupom aprovado, para mais ou para menos
 * (a lista vazia zera e estorna), uma vez por cupom. O banco confere tudo (estado, conflito, foto vista por quem
 * corrige, conta, os pontos de cada produto no envio, o teto de 200) e faz o lançamento, as faixas alcançadas e o
 * cancelamento do brinde que deixou de ser devido e ainda não foi enviado. A justificativa fica fora da auditoria.
 */
export const corrigir = servico({
  nome: 'participantes.corrigir',
  entrada: entradaCorrigirPontos,
  saida: saidaCorrecaoDePontos,
  erros: ERROS_DO_CORRIGIR_PONTOS,
  papeis: ['gestao'],
  registrarAcesso: 'participantes.corrigir',
  executar: async (dados, ajuda) => {
    const r = await ajuda.sql.chamar(
      F.corrigir,
      {
        p_id: dados.protocolo,
        p_itens: dados.itens.map(({ sku, qtd }) => ({ sku, qtd })),
        p_justificativa: dados.justificativa,
      },
      COM_ATOR,
    )
    if (!r.ok) return r
    const lido = respostaCorrecaoDePontos.safeParse(r.dados)
    if (!lido.success || lido.data.id !== dados.protocolo) return falha('erro_interno')
    const c = lido.data
    return ok<SaidaCorrecaoDePontos>({
      id: c.id,
      protocolo: protocoloDoCupom(c.id),
      status: c.status,
      direcao: c.direcao,
      pontos_antes: c.pontos_antes,
      pontos_depois: c.pontos_depois,
      lancamento: c.lancamento,
      brindes_concedidos: c.brindes_concedidos,
      brindes_cancelados: c.brindes_cancelados,
      brindes_mantidos: c.brindes_mantidos,
    })
  },
})

// ── S-27: a preparação da busca por celular (só a gestão) ───────────────────────────────────────────────────────────

/** Um lote por chamada (o banco devolve até 500): a tela e a CLI repetem até acabar. */
export const LOTE_DOS_CELULARES = 500

/**
 * Um lote da preparação: o banco devolve os perfis com celular e sem hash (o id e a cifra); o serviço decifra cada um
 * com a AAD do perfil, calcula o HMAC e devolve ao banco, que grava só onde o hash ainda é nulo e a cifra é a mesma. A
 * cifra que não abre (ou o texto fora do formato) é contada e registrada, sem o número. Nada do celular sai daqui.
 */
export const prepararCelulares = servico({
  nome: 'participantes.prepararCelulares',
  entrada: entradaPreparoDosCelulares,
  saida: saidaPreparoDosCelulares,
  papeis: ['gestao'],
  registrarAcesso: 'participantes.prepararCelulares',
  executar: async ({ depois }, ajuda) => {
    const r = await ajuda.sql.chamar(
      F.celularesPendentes,
      { p_limite: LOTE_DOS_CELULARES, p_depois: depois ?? null },
      COM_ATOR,
    )
    if (!r.ok) return r
    const lido = respostaCelularesPendentes.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const cripto = ajuda.cripto()
    const itens: { id: string; telefone_enc: string; hash: string }[] = []
    let ignorados = 0
    for (const { id, telefone_enc } of lido.data.itens) {
      let celular: string | null
      try {
        celular = celularDaBusca(cripto.decifrar(telefone_enc, aadDoCelular(id.toLowerCase())))
      } catch {
        celular = null
      }
      if (celular === null) {
        ignorados += 1
        continue
      }
      itens.push({ id: id.toLowerCase(), telefone_enc, hash: cripto.hmacCelular(celular) })
    }
    if (ignorados > 0)
      ajuda.registrar(`preparar celulares: ${String(ignorados)} cifra(s) que não abrem ou fora do formato`)
    let gravados = 0
    if (itens.length > 0) {
      const g = await ajuda.sql.chamar(F.preencherCelulares, { p_itens: itens }, COM_ATOR)
      if (!g.ok) return g
      const preenchidos = respostaCelularesPreenchidos.safeParse(g.dados)
      if (!preenchidos.success) return falha('erro_interno')
      gravados = preenchidos.data.gravados
    }
    // O próximo lote começa depois do último lido (o que não abriu fica para trás); lote incompleto foi o último.
    const ultimo = lido.data.itens.at(-1)
    return ok<SaidaPreparoDosCelulares>({
      gravados,
      ignorados,
      faltam: Math.max(0, lido.data.faltam - gravados),
      proximo: ultimo === undefined || lido.data.itens.length < LOTE_DOS_CELULARES ? null : ultimo.id.toLowerCase(),
    })
  },
})

/** Quantos perfis com celular ainda não têm o hash (o quadro da gestão na planilha): só a contagem, sem cifra. */
export const celularesPendentes = servico({
  nome: 'participantes.celularesPendentes',
  entrada: entradaCelularesPendentes,
  saida: saidaCelularesPendentes,
  papeis: ['gestao'],
  executar: async (_dados, ajuda) => {
    const r = await ajuda.sql.chamar(F.celularesPendentes, { p_limite: 0, p_depois: null }, COM_ATOR)
    if (!r.ok) return r
    const lido = respostaCelularesPendentes.safeParse(r.dados)
    return lido.success ? ok<SaidaCelularesPendentes>({ faltam: lido.data.faltam }) : falha('erro_interno')
  },
})

export interface ServicosDaPlanilha {
  readonly listar: typeof listar
  readonly ver: typeof ver
  readonly cupom: typeof cupom
  readonly foto: Servico<SaidaFoto, (typeof ERROS_DA_FOTO_DA_EQUIPE)[number]>
  readonly reavaliar: typeof reavaliar
  readonly corrigir: typeof corrigir
  readonly prepararCelulares: typeof prepararCelulares
  readonly celularesPendentes: typeof celularesPendentes
}

export function criarServicosDaPlanilha(extras: { readonly fotos: AssinadorDeFotos }): ServicosDaPlanilha {
  return {
    listar,
    ver,
    cupom,
    foto: criarFotoDaPlanilha(extras.fotos),
    reavaliar,
    corrigir,
    prepararCelulares,
    celularesPendentes,
  }
}
