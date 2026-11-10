import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getRedirectUrl, unstable_getResponseFromNextConfig } from 'next/experimental/testing/server'
import { describe, expect, test } from 'vitest'
import config from '../next.config.ts'
import { redirecionamentosDaEspera } from './espera.ts'

/**
 * 09/11 (P-280): página de espera no promobaly.com.br. Todo o site, até a área de quem está logado, vai para `/espera`;
 * o painel da equipe e o `vai-de-baly.vercel.app` (testes) continuam. Desligada no mesmo dia, na reabertura: os testes
 * do redirecionamento usam a configuração do site com a espera ligada à força, para valerem se ela voltar.
 */
const COM_ESPERA = { ...config, redirects: () => Promise.resolve(redirecionamentosDaEspera(true)) }

async function destino(url: string): Promise<{ status: number; para: string | null }> {
  const resposta = await unstable_getResponseFromNextConfig({ url, nextConfig: COM_ESPERA })
  return { status: resposta.status, para: getRedirectUrl(resposta) }
}

const OFICIAL = 'https://promobaly.com.br'

describe('reabertura (09/11): a espera está desligada no site de verdade', () => {
  test.each(['/', '/entrar', '/cadastro', '/app/cupom', '/regulamento', '/recuperar-senha'])(
    '%s no promobaly.com.br não vai para a espera',
    async (caminho) => {
      const resposta = await unstable_getResponseFromNextConfig({ url: OFICIAL + caminho, nextConfig: config })
      expect(getRedirectUrl(resposta)).toBeNull()
    },
  )
})

describe('página de espera do promobaly.com.br (quando ligada)', () => {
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
      nextConfig: COM_ESPERA,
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

  // 09/11: no ar, o JavaScript e o CSS do painel (`/_next/static/…`) iam para a espera e o login do painel quebrava
  // ("Algo deu errado"). O teste acima não via: o testador do Next protege o `/_next/` sozinho, e a Vercel monta o
  // redirecionamento do padrão bruto, sem essa proteção. Aqui, o padrão como a Vercel o usa.
  test.each([
    '/_next/static/immutable/chunks/2pt369w5x5gqk.js',
    '/_next/static/immutable/chunks/0qtqas2t2213a.css',
    '/_next/static/media/fonte.woff2',
    '/_next/image',
    '/admin/entrar',
    '/api/cron/enviar-emails',
    '/img/selo-mini.webp',
    '/fonts/montserrat-400.woff2',
    '/espera',
  ])('o padrão bruto (como a Vercel o usa) deixa %s de fora', (caminho) => {
    for (const r of redirecionamentosDaEspera(true)) {
      expect(new RegExp(`^${r.source}$`, 'i').test(caminho)).toBe(false)
    }
  })

  test.each(['/', '/app/cupom', '/entrar', '/regulamento.pdf'])('o padrão bruto pega %s', (caminho) => {
    const [r] = redirecionamentosDaEspera(true)
    expect(r).toBeDefined()
    expect(new RegExp(`^${r?.source ?? ''}$`, 'i').test(caminho)).toBe(true)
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
