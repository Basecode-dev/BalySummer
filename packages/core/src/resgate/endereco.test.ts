import { describe, expect, test } from 'vitest'
import { envDeTeste } from '../config/env.fixture.ts'
import { criarCripto } from '../cripto/index.ts'
import { criarSinais } from '../cripto/sinais.ts'
import { ENDERECO } from './dubles.fixture.ts'
import { aadDoEndereco, cifrarEndereco, decifrarEndereco, hashDoEndereco, normalizarParaHash } from './endereco.ts'
import { entradaCriarPremio, entradaPedirResgate, esquemaEndereco } from './esquemas.ts'

const cripto = criarCripto(envDeTeste())
const sinais = criarSinais(Buffer.alloc(32, 7).toString('base64'))
const DONO = '7c1f7a40-8a7d-4a39-9d5e-0a3a7f1f0b11'
const OUTRO = '2b8e3a5c-1d4f-4e6a-8b7c-9d0e1f2a3b4c'

describe('S07-V1: Zod do endereço e do prêmio', () => {
  test('endereço completo passa, com CEP normalizado (hífen) e espaços repetidos tirados', () => {
    const lido = esquemaEndereco.parse({ ...ENDERECO, logradouro: '  Avenida   Paulista ' })
    expect(lido.cep).toBe('01310100')
    expect(lido.logradouro).toBe('Avenida Paulista')
  })

  test.each([
    ['cep', '0131010'],
    ['cep', 'abcdefgh'],
    ['numero', ''],
    ['numero', '12345678901'],
    ['logradouro', 'Av'],
    ['bairro', 'B'],
    ['cidade', ''],
    ['uf', 'XX'],
    ['complemento', 'x'.repeat(61)],
  ])('%s = %j → endereco_incompleto', (campo, valor) => {
    const r = esquemaEndereco.safeParse({ ...ENDERECO, [campo]: valor })
    expect(r.success).toBe(false)
    expect(r.error?.issues[0]?.message).toBe('endereco_incompleto')
  })

  test('"S/N" e número com letra valem; complemento é opcional', () => {
    expect(esquemaEndereco.parse({ ...ENDERECO, numero: 's/n' }).numero).toBe('S/N')
    expect(esquemaEndereco.parse({ ...ENDERECO, numero: '12B' }).numero).toBe('12B')
    const semComplemento = Object.fromEntries(Object.entries(ENDERECO).filter(([campo]) => campo !== 'complemento'))
    expect(esquemaEndereco.safeParse(semComplemento).success).toBe(true)
  })

  test('campo a mais (forma de entrega, user_id) é recusado', () => {
    expect(esquemaEndereco.safeParse({ ...ENDERECO, entrega: 'retirada' }).success).toBe(false)
    const pedido = { premio_id: 1, idem: crypto.randomUUID(), endereco: ENDERECO, senha: 'x', user_id: DONO }
    expect(entradaPedirResgate.safeParse(pedido).success).toBe(false)
  })

  test('prêmio: faixa de 1 a 100.000, valor com até 2 casas, nome de 2 a 80', () => {
    const base = { nome: 'Garrafa', faixa_pontos: 30, modelo: 'Inox 500 ml', valor_mercado: 19.9, estoque_inicial: 500 }
    expect(entradaCriarPremio.safeParse(base).success).toBe(true)
    expect(entradaCriarPremio.safeParse({ ...base, faixa_pontos: 0 }).success).toBe(false)
    expect(entradaCriarPremio.safeParse({ ...base, faixa_pontos: 100_001 }).success).toBe(false)
    expect(entradaCriarPremio.safeParse({ ...base, valor_mercado: 19.999 }).success).toBe(false)
    expect(entradaCriarPremio.safeParse({ ...base, nome: 'G' }).success).toBe(false)
    expect(entradaCriarPremio.safeParse({ ...base, estoque_inicial: -1 }).success).toBe(false)
  })
})

