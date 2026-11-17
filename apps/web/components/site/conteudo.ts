/**
 * Dados do site tirados do **regulamento oficial** (PDF publicado em `/regulamento.pdf`, sem nenhuma alteração; versão
 * vs2 de 10/11/2026). Os textos das páginas são os do front do colega (decisão do responsável de 04/11); aqui fica só o
 * que vem do regulamento e o site usa: o período (reserva quando o `regras` falha), o PDF e os nomes do Anexo II
 * (reserva quando o administrador não cadastrou a faixa). Mudou o regulamento, muda aqui (e só aqui).
 */

/** Compras, cadastro das notas e acúmulo de pontos (cláusula 4.1; o cadastro encerra em 28/02/2027, 12.6). */
export const PERIODO = { inicio: '05/11/2026', fim: '28/02/2027' } as const

/** Regulamento oficial, publicado sem nenhuma alteração (vs2 de 10/11; o hash está em `regulamento.test.ts`). */
export const REGULAMENTO_PDF = { href: '/regulamento.pdf', tamanho: 'PDF, 240 KB' } as const

export interface Faixa {
  readonly pontos: number
  /** Como no Anexo II (coluna "BRINDES"). */
  readonly brinde: string
}

/** As 8 faixas e brindes do Anexo II, na ordem do regulamento. */
export const FAIXAS: readonly Faixa[] = [
  { pontos: 30, brinde: '01 ioiô BALY' },
  { pontos: 45, brinde: '01 FD BALY Limão + 01 Energito' },
  { pontos: 60, brinde: '01 ioiô BALY' },
  { pontos: 75, brinde: '01 FD BALY + 01 Cooler' },
  { pontos: 90, brinde: '01 ioiô BALY' },
  { pontos: 120, brinde: '01 ioiô BALY' },
  { pontos: 150, brinde: '01 ioiô BALY' },
  { pontos: 200, brinde: '01 Kit Caixa Baly Verão' },
]
