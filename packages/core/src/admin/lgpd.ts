import { z } from 'zod'
import { cursorDoId, esquemaCursor } from '../conta/avisos.ts'
import { MOTIVOS_DA_RESPOSTA_LGPD, STATUS_LGPD, TIPOS_LGPD } from '../conta/esquemas.ts'
import { fimDoDiaEmSaoPaulo, situacaoDoPrazo } from '../conta/prazos.ts'
import { classificarErroDoAuth, detalheDoAuth } from '../conta/regras.ts'
import type { TransporteDeEmail } from '../email/envio.ts'
import { emailDaExclusao } from '../email/modelos.ts'
import { falha, ok } from '../nucleo/erros.ts'
import { servico } from '../nucleo/servico.ts'
import type { AjudaComSessao } from '../nucleo/servico.ts'
import {
  entradaLgpdProtocolo,
  entradaLgpdResponder,
  SITUACOES_DA_CONTA_LGPD,
  saidaLgpdExcluir,
  saidaLgpdLiberar,
  saidaLgpdListar,
  saidaLgpdResponder,
  saidaLgpdVer,
  STATUS_DO_BRINDE_A_CANCELAR,
} from './esquemas.ts'
import type { SaidaLgpdVer, TravaDaExclusao } from './esquemas.ts'

/**
 * Atendimento LGPD pela gestão (S-10, P-298; migração `lgpd_gestao` da frente B). Só a gestão, com `aal2`; toda leitura
 * e ação registra o acesso (Marco Civil). A gestão nunca vê os dados do titular: libera a cópia, que ele baixa no site.
 * O `user_id` que a exclusão recebe do banco fica só aqui (para o Auth): não sai na resposta nem vai ao registro.
 */

/** Ban do login na exclusão: 100 anos (o banco confere ao menos 1 ano no `lgpd_login_encerrado`). */
export const BAN_DA_EXCLUSAO = '876000h'

/** O e-mail que fica no Auth depois da exclusão (o banco confere este endereço no `lgpd_login_encerrado`). */
export function emailDaContaExcluida(userId: string): string {
  return `excluido-${userId}@excluido.invalid`
}

const DIA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const INSTANTE = z.string().nullable()

/** As colunas do pedido como o banco devolve (`prazo_ate` é `date`), na lista e no detalhe. */
const PEDIDO_DO_BANCO = z.object({
  protocolo: z.string(),
  tipo: z.enum(TIPOS_LGPD),
  status: z.enum(STATUS_LGPD),
  em: z.string(),
  prazo_ate: DIA,
  executado_em: INSTANTE,
  disponivel_ate: INSTANTE,
  baixado_em: INSTANTE,
  resposta_motivo: z.enum(MOTIVOS_DA_RESPOSTA_LGPD).nullable(),
  login_encerrado_em: INSTANTE,
})
type PedidoDoBanco = z.output<typeof PEDIDO_DO_BANCO>

/**
 * Exclusão executada com o acesso ainda não encerrado: os dados já foram apagados, mas o Auth falhou (ou o banco não
 * gravou o fim do login). A gestão repete a exclusão no pedido para concluir.
 */
function aConcluir(p: Pick<PedidoDoBanco, 'tipo' | 'status' | 'login_encerrado_em'>): boolean {
  return p.tipo === 'exclusao' && p.status === 'executado' && p.login_encerrado_em === null
}

/** O prazo como fim do dia em São Paulo (como o `conta.perfil`) e a situação dele, só no pendente. */
function pedidoDaGestao<P extends Omit<PedidoDoBanco, 'login_encerrado_em'>>(p: P) {
  return {
    ...p,
    prazo_ate: fimDoDiaEmSaoPaulo(p.prazo_ate),
    prazo_situacao: p.status === 'pendente' ? situacaoDoPrazo(p.prazo_ate) : null,
  }
}

// ── Listar (W1) ────────────────────────────────────────────────────────────────────────────────────────────────────

export const entradaLgpdListar = z.strictObject({
  cursor: esquemaCursor.optional(),
  limite: z.number().int().min(1).max(200).optional(),
})

const LISTA_DO_BANCO = z.object({
  itens: z.array(PEDIDO_DO_BANCO),
  proximo_antes_de: z.number().int().nullable(),
  pendentes: z.int().min(0),
  vencendo: z.int().min(0),
  vencidos: z.int().min(0),
  a_concluir: z.int().min(0),
})

