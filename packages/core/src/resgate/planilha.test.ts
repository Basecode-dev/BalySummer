import { describe, expect, test } from 'vitest'
import { aadDoCelular } from '../cripto/celular.ts'
import { contexto, ENDERECO, montarResgate } from './dubles.fixture.ts'
import { cifrarEndereco } from './endereco.ts'
import { esquemaEndereco } from './esquemas.ts'
import { logistica } from './index.ts'
import { celulaDaPlanilha, COLUNAS_DA_PLANILHA } from './planilha.ts'

/**
 * S-19 (P-341): a planilha da logística (CSV) com os brindes que faltam enviar. O banco escolhe as linhas, conta o
 * limite e alerta a gestão (pgTAP 051); o serviço decifra o celular e o endereço com a AAD do dono (como no `logistica
 * ver`) e monta o CSV para o Excel em português: `;`, UTF-8 com BOM, CRLF e célula que começa com `=`, `+`, `-` ou `@`
 * neutralizada (injeção de fórmula).
 */
type Amb = ReturnType<typeof montarResgate>
const chamar = (amb: Amb, token: string, entrada: unknown = {}) =>
  logistica.planilha(amb.deps, { entrada, token, ctx: contexto() })

const DONO = '0f6d7a2e-5b1c-4c3d-9e8f-7a6b5c4d3e2f'
const OUTRO = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'

function linha(amb: Amb, extra: Record<string, unknown> = {}) {
  return {
    id: 123,
    protocolo: 'BALY-2026-000123',
    status: 'aprovado',
    premio: '01 ioiô BALY',
    faixa_pontos: 30,
    modelo: 'Ioiô Baly',
    modelo_escolhido: null,
    entrega: 'casa',
    confirmado_em: '2026-11-20T13:05:00+00:00',
    prazo_postagem_ate: '2026-12-20T13:05:00+00:00',
    atrasado: false,
    participante: {
      id: DONO,
      nome: 'Juliana Pereira Souza',
      email: 'juliana@teste.local',
      cpf_enc: amb.cripto.cifrar('52998224725', `profiles.cpf_enc:${DONO}`),
    },
    telefone_enc: amb.cripto.cifrar('11987654321', aadDoCelular(DONO)),
    endereco_enc: cifrarEndereco(amb.cripto, DONO, esquemaEndereco.parse({ ...ENDERECO, referencia: 'Portão azul' })),
    ...extra,
  }
}

function responder(amb: Amb, itens: readonly unknown[], cortado = false) {
  amb.responder('logistics_sheet', () => ({
    data: { ok: true, itens, cortado, gerado_em: '2026-11-26T18:30:00.123456+00:00' },
    error: null,
  }))
}

/** As linhas do CSV (sem o BOM), cada uma nas suas células (sem as aspas). */
function celulas(csv: string): string[][] {
  return csv
    .replace(/^﻿/, '')
    .split('\r\n')
    .filter((l) => l !== '')
    .map((l) => l.split(';').map((c) => c.replace(/^"|"$/g, '').replace(/""/g, '"')))
}

