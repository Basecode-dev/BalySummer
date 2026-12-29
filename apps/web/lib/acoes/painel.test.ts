import { beforeEach, describe, expect, test, vi } from 'vitest'
import { admin } from '@baly/core/admin'
import { alertaVisto } from '@baly/core/painel'
import { conferencia, estoque, logistica, premios, produtosEquipe } from '@baly/core/resgate'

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
  const premios = {
    pedirUploadImagem: { nome: 'premios.pedirUploadImagem' },
    processarImagem: { nome: 'premios.processarImagem' },
    removerImagem: { nome: 'premios.removerImagem' },
  }
  return {
    chamadas,
    estado,
    moderacao,
    premios,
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
    nucleo: () => ({ moderacao: d.moderacao, premios: d.premios }),
    limpar,
  }
})
vi.mock('next/cache', () => ({ revalidatePath: d.revalidatePath }))

const moderacaoAcoes = await import('./moderacao.ts')
const logisticaAcoes = await import('./logistica.ts')
const conferenciaAcoes = await import('./conferencia.ts')
const gestaoAcoes = await import('./gestao.ts')
const impedidosAcoes = await import('./impedidos.ts')
const atendimentoAcoes = await import('./atendimento.ts')
const lgpdAcoes = await import('./lgpd.ts')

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
      motivo: 'fraude',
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

  test('decidir reprovar e liberar: cada uma com os seus campos (S-24: a recusa leva o motivo interno, nunca o id)', async () => {
    await moderacaoAcoes.decidir({ id: 7, decisao: 'reprovar', motivo: 'fraude', motivo_id: 3, pagina: 'diverge' })
    await moderacaoAcoes.decidir({ id: 7, decisao: 'liberar', pagina: 'nao_consegui', motivo: 'fraude', motivo_id: 3 })
    expect(d.chamadas.map((c) => c.entrada)).toEqual([
      { id: 7, decisao: 'reprovar', motivo: 'fraude', pagina: 'diverge' },
      { id: 7, decisao: 'liberar', pagina: 'nao_consegui' },
    ])
  })

  test('S-24: reprovar sem motivo (ou com um que não é texto) vai com o motivo vazio, para o Zod recusar', async () => {
    await moderacaoAcoes.decidir({ id: 7, decisao: 'reprovar' })
    await moderacaoAcoes.decidir({ id: 7, decisao: 'reprovar', motivo: { codigo: 'fraude' } })
    expect(d.chamadas.map((c) => c.entrada)).toEqual([
      { id: 7, decisao: 'reprovar', motivo: '' },
      { id: 7, decisao: 'reprovar', motivo: '' },
    ])
  })

  test('decidir com lixo: os campos vão vazios para o Zod do serviço recusar', async () => {
    await moderacaoAcoes.decidir(null)
    expect(ultima()?.entrada).toEqual({ id: '', decisao: '' })
  })
})

