import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { carregarEnvApi, REF_DESENVOLVIMENTO } from '@baly/core/config'
import type { EnvApi } from '@baly/core/config'
import type { Dependencias } from '@baly/core/nucleo'
import { ErroDeUso } from '../saida.ts'
import { ErroAmbienteNaoPermitido } from './ambiente.ts'
import { codigoDoConvitePeloDev, exigirContaDeTesteDaEquipe, mfaComCofre } from './equipe.ts'
import {
  codigoTotp,
  codigoTotpDoSegredo,
  decodificarBase32,
  esperaAteOProximoPasso,
  gravarSegredoTotp,
  lerSegredoTotp,
  medirDesvioDoRelogio,
} from './totp.ts'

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
const DEV = envDoProjeto(REF_DESENVOLVIMENTO)

const pastas: string[] = []
afterEach(() => {
  for (const pasta of pastas.splice(0)) rmSync(pasta, { recursive: true, force: true })
  vi.useRealTimers()
})

describe('TOTP de teste por RFC 6238 com node:crypto (S02-V1)', () => {
  // RFC 6238, apêndice B: chaves ASCII de 20, 32 e 64 bytes, códigos de 8 dígitos, passo de 30 s.
  const SHA1 = Buffer.from('12345678901234567890')
  const SHA256 = Buffer.from('12345678901234567890123456789012')
  const SHA512 = Buffer.from('1234567890123456789012345678901234567890123456789012345678901234')
  test.each([
    [59, '94287082', '46119246', '90693936'],
    [1111111109, '07081804', '68084774', '25091201'],
    [1111111111, '14050471', '67062674', '99943326'],
    [1234567890, '89005924', '91819424', '93441116'],
    [2000000000, '69279037', '90698825', '38618901'],
    [20000000000, '65353130', '77737706', '47863826'],
  ])('T = %i s', (segundos, sha1, sha256, sha512) => {
    const t = segundos * 1000
    expect(codigoTotp(SHA1, t, { digitos: 8 })).toBe(sha1)
    expect(codigoTotp(SHA256, t, { digitos: 8, algoritmo: 'sha256' })).toBe(sha256)
    expect(codigoTotp(SHA512, t, { digitos: 8, algoritmo: 'sha512' })).toBe(sha512)
  })

  test('segredo em base32 (o formato do Auth) e 6 dígitos', () => {
    expect(decodificarBase32('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ').toString()).toBe('12345678901234567890')
    expect(codigoTotpDoSegredo('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59_000)).toBe('287082')
    expect(() => decodificarBase32('não-é-base32')).toThrow()
  })

  test('relógio da máquina ~2 min atrasado: o desvio medido pela hora do servidor compensa', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-27T12:00:00.000Z'))
    const servidor = new Date('2026-10-27T12:01:59.000Z').toUTCString()
    const buscar = vi.fn(() => Promise.resolve(new Response(null, { status: 401, headers: { date: servidor } })))
    const desvio = await medirDesvioDoRelogio(DEV, buscar)
    expect(desvio).toBeGreaterThan(118_000)
    expect(desvio).toBeLessThan(121_000)
    expect(buscar).toHaveBeenCalledWith(`${DEV.SUPABASE_URL}/auth/v1/health`, expect.anything())
  })

  test('desvio absurdo (mais de 10 min) ou servidor sem hora → recusa com mensagem clara', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-27T12:00:00.000Z'))
    const longe = new Date('2026-10-27T12:30:00.000Z').toUTCString()
    const comHora = vi.fn(() => Promise.resolve(new Response(null, { headers: { date: longe } })))
    await expect(medirDesvioDoRelogio(DEV, comHora)).rejects.toThrow(/relógio/i)
    const semHora = vi.fn(() => Promise.resolve(new Response(null)))
    await expect(medirDesvioDoRelogio(DEV, semHora)).rejects.toThrow(/relógio/i)
  })

  test('perto da virada do passo (últimos 3 s), espera o próximo passo', () => {
    expect(esperaAteOProximoPasso(Date.parse('2026-10-27T12:00:10.000Z'))).toBe(0)
    expect(esperaAteOProximoPasso(Date.parse('2026-10-27T12:00:28.500Z'))).toBe(1500)
  })
})

describe('cofre do segredo TOTP (só dev, fora do repositório)', () => {
  test('grava e lê junto da persona; nada é impresso; rótulo que escape da pasta é recusado', () => {
    const pasta = mkdtempSync(join(tmpdir(), 'baly-cofre-'))
    pastas.push(pasta)
    const user_id = '11111111-2222-4333-8444-555555555555'
    gravarSegredoTotp(pasta, 'ana', { user_id, fator_id: 'f1', segredo: 'JBSWY3DPEHPK3PXP' })
    expect(lerSegredoTotp(pasta, 'ana', user_id)).toEqual({ user_id, fator_id: 'f1', segredo: 'JBSWY3DPEHPK3PXP' })
    expect(lerSegredoTotp(pasta, 'ana', '99999999-2222-4333-8444-555555555555')).toBeNull()
    expect(lerSegredoTotp(pasta, 'outra', user_id)).toBeNull()
    expect(() => {
      gravarSegredoTotp(pasta, '../fora', { user_id, fator_id: 'f1', segredo: 'JBSWY3DPEHPK3PXP' })
    }).toThrow(ErroDeUso)
    expect(statSync(join(pasta, 'ana.totp.json')).isFile()).toBe(true)
  })
})

