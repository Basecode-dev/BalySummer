import { describe, expect, test } from 'vitest'
import { REF_DESENVOLVIMENTO } from '@baly/core/config'
import { TOKEN_DE_TESTE_TURNSTILE } from '../ataques/alvo.ts'
import type { AlvoDaApi } from '../ataques/alvo.ts'
import { ErroDeUso } from '../saida.ts'
import type { ChamadaDaCli, ExecutorDaCli, RespostaDaCli } from './executor.ts'
import type { ContaEncontrada, FonteDeContas } from './limpeza.ts'
import { CONTRATO_DA_CLI, formatarRoteiro, rodarRoteiro1 } from './roteiro1.ts'

const ALVO_DEV: AlvoDaApi = {
  modo: 'ligado',
  projeto: REF_DESENVOLVIMENTO,
  url: `https://${REF_DESENVOLVIMENTO}.supabase.co`,
  chavePublicavel: 'publicavel',
  chaveSecreta: 'secreta',
}

const okJson = (dados: Record<string, unknown>): RespostaDaCli => ({
  codigo: 0,
  saida: JSON.stringify({ ok: true, dados }, null, 2),
  erro: '',
  ms: 5,
})
const erroJson = (erro: string): RespostaDaCli => ({
  codigo: 1,
  saida: JSON.stringify({ ok: false, erro }),
  erro: '',
  ms: 5,
})

type Resposta = (chamada: ChamadaDaCli, vez: number) => RespostaDaCli

const PADRAO: Readonly<Record<string, Resposta>> = {
  'conta criar': () => okJson({ email: 'p***@teste.local' }),
  'conta confirmar': () => okJson({ primeiro_nome: 'Persona' }),
  'conta entrar': () => okJson({ primeiro_nome: 'Persona' }),
  'conta resumo': (_, vez) =>
    vez === 1
      ? okJson({ primeiro_nome: 'Persona', iniciais: 'PR', saldo: 0, nao_lidas: 0 })
      : erroJson('sessao_encerrada'),
  'conta sair': () => okJson({}),
}

/** CLI falsa: responde pelo comando (`conta criar`…) e pela vez em que ele é chamado; guarda cada chamada. */
function cliFalsa(sobrescritas: Readonly<Record<string, Resposta>> = {}) {
  const chamadas: ChamadaDaCli[] = []
  const vezes = new Map<string, number>()
  const executor: ExecutorDaCli = (chamada) => {
    chamadas.push(chamada)
    const comando = chamada.args.slice(0, 2).join(' ')
    const vez = (vezes.get(comando) ?? 0) + 1
    vezes.set(comando, vez)
    const responder = sobrescritas[comando] ?? PADRAO[comando]
    return Promise.resolve(
      responder === undefined ? { codigo: 1, saida: '', erro: 'comando desconhecido', ms: 1 } : responder(chamada, vez),
    )
  }
  return { executor, chamadas }
}

const valorDe = (chamada: ChamadaDaCli | undefined, opcao: string): string | undefined => {
  const args = chamada?.args ?? []
  const i = args.indexOf(opcao)
  return i < 0 ? undefined : args[i + 1]
}

/** Auth falso: a conta passa a existir quando a CLI falsa recebe o `conta criar`. */
function contasFalsas(chamadas: readonly ChamadaDaCli[], opcoes: { falharApagar?: boolean } = {}) {
  const apagadas: string[] = []
  const buscas: string[] = []
  const criada = (): ContaEncontrada | null => {
    const email = valorDe(
      chamadas.find((c) => c.args[1] === 'criar'),
      '--email',
    )
    return email === undefined ? null : { id: 'aaaaaaaa-0000-4000-8000-000000000001', email, criadaEm: new Date() }
  }
  const fonte: FonteDeContas = {
    buscarPorEmail(email) {
      buscas.push(email)
      const conta = criada()
      return Promise.resolve(conta?.email === email ? conta : null)
    },
    temCupomOuFoto() {
      return Promise.resolve(false)
    },
    apagar(id) {
      if (opcoes.falharApagar === true) return Promise.reject(new ErroDeUso('Auth fora do ar'))
      apagadas.push(id)
      return Promise.resolve()
    },
    existe(id) {
      return Promise.resolve(criada()?.id === id && !apagadas.includes(id))
    },
  }
  return { fonte, apagadas, buscas }
}