/**
 * `admin lgpd listar` (W1; S-10): por cursor, até 200; os totais (pendentes, vencendo, vencidos e as exclusões com o
 * acesso a encerrar) para o topo e o menu. Cada item diz se está `a_concluir`; a data do fim do login não sai.
 */
export const lgpdListar = servico({
  nome: 'admin.lgpdListar',
  entrada: entradaLgpdListar,
  saida: saidaLgpdListar,
  papeis: ['gestao'],
  // P-107: todo serviço da equipe que lê dado de pessoas registra o acesso (S-08; Marco Civil).
  registrarAcesso: 'admin.lgpdListar',
  executar: async (dados, ajuda) => {
    const r = await ajuda.sql.chamar(
      'lgpd_requests_list',
      { p_antes_de: dados.cursor ?? null, p_limite: dados.limite ?? 20 },
      { ator: 'p_actor' },
    )
    if (!r.ok) return r
    const lida = LISTA_DO_BANCO.safeParse(r.dados)
    if (!lida.success) return falha('erro_interno')
    const { itens, proximo_antes_de, pendentes, vencendo, vencidos, a_concluir } = lida.data
    return ok({
      itens: itens.map(({ login_encerrado_em, ...p }) => ({
        ...pedidoDaGestao(p),
        a_concluir: aConcluir({ ...p, login_encerrado_em }),
      })),
      proximo_cursor: proximo_antes_de === null ? null : cursorDoId(proximo_antes_de),
      pendentes,
      vencendo,
      vencidos,
      a_concluir,
    })
  },
})

// ── Ver ────────────────────────────────────────────────────────────────────────────────────────────────────────────

const DETALHE_DO_BANCO = PEDIDO_DO_BANCO.extend({
  executado_por_nome: z.string().nullable(),
  conta: z.enum(SITUACOES_DA_CONTA_LGPD),
  acesso_pendente: z.string().nullable(),
  cupons_na_fila: z.array(z.string()),
  cupons_na_fila_total: z.int().min(0),
  brindes_a_caminho: z.array(z.string()),
  brindes_a_cancelar: z.array(z.object({ protocolo: z.string(), status: z.enum(STATUS_DO_BRINDE_A_CANCELAR) })),
  brindes_entregues: z.int().min(0),
})
type DetalheDoBanco = z.output<typeof DETALHE_DO_BANCO>

/**
 * O que impede excluir agora, só na exclusão pendente, na ordem das recusas do `lgpd_anonymize`: conta sinalizada ou
 * bloqueada (só resta responder), acesso do titular ainda não entregue, cupons na fila (com os que passaram da lista),
 * brindes a caminho. O banco recusa de novo, sob trava: isto só diz à tela o que mostrar.
 */
function travasDaExclusao(d: DetalheDoBanco): TravaDaExclusao[] {
  if (d.tipo !== 'exclusao' || d.status !== 'pendente') return []
  const travas: TravaDaExclusao[] = []
  if (d.conta === 'sinalizada' || d.conta === 'bloqueada') travas.push({ tipo: 'conta', conta: d.conta })
  if (d.acesso_pendente !== null) travas.push({ tipo: 'acesso_pendente', protocolo: d.acesso_pendente })
  if (d.cupons_na_fila_total > 0) {
    travas.push({
      tipo: 'cupons_na_fila',
      protocolos: d.cupons_na_fila,
      mais: Math.max(0, d.cupons_na_fila_total - d.cupons_na_fila.length),
    })
  }
  if (d.brindes_a_caminho.length > 0) travas.push({ tipo: 'brindes_a_caminho', protocolos: d.brindes_a_caminho })
  return travas
}

/** O que a tela oferece (excluir só sem trava); as recusas continuam com o banco, sob trava. */
function acoesDoPedido(d: DetalheDoBanco, travas: readonly TravaDaExclusao[]): SaidaLgpdVer['acoes'] {
  const pendente = d.status === 'pendente'
  const exclusao = d.tipo === 'exclusao'
  return {
    liberar: !exclusao && pendente && d.conta !== 'excluida',
    excluir: exclusao && pendente && travas.length === 0,
    concluir_exclusao: aConcluir(d),
    responder: exclusao && pendente,
  }
}

