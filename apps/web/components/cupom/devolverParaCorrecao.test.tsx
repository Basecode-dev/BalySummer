import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactElement } from 'react'
import { describe, expect, test, vi } from 'vitest'
import type { ItemHistoricoCupom } from '@baly/core/leituras/esquemas'
import type { SaidaVer } from '@baly/core/moderacao/esquemas'

/**
 * S-14 (devolver para correção, 25/11), renderizado como o servidor manda ao navegador, com as leituras, as Server
 * Actions e o roteador dublados (nada é chamado ao renderizar). Quem pode devolver e corrigir não se testa aqui: os
 * serviços (`moderacao.devolver`, `moderacao.devolverRecusado`, `cupom.corrigir`) e as funções do banco conferem tudo
 * de novo (pgTAP `046_devolver_para_correcao`).
 */
const leituras = vi.hoisted(() => ({ cupom: vi.fn(), catalogo: vi.fn(), regras: vi.fn() }))
vi.mock('next/server', () => ({ connection: () => Promise.resolve() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }),
  notFound: () => {
    throw new Error('404')
  },
}))
vi.mock('@/lib/dados/participante', () => ({
  lerCupom: leituras.cupom,
  lerCatalogo: leituras.catalogo,
  lerRegras: leituras.regras,
}))
vi.mock('@/lib/servicos', () => ({ lerNonce: () => Promise.resolve(undefined), origemDoSupabase: () => null }))
vi.mock('@/lib/acoes/cupom', () => ({ corrigirCupomAcao: vi.fn(), maisCuponsAcao: vi.fn() }))
vi.mock('@/lib/acoes/moderacao', () => ({ decidir: vi.fn(), devolver: vi.fn(), proximo: vi.fn() }))
vi.mock('@/components/seguranca/Turnstile', () => ({
  Turnstile: ({ acao }: { readonly acao: string }) => <div data-turnstile={acao} />,
}))
vi.mock('@/components/moderacao/FotoCupom', () => ({ FotoCupom: () => <div data-foto="cupom" /> }))
vi.mock('@/components/moderacao/FichaParticipante', () => ({ FichaParticipante: () => null }))

const { ListaDeNotas } = await import('../app/ListaDeNotas.tsx')
const { default: CorrigirCupom } = await import('../../app/app/cupom/corrigir/[protocolo]/page.tsx')
const { CupomAberto } = await import('../moderacao/CupomAberto.tsx')

const CHAVE = '35261012ABC34501DE356500100000012310000000141'

function nota(extra: Partial<ItemHistoricoCupom> = {}): ItemHistoricoCupom {
  return {
    id: 9,
    protocolo: 'C-9',
    loja: 'Mercado Sintético',
    cnpj: '12.345.678/0001-90',
    uf: 'SP',
    emissao: '11/2026',
    enviado_em: '2026-11-20T13:00:00.000Z',
    status: 'devolvido',
    pontos: 0,
    corrigido: false,
    qtd_total: 2,
    itens: [{ sku: 'trad', nome: 'Baly Tradicional', embalagem: '473 ml', qtd: 2, qtd_aprovada: null }],
    chave: CHAVE,
    motivo: null,
    pode_reenviar: false,
    prazo_ate: null,
    devolucao: { motivo: 'itens', texto: 'Os itens não conferem com o cupom.', ate: '2027-03-01T02:59:59.000Z' },
    pode_corrigir: true,
    ver_mais: false,
    ...extra,
  }
}

describe('histórico do participante: o cupom devolvido', () => {
  test('mostra o estado, o motivo, o prazo e "Corrigir cupom" pelo protocolo', () => {
    const html = renderToStaticMarkup(<ListaDeNotas iniciais={[nota()]} cursorInicial={null} />)
    expect(html).toContain('Devolvido para correção')
    expect(html).toContain('Os itens não conferem com o cupom.')
    expect(html).toContain('Corrija até 28/02/2027.')
    expect(html).toContain('href="/app/cupom/corrigir/C-9"')
    expect(html).toContain('Corrigir cupom')
    expect(html).not.toContain(CHAVE)
  })

  test('depois do prazo: sem o botão, com o aviso do fim do cadastro', () => {
    const html = renderToStaticMarkup(<ListaDeNotas iniciais={[nota({ pode_corrigir: false })]} cursorInicial={null} />)
    expect(html).not.toContain('Corrigir cupom')
    expect(html).toContain('O prazo para corrigir terminou com o fim do cadastro.')
  })

  test('em análise ou recusado: nada de devolução', () => {
    const html = renderToStaticMarkup(
      <ListaDeNotas
        iniciais={[nota({ status: 'em_analise', devolucao: null, pode_corrigir: false })]}
        cursorInicial={null}
      />,
    )
    expect(html).not.toContain('Corrigir cupom')
    expect(html).not.toContain('devolveu')
  })
})

