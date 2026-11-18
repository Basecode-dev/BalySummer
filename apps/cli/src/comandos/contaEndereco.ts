/**
 * `pnpm cli conta endereco [definir]` (frente R2; S-09): o endereço de entrega no perfil, com os mesmos serviços que a
 * tela do perfil vai usar. Ler devolve só o resumo mascarado; definir pede a senha de novo (entrada padrão, nunca em
 * argumento; na persona gerada, a de teste guardada na sessão) e o Turnstile `endereco`; o endereço vai em claro ao
 * serviço, que cifra. Nada é impresso além do contrato (o resumo já vem mascarado do serviço).
 *
 * Contrato com o Roteiro 3:
 * - `conta endereco --json` → `{ok:true, dados:{cadastrado, resumo, atualizado_em}}`;
 * - `conta endereco definir --cep <8> --numero <n> --logradouro <l> --bairro <b> --cidade <c> --uf <UF>
 *   [--complemento <c>] [--turnstile <t>] --json` (senha na entrada padrão) →
 *   `{ok:true, dados:{resumo, atualizado_em, brindes_liberados, brindes_atualizados, brindes_com_a_logistica}}`
 *   (S-11: os brindes em conferência que receberam o endereço novo e os que já estão com a logística; S-12: os que
 *   esperavam endereço e celular e foram liberados para a entrega).
 */
import { parseArgs } from 'node:util'
import { conta } from '@baly/core/conta'
import type { SaidaDefinirEndereco } from '@baly/core/resgate'
import type { Comando } from '../comando.ts'
import { ErroDeUso } from '../saida.ts'
import {
  ambienteDaCli,
  chamadaComSessao,
  imprimirResultado,
  linhasDaEntrada,
  OPCOES_COMUNS,
  OPCOES_TURNSTILE,
  tokenTurnstile,
} from './contaCli.ts'

export const OPCOES_DO_ENDERECO = {
  cep: { type: 'string' },
  numero: { type: 'string' },
  logradouro: { type: 'string' },
  bairro: { type: 'string' },
  cidade: { type: 'string' },
  uf: { type: 'string' },
  complemento: { type: 'string' },
  referencia: { type: 'string' },
} as const

/** S-12: a linha dos brindes que esperavam endereço e celular e foram liberados para a entrega agora. */
export function linhaDosLiberados(n: number): string {
  return `${String(n)} brinde(s) liberado(s) para a entrega: o prazo de postagem de 30 dias começa agora.`
}

const DATA_E_HORA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  dateStyle: 'short',
  timeStyle: 'short',
})

/**
 * O texto legível do endereço salvo: o resumo mascarado, os brindes liberados para a entrega (S-12: o perfil ficou com
 * endereço e celular) e, desde a S-11, os brindes em conferência que receberam o endereço novo e os que já estão com a
 * logística (não mudam).
 */
export function textoDoEnderecoSalvo(d: SaidaDefinirEndereco): string {
  return [
    `Endereço de entrega salvo: ${d.resumo}`,
    ...(d.brindes_liberados === 0 ? [] : [linhaDosLiberados(d.brindes_liberados)]),
    ...(d.brindes_atualizados === 0
      ? []
      : [`${String(d.brindes_atualizados)} brinde(s) em conferência receberam o endereço novo.`]),
    ...(d.brindes_com_a_logistica === 0
      ? []
      : [
          `${String(d.brindes_com_a_logistica)} brinde(s) já com a logística seguem com o endereço que já estava ` +
            'no pedido: para corrigir, fale com o atendimento.',
        ]),
  ].join('\n')
}

const endereco: Comando = {
  uso: 'conta endereco [definir --cep --numero --logradouro --bairro --cidade --uf [--complemento]]',
  resumo: 'Endereço de entrega no perfil (S-09): ler (mascarado) ou definir (senha de novo + Turnstile)',
  async executar({ args }) {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { ...OPCOES_COMUNS, ...OPCOES_TURNSTILE, ...OPCOES_DO_ENDERECO },
    })
    const acao = positionals[0] ?? 'ver'
    if (positionals.length > 1 || !['ver', 'definir'].includes(acao)) {
      throw new ErroDeUso('Use conta endereco (ler) ou conta endereco definir --cep … (senha na entrada padrão).')
    }
    const amb = ambienteDaCli()
    const { sessao, token, ctx } = chamadaComSessao(amb.pasta, values.sessao)

    if (acao === 'ver') {
      const r = await conta.endereco(amb.deps, { entrada: {}, token, ctx })
      return imprimirResultado(r, values.json, (d) =>
        !d.cadastrado
          ? 'Nenhum endereço de entrega cadastrado. Use conta endereco definir.'
          : `Endereço de entrega: ${d.resumo ?? '(não foi possível ler)'}` +
            (d.atualizado_em === null ? '' : ` · atualizado em ${DATA_E_HORA.format(new Date(d.atualizado_em))}`),
      )
    }

    const [digitada = ''] = await linhasDaEntrada()
    const senha = digitada === '' ? sessao?.senha_de_teste : digitada
    if (senha === undefined) throw new ErroDeUso('Passe a senha pela entrada padrão (nunca como argumento).')
    const dados = Object.fromEntries(
      Object.keys(OPCOES_DO_ENDERECO)
        .map((campo) => [campo, values[campo as keyof typeof OPCOES_DO_ENDERECO]] as const)
        .filter(([, valor]) => valor !== undefined),
    )
    const r = await conta.definirEndereco(amb.deps, {
      entrada: { endereco: dados, senha, ...tokenTurnstile(values, amb.env) },
      token,
      ctx,
    })
    return imprimirResultado(r, values.json, textoDoEnderecoSalvo)
  },
}

export const comandosDoEnderecoDaConta = { endereco }
