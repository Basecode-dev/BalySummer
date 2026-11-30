import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactElement, ReactNode } from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import {
  MOTIVOS_INTERNOS,
  saidaCupomDaEquipe,
  saidaParticipantesListar,
  saidaParticipantesVer,
  TEXTOS_DOS_MOTIVOS_INTERNOS,
} from '@baly/core/moderacao/esquemas'
import { px } from '../colega.ts'

/**
 * S-24 (P-349, P-350): a planilha de participantes, a pessoa e o cupom da equipe, renderizados como o servidor manda ao
 * navegador, com as leituras, as Server Actions e o roteador dublados (nada é chamado ao renderizar). O `next/link`
 * vira um `<a>` que mostra o `prefetch`: abrir a pessoa e o cupom vai para a auditoria e conta no limite, então nenhum
 * link para eles é pedido por prefetch. Quem pode ver e reavaliar não se testa aqui: os serviços
 * (`participantes.*`) e as funções do banco (pgTAP 056) conferem tudo de novo. Dados sintéticos.
 */
const leituras = vi.hoisted(() => ({
  eu: vi.fn(),
  lista: vi.fn(),
  pessoa: vi.fn(),
  cupom: vi.fn(),
  regras: vi.fn(),
  pendentes: vi.fn(),
}))
vi.mock('@/lib/dados/equipe', () => ({
  lerEu: leituras.eu,
  lerParticipantes: leituras.lista,
  lerParticipante: leituras.pessoa,
  lerCupomDaEquipe: leituras.cupom,
  lerRegras: leituras.regras,
  lerCelularesPendentes: leituras.pendentes,
  textoDeSinal: (codigo: string) => codigo,
}))
vi.mock('@/lib/acoes/participantes', () => ({
  listarParticipantes: vi.fn(),
  verParticipante: vi.fn(),
  verFotoDaPlanilha: vi.fn(),
  reavaliar: vi.fn(),
  corrigirPontos: vi.fn(),
  prepararCelulares: vi.fn(),
}))
vi.mock('@/lib/acoes/moderacao', () => ({
  verFoto: vi.fn(),
  devolverRecusado: vi.fn(),
  decidir: vi.fn(),
  devolver: vi.fn(),
  proximo: vi.fn(),
  ficha: vi.fn(),
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }),
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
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

const { default: Planilha } = await import('../../../app/admin/(painel)/participantes/page.tsx')
const { default: Pessoa } = await import('../../../app/admin/(painel)/participantes/[id]/page.tsx')
const { default: Cupom } = await import('../../../app/admin/(painel)/participantes/cupom/[protocolo]/page.tsx')
const { Reavaliar } = await import('./Reavaliar.tsx')
const { BuscaDaPlanilha, TabelaDaPlanilha } = await import('./Planilha.tsx')

const ID = 'aaaaaaaa-0000-4000-8000-000000000001'
const CHAVE = '35261012ABC34501DE356500100000012310000000141'
/** CPF inteiro no formato com pontos (o mascarado tem asteriscos): nunca no HTML. */
const CPF_INTEIRO = /\d{3}\.\d{3}\.\d{3}-\d{2}/
const CONSULTA = 'https://www.nfce.fazenda.sp.gov.br/consulta'

const pessoa = (n: number, extra: Record<string, unknown> = {}) => ({
  id: `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`,
  nome: 'Ana Sintética',
  cpf: '***.982.247-**',
  uf: 'SP',
  situacao: 'ativo',
  cadastro_em: '2026-11-10T13:00:00.000Z',
  cupons: 3,
  ...extra,
})

const cupomDaPessoa = (id: number, extra: Record<string, unknown> = {}) => ({
  id,
  protocolo: `C-${String(id)}`,
  status: 'em_analise',
  enviado_em: '2026-11-20T13:00:00.000Z',
  decidido_em: null,
  pontos_declarados: 11,
  pontos_aprovados: null,
  motivo_interno: null,
  reavaliado: false,
  ...extra,
})

const AUDITOR = { nome: 'Bruno Auditor', papel: 'auditor', papel_texto: 'Auditor' } as const
const GESTAO = { nome: 'Gina Gestão', papel: 'gestao', papel_texto: 'Gestão' } as const

const RECUSADO = {
  id: 12,
  protocolo: 'C-12',
  status: 'reprovado',
  status_texto: 'Reprovado',
  enviado_em: '2026-11-20T13:00:00.000Z',
  emissao: '11/2026',
  chave: CHAVE,
  modelo: 'nfce',
  reenvio_de: null,
  reenviado_como: null,
  participante: {
    id: ID,
    nome: 'Ana Sintética',
    cpf: '***.982.247-**',
    uf: 'SP',
    situacao: 'ativo',
    situacao_texto: 'Ativa',
    conta_dias: 18,
    email_confirmado_dias: 18,
    cupons_aprovados: 2,
    anonimizado: false,
  },
  loja: { cnpj: '12.345.678/0001-90', nome: 'Mercado Sintético', cidade: 'Campinas', uf: 'SP' },
  risco: 35,
  sinais: [{ codigo: 'pontos_altos', gravidade: 'alerta', params: { pontos: 45 }, texto: 'Cupom com 45 pontos.' }],
  pontos_declarados: 11,
  pontos_aprovados: null,
  pontos_creditados: null,
  corrigido: false,
  itens: [
    {
      sku: 'trad2',
      nome: 'Baly Tradicional',
      embalagem: '2 L',
      qtd: 3,
      qtd_aprovada: null,
      pontos_unit: 3,
      pontos: 9,
      acima_limite: false,
    },
    {
      sku: 'trad',
      nome: 'Baly Tradicional',
      embalagem: '473 ml',
      qtd: 2,
      qtd_aprovada: null,
      pontos_unit: 1,
      pontos: 2,
      acima_limite: false,
    },
  ],
  teto: null,
  fotos: [{ foto_id: 'cccccccc-0000-4000-8000-000000000003', ordem: 1 }],
  pagina: { obrigatoria: false, url: CONSULTA, resultado: null, resultado_texto: null, exigida_na_reavaliacao: false },
  reservado_ate: null,
  correcao: null,
  devolucao: null,
  decidido_por: AUDITOR,
  decidido_em: '2026-11-21T15:30:00.000Z',
  motivo_recusa: 'O cupom não foi aprovado na análise.',
  motivo_interno: { codigo: 'foto', texto: 'Foto ilegível ou cortada' },
  reavaliacao: null,
  historico: [
    {
      em: '2026-11-20T13:00:00.000Z',
      acao: 'cupom_recebido',
      rotulo: 'Cupom recebido',
      autor: { tipo: 'participante', nome: null, papel: null, texto: 'Participante' },
      dados: { pontos: 11 },
    },
    {
      em: '2026-11-21T15:30:00.000Z',
      acao: 'cupom_reprovado',
      rotulo: 'Cupom recusado',
      autor: { tipo: 'equipe', nome: 'Bruno Auditor', papel: 'auditor', texto: 'Bruno Auditor (Auditor)' },
      dados: { motivo: 9 },
    },
    {
      em: '2026-11-21T15:30:00.000Z',
      acao: 'cupom_motivo_interno',
      rotulo: 'Motivo interno da recusa',
      autor: { tipo: 'equipe', nome: 'Bruno Auditor', papel: 'auditor', texto: 'Bruno Auditor (Auditor)' },
      dados: { motivo: 'foto' },
    },
  ],
  pode_reavaliar: true,
  pode_devolver: true,
  correcao_gestao: null,
  pode_corrigir: false,
  correcao_previa: null,
} as const

function eu(papel: 'auditor' | 'logistica' | 'gestao') {
  leituras.eu.mockResolvedValue({ ok: true, dados: { papeis: [papel] } })
}

async function planilha(dados: unknown): Promise<string> {
  leituras.lista.mockResolvedValueOnce({ ok: true, dados: saidaParticipantesListar.parse(dados) })
  return renderToStaticMarkup((await Planilha()) as ReactElement)
}

async function pagPessoa(dados: unknown, id = ID): Promise<string> {
  leituras.pessoa.mockResolvedValueOnce({ ok: true, dados: saidaParticipantesVer.parse(dados) })
  return renderToStaticMarkup((await Pessoa({ params: Promise.resolve({ id }) })) as ReactElement)
}

async function pagCupom(dados: Record<string, unknown>, protocolo = 'C-12'): Promise<string> {
  leituras.cupom.mockResolvedValueOnce({ ok: true, dados: saidaCupomDaEquipe.parse({ ...RECUSADO, ...dados }) })
  return renderToStaticMarkup((await Cupom({ params: Promise.resolve({ protocolo }) })) as ReactElement)
}

/** O quadro "Reavaliar" e o "Devolver para correção" da gestão, pelos títulos. */
const REAVALIAR = '>Reavaliar</h2>'
const DEVOLVER = '>Devolver para correção</h2>'

beforeEach(() => {
  for (const f of Object.values(leituras)) f.mockReset()
  leituras.regras.mockResolvedValue({ ok: false, erro: 'servico_pausado', mensagem: 'x' })
  // A planilha lê o papel (S-27: o quadro da busca por celular é só da gestão); sem dizer, auditor.
  leituras.eu.mockResolvedValue({ ok: true, dados: { papeis: ['auditor'] } })
  leituras.pendentes.mockResolvedValue({ ok: true, dados: { faltam: 0 } })
})

describe('a planilha (/admin/participantes)', () => {
  test('uma linha por pessoa: nome (leva à pessoa, sem prefetch), CPF mascarado, UF, cadastro, cupons e situação', async () => {
    const html = await planilha({
      itens: [pessoa(1), pessoa(2, { nome: 'Bruno Sintético', uf: null, situacao: 'sinalizado', cupons: 0 })],
      proximo_cursor: null,
    })
    expect(html.match(/<tr>/g)).toHaveLength(3)
    expect(html).toContain(`<a href="/admin/participantes/${ID}" data-prefetch="false">Ana Sintética</a>`)
    expect(html).toContain('***.982.247-**')
    expect(html).toContain('10/11/2026')
    expect(html).toContain(`<span class="${px('status status--erro')}">Sinalizada</span>`)
    expect(html).toContain(`<span class="${px('status status--ok')}">Ativa</span>`)
    expect(html).not.toMatch(CPF_INTEIRO)
    expect(leituras.lista).toHaveBeenCalledWith()
  })

  test('"Carregar mais" é botão no cliente: o cursor (que carrega o nome) nunca vai para um link nem para o HTML', async () => {
    const html = await planilha({ itens: [pessoa(1)], proximo_cursor: 'bFsiYW5hIiwiYWFhIl0' })
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>Carregar mais<\/button>/)
    expect(html).not.toContain('bFsiYW5hIiwiYWFhIl0')
    expect(html).not.toMatch(/href="[^"]*(cursor|busca)=/)
  })

  test('a busca: formulário POST, campo sem nome e sem autocompletar (o termo nunca vai para a URL)', async () => {
    const html = await planilha({ itens: [pessoa(1)], proximo_cursor: null })
    const form = /<form[^>]*role="search"[^>]*>/.exec(html)?.[0] ?? ''
    expect(form).toContain('method="post"')
    const campo = /<input[^>]*id="planilha-busca"[^>]*>/.exec(html)?.[0] ?? ''
    expect(campo).toContain('type="search"')
    expect(campo).toContain('autoComplete="off"')
    expect(campo).toContain('minLength="3"')
    expect(campo).toContain('maxLength="60"')
    expect(campo).not.toContain('name=')
    expect(html).toContain('A busca não fica no endereço da página.')
  })

  test('a busca feita: o termo aparece na tela (não na URL) e a lista vazia diz que ninguém tem o trecho', () => {
    const html = renderToStaticMarkup(
      <>
        <BuscaDaPlanilha
          valor="sint"
          aplicada="sint"
          erro={null}
          ocupada={false}
          aoMudar={vi.fn()}
          aoBuscar={vi.fn()}
          aoLimpar={vi.fn()}
        />
        <TabelaDaPlanilha itens={[]} buscando />
      </>,
    )
    expect(html).toContain('value="sint"')
    expect(html).toMatch(/<button[^>]*>Limpar busca<\/button>/)
    expect(html).toContain('Ninguém com esse trecho no nome.')
  })

  test('o atalho: abrir o cupom pelo protocolo; sem ninguém, a mensagem; com erro, o aviso (e o atalho continua)', async () => {
    const vazia = await planilha({ itens: [], proximo_cursor: null })
    expect(vazia).toContain('Abrir cupom pelo protocolo')
    expect(vazia).toMatch(/<input[^>]*id="planilha-protocolo"[^>]*placeholder="C-1042"/)
    expect(vazia).toContain('Nenhum participante.')

    leituras.lista.mockResolvedValueOnce({ ok: false, erro: 'sem_permissao', mensagem: 'Seu acesso não permite.' })
    const erro = renderToStaticMarkup((await Planilha()) as ReactElement)
    expect(erro).toContain('Seu acesso não permite.')
    expect(erro).toContain('Abrir cupom pelo protocolo')
  })
})

