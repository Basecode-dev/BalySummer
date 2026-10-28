/**
 * Todos os textos do front, com o comando equivalente de cada roteiro, fase e botão (da lista branca), para a página
 * mostrar `pnpm cli …` antes de rodar.
 */
import { equivalente } from '../comandos.ts'
import { FASES, INTRODUCAO_DOS_ATAQUES } from './ataques.ts'
import { INTRODUCAO_DO_EXPLORAR, PASSOS_DO_EXPLORAR } from './explorar.ts'
import { INICIO, INTRODUCAO_DO_ACEITE } from './inicio.ts'
import { ROTEIROS } from './roteiros.ts'
import type { TextosDoFront } from './tipos.ts'

export const TEXTOS: TextosDoFront = {
  inicio: INICIO,
  explorar: { introducao: INTRODUCAO_DO_EXPLORAR, passos: PASSOS_DO_EXPLORAR },
  roteiros: ROTEIROS,
  ataques: { introducao: INTRODUCAO_DOS_ATAQUES, fases: FASES },
  aceite: { introducao: INTRODUCAO_DO_ACEITE },
}

const comEquivalente = <T extends { readonly id: string }>(item: T) => ({ ...item, equivalente: equivalente(item.id) })

/** O que `/textos.json` entrega à página. */
export function textosDoFront() {
  return {
    ...TEXTOS,
    explorar: { ...TEXTOS.explorar, passos: TEXTOS.explorar.passos.map(comEquivalente) },
    roteiros: TEXTOS.roteiros.map(comEquivalente),
    ataques: { ...TEXTOS.ataques, fases: TEXTOS.ataques.fases.map(comEquivalente) },
  }
}
