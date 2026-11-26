import { z } from 'zod'
import { cursorDoId } from '../conta/avisos.ts'
import { decifrarCelular } from '../cripto/celular.ts'
import type { Cripto } from '../cripto/index.ts'
import { mascararCpf, nomeAbreviado } from '../cripto/mascaras.ts'
import { falha, ok } from '../nucleo/erros.ts'
import type { SobrescritaSql } from '../nucleo/mapaSql.ts'
import { servico } from '../nucleo/servico.ts'
import { decifrarEndereco } from './endereco.ts'
import {
  entradaCancelar,
  entradaConferenciaListar,
  entradaDevolver,
  entradaId,
  saidaCancelar,
  saidaConferenciaListar,
  saidaConferenciaVer,
  saidaConferir,
  saidaDevolver,
  SITUACOES_DO_PERFIL,
  STATUS_DO_RESGATE,
} from './esquemas.ts'
import type { SaidaConferenciaListar, SaidaConferenciaVer } from './esquemas.ts'

/**
 * Conferência dos pedidos de resgate pelo auditor (auditoria_resgates, 10/11, pedido do responsável): o brinde
 * liberado para a entrega (`solicitado`; S-12, regulamento vs3: sozinho, quando o perfil tem endereço e celular) passa
 * pelo auditor antes da logística. Ele lista, abre (endereço e celular decifrados aqui, o e-mail, os pontos, os outros
 * brindes; cada abertura auditada e no teto de endereços), **confirma** (`aprovado`, vai para a logística), **devolve**
 * com um texto para o participante corrigir no Perfil (volta a `disponivel`, aguardando; a correção libera de novo) ou
 * **cancela** com motivo. As regras ficam no banco (papel, estado, conflito de interesse, travas).
 */

/**
 * gestao_audita (12/11): a gestão modera e confere resgates com as mesmas regras do auditor. S-20 (26/11, pedido da
 * Baly): a logística também confere (o banco decide o resto, inclusive o que cada um cancela).
 */
export const PAPEIS_DA_CONFERENCIA = ['auditor', 'gestao', 'logistica'] as const
const PAPEIS = PAPEIS_DA_CONFERENCIA
/** Conta sinalizada depois do pedido: o auditor vê o motivo real (código da equipe, §4.5). */
export const SINALIZADA: SobrescritaSql = { account_flagged: 'conta_sinalizada' }
const CPF_OCULTO = '***.***.***-**'

const status = z.enum(STATUS_DO_RESGATE)
const situacao = z.enum(SITUACOES_DO_PERFIL)
const outrosBrindes = z.array(
  z.object({
    id: z.int().positive(),
    protocolo: z.string(),
    modelo: z.string(),
    status,
    prazo_postagem_ate: z.string().nullable(),
  }),
)

const LISTA = z.object({
  itens: z.array(
    z.object({
      id: z.int().positive(),
      protocolo: z.string(),
      participante: z.string(),
      situacao,
      premio: z.object({ nome: z.string(), modelo: z.string() }),
      pontos: z.int(),
      confirmado_em: z.string().nullable(),
      prazo_postagem_ate: z.string().nullable(),
      atrasado: z.boolean(),
      abertos_da_pessoa: z.int().min(0),
    }),
  ),
  proximo: z.int().positive().nullable(),
})

/** A fila (quem confere): os pedidos em conferência, do mais antigo; o nome sai abreviado; sem endereço nem celular. */
export const listar = servico({
  nome: 'conferencia.listar',
  entrada: entradaConferenciaListar,
  saida: saidaConferenciaListar,
  papeis: PAPEIS,
  executar: async (dados, { sql }) => {
    const r = await sql.chamar('redemptions_for_review', {
      p_cursor: dados.cursor ?? null,
      p_limite: dados.limite ?? 50,
    })
    if (!r.ok) return r
    const lido = LISTA.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const itens = lido.data.itens.map((item) => ({ ...item, participante: nomeAbreviado(item.participante) }))
    const proximo = lido.data.proximo
    return ok<SaidaConferenciaListar>({ itens, proximo_cursor: proximo === null ? null : cursorDoId(proximo) })
  },
})

const DETALHE = z.object({
  ok: z.literal(true),
  id: z.int().positive(),
  protocolo: z.string(),
  status,
  pontos: z.int(),
  confirmado_em: z.string().nullable(),
  prazo_postagem_ate: z.string().nullable(),
  atrasado: z.boolean(),
  premio: z.object({ nome: z.string(), modelo: z.string() }),
  participante: z.object({
    id: z.uuid(),
    nome: z.string(),
    cpf_enc: z.string().nullable(),
    situacao,
    email: z.string().nullable(),
    conta_dias: z.int().min(0),
    acumulado: z.int().min(0),
    cupons_aprovados: z.int().min(0),
  }),
  endereco_enc: z.string().nullable(),
  telefone_enc: z.string().nullable(),
  // S-11 (perfil_editavel): a última troca do endereço ou do celular pelo titular depois da confirmação. Ausente (o
  // banco ainda sem a migração, na janela do deploy) = nenhuma.
  dados_atualizados_em: z.string().nullable().default(null),
  enderecos_outras_contas: z.int().min(0),
  outros_brindes: outrosBrindes,
})

export function cpfMascarado(
  ajuda: { cripto(): Cripto; registrar(detalhe: string): void },
  id: string,
  cifra: string | null,
) {
  if (cifra === null) return CPF_OCULTO
  try {
    return mascararCpf(ajuda.cripto().decifrar(cifra, `profiles.cpf_enc:${id}`))
  } catch {
    ajuda.registrar('cpf_enc_nao_abre')
    return CPF_OCULTO
  }
}

