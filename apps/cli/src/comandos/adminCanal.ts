/**
 * `pnpm cli admin canal [--url <https://… | mailto:…> | --remover]` (brindes_especificacao): o canal de atendimento
 * (`suporte_url`) que o site mostra no rodapé e o app no painel do participante.
 *
 * - sem opção: mostra o canal atual, como o site público vê (`regras`, chave publicável, sem sessão);
 * - `--url <u> --sessao <rótulo>` → `{suporte_url, alterado}`: só o administrador (auditor com `admin_roles.adm`), só
 *   `https://` ou `mailto:`, até 300 caracteres (o banco confere de novo e alerta a gestão);
 * - `--remover --sessao <rótulo>` → `{suporte_url: null, alterado}`: o link "Atendimento" some.
 */
import { parseArgs } from 'node:util'
import { admin } from '@baly/core/admin'
import { criarLeiturasPublicas, criarLeitorPublico } from '@baly/core/leituras'
import type { Comando } from '../comando.ts'
import { ErroDeUso } from '../saida.ts'
import { ambienteDaEquipe, sessaoDaPersona } from './adminCli.ts'
import { imprimirResultado, OPCOES_COMUNS } from './contaCli.ts'
import { contextoDaSessao, contextoDoServico } from './contaSessao.ts'

const canal: Comando = {
  uso: 'admin canal [--url <https://… | mailto:…> | --remover]',
  resumo: 'Canal de atendimento do site e do app: mostra; define ou remove (só o administrador; https:// ou mailto:)',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, url: { type: 'string' }, remover: { type: 'boolean', default: false } },
    })
    if (values.url !== undefined && values.remover) throw new ErroDeUso('Use --url ou --remover, não os dois.')
    const amb = ambienteDaEquipe()

    if (values.url === undefined && !values.remover) {
      const leituras = criarLeiturasPublicas(criarLeitorPublico(amb.env))
      const r = await leituras.regras(amb.deps, { entrada: {}, ctx: contextoDoServico(contextoDaSessao(null)) })
      return imprimirResultado(
        r.ok ? { ok: true as const, dados: { suporte_url: r.dados.suporte_url } } : r,
        values.json,
        (d) =>
          d.suporte_url === null ? 'Sem canal de atendimento (o link não aparece).' : `Atendimento: ${d.suporte_url}`,
      )
    }

    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const r = await admin.canalAtendimento(amb.deps, {
      entrada: { url: values.remover ? null : (values.url ?? null) },
      token,
      ctx,
    })
    return imprimirResultado(r, values.json, (d) => {
      const agora = d.suporte_url ?? 'sem canal (o link some)'
      return d.alterado ? `Canal de atendimento: ${agora}.` : `Nada mudou: o canal já era ${agora}.`
    })
  },
}

export const comandosDoCanal = { canal }
