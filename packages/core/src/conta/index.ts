/**
 * Conta do participante (frente A; S-01; CONTRATO-TELAS C, V, E, A1 a A3 e F), de `@baly/core/conta`. Cada serviço
 * segue o `servico()`/`servicoPublico()` do núcleo; as dependências reais vêm de `dependenciasPadrao(env)`.
 *
 * Sessão e token do cadastro saem nos dados **só para o adaptador** (`sessao`, `token_cadastro`): a tela os grava em
 * cookie `HttpOnly` e a CLI no arquivo de sessão; nenhum dos dois é mostrado. Os esquemas puros servem à tela.
 *
 * `conta.aceitarTermos` (F5) e os campos novos do A1 dependem da migração `leituras_participante` da frente B.
 */
import { aceitarTermos, alterarMarketing, pedirLgpd, perfil, resumo } from './perfil.ts'
import { entrar, recuperar, redefinirSenha, sair } from './acesso.ts'
import { listar, marcarLidas } from './avisos.ts'
import { concluirCadastro, confirmar, criar, reenviarCodigo } from './cadastro.ts'
import { renovar } from './renovar.ts'
import { definirEndereco, endereco } from './endereco.ts'

export const conta = {
  criar,
  confirmar,
  reenviarCodigo,
  entrar,
  recuperar,
  redefinirSenha,
  sair,
  /** Só para a borda do site (`proxy.ts`): troca o refresh token do cookie por uma sessão nova. */
  renovar,
  resumo,
  perfil,
  alterarMarketing,
  aceitarTermos,
  pedirLgpd,
  /** S-09: endereço de entrega no perfil (ler mascarado; definir com senha e Turnstile `endereco`). */
  endereco,
  definirEndereco,
  /** Só para o atalho de desenvolvimento (`apps/cli/src/dev/`): a tela usa o `confirmar`. */
  concluirCadastro,
} as const

export const avisos = { listar, marcarLidas } as const

export * from './esquemas.ts'
export { emailCanonico } from './email.ts'
export { cursorDoId, entradaListarAvisos, saidaAvisos } from './avisos.ts'
export { entradaRenovar, saidaRenovacao } from './renovar.ts'
export { TEMPO_MINIMO_MS } from './regras.ts'
export { ENDERECOS_POR_HORA } from './endereco.ts'
/** Job `limpar-pendentes` (S01-16): não é serviço de tela; a CLI e, depois, um cron chamam. */
export { limparPendentes } from './limpeza.ts'
export type { AdminDaLimpeza, DependenciasDaLimpeza, ResultadoDaLimpeza } from './limpeza.ts'
