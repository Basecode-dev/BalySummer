import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { API_LOCAL_PADRAO, REF_DESENVOLVIMENTO } from '@baly/core/config'
import { envDeTeste } from '../../../../packages/core/src/config/env.fixture.ts'
import { ErroDeUso } from '../saida.ts'
import { alvoDaApi, TOKEN_DE_TESTE_TURNSTILE, tokenTurnstileDeTeste } from './alvo.ts'
import type { AlvoDaApi } from './alvo.ts'
import { contemCpf, cpfValido } from './cpf.ts'
import {
  DOMINIO_DE_TESTE,
  gerarDadosSinteticos,
  ipSintetico,
  LoteDePersonas,
  Persona,
  provedorSupabase,
} from './personas.ts'
import type { MarcaDeTeste, ProvedorDeContas, SessaoDaPersona } from './personas.ts'

describe('dados sintéticos', () => {
  test('e-mail @teste.local com a execução, CPF com DV, senha com letras e números', () => {
    const dados = gerarDadosSinteticos('abcd1234', 'participante-1')
    expect(dados.email.endsWith(DOMINIO_DE_TESTE)).toBe(true)
    expect(dados.email).toContain('abcd1234')
    expect(dados.email).toBe(dados.email.toLowerCase())
    expect(cpfValido(dados.cpf)).toBe(true)
    expect(dados.senha.length).toBeGreaterThanOrEqual(8)
    expect(dados.senha).toMatch(/[A-Za-z]/)
    expect(dados.senha).toMatch(/\d/)
    // Só letras e números, de 8 a 72: passa em qualquer leitura de "letras e números" da S-01 e no Auth.
    for (let i = 0; i < 50; i++) expect(gerarDadosSinteticos('x', 'p').senha).toMatch(/^[A-Za-z0-9]{8,72}$/)
    expect(dados.aparelho).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })

  test('IP de documentação (2001:db8::/32), um /64 diferente por persona', () => {
    const ips = Array.from({ length: 200 }, () => ipSintetico())
    for (const ip of ips) expect(ip).toMatch(/^2001:db8(:[0-9a-f]{4}){6}$/)
    const faixas = new Set(ips.map((ip) => ip.split(':').slice(0, 4).join(':')))
    expect(faixas.size).toBe(ips.length)
  })

  test('cada persona tem e-mail, CPF, IP e aparelho próprios', () => {
    const [a, b] = [gerarDadosSinteticos('x', 'p'), gerarDadosSinteticos('x', 'p')]
    expect(a.email).not.toBe(b.email)
    expect(a.ip).not.toBe(b.ip)
    expect(a.aparelho).not.toBe(b.aparelho)
  })
})

describe('Persona', () => {
  test('a saída em JSON não traz senha, token, CPF completo nem e-mail', () => {
    const dados = gerarDadosSinteticos('abcd1234', 'participante-1')
    const sessao: SessaoDaPersona = { userId: 'u1', sessionId: 's1', accessToken: 'eyJ.TOKEN.SECRETO', aal: 'aal1' }
    const persona = new Persona('participante-1', dados, sessao)
    const texto = JSON.stringify({ persona })
    expect(texto).not.toContain(dados.senha)
    expect(texto).not.toContain('eyJ.TOKEN.SECRETO')
    expect(texto).not.toContain(dados.email)
    expect(contemCpf(texto)).toBe(false)
    expect(Object.keys(persona)).not.toEqual(expect.arrayContaining(['senha', 'cpf', 'accessToken', 'email']))
    // Quem precisa (o serviço, na sessão real) ainda acessa os valores.
    expect(persona.accessToken).toBe('eyJ.TOKEN.SECRETO')
    expect(persona.contexto).toEqual({ ip: dados.ip, userAgent: dados.userAgent, aparelho: dados.aparelho })
  })
})

interface ContaFalsa {
  email: string
  marca: unknown
}

