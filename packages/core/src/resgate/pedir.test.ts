import { describe, expect, test } from 'vitest'
import { contexto, montarResgate } from './dubles.fixture.ts'
import { resgate } from './index.ts'

function pedir(amb: ReturnType<typeof montarResgate>, dados: Record<string, unknown>, token?: string | null) {
  return resgate.pedir(amb.deps, {
    entrada: dados,
    token: token === undefined ? amb.participante.token : token,
    ctx: contexto(),
  })
}

describe('resgate pedir desligado (S-09; regulamento 8.1 e 8.8): os brindes vêm das faixas, sem pedido', () => {
  test('com a sessão válida, sempre resgate_desativado; o redeem confere a sessão no banco', async () => {
    const amb = montarResgate()
    amb.lancar('redeem', 'resgate_desativado')
    expect(await pedir(amb, { premio_id: 3 })).toEqual({ ok: false, erro: 'resgate_desativado' })
    const [chamada] = amb.chamadasDe('redeem')
    expect(chamada?.args.p_user_id).toBe(amb.participante.uid)
    expect(chamada?.args.p_session_id).toBe(amb.participante.sid)
    // Nada de endereço, senha nem Auth: não há o que proteger.
    expect(chamada?.args.p_endereco_enc).toBeNull()
    expect(amb.signIns).toHaveLength(0)
  })

  test('mesmo que o banco aceitasse (dublê), o serviço não devolve resgate', async () => {
    const amb = montarResgate()
    amb.responder('redeem', () => ({ data: { ok: true, id: 1 }, error: null }))
    expect(await pedir(amb, { premio_id: 3 })).toEqual({ ok: false, erro: 'resgate_desativado' })
  })

  test('sessão encerrada → sessao_encerrada; sem token → nao_autenticado', async () => {
    const amb = montarResgate()
    amb.lancar('redeem', 'not_authenticated', '28000')
    expect(await pedir(amb, { premio_id: 3 })).toEqual({ ok: false, erro: 'sessao_encerrada' })
    expect(await pedir(amb, { premio_id: 3 }, null)).toEqual({ ok: false, erro: 'nao_autenticado' })
  })

  test('campos do pedido antigo (endereço, senha, idem) → entrada_invalida; nada roda', async () => {
    const amb = montarResgate()
    const r = await pedir(amb, { premio_id: 3, senha: 'x', idem: crypto.randomUUID() })
    expect(r.ok).toBe(false)
    expect(r.ok ? '' : r.erro).toBe('entrada_invalida')
    expect(amb.chamadas).toHaveLength(0)
  })
})
