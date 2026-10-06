import { describe, expect, test } from 'vitest'
import type { Verificacao } from '@baly/core/diagnostico'
import { formatarDiagnostico } from './diagnostico.ts'

const node: Verificacao = { id: 'node', grupo: 'Ferramentas', titulo: 'Node.js 24.15.0', estado: 'ok' }
const secreta: Verificacao = {
  id: 'env:SUPABASE_SECRET_KEY',
  grupo: 'Arquivo .env.local',
  titulo: 'SUPABASE_SECRET_KEY',
  estado: 'falha',
  detalhe: 'em branco: preencha no .env.local',
}
const mcp: Verificacao = { id: 'mcp', grupo: 'Claude Code', titulo: 'MCP do Supabase', estado: 'aviso', detalhe: 'x' }

describe('formatarDiagnostico', () => {
  test('agrupa por seção e marca cada item com ✓, ✗ ou !', () => {
    expect(formatarDiagnostico({ ok: false, verificacoes: [node, secreta, mcp] })).toBe(
      [
        'Ferramentas',
        '  ✓ Node.js 24.15.0',
        '',
        'Arquivo .env.local',
        '  ✗ SUPABASE_SECRET_KEY: em branco: preencha no .env.local',
        '',
        'Claude Code',
        '  ! MCP do Supabase: x',
        '',
        '1 item com ✗. Corrija e rode de novo.',
      ].join('\n'),
    )
  })

  test('resume o resultado: tudo certo, com avisos ou com falhas', () => {
    const ultimaLinha = (verificacoes: Verificacao[]) =>
      formatarDiagnostico({ ok: true, verificacoes }).split('\n').at(-1)

    expect(ultimaLinha([node])).toBe('Tudo certo.')
    expect(ultimaLinha([node, mcp])).toBe('Tudo certo (1 aviso para conferir).')
    expect(ultimaLinha([secreta, secreta])).toBe('2 itens com ✗. Corrija e rode de novo.')
  })
})
