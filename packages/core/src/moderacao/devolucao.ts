import { falha, ok } from '../nucleo/erros.ts'
import type { CodigoErro } from '../nucleo/erros.ts'
import { servico } from '../nucleo/servico.ts'
import type { ResultadoSql } from '../nucleo/servico.ts'
import { entradaDevolver, entradaDevolverRecusado, protocoloDoCupom, saidaDevolucao } from './esquemas.ts'
import type { SaidaDevolucao } from './esquemas.ts'
import { ATOR_DA_MODERACAO, FUNCOES_SQL_DA_MODERACAO as F, respostaDevolucao } from './sql.ts'

/**
 * S-14 (25/11, pedido da Baly): devolver o cupom ao participante para correção, com um motivo da lista (o participante
 * vê o texto no sino e no histórico). As regras ficam no banco: o cupom reservado por quem devolve, com a foto vista e
 * sem conflito de interesse; uma devolução por cupom; nada depois do fim do cadastro nem para conta bloqueada
 * (`conta_nao_aprovavel`). Não conta no teto de decisões.
 */

const COM_ATOR = { ator: ATOR_DA_MODERACAO } as const

export const ERROS_DO_DEVOLVER = [
  'foto_nao_vista',
  'conflito_interesse',
  'reserva_expirada',
  'cupom_ja_decidido',
  'cupom_nao_encontrado',
  'devolucao_nao_permitida',
  'cadastro_encerrado',
  'conta_nao_aprovavel',
] as const satisfies readonly CodigoErro[]

export const ERROS_DO_DEVOLVER_RECUSADO = [
  'motivo_obrigatorio',
  'conflito_interesse',
  'cupom_nao_encontrado',
  'devolucao_nao_permitida',
  'cadastro_encerrado',
  'conta_nao_aprovavel',
] as const satisfies readonly CodigoErro[]

function devolvido(r: ResultadoSql, id: number) {
  if (!r.ok) return r
  const lido = respostaDevolucao.safeParse(r.dados)
  if (!lido.success || lido.data.id !== id) return falha('erro_interno')
  return ok<SaidaDevolucao>({ id, protocolo: protocoloDoCupom(id), status: 'devolvido' })
}

/** "Devolver para correção" no cupom aberto (auditor e gestão, como as decisões). */
export const devolver = servico({
  nome: 'moderacao.devolver',
  entrada: entradaDevolver,
  saida: saidaDevolucao,
  erros: ERROS_DO_DEVOLVER,
  papeis: ['auditor', 'gestao'],
  registrarAcesso: 'moderacao.devolver',
  executar: async ({ id, motivo }, { sql }) =>
    devolvido(await sql.chamar(F.devolver, { p_id: id, p_motivo: motivo }, COM_ATOR), id),
})

/**
 * "Devolver cupom recusado" (só a gestão), pelo protocolo: o cupom recusado que ainda prende a chave e nunca foi
 * reenviado. A justificativa fica no banco, fora da auditoria; o aprovado não volta (seria estorno, P-174).
 */
export const devolverRecusado = servico({
  nome: 'moderacao.devolverRecusado',
  entrada: entradaDevolverRecusado,
  saida: saidaDevolucao,
  erros: ERROS_DO_DEVOLVER_RECUSADO,
  papeis: ['gestao'],
  registrarAcesso: 'moderacao.devolverRecusado',
  executar: async ({ protocolo, motivo, justificativa }, { sql }) =>
    devolvido(
      await sql.chamar(
        F.devolverRecusado,
        { p_id: protocolo, p_motivo: motivo, p_justificativa: justificativa },
        COM_ATOR,
      ),
      protocolo,
    ),
})
