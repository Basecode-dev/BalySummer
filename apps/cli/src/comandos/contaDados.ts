/**
 * `pnpm cli conta dados` (frente A; S-11, P-304): o participante corrige o nome, a data de nascimento e o celular, com o
 * mesmo serviço da janela "Editar meus dados" do perfil. A senha vai de novo (entrada padrão, nunca em argumento; na
 * persona gerada, a de teste guardada na sessão) com o Turnstile `perfil`. CPF e e-mail não são opções: só pelo
 * atendimento. A saída diz só **quais** campos mudaram e as contagens dos brindes, nunca os valores.
 *
 * Contrato com o roteiro:
 * - `conta dados --nome <nome> --nascimento AAAA-MM-DD [--celular <DDD9XXXXXXXX>] [--turnstile <t>] --json` (senha na
 *   entrada padrão) → `{ok:true, dados:{alterados, brindes_liberados, brindes_atualizados, brindes_com_a_logistica}}`
 *   (S-12: `brindes_liberados`, os que esperavam endereço e celular e foram para a entrega); menor de 18 →
 *   `{ok:false, erro:'entrada_invalida', campos:{nascimento:'menor_de_idade'}}`.
 */
import { parseArgs } from 'node:util'
import { conta } from '@baly/core/conta'
import type { CampoAlteravel, SaidaAlterarDados } from '@baly/core/conta'
import type { Comando } from '../comando.ts'
import { ErroDeUso } from '../saida.ts'
import { linhaDosLiberados } from './contaEndereco.ts'
import {
  ambienteDaCli,
  chamadaComSessao,
  exigirOpcao,
  imprimirResultado,
  linhasDaEntrada,
  OPCOES_COMUNS,
  OPCOES_TURNSTILE,
  tokenTurnstile,
} from './contaCli.ts'

export const OPCOES_DOS_DADOS = {
  nome: { type: 'string' },
  nascimento: { type: 'string' },
  celular: { type: 'string' },
} as const

/** A entrada do serviço, campo a campo. Sem `--celular`, o campo não vai e o celular atual fica. */
export function entradaDosDados(valores: {
  readonly nome?: string | undefined
  readonly nascimento?: string | undefined
  readonly celular?: string | undefined
}): { nome: string; nascimento: string; celular?: string } {
  const nome = exigirOpcao(valores.nome, '--nome')
  const nascimento = exigirOpcao(valores.nascimento, '--nascimento')
  return valores.celular === undefined ? { nome, nascimento } : { nome, nascimento, celular: valores.celular }
}

const NOMES_DOS_CAMPOS: Readonly<Record<CampoAlteravel, string>> = {
  nome: 'nome',
  nascimento: 'data de nascimento',
  celular: 'celular',
}

function emLista(nomes: readonly string[]): string {
  return nomes.length <= 1 ? nomes.join('') : `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1) ?? ''}`
}

/**
 * O texto legível: os campos que mudaram (pelo nome, nunca o valor) e os brindes. O aviso da logística só vale para o
 * celular: o nome, a logística lê do perfil na hora.
 */
export function textoDosDadosAlterados(d: SaidaAlterarDados): string {
  if (d.alterados.length === 0) return 'Nada mudou: os dados informados já são os do cadastro.'
  const linhas = [`Dados atualizados: ${emLista(d.alterados.map((campo) => NOMES_DOS_CAMPOS[campo]))}.`]
  if (d.brindes_liberados > 0) linhas.push(linhaDosLiberados(d.brindes_liberados))
  if (d.brindes_atualizados > 0) {
    linhas.push(`${String(d.brindes_atualizados)} brinde(s) em conferência receberam o celular novo.`)
  }
  if (d.brindes_com_a_logistica > 0 && d.alterados.includes('celular')) {
    linhas.push(
      `${String(d.brindes_com_a_logistica)} brinde(s) já com a logística seguem com o celular que já estava no ` +
        'pedido: para corrigir, fale com o atendimento.',
    )
  }
  return linhas.join('\n')
}

const dados: Comando = {
  uso: 'conta dados --nome <nome> --nascimento AAAA-MM-DD [--celular <n>]  (entrada padrão: senha)',
  resumo: 'Corrige nome, nascimento e celular (S-11): senha + Turnstile; CPF e e-mail só pelo atendimento',
  async executar({ args }) {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { ...OPCOES_COMUNS, ...OPCOES_TURNSTILE, ...OPCOES_DOS_DADOS },
    })
    if (positionals.length > 0) {
      throw new ErroDeUso('Use conta dados --nome … --nascimento AAAA-MM-DD [--celular …] (senha na entrada padrão).')
    }
    // Antes de qualquer sessão ou chamada: sem os campos, nem a senha é lida.
    const entrada = entradaDosDados(values)
    const amb = ambienteDaCli()
    const { sessao, token, ctx } = chamadaComSessao(amb.pasta, values.sessao)
    const [digitada = ''] = await linhasDaEntrada()
    const senha = digitada === '' ? sessao?.senha_de_teste : digitada
    if (senha === undefined) throw new ErroDeUso('Passe a senha pela entrada padrão (nunca como argumento).')

    const r = await conta.alterarDados(amb.deps, {
      entrada: { ...entrada, senha, ...tokenTurnstile(values, amb.env) },
      token,
      ctx,
    })
    return imprimirResultado(r, values.json, textoDosDadosAlterados)
  },
}

export const comandosDosDadosDaConta = { dados }
