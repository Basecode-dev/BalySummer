import { falha, ok } from '../nucleo/erros.ts'
import type { CodigoErro, Resultado } from '../nucleo/erros.ts'
import { servico } from '../nucleo/servico.ts'
import type { ResultadoSql } from '../nucleo/servico.ts'
import { entradaAbrir, entradaFila, entradaProximo, protocoloDoCupom, saidaFila, saidaReserva } from './esquemas.ts'
import type { SaidaFila, SaidaReserva } from './esquemas.ts'
import { ATOR_DA_MODERACAO, FUNCOES_SQL_DA_MODERACAO as F, respostaFila, respostaReserva } from './sql.ts'
import { ehSinal } from './textos.ts'

/**
 * Fila cega (S-06; S4): contagem, "Próximo cupom" e "Abrir por protocolo". Uma fila só, por risco e idade; o sorteio
 * entre os 10 primeiros, a reserva de 30 min, o conflito de interesse e o teto de decisões ficam no banco. Do cliente
 * vêm só o sinal do filtro, o protocolo e o motivo.
 */

/** gestao_audita (12/11): a gestão modera e confere resgates com as mesmas regras do auditor. */
const PAPEIS = ['auditor', 'gestao'] as const
const COM_ATOR = { ator: ATOR_DA_MODERACAO } as const

export const ERROS_DO_PROXIMO = [
  'fila_vazia',
  'teto_decisoes',
  'reserva_ativa',
] as const satisfies readonly CodigoErro[]
export const ERROS_DO_ABRIR = [
  'motivo_obrigatorio',
  'reserva_ativa',
  'cupom_nao_encontrado',
  'cupom_ja_decidido',
  'reservado_por_outro',
  'conflito_interesse',
] as const satisfies readonly CodigoErro[]

/** M1: só agregados (o banco não devolve ids nem nomes; o que vier a mais não sai). */
export const fila = servico({
  nome: 'moderacao.fila',
  entrada: entradaFila,
  saida: saidaFila,
  papeis: PAPEIS,
  registrarAcesso: 'moderacao.fila',
  executar: async (_dados, { sql }) => {
    const r = await sql.chamar(F.fila, {}, COM_ATOR)
    if (!r.ok) return r
    const lido = respostaFila.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const { total, por_sinal, mais_antigo_em } = lido.data
    return ok<SaidaFila>({
      total,
      por_sinal: por_sinal.flatMap(({ sinal, quantidade }) => (ehSinal(sinal) ? [{ sinal, quantidade }] : [])),
      mais_antigo_em,
    })
  },
})

/** A reserva que o banco fez → M2/M3. Fila sem elegível vem nula (ou como recusa `queue_empty`). */
function reserva(r: ResultadoSql): Resultado<SaidaReserva, CodigoErro> {
  if (!r.ok) return r
  if (r.dados === null) return falha('fila_vazia')
  const lido = respostaReserva.safeParse(r.dados)
  if (!lido.success) return falha('erro_interno')
  const { id, reservado_ate } = lido.data
  return ok({ id, protocolo: protocoloDoCupom(id), reservado_ate })
}

/**
 * M2: sorteio entre os 10 primeiros (dentro do filtro, quando houver), com reserva de 30 min. Com `mais_antigo`
 * (fila_mais_antigo, P-324): o mais antigo elegível. O `p_mais_antigo` só vai quando pedido, para o sorteio funcionar
 * também antes do `aplicar` da migração.
 */
export const proximo = servico({
  nome: 'moderacao.proximo',
  entrada: entradaProximo,
  saida: saidaReserva,
  erros: ERROS_DO_PROXIMO,
  papeis: PAPEIS,
  registrarAcesso: 'moderacao.proximo',
  executar: async ({ sinal, mais_antigo }, { sql }) =>
    reserva(
      await sql.chamar(
        F.proximo,
        { p_sinal: sinal ?? null, ...(mais_antigo === true ? { p_mais_antigo: true } : {}) },
        COM_ATOR,
      ),
    ),
})

/**
 * M3: abrir por protocolo, com motivo de 10 a 200 caracteres (conferido de novo no banco, que o guarda em
 * `receipt_opens`, fora da auditoria). Cupom próprio ou de conta ligada volta `conflito_interesse` (auditado).
 */
export const abrir = servico({
  nome: 'moderacao.abrir',
  entrada: entradaAbrir,
  saida: saidaReserva,
  erros: ERROS_DO_ABRIR,
  papeis: PAPEIS,
  registrarAcesso: 'moderacao.abrir',
  executar: async ({ protocolo, motivo }, { sql }) =>
    reserva(await sql.chamar(F.abrir, { p_id: protocolo, p_motivo: motivo }, COM_ATOR)),
})