/**
 * O pedido (quem confere, só em conferência): o nome completo e o que o participante informou (endereço com a
 * referência, celular), decifrados só aqui; o CPF mascarado; o e-mail, para falar com ele. Cifra que não abre → nulo,
 * registrado. Conta própria ou ligada → `conflito_interesse` (o banco avisa a gestão).
 */
export const ver = servico({
  nome: 'conferencia.ver',
  entrada: entradaId,
  saida: saidaConferenciaVer,
  erros: ['resgate_nao_encontrado', 'resgate_fora_de_conferencia', 'conflito_interesse'],
  papeis: PAPEIS,
  registrarAcesso: 'conferencia.ver',
  executar: async (dados, ajuda) => {
    const r = await ajuda.sql.chamar('redemption_review_detail', { p_id: dados.id })
    if (!r.ok) return r
    const lido = DETALHE.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const d = lido.data
    const p = d.participante
    const endereco = d.endereco_enc === null ? null : decifrarEndereco(ajuda.cripto(), p.id, d.endereco_enc)
    if (d.endereco_enc !== null && endereco === null) ajuda.registrar('endereco_nao_decifrado')
    let celular: string | null = null
    if (d.telefone_enc !== null) {
      const decifrado = decifrarCelular(ajuda.cripto(), p.id, d.telefone_enc)
      if (decifrado.ok) celular = decifrado.celular
      else ajuda.registrar(decifrado.motivo)
    }
    return ok<SaidaConferenciaVer>({
      id: d.id,
      protocolo: d.protocolo,
      status: d.status,
      pontos: d.pontos,
      premio: d.premio,
      confirmado_em: d.confirmado_em,
      prazo_postagem_ate: d.prazo_postagem_ate,
      atrasado: d.atrasado,
      participante: {
        nome: p.nome,
        cpf: cpfMascarado(ajuda, p.id, p.cpf_enc),
        email: p.email,
        celular,
        situacao: p.situacao,
        conta_dias: p.conta_dias,
        acumulado: p.acumulado,
        cupons_aprovados: p.cupons_aprovados,
      },
      endereco,
      dados_atualizados_em: d.dados_atualizados_em,
      enderecos_outras_contas: d.enderecos_outras_contas,
      outros_brindes: d.outros_brindes,
    })
  },
})

const ERROS_DA_DECISAO = ['resgate_nao_encontrado', 'resgate_fora_de_conferencia', 'conflito_interesse'] as const

/**
 * Confirmar (quem confere): `solicitado` → `aprovado`; o pedido entra na fila da logística. D30 (a decisão vale
 * para o dado que quem confirma viu; S-11 e regulamento_vs3, seção 6): o banco recusa (`resgate_alterado`) quando o
 * pedido mudou depois da última abertura (`conferencia ver`) de quem confirma: o titular trocou o endereço ou o
 * celular, ou o brinde foi liberado de novo (por exemplo, depois de Devolver e de o titular corrigir o Perfil). Como
 * todo pedido tem o evento `solicitado`, confirmar sem nunca ter aberto o pedido também é recusado. Abrir de novo e
 * conferir.
 */
export const confirmar = servico({
  nome: 'conferencia.confirmar',
  entrada: entradaId,
  saida: saidaConferir,
  erros: [...ERROS_DA_DECISAO, 'conta_sinalizada', 'conta_restrita', 'resgate_alterado'],
  papeis: PAPEIS,
  registrarAcesso: 'conferencia.confirmar',
  executar: async (dados, { sql }) => {
    const r = await sql.chamar('release_redemption', { p_id: dados.id }, { sobrescrita: SINALIZADA })
    return r.ok ? ok({ id: dados.id, status: 'aprovado' as const }) : r
  },
})

/**
 * Devolver (quem confere): o pedido volta a `disponivel`, com o texto para o participante corrigir (10 a 400
 * caracteres; vai só para ele, nunca para a auditoria). S-12: o titular corrige no Perfil e, ao salvar, o brinde é
 * liberado de novo (`solicitado`) e os 30 dias recomeçam.
 */
export const devolver = servico({
  nome: 'conferencia.devolver',
  entrada: entradaDevolver,
  saida: saidaDevolver,
  erros: [...ERROS_DA_DECISAO, 'motivo_obrigatorio'],
  papeis: PAPEIS,
  registrarAcesso: 'conferencia.devolver',
  executar: async (dados, { sql }) => {
    const r = await sql.chamar('return_redemption', { p_id: dados.id, p_texto: dados.texto })
    return r.ok ? ok({ id: dados.id, status: 'disponivel' as const }) : r
  },
})

const CANCELADO = z.object({
  ok: z.literal(true),
  id: z.int().positive(),
  status: z.literal('cancelado'),
  pontos_devolvidos: z.int(),
})

/** Cancelar (quem confere, só o pedido em conferência): definitivo, com motivo (10 a 200) e alerta à gestão. */
export const cancelar = servico({
  nome: 'conferencia.cancelar',
  entrada: entradaCancelar,
  saida: saidaCancelar,
  erros: ['motivo_obrigatorio', 'nao_cancelavel', 'resgate_nao_encontrado', 'conflito_interesse'],
  papeis: PAPEIS,
  registrarAcesso: 'conferencia.cancelar',
  executar: async (dados, { sql }) => {
    const r = await sql.chamar('cancel_redemption', { p_id: dados.id, p_motivo: dados.motivo })
    if (!r.ok) return r
    const lido = CANCELADO.safeParse(r.dados)
    if (!lido.success || lido.data.id !== dados.id) return falha('erro_interno')
    const { id, pontos_devolvidos } = lido.data
    return ok({ id, status: 'cancelado' as const, pontos_devolvidos })
  },
})
