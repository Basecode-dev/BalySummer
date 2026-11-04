/**
 * `pnpm cli admin impedidos listar|adicionar|remover` (frente R2; S-09, decisão 4): a lista de CPFs impedidos, só
 * para o administrador (auditor com `admin_roles.adm`, ligado no banco), com a sessão da equipe (`admin entrar`). O
 * CPF vai pela entrada padrão no `adicionar` (nunca em argumento, nem no histórico do terminal); a saída só traz o
 * CPF mascarado. Sem a marca de administrador: `sem_permissao`.
 *
 * - `admin impedidos listar [--cursor c] [--limite n] --json` → `{itens[{id, cpf, motivo, origem, criado_em,
 *   criado_por}], proximo_cursor}`;
 * - `admin impedidos adicionar --motivo "10 a 200" --json` (CPF na entrada padrão) → `{id, ja_cadastrado}`;
 * - `admin impedidos remover --id n --json` → `{id}`.
 */
import { parseArgs } from 'node:util'
import { admin } from '@baly/core/admin'
import type { Comando } from '../comando.ts'
import { ErroDeUso } from '../saida.ts'
import { ambienteDaEquipe, sessaoDaPersona } from './adminCli.ts'
import { imprimirResultado, linhasDaEntrada, OPCOES_COMUNS } from './contaCli.ts'
import { numeroOuTexto } from './resgate.ts'

const impedidos: Comando = {
  uso: 'admin impedidos listar|adicionar|remover [--motivo <m>] [--id <n>] [--cursor <c>] [--limite <n>]',
  resumo: 'CPFs impedidos (S-09; só o administrador): listar mascarados, adicionar (CPF na entrada padrão), remover',
  async executar({ args }) {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: {
        ...OPCOES_COMUNS,
        motivo: { type: 'string' },
        id: { type: 'string' },
        cursor: { type: 'string' },
        limite: { type: 'string' },
      },
    })
    const acao = positionals[0]
    if (positionals.length !== 1 || acao === undefined || !['listar', 'adicionar', 'remover'].includes(acao)) {
      throw new ErroDeUso('Use admin impedidos listar, adicionar (CPF na entrada padrão) ou remover --id <n>.')
    }
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)

    if (acao === 'listar') {
      const r = await admin.impedidosListar(amb.deps, {
        entrada: {
          ...(values.cursor === undefined ? {} : { cursor: values.cursor }),
          ...(values.limite === undefined ? {} : { limite: numeroOuTexto(values.limite) }),
        },
        token,
        ctx,
      })
      return imprimirResultado(r, values.json, (d) =>
        [
          ...d.itens.map(
            (i) =>
              `id ${String(i.id)} · ${i.cpf} · ${i.origem} · ${i.criado_em}` +
              (i.criado_por === null ? '' : ` · por ${i.criado_por}`) +
              (i.motivo === null ? '' : ` · ${i.motivo}`),
          ),
          d.itens.length === 0 ? 'Nenhum CPF impedido.' : '',
          d.proximo_cursor === null ? '' : `Mais: --cursor ${d.proximo_cursor}`,
        ]
          .filter((linha) => linha !== '')
          .join('\n'),
      )
    }

    if (acao === 'adicionar') {
      if (values.motivo === undefined) throw new ErroDeUso('Informe --motivo (10 a 200 caracteres, sem dado pessoal).')
      const [cpf = ''] = await linhasDaEntrada()
      if (cpf === '') throw new ErroDeUso('Passe o CPF pela entrada padrão (nunca como argumento).')
      const r = await admin.impedidoAdicionar(amb.deps, { entrada: { cpf, motivo: values.motivo }, token, ctx })
      return imprimirResultado(
        r,
        values.json,
        (d) =>
          `CPF incluído na lista de impedidos (id ${String(d.id)}).` +
          (d.ja_cadastrado ? ' Já existe conta com este CPF: ela passa a ser impedida.' : ''),
      )
    }

    if (values.id === undefined) throw new ErroDeUso('Informe --id <n> (admin impedidos listar).')
    const r = await admin.impedidoRemover(amb.deps, { entrada: { id: numeroOuTexto(values.id) }, token, ctx })
    return imprimirResultado(r, values.json, (d) => `Registro ${String(d.id)} removido da lista de impedidos.`)
  },
}

export const comandosDosImpedidos = { impedidos }
