import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import { ICONE_DO_AVISO } from '@/lib/mensagens'
import { cx } from './colega.ts'

/**
 * S-11 (P-304): a janela "Editar meus dados", renderizada como o servidor manda ao navegador, com a Server Action, o
 * roteador e o Turnstile dublados (nada é chamado ao renderizar). Nome e nascimento já vêm preenchidos (o dono já os vê
 * na tela), o celular em branco (mantém o atual), a senha de novo e o Turnstile da ação `perfil`, só com a janela
 * aberta. CPF e e-mail não aparecem: só pelo atendimento. Depois de salvar, o Perfil diz o que mudou e, quando há,
 * quantos brindes receberam o dado novo e quantos já estão com a logística.
 */
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }) }))
vi.mock('@/lib/acoes/perfil', () => ({ alterarDadosAcao: vi.fn() }))
vi.mock('@/components/seguranca/Turnstile', () => ({
  Turnstile: ({ acao }: { readonly acao: string }) => <div data-turnstile={acao} />,
}))

const { JanelaDados } = await import('./JanelaDados.tsx')
const { DadosDoPerfil } = await import('./DadosDoPerfil.tsx')
const { avisosDoEndereco, avisosDosDados, contagensDoEndereco } = await import('./AvisosDoPerfil.tsx')

/** A tag `<input>` do campo `name`. */
function entrada(html: string, nome: string): string {
  const tag = new RegExp(`<input[^>]*name="${nome}"[^>]*>`).exec(html)
  if (tag === null) throw new Error(`sem o campo ${nome}`)
  return tag[0]
}

function Janela({ aberta }: { readonly aberta: boolean }) {
  return (
    <JanelaDados
      aberta={aberta}
      aoFechar={vi.fn()}
      aoSalvar={vi.fn()}
      nome="Ana Sintética"
      nascimento="1990-03-05"
      nonce={undefined}
    />
  )
}

function janela(aberta: boolean): string {
  return renderToStaticMarkup(<Janela aberta={aberta} />)
}

describe('janela "Editar meus dados"', () => {
  test('nome e nascimento (dd/mm/aaaa) preenchidos; celular em branco, com a dica de manter o atual', () => {
    const html = janela(true)
    expect(entrada(html, 'nome')).toContain('value="Ana Sintética"')
    expect(entrada(html, 'nome')).toMatch(/autocomplete="name"/i)
    expect(entrada(html, 'nascimento')).toContain('value="05/03/1990"')
    expect(entrada(html, 'nascimento')).toContain('placeholder="dd/mm/aaaa"')
    expect(entrada(html, 'celular')).toContain('value=""')
    expect(entrada(html, 'celular')).toContain('type="tel"')
    expect(html).toContain('Deixe em branco para manter o atual.')
  })

  test('a senha de novo e o Turnstile da ação perfil; "Salvar" desligado até o robô', () => {
    const html = janela(true)
    expect(entrada(html, 'senha')).toContain('type="password"')
    expect(entrada(html, 'senha')).toMatch(/autocomplete="current-password"/i)
    expect(html).toContain('Confirme sua senha')
    expect(html).toContain('data-turnstile="perfil"')
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled=""[^>]*>Salvar<\/button>/)
  })

  test('fechada: o Turnstile não é montado', () => {
    expect(janela(false)).not.toContain('data-turnstile')
  })

  test('CPF e e-mail não se editam aqui (só pelo atendimento)', () => {
    const html = janela(true)
    expect(html).not.toMatch(/name="cpf"/)
    expect(html).not.toMatch(/name="email"/)
    expect(html).toContain('Para corrigir o CPF, fale com o atendimento.')
  })

  test('dialog com título ligado (aria-labelledby), botão Fechar e rótulos ligados aos campos', () => {
    const html = janela(true)
    const rotulo = /<dialog[^>]*aria-labelledby="([^"]+)"/.exec(html)?.[1]
    expect(rotulo).toBeDefined()
    expect(html).toContain(`<h2 id="${rotulo ?? ''}">Editar meus dados</h2>`)
    expect(html).toContain('aria-label="Fechar"')
    for (const nome of ['nome', 'nascimento', 'celular', 'senha']) {
      const id = /id="([^"]+)"/.exec(entrada(html, nome))?.[1] ?? ''
      expect(html).toContain(`for="${id}"`)
    }
    expect(html).toContain(cx('janela'))
  })

  test('duas janelas na mesma página não repetem id', () => {
    const html = renderToStaticMarkup(
      <>
        <Janela aberta />
        <Janela aberta />
      </>,
    )
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])
    expect(ids.length).toBeGreaterThan(0)
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('botão "Editar meus dados" do cartão "Meus dados"', () => {
  test('botão de contorno pequeno; a janela fica fechada (sem Turnstile) até o clique', () => {
    const html = renderToStaticMarkup(<DadosDoPerfil nome="Ana Sintética" nascimento="1990-03-05" nonce={undefined} />)
    expect(html).toMatch(
      new RegExp(`<button[^>]*class="${cx('botao botao--contorno botao--peq')}"[^>]*>Editar meus dados</button>`),
    )
    expect(html).not.toContain('data-turnstile')
    expect(html).not.toContain('role="status"')
  })
})

