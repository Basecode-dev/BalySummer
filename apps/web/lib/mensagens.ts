/**
 * Textos da tela (guia do front §5.7). Os dos códigos de erro vêm de `@baly/core/mensagens`, o mesmo arquivo que os
 * serviços usam: mudar um texto não muda código. Módulo puro, serve ao servidor e ao cliente.
 *
 * Rótulos que só o front usa (botões, títulos) entram aqui embaixo, num bloco por frente, só por acréscimo.
 */
export { ehCodigoErro, mensagem, mensagens, preencher, sinais, textosDaModeracao } from '@baly/core/mensagens'
export type { ParametrosMensagem } from '@baly/core/mensagens'
export type { CodigoErro, CodigoComum } from '@baly/core/erros'

// ── Base ───────────────────────────────────────────────────────────────────────────────────────────────────────
export const rotulosDaBase = {
  carregando: 'Carregando…',
  tentar_de_novo: 'Tentar de novo',
  pular_para_o_conteudo: 'Pular para o conteúdo',
  pagina_nao_encontrada: 'Página não encontrada',
  voltar_ao_inicio: 'Voltar ao início',
} as const
