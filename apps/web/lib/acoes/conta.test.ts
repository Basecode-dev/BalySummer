import { beforeEach, describe, expect, test, vi } from 'vitest'
import { conta } from '@baly/core/conta'

/**
 * Ações da conta (CONTRATO-TELAS C3, V1, V2, E1 a E3) com `@/lib/servicos` dublado: a entrada que chega ao serviço é
 * montada campo a campo (campo extra do cliente cai), sessão e token nunca voltam ao navegador, o cookie do cadastro é
 * gravado, lido e apagado nos momentos certos, e os redirecionamentos acontecem só no sucesso.
 */

const servicos = vi.hoisted(() => ({
  chamar: vi.fn(),
  gravarSessao: vi.fn(),
  apagarSessao: vi.fn(),
  gravarTokenCadastro: vi.fn(),
  lerTokenCadastro: vi.fn(),
  apagarTokenCadastro: vi.fn(),
}))

vi.mock('@/lib/servicos', async () => {
  const { limpar } = await import('@/lib/servicos/limpar')
  return {
    anonimo: () => Promise.resolve({ chamar: servicos.chamar }),
    gravarSessao: servicos.gravarSessao,
    apagarSessao: servicos.apagarSessao,
    gravarTokenCadastro: servicos.gravarTokenCadastro,
    lerTokenCadastro: servicos.lerTokenCadastro,
    apagarTokenCadastro: servicos.apagarTokenCadastro,
    limpar,
  }
})

class Redirecionou extends Error {
  readonly destino: string
  constructor(destino: string) {
    super('NEXT_REDIRECT')
    this.destino = destino
  }
}

// Nenhuma ação da conta redireciona (P-286): se alguma voltar a chamar `redirect`, o teste dela quebra aqui.
vi.mock('next/navigation', () => ({
  redirect: (destino: string) => {
    throw new Redirecionou(destino)
  },
}))

const { confirmarCadastro, criarConta, entrar, recuperarSenha, redefinirSenha, reenviarCodigo } =
  await import('./conta.ts')

const SESSAO = {
  access_token: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.assinatura',
  refresh_token: 'renovacao-secreta',
  expira_em: 1,
}

function formulario(campos: Record<string, string>): FormData {
  const dados = new FormData()
  for (const [nome, valor] of Object.entries(campos)) dados.set(nome, valor)
  return dados
}

/** A entrada que a ação passou ao serviço (e qual serviço). */
function chamada(): { servico: unknown; entrada: Record<string, unknown> } {
  const ultima = servicos.chamar.mock.calls.at(-1) as [unknown, Record<string, unknown>] | undefined
  return { servico: ultima?.[0], entrada: ultima?.[1] ?? {} }
}

const CADASTRO = {
  nome: 'Teste Site Silva',
  cpf: '167.695.715-44',
  nascimento: '15/03/1990',
  email: 'pessoa@teste.local',
  celular: '(48) 99999-1234',
  senha: '  Senha 123  ',
  aceite_termos: 'on',
  marketing: 'on',
  'cf-turnstile-response': 'token-turnstile',
}

beforeEach(() => {
  vi.clearAllMocks()
  servicos.lerTokenCadastro.mockResolvedValue('token-do-cadastro')
})