/** `admin lgpd ver`: o pedido e o que trava ou muda na exclusão, só por protocolos e contagens. */
export const lgpdVer = servico({
  nome: 'admin.lgpdVer',
  entrada: entradaLgpdProtocolo,
  saida: saidaLgpdVer,
  papeis: ['gestao'],
  erros: ['pedido_lgpd_nao_encontrado'],
  registrarAcesso: 'admin.lgpdVer',
  executar: async (dados, ajuda) => {
    const r = await ajuda.sql.chamar('lgpd_request_detail', { p_protocolo: dados.protocolo }, { ator: 'p_actor' })
    if (!r.ok) return r
    const lido = DETALHE_DO_BANCO.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const travas = travasDaExclusao(lido.data)
    return ok({ ...lido.data, ...pedidoDaGestao(lido.data), travas, acoes: acoesDoPedido(lido.data, travas) })
  },
})

// ── Liberar a cópia (acesso) ───────────────────────────────────────────────────────────────────────────────────────

const LIBERADO = z.object({
  ok: z.literal(true),
  protocolo: z.string(),
  disponivel_ate: z.string(),
  repetido: z.boolean(),
})

/**
 * `admin lgpd liberar`: o titular baixa os próprios dados no site por 7 dias; o banco põe o aviso no sino, o e-mail
 * `lgpd_liberado` na fila (só o protocolo e a data) e o alerta da gestão. Já liberado → `repetido`, nada muda.
 */
export const lgpdLiberar = servico({
  nome: 'admin.lgpdLiberar',
  entrada: entradaLgpdProtocolo,
  saida: saidaLgpdLiberar,
  papeis: ['gestao'],
  erros: ['pedido_lgpd_nao_encontrado', 'pedido_lgpd_tipo_errado', 'pedido_lgpd_nao_pendente', 'titular_excluido'],
  registrarAcesso: 'admin.lgpdLiberar',
  executar: async (dados, ajuda) => {
    const r = await ajuda.sql.chamar('lgpd_liberar', { p_protocolo: dados.protocolo }, { ator: 'p_actor' })
    if (!r.ok) return r
    const lido = LIBERADO.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const { protocolo, disponivel_ate, repetido } = lido.data
    return ok({ protocolo, disponivel_ate, repetido })
  },
})

// ── Excluir ────────────────────────────────────────────────────────────────────────────────────────────────────────

const ANONIMIZADO = z.object({
  ok: z.literal(true),
  protocolo: z.string(),
  user_id: z.uuid(),
  repetido: z.boolean(),
  login_encerrado: z.boolean(),
  cancelados: z.int().min(0),
})

const LOGIN_ENCERRADO = z.object({ ok: z.literal(true), protocolo: z.string() })

/**
 * O e-mail da exclusão, direto pelo transporte (fora da fila), para o endereço que a conta ainda tem no Auth. Sem
 * transporte, não lê nada. Nenhuma falha interrompe a exclusão: o resultado é só `enviado` sim ou não. Nada do
 * titular vai ao registro (só o código do Auth ou do SMTP).
 */
async function avisarATitular(ajuda: AjudaComSessao, userId: string, protocolo: string): Promise<boolean> {
  let transporte: TransporteDeEmail | null = null
  try {
    // Dentro do `try`: uma fábrica que lança (SMTP mal configurado) não pode travar a exclusão para sempre (os dados já
    // foram apagados; sem o Auth, cada repetição pararia aqui de novo).
    transporte = ajuda.email()
    if (transporte === null) return false
    const conteudo = emailDaExclusao(protocolo)
    if (conteudo === null) return false
    const lido = await ajuda.auth().admin.getUserById(userId)
    if (lido.error !== null) {
      ajuda.registrar(detalheDoAuth('getUserById', lido.error))
      return false
    }
    const para = lido.data.user.email
    // Sem e-mail, ou já trocado por uma tentativa anterior (o Auth foi feito, o banco não gravou): não envia.
    if (para === undefined || para === '' || para === emailDaContaExcluida(userId)) return false
    const enviado = await transporte.enviar({ para, ...conteudo })
    if (!enviado.ok) ajuda.registrar(`lgpd_exclusao email.${enviado.codigo}`)
    return enviado.ok
  } catch (erro) {
    ajuda.registrar(`lgpd_exclusao email.${erro instanceof Error ? erro.name : 'desconhecido'}`)
    return false
  } finally {
    try {
      transporte?.fechar?.()
    } catch (erro) {
      ajuda.registrar(`lgpd_exclusao email.fechar.${erro instanceof Error ? erro.name : 'desconhecido'}`)
    }
  }
}

