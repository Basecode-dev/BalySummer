import { randomUUID } from 'node:crypto'
import { describe, expect, test, vi } from 'vitest'
import type { RespostaSql } from '../db/dbAdmin.ts'
import { limparPendentes } from './limpeza.ts'
import type { AdminDaLimpeza } from './limpeza.ts'

/** Dublê: o que `signup_pending_expired` devolve e o Auth de administração (quem foi apagado). */
function montar(usuarios: { id: string; convidadoHaMs?: number }[], erroSql: RespostaSql['error'] = null) {
  const apagados: string[] = []
  const rpc = vi.fn((): Promise<RespostaSql> =>
    Promise.resolve(
      erroSql === null
        ? { data: { usuarios: usuarios.map((u) => u.id) }, error: null }
        : { data: null, error: erroSql },
    ),
  )
  const deleteUser = vi.fn((id: string) => {
    apagados.push(id)
    return Promise.resolve({ error: null })
  })
  const admin: AdminDaLimpeza = {
    getUserById: vi.fn((id: string) => {
      const u = usuarios.find((x) => x.id === id)
      const invited_at =
        u?.convidadoHaMs === undefined ? undefined : new Date(Date.now() - u.convidadoHaMs).toISOString()
      return Promise.resolve({ data: { user: u === undefined ? null : { id, invited_at } }, error: null })
    }),
    deleteUser,
  }
  return { rpc, admin, apagados, deleteUser }
}

describe('job limpar-pendentes (S01-16, P-070)', () => {
  test('pendente vencido → o usuário do Auth é apagado; convite aberto (< 24 h) fica', async () => {
    const vencido = randomUUID()
    const convidado = randomUUID()
    const { rpc, admin, apagados } = montar([{ id: vencido }, { id: convidado, convidadoHaMs: 3600_000 }])
    const r = await limparPendentes({ rpc, admin }, { limite: 50 })
    expect(rpc).toHaveBeenCalledWith('signup_pending_expired', { p_limite: 50 })
    expect(apagados).toEqual([vencido])
    expect(r).toEqual({ encontrados: 2, apagados: 1, poupados: 1, falhas: 0 })
  })

  test('--ensaiar: conta quem seria apagado e não apaga ninguém no Auth', async () => {
    const { rpc, admin, apagados, deleteUser } = montar([{ id: randomUUID() }, { id: randomUUID() }])
    expect(await limparPendentes({ rpc, admin }, { ensaiar: true })).toEqual({
      encontrados: 2,
      apagados: 0,
      poupados: 0,
      falhas: 0,
    })
    expect(apagados).toEqual([])
    expect(deleteUser).not.toHaveBeenCalled()
  })

  test('erro do banco → lança sem a mensagem do banco; resposta estranha → lança', async () => {
    const { rpc, admin } = montar([], { code: '42501', message: 'permission denied for table users' })
    await expect(limparPendentes({ rpc, admin }, {})).rejects.toThrow(/^signup_pending_expired: sqlstate 42501$/)
    const estranho = vi.fn(() => Promise.resolve({ data: { usuarios: ['não é uuid'] }, error: null }))
    await expect(limparPendentes({ rpc: estranho, admin }, {})).rejects.toThrow()
  })
})
