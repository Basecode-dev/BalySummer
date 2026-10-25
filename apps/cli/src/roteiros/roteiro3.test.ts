import { describe, expect, test } from 'vitest'
import { TOKEN_DE_TESTE_TURNSTILE } from '../ataques/alvo.ts'
import type { AlvoDaApi } from '../ataques/alvo.ts'
import { ErroDeUso } from '../saida.ts'
import {
  ALVO_DEV,
  cliFalsa,
  dublesDoMotor,
  erroJson,
  ID_DO_PARTICIPANTE,
  nomeDoComando,
  okJson,
  valorDe,
} from './dubles.fixture.ts'
import type { Resposta } from './dubles.fixture.ts'
import type { ChamadaDaCli } from './executor.ts'
import {
  CONTRATO_DA_CLI_3,
  formatarRoteiro3,
  logradouroDoRoteiro3,
  nomeDoPremioDoRoteiro3,
  rastreioDoRoteiro3,
  rodarRoteiro3,
} from './roteiro3.ts'

const FOTO = 'cccccccc-0000-4000-8000-000000000003'

/**
 * A CLI de depois do merge da frente A (S-07; contrato P4, L3, L4, G5, G7, H4), mais conta, cupom e moderação. O
 * estado do resgate avança a cada `logistica avancar`, como o banco faria.
 */
function padrao(): Record<string, Resposta> {
  let chave = ''
  let cpf = '***.***.***-**'
  let rastreio: string | null = null
  let status = 'solicitado'
  return {
    'conta criar': (c) => {
      const digitos = valorDe(c, '--cpf') ?? ''
      cpf = `***.${digitos.slice(3, 6)}.${digitos.slice(6, 9)}-**`
      return okJson({ email: 'p***@teste.local' })
    },
    'conta confirmar': () => okJson({ primeiro_nome: 'Persona' }),
    'cupom checar-chave': (c) => {
      chave = valorDe(c, '--chave') ?? ''
      return okJson({ chave, uf: 'SP', emissao: '10/2026' })
    },
    'cupom url': () => okJson({ foto_id: FOTO, expira_em: '2026-10-25T13:05:00.000Z' }),
    'cupom processar': () => okJson({ foto_id: FOTO, bytes_final: 900, metadados_removidos: true }),
    'cupom enviar': () =>
      okJson({ id: 123, protocolo: 'C-123', pontos: 4, status: 'em_analise', prazo_ate: '2026-10-27T13:00:00.000Z' }),
    'admin entrar': (_c, vez) =>
      vez % 2 === 1 ? okJson({ proximo: 'cadastrar_totp' }) : okJson({ sessao_expira_em: '2026-10-25T21:00:00.000Z' }),
    'admin mfa': () => okJson({ mfa_ativo: true }),
    'moderacao abrir': () => okJson({ id: 123, protocolo: 'C-123', reservado_ate: '2026-10-25T13:10:00.000Z' }),
    'moderacao ver': () =>
      okJson({
        id: 123,
        protocolo: 'C-123',
        chave: `…${chave.slice(-6)}`,
        participante: { nome: 'Persona T.', cpf },
        fotos: [{ foto_id: FOTO, ordem: 1 }],
        pagina: { obrigatoria: false, url: null },
        sinais: [],
      }),
    'moderacao foto': () => okJson({ foto_id: FOTO, vista: true }),
    'moderacao decidir': () => okJson({ id: 123, status: 'aprovado', pontos_creditados: 4 }),
    'premios criar': () => okJson({ id: 77, ativo: false }),
    'premios ativar': () => okJson({ id: 77, ativo: true }),
    'premios desativar': () => okJson({ id: 77, ativo: false }),
    cartela: () => okJson({ disponivel: 4, acumulado: 4, em_analise: 0, usados: 0, atividade: [] }),
    'resgate pedir': () =>
      okJson({
        id: 9,
        protocolo: 'BALY-2026-000009',
        status: 'solicitado',
        eventos: [{ status: 'solicitado', em: '2026-10-25T13:20:00.000Z' }],
        saldo_apos: 0,
        email: 'p***@teste.local',
      }),
    'logistica conferir': () => {
      status = 'aprovado'
      return okJson({ id: 9, status })
    },
    'logistica avancar': (c) => {
      status = status === 'aprovado' ? 'separado' : 'enviado'
      rastreio = valorDe(c, '--rastreio') ?? rastreio
      return okJson({ id: 9, status, rastreio })
    },
    'historico resgates': () =>
      okJson({
        itens: [
          {
            id: 9,
            protocolo: 'BALY-2026-000009',
            premio: { nome: 'Prêmio', modelo: 'Modelo de teste' },
            pontos: 4,
            status,
            eventos: [{ status: 'solicitado' }, { status: 'aprovado' }, { status: 'separado' }, { status: 'enviado' }],
            rastreio,
            cancelado: false,
          },
        ],
        proximo_cursor: null,
      }),
    'conta sair': () => okJson({}),
  }
}

