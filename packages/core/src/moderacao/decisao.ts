import { falha, ok } from '../nucleo/erros.ts'
import type { CodigoErro } from '../nucleo/erros.ts'
import { servico } from '../nucleo/servico.ts'
import { entradaDecidir, entradaMotivos, saidaDecisao, saidaMotivos } from './esquemas.ts'
import type { SaidaDecisao, SaidaMotivos } from './esquemas.ts'
import { ATOR_DA_MODERACAO, FUNCOES_SQL_DA_MODERACAO as F, respostaDecisao, respostaMotivos } from './sql.ts'

/**
 * A decisão do auditor (M9 a M12) e os motivos de reprovação (M11). Todas as regras ficam no banco, na ordem da S-06
 * (sessão e papel, travas, estado e reserva, conflito, teto de decisões por hora (300 por pessoa desde 24/11), foto vista, conta do dono, página
 * obrigatória, correção só para menos, motivo); o serviço só valida a forma e mapeia a recusa.
 */

/** gestao_audita (12/11): a gestão modera e confere resgates com as mesmas regras do auditor. */
const PAPEIS = ['auditor', 'gestao'] as const
const COM_ATOR = { ator: ATOR_DA_MODERACAO } as const

/** A união dos erros de M9 a M12. */
export const ERROS_DO_DECIDIR = [
  'pagina_pendente',
  'foto_nao_vista',
  'teto_decisoes',
  'conta_nao_aprovavel',
  'conta_impedida',
  'conflito_interesse',
  'reserva_expirada',
  'cupom_ja_decidido',
  'cupom_nao_encontrado',
  'correcao_invalida',
  'correcao_zera',
  'motivo_obrigatorio',
] as const satisfies readonly CodigoErro[]

/** M11: motivos ativos, na ordem, com `sinaliza_conta` (fora do GRANT do participante). */
export const motivos = servico({
  nome: 'moderacao.motivos',
  entrada: entradaMotivos,
  saida: saidaMotivos,
  papeis: PAPEIS,
  registrarAcesso: 'moderacao.motivos',
  executar: async (_dados, { sql }) => {
    const r = await sql.chamar(F.motivos, {}, COM_ATOR)
    if (!r.ok) return r
    const lido = respostaMotivos.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    return ok<SaidaMotivos>(
      lido.data.map(({ id, texto, permite_reenvio, sinaliza_conta }) => ({
        id,
        texto,
        permite_reenvio,
        sinaliza_conta,
      })),
    )
  },
})

/**
 * M9 a M12. Aprovar, corrigir e reprovar vão à `review_receipt`; liberar (com `nao_consegui`, adiar por 60 min) vai à
 * `release_receipt`. O crédito devolvido é sempre o do banco (pontos congelados no envio, corrigidos só para menos).
 */
export const decidir = servico({
  nome: 'moderacao.decidir',
  entrada: entradaDecidir,
  saida: saidaDecisao,
  erros: ERROS_DO_DECIDIR,
  papeis: PAPEIS,
  registrarAcesso: 'moderacao.decidir',
  executar: async (dados, { sql }) => {
    if (dados.decisao === 'liberar') {
      const r = await sql.chamar(F.liberar, { p_id: dados.id, p_pagina: dados.pagina ?? null }, COM_ATOR)
      return r.ok ? ok<SaidaDecisao>({ id: dados.id, status: 'em_analise' }) : r
    }
    const r = await sql.chamar(
      F.decidir,
      {
        p_id: dados.id,
        p_decisao: dados.decisao,
        p_reason_id: dados.decisao === 'reprovar' ? dados.motivo_id : null,
        p_itens: dados.decisao === 'corrigir' ? dados.itens : null,
        p_pagina: dados.pagina ?? null,
      },
      COM_ATOR,
    )
    if (!r.ok) return r
    const lido = respostaDecisao.safeParse(r.dados)
    if (!lido.success || lido.data.id !== dados.id) return falha('erro_interno')
    const { id, status, pontos_creditados, pontos, permite_reenvio } = lido.data
    if (status === 'reprovado') {
      return ok<SaidaDecisao>({ id, status, ...(permite_reenvio === undefined ? {} : { permite_reenvio }) })
    }
    const credito = pontos_creditados ?? pontos
    return credito === undefined ? falha('erro_interno') : ok<SaidaDecisao>({ id, status, pontos_creditados: credito })
  },
})