describe('logistica planilha (S-19): os brindes a enviar, em CSV', () => {
  test('CSV para o Excel: BOM, ";", CRLF, o cabeçalho e cada brinde com o celular e o endereço decifrados', async () => {
    const amb = montarResgate()
    responder(amb, [
      linha(amb),
      linha(amb, {
        id: 124,
        protocolo: 'BALY-2026-000124',
        status: 'separado',
        modelo_escolhido: 'Melancia',
        entrega: 'retirada',
        atrasado: true,
        prazo_postagem_ate: '2026-11-25T02:00:00+00:00',
        participante: { id: OUTRO, nome: 'Rafael Lima', email: null },
        telefone_enc: null,
        endereco_enc: null,
      }),
    ])
    const r = await chamar(amb, amb.logistica.token)
    if (!r.ok) throw new Error(r.erro)
    expect(r.dados).toMatchObject({ linhas: 2, cortado: false, arquivo: 'brindes-a-enviar-2026-11-26-1530.csv' })
    expect(r.dados.csv.startsWith('﻿"Protocolo";"Situação";')).toBe(true)
    expect(r.dados.csv.endsWith('\r\n')).toBe(true)
    const [cabecalho, primeira, segunda] = celulas(r.dados.csv)
    expect(cabecalho).toEqual([...COLUNAS_DA_PLANILHA])
    expect(primeira).toEqual([
      'BALY-2026-000123',
      'Endereço conferido',
      '01 ioiô BALY',
      '30',
      'Ioiô Baly',
      '',
      'Em casa',
      '20/11/2026 10:05',
      '20/12/2026 10:05',
      'Não',
      'Juliana Pereira Souza',
      // P-393: o CPF inteiro, para a NF-e do envio.
      '529.982.247-25',
      'juliana@teste.local',
      '(11) 98765-4321',
      // Guardado só com dígitos; com o hífen, o Excel não corta o zero da frente.
      '01310-100',
      'Avenida Paulista',
      '1578',
      'Apto 12',
      'Bela Vista',
      'São Paulo',
      'SP',
      'Portão azul',
    ])
    expect(segunda).toEqual([
      'BALY-2026-000124',
      'Separada',
      '01 ioiô BALY',
      '30',
      'Ioiô Baly',
      'Melancia',
      'Retirada',
      '20/11/2026 10:05',
      '24/11/2026 23:00',
      'Sim',
      'Rafael Lima',
      // Sem a cifra do CPF (anonimizado): vazio, sem registro.
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
    ])
    // Nada interno sai: nem as cifras, nem o id do dono.
    expect(r.dados.csv).not.toContain(DONO)
    expect(r.dados.csv).not.toContain('v1:')
    expect(amb.acessos).toEqual(['logistica.planilha'])
    expect(amb.registros).toEqual([])
  })

  test('injeção de fórmula: célula que começa com =, +, - ou @ ganha um apóstrofo; aspas dobradas; sem quebra de linha', () => {
    expect(celulaDaPlanilha('=HYPERLINK("http://x","clique")')).toBe('"\'=HYPERLINK(""http://x"",""clique"")"')
    expect(celulaDaPlanilha('+5511')).toBe('"\'+5511"')
    expect(celulaDaPlanilha('-1')).toBe('"\'-1"')
    expect(celulaDaPlanilha('@SOMA(A1)')).toBe('"\'@SOMA(A1)"')
    expect(celulaDaPlanilha('  =1+1')).toBe('"\'=1+1"')
    expect(celulaDaPlanilha('Rua A\r\nCasa 2\tfundos')).toBe('"Rua A Casa 2 fundos"')
    expect(celulaDaPlanilha('Ana; "Bia"')).toBe('"Ana; ""Bia"""')
    expect(celulaDaPlanilha('')).toBe('""')
    // O `limpar` do site tiraria da resposta a planilha inteira com um texto destes: sai só da célula.
    expect(celulaDaPlanilha('Casa eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0.abc fundos')).toBe('"Casa [removido] fundos"')
  })

  test('o nome com fórmula chega neutralizado ao CSV', async () => {
    const amb = montarResgate()
    responder(amb, [linha(amb, { participante: { id: DONO, nome: '=cmd|calc', email: '@x' } })])
    const r = await chamar(amb, amb.logistica.token)
    if (!r.ok) throw new Error(r.erro)
    expect(r.dados.csv).toContain('"\'=cmd|calc";"";"\'@x"')
  })

  test('cifra que não abre (de outra conta): campos vazios, registrada sem o dado, sem derrubar a planilha', async () => {
    const amb = montarResgate()
    responder(amb, [
      linha(amb, {
        telefone_enc: amb.cripto.cifrar('11987654321', aadDoCelular(OUTRO)),
        endereco_enc: cifrarEndereco(amb.cripto, OUTRO, esquemaEndereco.parse(ENDERECO)),
        participante: {
          id: DONO,
          nome: 'Juliana Pereira Souza',
          email: null,
          cpf_enc: amb.cripto.cifrar('52998224725', `profiles.cpf_enc:${OUTRO}`),
        },
      }),
    ])
    const r = await chamar(amb, amb.logistica.token)
    if (!r.ok) throw new Error(r.erro)
    const [, primeira] = celulas(r.dados.csv)
    expect(primeira?.slice(11)).toEqual(['', '', '', '', '', '', '', '', '', '', ''])
    expect(amb.registros).toContainEqual(expect.objectContaining({ detalhe: 'cpf_enc_nao_abre' }))
    expect(JSON.stringify(amb.registros)).not.toMatch(/982|52998224725/)
    expect(amb.registros).toContainEqual(expect.objectContaining({ detalhe: 'endereco_nao_decifrado' }))
    expect(amb.registros).toContainEqual(expect.objectContaining({ detalhe: 'telefone_enc_nao_abre' }))
    expect(JSON.stringify(amb.registros)).not.toContain('98765')
    expect(JSON.stringify(amb.registros)).not.toContain('Paulista')
  })

  test('sem brinde a enviar: só o cabeçalho; com mais de 5.000, diz que cortou', async () => {
    const amb = montarResgate()
    responder(amb, [])
    const vazia = await chamar(amb, amb.logistica.token)
    expect(vazia).toMatchObject({ ok: true, dados: { linhas: 0, cortado: false } })
    if (vazia.ok) expect(celulas(vazia.dados.csv)).toEqual([[...COLUNAS_DA_PLANILHA]])
    responder(amb, [linha(amb)], true)
    expect(await chamar(amb, amb.logistica.token)).toMatchObject({ ok: true, dados: { linhas: 1, cortado: true } })
  })

  test('só a logística: gestão, auditor e leitura → sem_permissao, sem chamar a função; participante → mfa', async () => {
    const amb = montarResgate()
    responder(amb, [])
    for (const conta of [amb.gestao, amb.auditor, amb.leitura]) {
      expect(await chamar(amb, conta.token)).toEqual({ ok: false, erro: 'sem_permissao' })
    }
    expect(await chamar(amb, amb.participante.token)).toEqual({ ok: false, erro: 'mfa_obrigatorio' })
    expect(amb.chamadasDe('logistics_sheet')).toEqual([])
  })

  test('6ª planilha na hora (rate_limited devolvido) → limite_excedido com aguarde_s', async () => {
    const amb = montarResgate()
    amb.responder('logistics_sheet', () => ({
      data: { ok: false, motivo: 'rate_limited', aguarde_s: 1200 },
      error: null,
    }))
    expect(await chamar(amb, amb.logistica.token)).toEqual({ ok: false, erro: 'limite_excedido', aguarde_s: 1200 })
  })

  test.each([
    ['entrada com campos (nada vem do cliente)', { status: 'enviado' }, null],
    ['situação que não é da logística', {}, { status: 'enviado' }],
    ['participante sem id', {}, { participante: { nome: 'X', email: null } }],
  ])('%s → recusa sem planilha', async (_caso, entrada, extra) => {
    const amb = montarResgate()
    responder(amb, [linha(amb, extra ?? {})])
    const r = await chamar(amb, amb.logistica.token, entrada)
    expect(r.ok).toBe(false)
  })
})
