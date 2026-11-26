import { describe, expect, test } from 'vitest'
import {
  ASSUNTO_DA_EXCLUSAO,
  ASSUNTO_DO_BRINDE_NAO_ENTREGUE,
  ASSUNTO_DO_LGPD_LIBERADO,
  ASSUNTO_DO_LGPD_RESPONDIDO,
  ASSUNTO_DO_RESGATE,
  CAMPANHA,
  conteudoDoEmail,
  emailDaExclusao,
  emailDoBrindeNaoEntregue,
  emailDoLgpdLiberado,
  emailDoLgpdRespondido,
  emailDoResgateConfirmado,
  escaparHtml,
  formatarData,
  limparTexto,
  MODELOS_DE_EMAIL,
} from './modelos.ts'

/** Os dados como a fila os guarda (`private.email_saida.dados`, modelo `resgate_confirmado`). */
function brinde(extra: Record<string, unknown> = {}) {
  return {
    protocolo: 'BALY-2026-000123',
    nome: 'Ioiô Baly',
    modelo: 'Ioiô azul',
    faixa_pontos: 30,
    prazo_postagem_ate: '2026-12-05T19:14:28.123456+00:00',
    ...extra,
  }
}

describe('escaparHtml e limparTexto: todo valor da fila', () => {
  test('os cinco caracteres do HTML viram entidades', () => {
    expect(escaparHtml(`<script>alert("x")</script> & 'a'`)).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;a&#39;',
    )
  })

  test('controle, quebra de linha e separador Unicode viram espaço (nada de cabeçalho ou linha injetada)', () => {
    expect(limparTexto('Ioiô\r\nBcc: x@y.z\u0000 fim\u0085')).toBe('Ioiô Bcc: x@y.z fim')
    expect(escaparHtml('a\n<b>')).toBe('a &lt;b&gt;')
  })
})

describe('e-mail do resgate confirmado', () => {
  test('um brinde: protocolo, nome, modelo, faixa e prazo em Brasília; assunto fixo; aviso de automático', () => {
    const e = emailDoResgateConfirmado({ brindes: [brinde()] })
    expect(e).not.toBeNull()
    if (e === null) return
    expect(e.assunto).toBe(ASSUNTO_DO_RESGATE)
    expect(e.assunto).toBe(`Resgate confirmado · ${CAMPANHA}`)
    for (const parte of ['BALY-2026-000123', 'Ioiô Baly', 'Ioiô azul', 'faixa de 30 pontos', '05/12/2026']) {
      expect(e.texto).toContain(parte)
      expect(e.html).toContain(parte)
    }
    expect(e.texto).toContain(CAMPANHA)
    expect(e.texto).toContain('e-mail automático')
    expect(e.html).toContain('e-mail automático')
    expect(e.texto).toContain('seu brinde')
    expect(e.html.startsWith('<!doctype html>')).toBe(true)
  })

  test('nenhum link (nem de login) e nenhum dado pessoal no texto ou no HTML', () => {
    const e = emailDoResgateConfirmado({ brindes: [brinde()] })
    for (const corpo of [e?.texto ?? '', e?.html ?? '']) {
      expect(corpo).not.toMatch(/https?:|href=|<a\b|www\.|\.com\.br\/|entrar\?|login/i)
      expect(corpo).not.toMatch(/@/)
    }
  })

  test('vários brindes (confirmados antes do envio): todos, no plural', () => {
    const e = emailDoResgateConfirmado({
      brindes: [brinde(), brinde({ protocolo: 'BALY-2026-000124', nome: 'Cooler Baly', faixa_pontos: 75 })],
    })
    expect(e?.texto).toContain('seus brindes')
    expect(e?.texto).toContain('BALY-2026-000124')
    expect(e?.html.match(/<li /g)).toHaveLength(2)
  })

  test('nome com HTML ou quebra de linha (o administrador edita o nome da faixa) sai escapado', () => {
    const e = emailDoResgateConfirmado({
      brindes: [brinde({ nome: '<img src=x onerror=alert(1)>', modelo: 'Kit "A" & B\r\nX-Header: y' })],
    })
    expect(e?.html).not.toContain('<img')
    expect(e?.html).toContain('&lt;img src=x onerror=alert(1)&gt;')
    expect(e?.html).toContain('Kit &quot;A&quot; &amp; B X-Header: y')
    expect(e?.texto).not.toMatch(/\r|\nX-Header/)
  })

  test('dados fora da forma → null (nada é enviado com dado inesperado)', () => {
    expect(emailDoResgateConfirmado(null)).toBeNull()
    expect(emailDoResgateConfirmado({ brindes: [] })).toBeNull()
    expect(emailDoResgateConfirmado({ brindes: [brinde({ email: 'x@teste.local' })] })).toBeNull()
    expect(emailDoResgateConfirmado({ brindes: [brinde()], cpf: '12345678909' })).toBeNull()
    expect(emailDoResgateConfirmado({ brindes: [brinde({ protocolo: 'C-1' })] })).toBeNull()
    expect(emailDoResgateConfirmado({ brindes: [brinde({ prazo_postagem_ate: 'amanhã' })] })).toBeNull()
    expect(conteudoDoEmail('outro_modelo', { brindes: [brinde()] })).toBeNull()
  })

  test('a data do prazo é a de Brasília (o fim do dia em UTC ainda é o dia anterior aqui)', () => {
    expect(formatarData('2026-12-06T02:30:00Z')).toBe('05/12/2026')
  })
})