describe('logística', () => {
  test('avançar (com e sem rastreio) e cancelar: campo a campo, e a lista é relida', async () => {
    await logisticaAcoes.avancar(5, formulario({ rastreio: 'BR123', status: 'entregue' }))
    await logisticaAcoes.avancar(5, formulario({ rastreio: '  ' }))
    await logisticaAcoes.cancelar(5, formulario({ motivo: 'Endereço inexistente', pontos: '10' }))
    expect(d.chamadas).toEqual([
      { area: 'equipe', servico: logistica.avancar, entrada: { id: 5, rastreio: 'BR123' } },
      { area: 'equipe', servico: logistica.avancar, entrada: { id: 5 } },
      { area: 'equipe', servico: logistica.cancelar, entrada: { id: 5, motivo: 'Endereço inexistente' } },
    ])
    // Um `revalidatePath` por passo, só da lista: com `'layout'`, o detalhe (leitura auditada) seria relido também.
    expect(d.revalidatePath.mock.calls).toEqual([['/admin/resgates'], ['/admin/resgates'], ['/admin/resgates']])
  })

  test('S-22: avançar o envio: os ids, a situação, o modelo de cada ioiô (campo modelo-<id>) e o rastreio', async () => {
    await logisticaAcoes.avancarEnvio(
      [41, '57'],
      'separado',
      formulario({ 'modelo-41': '3', 'modelo-99': '4', status: 'entregue' }),
    )
    await logisticaAcoes.avancarEnvio(
      [41, 57],
      'enviado',
      formulario({ rastreio: 'BR123', rastreio_url: 'https://rastreamento.correios.com.br/app/index.php' }),
    )
    expect(d.chamadas).toEqual([
      {
        area: 'equipe',
        servico: logistica.avancarEnvio,
        entrada: { ids: [41, 57], para: 'separado', modelos: { '41': 3 } },
      },
      {
        area: 'equipe',
        servico: logistica.avancarEnvio,
        entrada: {
          ids: [41, 57],
          para: 'enviado',
          rastreio: 'BR123',
          rastreio_url: 'https://rastreamento.correios.com.br/app/index.php',
        },
      },
    ])
    expect(d.revalidatePath.mock.calls).toEqual([['/admin/resgates'], ['/admin/resgates']])
  })

  test('S-22: ids que não são lista e situação que não é texto vão como vieram, para o Zod recusar', async () => {
    await logisticaAcoes.avancarEnvio({ ids: [41] }, 7, formulario({}))
    expect(d.chamadas).toEqual([
      { area: 'equipe', servico: logistica.avancarEnvio, entrada: { ids: { ids: [41] }, para: '' } },
    ])
  })

  test('S-32: a planilha leva só a situação do filtro (sem ela, todas; o que não é texto, para o Zod recusar)', async () => {
    await logisticaAcoes.baixarPlanilha('enviado')
    await logisticaAcoes.baixarPlanilha(undefined)
    await logisticaAcoes.baixarPlanilha({ status: 'enviado' })
    expect(d.chamadas).toEqual([
      { area: 'equipe', servico: logistica.planilha, entrada: { status: 'enviado' } },
      { area: 'equipe', servico: logistica.planilha, entrada: {} },
      { area: 'equipe', servico: logistica.planilha, entrada: { status: { status: 'enviado' } } },
    ])
    expect(d.revalidatePath).not.toHaveBeenCalled()
  })

  test('falha: não relê', async () => {
    d.estado.resposta = { ok: false, erro: 'resgate_final', mensagem: 'Concluído' }
    await logisticaAcoes.avancar(5, formulario({}))
    expect(d.revalidatePath).not.toHaveBeenCalled()
  })

  test('S-12: não entregue e reenviar, só com o id (o status de destino é do banco), e a lista é relida', async () => {
    d.estado.resposta = { ok: true, dados: { id: 5, protocolo: 'BALY-2026-000005', status: 'nao_entregue' } }
    const encerrado = await logisticaAcoes.naoEntregue('5')
    d.estado.resposta = { ok: true, dados: { id: 5, protocolo: 'BALY-2026-000005', status: 'separado' } }
    const reenviado = await logisticaAcoes.reenviar(5)
    expect(d.chamadas).toEqual([
      { area: 'equipe', servico: logistica.naoEntregue, entrada: { id: 5 } },
      { area: 'equipe', servico: logistica.reenviar, entrada: { id: 5 } },
    ])
    expect(d.revalidatePath.mock.calls).toEqual([['/admin/resgates'], ['/admin/resgates']])
    expect(encerrado).toEqual({ ok: true, dados: { id: 5, protocolo: 'BALY-2026-000005', status: 'nao_entregue' } })
    expect(reenviado).toMatchObject({ ok: true, dados: { status: 'separado' } })
  })

  test('S-12: um objeto do cliente no lugar do id não passa campo nenhum; recusado, não relê', async () => {
    d.estado.resposta = { ok: false, erro: 'resgate_final', mensagem: 'Concluído' }
    await logisticaAcoes.naoEntregue({ id: 5, status: 'nao_entregue', p_actor: 'x' })
    await logisticaAcoes.reenviar('5; drop')
    // Objeto vira vazio; texto que não é só dígitos vai como veio, para o Zod do serviço recusar.
    expect(d.chamadas.map((c) => c.entrada)).toEqual([{ id: '' }, { id: '5; drop' }])
    expect(d.revalidatePath).not.toHaveBeenCalled()
  })
})