/** Auth em memória: guarda o que foi criado e o que foi apagado. */
function provedorFalso(opcoes: { falharApagar?: string; sessaoDeOutro?: boolean; semSessionId?: boolean } = {}) {
  const contas = new Map<string, ContaFalsa>()
  const apagadas: string[] = []
  let seq = 0
  const provedor: ProvedorDeContas = {
    criar(email: string, _senha: string, marca: MarcaDeTeste) {
      const id = `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`
      contas.set(id, { email, marca })
      return Promise.resolve(id)
    },
    entrar(email: string) {
      const id = [...contas].find(([, c]) => c.email === email)?.[0] ?? ''
      return Promise.resolve({
        userId: opcoes.sessaoDeOutro === true ? 'outra-conta' : id,
        sessionId: opcoes.semSessionId === true ? '' : `sessao-${id}`,
        accessToken: 'token',
        aal: 'aal1',
      })
    },
    conta(id: string) {
      const conta = contas.get(id)
      if (conta === undefined) return Promise.reject(new ErroDeUso('conta não encontrada'))
      return Promise.resolve({ email: conta.email, marca: conta.marca })
    },
    apagar(id: string) {
      if (opcoes.falharApagar === id) return Promise.reject(new ErroDeUso('Auth fora do ar'))
      contas.delete(id)
      apagadas.push(id)
      return Promise.resolve()
    },
  }
  return { provedor, contas, apagadas }
}

describe('LoteDePersonas', () => {
  test('cria personas com sessão e marca de teste, e apaga todas no fim', async () => {
    const falso = provedorFalso()
    const lote = new LoteDePersonas(falso.provedor, 'exec0001')
    const a = await lote.criar('participante-1')
    const b = await lote.criar('participante-2')
    expect(a.sessionId).not.toBe('')
    expect([...falso.contas.values()].map((c) => c.marca)).toEqual([
      { origem: 'teste', execucao: 'exec0001' },
      { origem: 'teste', execucao: 'exec0001' },
    ])

    expect(await lote.limpar()).toEqual({ criadas: 2, apagadas: 2, falhas: [] })
    expect(falso.apagadas).toEqual([a.userId, b.userId])
    expect(falso.contas.size).toBe(0)
  })

  test('nunca apaga conta que não criou', async () => {
    const falso = provedorFalso()
    falso.contas.set('conta-de-outra-pessoa', {
      email: 'alguem@teste.local',
      marca: { origem: 'teste', execucao: 'x' },
    })
    const lote = new LoteDePersonas(falso.provedor, 'exec0001')
    await lote.criar('participante-1')
    await lote.limpar()
    expect(falso.contas.has('conta-de-outra-pessoa')).toBe(true)
    expect(falso.apagadas).toHaveLength(1)
  })

  test('não apaga quando o e-mail ou a marca mudaram desde a criação', async () => {
    const falso = provedorFalso()
    const lote = new LoteDePersonas(falso.provedor, 'exec0001')
    const a = await lote.criar('participante-1')
    const b = await lote.criar('participante-2')
    const contaA = falso.contas.get(a.userId)
    const contaB = falso.contas.get(b.userId)
    if (contaA === undefined || contaB === undefined) throw new Error('contas não criadas')
    contaA.email = 'pessoa.real@exemplo.com'
    contaB.marca = { origem: 'teste', execucao: 'outra-execucao' }

    const relatorio = await lote.limpar()
    expect(relatorio.apagadas).toBe(0)
    expect(relatorio.falhas).toHaveLength(2)
    expect(relatorio.falhas[0]).toContain('não apagada')
    expect(falso.apagadas).toEqual([])
  })

  test('uma falha ao apagar não impede as outras e fica no relatório, sem e-mail', async () => {
    const falso = provedorFalso({ falharApagar: '00000000-0000-4000-8000-000000000001' })
    const lote = new LoteDePersonas(falso.provedor, 'exec0001')
    const a = await lote.criar('participante-1')
    await lote.criar('participante-2')

    const relatorio = await lote.limpar()
    expect(relatorio).toMatchObject({ criadas: 2, apagadas: 1 })
    expect(relatorio.falhas).toEqual(['00000000: não apagada (Auth fora do ar)'])
    expect(relatorio.falhas.join(' ')).not.toContain(a.email)

    // A sobra é tentada de novo numa segunda limpeza, e o que já saiu não é apagado duas vezes.
    falso.provedor.apagar = (id: string) => {
      falso.contas.delete(id)
      falso.apagadas.push(id)
      return Promise.resolve()
    }
    expect(await lote.limpar()).toEqual({ criadas: 2, apagadas: 2, falhas: [] })
    expect(falso.apagadas).toHaveLength(2)
  })

  test('sessão de outra conta é recusada, e a conta criada ainda é apagada', async () => {
    const falso = provedorFalso({ sessaoDeOutro: true })
    const lote = new LoteDePersonas(falso.provedor, 'exec0001')
    await expect(lote.criar('participante-1')).rejects.toThrow('não é da conta de teste criada')
    expect(await lote.limpar()).toEqual({ criadas: 1, apagadas: 1, falhas: [] })
  })

  test('JWT sem session_id é recusado', async () => {
    const falso = provedorFalso({ semSessionId: true })
    const lote = new LoteDePersonas(falso.provedor, 'exec0001')
    await expect(lote.criar('participante-1')).rejects.toThrow('session_id')
    expect((await lote.limpar()).apagadas).toBe(1)
  })
})