/** Nenhum link (nem de login) e nenhum endereço de e-mail no texto ou no HTML. */
function semLinkNemEmail(e: { texto: string; html: string } | null) {
  expect(e).not.toBeNull()
  for (const corpo of [e?.texto ?? '', e?.html ?? '']) {
    expect(corpo).not.toMatch(/https?:|href=|<a\b|www\.|\.com\.br\/|entrar\?|login/i)
    expect(corpo).not.toMatch(/@/)
  }
}

describe('e-mails do atendimento LGPD (S-10): só o protocolo, sem link e sem dado pessoal', () => {
  test('lgpd_liberado: o texto aprovado, a data em Brasília, o aviso de automático e o rodapé', () => {
    const e = conteudoDoEmail('lgpd_liberado', { protocolo: 'LGPD-000123', disponivel_ate: '2026-11-20T02:30:00Z' })
    expect(e?.assunto).toBe(ASSUNTO_DO_LGPD_LIBERADO)
    expect(e?.assunto).toBe(`Seus dados estão prontos · ${CAMPANHA}`)
    expect(e?.texto).toContain(
      'A cópia dos seus dados pedida no protocolo LGPD-000123 está pronta. Para baixar, entre na sua conta no site da ' +
        'promoção e abra Regulamento > Seus dados. O arquivo fica disponível até 19/11/2026.',
    )
    expect(e?.html).toContain('Regulamento &gt; Seus dados')
    expect(e?.html).toContain('19/11/2026')
    // O fim do 7º dia em São Paulo, como o banco grava e manda na fila (jsonb do timestamptz): o próprio dia 19/11.
    const doBanco = emailDoLgpdLiberado({ protocolo: 'LGPD-000123', disponivel_ate: '2026-11-20T02:59:59+00:00' })
    expect(doBanco?.texto).toContain('O arquivo fica disponível até 19/11/2026.')
    for (const corpo of [e?.texto ?? '', e?.html ?? '']) {
      expect(corpo).toContain('e-mail automático')
      expect(corpo).toContain('CNPJ 01.731.172/0001-06')
    }
    semLinkNemEmail(e)
  })

  test('lgpd_respondido: só o protocolo e onde ver a resposta (o motivo fica no site)', () => {
    const e = emailDoLgpdRespondido({ protocolo: 'LGPD-000124' })
    expect(e?.assunto).toBe(ASSUNTO_DO_LGPD_RESPONDIDO)
    expect(e?.assunto).toBe(`Resposta ao seu pedido · ${CAMPANHA}`)
    expect(e?.texto).toContain(
      'Respondemos o seu pedido LGPD-000124. Para ver a resposta, entre na sua conta no site da promoção e abra ' +
        'Regulamento > Seus dados.',
    )
    expect(e?.texto).not.toMatch(/fraude|obrigação/i)
    expect(conteudoDoEmail('lgpd_respondido', { protocolo: 'LGPD-000124' })).toEqual(e)
    semLinkNemEmail(e)
  })

  test('exclusão (enviada pelo serviço, fora da fila): o texto aprovado, só com o protocolo', () => {
    const e = emailDaExclusao('LGPD-000125')
    expect(e?.assunto).toBe(ASSUNTO_DA_EXCLUSAO)
    expect(e?.assunto).toBe(`Seus dados foram excluídos · ${CAMPANHA}`)
    // O texto diz o que sai e o que fica, sem prometer mais do que a exclusão faz.
    expect(e?.texto).toContain(
      'Atendemos o seu pedido LGPD-000125: apagamos os seus dados de cadastro (nome, CPF, nascimento, celular, ' +
        'endereço e e-mail) e encerramos o acesso à sua conta. Ficam guardados os cupons enviados, os pontos, o ' +
        'registro dos brindes já entregues e os registros de acesso ao site, pelo tempo previsto no regulamento e na ' +
        'lei.',
    )
    expect(e?.texto).not.toMatch(/foram excluídos e a sua conta|só o que a lei exige/)
    expect(e?.html).toContain('LGPD-000125')
    semLinkNemEmail(e)
    expect(emailDaExclusao('LGPD-1')).toBeNull()
    expect(emailDaExclusao('<b>LGPD-000125</b>')).toBeNull()
  })

  test('Zod estrito igual ao CHECK do banco: campo a mais, protocolo fora da forma ou data ruim → null', () => {
    const certo = { protocolo: 'LGPD-000123', disponivel_ate: '2026-11-20T02:30:00Z' }
    expect(conteudoDoEmail('lgpd_liberado', certo)).not.toBeNull()
    expect(conteudoDoEmail('lgpd_liberado', { ...certo, email: 'x@teste.local' })).toBeNull()
    expect(conteudoDoEmail('lgpd_liberado', { ...certo, protocolo: 'LGPD-12345' })).toBeNull()
    expect(conteudoDoEmail('lgpd_liberado', { ...certo, protocolo: 'BALY-2026-000123' })).toBeNull()
    expect(conteudoDoEmail('lgpd_liberado', { ...certo, disponivel_ate: 'semana que vem' })).toBeNull()
    expect(conteudoDoEmail('lgpd_liberado', { protocolo: 'LGPD-000123' })).toBeNull()
    expect(conteudoDoEmail('lgpd_respondido', { protocolo: 'LGPD-000123', motivo: 'obrigacao_legal' })).toBeNull()
    expect(conteudoDoEmail('lgpd_respondido', { protocolo: '<script>' })).toBeNull()
    expect(conteudoDoEmail('lgpd_respondido', null)).toBeNull()
  })

  test('os modelos da fila: os cinco que o CHECK do banco aceita (S-12: brinde_nao_entregue; S-16: brinde_enviado)', () => {
    expect([...MODELOS_DE_EMAIL]).toEqual([
      'resgate_confirmado',
      'lgpd_liberado',
      'lgpd_respondido',
      'brinde_nao_entregue',
      'brinde_enviado',
    ])
  })
})

