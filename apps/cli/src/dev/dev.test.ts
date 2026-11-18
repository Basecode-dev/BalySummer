import { describe, expect, test, vi } from 'vitest'
import { carregarEnvApi, REF_DESENVOLVIMENTO } from '@baly/core/config'
import type { EnvApi } from '@baly/core/config'
import { criarSinais } from '@baly/core/cripto'
import { criarIpConfiavel } from '@baly/core/adaptador'
import type { Dependencias } from '@baly/core/nucleo'
import { ErroDeUso } from '../saida.ts'
import { exigirAmbienteDeDesenvolvimento } from './ambiente.ts'
import { confirmarCadastroPeloDev } from './codigoEmail.ts'
import { CODIGO_DE_SAIDA_CONTA_MANTIDA, imprimirContaMantida } from '../comandos/contaCli.ts'
import { apagarContaDeTeste } from './contaDeTeste.ts'

/** Ambiente bem formado de um projeto qualquer (montado na hora: nada com cara de credencial no repositório). */
function envDoProjeto(ref: string): EnvApi {
  return carregarEnvApi({
    SUPABASE_PROJECT_REF: ref,
    SUPABASE_URL: `https://${ref}.supabase.co`,
    SUPABASE_PUBLISHABLE_KEY: ['sb', 'publishable', 'PUBLICAVEL-DE-TESTE-0001'].join('_'),
    SUPABASE_SECRET_KEY: ['sb', 'secret', 'SECRETA-DE-TESTE-0002'].join('_'),
    APP_ENCRYPTION_KEY: `v1:${Buffer.alloc(32, 7).toString('base64')}`,
    CPF_HMAC_PEPPER: Buffer.alloc(32, 9).toString('base64'),
  })
}

const OUTRO_PROJETO = 'zzzzzzzzzzzzzzzzzzzz'
const CTX = { ip: criarIpConfiavel('2001:db8::10'), user_agent: 'teste/1.0', aparelho: 'a1' }
const sinais = criarSinais(Buffer.alloc(32, 5).toString('base64'))
/** Conta sem cupom, foto nem livro-razão: pode ser apagada (P-076). */
const SEM_CUPOM = { temCupomOuFoto: () => Promise.resolve(false) }

describe('apps/cli/src/dev: só no projeto de desenvolvimento (P-030)', () => {
  test('recusa qualquer projeto que não seja o de desenvolvimento; aceita o dev e a pilha local', () => {
    expect(() => {
      exigirAmbienteDeDesenvolvimento(envDoProjeto(OUTRO_PROJETO))
    }).toThrow(/ambiente_nao_permitido/)
    expect(() => {
      exigirAmbienteDeDesenvolvimento(envDoProjeto(REF_DESENVOLVIMENTO))
    }).not.toThrow()
    expect(() => {
      exigirAmbienteDeDesenvolvimento({ modo: 'local', ref: null })
    }).not.toThrow()
  })

  test('fora do dev, o atalho do código para antes de qualquer chamada ao Auth ou ao banco', async () => {
    const generateLink = vi.fn()
    const haPendente = vi.fn(() => Promise.resolve(true))
    const deps = { sinais: () => sinais } as unknown as Dependencias
    await expect(
      confirmarCadastroPeloDev(
        envDoProjeto(OUTRO_PROJETO),
        deps,
        { email: 'a@teste.local', senha: 'senha-de-teste-1', ctx: CTX },
        {
          admin: { generateLink },
          haPendente,
        },
      ),
    ).rejects.toThrow(/ambiente_nao_permitido/)
    expect(generateLink).not.toHaveBeenCalled()
    expect(haPendente).not.toHaveBeenCalled()
  })

  test('sem cadastro pendente → cadastro_expirado, sem gerar link (o magiclink criaria um usuário)', async () => {
    const generateLink = vi.fn()
    const deps = { sinais: () => sinais } as unknown as Dependencias
    const r = await confirmarCadastroPeloDev(
      envDoProjeto(REF_DESENVOLVIMENTO),
      deps,
      { email: 'a@teste.local', senha: 'senha-de-teste-1', ctx: CTX },
      { admin: { generateLink }, haPendente: () => Promise.resolve(false) },
    )
    expect(r).toEqual({ ok: false, erro: 'cadastro_expirado' })
    expect(generateLink).not.toHaveBeenCalled()
  })

  test('confirma pelo hash do token e pelo serviço; o código e o hash nunca voltam', async () => {
    const HASH = 'hash-secreto-do-link'
    const generateLink = vi.fn(() =>
      Promise.resolve({
        data: { properties: { hashed_token: HASH, verification_type: 'signup', email_otp: '12345678' } },
        error: null,
      }),
    )
    const verifyOtp = vi.fn(() =>
      Promise.resolve({
        data: {
          session: {
            access_token: 'acesso-novo',
            refresh_token: 'renova',
            expires_at: 2_000_000_000,
            expires_in: 3600,
          },
        },
        error: null,
      }),
    )
    const rpc = vi.fn()
    const deps = {
      sinais: () => sinais,
      auth: () => ({ verifyOtp }),
      verificarSessao: () => Promise.resolve({ ok: false, erro: 'sessao_encerrada' }),
      sql: { rpc },
    } as unknown as Dependencias
    const r = await confirmarCadastroPeloDev(
      envDoProjeto(REF_DESENVOLVIMENTO),
      deps,
      { email: 'A@Teste.Local', senha: 'senha-de-teste-1', ctx: CTX },
      {
        admin: { generateLink },
        haPendente: (hash) => Promise.resolve(hash === sinais.hash('email', 'a@teste.local')),
      },
    )
    // 17/11: o link é de `signup`, com a senha do cadastro (o mesmo tipo do código da produção). O `magiclink` fazia o
    // Auth apagar a senha da conta pendente, e a persona não entrava mais.
    expect(generateLink).toHaveBeenCalledWith({ type: 'signup', email: 'a@teste.local', password: 'senha-de-teste-1' })
    expect(verifyOtp).toHaveBeenCalledWith({ token_hash: HASH, type: 'signup' })
    // O token novo passou pelo serviço (aqui, o dublê da sessão recusa): o resultado é o do serviço.
    expect(r).toEqual({ ok: false, erro: 'sessao_encerrada' })
    expect(JSON.stringify(r)).not.toContain(HASH)
    expect(JSON.stringify(r)).not.toContain('12345678')
  })

  test('só e-mail @teste.local', async () => {
    const deps = { sinais: () => sinais } as unknown as Dependencias
    await expect(
      confirmarCadastroPeloDev(envDoProjeto(REF_DESENVOLVIMENTO), deps, {
        email: 'alguem@gmail.com',
        senha: 'senha-de-teste-1',
        ctx: CTX,
      }),
    ).rejects.toThrow(ErroDeUso)
  })
})

