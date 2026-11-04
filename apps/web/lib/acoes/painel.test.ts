import { beforeEach, describe, expect, test, vi } from 'vitest'
import { estoque, logistica, premios } from '@baly/core/resgate'

/**
 * Ações da moderação, da logística, dos prêmios e do estoque com `@/lib/servicos` dublado: cada uma monta a entrada
 * **campo a campo** (nada de ator, pontos, status, URL ou campo a mais vindo do cliente) e devolve `limpar(resposta)`.
 */
const d = vi.hoisted(() => {
  const chamadas: { area: string; servico: unknown; entrada: unknown }[] = []
  const estado: { resposta: unknown } = { resposta: { ok: true, dados: {} } }
  const moderacao = {
    fila: { nome: 'moderacao.fila' },
    proximo: { nome: 'moderacao.proximo' },
    abrir: { nome: 'moderacao.abrir' },
    ver: { nome: 'moderacao.ver' },
    foto: { nome: 'moderacao.foto' },
    ficha: { nome: 'moderacao.ficha' },
    motivos: { nome: 'moderacao.motivos' },
    decidir: { nome: 'moderacao.decidir' },
  }
  return {
    chamadas,
    estado,
    moderacao,
    revalidatePath: vi.fn(),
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
    nucleo: () => ({ moderacao: d.moderacao }),
    limpar,
  }
})
vi.mock('next/cache', () => ({ revalidatePath: d.revalidatePath }))

const moderacaoAcoes = await import('./moderacao.ts')
const logisticaAcoes = await import('./logistica.ts')
const gestaoAcoes = await import('./gestao.ts')

function formulario(campos: Record<string, string>): FormData {
  const f = new FormData()
  for (const [chave, valor] of Object.entries(campos)) f.set(chave, valor)
  return f
}

const ultima = () => d.chamadas.at(-1)

beforeEach(() => {
  d.chamadas.length = 0
  d.revalidatePath.mockClear()
  d.estado.resposta = { ok: true, dados: {} }
})

describe('moderação', () => {
  test('próximo: com e sem filtro de sinal, sempre com a sessão da equipe', async () => {
    await moderacaoAcoes.proximo('')
    await moderacaoAcoes.proximo('foto_repetida')
    await moderacaoAcoes.proximo({ sinal: 'x' })
    expect(d.chamadas).toEqual([
      { area: 'equipe', servico: d.moderacao.proximo, entrada: {} },
      { area: 'equipe', servico: d.moderacao.proximo, entrada: { sinal: 'foto_repetida' } },
      { area: 'equipe', servico: d.moderacao.proximo, entrada: {} },
    ])
  })

  test('abrir por protocolo: só protocolo (maiúsculo) e motivo', async () => {
    await moderacaoAcoes.abrir(formulario({ protocolo: ' c-12 ', motivo: 'Conferência pedida', user_id: 'x' }))
    expect(ultima()).toEqual({
      area: 'equipe',
      servico: d.moderacao.abrir,
      entrada: { protocolo: 'C-12', motivo: 'Conferência pedida' },
    })
  })

  test('foto: id e foto_id; a URL de 60 s volta (é para o <img>)', async () => {
    d.estado.resposta = {
      ok: true,
      dados: { url: 'https://x.supabase.co/storage/v1/object/sign/f?token=eyJabc.eyJdef.sig', expira_em: 't' },
    }
    const r = await moderacaoAcoes.verFoto('12', 'abc')
    expect(ultima()?.entrada).toEqual({ id: 12, foto_id: 'abc' })
    expect(r).toMatchObject({ ok: true, dados: { url: expect.stringContaining('https://') as unknown } })
  })

  test('ficha: protocolo e cursor (só quando existe)', async () => {
    await moderacaoAcoes.ficha('C-12', '')
    await moderacaoAcoes.ficha('C-12', 'YTEy')
    expect(d.chamadas.map((c) => c.entrada)).toEqual([{ protocolo: 'C-12' }, { protocolo: 'C-12', cursor: 'YTEy' }])
  })

  test('decidir aprovar: só id, decisão e página; pontos, status e ator do cliente não passam', async () => {
    await moderacaoAcoes.decidir({
      id: 7,
      decisao: 'aprovar',
      pagina: 'confere',
      pontos_creditados: 999,
      status: 'aprovado',
      p_actor: 'x',
      itens: [{ sku: 'a', qtd_aprovada: 1 }],
      motivo_id: 3,
    })
    expect(ultima()).toEqual({
      area: 'equipe',
      servico: d.moderacao.decidir,
      entrada: { id: 7, decisao: 'aprovar', pagina: 'confere' },
    })
  })

  test('decidir corrigir: itens só com sku e qtd_aprovada', async () => {
    await moderacaoAcoes.decidir({
      id: '7',
      decisao: 'corrigir',
      itens: [
        { sku: 'trad-473', qtd_aprovada: '2', pontos: 50 },
        { sku: 'trad-2l', qtd_aprovada: 1, extra: true },
      ],
    })
    expect(ultima()?.entrada).toEqual({
      id: 7,
      decisao: 'corrigir',
      itens: [
        { sku: 'trad-473', qtd_aprovada: 2 },
        { sku: 'trad-2l', qtd_aprovada: 1 },
      ],
    })
  })

  test('decidir reprovar e liberar: cada uma com os seus campos', async () => {
    await moderacaoAcoes.decidir({ id: 7, decisao: 'reprovar', motivo_id: 3, pagina: 'diverge', itens: [] })
    await moderacaoAcoes.decidir({ id: 7, decisao: 'liberar', pagina: 'nao_consegui', motivo_id: 3 })
    expect(d.chamadas.map((c) => c.entrada)).toEqual([
      { id: 7, decisao: 'reprovar', motivo_id: 3, pagina: 'diverge' },
      { id: 7, decisao: 'liberar', pagina: 'nao_consegui' },
    ])
  })

  test('decidir com lixo: os campos vão vazios para o Zod do serviço recusar', async () => {
    await moderacaoAcoes.decidir(null)
    expect(ultima()?.entrada).toEqual({ id: '', decisao: '' })
  })
})