async function rodar(sobrescritas: Readonly<Record<string, Resposta>> = {}, falharEquipe?: 'logistica') {
  const cli = cliFalsa({ ...padrao(), ...sobrescritas })
  const motor = dublesDoMotor(cli.chamadas, falharEquipe === undefined ? {} : { falharEquipe })
  const resultado = await rodarRoteiro3({ alvo: ALVO_DEV, executor: cli.executor, ...motor })
  return { resultado, ...cli, ...motor }
}

const SEQUENCIA = [
  'conta criar',
  'conta confirmar',
  'cupom checar-chave',
  'cupom url',
  'cupom processar',
  'cupom enviar',
  'admin entrar',
  'admin mfa',
  'admin entrar',
  'moderacao abrir',
  'moderacao ver',
  'moderacao foto',
  'moderacao decidir',
  'premios criar',
  'premios ativar',
  'cartela',
  'resgate pedir',
  'admin entrar',
  'admin mfa',
  'admin entrar',
  'logistica conferir',
  'logistica avancar',
  'logistica avancar',
  'historico resgates',
  'conta sair',
]
const indice = (nome: string, vez = 1) => SEQUENCIA.flatMap((n, i) => (n === nome ? [i] : []))[vez - 1] ?? -1

describe('Roteiro 3 · resgate, caixa-preta pela própria CLI (plano v3 §8; S-07)', () => {
  test('saldo pela moderação → prêmio de teste → resgate com senha → logística confere e avança → histórico', async () => {
    const { chamadas, resultado } = await rodar()
    // A limpeza desativa o prêmio de teste depois dos passos.
    expect(chamadas.map(nomeDoComando)).toEqual([...SEQUENCIA, 'premios desativar'])
    for (const chamada of chamadas) expect(chamada.args).toContain('--json')
    expect(resultado.passos.every((p) => p.estado === 'ok')).toBe(true)
    expect(resultado.ok).toBe(true)
    expect(resultado.limpeza.evidencia).toContain('prêmio de teste 77 desativado')
  })

  test('os ids passam de um passo para o outro: prêmio, faixa = pontos, resgate e rastreio', async () => {
    const { por, resultado } = await rodar()
    const criar = por('premios criar')
    expect(valorDe(criar, '--faixa')).toBe('4')
    expect(valorDe(criar, '--estoque')).toBe('1')
    expect(valorDe(criar, '--nome')).toBe(nomeDoPremioDoRoteiro3(resultado.execucao))
    expect(valorDe(por('premios ativar'), '--id')).toBe('77')
    expect(valorDe(por('resgate pedir'), '--premio')).toBe('77')
    expect(valorDe(por('logistica conferir'), '--id')).toBe('9')
    expect(valorDe(por('logistica avancar', 1), '--rastreio')).toBeUndefined()
    expect(valorDe(por('logistica avancar', 2), '--rastreio')).toBe(rastreioDoRoteiro3(resultado.execucao))
    expect(valorDe(por('premios desativar'), '--id')).toBe('77')
  })

  test('resgate pedir: senha só pela entrada padrão, Turnstile de teste e o endereço sintético completo', async () => {
    const { por, resultado } = await rodar()
    const pedir = por('resgate pedir')
    const { cep, numero, bairro, cidade, uf } = CONTRATO_DA_CLI_3.endereco
    expect(valorDe(pedir, '--turnstile')).toBe(TOKEN_DE_TESTE_TURNSTILE)
    expect(valorDe(pedir, '--logradouro')).toBe(logradouroDoRoteiro3(resultado.execucao))
    const opcoes = { '--cep': cep, '--numero': numero, '--bairro': bairro, '--cidade': cidade, '--uf': uf }
    for (const [opcao, valor] of Object.entries(opcoes)) expect(valorDe(pedir, opcao)).toBe(valor)
    expect(pedir?.entrada).toMatch(/^[0-9a-f]{32}Aa1\n$/)
    expect(pedir?.args.join(' ')).not.toContain(pedir?.entrada?.trimEnd() ?? '-')
  })

  test('três personas (participante, auditor e logística), cada uma com IP, aparelho e sessões próprios', async () => {
    const { chamadas, membros, resultado } = await rodar()
    expect(membros.map((m) => m.papel)).toEqual(['auditor', 'logistica'])
    const env = (c: ChamadaDaCli | undefined) => c?.env ?? {}
    const pasta = (c: ChamadaDaCli) => env(c).BALY_CLI_FRENTE
    const doLogistico = chamadas.filter((c) => (c.args[0] ?? '') === 'logistica')
    const doAuditor = chamadas.filter((c) => ['moderacao', 'premios'].includes(c.args[0] ?? ''))
    for (const c of doLogistico) expect(pasta(c)).toBe(`roteiro3-${resultado.execucao}-logistica`)
    for (const c of doAuditor) expect(pasta(c)).toBe(`roteiro3-${resultado.execucao}-auditor`)
    const entradas = chamadas.filter((c) => nomeDoComando(c) === 'admin entrar')
    expect(entradas.map((c) => valorDe(c, '--email'))).toEqual([
      membros[0]?.email,
      membros[0]?.email,
      membros[1]?.email,
      membros[1]?.email,
    ])
    const ips = new Set([chamadas[0], doAuditor[0], doLogistico[0]].map((c) => env(c).BALY_CLI_IP))
    expect(ips.size).toBe(3)
  })

  test('sem saldo suficiente, prêmio esgotado ou conta restrita, o resgate reprova o passo', async () => {
    for (const erro of ['saldo_insuficiente', 'esgotado', 'conta_restrita']) {
      const { resultado, chamadas } = await rodar({ 'resgate pedir': () => erroJson(erro) })
      expect(resultado.passos[indice('resgate pedir')]).toMatchObject({ estado: 'falhou', codigo_erro: erro })
      expect(chamadas.some((c) => nomeDoComando(c) === 'logistica conferir')).toBe(false)
      // Mesmo com a falha, o prêmio de teste sai da vitrine.
      expect(nomeDoComando(chamadas.at(-1) ?? { args: [] })).toBe('premios desativar')
    }
  })

  test('saldo depois do resgate diferente de 0 ou protocolo fora do contrato reprova o passo', async () => {
    const saldo = await rodar({
      'resgate pedir': () => okJson({ id: 9, protocolo: 'BALY-2026-000009', saldo_apos: 4 }),
    })
    expect(saldo.resultado.passos[indice('resgate pedir')]?.evidencia).toBe('saldo_apos 4, esperado 0')
    const protocolo = await rodar({ 'resgate pedir': () => okJson({ id: 9, protocolo: 'R-9', saldo_apos: 0 }) })
    expect(protocolo.resultado.passos[indice('resgate pedir')]?.evidencia).toBe(
      'id ou protocolo do resgate fora do contrato',
    )
  })

  test('conferência recusada (conta sinalizada) ou avanço sem rastreio reprova o passo', async () => {
    const sinalizada = await rodar({ 'logistica conferir': () => erroJson('conta_sinalizada') })
    expect(sinalizada.resultado.passos[indice('logistica conferir')]?.codigo_erro).toBe('conta_sinalizada')
    const semRastreio = await rodar({
      'logistica avancar': (_c, vez) =>
        vez === 1 ? okJson({ id: 9, status: 'separado' }) : okJson({ id: 9, status: 'enviado', rastreio: null }),
    })
    expect(semRastreio.resultado.passos[indice('logistica avancar', 2)]?.evidencia).toBe(
      'o rastreio não voltou como enviado',
    )
  })

  test('o histórico precisa mostrar o resgate enviado com o rastreio', async () => {
    const { resultado } = await rodar({
      'historico resgates': () => okJson({ itens: [{ protocolo: 'BALY-2026-000009', status: 'solicitado' }] }),
    })
    expect(resultado.passos[indice('historico resgates')]?.evidencia).toBe('status "solicitado", esperado enviado')
  })

  test('a saída de qualquer passo não pode trazer o endereço sintético', async () => {
    const respostas = padrao()
    let logradouro = ''
    const pedir = respostas['resgate pedir']
    respostas['resgate pedir'] = (c, vez) => {
      logradouro = valorDe(c, '--logradouro') ?? ''
      return pedir === undefined ? erroJson('sem_resposta') : pedir(c, vez)
    }
    respostas['logistica conferir'] = () => okJson({ id: 9, status: 'aprovado', endereco: { logradouro } })
    const cli = cliFalsa(respostas)
    const resultado = await rodarRoteiro3({ alvo: ALVO_DEV, executor: cli.executor, ...dublesDoMotor(cli.chamadas) })
    expect(resultado.passos[indice('logistica conferir')]?.evidencia).toBe('a saída trouxe o endereço')
  })

  test('prêmio não desativado na limpeza: a limpeza falha e o roteiro não passa', async () => {
    const { resultado } = await rodar({ 'premios desativar': () => erroJson('premio_indisponivel') })
    expect(resultado.passos.every((p) => p.estado === 'ok')).toBe(true)
    expect(resultado.limpeza.ok).toBe(false)
    expect(resultado.limpeza.evidencia).toContain('prêmio de teste 77 não desativado (premio_indisponivel)')
    expect(resultado.ok).toBe(false)
  })

  test('falha antes do prêmio: nada a desativar; equipe apagada e participante com cupom mantido (P-076)', async () => {
    const { resultado, chamadas, membrosApagados, apagadas } = await rodar({
      'moderacao decidir': () => erroJson('pagina_pendente'),
    })
    expect(chamadas.some((c) => c.args[0] === 'premios')).toBe(false)
    expect(membrosApagados).toHaveLength(2)
    expect(apagadas).toEqual([])
    expect(resultado.ok).toBe(false)
  })

  test('sem a logística de teste: nenhum passo roda, a conta do auditor criada é apagada', async () => {
    const { resultado, chamadas, membros, membrosApagados, apagadas } = await rodar({}, 'logistica')
    expect(chamadas).toEqual([])
    expect(resultado.preparacao).toEqual({ ok: false, evidencia: 'equipe de teste não criada (papel não gravado)' })
    expect(membrosApagados).toEqual(membros.map((m) => m.id))
    expect(apagadas).toEqual([])
  })

  test('alvo fora do dev e da pilha local: recusa antes de criar qualquer coisa', async () => {
    const cli = cliFalsa(padrao())
    const motor = dublesDoMotor(cli.chamadas)
    const alvo: AlvoDaApi = { ...ALVO_DEV, projeto: 'abcdefghij0123456789' }
    await expect(rodarRoteiro3({ alvo, executor: cli.executor, ...motor })).rejects.toThrow(ErroDeUso)
    expect(cli.chamadas).toEqual([])
    expect(motor.membros).toEqual([])
  })

  test('saída legível e JSON sem senhas, CPF, e-mails, endereço, chave nem token de teste', async () => {
    const { resultado, chamadas, membros } = await rodar()
    const criar = chamadas[0]
    const proibidos = [
      criar?.entrada?.trimEnd() ?? '',
      valorDe(criar, '--email') ?? '',
      valorDe(criar, '--cpf') ?? '',
      valorDe(chamadas[2], '--chave') ?? '',
      logradouroDoRoteiro3(resultado.execucao),
      ...membros.flatMap((m) => [m.senha, m.email]),
      TOKEN_DE_TESTE_TURNSTILE,
      ID_DO_PARTICIPANTE,
    ]
    const legivel = formatarRoteiro3(resultado)
    for (const saida of [legivel, JSON.stringify(resultado)]) {
      for (const valor of proibidos) expect(saida).not.toContain(valor)
    }
    expect(legivel).toContain('Roteiro 3 · Resgate')
    expect(legivel).toContain('Equipe de teste (logistica)')
    expect(legivel).toContain('Roteiro 3 PASSOU.')
  })
})