describe('criarConta (C3)', () => {
  test('monta a entrada campo a campo: só dígitos no CPF e no celular, data em AAAA-MM-DD, campo extra cai', async () => {
    servicos.chamar.mockResolvedValue({ ok: false, erro: 'captcha_invalido', mensagem: 'Aguarde.' })
    await criarConta(null, formulario({ ...CADASTRO, user_id: 'outro', pontos: '999', status: 'aprovado' }))
    const { servico, entrada } = chamada()
    expect(servico).toBe(conta.criar)
    expect(entrada).toStrictEqual({
      nome: 'Teste Site Silva',
      cpf: '16769571544',
      nascimento: '1990-03-15',
      email: 'pessoa@teste.local',
      celular: '48999991234',
      // A senha vai como foi digitada (sem trim).
      senha: '  Senha 123  ',
      aceite_termos: true,
      marketing: true,
      turnstile: 'token-turnstile',
    })
  })

  test('celular vazio não é enviado; caixas desmarcadas viram false; data que não existe vai como veio', async () => {
    servicos.chamar.mockResolvedValue({ ok: false, erro: 'captcha_invalido', mensagem: 'Aguarde.' })
    const semCaixas = Object.fromEntries(
      Object.entries(CADASTRO).filter(([campo]) => campo !== 'aceite_termos' && campo !== 'marketing'),
    )
    await criarConta(null, formulario({ ...semCaixas, celular: '', nascimento: '31/02/1990' }))
    const { entrada } = chamada()
    expect(entrada).not.toHaveProperty('celular')
    expect(entrada.aceite_termos).toBe(false)
    expect(entrada.marketing).toBe(false)
    expect(entrada.nascimento).toBe('31/02/1990')
  })

  test('ok: grava o token do cadastro em cookie por 24 h e devolve só e-mail mascarado e prazos', async () => {
    servicos.chamar.mockResolvedValue({
      ok: true,
      dados: {
        email: 'p***@teste.local',
        reenviar_em: '2026-11-05T12:01:00.000Z',
        expira_em: '2026-11-05T12:10:00.000Z',
        token_cadastro: 'token-secreto-do-cadastro',
      },
    })
    const antes = Date.now()
    const r = await criarConta(null, formulario(CADASTRO))
    expect(r).toStrictEqual({
      ok: true,
      dados: {
        email: 'p***@teste.local',
        reenviar_em: '2026-11-05T12:01:00.000Z',
        expira_em: '2026-11-05T12:10:00.000Z',
      },
    })
    expect(JSON.stringify(r)).not.toContain('token-secreto-do-cadastro')
    expect(servicos.gravarTokenCadastro).toHaveBeenCalledTimes(1)
    const [token, expira] = servicos.gravarTokenCadastro.mock.calls[0] as [string, string]
    expect(token).toBe('token-secreto-do-cadastro')
    const validade = Date.parse(expira) - antes
    expect(validade).toBeGreaterThanOrEqual(24 * 3600_000 - 1000)
    expect(validade).toBeLessThanOrEqual(24 * 3600_000 + 1000)
  })

  test('erro: nada de cookie; o menor de idade sai com a idade no texto', async () => {
    servicos.chamar.mockResolvedValue({
      ok: false,
      erro: 'entrada_invalida',
      mensagem: 'Confira os campos destacados.',
      campos: {
        nascimento: { erro: 'menor_de_idade', mensagem: 'A campanha é para maiores de anos.' },
        cpf: { erro: 'cpf_invalido', mensagem: 'CPF inválido. Confira os números.' },
      },
    })
    const r = await criarConta(null, formulario(CADASTRO))
    expect(servicos.gravarTokenCadastro).not.toHaveBeenCalled()
    expect(r).toMatchObject({
      ok: false,
      erro: 'entrada_invalida',
      campos: {
        nascimento: { erro: 'menor_de_idade', mensagem: 'A campanha é para maiores de 18 anos.' },
        cpf: { erro: 'cpf_invalido', mensagem: 'CPF inválido. Confira os números.' },
      },
    })
  })
})

