import { parseArgs } from 'node:util'
import { executarDiagnostico } from '@baly/core/diagnostico'
import type { ResultadoDiagnostico, Verificacao } from '@baly/core/diagnostico'
import type { Comando } from '../comando.ts'
import { escrever, escreverJson } from '../saida.ts'

const MARCA = { ok: '✓', falha: '✗', aviso: '!' } as const

function linha(v: Verificacao): string {
  return `  ${MARCA[v.estado]} ${v.titulo}${v.detalhe === undefined ? '' : `: ${v.detalhe}`}`
}

export function formatarDiagnostico(resultado: ResultadoDiagnostico): string {
  const linhas: string[] = []
  let grupoAtual = ''
  for (const v of resultado.verificacoes) {
    if (v.grupo !== grupoAtual) {
      if (grupoAtual !== '') linhas.push('')
      linhas.push(v.grupo)
      grupoAtual = v.grupo
    }
    linhas.push(linha(v))
  }

  const falhas = resultado.verificacoes.filter((v) => v.estado === 'falha').length
  const avisos = resultado.verificacoes.filter((v) => v.estado === 'aviso').length
  linhas.push('')
  if (falhas > 0) {
    linhas.push(`${String(falhas)} ${falhas === 1 ? 'item' : 'itens'} com ✗. Corrija e rode de novo.`)
  } else if (avisos > 0) {
    linhas.push(`Tudo certo (${String(avisos)} ${avisos === 1 ? 'aviso' : 'avisos'} para conferir).`)
  } else {
    linhas.push('Tudo certo.')
  }
  return linhas.join('\n')
}

export const diagnostico: Comando = {
  uso: 'diagnostico [--json]',
  resumo: 'Confere versões, .env.local, conexão com o Supabase e MCP',
  async executar({ raiz, args }) {
    const { values } = parseArgs({ args, options: { json: { type: 'boolean', default: false } } })
    const resultado = await executarDiagnostico({
      raiz,
      env: process.env,
      versaoNode: process.versions.node,
      userAgent: process.env.npm_config_user_agent,
    })
    if (values.json) escreverJson(resultado)
    else escrever(formatarDiagnostico(resultado))
    return resultado.ok ? 0 : 1
  },
}
