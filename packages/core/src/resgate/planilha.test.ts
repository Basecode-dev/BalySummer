import { describe, expect, test } from 'vitest'
import { aadDoCelular } from '../cripto/celular.ts'
import { contexto, ENDERECO, montarResgate } from './dubles.fixture.ts'
import { cifrarEndereco } from './endereco.ts'
import { esquemaEndereco } from './esquemas.ts'
import { logistica } from './index.ts'
import { celulaDaPlanilha, celulaDoRastreio, COLUNAS_DA_PLANILHA } from './planilha.ts'

/**
 * S-19 (P-341), S-32 (P-397): a planilha da logística (CSV), com a situação do filtro. O banco escolhe as linhas, conta o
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
    rastreio: null,
    rastreio_url: null,
    enviada_em: null,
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

/** Um brinde que já saiu: o banco não manda as cifras (S-32). */
const ENVIADO = {
  status: 'enviado',
  participante: { id: DONO, nome: 'Juliana Pereira Souza', email: 'juliana@teste.local', cpf_enc: null },
  telefone_enc: null,
  endereco_enc: null,
  rastreio: 'AA123456789BR',
  rastreio_url: 'https://rastreamento.correios.com.br/app/index.php',
  enviada_em: '2026-12-01T17:30:00+00:00',
}

describe('logistica planilha (S-19, S-32): os brindes da situação escolhida, em CSV', () => {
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
    expect(r.dados).toMatchObject({ linhas: 2, cortado: false, arquivo: 'entregas-todas-2026-11-26-1530.csv' })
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
      // S-32: ainda não saiu.
      '',
      '',
      '',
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

  test('S-32: a situação do filtro vai ao banco (todas = nula) e ao nome do arquivo', async () => {
    const amb = montarResgate()
    responder(amb, [])
    for (const [entrada, status, arquivo] of [
      [{}, null, 'todas'],
      [{ status: 'aprovado' }, 'aprovado', 'endereco-conferido'],
      [{ status: 'separado' }, 'separado', 'separadas'],
      [{ status: 'enviado' }, 'enviado', 'enviadas'],
      [{ status: 'entregue' }, 'entregue', 'entregues'],
      [{ status: 'nao_entregue' }, 'nao_entregue', 'nao-entregues'],
      [{ status: 'cancelado' }, 'cancelado', 'canceladas'],
    ] as const) {
      const r = await chamar(amb, amb.logistica.token, entrada)
      if (!r.ok) throw new Error(r.erro)
      expect(amb.chamadasDe('logistics_sheet').at(-1)).toMatchObject({ args: { p_status: status } })
      expect(r.dados.arquivo).toBe(`entregas-${arquivo}-2026-11-26-1530.csv`)
    }
  })

  test('S-32: o enviado traz o código, o link e a data do envio, sem CPF, celular nem endereço', async () => {
    const amb = montarResgate()
    responder(amb, [
      linha(amb, ENVIADO),
      linha(amb, { ...ENVIADO, status: 'entregue' }),
      linha(amb, { ...ENVIADO, status: 'nao_entregue' }),
      linha(amb, { ...ENVIADO, status: 'cancelado', rastreio: null, rastreio_url: null, enviada_em: null }),
    ])
    const r = await chamar(amb, amb.logistica.token)
    if (!r.ok) throw new Error(r.erro)
    const [cabecalho, ...linhas] = celulas(r.dados.csv)
    expect(cabecalho?.slice(-3)).toEqual(['Código de rastreio', 'Link de rastreio', 'Enviada em'])
    expect(linhas.map((l) => l[1])).toEqual(['Enviada', 'Entregue', 'Não entregue', 'Cancelada'])
    expect(linhas[0]?.slice(10)).toEqual([
      'Juliana Pereira Souza',
      '',
      'juliana@teste.local',
      ...Array.from({ length: 9 }, () => ''),
      'AA123456789BR',
      'https://rastreamento.correios.com.br/app/index.php',
      '01/12/2026 14:30',
    ])
    expect(linhas[3]?.slice(-3)).toEqual(['', '', ''])
    expect(amb.registros).toEqual([])
  })

  test('S-32: quem excluiu a conta (nome e e-mail nulos) sai vazio, sem derrubar a planilha', async () => {
    const amb = montarResgate()
    responder(amb, [linha(amb, { ...ENVIADO, participante: { id: DONO, nome: null, email: null, cpf_enc: null } })])
    const r = await chamar(amb, amb.logistica.token)
    if (!r.ok) throw new Error(r.erro)
    expect(celulas(r.dados.csv)[1]?.slice(10, 13)).toEqual(['', '', ''])
  })

  test('S-32: código só com números, longo ou com zero na frente, vai como texto; o resto, como as outras células', () => {
    expect(celulaDoRastreio('12345678901234')).toBe('"=""12345678901234"""')
    expect(celulaDoRastreio('0012345')).toBe('"=""0012345"""')
    expect(celulaDoRastreio('12345678901')).toBe('"12345678901"')
    expect(celulaDoRastreio('AA123456789BR')).toBe('"AA123456789BR"')
    // Só dígitos entram na forma de texto: uma fórmula continua neutralizada.
    expect(celulaDoRastreio('=1+1')).toBe(celulaDaPlanilha('=1+1'))
    expect(celulaDoRastreio('0"&A1&"')).toBe('"0""&A1&"""')
    expect(celulaDoRastreio('')).toBe('""')
  })

  test('S-32: antes do `aplicar` (a função nova não existe) → servico_pausado, registrado', async () => {
    const amb = montarResgate()
    amb.responder('logistics_sheet', () => ({
      data: null,
      error: { code: 'PGRST202', message: 'Could not find the function' },
    }))
    expect(await chamar(amb, amb.logistica.token)).toEqual({ ok: false, erro: 'servico_pausado' })
    expect(amb.registros).toHaveLength(1)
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
    expect(primeira?.slice(11)).toEqual(Array.from({ length: 14 }, () => ''))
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
    ['entrada com campo a mais', { status: 'enviado', user_id: DONO }, null],
    ['filtro que não é da logística', { status: 'solicitado' }, null],
    ['situação que não é da logística', {}, { status: 'solicitado' }],
    ['participante sem id', {}, { participante: { nome: 'X', email: null } }],
  ])('%s → recusa sem planilha', async (_caso, entrada, extra) => {
    const amb = montarResgate()
    responder(amb, [linha(amb, extra ?? {})])
    const r = await chamar(amb, amb.logistica.token, entrada)
    expect(r.ok).toBe(false)
  })
})