describe('a pessoa (/admin/participantes/[id])', () => {
  const COM_CUPONS = {
    participante: pessoa(1),
    cupons: {
      itens: [
        cupomDaPessoa(45),
        cupomDaPessoa(44, { status: 'aprovado', decidido_em: '2026-11-22T12:00:00.000Z', pontos_aprovados: 11 }),
        cupomDaPessoa(43, {
          status: 'reprovado',
          decidido_em: '2026-11-21T15:30:00.000Z',
          motivo_interno: { codigo: 'fraude', texto: 'Suspeita de fraude' },
        }),
        cupomDaPessoa(42, { status: 'devolvido' }),
        cupomDaPessoa(41, {
          status: 'aprovado',
          decidido_em: '2026-11-25T10:00:00.000Z',
          pontos_aprovados: 8,
          reavaliado: true,
        }),
      ],
      proximo_cursor: 'cFsiMjAyNi0xMS0yMCIsNDFd',
    },
  }

  test('o cabeçalho: nome, CPF mascarado, UF, situação, cadastro e cupons; nada de CPF inteiro', async () => {
    const html = await pagPessoa(COM_CUPONS)
    expect(html).toContain('<h1>Ana Sintética</h1>')
    expect(html).toContain('***.982.247-**')
    expect(html).toContain('10/11/2026')
    expect(html).toContain('3 cupons')
    expect(html).toContain('Ativa')
    expect(html).not.toMatch(CPF_INTEIRO)
    expect(leituras.pessoa).toHaveBeenCalledWith(ID)
  })

  test('os cupons: cada situação, o motivo interno, "reavaliado", os pontos e o link do cupom sem prefetch', async () => {
    const html = await pagPessoa(COM_CUPONS)
    expect(html).toContain('<a href="/admin/participantes/cupom/C-45" class="')
    expect(html).toMatch(/href="\/admin\/participantes\/cupom\/C-43"[^>]*data-prefetch="false"/)
    for (const rotulo of ['Em análise', 'Aprovado', 'Recusado', 'Devolvido para correção'])
      expect(html).toContain(rotulo)
    expect(html).toContain('Suspeita de fraude')
    expect(html).toContain(`<span class="${px('status status--info')}">Reavaliado</span>`)
    expect(html).toMatch(/<button[^>]*>Carregar mais<\/button>/)
    expect(html).not.toContain('cFsiMjAyNi0xMS0yMCIsNDFd')
  })

  test('o id fora do formato não chega ao serviço; não encontrado, o aviso e a volta', async () => {
    await expect(Pessoa({ params: Promise.resolve({ id: 'nao-e-uuid' }) })).rejects.toThrow('NEXT_NOT_FOUND')
    expect(leituras.pessoa).not.toHaveBeenCalled()
    leituras.pessoa.mockResolvedValueOnce({
      ok: false,
      erro: 'participante_nao_encontrado',
      mensagem: 'Participante não encontrado.',
    })
    const html = renderToStaticMarkup(
      (await Pessoa({ params: Promise.resolve({ id: ID.toUpperCase() }) })) as ReactElement,
    )
    expect(leituras.pessoa).toHaveBeenCalledWith(ID)
    expect(html).toContain('Participante não encontrado.')
    expect(html).toContain('<a href="/admin/participantes"')
  })

  test('conta ligada a quem consulta (conflito de interesse): a pessoa não abre, com o texto da planilha', async () => {
    leituras.pessoa.mockResolvedValueOnce({
      ok: false,
      erro: 'conflito_interesse',
      mensagem: 'Você não pode analisar este cupom.',
    })
    const html = renderToStaticMarkup((await Pessoa({ params: Promise.resolve({ id: ID }) })) as ReactElement)
    expect(html).toContain(
      'Você não pode consultar este participante: a conta está ligada à sua (conflito de interesse).',
    )
    expect(html).not.toContain('analisar este cupom')
    expect(html).not.toContain('Ana Sintética')
    expect(html).toContain('<a href="/admin/participantes"')
  })

  test('sem cupons: a mensagem, sem "Carregar mais"', async () => {
    const html = await pagPessoa({
      participante: pessoa(1, { cupons: 0 }),
      cupons: { itens: [], proximo_cursor: null },
    })
    expect(html).toContain('Nenhum cupom enviado.')
    expect(html).not.toContain('Carregar mais')
  })
})

