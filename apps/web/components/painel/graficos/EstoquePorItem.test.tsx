import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import type { SaidaEstoqueListar, SaidaModelos, SaidaPecas, SaidaRitmo } from '@baly/core/resgate/esquemas'
import { estoquePorItem } from '@baly/core/resgate/estoquePorItem'
import { dataHora } from '@/lib/equipe/datas'
import { EstoquePorItem } from './EstoquePorItem.tsx'

/**
 * S-28 (P-371): a seção "Estoque por item", embaixo de tudo na tela do Estoque, renderizada como o servidor manda ao
 * navegador. Os números vêm da junção do núcleo (testada em `estoquePorItem.test.ts`); aqui, o que a Baly vê: os
 * quadros, as barras, a tabela, o farol escrito e o "Dura".
 */
type Faixa = SaidaEstoqueListar[number]
const faixa = (o: Partial<Faixa> & Pick<Faixa, 'premio_id' | 'nome' | 'faixa_pontos'>): Faixa => ({
  modelo: 'Unidade',
  descricao: null,
  imagem_url: null,
  estoque_total: 0,
  reservado: 0,
  entregue: 0,
  disponivel: (o.estoque_total ?? 0) - (o.reservado ?? 0),
  pct_restante: 0,
  estado: 'disponivel',
  ativo: true,
  valor_mercado: null,
  teve_resgate: true,
  por_modelo: false,
  nome_no_estoque: null,
  ...o,
})

const FAIXAS: SaidaEstoqueListar = [
  faixa({ premio_id: 1, nome: 'Ioiô Baly', faixa_pontos: 30, reservado: 521, por_modelo: true }),
  faixa({
    premio_id: 2,
    nome: '1 FD Baly Limão + Energito',
    faixa_pontos: 45,
    estoque_total: 670,
    reservado: 140,
    entregue: 12,
    nome_no_estoque: 'Energito',
  }),
  faixa({
    premio_id: 4,
    nome: '1 FD Baly + Cooler',
    faixa_pontos: 75,
    estoque_total: 247,
    reservado: 98,
    nome_no_estoque: 'Minicooler',
  }),
  faixa({ premio_id: 8, nome: 'Kit Caixa Baly Verão', faixa_pontos: 200, estoque_total: 35, reservado: 49 }),
]
const f = (premio_id: number, faixa_pontos: number) => ({ premio_id, nome: 'x', faixa_pontos, ativo: true })
const PECAS: SaidaPecas = [
  {
    id: 1,
    nome: 'Fardo Baly Limão',
    estoque_total: 360,
    reservado: 287,
    entregue: 0,
    disponivel: 73,
    pct_restante: 20.3,
    estado: 'disponivel',
    faixas: [f(2, 45), f(4, 75), f(8, 200)],
  },
]
const MODELOS: SaidaModelos = {
  modelos: [],
  estoque: { total: 750, separado: 0, em_maos: 750, pendentes: 521, restante: 229 },
  faixas: [f(1, 30)],
}
const RITMO: SaidaRitmo = {
  dias: 14,
  desde: '2026-11-17T15:40:00.000Z',
  faixas: [
    { premio_id: 1, concedidos: 40 },
    { premio_id: 2, concedidos: 20 },
    { premio_id: 4, concedidos: 10 },
    { premio_id: 8, concedidos: 6 },
  ],
}
const AGORA = '2026-12-01T15:40:00.000Z'

const render = (ritmo: SaidaRitmo | null = RITMO, faixas = FAIXAS) =>
  renderToStaticMarkup(
    <EstoquePorItem dados={estoquePorItem({ faixas, pecas: PECAS, modelos: MODELOS, ritmo })} atualizadoEm={AGORA} />,
  )
