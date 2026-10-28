// Plano §6, item 7 (link oficial da nota; skill `seguranca-web` §3; regra de ouro 17): o QR é lido no aparelho e o
// servidor recebe só a chave. Varredura de todos os serviços do cupom: nenhum aceita uma URL do cliente (esquema
// estrito → `entrada_invalida`, sem sessão nem banco), nenhum a passa ao banco e nenhum devolve uma URL que o banco
// traga (a do QR ou a de consulta). O endereço da página oficial é montado só na moderação, a partir de `consulta_uf`
// (S-06; `moderacao/leitura.ts` e pgTAP `013_moderacao_v2`), nunca a partir do QR.
import { randomUUID } from 'node:crypto'
import { describe, expect, test } from 'vitest'
import { jpegMinimo } from '../foto/sintetico.ts'
import { SINAIS } from '../moderacao/esquemas.ts'
import { lerQr } from '../nfce/qr.ts'
import { gerarChave } from '../nfce/sintetico.ts'
import { criarIpConfiavel } from '../nucleo/adaptador.ts'
import type { ChamadaComSessao, Contexto, Dependencias } from '../nucleo/servico.ts'
import {
  armazemDublado,
  dublesDoCupom,
  hashesDublados,
  okSql,
  TOKEN,
  URL_UPLOAD_DUBLADA,
  type RespostaDublada,
} from './dubles.fixture.ts'
import { checarChave, criarPedirUpload, criarProcessarFoto, enviarCupom, reenviarCupom, verCupom } from './index.ts'

const CTX: Contexto = { ip: criarIpConfiavel('198.51.100.79'), user_agent: 'cli-teste/1.0', aparelho: 'aparelho-z' }
const CHAVE = gerarChave()
const FOTO = randomUUID()
/** O que o cliente (ou um banco com coluna a mais) poderia tentar fazer passar. */
const URL_HOSTIL = 'https://sefaz.evil.test/consulta?p=' + CHAVE + '|2|1|1|ABC&cpf=12345678909'

const CAMPOS_COM_URL = [
  'qr_url',
  'qr_texto',
  'qr',
  'qr_versao',
  'url',
  'url_consulta',
  'consulta_url',
  'link',
  'pagina_oficial',
  'portal',
  'urlChave',
] as const

/** Respostas do banco com URLs a mais em cada função (nenhuma pode sair do serviço). */
function bancoComUrls(usuario: () => string): Record<string, RespostaDublada> {
  const extra = { qr_url: URL_HOSTIL, consulta_url: URL_HOSTIL, url: URL_HOSTIL, link: URL_HOSTIL }
  return {
    check_receipt_key: okSql({ ok: true, loja: null, cidade: null, ...extra }),
    issue_upload: () =>
      okSql({ ok: true, id: FOTO, path: `${usuario()}/${FOTO}.jpg`, expira_em: '2026-10-26T15:05:00Z', ...extra }),
    claim_upload: () => okSql({ ok: true, path: `${usuario()}/${FOTO}.jpg`, ...extra }),
    register_receipt_photo: okSql({ ok: true, ...extra }),
    submit_receipt: okSql({ ok: true, id: 7, pontos: 4, prazo_ate: '2026-10-28T13:00:00Z', ...extra }),
    resubmit_receipt: okSql({ ok: true, id: 8, pontos: 4, prazo_ate: '2026-10-28T13:00:00Z', ...extra }),
    historico_cupons: okSql({
      ...extra,
      itens: [
        {
          ...extra,
          id: 7,
          loja: null,
          cnpj: CHAVE.slice(6, 20),
          uf: 'SP',
          emitido_aamm: CHAVE.slice(2, 6),
          enviado_em: '2026-10-26T13:00:00Z',
          status: 'em_analise',
          pontos: 4,
          corrigido: false,
          itens: [],
          chave: CHAVE,
          motivo: null,
          pode_reenviar: false,
          prazo_ate: '2026-10-28T13:00:00Z',
        },
      ],
    }),
  }
}

function cenario() {
  let uid = ''
  const dubles = dublesDoCupom(bancoComUrls(() => uid))
  uid = dubles.usuario
  const { armazem, originais } = armazemDublado(dubles.ordem)
  originais.set(`${uid}/${FOTO}.jpg`, jpegMinimo())
  return { ...dubles, armazem }
}

/** Qualquer serviço com sessão: só o `ok` do resultado e a forma da chamada importam aqui. */
type ServicoDoCupom = (deps: Dependencias, chamada: ChamadaComSessao) => Promise<{ readonly ok: boolean }>
type Caso = readonly [string, (c: ReturnType<typeof cenario>) => ServicoDoCupom, Record<string, unknown>]

