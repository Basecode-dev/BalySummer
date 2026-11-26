import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import { STATUS_DO_RESGATE } from '@baly/core/resgate/esquemas'
import type { StatusDoResgate } from '@baly/core/resgate/esquemas'
import { FiltrosDaLogistica } from './FiltrosDaLogistica.tsx'
import { px } from './colega.ts'
import { SELO_DO_RESGATE } from './statusDoResgate.ts'

/**
 * S-12 (regulamento vs3, 9.9 e 9.11): os dois desfechos do pedido enviado no detalhe da logística, renderizados como o
 * servidor manda ao navegador, com as Server Actions e o roteador dublados (nada é chamado ao renderizar). Os botões
 * aparecem só em `enviado`; cada um abre a sua janela de confirmação, com o que acontece e o registro na auditoria; a
 * recusa do banco ganha o texto do contexto, em `role="alert"`. Quem vê as ações não se testa aqui: o detalhe só abre
 * com `logistica.ver` e os desfechos só rodam com `logistica.naoEntregue` e `logistica.reenviar`, todos com
 * `papeis: ['logistica']` no núcleo (`packages/core/src/resgate/logistica.ts`), e as funções do banco conferem o papel
 * de novo (`private.papel(..., 'logistica')`, pgTAP da migração regulamento_vs3).
 */
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }) }))
vi.mock('@/lib/acoes/logistica', () => ({
  avancar: vi.fn(),
  cancelar: vi.fn(),
  corrigirRastreio: vi.fn(),
  naoEntregue: vi.fn(),
  reenviar: vi.fn(),
}))

const { AcoesDoResgate, ConfirmacaoDoDesfecho } = await import('./AcoesDoResgate.tsx')
const { mensagemDoDesfecho } = await import('@/lib/equipe/logistica')

const NAO_ENTREGUE = 'Não entregue (3 tentativas)'
const REENVIAR = 'Extravio, avaria ou falha na entrega: reenviar'

function acoes(status: StatusDoResgate, temRastreio = true): string {
  return renderToStaticMarkup(
    <AcoesDoResgate id={7} protocolo="BALY-2026-000007" status={status} origem="faixa" temRastreio={temRastreio} />,
  )
}

describe('logística: os desfechos do pedido enviado (S-12)', () => {
  test('enviado: "Marcar como entregue" e os dois desfechos, cada um num botão', () => {
    const html = acoes('enviado')
    expect(html).toContain('Marcar como entregue')
    for (const rotulo of [NAO_ENTREGUE, REENVIAR]) {
      expect(html).toContain(`<button class="${px('botao botao--contorno')}" type="button">${rotulo}</button>`)
    }
    // As janelas ficam fechadas até o clique: o texto da confirmação não vai no HTML.
    expect(html).not.toContain('Encerrar como não entregue')
    expect(html).not.toContain('Voltar para a separação')
  })

  test('fora de enviado (antes ou depois): nenhum dos dois', () => {
    for (const status of STATUS_DO_RESGATE.filter((s) => s !== 'enviado')) {
      const html = acoes(status, status !== 'separado')
      expect(html, status).not.toContain(NAO_ENTREGUE)
      expect(html, status).not.toContain(REENVIAR)
    }
  })

  test('"Não entregue": encerra sem reenvio (9.11), o participante é avisado, e fica na auditoria', () => {
    const html = renderToStaticMarkup(
      <ConfirmacaoDoDesfecho tipo="nao_entregue" enviando={false} falha={null} aoConfirmar={vi.fn()} />,
    )
    expect(html).toContain('os Correios fizeram as 3 tentativas de entrega sem sucesso')
    expect(html).toContain('O brinde é encerrado sem reenvio (regulamento 9.5)')
    expect(html).toContain('o participante é avisado no site e por e-mail')
    expect(html).toContain('Não pode ser desfeito.')
    expect(html).toContain('Fica registrado na auditoria e gera alerta para a gestão.')
    expect(html).toContain('Encerrar como não entregue</button>')
  })

  test('"Reenviar": o 9.9 inteiro; volta para a separação e é enviado de novo, sem o rastreio atual', () => {
    const html = renderToStaticMarkup(
      <ConfirmacaoDoDesfecho tipo="reenviar" enviando={false} falha={null} aoConfirmar={vi.fn()} />,
    )
    expect(html).toContain(
      'Use na hipótese de extravio, avaria ou falha na entrega imputável à operação logística (regulamento 9.10).',
    )
    expect(html).toContain('O pedido volta para a separação')
    expect(html).toContain('será enviado de novo com um rastreio novo')
    expect(html).toContain('Fica registrado na auditoria e gera alerta para a gestão.')
    expect(html).toContain('Voltar para a separação</button>')
  })

  test('enviando: o botão da confirmação fica desligado; a recusa aparece com o texto do contexto', () => {
    const html = renderToStaticMarkup(
      <ConfirmacaoDoDesfecho
        tipo="nao_entregue"
        enviando
        falha={{ ok: false, erro: 'resgate_final', mensagem: 'Concluído' }}
        aoConfirmar={vi.fn()}
      />,
    )
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Encerrar como não entregue<\/button>/)
    expect(html).toMatch(/role="alert"[^>]*>.*Só um pedido enviado pode ter este desfecho\./)
    expect(html).not.toContain('role="status"')
    expect(html).not.toContain('Concluído')
  })

  test('reenvio de conta ligada à de quem reenvia (conflito de interesse): outra pessoa da equipe faz', () => {
    const html = renderToStaticMarkup(
      <ConfirmacaoDoDesfecho
        tipo="reenviar"
        enviando={false}
        falha={{ ok: false, erro: 'conflito_interesse', mensagem: 'Você não pode analisar este cupom.' }}
        aoConfirmar={vi.fn()}
      />,
    )
    expect(html).toContain(
      'Este pedido é de uma conta ligada à sua: outra pessoa da equipe precisa fazer o reenvio. A gestão foi avisada.',
    )
    expect(html).not.toContain('analisar este cupom')
  })

  test('a mensagem de cada código: fora de enviado, conta, e o resto com o texto do núcleo', () => {
    const fora = 'Só um pedido enviado pode ter este desfecho. Abra o pedido de novo para ver a situação atual.'
    const conta = 'Conta sinalizada ou bloqueada: este pedido não pode seguir agora. Fale com a gestão.'
    expect(mensagemDoDesfecho({ erro: 'resgate_final', mensagem: 'Concluído' })).toBe(fora)
    expect(mensagemDoDesfecho({ erro: 'resgate_em_conferencia', mensagem: 'x' })).toBe(fora)
    expect(mensagemDoDesfecho({ erro: 'conta_sinalizada', mensagem: 'x' })).toBe(conta)
    expect(mensagemDoDesfecho({ erro: 'conta_restrita', mensagem: 'x' })).toBe(conta)
    expect(mensagemDoDesfecho({ erro: 'conflito_interesse', mensagem: 'x' })).toBe(
      'Este pedido é de uma conta ligada à sua: outra pessoa da equipe precisa fazer o reenvio. A gestão foi avisada.',
    )
    expect(mensagemDoDesfecho({ erro: 'resgate_nao_encontrado', mensagem: 'Resgate não encontrado.' })).toBe(
      'Resgate não encontrado.',
    )
    expect(mensagemDoDesfecho({ erro: 'sem_permissao', mensagem: 'Seu acesso não permite esta ação.' })).toBe(
      'Seu acesso não permite esta ação.',
    )
  })

  test('selo e filtro: "Não entregue" entre as situações da logística; o aguardando fora dela', () => {
    expect(SELO_DO_RESGATE.nao_entregue).toEqual({ rotulo: 'Não entregue', classe: 'status--erro' })
    expect(SELO_DO_RESGATE.disponivel.rotulo).toBe('Aguardando endereço e celular')
    const filtro = renderToStaticMarkup(<FiltrosDaLogistica status={undefined} protocolo={undefined} />)
    expect(filtro).toContain('<option value="nao_entregue">Não entregue</option>')
    expect(filtro).not.toContain('value="disponivel"')
  })
})

