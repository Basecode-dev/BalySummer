import { describe, expect, test } from 'vitest'
import { lerQr, TAMANHO_MAXIMO_QR } from './qr.ts'
import { gerarChave, gerarQr, sorteioComSemente } from './sintetico.ts'

const K = '35261112ABC34501DE35650010000502121476288322'
const HASH = '0123456789ABCDEF0123456789ABCDEF01234567'
const BASE = 'https://nfce.sefaz.exemplo.test/consulta'

// Textos montados à mão, no formato dos manuais da NFC-e (independentes do gerador).
const V1 = `${BASE}?chNFe=${K}&nVersao=100&tpAmb=1&dhEmi=323032362d31312d3130&vNF=12.50&vICMS=0.00&digVal=6a4b&cIdToken=000001&cHashQRCode=${HASH}`
const V2 = `${BASE}?p=${K}|2|1|1|${HASH}`
const V2_CONTINGENCIA = `${BASE}?p=${K}|2|1|15|12.50|6a4b6c|1|${HASH}`
const V3 = `${BASE}?p=${K}|3|1`
const V3_CONTINGENCIA = `${BASE}?p=${K}|3|1|15|12.50|||${HASH}`

const NAO_RECONHECIDO = { ok: false, erro: 'qr_nao_reconhecido' }
const HOMOLOGACAO = { ok: false, erro: 'qr_homologacao' }

describe('S03-V2 lerQr: v1, v2 e v3, online e contingência', () => {
  test.each([
    ['v1', V1, 1],
    ['v2 online', V2, 2],
    ['v2 contingência', V2_CONTINGENCIA, 2],
    ['v3 online', V3, 3],
    ['v3 contingência', V3_CONTINGENCIA, 3],
  ] as const)('%s → só a chave, a versão e o ambiente', (_caso, texto, versao) => {
    expect(lerQr(texto)).toStrictEqual({ ok: true, chave: K, versao, ambiente: 1 })
  })

  test('barras verticais codificadas (%7C) e espaços em volta do texto', () => {
    expect(lerQr(`  ${BASE}?p=${K}%7C2%7C1%7C1%7C${HASH}\n`)).toStrictEqual({
      ok: true,
      chave: K,
      versao: 2,
      ambiente: 1,
    })
  })

  test('http também vale (vários estados ainda usam)', () => {
    expect(lerQr(V3.replace('https:', 'http:'))).toMatchObject({ ok: true, chave: K })
  })

  test('a chave do QR sai normalizada (maiúsculas)', () => {
    expect(lerQr(`${BASE}?p=${K.toLowerCase()}|3|1`)).toMatchObject({ ok: true, chave: K })
  })
})

describe('S03-V2 lerQr: ambiente 2 → qr_homologacao', () => {
  test.each([
    ['v1', V1.replace('tpAmb=1', 'tpAmb=2')],
    ['v2', `${BASE}?p=${K}|2|2|1|${HASH}`],
    ['v2 contingência', `${BASE}?p=${K}|2|2|15|12.50|6a4b6c|1|${HASH}`],
    ['v3', `${BASE}?p=${K}|3|2`],
    ['v3 contingência', `${BASE}?p=${K}|3|2|15|12.50|||${HASH}`],
  ])('%s', (_caso, texto) => {
    expect(lerQr(texto)).toStrictEqual(HOMOLOGACAO)
  })
})

describe('S03-V2 lerQr: parâmetro ausente ou repetido → qr_nao_reconhecido', () => {
  test.each([
    ['sem chNFe nem p', `${BASE}?nVersao=100&tpAmb=1`],
    ['p repetido', `${BASE}?p=${K}|3|1&p=${K}|3|1`],
    ['p repetido com outra chave', `${BASE}?p=${K}|3|1&p=${gerarChave({ sorteio: sorteioComSemente(1) })}|3|1`],
    ['chNFe repetido', `${V1}&chNFe=${K}`],
    ['chNFe e p juntos', `${V1}&p=${K}|3|1`],
    ['v1 sem tpAmb', V1.replace('&tpAmb=1', '')],
    ['v1 com tpAmb repetido', `${V1}&tpAmb=1`],
    ['v1 com tpAmb 3', V1.replace('tpAmb=1', 'tpAmb=3')],
    ['v1 com tpAmb vazio', V1.replace('tpAmb=1', 'tpAmb=')],
    ['p só com a chave', `${BASE}?p=${K}`],
    ['p sem ambiente', `${BASE}?p=${K}|3`],
    ['p com ambiente 3', `${BASE}?p=${K}|3|3`],
    ['p com versão 1', `${BASE}?p=${K}|1|1`],
    ['p com versão 4', `${BASE}?p=${K}|4|1`],
    ['p vazio', `${BASE}?p=`],
    ['P maiúsculo', `${BASE}?P=${K}|3|1`],
    ['p só no fragmento', `${BASE}#p=${K}|3|1`],
    [
      'p dentro de outro parâmetro (nunca busca "p=" no texto)',
      `${BASE}?u=${encodeURIComponent(`${BASE}?p=${K}|3|1`)}`,
    ],
    ['p no caminho', `${BASE}/p=${K}|3|1`],
  ])('%s', (_caso, texto) => {
    expect(lerQr(texto)).toStrictEqual(NAO_RECONHECIDO)
  })
})

