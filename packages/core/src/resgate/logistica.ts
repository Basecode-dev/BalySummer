import { z } from 'zod'
import { cursorDoId } from '../conta/avisos.ts'
import { decifrarCelular } from '../cripto/celular.ts'
import { nomeAbreviado } from '../cripto/mascaras.ts'
import { falha, ok } from '../nucleo/erros.ts'
import { ehLinkDeRastreio } from '../nucleo/link.ts'
import type { CodigoErro } from '../nucleo/erros.ts'
import type { SobrescritaSql } from '../nucleo/mapaSql.ts'
import { servico } from '../nucleo/servico.ts'
import { cpfCompletoDaCifra } from '../cripto/cpfDaEquipe.ts'
import { decifrarEndereco } from './endereco.ts'
import {
  entradaAvancar,
  entradaCancelar,
  entradaCorrigirRastreio,
  entradaId,
  entradaLogisticaListar,
  entradaLogisticaVer,
  entradaSinalizar,
  saidaAvancar,
  saidaCancelar,
  saidaCorrigirRastreio,
  saidaLogisticaListar,
  saidaLogisticaVer,
  saidaNaoEntregue,
  saidaReenviar,
  saidaSinalizar,
  ORIGENS_DO_RESGATE,
  STATUS_DO_RESGATE,
} from './esquemas.ts'
import type {
  SaidaCorrigirRastreio,
  SaidaLogisticaListar,
  SaidaLogisticaVer,
  SaidaNaoEntregue,
  SaidaReenviar,
} from './esquemas.ts'

/**
 * Logística (S-07; CONTRATO-TELAS L1 a L5) e a sinalização da conta pela gestão (U4). As regras ficam no banco
 * (papel, travas, estados, conta sinalizada, teto de endereços); o serviço valida a forma, abrevia o nome na lista,
 * decifra o endereço só no `logistica ver` e mapeia as recusas. `account_flagged` vira `conta_sinalizada` só aqui
 * (conferir e avançar: código da equipe, §4.5).
 */

/** Conta sinalizada depois do pedido: a logística vê o motivo real (só resta cancelar, §4.4). */
const SINALIZADA: SobrescritaSql = { account_flagged: 'conta_sinalizada' }

const status = z.enum(STATUS_DO_RESGATE)
/** S-09: origem, prazo de postagem e atraso, na lista e no detalhe. */
const prazo = {
  origem: z.enum(ORIGENS_DO_RESGATE),
  prazo_postagem_ate: z.string().nullable(),
  atrasado: z.boolean(),
}

const LISTA = z.object({
  itens: z.array(
    z.object({
      id: z.int().positive(),
      protocolo: z.string(),
      participante: z.string(),
      premio: z.object({ modelo: z.string() }),
      em: z.string(),
      status,
      rastreio: z.string().nullable(),
      ...prazo,
      // resgate_celular (10/11): com padrão, para a lista não cair entre o deploy e o `aplicar`.
      confirmado_em: z.string().nullable().default(null),
      abertos_da_pessoa: z.int().min(0).default(1),
    }),
  ),
  proximo: z.int().positive().nullable(),
})

/**
 * L1 (logística e gestão): sem endereço; o nome completo do banco sai abreviado ("Juliana P."). S-09: com a origem, o
 * prazo de postagem e `atrasado`; `status: 'aguardando_endereco'` filtra os brindes que esperam o endereço.
 */
export const listar = servico({
  nome: 'logistica.listar',
  entrada: entradaLogisticaListar,
  saida: saidaLogisticaListar,
  papeis: ['logistica', 'gestao'],
  executar: async (dados, { sql }) => {
    const r = await sql.chamar('redemptions_for_logistics', {
      p_status: dados.status ?? null,
      p_protocolo: dados.protocolo ?? null,
      p_cursor: dados.cursor ?? null,
      p_limite: dados.limite ?? 20,
    })
    if (!r.ok) return r
    const lido = LISTA.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const itens = lido.data.itens.map((item) => ({ ...item, participante: nomeAbreviado(item.participante) }))
    const proximo = lido.data.proximo
    return ok<SaidaLogisticaListar>({ itens, proximo_cursor: proximo === null ? null : cursorDoId(proximo) })
  },
})

