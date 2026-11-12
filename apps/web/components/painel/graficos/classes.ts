import { classesDo } from '@/components/app/classesDo'
import estilos from './graficos.module.css'

/** As classes dos gráficos do Resumo (`gx('grafico grafico--baixo')`); o teste `classes.test.ts` confere os nomes. */
export const gx = classesDo(estilos)

/**
 * As cores dos gráficos: só os tokens do CSS do colega. Séries de cupons (azul, verde, laranja) e de resgates (azul,
 * laranja, verde) e os estados do brinde passaram no validador de paleta (faixa de luminosidade, croma e separação
 * para daltonismo, 12/11); a identidade nunca fica só na cor (legenda, rótulos e a tabela para leitor de tela).
 */
export const COR = {
  azul: 'var(--azul)',
  ceu: 'var(--azul-ceu)',
  laranja: 'var(--laranja)',
  verde: 'var(--verde)',
  verdeClaro: 'var(--verde-claro)',
  amarelo: 'var(--amarelo)',
  erro: 'var(--erro)',
  /** O trilho da `.barra` do colega (o que ainda não foi usado). */
  trilho: '#ecebe2',
} as const
