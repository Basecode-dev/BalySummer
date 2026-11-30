import { renderToStaticMarkup } from 'react-dom/server'
import { isValidElement } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { saidaCupomDoParticipante } from '@baly/core/leituras/esquemas'
import type { ItemHistoricoCupom, SaidaCupomDoParticipante } from '@baly/core/leituras/esquemas'
import { cx } from './colega.ts'

/**
 * S-23 (P-347, P-348): o "Ver mais" do aviso de recusa no sino e da linha do cupom recusado no Histórico, e a tela do
 * cupom do participante, renderizados como o servidor manda ao navegador, com as leituras, as Server Actions e o
 * roteador dublados (nada é chamado ao renderizar). O `next/link` vira um `<a>` que mostra o `prefetch`: a tela assina
 * a URL da foto e conta no limite, então nenhum link para ela é pedido por prefetch. Quem pode ver o cupom não se testa
 * aqui: o serviço (`leituras.cupom`) e a função do banco (`receipt_for_owner`, pgTAP 055) conferem tudo.
 */
const leituras = vi.hoisted(() => ({ cupom: vi.fn(), regras: vi.fn() }))
vi.mock('next/server', () => ({ connection: () => Promise.resolve() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }),
  usePathname: () => '/app/historico',
  notFound: () => {
    throw new Error('404')
  },
}))
vi.mock('next/link', () => ({
  default: ({
    href,
    prefetch,
    className,
    children,
  }: {
    readonly href: string
    readonly prefetch?: boolean | null
    readonly className?: string
    readonly children?: ReactNode
  }) => (
    <a href={href} className={className} data-prefetch={String(prefetch)}>
      {children}
    </a>
  ),
}))
vi.mock('@/lib/dados/participante', () => ({ lerCupomDoParticipante: leituras.cupom, lerRegras: leituras.regras }))
vi.mock('@/lib/acoes/avisos', () => ({ listarAvisosAcao: vi.fn(), marcarLidasAcao: vi.fn() }))
vi.mock('@/lib/acoes/cupom', () => ({ maisCuponsAcao: vi.fn() }))

const { ItemDoAviso } = await import('./Sino.tsx')
const { ListaDeNotas } = await import('./ListaDeNotas.tsx')
const { destinoAtivo } = await import('./Navegacao.tsx')
const { default: CupomDoParticipante } = await import('../../app/app/historico/cupom/[protocolo]/page.tsx')

const TELA = 'href="/app/historico/cupom/C-12"'
const CHAVE = '35261012ABC34501DE356500100000012310000000141'

/** Os elementos da árvore que um componente sem estado devolve (sem renderizar os componentes de dentro). */
function elementos(no: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(no)) return no.flatMap((filho: ReactNode) => elementos(filho))
  if (!isValidElement<Record<string, unknown>>(no)) return []
  return [no, ...elementos(no.props.children as ReactNode)]
}

const ehFuncao = (valor: unknown): valor is () => void => typeof valor === 'function'

// ── Sino ──────────────────────────────────────────────────────────────────────────────────────────────────────────

type AvisoDoSino = Parameters<typeof ItemDoAviso>[0]['aviso']

function aviso(extra: Partial<AvisoDoSino> = {}): AvisoDoSino {
  return {
    id: 7,
    tipo: 'cupom_reprovado',
    titulo: 'Cupom reprovado',
    texto: 'O cupom C-12 não foi aprovado na análise.',
    lida: false,
    em: '2026-11-27T13:00:00.000Z',
    link: null,
    cupom: 'C-12',
    ...extra,
  }
}

