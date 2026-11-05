import { definirEnderecoAcao } from '@/lib/acoes/perfil'
import { mensagem } from '@/lib/mensagens'

/**
 * A confirmação do resgate de uma recompensa (regulamento novo, 8.6 a 8.6.4 e 9.2: o brinde fica `disponivel` e o
 * participante seleciona e confirma, com dados e endereço; o prazo de postagem conta da confirmação).
 *
 * **PROVISÓRIO — ligar aqui:** a outra frente cria `confirmarResgateAcao` em `lib/acoes` (entrada `{ id, endereco?,
 * salvar_no_perfil?, senha, turnstile }`, saída `{ protocolo, status, prazo_postagem_ate, email }`). Quando ela
 * existir, troque o corpo de `confirmarResgate` por uma chamada a ela (os tipos abaixo já são os combinados) e apague
 * o caminho antigo. Até lá, com o banco de hoje (brinde `aguardando_endereco`), a confirmação usa o
 * `definirEnderecoAcao`, que libera os brindes que esperavam o endereço.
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
        /** Mascarado (`a***@g***.com`). */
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
  if (entrada.endereco === undefined) {
    // Sem a ação nova não há como confirmar com o endereço do perfil (o banco de hoje já libera sozinho).
    return { ok: false, erro: 'erro_interno', mensagem: mensagem('erro_interno') }
  }
  const form = new FormData()
  const e = entrada.endereco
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
  form.set('senha', entrada.senha)
  form.set('cf-turnstile-response', entrada.turnstile)
  const r = await definirEnderecoAcao(form)
  if (!r.ok) return r
  const email: unknown = Reflect.get(r.dados, 'email')
  return {
    ok: true,
    dados: { protocolo: null, status: null, prazo_postagem_ate: null, email: typeof email === 'string' ? email : null },
  }
}