describe('e-mail do brinde não entregue (S-12, regulamento 9.11): só o protocolo, sem link e sem dado pessoal', () => {
  test('o texto cita as 3 tentativas e o item 9.5 (vs4; era o 9.11 da vs3), sem reenvio; aviso de automático e rodapé', () => {
    const e = conteudoDoEmail('brinde_nao_entregue', { protocolo: 'BALY-2026-000123' })
    expect(e?.assunto).toBe(ASSUNTO_DO_BRINDE_NAO_ENTREGUE)
    expect(e?.assunto).toBe(`Brinde não entregue · ${CAMPANHA}`)
    expect(e?.texto).toContain(
      'Não foi possível entregar o brinde do protocolo BALY-2026-000123: as 3 tentativas de entrega terminaram sem ' +
        'sucesso. Conforme o item 9.5 do regulamento, esgotadas as 3 tentativas, o direito a este brinde se encerra, ' +
        'sem reenvio. Para acompanhar os seus brindes, entre na sua conta no site da promoção.',
    )
    for (const corpo of [e?.texto ?? '', e?.html ?? '']) {
      expect(corpo).toContain('BALY-2026-000123')
      expect(corpo).toContain('e-mail automático')
      expect(corpo).toContain('CNPJ 01.731.172/0001-06')
    }
    expect(emailDoBrindeNaoEntregue({ protocolo: 'BALY-2026-000123' })).toEqual(e)
    semLinkNemEmail(e)
  })

  test('Zod estrito igual ao CHECK do banco: campo a mais, protocolo fora da forma ou de LGPD → null', () => {
    expect(conteudoDoEmail('brinde_nao_entregue', { protocolo: 'BALY-2026-000123', rastreio: 'BR1' })).toBeNull()
    expect(conteudoDoEmail('brinde_nao_entregue', { protocolo: 'BALY-2026-123' })).toBeNull()
    expect(conteudoDoEmail('brinde_nao_entregue', { protocolo: 'LGPD-000123' })).toBeNull()
    expect(conteudoDoEmail('brinde_nao_entregue', { protocolo: '<b>BALY-2026-000123</b>' })).toBeNull()
    expect(conteudoDoEmail('brinde_nao_entregue', { brindes: [brinde()] })).toBeNull()
    expect(conteudoDoEmail('brinde_nao_entregue', null)).toBeNull()
  })
})