describe('conta apagar-teste: só a conta de teste da própria sessão', () => {
  const env = envDoProjeto(REF_DESENVOLVIMENTO)
  const ID = '0b8f4f6e-1f2a-4c3d-9e8f-123456789abc'

  test('confere o e-mail no Auth antes de apagar', async () => {
    const deleteUser = vi.fn(() => Promise.resolve({ error: null }))
    const admin = {
      getUserById: () => Promise.resolve({ data: { user: { email: 'outra@teste.local' } }, error: null }),
      deleteUser,
    }
    await expect(apagarContaDeTeste(env, { user_id: ID, email: 'a@teste.local' }, SEM_CUPOM, admin)).rejects.toThrow(
      'não confere',
    )
    expect(deleteUser).not.toHaveBeenCalled()
  })

  test('apaga a conta certa; conta que já não existe não é erro', async () => {
    const deleteUser = vi.fn(() => Promise.resolve({ error: null }))
    const certa = {
      getUserById: () => Promise.resolve({ data: { user: { email: 'a@teste.local' } }, error: null }),
      deleteUser,
    }
    expect(await apagarContaDeTeste(env, { user_id: ID, email: 'a@teste.local' }, SEM_CUPOM, certa)).toBe('apagada')
    expect(deleteUser).toHaveBeenCalledWith(ID)
    const sumida = {
      getUserById: () => Promise.resolve({ data: { user: null }, error: { status: 404, code: 'user_not_found' } }),
      deleteUser,
    }
    expect(await apagarContaDeTeste(env, { user_id: ID, email: 'a@teste.local' }, SEM_CUPOM, sumida)).toBe(
      'nao_encontrada',
    )
  })

  test('P-076: conta de teste com cupom ou foto fica no dev, sem chamar o deleteUser (que daria HTTP 500)', async () => {
    const deleteUser = vi.fn(() => Promise.resolve({ error: { status: 500, code: 'unexpected_failure' } }))
    const admin = {
      getUserById: () => Promise.resolve({ data: { user: { email: 'a@teste.local' } }, error: null }),
      deleteUser,
    }
    const comCupom = { temCupomOuFoto: vi.fn(() => Promise.resolve(true)) }
    expect(await apagarContaDeTeste(env, { user_id: ID, email: 'a@teste.local' }, comCupom, admin)).toBe('mantida')
    expect(comCupom.temCupomOuFoto).toHaveBeenCalledWith(ID)
    expect(deleteUser).not.toHaveBeenCalled()
  })

  test('P-076: a saída da conta mantida é clara, com código de saída próprio, também no --json', () => {
    let escrito = ''
    const capturar = (texto: string | Uint8Array) => {
      escrito += String(texto)
      return true
    }
    vi.spyOn(process.stdout, 'write').mockImplementation(capturar)
    vi.spyOn(process.stderr, 'write').mockImplementation(capturar)
    try {
      expect(imprimirContaMantida(true)).toBe(CODIGO_DE_SAIDA_CONTA_MANTIDA)
      expect(JSON.parse(escrito)).toEqual({
        ok: false,
        erro: 'conta_teste_mantida',
        mensagem: 'Conta de teste com cupom fica no dev (decisão P-076): não foi apagada.',
      })
      escrito = ''
      expect(imprimirContaMantida(false)).toBe(3)
      expect(escrito).toContain('decisão P-076')
      expect(escrito).not.toContain('HTTP 500')
    } finally {
      vi.restoreAllMocks()
    }
  })

  test('recusa fora do dev e e-mail que não é de teste', async () => {
    const admin = { getUserById: vi.fn(), deleteUser: vi.fn() }
    await expect(
      apagarContaDeTeste(envDoProjeto(OUTRO_PROJETO), { user_id: ID, email: 'a@teste.local' }, SEM_CUPOM, admin),
    ).rejects.toThrow(/ambiente_nao_permitido/)
    await expect(apagarContaDeTeste(env, { user_id: ID, email: 'a@gmail.com' }, SEM_CUPOM, admin)).rejects.toThrow(
      ErroDeUso,
    )
    expect(admin.getUserById).not.toHaveBeenCalled()
  })
})
