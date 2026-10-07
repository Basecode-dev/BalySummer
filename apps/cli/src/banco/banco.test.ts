import { describe, expect, test } from 'vitest'
import { conferirMigracao, conferirTeste, migracoesPendentes, montarEnsaio, versaoDaMigracao } from './arquivos.ts'
import { interpretarTap } from './tap.ts'

describe('interpretarTap', () => {
  test('aprova quando todos os testes planejados passaram', () => {
    expect(interpretarTap(['1..2', 'ok 1 - primeiro', 'ok 2 - segundo'])).toEqual({
      planejados: 2,
      passaram: 2,
      falhas: [],
      ok: true,
    })
  })

  test('reprova teste que falhou e guarda o diagnóstico do pgTAP junto', () => {
    const resultado = interpretarTap([
      '1..2',
      'ok 1 - primeiro',
      'not ok 2 - segundo',
      '# Failed test 2: "segundo"',
      '#         have: 1',
      '#         want: 2',
      '# Looks like you failed 1 test of 2',
    ])
    expect(resultado.ok).toBe(false)
    expect(resultado.passaram).toBe(1)
    expect(resultado.falhas).toHaveLength(1)
    expect(resultado.falhas[0]).toContain('not ok 2 - segundo\n# Failed test 2')
    expect(resultado.falhas[0]).toContain('want: 2')
  })

  test('reprova quando rodaram menos testes do que o plano (arquivo interrompido)', () => {
    const resultado = interpretarTap(['1..3', 'ok 1 - a', 'ok 2 - b'])
    expect(resultado.ok).toBe(false)
    expect(resultado.falhas).toEqual(['o plano previa 3 testes, mas 2 rodaram'])
  })

  test('reprova arquivo sem plano, mesmo com todos os testes passando', () => {
    const resultado = interpretarTap(['ok 1 - a'])
    expect(resultado.ok).toBe(false)
    expect(resultado.falhas).toEqual(['o arquivo não declarou o plano com `select plan(N)`'])
  })

  test.each(['ok 1 - a # SKIP sem tempo', 'not ok 1 - a # TODO depois', 'ok 1 # skip'])(
    'conta teste pulado como falha (%s)',
    (linha) => {
      const resultado = interpretarTap(['1..1', linha])
      expect(resultado.ok).toBe(false)
      expect(resultado.falhas).toEqual([linha])
    },
  )

  test('ignora linhas que não são TAP (resultado de outros selects do arquivo)', () => {
    expect(interpretarTap(['{"sub":"x"}', '1..1', 'authenticated', 'ok 1 - a']).ok).toBe(true)
  })

  test('lê vários resultados que chegaram numa mesma célula, separados por quebra de linha', () => {
    const celula = 'not ok 1 - a\n# Failed test 1: "a"'
    expect(interpretarTap(['1..1', ...celula.split('\n')]).falhas).toEqual([celula])
  })
})

describe('conferirTeste', () => {
  const bom = '-- comentário\nbegin;\nselect plan(1);\nselect ok(true);\nselect * from finish();\nrollback;\n'

  test('aceita o teste que abre com begin e termina com rollback', () => {
    expect(conferirTeste(bom)).toBeNull()
    expect(conferirTeste(bom.toUpperCase())).toBeNull()
  })

  test('aceita blocos PL/pgSQL (begin ... end;) dentro do teste', () => {
    const comFuncao = bom.replace(
      'select ok(true);',
      'create function f() returns int language plpgsql as $$ begin return 1; end; $$;\nselect ok(true);',
    )
    expect(conferirTeste(comFuncao)).toBeNull()
  })

  test.each([
    ['não abre transação', bom.replace('begin;', '')],
    ['não desfaz no fim', bom.replace('rollback;', '')],
    ['confirma no fim', bom.replace('rollback;', 'commit;')],
    ['confirma no meio', bom.replace('select ok(true);', 'commit;\nbegin;\nselect ok(true);')],
    ['desfaz e continua', bom.replace('select ok(true);', 'rollback;\ninsert into t values (1);')],
  ])('recusa o teste que %s', (_caso, sql) => {
    expect(conferirTeste(sql)).not.toBeNull()
  })

  test('não se engana com commit dentro de comentário', () => {
    expect(conferirTeste(bom.replace('select ok(true);', '-- nunca usar commit;\nselect ok(true);'))).toBeNull()
  })
})

describe('migrações', () => {
  const m = (caminho: string, sql = 'create table t ();') => ({ caminho, sql })

  test('a versão é o prefixo de 14 dígitos do arquivo', () => {
    expect(versaoDaMigracao('supabase/migrations/20261006232225_fundacao.sql')).toBe('20261006232225')
    expect(versaoDaMigracao('supabase/migrations/rascunho.sql')).toBeNull()
  })

  test('pendente é a migração cuja versão ainda não está no banco', () => {
    const a = m('supabase/migrations/20261006000001_a.sql')
    const b = m('supabase/migrations/20261006000002_b.sql')
    expect(migracoesPendentes([a, b], ['20261006000001'])).toEqual([b])
    expect(migracoesPendentes([a, b], [])).toEqual([a, b])
    expect(migracoesPendentes([a, b], ['20261006000001', '20261006000002'])).toEqual([])
  })

  test('migração não pode controlar transação, mas pode ter bloco PL/pgSQL', () => {
    expect(conferirMigracao('create table t ();\ncommit;')).not.toBeNull()
    expect(conferirMigracao('begin;\ncreate table t ();')).not.toBeNull()
    expect(
      conferirMigracao('create function f() returns int language plpgsql as $$ begin return 1; end; $$;'),
    ).toBeNull()
  })

  test('o ensaio põe as migrações pendentes dentro da transação que o teste desfaz', () => {
    const teste = '-- cabeçalho\nbegin;\nselect plan(1);\nrollback;\n'
    const ensaio = montarEnsaio([m('supabase/migrations/20261006000001_a.sql', 'create table a ();')], teste)

    expect(ensaio.match(/begin\s*;/gi)).toHaveLength(1)
    expect(ensaio.indexOf('begin;')).toBeLessThan(ensaio.indexOf('create table a ();'))
    expect(ensaio.indexOf('create table a ();')).toBeLessThan(ensaio.indexOf('select plan(1);'))
    expect(ensaio.trimEnd().endsWith('rollback;')).toBe(true)
  })

  test('sem migração pendente, o teste roda como está', () => {
    const teste = 'begin;\nselect plan(1);\nrollback;\n'
    expect(montarEnsaio([], teste)).toBe(teste)
  })
})