describe('o cupom (/admin/participantes/cupom/[protocolo])', () => {
  test('o recusado para a gestão: os dados, o motivo genérico e o interno, o histórico, Reavaliar e Devolver', async () => {
    eu('gestao')
    const html = await pagCupom({})
    expect(html).toContain('Cupom C-12')
    expect(html).toContain(`<span class="${px('status status--erro')}">Recusado</span>`)
    expect(html).toContain('<dt>O participante vê</dt><dd>O cupom não foi aprovado na análise.</dd>')
    expect(html).toContain('<dt>Motivo interno (só a equipe)</dt><dd><b>Foto ilegível ou cortada</b></dd>')
    expect(html).toContain('Bruno Auditor (Auditor)')
    expect(html).toContain('Motivo interno da recusa')
    expect(html).toContain('Cupom recebido')
    expect(html).toContain(`<a href="/admin/participantes/${ID}" data-prefetch="false">Ana Sintética</a>`)
    expect(html).toContain(REAVALIAR)
    expect(html).toContain(DEVOLVER)
    expect(html).toContain('<input type="hidden" name="protocolo" value="C-12"/>')
    expect(html).toContain('Não escreva dados pessoais na justificativa.')
    expect(html).toContain('não tem volta')
  })

  test('a foto e a página oficial como na moderação: a foto só no clique, o link da consulta e "Copiar chave"', async () => {
    eu('gestao')
    const html = await pagCupom({})
    expect(html).toContain('A foto abre por 60 segundos e cada abertura fica registrada.')
    expect(html).not.toContain('<img')
    expect(html).toMatch(
      new RegExp(`<a[^>]*href="${CONSULTA}"[^>]*rel="noopener noreferrer"[^>]*referrerPolicy="no-referrer"`),
    )
    expect(html).toContain('Copiar chave')
  })

  test('nada de CPF inteiro, caminho de foto nem URL assinada no HTML', async () => {
    eu('gestao')
    const html = await pagCupom({})
    expect(html).not.toMatch(CPF_INTEIRO)
    expect(html).not.toMatch(/supabase\.co|token=|\/storage\/|cupons\/|\.jpe?g/)
  })

  test('o auditor vê tudo, sem Reavaliar nem Devolver', async () => {
    eu('auditor')
    const html = await pagCupom({})
    expect(html).toContain('<dt>Motivo interno (só a equipe)</dt><dd><b>Foto ilegível ou cortada</b></dd>')
    expect(html).toContain('Motivo interno da recusa')
    expect(html).not.toContain(REAVALIAR)
    expect(html).not.toContain(DEVOLVER)
    expect(html).not.toContain('name="justificativa"')
  })

  test('S-25: a logística (o SAC) vê como o auditor: o motivo interno, os sinais e o risco; sem Reavaliar nem Devolver', async () => {
    eu('logistica')
    const html = await pagCupom({})
    expect(html).toContain('<dt>Motivo interno (só a equipe)</dt><dd><b>Foto ilegível ou cortada</b></dd>')
    expect(html).toContain('Motivo interno da recusa')
    expect(html).toContain('Cupom com 45 pontos.')
    expect(html).toContain('aria-label="Risco 35 de 100"')
    expect(html).not.toContain(REAVALIAR)
    expect(html).not.toContain(DEVOLVER)
    expect(html).not.toContain('name="justificativa"')
  })

  test('a gestão sem "pode_reavaliar" (reenviado, aprovado): sem os dois quadros', async () => {
    eu('gestao')
    const reenviado = await pagCupom({ reenviado_como: 'C-13', pode_reavaliar: false, pode_devolver: false })
    expect(reenviado).toContain('C-13')
    expect(reenviado).not.toContain(REAVALIAR)
    expect(reenviado).not.toContain(DEVOLVER)
    const aprovado = await pagCupom({
      status: 'aprovado',
      motivo_recusa: null,
      motivo_interno: null,
      pontos_aprovados: 11,
      pontos_creditados: 11,
      pode_reavaliar: false,
      pode_devolver: false,
    })
    expect(aprovado).toContain(`<span class="${px('status status--ok')}">Aprovado</span>`)
    expect(aprovado).not.toContain(REAVALIAR)
    expect(aprovado).not.toContain(DEVOLVER)
  })

  test('já devolvido uma vez (recusado depois da correção): Reavaliar sim, Devolver não', async () => {
    eu('gestao')
    const html = await pagCupom({
      devolucao: {
        motivo: 'itens',
        texto: 'Os itens não conferem com o cupom.',
        status_anterior: 'em_analise',
        por: AUDITOR,
        devolvido_em: '2026-11-21T12:00:00.000Z',
        corrigido_em: '2026-11-21T14:00:00.000Z',
        justificativa: null,
      },
      pode_devolver: false,
    })
    expect(html).toContain(REAVALIAR)
    expect(html).not.toContain(DEVOLVER)
    expect(html).toContain('Os itens não conferem com o cupom.')
  })

  test('os quadros seguem o banco: o recusado antigo que soltava a chave reavalia mas não devolve', async () => {
    eu('gestao')
    const html = await pagCupom({ pode_reavaliar: true, pode_devolver: false })
    expect(html).toContain(REAVALIAR)
    expect(html).not.toContain(DEVOLVER)
  })

  test('os quadros seguem o banco: a conta sinalizada não reavalia (o banco recusa), mas devolve', async () => {
    eu('gestao')
    const html = await pagCupom({
      participante: { ...RECUSADO.participante, situacao: 'sinalizado', situacao_texto: 'Sinalizada' },
      pode_reavaliar: false,
      pode_devolver: true,
    })
    expect(html).not.toContain(REAVALIAR)
    expect(html).toContain(DEVOLVER)
  })

  test('a página exigida na reavaliação vem do banco: o "Confere" obrigatório só quando ele diz', async () => {
    eu('gestao')
    const exigida = await pagCupom({ pagina: { ...RECUSADO.pagina, exigida_na_reavaliacao: true } })
    expect(/<input[^>]*name="pagina"[^>]*>/.exec(exigida)?.[0]).toContain('required=""')
    // A página obrigatória que o banco não exige mais (por exemplo, já conferida) não obriga o "Confere".
    const livre = await pagCupom({ pagina: { ...RECUSADO.pagina, obrigatoria: true, exigida_na_reavaliacao: false } })
    expect(/<input[^>]*name="pagina"[^>]*>/.exec(livre)?.[0]).not.toContain('required')
  })

  test('reavaliado: o bloco da reavaliação, com quem recusou, o motivo interno de antes e a justificativa', async () => {
    eu('gestao')
    const html = await pagCupom({
      status: 'aprovado',
      motivo_recusa: null,
      motivo_interno: null,
      pontos_aprovados: 11,
      pontos_creditados: 11,
      decidido_por: GESTAO,
      decidido_em: '2026-11-25T10:00:00.000Z',
      pode_reavaliar: false,
      reavaliacao: {
        decisao: 'aprovar',
        decisao_texto: 'Aprovado na reavaliação',
        justificativa: 'Foto reenviada pelo SAC confere com os itens.',
        por: GESTAO,
        em: '2026-11-25T10:00:00.000Z',
        recusado_por: AUDITOR,
        recusado_em: '2026-11-21T15:30:00.000Z',
        motivo_interno_antes: { codigo: 'foto', texto: 'Foto ilegível ou cortada' },
      },
    })
    expect(html).toContain('Reavaliação pela gestão')
    expect(html).toContain('Aprovado na reavaliação')
    expect(html).toContain('Foto reenviada pelo SAC confere com os itens.')
    expect(html).toContain('Gina Gestão (Gestão)')
    expect(html).toContain('Bruno Auditor (Auditor)')
    expect(html).toContain('Foto ilegível ou cortada')
    expect(html).not.toContain(REAVALIAR)
  })

  test('protocolo em minúsculas vale; fora do formato, "não encontrado" sem chamar o serviço', async () => {
    eu('auditor')
    await pagCupom({}, 'c-12')
    expect(leituras.cupom).toHaveBeenCalledWith('C-12')
    leituras.cupom.mockClear()
    await expect(Cupom({ params: Promise.resolve({ protocolo: 'X-12' }) })).rejects.toThrow('NEXT_NOT_FOUND')
    expect(leituras.cupom).not.toHaveBeenCalled()
  })

  test('erro do serviço (conflito de interesse, não encontrado): o aviso e a volta à planilha', async () => {
    eu('gestao')
    leituras.cupom.mockResolvedValueOnce({
      ok: false,
      erro: 'conflito_interesse',
      mensagem: 'Você não pode analisar este cupom.',
    })
    const html = renderToStaticMarkup((await Cupom({ params: Promise.resolve({ protocolo: 'C-12' }) })) as ReactElement)
    expect(html).toContain('Você não pode analisar este cupom.')
    expect(html).toContain('<a href="/admin/participantes"')
    expect(html).not.toContain(REAVALIAR)
  })
})