const OUTRO_PROJETO = 'abcdefghij0123456789'
const cripto = { APP_ENCRYPTION_KEY: envDeTeste().APP_ENCRYPTION_KEY, CPF_HMAC_PEPPER: envDeTeste().CPF_HMAC_PEPPER }
const pilhaLocal = {
  BALY_MODO: 'local',
  BALY_PUBLISHABLE_KEY: 'publicavel-local',
  BALY_SECRET_KEY: 'secreta-local',
  ...cripto,
}

describe('alvoDaApi', () => {
  const dev = {
    ...envDeTeste(),
    SUPABASE_PROJECT_REF: REF_DESENVOLVIMENTO,
    SUPABASE_URL: `https://${REF_DESENVOLVIMENTO}.supabase.co`,
  }

  test('no projeto de desenvolvimento, usa as credenciais do arquivo de ambiente', () => {
    expect(alvoDaApi(dev)).toMatchObject({ modo: 'ligado', projeto: REF_DESENVOLVIMENTO, url: dev.SUPABASE_URL })
  })

  test('recusa qualquer outro projeto (D37: contas de teste só no dev)', () => {
    expect(envDeTeste().SUPABASE_PROJECT_REF).toBe(OUTRO_PROJETO)
    expect(() => alvoDaApi(envDeTeste())).toThrow(ErroDeUso)
  })

  test('as variáveis vêm do carregarEnvApi do core: a URL precisa ser a do ref (P-014)', () => {
    expect(() => alvoDaApi({ ...dev, SUPABASE_URL: `https://${OUTRO_PROJETO}.supabase.co` })).toThrow('SUPABASE_URL')
  })

  test('no modo local, usa o gateway local e as chaves da pilha', () => {
    expect(alvoDaApi(pilhaLocal)).toEqual({
      modo: 'local',
      projeto: null,
      url: API_LOCAL_PADRAO,
      chavePublicavel: 'publicavel-local',
      chaveSecreta: 'secreta-local',
    })
    expect(alvoDaApi({ ...pilhaLocal, BALY_API_URL: 'http://localhost:54321/' }).url).toBe('http://localhost:54321')
  })

  test('no modo local, o chaveiro e o pepper também são exigidos, como nos serviços (P-014)', () => {
    const semCripto = { ...pilhaLocal, APP_ENCRYPTION_KEY: undefined, CPF_HMAC_PEPPER: undefined }
    expect(() => alvoDaApi(semCripto)).toThrow('APP_ENCRYPTION_KEY e CPF_HMAC_PEPPER')
  })

  test('o modo local não cai nas credenciais do projeto, mesmo com elas carregadas', () => {
    expect(() => alvoDaApi({ ...dev, BALY_MODO: 'local' })).toThrow('BALY_PUBLISHABLE_KEY e BALY_SECRET_KEY')
  })

  test.each([
    ['o projeto do Supabase', `https://${OUTRO_PROJETO}.supabase.co`],
    ['domínio que começa com 127.0.0.1', 'http://127.0.0.1.nip.io:54321'],
    ['rede interna', 'http://10.0.0.5:54321'],
  ])('o modo local recusa API fora de loopback (%s)', (_, url) => {
    expect(() => alvoDaApi({ ...pilhaLocal, BALY_API_URL: url })).toThrow(ErroDeUso)
  })

  test('BALY_MODO com outro valor é recusado (não existe modo "quase local")', () => {
    expect(() => alvoDaApi({ ...pilhaLocal, BALY_MODO: 'LOCAL ' })).toThrow('BALY_MODO só aceita o valor "local".')
  })
})

