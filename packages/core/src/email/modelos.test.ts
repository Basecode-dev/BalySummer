import { describe, expect, test } from 'vitest'
import {
  ASSUNTO_DO_RESGATE,
  CAMPANHA,
  conteudoDoEmail,
  emailDoResgateConfirmado,
  escaparHtml,
  formatarData,
  limparTexto,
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
