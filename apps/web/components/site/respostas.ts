import type { CodigoErro } from '@baly/core/erros'

/**
 * Onde cada erro do serviço aparece na tela (guia do front §6.1 e §8.2): o de um campo, embaixo do campo; o resto,
 * num aviso no topo do formulário. Os textos são os que o serviço devolveu (`@baly/core/mensagens`): a tela nunca
 * mostra o código. Puro, para testar.
 */
export interface FalhaNaTela {
  readonly erro: CodigoErro
  readonly mensagem: string
  readonly campos?: Readonly<Record<string, { readonly erro: CodigoErro; readonly mensagem: string }>>
  readonly aguarde_s?: number
}

export interface ErrosNaTela {
  /** Texto por nome de campo (só os que existem na tela). */
  readonly campos: Readonly<Record<string, string>>
  /** Aviso geral, ou `null` quando tudo coube nos campos. */
  readonly alerta: string | null
}

/**
 * @param camposDaTela os `name` dos campos visíveis.
 * @param erroNoCampo erros que não vêm como `entrada_invalida` mas pertencem a um campo (ex.: `cpf_impedido` no CPF,
 *   `codigo_incorreto` no código).
 */
export function errosNaTela(
  falha: FalhaNaTela,
  camposDaTela: readonly string[],
  erroNoCampo: Partial<Record<CodigoErro, string>> = {},
): ErrosNaTela {
  const campos: Record<string, string> = {}
  const foraDaTela: string[] = []
  for (const [campo, { mensagem }] of Object.entries(falha.campos ?? {})) {
    if (camposDaTela.includes(campo)) campos[campo] = mensagem
    else if (!foraDaTela.includes(mensagem)) foraDaTela.push(mensagem)
  }
  const campoDoErro = erroNoCampo[falha.erro]
  if (campoDoErro !== undefined && camposDaTela.includes(campoDoErro)) {
    campos[campoDoErro] = falha.mensagem
    return { campos, alerta: foraDaTela.length === 0 ? null : foraDaTela.join(' ') }
  }
  return { campos, alerta: [falha.mensagem, ...foraDaTela].join(' ') }
}
