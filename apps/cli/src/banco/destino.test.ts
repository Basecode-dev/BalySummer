import { describe, expect, test } from 'vitest'
import { EnvInvalidoError } from '@baly/core/config'
import { ErroDeUso } from '../saida.ts'
import { destinoDoBanco, ehLoopback, URL_LOCAL_PADRAO } from './destino.ts'

describe('destinoDoBanco', () => {
  test('sem BALY_MODO nem BALY_DB_URL, usa o projeto ligado', () => {
    expect(destinoDoBanco({})).toEqual({ modo: 'ligado' })
  })

  test('BALY_MODO=local usa o Postgres da pilha local por padrão', () => {
    expect(destinoDoBanco({ BALY_MODO: 'local' })).toEqual({ modo: 'local', url: URL_LOCAL_PADRAO })
    expect(URL_LOCAL_PADRAO).toBe('postgresql://postgres:postgres@127.0.0.1:54322/postgres')
  })

  test('BALY_MODO=local aceita outra URL local em BALY_DB_URL', () => {
    const url = 'postgresql://postgres:postgres@localhost:6543/postgres'
    expect(destinoDoBanco({ BALY_MODO: 'local', BALY_DB_URL: url })).toEqual({ modo: 'local', url })
  })

  test('aceita o loopback em IPv6', () => {
    const url = 'postgresql://postgres:postgres@[::1]:54322/postgres'
    expect(destinoDoBanco({ BALY_MODO: 'local', BALY_DB_URL: url })).toEqual({ modo: 'local', url })
  })

  test('só BALY_DB_URL (job `banco` do CI) também é modo local', () => {
    const url = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
    expect(destinoDoBanco({ BALY_DB_URL: url })).toEqual({ modo: 'local', url })
  })

  test.each([
    ['host do Supabase', 'postgresql://postgres:x@db.abcdefghij0123456789.supabase.co:5432/postgres'],
    ['pooler', 'postgresql://postgres.abc:x@aws-0-sa-east-1.pooler.supabase.com:6543/postgres'],
    ['IP de rede interna', 'postgresql://postgres:x@10.0.0.5:5432/postgres'],
    ['domínio que começa com 127.0.0.1', 'postgresql://postgres:x@127.0.0.1.nip.io:5432/postgres'],
    ['usuário com @ para disfarçar o host', 'postgresql://postgres:x@127.0.0.1@evil.example:5432/postgres'],
    ['outro protocolo', 'http://127.0.0.1:54322/postgres'],
    ['texto que não é URL', 'nao-e-url'],
  ])('recusa URL que não é de loopback ou de Postgres (%s)', (_, url) => {
    expect(() => destinoDoBanco({ BALY_MODO: 'local', BALY_DB_URL: url })).toThrow(ErroDeUso)
    expect(() => destinoDoBanco({ BALY_DB_URL: url })).toThrow(ErroDeUso)
  })

  test('a mensagem de recusa não repete a URL (que pode ter senha)', () => {
    const url = 'postgresql://postgres:SENHA-SECRETA@db.exemplo.com:5432/postgres'
    expect(() => destinoDoBanco({ BALY_DB_URL: url })).toThrow(/^BALY_DB_URL só pode apontar para este computador/)
    try {
      destinoDoBanco({ BALY_DB_URL: url })
    } catch (erro) {
      expect(String(erro)).not.toContain('SENHA-SECRETA')
      expect(String(erro)).not.toContain('db.exemplo.com')
    }
  })

  test('BALY_MODO com outro valor é recusado (não existe modo "quase local")', () => {
    expect(() => destinoDoBanco({ BALY_MODO: 'producao' })).toThrow('BALY_MODO só aceita o valor "local".')
    expect(() => destinoDoBanco({ BALY_MODO: 'LOCAL ' })).toThrow(EnvInvalidoError)
    expect(destinoDoBanco({ BALY_MODO: ' ' })).toEqual({ modo: 'ligado' })
  })
})

describe('ehLoopback', () => {
  test.each(['127.0.0.1', 'localhost', 'LOCALHOST', '[::1]'])('aceita %s', (host) => {
    expect(ehLoopback(host)).toBe(true)
  })

  test.each(['127.0.0.2', '0.0.0.0', '::1', 'localhost.exemplo.com', '192.168.0.10', ''])('recusa %s', (host) => {
    expect(ehLoopback(host)).toBe(false)
  })
})
