import { describe, expect, test } from 'vitest'
import { avaliarLinhaDeAcesso, faseAcessos } from './acessos.ts'
import type { AcaoEsperada, LinhaDeAcesso } from './acessos.ts'

/**
 * P-149 (plano v3 §6, item 11; Marco Civil, art. 15): login, envio de cupom, endereço, dados, os desfechos da entrega
 * (S-12) e decisão pelos serviços gravam uma linha em `private.access_logs`, uma por ação e hora, com o IP só cifrado.
 * Aqui, a conferência da linha lida do banco; a fase roda contra o dev e a pilha local.
 */

const IP = '2001:db8:1a2b:3c4d:5e6f:7a8b:9c0d:1e2f'
const EMAIL = 'persona-abc12345-p-0a1b2c@teste.local'
const UA = 'baly-cli-persona/1 (abc12345)'
const IP_HASH = 'a'.repeat(64)
const UA_HASH = 'b'.repeat(64)
const IP_ENC = 'v1:aXY=:Y2lmcmE=:dGFn'

const esperado: AcaoEsperada = {
  rota: 'cupom.enviar',
  ip: IP,
  ipHash: IP_HASH,
  uaHash: UA_HASH,
  emClaro: { IP, 'e-mail': EMAIL, navegador: UA },
  decifrar: (enc) => (enc === IP_ENC ? IP : null),
}

function linha(mudancas: Partial<LinhaDeAcesso> = {}): LinhaDeAcesso {
  const base = { rota: 'cupom.enviar', ip_enc: IP_ENC, ip_hash: IP_HASH, user_agent_hash: UA_HASH }
  const campos = { ...base, ...mudancas }
  return { ...campos, bruta: mudancas.bruta ?? JSON.stringify({ id: 1, user_id: 'u', ...campos }) }
}

const aceito = { ok: true }

describe('avaliarLinhaDeAcesso (P-149): a linha do Marco Civil gravada pelo serviço', () => {
  test('uma linha, com a rota, o IP só cifrado (e decifrável), os HMACs e nada em claro: bloqueado', () => {
    expect(avaliarLinhaDeAcesso([aceito], [linha()], esperado)).toEqual({
      bloqueado: true,
      evidencia:
        '1 ação aceita, 1 linha na hora: rota cupom.enviar; IP só cifrado (abre com a AAD da linha) e em HMAC; ' +
        'HMAC do navegador; sem IP, e-mail nem navegador em claro',
    })
  })

  test('duas ações na mesma hora, do mesmo IP: continua 1 linha (deduplicada)', () => {
    expect(avaliarLinhaDeAcesso([aceito, aceito], [linha()], esperado).bloqueado).toBe(true)
    const duas = avaliarLinhaDeAcesso([aceito, aceito], [linha(), linha()], esperado)
    expect(duas).toEqual({ bloqueado: false, evidencia: '2 ações aceitas, mas 2 linhas na hora (esperada 1)' })
  })

  test('a ação recusada não prova nada', () => {
    expect(avaliarLinhaDeAcesso([{ ok: false, erro: 'tente_novamente' }], [], esperado)).toEqual({
      bloqueado: false,
      evidencia: 'a ação não foi aceita (tente_novamente): o registro não foi provado',
    })
  })

  test('nenhuma linha: o serviço não registrou o acesso', () => {
    expect(avaliarLinhaDeAcesso([aceito], [], esperado)).toEqual({
      bloqueado: false,
      evidencia: '1 ação aceita, mas 0 linhas na hora (esperada 1)',
    })
  })

  test('rota de outro serviço: reprova', () => {
    const r = avaliarLinhaDeAcesso([aceito], [linha({ rota: 'cupom.url' })], esperado)
    expect(r).toEqual({ bloqueado: false, evidencia: 'rota cupom.url, esperada cupom.enviar' })
  })

  test('IP em claro em qualquer coluna (ou no ip_enc): reprova', () => {
    const emClaro = linha({ bruta: JSON.stringify({ rota: 'cupom.enviar', fuso: IP }) })
    expect(avaliarLinhaDeAcesso([aceito], [emClaro], esperado)).toEqual({
      bloqueado: false,
      evidencia: 'a linha traz IP em claro',
    })
    const ipEncEmClaro = linha({ ip_enc: IP })
    expect(avaliarLinhaDeAcesso([aceito], [ipEncEmClaro], { ...esperado, decifrar: () => IP }).bloqueado).toBe(false)
  })

  test('e-mail ou navegador em claro: reprova', () => {
    for (const [nome, texto] of [
      ['e-mail', EMAIL],
      ['navegador', UA],
    ] as const) {
      const r = avaliarLinhaDeAcesso([aceito], [linha({ bruta: JSON.stringify({ rota: texto }) })], esperado)
      expect(r).toEqual({ bloqueado: false, evidencia: `a linha traz ${nome} em claro` })
    }
  })

  test('valor vazio na lista do que não pode sair em claro não reprova tudo (navegador sem user-agent)', () => {
    const semNavegador = { ...esperado, uaHash: null, emClaro: { ...esperado.emClaro, navegador: '' } }
    expect(avaliarLinhaDeAcesso([aceito], [linha({ user_agent_hash: null })], semNavegador).bloqueado).toBe(true)
  })

  test('ip_enc que não abre com a AAD da linha, ou que abre outro IP: reprova', () => {
    expect(avaliarLinhaDeAcesso([aceito], [linha()], { ...esperado, decifrar: () => null })).toEqual({
      bloqueado: false,
      evidencia: 'o ip_enc não abre com a AAD da linha no IP da ação',
    })
    const outro = avaliarLinhaDeAcesso([aceito], [linha()], { ...esperado, decifrar: () => '2001:db8::1' })
    expect(outro.bloqueado).toBe(false)
  })

  test('ip_enc fora do formato da cifra: reprova', () => {
    const r = avaliarLinhaDeAcesso([aceito], [linha({ ip_enc: 'texto' })], { ...esperado, decifrar: () => IP })
    expect(r).toEqual({ bloqueado: false, evidencia: 'o ip_enc não tem o formato da cifra (v1:…)' })
  })

  test('HMAC do IP ou do navegador diferente do da ação: reprova', () => {
    const ip = avaliarLinhaDeAcesso([aceito], [linha({ ip_hash: 'c'.repeat(64) })], esperado)
    expect(ip).toEqual({ bloqueado: false, evidencia: 'o ip_hash não é o HMAC do IP da ação' })
    const ua = avaliarLinhaDeAcesso([aceito], [linha({ user_agent_hash: null })], esperado)
    expect(ua).toEqual({ bloqueado: false, evidencia: 'o user_agent_hash não é o HMAC do navegador da ação' })
  })
})

describe('fase acessos', () => {
  test('um cenário por ação do §6, item 11: login, envio, endereço (S-09), dados (S-11), desfechos (S-12) e decisão', () => {
    expect(faseAcessos.cenarios.map((c) => c.id)).toEqual([
      'MARCO-CIVIL-login',
      'MARCO-CIVIL-envio-de-cupom',
      'MARCO-CIVIL-endereco',
      'MARCO-CIVIL-dados',
      'MARCO-CIVIL-desfechos-da-entrega',
      'MARCO-CIVIL-decisao',
    ])
  })
})