const DETALHE = z.object({
  ok: z.literal(true),
  id: z.int().positive(),
  protocolo: z.string(),
  status,
  pontos: z.int(),
  rastreio: z.string().nullable(),
  ...prazo,
  premio: z.object({ nome: z.string(), modelo: z.string() }),
  // P-393: com padrão, para o detalhe não cair entre o deploy e o `aplicar` da cpf_na_logistica.
  participante: z.object({ id: z.uuid(), nome: z.string(), cpf_enc: z.string().nullable().default(null) }),
  endereco_enc: z.string().nullable(),
  enderecos_outras_contas: z.int().min(0),
  // resgate_celular (10/11): com padrão, para o detalhe não cair entre o deploy e o `aplicar`.
  telefone_enc: z.string().nullable().default(null),
  confirmado_em: z.string().nullable().default(null),
  outros_brindes: z
    .array(
      z.object({
        id: z.int().positive(),
        protocolo: z.string(),
        modelo: z.string(),
        status,
        prazo_postagem_ate: z.string().nullable(),
      }),
    )
    .default([]),
  eventos: z.array(z.object({ status, em: z.string(), por: z.string().nullable() })),
  // S-16: com padrão, para o detalhe não cair entre o deploy e o `aplicar` da rastreio_link.
  rastreio_url: z
    .unknown()
    .optional()
    .transform((link) => (ehLinkDeRastreio(link) ? link : null)),
  // S-13: com padrão, para o detalhe não cair entre o deploy e o `aplicar` da estoque_por_modelo.
  por_modelo: z.boolean().default(false),
  modelo_escolhido: z.object({ id: z.int().positive(), nome: z.string() }).nullable().default(null),
  modelos_disponiveis: z.array(z.object({ id: z.int().positive(), nome: z.string(), disponivel: z.int() })).default([]),
  cupons_aprovados: z.object({
    itens: z.array(
      z.object({
        protocolo: z.string(),
        emissao: z.string(),
        loja: z.object({ cnpj: z.string(), uf: z.string(), nome: z.string().nullable() }),
        pontos: z.int(),
        aprovado_em: z.string().nullable(),
      }),
    ),
    proximo_antes_de: z.int().positive().nullable(),
  }),
})

/**
 * L2 (só logística): o endereço é decifrado aqui, com a AAD do dono; cada leitura vai para a auditoria e conta no
 * teto de 120 por hora (`address_cap` devolvido → `limite_excedido`). Cifra que não abre → `endereco: null`.
 * resgate_celular (10/11): o celular do pedido (ou o do perfil, no pedido antigo), decifrado e completo; o ponto de
 * referência vem no endereço; os outros brindes da mesma pessoa, para juntar num envio só. P-393 (04/12): o CPF
 * inteiro, para a NF-e do envio.
 */
