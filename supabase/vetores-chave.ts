/**
 * Gera `supabase/tests/010_nfce_vetores.test.sql` a partir de `packages/core/src/nfce/vetores-chave.json` (P-024,
 * S03-P1/S03-V1): os mesmos vetores provam que `private.nfce_problem` (banco) e `validarChave` (TypeScript) concordam.
 *
 *   node supabase/vetores-chave.ts      # regrava o arquivo de teste depois de mudar o JSON
 *
 * O teste `supabase/vetores-chave.test.ts` falha se o arquivo gravado sair de sincronia com o JSON.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = resolve(import.meta.dirname, '..')
export const CAMINHO_JSON = resolve(RAIZ, 'packages', 'core', 'src', 'nfce', 'vetores-chave.json')
export const CAMINHO_SQL = resolve(RAIZ, 'supabase', 'tests', '010_nfce_vetores.test.sql')

export interface Vetor {
  readonly id: string
  readonly chave: string
  readonly inicio: string
  readonly fim: string
  readonly hoje: string
  readonly sql: string | null
}

const DATA = /^\d{4}-\d{2}-\d{2}$/
const ID = /^[a-z0-9][a-z0-9-]{0,79}$/
const CODIGO_SQL = /^key_[a-z_]{3,40}$/

function texto(objeto: Record<string, unknown>, campo: string, formato?: RegExp): string {
  const valor = objeto[campo]
  if (typeof valor !== 'string' || (formato !== undefined && !formato.test(valor))) {
    throw new TypeError(`vetores-chave.json: campo ${campo} inválido`)
  }
  return valor
}

/** Lê e confere o JSON: só os campos que o pgTAP usa, cada um no formato esperado (nada vai cru para o SQL). */
export function lerVetores(conteudo: string): Vetor[] {
  const dados = JSON.parse(conteudo) as unknown
  if (typeof dados !== 'object' || dados === null || !('vetores' in dados) || !Array.isArray(dados.vetores)) {
    throw new TypeError('vetores-chave.json: lista `vetores` ausente')
  }
  return (dados.vetores as unknown[]).map((item) => {
    if (typeof item !== 'object' || item === null) throw new TypeError('vetores-chave.json: vetor inválido')
    const v = item as Record<string, unknown>
    const sql = v.sql
    if (sql !== null && (typeof sql !== 'string' || !CODIGO_SQL.test(sql))) {
      throw new TypeError('vetores-chave.json: campo sql inválido')
    }
    return {
      id: texto(v, 'id', ID),
      chave: texto(v, 'chave'),
      inicio: texto(v, 'inicio', DATA),
      fim: texto(v, 'fim', DATA),
      hoje: texto(v, 'hoje', DATA),
      sql,
    }
  })
}

/** O arquivo pgTAP inteiro: os vetores entram como um literal `jsonb` e o banco confere cada um num laço. */
export function gerarTeste(vetores: readonly Vetor[]): string {
  const linhas = vetores.map((v) => JSON.stringify(v))
  const corpo = linhas.join(',\n')
  if (corpo.includes('$vetores$')) throw new TypeError('vetores-chave.json: texto reservado num vetor')
  return [
    '-- GERADO por `node supabase/vetores-chave.ts` a partir de packages/core/src/nfce/vetores-chave.json. Não edite à mão:',
    '-- mude o JSON e gere de novo (o teste supabase/vetores-chave.test.ts falha se os dois saírem de sincronia).',
    '-- P-024, S03-P1: `private.nfce_problem` (banco) e `validarChave` (TypeScript) dão o mesmo resultado em cada vetor.',
    'begin;',
    'create extension if not exists pgtap with schema extensions;',
    `select plan(${String(vetores.length + 1)});`,
    '',
    'create temp table vetores on commit drop as',
    "  select v.ordem, v.item ->> 'id' as id, v.item ->> 'chave' as chave, (v.item ->> 'inicio')::date as inicio,",
    "         (v.item ->> 'fim')::date as fim, (v.item ->> 'hoje')::date as hoje, v.item ->> 'sql' as esperado",
    '    from jsonb_array_elements($vetores$[',
    corpo,
    ']$vetores$::jsonb) with ordinality as v (item, ordem);',
    '',
    `select is((select count(*) from vetores), ${String(vetores.length)}::bigint, 'todos os vetores do JSON entraram no teste');`,
    '',
    'select is(private.nfce_problem(v.chave, v.inicio, v.fim, v.hoje), v.esperado, v.id)',
    '  from vetores v',
    ' order by v.ordem;',
    '',
    'select * from finish();',
    'rollback;',
    '',
  ].join('\n')
}

export function gerarDoArquivo(): string {
  return gerarTeste(lerVetores(readFileSync(CAMINHO_JSON, 'utf8')))
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  writeFileSync(CAMINHO_SQL, gerarDoArquivo(), 'utf8')
  process.stdout.write(`Gravado: ${CAMINHO_SQL}\n`)
}
