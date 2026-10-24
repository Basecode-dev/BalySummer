import { describe, expect, test } from 'vitest'
import { criarIpConfiavel } from './adaptador.ts'
import { cabecalhosDoAuth, faixaDoIp } from './ip.ts'

describe('IpConfiavel (só o adaptador cria)', () => {
  test('aceita IPv4 e IPv6 e devolve a forma canônica', () => {
    expect(criarIpConfiavel(' 203.0.113.7 ')).toBe('203.0.113.7')
    expect(criarIpConfiavel('2001:DB8:0:0:0:0:0:1')).toBe('2001:db8::1')
    expect(criarIpConfiavel('2001:0db8:abcd:0012:0000:0000:0000:0001')).toBe('2001:db8:abcd:12::1')
  })

  test('IPv4 mapeado em IPv6 vira o IPv4 (a mesma pessoa não ganha dois limites)', () => {
    expect(criarIpConfiavel('::ffff:198.51.100.9')).toBe('198.51.100.9')
  })

  test.each([
    '',
    'localhost',
    '203.0.113',
    '203.0.113.256',
    '203.0.113.7, 10.0.0.1',
    'fe80::1%eth0',
    '[2001:db8::1]',
    '2001:db8::1::2',
    '203.0.113.7:443',
  ])('recusa %j', (valor) => {
    expect(() => criarIpConfiavel(valor)).toThrow('ip_invalido')
  })

  test('faixa /24 no IPv4 e /48 no IPv6 (chave dos limites por rede)', () => {
    expect(faixaDoIp(criarIpConfiavel('203.0.113.7'))).toBe('203.0.113.0/24')
    expect(faixaDoIp(criarIpConfiavel('203.0.113.250'))).toBe('203.0.113.0/24')
    expect(faixaDoIp(criarIpConfiavel('2001:db8:abcd:12::1'))).toBe('2001:db8:abcd::/48')
    expect(faixaDoIp(criarIpConfiavel('2001:db8:abcd:ffff:1:2:3:4'))).toBe('2001:db8:abcd::/48')
    expect(faixaDoIp(criarIpConfiavel('::1'))).toBe('::/48')
  })

  test('o Auth recebe o IP do adaptador em Sb-Forwarded-For, e nada mais', () => {
    expect(cabecalhosDoAuth(criarIpConfiavel('198.51.100.9'))).toEqual({ 'Sb-Forwarded-For': '198.51.100.9' })
  })
})
