import type { Env } from './env.ts'

/**
 * Ambiente fictício e bem formado para os testes (as variáveis da fase 0). Os valores são montados em tempo de
 * execução para que nenhum texto com cara de credencial fique escrito no repositório.
 */
export function envDeTeste(): Record<keyof Env, string> {
  const ref = 'abcdefghij0123456789'
  const chave = Buffer.alloc(32, 7).toString('base64')
  return {
    SUPABASE_PROJECT_REF: ref,
    SUPABASE_URL: `https://${ref}.supabase.co`,
    SUPABASE_PUBLISHABLE_KEY: ['sb', 'publishable', 'PUBLICAVEL-DE-TESTE-0001'].join('_'),
    SUPABASE_SECRET_KEY: ['sb', 'secret', 'SECRETA-DE-TESTE-0002'].join('_'),
    SUPABASE_DB_PASSWORD: 'SENHA-DO-BANCO-DE-TESTE-0003',
    SUPABASE_ACCESS_TOKEN: ['sbp', 'TOKEN-DE-TESTE-0004'].join('_'),
    APP_ENCRYPTION_KEY: `v1:${chave}`,
    CPF_HMAC_PEPPER: Buffer.alloc(32, 9).toString('base64'),
  }
}
