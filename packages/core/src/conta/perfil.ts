import { z } from 'zod'
import { iniciais, mascararCelular, mascararCpf, primeiroNome } from '../cripto/mascaras.ts'
import { criarHashesDoContexto } from '../nucleo/contadores.ts'
import { ok } from '../nucleo/erros.ts'
import { servico } from '../nucleo/servico.ts'
import {
  entradaAceitarTermos,
  entradaMarketing,
  entradaPedidoLgpd,
  entradaVazia,
  saidaAceitarTermos,
  saidaMarketing,
  saidaPedidoLgpd,
  saidaPerfil,
  saidaResumo,
} from './esquemas.ts'

/**
 * Perfil, consentimento de marketing, pedido LGPD e o resumo do cabeçalho (S-01; CONTRATO-TELAS A1, F1 a F4). O
 * servidor decifra e mascara; o participante nunca recebe cifra, hash, score nem a situação da conta.
 */

const PRAZO_LGPD_DIAS = 15

/** Fim do dia `AAAA-MM-DD` em São Paulo, em ISO UTC: o prazo vale "até" esse dia. */
function fimDoDiaEmSaoPaulo(dia: string): string {
  return new Date(`${dia}T23:59:59.000-03:00`).toISOString()
}

function diaEmSaoPaulo(ts: string): string {
  return new Date(Date.parse(ts) - 3 * 3600_000).toISOString().slice(0, 10)
}

function somarDias(dia: string, dias: number): string {
  return new Date(Date.parse(`${dia}T12:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10)
}

const PERFIL_DO_BANCO = z.object({
  nome: z.string(),
  cpf_enc: z.string(),
  nascimento: z.string(),
  telefone_enc: z.string().nullable(),
  email: z.string(),
  email_confirmado_em: z.string().nullable(),
  marketing: z.object({ concedido: z.boolean() }).nullable(),
})

const PEDIDOS_DO_BANCO = z.array(
  z.object({
    protocolo: z.string(),
    tipo: z.enum(['acesso', 'exclusao']),
    status: z.enum(['pendente', 'executado']),
    at: z.string(),
  }),
)

/** `conta perfil` (F1): dados mascarados e os últimos pedidos LGPD (leitura com RLS, sem dado pessoal). */
export const perfil = servico({
  nome: 'conta.perfil',
  entrada: entradaVazia,
  saida: saidaPerfil,
  executar: async (_dados, ajuda) => {
    const lido = await ajuda.sql.chamar('profile_read')
    if (!lido.ok) return lido
    const p = PERFIL_DO_BANCO.parse(lido.dados)
    const uid = ajuda.sessao.user_id
    const cripto = ajuda.cripto()
    const celular = p.telefone_enc === null ? null : cripto.decifrar(p.telefone_enc, `profiles.telefone_enc:${uid}`)

    // Só depois da sessão conferida no banco (profile_read): o JWT sozinho não basta para ler.
    const pedidos = await ajuda
      .dbUsuario()
      .from('lgpd_requests')
      .select('protocolo, tipo, status, at')
      .order('id', { ascending: false })
      .limit(10)
    if (pedidos.error !== null) return { ok: false as const, erro: 'erro_interno' as const }
    const linhas: unknown = pedidos.data
    return ok({
      nome: p.nome,
      cpf: mascararCpf(cripto.decifrar(p.cpf_enc, `profiles.cpf_enc:${uid}`)),
      nascimento: p.nascimento,
      email: p.email,
      celular: celular === null ? null : mascararCelular(celular),
      email_confirmado: p.email_confirmado_em !== null,
      marketing: p.marketing?.concedido ?? false,
      pedidos_lgpd: PEDIDOS_DO_BANCO.parse(linhas).map((pedido) => ({
        protocolo: pedido.protocolo,
        tipo: pedido.tipo,
        status: pedido.status,
        em: pedido.at,
        prazo_ate: fimDoDiaEmSaoPaulo(somarDias(diaEmSaoPaulo(pedido.at), PRAZO_LGPD_DIAS)),
      })),
    })
  },
})

/** `conta perfil --marketing` (F2): a versão vem do banco; repetir o valor não grava linha nova. */
export const alterarMarketing = servico({
  nome: 'conta.alterarMarketing',
  entrada: entradaMarketing,
  saida: saidaMarketing,
  executar: async (dados, ajuda) => {
    const r = await ajuda.sql.chamar('consent_set', {
      p_concedido: dados.marketing,
      p_ip_hash: criarHashesDoContexto(() => ajuda.sinais()).ip(ajuda.ctx.ip),
    })
    if (!r.ok) return r
    const gravado = z.object({ concedido: z.boolean(), em: z.string() }).parse(r.dados)
    return ok({ marketing: gravado.concedido, registrado_em: gravado.em })
  },
})

/** `conta pedir-lgpd` (F3, F4): só registra; repetido com outro aberto devolve o mesmo protocolo, sem erro. */
export const pedirLgpd = servico({
  nome: 'conta.pedirLgpd',
  entrada: entradaPedidoLgpd,
  saida: saidaPedidoLgpd,
  executar: async (dados, ajuda) => {
    const r = await ajuda.sql.chamar('lgpd_request_create', { p_tipo: dados.tipo })
    if (!r.ok) return r
    const pedido = z
      .object({ protocolo: z.string(), tipo: z.enum(['acesso', 'exclusao']), prazo_ate: z.string() })
      .parse(r.dados)
    return ok({
      protocolo: pedido.protocolo,
      tipo: pedido.tipo,
      status: 'pendente' as const,
      prazo_ate: fimDoDiaEmSaoPaulo(pedido.prazo_ate),
    })
  },
})

/** `conta resumo` (A1): uma chamada (`account_summary`, com os campos da migração `leituras_participante`). */
export const resumo = servico({
  nome: 'conta.resumo',
  entrada: entradaVazia,
  saida: saidaResumo,
  executar: async (_dados, ajuda) => {
    const r = await ajuda.sql.chamar('account_summary')
    if (!r.ok) return r
    const dados = z
      .object({
        nome: z.string(),
        saldo: z.number().int(),
        nao_lidas: z.number().int(),
        em_analise: z.number().int(),
        total_cupons: z.number().int(),
        total_resgates: z.number().int(),
        termos_pendentes: z.boolean(),
      })
      .parse(r.dados)
    return ok({
      primeiro_nome: primeiroNome(dados.nome),
      iniciais: iniciais(dados.nome),
      disponivel: dados.saldo,
      em_analise: dados.em_analise,
      nao_lidas: dados.nao_lidas,
      total_cupons: dados.total_cupons,
      total_resgates: dados.total_resgates,
      termos_pendentes: dados.termos_pendentes,
    })
  },
})

/**
 * `conta perfil` com `aceite_termos` (F5): grava o aceite das versões vigentes que faltam (`accept_terms`), com o
 * HMAC do IP, como o consentimento de marketing. Nada pendente: o banco não grava nada e a resposta é a mesma.
 */
export const aceitarTermos = servico({
  nome: 'conta.aceitarTermos',
  entrada: entradaAceitarTermos,
  saida: saidaAceitarTermos,
  executar: async (_dados, ajuda) => {
    const r = await ajuda.sql.chamar('accept_terms', {
      p_ip_hash: criarHashesDoContexto(() => ajuda.sinais()).ip(ajuda.ctx.ip),
    })
    if (!r.ok) return r
    return ok({ termos_pendentes: false as const })
  },
})
