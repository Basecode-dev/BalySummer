/**
 * Equipe e painel (frente A; S-02; CONTRATO-TELAS Q1 a Q6, X2, X3 e W1), de `@baly/core/admin`. Cada serviço segue o
 * `servico()`/`servicoPublico()` do núcleo; as dependências reais vêm de `dependenciasPadrao(env)` (inclusive o `mfa`).
 *
 * `sessao` sai nos dados **só para o adaptador** (cookie `HttpOnly` no site, arquivo da sessão na CLI), e o
 * `qr_svg` do `admin mfa iniciar` é mostrado uma vez pela tela e nunca impresso pela CLI.
 */
import { ativar, entrar, entrarTotp } from './acesso.ts'
import { canalAtendimento } from './atendimento.ts'
import { convidar, definirPapel, eu, lgpdListar, reenviarConvite, usuarios } from './gestao.ts'
import { impedidoAdicionar, impedidoRemover, impedidosListar } from './impedidos.ts'
import { cadastrarTotp } from './mfa.ts'

export const equipe = {
  entrar,
  entrarTotp,
  ativar,
  cadastrarTotp,
  eu,
  convidar,
  reenviarConvite,
  definirPapel,
} as const

export const admin = {
  lgpdListar,
  usuarios,
  /** S-09: CPFs impedidos, só o administrador (auditor com `admin_roles.adm`). */
  impedidosListar,
  impedidoAdicionar,
  impedidoRemover,
  /** brindes_especificacao: canal de atendimento (`suporte_url`), só o administrador. */
  canalAtendimento,
} as const

export * from './esquemas.ts'
export { entradaCanalAtendimento, saidaCanalAtendimento } from './atendimento.ts'
export type { SaidaCanalAtendimento } from './atendimento.ts'
export { entradaLgpdListar, entradaUsuarios } from './gestao.ts'
export {
  entradaImpedidoAdicionar,
  entradaImpedidoRemover,
  entradaImpedidosListar,
  saidaImpedidoAdicionar,
  saidaImpedidoRemover,
  saidaImpedidosListar,
} from './impedidos.ts'
export type { SaidaImpedidosListar } from './impedidos.ts'
export { DURACAO_DA_SESSAO_DA_EQUIPE_MS, sessaoEquipeDe, sessaoEquipeVencida } from './sessaoEquipe.ts'
export type { SessaoEquipe } from './sessaoEquipe.ts'