describe('ref do desenvolvimento numa lista só (P-013)', () => {
  test('nenhum arquivo de apps/cli/src repete o ref do BalySummer: todos usam REF_DESENVOLVIMENTO', async () => {
    const raiz = join(import.meta.dirname, '..')
    const arquivos = (await readdir(raiz, { recursive: true })).filter((a) => a.endsWith('.ts'))
    expect(arquivos.length).toBeGreaterThan(10)
    const repetem: string[] = []
    for (const arquivo of arquivos) {
      if ((await readFile(join(raiz, arquivo), 'utf8')).includes(REF_DESENVOLVIMENTO)) repetem.push(arquivo)
    }
    expect(repetem).toEqual([])
  })
})

describe('token fictício do Turnstile para o CAPTCHA do Auth (P-047)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const alvoDe = (modo: AlvoDaApi['modo'], projeto: string | null): AlvoDaApi => ({
    modo,
    projeto,
    url: modo === 'local' ? API_LOCAL_PADRAO : `https://${projeto ?? ''}.supabase.co`,
    chavePublicavel: 'publicavel',
    chaveSecreta: 'secreta',
  })

  test('é o token de teste da documentação da Cloudflare', () => {
    expect(TOKEN_DE_TESTE_TURNSTILE).toBe('XXXX.DUMMY.TOKEN.XXXX')
  })

  test('vale no projeto de desenvolvimento e na pilha local', () => {
    expect(tokenTurnstileDeTeste(alvoDe('ligado', REF_DESENVOLVIMENTO))).toBe(TOKEN_DE_TESTE_TURNSTILE)
    expect(tokenTurnstileDeTeste(alvoDe('local', null))).toBe(TOKEN_DE_TESTE_TURNSTILE)
  })

  test.each([
    ['outro projeto', alvoDe('ligado', OUTRO_PROJETO)],
    ['projeto ligado sem ref', alvoDe('ligado', null)],
    ['ref do dev com outra caixa', alvoDe('ligado', REF_DESENVOLVIMENTO.toUpperCase())],
  ])('é recusado em qualquer outro alvo (%s)', (_, alvo) => {
    expect(() => tokenTurnstileDeTeste(alvo)).toThrow(ErroDeUso)
  })

  test('o provedor das personas recusa um alvo forjado de outro projeto antes de qualquer requisição', () => {
    const buscar = vi.fn<typeof fetch>()
    vi.stubGlobal('fetch', buscar)
    expect(() => provedorSupabase(alvoDe('ligado', OUTRO_PROJETO))).toThrow(ErroDeUso)
    expect(buscar).not.toHaveBeenCalled()
  })

  test('no dev, a entrada das personas manda o token fictício ao Auth', async () => {
    const corpos: unknown[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>((entrada, init) => {
        const url = entrada instanceof Request ? entrada.url : String(entrada)
        const corpo = init?.body
        if (url.includes('/auth/v1/token')) corpos.push(typeof corpo === 'string' ? JSON.parse(corpo) : corpo)
        const erro = { code: 'captcha_failed', msg: 'recusado pelo dublê' }
        return Promise.resolve(new Response(JSON.stringify(erro), { status: 400 }))
      }),
    )
    const provedor = provedorSupabase(alvoDe('ligado', REF_DESENVOLVIMENTO))
    await expect(provedor.entrar('persona@teste.local', 'senha-de-teste-1')).rejects.toThrow(ErroDeUso)
    expect(corpos).toEqual([
      expect.objectContaining({ gotrue_meta_security: { captcha_token: TOKEN_DE_TESTE_TURNSTILE } }),
    ])
  })
})