describe('e-mail do brinde enviado (S-16): o código e o link de rastreio que a logística informou', () => {
  const DADOS = {
    protocolo: 'BALY-2026-000123',
    nome: '1 FD Baly Limão + Energito',
    rastreio: 'BR123456789BR',
    link: 'https://rastreamento.correios.com.br/app/index.php?objeto=BR123456789BR&x=1',
    corrigido: false,
  }

  test('o envio: assunto fixo, o brinde, o protocolo, o código e o link (texto puro e HTML escapado)', () => {
    const e = conteudoDoEmail('brinde_enviado', DADOS)
    expect(e?.assunto).toBe('Seu brinde foi enviado · Baly Energia Boa Sempre Volta')
    expect(e?.texto).toContain('1 FD Baly Limão + Energito')
    expect(e?.texto).toContain('BALY-2026-000123')
    expect(e?.texto).toContain('BR123456789BR')
    expect(e?.texto).toContain(DADOS.link)
    expect(e?.html).toContain(
      '<a href="https://rastreamento.correios.com.br/app/index.php?objeto=BR123456789BR&amp;x=1">',
    )
    expect(e?.html).toContain('rastreamento.correios.com.br')
    expect(e?.texto).toContain('não responda')
  })

  test('a correção: outro assunto, o mesmo conteúdo', () => {
    const e = conteudoDoEmail('brinde_enviado', { ...DADOS, corrigido: true })
    expect(e?.assunto).toBe('Rastreio do seu brinde atualizado · Baly Energia Boa Sempre Volta')
    expect(e?.texto).toContain('BR123456789BR')
  })

  test('o nome do brinde com HTML sai escapado', () => {
    const e = conteudoDoEmail('brinde_enviado', { ...DADOS, nome: 'Kit <b>novo</b>' })
    expect(e?.html).toContain('Kit &lt;b&gt;novo&lt;/b&gt;')
    expect(e?.html).not.toContain('<b>novo')
  })

  test('Zod estrito igual ao CHECK do banco: link fora do formato, campo a mais ou protocolo ruim → null', () => {
    for (const link of ['http://x.com', 'javascript:alert(1)', 'https://x.com/"onmouseover=1', 'https://a b.com']) {
      expect(conteudoDoEmail('brinde_enviado', { ...DADOS, link })).toBeNull()
    }
    expect(conteudoDoEmail('brinde_enviado', { ...DADOS, extra: 1 })).toBeNull()
    expect(conteudoDoEmail('brinde_enviado', { ...DADOS, protocolo: 'LGPD-000001' })).toBeNull()
    expect(conteudoDoEmail('brinde_enviado', { ...DADOS, corrigido: 'sim' })).toBeNull()
  })

  test('S-22: o envio com vários brindes lista todos, com o assunto no plural e o código uma vez', () => {
    const e = conteudoDoEmail('brinde_enviado', {
      ...DADOS,
      junto: [
        { protocolo: 'BALY-2026-000124', nome: '01 ioiô BALY' },
        { protocolo: 'BALY-2026-000125', nome: 'Kit <b>novo</b>' },
      ],
    })
    expect(e?.assunto).toBe('Seus brindes foram enviados · Baly Energia Boa Sempre Volta')
    for (const pedaco of [
      'BALY-2026-000123',
      'BALY-2026-000124',
      'BALY-2026-000125',
      '01 ioiô BALY',
      '1 FD Baly Limão',
    ]) {
      expect(e?.texto).toContain(pedaco)
    }
    expect(e?.texto).toContain('Seus 3 brindes foram enviados juntos')
    expect(e?.texto.match(/BR123456789BR/g)?.length).toBe(2)
    expect(e?.html).toContain('Kit &lt;b&gt;novo&lt;/b&gt;')
    expect(e?.html).not.toContain('<b>novo')
  })

  test('S-22: a lista junto no formato do CHECK do banco (protocolo, nome, até 19)', () => {
    const um = { protocolo: 'BALY-2026-000124', nome: 'Ioiô' }
    expect(conteudoDoEmail('brinde_enviado', { ...DADOS, junto: [] })).toBeNull()
    expect(conteudoDoEmail('brinde_enviado', { ...DADOS, junto: Array.from({ length: 20 }, () => um) })).toBeNull()
    expect(conteudoDoEmail('brinde_enviado', { ...DADOS, junto: [{ ...um, protocolo: 'X' }] })).toBeNull()
    expect(conteudoDoEmail('brinde_enviado', { ...DADOS, junto: [{ ...um, extra: 1 }] })).toBeNull()
    expect(conteudoDoEmail('brinde_enviado', { ...DADOS, junto: [um] })).not.toBeNull()
  })
})
