import { describe, expect, test } from 'vitest'
import { hostPermitido, limparSaida, origemPermitida, tokenConfere } from './seguranca.ts'

// Valores fictícios, montados em tempo de execução para não deixar texto com cara de credencial no repositório.
const JWT = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxIn0', 'YWJjZGVmZ2hpams'].join('.')
const SECRETA = ['sb', 'secret', 'VALOR-FICTICIO-DE-TESTE-0004'].join('_')
const ASSINADA = 'https://projeto.supabase.co/storage/v1/object/sign/cupons/u/f.jpg?token=abc'

describe('Host, Origin e token', () => {
  test('Host e Origin só exatamente 127.0.0.1 ou localhost, com a porta', () => {
    expect(hostPermitido('127.0.0.1:4591', 4591)).toBe(true)
    expect(hostPermitido('localhost:4591', 4591)).toBe(true)
    expect(hostPermitido('127.0.0.1', 4591)).toBe(false)
    expect(hostPermitido('127.0.0.1:4591.evil.test', 4591)).toBe(false)
    expect(hostPermitido(undefined, 4591)).toBe(false)
    expect(origemPermitida('http://127.0.0.1:4591', 4591)).toBe(true)
    expect(origemPermitida('https://127.0.0.1:4591', 4591)).toBe(false)
    expect(origemPermitida('null', 4591)).toBe(false)
  })

  test('token: igual, não vazio, não lista', () => {
    expect(tokenConfere('abc', 'abc')).toBe(true)
    expect(tokenConfere('abd', 'abc')).toBe(false)
    expect(tokenConfere('', '')).toBe(false)
    expect(tokenConfere(['abc'], 'abc')).toBe(false)
    expect(tokenConfere(undefined, 'abc')).toBe(false)
  })
})

describe('limparSaida (última barreira antes do navegador)', () => {
  test('tira sessão, token do cadastro, QR do TOTP, senha e URL (assinada) em qualquer nível', () => {
    const limpo = limparSaida({
      sessao: { access_token: JWT },
      token_cadastro: 'x',
      qr_svg: '<svg></svg>',
      senha: 'Abc12345',
      url_upload: ASSINADA,
      foto: { url: ASSINADA, expira_em: '2026-10-28T00:00:00Z' },
      lista: [{ sessao: 1, ok: true }],
    })
    expect(limpo).toEqual({ foto: { expira_em: '2026-10-28T00:00:00Z' }, lista: [{ ok: true }] })
  })

  test('a URL da página oficial (pagina.url) é o endereço público da consulta: fica', () => {
    const pagina = { obrigatoria: true, url: 'https://www.nfce.fazenda.sp.gov.br/consulta' }
    expect(limparSaida({ pagina })).toEqual({ pagina })
  })

  test('em todo texto: JWT, chave do Supabase, URL assinada, otpauth, CPF completo', () => {
    const texto = limparSaida(
      `a ${JWT} b ${SECRETA} c ${ASSINADA} d otpauth://totp/x?secret=ABC e 123.456.789-09 f 12345678909`,
    )
    expect(texto).toBe('a [removido] b [removido] c [removido] d [removido] e [removido] f [removido]')
  })

  test('não estraga o que pode sair: chave da nota (44 caracteres), CPF mascarado, protocolos, números', () => {
    const dados = {
      chave: '352610B6M9RPX4OWQQ17650016433301771518532548',
      cpf: '***.477.942-**',
      protocolo: 'BALY-2026-001978',
      pontos: 4,
      ativo: true,
    }
    expect(limparSaida(dados)).toEqual(dados)
  })
})