describe('sino: o aviso de recusa com o cupom', () => {
  test('"Ver mais" é um link interno para a tela do cupom: na mesma aba e sem prefetch', () => {
    const html = renderToStaticMarkup(<ItemDoAviso aviso={aviso()} aoNavegar={vi.fn()} />)
    expect(html).toContain('O cupom C-12 não foi aprovado na análise.')
    expect(html).toContain(`<a ${TELA} data-prefetch="false">Ver mais</a>`)
    expect(html).not.toContain('target="_blank"')
    expect(html).not.toContain('Acompanhar entrega')
  })

  test('navegar pelo "Ver mais" fecha a janela (a moldura do /app não remonta entre as páginas)', () => {
    const aoNavegar = vi.fn()
    const link = elementos(ItemDoAviso({ aviso: aviso(), aoNavegar })).find(
      (e) => e.props.href === '/app/historico/cupom/C-12',
    )
    expect(link?.props.prefetch).toBe(false)
    expect(aoNavegar).not.toHaveBeenCalled()
    const clicar = link?.props.onClick
    if (!ehFuncao(clicar)) throw new Error('o "Ver mais" não fecha a janela')
    clicar()
    expect(aoNavegar).toHaveBeenCalledOnce()
  })

  test('sem cupom (outro aviso, ou o banco antes do aplicar): sem "Ver mais"', () => {
    const html = renderToStaticMarkup(
      <ItemDoAviso aviso={aviso({ tipo: 'cupom_aprovado', cupom: null })} aoNavegar={vi.fn()} />,
    )
    expect(html).not.toContain('Ver mais')
    expect(html).not.toContain('/app/historico/cupom/')
  })

  test('o "Acompanhar entrega" do rastreio continua igual: externo, em outra aba, com o domínio', () => {
    const html = renderToStaticMarkup(
      <ItemDoAviso
        aviso={aviso({ tipo: 'resgate_status', cupom: null, link: 'https://rastreamento.correios.com.br/app/x' })}
        aoNavegar={vi.fn()}
      />,
    )
    expect(html).toContain(
      `<p class="${cx('peq')}"><a href="https://rastreamento.correios.com.br/app/x" target="_blank" rel="noopener noreferrer">Acompanhar entrega</a> <span class="${cx('mini suave')}">(rastreamento.correios.com.br)</span></p>`,
    )
    expect(html).not.toContain('Ver mais')
  })
})

// ── Histórico ─────────────────────────────────────────────────────────────────────────────────────────────────────

function nota(extra: Partial<ItemHistoricoCupom> = {}): ItemHistoricoCupom {
  return {
    id: 12,
    protocolo: 'C-12',
    loja: 'Mercado Sintético',
    cnpj: '12.345.678/0001-90',
    uf: 'SP',
    emissao: '11/2026',
    enviado_em: '2026-11-20T13:00:00.000Z',
    status: 'reprovado',
    pontos: 0,
    corrigido: false,
    qtd_total: 3,
    itens: [{ sku: 'trad2', nome: 'Baly Tradicional', embalagem: '2 L', qtd: 3, qtd_aprovada: null }],
    chave: CHAVE,
    motivo: 'Foto ilegível: envie uma nova foto',
    pode_reenviar: false,
    prazo_ate: null,
    devolucao: null,
    pode_corrigir: false,
    ver_mais: true,
    ...extra,
  }
}

function lista(...notas: ItemHistoricoCupom[]): string {
  return renderToStaticMarkup(<ListaDeNotas iniciais={notas} cursorInicial={null} />)
}

describe('histórico: a linha do cupom recusado', () => {
  test('ganha "Ver mais" para a tela do cupom, sem prefetch; o motivo continua fora da lista', () => {
    const html = lista(nota())
    expect(html).toContain('Recusado')
    expect(html).toContain(
      `<a ${TELA} class="${cx('botao botao--contorno botao--peq')}" data-prefetch="false">Ver mais</a>`,
    )
    expect(html).not.toContain('Foto ilegível')
    expect(html).not.toContain('Enviar nova foto')
  })

  test('com reenvio: "Enviar nova foto" como antes, e o "Ver mais"', () => {
    const html = lista(nota({ pode_reenviar: true }))
    expect(html).toContain('href="/app/cupom/reenviar/C-12"')
    expect(html).toContain('Enviar nova foto')
    expect(html).toContain(TELA)
  })

  test('antes do aplicar (o banco não marca o "Ver mais"): a linha fica como hoje, sem o link', () => {
    const html = lista(
      nota({ ver_mais: false }),
      nota({ id: 13, protocolo: 'C-13', pode_reenviar: true, ver_mais: false }),
    )
    expect(html).toContain('Recusado')
    expect(html).toContain('href="/app/cupom/reenviar/C-13"')
    expect(html).not.toContain('/app/historico/cupom/')
    expect(html).not.toContain('Ver mais')
  })

  test('só o recusado tem o link (em análise, validado, devolvido e estornado, não)', () => {
    const html = lista(
      nota({ id: 1, protocolo: 'C-1', status: 'em_analise', motivo: null, pontos: 9 }),
      nota({ id: 2, protocolo: 'C-2', status: 'aprovado', motivo: null, pontos: 9 }),
      nota({
        id: 3,
        protocolo: 'C-3',
        status: 'devolvido',
        motivo: null,
        devolucao: { motivo: 'itens', texto: 'Os itens não conferem com o cupom.', ate: '2027-03-01T02:59:59.000Z' },
        pode_corrigir: true,
      }),
      nota({ id: 4, protocolo: 'C-4', status: 'estornado', motivo: null }),
    )
    expect(html).not.toContain('/app/historico/cupom/')
    expect(html).not.toContain('Ver mais')
  })
})

