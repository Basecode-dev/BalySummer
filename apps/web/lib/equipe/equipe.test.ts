import { describe, expect, it } from 'vitest'
import { dataHora, haQuanto, hora, relogio, segundosAte } from './datas.ts'
import { comoDecimal, comoInteiro, comoTexto, inteiro, opcional, texto } from './formulario.ts'
import { cancelavel, filtroDaLogistica, proximoPasso, urlDaLogistica } from './logistica.ts'
import { ehLogistica, podeAjustar, podeEditarFaixas, podeRepor } from './papeis.ts'
import { releDepoisDaFalha } from './premios.ts'
import { srcQrTotp } from './qrTotp.ts'
import { contadoresDoMenu, ICONES_DAS_TELAS, itensDoMenu, primeiraRota, telaDoCaminho } from './telas.ts'

describe('telas do menu (Q6: só o que o servidor mandou)', () => {
  it('na ordem do servidor, só as telas que o site conhece', () => {
    const itens = itensDoMenu(['moderacao', 'estoque', 'catalogo', 'impedidos', 'tela_que_nao_existe'])
    expect(itens.map((i) => i.tela)).toEqual(['moderacao', 'estoque', 'catalogo', 'impedidos'])
    expect(itens[3]?.rota).toBe('/admin/impedidos')
    expect(itens[0]?.rota).toBe('/admin/moderacao')
  })

  it('gestão: o dashboard e as telas da gestão (rótulos do front do colega)', () => {
    const itens = itensDoMenu(['dashboard', 'resgates', 'catalogo', 'auditoria', 'usuarios', 'lgpd'])
    expect(itens.map((i) => i.rota)).toEqual([
      '/admin',
      '/admin/resgates',
      '/admin/catalogo',
      '/admin/auditoria',
      '/admin/usuarios',
      '/admin/lgpd',
    ])
    expect(itens.map((i) => i.rotulo)).toEqual([
      'Dashboard',
      'Entregas',
      'Produtos e prêmios',
      'Auditoria e alertas',
      'Equipe',
      'Pedidos LGPD',
    ])
    expect(primeiraRota(['dashboard', 'resgates'])).toBe('/admin')
    expect(telaDoCaminho('/admin', itens)).toBe('dashboard')
    expect(telaDoCaminho('/admin/auditoria', itens)).toBe('auditoria')
  })

  it('S-24: "Participantes" logo depois da Moderação, com a pessoa e o cupom no mesmo item', () => {
    const itens = itensDoMenu(['moderacao', 'participantes', 'conferencia'])
    expect(itens.map((i) => [i.rota, i.rotulo])).toEqual([
      ['/admin/moderacao', 'Moderação'],
      ['/admin/participantes', 'Participantes'],
      ['/admin/conferencia', 'Auditar resgates'],
    ])
    expect(telaDoCaminho('/admin/participantes/bbbbbbbb-0000-4000-8000-000000000002', itens)).toBe('participantes')
    expect(telaDoCaminho('/admin/participantes/cupom/C-123', itens)).toBe('participantes')
    expect(primeiraRota(['moderacao', 'participantes'])).toBe('/admin/moderacao')
  })

  it('S-24: "Participantes" com o ícone da pessoa; cada tela com um ícone só dela ("Equipe" é o de duas pessoas)', () => {
    expect(ICONES_DAS_TELAS.participantes).toBe('perfil')
    const icones = Object.values(ICONES_DAS_TELAS)
    expect(new Set(icones).size).toBe(icones.length)
  })

  it('sem telas: nada no menu e nenhuma rota de entrada', () => {
    expect(itensDoMenu([])).toEqual([])
    expect(primeiraRota([])).toBeNull()
  })

  it('primeira rota: auditor → moderação; logística → entregas (o "resumo" vem depois)', () => {
    expect(primeiraRota(['moderacao', 'conferencia', 'resumo', 'estoque', 'catalogo'])).toBe('/admin/moderacao')
    expect(primeiraRota(['resgates', 'resumo', 'estoque'])).toBe('/admin/resgates')
  })

  it('tela do caminho, inclusive em sub-rotas', () => {
    const itens = itensDoMenu(['moderacao', 'resgates'])
    expect(telaDoCaminho('/admin/moderacao/12', itens)).toBe('moderacao')
    expect(telaDoCaminho('/admin/resgates', itens)).toBe('resgates')
    expect(telaDoCaminho('/admin/estoque', itens)).toBeNull()
    // S-10: o detalhe do pedido LGPD fica no item "Pedidos LGPD".
    expect(telaDoCaminho('/admin/lgpd/LGPD-000123', itensDoMenu(['lgpd']))).toBe('lgpd')
  })
})

