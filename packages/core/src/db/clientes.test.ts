import { afterEach, describe, expect, test, vi } from 'vitest'
import { envDeTeste } from '../config/env.fixture.ts'
import { criarIpConfiavel } from '../nucleo/adaptador.ts'
import { criarAuthSessao, criarMfaDoUsuario } from './authSessao.ts'
import { criarClienteAdmin } from './clientes.ts'
import { criarDbAdmin } from './dbAdmin.ts'
import { criarDbUsuario } from './dbUsuario.ts'

interface Chamada {
  readonly url: string
  readonly metodo: string
  readonly cabecalhos: Headers
  readonly corpo: string
}

/** Dublê do `fetch`: registra a requisição e devolve um erro do PostgREST/Auth, sem rede. */
function fetchDublado(resposta: { status: number; corpo: unknown } = { status: 400, corpo: { message: 'x' } }) {
  const chamadas: Chamada[] = []
  const buscar: typeof fetch = (entrada, init) => {
    const url = entrada instanceof Request ? entrada.url : String(entrada)
    chamadas.push({
      url,
      metodo: init?.method ?? 'GET',
      cabecalhos: new Headers(init?.headers),
      corpo: typeof init?.body === 'string' ? init.body : '',
    })
    return Promise.resolve(
      new Response(JSON.stringify(resposta.corpo), {
        status: resposta.status,
        headers: { 'content-type': 'application/json' },
      }),
    )
  }
  return { chamadas, buscar }
}

const env = envDeTeste()
const TOKEN = 'cabecalho.carga.assinatura-do-usuario'

describe('authSessao: só Auth, com o IP do adaptador', () => {
  test('toda chamada ao Auth leva Sb-Forwarded-For com o IpConfiavel e a chave secreta', async () => {
    const { chamadas, buscar } = fetchDublado()
    const auth = criarAuthSessao(env, criarIpConfiavel('198.51.100.23'), { fetch: buscar })
    await auth.signInWithPassword({ email: 'pessoa@teste.local', password: 'senha-de-teste-1' })
    expect(chamadas).toHaveLength(1)
    expect(chamadas[0]?.url).toContain('/auth/v1/token')
    expect(chamadas[0]?.cabecalhos.get('sb-forwarded-for')).toBe('198.51.100.23')
    expect(chamadas[0]?.cabecalhos.get('apikey')).toBe(env.SUPABASE_SECRET_KEY)
  })

  test('X-Forwarded-For não existe no cliente: só o IP confiável vai ao Auth', async () => {
    const { chamadas, buscar } = fetchDublado()
    await criarAuthSessao(env, criarIpConfiavel('2001:db8::7'), { fetch: buscar }).resend({
      type: 'signup',
      email: 'pessoa@teste.local',
    })
    expect(chamadas[0]?.cabecalhos.get('x-forwarded-for')).toBeNull()
    expect(chamadas[0]?.cabecalhos.get('sb-forwarded-for')).toBe('2001:db8::7')
  })
})

describe('dbUsuario: leitura com RLS pelo token do usuário', () => {
  test('usa a chave publicável e o token do usuário, nunca a chave secreta', async () => {
    const { chamadas, buscar } = fetchDublado({ status: 200, corpo: [] })
    const { error } = await criarDbUsuario(env, TOKEN, { fetch: buscar }).from('notifications').select('id').limit(1)
    expect(error).toBeNull()
    expect(chamadas[0]?.cabecalhos.get('apikey')).toBe(env.SUPABASE_PUBLISHABLE_KEY)
    expect(chamadas[0]?.cabecalhos.get('authorization')).toBe(`Bearer ${TOKEN}`)
    expect(JSON.stringify([...(chamadas[0]?.cabecalhos.entries() ?? [])])).not.toContain(env.SUPABASE_SECRET_KEY)
  })

  test('não expõe o Auth: o cliente do usuário não guarda nem renova sessão', () => {
    const db = criarDbUsuario(env, TOKEN)
    expect(() => db.auth.getSession()).toThrow()
  })
})

describe('dbAdmin: funções service_role', () => {
  test('chama a função pela chave secreta e devolve só code, message e o status HTTP do erro', async () => {
    const corpo = { code: 'P0001', message: 'forbidden', details: 'Failing row contains (123)', hint: 'dica' }
    const { chamadas, buscar } = fetchDublado({ status: 400, corpo })
    const resposta = await criarDbAdmin(env, { fetch: buscar }).rpc('account_summary', {
      p_user_id: 'u',
      p_session_id: 's',
    })
    expect(chamadas[0]?.url).toMatch(/\/rest\/v1\/rpc\/account_summary$/)
    expect(chamadas[0]?.metodo).toBe('POST')
    expect(chamadas[0]?.cabecalhos.get('apikey')).toBe(env.SUPABASE_SECRET_KEY)
    expect(JSON.parse(chamadas[0]?.corpo ?? '')).toEqual({ p_user_id: 'u', p_session_id: 's' })
    expect(resposta).toStrictEqual({ data: null, error: { code: 'P0001', message: 'forbidden', status: 400 } })
  })

  test('P-154: sem resposta (rede) → status 0, para o núcleo responder servico_pausado e não erro_interno', async () => {
    const buscar: typeof fetch = () => Promise.reject(new TypeError('fetch failed'))
    const resposta = await criarDbAdmin(env, { fetch: buscar }).rpc('redeem', {})
    expect(resposta.data).toBeNull()
    expect(resposta.error?.status).toBe(0)
    expect(resposta.error?.code ?? '').toBe('')
  })

  test('devolve os dados da função quando dá certo', async () => {
    const { buscar } = fetchDublado({ status: 200, corpo: { saldo: 7 } })
    expect(await criarDbAdmin(env, { fetch: buscar }).rpc('account_summary', {})).toEqual({
      data: { saldo: 7 },
      error: null,
    })
  })
})

describe('chave secreta só no servidor (§6 item 2): trava em tempo de execução', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  test('num navegador (window e document), nenhum cliente com a chave secreta nasce', () => {
    vi.stubGlobal('window', {})
    vi.stubGlobal('document', {})
    const ip = criarIpConfiavel('198.51.100.7')
    expect(() => criarDbAdmin(env)).toThrow('chave_secreta_fora_do_servidor')
    expect(() => criarClienteAdmin(env)).toThrow('chave_secreta_fora_do_servidor')
    expect(() => criarAuthSessao(env, ip)).toThrow('chave_secreta_fora_do_servidor')
    expect(() => criarMfaDoUsuario(env, ip, TOKEN)).toThrow('chave_secreta_fora_do_servidor')
  })

  test('no Node (CLI, servidor), os clientes nascem normalmente', () => {
    expect(() => criarDbAdmin(env)).not.toThrow()
    expect(() => criarClienteAdmin(env)).not.toThrow()
  })
})
