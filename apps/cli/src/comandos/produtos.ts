import { parseArgs } from 'node:util'
import { listarProdutos } from '@baly/core/catalogo'
import type { Produto } from '@baly/core/catalogo'
import { carregarEnv } from '@baly/core/config'
import { produtosEquipe } from '@baly/core/resgate'
import type { SaidaProdutosEquipe } from '@baly/core/resgate'
import type { Comando } from '../comando.ts'
import { escrever, escreverJson } from '../saida.ts'
import { ambienteDaEquipe, sessaoDaPersona } from './adminCli.ts'
import { imprimirResultado, OPCOES_COMUNS } from './contaCli.ts'
import { numeroOuTexto } from './resgate.ts'

/**
 * `pnpm cli produtos <ação>`. `listar` sem opção é o catálogo público (chave publicável, sem login); com `--equipe`,
 * a lista da equipe (G1). `pontos`, `ativar`, `desativar` e `historico` (G2, G3; auditor e gestão, frente A, S-07)
 * usam a sessão da equipe. Contrato (`--sessao <rótulo> --json`): `produtos pontos --sku s --pontos p` →
 * `{sku, pontos_antes, pontos_depois, vale_desde}`; `produtos ativar|desativar --sku s` → `{sku, ativo}`;
 * `produtos historico --sku s` → `[{pontos_antes, pontos_depois, por, em}]`; `produtos nome --sku s --nome n` (09/11)
 * → `{sku, nome_antes, nome_depois}`; `produtos editar --sku s --nome n --embalagem e` (S-17) → `{sku, nome_antes,
 * nome_depois, embalagem_antes, embalagem_depois}`.
 */

export function formatarProdutos(produtos: readonly Produto[]): string {
  const linhas = produtos.map((p) => {
    const pontos = `${String(p.pontos)} ${p.pontos === 1 ? 'ponto' : 'pontos'}`
    const selos = `${p.acelerador ? ' · 2×' : ''}${p.ativo ? '' : ' · inativo'}`
    return `  ${p.sku.padEnd(8)} ${`${p.nome} ${p.embalagem}`.padEnd(38)} ${pontos}${selos}`
  })
  return ['Produtos participantes', ...linhas, '', `${String(produtos.length)} produtos.`].join('\n')
}

function formatarProdutosDaEquipe(produtos: SaidaProdutosEquipe): string {
  return produtos
    .map((p) => {
      const mudanca = p.pontos_alterados === null ? '' : ` · pontos mudados em ${p.pontos_alterados.em}`
      return (
        `  ${p.sku.padEnd(8)} ${`${p.nome} ${p.embalagem}`.padEnd(38)} ${String(p.pontos)} pts` +
        `${p.acelerador ? ' · 2×' : ''}${p.ativo ? '' : ' · inativo'} · alerta ${String(p.qtd_alerta)}${mudanca}`
      )
    })
    .join('\n')
}

const listar: Comando = {
  uso: 'produtos listar [--equipe] [--json]',
  resumo: 'Lista o catálogo como o site público o vê; --equipe: a lista da equipe (G1, auditor e gestão)',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, equipe: { type: 'boolean', default: false } },
    })
    if (values.equipe) {
      const amb = ambienteDaEquipe()
      const { token, ctx } = sessaoDaPersona(amb, values.sessao)
      const r = await produtosEquipe.listar(amb.deps, { entrada: {}, token, ctx })
      return imprimirResultado(r, values.json, formatarProdutosDaEquipe)
    }
    const produtos = await listarProdutos(carregarEnv())
    if (values.json) escreverJson(produtos)
    else escrever(formatarProdutos(produtos))
    return 0
  },
}

const pontos: Comando = {
  uso: 'produtos pontos --sku <sku> --pontos <1-1000>',
  resumo: 'Muda os pontos do produto (G2; auditor e gestão): vale só para cupons enviados a partir de agora',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, sku: { type: 'string' }, pontos: { type: 'string' } },
    })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const entrada = { sku: values.sku, pontos: numeroOuTexto(values.pontos) }
    const r = await produtosEquipe.pontos(amb.deps, { entrada, token, ctx })
    return imprimirResultado(
      r,
      values.json,
      (d) =>
        `${d.sku}: ${String(d.pontos_antes)} → ${String(d.pontos_depois)} pontos. ` +
        'Vale só para cupons enviados a partir de agora.',
    )
  },
}

function ativacao(ativo: boolean): Comando {
  const acao = ativo ? 'ativar' : 'desativar'
  return {
    uso: `produtos ${acao} --sku <sku>`,
    resumo: `${ativo ? 'Ativa' : 'Desativa'} o produto na campanha (G3; auditor e gestão)`,
    async executar({ args }) {
      const { values } = parseArgs({ args: [...args], options: { ...OPCOES_COMUNS, sku: { type: 'string' } } })
      const amb = ambienteDaEquipe()
      const { token, ctx } = sessaoDaPersona(amb, values.sessao)
      const servico = ativo ? produtosEquipe.ativar : produtosEquipe.desativar
      const r = await servico(amb.deps, { entrada: { sku: values.sku }, token, ctx })
      return imprimirResultado(r, values.json, (d) => `${d.sku}: ${d.ativo ? 'ativo' : 'inativo'}.`)
    },
  }
}

const historico: Comando = {
  uso: 'produtos historico --sku <sku>',
  resumo: 'Mudanças de pontos do produto (G2; auditor e gestão)',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { ...OPCOES_COMUNS, sku: { type: 'string' } } })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const r = await produtosEquipe.historico(amb.deps, { entrada: { sku: values.sku }, token, ctx })
    return imprimirResultado(r, values.json, (itens) =>
      itens.length === 0
        ? 'Nenhuma mudança de pontos.'
        : itens
            .map((h) => `${h.em} · ${String(h.pontos_antes)} → ${String(h.pontos_depois)} · ${h.por ?? '(sem nome)'}`)
            .join('\n'),
    )
  },
}

const nome: Comando = {
  uso: 'produtos nome --sku <sku> --nome <2-80 caracteres>',
  resumo: 'Muda o nome do produto (09/11; auditor e gestão): só o nome, a embalagem fica; alerta à gestão',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, sku: { type: 'string' }, nome: { type: 'string' } },
    })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const r = await produtosEquipe.nome(amb.deps, { entrada: { sku: values.sku, nome: values.nome }, token, ctx })
    return imprimirResultado(r, values.json, (d) => `${d.sku}: "${d.nome_antes}" → "${d.nome_depois}".`)
  },
}

const editar: Comando = {
  uso: 'produtos editar --sku <sku> --nome <2-80 caracteres> --embalagem <1-40 caracteres>',
  resumo: 'Edita o nome e a embalagem do produto (S-17; auditor e gestão): um alerta à gestão por campo que muda',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, sku: { type: 'string' }, nome: { type: 'string' }, embalagem: { type: 'string' } },
    })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const entrada = { sku: values.sku, nome: values.nome, embalagem: values.embalagem }
    const r = await produtosEquipe.editar(amb.deps, { entrada, token, ctx })
    return imprimirResultado(
      r,
      values.json,
      (d) => `${d.sku}: "${d.nome_antes} ${d.embalagem_antes}" → "${d.nome_depois} ${d.embalagem_depois}".`,
    )
  },
}

export const produtos = {
  listar,
  pontos,
  ativar: ativacao(true),
  desativar: ativacao(false),
  historico,
  nome,
  editar,
}