describe('conferência dos pedidos (auditoria_resgates; S-21: o grupo)', () => {
  test('confirmar e devolver o grupo, cancelar um: campo a campo (nada além dos ids e do texto), e a fila é relida', async () => {
    await conferenciaAcoes.confirmarGrupo(['7', 9])
    await conferenciaAcoes.devolverGrupo(
      [7, 9],
      formulario({ texto: 'O CEP não bate com a cidade.', status: 'aprovado' }),
    )
    await conferenciaAcoes.cancelarPedido(7, formulario({ motivo: 'suspeita de fraude', pontos: '10' }))
    expect(d.chamadas).toEqual([
      { area: 'equipe', servico: conferencia.confirmarTodos, entrada: { ids: [7, 9] } },
      {
        area: 'equipe',
        servico: conferencia.devolverTodos,
        entrada: { ids: [7, 9], texto: 'O CEP não bate com a cidade.' },
      },
      { area: 'equipe', servico: conferencia.cancelar, entrada: { id: 7, motivo: 'suspeita de fraude' } },
    ])
    expect(d.revalidatePath.mock.calls).toEqual([
      ['/admin/conferencia'],
      ['/admin/conferencia'],
      ['/admin/conferencia'],
    ])
  })

  test('ids que não são lista vão como vieram, para o Zod do serviço recusar', async () => {
    await conferenciaAcoes.confirmarGrupo({ ids: [7], p_user_id: 'x' })
    expect(d.chamadas).toEqual([
      { area: 'equipe', servico: conferencia.confirmarTodos, entrada: { ids: { ids: [7], p_user_id: 'x' } } },
    ])
  })

  test('falha: não relê', async () => {
    d.estado.resposta = { ok: false, erro: 'conflito_interesse', mensagem: 'Conflito' }
    await conferenciaAcoes.confirmarGrupo([7])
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

  test('brindes_especificacao: a descrição vai quando a tela manda, mesmo vazia (tira); e a página pública é relida', async () => {
    await gestaoAcoes.editarPremio('3', formulario({ descricao: '01 FD Baly Limão\n+ 01 Energito' }))
    await gestaoAcoes.editarPremio('3', formulario({ descricao: '' }))
    await gestaoAcoes.editarPremio('3', formulario({ nome: 'Só o nome' }))
    expect(d.chamadas.map((c) => c.entrada)).toEqual([
      { id: 3, descricao: '01 FD Baly Limão\n+ 01 Energito' },
      { id: 3, descricao: '' },
      { id: 3, nome: 'Só o nome' },
    ])
    expect(d.revalidatePath).toHaveBeenCalledWith('/premios')
  })

  test('brindes_especificacao: foto do brinde campo a campo (id e upload_id), com os serviços do núcleo', async () => {
    d.estado.resposta = {
      ok: true,
      dados: { upload_id: 'u-1', url_upload: 'https://x.supabase.co/storage/v1/object/upload/sign/p?token=eyJ' },
    }
    const pedido = await gestaoAcoes.pedirUploadImagemPremio('9')
    await gestaoAcoes.processarImagemPremio({ upload_id: 'x', path: '9/a.jpg' })
    await gestaoAcoes.processarImagemPremio('1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed')
    await gestaoAcoes.removerImagemPremio(9)
    expect(d.chamadas).toEqual([
      { area: 'equipe', servico: d.premios.pedirUploadImagem, entrada: { id: 9 } },
      { area: 'equipe', servico: d.premios.processarImagem, entrada: { upload_id: '' } },
      {
        area: 'equipe',
        servico: d.premios.processarImagem,
        entrada: { upload_id: '1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed' },
      },
      { area: 'equipe', servico: d.premios.removerImagem, entrada: { id: 9 } },
    ])
    // A URL de upload assinada volta ao navegador (é para o PUT), como no cupom.
    expect(pedido).toMatchObject({ ok: true, dados: { upload_id: 'u-1' } })
  })

  test('brindes_especificacao: canal de atendimento só com o texto (ou nulo); relê o site inteiro', async () => {
    await atendimentoAcoes.definirCanalAtendimento(' https://wa.me/55 ')
    await atendimentoAcoes.definirCanalAtendimento(null)
    await atendimentoAcoes.definirCanalAtendimento({ url: 'javascript:alert(1)' })
    expect(d.chamadas).toEqual([
      { area: 'equipe', servico: admin.canalAtendimento, entrada: { url: ' https://wa.me/55 ' } },
      { area: 'equipe', servico: admin.canalAtendimento, entrada: { url: null } },
      { area: 'equipe', servico: admin.canalAtendimento, entrada: { url: '' } },
    ])
    expect(d.revalidatePath).toHaveBeenCalledWith('/', 'layout')
  })
})

describe('CPFs impedidos (S-09, só o administrador)', () => {
  test('adicionar: só os dígitos do CPF e o motivo; o CPF nunca volta', async () => {
    d.estado.resposta = { ok: true, dados: { id: 9, ja_cadastrado: true } }
    const r = await impedidosAcoes.adicionarImpedido(
      formulario({ cpf: '529.982.247-25', motivo: 'Funcionário da Promotora', adm: 'true' }),
    )
    expect(ultima()).toEqual({
      area: 'equipe',
      servico: admin.impedidoAdicionar,
      entrada: { cpf: '52998224725', motivo: 'Funcionário da Promotora' },
    })
    expect(r).toEqual({ ok: true, dados: { id: 9, ja_cadastrado: true } })
    expect(d.revalidatePath).toHaveBeenCalledWith('/admin/impedidos')
  })

  test('remover: só o id', async () => {
    await impedidosAcoes.removerImpedido('9')
    expect(ultima()).toEqual({ area: 'equipe', servico: admin.impedidoRemover, entrada: { id: 9 } })
  })

  test('recusa (sem adm): não relê e devolve o erro como veio', async () => {
    d.estado.resposta = { ok: false, erro: 'sem_permissao', mensagem: 'Seu acesso não permite esta ação.' }
    const r = await impedidosAcoes.removerImpedido(9)
    expect(d.revalidatePath).not.toHaveBeenCalled()
    expect(r).toEqual({ ok: false, erro: 'sem_permissao', mensagem: 'Seu acesso não permite esta ação.' })
  })
})

describe('faixas (S-09): ativar devolve os retroativos', () => {
  test('a resposta passa como veio (concedidos e restantes)', async () => {
    d.estado.resposta = { ok: true, dados: { id: 3, ativo: true, retroativos: { concedidos: 12, restantes: 3 } } }
    const r = await gestaoAcoes.ativarPremio(3, true)
    expect(ultima()?.servico).toBe(premios.ativar)
    expect(r).toEqual({ ok: true, dados: { id: 3, ativo: true, retroativos: { concedidos: 12, restantes: 3 } } })
  })

  test.each([
    ['apagar', () => gestaoAcoes.apagarPremio(3)],
    ['desativar', () => gestaoAcoes.ativarPremio(3, false)],
    ['editar', () => gestaoAcoes.editarPremio(3, formulario({ faixa_pontos: '200' }))],
  ])('faixa_com_brindes ao %s: o texto do serviço volta como veio, e nada é revalidado', async (_, acao) => {
    const recusa = { ok: false, erro: 'faixa_com_brindes', mensagem: 'Texto do serviço sobre a faixa com brindes.' }
    d.estado.resposta = recusa
    expect(await acao()).toEqual(recusa)
    expect(d.revalidatePath).not.toHaveBeenCalled()
  })
})

describe('produtos participantes (G1 a G3, aba do catálogo)', () => {
  test('mudar pontos: só o SKU e os pontos do formulário; nada mais do cliente passa', async () => {
    await gestaoAcoes.mudarPontosDoProduto('trad_473', formulario({ pontos: '3', sku: 'outro', p_actor: 'x' }))
    expect(ultima()).toEqual({
      area: 'equipe',
      servico: produtosEquipe.pontos,
      entrada: { sku: 'trad_473', pontos: 3 },
    })
    expect(d.revalidatePath).toHaveBeenCalledWith('/admin/catalogo')
  })

  test('ativar e desativar: o serviço certo pelo booleano fechado (qualquer outra coisa desativa)', async () => {
    await gestaoAcoes.ativarProduto('trad_473', true)
    await gestaoAcoes.ativarProduto('trad_473', 'true')
    expect(d.chamadas.map((c) => c.servico)).toEqual([produtosEquipe.ativar, produtosEquipe.desativar])
    expect(d.chamadas.map((c) => c.entrada)).toEqual([{ sku: 'trad_473' }, { sku: 'trad_473' }])
  })

  test('histórico: só o SKU (texto); objeto vira vazio e o Zod recusa', async () => {
    await gestaoAcoes.historicoDoProduto('trad_473')
    await gestaoAcoes.historicoDoProduto({ sku: 'x' })
    expect(d.chamadas.map((c) => c.entrada)).toEqual([{ sku: 'trad_473' }, { sku: '' }])
  })

  test('recusa: devolvida como veio, sem revalidar', async () => {
    d.estado.resposta = { ok: false, erro: 'sem_permissao', mensagem: 'Seu acesso não permite esta ação.' }
    const r = await gestaoAcoes.mudarPontosDoProduto('trad_473', formulario({ pontos: '2' }))
    expect(r).toEqual({ ok: false, erro: 'sem_permissao', mensagem: 'Seu acesso não permite esta ação.' })
    expect(d.revalidatePath).not.toHaveBeenCalled()
  })
})

describe('alertas (U3)', () => {
  test('marcar como visto: só o id (inteiro); quem marcou é o servidor que diz', async () => {
    d.estado.resposta = { ok: true, dados: { id: 5, visto_em: '2026-11-04T12:00:00.000Z' } }
    await gestaoAcoes.marcarAlertaVisto('5')
    expect(ultima()).toEqual({ area: 'equipe', servico: alertaVisto, entrada: { id: 5 } })
    expect(d.revalidatePath).toHaveBeenCalledWith('/admin/auditoria')
  })
})

describe('atendimento LGPD pela gestão (S-10)', () => {
  test('liberar e excluir: só o protocolo (nada de user_id, status ou e-mail do cliente); relê a lista e o pedido', async () => {
    d.estado.resposta = {
      ok: true,
      dados: { protocolo: 'LGPD-000123', disponivel_ate: '2026-11-20T15:00:00.000Z', repetido: false },
    }
    await lgpdAcoes.liberarLgpd('LGPD-000123')
    d.estado.resposta = {
      ok: true,
      dados: { protocolo: 'LGPD-000124', repetido: false, cancelados: 1, login_encerrado: true, email_enviado: true },
    }
    await lgpdAcoes.excluirLgpd('LGPD-000124')
    expect(d.chamadas).toEqual([
      { area: 'equipe', servico: admin.lgpdLiberar, entrada: { protocolo: 'LGPD-000123' } },
      { area: 'equipe', servico: admin.lgpdExcluir, entrada: { protocolo: 'LGPD-000124' } },
    ])
    expect(d.revalidatePath.mock.calls).toEqual([
      ['/admin/lgpd'],
      ['/admin/lgpd/LGPD-000123'],
      ['/admin/lgpd'],
      ['/admin/lgpd/LGPD-000124'],
    ])
  })

  test('responder: o protocolo e o motivo do formulário; texto livre e ator do cliente não passam', async () => {
    d.estado.resposta = { ok: true, dados: { protocolo: 'LGPD-000124', motivo: 'obrigacao_legal' } }
    await lgpdAcoes.responderLgpd(
      'LGPD-000124',
      formulario({ motivo: 'obrigacao_legal', texto: 'Explicação livre', p_actor: 'outra-pessoa' }),
    )
    expect(ultima()).toEqual({
      area: 'equipe',
      servico: admin.lgpdResponder,
      entrada: { protocolo: 'LGPD-000124', motivo: 'obrigacao_legal' },
    })
    expect(d.revalidatePath.mock.calls).toEqual([['/admin/lgpd'], ['/admin/lgpd/LGPD-000124']])
  })

  test('protocolo que não é texto (objeto do cliente) vira vazio, para o Zod do serviço recusar', async () => {
    d.estado.resposta = { ok: false, erro: 'entrada_invalida', mensagem: 'Confira os campos.' }
    await lgpdAcoes.excluirLgpd({ protocolo: 'LGPD-000124', user_id: 'x' })
    await lgpdAcoes.responderLgpd(42, new FormData())
    expect(d.chamadas.map((c) => c.entrada)).toEqual([{ protocolo: '' }, { protocolo: '', motivo: '' }])
  })

  test('recusa porque o pedido mudou (trava nova, outra pessoa atendeu): relê o pedido e devolve o erro como veio', async () => {
    // A tela tinha "Excluir os dados" sem trava; o titular mandou um cupom depois: a página volta com a trava.
    d.estado.resposta = { ok: false, erro: 'cupom_na_fila', mensagem: 'Há cupons na fila.' }
    expect(await lgpdAcoes.excluirLgpd('LGPD-000124')).toEqual(d.estado.resposta)
    for (const erro of ['exclusao_conta_sinalizada', 'acesso_lgpd_pendente', 'brinde_a_caminho']) {
      d.estado.resposta = { ok: false, erro, mensagem: 'Recusado.' }
      await lgpdAcoes.excluirLgpd('LGPD-000124')
    }
    // Outra pessoa da gestão já atendeu ou respondeu; o titular já foi excluído.
    d.estado.resposta = { ok: false, erro: 'pedido_lgpd_nao_pendente', mensagem: 'Já atendido.' }
    await lgpdAcoes.responderLgpd('LGPD-000124', formulario({ motivo: 'obrigacao_legal' }))
    d.estado.resposta = { ok: false, erro: 'titular_excluido', mensagem: 'Já excluído.' }
    await lgpdAcoes.liberarLgpd('LGPD-000123')
    expect(d.revalidatePath.mock.calls).toEqual([
      ...Array.from({ length: 4 }, () => [['/admin/lgpd'], ['/admin/lgpd/LGPD-000124']]).flat(),
      ['/admin/lgpd'],
      ['/admin/lgpd/LGPD-000124'],
      ['/admin/lgpd'],
      ['/admin/lgpd/LGPD-000123'],
    ])
  })

  test('recusa que não muda o pedido (entrada, não encontrado, falha interna): não relê', async () => {
    for (const erro of ['entrada_invalida', 'pedido_lgpd_nao_encontrado', 'erro_interno', 'sem_permissao']) {
      d.estado.resposta = { ok: false, erro, mensagem: 'Recusado.' }
      await lgpdAcoes.liberarLgpd('LGPD-000123')
      await lgpdAcoes.excluirLgpd('LGPD-000124')
      await lgpdAcoes.responderLgpd('LGPD-000124', formulario({ motivo: 'obrigacao_legal' }))
    }
    expect(d.revalidatePath).not.toHaveBeenCalled()
  })

  test('recusa que muda o pedido com protocolo fora do formato: não entra no caminho relido', async () => {
    d.estado.resposta = { ok: false, erro: 'pedido_lgpd_nao_pendente', mensagem: 'Já atendido.' }
    await lgpdAcoes.liberarLgpd('LGPD-1/../x')
    await lgpdAcoes.responderLgpd({ protocolo: 'LGPD-000124' }, formulario({ motivo: 'obrigacao_legal' }))
    expect(d.revalidatePath).not.toHaveBeenCalled()
  })

  test('login não encerrado: os dados já saíram, então relê (o pedido volta com "Encerrar o acesso")', async () => {
    d.estado.resposta = { ok: false, erro: 'login_nao_encerrado', mensagem: 'Tente de novo.' }
    expect(await lgpdAcoes.excluirLgpd('LGPD-000124')).toEqual(d.estado.resposta)
    expect(d.revalidatePath.mock.calls).toEqual([['/admin/lgpd'], ['/admin/lgpd/LGPD-000124']])
    // Protocolo fora do formato não entra no caminho relido.
    d.revalidatePath.mockClear()
    await lgpdAcoes.excluirLgpd('LGPD-1/../x')
    expect(d.revalidatePath).not.toHaveBeenCalled()
  })

  test('sessão e tokens nunca voltam ao cliente', async () => {
    d.estado.resposta = {
      ok: true,
      dados: { protocolo: 'LGPD-000123', disponivel_ate: 'x', repetido: true, sessao: { access_token: 'eyJ' } },
    }
    const r = await lgpdAcoes.liberarLgpd('LGPD-000123')
    expect(JSON.stringify(r)).not.toContain('sessao')
  })
})
