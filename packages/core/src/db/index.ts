/**
 * Clientes do Supabase (server-only: o lint proíbe importar `@baly/core/db` fora de `packages/core` e `apps/cli`).
 * Nenhum guarda sessão: cada requisição cria o seu.
 */
export { criarClienteAdmin, criarClientePublico } from './clientes.ts'
export type { OpcoesDeCliente } from './clientes.ts'
export { criarAuthSessao, criarAuthVerificacao, criarMfaDoUsuario } from './authSessao.ts'
export type { AuthSessao, MfaDoUsuario } from './authSessao.ts'
export { criarDbAdmin } from './dbAdmin.ts'
export type { DbAdmin, RespostaSql } from './dbAdmin.ts'
export { criarDbUsuario } from './dbUsuario.ts'
export type { DbUsuario } from './dbUsuario.ts'