export const ver = servico({
  nome: 'logistica.ver',
  entrada: entradaLogisticaVer,
  saida: saidaLogisticaVer,
  erros: ['resgate_nao_encontrado'],
  papeis: ['logistica'],
  registrarAcesso: 'logistica.ver',
  executar: async (dados, ajuda) => {
    const r = await ajuda.sql.chamar('redemption_detail_logistics', {
      p_id: dados.id,
      p_antes_de: dados.cursor ?? null,
      p_limite: dados.limite ?? 20,
    })
    if (!r.ok) return r
    const lido = DETALHE.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const d = lido.data
    const endereco =
      d.endereco_enc === null ? null : decifrarEndereco(ajuda.cripto(), d.participante.id, d.endereco_enc)
    if (d.endereco_enc !== null && endereco === null) ajuda.registrar('endereco_nao_decifrado')
    let celular: string | null = null
    if (d.telefone_enc !== null) {
      const lido = decifrarCelular(ajuda.cripto(), d.participante.id, d.telefone_enc)
      if (lido.ok) celular = lido.celular
      else ajuda.registrar(lido.motivo)
    }
    const proximo = d.cupons_aprovados.proximo_antes_de
    return ok<SaidaLogisticaVer>({
      id: d.id,
      protocolo: d.protocolo,
      status: d.status,
      pontos: d.pontos,
      premio: d.premio,
      destinatario: d.participante.nome,
      cpf: cpfCompletoDaCifra(ajuda, d.participante.id, d.participante.cpf_enc),
      endereco,
      enderecos_outras_contas: d.enderecos_outras_contas,
      celular,
      confirmado_em: d.confirmado_em,
      outros_brindes: d.outros_brindes,
      eventos: d.eventos,
      rastreio: d.rastreio,
      rastreio_url: d.rastreio_url,
      origem: d.origem,
      prazo_postagem_ate: d.prazo_postagem_ate,
      atrasado: d.atrasado,
      por_modelo: d.por_modelo,
      modelo_escolhido: d.modelo_escolhido,
      modelos_disponiveis: d.modelos_disponiveis,
      cupons_aprovados: {
        itens: d.cupons_aprovados.itens.map(({ protocolo, emissao, loja, pontos, aprovado_em }) => ({
          protocolo,
          emissao,
          loja: { cnpj: loja.cnpj, nome: loja.nome, uf: loja.uf },
          pontos,
          aprovado_em,
        })),
        proximo_cursor: proximo === null ? null : cursorDoId(proximo),
      },
    })
  },
})

const ERROS_DO_ESTADO = [
  'resgate_nao_encontrado',
  'conta_sinalizada',
  'conta_restrita',
] as const satisfies readonly CodigoErro[]

const AVANCO = z.object({
  ok: z.literal(true),
  id: z.int().positive(),
  status: z.enum(['separado', 'enviado', 'entregue']),
  rastreio: z.string().nullable(),
  // S-16: sem a chave (banco antes da rastreio_link), nulo.
  rastreio_url: z.string().nullable().default(null),
  modelo: z.object({ id: z.int().positive(), nome: z.string() }).optional(),
})

/**
 * L4 (só logística): aprovado → separado → enviado (rastreio obrigatório) → entregue. S-13: na separação de um ioiô,
 * o modelo é obrigatório (com saldo); o `p_modelo_id` só vai quando veio, para os outros avanços funcionarem também
 * antes do `aplicar` da estoque_por_modelo.
 */
export const avancar = servico({
  nome: 'logistica.avancar',
  entrada: entradaAvancar,
  saida: saidaAvancar,
  erros: [
    ...ERROS_DO_ESTADO,
    'rastreio_obrigatorio',
    'link_de_rastreio_obrigatorio',
    'link_de_rastreio_invalido',
    'resgate_em_conferencia',
    'resgate_final',
    'modelo_obrigatorio',
    'modelo_sem_saldo',
    'modelo_nao_encontrado',
  ],
  papeis: ['logistica'],
  registrarAcesso: 'logistica.avancar',
  executar: async (dados, { sql }) => {
    const r = await sql.chamar(
      'advance_redemption',
      {
        p_id: dados.id,
        p_rastreio: dados.rastreio ?? null,
        ...(dados.modelo_id === undefined ? {} : { p_modelo_id: dados.modelo_id }),
        // S-16: só quando veio (os outros avanços funcionam também antes do `aplicar` da rastreio_link).
        ...(dados.rastreio_url === undefined ? {} : { p_rastreio_url: dados.rastreio_url }),
      },
      { sobrescrita: SINALIZADA },
    )
    if (!r.ok) return r
    const lido = AVANCO.safeParse(r.dados)
    if (!lido.success || lido.data.id !== dados.id) return falha('erro_interno')
    const { id, status: novo, rastreio, rastreio_url, modelo } = lido.data
    return ok({ id, status: novo, rastreio, rastreio_url, modelo: modelo ?? null })
  },
})