describe('logística: o código e o link de rastreio (S-16)', () => {
  const LINK = 'https://rastreamento.correios.com.br/app/index.php?objeto=BR123456789BR'
  const html = (status: StatusDoResgate, temRastreio: boolean, rastreioUrl: string | null) =>
    renderToStaticMarkup(
      <AcoesDoResgate
        id={7}
        protocolo="BALY-2026-000007"
        status={status}
        origem="faixa"
        temRastreio={temRastreio}
        rastreio={temRastreio ? 'BR123456789BR' : null}
        rastreioUrl={rastreioUrl}
      />,
    )

  test('separado: "Marcar como enviada" pede o código e o link (https, obrigatório, até 300)', () => {
    const h = html('separado', false, null)
    expect(h).toContain('Código de rastreio')
    expect(h).toContain('Link de rastreio')
    const campo = /<input[^>]*id="rastreio-url"[^>]*>/.exec(h)?.[0] ?? ''
    for (const atributo of ['name="rastreio_url"', 'type="url"', 'maxLength="300"', 'required=""']) {
      expect(campo).toContain(atributo)
    }
    expect(h).toContain('Marcar como enviada')
  })

  test('separado com o código mas sem o link: o formulário continua, pedindo o link', () => {
    expect(html('separado', true, null)).toContain('name="rastreio_url"')
  })

  test('enviado: "Corrigir rastreio"; sem o link (enviado antes da S-16), "Completar o link de rastreio"', () => {
    expect(html('enviado', true, LINK)).toContain('>Corrigir rastreio</button>')
    expect(html('enviado', true, null)).toContain('>Completar o link de rastreio</button>')
    // A janela da correção fica fechada até o clique.
    expect(html('enviado', true, LINK)).not.toContain('Salvar e avisar o participante')
  })

  test('fora de enviado, nada de corrigir o rastreio', () => {
    for (const status of STATUS_DO_RESGATE.filter((s) => s !== 'enviado')) {
      const h = html(status, true, LINK)
      // A janela fechada leva só o título; o botão que a abre não aparece.
      expect(h, status).not.toContain('>Corrigir rastreio</button>')
      expect(h, status).not.toContain('>Completar o link de rastreio</button>')
    }
  })
})
