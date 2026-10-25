/**
 * `pnpm cli endereco cep <cep>` (frente U; S-05; CONTRATO-TELAS P3): o endereço do CEP pelo ViaCEP, como a folha de
 * resgate vai chamar, sobre a sessão da CLI da frente A (`--sessao`, padrão `padrao`). Na falha
 * (`cep_nao_encontrado`, `cep_indisponivel`), a tela libera a digitação manual.
 */
import { parseArgs } from 'node:util'
import { criarConsultarCep } from '@baly/core/leituras'
import type { SaidaCep } from '@baly/core/leituras'
import type { Comando } from '../comando.ts'
import { ErroDeUso } from '../saida.ts'
import { ambienteDaCli, chamadaComSessao, imprimirResultado, OPCOES_COMUNS } from './contaCli.ts'

export function textoDoCep(d: SaidaCep): string {
  const cidade = `${d.cidade}/${d.uf}`
  if (d.logradouro === '' && d.bairro === '') return `CEP geral de ${cidade}: preencha o logradouro e o bairro.`
  return [d.logradouro, d.bairro, cidade].filter((parte) => parte !== '').join(' · ')
}

const cep: Comando = {
  uso: 'endereco cep <cep> [--json]',
  resumo: 'Logradouro, bairro, cidade e UF do CEP pelo ViaCEP (P3), com a sessão; na falha, digitação manual',
  async executar({ args }) {
    const { values, positionals } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS },
      allowPositionals: true,
    })
    const [valor] = positionals
    if (valor === undefined || positionals.length !== 1) {
      throw new ErroDeUso('Informe um CEP: pnpm cli endereco cep 01001-000')
    }
    const amb = ambienteDaCli()
    const { token, ctx } = chamadaComSessao(amb.pasta, values.sessao)
    const r = await criarConsultarCep()(amb.deps, { entrada: { cep: valor }, token, ctx })
    return imprimirResultado(r, values.json, textoDoCep)
  },
}

export const comandosDoEndereco = { cep }