describe('o quadro Reavaliar (só a gestão, num recusado)', () => {
  const props = {
    protocolo: 'C-12',
    itens: RECUSADO.itens,
    pontosDeclarados: 11,
    fotoVista: false,
    aoReavaliar: vi.fn(),
  }

  const campo = (html: string, nome: string) => new RegExp(`<input[^>]*name="${nome}"[^>]*>`).exec(html)?.[0] ?? ''

  test('aprovar ou corrigir, a justificativa de 10 a 200 com o aviso, a confirmação; desligado até ver a foto', () => {
    const html = renderToStaticMarkup(<Reavaliar {...props} paginaExigida={false} />)
    expect(html).toContain('Aprovar com correção')
    expect(campo(html, 'justificativa')).toContain('minLength="10"')
    expect(campo(html, 'justificativa')).toContain('maxLength="200"')
    expect(campo(html, 'confirmo')).toContain('required=""')
    expect(html).toContain('Abra a foto do cupom antes de reavaliar.')
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled=""[^>]*>Reavaliar e aprovar<\/button>/)
    expect(campo(html, 'pagina')).not.toContain('required')
  })

  test('página oficial obrigatória (ou "diverge" na recusa): o "Confere" marcado como obrigatório', () => {
    const html = renderToStaticMarkup(<Reavaliar {...props} fotoVista paginaExigida />)
    expect(campo(html, 'pagina')).toContain('required=""')
    expect(html).toContain('Obrigatória')
  })
})

