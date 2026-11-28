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
import { CONTRATO_DA_CLI_4, formatarRoteiro4, rodarRoteiro4 } from './roteiro4.ts'

const FOTO_1 = 'cccccccc-0000-4000-8000-000000000001'
const FOTO_2 = 'cccccccc-0000-4000-8000-000000000002'

/** A CLI como as specs a descrevem: conta e admin (A), cupom e leituras (U), moderação (M). */
function padrao(): Record<string, Resposta> {
  let chave = ''
  let cpf = '***.***.***-**'
  const cupom = (id: number, pontos = 9) => ({
    id,
    protocolo: `C-${String(id)}`,
    pontos,
    status: 'em_analise',
    prazo_ate: '2026-10-27T13:00:00.000Z',
  })
  const ver = (id: number, foto: string, reenvio_de: string | null) =>
    okJson({
      id,
      protocolo: `C-${String(id)}`,
      chave: `…${chave.slice(-6)}`,
      reenvio_de,
      participante: { nome: 'Persona Q.', cpf },
      fotos: [{ foto_id: foto, ordem: 1 }],
      pagina: { obrigatoria: false, url: null },
      sinais: [{ codigo: 'conta_nova' }],
      risco: 10,
    })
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
    'cupom url': (_c, vez) => okJson({ foto_id: vez === 1 ? FOTO_1 : FOTO_2, expira_em: '2026-10-25T13:05:00.000Z' }),
    'cupom processar': (c) => okJson({ foto_id: valorDe(c, '--foto'), bytes_final: 900, metadados_removidos: true }),
    'cupom enviar': () => okJson(cupom(123)),
    'cupom reenviar': () => okJson(cupom(124)),
    'admin entrar': (_c, vez) =>
      vez === 1 ? okJson({ proximo: 'cadastrar_totp' }) : okJson({ sessao_expira_em: '2026-10-25T21:00:00.000Z' }),
    'admin mfa': () => okJson({ mfa_ativo: true }),
    'moderacao abrir': (c) => {
      const id = Number((valorDe(c, '--protocolo') ?? '').slice(2))
      return okJson({ id, protocolo: `C-${String(id)}`, reservado_ate: '2026-10-25T13:10:00.000Z' })
    },
    'moderacao ver': (c) => (valorDe(c, '--id') === '123' ? ver(123, FOTO_1, null) : ver(124, FOTO_2, 'C-123')),
    'moderacao foto': (c) => okJson({ foto_id: valorDe(c, '--foto'), vista: true }),
    'moderacao motivos': () =>
      okJson([
        {
          id: 1,
          texto: 'Foto ilegível: envie uma nova foto com o cupom inteiro.',
          permite_reenvio: true,
          sinaliza_conta: false,
        },
        { id: 2, texto: 'Itens declarados não conferem com o cupom.', permite_reenvio: false, sinaliza_conta: false },
        {
          id: 4,
          texto: 'Suspeita de fraude: imagem repetida ou adulterada.',
          permite_reenvio: false,
          sinaliza_conta: true,
        },
      ]),
    'moderacao decidir': (c) =>
      c.args.includes('--reprovar')
        ? okJson({ id: 123, status: 'reprovado', permite_reenvio: true })
        : okJson({ id: 124, status: 'aprovado', pontos_creditados: 6 }),
    // S-23: o aviso de recusa com o protocolo e o cupom, e a tela do cupom (sem dado da equipe nem URL da foto).
    'avisos listar': () =>
      okJson({
        itens: [
          {
            id: 9,
            tipo: 'cupom_reprovado',
            titulo: 'Cupom reprovado',
            texto: 'Cupom C-123: Foto ilegível: envie uma nova foto com o cupom inteiro.',
            lida: false,
            em: '2026-10-25T13:06:00.000Z',
            link: null,
            cupom: 'C-123',
          },
        ],
        proximo_cursor: null,
        nao_lidas: 1,
      }),
    'cupom ver': (c) =>
      okJson({
        id: 123,
        protocolo: valorDe(c, '--protocolo'),
        status: 'reprovado',
        pontos: 0,
        pontos_declarados: 9,
        motivo: 'Foto ilegível: envie uma nova foto com o cupom inteiro.',
        pode_reenviar: true,
        foto: true,
      }),
    'historico cupons': () =>
      okJson({
        itens: [
          {
            id: 123,
            protocolo: 'C-123',
            status: 'reprovado',
            pontos: 0,
            motivo: 'Foto ilegível: envie uma nova foto com o cupom inteiro.',
            pode_reenviar: true,
          },
        ],
        proximo_cursor: null,
      }),
    cartela: () => okJson({ acumulado: 6, teto: 200, pontos_perdidos: 0, em_analise: 0, faixas: [], atividade: [] }),
    'conta sair': () => okJson({}),
  }
}

