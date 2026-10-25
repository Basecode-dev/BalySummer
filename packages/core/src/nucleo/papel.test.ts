import { randomUUID } from 'node:crypto'
import { describe, expect, test, vi } from 'vitest'
import type { RespostaSql } from '../db/dbAdmin.ts'
import { criarConferidorDePapel } from './papel.ts'
import { criarVerificadorDeSessao } from './sessao.ts'

const EMISSOR = 'https://abcdefghij0123456789.supabase.co/auth/v1'
const claims = {
  iss: EMISSOR,
  sub: randomUUID(),
  session_id: randomUUID(),
  role: 'authenticated',
  aal: 'aal2',
  amr: [],
}
const verificada = await criarVerificadorDeSessao(
  { getClaims: () => Promise.resolve({ data: { claims }, error: null }) },
  { emissor: EMISSOR },
)('token-de-teste')
if (!verificada.ok) throw new Error('sessão de teste inválida')
const SESSAO = verificada.dados

const sqlQueResponde = (resposta: RespostaSql) => ({
  rpc: vi.fn<(funcao: string, args: Readonly<Record<string, unknown>>) => Promise<RespostaSql>>(() =>
    Promise.resolve(resposta),
  ),
})

describe('conferirPapel: papel_srv da frente B (P-025)', () => {
  test('passa a sessão verificada e os papéis; {ok:true} aprova', async () => {
    const sql = sqlQueResponde({ data: { ok: true }, error: null })
    expect(await criarConferidorDePapel(sql)(SESSAO, ['gestao', 'auditor'])).toEqual({ ok: true, dados: null })
    expect(sql.rpc).toHaveBeenCalledWith('papel_srv', {
      p_user_id: claims.sub,
      p_session_id: claims.session_id,
      p_papeis: ['gestao', 'auditor'],
    })
  })

  test.each([
    ['forbidden', 'sem_permissao'],
    ['not_authenticated', 'sessao_encerrada'],
    ['staff_session_expired', 'sessao_equipe_expirada'],
    ['mfa_required', 'mfa_obrigatorio'],
    ['motivo_novo', 'erro_interno'],
  ])('recusa devolvida %s → %s', async (motivo, codigo) => {
    const sql = sqlQueResponde({ data: { ok: false, motivo }, error: null })
    expect(await criarConferidorDePapel(sql)(SESSAO, ['gestao'])).toEqual({ ok: false, erro: codigo })
  })

  test('falha fechado: função ausente, erro do banco, resposta estranha ou nenhum papel pedido', async () => {
    const ausente = sqlQueResponde({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } })
    expect(await criarConferidorDePapel(ausente)(SESSAO, ['gestao'])).toEqual({ ok: false, erro: 'erro_interno' })
    const estranha = sqlQueResponde({ data: true, error: null })
    expect(await criarConferidorDePapel(estranha)(SESSAO, ['gestao'])).toEqual({ ok: false, erro: 'erro_interno' })
    const sql = sqlQueResponde({ data: { ok: true }, error: null })
    expect(await criarConferidorDePapel(sql)(SESSAO, [])).toEqual({ ok: false, erro: 'erro_interno' })
    expect(sql.rpc).not.toHaveBeenCalled()
  })
})
