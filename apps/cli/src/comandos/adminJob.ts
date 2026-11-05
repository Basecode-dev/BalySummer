/**
 * `pnpm cli job limpar-pendentes` (frente A; S-01, S01-16; P-070): apaga do Auth quem se cadastrou e não confirmou em
 * 24 h. Apaga em massa: exige `--confirmar` (e a confirmação do responsável no chat), ou `--ensaiar` para só contar.
 * Na produção roda pelo Vercel Cron a cada 30 min (`apps/web/app/api/cron/limpar-pendentes`, P-137); aqui, à mão.
 * A saída tem só números.
 */
import { parseArgs } from 'node:util'
import { carregarEnvApi } from '@baly/core/config'
import { limparPendentes } from '@baly/core/conta'
import { criarClienteAdmin, criarDbAdmin } from '@baly/core/db'
import { ok } from '@baly/core/nucleo'
import type { Comando } from '../comando.ts'
import { ErroDeUso } from '../saida.ts'
import { imprimirResultado } from './contaCli.ts'

export const limparPendentesComando: Comando = {
  uso: 'job limpar-pendentes (--ensaiar | --confirmar) [--limite <n>]',
  resumo: 'Apaga do Auth os cadastros não confirmados há mais de 24 h (S01-16); --ensaiar só conta',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: {
        json: { type: 'boolean', default: false },
        ensaiar: { type: 'boolean', default: false },
        confirmar: { type: 'boolean', default: false },
        limite: { type: 'string' },
      },
    })
    if (values.ensaiar === values.confirmar) throw new ErroDeUso('Use --ensaiar (só contar) ou --confirmar (apagar).')
    const limite = values.limite === undefined ? 100 : Number(values.limite)
    if (!Number.isInteger(limite) || limite < 1 || limite > 1000) throw new ErroDeUso('--limite vai de 1 a 1000.')
    const env = carregarEnvApi(process.env)
    const db = criarDbAdmin(env)
    const resultado = await limparPendentes(
      { rpc: (funcao, a) => db.rpc(funcao, a), admin: criarClienteAdmin(env).auth.admin },
      { limite, ensaiar: values.ensaiar },
    )
    return imprimirResultado(ok({ ...resultado, ensaio: values.ensaiar }), values.json, (d) =>
      d.ensaio
        ? `Ensaio: ${String(d.encontrados)} usuários seriam apagados (nenhum foi).`
        : `Apagados ${String(d.apagados)} de ${String(d.encontrados)}; poupados ${String(d.poupados)} (convite aberto); falhas ${String(d.falhas)}.`,
    )
  },
}