async function rodar(sobrescritas: Readonly<Record<string, Resposta>> = {}, falharEquipe?: 'auditor') {
  const cli = cliFalsa({ ...padrao(), ...sobrescritas })
  const motor = dublesDoMotor(cli.chamadas, falharEquipe === undefined ? {} : { falharEquipe })
  const resultado = await rodarRoteiro4({ alvo: ALVO_DEV, executor: cli.executor, ...motor })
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
  'moderacao motivos',
  'moderacao decidir',
  'avisos listar',
  'cupom ver',
  'historico cupons',
  'cupom url',
  'cupom processar',
  'cupom reenviar',
  'moderacao abrir',
  'moderacao ver',
  'moderacao foto',
  'moderacao decidir',
  'cartela',
  'conta sair',
]

const indice = (nome: string, vez = 1) => {
  const achados = SEQUENCIA.flatMap((n, i) => (n === nome ? [i] : []))
  return achados[vez - 1] ?? -1
}

describe('Roteiro 4 · reprovação e correção, caixa-preta pela própria CLI (plano v3 §8)', () => {
  test('reprova por foto ilegível → reenvio com foto nova → corrige para menos → cartela com os pontos corrigidos', async () => {
    const { chamadas, resultado } = await rodar()
    expect(chamadas.map(nomeDoComando)).toEqual(SEQUENCIA)
    for (const chamada of chamadas) expect(chamada.args).toContain('--json')
    expect(resultado.passos.every((p) => p.estado === 'ok')).toBe(true)
    expect(resultado.ok).toBe(true)
    expect(resultado.roteiro).toBe(4)
  })

  test('os ids passam de um passo para o outro: o motivo da lista, o protocolo do reprovado e o do reenvio', async () => {
    const { por } = await rodar()
    expect(por('moderacao decidir', 1)?.args).toEqual(
      expect.arrayContaining(['--id', '123', '--reprovar', '--motivo', '1']),
    )
    expect(valorDe(por('cupom reenviar'), '--protocolo')).toBe('C-123')
    expect(valorDe(por('cupom reenviar'), '--foto')).toBe(FOTO_2)
    expect(valorDe(por('cupom enviar'), '--foto')).toBe(FOTO_1)
    expect(valorDe(por('moderacao abrir', 2), '--protocolo')).toBe('C-124')
    expect(valorDe(por('moderacao ver', 2), '--id')).toBe('124')
    expect(valorDe(por('moderacao foto', 2), '--foto')).toBe(FOTO_2)
    expect(por('moderacao decidir', 2)?.args).toEqual(
      expect.arrayContaining([
        '--id',
        '124',
        '--corrigir',
        '--itens',
        CONTRATO_DA_CLI_4.correcao,
        '--pagina',
        'confere',
      ]),
    )
    const itens = por('cupom enviar')?.args.filter((_, i, a) => a[i - 1] === '--item')
    expect(itens).toEqual(['trad_473=2', 'limao_sa_473=1'])
  })

  test('duas fotos montadas na hora, diferentes entre si (o reenvio recusa a mesma foto), apagadas no fim', async () => {
    const { por, fotos } = await rodar()
    const [primeira, segunda] = [valorDe(por('cupom url', 1), '--arquivo'), valorDe(por('cupom url', 2), '--arquivo')]
    expect(primeira).toMatch(/roteiro4-[0-9a-f]{8}-1\.jpg$/)
    expect(segunda).toMatch(/roteiro4-[0-9a-f]{8}-2\.jpg$/)
    expect(valorDe(por('cupom url', 1), '--turnstile')).toBe(TOKEN_DE_TESTE_TURNSTILE)
    expect(fotos.size).toBe(0)
  })

  test('as duas fotos têm bytes diferentes', async () => {
    const cli = cliFalsa(padrao())
    const motor = dublesDoMotor(cli.chamadas)
    const gravadas: Uint8Array[] = []
    const arquivos = {
      ...motor.arquivos,
      gravarFoto: (nome: string, bytes: Uint8Array) => {
        gravadas.push(bytes)
        return motor.arquivos.gravarFoto(nome, bytes)
      },
    }
    await rodarRoteiro4({ alvo: ALVO_DEV, executor: cli.executor, ...motor, arquivos })
    expect(gravadas).toHaveLength(2)
    expect(Buffer.compare(gravadas[0] ?? new Uint8Array(), gravadas[1] ?? new Uint8Array())).not.toBe(0)
  })

  test('sem o motivo "Foto ilegível" que permita reenvio, o roteiro para antes de decidir', async () => {
    const { resultado, chamadas } = await rodar({
      'moderacao motivos': () =>
        okJson([{ id: 2, texto: 'Itens declarados não conferem com o cupom.', permite_reenvio: false }]),
    })
    expect(resultado.passos[indice('moderacao motivos')]).toMatchObject({
      estado: 'falhou',
      evidencia: 'nenhum motivo "Foto ilegível" que permita reenvio',
    })
    expect(chamadas.filter((c) => nomeDoComando(c) === 'moderacao decidir')).toHaveLength(0)
  })

  test('reprovação que não permite reenvio, ou histórico sem "Enviar novamente", reprova o passo', async () => {
    const semReenvio = await rodar({
      'moderacao decidir': () => okJson({ id: 123, status: 'reprovado', permite_reenvio: false }),
    })
    expect(semReenvio.resultado.passos[indice('moderacao decidir')]?.evidencia).toBe(
      'a reprovação por foto ilegível não permitiu o reenvio',
    )
    const historico = await rodar({
      'historico cupons': () => okJson({ itens: [{ protocolo: 'C-123', status: 'reprovado', pode_reenviar: false }] }),
    })
    expect(historico.resultado.passos[indice('historico cupons')]?.evidencia).toBe('pode_reenviar não veio verdadeiro')
  })

  test('S-23: o aviso de recusa precisa trazer o cupom e o protocolo; a tela do cupom, o protocolo pedido', async () => {
    const { por } = await rodar()
    expect(valorDe(por('cupom ver'), '--protocolo')).toBe('C-123')
    const aviso = (extra: Record<string, unknown>) => () =>
      okJson({
        itens: [{ id: 9, tipo: 'cupom_reprovado', texto: 'O cupom C-123 não foi aprovado na análise.', ...extra }],
      })
    const semCupom = await rodar({ 'avisos listar': aviso({ cupom: null }) })
    expect(semCupom.resultado.passos[indice('avisos listar')]).toMatchObject({
      estado: 'falhou',
      evidencia: 'nenhum aviso de recusa com o cupom C-123',
    })
    const semProtocolo = await rodar({ 'avisos listar': aviso({ cupom: 'C-123', texto: 'Cupom reprovado.' }) })
    expect(semProtocolo.resultado.passos[indice('avisos listar')]?.evidencia).toBe(
      'o aviso de recusa não cita C-123 no texto',
    )
  })

  test('S-23: a tela do cupom sem a foto, com dado da equipe ou com a URL da foto reprova o passo', async () => {
    const ver = (extra: Record<string, unknown>) => () =>
      okJson({
        id: 123,
        protocolo: 'C-123',
        status: 'reprovado',
        motivo: 'Foto ilegível: envie uma nova foto com o cupom inteiro.',
        pode_reenviar: true,
        foto: true,
        ...extra,
      })
    const semFoto = await rodar({ 'cupom ver': ver({ foto: false }) })
    expect(semFoto.resultado.passos[indice('cupom ver')]?.evidencia).toBe('a foto do cupom não veio')
    for (const campo of ['risco', 'sinais', 'pagina', 'participante', 'reviewed_by', 'foto_url', 'foto_caminho']) {
      const comEquipe = await rodar({ 'cupom ver': ver({ [campo]: 1 }) })
      expect(comEquipe.resultado.passos[indice('cupom ver')]?.evidencia).toBe(`a tela do cupom trouxe ${campo}`)
    }
    const url = 'https://abcdefghij0123456789.supabase.co/storage/v1/object/sign/cupons/u/f.jpg?token=t'
    const comUrl = await rodar({ 'cupom ver': ver({ link: url }) })
    expect(comUrl.resultado.passos[indice('cupom ver')]?.evidencia).toBe('a saída trouxe uma URL assinada')
    const outro = await rodar({ 'cupom ver': ver({ status: 'em_analise' }) })
    expect(outro.resultado.passos[indice('cupom ver')]?.estado).toBe('falhou')
    const antes = await rodar({ 'cupom ver': () => erroJson('cupom_nao_encontrado') })
    expect(antes.resultado.passos[indice('cupom ver')]).toMatchObject({
      estado: 'falhou',
      codigo_erro: 'cupom_nao_encontrado',
    })
  })

  test('S-23: o aviso é o da recusa deste cupom: o protocolo inteiro, o título e o texto com o motivo antigo', async () => {
    const motivo = 'Foto ilegível: envie uma nova foto com o cupom inteiro.'
    const aviso = (extra: Record<string, unknown>) => () =>
      okJson({
        itens: [
          {
            id: 9,
            tipo: 'cupom_reprovado',
            titulo: 'Cupom reprovado',
            texto: `Cupom C-123: ${motivo}`,
            cupom: 'C-123',
            ...extra,
          },
        ],
      })
    const evidencia = async (extra: Record<string, unknown>) =>
      (await rodar({ 'avisos listar': aviso(extra) })).resultado.passos[indice('avisos listar')]?.evidencia
    // "C-1234" contém "C-123": o protocolo precisa vir inteiro no texto.
    expect(await evidencia({ texto: `Cupom C-1234: ${motivo}` })).toBe('o aviso de recusa não cita C-123 no texto')
    expect(await evidencia({ titulo: 'Cupom aprovado' })).toBe('o aviso de C-123 não tem o título "Cupom reprovado"')
    // O "Foto ilegível" é um motivo antigo: o texto é "Cupom C-<id>: <motivo>" (texto_da_recusa), não o genérico.
    expect(await evidencia({ texto: 'O cupom C-123 não foi aprovado na análise.' })).toBe(
      'o texto do aviso de C-123 não é "Cupom C-123: " seguido do motivo da recusa',
    )
    expect(await evidencia({ texto: `Cupom C-123: ${motivo} Outro texto.` })).toBe(
      'o texto do aviso de C-123 não é "Cupom C-123: " seguido do motivo da recusa',
    )
    expect(await evidencia({ tipo: 'cupom_recebido' })).toBe('nenhum aviso de recusa com o cupom C-123')
  })

  test('S-23: a tela do cupom traz o mesmo motivo que o aviso levava e o "Enviar nova foto"', async () => {
    const ver = (extra: Record<string, unknown>) => () =>
      okJson({
        id: 123,
        protocolo: 'C-123',
        status: 'reprovado',
        motivo: 'Foto ilegível: envie uma nova foto com o cupom inteiro.',
        pode_reenviar: true,
        foto: true,
        ...extra,
      })
    const evidencia = async (extra: Record<string, unknown>) =>
      (await rodar({ 'cupom ver': ver(extra) })).resultado.passos[indice('cupom ver')]?.evidencia
    // Começa como o da foto, mas não é o texto do motivo escolhido (o que o aviso levou).
    expect(await evidencia({ motivo: 'Foto ilegível (anotação da equipe).' })).toBe(
      'o motivo não é o texto que o aviso de recusa levava',
    )
    expect(await evidencia({ motivo: null })).toBe('o motivo não é o texto que o aviso de recusa levava')
    expect(await evidencia({ pode_reenviar: false })).toBe('pode_reenviar não veio verdadeiro')
    expect(await evidencia({ motivo_interno: 'foto' })).toBe('a tela do cupom trouxe motivo_interno')
  })

  test('S-23: o sino e a tela do cupom não dizem quem decidiu (o e-mail e o nome do auditor)', async () => {
    let emailDoAuditor = ''
    const respostas = padrao()
    const entrar = respostas['admin entrar']
    respostas['admin entrar'] = (c, vez) => {
      emailDoAuditor = valorDe(c, '--email') ?? ''
      return entrar === undefined ? erroJson('sem_resposta') : entrar(c, vez)
    }
    respostas['cupom ver'] = (c) =>
      okJson({
        id: 123,
        protocolo: valorDe(c, '--protocolo'),
        status: 'reprovado',
        motivo: 'Foto ilegível: envie uma nova foto com o cupom inteiro.',
        pode_reenviar: true,
        foto: true,
        decidido: emailDoAuditor,
      })
    const cli = cliFalsa(respostas)
    const motor = dublesDoMotor(cli.chamadas)
    const comEmail = await rodarRoteiro4({ alvo: ALVO_DEV, executor: cli.executor, ...motor })
    expect(emailDoAuditor).toBe(motor.membros[0]?.email)
    expect(comEmail.passos[indice('cupom ver')]?.evidencia).toBe('a saída trouxe o e-mail do auditor')

    const comNome = await rodar({
      'avisos listar': () =>
        okJson({
          itens: [
            {
              id: 9,
              tipo: 'cupom_reprovado',
              titulo: 'Cupom reprovado',
              texto: `Cupom C-123: recusado por ${nomeDoMembroDeTeste('auditor')}.`,
              cupom: 'C-123',
            },
          ],
        }),
    })
    expect(comNome.resultado.passos[indice('avisos listar')]?.evidencia).toBe('a saída trouxe o nome do auditor')
  })

  test('reenvio com a mesma foto, com outros pontos ou devolvendo o mesmo cupom reprova o passo', async () => {
    const mesmaFoto = await rodar({ 'cupom reenviar': () => erroJson('reenvio_mesma_foto') })
    expect(mesmaFoto.resultado.passos[indice('cupom reenviar')]).toMatchObject({
      estado: 'falhou',
      codigo_erro: 'reenvio_mesma_foto',
    })
    const outrosPontos = await rodar({
      'cupom reenviar': () => okJson({ id: 124, protocolo: 'C-124', pontos: 12, status: 'em_analise' }),
    })
    expect(outrosPontos.resultado.passos[indice('cupom reenviar')]?.evidencia).toBe('pontos 12, esperado 9')
    const mesmoCupom = await rodar({
      'cupom reenviar': () => okJson({ id: 123, protocolo: 'C-123', pontos: 9, status: 'em_analise' }),
    })
    expect(mesmoCupom.resultado.passos[indice('cupom reenviar')]?.evidencia).toBe(
      'o reenvio devolveu o mesmo cupom, e não um novo',
    )
  })

  test('o auditor precisa ver que o cupom é reenvio do reprovado', async () => {
    const { resultado } = await rodar({
      'moderacao ver': (c: ChamadaDaCli) =>
        okJson({
          id: Number(valorDe(c, '--id')),
          protocolo: `C-${valorDe(c, '--id') ?? ''}`,
          chave: '…',
          reenvio_de: null,
        }),
    })
    expect(resultado.passos[indice('moderacao ver')]?.estado).toBe('falhou')
  })

  test('correção com crédito diferente de 6 ou recusada (correcao_invalida) reprova o passo; cartela confere os 6', async () => {
    const credito = await rodar({
      'moderacao decidir': (c) =>
        c.args.includes('--reprovar')
          ? okJson({ id: 123, status: 'reprovado', permite_reenvio: true })
          : okJson({ id: 124, status: 'aprovado', pontos_creditados: 9 }),
    })
    expect(credito.resultado.passos[indice('moderacao decidir', 2)]?.evidencia).toBe('pontos_creditados 9, esperado 6')
    const invalida = await rodar({
      'moderacao decidir': (c) =>
        c.args.includes('--reprovar')
          ? okJson({ id: 123, status: 'reprovado', permite_reenvio: true })
          : erroJson('correcao_invalida'),
    })
    expect(invalida.resultado.passos[indice('moderacao decidir', 2)]?.codigo_erro).toBe('correcao_invalida')
    const cartela = await rodar({ cartela: () => okJson({ acumulado: 9, em_analise: 0 }) })
    expect(cartela.resultado.passos[indice('cartela')]?.evidencia).toBe('acumulado 9 e em_analise 0; esperado 6 e 0')
  })

  test('a saída do auditor não pode ter a chave inteira nem o e-mail do participante', async () => {
    const respostas = padrao()
    const checar = respostas['cupom checar-chave']
    let chave = ''
    respostas['cupom checar-chave'] = (c, vez) => {
      chave = valorDe(c, '--chave') ?? ''
      return checar === undefined ? erroJson('sem_resposta') : checar(c, vez)
    }
    respostas['moderacao motivos'] = () => okJson([{ id: 1, texto: chave, permite_reenvio: true }])
    const cli = cliFalsa(respostas)
    const motor = dublesDoMotor(cli.chamadas)
    const resultado = await rodarRoteiro4({ alvo: ALVO_DEV, executor: cli.executor, ...motor })
    expect(resultado.passos[indice('moderacao motivos')]).toMatchObject({
      estado: 'falhou',
      evidencia: 'a saída trouxe a chave inteira',
    })

    const outras = padrao()
    const criar = outras['conta criar']
    let email = ''
    outras['conta criar'] = (c, vez) => {
      email = valorDe(c, '--email') ?? ''
      return criar === undefined ? erroJson('sem_resposta') : criar(c, vez)
    }
    outras['moderacao foto'] = () => okJson({ vista: true, dono: email })
    const cli2 = cliFalsa(outras)
    const vazaEmail = await rodarRoteiro4({ alvo: ALVO_DEV, executor: cli2.executor, ...dublesDoMotor(cli2.chamadas) })
    expect(vazaEmail.passos[indice('moderacao foto')]?.evidencia).toBe('a saída trouxe o e-mail do participante')
  })

  test('limpeza: apaga o auditor, as fotos e as sessões; o participante com cupom fica (P-076)', async () => {
    const { resultado, apagadas, membrosApagados, sessoesApagadas, membros } = await rodar()
    expect(membros.map((m) => m.papel)).toEqual(['auditor'])
    expect(membrosApagados).toEqual([membros[0]?.id])
    expect(apagadas).toEqual([])
    expect(sessoesApagadas).toEqual([
      `roteiro4-${resultado.execucao}-participante`,
      `roteiro4-${resultado.execucao}-auditor`,
    ])
    expect(resultado.limpeza.ok).toBe(true)
    expect(resultado.limpeza.evidencia).toContain('conta da persona mantida no dev')
  })

  test('falha antes da foto: a limpeza apaga o participante e o auditor', async () => {
    const { resultado, chamadas, apagadas, membrosApagados } = await rodar({
      'cupom checar-chave': () => erroJson('chave_fora_periodo'),
    })
    expect(chamadas).toHaveLength(3)
    expect(apagadas).toEqual([ID_DO_PARTICIPANTE])
    expect(membrosApagados).toHaveLength(1)
    expect(resultado.ok).toBe(false)
  })

  test('sem auditor de teste: nenhum passo roda e nenhuma foto fica', async () => {
    const { resultado, chamadas, fotos } = await rodar({}, 'auditor')
    expect(chamadas).toEqual([])
    expect(resultado.preparacao).toEqual({ ok: false, evidencia: 'equipe de teste não criada (papel não gravado)' })
    expect(resultado.passos.every((p) => p.estado === 'pulado')).toBe(true)
    expect(fotos.size).toBe(0)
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
      membros[0]?.senha ?? '',
      membros[0]?.email ?? '',
      TOKEN_DE_TESTE_TURNSTILE,
    ]
    const legivel = formatarRoteiro4(resultado)
    for (const saida of [legivel, JSON.stringify(resultado)]) {
      for (const valor of proibidos) expect(saida).not.toContain(valor)
    }
    expect(legivel).toContain('Roteiro 4 · Reprovação e correção')
    expect(legivel).toContain('Roteiro 4 PASSOU.')
  })
})
