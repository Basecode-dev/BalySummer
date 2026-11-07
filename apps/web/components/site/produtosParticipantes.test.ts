import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { FAIXAS } from './conteudo.ts'
import { PRODUTOS_PARTICIPANTES, TRILHA_DE_FAIXAS, pontosDoProduto } from './produtosParticipantes.ts'

/**
 * A janela "Ver todos os produtos participantes" da página inicial (front do colega, 07/11) tem de dizer o mesmo que o
 * catálogo que pontua os cupons: o `insert into public.products` da migração `regulamento_oficial` (a única que mexe
 * no catálogo; Anexo I mais as respostas da Promotora de 04/11).
 */
const MIGRACAO = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  '..',
  'supabase',
  'migrations',
  '20261104192847_regulamento_oficial.sql',
)

function catalogoDaMigracao(): string[] {
  const sql = readFileSync(MIGRACAO, 'utf8')
  const inicio = sql.indexOf('insert into public.products')
  const fim = sql.indexOf(';', inicio)
  const linhas = [...sql.slice(inicio, fim).matchAll(/\(\s*'[^']*',\s*'([^']*)',\s*'([^']*)',\s*(\d)/g)]
  return linhas.map((m) => `${m[1] ?? ''} | ${m[2] ?? ''} | ${m[3] ?? ''}`).sort()
}

/** Os nomes que o colega escreve diferente do catálogo (mesmo produto, mesmos pontos). */
const NOME_NO_CATALOGO: Readonly<Record<string, string>> = {
  'Baly Tradicional Sem Açúcar (Zero)': 'Baly Tradicional Sem Açúcar',
  'Baly Kids (sabores, exceto Limão)': 'Baly Kids (demais sabores)',
}

function catalogoDaJanela(): string[] {
  return PRODUTOS_PARTICIPANTES.flatMap((linha) =>
    linha.produtos.flatMap((produto) =>
      produto.embalagens.map((embalagem) => {
        const nome = NOME_NO_CATALOGO[produto.nome] ?? produto.nome
        // No catálogo, o Kids tem uma entrada só por sabor (200 ml); na janela, "todas as apresentações".
        const rotulo = nome.startsWith('Baly Kids') ? '200 ml' : embalagem.rotulo
        return `${nome} | ${rotulo} | ${String(embalagem.pontos)}`
      }),
    ),
  ).sort()
}

/**
 * Apresentações do Anexo I que não existem no mercado (ficha técnica da Baly, conferida pelo responsável em 07/11:
 * de quatro sabores Sem Açúcar só existe a lata de 473 ml, e o Summer Loko Sem Açúcar não tem lata de 250 ml). Ficam
 * fora da janela e inativas no catálogo (migrações `catalogo_fora_de_linha` e `catalogo_sem_summer_loko_sa_250`,
 * P-257).
 */
const FORA_DE_LINHA = [
  'Baly Summer Loko Sem Açúcar | 250 ml | 2',
  'Baly Abacaxi com Hortelã Sem Açúcar | 250 ml | 2',
  'Baly Abacaxi com Hortelã Sem Açúcar | 1 L | 1',
  'Baly Limão Sem Açúcar | 250 ml | 3',
  'Baly Limão Sem Açúcar | 1 L | 3',
  'Baly Jabuticaba Sem Açúcar | 250 ml | 2',
  'Baly Jabuticaba Sem Açúcar | 1 L | 1',
  'Baly Bergamota Sem Açúcar | 250 ml | 2',
  'Baly Bergamota Sem Açúcar | 1 L | 1',
]

describe('produtos participantes da página inicial', () => {
  test('a janela tem os produtos, embalagens e pontos do catálogo, menos os que não existem no mercado', () => {
    const catalogo = catalogoDaMigracao()
    expect(catalogo).toHaveLength(84)
    for (const item of FORA_DE_LINHA) expect(catalogo).toContain(item)
    expect(catalogoDaJanela()).toStrictEqual(catalogo.filter((item) => !FORA_DE_LINHA.includes(item)))
  })

  test('pontos pela regra 6.2 e Anexo I: Tradicional e Limão 3; sabores 2 na lata e 1 na garrafa; Pro, Free e Kids', () => {
    expect(pontosDoProduto('Baly Tradicional', '2 L')).toBe(3)
    expect(pontosDoProduto('Baly Limão', '2 L')).toBe(3)
    expect(pontosDoProduto('Baly Limão Sem Açúcar', '250 ml')).toBe(3)
    expect(pontosDoProduto('Baly Tropical', '473 ml')).toBe(2)
    expect(pontosDoProduto('Baly Tropical', '2 L')).toBe(1)
    expect(pontosDoProduto('Baly Cereja Sem Açúcar', '1 L')).toBe(1)
    expect(pontosDoProduto('Baly Pro Banana', '250 ml')).toBe(2)
    expect(pontosDoProduto('Baly Free Tradicional', '473 ml')).toBe(2)
    expect(pontosDoProduto('Baly Kids (sabores, exceto Limão)', 'todas as apresentações')).toBe(2)
    expect(pontosDoProduto('Baly Kids Limão', 'todas as apresentações')).toBe(3)
  })

  test('a trilha "Pontos para desbloquear" tem as 8 faixas do regulamento, na ordem', () => {
    expect(TRILHA_DE_FAIXAS.map((f) => f.pontos)).toStrictEqual(FAIXAS.map((f) => f.pontos))
  })
})