const SERVICOS: readonly Caso[] = [
  ['cupom checar-chave', () => checarChave, { chave: CHAVE }],
  ['cupom url', (c) => criarPedirUpload({ fotos: c.armazem, hashes: hashesDublados }), { turnstile: 't' }],
  ['cupom processar', (c) => criarProcessarFoto({ fotos: c.armazem }), { foto_id: FOTO }],
  [
    'cupom enviar',
    () => enviarCupom,
    { chave: CHAVE, fotos: [FOTO], itens: [{ sku: 'pipoca_doce', qtd: 1 }], idem: randomUUID() },
  ],
  ['cupom reenviar', () => reenviarCupom, { protocolo: 'C-7', fotos: [FOTO], idem: randomUUID() }],
  ['cupom ver', () => verCupom, { id: 'C-7' }],
]

describe('§6 item 7: nenhum serviço do cupom aceita URL do cliente', () => {
  test.each(SERVICOS)('%s: campo com URL ou QR → entrada_invalida, sem sessão nem banco', async (_, criar, valida) => {
    for (const campo of CAMPOS_COM_URL) {
      const c = cenario()
      const r = await criar(c)(c.deps, { entrada: { ...valida, [campo]: URL_HOSTIL }, token: TOKEN, ctx: CTX })
      expect({ campo, r }).toMatchObject({ campo, r: { ok: false, erro: 'entrada_invalida' } })
      expect(c.ordem).toEqual([])
    }
  })
})

describe('§6 item 7: nenhuma URL vai para o banco nem sai do serviço', () => {
  test.each(SERVICOS)(
    '%s: a entrada válida passa sem URL ao banco e a saída não traz a do banco',
    async (_, criar, valida) => {
      const c = cenario()
      const r = await criar(c)(c.deps, { entrada: valida, token: TOKEN, ctx: CTX })
      expect(r.ok).toBe(true)
      const argumentos = JSON.stringify(c.rpc.mock.calls)
      expect(argumentos).not.toMatch(/https?:|\/\/|evil\.test/)
      expect(argumentos).not.toMatch(/"p_[a-z_]*(url|qr|link)[a-z_]*"/)
      const saida = JSON.stringify(r)
      expect(saida).not.toContain('evil.test')
      expect(saida).not.toMatch(/"(qr_url|consulta_url|url|link|qr)"/)
      // A única URL que sai de um serviço do cupom é a de upload, assinada pelo servidor no próprio Storage.
      const urls = saida.match(/https?:\/\/[^"]+/g) ?? []
      expect(urls.every((u) => u === URL_UPLOAD_DUBLADA)).toBe(true)
    },
  )
})

describe('§6 item 7: do QR sai só a chave (aparelho e CLI)', () => {
  test.each([
    ['host falso', `https://sefaz.evil.test/nfce?p=${CHAVE}|2|1|1|ABC`],
    ['sufixo falso', `https://www.fazenda.sp.gov.br.evil.test/qrcode?p=${CHAVE}|2|1|1|ABC`],
    ['usuário na URL', `https://www.fazenda.sp.gov.br@evil.test/qrcode?p=${CHAVE}|2|1|1|ABC`],
    ['redirecionador', `https://r.evil.test/?to=https://www.fazenda.sp.gov.br&p=${CHAVE}|2|1|1|ABC`],
    ['javascript no fragmento', `https://www.fazenda.sp.gov.br/qrcode?p=${CHAVE}|2|1|1|ABC#javascript:alert(1)`],
  ])('%s → só chave, versão e ambiente; nada do host ou da URL', (_, texto) => {
    const lido = lerQr(texto)
    expect(lido).toStrictEqual({ ok: true, chave: CHAVE, versao: 2, ambiente: 1 })
    expect(JSON.stringify(lido)).not.toMatch(/evil|fazenda|http|javascript/)
  })
})

// P-150: na versão simplificada o host do QR não chega ao servidor (só a chave), então não pode virar sinal. Os sinais
// de QR saíram com a S2 (`qr_outra_nota*`, `qr_ilegivel`) e a validação de host com a S3 (DECISOES-DIA-0 §4.2 e §4.4).
describe('§6 item 7 na versão simplificada (P-150): o QR não gera sinal', () => {
  test('os sinais são os 7 da S7 e o interno conta_sinalizada; nenhum de QR, host, URL ou página', () => {
    expect([...SINAIS].sort()).toEqual(
      [
        'aparelho_compartilhado',
        'chave_ja_tentada',
        'conta_nova',
        'conta_sinalizada',
        'foto_repetida',
        'mesma_loja_repetida',
        'muitos_itens',
        'pontos_altos',
      ].sort(),
    )
    expect(SINAIS.filter((sinal) => /qr|host|url|link|portal|pagina/.test(sinal))).toEqual([])
  })
})
