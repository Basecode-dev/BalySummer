/**
 * `pnpm cli premios <criar|editar|ativar|desativar|apagar>` (frente A; S-07, CONTRATO-TELAS G5 a G7 e apagar), com a
 * sessão do administrador (auditor com `admin_roles.adm`; faixas-adm). O `premios listar` do participante é da frente
 * U (leituras).
 *
 * Contrato (`--sessao <rótulo> --json`): `premios criar --nome n --faixa f --modelo m --valor 19.90 --estoque e
 * [--ordem o] [--idem <uuid>]` → `{id, ativo:false, repetido}` (nasce inativo; P-130); `premios editar --id n [--nome]
 * [--faixa] [--modelo] [--valor] [--ordem]` → `{id}`; `premios ativar|desativar --id n` → `{id, ativo, retroativos}`;
 * `premios apagar --id n` → `{id, apagado:true}`.
 */
import { randomUUID } from 'node:crypto'
import { parseArgs } from 'node:util'
import { premios } from '@baly/core/resgate'
import type { Comando } from '../comando.ts'
import { ambienteDaEquipe, sessaoDaPersona } from './adminCli.ts'
import { imprimirResultado, OPCOES_COMUNS } from './contaCli.ts'
import { numeroOuTexto } from './resgate.ts'

/** Reais com ponto ou vírgula ("19,90"); o resto segue cru e o Zod do serviço recusa. */
function valorEmReais(valor: string | undefined): number | string | undefined {
  if (valor === undefined) return undefined
  const normalizado = valor.replace(',', '.')
  return /^\d{1,5}(\.\d{1,2})?$/.test(normalizado) ? Number(normalizado) : valor
}

const OPCOES_DO_PREMIO = {
  nome: { type: 'string' },
  faixa: { type: 'string' },
  modelo: { type: 'string' },
  valor: { type: 'string' },
  ordem: { type: 'string' },
} as const

function camposDoPremio(values: { [K in keyof typeof OPCOES_DO_PREMIO]?: string | undefined }) {
  const campos = {
    nome: values.nome,
    faixa_pontos: numeroOuTexto(values.faixa),
    modelo: values.modelo,
    valor_mercado: valorEmReais(values.valor),
    ordem: numeroOuTexto(values.ordem),
  }
  return Object.fromEntries(Object.entries(campos).filter(([, valor]) => valor !== undefined))
}

const criar: Comando = {
  uso: 'premios criar --nome <n> --faixa <pts> --modelo <m> --valor <R$> --estoque <n> [--ordem <n>] [--idem <uuid>]',
  resumo: 'Cria um prêmio (G5; só o administrador): nasce inativo; o mesmo --idem devolve o mesmo prêmio',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, ...OPCOES_DO_PREMIO, estoque: { type: 'string' }, idem: { type: 'string' } },
    })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    // P-130: gerado aqui, como a tela gera ao abrir a folha; repetir com o mesmo --idem não cria outro prêmio.
    const idem = values.idem ?? randomUUID()
    const entrada = {
      ...camposDoPremio(values),
      ...(values.estoque === undefined ? {} : { estoque_inicial: numeroOuTexto(values.estoque) }),
      idem,
    }
    const r = await premios.criar(amb.deps, { entrada, token, ctx })
    return imprimirResultado(
      r,
      values.json,
      (d) =>
        `Prêmio #${String(d.id)} ${d.repetido ? 'já criado com este idem (nenhum novo)' : 'criado (inativo)'}. ` +
        `Ative: pnpm cli premios ativar --id ${String(d.id)} · idem ${idem}`,
    )
  },
}

const editar: Comando = {
  uso: 'premios editar --id <n> [--nome] [--faixa] [--modelo] [--valor] [--ordem]',
  resumo: 'Edita um prêmio (G6; só o administrador): pontos só sem resgate; nome e modelo só sem brinde',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, ...OPCOES_DO_PREMIO, id: { type: 'string' } },
    })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const entrada = { id: numeroOuTexto(values.id), ...camposDoPremio(values) }
    const r = await premios.editar(amb.deps, { entrada, token, ctx })
    return imprimirResultado(r, values.json, (d) => `Prêmio #${String(d.id)} atualizado.`)
  },
}

function ativacao(ativo: boolean): Comando {
  const acao = ativo ? 'ativar' : 'desativar'
  return {
    uso: `premios ${acao} --id <n>`,
    resumo: ativo
      ? 'Ativa a faixa (G7): aparece no site e concede o brinde, em lote, a quem já tem os pontos (S-09)'
      : 'Desativa a faixa (G7): sai do site; brinde já concedido continua; com resgate, nunca é apagada',
    async executar({ args }) {
      const { values } = parseArgs({ args: [...args], options: { ...OPCOES_COMUNS, id: { type: 'string' } } })
      const amb = ambienteDaEquipe()
      const { token, ctx } = sessaoDaPersona(amb, values.sessao)
      const servico = ativo ? premios.ativar : premios.desativar
      const r = await servico(amb.deps, { entrada: { id: numeroOuTexto(values.id) }, token, ctx })
      return imprimirResultado(
        r,
        values.json,
        (d) =>
          `Prêmio #${String(d.id)} ${d.ativo ? 'ativo (no site)' : 'inativo (fora do site)'}.` +
          (d.retroativos.concedidos === 0 ? '' : ` ${String(d.retroativos.concedidos)} brinde(s) concedido(s) agora.`) +
          (d.retroativos.restantes === 0
            ? ''
            : ` Faltam ${String(d.retroativos.restantes)}: rode premios ativar --id ${String(d.id)} de novo.`),
      )
    },
  }
}

const apagar: Comando = {
  uso: 'premios apagar --id <n>',
  resumo: 'Apaga o prêmio nunca usado (só o administrador); com resgate, só desativar',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { ...OPCOES_COMUNS, id: { type: 'string' } } })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const r = await premios.apagar(amb.deps, { entrada: { id: numeroOuTexto(values.id) }, token, ctx })
    return imprimirResultado(r, values.json, (d) => `Prêmio #${String(d.id)} apagado.`)
  },
}

export const comandosDosPremios = {
  criar,
  editar,
  ativar: ativacao(true),
  desativar: ativacao(false),
  apagar,
}