/**
 * `admin lgpd excluir`, na ordem: (1) `lgpd_anonymize`: cancela os brindes que não saíram, apaga os dados pessoais do
 * perfil e dos resgates, bloqueia e encerra as sessões (recusas: conta sinalizada ou bloqueada, acesso pendente, cupom
 * na fila, brinde a caminho); (2) o e-mail da exclusão, se houver transporte, **antes** de trocar o e-mail no Auth;
 * (3) no Auth, o e-mail `excluido-<uid>@excluido.invalid` (confirmado) e o ban; (4) `lgpd_login_encerrado`, que
 * confere o Auth e grava o fim do login. Falha no Auth → `login_nao_encerrado` (os dados já foram apagados): repetir
 * conclui o que faltou. Repetir depois de concluído não toca no Auth nem envia e-mail (`email_enviado: null`).
 */
export const lgpdExcluir = servico({
  nome: 'admin.lgpdExcluir',
  entrada: entradaLgpdProtocolo,
  saida: saidaLgpdExcluir,
  papeis: ['gestao'],
  erros: [
    'pedido_lgpd_nao_encontrado',
    'pedido_lgpd_tipo_errado',
    'pedido_lgpd_nao_pendente',
    'exclusao_conta_sinalizada',
    'exclusao_conta_bloqueada',
    'acesso_lgpd_pendente',
    'cupom_na_fila',
    'brinde_a_caminho',
    'login_nao_encerrado',
  ],
  registrarAcesso: 'admin.lgpdExcluir',
  executar: async (dados, ajuda) => {
    const r = await ajuda.sql.chamar('lgpd_anonymize', { p_protocolo: dados.protocolo }, { ator: 'p_actor' })
    if (!r.ok) return r
    const lido = ANONIMIZADO.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const { protocolo, user_id, repetido, login_encerrado, cancelados } = lido.data
    if (login_encerrado) {
      // null: não tentou, o login já estava encerrado (nem leitura no Auth nem e-mail).
      return ok({ protocolo, repetido, cancelados, login_encerrado: true as const, email_enviado: null })
    }

    const email_enviado = await avisarATitular(ajuda, user_id, protocolo)

    const { error } = await ajuda.auth().admin.updateUserById(user_id, {
      email: emailDaContaExcluida(user_id),
      email_confirm: true,
      ban_duration: BAN_DA_EXCLUSAO,
    })
    if (error !== null) {
      // Os dados já foram apagados: qualquer erro do Auth (limite, instabilidade) pede só repetir a exclusão.
      ajuda.registrar(`${detalheDoAuth('updateUserById', error)} (${classificarErroDoAuth(error)})`)
      return falha('login_nao_encerrado')
    }

    const encerrado = await ajuda.sql.chamar(
      'lgpd_login_encerrado',
      { p_protocolo: dados.protocolo },
      { ator: 'p_actor' },
    )
    if (!encerrado.ok) return encerrado
    if (!LOGIN_ENCERRADO.safeParse(encerrado.dados).success) return falha('erro_interno')
    return ok({ protocolo, repetido, cancelados, login_encerrado: true as const, email_enviado })
  },
})

// ── Responder sem atender (exclusão) ───────────────────────────────────────────────────────────────────────────────

const RESPONDIDO = z.object({
  ok: z.literal(true),
  protocolo: z.string(),
  motivo: z.enum(MOTIVOS_DA_RESPOSTA_LGPD),
})

/**
 * `admin lgpd responder` (só exclusão): motivo de lista fixa, sem texto livre; o titular vê o motivo no site (sino e
 * e-mail `lgpd_respondido` só com o protocolo, pelo banco).
 */
export const lgpdResponder = servico({
  nome: 'admin.lgpdResponder',
  entrada: entradaLgpdResponder,
  saida: saidaLgpdResponder,
  papeis: ['gestao'],
  erros: ['pedido_lgpd_nao_encontrado', 'pedido_lgpd_tipo_errado', 'pedido_lgpd_nao_pendente'],
  registrarAcesso: 'admin.lgpdResponder',
  executar: async (dados, ajuda) => {
    const r = await ajuda.sql.chamar(
      'lgpd_responder',
      { p_protocolo: dados.protocolo, p_motivo: dados.motivo },
      { ator: 'p_actor' },
    )
    if (!r.ok) return r
    const lido = RESPONDIDO.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    return ok({ protocolo: lido.data.protocolo, motivo: lido.data.motivo })
  },
})
