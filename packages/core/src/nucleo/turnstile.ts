import { z } from 'zod'
import { ehAmbienteDeDesenvolvimento, TURNSTILE_SEGREDOS_DE_TESTE } from '../config/env.ts'
import type { ModoAmbiente } from '../config/env.ts'
import { falha, ok } from './erros.ts'
import type { Resultado } from './erros.ts'
import type { IpConfiavel } from './ip.ts'

/**
 * Turnstile validado pelo nosso servidor (DECISOES-DIA-0 §4.3): com a chave secreta, o Auth pula o próprio CAPTCHA.
 * As ações têm os mesmos nomes do `components/seguranca/Turnstile.tsx` do front (guia, §A.4; o componente tipa a ação
 * com {@link AcaoTurnstile}): o nome vai dentro do token e é conferido aqui, para que um token de "entrar" não sirva no
 * "endereco". S-12 (regulamento vs3, 17/11): saiu a `resgate` (a confirmação do resgate pelo participante saiu).
 */
export const ACOES_TURNSTILE = [
  'cadastro',
  'reenviar_codigo',
  'entrar',
  'recuperar',
  'admin_entrar',
  'cupom_url',
  /** R2 (S-09): endereço de entrega no perfil (`conta endereco definir`). */
  'endereco',
  /** S-10: baixar a cópia dos próprios dados (`conta baixar-lgpd`), com a senha de novo. */
  'lgpd_baixar',
  /** S-11: corrigir nome, nascimento e celular no perfil (`conta dados`), com a senha de novo. */
  'perfil',
] as const
export type AcaoTurnstile = (typeof ACOES_TURNSTILE)[number]

export const URL_SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'

/** Limite documentado pela Cloudflare para o token do widget. */
const TAMANHO_MAXIMO_DO_TOKEN = 2048

export interface PedidoTurnstile {
  /** O campo `turnstile` da entrada, como veio do cliente (ainda não validado). */
  readonly token: unknown
  readonly acao: AcaoTurnstile
  readonly ip: IpConfiavel
}

export type VerificadorTurnstile = (pedido: PedidoTurnstile) => Promise<Resultado<null, 'captcha_invalido'>>

export interface ConfigTurnstile {
  /** Lido só na hora de validar: quem não usa Turnstile não precisa da variável. Pode lançar `EnvInvalidoError`. */
  readonly segredo: () => string
  readonly ambiente: { readonly modo: ModoAmbiente; readonly ref: string | null }
  /**
   * Hosts do site aceitos no token (P-034); vazio = não confere. Não vale para as chaves de teste. Como função, é lido
   * a cada validação (como o segredo): configuração inválida falha só quem usa Turnstile.
   */
  readonly hostnames?: readonly string[] | (() => readonly string[])
  readonly tempoLimiteMs?: number
  /** Só para testes. */
  readonly fetch?: typeof fetch
}

const RESPOSTA = z.object({
  success: z.boolean(),
  'error-codes': z.array(z.string()).default([]),
  action: z.string().optional(),
  hostname: z.string().optional(),
})

/** Erros que dizem que o nosso pedido está errado (segredo, formato), não o usuário. */
const ERROS_NOSSOS = new Set(['missing-input-secret', 'invalid-input-secret', 'bad-request'])

export function criarVerificadorTurnstile(config: ConfigTurnstile): VerificadorTurnstile {
  const buscar = config.fetch ?? fetch
  const lerHostnames = () => (typeof config.hostnames === 'function' ? config.hostnames() : (config.hostnames ?? []))

  return async ({ token, acao, ip }) => {
    if (typeof token !== 'string' || token === '' || token.length > TAMANHO_MAXIMO_DO_TOKEN) {
      return falha('captcha_invalido')
    }
    const segredo = config.segredo()
    const hostnames = lerHostnames()
    const deTeste = TURNSTILE_SEGREDOS_DE_TESTE.includes(segredo)
    // Chave de teste aprova qualquer coisa: fora do desenvolvimento, é configuração errada, nunca "passa".
    if (deTeste && !ehAmbienteDeDesenvolvimento(config.ambiente)) return falha('erro_interno')

    let corpo: unknown
    try {
      const resposta = await buscar(URL_SITEVERIFY, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ secret: segredo, response: token, remoteip: ip }),
        redirect: 'error',
        signal: AbortSignal.timeout(config.tempoLimiteMs ?? 5_000),
      })
      if (resposta.status >= 500) return falha('servico_pausado')
      corpo = await resposta.json()
    } catch {
      return falha('servico_pausado')
    }

    const lido = RESPOSTA.safeParse(corpo)
    if (!lido.success) return falha('servico_pausado')
    const { success, action, hostname } = lido.data
    const codigos = lido.data['error-codes']
    if (!success) {
      if (codigos.includes('internal-error')) return falha('servico_pausado')
      if (codigos.some((codigo) => ERROS_NOSSOS.has(codigo))) return falha('erro_interno')
      return falha('captcha_invalido')
    }
    // O token de teste pode vir sem ação; com ação, ela precisa ser a esperada, como na produção.
    const acaoConfere = action === acao || (deTeste && (action === undefined || action === ''))
    if (!acaoConfere) return falha('captcha_invalido')
    if (!deTeste && hostnames.length > 0 && (hostname === undefined || !hostnames.includes(hostname))) {
      return falha('captcha_invalido')
    }
    return ok(null)
  }
}
