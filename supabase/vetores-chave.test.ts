/**
 * P-024: o pgTAP dos vetores da chave (`supabase/tests/010_nfce_vetores.test.sql`) é gerado do mesmo JSON que o teste
 * do TypeScript usa. Se alguém mudar o JSON sem gerar de novo (ou editar o SQL à mão), este teste falha.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { CAMINHO_JSON, CAMINHO_SQL, gerarDoArquivo, gerarTeste, lerVetores } from './vetores-chave.ts'

describe('vetores da chave NFC-e no pgTAP', () => {
  test('o arquivo pgTAP está em sincronia com vetores-chave.json (rode `node supabase/vetores-chave.ts`)', () => {
    expect(readFileSync(CAMINHO_SQL, 'utf8').replace(/\r\n/g, '\n')).toBe(gerarDoArquivo())
  })

  test('todos os vetores do JSON entram, com o código SQL esperado', () => {
    const vetores = lerVetores(readFileSync(CAMINHO_JSON, 'utf8'))
    expect(vetores.length).toBeGreaterThanOrEqual(50)
    const sql = gerarDoArquivo()
    expect(sql).toContain(`select plan(${String(vetores.length + 1)});`)
    for (const v of vetores) expect(sql).toContain(JSON.stringify(v))
  })

  test('recusa vetor fora do formato (nada vai cru para o SQL)', () => {
    const base = { id: 'ok', chave: 'x', inicio: '2026-10-01', fim: '2027-02-28', hoje: '2026-11-15' }
    expect(() => lerVetores(JSON.stringify({ vetores: [{ ...base, sql: "x'; drop table y; --" }] }))).toThrow(TypeError)
    expect(() => lerVetores(JSON.stringify({ vetores: [{ ...base, id: 'Com Espaço', sql: null }] }))).toThrow(TypeError)
    expect(() => lerVetores(JSON.stringify({ vetores: [{ ...base, hoje: 'amanhã', sql: null }] }))).toThrow(TypeError)
    expect(() => gerarTeste([{ ...base, chave: '$vetores$', sql: null }])).toThrow(TypeError)
  })
})
