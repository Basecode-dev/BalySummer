import { z } from 'zod'
import { cursorDoId } from '../conta/avisos.ts'
import { decifrarCelular } from '../cripto/celular.ts'
import { cpfMascaradoDaCifra } from '../cripto/cpfDaEquipe.ts'
import { nomeAbreviado } from '../cripto/mascaras.ts'
import { falha, ok } from '../nucleo/erros.ts'
import { servico } from '../nucleo/servico.ts'
import { PAPEIS_DA_CONFERENCIA, SINALIZADA } from './conferencia.ts'
import { decifrarEndereco } from './endereco.ts'
import {
  entradaConferenciaListar,
  entradaDevolverGrupo,
  entradaGrupo,
  entradaId,
  saidaConferenciaPessoas,
  saidaConferenciaVerPessoa,
  saidaConferirGrupo,
  saidaDevolverGrupo,
  SITUACOES_DO_PERFIL,
  STATUS_DO_RESGATE,
} from './esquemas.ts'
import type { SaidaConferenciaPessoas, SaidaConferenciaVerPessoa } from './esquemas.ts'

/**
 * S-21 (P-346, 26/11, pedido da Baly): "Auditar resgates" por pessoa. A fila tem uma linha por pessoa (os brindes dela
 * em conferência); o pedido abre o **grupo** (os brindes da pessoa em conferência com a mesma entrega e o mesmo
 * endereço); confirmar e devolver valem para o grupo, tudo ou nada; cancelar continua um a um (`conferencia
 * cancelar`). As regras ficam no banco (pgTAP 053): o dono, a situação, o endereço, o conflito de interesse, o teto de
 * endereços (uma leitura por abertura), a D30 por brinde e um aviso só ao participante.
 */

const premio = z.object({ nome: z.string(), modelo: z.string() })
const situacao = z.enum(SITUACOES_DO_PERFIL)

const PESSOAS = z.object({
  itens: z.array(
    z.object({
      id: z.int().positive(),
      participante: z.string(),
      situacao,
      brindes: z.array(z.object({ id: z.int().positive(), protocolo: z.string(), pontos: z.int(), premio })).min(1),
      confirmado_em: z.string().nullable(),
      prazo_postagem_ate: z.string().nullable(),
      atrasado: z.boolean(),
      abertos_da_pessoa: z.int().min(0),
    }),
  ),
  proximo: z.int().positive().nullable(),
})

/** A fila por pessoa (quem confere): da que espera há mais tempo; o nome sai abreviado; sem endereço nem celular. */
export const pessoas = servico({
  nome: 'conferencia.pessoas',
  entrada: entradaConferenciaListar,
  saida: saidaConferenciaPessoas,
  papeis: PAPEIS_DA_CONFERENCIA,
  executar: async (dados, { sql }) => {
    const r = await sql.chamar('redemptions_for_review_by_person', {
      p_cursor: dados.cursor ?? null,
      p_limite: dados.limite ?? 50,
    })
    if (!r.ok) return r
    const lido = PESSOAS.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const itens = lido.data.itens.map((item) => ({ ...item, participante: nomeAbreviado(item.participante) }))
    const proximo = lido.data.proximo
    return ok<SaidaConferenciaPessoas>({ itens, proximo_cursor: proximo === null ? null : cursorDoId(proximo) })
  },
})

const GRUPO = z.object({
  ok: z.literal(true),
  id: z.int().positive(),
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
  enderecos_outras_contas: z.int().min(0),
  brindes: z
    .array(
      z.object({
        id: z.int().positive(),
        protocolo: z.string(),
        status: z.enum(STATUS_DO_RESGATE),
        pontos: z.int(),
        premio,
        confirmado_em: z.string().nullable(),
        prazo_postagem_ate: z.string().nullable(),
        atrasado: z.boolean(),
        dados_atualizados_em: z.string().nullable(),
      }),
    )
    .min(1),
  outros_brindes: z.array(
    z.object({
      id: z.int().positive(),
      protocolo: z.string(),
      modelo: z.string(),
      status: z.enum(STATUS_DO_RESGATE),
      prazo_postagem_ate: z.string().nullable(),
    }),
  ),
})

