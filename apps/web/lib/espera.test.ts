import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getRedirectUrl, unstable_getResponseFromNextConfig } from 'next/experimental/testing/server'
import { describe, expect, test } from 'vitest'
import config from '../next.config.ts'
import { redirecionamentosDaEspera } from './espera.ts'

/**
 * 09/11 (P-280): página de espera no promobaly.com.br. Todo o site, até a área de quem está logado, vai para `/espera`;
 * o painel da equipe e o `vai-de-baly.vercel.app` (testes) continuam. Testado pela configuração de verdade do site.
 */
async function destino(url: string): Promise<{ status: number; para: string | null }> {
  const resposta = await unstable_getResponseFromNextConfig({ url, nextConfig: config })
  return { status: resposta.status, para: getRedirectUrl(resposta) }
}

const OFICIAL = 'https://promobaly.com.br'

describe('página de espera do promobaly.com.br', () => {
  test.each([
    '/',
    '/entrar',
    '/cadastro',
    '/verificar',
    '/recuperar-senha',
    '/premios',
    '/regulamento',
    '/regulamento.pdf',
    '/app',
    '/app/cupom',
    '/app/historico?aba=pontos',
    '/administrar',
    '/esperando',
  ])('%s vai para a espera, com redirecionamento temporário (307)', async (caminho) => {
    const { status, para } = await destino(OFICIAL + caminho)
    expect(status).toBe(307)
    expect(para).not.toBeNull()
    expect(new URL(para ?? '').pathname).toBe('/espera')
  })

  test('quem já está logado também cai na espera', async () => {
    const resposta = await unstable_getResponseFromNextConfig({
      url: `${OFICIAL}/app/brindes`,
      nextConfig: config,
      cookies: { 'sb-sessao': 'qualquer' },
    })
    expect(resposta.status).toBe(307)
  })

  test('o www também cai na espera', async () => {
    expect((await destino('https://www.promobaly.com.br/app')).status).toBe(307)
  })

  test.each([
    '/espera',
    '/admin',
    '/admin/entrar',
    '/admin/moderacao',
    '/api/cron/limpar-fotos',
    '/_next/static/chunks/app.js',
    '/_vercel/insights/script.js',
    '/img/acesso/capa-desktop-1000.webp',
    '/fonts/montserrat-400.woff2',
    '/.well-known/acme-challenge/x',
  ])('%s continua no promobaly.com.br (a espera, o painel, os crons e os arquivos)', async (caminho) => {
    const { status, para } = await destino(OFICIAL + caminho)
    expect(para).toBeNull()
    expect(status).not.toBe(307)
    expect(status).not.toBe(308)
  })

  test.each(['/', '/app/cupom', '/entrar'])('no vai-de-baly.vercel.app, %s segue normal (testes)', async (caminho) => {
    expect((await destino(`https://vai-de-baly.vercel.app${caminho}`)).para).toBeNull()
  })

  test('desligada, não redireciona nada; ligada, nunca é permanente', () => {
    expect(redirecionamentosDaEspera(false)).toEqual([])
    for (const r of redirecionamentosDaEspera(true)) expect(r.permanent).toBe(false)
  })

  test('a página de espera não tem link para fora (nem o regulamento) e traz o texto aprovado', () => {
    const pagina = readFileSync(join(import.meta.dirname, '..', 'app', 'espera', 'page.tsx'), 'utf8')
    expect(pagina).not.toMatch(/<a\b|<Link\b|href=/)
    expect(pagina.replace(/\s+/g, ' ')).toContain(
      'Estamos preparando tudo para você. A campanha Vai de Baly já vale para compras a partir de 05/11/2026: guarde seus cupons fiscais. Voltamos em breve!',
    )
  })
})
