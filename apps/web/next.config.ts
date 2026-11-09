import type { NextConfig } from 'next'
import {
  CABECALHOS_DO_PAINEL,
  CABECALHOS_GLOBAIS,
  CABECALHOS_PRIVADOS,
  CSP_DAS_IMAGENS,
  cspPublica,
  origemSupabaseDoProcesso,
} from './lib/cabecalhos.ts'
import { redirecionamentosDaEspera } from './lib/espera.ts'

/**
 * Configuração do site (arquitetura do apps/web §4 e §6).
 *
 * - CSP: as páginas públicas (estáticas) recebem a política fixa daqui; `/app` e `/admin` recebem a com nonce do
 *   `proxy.ts` e ficam fora deste `source` (duas CSPs na mesma resposta seriam somadas pelo navegador).
 * - `images.unoptimized`: sem `sharp` (o servidor não decodifica imagem, S1); `/_next/image` responde 404.
 * - Server Actions só da própria origem (`allowedOrigins` vazio; o Next confere o `Origin`).
 * - `agentRules: false`: o `next dev` não escreve `AGENTS.md` no projeto (as regras dos agentes são o CLAUDE.md).
 * - brindes_especificacao: a foto dos brindes vem do bucket público do Supabase; a origem (a mesma da CSP de `/app`,
 *   lida das variáveis do servidor no build) entra só no `img-src` das páginas públicas.
 */
const ambiente = {
  desenvolvimento: process.env.NODE_ENV === 'development',
  naVercel: process.env.VERCEL === '1',
  origemSupabase: origemSupabaseDoProcesso(process.env),
}

const config: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  transpilePackages: ['@baly/core'],
  images: { unoptimized: true },
  agentRules: false,
  experimental: { serverActions: { allowedOrigins: [] } },
  // Página de espera do promobaly.com.br (09/11, P-280): `lib/espera.ts`.
  redirects() {
    return Promise.resolve(redirecionamentosDaEspera())
  },
  headers() {
    return Promise.resolve([
      { source: '/:caminho*', headers: [...CABECALHOS_GLOBAIS] },
      {
        source: '/((?!app(?:/|$)|admin(?:/|$)).*)',
        headers: [{ key: 'Content-Security-Policy', value: cspPublica(ambiente) }],
      },
      { source: '/app/:caminho*', headers: [...CABECALHOS_PRIVADOS] },
      { source: '/admin/:caminho*', headers: [...CABECALHOS_PRIVADOS, ...CABECALHOS_DO_PAINEL] },
      // Por último: no mesmo caminho, o cabeçalho de uma regra posterior substitui o da anterior.
      { source: '/img/:caminho*', headers: [{ key: 'Content-Security-Policy', value: CSP_DAS_IMAGENS }] },
    ])
  },
}

export default config