describe('S07-V2: cifra do endereço com AAD do dono', () => {
  const endereco = esquemaEndereco.parse(ENDERECO)

  test('o dono decifra; a cifra não contém CEP, número nem logradouro', () => {
    const cifra = cifrarEndereco(cripto, DONO, endereco)
    expect(cifra).toMatch(/^v1:/)
    for (const pedaco of ['01310100', '1578', 'Paulista', 'Apto']) expect(cifra).not.toContain(pedaco)
    expect(decifrarEndereco(cripto, DONO, cifra)).toEqual({ ...endereco, complemento: 'Apto 12', referencia: null })
  })

  test('§6 item 10: nem os bytes de cada parte (em base64) trazem CEP, número ou logradouro', () => {
    const cifra = cifrarEndereco(cripto, DONO, endereco)
    const partes = cifra.split(':').map((p) => Buffer.from(p, 'base64').toString('latin1'))
    for (const parte of partes) {
      for (const pedaco of ['01310100', '01310-100', '1578', 'Paulista', 'Apto']) expect(parte).not.toContain(pedaco)
    }
    // A cifra do endereço não abre com o AAD de outra coluna do mesmo dono.
    expect(() => cripto.decifrar(cifra, `profiles.cpf_enc:${DONO}`)).toThrow()
  })

  test('AAD de outro usuário não abre (cifra copiada para outra conta)', () => {
    const cifra = cifrarEndereco(cripto, DONO, endereco)
    expect(decifrarEndereco(cripto, OUTRO, cifra)).toBeNull()
    expect(() => cripto.decifrar(cifra, aadDoEndereco(OUTRO))).toThrow()
  })

  test('cifra fictícia ou adulterada → null, sem lançar', () => {
    expect(decifrarEndereco(cripto, DONO, 'v1:aXY=:Y2lmcmE=:dGFn')).toBeNull()
    expect(decifrarEndereco(cripto, DONO, 'nada')).toBeNull()
  })

  test('complemento vazio vira nulo', () => {
    const cifra = cifrarEndereco(cripto, DONO, { ...endereco, complemento: '' })
    expect(decifrarEndereco(cripto, DONO, cifra)?.complemento).toBeNull()
  })

  test('ponto de referência (10/11): vai dentro da cifra; vazio vira nulo; endereço cifrado antes dele abre com nulo', () => {
    const comPonto = esquemaEndereco.parse({ ...ENDERECO, referencia: '  Perto da   padaria ' })
    expect(comPonto.referencia).toBe('Perto da padaria')
    const cifra = cifrarEndereco(cripto, DONO, comPonto)
    expect(cifra).not.toContain('padaria')
    expect(decifrarEndereco(cripto, DONO, cifra)?.referencia).toBe('Perto da padaria')
    expect(
      decifrarEndereco(cripto, DONO, cifrarEndereco(cripto, DONO, { ...endereco, referencia: '' }))?.referencia,
    ).toBeNull()
    // Como o endereço era cifrado antes da resgate_celular: sem a chave `referencia`.
    const { cep, logradouro, numero, bairro, cidade, uf } = endereco
    const antigo = cripto.cifrar(
      JSON.stringify({ cep, logradouro, numero, complemento: null, bairro, cidade, uf }),
      aadDoEndereco(DONO),
    )
    expect(decifrarEndereco(cripto, DONO, antigo)).toMatchObject({ cep, referencia: null })
    expect(esquemaEndereco.safeParse({ ...ENDERECO, referencia: 'x'.repeat(81) }).success).toBe(false)
  })
})

describe('S07-V3: HMAC do endereço normalizado (liga contas pelo mesmo endereço)', () => {
  test('"Rua X, 10" e "rua x 10" normalizam igual', () => {
    expect(normalizarParaHash('Rua X, 10')).toBe(normalizarParaHash('rua x 10'))
    expect(normalizarParaHash('Apto. 12 – Bloco B')).toBe('apto 12 bloco b')
    expect(normalizarParaHash('Ão Çé')).toBe('ao ce')
  })

  test('mesmo CEP, número e complemento com grafias diferentes → mesmo hash; outro número → outro', () => {
    const a = hashDoEndereco(sinais, { cep: '01310-100', numero: '1578', complemento: 'Apto. 12, Bloco B' })
    const b = hashDoEndereco(sinais, { cep: '01310100', numero: '1578 ', complemento: 'apto 12 bloco b' })
    const c = hashDoEndereco(sinais, { cep: '01310100', numero: '1579', complemento: 'apto 12 bloco b' })
    expect(a).toMatch(/^[0-9a-f]{64}$/)
    expect(a).toBe(b)
    expect(a).not.toBe(c)
  })

  test('o hash usa a chave dos sinais com o prefixo end:v1: (sem a chave, não identifica ninguém)', () => {
    const outraChave = criarSinais(Buffer.alloc(32, 8).toString('base64'))
    const dados = { cep: '01310100', numero: '10', complemento: undefined }
    expect(hashDoEndereco(sinais, dados)).toBe(sinais.hash('end', 'v1:01310100|10|'))
    expect(hashDoEndereco(outraChave, dados)).not.toBe(hashDoEndereco(sinais, dados))
  })
})
