/**
 * `pnpm cli resgate pedir` (frente A; S-07, CONTRATO-TELAS P4): o resgate do participante pela CLI, com o mesmo
 * serviço que a folha de resgate vai usar. A senha vem pela entrada padrão (nunca em argumento; na persona gerada, a
 * de teste guardada na sessão); o `idem` é gerado aqui, como a tela gera ao abrir a folha (`--idem` repete um pedido).
 * O endereço vai em claro ao serviço, que cifra; nada é impresso além do contrato (o e-mail sai mascarado).
 *
 * Contrato com o Roteiro 3 da frente M: `resgate pedir --premio <id> --cep <8> --numero <n> --logradouro <l>
 * --bairro <b> --cidade <c> --uf <UF> [--complemento <c>] [--idem <uuid>] --json` imprime
 * `{ok:true, dados:{id, protocolo, status, eventos[{status, em}], saldo_apos, email}}`.
 */
import { randomUUID } from 'node:crypto'
import { parseArgs } from 'node:util'
import { ETAPAS_DO_RESGATE, rotuloDoResgate } from '@baly/core/leituras'
import { resgate } from '@baly/core/resgate'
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

/** Inteiro positivo vira número; o resto segue cru e o Zod do serviço recusa (`entrada_invalida`). */
export function numeroOuTexto(valor: string | undefined): number | string | undefined {
  return valor !== undefined && /^\d{1,15}$/.test(valor) ? Number(valor) : valor
}

const OPCOES_DO_ENDERECO = {
  cep: { type: 'string' },
  numero: { type: 'string' },
  logradouro: { type: 'string' },
  bairro: { type: 'string' },
  cidade: { type: 'string' },
  uf: { type: 'string' },
  complemento: { type: 'string' },
} as const

const pedir: Comando = {
  uso: 'resgate pedir --premio <id> --cep --numero --logradouro --bairro --cidade --uf [--complemento] [--idem]',
  resumo: 'Pede o resgate (P4): Turnstile + senha de novo (entrada padrão); endereço cifrado pelo servidor',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: {
        ...OPCOES_COMUNS,
        ...OPCOES_TURNSTILE,
        ...OPCOES_DO_ENDERECO,
        premio: { type: 'string' },
        idem: { type: 'string' },
      },
    })
    if (values.premio === undefined) throw new ErroDeUso('Informe --premio <id> (pnpm cli premios listar).')
    const amb = ambienteDaCli()
    const { sessao, token, ctx } = chamadaComSessao(amb.pasta, values.sessao)
    const [digitada = ''] = await linhasDaEntrada()
    const senha = digitada === '' ? sessao?.senha_de_teste : digitada
    if (senha === undefined) throw new ErroDeUso('Passe a senha pela entrada padrão (nunca como argumento).')

    const endereco = Object.fromEntries(
      Object.keys(OPCOES_DO_ENDERECO)
        .map((campo) => [campo, values[campo as keyof typeof OPCOES_DO_ENDERECO]] as const)
        .filter(([, valor]) => valor !== undefined),
    )
    const r = await resgate.pedir(amb.deps, {
      entrada: {
        premio_id: numeroOuTexto(values.premio),
        idem: values.idem ?? randomUUID(),
        endereco,
        senha,
        ...tokenTurnstile(values, amb.env),
      },
      token,
      ctx,
    })
    return imprimirResultado(r, values.json, (d) =>
      [
        `Resgate confirmado! ${d.protocolo} · ${rotuloDoResgate(d.status)}`,
        `Linha do tempo: ${d.eventos.map((e) => `${ETAPAS_DO_RESGATE[e.status]} ${e.em}`).join(' → ')}`,
        `Saldo depois: ${String(d.saldo_apos)} pontos · confirmação para ${d.email}`,
      ].join('\n'),
    )
  },
}

export const comandosDoResgate = { pedir }