const CORRECAO = z.object({
  ok: z.literal(true),
  id: z.int().positive(),
  protocolo: z.string(),
  rastreio: z.string(),
  rastreio_url: z.string(),
  alterado: z.boolean(),
})

/**
 * S-16 (só logística): corrige o código e o link do brinde **enviado**; o banco avisa o participante de novo (sino e
 * e-mail), a não ser que nada tenha mudado. Tem as barreiras do reenvio: conflito de interesse e conta sinalizada ou
 * bloqueada.
 */
export const corrigirRastreio = servico({
  nome: 'logistica.corrigirRastreio',
  entrada: entradaCorrigirRastreio,
  saida: saidaCorrigirRastreio,
  erros: [
    'resgate_nao_encontrado',
    'rastreio_nao_editavel',
    'rastreio_obrigatorio',
    'link_de_rastreio_obrigatorio',
    'link_de_rastreio_invalido',
    'conflito_interesse',
    'conta_sinalizada',
    'conta_restrita',
  ],
  papeis: ['logistica'],
  registrarAcesso: 'logistica.corrigirRastreio',
  executar: async (dados, { sql }) => {
    const r = await sql.chamar(
      'update_redemption_tracking',
      { p_id: dados.id, p_rastreio: dados.rastreio, p_rastreio_url: dados.rastreio_url },
      { sobrescrita: SINALIZADA },
    )
    if (!r.ok) return r
    const lido = CORRECAO.safeParse(r.dados)
    if (!lido.success || lido.data.id !== dados.id) return falha('erro_interno')
    const { id, protocolo, rastreio, rastreio_url, alterado } = lido.data
    return ok<SaidaCorrigirRastreio>({ id, protocolo, rastreio, rastreio_url, alterado })
  },
})

/**
 * S-12 (regulamento vs3): os dois desfechos do brinde **enviado**, só da logística (os papéis do `avancar`). As duas
 * funções (migração regulamento_vs3) recusam com os códigos do `avancar` para pedido inexistente
 * (`resgate_nao_encontrado`) e para qualquer status fora de `enviado` (`resgate_final`; não há `not_released` aqui). O
 * banco grava o sino, a auditoria com alerta à gestão e, no "não entregue", o e-mail só com o protocolo; nada de dado
 * pessoal na resposta.
 */
const ERROS_DO_DESFECHO = ['resgate_nao_encontrado', 'resgate_final'] as const

/**
 * O reenvio tem também as barreiras da conferência e do avanço: a conta própria ou ligada à de quem reenvia é recusada
 * com o motivo devolvido `conflict_of_interest` (com alerta à gestão; `conflito_interesse`, como na conferência), e a
 * conta sinalizada ou bloqueada pelo `private.dono_liberado` (`conta_sinalizada`, código da equipe, ou `conta_restrita`).
 */
const ERROS_DO_REENVIO = [...ERROS_DO_DESFECHO, 'conflito_interesse', 'conta_sinalizada', 'conta_restrita'] as const

const NAO_ENTREGUE = z.object({
  ok: z.literal(true),
  id: z.int().positive(),
  protocolo: z.string(),
  status: z.literal('nao_entregue'),
})

/**
 * "Não entregue (3 tentativas)" (regulamento 9.11): enviado → `nao_entregue`, encerrado sem reenvio. Não recusa a
 * conta sinalizada ou bloqueada (registra um fato, como o cancelamento).
 */
export const naoEntregue = servico({
  nome: 'logistica.naoEntregue',
  entrada: entradaId,
  saida: saidaNaoEntregue,
  erros: ERROS_DO_DESFECHO,
  papeis: ['logistica'],
  registrarAcesso: 'logistica.naoEntregue',
  executar: async (dados, { sql }) => {
    const r = await sql.chamar('close_redemption_undelivered', { p_id: dados.id }, { ator: 'p_actor' })
    if (!r.ok) return r
    const lido = NAO_ENTREGUE.safeParse(r.dados)
    if (!lido.success || lido.data.id !== dados.id) return falha('erro_interno')
    const { id, protocolo, status: novo } = lido.data
    return ok<SaidaNaoEntregue>({ id, protocolo, status: novo })
  },
})

