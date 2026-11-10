import { describe, expect, test } from 'vitest'
import { REF_DESENVOLVIMENTO } from '@baly/core/config'
import { TOKEN_DE_TESTE_TURNSTILE } from '../ataques/alvo.ts'
import type { AlvoDaApi } from '../ataques/alvo.ts'
import { ErroDeUso } from '../saida.ts'
import type { FonteDeEquipe } from './equipe.ts'
import type { ChamadaDaCli, ExecutorDaCli, RespostaDaCli } from './executor.ts'
import type { ContaEncontrada, FonteDeContas } from './limpeza.ts'
import type { ArquivosDoRoteiro } from './roteiro2.ts'
import { CONTRATO_DA_CLI_2, formatarRoteiro2, rodarRoteiro2 } from './roteiro2.ts'

const ALVO_DEV: AlvoDaApi = {
  modo: 'ligado',
  projeto: REF_DESENVOLVIMENTO,
  url: `https://${REF_DESENVOLVIMENTO}.supabase.co`,
  chavePublicavel: 'publicavel',
  chaveSecreta: 'secreta',
}

const FOTO_ID = 'cccccccc-0000-4000-8000-000000000003'
const ID_DO_AUDITOR = 'dddddddd-0000-4000-8000-000000000004'
const ID_DO_PARTICIPANTE = 'aaaaaaaa-0000-4000-8000-000000000001'