describe('o que o Perfil diz depois de salvar', () => {
  test('dados: nada mudou', () => {
    expect(
      avisosDosDados({ brindes_liberados: 0, alterados: [], brindes_atualizados: 0, brindes_com_a_logistica: 2 }),
    ).toEqual([{ texto: 'Nada mudou: os dados informados já são os do cadastro.', alerta: false }])
  })

  test('dados: só o nome (a logística lê o nome atual: nada a orientar)', () => {
    expect(
      avisosDosDados({ brindes_liberados: 0, alterados: ['nome'], brindes_atualizados: 0, brindes_com_a_logistica: 2 }),
    ).toEqual([{ texto: 'Dados atualizados.', alerta: false }])
  })

  test('dados: celular novo, com brindes em conferência e com a logística (singular e plural)', () => {
    expect(
      avisosDosDados({
        brindes_liberados: 0,
        alterados: ['nascimento', 'celular'],
        brindes_atualizados: 1,
        brindes_com_a_logistica: 2,
      }),
    ).toEqual([
      { texto: 'Dados atualizados.', alerta: false },
      { texto: '1 brinde em conferência recebeu o celular novo.', alerta: false },
      {
        texto:
          '2 brindes já estão com a logística e seguem com o celular que já estava nos pedidos: para corrigir, fale com o atendimento.',
        alerta: true,
      },
    ])
    expect(
      avisosDosDados({
        brindes_liberados: 0,
        alterados: ['celular'],
        brindes_atualizados: 3,
        brindes_com_a_logistica: 1,
      }),
    ).toEqual([
      { texto: 'Dados atualizados.', alerta: false },
      { texto: '3 brindes em conferência receberam o celular novo.', alerta: false },
      {
        texto:
          '1 brinde já está com a logística e segue com o celular que já estava no pedido: para corrigir, fale com o atendimento.',
        alerta: true,
      },
    ])
  })

  test('endereço: salvo, com as contagens quando há', () => {
    expect(avisosDoEndereco({ brindes_liberados: 0, brindes_atualizados: 0, brindes_com_a_logistica: 0 })).toEqual([
      { texto: 'Endereço salvo.', alerta: false },
    ])
    expect(avisosDoEndereco({ brindes_liberados: 0, brindes_atualizados: 2, brindes_com_a_logistica: 1 })).toEqual([
      { texto: 'Endereço salvo.', alerta: false },
      { texto: '2 brindes em conferência receberam o endereço novo.', alerta: false },
      {
        texto:
          '1 brinde já está com a logística e segue com o endereço que já estava no pedido: para corrigir, fale com o atendimento.',
        alerta: true,
      },
    ])
    expect(avisosDoEndereco({ brindes_liberados: 0, brindes_atualizados: 1, brindes_com_a_logistica: 3 })).toEqual([
      { texto: 'Endereço salvo.', alerta: false },
      { texto: '1 brinde em conferência recebeu o endereço novo.', alerta: false },
      {
        texto:
          '3 brindes já estão com a logística e seguem com o endereço que já estava nos pedidos: para corrigir, fale com o atendimento.',
        alerta: true,
      },
    ])
  })

  test('as contagens da resposta do endereço, lidas sem confiar no tipo', () => {
    expect(
      contagensDoEndereco({ resumo: 'R', brindes_liberados: 3, brindes_atualizados: 2, brindes_com_a_logistica: 1 }),
    ).toEqual({ brindes_liberados: 3, brindes_atualizados: 2, brindes_com_a_logistica: 1 })
    expect(
      contagensDoEndereco({ brindes_liberados: 1.5, brindes_atualizados: -1, brindes_com_a_logistica: '3' }),
    ).toEqual({ brindes_liberados: 0, brindes_atualizados: 0, brindes_com_a_logistica: 0 })
    // Sem o campo (banco de antes da regulamento_vs3): nenhum brinde liberado.
    expect(contagensDoEndereco({ brindes_atualizados: 1, brindes_com_a_logistica: 0 }).brindes_liberados).toBe(0)
  })
})