describe('guardas do dev da equipe (S02-V3, S02-08)', () => {
  test('fora do BalySummer → ambiente_nao_permitido, antes de consultar o banco', async () => {
    const consulta = { origemDaEquipe: vi.fn(() => Promise.resolve('teste')), convitePendente: vi.fn() }
    await expect(exigirContaDeTesteDaEquipe(envDoProjeto(OUTRO_PROJETO), 'u', consulta)).rejects.toBeInstanceOf(
      ErroAmbienteNaoPermitido,
    )
    expect(consulta.origemDaEquipe).not.toHaveBeenCalled()
  })

  test('conta da equipe sem origem = teste (ou fora da equipe) → ambiente_nao_permitido', async () => {
    for (const origem of ['app', null]) {
      const consulta = { origemDaEquipe: vi.fn(() => Promise.resolve(origem)), convitePendente: vi.fn() }
      await expect(exigirContaDeTesteDaEquipe(DEV, 'u', consulta)).rejects.toThrow(/ambiente_nao_permitido/)
    }
    const teste = { origemDaEquipe: vi.fn(() => Promise.resolve('teste')), convitePendente: vi.fn() }
    await expect(exigirContaDeTesteDaEquipe(DEV, 'u', teste)).resolves.toBeUndefined()
  })

  test('código do convite: só para convite pendente @teste.local (o generateLink criaria um usuário)', async () => {
    const generateLink = vi.fn(() =>
      Promise.resolve({ data: { properties: { email_otp: '1234567890' } }, error: null }),
    )
    const semConvite = { origemDaEquipe: vi.fn(), convitePendente: vi.fn(() => Promise.resolve(false)) }
    await expect(
      codigoDoConvitePeloDev(DEV, 'nova@teste.local', { admin: { generateLink }, consulta: semConvite }),
    ).rejects.toThrow(ErroDeUso)
    await expect(
      codigoDoConvitePeloDev(DEV, 'nova@gmail.com', { admin: { generateLink }, consulta: semConvite }),
    ).rejects.toThrow(ErroDeUso)
    expect(generateLink).not.toHaveBeenCalled()
    const comConvite = { origemDaEquipe: vi.fn(), convitePendente: vi.fn(() => Promise.resolve(true)) }
    expect(
      await codigoDoConvitePeloDev(DEV, 'nova@teste.local', { admin: { generateLink }, consulta: comConvite }),
    ).toBe('1234567890')
    expect(generateLink).toHaveBeenCalledWith({ type: 'invite', email: 'nova@teste.local' })
  })

  test('o segredo do enroll vai só ao cofre; o serviço continua recebendo a resposta do Auth', async () => {
    const enroll = vi.fn(() =>
      Promise.resolve({
        data: { id: 'f1', type: 'totp', totp: { secret: 'SEGREDO', qr_code: 'q', uri: 'u' } },
        error: null,
      }),
    )
    const deps = { mfa: () => ({ enroll }) } as unknown as Dependencias
    const guardados: { fator_id: string; segredo: string }[] = []
    const comCofre = mfaComCofre(deps, (fator_id, segredo) => {
      guardados.push({ fator_id, segredo })
    })
    const mfa = comCofre.mfa?.(null as never, 'token')
    const r = await mfa?.enroll({ factorType: 'totp', friendlyName: 'x' })
    expect(guardados).toEqual([{ fator_id: 'f1', segredo: 'SEGREDO' }])
    expect(r?.data?.id).toBe('f1')
  })

  test('generateLink e o cofre do segredo só existem em apps/cli/src/dev/ (varredura do código)', () => {
    const raiz = resolve(import.meta.dirname, '..', '..', '..', '..')
    const proibidos = /generateLink|gravarSegredoTotp|lerSegredoTotp|mfaComCofre|totp\.secret/
    const achados: string[] = []
    const varrer = (pasta: string) => {
      for (const nome of readdirSync(pasta, { withFileTypes: true })) {
        const caminho = join(pasta, nome.name)
        if (nome.isDirectory()) {
          if (nome.name !== 'node_modules') varrer(caminho)
          continue
        }
        if (!nome.name.endsWith('.ts') || nome.name.endsWith('.test.ts')) continue
        const relativo = relative(raiz, caminho).split('\\').join('/')
        if (relativo.startsWith('apps/cli/src/dev/')) continue
        // Só código: comentários podem citar o nome (como a regra do lint, que olha identificadores e literais).
        const codigo = readFileSync(caminho, 'utf8')
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/(^|[^:])\/\/.*$/gm, '$1')
        if (proibidos.test(codigo)) achados.push(relativo)
      }
    }
    varrer(join(raiz, 'packages'))
    varrer(join(raiz, 'apps'))
    expect(achados).toEqual([])
  })
})