const conta = (html: string, trecho: string) => html.split(trecho).length - 1
/** O texto visível, com um espaço no lugar de cada marca (os números ficam em <b>, <td> etc.). */
const texto = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/ ([,.)])/g, '$1')
    .replace(/\( /g, '(')
    .replaceAll('&quot;', '"')

describe('Estoque por item (S-28)', () => {
  test('o cabeçalho: para apresentar, o que é prometido e livre e quando foi atualizado', () => {
    const t = texto(render())
    expect(t).toContain('Para apresentar')
    expect(t).toContain('Estoque por item')
    expect(t).toContain('Prometido = brindes já concedidos (entregues ou não). Livre = comprado − prometido.')
    expect(t).toContain(`Atualizado em ${dataHora(AGORA)}`)
    expect(t).toContain('Imprimir ou salvar em PDF')
  })

  test('os quadros: o vermelho e o amarelo com o detalhe do único item; o verde com os nomes', () => {
    const t = texto(render())
    expect(t).toContain('Comprar já Kit Caixa Baly Verão faltam 14 para os brindes já concedidos')
    expect(t).toContain('Atenção Fardo Baly Limão 73 livres (20,2%) · ≈ 4 semanas')
    expect(t).toContain('Em dia Energito, Minicooler e Ioiô Baly (todos os modelos)')
  })

  test('cor sem item: "Nenhum item"', () => {
    const t = texto(
      render(
        RITMO,
        FAIXAS.filter((x) => x.premio_id !== 8),
      ),
    )
    expect(t).toContain('Comprar já Nenhum item')
  })

  test('uma barra por item, com os números no aria-label, e a linha de texto embaixo', () => {
    const html = render()
    expect(conta(html, 'role="img"')).toBe(5)
    expect(html).toContain('aria-label="Fardo Baly Limão: 360 comprados, 287 prometidos, 0 entregues, 73 livres."')
    expect(html).toContain('aria-label="Kit Caixa Baly Verão: 35 comprados, 49 prometidos, 0 entregues, faltam 14."')
    const t = texto(html)
    expect(t).toContain('670 comprados · 140 prometidos · 530 livres (79,1%)')
    expect(t).toContain('35 comprados · 49 prometidos · faltam 14')
    expect(t).toContain('faixas de 45, 75 e 200 pontos')
  })

  test('a barra: a falta listrada só no item em falta; o livre só onde sobra', () => {
    const html = render()
    expect(conta(html, 'title="Falta: 14"')).toBe(1)
    expect(html).toContain('title="Livre: 73"')
    expect(html).toContain('title="Entregue: 12"')
    expect(html).toContain('title="Prometido, a entregar: 128"')
  })

  test('a tabela: um item por linha, o farol escrito e o "Dura"', () => {
    const html = render()
    for (const nome of ['Fardo Baly Limão', 'Energito', 'Minicooler', 'Kit Caixa Baly Verão']) {
      expect(html).toContain(`<td><b>${nome}</b></td>`)
    }
    expect(html).toContain('<td><b>Ioiô Baly (todos os modelos)</b></td>')
    // O farol de cada item, escrito, na linha da barra e na tabela.
    expect(conta(html, 'data-farol="vermelho">Comprar já<')).toBe(2)
    expect(conta(html, 'data-farol="amarelo">Atenção<')).toBe(2)
    expect(conta(html, 'data-farol="verde">Em dia<')).toBe(6)
    const t = texto(html)
    expect(t).toContain('já falta')
    expect(t).toContain('≈ 4 semanas')
    expect(t).toContain('Dura (ritmo dos últimos 14 dias)')
  })

  test('sem o ritmo (banco antes do `aplicar`): o "Dura" com traço e a nota', () => {
    const t = texto(render(null))
    expect(t).toContain('O "Dura" aparece depois da atualização do banco.')
    expect(t).toContain('Atenção Fardo Baly Limão 73 livres (20,2%)')
    expect(t).not.toContain('semanas')
  })

  test('a faixa inativa com números aparece marcada', () => {
    const t = texto(
      render(RITMO, [
        ...FAIXAS,
        faixa({ premio_id: 9, nome: 'Boné', faixa_pontos: 250, estoque_total: 10, ativo: false }),
      ]),
    )
    expect(t).toContain('Boné faixa inativa')
  })

  test('item sem nada comprado: sem o % (nada de "(—)")', () => {
    const t = texto(render(RITMO, [...FAIXAS, faixa({ premio_id: 10, nome: 'Garrafa', faixa_pontos: 260 })]))
    expect(t).toContain('0 comprados · 0 prometidos · 0 livres')
    expect(t).not.toContain('(—)')
  })

  test('a regra do farol fica escrita na seção', () => {
    expect(texto(render())).toContain(
      'Farol: verde com 30% ou mais livre; amarelo de 10% a menos de 30%; vermelho abaixo de 10%, zerado ou em falta.',
    )
  })
})
