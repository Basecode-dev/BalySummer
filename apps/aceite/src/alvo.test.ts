import { resolve, sep } from 'node:path'
import { describe, expect, test } from 'vitest'
import { REF_DESENVOLVIMENTO } from '../../../packages/core/src/config/env.ts'
import { conferirAlvo } from './alvo.ts'

// Caminhos absolutos em qualquer sistema (no Windows, C:\…; no Linux do CI, /…): a trava exige caminho absoluto.
const RAIZ = resolve(sep, 'repo')
const ARQUIVO = resolve(sep, 'fora-do-repo', 'dev.env')
const fonte = { BALY_ENV_FILE: ARQUIVO }

/** Um arquivo de ambiente sintético (sem segredo nenhum: só o que a trava lê). */
function arquivoCom(linhas: Record<string, string>): (caminho: string) => string {
  return (caminho) => {
    if (caminho !== ARQUIVO) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    return Object.entries(linhas)
      .map(([k, v]) => `${k}=${v}`)
      .join('\n')
  }
}

const DEV = {
  SUPABASE_PROJECT_REF: REF_DESENVOLVIMENTO,
  SUPABASE_URL: `https://${REF_DESENVOLVIMENTO}.supabase.co`,
}

describe('trava do projeto de desenvolvimento', () => {
  test('aceita o BalySummer e devolve o arquivo para a CLI filha', () => {
    expect(conferirAlvo(RAIZ, fonte, arquivoCom(DEV))).toEqual({ ok: true, arquivo: ARQUIVO })
  })

  test('recusa outro projeto, sem mostrar o ref nem o caminho', () => {
    const outro = {
      SUPABASE_PROJECT_REF: 'abcdefghijklmnopqrst',
      SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co',
    }
    const r = conferirAlvo(RAIZ, fonte, arquivoCom(outro))
    expect(r.ok).toBe(false)
    expect(JSON.stringify(r)).not.toContain('abcdefghijklmnopqrst')
    expect(JSON.stringify(r)).not.toContain('fora-do-repo')
  })

  test('recusa URL que não casa com o ref do dev', () => {
    const r = conferirAlvo(
      RAIZ,
      fonte,
      arquivoCom({ ...DEV, SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co' }),
    )
    expect(r.ok).toBe(false)
  })

  test('recusa o modo local (pilha do CI)', () => {
    expect(conferirAlvo(RAIZ, fonte, arquivoCom({ ...DEV, BALY_MODO: 'local' })).ok).toBe(false)
  })

  test('recusa arquivo ausente e BALY_ENV_FILE relativo', () => {
    expect(conferirAlvo(RAIZ, { BALY_ENV_FILE: resolve(sep, 'outro.env') }, arquivoCom(DEV)).ok).toBe(false)
    expect(conferirAlvo(RAIZ, { BALY_ENV_FILE: 'relativo.env' }, arquivoCom(DEV)).ok).toBe(false)
  })
})