describe('confirmarCadastro (V1)', () => {
  // P-286: sem `redirect` (navegação interna, que levaria a CSP pública para a área); a tela entra recarregando.
  test('lê o token do cookie e manda só o código (dígitos); ok apaga o cookie do cadastro, grava a sessão e devolve ok, sem redirecionar', async () => {
    servicos.chamar.mockResolvedValue({ ok: true, dados: { primeiro_nome: 'Teste', sessao: SESSAO } })
    const r = await confirmarCadastro(
      null,
      formulario({ codigo: '12345 67890', token_cadastro: 'forjado', user_id: 'x' }),
    )
    expect(r).toStrictEqual({ ok: true, dados: {} })
    const { servico, entrada } = chamada()
    expect(servico).toBe(conta.confirmar)
    expect(entrada).toStrictEqual({ token_cadastro: 'token-do-cadastro', codigo: '1234567890' })
    expect(servicos.apagarTokenCadastro).toHaveBeenCalledTimes(1)
    expect(servicos.gravarSessao).toHaveBeenCalledWith('participante', SESSAO)
  })

  test('sem o cookie do cadastro: cadastro_expirado sem chamar o serviço', async () => {
    servicos.lerTokenCadastro.mockResolvedValue(null)
    const r = await confirmarCadastro(null, formulario({ codigo: '1234567890' }))
    expect(servicos.chamar).not.toHaveBeenCalled()
    expect(r).toMatchObject({ ok: false, erro: 'cadastro_expirado', mensagem: 'Seu cadastro expirou. Comece de novo.' })
  })

  test('código errado: mantém o cookie e não grava sessão; cadastro encerrado apaga o cookie', async () => {
    servicos.chamar.mockResolvedValue({ ok: false, erro: 'codigo_incorreto', mensagem: 'Código incorreto.' })
    expect(await confirmarCadastro(null, formulario({ codigo: '1234567890' }))).toMatchObject({
      erro: 'codigo_incorreto',
    })
    expect(servicos.apagarTokenCadastro).not.toHaveBeenCalled()
    expect(servicos.gravarSessao).not.toHaveBeenCalled()

    for (const erro of ['cadastro_expirado', 'cadastro_nao_concluido']) {
      servicos.chamar.mockResolvedValue({ ok: false, erro, mensagem: 'x' })
      await confirmarCadastro(null, formulario({ codigo: '1234567890' }))
    }
    expect(servicos.apagarTokenCadastro).toHaveBeenCalledTimes(2)
    expect(servicos.gravarSessao).not.toHaveBeenCalled()
  })
})

describe('reenviarCodigo (V2)', () => {
  test('token do cookie + Turnstile; devolve os prazos', async () => {
    servicos.chamar.mockResolvedValue({ ok: true, dados: { reenviar_em: 'a', expira_em: 'b' } })
    const r = await reenviarCodigo(null, formulario({ 'cf-turnstile-response': 't', email: 'outra@teste.local' }))
    const { servico, entrada } = chamada()
    expect(servico).toBe(conta.reenviarCodigo)
    expect(entrada).toStrictEqual({ token_cadastro: 'token-do-cadastro', turnstile: 't' })
    expect(r).toStrictEqual({ ok: true, dados: { reenviar_em: 'a', expira_em: 'b' } })
  })

  test('sem cookie: cadastro_expirado; o serviço dizendo expirado apaga o cookie', async () => {
    servicos.lerTokenCadastro.mockResolvedValueOnce(null)
    expect(await reenviarCodigo(null, formulario({}))).toMatchObject({ erro: 'cadastro_expirado' })
    expect(servicos.chamar).not.toHaveBeenCalled()

    servicos.chamar.mockResolvedValue({ ok: false, erro: 'cadastro_expirado', mensagem: 'x' })
    await reenviarCodigo(null, formulario({ 'cf-turnstile-response': 't' }))
    expect(servicos.apagarTokenCadastro).toHaveBeenCalledTimes(1)
  })
})

