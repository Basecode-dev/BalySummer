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
import { nomeDoMembroDeTeste } from './equipe.ts'
import type { ChamadaDaCli } from './executor.ts'
import {
  celularDoParticipante4,
  CONTRATO_DA_CLI_4,
  formatarRoteiro4,
  marcaDaExecucao,
  rodarRoteiro4,
} from './roteiro4.ts'

const FOTO_1 = 'cccccccc-0000-4000-8000-000000000001'
const GENERICO = 'O cupom não foi aprovado na análise.'
const INTERNO = 'Foto ilegível ou cortada'

/** A CLI como as specs a descrevem: conta e admin (A), cupom e leituras (U), moderação e planilha (M; S-24). */
function padrao(): Record<string, Resposta> {
  let chave = ''
  let cpf = '***.***.***-**'
  let nome = ''
  const ver = (id: number) =>
    okJson({
      id,
      protocolo: `C-${String(id)}`,
      chave: `…${chave.slice(-6)}`,
      reenvio_de: null,
      participante: { nome: 'Persona Q.', cpf },
      fotos: [{ foto_id: FOTO_1, ordem: 1 }],
      pagina: { obrigatoria: false, url: null },
      sinais: [{ codigo: 'conta_nova' }],
      risco: 10,
    })
  return {
    'conta criar': (c) => {
      const digitos = valorDe(c, '--cpf') ?? ''
      cpf = `***.${digitos.slice(3, 6)}.${digitos.slice(6, 9)}-**`
      nome = valorDe(c, '--nome') ?? ''
      return okJson({ email: 'p***@teste.local' })
    },
    'conta confirmar': () => okJson({ primeiro_nome: 'Persona' }),
    'cupom checar-chave': (c) => {
      chave = valorDe(c, '--chave') ?? ''
      return okJson({ chave, uf: 'SP', emissao: '10/2026' })
    },
    'cupom url': () => okJson({ foto_id: FOTO_1, expira_em: '2026-10-25T13:05:00.000Z' }),
    'cupom processar': (c) => okJson({ foto_id: valorDe(c, '--foto'), bytes_final: 900, metadados_removidos: true }),
    'cupom enviar': () =>
      okJson({ id: 123, protocolo: 'C-123', pontos: 9, status: 'em_analise', prazo_ate: '2026-10-27T13:00:00.000Z' }),
    'admin entrar': (_c, vez) =>
      vez % 2 === 1 ? okJson({ proximo: 'cadastrar_totp' }) : okJson({ sessao_expira_em: '2026-10-25T21:00:00.000Z' }),
    'admin mfa': () => okJson({ mfa_ativo: true }),
    'moderacao abrir': () => okJson({ id: 123, protocolo: 'C-123', reservado_ate: '2026-10-25T13:10:00.000Z' }),
    'moderacao ver': () => ver(123),
    'moderacao foto': (c) => okJson({ foto_id: valorDe(c, '--foto'), vista: true }),
    'moderacao decidir': () => okJson({ id: 123, status: 'reprovado', permite_reenvio: false, motivo_interno: 'foto' }),
    // S-23: o aviso de recusa com o protocolo e o cupom (o genérico), e a tela do cupom (sem dado da equipe).
    'avisos listar': () =>
      okJson({
        itens: [
          {
            id: 9,
            tipo: 'cupom_reprovado',
            titulo: 'Cupom reprovado',
            texto: 'O cupom C-123 não foi aprovado na análise.',
            lida: false,
            em: '2026-10-25T13:06:00.000Z',
            link: null,
            cupom: 'C-123',
          },
        ],
        proximo_cursor: null,
        nao_lidas: 1,
      }),
    'cupom ver': (c, vez) =>
      okJson(
        vez === 1
          ? {
              id: 123,
              protocolo: valorDe(c, '--protocolo'),
              status: 'reprovado',
              pontos: 0,
              pontos_declarados: 9,
              pontos_creditados: null,
              motivo: GENERICO,
              pode_reenviar: false,
              foto: true,
            }
          : {
              id: 123,
              protocolo: valorDe(c, '--protocolo'),
              status: 'aprovado',
              pontos: 12,
              pontos_declarados: 9,
              pontos_aprovados: 12,
              pontos_creditados: 12,
              motivo: null,
              pode_reenviar: false,
              // S-26: a correção da equipe, sem quem corrigiu nem a justificativa.
              correcao_equipe: {
                pontos_antes: 9,
                pontos_depois: 12,
                em: '2026-10-25T13:20:00.000Z',
                itens: [{ sku: 'trad_473', nome: 'Baly Tradicional', embalagem: '473 ml', qtd: 3, pontos: 9 }],
              },
              foto: true,
            },
      ),
    'historico cupons': () =>
      okJson({
        itens: [
          { id: 123, protocolo: 'C-123', status: 'reprovado', pontos: 0, motivo: GENERICO, pode_reenviar: false },
        ],
        proximo_cursor: null,
      }),
    // S-24: a planilha (o nome completo aparece; o CPF, só mascarado), a pessoa, o cupom da equipe e a reavaliação.
    'participantes listar': () =>
      okJson({
        itens: [
          {
            id: ID_DO_PARTICIPANTE,
            nome,
            cpf,
            uf: 'SP',
            situacao: 'ativo',
            cadastro_em: '2026-10-25T12:00:00.000Z',
            cupons: 1,
          },
        ],
        proximo_cursor: null,
      }),
    'participantes ver': () =>
      okJson({
        participante: { id: ID_DO_PARTICIPANTE, nome, cpf, uf: 'SP', situacao: 'ativo', cupons: 1 },
        cupons: {
          itens: [
            {
              id: 123,
              protocolo: 'C-123',
              status: 'reprovado',
              pontos_declarados: 9,
              pontos_aprovados: null,
              motivo_interno: { codigo: 'foto', texto: INTERNO },
              reavaliado: false,
            },
          ],
          proximo_cursor: null,
        },
      }),
    // 1ª vez o auditor (recusado); 2ª a logística, depois da reavaliação (S-25: aprovado, com o motivo de antes).
    'participantes cupom': (_c, vez) =>
      vez > 1
        ? okJson({
            id: 123,
            protocolo: 'C-123',
            status: 'aprovado',
            chave: `…${chave.slice(-6)}`,
            participante: { id: ID_DO_PARTICIPANTE, nome, cpf, uf: 'SP', situacao: 'ativo' },
            risco: 12,
            sinais: [
              { codigo: 'conta_nova', gravidade: 'info', params: {}, texto: 'Conta criada há menos de 7 dias.' },
            ],
            fotos: [{ foto_id: FOTO_1, ordem: 1 }],
            motivo_recusa: null,
            motivo_interno: null,
            decidido_por: { nome: nomeDoMembroDeTeste('gestao'), papel: 'gestao', papel_texto: 'Gestão' },
            reavaliacao: { decisao: 'aprovar', motivo_interno_antes: { codigo: 'foto', texto: INTERNO } },
            pode_reavaliar: false,
          })
        : okJson({
            id: 123,
            protocolo: 'C-123',
            status: 'reprovado',
            chave: `…${chave.slice(-6)}`,
            participante: { id: ID_DO_PARTICIPANTE, nome, cpf, uf: 'SP', situacao: 'ativo' },
            fotos: [{ foto_id: FOTO_1, ordem: 1 }],
            motivo_recusa: GENERICO,
            motivo_interno: { codigo: 'foto', texto: INTERNO },
            decidido_por: { nome: nomeDoMembroDeTeste('auditor'), papel: 'auditor', papel_texto: 'Auditor' },
            historico: [
              {
                acao: 'cupom_recebido',
                rotulo: 'Cupom recebido',
                autor: { tipo: 'participante' },
                dados: { pontos: 9 },
              },
              { acao: 'cupom_reprovado', rotulo: 'Cupom recusado', autor: { tipo: 'equipe' }, dados: {} },
              { acao: 'cupom_motivo_interno', rotulo: 'Motivo interno da recusa', dados: { motivo: 'foto' } },
            ],
            pode_reavaliar: true,
          }),
    'participantes foto': (c) => okJson({ protocolo: 'C-123', foto_id: valorDe(c, '--foto'), vista: true }),
    'participantes reavaliar': () =>
      okJson({
        id: 123,
        protocolo: 'C-123',
        status: 'aprovado',
        pontos_aprovados: 9,
        pontos_creditados: 9,
        brindes_concedidos: 0,
        corrigido: false,
      }),
    // S-26: a correção para mais pela gestão (9 → 12).
    'participantes corrigir-pontos': () =>
      okJson({
        id: 123,
        protocolo: 'C-123',
        status: 'aprovado',
        direcao: 'mais',
        pontos_antes: 9,
        pontos_depois: 12,
        lancamento: 3,
        brindes_concedidos: 0,
        brindes_cancelados: 0,
        brindes_mantidos: 0,
      }),
    cartela: () => okJson({ acumulado: 12, teto: 200, pontos_perdidos: 0, em_analise: 0, faixas: [], atividade: [] }),
    'conta sair': () => okJson({}),
  }
}

