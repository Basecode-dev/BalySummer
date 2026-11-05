/**
 * `pnpm cli job limpar-fotos` (frente U; P-061; skill `upload-foto-cupom` §6): apaga do Storage os originais já
 * processados ou vencidos e as fotos órfãs que o **banco** lista (`storage_cleanup_candidates`), e marca o que saiu
 * (`storage_cleanup_done`). Apaga em massa: exige `--confirmar` (e a confirmação do responsável no chat), ou
 * `--ensaiar` para só contar por motivo. Na produção roda pelo Vercel Cron a cada 15 min
 * (`apps/web/app/api/cron/limpar-fotos`, P-137); aqui, à mão.
 *
 * A saída tem só números: nenhum caminho de foto, bucket ou URL, nem no `--json`.
 */
import { parseArgs } from 'node:util'
import { carregarEnvApi } from '@baly/core/config'
import { limparFotos } from '@baly/core/cupom'
import type { ResultadoDaLimpezaDeFotos } from '@baly/core/cupom'
import { criarDbAdmin } from '@baly/core/db'
import type { Comando } from '../comando.ts'
import { ErroDeUso, escreverErro } from '../saida.ts'
import { imprimirResultado } from './contaCli.ts'

export interface OpcoesDaLimpezaDeFotos {
  readonly ensaiar: boolean
  readonly limite: number
  readonly json: boolean
}

export function lerOpcoesDaLimpeza(args: readonly string[]): OpcoesDaLimpezaDeFotos {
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
  return { ensaiar: values.ensaiar, limite, json: values.json }
}

export function textoDaLimpeza(d: ResultadoDaLimpezaDeFotos): string {
  const motivos = `originais processados ${String(d.por_motivo.original_processado)} · originais vencidos ${String(d.por_motivo.original_vencido)} · fotos órfãs ${String(d.por_motivo.foto_orfa)}`
  const ignorados = d.ignorados > 0 ? `; ${String(d.ignorados)} itens fora da regra ignorados` : ''
  if (d.ensaio) {
    return `Ensaio: ${String(d.encontrados)} arquivos seriam apagados (${motivos})${ignorados}. Nenhum foi apagado.`
  }
  return [
    `Apagados ${String(d.apagados)} de ${String(d.encontrados)} (${motivos}); falhas ${String(d.falhas)}${ignorados}.`,
    `Marcados no banco: ${String(d.marcados)}${d.nao_marcados > 0 ? `; sem marca ${String(d.nao_marcados)} (a próxima rodada marca)` : ''}.`,
  ].join('\n')
}

export const limparFotosComando: Comando = {
  uso: 'job limpar-fotos (--ensaiar | --confirmar) [--limite <n>]',
  resumo: 'Apaga do Storage os originais e as fotos órfãs que o banco lista (P-061); --ensaiar só conta',
  async executar({ args }) {
    const opcoes = lerOpcoesDaLimpeza(args)
    const env = carregarEnvApi(process.env)
    const db = criarDbAdmin(env)
    const resultado = await limparFotos(
      {
        rpc: (funcao, a) => db.rpc(funcao, a),
        storage: db.storage,
        // Só SQLSTATE e contagens (nunca caminho); aparece com BALY_DEPURAR=1.
        registrar: (detalhe) => {
          if (process.env.BALY_DEPURAR === '1') escreverErro(`[registro] job.limpar-fotos · ${detalhe}`)
        },
      },
      { limite: opcoes.limite, ensaiar: opcoes.ensaiar },
    )
    return imprimirResultado(resultado, opcoes.json, textoDaLimpeza)
  },
}