const REENVIO = z.object({
  ok: z.literal(true),
  id: z.int().positive(),
  protocolo: z.string(),
  status: z.literal('separado'),
})

/**
 * "Extraviado ou avariado" (regulamento 9.9): enviado → `separado`, sem rastreio (o antigo fica na auditoria), para
 * ser enviado de novo pelo `avancar` com o rastreio novo.
 */
export const reenviar = servico({
  nome: 'logistica.reenviar',
  entrada: entradaId,
  saida: saidaReenviar,
  erros: ERROS_DO_REENVIO,
  papeis: ['logistica'],
  registrarAcesso: 'logistica.reenviar',
  executar: async (dados, { sql }) => {
    const r = await sql.chamar('resend_redemption', { p_id: dados.id }, { ator: 'p_actor', sobrescrita: SINALIZADA })
    if (!r.ok) return r
    const lido = REENVIO.safeParse(r.dados)
    if (!lido.success || lido.data.id !== dados.id) return falha('erro_interno')
    const { id, protocolo, status: novo } = lido.data
    return ok<SaidaReenviar>({ id, protocolo, status: novo })
  },
})

const CANCELADO = z.object({
  ok: z.literal(true),
  id: z.int().positive(),
  status: z.literal('cancelado'),
  pontos_devolvidos: z.int(),
})

/**
 * L5 (só logística): de aguardando_endereco, aprovado ou separado, com motivo; alerta à gestão. O brinde da faixa não
 * debitou nada (`pontos_devolvidos: 0`); o resgate antigo ainda devolve os pontos. S-20: a logística também confere, e
 * o pedido em conferência (`solicitado`) também se cancela por aqui, com o conflito de interesse.
 */
export const cancelar = servico({
  nome: 'logistica.cancelar',
  entrada: entradaCancelar,
  saida: saidaCancelar,
  erros: ['motivo_obrigatorio', 'nao_cancelavel', 'resgate_nao_encontrado', 'conflito_interesse'],
  papeis: ['logistica'],
  registrarAcesso: 'logistica.cancelar',
  executar: async (dados, { sql }) => {
    const r = await sql.chamar('cancel_redemption', { p_id: dados.id, p_motivo: dados.motivo })
    if (!r.ok) return r
    const lido = CANCELADO.safeParse(r.dados)
    if (!lido.success || lido.data.id !== dados.id) return falha('erro_interno')
    const { id, pontos_devolvidos } = lido.data
    return ok({ id, status: 'cancelado' as const, pontos_devolvidos })
  },
})

const SINALIZACAO = z.object({ ok: z.literal(true), situacao: z.enum(['sinalizado', 'bloqueado']), novo: z.boolean() })

/**
 * `participante sinalizar` (U4, só gestão): pelo protocolo de um cupom ou de um resgate; idempotente; nenhum aviso ao
 * participante; os cupons dele na fila ganham o sinal `conta_sinalizada` (no banco, na mesma transação).
 */
export const sinalizar = servico({
  nome: 'participante.sinalizar',
  entrada: entradaSinalizar,
  saida: saidaSinalizar,
  erros: ['resgate_nao_encontrado', 'cupom_nao_encontrado', 'motivo_obrigatorio'],
  papeis: ['gestao'],
  registrarAcesso: 'participante.sinalizar',
  executar: async (dados, { sql }) => {
    const r = await sql.chamar(
      'flag_participant',
      { p_protocolo: dados.protocolo, p_motivo: dados.motivo },
      { ator: 'p_actor' },
    )
    if (!r.ok) return r
    const lido = SINALIZACAO.safeParse(r.dados)
    return lido.success ? ok({ situacao: lido.data.situacao, novo: lido.data.novo }) : falha('erro_interno')
  },
})
