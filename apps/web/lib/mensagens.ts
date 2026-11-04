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

// ── Site (páginas públicas, cadastro, entrar e recuperação) ───────────────────────────────────────────────────────
export const rotulosDoSite = {
  /** E3 → E1 (guia do front §6.4, `ok_senha_redefinida`, novo). */
  ok_senha_redefinida: 'Senha redefinida. Entre com a senha nova.',
  /** E2: a mesma resposta exista a conta ou não (novo). */
  recuperar_enviado: 'Se houver uma conta com este e-mail, enviamos um código de 10 dígitos.',
  /** V1 sem o e-mail mascarado da passagem (recarregou a página). */
  codigo_enviado_generico: 'Enviamos um código de 10 dígitos para o seu e-mail.',
  codigo_enviado_para: 'Enviamos um código de 10 dígitos para {email}.',
  codigo_validade: 'O código expira em 10 minutos.',
  codigo_reenviado: 'Enviamos um novo código.',
  nao_recebeu: 'Não recebeu? Confira a caixa de spam ou peça um novo código.',
  cadastrar_de_novo: 'Fazer o cadastro de novo',
  reenviar_codigo: 'Reenviar código',
  reenviar_em: 'Reenviar em {s}s',
  outro_codigo: 'Pedir outro código ou trocar o e-mail',
  ja_tenho_codigo: 'Já tenho um código',
  senha_obrigatoria: 'Digite a sua senha.',
  aguarde_o_bloqueio: 'Tente de novo em {tempo}.',
  enviando: 'Enviando…',
  mostrar_senha: 'Mostrar',
  ocultar_senha: 'Ocultar',
  regra_da_senha: 'Use 8 ou mais caracteres, com letras e números.',
  forca_da_senha: ['', 'Senha fraca', 'Senha razoável', 'Senha boa', 'Senha forte'],
  minha_conta: 'Minha conta',
  entrar: 'Entrar',
  cadastrar: 'Cadastre-se',
  abrir_menu: 'Abrir menu',
  fechar_menu: 'Fechar menu',
} as const
