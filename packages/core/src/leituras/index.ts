/**
 * Leituras do participante (frente U; S-05; CONTRATO-TELAS S2 a S4, A4 a A7, P1, H2 a H4):
 *
 * - **públicas** (`catalogo`, `regras`, `premios listar` sem login): chave publicável, sem sessão, montadas com o
 *   leitor dado pelo adaptador (`criarLeiturasPublicas(criarLeitorPublico(env))`);
 * - **logadas** (`cartela`, `historico cupons`, `historico resgates`, `premios listar` logado): funções
 *   `service_role` com a sessão conferida no banco.
 *
 * Listas por cursor opaco (`limite` de 1 a 200, padrão 20). Os esquemas puros, para a tela, ficam em
 * `@baly/core/leituras/esquemas`; rótulos e formatos (status, estoque, mês/ano, loja sem CPF), em `formatos.ts`.
 */
export { codificarCursor, decodificarCursor } from './cursor.ts'
export type { PosicaoDoCursor } from './cursor.ts'
export * from './esquemas.ts'
export * from './formatos.ts'
export { cartela, historicoCupons, historicoResgates, premiosLogado } from './logadas.ts'
export { criarLeiturasPublicas, criarLeitorPublico } from './publicas.ts'
export type { LeiturasPublicas, LeitorPublico } from './publicas.ts'
export { FUNCOES_SQL_DAS_LEITURAS } from './sql.ts'
// `endereco cep` (S-05): o serviço mora em `src/endereco/`; os esquemas saem pelo `./esquemas.ts` acima.
export { criarConsultarCep, ERROS_DO_CEP } from '../endereco/index.ts'
export type { CodigoDoCep, ExtrasDoCep } from '../endereco/index.ts'