describe('navegação', () => {
  test('a tela do cupom acende "Histórico", não "Cupom"', () => {
    expect(destinoAtivo('/app/historico/cupom/C-12', '/app/historico')).toBe(true)
    expect(destinoAtivo('/app/historico/cupom/C-12', '/app/cupom')).toBe(false)
  })
})

// ── A tela do cupom ───────────────────────────────────────────────────────────────────────────────────────────────

const FOTO = 'https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/sign/cupons/u/f.jpg?token=sintetico'

function cupom(extra: Partial<SaidaCupomDoParticipante> = {}): SaidaCupomDoParticipante {
  return saidaCupomDoParticipante.parse({
    id: 12,
    protocolo: 'C-12',
    status: 'reprovado',
    loja: 'Mercado Sintético',
    cnpj: '12.345.678/0001-90',
    uf: 'SP',
    emissao: '11/2026',
    serie: '001',
    numero: '000000123',
    enviado_em: '2026-11-20T13:00:00.000Z',
    decidido_em: '2026-11-21T15:30:00.000Z',
    pontos: 0,
    pontos_declarados: 9,
    pontos_aprovados: null,
    pontos_creditados: null,
    corrigido: false,
    itens: [{ sku: 'trad2', nome: 'Baly Tradicional', embalagem: '2 L', qtd: 3, qtd_aprovada: null, pontos: 9 }],
    motivo: 'O cupom não foi aprovado na análise.',
    devolucao: null,
    pode_reenviar: false,
    pode_corrigir: false,
    correcao_equipe: null,
    foto_url: FOTO,
    ...extra,
  })
}

async function pagina(
  resposta: unknown,
  { protocolo = 'C-12', suporte = null }: { readonly protocolo?: string; readonly suporte?: string | null } = {},
): Promise<string> {
  leituras.cupom.mockResolvedValueOnce(resposta)
  leituras.regras.mockResolvedValueOnce({ ok: true, dados: { suporte_url: suporte, max_pontos_cpf: 200 } })
  return renderToStaticMarkup((await CupomDoParticipante({ params: Promise.resolve({ protocolo }) })) as ReactElement)
}

const status = (classe: string, rotulo: string) => `<span class="${cx('status', classe)}">${rotulo}</span>`

beforeEach(() => {
  leituras.cupom.mockReset()
  leituras.regras.mockReset()
})

