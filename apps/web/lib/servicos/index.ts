import 'server-only'

/**
 * A porta do site para os serviços de `@baly/core` (arquitetura do apps/web §1; contrato em `apps/web/LEIA-ME.md`).
 * Só no servidor: Server Components (`lib/dados/`) e Server Actions (`lib/acoes/`). Nenhum Route Handler de escrita.
 */
export { participante, equipe, anonimo } from './sessao.ts'
export { publico } from './publico.ts'
export type { Publico } from './publico.ts'
export { nucleo, origemDoSupabase } from './nucleo.ts'
export type { Nucleo } from './nucleo.ts'
export {
  gravarSessao,
  apagarSessao,
  gravarTokenCadastro,
  lerTokenCadastro,
  apagarTokenCadastro,
  garantirAparelho,
} from './sessao.ts'
export { limpar } from './limpar.ts'
export type { Limpo } from './limpar.ts'
export { exigirSessao, LOGIN } from './tratar.ts'
export { lerNonce } from './contexto.ts'
export type { Chamador, ChamadorPublico, Resposta, RespostaFalha, RespostaOk, CampoComErro } from './chamar.ts'
export type { Area } from './cookies.ts'
