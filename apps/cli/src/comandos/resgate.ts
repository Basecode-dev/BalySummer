/**
 * `pnpm cli resgate pedir` (frente A; S-07), **desligado** na S-09: pelo regulamento oficial, os brindes são
 * concedidos automaticamente a cada faixa de pontos atingida, sem pedido nem débito. O comando continua para mostrar
 * o código claro (`resgate_desativado`); o endereço de entrega vai para o perfil (`conta endereco definir`).
 *
 * `resgate pedir --premio <id> --json` imprime `{ok:false, erro:'resgate_desativado', mensagem}`.
 *
 * S-12 (regulamento vs3, 17/11): saiu o `brindes confirmar`. O brinde da faixa é concedido e liberado para a entrega
 * sozinho quando o perfil tem endereço e celular (`conta endereco definir` e `conta dados --celular`).
 */
import { parseArgs } from 'node:util'
import { resgate } from '@baly/core/resgate'
import type { Comando } from '../comando.ts'
import { ErroDeUso } from '../saida.ts'
import { ambienteDaCli, chamadaComSessao, imprimirResultado, OPCOES_COMUNS } from './contaCli.ts'

/** Inteiro positivo vira número; o resto segue cru e o Zod do serviço recusa (`entrada_invalida`). */
export function numeroOuTexto(valor: string | undefined): number | string | undefined {
  return valor !== undefined && /^\d{1,15}$/.test(valor) ? Number(valor) : valor
}

/** S-21: `--ids 41,57` → `[41, 57]` (o que não for número vai como texto, e o serviço recusa). */
export function idsDaOpcao(valor: string | undefined): unknown[] {
  if (valor === undefined || valor.trim() === '') return []
  return valor.split(',').map((x) => numeroOuTexto(x.trim()))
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

export const comandosDoResgate = { pedir }
