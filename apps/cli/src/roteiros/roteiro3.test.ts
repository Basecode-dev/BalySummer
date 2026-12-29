import { describe, expect, test } from 'vitest'
import { COLUNAS_DA_PLANILHA } from '@baly/core/resgate'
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
  NOME_DO_PARTICIPANTE_3,
  rastreioDoReenvioDoRoteiro3,
  linkDoRoteiro3,
  rastreioDoRoteiro3,
  rodarRoteiro3,
} from './roteiro3.ts'

const FOTO = 'cccccccc-0000-4000-8000-000000000003'
const PROTOCOLO = 'BALY-2026-000009'
const LIBERADO_EM = '2026-10-26T13:20:00.000Z'
/** 30 dias depois da liberação (regulamento 9.2, vs3). */
const PRAZO = '2026-11-25T13:20:00.000Z'

/**
 * A CLI depois da regulamento_vs3 (S-12): o participante põe o endereço e o celular no perfil antes da aprovação, e a
 * aprovação concede o brinde da faixa já `solicitado` (liberado sozinho, com o prazo); depois, a conferência, a
 * logística, o reenvio e o envio de novo, como o banco faria. O estado do brinde muda a cada passo.
 */
const ESTOQUE_POR_ITEM = {
  itens: [
    {
      chave: 'faixa:77',
      tipo: 'faixa',
      nome: 'Prêmio',
      faixas: [4],
      inativa: false,
      comprado: 1,
      prometido: 1,
      entregue: 0,
      livre: 0,
      pct_livre: 0,
      farol: 'vermelho',
      concedidos_no_periodo: 1,
      dura: { tipo: 'ja_falta' },
    },
  ],
  quadros: { vermelho: ['faixa:77'], amarelo: [], verde: [] },
  ritmo: { dias: 14, desde: '2026-10-11T13:20:00.000Z' },
}

function padrao(): Record<string, Resposta> {
  let chave = ''
  let cpf = '***.***.***-**'
  let rastreio: string | null = null
  let link: string | null = null
  let status = 'solicitado'
  const etapas = ['solicitado']
  const mudar = (novo: string) => {
    status = novo
    etapas.push(novo)
  }
  const eventos = () => etapas.map((s) => ({ status: s, em: '2026-10-25T13:20:00.000Z' }))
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
          brinde: { id: 9, protocolo: PROTOCOLO, status, confirmado_em: LIBERADO_EM, prazo_postagem_ate: PRAZO },
        },
      ]),
    'conta endereco': () =>
      okJson({
        resumo: 'Rua S***, 1** · Centro · São Paulo/SP · CEP 01001-***',
        atualizado_em: '2026-10-25T13:06:00.000Z',
        brindes_liberados: 0,
        brindes_atualizados: 0,
        brindes_com_a_logistica: 0,
      }),
    'conta dados': () =>
      okJson({ alterados: ['celular'], brindes_liberados: 0, brindes_atualizados: 0, brindes_com_a_logistica: 0 }),
    'conferencia ver-pessoa': () =>
      okJson({
        id: 9,
        brindes: [{ id: 9, protocolo: PROTOCOLO, status, pontos: 9 }],
        participante: {
          nome: 'Persona R.',
          cpf: '***.***.***-**',
          email: 'p***@teste.local',
          celular: '(11) 9****-0000',
        },
        endereco: { cep: '01001-***', logradouro: 'Rua ***', numero: '***', bairro: 'Centro', cidade: 'São Paulo' },
        endereco_decifrado: true,
      }),
    'conferencia confirmar-todos': () => {
      mudar('aprovado')
      return okJson({ ids: [9], status })
    },
    'logistica avancar': (c) => {
      mudar(status === 'aprovado' ? 'separado' : 'enviado')
      rastreio = valorDe(c, '--rastreio') ?? rastreio
      link = valorDe(c, '--link') ?? link
      return okJson({ id: 9, status, rastreio, rastreio_url: link })
    },
    'logistica envio': () =>
      okJson({ id: 9, brindes: [{ id: 9, protocolo: PROTOCOLO, status }], modelos_disponiveis: [] }),
    'logistica avancar-envio': (c) => {
      mudar(status === 'aprovado' ? 'separado' : 'enviado')
      rastreio = valorDe(c, '--rastreio') ?? rastreio
      link = valorDe(c, '--link') ?? link
      return okJson({ ids: [9], status, rastreio, rastreio_url: link })
    },
    'logistica planilha': () =>
      okJson({
        linhas: 1,
        cortado: false,
        arquivo: 'entregas-endereco-conferido-2026-10-25-1020.csv',
        colunas: [...COLUNAS_DA_PLANILHA],
      }),
    // S-28: o prêmio de teste (77) com 1 unidade e o brinde desta execução.
    'estoque por-item': () => okJson(ESTOQUE_POR_ITEM),
    'logistica reenviar': () => {
      mudar('separado')
      rastreio = null
      link = null
      return okJson({ id: 9, protocolo: PROTOCOLO, status })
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
            confirmado_em: LIBERADO_EM,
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
  'conta endereco',
  'conta dados',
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
  'historico resgates',
  'conferencia ver-pessoa',
  'conferencia confirmar-todos',
  'admin entrar',
  'admin mfa',
  'admin entrar',
  'logistica planilha',
  'estoque por-item',
  'logistica envio',
  'logistica avancar-envio',
  'logistica avancar-envio',
  'historico resgates',
  'logistica reenviar',
  'logistica avancar',
  'historico resgates',
  'conta sair',
]
const indice = (nome: string, vez = 1) => SEQUENCIA.flatMap((n, i) => (n === nome ? [i] : []))[vez - 1] ?? -1