async function rodar(sobrescritas: Readonly<Record<string, Resposta>> = {}, opcoes: { falharApagar?: boolean } = {}) {
  const cli = cliFalsa(sobrescritas)
  const contas = contasFalsas(cli.chamadas, opcoes)
  const resultado = await rodarRoteiro1({ alvo: ALVO_DEV, executor: cli.executor, contas: contas.fonte })
  return { resultado, ...cli, ...contas }
}

describe('Roteiro 1 · caixa-preta pela própria CLI (S01-01, P-031)', () => {
  test('chama criar → confirmar → entrar → resumo → sair e confere o resumo depois de sair, todos com --json', async () => {
    const { chamadas } = await rodar()
    expect(chamadas.map((c) => c.args.slice(0, 2).join(' '))).toEqual([
      'conta criar',
      'conta confirmar',
      'conta entrar',
      'conta resumo',
      'conta sair',
      'conta resumo',
    ])
    for (const chamada of chamadas) expect(chamada.args).toContain('--json')
  })

  test('conta criar leva os campos da S-01; a senha vai só pela entrada padrão, nunca em argumento', async () => {
    const { chamadas } = await rodar()
    const [criar, , entrar] = chamadas
    expect(valorDe(criar, '--nome')?.split(' ').length).toBeGreaterThanOrEqual(2)
    expect(valorDe(criar, '--cpf')).toMatch(/^\d{11}$/)
    expect(valorDe(criar, '--nascimento')).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(valorDe(criar, '--email')).toMatch(/@teste\.local$/)
    expect(criar?.args).toContain('--aceite-termos')
    const senha = criar?.entrada?.trimEnd() ?? ''
    expect(senha.length).toBeGreaterThanOrEqual(8)
    expect(entrar?.entrada).toBe(criar?.entrada)
    for (const chamada of chamadas) expect(chamada.args.join(' ')).not.toContain(senha)
  })

  test('Turnstile só em criar e entrar, com o token de teste da Cloudflare; confirmar não pede (§4.3)', async () => {
    const { chamadas } = await rodar()
    const comToken = chamadas.filter((c) => c.args.includes('--turnstile')).map((c) => c.args[1])
    expect(comToken).toEqual(['criar', 'entrar'])
    for (const c of chamadas.filter((c) => c.args.includes('--turnstile'))) {
      expect(valorDe(c, '--turnstile')).toBe(TOKEN_DE_TESTE_TURNSTILE)
    }
  })

  test('confirmar usa o atalho do dev da frente A pelo e-mail, sem código na linha de comando', async () => {
    const { chamadas } = await rodar()
    const confirmar = chamadas[1]
    expect(confirmar?.args).toContain(CONTRATO_DA_CLI.codigoDoDev)
    expect(valorDe(confirmar, '--email')).toBe(valorDe(chamadas[0], '--email'))
    expect(confirmar?.args.join(' ')).not.toMatch(/\b\d{10}\b/)
  })

  test('contexto sintético da persona em todas as chamadas: IP, aparelho, user-agent e sessões só desta execução', async () => {
    const { chamadas, resultado } = await rodar()
    const ambientes = chamadas.map((c) => c.env ?? {})
    const [primeiro] = ambientes
    expect(primeiro?.[CONTRATO_DA_CLI.envIp]).toMatch(/^2001:db8(:[0-9a-f]{4}){6}$/)
    expect(primeiro?.[CONTRATO_DA_CLI.envAparelho]).toMatch(/^[0-9a-f-]{36}$/)
    expect(primeiro?.[CONTRATO_DA_CLI.envUserAgent]).toContain('baly-cli-persona')
    expect(primeiro?.[CONTRATO_DA_CLI.envSessoes]).toBe(`roteiro-${resultado.execucao}`)
    for (const env of ambientes) expect(env).toEqual(primeiro)
  })

  test('fluxo feliz: todos os passos certos e a limpeza apaga só a conta que o roteiro criou', async () => {
    const { resultado, apagadas, buscas, chamadas } = await rodar()
    expect(resultado.passos.map((p) => [p.comando, p.estado])).toEqual([
      ['conta criar', 'ok'],
      ['conta confirmar', 'ok'],
      ['conta entrar', 'ok'],
      ['conta resumo', 'ok'],
      ['conta sair', 'ok'],
      ['conta resumo depois de sair', 'ok'],
    ])
    expect(resultado.passos[3]?.evidencia).toBe('primeiro_nome confere; saldo 0; 0 avisos não lidos')
    expect(resultado.passos[5]?.evidencia).toBe('recusado como esperado: sessao_encerrada')
    expect(buscas).toEqual([valorDe(chamadas[0], '--email')])
    expect(apagadas).toEqual(['aaaaaaaa-0000-4000-8000-000000000001'])
    expect(resultado.limpeza.ok).toBe(true)
    expect(resultado.ok).toBe(true)
  })

  test('persona nova a cada execução: outro e-mail, CPF, IP e aparelho', async () => {
    const a = await rodar()
    const b = await rodar()
    expect(a.resultado.execucao).not.toBe(b.resultado.execucao)
    for (const opcao of ['--email', '--cpf'])
      expect(valorDe(a.chamadas[0], opcao)).not.toBe(valorDe(b.chamadas[0], opcao))
    expect(a.chamadas[0]?.env?.[CONTRATO_DA_CLI.envIp]).not.toBe(b.chamadas[0]?.env?.[CONTRATO_DA_CLI.envIp])
    expect(a.chamadas[0]?.env?.[CONTRATO_DA_CLI.envAparelho]).not.toBe(
      b.chamadas[0]?.env?.[CONTRATO_DA_CLI.envAparelho],
    )
  })

  test('o primeiro passo que falha encerra o roteiro: os seguintes ficam pulados e a limpeza roda', async () => {
    const { resultado, chamadas, apagadas } = await rodar({ 'conta confirmar': () => erroJson('codigo_incorreto') })
    expect(chamadas).toHaveLength(2)
    expect(resultado.passos.map((p) => p.estado)).toEqual(['ok', 'falhou', 'pulado', 'pulado', 'pulado', 'pulado'])
    expect(resultado.passos[1]).toMatchObject({
      codigo_saida: 1,
      codigo_erro: 'codigo_incorreto',
      evidencia: 'recusado: codigo_incorreto (saída 1)',
    })
    expect(apagadas).toHaveLength(1)
    expect(resultado.ok).toBe(false)
  })

  test('resumo: confere o primeiro nome e o saldo 0 (aceita `disponivel`, nome do contrato)', async () => {
    const comSaldo = await rodar({
      'conta resumo': () => okJson({ primeiro_nome: 'Persona', saldo: 30, nao_lidas: 0 }),
    })
    expect(comSaldo.resultado.passos[3]).toMatchObject({ estado: 'falhou', evidencia: 'saldo 30, esperado 0' })

    const outroNome = await rodar({ 'conta resumo': () => okJson({ primeiro_nome: 'Fulano', saldo: 0, nao_lidas: 0 }) })
    expect(outroNome.resultado.passos[3]?.evidencia).toBe('primeiro_nome "Fulano", esperado "Persona"')

    const doContrato = await rodar({
      'conta resumo': (_, vez) =>
        vez === 1 ? okJson({ primeiro_nome: 'Persona', disponivel: 0, nao_lidas: 2 }) : erroJson('nao_autenticado'),
    })
    expect(doContrato.resultado.ok).toBe(true)
    expect(doContrato.resultado.passos[5]?.evidencia).toBe('recusado como esperado: nao_autenticado')
  })

  test('aceita a saída direta, sem o envelope {ok, dados}', async () => {
    const direta = (dados: Record<string, unknown>): RespostaDaCli => ({
      codigo: 0,
      saida: JSON.stringify(dados),
      erro: '',
      ms: 1,
    })
    const { resultado } = await rodar({
      'conta confirmar': () => direta({ primeiro_nome: 'Persona' }),
      'conta entrar': () => direta({ primeiro_nome: 'Persona' }),
    })
    expect(resultado.ok).toBe(true)
  })

  test('depois de sair, o resumo precisa ser recusado: se a sessão continuar valendo, o roteiro falha', async () => {
    const { resultado } = await rodar({
      'conta resumo': () => okJson({ primeiro_nome: 'Persona', saldo: 0, nao_lidas: 0 }),
    })
    expect(resultado.passos[5]).toMatchObject({
      estado: 'falhou',
      evidencia: 'deu certo, mas devia ser recusado com sessao_encerrada ou nao_autenticado',
    })
    expect(resultado.ok).toBe(false)
  })

  test('saída que traz a senha ou um JWT reprova o passo, sem repetir o valor', async () => {
    const vazaSenha = await rodar({
      'conta entrar': (chamada) => okJson({ primeiro_nome: 'Persona', eco: chamada.entrada ?? '' }),
    })
    expect(vazaSenha.resultado.passos[2]).toMatchObject({ estado: 'falhou', evidencia: 'a saída trouxe a senha' })
    const senha = vazaSenha.chamadas[0]?.entrada?.trimEnd() ?? ''
    expect(formatarRoteiro(vazaSenha.resultado)).not.toContain(senha)
    expect(JSON.stringify(vazaSenha.resultado)).not.toContain(senha)

    const vazaJwt = await rodar({
      'conta entrar': () =>
        okJson({ primeiro_nome: 'Persona', token: 'eyJhbGciOiJFUzI1NiJ9.eyJzdWIiOiJ4eHh4In0.assinatura' }),
    })
    expect(vazaJwt.resultado.passos[2]?.evidencia).toBe('a saída trouxe um JWT')
    expect(formatarRoteiro(vazaJwt.resultado)).not.toContain('eyJhbGci')
  })

  test('o CPF completo da persona na saída reprova o passo, com ou sem pontuação', async () => {
    for (const formatar of [
      (c: string) => c,
      (c: string) => `${c.slice(0, 3)}.${c.slice(3, 6)}.${c.slice(6, 9)}-${c.slice(9)}`,
    ]) {
      let cpf = ''
      const { resultado } = await rodar({
        'conta criar': (chamada) => {
          cpf = valorDe(chamada, '--cpf') ?? ''
          return okJson({})
        },
        'conta confirmar': () => okJson({ primeiro_nome: 'Persona', cpf: formatar(cpf) }),
      })
      expect(resultado.passos[1]).toMatchObject({ estado: 'falhou', evidencia: 'a saída trouxe o CPF completo' })
    }
  })

  test('CLI que não termina ou não inicia vira falha do passo, e a limpeza roda', async () => {
    const semFim = await rodar({ 'conta entrar': () => ({ codigo: null, saida: '', erro: '', ms: 90_000 }) })
    expect(semFim.resultado.passos[2]?.evidencia).toBe('a CLI não terminou (tempo esgotado)')
    expect(semFim.apagadas).toHaveLength(1)

    const cli = cliFalsa()
    const contas = contasFalsas(cli.chamadas)
    const quebrado: ExecutorDaCli = (chamada) =>
      chamada.args[1] === 'resumo' ? Promise.reject(new Error('spawn falhou')) : cli.executor(chamada)
    const resultado = await rodarRoteiro1({ alvo: ALVO_DEV, executor: quebrado, contas: contas.fonte })
    expect(resultado.passos[3]).toMatchObject({ estado: 'falhou', codigo_saida: null })
    expect(contas.apagadas).toHaveLength(1)
  })

  test('falha da limpeza reprova o roteiro', async () => {
    const { resultado } = await rodar({}, { falharApagar: true })
    expect(resultado.passos.every((p) => p.estado === 'ok')).toBe(true)
    expect(resultado.limpeza).toEqual({ ok: false, evidencia: 'não apagada: aaaaaaaa… (Auth fora do ar)' })
    expect(resultado.ok).toBe(false)
  })

  test('alvo fora do dev e da pilha local: recusa antes de chamar a CLI', async () => {
    const cli = cliFalsa()
    const contas = contasFalsas(cli.chamadas)
    const alvo: AlvoDaApi = { ...ALVO_DEV, projeto: 'abcdefghij0123456789' }
    await expect(rodarRoteiro1({ alvo, executor: cli.executor, contas: contas.fonte })).rejects.toThrow(ErroDeUso)
    expect(cli.chamadas).toEqual([])
  })

  test('saída legível e JSON passo a passo, sem senha, CPF completo, e-mail nem token', async () => {
    const { resultado, chamadas } = await rodar()
    const senha = chamadas[0]?.entrada?.trimEnd() ?? ''
    const email = valorDe(chamadas[0], '--email') ?? ''
    const cpf = valorDe(chamadas[0], '--cpf') ?? ''
    const legivel = formatarRoteiro(resultado)
    const json = JSON.stringify(resultado)
    for (const saida of [legivel, json]) {
      expect(saida).not.toContain(senha)
      expect(saida).not.toContain(email)
      expect(saida).not.toContain(cpf)
      expect(saida).not.toContain(TOKEN_DE_TESTE_TURNSTILE)
    }
    expect(legivel.split('\n')).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^Roteiro 1 · Conta · projeto ligado /),
        expect.stringMatching(/^ {2}✓ 1\. conta criar +\d+ ms {2}/),
        expect.stringMatching(/^ {2}✓ 6\. conta resumo depois de sair/),
        'Limpeza: ✓ conta da persona apagada (aaaaaaaa…)',
        'Roteiro 1 PASSOU.',
      ]),
    )
    expect(resultado.persona.cpf).toMatch(/^\*\*\*\.\d{3}\.\d{3}-\*\*$/)
  })

  test('passo pulado e falha aparecem na saída legível', async () => {
    const { resultado } = await rodar({ 'conta entrar': () => erroJson('credenciais_invalidas') })
    const legivel = formatarRoteiro(resultado)
    expect(legivel).toContain('  ✗ 3. conta entrar')
    expect(legivel).toContain('recusado: credenciais_invalidas (saída 1)')
    expect(legivel).toContain('  – 4. conta resumo')
    expect(legivel.split('\n').at(-1)).toBe('Roteiro 1 NÃO PASSOU: veja o passo que falhou acima.')
  })

  test('erro em texto (sem JSON) mostra a 1ª linha da saída de erro, curta', async () => {
    const { resultado } = await rodar({
      'conta criar': () => ({
        codigo: 1,
        saida: '',
        erro: `Comando desconhecido: conta criar\n\nVai de Baly: CLI do backend\n${'x'.repeat(300)}`,
        ms: 1,
      }),
    })
    expect(resultado.passos[0]?.evidencia).toBe(
      'recusado: sem código de erro (saída 1): Comando desconhecido: conta criar',
    )
    const longo = await rodar({ 'conta criar': () => ({ codigo: 1, saida: '', erro: 'y'.repeat(300), ms: 1 }) })
    expect(longo.resultado.passos[0]?.evidencia).toBe(`recusado: sem código de erro (saída 1): ${'y'.repeat(120)}…`)
  })
})