describe('contadores do menu (Q6; S-10: pedidos LGPD pendentes)', () => {
  const painel = { resgates: { solicitado: 2, aprovado: 1 }, alertas_nao_vistos: 4 }

  it('fila, entregas, alertas e os pedidos LGPD pendentes', () => {
    expect(contadoresDoMenu({ fila: { total: 7 }, painel, lgpd: { pendentes: 3, a_concluir: 0 } })).toEqual({
      moderacao: 7,
      resgates: 3,
      auditoria: 4,
      lgpd: 3,
    })
  })

  it('LGPD: as exclusões com o acesso a encerrar também contam (pendentes + a concluir)', () => {
    expect(contadoresDoMenu({ fila: null, painel: null, lgpd: { pendentes: 3, a_concluir: 2 } })).toEqual({ lgpd: 5 })
    expect(contadoresDoMenu({ fila: null, painel: null, lgpd: { pendentes: 0, a_concluir: 1 } })).toEqual({ lgpd: 1 })
  })

  it('LGPD sem pendentes nem acesso a encerrar (ou sem a leitura: sem a tela, recusada) não ganha contador', () => {
    expect(contadoresDoMenu({ fila: null, painel: null, lgpd: { pendentes: 0, a_concluir: 0 } })).toEqual({})
    expect(contadoresDoMenu({ fila: null, painel: null, lgpd: null })).toEqual({})
  })

  it('como antes: a fila conta mesmo zerada; alertas só acima de zero', () => {
    expect(contadoresDoMenu({ fila: { total: 0 }, painel: { ...painel, alertas_nao_vistos: 0 }, lgpd: null })).toEqual({
      moderacao: 0,
      resgates: 3,
    })
  })
})

describe('formulário das ações (campo a campo)', () => {
  it('texto: só string; ausente ou arquivo vira vazio', () => {
    const f = new FormData()
    f.set('a', 'x')
    f.set('b', new Blob(['1']))
    expect(texto(f, 'a')).toBe('x')
    expect(texto(f, 'b')).toBe('')
    expect(texto(f, 'c')).toBe('')
    expect(comoTexto(1)).toBe('')
    expect(comoTexto({ toString: () => 'x' })).toBe('')
  })

  it('inteiro: número em texto vira número; o resto passa cru para o Zod recusar', () => {
    expect(comoInteiro('12')).toBe(12)
    expect(comoInteiro(' 7 ')).toBe(7)
    expect(comoInteiro(5)).toBe(5)
    expect(comoInteiro(1.5)).toBe('1.5')
    expect(comoInteiro('1e3')).toBe('1e3')
    expect(comoInteiro('abc')).toBe('abc')
    expect(comoInteiro(null)).toBe('')
    const f = new FormData()
    f.set('n', '30')
    expect(inteiro(f, 'n')).toBe(30)
  })

  it('opcional: vazio não vai', () => {
    const f = new FormData()
    f.set('a', '  ')
    f.set('b', 'ok')
    expect(opcional(f, 'a')).toBeUndefined()
    expect(opcional(f, 'b')).toBe('ok')
  })

  it('decimal em reais', () => {
    expect(comoDecimal('1.234,56')).toBe(1234.56)
    expect(comoDecimal('89,9')).toBe(89.9)
    expect(comoDecimal('89.90')).toBe(89.9)
    expect(comoDecimal('12,345')).toBe('12,345')
    expect(comoDecimal('abc')).toBe('abc')
  })
})

