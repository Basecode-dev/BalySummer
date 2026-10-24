import { describe, expect, test } from 'vitest'
import { envDeTeste } from '../config/env.fixture.ts'
import { abrirAesGcm, cifrar, decifrar, ErroDeCifra, lerChaveiro, selarAesGcm } from './aes.ts'
import { criarCripto } from './index.ts'

const hex = (texto: string) => Buffer.from(texto, 'hex')

/** Formato que o CHECK das colunas `*_enc` do banco exige (migração `contas`). */
const FORMATO_DO_BANCO = /^v[1-9][0-9]*:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/

const K1 = Buffer.alloc(32, 1).toString('base64')
const K2 = Buffer.alloc(32, 2).toString('base64')
const AAD = 'cadastros_pendentes.dados:3f0c8a2e-1b7d-4c55-9a3e-2f1d0c9b8a71'
const CPF = '12345678909'

describe('AES-256-GCM: vetor conhecido (NIST, especificação do GCM, caso de teste 16)', () => {
  const chave = hex('feffe9928665731c6d6a8f9467308308feffe9928665731c6d6a8f9467308308')
  const iv = hex('cafebabefacedbaddecaf888')
  const dados = hex(
    'd9313225f88406e5a55909c5aff5269a86a7a9531534f7da2e4c303d8a318a721c3c0c95956809532fcf0e2449a6b525b16aedf5aa0de657ba637b39',
  )
  const aad = hex('feedfacedeadbeeffeedfacedeadbeefabaddad2')
  const cifraEsperada =
    '522dc1f099567d07f47f37a32a84427d643a8cdcbfe5c0c97598a2bd2555d1aa8cb08e48590dbb3da7b08b1056828838c5f61e6393ba7a0abcc9f662'
  const tagEsperada = '76fc6ece0f4e1768cddf8853bb2d551b'

  test('selar produz a cifra e a tag do vetor', () => {
    const { cifra, tag } = selarAesGcm(chave, iv, dados, aad)
    expect(cifra.toString('hex')).toBe(cifraEsperada)
    expect(tag.toString('hex')).toBe(tagEsperada)
  })

  test('abrir devolve o texto do vetor e recusa AAD trocado', () => {
    expect(abrirAesGcm(chave, iv, hex(cifraEsperada), hex(tagEsperada), aad).equals(dados)).toBe(true)
    expect(() => abrirAesGcm(chave, iv, hex(cifraEsperada), hex(tagEsperada), hex('00'))).toThrow(ErroDeCifra)
  })
})

describe('cifrar e decifrar com o chaveiro (APP_ENCRYPTION_KEY)', () => {
  const chaveiro = lerChaveiro(`v1:${K1}`)

  test('ida e volta, no formato do banco, sem o CPF na cifra (§6 item 10)', () => {
    const valor = cifrar(chaveiro, CPF, AAD)
    expect(valor).toMatch(FORMATO_DO_BANCO)
    expect(valor.startsWith('v1:')).toBe(true)
    expect(valor).not.toContain(CPF)
    expect(Buffer.from(valor.split(':')[2] ?? '', 'base64').toString('latin1')).not.toContain(CPF)
    expect(decifrar(chaveiro, valor, AAD)).toBe(CPF)
  })

  test('IV aleatório: o mesmo texto cifrado duas vezes dá cifras diferentes', () => {
    expect(cifrar(chaveiro, CPF, AAD)).not.toBe(cifrar(chaveiro, CPF, AAD))
  })

  test('trocar o AAD faz a decifração falhar (a cifra de uma linha não serve em outra)', () => {
    const valor = cifrar(chaveiro, CPF, AAD)
    expect(() => decifrar(chaveiro, valor, 'cadastros_pendentes.dados:outro-usuario')).toThrow(ErroDeCifra)
    expect(() => decifrar(chaveiro, valor, 'profiles.cpf_enc:3f0c8a2e-1b7d-4c55-9a3e-2f1d0c9b8a71')).toThrow(
      ErroDeCifra,
    )
  })

  test('cifra adulterada, tag curta ou formato estranho → ErroDeCifra', () => {
    const [versao, iv, cifra, tag] = cifrar(chaveiro, CPF, AAD).split(':') as [string, string, string, string]
    const virar = (b64: string) => {
      const bytes = Buffer.from(b64, 'base64')
      bytes[0] = (bytes[0] ?? 0) ^ 1
      return bytes.toString('base64')
    }
    const tagCurta = Buffer.from(tag, 'base64').subarray(0, 4).toString('base64')
    for (const valor of [
      [versao, iv, virar(cifra), tag].join(':'),
      [versao, iv, cifra, virar(tag)].join(':'),
      [versao, iv, cifra, tagCurta].join(':'),
      [versao, iv, cifra].join(':'),
      CPF,
    ]) {
      expect(() => decifrar(chaveiro, valor, AAD)).toThrow(ErroDeCifra)
    }
  })

  test('rotação: cifra com a versão mais nova e ainda decifra a antiga', () => {
    const antigo = cifrar(chaveiro, CPF, AAD)
    const rodado = lerChaveiro(`v1:${K1},v2:${K2}`)
    expect(cifrar(rodado, CPF, AAD).startsWith('v2:')).toBe(true)
    expect(decifrar(rodado, antigo, AAD)).toBe(CPF)
    expect(() => decifrar(lerChaveiro(`v2:${K2}`), antigo, AAD)).toThrow(ErroDeCifra)
  })

  test('texto vazio e AAD sem tabela.coluna:id são recusados', () => {
    expect(() => cifrar(chaveiro, '', AAD)).toThrow(ErroDeCifra)
    expect(() => cifrar(chaveiro, CPF, '')).toThrow(ErroDeCifra)
    expect(() => cifrar(chaveiro, CPF, 'profiles.cpf_enc')).toThrow(ErroDeCifra)
  })

  test('chaveiro inválido é recusado sem expor o valor', () => {
    for (const texto of ['', K1, `v1:${Buffer.alloc(16).toString('base64')}`, `v1:${K1},v1:${K2}`, `v0:${K1}`]) {
      let erro: unknown
      try {
        lerChaveiro(texto)
      } catch (e) {
        erro = e
      }
      expect(erro).toBeInstanceOf(ErroDeCifra)
      expect((erro as Error).message).not.toContain(K1)
    }
  })
})

describe('criarCripto(env): o que os serviços usam', () => {
  test('cifra com o APP_ENCRYPTION_KEY e calcula o HMAC do CPF com o CPF_HMAC_PEPPER', () => {
    const cripto = criarCripto(envDeTeste())
    const valor = cripto.cifrar(CPF, AAD)
    expect(cripto.decifrar(valor, AAD)).toBe(CPF)
    expect(cripto.hmacCpf('123.456.789-09')).toMatch(/^[0-9a-f]{64}$/)
  })

  test('falha já na criação com chaves inválidas, sem expor o valor', () => {
    expect(() => criarCripto({ ...envDeTeste(), APP_ENCRYPTION_KEY: 'v1:curta' })).toThrow(ErroDeCifra)
    expect(() => criarCripto({ ...envDeTeste(), CPF_HMAC_PEPPER: 'curto' })).toThrow('pepper_invalido')
  })
})