/**
 * O grupo do brinde aberto (quem confere, só em conferência): o nome completo, o CPF mascarado, o e-mail, o celular e
 * o endereço com a referência decifrados só aqui (cifra que não abre → nulo, registrado); os brindes do grupo e os
 * outros brindes da pessoa. Conta própria ou ligada → `conflito_interesse` (o banco avisa a gestão).
 */
export const verPessoa = servico({
  nome: 'conferencia.verPessoa',
  entrada: entradaId,
  saida: saidaConferenciaVerPessoa,
  erros: ['resgate_nao_encontrado', 'resgate_fora_de_conferencia', 'conflito_interesse'],
  papeis: PAPEIS_DA_CONFERENCIA,
  registrarAcesso: 'conferencia.verPessoa',
  executar: async (dados, ajuda) => {
    const r = await ajuda.sql.chamar('redemption_review_person', { p_id: dados.id })
    if (!r.ok) return r
    const lido = GRUPO.safeParse(r.dados)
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
    return ok<SaidaConferenciaVerPessoa>({
      id: d.id,
      participante: {
        nome: p.nome,
        cpf: cpfMascaradoDaCifra(ajuda, p.id, p.cpf_enc),
        email: p.email,
        celular,
        situacao: p.situacao,
        conta_dias: p.conta_dias,
        acumulado: p.acumulado,
        cupons_aprovados: p.cupons_aprovados,
      },
      endereco,
      enderecos_outras_contas: d.enderecos_outras_contas,
      brindes: d.brindes,
      outros_brindes: d.outros_brindes,
    })
  },
})

const DECIDIDO = z.object({ ok: z.literal(true), ids: z.array(z.int().positive()).min(1) })
const ERROS_DO_GRUPO = [
  'resgate_nao_encontrado',
  'resgate_fora_de_conferencia',
  'conflito_interesse',
  'pedidos_nao_agrupados',
] as const

/**
 * Confirmar o grupo (quem confere): todos `solicitado` → `aprovado`, tudo ou nada; vão juntos para Entregas. D30 por
 * brinde: o banco recusa (`resgate_alterado`) se algum mudou depois da última abertura do grupo por quem confirma.
 */
export const confirmarTodos = servico({
  nome: 'conferencia.confirmarTodos',
  entrada: entradaGrupo,
  saida: saidaConferirGrupo,
  erros: [...ERROS_DO_GRUPO, 'conta_sinalizada', 'conta_restrita', 'resgate_alterado'],
  papeis: PAPEIS_DA_CONFERENCIA,
  registrarAcesso: 'conferencia.confirmarTodos',
  executar: async (dados, { sql }) => {
    const r = await sql.chamar('release_redemptions', { p_ids: dados.ids }, { sobrescrita: SINALIZADA })
    if (!r.ok) return r
    const lido = DECIDIDO.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    return ok({ ids: lido.data.ids, status: 'aprovado' as const })
  },
})

/**
 * Devolver o grupo (quem confere): todos voltam a `disponivel`, com o texto para o participante corrigir (10 a 400;
 * um aviso só, nunca na auditoria). Ele corrige no Perfil e, ao salvar, os brindes voltam para a conferência.
 */
export const devolverTodos = servico({
  nome: 'conferencia.devolverTodos',
  entrada: entradaDevolverGrupo,
  saida: saidaDevolverGrupo,
  erros: [...ERROS_DO_GRUPO, 'motivo_obrigatorio'],
  papeis: PAPEIS_DA_CONFERENCIA,
  registrarAcesso: 'conferencia.devolverTodos',
  executar: async (dados, { sql }) => {
    const r = await sql.chamar('return_redemptions', { p_ids: dados.ids, p_texto: dados.texto })
    if (!r.ok) return r
    const lido = DECIDIDO.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    return ok({ ids: lido.data.ids, status: 'disponivel' as const })
  },
})
