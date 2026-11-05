import { confirmarResgateAcao } from '@/lib/acoes/resgate'
import { mensagem } from '@/lib/mensagens'

/**
 * A confirmação do resgate de uma recompensa (regulamento vs1, 8.6 a 8.6.4 e 9.2): o brinde fica `disponivel` e o
 * participante confirma com o endereço do perfil ou com outro (que pode virar o do perfil), a senha e o Turnstile. O
 * prazo de postagem conta da confirmação. Monta o formulário campo a campo para `confirmarResgateAcao`; o serviço
 * confere que a concessão é do participante e está `disponivel`.
 */

export interface EnderecoDoResgate {
  readonly cep: string
  readonly logradouro: string
  readonly numero: string
  readonly complemento: string
  readonly bairro: string
  readonly cidade: string
  readonly uf: string
}

export interface EntradaConfirmarResgate {
  /** O id da concessão (nulo enquanto a `cartela` não o trouxer). */
  readonly id: number | null
  /** Sem endereço: o do perfil. */
  readonly endereco?: EnderecoDoResgate
  readonly salvar_no_perfil?: boolean
  readonly senha: string
  readonly turnstile: string
}

export type RespostaConfirmarResgate =
  | {
      readonly ok: true
      readonly dados: {
        readonly protocolo: string | null
        readonly status: string | null
        readonly prazo_postagem_ate: string | null
        /** Mascarado (`a***@gmail.com`). */
        readonly email: string | null
      }
    }
  | {
      readonly ok: false
      readonly erro: string
      readonly mensagem: string
      readonly campos?: Readonly<Record<string, { readonly erro: string; readonly mensagem: string }>>
    }

export async function confirmarResgate(entrada: EntradaConfirmarResgate): Promise<RespostaConfirmarResgate> {
  if (entrada.id === null) {
    // Banco sem a migração resgate_confirmado (a `cartela` ainda não traz o id): nada a confirmar.
    return { ok: false, erro: 'resgate_nao_encontrado', mensagem: mensagem('resgate_nao_encontrado') }
  }
  const form = new FormData()
  form.set('id', String(entrada.id))
  const e = entrada.endereco
  if (e === undefined) {
    form.set('usar_endereco_do_perfil', 'sim')
  } else {
    const campos: readonly (readonly [string, string])[] = [
      ['cep', e.cep],
      ['logradouro', e.logradouro],
      ['numero', e.numero],
      ['complemento', e.complemento],
      ['bairro', e.bairro],
      ['cidade', e.cidade],
      ['uf', e.uf],
    ]
    for (const [campo, valor] of campos) form.set(campo, valor)
    if (entrada.salvar_no_perfil === true) form.set('salvar_no_perfil', 'sim')
  }
  form.set('senha', entrada.senha)
  form.set('cf-turnstile-response', entrada.turnstile)
  const r = await confirmarResgateAcao(form)
  if (!r.ok) return r
  return {
    ok: true,
    dados: {
      protocolo: r.dados.protocolo,
      status: r.dados.status,
      prazo_postagem_ate: r.dados.prazo_postagem_ate,
      email: r.dados.email,
    },
  }
}