describe('/app/cupom/corrigir/[protocolo]', () => {
  const CATALOGO = {
    ok: true,
    dados: [
      { sku: 'trad', nome: 'Baly Tradicional', embalagem: '473 ml', pontos: 1, ordem: 1 },
      { sku: 'trad2', nome: 'Baly Tradicional', embalagem: '2 L', pontos: 3, ordem: 2 },
    ],
  }

  async function pagina(cupom: unknown, protocolo = 'C-9'): Promise<string> {
    leituras.cupom.mockResolvedValueOnce(cupom)
    leituras.catalogo.mockResolvedValueOnce(CATALOGO)
    leituras.regras.mockResolvedValueOnce({ ok: true, dados: { foto_max_bytes: 3_000_000 } })
    return renderToStaticMarkup((await CorrigirCupom({ params: Promise.resolve({ protocolo }) })) as ReactElement)
  }

  test('devolvido: o motivo, o prazo, os produtos com as quantidades enviadas e a foto nova opcional', async () => {
    const html = await pagina({ ok: true, dados: nota() })
    expect(html).toContain('Os itens não conferem com o cupom.')
    expect(html).toContain('até 28/02/2027')
    expect(html).toContain('Foto nova')
    expect(html).toContain('(opcional)')
    expect(html).toContain('Enviar correção')
    expect(html).toMatch(/<output aria-live="polite">2<\/output>/)
    expect(html).toContain('Total: <b')
  })

  test('em análise (já corrigido) ou fora do prazo: só o aviso', async () => {
    expect(
      await pagina({ ok: true, dados: nota({ status: 'em_analise', devolucao: null, pode_corrigir: false }) }),
    ).toContain('Este cupom está em análise.')
    expect(await pagina({ ok: true, dados: nota({ pode_corrigir: false }) })).toContain(
      'O prazo para corrigir terminou com o fim do cadastro.',
    )
    expect(
      await pagina({ ok: true, dados: nota({ status: 'aprovado', devolucao: null, pode_corrigir: false }) }),
    ).toContain('Este cupom não está aguardando correção.')
  })

  test('produto do envio que saiu do catálogo: fora da correção, com o aviso', async () => {
    const html = await pagina({
      ok: true,
      dados: nota({
        itens: [
          { sku: 'trad', nome: 'Baly Tradicional', embalagem: '473 ml', qtd: 2, qtd_aprovada: null },
          { sku: 'kids', nome: 'Baly Kids', embalagem: '200 ml', qtd: 3, qtd_aprovada: null },
        ],
      }),
    })
    expect(html).toContain('Não participa mais da campanha e ficou fora da correção: 3× Baly Kids 200 ml.')
    expect(html).toContain('Enviar correção')
  })

  test('protocolo fora do formato → 404, sem ler nada', async () => {
    leituras.cupom.mockClear()
    await expect(CorrigirCupom({ params: Promise.resolve({ protocolo: 'abc' }) })).rejects.toThrow('404')
    expect(leituras.cupom).not.toHaveBeenCalled()
  })
})

describe('painel: o cupom aberto', () => {
  const CUPOM: Omit<SaidaVer, 'sinais'> = {
    id: 123,
    protocolo: 'C-123',
    enviado_em: '2026-11-20T13:00:00.000Z',
    emissao: '11/2026',
    chave: CHAVE,
    modelo: 'nfce',
    reenvio_de: null,
    participante: {
      nome: 'Carlos M.',
      cpf: '***.982.247-**',
      uf: 'SP',
      conta_dias: 12,
      email_confirmado_dias: 12,
      cupons_aprovados: 3,
    },
    loja: { cnpj: '12.ABC.345/01DE-35', nome: null, cidade: null, uf: 'SP' },
    risco: 10,
    reservado_ate: '2099-01-01T00:00:00.000Z',
    itens: [
      {
        sku: 'trad2',
        nome: 'Baly Tradicional',
        embalagem: '2 L',
        qtd: 3,
        pontos_unit: 3,
        pontos: 9,
        acima_limite: false,
      },
    ],
    pontos_declarados: 9,
    teto: null,
    fotos: [{ foto_id: 'cccccccc-0000-4000-8000-000000000003', ordem: 1 }],
    pagina: { obrigatoria: false, url: null },
    correcao: null,
  }

  function aberto(cupom: Omit<SaidaVer, 'sinais'>): string {
    return renderToStaticMarkup(
      <CupomAberto cupom={cupom} sinais={[]} motivos={[]} periodo={null} sinalDoFiltro="" ordem="risco" />,
    )
  }

  test('"Devolver para correção" fica ao lado das decisões, desligado até a foto ser vista', () => {
    const html = aberto(CUPOM)
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Devolver para correção<\/button>/)
    // A janela fica fechada até o clique: os motivos não vão no HTML.
    expect(html).not.toContain('Devolver ao participante')
  })

  test('corrigido pelo participante: o aviso com o motivo, os itens e os pontos de antes; não devolve de novo', () => {
    const html = aberto({
      ...CUPOM,
      correcao: {
        motivo: 'itens',
        devolvido_em: '2026-11-24T13:00:00.000Z',
        corrigido_em: '2026-11-25T14:30:00.000Z',
        pontos_antes: 2,
        foto_nova: true,
        itens_antes: [{ sku: 'trad', nome: 'Baly Tradicional', embalagem: '473 ml', qtd: 2 }],
      },
    })
    expect(html).toContain('Corrigido pelo participante')
    expect(html).toContain('Os itens não conferem com o cupom.')
    expect(html).toContain('com foto nova')
    expect(html).toContain('2× Baly Tradicional 473 ml')
    expect(html).toContain('2 pts')
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Devolver para correção<\/button>/)
  })
})
