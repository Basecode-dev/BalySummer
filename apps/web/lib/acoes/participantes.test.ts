import { beforeEach, describe, expect, test, vi } from 'vitest'

/**
 * S-24: as ações da planilha de participantes com `@/lib/servicos` dublado. Cada uma monta a entrada **campo a campo**
 * (nada de ator, pontos, status, papel, URL ou campo a mais vindo do cliente) e devolve `limpar(resposta)`. O termo da
 * busca e o cursor chegam só como argumentos da Server Action (no corpo do POST), nunca pela URL.
 */
const d = vi.hoisted(() => {
  const chamadas: { area: string; servico: unknown; entrada: unknown }[] = []
  const estado: { resposta: unknown } = { resposta: { ok: true, dados: {} } }
  const participantes = {
    listar: { nome: 'participantes.listar' },
    ver: { nome: 'participantes.ver' },
    cupom: { nome: 'participantes.cupom' },
    foto: { nome: 'participantes.foto' },
    reavaliar: { nome: 'participantes.reavaliar' },
    corrigir: { nome: 'participantes.corrigir' },
    prepararCelulares: { nome: 'participantes.prepararCelulares' },
  }
  return {
    chamadas,
    estado,
    participantes,
    chamador: (area: string) => ({
      chamar: (servico: unknown, entrada: unknown) => {
        chamadas.push({ area, servico, entrada })
        return Promise.resolve(estado.resposta)
      },
    }),
  }
})

vi.mock('@/lib/servicos', async () => {
  const { limpar } = await import('../servicos/limpar.ts')
  return {
    equipe: () => Promise.resolve(d.chamador('equipe')),
    participante: () => Promise.resolve(d.chamador('participante')),
    nucleo: () => ({ moderacao: { participantes: d.participantes } }),
    limpar,
  }
})

const acoes = await import('./participantes.ts')
const ultima = () => d.chamadas.at(-1)

beforeEach(() => {
  d.chamadas.length = 0
  d.estado.resposta = { ok: true, dados: {} }
})