describe('o motivo interno da recusa (lista do núcleo)', () => {
  test('os seis motivos com os textos do núcleo', () => {
    expect(MOTIVOS_INTERNOS.map((m) => TEXTOS_DOS_MOTIVOS_INTERNOS[m])).toEqual([
      'Itens não conferem com o cupom',
      'Foto ilegível ou cortada',
      'Cupom fora do período',
      'Suspeita de fraude',
      'Produto não participante',
      'Outro',
    ])
  })
})

// ── S-26: corrigir os pontos do cupom aprovado (só a gestão) ──────────────────────────────────────────────────────

describe('o cupom aprovado: "Corrigir pontos" e a correção feita (S-26)', () => {
  const CORRIGIR = '>Corrigir pontos</h2>'
  // A prévia do banco traz os produtos com os pontos deles neste cupom (os do envio): o 2 L e o 473 ml do cupom e o
  // 250 ml do catálogo.
  const PRODUTOS = [
    { sku: 'coco_acai_250', nome: 'Baly Coco e Açaí', embalagem: '250 ml', pontos: 2 },
    { sku: 'trad2', nome: 'Baly Tradicional', embalagem: '2 L', pontos: 3 },
    { sku: 'trad', nome: 'Baly Tradicional', embalagem: '473 ml', pontos: 1 },
  ]
  const APROVADO = {
    status: 'aprovado',
    motivo_recusa: null,
    motivo_interno: null,
    pontos_aprovados: 11,
    pontos_creditados: 11,
    pode_reavaliar: false,
    pode_devolver: false,
    pode_corrigir: true,
    correcao_previa: {
      produtos: PRODUTOS,
      acumulado: 50,
      creditados: 11,
      teto: 200,
      teto_cupom: null,
      brindes: [{ nome: 'FD Baly Limão + Energito', faixa_pontos: 45, status: 'disponivel' }],
    },
  }

  test('a gestão vê o quadro, com os produtos da prévia, os itens do cupom, o aviso da foto e o botão desligado', async () => {
    eu('gestao')
    const html = await pagCupom(APROVADO)
    expect(html).toContain(CORRIGIR)
    expect(html).toContain('Baly Coco e Açaí 250 ml (2 pts)')
    expect(html).toContain('Abra a foto do cupom antes de corrigir.')
    expect(html).toContain('Confirmo a correção. Ela não tem volta')
    // Começa com os itens do cupom (3 × 3 + 2 × 1 = 11): nada a corrigir ainda, e nenhum brinde em jogo.
    expect(html).toContain('Pontos: 11 → 11 (0)')
    expect(html).toContain('Os itens dão os mesmos pontos de agora: nada a corrigir.')
    expect(html).not.toContain('será cancelado')
    expect(/<button class="[^"]*" type="submit" disabled="">Corrigir pontos<\/button>/.test(html)).toBe(true)
  })

  test('o teto por cupom da prévia vale na conta da tela', async () => {
    eu('gestao')
    const html = await pagCupom({ ...APROVADO, correcao_previa: { ...APROVADO.correcao_previa, teto_cupom: 8 } })
    expect(html).toContain('Pontos: 11 → 8 (-3)')
  })

  test('o auditor e a logística não veem o quadro', async () => {
    for (const papel of ['auditor', 'logistica'] as const) {
      eu(papel)
      const html = await pagCupom(APROVADO)
      expect(html).not.toContain(CORRIGIR)
    }
  })

  test('sem "pode_corrigir" ou sem a prévia (o banco só a manda à gestão), a gestão não vê o quadro', async () => {
    eu('gestao')
    expect(await pagCupom({ ...APROVADO, pode_corrigir: false, correcao_previa: null })).not.toContain(CORRIGIR)
    expect(await pagCupom({ ...APROVADO, correcao_previa: null })).not.toContain(CORRIGIR)
  })

  test('corrigido: o bloco da correção com os pontos, os itens, os brindes, quem, quando e a justificativa', async () => {
    eu('auditor')
    const html = await pagCupom({
      ...APROVADO,
      pontos_aprovados: 60,
      pontos_creditados: 60,
      pode_corrigir: false,
      correcao_previa: null,
      correcao_gestao: {
        direcao: 'mais',
        pontos_antes: 30,
        pontos_depois: 60,
        creditados_antes: 30,
        creditados_depois: 60,
        lancamento: 30,
        brindes_concedidos: 1,
        brindes_cancelados: 0,
        brindes_mantidos: 0,
        itens: [
          { sku: 'coco_acai_250', nome: 'Baly Coco e Açaí', embalagem: '250 ml', qtd: 30, pontos_unit: 2, pontos: 60 },
        ],
        justificativa: 'Declarou 2 L; a foto mostra 250 ml.',
        por: GESTAO,
        em: '2026-11-30T15:00:00.000Z',
      },
      historico: [
        {
          em: '2026-11-30T15:00:00.000Z',
          acao: 'cupom_corrigido_gestao',
          rotulo: 'Pontos corrigidos pela gestão',
          autor: { tipo: 'equipe', nome: 'Gina Gestão', papel: 'gestao', texto: 'Gina Gestão (Gestão)' },
          dados: { direcao: 'mais', pontos_antes: 30, pontos_depois: 60, lancamento: 30, brindes_cancelados: 0 },
        },
      ],
    })
    expect(html).toContain('>Pontos corrigidos pela gestão</h2>')
    expect(html).toContain('30 → 60 (lançamento +30)')
    expect(html).toContain('30× Baly Coco e Açaí 250 ml = 60 pts')
    expect(html).toContain('1 concedido(s) · 0 cancelado(s) · 0 já enviado(s), mantido(s)')
    expect(html).toContain('Gina Gestão (Gestão)')
    expect(html).toContain('Declarou 2 L; a foto mostra 250 ml.')
    expect(html).toContain('30 → 60 pts (+30)')
    expect(html).not.toContain(CORRIGIR)
  })
})