describe('logística', () => {
  test('conferir, avançar (com e sem rastreio) e cancelar: campo a campo, e a lista é relida', async () => {
    await logisticaAcoes.conferir('5')
    await logisticaAcoes.avancar(5, formulario({ rastreio: 'BR123', status: 'entregue' }))
    await logisticaAcoes.avancar(5, formulario({ rastreio: '  ' }))
    await logisticaAcoes.cancelar(5, formulario({ motivo: 'Endereço inexistente', pontos: '10' }))
    expect(d.chamadas).toEqual([
      { area: 'equipe', servico: logistica.conferir, entrada: { id: 5 } },
      { area: 'equipe', servico: logistica.avancar, entrada: { id: 5, rastreio: 'BR123' } },
      { area: 'equipe', servico: logistica.avancar, entrada: { id: 5 } },
      { area: 'equipe', servico: logistica.cancelar, entrada: { id: 5, motivo: 'Endereço inexistente' } },
    ])
    expect(d.revalidatePath).toHaveBeenCalledWith('/admin/resgates', 'layout')
  })

  test('falha: não relê', async () => {
    d.estado.resposta = { ok: false, erro: 'resgate_final', mensagem: 'Concluído' }
    await logisticaAcoes.conferir(5)
    expect(d.revalidatePath).not.toHaveBeenCalled()
  })
})

describe('prêmios e estoque', () => {
  test('criar prêmio: números convertidos, valor em reais, idem da tela', async () => {
    await gestaoAcoes.criarPremio(
      formulario({
        nome: 'Mini cooler',
        faixa_pontos: '120',
        modelo: 'Cooler Baly',
        valor_mercado: '89,90',
        estoque_inicial: '50',
        idem: '0b6c7d2e-0000-4000-8000-000000000001',
        ativo: 'true',
      }),
    )
    expect(ultima()).toEqual({
      area: 'equipe',
      servico: premios.criar,
      entrada: {
        nome: 'Mini cooler',
        faixa_pontos: 120,
        modelo: 'Cooler Baly',
        valor_mercado: 89.9,
        estoque_inicial: 50,
        idem: '0b6c7d2e-0000-4000-8000-000000000001',
      },
    })
  })

  test('editar prêmio: só os campos preenchidos', async () => {
    await gestaoAcoes.editarPremio('3', formulario({ nome: 'Novo nome', faixa_pontos: '', ordem: '2' }))
    expect(ultima()).toEqual({
      area: 'equipe',
      servico: premios.editar,
      entrada: { id: 3, nome: 'Novo nome', ordem: 2 },
    })
  })

  test('ativar, desativar e apagar', async () => {
    await gestaoAcoes.ativarPremio(3, true)
    await gestaoAcoes.ativarPremio(3, 'true')
    await gestaoAcoes.apagarPremio(3)
    expect(d.chamadas.map((c) => c.servico)).toEqual([premios.ativar, premios.desativar, premios.apagar])
  })

  test('repor e ajustar: quantidade, idem e motivo da lista', async () => {
    await gestaoAcoes.reporEstoque(3, formulario({ quantidade: '10', idem: '0b6c7d2e-0000-4000-8000-000000000002' }))
    await gestaoAcoes.ajustarEstoque(3, formulario({ estoque_total: '40', motivo: 'avaria', quantidade: '9' }))
    await gestaoAcoes.ajustarEstoque(3, formulario({ estoque_total: '40', motivo: '' }))
    expect(d.chamadas).toEqual([
      {
        area: 'equipe',
        servico: estoque.repor,
        entrada: { premio_id: 3, quantidade: 10, idem: '0b6c7d2e-0000-4000-8000-000000000002' },
      },
      { area: 'equipe', servico: estoque.ajustar, entrada: { premio_id: 3, estoque_total: 40, motivo: 'avaria' } },
      { area: 'equipe', servico: estoque.ajustar, entrada: { premio_id: 3, estoque_total: 40 } },
    ])
  })

  test('sessão e tokens nunca voltam ao cliente', async () => {
    d.estado.resposta = { ok: true, dados: { id: 1, ativo: false, repetido: false, sessao: { access_token: 'a' } } }
    const r = await gestaoAcoes.criarPremio(formulario({}))
    expect(r).toEqual({ ok: true, dados: { id: 1, ativo: false, repetido: false } })
  })
})