describe('S-12 (regulamento vs3): brindes liberados para envio ao completar o perfil', () => {
  test('endereço: a primeira frase diz quantos foram liberados (singular e plural), com as contagens da S-11', () => {
    expect(avisosDoEndereco({ brindes_liberados: 1, brindes_atualizados: 0, brindes_com_a_logistica: 0 })).toEqual([
      { texto: 'Endereço salvo. 1 brinde liberado para envio.', alerta: false },
    ])
    expect(avisosDoEndereco({ brindes_liberados: 3, brindes_atualizados: 1, brindes_com_a_logistica: 2 })).toEqual([
      { texto: 'Endereço salvo. 3 brindes liberados para envio.', alerta: false },
      { texto: '1 brinde em conferência recebeu o endereço novo.', alerta: false },
      {
        texto:
          '2 brindes já estão com a logística e seguem com o endereço que já estava nos pedidos: para corrigir, fale com o atendimento.',
        alerta: true,
      },
    ])
  })

  test('dados: a primeira frase diz quantos foram liberados (o celular completou o perfil)', () => {
    expect(
      avisosDosDados({
        alterados: ['celular'],
        brindes_liberados: 1,
        brindes_atualizados: 0,
        brindes_com_a_logistica: 0,
      }),
    ).toEqual([{ texto: 'Dados atualizados. 1 brinde liberado para envio.', alerta: false }])
    expect(
      avisosDosDados({
        alterados: ['celular'],
        brindes_liberados: 2,
        brindes_atualizados: 1,
        brindes_com_a_logistica: 0,
      }),
    ).toEqual([
      { texto: 'Dados atualizados. 2 brindes liberados para envio.', alerta: false },
      { texto: '1 brinde em conferência recebeu o celular novo.', alerta: false },
    ])
  })
})

describe('sino', () => {
  test('o aviso "Seus dados foram alterados" (tipo dados_alterados) tem rótulo próprio', () => {
    expect(Object.hasOwn(ICONE_DO_AVISO, 'dados_alterados')).toBe(true)
    expect(ICONE_DO_AVISO.dados_alterados).toBe('conta')
  })

  test('S-12: os tipos novos do brinde (liberado, não entregue e reenvio) têm rótulo próprio', () => {
    expect(ICONE_DO_AVISO.brinde_liberado).toBe('brinde')
    expect(ICONE_DO_AVISO.brinde_nao_entregue).toBe('alerta')
    expect(ICONE_DO_AVISO.brinde_reenvio).toBe('brinde')
    expect(ICONE_DO_AVISO.brinde_concedido).toBe('brinde')
  })
})