// ── S-27: a busca pelo celular e a preparação ──────────────────────────────────────────────────────────────────────

describe('a planilha com a busca pelo celular (S-27)', () => {
  const PREPARAR = '>Busca por celular</h2>'

  test('o campo diz que aceita o celular completo, como chega no WhatsApp', async () => {
    const html = await planilha({ itens: [pessoa(1)], proximo_cursor: null })
    expect(html).toContain('Buscar pelo nome ou pelo celular')
    expect(html).toContain('o número completo com DDD (com ou sem +55, como chega no WhatsApp)')
  })

  test('a gestão com cadastros a preparar vê o quadro, com quantos faltam e o botão', async () => {
    eu('gestao')
    leituras.pendentes.mockResolvedValueOnce({ ok: true, dados: { faltam: 1234 } })
    const html = await planilha({ itens: [pessoa(1)], proximo_cursor: null })
    expect(html).toContain(PREPARAR)
    expect(html).toContain('Faltam 1234 cadastro(s) com celular para entrar na busca por celular.')
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>Preparar a busca por celular<\/button>/)
  })

  test('nada a preparar, ou a leitura falhou: sem o quadro', async () => {
    eu('gestao')
    expect(await planilha({ itens: [pessoa(1)], proximo_cursor: null })).not.toContain(PREPARAR)
    leituras.pendentes.mockResolvedValueOnce({ ok: false, erro: 'servico_pausado', mensagem: 'x' })
    expect(await planilha({ itens: [pessoa(1)], proximo_cursor: null })).not.toContain(PREPARAR)
  })

  test('o auditor e a logística não veem o quadro (nem a contagem é lida)', async () => {
    for (const papel of ['auditor', 'logistica'] as const) {
      eu(papel)
      expect(await planilha({ itens: [pessoa(1)], proximo_cursor: null })).not.toContain(PREPARAR)
    }
    expect(leituras.pendentes).not.toHaveBeenCalled()
  })

  test('a tabela vazia de uma busca pelo celular diz para conferir o número', () => {
    const html = renderToStaticMarkup(<TabelaDaPlanilha itens={[]} buscando porCelular />)
    expect(html).toContain('Ninguém com este celular. Confira o DDD e o número.')
  })
})
