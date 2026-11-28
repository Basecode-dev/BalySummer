import { describe, expect, test, vi } from 'vitest'

/**
 * S-23: a leitura da tela do cupom (`lerCupomDoParticipante`) chama `leituras.cupom` do núcleo (o que assina a URL de
 * 60 s da foto) só com o protocolo da rota, com a sessão do participante; erro de sessão vira o `/entrar`.
 */
const { chamar, exigirSessao, CUPOM } = vi.hoisted(() => ({
  chamar: vi.fn(),
  exigirSessao: vi.fn((r: unknown) => r),
  CUPOM: { nome: 'leituras.cupom' },
}))
vi.mock('@/lib/servicos', () => ({
  participante: () => Promise.resolve({ chamar }),
  exigirSessao,
  nucleo: () => ({ leituras: { cupom: CUPOM } }),
  publico: () => ({ chamar, leituras: {} }),
}))

const { lerCupomDoParticipante } = await import('./participante.ts')

describe('lerCupomDoParticipante', () => {
  test('pede leituras.cupom só com o protocolo e trata a sessão como a do participante', async () => {
    const resposta = { ok: true, dados: { id: 12, protocolo: 'C-12' } }
    chamar.mockResolvedValueOnce(resposta)
    expect(await lerCupomDoParticipante('C-12')).toBe(resposta)
    expect(chamar).toHaveBeenCalledExactlyOnceWith(CUPOM, { protocolo: 'C-12' })
    expect(exigirSessao).toHaveBeenCalledExactlyOnceWith(resposta, 'participante')
  })
})
