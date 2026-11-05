import { describe, expect, test } from 'vitest'
import { contexto, montarResgate } from '../resgate/dubles.fixture.ts'
import { admin } from './index.ts'

/**
 * Canal de atendimento (brindes_especificacao): só o administrador grava `suporte_url`, só `https://` ou `mailto:`, até
 * 300 caracteres; o Zod barra antes do banco e o banco confere de novo (`support_url_invalid` → `canal_invalido`).
 */

type Amb = ReturnType<typeof montarResgate>
const chamar = (amb: Amb, token: string, entrada: unknown) =>
  admin.canalAtendimento(amb.deps, { entrada, token, ctx: contexto() })

function comBanco() {
  const amb = montarResgate()
  amb.responder('set_support_url', (args) => ({
    data: { ok: true, suporte_url: args.p_url ?? null, alterado: true },
    error: null,
  }))
  return amb
}

describe('admin canal (canalAtendimento)', () => {
  test('https (WhatsApp) e mailto: gravados sem espaços nas pontas; rota no registro de acesso', async () => {
    const amb = comBanco()
    expect(await chamar(amb, amb.auditor.token, { url: ' https://wa.me/5548999999999?text=Ol%C3%A1 ' })).toEqual({
      ok: true,
      dados: { suporte_url: 'https://wa.me/5548999999999?text=Ol%C3%A1', alterado: true },
    })
    expect(await chamar(amb, amb.auditor.token, { url: 'mailto:atendimento@baly.com.br' })).toMatchObject({
      ok: true,
      dados: { suporte_url: 'mailto:atendimento@baly.com.br' },
    })
    expect(amb.chamadasDe('set_support_url').map((c) => c.args.p_url)).toEqual([
      'https://wa.me/5548999999999?text=Ol%C3%A1',
      'mailto:atendimento@baly.com.br',
    ])
    expect(amb.acessos).toContain('admin.canalAtendimento')
  })

  test('nulo ou vazio tira o canal (vai nulo ao banco)', async () => {
    const amb = comBanco()
    for (const url of [null, '', '   ']) {
      expect(await chamar(amb, amb.auditor.token, { url })).toEqual({
        ok: true,
        dados: { suporte_url: null, alterado: true },
      })
    }
    expect(amb.chamadasDe('set_support_url').map((c) => c.args.p_url)).toEqual([null, null, null])
  })

  test('javascript:, data:, http:, usuário antes do host, relativo ou mais de 300 caracteres: canal_invalido', async () => {
    const amb = comBanco()
    for (const url of [
      'javascript:alert(1)',
      'JavaScript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'http://wa.me/5548999999999',
      'https://wa.me@evil.example.com/x',
      '//wa.me/55',
      '/atendimento',
      'https://wa.me/55 48',
      'mailto:sem-arroba',
      `https://wa.me/${'5'.repeat(287)}`,
      42,
    ]) {
      expect(await chamar(amb, amb.auditor.token, { url })).toEqual({
        ok: false,
        erro: 'entrada_invalida',
        campos: { url: 'canal_invalido' },
      })
    }
    expect(amb.chamadasDe('set_support_url')).toHaveLength(0)
    expect(await chamar(amb, amb.auditor.token, { url: `https://wa.me/${'5'.repeat(286)}` })).toMatchObject({
      ok: true,
    })
  })

  test('o banco também recusa (support_url_invalid → canal_invalido); não-administrador: sem_permissao', async () => {
    const amb = montarResgate()
    amb.lancar('set_support_url', 'support_url_invalid', '22023')
    expect(await chamar(amb, amb.auditor.token, { url: 'https://wa.me/55' })).toEqual({
      ok: false,
      erro: 'canal_invalido',
    })
    amb.lancar('set_support_url', 'forbidden', '42501')
    expect(await chamar(amb, amb.auditor.token, { url: 'https://wa.me/55' })).toEqual({
      ok: false,
      erro: 'sem_permissao',
    })
    for (const conta of [amb.gestao, amb.logistica, amb.leitura]) {
      expect(await chamar(amb, conta.token, { url: 'https://wa.me/55' })).toEqual({ ok: false, erro: 'sem_permissao' })
    }
    expect(await chamar(amb, amb.participante.token, { url: 'https://wa.me/55' })).toEqual({
      ok: false,
      erro: 'mfa_obrigatorio',
    })
  })

  test('entrada estrita: nada além de url', async () => {
    const amb = comBanco()
    expect(await chamar(amb, amb.auditor.token, { url: 'https://wa.me/55', chave: 'captcha_ativo' })).toMatchObject({
      ok: false,
      erro: 'entrada_invalida',
    })
  })
})