describe('Roteiro 3 · brinde por faixa, caixa-preta pela própria CLI (plano v3 §8; S-09)', () => {
  test('perfil completo → faixa ativa → aprovação libera o brinde sozinho → conferência → logística → reenvio', async () => {
    const { chamadas, resultado } = await rodar()
    // A limpeza desativa o prêmio de teste depois dos passos.
    expect(chamadas.map(nomeDoComando)).toEqual([...SEQUENCIA, 'premios desativar'])
    for (const chamada of chamadas) expect(chamada.args).toContain('--json')
    expect(resultado.passos.every((p) => p.estado === 'ok')).toBe(true)
    expect(resultado.ok).toBe(true)
    expect(resultado.limpeza.evidencia).toContain('prêmio de teste 77 desativado')
  })

  test('nenhum passo pede nem confirma resgate: o brinde vem da faixa (S-09) e é liberado sozinho (S-12)', async () => {
    const { chamadas } = await rodar()
    expect(chamadas.some((c) => c.args[0] === 'resgate' || c.args[0] === 'brindes')).toBe(false)
  })

  test('os ids passam de um passo para o outro: prêmio, faixa = pontos, brinde (pelo protocolo) e rastreio', async () => {
    const { por, resultado } = await rodar()
    const criar = por('premios criar')
    expect(valorDe(criar, '--faixa')).toBe('4')
    expect(valorDe(criar, '--estoque')).toBe('1')
    expect(valorDe(criar, '--nome')).toBe(nomeDoPremioDoRoteiro3(resultado.execucao))
    expect(valorDe(por('premios ativar'), '--id')).toBe('77')
    expect(por('premios listar')?.args).toContain('--logado')
    expect(valorDe(por('conferencia ver-pessoa'), '--id')).toBe('9')
    expect(valorDe(por('conferencia confirmar-todos'), '--ids')).toBe('9')
    expect(valorDe(por('logistica envio'), '--id')).toBe('9')
    expect(valorDe(por('logistica avancar-envio', 1), '--ids')).toBe('9')
    expect(valorDe(por('logistica avancar-envio', 1), '--para')).toBe('separado')
    expect(valorDe(por('logistica avancar-envio', 1), '--rastreio')).toBeUndefined()
    expect(valorDe(por('logistica avancar-envio', 2), '--para')).toBe('enviado')
    expect(valorDe(por('logistica avancar-envio', 2), '--rastreio')).toBe(rastreioDoRoteiro3(resultado.execucao))
    expect(valorDe(por('logistica avancar-envio', 2), '--link')).toBe(
      linkDoRoteiro3(rastreioDoRoteiro3(resultado.execucao)),
    )
    expect(valorDe(por('logistica avancar-envio', 1), '--link')).toBeUndefined()
    expect(valorDe(por('logistica reenviar'), '--id')).toBe('9')
    expect(por('logistica reenviar')?.args).toContain('--confirmar')
    // S-32: a planilha com o filtro na situação do brinde, para o passo provar que ele veio.
    expect(por('logistica planilha')?.args).toEqual(expect.arrayContaining(['--status', 'aprovado']))
    expect(valorDe(por('logistica avancar', 1), '--rastreio')).toBe(rastreioDoReenvioDoRoteiro3(resultado.execucao))
    expect(rastreioDoReenvioDoRoteiro3(resultado.execucao)).not.toBe(rastreioDoRoteiro3(resultado.execucao))
    expect(valorDe(por('premios desativar'), '--id')).toBe('77')
  })

  test('endereço e celular no perfil antes da aprovação: senha só pela entrada padrão, Turnstile de teste', async () => {
    const { chamadas, por, resultado } = await rodar()
    const endereco = por('conta endereco', 1)
    expect(endereco?.args.slice(0, 3)).toEqual(['conta', 'endereco', 'definir'])
    const { cep, numero, bairro, cidade, uf } = CONTRATO_DA_CLI_3.endereco
    expect(valorDe(endereco, '--turnstile')).toBe(TOKEN_DE_TESTE_TURNSTILE)
    expect(valorDe(endereco, '--logradouro')).toBe(logradouroDoRoteiro3(resultado.execucao))
    const opcoes = { '--cep': cep, '--numero': numero, '--bairro': bairro, '--cidade': cidade, '--uf': uf }
    for (const [opcao, valor] of Object.entries(opcoes)) expect(valorDe(endereco, opcao)).toBe(valor)
    const dados = por('conta dados', 1)
    expect(valorDe(dados, '--celular')).toBe(CONTRATO_DA_CLI_3.celular)
    expect(valorDe(dados, '--nome')).toBe(NOME_DO_PARTICIPANTE_3)
    expect(valorDe(dados, '--nascimento')).toBe(CONTRATO_DA_CLI_3.nascimento)
    expect(valorDe(dados, '--turnstile')).toBe(TOKEN_DE_TESTE_TURNSTILE)
    for (const chamada of [endereco, dados]) {
      expect(chamada?.entrada).toMatch(/^[0-9a-f]{32}Aa1\n$/)
      expect(chamada?.args.join(' ')).not.toContain(chamada?.entrada?.trimEnd() ?? '-')
    }
    // O perfil fica completo antes da aprovação: o brinde nasce liberado.
    const posicao = (nome: string) => chamadas.findIndex((c) => nomeDoComando(c) === nome)
    expect(posicao('conta dados')).toBeLessThan(posicao('moderacao decidir'))
    expect(posicao('conta endereco')).toBeLessThan(posicao('moderacao decidir'))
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

  test('a faixa precisa aparecer atingida, com o brinde já solicitado e o prazo de 30 dias da liberação', async () => {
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
    const aguardando = await rodar({
      'premios listar': () =>
        okJson([
          {
            id: 77,
            atingida: true,
            brinde: {
              id: 9,
              protocolo: PROTOCOLO,
              status: 'disponivel',
              confirmado_em: null,
              prazo_postagem_ate: null,
            },
          },
        ]),
    })
    expect(aguardando.resultado.passos[indice('premios listar')]?.evidencia).toBe(
      'brinde "disponivel", esperado solicitado (liberado sozinho)',
    )
    // Nem a conferência roda com o brinde preso esperando o perfil.
    expect(aguardando.chamadas.some((c) => nomeDoComando(c) === 'conferencia confirmar-todos')).toBe(false)
    const prazoErrado = await rodar({
      'premios listar': () =>
        okJson([
          {
            id: 77,
            atingida: true,
            brinde: {
              id: 9,
              protocolo: PROTOCOLO,
              status: 'solicitado',
              confirmado_em: LIBERADO_EM,
              prazo_postagem_ate: '2026-11-24T13:20:00.000Z',
            },
          },
        ]),
    })
    expect(prazoErrado.resultado.passos[indice('premios listar')]?.evidencia).toBe(
      'o prazo de postagem não é de 30 dias da liberação',
    )
  })

  test('endereço ou celular recusado (senha incorreta, conta restrita) reprova e nada da equipe roda', async () => {
    for (const comando of ['conta endereco', 'conta dados']) {
      for (const erro of ['senha_incorreta', 'conta_restrita']) {
        const { resultado, chamadas } = await rodar({ [comando]: () => erroJson(erro) })
        expect(resultado.passos[indice(comando)]).toMatchObject({ estado: 'falhou', codigo_erro: erro })
        // O prêmio de teste ainda não existe: nada a desativar.
        expect(chamadas.some((c) => ['premios criar', 'premios desativar'].includes(nomeDoComando(c)))).toBe(false)
      }
    }
  })

  test('perfil gravado sem o celular, ou liberando brinde antes da aprovação, reprova o passo', async () => {
    const semCelular = await rodar({
      'conta dados': () =>
        okJson({ alterados: [], brindes_liberados: 0, brindes_atualizados: 0, brindes_com_a_logistica: 0 }),
    })
    expect(semCelular.resultado.passos[indice('conta dados')]?.evidencia).toBe(
      'o celular não aparece entre os campos alterados',
    )
    const liberouAntes = await rodar({
      'conta dados': () =>
        okJson({ alterados: ['celular'], brindes_liberados: 1, brindes_atualizados: 0, brindes_com_a_logistica: 0 }),
    })
    expect(liberouAntes.resultado.passos[indice('conta dados')]?.evidencia).toBe(
      'brindes_liberados 1, esperado 0 (sem brinde)',
    )
    const enderecoSemResumo = await rodar({
      'conta endereco': () => okJson({ brindes_liberados: 0, brindes_atualizados: 0, brindes_com_a_logistica: 0 }),
    })
    expect(enderecoSemResumo.resultado.passos[indice('conta endereco')]?.evidencia).toBe(
      'conta endereco definir não devolveu o resumo',
    )
  })

  test('o histórico do brinde liberado: solicitado, só a concessão na linha do tempo e o prazo', async () => {
    const comConfirmacao = await rodar({
      'historico resgates': () =>
        okJson({
          itens: [
            {
              id: 9,
              protocolo: PROTOCOLO,
              status: 'solicitado',
              eventos: [{ status: 'solicitado' }, { status: 'aprovado' }, { status: 'solicitado' }],
              confirmado_em: LIBERADO_EM,
              prazo_postagem_ate: PRAZO,
            },
          ],
        }),
    })
    expect(comConfirmacao.resultado.passos[indice('historico resgates', 1)]?.evidencia).toBe(
      'linha do tempo ["solicitado","aprovado","solicitado"], esperado só a concessão, terminando em solicitado',
    )
  })

  test('D30: o auditor abre o pedido antes de confirmar; recusado ou sem os dados do perfil, nada é confirmado', async () => {
    const { chamadas } = await rodar()
    const posicao = (nome: string) => chamadas.findIndex((c) => nomeDoComando(c) === nome)
    expect(posicao('conferencia ver-pessoa')).toBeGreaterThan(-1)
    expect(posicao('conferencia ver-pessoa')).toBeLessThan(posicao('conferencia confirmar-todos'))
    const recusado = await rodar({ 'conferencia ver-pessoa': () => erroJson('resgate_fora_de_conferencia') })
    expect(recusado.resultado.passos[indice('conferencia ver-pessoa')]).toMatchObject({
      estado: 'falhou',
      codigo_erro: 'resgate_fora_de_conferencia',
    })
    expect(recusado.chamadas.some((c) => nomeDoComando(c) === 'conferencia confirmar-todos')).toBe(false)
    const semCelular = await rodar({
      'conferencia ver-pessoa': () =>
        okJson({
          id: 9,
          brindes: [{ id: 9, protocolo: PROTOCOLO, status: 'solicitado' }],
          participante: { celular: null },
          endereco_decifrado: true,
        }),
    })
    expect(semCelular.resultado.passos[indice('conferencia ver-pessoa')]?.evidencia).toBe(
      'o pedido não traz o endereço e o celular copiados do perfil',
    )
    const outroStatus = await rodar({
      'conferencia ver-pessoa': () =>
        okJson({
          id: 9,
          brindes: [{ id: 9, protocolo: PROTOCOLO, status: 'disponivel' }],
          endereco_decifrado: false,
        }),
    })
    expect(outroStatus.resultado.passos[indice('conferencia ver-pessoa')]?.evidencia).toBe(
      `o grupo não é só o ${PROTOCOLO} em conferência`,
    )
    // S-21: o grupo com outro brinde além do pedido do roteiro também reprova (a persona tem um brinde só).
    const grupoMaior = await rodar({
      'conferencia ver-pessoa': () =>
        okJson({
          id: 9,
          brindes: [
            { id: 9, protocolo: PROTOCOLO, status: 'solicitado' },
            { id: 10, protocolo: 'BALY-2026-000010', status: 'solicitado' },
          ],
          participante: { celular: '(11) 9****-0000' },
          endereco_decifrado: true,
        }),
    })
    expect(grupoMaior.resultado.passos[indice('conferencia ver-pessoa')]?.estado).toBe('falhou')
  })

  test('confirmar depois de uma mudança (resgate_alterado) reprova o passo e a logística não roda', async () => {
    const { resultado, chamadas } = await rodar({ 'conferencia confirmar-todos': () => erroJson('resgate_alterado') })
    expect(resultado.passos[indice('conferencia confirmar-todos')]?.codigo_erro).toBe('resgate_alterado')
    expect(chamadas.some((c) => nomeDoComando(c) === 'logistica avancar-envio')).toBe(false)
  })

  test('conferência recusada (conta sinalizada) ou avanço sem rastreio reprova o passo', async () => {
    const sinalizada = await rodar({ 'conferencia confirmar-todos': () => erroJson('conta_sinalizada') })
    expect(sinalizada.resultado.passos[indice('conferencia confirmar-todos')]?.codigo_erro).toBe('conta_sinalizada')
    const semRastreio = await rodar({
      'logistica avancar-envio': (_c, vez) =>
        vez === 1 ? okJson({ ids: [9], status: 'separado' }) : okJson({ ids: [9], status: 'enviado', rastreio: null }),
    })
    expect(semRastreio.resultado.passos[indice('logistica avancar-envio', 2)]?.evidencia).toBe(
      'o rastreio não voltou como enviado',
    )
    // S-22: o envio que não é só o brinde do roteiro reprova o passo.
    const envioMaior = await rodar({
      'logistica envio': () =>
        okJson({
          id: 9,
          brindes: [
            { id: 9, protocolo: PROTOCOLO, status: 'aprovado' },
            { id: 10, protocolo: 'BALY-2026-000010', status: 'aprovado' },
          ],
          modelos_disponiveis: [],
        }),
    })
    expect(envioMaior.resultado.passos[indice('logistica envio')]?.estado).toBe('falhou')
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
              confirmado_em: LIBERADO_EM,
              prazo_postagem_ate: PRAZO,
            },
          ],
          vez,
        }),
    })
    expect(resultado.passos[indice('historico resgates', 1)]?.estado).toBe('ok')
    expect(resultado.passos[indice('historico resgates', 2)]?.evidencia).toBe('status "solicitado", esperado enviado')
  })

  test('reenvio (S-12, regulamento 9.9): recusado ou fora de separado reprova; o histórico traz o rastreio novo', async () => {
    const recusado = await rodar({ 'logistica reenviar': () => erroJson('resgate_final') })
    expect(recusado.resultado.passos[indice('logistica reenviar')]).toMatchObject({
      estado: 'falhou',
      codigo_erro: 'resgate_final',
    })
    const foraDeSeparado = await rodar({
      'logistica reenviar': () => okJson({ id: 9, protocolo: PROTOCOLO, status: 'enviado' }),
    })
    expect(foraDeSeparado.resultado.passos[indice('logistica reenviar')]?.evidencia).toBe(
      `status "enviado", esperado separado do ${PROTOCOLO}`,
    )
    const respostas = padrao()
    const historico = respostas['historico resgates']
    respostas['historico resgates'] = (c, vez) => {
      const r = historico === undefined ? erroJson('sem_resposta') : historico(c, vez)
      // O histórico "esquece" o rastreio novo: continua com o do primeiro envio.
      return vez === 3 ? { ...r, saida: r.saida.replace(/RT[0-9A-F]+2BR/g, 'RTANTIGOBR') } : r
    }
    const cli = cliFalsa(respostas)
    const semRastreioNovo = await rodarRoteiro3({
      alvo: ALVO_DEV,
      executor: cli.executor,
      ...dublesDoMotor(cli.chamadas),
    })
    expect(semRastreioNovo.passos[indice('historico resgates', 3)]?.evidencia).toBe('o histórico não traz o rastreio')
  })

  test('S-28: o prêmio de teste fora do estoque por item, com estoque livre ou sem contar no ritmo reprova o passo', async () => {
    const item = ESTOQUE_POR_ITEM.itens[0]
    for (const errado of [
      { ...ESTOQUE_POR_ITEM, itens: [] },
      {
        ...ESTOQUE_POR_ITEM,
        itens: [{ ...item, prometido: 0, livre: 1, farol: 'verde', dura: { tipo: 'sem_saida' } }],
      },
      { ...ESTOQUE_POR_ITEM, itens: [{ ...item, concedidos_no_periodo: 0 }] },
    ]) {
      const { resultado } = await rodar({ 'estoque por-item': () => okJson(errado) })
      expect(resultado.passos.find((p) => p.comando === 'estoque por-item')?.estado).toBe('falhou')
    }
    // Sem o ritmo (o banco antes do `aplicar`), o passo passa e diz isso.
    const { resultado } = await rodar({ 'estoque por-item': () => okJson({ ...ESTOQUE_POR_ITEM, ritmo: null }) })
    const passo = resultado.passos.find((p) => p.comando === 'estoque por-item')
    expect(passo?.estado).toBe('ok')
    expect(passo?.evidencia).toContain('sem o ritmo')
  })

  test('S-19: a planilha sem o brinde conferido, sem as colunas do contrato ou com uma coluna a mais reprova o passo', async () => {
    for (const planilha of [
      okJson({ linhas: 0, cortado: false, arquivo: 'x.csv', colunas: [...COLUNAS_DA_PLANILHA] }),
      okJson({ linhas: 1, cortado: false, arquivo: 'x.csv', colunas: [...COLUNAS_DA_PLANILHA, 'CPF'] }),
      okJson({ linhas: 1, cortado: false, arquivo: 'x.csv', colunas: COLUNAS_DA_PLANILHA.slice(1) }),
    ]) {
      const { resultado } = await rodar({ 'logistica planilha': () => planilha })
      expect(resultado.ok).toBe(false)
    }
  })

  test('a saída de qualquer passo não pode trazer o endereço sintético', async () => {
    const respostas = padrao()
    let logradouro = ''
    const definir = respostas['conta endereco']
    respostas['conta endereco'] = (c, vez) => {
      logradouro = valorDe(c, '--logradouro') ?? logradouro
      return definir === undefined ? erroJson('sem_resposta') : definir(c, vez)
    }
    respostas['conferencia confirmar-todos'] = () => okJson({ ids: [9], status: 'aprovado', endereco: { logradouro } })
    const cli = cliFalsa(respostas)
    const resultado = await rodarRoteiro3({ alvo: ALVO_DEV, executor: cli.executor, ...dublesDoMotor(cli.chamadas) })
    expect(resultado.passos[indice('conferencia confirmar-todos')]?.evidencia).toBe('a saída trouxe o endereço')
  })

  test('S-12: a saída de qualquer passo não pode trazer o celular sintético completo (só mascarado)', async () => {
    const { resultado } = await rodar({
      'conferencia ver-pessoa': () =>
        okJson({
          id: 9,
          brindes: [{ id: 9, protocolo: PROTOCOLO, status: 'solicitado' }],
          participante: { celular: CONTRATO_DA_CLI_3.celular },
          endereco_decifrado: true,
        }),
    })
    expect(resultado.passos[indice('conferencia ver-pessoa')]?.evidencia).toBe('a saída trouxe o celular')
    expect(resultado.ok).toBe(false)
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
      CONTRATO_DA_CLI_3.celular,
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
