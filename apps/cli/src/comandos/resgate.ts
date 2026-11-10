/**
 * `pnpm cli resgate pedir` (frente A; S-07), **desligado** na S-09: pelo regulamento oficial, os brindes são
 * concedidos automaticamente a cada faixa de pontos atingida, sem pedido nem débito. O comando continua para mostrar
 * o código claro (`resgate_desativado`); o endereço de entrega vai para o perfil (`conta endereco definir`).
 *
 * `resgate pedir --premio <id> --json` imprime `{ok:false, erro:'resgate_desativado', mensagem}`.
 *
 * `pnpm cli brindes confirmar` (resgate_confirmado; regulamento 8.6.1): o participante confirma o resgate de um brinde
 * `disponivel` (o id da concessão vem da `cartela`, do `premios listar` ou do `historico resgates`). Sem os campos do
 * endereço, vale o do perfil; com eles, o informado vira também o do perfil. A senha vai de novo pela entrada
 * padrão (na persona gerada, a de teste da sessão) e o Turnstile é o da ação `resgate`. Contrato com o Roteiro 3:
 * `brindes confirmar --id <n> [--cep … --uf <UF> [--complemento]] [--turnstile <t>] --json` →
 * `{ok:true, dados:{id, protocolo, status:'solicitado', confirmado_em, prazo_postagem_ate, endereco_salvo, email}}`
 * (e-mail mascarado; endereço e senha nunca impressos).
 */
import { parseArgs } from 'node:util'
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
import { OPCOES_DO_ENDERECO } from './contaEndereco.ts'

/** Inteiro positivo vira número; o resto segue cru e o Zod do serviço recusa (`entrada_invalida`). */
export function numeroOuTexto(valor: string | undefined): number | string | undefined {
  return valor !== undefined && /^\d{1,15}$/.test(valor) ? Number(valor) : valor
}

const pedir: Comando = {
  uso: 'resgate pedir --premio <id>',
  resumo: 'Desligado (S-09): os brindes vêm das faixas; o endereço de entrega é o do perfil (conta endereco)',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { ...OPCOES_COMUNS, premio: { type: 'string' } } })
    if (values.premio === undefined) throw new ErroDeUso('Informe --premio <id> (pnpm cli premios listar).')
    const amb = ambienteDaCli()
    const { token, ctx } = chamadaComSessao(amb.pasta, values.sessao)
    const r = await resgate.pedir(amb.deps, { entrada: { premio_id: numeroOuTexto(values.premio) }, token, ctx })
    return imprimirResultado(r, values.json, () => 'Resgate pedido.')
  },
}

const DATA = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short' })

const confirmar: Comando = {
  uso: 'brindes confirmar --id <n> --celular <11 dígitos> [--cep … --uf <UF> [--referencia <texto>]]',
  resumo: 'Confirma o resgate de um brinde disponível (regulamento 8.6.1): senha de novo + Turnstile; e-mail na fila',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: {
        ...OPCOES_COMUNS,
        ...OPCOES_TURNSTILE,
        ...OPCOES_DO_ENDERECO,
        id: { type: 'string' },
        celular: { type: 'string' },
      },
    })
    if (values.id === undefined)
      throw new ErroDeUso('Informe --id <n> (o brinde disponível na cartela ou em premios listar).')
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
    const comEndereco = Object.keys(endereco).length > 0
    const r = await resgate.confirmar(amb.deps, {
      entrada: {
        id: numeroOuTexto(values.id),
        ...(comEndereco ? { endereco } : {}),
        ...(values.celular === undefined ? {} : { celular: values.celular }),
        senha,
        ...tokenTurnstile(values, amb.env),
      },
      token,
      ctx,
    })
    return imprimirResultado(r, values.json, (d) =>
      [
        `Resgate confirmado: ${d.protocolo} (solicitado), postagem até ${DATA.format(new Date(d.prazo_postagem_ate))}.`,
        d.endereco_salvo ? 'O endereço informado também ficou salvo no perfil.' : '',
        `O e-mail de confirmação vai para ${d.email} (fila de saída).`,
      ]
        .filter((linha) => linha !== '')
        .join('\n'),
    )
  },
}

export const comandosDoResgate = { pedir, confirmar }
