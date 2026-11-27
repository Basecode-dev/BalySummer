/**
 * Leituras do participante (frente U; S-05; CONTRATO-TELAS S2 a S4, A4 a A7, P1, H2 a H4):
 *
 * - **públicas** (`catalogo`, `regras`, `premios listar` sem login): chave publicável, sem sessão, montadas com o
 *   leitor dado pelo adaptador (`criarLeiturasPublicas(criarLeitorPublico(env))`);
 * - **logadas** (`cartela`, `historico cupons`, `historico resgates`, `premios listar` logado): funções
 *   `service_role` com a sessão conferida no banco;
 * - **o cupom do participante** (S-23, `cupom ver`): também logada, mas precisa do Storage (a URL de 60 s da foto),
 *   que o adaptador entrega em `criarServicosDasLeituras`.
 *
 * Listas por cursor opaco (`limite` de 1 a 200, padrão 20). Os esquemas puros, para a tela, ficam em
 * `@baly/core/leituras/esquemas`; rótulos e formatos (status, estoque, mês/ano, loja sem CPF), em `formatos.ts`.
 */
import type { AssinadorDeFotos } from '../moderacao/fotos.ts'
import type { Servico } from '../nucleo/servico.ts'
import { criarCupomDoParticipante } from './cupom.ts'
import type { ERROS_DO_CUPOM_DO_PARTICIPANTE } from './cupom.ts'
import type { SaidaCupomDoParticipante } from './esquemas.ts'

export { codificarCursor, decodificarCursor } from './cursor.ts'
export type { PosicaoDoCursor } from './cursor.ts'
export * from './esquemas.ts'
export * from './formatos.ts'
export { cartela, historicoCupons, historicoResgates, premiosLogado } from './logadas.ts'
export { CUPONS_VISTOS_POR_HORA, criarCupomDoParticipante, ERROS_DO_CUPOM_DO_PARTICIPANTE } from './cupom.ts'
export { criarLeiturasPublicas, criarLeitorPublico } from './publicas.ts'
export type { LeiturasPublicas, LeitorPublico } from './publicas.ts'
export { FUNCOES_SQL_DAS_LEITURAS } from './sql.ts'
// `endereco cep` (S-05): o serviço mora em `src/endereco/`; os esquemas saem pelo `./esquemas.ts` acima.
export { criarConsultarCep, ERROS_DO_CEP } from '../endereco/index.ts'
export type { CodigoDoCep, ExtrasDoCep } from '../endereco/index.ts'

export interface ServicosDasLeituras {
  /** S-23: o cupom do próprio participante (`cupom ver`), com a URL de 60 s da foto em uso. */
  readonly cupom: Servico<SaidaCupomDoParticipante, (typeof ERROS_DO_CUPOM_DO_PARTICIPANTE)[number]>
}

/** As leituras logadas que precisam do Storage do cliente secreto (só para assinar a URL de 60 s), dado pelo adaptador. */
export function criarServicosDasLeituras(extras: { readonly fotos: AssinadorDeFotos }): ServicosDasLeituras {
  return { cupom: criarCupomDoParticipante(extras.fotos) }
}