const okJson = (dados: unknown): RespostaDaCli => ({
  codigo: 0,
  saida: JSON.stringify({ ok: true, dados }),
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

const valorDe = (chamada: ChamadaDaCli | undefined, opcao: string): string | undefined => {
  const args = chamada?.args ?? []
  const i = args.indexOf(opcao)
  return i < 0 ? undefined : args[i + 1]
}

/** A CLI de amanhã, como as specs a descrevem: conta (A), cupom (U), admin (A), moderacao (M) e cartela (U). */
function padrao(): Record<string, Resposta> {
  let chave = ''
  let cpf = '***.***.***-**'
  let email = ''
  return {
    'conta criar': (c) => {
      const digitos = valorDe(c, '--cpf') ?? ''
      cpf = `***.${digitos.slice(3, 6)}.${digitos.slice(6, 9)}-**`
      email = valorDe(c, '--email') ?? ''
      return okJson({ email: 'p***@teste.local' })
    },
    'conta confirmar': () => okJson({ primeiro_nome: 'Persona' }),
    'cupom checar-chave': (c) => {
      chave = valorDe(c, '--chave') ?? ''
      return okJson({ chave, uf: 'SP', cnpj: '12.ABC.345/01DE-35', emissao: '10/2026', modelo: 65 })
    },
    'cupom url': () => okJson({ foto_id: FOTO_ID, expira_em: '2026-10-25T13:05:00.000Z' }),
    'cupom processar': () => okJson({ foto_id: FOTO_ID, bytes_final: 900, metadados_removidos: true }),
    'cupom enviar': () =>
      okJson({ id: 123, protocolo: 'C-123', pontos: 4, status: 'em_analise', prazo_ate: '2026-10-27T13:00:00.000Z' }),
    'admin entrar': (_c, vez) =>
      vez === 1 ? okJson({ proximo: 'cadastrar_totp' }) : okJson({ sessao_expira_em: '2026-10-25T21:00:00.000Z' }),
    'admin mfa': () => okJson({ mfa_ativo: true }),
    'moderacao abrir': () => okJson({ id: 123, protocolo: 'C-123', reservado_ate: '2026-10-25T13:10:00.000Z' }),
    'moderacao ver': () =>
      okJson({
        id: 123,
        protocolo: 'C-123',
        chave: `…${chave.slice(-6)}`,
        participante: { nome: 'Persona D.', cpf },
        fotos: [{ foto_id: FOTO_ID, ordem: 1 }],
        pagina: { obrigatoria: true, url: null },
        sinais: [],
        risco: 40,
      }),
    'moderacao foto': () => okJson({ foto_id: FOTO_ID, vista: true, expira_em: '2026-10-25T13:06:00.000Z' }),
    'moderacao ficha': () =>
      okJson({
        participante: { nome: 'Persona D.', cpf, email, celular: null, situacao: 'ativo' },
        cupons: { itens: [{ protocolo: 'C-123', status: 'em_analise' }], proximo_cursor: null },
        contas_ligadas: [],
      }),
    'moderacao decidir': () => okJson({ id: 123, status: 'aprovado', pontos_creditados: 4 }),
    cartela: () => okJson({ acumulado: 4, teto: 200, pontos_perdidos: 0, em_analise: 0, faixas: [], atividade: [] }),
    'conta sair': () => okJson({}),
  }
}

function nomeDoComando(chamada: ChamadaDaCli): string {
  const [area = '', acao = ''] = chamada.args
  return acao.startsWith('-') || acao === '' ? area : `${area} ${acao}`
}

function cliFalsa(sobrescritas: Readonly<Record<string, Resposta>> = {}) {
  const chamadas: ChamadaDaCli[] = []
  const vezes = new Map<string, number>()
  const respostas = { ...padrao(), ...sobrescritas }
  const executor: ExecutorDaCli = (chamada) => {
    chamadas.push(chamada)
    const comando = nomeDoComando(chamada)
    const vez = (vezes.get(comando) ?? 0) + 1
    vezes.set(comando, vez)
    const responder = respostas[comando]
    return Promise.resolve(responder === undefined ? erroJson('comando_desconhecido') : responder(chamada, vez))
  }
  return { executor, chamadas }
}

function dublesDaLimpeza(chamadas: readonly ChamadaDaCli[], opcoes: { falharEquipe?: boolean } = {}) {
  const apagadas: string[] = []
  const auditores: { email: string; senha: string; execucao: string }[] = []
  const auditoresApagados: string[] = []
  const contas: FonteDeContas = {
    buscarPorEmail(email) {
      const criar = chamadas.find((c) => nomeDoComando(c) === 'conta criar')
      const conta: ContaEncontrada | null =
        valorDe(criar, '--email') === email ? { id: ID_DO_PARTICIPANTE, email, criadaEm: new Date() } : null
      return Promise.resolve(conta)
    },
    // A foto existe a partir do `cupom url`: daí em diante a conta fica no dev (P-076).
    temCupomOuFoto() {
      return Promise.resolve(chamadas.some((c) => nomeDoComando(c) === 'cupom url'))
    },
    apagar(id) {
      apagadas.push(id)
      return Promise.resolve()
    },
    existe(id) {
      return Promise.resolve(!apagadas.includes(id))
    },
  }
  const equipe: FonteDeEquipe = {
    criarAuditor(email, senha, execucao) {
      if (opcoes.falharEquipe === true) return Promise.reject(new ErroDeUso('papel não gravado'))
      auditores.push({ email, senha, execucao })
      return Promise.resolve(ID_DO_AUDITOR)
    },
    apagar(id) {
      auditoresApagados.push(id)
      return Promise.resolve({ ok: true, evidencia: 'auditor de teste apagado (dddddddd…)' })
    },
  }
  const fotos = new Map<string, Uint8Array>()
  const sessoesApagadas: string[] = []
  const arquivos: ArquivosDoRoteiro = {
    gravarFoto(nome, bytes) {
      const caminho = `C:\\tmp\\${nome}`
      fotos.set(caminho, bytes)
      return caminho
    },
    apagarFoto(caminho) {
      fotos.delete(caminho)
    },
    apagarSessoes(frente) {
      sessoesApagadas.push(frente)
    },
  }
  return { contas, equipe, arquivos, apagadas, auditores, auditoresApagados, fotos, sessoesApagadas }
}

async function rodar(sobrescritas: Readonly<Record<string, Resposta>> = {}, opcoes: { falharEquipe?: boolean } = {}) {
  const cli = cliFalsa(sobrescritas)
  const limpeza = dublesDaLimpeza(cli.chamadas, opcoes)
  const resultado = await rodarRoteiro2({
    alvo: ALVO_DEV,
    executor: cli.executor,
    contas: limpeza.contas,
    equipe: limpeza.equipe,
    arquivos: limpeza.arquivos,
  })
  return { resultado, ...cli, ...limpeza }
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
  'moderacao ficha',
  'moderacao decidir',
  'cartela',
  'conta sair',
]

describe('Roteiro 2 · cupom e moderação, caixa-preta pela própria CLI (S06-01; plano v3 §8)', () => {
  test('participante até o envio → auditor entra com TOTP, abre, vê, foto, ficha e aprova → cartela → sair', async () => {
    const { chamadas, resultado } = await rodar()
    expect(chamadas.map(nomeDoComando)).toEqual(SEQUENCIA)
    for (const chamada of chamadas) expect(chamada.args).toContain('--json')
    expect(resultado.passos.every((p) => p.estado === 'ok')).toBe(true)
    expect(resultado.ok).toBe(true)
  })

  test('os ids passam de um passo para o outro: foto_id do cupom url, protocolo e id do cupom enviar', async () => {
    const { chamadas } = await rodar()
    const por = (nome: string, vez = 1) => chamadas.filter((c) => nomeDoComando(c) === nome)[vez - 1]
    expect(valorDe(por('cupom processar'), '--foto')).toBe(FOTO_ID)
    expect(valorDe(por('cupom enviar'), '--foto')).toBe(FOTO_ID)
    expect(valorDe(por('cupom enviar'), '--chave')).toBe(valorDe(por('cupom checar-chave'), '--chave'))
    expect(valorDe(por('moderacao abrir'), '--protocolo')).toBe('C-123')
    expect(valorDe(por('moderacao abrir'), '--motivo')).toBe('roteiro de aceite 2')
    expect(valorDe(por('moderacao ver'), '--id')).toBe('123')
    expect(valorDe(por('moderacao foto'), '--foto')).toBe(FOTO_ID)
    expect(valorDe(por('moderacao ficha'), '--protocolo')).toBe('C-123')
    expect(por('moderacao decidir')?.args).toEqual(
      expect.arrayContaining(['--id', '123', '--aprovar', '--pagina', 'confere']),
    )
  })

  test('cupom enviar leva os itens do contrato; cupom url leva a foto gerada na hora e o Turnstile de teste', async () => {
    const { chamadas, fotos } = await rodar()
    const enviar = chamadas.find((c) => nomeDoComando(c) === 'cupom enviar')
    const itens = enviar?.args.filter((_, i, a) => a[i - 1] === CONTRATO_DA_CLI_2.opcoes.item)
    expect(itens).toEqual(['trad_473=2', 'limao_sa_473=1'])
    const url = chamadas.find((c) => nomeDoComando(c) === 'cupom url')
    expect(valorDe(url, '--turnstile')).toBe(TOKEN_DE_TESTE_TURNSTILE)
    expect(valorDe(url, '--arquivo')).toMatch(/roteiro2-[0-9a-f]{8}\.jpg$/)
    // A foto temporária existiu e foi apagada na limpeza.
    expect(fotos.size).toBe(0)
  })

  test('participante e auditor: personas próprias (IP, aparelho e pasta de sessões), senha só na entrada padrão', async () => {
    const { chamadas, auditores, resultado } = await rodar()
    const participante = chamadas.filter((c) => ['conta', 'cupom', 'cartela'].includes(c.args[0] ?? ''))
    const auditor = chamadas.filter((c) => ['admin', 'moderacao'].includes(c.args[0] ?? ''))
    const env = (c: ChamadaDaCli | undefined) => c?.env ?? {}
    for (const c of participante) expect(env(c)).toEqual(env(participante[0]))
    for (const c of auditor) expect(env(c)).toEqual(env(auditor[0]))
    expect(env(participante[0])[CONTRATO_DA_CLI_2.envIp]).not.toBe(env(auditor[0])[CONTRATO_DA_CLI_2.envIp])
    expect(env(participante[0])[CONTRATO_DA_CLI_2.envAparelho]).not.toBe(env(auditor[0])[CONTRATO_DA_CLI_2.envAparelho])
    expect(env(participante[0])[CONTRATO_DA_CLI_2.envSessoes]).toBe(`roteiro2-${resultado.execucao}-participante`)
    expect(env(auditor[0])[CONTRATO_DA_CLI_2.envSessoes]).toBe(`roteiro2-${resultado.execucao}-auditor`)

    const [criado] = auditores
    expect(criado?.email).toMatch(new RegExp(`-${resultado.execucao}-.*@teste\\.local$`))
    const entrar = chamadas.filter((c) => nomeDoComando(c) === 'admin entrar')
    for (const c of entrar) {
      expect(valorDe(c, '--email')).toBe(criado?.email)
      expect(c.entrada).toBe(`${criado?.senha ?? ''}\n`)
    }
    for (const c of chamadas) expect(c.args.join(' ')).not.toContain(criado?.senha)
  })

  test('cartela precisa mostrar os pontos creditados, já fora de "em análise"', async () => {
    const semPontos = await rodar({ cartela: () => okJson({ acumulado: 0, em_analise: 4 }) })
    expect(semPontos.resultado.passos[14]).toMatchObject({
      comando: 'cartela',
      estado: 'falhou',
      evidencia: 'acumulado 0 e em_analise 4; esperado 4 e 0',
    })
    expect(semPontos.resultado.ok).toBe(false)
  })

  test('aprovação com outro crédito, foto não vista ou página pendente reprova o passo', async () => {
    const credito = await rodar({
      'moderacao decidir': () => okJson({ id: 123, status: 'aprovado', pontos_creditados: 3 }),
    })
    expect(credito.resultado.passos[13]).toMatchObject({
      estado: 'falhou',
      evidencia: 'pontos_creditados 3, esperado 4',
    })
    const pendente = await rodar({ 'moderacao decidir': () => erroJson('pagina_pendente') })
    expect(pendente.resultado.passos[13]).toMatchObject({ estado: 'falhou', codigo_erro: 'pagina_pendente' })
  })

  test('a saída do auditor não pode ter a chave inteira, a URL da foto nem o caminho; a do TOTP, nem segredo nem QR', async () => {
    let chave = ''
    const vazaChave = await rodar({
      'cupom checar-chave': (c) => {
        chave = valorDe(c, '--chave') ?? ''
        return okJson({ chave, uf: 'SP' })
      },
      'moderacao ver': () => okJson({ protocolo: 'C-123', chave, fotos: [{ foto_id: FOTO_ID }] }),
    })
    expect(vazaChave.resultado.passos[10]).toMatchObject({
      estado: 'falhou',
      evidencia: 'a saída trouxe a chave inteira',
    })

    const vazaUrl = await rodar({
      'moderacao foto': () =>
        okJson({ url: `https://x.supabase.co/storage/v1/object/sign/cupons/a.jpg?token=abc`, vista: true }),
    })
    expect(vazaUrl.resultado.passos[11]?.evidencia).toBe('a saída trouxe uma URL assinada')

    const vazaCaminho = await rodar({
      'moderacao foto': () => okJson({ vista: true, path: `${ID_DO_PARTICIPANTE}/${FOTO_ID}.jpg` }),
    })
    expect(vazaCaminho.resultado.passos[11]?.evidencia).toBe('a saída trouxe um caminho de foto')

    let emailDoParticipante = ''
    const vazaEmail = await rodar({
      'conta criar': (c) => {
        emailDoParticipante = valorDe(c, '--email') ?? ''
        return okJson({})
      },
      'moderacao ver': () => okJson({ participante: { email: emailDoParticipante } }),
    })
    expect(vazaEmail.resultado.passos[10]?.evidencia).toBe('a saída trouxe o e-mail do participante')
    // Na foto (passo 12), o e-mail continua proibido; só a ficha (passo 13) o traz.
    const base = padrao()
    const criar = base['conta criar']
    if (criar === undefined) throw new Error('dublê sem conta criar')
    const vazaEmailNaFoto = await rodar({
      ...base,
      'conta criar': (c, vez) => {
        emailDoParticipante = valorDe(c, '--email') ?? ''
        return criar(c, vez)
      },
      'moderacao foto': () => okJson({ foto_id: FOTO_ID, vista: true, observacao: emailDoParticipante }),
    })
    expect(vazaEmailNaFoto.resultado.passos[11]?.evidencia).toBe('a saída trouxe o e-mail do participante')

    const vazaTotp = await rodar({
      'admin mfa': () => okJson({ mfa_ativo: true, qr_svg: '<svg>otpauth://totp/x</svg>' }),
    })
    expect(vazaTotp.resultado.passos[7]?.evidencia).toBe('a saída trouxe o segredo ou o QR do TOTP')
  })

  test('ficha (ficha_contato, 10/11): traz o e-mail do participante; sem ele, o passo falha; a chave inteira continua proibida', async () => {
    /** O dublê padrão numa instância só (o CPF, a chave e o e-mail que ele guarda), com o participante da ficha mudado. */
    function fichaAlterada(mudar: (participante: Record<string, unknown>, chave: string) => void) {
      const base = padrao()
      const checar = base['cupom checar-chave']
      const ficha = base['moderacao ficha']
      if (checar === undefined || ficha === undefined) throw new Error('dublê incompleto')
      let chave = ''
      return {
        ...base,
        'cupom checar-chave': (c: ChamadaDaCli, vez: number) => {
          chave = valorDe(c, '--chave') ?? ''
          return checar(c, vez)
        },
        'moderacao ficha': (c: ChamadaDaCli, vez: number) => {
          const r = ficha(c, vez)
          const lido = JSON.parse(r.saida) as { dados: { participante: Record<string, unknown> } }
          mudar(lido.dados.participante, chave)
          return { ...r, saida: JSON.stringify(lido) }
        },
      }
    }

    const completo = await rodar()
    expect(completo.resultado.passos[12]).toMatchObject({ comando: 'moderacao ficha', estado: 'ok' })

    const semEmail = await rodar(
      fichaAlterada((p) => {
        delete p.email
      }),
    )
    expect(semEmail.resultado.passos[12]).toMatchObject({
      comando: 'moderacao ficha',
      estado: 'falhou',
      evidencia: 'a ficha não trouxe o e-mail do participante',
    })

    const vazaChave = await rodar(
      fichaAlterada((p, chave) => {
        p.observacao = chave
      }),
    )
    expect(vazaChave.resultado.passos[12]).toMatchObject({
      estado: 'falhou',
      evidencia: 'a saída trouxe a chave inteira',
    })
  })

  test('a senha do auditor na saída reprova o passo, sem repetir o valor', async () => {
    const { resultado, auditores } = await rodar({
      'admin entrar': (c) => okJson({ proximo: 'totp', eco: c.entrada ?? '' }),
    })
    expect(resultado.passos[6]).toMatchObject({ estado: 'falhou', evidencia: 'a saída trouxe a senha do auditor' })
    expect(JSON.stringify(resultado)).not.toContain(auditores[0]?.senha)
  })

  test('limpeza depois da aprovação: apaga o auditor, a foto temporária e as sessões; o participante fica (P-076)', async () => {
    const { resultado, apagadas, auditoresApagados, sessoesApagadas } = await rodar()
    expect(auditoresApagados).toEqual([ID_DO_AUDITOR])
    expect(apagadas).toEqual([])
    expect(sessoesApagadas).toEqual([
      `roteiro2-${resultado.execucao}-participante`,
      `roteiro2-${resultado.execucao}-auditor`,
    ])
    expect(resultado.limpeza.ok).toBe(true)
    expect(resultado.limpeza.evidencia).toContain('conta da persona mantida no dev')
  })

  test('falha depois da foto: os passos seguintes ficam pulados; o participante fica (P-076) e o auditor é apagado', async () => {
    const { resultado, chamadas, apagadas, auditoresApagados } = await rodar({
      'cupom enviar': () => erroJson('limite_diario'),
    })
    expect(chamadas).toHaveLength(6)
    expect(resultado.passos.slice(5).map((p) => p.estado)).toEqual(['falhou', ...Array<string>(10).fill('pulado')])
    expect(apagadas).toEqual([])
    expect(auditoresApagados).toEqual([ID_DO_AUDITOR])
    expect(resultado.limpeza.ok).toBe(true)
    expect(resultado.ok).toBe(false)
  })

  test('falha antes da foto: a limpeza apaga o participante e o auditor', async () => {
    const { resultado, chamadas, apagadas, auditoresApagados } = await rodar({
      'cupom checar-chave': () => erroJson('chave_fora_periodo'),
    })
    expect(chamadas).toHaveLength(3)
    expect(apagadas).toEqual([ID_DO_PARTICIPANTE])
    expect(auditoresApagados).toEqual([ID_DO_AUDITOR])
    expect(resultado.ok).toBe(false)
  })

  test('sem auditor de teste (papel não gravado): nenhum passo roda e a limpeza não deixa a foto', async () => {
    const { resultado, chamadas, fotos } = await rodar({}, { falharEquipe: true })
    expect(chamadas).toEqual([])
    expect(resultado.ok).toBe(false)
    expect(resultado.preparacao).toEqual({ ok: false, evidencia: 'auditor de teste não criado (papel não gravado)' })
    expect(resultado.passos.every((p) => p.estado === 'pulado')).toBe(true)
    expect(fotos.size).toBe(0)
  })

  test('alvo fora do dev e da pilha local: recusa antes de criar qualquer coisa', async () => {
    const cli = cliFalsa()
    const limpeza = dublesDaLimpeza(cli.chamadas)
    const alvo: AlvoDaApi = { ...ALVO_DEV, projeto: 'abcdefghij0123456789' }
    await expect(
      rodarRoteiro2({
        alvo,
        executor: cli.executor,
        contas: limpeza.contas,
        equipe: limpeza.equipe,
        arquivos: limpeza.arquivos,
      }),
    ).rejects.toThrow(ErroDeUso)
    expect(cli.chamadas).toEqual([])
    expect(limpeza.auditores).toEqual([])
  })

  test('saída legível e JSON sem senha, CPF completo, e-mail, chave inteira nem token de teste', async () => {
    const { resultado, chamadas, auditores } = await rodar()
    const criar = chamadas[0]
    const proibidos = [
      criar?.entrada?.trimEnd() ?? '',
      valorDe(criar, '--email') ?? '',
      valorDe(criar, '--cpf') ?? '',
      valorDe(chamadas[2], '--chave') ?? '',
      auditores[0]?.senha ?? '',
      auditores[0]?.email ?? '',
      TOKEN_DE_TESTE_TURNSTILE,
    ]
    const legivel = formatarRoteiro2(resultado)
    for (const saida of [legivel, JSON.stringify(resultado)]) {
      for (const valor of proibidos) expect(saida).not.toContain(valor)
    }
    expect(legivel).toContain('Roteiro 2 · Cupom e moderação')
    expect(legivel).toContain('Roteiro 2 PASSOU.')
  })
})