describe('lerQr: texto que não é QR de NFC-e → qr_nao_reconhecido', () => {
  test.each([
    ['vazio', ''],
    ['só a chave, sem URL', K],
    ['texto qualquer', 'olá, mundo'],
    ['URL sem consulta', BASE],
    ['chave com 43 caracteres', `${BASE}?p=${K.slice(0, 43)}|3|1`],
    ['chave com 45 caracteres', `${BASE}?p=${K}0|3|1`],
    ['letra fora das posições 7 a 18', `${BASE}?p=A${K.slice(1)}|3|1`],
    ['esquema javascript', `javascript:alert(1)//?p=${K}|3|1`],
    ['esquema data', `data:text/html,?p=${K}|3|1`],
    ['esquema ftp', `ftp://nfce.exemplo.test/?p=${K}|3|1`],
    ['texto acima do tamanho máximo', `${BASE}?p=${K}|3|1&x=${'a'.repeat(TAMANHO_MAXIMO_QR)}`],
  ])('%s', (_caso, texto) => {
    expect(lerQr(texto)).toStrictEqual(NAO_RECONHECIDO)
  })

  test('valor que não é texto não lança exceção', () => {
    expect(lerQr(undefined as unknown as string)).toStrictEqual(NAO_RECONHECIDO)
    expect(lerQr({ toString: () => V3 } as unknown as string)).toStrictEqual(NAO_RECONHECIDO)
  })
})

describe('S03-V2 e S03-A7 lerQr: qualquer host → só a chave; nada da URL na saída', () => {
  test.each([
    ['host falso', `https://sefaz-falsa.exemplo.test/nfce?p=${K}|3|1`],
    ['sufixo falso', `https://www.fazenda.sp.gov.br.exemplo.test/qrcode?p=${K}|2|1|1|${HASH}`],
    ['usuário e senha na URL', `https://usuario:segredo@www.fazenda.sp.gov.br@exemplo.test/?p=${K}|3|1`],
    ['redirecionador com p de 1º nível', `https://redir.exemplo.test/r?p=${K}|3|1&destino=https%3A%2F%2Fexemplo.test`],
    ['porta e IP', `http://127.0.0.1:8080/qrcode?p=${K}|3|1`],
    ['parâmetros extras (cDest, idDest)', `${V1}&cDest=00000000000`],
  ])('%s', (_caso, texto) => {
    const leitura = lerQr(texto)
    expect(leitura).toMatchObject({ ok: true, chave: K })
    expect(Object.keys(leitura).sort()).toEqual(['ambiente', 'chave', 'ok', 'versao'])
    const saida = JSON.stringify(leitura)
    expect(saida).not.toMatch(/exemplo|sefaz|fazenda|usuario|segredo|127\.0\.0\.1|http|cDest|\|/)
  })
})

describe('lerQr com os textos do gerador sintético', () => {
  const sorteio = sorteioComSemente(20261024)
  const chaves = Array.from({ length: 40 }, () => gerarChave({ sorteio }))

  test.each([1, 2, 3] as const)('v%s online e em contingência devolvem a mesma chave', (versao) => {
    for (const chave of chaves) {
      expect(lerQr(gerarQr(versao, chave))).toStrictEqual({ ok: true, chave, versao, ambiente: 1 })
      expect(lerQr(gerarQr(versao, chave, { contingencia: true }))).toStrictEqual({
        ok: true,
        chave,
        versao,
        ambiente: 1,
      })
      expect(lerQr(gerarQr(versao, chave, { ambiente: 2 }))).toStrictEqual(HOMOLOGACAO)
    }
  })

  test('S-09: o QR é só da NFC-e: chave de NF-e (modelo 55) ou de outro modelo num QR → qr_nao_reconhecido', () => {
    for (const modelo of ['55', '59']) {
      const chave = gerarChave({ modelo, sorteio })
      for (const versao of [1, 2, 3] as const) expect(lerQr(gerarQr(versao, chave))).toStrictEqual(NAO_RECONHECIDO)
    }
  })

  test('o texto gerado cabe no tamanho máximo, mesmo em contingência', () => {
    for (const versao of [1, 2, 3] as const)
      expect(gerarQr(versao, chaves[0] ?? K, { contingencia: true }).length).toBeLessThan(TAMANHO_MAXIMO_QR)
  })
})
