import type { CodigoErro } from '@baly/core/erros'
import { ehErroDeSessao } from '@/lib/cupom/erros'
import { mensagem, rotulosDoParticipante as r } from '@/lib/mensagens'
import { IDADE_MINIMA, validarCelular, validarNascimento, validarNome } from '@/lib/validacao/cadastro'

/**
 * S-11 (P-304): o que a janela "Editar meus dados" mostra quando a alteração é recusada, pelo espelho local ou pelo
 * servidor. Funções puras (o Vitest do site roda sem DOM): a janela só aplica o resultado. Menor de 18 → o erro no
 * campo e a orientação de falar com o atendimento (alerta); senha errada → no campo da senha; sessão caída → /entrar;
 * recusa sem campo (robô, limite, bloqueio, instabilidade) → o texto do serviço num aviso de erro. Nenhum valor de campo
 * entra nos textos.
 */

export type CampoDosDados = 'nome' | 'nascimento' | 'celular' | 'senha'
export type ErrosDosDados = Partial<Record<CampoDosDados, string>>
export type ValoresDosDados = Readonly<Record<CampoDosDados, string>>

export interface AvisoDaJanela {
  readonly texto: string
  /** A orientação de falar com o atendimento (menor de 18) é alerta; o resto, erro. */
  readonly alerta: boolean
}

/** Na ordem da tela: o foco vai para o primeiro campo com erro. */
const CAMPOS: readonly CampoDosDados[] = ['nome', 'nascimento', 'celular', 'senha']

const ORIENTACAO_DO_MENOR: AvisoDaJanela = { texto: r.dados_menor, alerta: true }

function ehCampo(nome: string): nome is CampoDosDados {
  return (CAMPOS as readonly string[]).includes(nome)
}

function textoDoErro(codigo: CodigoErro): string {
  return mensagem(codigo, { idade: IDADE_MINIMA })
}

/** O espelho do servidor (`lib/validacao/cadastro.ts`), antes de chamar a Server Action. */
export function validarDados(v: ValoresDosDados): {
  readonly erros: ErrosDosDados
  readonly aviso: AvisoDaJanela | null
} {
  const erros: ErrosDosDados = {}
  const nome = validarNome(v.nome)
  if (nome !== null) erros.nome = textoDoErro(nome)
  const nascimento = validarNascimento(v.nascimento)
  if (nascimento !== null) erros.nascimento = textoDoErro(nascimento)
  const celular = validarCelular(v.celular)
  if (celular !== null) erros.celular = textoDoErro(celular)
  if (v.senha === '') erros.senha = r.dados_senha_vazia
  return { erros, aviso: nascimento === 'menor_de_idade' ? ORIENTACAO_DO_MENOR : null }
}

/** A recusa como chega da Server Action (`{ ok: false, erro, mensagem, campos? }`). */
export interface RecusaDosDados {
  readonly erro: string
  readonly mensagem: string
  readonly campos?: Readonly<Record<string, { readonly erro: string; readonly mensagem: string }>>
}

export interface FalhaNaTela {
  /** A sessão caiu: a tela vai para o login. */
  readonly destino: '/entrar' | null
  readonly erros: ErrosDosDados
  readonly aviso: AvisoDaJanela | null
}

/** A recusa do servidor (ou do banco, pela idade) na tela. Campo que a janela não tem é ignorado. */
export function falhaDosDados(resposta: RecusaDosDados): FalhaNaTela {
  if (ehErroDeSessao(resposta.erro)) return { destino: '/entrar', erros: {}, aviso: null }
  const erros: ErrosDosDados = {}
  for (const [campo, falha] of Object.entries(resposta.campos ?? {})) {
    if (ehCampo(campo)) erros[campo] = falha.mensagem
  }
  if (resposta.erro === 'senha_incorreta') erros.senha = resposta.mensagem
  const menor = resposta.campos?.nascimento?.erro === 'menor_de_idade'
  return {
    destino: null,
    erros,
    aviso: menor
      ? ORIENTACAO_DO_MENOR
      : Object.keys(erros).length === 0
        ? { texto: resposta.mensagem, alerta: false }
        : null,
  }
}
