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
const PROTOCOLO = 'BALY-2026-000009'
const CONFIRMADO_EM = '2026-10-26T13:20:00.000Z'
/** 30 dias depois da confirmação (regulamento 9.2). */
const PRAZO = '2026-11-25T13:20:00.000Z'

/**
 * A CLI depois da resgate_confirmado: a aprovação concede o brinde da faixa (`disponivel`), o participante confirma o
 * resgate com o endereço e a logística avança, como o banco faria. O estado do brinde muda a cada passo.
 */
function padrao(): Record<string, Resposta> {
  let chave = ''
  let cpf = '***.***.***-**'
  let rastreio: string | null = null
  let status = 'disponivel'
  const eventos = () => {
    const ordem = ['disponivel', 'solicitado', 'aprovado', 'separado', 'enviado']
    return ordem.slice(0, ordem.indexOf(status) + 1).map((s) => ({ status: s, em: '2026-10-25T13:20:00.000Z' }))
  }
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
    'premios criar': () => okJson({ id: 77, ativo: false }),
    'premios ativar': () => okJson({ id: 77, ativo: true, retroativos: { concedidos: 3, restantes: 0 } }),
    'premios desativar': () => okJson({ id: 77, ativo: false, retroativos: { concedidos: 0, restantes: 0 } }),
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
    cartela: () => okJson({ acumulado: 4, teto: 200, pontos_perdidos: 0, em_analise: 0, faixas: [], atividade: [] }),
    'premios listar': () =>
      okJson([
        {
          id: 77,
          nome: 'Prêmio',
          modelo: 'Modelo de teste',
          faixa_pontos: 4,
          imagem_url: null,
          atingida: true,
          brinde: {
            id: 9,
            protocolo: PROTOCOLO,
            status,
            confirmado_em: status === 'disponivel' ? null : CONFIRMADO_EM,
            prazo_postagem_ate: status === 'disponivel' ? null : PRAZO,
          },
        },
      ]),
    'conta endereco': () => okJson({ cadastrado: false, resumo: null, atualizado_em: null }),
    'brindes confirmar': () => {
      status = 'solicitado'
      return okJson({
        id: 9,
        protocolo: PROTOCOLO,
        status,
        confirmado_em: CONFIRMADO_EM,
        prazo_postagem_ate: PRAZO,
        endereco_salvo: false,
        email: 'p***@teste.local',
      })
    },
    'conferencia confirmar': () => {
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
            protocolo: PROTOCOLO,
            origem: 'faixa',
            premio: { nome: 'Prêmio', modelo: 'Modelo de teste' },
            faixa_pontos: 4,
            status,
            eventos: eventos(),
            rastreio,
            cancelado: false,
            prazo_postagem_ate: PRAZO,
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
  'premios criar',
  'premios ativar',
  'moderacao abrir',
  'moderacao ver',
  'moderacao foto',
  'moderacao decidir',
  'cartela',
  'premios listar',
  'conta endereco',
  'brindes confirmar',
  'historico resgates',
  'conferencia confirmar',
  'admin entrar',
  'admin mfa',
  'admin entrar',
  'logistica avancar',
  'logistica avancar',
  'historico resgates',
  'conta sair',
]
const indice = (nome: string, vez = 1) => SEQUENCIA.flatMap((n, i) => (n === nome ? [i] : []))[vez - 1] ?? -1

describe('Roteiro 3 · brinde por faixa, caixa-preta pela própria CLI (plano v3 §8; S-09)', () => {
  test('faixa ativa → aprovação concede o brinde → participante confirma o resgate → logística → histórico', async () => {
    const { chamadas, resultado } = await rodar()
    // A limpeza desativa o prêmio de teste depois dos passos.
    expect(chamadas.map(nomeDoComando)).toEqual([...SEQUENCIA, 'premios desativar'])
    for (const chamada of chamadas) expect(chamada.args).toContain('--json')
    expect(resultado.passos.every((p) => p.estado === 'ok')).toBe(true)
    expect(resultado.ok).toBe(true)
    expect(resultado.limpeza.evidencia).toContain('prêmio de teste 77 desativado')
  })

  test('nenhum passo pede resgate: o brinde vem da faixa (S-09)', async () => {
    const { chamadas } = await rodar()
    expect(chamadas.some((c) => c.args[0] === 'resgate')).toBe(false)
  })

  test('os ids passam de um passo para o outro: prêmio, faixa = pontos, brinde (pelo protocolo) e rastreio', async () => {
    const { por, resultado } = await rodar()
    const criar = por('premios criar')
    expect(valorDe(criar, '--faixa')).toBe('4')
    expect(valorDe(criar, '--estoque')).toBe('1')
    expect(valorDe(criar, '--nome')).toBe(nomeDoPremioDoRoteiro3(resultado.execucao))
    expect(valorDe(por('premios ativar'), '--id')).toBe('77')
    expect(por('premios listar')?.args).toContain('--logado')
    expect(valorDe(por('brindes confirmar'), '--id')).toBe('9')
    expect(valorDe(por('conferencia confirmar'), '--id')).toBe('9')
    expect(valorDe(por('logistica avancar', 1), '--rastreio')).toBeUndefined()
    expect(valorDe(por('logistica avancar', 2), '--rastreio')).toBe(rastreioDoRoteiro3(resultado.execucao))
    expect(valorDe(por('premios desativar'), '--id')).toBe('77')
  })

  test('brindes confirmar: senha só pela entrada padrão, Turnstile de teste e o endereço sintético completo', async () => {
    const { por, resultado } = await rodar()
    const ler = por('conta endereco', 1)
    expect(ler?.args).toEqual(['conta', 'endereco', '--json'])
    expect(ler?.entrada).toBeUndefined()
    const confirmar = por('brindes confirmar', 1)
    expect(confirmar?.args.slice(0, 2)).toEqual(['brindes', 'confirmar'])
    const { cep, numero, bairro, cidade, uf } = CONTRATO_DA_CLI_3.endereco
    expect(valorDe(confirmar, '--turnstile')).toBe(TOKEN_DE_TESTE_TURNSTILE)
    expect(valorDe(confirmar, '--logradouro')).toBe(logradouroDoRoteiro3(resultado.execucao))
    const opcoes = { '--cep': cep, '--numero': numero, '--bairro': bairro, '--cidade': cidade, '--uf': uf }
    for (const [opcao, valor] of Object.entries(opcoes)) expect(valorDe(confirmar, opcao)).toBe(valor)
    expect(confirmar?.entrada).toMatch(/^[0-9a-f]{32}Aa1\n$/)
    expect(confirmar?.args.join(' ')).not.toContain(confirmar?.entrada?.trimEnd() ?? '-')
  })

  test('três personas (participante, auditor e logística), cada uma com IP, aparelho e sessões próprios', async () => {
    const { chamadas, membros, resultado } = await rodar()
    expect(membros.map((m) => m.papel)).toEqual(['auditor', 'logistica'])
    // faixas-adm: só o administrador cria e ativa faixa; a marca vai só para o auditor desta execução.
    expect(membros.map((m) => m.adm)).toEqual([true, false])
    const env = (c: ChamadaDaCli | undefined) => c?.env ?? {}
    const pasta = (c: ChamadaDaCli) => env(c).BALY_CLI_FRENTE
    const doLogistico = chamadas.filter((c) => (c.args[0] ?? '') === 'logistica')
    const doAuditor = chamadas.filter(
      (c) => ['moderacao'].includes(c.args[0] ?? '') || nomeDoComando(c) === 'premios criar',
    )
    for (const c of doLogistico) expect(pasta(c)).toBe(`roteiro3-${resultado.execucao}-logistica`)
    for (const c of doAuditor) expect(pasta(c)).toBe(`roteiro3-${resultado.execucao}-auditor`)
    // `premios listar --logado` é do participante (a lista dele), não da equipe.
    expect(pasta(chamadas.find((c) => nomeDoComando(c) === 'premios listar') ?? { args: [] })).not.toBe(
      `roteiro3-${resultado.execucao}-auditor`,
    )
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

  test('ativar sem a concessão retroativa na resposta (contrato antigo) reprova o passo', async () => {
    const { resultado } = await rodar({ 'premios ativar': () => okJson({ id: 77, ativo: true }) })
    expect(resultado.passos[indice('premios ativar')]?.evidencia).toBe(
      'premios ativar não devolveu a concessão retroativa',
    )
  })

  test('a faixa precisa aparecer atingida, com o brinde disponível (sem prazo até a confirmação)', async () => {
    const semBrinde = await rodar({
      'premios listar': () => okJson([{ id: 77, atingida: true, brinde: null }]),
    })
    expect(semBrinde.resultado.passos[indice('premios listar')]?.evidencia).toBe(
      'a faixa não aparece atingida com o brinde',
    )
    const semFaixa = await rodar({ 'premios listar': () => okJson([]) })
    expect(semFaixa.resultado.passos[indice('premios listar')]?.evidencia).toBe(
      'a faixa de teste 77 não está na lista logada',
    )
    const jaSolicitado = await rodar({
      'premios listar': () =>
        okJson([
          {
            id: 77,
            atingida: true,
            brinde: { id: 9, protocolo: PROTOCOLO, status: 'solicitado', prazo_postagem_ate: PRAZO },
          },
        ]),
    })
    expect(jaSolicitado.resultado.passos[indice('premios listar')]?.evidencia).toBe(
      'brinde "solicitado", esperado disponivel',
    )
    const comPrazo = await rodar({
      'premios listar': () =>
        okJson([
          {
            id: 77,
            atingida: true,
            brinde: { id: 9, protocolo: PROTOCOLO, status: 'disponivel', prazo_postagem_ate: PRAZO },
          },
        ]),
    })
    expect(comPrazo.resultado.passos[indice('premios listar')]?.evidencia).toBe(
      'o brinde disponível já tem prazo de postagem',
    )
  })

  test('confirmação recusada (senha incorreta, já confirmado ou conta restrita) reprova e a logística não roda', async () => {
    for (const erro of ['senha_incorreta', 'resgate_ja_confirmado', 'conta_restrita']) {
      const { resultado, chamadas } = await rodar({ 'brindes confirmar': () => erroJson(erro) })
      expect(resultado.passos[indice('brindes confirmar')]).toMatchObject({ estado: 'falhou', codigo_erro: erro })
      expect(chamadas.some((c) => nomeDoComando(c) === 'conferencia confirmar')).toBe(false)
      // Mesmo com a falha, o prêmio de teste sai da vitrine.
      expect(nomeDoComando(chamadas.at(-1) ?? { args: [] })).toBe('premios desativar')
    }
  })

  test('confirmação com prazo fora dos 30 dias ou e-mail sem máscara reprova o passo', async () => {
    const confirmado = {
      id: 9,
      protocolo: PROTOCOLO,
      status: 'solicitado',
      confirmado_em: CONFIRMADO_EM,
      prazo_postagem_ate: PRAZO,
      endereco_salvo: false,
      email: 'p***@teste.local',
    }
    const prazoErrado = await rodar({
      'brindes confirmar': () => okJson({ ...confirmado, prazo_postagem_ate: '2026-11-24T13:20:00.000Z' }),
    })
    expect(prazoErrado.resultado.passos[indice('brindes confirmar')]?.evidencia).toBe(
      'o prazo de postagem não é de 30 dias da confirmação',
    )
    const emailAberto = await rodar({
      'brindes confirmar': () => okJson({ ...confirmado, email: 'persona@teste.local' }),
    })
    expect(emailAberto.resultado.passos[indice('brindes confirmar')]?.evidencia).toBe(
      'o e-mail do aviso não voltou mascarado',
    )
  })

  test('conferência recusada (conta sinalizada) ou avanço sem rastreio reprova o passo', async () => {
    const sinalizada = await rodar({ 'conferencia confirmar': () => erroJson('conta_sinalizada') })
    expect(sinalizada.resultado.passos[indice('conferencia confirmar')]?.codigo_erro).toBe('conta_sinalizada')
    const semRastreio = await rodar({
      'logistica avancar': (_c, vez) =>
        vez === 1 ? okJson({ id: 9, status: 'separado' }) : okJson({ id: 9, status: 'enviado', rastreio: null }),
    })
    expect(semRastreio.resultado.passos[indice('logistica avancar', 2)]?.evidencia).toBe(
      'o rastreio não voltou como enviado',
    )
  })

  test('o histórico precisa mostrar o brinde enviado com o rastreio', async () => {
    const { resultado } = await rodar({
      'historico resgates': (_c, vez) =>
        okJson({
          itens: [
            {
              id: 9,
              protocolo: PROTOCOLO,
              status: 'solicitado',
              eventos: [{ status: 'disponivel' }, { status: 'solicitado' }],
            },
          ],
          vez,
        }),
    })
    expect(resultado.passos[indice('historico resgates', 1)]?.estado).toBe('ok')
    expect(resultado.passos[indice('historico resgates', 2)]?.evidencia).toBe('status "solicitado", esperado enviado')
  })

  test('a saída de qualquer passo não pode trazer o endereço sintético', async () => {
    const respostas = padrao()
    let logradouro = ''
    const confirmar = respostas['brindes confirmar']
    respostas['brindes confirmar'] = (c, vez) => {
      logradouro = valorDe(c, '--logradouro') ?? logradouro
      return confirmar === undefined ? erroJson('sem_resposta') : confirmar(c, vez)
    }
    respostas['conferencia confirmar'] = () => okJson({ id: 9, status: 'aprovado', endereco: { logradouro } })
    const cli = cliFalsa(respostas)
    const resultado = await rodarRoteiro3({ alvo: ALVO_DEV, executor: cli.executor, ...dublesDoMotor(cli.chamadas) })
    expect(resultado.passos[indice('conferencia confirmar')]?.evidencia).toBe('a saída trouxe o endereço')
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
      'premios criar': () => erroJson('sem_permissao'),
    })
    expect(chamadas.some((c) => nomeDoComando(c) === 'premios desativar')).toBe(false)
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
    expect(legivel).toContain('Roteiro 3 · Brinde por faixa')
    expect(legivel).toContain('Equipe de teste (logistica)')
    expect(legivel).toContain('Roteiro 3 PASSOU.')
  })
})
