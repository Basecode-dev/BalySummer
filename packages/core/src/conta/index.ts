/**
 * Conta do participante (frente A; S-01; CONTRATO-TELAS C, V, E, A1 a A3 e F), de `@baly/core/conta`. Cada serviço
 * segue o `servico()`/`servicoPublico()` do núcleo; as dependências reais vêm de `dependenciasPadrao(env)`.
 *
 * Sessão e token do cadastro saem nos dados **só para o adaptador** (`sessao`, `token_cadastro`): a tela os grava em
 * cookie `HttpOnly` e a CLI no arquivo de sessão; nenhum dos dois é mostrado. Os esquemas puros servem à tela.
 *
 * Ainda sem função no banco (pedidos à frente B): `conta.aceitarTermos` (F5) e os campos do A1 que a migração 5 traz
 * (`em_analise`, `total_cupons`, `total_resgates`, `termos_pendentes`).
 */
import { alterarMarketing, pedirLgpd, perfil, resumo } from './perfil.ts'
import { entrar, recuperar, redefinirSenha, sair } from './acesso.ts'
import { listar, marcarLidas } from './avisos.ts'
import { concluirCadastro, confirmar, criar, reenviarCodigo } from './cadastro.ts'

export const conta = {
  criar,
  confirmar,
  reenviarCodigo,
  entrar,
  recuperar,
  redefinirSenha,
  sair,
  resumo,
  perfil,
  alterarMarketing,
  pedirLgpd,
  /** Só para o atalho de desenvolvimento (`apps/cli/src/dev/`): a tela usa o `confirmar`. */
  concluirCadastro,
} as const

export const avisos = { listar, marcarLidas } as const

export * from './esquemas.ts'
export { emailCanonico } from './email.ts'
export { cursorDoId, entradaListarAvisos, saidaAvisos } from './avisos.ts'
export { TEMPO_MINIMO_MS } from './regras.ts'
/** Job `limpar-pendentes` (S01-16): não é serviço de tela; a CLI e, depois, um cron chamam. */
export { limparPendentes } from './limpeza.ts'
export type { AdminDaLimpeza, DependenciasDaLimpeza, ResultadoDaLimpeza } from './limpeza.ts'