describe('planilha de participantes', () => {
  test('listar: busca e cursor só quando existem, sempre com a sessão da equipe', async () => {
    await acoes.listarParticipantes('', '')
    await acoes.listarParticipantes('  ', '')
    await acoes.listarParticipantes(' Ana ', '')
    await acoes.listarParticipantes('Ana', 'bFsi')
    await acoes.listarParticipantes({ busca: 'x' }, ['c'])
    expect(d.chamadas).toEqual([
      { area: 'equipe', servico: d.participantes.listar, entrada: {} },
      { area: 'equipe', servico: d.participantes.listar, entrada: {} },
      { area: 'equipe', servico: d.participantes.listar, entrada: { busca: ' Ana ' } },
      { area: 'equipe', servico: d.participantes.listar, entrada: { busca: 'Ana', cursor: 'bFsi' } },
      { area: 'equipe', servico: d.participantes.listar, entrada: {} },
    ])
  })

  test('ver a pessoa: o id e o cursor dos cupons (só quando existe)', async () => {
    await acoes.verParticipante('aaaaaaaa-0000-4000-8000-000000000001', '')
    await acoes.verParticipante('aaaaaaaa-0000-4000-8000-000000000001', 'cFsi')
    await acoes.verParticipante(7, null)
    expect(d.chamadas.map((c) => [c.servico, c.entrada])).toEqual([
      [d.participantes.ver, { id: 'aaaaaaaa-0000-4000-8000-000000000001' }],
      [d.participantes.ver, { id: 'aaaaaaaa-0000-4000-8000-000000000001', cursor: 'cFsi' }],
      [d.participantes.ver, { id: '' }],
    ])
  })

  test('foto: protocolo e foto_id; a URL de 60 s volta (é para o <img>)', async () => {
    d.estado.resposta = {
      ok: true,
      dados: { url: 'https://x.supabase.co/storage/v1/object/sign/f?token=eyJabc.eyJdef.sig', expira_em: 't' },
    }
    const r = await acoes.verFotoDaPlanilha('C-12', 'cccccccc-0000-4000-8000-000000000003')
    expect(ultima()).toEqual({
      area: 'equipe',
      servico: d.participantes.foto,
      entrada: { protocolo: 'C-12', foto_id: 'cccccccc-0000-4000-8000-000000000003' },
    })
    expect(r).toMatchObject({ ok: true, dados: { url: expect.stringContaining('https://') as unknown } })
  })

  test('reavaliar aprovar: protocolo, decisão, página e justificativa; pontos, status, ator e itens do cliente não passam', async () => {
    await acoes.reavaliar({
      protocolo: 'C-12',
      decisao: 'aprovar',
      pagina: 'confere',
      justificativa: 'Foto do SAC confere.',
      itens: [{ sku: 'trad', qtd_aprovada: 1 }],
      pontos_creditados: 999,
      status: 'aprovado',
      p_actor: 'x',
      papel: 'gestao',
    })
    expect(ultima()).toEqual({
      area: 'equipe',
      servico: d.participantes.reavaliar,
      entrada: { protocolo: 'C-12', decisao: 'aprovar', pagina: 'confere', justificativa: 'Foto do SAC confere.' },
    })
  })

  test('reavaliar corrigir: os itens só com sku e qtd_aprovada; sem página, ela não vai', async () => {
    await acoes.reavaliar({
      protocolo: 'C-12',
      decisao: 'corrigir',
      justificativa: 'Só dois itens na foto.',
      itens: [
        { sku: 'trad2', qtd_aprovada: '2', pontos: 50 },
        { sku: 'trad', qtd_aprovada: 1, extra: true },
      ],
    })
    expect(ultima()?.entrada).toEqual({
      protocolo: 'C-12',
      decisao: 'corrigir',
      itens: [
        { sku: 'trad2', qtd_aprovada: 2 },
        { sku: 'trad', qtd_aprovada: 1 },
      ],
      justificativa: 'Só dois itens na foto.',
    })
  })

  test('reavaliar com lixo: os campos vão vazios para o Zod do serviço recusar', async () => {
    await acoes.reavaliar(null)
    expect(ultima()?.entrada).toEqual({ protocolo: '', decisao: '', justificativa: '' })
  })

  test('S-26 corrigir pontos: protocolo, itens só com sku e qtd e a justificativa; nada de pontos, status ou ator', async () => {
    await acoes.corrigirPontos({
      protocolo: 'C-12',
      itens: [{ sku: 'coco_acai_250', qtd: 30, pontos_unit: 9, pontos: 270 }],
      justificativa: 'Declarou 2 L; a foto mostra 250 ml.',
      lancamento: 200,
      status: 'aprovado',
      p_actor: 'x',
    })
    expect(ultima()).toEqual({
      area: 'equipe',
      servico: d.participantes.corrigir,
      entrada: {
        protocolo: 'C-12',
        itens: [{ sku: 'coco_acai_250', qtd: 30 }],
        justificativa: 'Declarou 2 L; a foto mostra 250 ml.',
      },
    })
    await acoes.corrigirPontos({ protocolo: 'C-12', itens: [], justificativa: 'A foto é de outra nota.' })
    expect(ultima()?.entrada).toEqual({ protocolo: 'C-12', itens: [], justificativa: 'A foto é de outra nota.' })
  })

  test('corrigir pontos com lixo: os campos vão vazios para o Zod do serviço recusar', async () => {
    await acoes.corrigirPontos(null)
    expect(ultima()?.entrada).toEqual({ protocolo: '', itens: '', justificativa: '' })
  })

  test('S-27 preparar celulares: um lote, sem nada do cliente; só as contagens voltam', async () => {
    d.estado.resposta = { ok: true, dados: { gravados: 500, ignorados: 0, faltam: 10 } }
    expect(await acoes.prepararCelulares(null)).toEqual({
      ok: true,
      dados: { gravados: 500, ignorados: 0, faltam: 10 },
    })
    expect(ultima()).toEqual({ area: 'equipe', servico: d.participantes.prepararCelulares, entrada: {} })
    // O cursor do lote anterior é o único dado do cliente; lixo vai como texto para o Zod do serviço recusar.
    await acoes.prepararCelulares('aaaaaaaa-0000-4000-8000-000000000001')
    expect(ultima()?.entrada).toEqual({ depois: 'aaaaaaaa-0000-4000-8000-000000000001' })
    await acoes.prepararCelulares({ depois: 'x' })
    expect(ultima()?.entrada).toEqual({})
  })

  test('sessão e tokens nunca voltam ao cliente', async () => {
    d.estado.resposta = { ok: true, dados: { itens: [], proximo_cursor: null, sessao: { access_token: 'eyJ' } } }
    expect(await acoes.listarParticipantes('', '')).toEqual({ ok: true, dados: { itens: [], proximo_cursor: null } })
  })
})
