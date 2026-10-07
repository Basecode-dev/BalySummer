import { parseArgs } from 'node:util'
import { listarProdutos } from '@baly/core/catalogo'
import type { Produto } from '@baly/core/catalogo'
import { carregarEnv } from '@baly/core/config'
import type { Comando } from '../comando.ts'
import { escrever, escreverJson } from '../saida.ts'

export function formatarProdutos(produtos: readonly Produto[]): string {
  const linhas = produtos.map((p) => {
    const pontos = `${String(p.pontos)} ${p.pontos === 1 ? 'ponto' : 'pontos'}`
    const selos = `${p.acelerador ? ' · 2×' : ''}${p.ativo ? '' : ' · inativo'}`
    return `  ${p.sku.padEnd(8)} ${`${p.nome} ${p.embalagem}`.padEnd(38)} ${pontos}${selos}`
  })
  return ['Produtos participantes', ...linhas, '', `${String(produtos.length)} produtos.`].join('\n')
}

const listar: Comando = {
  uso: 'produtos listar [--json]',
  resumo: 'Lista o catálogo como o site público o vê (chave publicável, sem login)',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { json: { type: 'boolean', default: false } } })
    const produtos = await listarProdutos(carregarEnv())
    if (values.json) escreverJson(produtos)
    else escrever(formatarProdutos(produtos))
    return 0
  },
}

export const produtos = { listar }
