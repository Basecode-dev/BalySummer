import type { CodigoErro } from '@baly/core/erros'
import { rotulosDoSite } from '@/lib/mensagens'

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

/** S-30 (P-382): o limite por e-mail e o instante em que libera, para a tela contar como no bloqueio do login. */
export interface EsperaNaTela {
  readonly texto: string
  readonly ate: number
}

const TEXTO_DA_ESPERA: Partial<Record<CodigoErro, string>> = {
  limite_excedido: rotulosDoSite.muitas_tentativas,
  limite_reenvios: rotulosDoSite.muitos_codigos,
}

/**
 * Os limites que dizem quanto falta ("Muitas tentativas." e "Você pediu muitos códigos.", com "Tente de novo em
 * h:mm:ss."). `null` com outro erro ou sem o `aguarde_s`: a tela fica com o texto do serviço. O intervalo de 60 s
 * (`aguarde_reenvio`) continua no botão, e o bloqueio do login tem a contagem própria.
 */
export function esperaNaTela(falha: FalhaNaTela, agora: number = Date.now()): EsperaNaTela | null {
  const texto = TEXTO_DA_ESPERA[falha.erro]
  if (texto === undefined || falha.aguarde_s === undefined || falha.aguarde_s <= 0) return null
  return { texto, ate: agora + falha.aguarde_s * 1000 }
}

/**
 * S-30: a recusa de um pedido de código (tela do código e "Esqueci a senha"). O limite (`limite_reenvios` com a espera)
 * vai ao aviso e não mexe na contagem do botão; o intervalo de 60 s (`aguarde_reenvio`) continua no botão ("Reenviar
 * em 54s"). `reenviarEm` `null` = a contagem do botão fica como está.
 */
export interface RecusaDoPedido {
  readonly espera: EsperaNaTela | null
  readonly reenviarEm: number | null
}

export function recusaDoPedido(falha: FalhaNaTela, agora: number = Date.now()): RecusaDoPedido {
  const espera = esperaNaTela(falha, agora)
  const reenviarEm = espera === null && falha.aguarde_s !== undefined ? agora + falha.aguarde_s * 1000 : null
  return { espera, reenviarEm }
}

/**
 * O botão que pede um código: a contagem dos 60 s no rótulo (`contagem`; `null` = o rótulo de sempre) e a trava, também
 * enquanto corre a espera do limite. Durante o limite, o rótulo fica o de sempre, sem o "Reenviar em 43000s".
 */
/**
 * "Esqueci a senha": a espera e os 60 s são da caixa de e-mail do pedido (o servidor conta por e-mail). Com outro e-mail
 * no campo, a tela não trava nem mostra a espera, nem quando a resposta chega depois da troca. `null` = nenhum pedido.
 */
export function doMesmoEmail(emailDoPedido: string | null, emailNoCampo: string): boolean {
  return emailDoPedido === null || emailDoPedido.trim().toLowerCase() === emailNoCampo.trim().toLowerCase()
}

export function botaoDoPedido(
  segundos: number,
  segundosDaEspera: number,
  ocupado: boolean,
): { readonly contagem: number | null; readonly desabilitado: boolean } {
  return { contagem: segundos > 0 ? segundos : null, desabilitado: ocupado || segundos > 0 || segundosDaEspera > 0 }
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
