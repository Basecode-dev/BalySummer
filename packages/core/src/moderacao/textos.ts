import { preencher, sinais } from '../nucleo/mensagens.ts'
import type { CodigoSinal } from './esquemas.ts'
import { SINAIS } from './esquemas.ts'

export type ParametrosDoSinal = Readonly<Record<string, string | number | boolean>>

export function ehSinal(codigo: string): codigo is CodigoSinal {
  return (SINAIS as readonly string[]).includes(codigo)
}

/** Peso a partir do qual o sinal aparece como alerta (o menor peso inicial "forte" do §4.4); abaixo, informação. */
const PESO_DE_ALERTA = 20

export function gravidadeDoSinal(codigo: CodigoSinal, peso: number | undefined): 'alerta' | 'info' {
  if (codigo === 'conta_sinalizada') return 'alerta'
  return (peso ?? PESO_DE_ALERTA) >= PESO_DE_ALERTA ? 'alerta' : 'info'
}

const PROTOCOLO = /^C-[1-9][0-9]{0,14}$/
const DATA = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/

/**
 * Só o que o contrato permite nos parâmetros de um sinal: números, sim/não, protocolo relacionado e datas (M7). Texto
 * livre (que poderia trazer dado pessoal) é descartado, venha de onde vier.
 */
export function parametrosSeguros(params: Readonly<Record<string, unknown>> | null | undefined): ParametrosDoSinal {
  const seguros: Record<string, string | number | boolean> = {}
  for (const [chave, valor] of Object.entries(params ?? {})) {
    if (!/^[a-z_]{1,30}$/.test(chave)) continue
    if ((typeof valor === 'number' && Number.isFinite(valor)) || typeof valor === 'boolean') seguros[chave] = valor
    else if (typeof valor === 'string' && (PROTOCOLO.test(valor) || DATA.test(valor))) seguros[chave] = valor
  }
  return seguros
}

/**
 * Texto do sinal para o auditor (`mensagens.sinais`). A `cupom_v2` grava a contagem com o nome do que conta
 * (`unidades`, `pontos`, `cupons`, `contas`); o texto usa `{n}`. Sem protocolo relacionado, os parênteses somem.
 */
export function textoDoSinal(codigo: CodigoSinal, params: Readonly<Record<string, unknown>> = {}): string {
  const p = parametrosSeguros(params)
  const n = [p.n, p.unidades, p.pontos, p.cupons, p.contas].find((v) => typeof v === 'number')
  const protocolo = typeof p.protocolo === 'string' ? p.protocolo : undefined
  const modelo = protocolo === undefined ? sinais[codigo].replace(' ({protocolo})', '') : sinais[codigo]
  return preencher(modelo, { n, protocolo })
}
