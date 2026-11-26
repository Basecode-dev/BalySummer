import type { z } from 'zod'
import { falha, ok } from '../nucleo/erros.ts'
import { servico } from '../nucleo/servico.ts'
import { entradaResumo, IDADES_DA_FILA, saidaResumo } from './resumoEsquemas.ts'
import type { SaidaResumo, SaidaResumoCompleto, SaidaResumoLogistica } from './resumoEsquemas.ts'
import { ATOR_DO_PAINEL, FUNCOES_SQL_DO_PAINEL as F, respostaResumo } from './sql.ts'
import type { RespostaResumo } from './sql.ts'

/**
 * Tela "Resumo" (12/11): indicadores e séries agregados, sem dado pessoal. Os quatro papéis da equipe entram; a visão
 * (completa ou da logística) é decidida no banco pelo papel de quem pede, nunca pelo cliente. Os números vêm do
 * instantâneo de 60 s e do cálculo da madrugada (pg_cron): a função não varre tabela grande por visita.
 */

/** Auditor, gestão e leitura veem a visão completa; a logística, só a dela. */
const QUEM_VE_O_RESUMO = ['auditor', 'gestao', 'leitura', 'logistica'] as const

const ordemDaIdade = (faixa: (typeof IDADES_DA_FILA)[number]) => IDADES_DA_FILA.indexOf(faixa)
const porDia = <T extends { dia: string }>(a: T, b: T) => (a.dia < b.dia ? -1 : 1)
/** S-18: os prazos do mais atrasado ao mais longe; a fila de 0 dia útil até o mais antigo. */
const prazosEmOrdem = <T extends { dias: number }>(l: readonly T[] | null) =>
  l === null ? null : [...l].sort((a, b) => a.dias - b.dias)
const filaEmOrdem = <T extends { dias_uteis: number }>(l: readonly T[] | null) =>
  l === null ? null : [...l].sort((a, b) => a.dias_uteis - b.dias_uteis)

/**
 * A saída do contrato, campo a campo (o `ok` do banco fica de fora). As listas que a tela lê por posição saem na ordem
 * do contrato: a série do dia mais antigo ao mais novo, as horas de 0 a 23 e a fila pelas faixas de idade (a resposta
 * já garantiu que nenhum valor se repete).
 */
function saidaDoResumo(d: RespostaResumo): SaidaResumo {
  if (d.visao === 'logistica') {
    const logistica: SaidaResumoLogistica = {
      visao: d.visao,
      atualizado_em: d.atualizado_em,
      noturno_em: d.noturno_em,
      hoje: d.hoje,
      serie: [...d.serie].sort(porDia),
      pedidos: d.pedidos,
      brindes_por_faixa: d.brindes_por_faixa,
      prazos: d.prazos,
      prazos_por_dia: prazosEmOrdem(d.prazos_por_dia),
    }
    return logistica
  }
  const completa: SaidaResumoCompleto = {
    visao: d.visao,
    atualizado_em: d.atualizado_em,
    noturno_em: d.noturno_em,
    hoje: d.hoje,
    totais: d.totais,
    serie: [...d.serie].sort(porDia),
    fila: {
      total: d.fila.total,
      mais_antigo_em: d.fila.mais_antigo_em,
      por_idade: [...d.fila.por_idade].sort((a, b) => ordemDaIdade(a.faixa) - ordemDaIdade(b.faixa)),
      por_dia: filaEmOrdem(d.fila.por_dia),
      fora_do_prazo: d.fila.fora_do_prazo,
    },
    analise: d.analise,
    equipe_7d: d.equipe_7d,
    participantes_por_uf: d.participantes_por_uf,
    pontos_por_faixa: d.pontos_por_faixa,
    funil: d.funil,
    produtos: d.produtos,
    horarios: [...d.horarios].sort((a, b) => a.hora - b.hora),
    lojas_por_uf: d.lojas_por_uf,
    documentos: d.documentos,
    brindes_por_faixa: d.brindes_por_faixa,
    prazos: d.prazos,
    prazos_por_dia: prazosEmOrdem(d.prazos_por_dia),
  }
  return completa
}

const NOME_DE_CAMPO = /^[a-z0-9_]{1,40}$/

/**
 * Onde a resposta saiu da forma, para o registro de falha: só nomes de campo e posições, nunca valores (o que não
 * parece nome de campo fica de fora). Ex.: `fila.por_idade` ou `totais +campo_novo`.
 */
function ondeSaiuDaForma(erro: z.ZodError): string {
  const problema = erro.issues[0]
  if (problema === undefined) return 'resumo_fora_da_forma'
  const caminho = problema.path.map(String).filter((parte) => NOME_DE_CAMPO.test(parte))
  const chaves = problema.code === 'unrecognized_keys' ? problema.keys.filter((c) => NOME_DE_CAMPO.test(c)) : []
  const onde = caminho.length === 0 ? '(raiz)' : caminho.join('.')
  return `resumo_fora_da_forma ${problema.code} ${onde}${chaves.length === 0 ? '' : ` +${chaves.join(',')}`}`
}

/**
 * `admin resumo`: a função `admin_resumo` confere o papel de novo no banco (`private.papel`), escolhe a visão e limita
 * as consultas por pessoa (recusa devolvida `rate_limited` → `limite_excedido` com `aguarde_s`). Resposta fora da forma
 * do contrato → `erro_interno` (nada é inventado nem completado).
 */
export const resumo = servico({
  nome: 'admin.resumo',
  entrada: entradaResumo,
  saida: saidaResumo,
  papeis: QUEM_VE_O_RESUMO,
  registrarAcesso: 'admin.resumo',
  executar: async (_dados, ajuda) => {
    const r = await ajuda.sql.chamar(F.resumo, {}, { ator: ATOR_DO_PAINEL })
    if (!r.ok) return r
    const lido = respostaResumo.safeParse(r.dados)
    if (!lido.success) {
      ajuda.registrar(ondeSaiuDaForma(lido.error))
      return falha('erro_interno')
    }
    return ok(saidaDoResumo(lido.data))
  },
})
