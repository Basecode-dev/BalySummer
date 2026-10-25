/**
 * Núcleo dos serviços (frente A): o que as outras frentes importam de `@baly/core/nucleo`.
 * `criarIpConfiavel` fica de fora de propósito: só os adaptadores o importam, de `@baly/core/adaptador`.
 */
export { CODIGOS_SO_EQUIPE, ehCodigoComum, falha, ok } from './erros.ts'
export type * from './erros.ts'
export { ehCodigoErro, mensagem, mensagens, preencher } from './mensagens.ts'
export type { ParametrosMensagem } from './mensagens.ts'
export { codigoDoErroSql, codigoDoMotivoSql, MAPA_SQL } from './mapaSql.ts'
export type { CodigoSql, ErroDoBanco, SobrescritaSql } from './mapaSql.ts'
export { cabecalhosDoAuth, faixaDoIp } from './ip.ts'
export type { IpConfiavel } from './ip.ts'
export { criarVerificadorDeSessao } from './sessao.ts'
export type { MetodoAutenticacao, SessaoVerificada, VerificadorDeSessao, VerificadorJwt } from './sessao.ts'
export { ACOES_TURNSTILE, criarVerificadorTurnstile, URL_SITEVERIFY } from './turnstile.ts'
export type { AcaoTurnstile, ConfigTurnstile, PedidoTurnstile, VerificadorTurnstile } from './turnstile.ts'
export { FUNCOES_SEM_SESSAO, servico, servicoPublico } from './servico.ts'
export type * from './servico.ts'
export { dependenciasPadrao, hashesDoContextoPadrao } from './dependencias.ts'
export type { OpcoesDasDependencias } from './dependencias.ts'
export {
  criarConsumidorDeLimite,
  criarHashesDoContexto,
  criarRegistroDeAcesso,
  segundosAteVirar,
} from './contadores.ts'
export type { HashesDoContexto } from './contadores.ts'