describe('/app/historico/cupom/[protocolo]', () => {
  test('recusado: protocolo e situação, a nota e as datas, os itens e os pontos, o texto do aviso e a foto', async () => {
    const html = await pagina({ ok: true, dados: cupom() })
    expect(leituras.cupom).toHaveBeenCalledExactlyOnceWith('C-12')
    expect(html).toContain('<h1>Cupom C-12</h1>')
    expect(html).toContain(status('status--erro', 'Recusado'))
    for (const texto of ['Mercado Sintético', '12.345.678/0001-90', '11/2026', 'Série 001 · Nº 000000123']) {
      expect(html).toContain(texto)
    }
    expect(html).toContain('<dt>Enviado em</dt><dd>20/11/2026 às 10:00</dd>')
    expect(html).toContain('<dt>Analisado em</dt><dd>21/11/2026 às 12:30</dd>')
    expect(html).toContain('3×')
    expect(html).toContain('Baly Tradicional 2 L')
    expect(html).toContain('<dt>Pontos declarados</dt><dd>9 pts</dd>')
    expect(html).toContain('O cupom não foi aprovado na análise.')
    // A URL de 60 s só no `src`, sem mandar o endereço da página ao Storage.
    const img = /<img[^>]*>/.exec(html)?.[0] ?? ''
    expect(img).toContain(`src="${FOTO}"`)
    expect(img).toMatch(/referrerpolicy="no-referrer"/i)
    expect(img).toContain('alt="Foto do cupom C-12"')
    expect(html).toContain('<a href="/app/historico" class="' + cx('botao botao--contorno') + '"')
    expect(html).toContain('Voltar ao histórico')
    expect(html).not.toContain('Enviar nova foto')
    expect(html).not.toContain('Corrigir cupom')
    expect(html).not.toContain('Falar com a Baly')
  })

  test('recusado com reenvio e com atendimento: "Enviar nova foto" e o atendimento com o protocolo', async () => {
    const html = await pagina(
      { ok: true, dados: cupom({ pode_reenviar: true }) },
      { suporte: 'https://wa.me/554800000000' },
    )
    expect(html).toContain('href="/app/cupom/reenviar/C-12"')
    expect(html).toContain('Enviar nova foto')
    expect(html).toContain('Dúvidas sobre a análise? Fale com o atendimento informando o protocolo C-12.')
    expect(html).toContain('href="https://wa.me/554800000000?text=Protocolo+C-12"')
    expect(html).toContain('Falar com a Baly')
  })

  test('recusado sem texto, sem atendimento e sem reenvio: nenhum aviso vazio', async () => {
    const html = await pagina({ ok: true, dados: cupom({ motivo: null }) })
    expect(html).toContain(status('status--erro', 'Recusado'))
    expect(html).not.toContain(cx('aviso--erro'))
  })

  test('em análise: só a situação, sem decisão nem motivo', async () => {
    const html = await pagina({
      ok: true,
      dados: cupom({ status: 'em_analise', decidido_em: null, motivo: null, pontos: 9 }),
    })
    expect(html).toContain(status('status--analise', 'Em análise'))
    expect(html).not.toContain('Analisado em')
    expect(html).not.toContain('não foi aprovado')
    expect(html).not.toContain('Ver mais')
  })

  test('validado com ajuste: as quantidades e os pontos aprovados, os da cartela e o que passou do limite', async () => {
    const html = await pagina({
      ok: true,
      dados: cupom({
        status: 'aprovado',
        corrigido: true,
        // Mesmo que viesse um motivo antigo, ele só aparece no recusado.
        motivo: 'Texto antigo de recusa',
        pontos: 6,
        pontos_aprovados: 6,
        pontos_creditados: 4,
        itens: [{ sku: 'trad2', nome: 'Baly Tradicional', embalagem: '2 L', qtd: 3, qtd_aprovada: 2, pontos: 9 }],
      }),
    })
    expect(html).toContain(status('status--ok', 'Validado com ajuste'))
    expect(html).toContain('2 aprovadas')
    expect(html).toContain('<dt>Pontos aprovados</dt><dd>6 pts</dd>')
    expect(html).toContain('<dt>Na cartela</dt><dd>4 pts</dd>')
    expect(html).toContain('2 pontos passaram do limite de 200 e não contam, conforme o regulamento.')
    expect(html).not.toContain('Texto antigo de recusa')
  })

  test('validado com 1 ponto cortado pelo teto: o aviso do limite no singular', async () => {
    const html = await pagina({
      ok: true,
      dados: cupom({ status: 'aprovado', motivo: null, pontos: 8, pontos_aprovados: 9, pontos_creditados: 8 }),
    })
    expect(html).toContain('1 ponto passou do limite de 200 e não conta, conforme o regulamento.')
    expect(html).not.toContain('1 pontos')
  })

  test('validado sem ajuste: 1 aprovada no singular só quando muda; sem perda, sem o aviso do limite', async () => {
    const html = await pagina({
      ok: true,
      dados: cupom({ status: 'aprovado', motivo: null, pontos: 9, pontos_aprovados: 9, pontos_creditados: 9 }),
    })
    expect(html).toContain(status('status--ok', 'Validado'))
    expect(html).not.toContain('aprovada')
    expect(html).toContain('<dt>Na cartela</dt><dd>9 pts</dd>')
    expect(html).not.toContain('passaram do limite')
  })

  test('devolvido: o motivo, o prazo e "Corrigir cupom"; fora do prazo, o aviso do fim do cadastro', async () => {
    const devolucao = {
      motivo: 'itens' as const,
      texto: 'Os itens não conferem com o cupom.',
      devolvido_em: '2026-11-24T13:00:00.000Z',
      corrigido_em: null,
      ate: '2027-03-01T02:59:59.000Z',
    }
    const dados = cupom({ status: 'devolvido', decidido_em: null, motivo: null, devolucao, pode_corrigir: true })
    const html = await pagina({ ok: true, dados })
    expect(html).toContain(status('status--alerta', 'Devolvido para correção'))
    expect(html).toContain('A equipe devolveu este cupom para você corrigir. Os itens não conferem com o cupom.')
    expect(html).toContain('Corrija até 28/02/2027.')
    expect(html).toContain('href="/app/cupom/corrigir/C-12"')
    expect(html).toContain('Corrigir cupom')
    expect(html).toContain('<dt>Devolvido para correção em</dt><dd>24/11/2026 às 10:00</dd>')

    const fora = await pagina({ ok: true, dados: { ...dados, pode_corrigir: false } })
    expect(fora).toContain('O prazo para corrigir terminou com o fim do cadastro.')
    expect(fora).not.toContain('Corrigir cupom')
  })

  test('corrigido e de volta à análise: as datas da devolução e da correção, sem "Corrigir cupom"', async () => {
    const html = await pagina({
      ok: true,
      dados: cupom({
        status: 'em_analise',
        decidido_em: null,
        motivo: null,
        pontos: 9,
        devolucao: {
          motivo: 'foto',
          texto: 'A foto não está legível.',
          devolvido_em: '2026-11-24T13:00:00.000Z',
          corrigido_em: '2026-11-25T14:30:00.000Z',
          ate: null,
        },
      }),
    })
    expect(html).toContain('<dt>Corrigido em</dt><dd>25/11/2026 às 11:30</dd>')
    expect(html).not.toContain('Corrigir cupom')
    expect(html).not.toContain('A equipe devolveu')
  })

  test('estornado', async () => {
    const html = await pagina({ ok: true, dados: cupom({ status: 'estornado', motivo: null }) })
    expect(html).toContain(status('status--erro', 'Estornado'))
    expect(html).not.toContain('não foi aprovado')
  })

  test('sem a foto (a assinatura falhou): o aviso no lugar dela, sem <img>', async () => {
    const html = await pagina({ ok: true, dados: cupom({ foto_url: null }) })
    expect(html).not.toContain('<img')
    expect(html).toContain('Não foi possível mostrar a foto agora. Abra esta página de novo em alguns minutos.')
  })

  test('nada da equipe nem o motivo interno, mesmo que a resposta trouxesse', async () => {
    const html = await pagina({
      ok: true,
      dados: {
        ...cupom(),
        motivo_interno: 'Mesma foto enviada por outro CPF',
        sinais: [{ codigo: 'foto_repetida' }],
        risco: 987654,
        decidido_por: 'Auditora Sintética',
        foto_caminho: '0b6f1f8e-7a2e-4f0b-9a49-0f6c9d3d2a11/7d1c1c39-3f5e-4d8b-8e0f-3a8a8b8d9e12.jpg',
        chave: CHAVE,
        pagina: 'https://www.nfce.fazenda.sp.gov.br/consulta',
      },
    })
    for (const texto of [
      'Mesma foto enviada por outro CPF',
      'foto_repetida',
      '987654',
      'Auditora Sintética',
      '7d1c1c39-3f5e-4d8b-8e0f-3a8a8b8d9e12',
      CHAVE,
      'fazenda',
    ]) {
      expect(html).not.toContain(texto)
    }
  })

  test('não encontrado (de outra pessoa ou inexistente): a mesma mensagem, com o voltar', async () => {
    const html = await pagina({ ok: false, erro: 'cupom_nao_encontrado', mensagem: 'Cupom não encontrado.' })
    expect(html).toContain('<h1>Cupom C-12</h1>')
    expect(html).toContain('Cupom não encontrado.')
    expect(html).toContain('href="/app/historico"')
    expect(html).not.toContain('<img')
    expect(html).not.toContain('<dl')
  })

  test('protocolo fora do formato → 404, sem ler nada', async () => {
    for (const protocolo of ['abc', '12', 'C-0', 'C-012', 'c-12', 'C-1234567890123456']) {
      await expect(CupomDoParticipante({ params: Promise.resolve({ protocolo }) })).rejects.toThrow('404')
    }
    expect(leituras.cupom).not.toHaveBeenCalled()
  })
})

describe('/app/historico/cupom/[protocolo]: a correção da equipe (S-26)', () => {
  test('aprovado e corrigido: a frase com a data e os pontos, e os itens conferidos na foto', async () => {
    const html = await pagina({
      ok: true,
      dados: cupom({
        status: 'aprovado',
        motivo: null,
        pontos: 60,
        pontos_aprovados: 60,
        pontos_creditados: 60,
        correcao_equipe: {
          pontos_antes: 30,
          pontos_depois: 60,
          em: '2026-11-30T15:00:00.000Z',
          itens: [{ sku: 'coco_acai_250', nome: 'Baly Coco e Açaí', embalagem: '250 ml', qtd: 30, pontos: 60 }],
        },
      }),
    })
    expect(html).toContain('A equipe corrigiu os pontos deste cupom em 30/11/2026 às 12:00: de 30 para 60 pts.')
    expect(html).toContain('Conferido na foto: 30× Baly Coco e Açaí 250 ml (60 pts)')
  })

  test('sem correção, nada a mais', async () => {
    const html = await pagina({ ok: true, dados: cupom() })
    expect(html).not.toContain('A equipe corrigiu os pontos')
  })
})