describe('QR do TOTP (Q3)', () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="#000" width="1" height="1"/></svg>'

  it('SVG cru depois da vírgula: recodificado inteiro (o # não corta a URL)', () => {
    const src = srcQrTotp(`data:image/svg+xml;utf-8,${svg}`)
    expect(src).not.toBeNull()
    expect(src?.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true)
    expect(src).not.toContain('#')
    expect(decodeURIComponent(src?.split(',').slice(1).join(',') ?? '')).toBe(svg)
  })

  it('SVG já codificado não é codificado duas vezes', () => {
    const src = srcQrTotp(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`)
    expect(decodeURIComponent(src?.split(',').slice(1).join(',') ?? '')).toBe(svg)
  })

  it('base64 passa como está', () => {
    const valor = `data:image/svg+xml;base64,${btoa(svg)}`
    expect(srcQrTotp(valor)).toBe(valor)
  })

  it('formato inesperado ou grande demais: nulo', () => {
    expect(srcQrTotp('')).toBeNull()
    expect(srcQrTotp('data:image/svg+xml;utf-8,<html></html>')).toBeNull()
    expect(srcQrTotp('data:text/html,<svg></svg>')).toBeNull()
    expect(srcQrTotp(`data:image/svg+xml,<svg>${'a'.repeat(1_000_001)}</svg>`)).toBeNull()
  })
})

describe('datas no fuso de São Paulo', () => {
  it('formata em America/Sao_Paulo', () => {
    expect(dataHora('2026-11-05T03:30:00Z')).toBe('05/11/2026, 00:30')
    expect(hora('2026-11-05T15:00:00Z')).toBe('12:00')
    expect(dataHora('não é data')).toBe('')
  })

  it('contagens', () => {
    const agora = Date.parse('2026-11-05T12:00:00Z')
    expect(segundosAte('2026-11-05T12:04:30Z', agora)).toBe(270)
    expect(segundosAte('2026-11-05T11:00:00Z', agora)).toBe(0)
    expect(relogio(270)).toBe('4:30')
    expect(relogio(3725)).toBe('1:02:05')
    expect(haQuanto('2026-11-05T11:00:00Z', agora)).toBe('há 1 h')
    expect(haQuanto('2026-11-03T12:00:00Z', agora)).toBe('há 2 dias')
  })
})

describe('papéis (só para esconder botões; quem barra é o serviço)', () => {
  it('repor: logística e gestão; ajustar: auditor e gestão; detalhe do resgate: logística', () => {
    expect([podeRepor(['logistica']), podeRepor(['gestao']), podeRepor(['auditor'])]).toEqual([true, true, false])
    expect([podeAjustar(['auditor']), podeAjustar(['gestao']), podeAjustar(['logistica'])]).toEqual([true, true, false])
    expect([ehLogistica(['logistica']), ehLogistica(['gestao'])]).toEqual([true, false])
  })

  it('faixas: só o administrador (eu.adm); auditor e gestão sem a marca, não', () => {
    expect(podeEditarFaixas({ adm: true })).toBe(true)
    expect(podeEditarFaixas({ adm: false })).toBe(false)
    expect(podeEditarFaixas(null)).toBe(false)
  })

  it('recusas que releem a lista dos prêmios: idem usado e faixa com brindes', () => {
    expect([releDepoisDaFalha('faixa_com_brindes'), releDepoisDaFalha('idem_reutilizado')]).toEqual([true, true])
    expect([releDepoisDaFalha('sem_permissao'), releDepoisDaFalha('erro_interno')]).toEqual([false, false])
  })
})

describe('filtros da logística (L1)', () => {
  it('logística abre em aprovado (o que o auditor aprovou); gestão em todos; status=todos tira o filtro', () => {
    expect(filtroDaLogistica({}, true)).toEqual({ status: 'aprovado' })
    // auditoria_resgates: o pedido em conferência não é estado da logística.
    expect(filtroDaLogistica({ status: 'solicitado' }, true)).toEqual({})
    expect(filtroDaLogistica({}, false)).toEqual({})
    expect(filtroDaLogistica({ status: 'todos' }, true)).toEqual({})
    expect(filtroDaLogistica({ status: 'enviado' }, false)).toEqual({ status: 'enviado' })
    // resgate_confirmado: a concessão disponível (e o legado aguardando_endereco) não é estado da logística.
    expect(filtroDaLogistica({ status: 'disponivel' }, true)).toEqual({})
    expect(filtroDaLogistica({ status: 'aguardando_endereco' }, true)).toEqual({})
  })

  it('protocolo e cursor fora do formato são ignorados', () => {
    expect(filtroDaLogistica({ status: 'todos', protocolo: 'baly-2026-000123' }, true)).toEqual({
      protocolo: 'BALY-2026-000123',
    })
    expect(filtroDaLogistica({ status: 'todos', protocolo: 'ana@teste.local', cursor: '<x>' }, true)).toEqual({})
  })

  it('URL da próxima página mantém os filtros', () => {
    expect(urlDaLogistica({ status: 'aprovado' }, 'YTEy')).toBe('/admin/resgates?status=aprovado&cursor=YTEy')
    expect(urlDaLogistica({}, 'YTEy')).toBe('/admin/resgates?status=todos&cursor=YTEy')
  })

  it('próximo passo e cancelável', () => {
    expect(proximoPasso('solicitado')).toBeNull()
    expect(proximoPasso('aprovado')).toBe('separado')
    expect(proximoPasso('separado')).toBe('enviado')
    expect(proximoPasso('enviado')).toBe('entregue')
    expect(proximoPasso('entregue')).toBeNull()
    expect(proximoPasso('aguardando_endereco')).toBeNull()
    expect(
      (['aguardando_endereco', 'solicitado', 'aprovado', 'separado', 'enviado', 'entregue'] as const).map(cancelavel),
    ).toEqual([true, false, true, true, false, false])
  })
})
