/**
 * Dados da página inicial que o colega gera a partir de listas (`gen/produtos.py` e `index.html`, versão de 07/11):
 * a janela "Ver todos os produtos participantes" e a trilha "Pontos para desbloquear" da seção Prêmios.
 *
 * A lista é a do colega (Anexo I do regulamento vs1 e o Baly Kids), com um item a mais: o **Baly Limão 2 L** com
 * açúcar (3 pontos), que a Promotora confirmou em 04/11 e está no catálogo que pontua os cupons (migração
 * `regulamento_oficial`), mas faltava na lista dele. E com quatro sabores Sem Açúcar só na lata de 473 ml (Abacaxi
 * com Hortelã, Limão, Jabuticaba e Bergamota): as latas de 250 ml e as garrafas de 1 L do Anexo I não existem no
 * mercado (ficha técnica da Baly, conferida pelo responsável em 07/11; P-257); nem a lata de 250 ml do Summer Loko Sem
 * Açúcar. Todas ficam inativas no catálogo (migrações `catalogo_fora_de_linha` e
 * `catalogo_sem_summer_loko_sa_250`). O teste confere a lista contra esse
 * catálogo.
 */

export type Pontos = 1 | 2 | 3

export interface Embalagem {
  readonly rotulo: string
  readonly pontos: Pontos
}

export interface ProdutoParticipante {
  readonly nome: string
  readonly embalagens: readonly Embalagem[]
}

export interface LinhaDeProdutos {
  readonly titulo: string
  readonly produtos: readonly ProdutoParticipante[]
}

/** Item 6.2 e Anexo I, item 6, do regulamento (a mesma regra do `pontos()` do colega). */
export function pontosDoProduto(nome: string, embalagem: string): Pontos {
  if (nome.startsWith('Baly Pro') || nome.startsWith('Baly Free')) return 2
  if (nome.startsWith('Baly Kids')) return nome.includes('Limão') && !nome.includes('exceto') ? 3 : 2
  if (nome.startsWith('Baly Tradicional') || nome.startsWith('Baly Limão')) return 3
  return embalagem === '1 L' || embalagem === '2 L' ? 1 : 2
}

const TODAS = ['todas as apresentações']
const LATAS_E_2L = ['250 ml', '473 ml', '2 L']
const LATAS_E_1L = ['250 ml', '473 ml', '1 L']

const LINHAS: readonly (readonly [string, readonly (readonly [string, readonly string[]])[]])[] = [
  [
    'Baly Energy Drink',
    [
      ['Baly Tradicional', LATAS_E_2L],
      ['Baly Limão', ['2 L']],
      ['Baly Tropical', LATAS_E_2L],
      ['Baly Maçã Verde', LATAS_E_2L],
      ['Baly Melancia', LATAS_E_2L],
      ['Baly Morango e Pêssego', LATAS_E_2L],
      ['Baly Coco e Açaí', LATAS_E_2L],
      ['Baly Tadaly', ['473 ml', '2 L']],
      ['Baly Uva Verde', LATAS_E_2L],
      ['Baly Abacaxi com Hortelã', LATAS_E_2L],
      ['Baly Amora com Hortelã', ['473 ml']],
      ['Baly Freegells', ['473 ml']],
      ['Baly Summer Loko', ['473 ml']],
      ['Baly Celebre Floripa', ['250 ml']],
      ['Baly Celebre Champanhe', ['250 ml']],
      ['Baly Celebre Caipirinha', ['250 ml']],
      ['Baly Redragon', ['473 ml']],
    ],
  ],
  [
    'Baly Energy Drink Sem Açúcar',
    [
      ['Baly Tradicional Sem Açúcar (Zero)', ['250 ml', '473 ml', '1 L', '2 L']],
      ['Baly Tropical Sem Açúcar', LATAS_E_1L],
      ['Baly Maçã Verde Sem Açúcar', LATAS_E_1L],
      ['Baly Melancia Sem Açúcar', LATAS_E_1L],
      ['Baly Morango e Pêssego Sem Açúcar', LATAS_E_1L],
      ['Baly Coco e Açaí Sem Açúcar', LATAS_E_1L],
      ['Baly Uva Verde Sem Açúcar', LATAS_E_1L],
      ['Baly Abacaxi com Hortelã Sem Açúcar', ['473 ml']],
      ['Baly Amora com Hortelã Sem Açúcar', ['250 ml', '473 ml']],
      ['Baly Summer Loko Sem Açúcar', ['473 ml', '1 L']],
      ['Baly Limão Sem Açúcar', ['473 ml']],
      ['Baly Jabuticaba Sem Açúcar', ['473 ml']],
      ['Baly Bergamota Sem Açúcar', ['473 ml']],
      ['Baly Cereja Sem Açúcar', ['250 ml', '473 ml', '1 L', '2 L']],
    ],
  ],
  [
    'Baly Pro',
    [
      ['Baly Pro Tropical', ['250 ml']],
      ['Baly Pro Morango e Pêssego', ['250 ml']],
      ['Baly Pro Banana', ['250 ml']],
    ],
  ],
  [
    'Baly Free',
    [
      ['Baly Free Tradicional', ['473 ml']],
      ['Baly Free Maçã Verde', ['473 ml']],
    ],
  ],
  [
    'Baly Kids',
    [
      ['Baly Kids (sabores, exceto Limão)', TODAS],
      ['Baly Kids Limão', TODAS],
    ],
  ],
]

export const PRODUTOS_PARTICIPANTES: readonly LinhaDeProdutos[] = LINHAS.map(([titulo, produtos]) => ({
  titulo,
  produtos: produtos.map(([nome, embalagens]) => ({
    nome,
    embalagens: embalagens.map((rotulo) => ({ rotulo, pontos: pontosDoProduto(nome, rotulo) })),
  })),
}))

export interface FaixaDaTrilha {
  readonly pontos: number
  readonly nome: string
  /** A cor da pílula no colega (`trilha__faixa--azul` / `--verde`); sem cor, a creme. */
  readonly cor?: 'azul' | 'verde'
}

/** A trilha "Pontos para desbloquear", com os nomes curtos do colega (as faixas e a ordem são as do Anexo II). */
export const TRILHA_DE_FAIXAS: readonly FaixaDaTrilha[] = [
  { pontos: 30, nome: 'Ioiô' },
  { pontos: 45, nome: '1 FD Baly Limão + Energito', cor: 'azul' },
  { pontos: 60, nome: 'Ioiô' },
  { pontos: 75, nome: '1 FD Baly + Cooler', cor: 'azul' },
  { pontos: 90, nome: 'Ioiô' },
  { pontos: 120, nome: 'Ioiô' },
  { pontos: 150, nome: 'Ioiô' },
  { pontos: 200, nome: 'Kit Caixa Baly Verão', cor: 'verde' },
]