async function rodar(
  sobrescritas: Readonly<Record<string, Resposta>> = {},
  falharEquipe?: 'auditor' | 'gestao' | 'logistica',
) {
  const cli = cliFalsa({ ...padrao(), ...sobrescritas })
  const motor = dublesDoMotor(cli.chamadas, falharEquipe === undefined ? {} : { falharEquipe })
  const resultado = await rodarRoteiro4({ alvo: ALVO_DEV, executor: cli.executor, ...motor })
  return { resultado, ...cli, ...motor }
}

/** Roda com as respostas padrão ajustadas na mesma instância (as respostas guardam o que a conta criar mandou). */
async function rodarCom(mudar: (respostas: Record<string, Resposta>) => void) {
  const respostas = padrao()
  mudar(respostas)
  const cli = cliFalsa(respostas)
  const motor = dublesDoMotor(cli.chamadas)
  const resultado = await rodarRoteiro4({ alvo: ALVO_DEV, executor: cli.executor, ...motor })
  return { resultado, ...cli, ...motor }
}

/** Troca os `dados` da resposta padrão de um comando. */
function envolver(
  respostas: Record<string, Resposta>,
  comando: string,
  mudar: (dados: Record<string, unknown>) => Record<string, unknown>,
): void {
  const base = respostas[comando]
  respostas[comando] = (c, vez) => {
    const r = base === undefined ? erroJson('sem_resposta') : base(c, vez)
    const { dados } = JSON.parse(r.saida) as { dados: Record<string, unknown> }
    return okJson(mudar(dados))
  }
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
  'avisos listar',
  'cupom ver',
  'historico cupons',
  'participantes listar',
  // S-27: a mesma pessoa pelo celular.
  'participantes listar',
  'participantes ver',
  'participantes cupom',
  'admin entrar',
  'admin mfa',
  'admin entrar',
  'participantes foto',
  'participantes reavaliar',
  'participantes corrigir-pontos',
  'admin entrar',
  'admin mfa',
  'admin entrar',
  'participantes cupom',
  'participantes foto',
  'cupom ver',
  'cartela',
  'conta sair',
]