describe('entrar (E1)', () => {
  test('e-mail, senha (como digitada) e Turnstile; ok grava a sessão e devolve ok, sem redirecionar (P-286)', async () => {
    servicos.chamar.mockResolvedValue({ ok: true, dados: { primeiro_nome: 'Teste', sessao: SESSAO } })
    const r = await entrar(
      null,
      formulario({ email: 'pessoa@teste.local', senha: ' s3nha ', 'cf-turnstile-response': 't', papel: 'gestao' }),
    )
    expect(r).toStrictEqual({ ok: true, dados: {} })
    const { servico, entrada } = chamada()
    expect(servico).toBe(conta.entrar)
    expect(entrada).toStrictEqual({ email: 'pessoa@teste.local', senha: ' s3nha ', turnstile: 't' })
    expect(servicos.gravarSessao).toHaveBeenCalledWith('participante', SESSAO)
  })

  test('falha: sem sessão, sem redirecionar, com o texto do serviço e o aguarde_s', async () => {
    servicos.chamar.mockResolvedValue({
      ok: false,
      erro: 'acesso_bloqueado',
      mensagem: 'Após 5 tentativas erradas, o acesso fica bloqueado por 15 minutos.',
      aguarde_s: 840,
    })
    const r = await entrar(null, formulario({ email: 'pessoa@teste.local', senha: 'x' }))
    expect(r).toStrictEqual({
      ok: false,
      erro: 'acesso_bloqueado',
      mensagem: 'Após 5 tentativas erradas, o acesso fica bloqueado por 15 minutos.',
      aguarde_s: 840,
    })
    expect(servicos.gravarSessao).not.toHaveBeenCalled()
  })

  test('segunda barreira: mesmo que algo devolva sessão ou token numa falha, o limpar tira', async () => {
    servicos.chamar.mockResolvedValue({
      ok: false,
      erro: 'erro_interno',
      mensagem: 'Algo deu errado. Tente de novo.',
      sessao: SESSAO,
      detalhe: SESSAO.access_token,
    })
    const r = await entrar(null, formulario({ email: 'pessoa@teste.local', senha: 'x' }))
    const texto = JSON.stringify(r)
    expect(texto).not.toContain('renovacao-secreta')
    expect(texto).not.toContain(SESSAO.access_token)
  })
})

describe('recuperarSenha (E2) e redefinirSenha (E3)', () => {
  test('E2: e-mail e Turnstile; devolve o reenviar_em', async () => {
    servicos.chamar.mockResolvedValue({ ok: true, dados: { reenviar_em: '2026-11-05T12:01:00.000Z' } })
    const r = await recuperarSenha(null, formulario({ email: 'pessoa@teste.local', 'cf-turnstile-response': 't' }))
    const { servico, entrada } = chamada()
    expect(servico).toBe(conta.recuperar)
    expect(entrada).toStrictEqual({ email: 'pessoa@teste.local', turnstile: 't' })
    expect(r).toStrictEqual({ ok: true, dados: { reenviar_em: '2026-11-05T12:01:00.000Z' } })
  })

  test('E3: e-mail, código (dígitos) e senha, sem Turnstile; ok apaga a sessão deste navegador e não redireciona', async () => {
    servicos.chamar.mockResolvedValue({ ok: true, dados: {} })
    const r = await redefinirSenha(
      null,
      formulario({
        email: 'pessoa@teste.local',
        codigo: '123-456-7890',
        senha: 'Nova 1234',
        'cf-turnstile-response': 't',
      }),
    )
    const { servico, entrada } = chamada()
    expect(servico).toBe(conta.redefinirSenha)
    expect(entrada).toStrictEqual({ email: 'pessoa@teste.local', codigo: '1234567890', senha: 'Nova 1234' })
    expect(servicos.apagarSessao).toHaveBeenCalledWith('participante')
    expect(servicos.gravarSessao).not.toHaveBeenCalled()
    expect(r).toStrictEqual({ ok: true, dados: {} })
  })

  test('E3 com erro: a sessão fica como está', async () => {
    servicos.chamar.mockResolvedValue({
      ok: false,
      erro: 'entrada_invalida',
      mensagem: 'Confira os campos destacados.',
      campos: { senha: { erro: 'senha_fraca', mensagem: 'Use 8+ caracteres com letras e números.' } },
    })
    const r = await redefinirSenha(null, formulario({ email: 'pessoa@teste.local', codigo: '1', senha: 'a' }))
    expect(servicos.apagarSessao).not.toHaveBeenCalled()
    expect(r).toMatchObject({ campos: { senha: { erro: 'senha_fraca' } } })
  })
})
