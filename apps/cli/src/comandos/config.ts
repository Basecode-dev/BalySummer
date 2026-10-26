/**
 * `pnpm cli admin config listar|definir` (frente M; S-08, "pode cair"): parâmetros de `settings`, só para a gestão.
 * Na semana, só `captcha_ativo` e `modo_instabilidade` mudam pelo painel; o resto é "só por migração"
 * (`parametro_so_migracao`). Toda mudança vai para a auditoria com antes e depois, e alerta a gestão.
 */
import { parseArgs } from 'node:util'
import { configDefinir, configListar } from '@baly/core/painel'
import type { Parametro, SaidaConfigDefinir, SaidaConfigListar } from '@baly/core/painel'
import type { Comando } from '../comando.ts'
import { ErroDeUso } from '../saida.ts'
import { exigirOpcao, imprimirResultado, OPCOES_COMUNS } from './contaCli.ts'
import { comSessaoDaEquipe } from './painelCli.ts'

const json = (valor: unknown) => JSON.stringify(valor)

function faixa(p: Parametro): string {
  if (p.minimo === null && p.maximo === null) return ''
  return `, ${p.minimo === null ? '…' : String(p.minimo)}–${p.maximo === null ? '…' : String(p.maximo)}`
}

export function textoDaConfig(d: SaidaConfigListar): string {
  if (d.itens.length === 0) return 'Nenhum parâmetro.'
  return d.itens
    .map(
      (p) =>
        `${p.chave} = ${json(p.valor)} (${p.tipo}${faixa(p)}) · ${p.so_migracao ? 'só por migração' : 'muda pelo painel'}`,
    )
    .join('\n')
}

/** `--valor` é JSON: `true`, `5`, `"texto"`. Texto solto é erro de uso (evita gravar `"true"` no lugar de `true`). */
export function lerValor(texto: string): unknown {
  try {
    return JSON.parse(texto) as unknown
  } catch {
    throw new ErroDeUso('--valor precisa ser JSON: true, false, um número ou "texto entre aspas".')
  }
}

const config: Comando = {
  uso: 'admin config (listar | definir --chave <c> --valor <json>)',
  resumo: 'Parâmetros (gestão; pode cair): listar valor, tipo e faixa; definir os que mudam pelo painel',
  async executar({ args }) {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { ...OPCOES_COMUNS, chave: { type: 'string' }, valor: { type: 'string' } },
    })
    const [acao] = positionals
    if (positionals.length !== 1 || (acao !== 'listar' && acao !== 'definir')) {
      throw new ErroDeUso('Use admin config listar ou admin config definir --chave <c> --valor <json>.')
    }
    if (acao === 'listar') {
      if (values.chave !== undefined || values.valor !== undefined) {
        throw new ErroDeUso('admin config listar não recebe --chave nem --valor.')
      }
      const r = await comSessaoDaEquipe(configListar, values.sessao, {})
      return imprimirResultado(r, values.json, textoDaConfig)
    }
    const entrada = {
      chave: exigirOpcao(values.chave, '--chave'),
      valor: lerValor(exigirOpcao(values.valor, '--valor')),
    }
    const r = await comSessaoDaEquipe(configDefinir, values.sessao, entrada)
    return imprimirResultado(
      r,
      values.json,
      (d: SaidaConfigDefinir) =>
        `${d.chave}: ${json(d.antes)} → ${json(d.depois)} (registrado na auditoria, com alerta à gestão).`,
    )
  },
}

export const comandosDaConfig = { config }