const indice = (nome: string, vez = 1) => {
  const achados = SEQUENCIA.flatMap((n, i) => (n === nome ? [i] : []))
  return achados[vez - 1] ?? -1
}

const evidencia = async (comando: string, resposta: Resposta, vez = 1) =>
  (await rodar({ [comando]: resposta })).resultado.passos[indice(comando, vez)]?.evidencia

const sessoesDe = (c: ChamadaDaCli | undefined) => c?.env?.BALY_CLI_FRENTE ?? ''

describe('Roteiro 4 · reprovação com o motivo interno e reavaliação pela gestão (S-24), caixa-preta pela CLI', () => {
  test('recusa com motivo interno → aviso → planilha → a gestão vê a foto e reavalia → o participante vê aprovado', async () => {
    const { chamadas, resultado } = await rodar()
    expect(chamadas.map(nomeDoComando)).toEqual(SEQUENCIA)
    for (const chamada of chamadas) expect(chamada.args).toContain('--json')
    expect(resultado.passos.filter((p) => p.estado !== 'ok')).toEqual([])
    expect(resultado.ok).toBe(true)
    expect(resultado.roteiro).toBe(4)
  })

  test('a recusa manda o motivo interno pela --decisao, e nunca o id de um motivo da lista antiga', async () => {
    const { por } = await rodar()
    const decidir = por('moderacao decidir')?.args ?? []
    expect(decidir).toEqual(
      expect.arrayContaining(['--id', '123', '--decisao', 'reprovar', '--motivo', CONTRATO_DA_CLI_4.motivoInterno]),
    )
    expect(CONTRATO_DA_CLI_4.motivoInterno).toBe('foto')
    expect(decidir).not.toContain('--reprovar')
    expect(por('moderacao motivos')).toBeUndefined()
  })

  test('os ids passam de um passo para o outro: a marca da busca, o id da pessoa, o protocolo e a foto', async () => {
    const { por, resultado } = await rodar()
    const nome = valorDe(por('conta criar'), '--nome') ?? ''
    const marca = marcaDaExecucao(resultado.execucao)
    expect(marca).toMatch(/^[A-P][a-p]{7}$/)
    expect(nome).toBe(`Persona Roteiro Quatro ${marca}`)
    expect(valorDe(por('participantes listar'), '--busca')).toBe(marca)
    expect(valorDe(por('participantes ver'), '--id')).toBe(ID_DO_PARTICIPANTE)
    expect(valorDe(por('participantes cupom'), '--protocolo')).toBe('C-123')
    expect(valorDe(por('participantes foto'), '--protocolo')).toBe('C-123')
    expect(valorDe(por('participantes foto'), '--foto')).toBe(FOTO_1)
    expect(por('participantes reavaliar')?.args).toEqual(
      expect.arrayContaining([
        '--protocolo',
        'C-123',
        '--decisao',
        'aprovar',
        '--pagina',
        'confere',
        '--justificativa',
        CONTRATO_DA_CLI_4.justificativa,
      ]),
    )
    expect(valorDe(por('cupom ver', 2), '--protocolo')).toBe('C-123')
  })

  test('a planilha é consultada pelo auditor; a foto e a reavaliação, pela gestão (sessões separadas)', async () => {
    const { por, resultado } = await rodar()
    const auditor = `roteiro4-${resultado.execucao}-auditor`
    const gestao = `roteiro4-${resultado.execucao}-gestao`
    for (const comando of ['moderacao decidir', 'participantes listar', 'participantes ver', 'participantes cupom'])
      expect(sessoesDe(por(comando))).toBe(auditor)
    for (const comando of ['participantes foto', 'participantes reavaliar'])
      expect(sessoesDe(por(comando))).toBe(gestao)
    expect(sessoesDe(por('admin entrar', 3))).toBe(gestao)
  })

  test('S-25: a logística (o SAC) abre o cupom e a foto pela planilha, na própria sessão, depois da reavaliação', async () => {
    const { por, resultado } = await rodar()
    const logistica = `roteiro4-${resultado.execucao}-logistica`
    expect(sessoesDe(por('admin entrar', 5))).toBe(logistica)
    expect(sessoesDe(por('participantes cupom', 2))).toBe(logistica)
    expect(sessoesDe(por('participantes foto', 2))).toBe(logistica)
    expect(valorDe(por('participantes foto', 2), '--foto')).toBe(FOTO_1)
    expect(resultado.passos[indice('participantes cupom', 2)]?.evidencia).toBe(
      `C-123 aberto pela logística (SAC): aprovado na reavaliação, com o motivo interno de antes "${INTERNO}", 1 sinais, o risco e a foto`,
    )
    expect(resultado.passos[indice('participantes foto', 2)]?.evidencia).toBe(
      'foto vista pela logística (URL de 60 s não impressa)',
    )
  })

  test('S-25: a logística precisa ver o motivo interno de antes, os sinais, o risco e a foto', async () => {
    const daLogistica = async (mudar: (d: Record<string, unknown>) => Record<string, unknown>) =>
      (
        await rodarCom((r) => {
          const base = r['participantes cupom']
          r['participantes cupom'] = (c, vez) => {
            const resposta = base === undefined ? erroJson('sem_resposta') : base(c, vez)
            if (vez === 1) return resposta
            const { dados } = JSON.parse(resposta.saida) as { dados: Record<string, unknown> }
            return okJson(mudar(dados))
          }
        })
      ).resultado.passos[indice('participantes cupom', 2)]?.evidencia
    expect(await daLogistica((d) => ({ ...d, reavaliacao: null }))).toBe(
      'a logística não vê o motivo interno de antes da reavaliação',
    )
    expect(await daLogistica((d) => ({ ...d, sinais: undefined }))).toBe(
      'a logística não vê os sinais e o risco (decisão 3 da S-25)',
    )
    expect(await daLogistica((d) => ({ ...d, risco: undefined }))).toBe(
      'a logística não vê os sinais e o risco (decisão 3 da S-25)',
    )
    expect(await daLogistica((d) => ({ ...d, fotos: [] }))).toBe('a logística não vê a foto enviada')
    expect(await daLogistica((d) => ({ ...d, pode_reavaliar: true }))).toBe(
      'o cupom aprovado ainda oferece "Reavaliar"',
    )
    expect(await daLogistica((d) => ({ ...d, status: 'reprovado' }))).toBe('status "reprovado", esperado aprovado')
  })

  test('a recusa precisa voltar com o motivo interno gravado e sem reenvio (o genérico não permite)', async () => {
    const recusa = (extra: Record<string, unknown>) => () =>
      okJson({ id: 123, status: 'reprovado', permite_reenvio: false, motivo_interno: 'foto', ...extra })
    expect(await evidencia('moderacao decidir', recusa({ motivo_interno: undefined }))).toBe(
      'o motivo interno "foto" não voltou gravado',
    )
    expect(await evidencia('moderacao decidir', recusa({ motivo_interno: 'outro' }))).toBe(
      'o motivo interno "foto" não voltou gravado',
    )
    expect(await evidencia('moderacao decidir', recusa({ permite_reenvio: true }))).toBe(
      'a recusa com o motivo genérico permitiu o reenvio',
    )
    expect(await evidencia('moderacao decidir', recusa({ status: 'aprovado' }))).toBe(
      'status "aprovado", esperado reprovado',
    )
    const recusada = await rodar({ 'moderacao decidir': () => erroJson('motivo_obrigatorio') })
    expect(recusada.resultado.passos[indice('moderacao decidir')]).toMatchObject({
      estado: 'falhou',
      codigo_erro: 'motivo_obrigatorio',
    })
  })

  test('o participante recebe o aviso genérico com o protocolo, e nunca o motivo interno', async () => {
    const aviso =
      (texto: string, extra: Record<string, unknown> = {}) =>
      () =>
        okJson({
          itens: [{ id: 9, tipo: 'cupom_reprovado', titulo: 'Cupom reprovado', texto, cupom: 'C-123', ...extra }],
        })
    expect(await evidencia('avisos listar', aviso(`O cupom C-123 não foi aprovado na análise. ${INTERNO}`))).toBe(
      'a saída trouxe o motivo interno da recusa',
    )
    expect(await evidencia('avisos listar', aviso('Cupom C-123: Foto ilegível: envie uma nova foto.'))).toBe(
      'o texto do aviso de C-123 não é o da recusa genérica',
    )
    expect(await evidencia('avisos listar', aviso('O cupom C-1234 não foi aprovado na análise.'))).toBe(
      'o aviso de recusa não cita C-123 no texto',
    )
    expect(await evidencia('avisos listar', aviso('O cupom C-123 não foi aprovado na análise.', { cupom: null }))).toBe(
      'nenhum aviso de recusa com o cupom C-123',
    )
    expect(
      await evidencia(
        'avisos listar',
        aviso('O cupom C-123 não foi aprovado na análise.', { titulo: 'Cupom aprovado' }),
      ),
    ).toBe('o aviso de C-123 não tem o título "Cupom reprovado"')
  })

  test('a tela do cupom recusado: o genérico, sem reenvio, com a foto e nada da equipe', async () => {
    const ver = (extra: Record<string, unknown>) => (c: ChamadaDaCli) =>
      okJson({
        id: 123,
        protocolo: valorDe(c, '--protocolo'),
        status: 'reprovado',
        motivo: GENERICO,
        pode_reenviar: false,
        foto: true,
        ...extra,
      })
    expect(await evidencia('cupom ver', ver({ motivo: INTERNO }))).toBe('a saída trouxe o motivo interno da recusa')
    expect(await evidencia('cupom ver', ver({ motivo: 'Outro texto.' }))).toBe(
      'o motivo não é o genérico que o aviso levou',
    )
    expect(await evidencia('cupom ver', ver({ pode_reenviar: true }))).toBe(
      'a recusa com o motivo genérico permitiu o reenvio',
    )
    expect(await evidencia('cupom ver', ver({ foto: false }))).toBe('a foto do cupom não veio')
    for (const campo of [
      'risco',
      'sinais',
      'participante',
      'motivo_interno',
      'reavaliacao',
      'decidido_por',
      'foto_url',
    ]) {
      expect(await evidencia('cupom ver', ver({ [campo]: 1 }))).toBe(`a tela do cupom trouxe ${campo}`)
    }
    const url = 'https://abcdefghij0123456789.supabase.co/storage/v1/object/sign/cupons/u/f.jpg?token=t'
    expect(await evidencia('cupom ver', ver({ link: url }))).toBe('a saída trouxe uma URL assinada')
  })

  test('o histórico do participante: reprovado, com o genérico e sem "Enviar novamente"', async () => {
    const historico = (extra: Record<string, unknown>) => () =>
      okJson({ itens: [{ protocolo: 'C-123', status: 'reprovado', motivo: GENERICO, pode_reenviar: false, ...extra }] })
    expect(await evidencia('historico cupons', historico({ pode_reenviar: true }))).toBe(
      'a recusa com o motivo genérico permitiu o reenvio',
    )
    expect(await evidencia('historico cupons', historico({ motivo: 'Foto ilegível: envie de novo.' }))).toBe(
      'o motivo não é o genérico',
    )
    expect(await evidencia('historico cupons', historico({ status: 'aprovado' }))).toBe(
      'status "aprovado", esperado reprovado',
    )
  })

  test('a planilha precisa achar o participante de teste pela busca, só com o CPF mascarado', async () => {
    const lista = (itens: unknown[]) => () => okJson({ itens, proximo_cursor: null })
    expect(await evidencia('participantes listar', lista([]))).toBe(
      'o participante de teste não está na planilha (busca pela marca da execução)',
    )
    const outra = await rodar({
      'participantes listar': lista([
        { id: ID_DO_PARTICIPANTE, nome: 'Persona Roteiro Quatro Outra', cpf: '***.000.000-**', cupons: 1 },
      ]),
    })
    expect(outra.resultado.passos[indice('participantes listar')]?.evidencia).toBe(
      'o participante de teste não está na planilha (busca pela marca da execução)',
    )
    // O CPF completo na saída é um vazamento (o motor confere todas as saídas).
    let cpf = ''
    const vazou = await rodarCom((respostas) => {
      const criar = respostas['conta criar']
      respostas['conta criar'] = (c, vez) => {
        cpf = valorDe(c, '--cpf') ?? ''
        return criar === undefined ? erroJson('sem_resposta') : criar(c, vez)
      }
      envolver(respostas, 'participantes listar', (d) => ({ ...d, cpf_do_primeiro: cpf }))
    })
    expect(vazou.resultado.passos[indice('participantes listar')]?.evidencia).toBe('a saída trouxe o CPF completo')
  })

  test('a pessoa: o participante de teste, mascarado, com o cupom recusado e o motivo interno', async () => {
    const passo = async (mudar: (d: Record<string, unknown>) => Record<string, unknown>) =>
      (
        await rodarCom((r) => {
          envolver(r, 'participantes ver', mudar)
        })
      ).resultado.passos[indice('participantes ver')]?.evidencia
    const cupom = (extra: Record<string, unknown>) => (d: Record<string, unknown>) => ({
      ...d,
      cupons: { itens: [{ protocolo: 'C-123', status: 'reprovado', motivo_interno: { codigo: 'foto' }, ...extra }] },
    })
    expect(await passo((d) => ({ ...d, participante: { ...(d.participante as object), id: 'outro' } }))).toBe(
      'a pessoa aberta não é o participante de teste',
    )
    expect(await passo((d) => ({ ...d, participante: { ...(d.participante as object), cpf: '***.***.***-**' } }))).toBe(
      'o CPF da pessoa não saiu mascarado como o contrato',
    )
    expect(await passo(cupom({ motivo_interno: null }))).toBe('C-123 sem o motivo interno "foto" na pessoa')
    expect(await passo(cupom({ status: 'aprovado' }))).toBe('C-123 com status "aprovado" na pessoa, esperado reprovado')
    expect(await passo((d) => ({ ...d, cupons: { itens: [] } }))).toBe('C-123 não está nos cupons da pessoa')
  })

  test('o cupom da equipe: motivo interno, genérico, quem recusou, histórico e o "Reavaliar"; sem caminho nem URL', async () => {
    const passo = async (mudar: (d: Record<string, unknown>) => Record<string, unknown>) =>
      (
        await rodarCom((r) => {
          envolver(r, 'participantes cupom', mudar)
        })
      ).resultado.passos[indice('participantes cupom')]?.evidencia
    expect(await passo((d) => ({ ...d, status: 'aprovado' }))).toBe('status "aprovado", esperado reprovado')
    expect(await passo((d) => ({ ...d, motivo_interno: null }))).toBe('sem o motivo interno "foto" no cupom')
    expect(await passo((d) => ({ ...d, motivo_recusa: 'Outro texto.' }))).toBe(
      'o motivo que o participante vê não é o genérico',
    )
    expect(await passo((d) => ({ ...d, participante: { cpf: '***.***.***-**' } }))).toBe(
      'o CPF do participante não saiu mascarado como o contrato',
    )
    expect(await passo((d) => ({ ...d, decidido_por: { nome: 'Outra pessoa' } }))).toBe(
      'a recusa não aparece como do auditor de teste',
    )
    expect(await passo((d) => ({ ...d, historico: (d.historico as unknown[]).slice(0, 2) }))).toBe(
      'o histórico não tem o motivo interno da recusa',
    )
    expect(await passo((d) => ({ ...d, pode_reavaliar: false }))).toBe('o cupom recusado não pode ser reavaliado')
    expect(await passo((d) => ({ ...d, fotos: [] }))).toBe('o cupom não traz a foto enviada')
    expect(
      await passo((d) => ({ ...d, extra: 'https://x.supabase.co/storage/v1/object/sign/cupons/a.jpg?token=t' })),
    ).toBe('a saída trouxe uma URL assinada')
    expect(await passo((d) => ({ ...d, extra: `${ID_DO_PARTICIPANTE}/${FOTO_1}.jpg` }))).toBe(
      'a saída trouxe um caminho de foto',
    )
  })

  test('a chave inteira na planilha é um vazamento (a CLI mostra só os 6 últimos caracteres)', async () => {
    const respostas = padrao()
    let chave = ''
    const checar = respostas['cupom checar-chave']
    respostas['cupom checar-chave'] = (c, vez) => {
      chave = valorDe(c, '--chave') ?? ''
      return checar === undefined ? erroJson('sem_resposta') : checar(c, vez)
    }
    respostas['participantes cupom'] = () => okJson({ id: 123, chave })
    const cli = cliFalsa(respostas)
    const r = await rodarRoteiro4({ alvo: ALVO_DEV, executor: cli.executor, ...dublesDoMotor(cli.chamadas) })
    expect(r.passos[indice('participantes cupom')]?.evidencia).toBe('a saída trouxe a chave inteira')
  })

  test('a gestão: foto vista antes; a reavaliação com o crédito do envio', async () => {
    expect(await evidencia('participantes foto', () => okJson({ vista: false }))).toBe('a foto não veio como vista')
    const semFoto = await rodar({ 'participantes reavaliar': () => erroJson('foto_nao_vista') })
    expect(semFoto.resultado.passos[indice('participantes reavaliar')]).toMatchObject({
      estado: 'falhou',
      codigo_erro: 'foto_nao_vista',
    })
    expect(
      await evidencia('participantes reavaliar', () =>
        okJson({ id: 123, status: 'aprovado', pontos_aprovados: 9, pontos_creditados: 6, corrigido: false }),
      ),
    ).toBe('pontos_creditados 6, esperado 9')
    expect(
      await evidencia('participantes reavaliar', () =>
        okJson({ id: 123, status: 'aprovado', pontos_aprovados: 9, pontos_creditados: 9, corrigido: true }),
      ),
    ).toBe('a reavaliação "aprovar" voltou como corrigida')
  })

  test('o participante vê o cupom aprovado com os pontos corrigidos, sem as justificativas nem quem reavaliou', async () => {
    const aprovado = (extra: Record<string, unknown>) => (c: ChamadaDaCli, vez: number) =>
      vez === 1
        ? okJson({
            id: 123,
            protocolo: 'C-123',
            status: 'reprovado',
            motivo: GENERICO,
            pode_reenviar: false,
            foto: true,
          })
        : okJson({
            id: 123,
            protocolo: valorDe(c, '--protocolo'),
            status: 'aprovado',
            pontos_creditados: 12,
            motivo: null,
            pode_reenviar: false,
            correcao_equipe: {
              pontos_antes: 9,
              pontos_depois: 12,
              em: '2026-10-25T13:20:00.000Z',
              itens: [{ sku: 'trad_473', nome: 'Baly Tradicional', embalagem: '473 ml', qtd: 3, pontos: 9 }],
            },
            foto: true,
            ...extra,
          })
    expect(await evidencia('cupom ver', aprovado({ pontos_creditados: 6 }), 2)).toBe(
      'C-123: status "aprovado" e pontos_creditados 6; esperado aprovado com 12',
    )
    // S-26: a correção da equipe precisa aparecer, sem quem corrigiu nem a justificativa da correção.
    expect(await evidencia('cupom ver', aprovado({ correcao_equipe: null }), 2)).toBe(
      'a tela do cupom não mostra a correção da equipe com os pontos corrigidos',
    )
    expect(
      await evidencia(
        'cupom ver',
        aprovado({ correcao_equipe: { pontos_antes: 9, pontos_depois: 12, itens: [{}], por: { nome: 'G' } } }),
        2,
      ),
    ).toBe('a correção na tela do participante traz quem corrigiu ou a justificativa')
    expect(await evidencia('cupom ver', aprovado({ nota: CONTRATO_DA_CLI_4.justificativaDaCorrecao }), 2)).toBe(
      'a saída trouxe a justificativa da correção',
    )
    expect(await evidencia('cupom ver', aprovado({ nota: CONTRATO_DA_CLI_4.justificativa }), 2)).toBe(
      'a saída trouxe a justificativa da gestão',
    )
    expect(await evidencia('cupom ver', aprovado({ nota: nomeDoMembroDeTeste('gestao') }), 2)).toBe(
      'a saída trouxe o nome da gestão',
    )
    expect(await evidencia('cupom ver', aprovado({ justificativa: 'x' }), 2)).toBe(
      'a tela do cupom trouxe justificativa',
    )
    const cartela = await rodar({ cartela: () => okJson({ acumulado: 6, em_analise: 0 }) })
    expect(cartela.resultado.passos[indice('cartela')]?.evidencia).toBe('acumulado 6 e em_analise 0; esperado 12 e 0')
  })

  test('uma foto montada na hora, apagada no fim', async () => {
    const { por, fotos } = await rodar()
    expect(valorDe(por('cupom url'), '--arquivo')).toMatch(/roteiro4-[0-9a-f]{8}-1\.jpg$/)
    expect(valorDe(por('cupom url'), '--turnstile')).toBe(TOKEN_DE_TESTE_TURNSTILE)
    expect(fotos.size).toBe(0)
  })

  test('limpeza: apaga o auditor, a gestão, a logística, a foto e as sessões; o participante com cupom fica (P-076)', async () => {
    const { resultado, apagadas, membrosApagados, sessoesApagadas, membros } = await rodar()
    expect(membros.map((m) => m.papel)).toEqual(['auditor', 'gestao', 'logistica'])
    expect(membrosApagados).toEqual(membros.map((m) => m.id))
    expect(apagadas).toEqual([])
    expect(sessoesApagadas).toEqual([
      `roteiro4-${resultado.execucao}-participante`,
      `roteiro4-${resultado.execucao}-auditor`,
      `roteiro4-${resultado.execucao}-gestao`,
      `roteiro4-${resultado.execucao}-logistica`,
    ])
    expect(resultado.limpeza.ok).toBe(true)
    expect(resultado.limpeza.evidencia).toContain('conta da persona mantida no dev')
  })

  test('falha antes da foto: a limpeza apaga o participante e a equipe', async () => {
    const { resultado, chamadas, apagadas, membrosApagados } = await rodar({
      'cupom checar-chave': () => erroJson('chave_fora_periodo'),
    })
    expect(chamadas).toHaveLength(3)
    expect(apagadas).toEqual([ID_DO_PARTICIPANTE])
    expect(membrosApagados).toHaveLength(3)
    expect(resultado.ok).toBe(false)
  })

  test('sem a gestão de teste: nenhum passo roda e nenhuma foto fica', async () => {
    const { resultado, chamadas, fotos, membrosApagados } = await rodar({}, 'gestao')
    expect(chamadas).toEqual([])
    expect(resultado.preparacao).toEqual({ ok: false, evidencia: 'equipe de teste não criada (papel não gravado)' })
    expect(resultado.passos.every((p) => p.estado === 'pulado')).toBe(true)
    expect(fotos.size).toBe(0)
    expect(membrosApagados).toHaveLength(1)
  })

  test('sem a logística de teste (a terceira da equipe): nenhum passo roda, e o auditor e a gestão são apagados', async () => {
    const { resultado, chamadas, fotos, membrosApagados } = await rodar({}, 'logistica')
    expect(chamadas).toEqual([])
    expect(resultado.preparacao).toEqual({ ok: false, evidencia: 'equipe de teste não criada (papel não gravado)' })
    expect(resultado.passos.every((p) => p.estado === 'pulado')).toBe(true)
    expect(fotos.size).toBe(0)
    expect(membrosApagados).toHaveLength(2)
  })

  test('alvo fora do dev e da pilha local: recusa antes de criar qualquer coisa', async () => {
    const cli = cliFalsa(padrao())
    const motor = dublesDoMotor(cli.chamadas)
    const alvo: AlvoDaApi = { ...ALVO_DEV, projeto: 'abcdefghij0123456789' }
    await expect(rodarRoteiro4({ alvo, executor: cli.executor, ...motor })).rejects.toThrow(ErroDeUso)
    expect(cli.chamadas).toEqual([])
    expect(motor.membros).toEqual([])
  })

  test('saída legível e JSON sem senha, CPF completo, e-mail, chave inteira nem token de teste', async () => {
    const { resultado, chamadas, membros } = await rodar()
    const criar = chamadas[0]
    const proibidos = [
      criar?.entrada?.trimEnd() ?? '',
      valorDe(criar, '--email') ?? '',
      valorDe(criar, '--cpf') ?? '',
      valorDe(chamadas[2], '--chave') ?? '',
      ...membros.flatMap((m) => [m.senha, m.email]),
      TOKEN_DE_TESTE_TURNSTILE,
    ]
    const legivel = formatarRoteiro4(resultado)
    for (const saida of [legivel, JSON.stringify(resultado)]) {
      for (const valor of proibidos) expect(saida).not.toContain(valor)
    }
    expect(legivel).toContain('Roteiro 4 · Reprovação, reavaliação e correção dos pontos')
    expect(legivel).toContain('Roteiro 4 PASSOU.')
  })

  test('S-26: a gestão corrige para mais pelos itens da foto, com a justificativa; a evidência traz a diferença', async () => {
    const { por, resultado } = await rodar()
    expect(por('participantes corrigir-pontos')?.args).toEqual(
      expect.arrayContaining([
        '--protocolo',
        'C-123',
        '--itens',
        CONTRATO_DA_CLI_4.itensCorrigidos,
        '--justificativa',
        CONTRATO_DA_CLI_4.justificativaDaCorrecao,
      ]),
    )
    expect(sessoesDe(por('participantes corrigir-pontos'))).toBe(sessoesDe(por('participantes reavaliar')))
    expect(resultado.passos[indice('participantes corrigir-pontos')]?.evidencia).toBe(
      'C-123 corrigido pela gestão para mais: 9 → 12 pontos (+3)',
    )
  })

  test('S-26: correção que não sobe, de outros pontos ou com outro lançamento → falha', async () => {
    const base = {
      id: 123,
      protocolo: 'C-123',
      status: 'aprovado',
      direcao: 'mais',
      pontos_antes: 9,
      pontos_depois: 12,
      lancamento: 3,
    }
    expect(await evidencia('participantes corrigir-pontos', () => okJson({ ...base, direcao: 'menos' }))).toBe(
      'correção "menos" de 9 para 12; esperada para mais, de 9 para 12',
    )
    expect(await evidencia('participantes corrigir-pontos', () => okJson({ ...base, pontos_depois: 15 }))).toBe(
      'correção "mais" de 9 para 15; esperada para mais, de 9 para 12',
    )
    expect(await evidencia('participantes corrigir-pontos', () => okJson({ ...base, lancamento: 0 }))).toBe(
      'lançamento 0, esperado 3',
    )
    expect(await evidencia('participantes corrigir-pontos', () => erroJson('foto_nao_vista'))).toContain(
      'foto_nao_vista',
    )
  })

  test('S-27: o participante criado com um celular sintético e achado por ele na planilha, como no WhatsApp', async () => {
    const { chamadas, resultado } = await rodar()
    const celular = celularDoParticipante4(resultado.execucao)
    expect(celular).toMatch(/^119\d{8}$/)
    expect(
      valorDe(
        chamadas.find((c) => nomeDoComando(c) === 'conta criar'),
        '--celular',
      ),
    ).toBe(celular)
    const [, porCelular] = chamadas.filter((c) => nomeDoComando(c) === 'participantes listar')
    expect(valorDe(porCelular, '--busca')).toBe(`+55 (11) ${celular.slice(2, 7)}-${celular.slice(7)}`)
    expect(resultado.passos[indice('participantes listar', 2)]?.evidencia).toBe(
      'achado pelo celular completo (1 na busca), sem o número na saída',
    )
  })

  test('S-27: a busca pelo celular que não acha o participante, ou que volta com "Mais" → falha', async () => {
    const vazio = () => okJson({ itens: [], proximo_cursor: null })
    const respostas = (vez: number) => (vez === 2 ? vazio() : null)
    expect(
      (
        await rodarCom((r) => {
          const base = r['participantes listar']
          r['participantes listar'] = (c, vez) => respostas(vez) ?? (base === undefined ? vazio() : base(c, vez))
        })
      ).resultado.passos[indice('participantes listar', 2)]?.evidencia,
    ).toBe('o participante de teste não foi achado pelo celular')
  })
})
