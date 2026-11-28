import { describe, expect, test } from 'vitest'
import { ALVO_DEV, cliFalsa, dublesDoMotor, nomeDoComando, okJson, valorDe } from './dubles.fixture.ts'
import type { Resposta } from './dubles.fixture.ts'
import { CONTRATO_DA_CLI_5, rodarRoteiro5 } from './roteiro5.ts'

const FOTO_1 = 'cccccccc-0000-4000-8000-000000000001'
const FOTO_2 = 'cccccccc-0000-4000-8000-000000000002'

/**
 * A CLI como a S-14 a descreve: o mesmo cupom (C-123) é devolvido, corrigido pelo participante (12 pontos) e aprovado
 * pelo auditor com correção só para menos (2 Tradicional: 9 pontos).
 */
function padrao(): Record<string, Resposta> {
  let chave = ''
  let cpf = '***.***.***-**'
  const cupom = (pontos: number) => ({
    id: 123,
    protocolo: 'C-123',
    pontos,
    status: 'em_analise',
    prazo_ate: '2026-10-27T13:00:00.000Z',
  })
  const ver = (foto: string, correcao: unknown) =>
    okJson({
      id: 123,
      protocolo: 'C-123',
      chave: `…${chave.slice(-6)}`,
      reenvio_de: null,
      participante: { nome: 'Persona C.', cpf },
      fotos: [{ foto_id: foto, ordem: 1 }],
      pagina: { obrigatoria: false, url: null },
      sinais: [],
      risco: 10,
      correcao,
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
    'cupom enviar': () => okJson(cupom(9)),
    'cupom corrigir': () => okJson(cupom(12)),
    'admin entrar': (_c, vez) =>
      vez === 1 ? okJson({ proximo: 'cadastrar_totp' }) : okJson({ sessao_expira_em: '2026-10-25T21:00:00.000Z' }),
    'admin mfa': () => okJson({ mfa_ativo: true }),
    'moderacao abrir': () => okJson({ id: 123, protocolo: 'C-123', reservado_ate: '2026-10-25T13:10:00.000Z' }),
    'moderacao ver': (_c, vez) =>
      vez === 1
        ? ver(FOTO_1, null)
        : ver(FOTO_2, {
            motivo: 'itens',
            devolvido_em: '2026-10-25T13:01:00.000Z',
            corrigido_em: '2026-10-25T13:02:00.000Z',
            pontos_antes: 9,
            foto_nova: true,
            itens_antes: [],
          }),
    'moderacao foto': (c) => okJson({ foto_id: valorDe(c, '--foto'), vista: true }),
    'moderacao devolver': () => okJson({ id: 123, protocolo: 'C-123', status: 'devolvido' }),
    'moderacao decidir': () => okJson({ id: 123, status: 'aprovado', pontos_creditados: 9 }),
    'historico cupons': () =>
      okJson({
        itens: [
          {
            id: 123,
            protocolo: 'C-123',
            status: 'devolvido',
            pontos: 0,
            devolucao: {
              motivo: 'itens',
              texto: 'Os itens não conferem com o cupom.',
              ate: '2027-03-01T02:59:59.000Z',
            },
            pode_corrigir: true,
          },
        ],
        proximo_cursor: null,
      }),
    cartela: () => okJson({ acumulado: 9, teto: 200, pontos_perdidos: 0, em_analise: 0, faixas: [], atividade: [] }),
    'conta sair': () => okJson({}),
  }
}

async function rodar(sobrescritas: Readonly<Record<string, Resposta>> = {}) {
  const cli = cliFalsa({ ...padrao(), ...sobrescritas })
  const motor = dublesDoMotor(cli.chamadas)
  const resultado = await rodarRoteiro5({ alvo: ALVO_DEV, executor: cli.executor, ...motor })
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
  'moderacao devolver',
  'historico cupons',
  'cupom url',
  'cupom processar',
  'cupom corrigir',
  'moderacao abrir',
  'moderacao ver',
  'moderacao foto',
  'moderacao decidir',
  'cartela',
  'conta sair',
]

describe('Roteiro 5 · devolver para correção, caixa-preta pela própria CLI (S-14)', () => {
  test('devolve → o participante corrige (itens e foto nova) → o mesmo cupom volta e o auditor o aprova corrigido', async () => {
    const { chamadas, resultado } = await rodar()
    expect(chamadas.map(nomeDoComando)).toEqual(SEQUENCIA)
    for (const chamada of chamadas) expect(chamada.args).toContain('--json')
    expect(resultado.passos.every((p) => p.estado === 'ok')).toBe(true)
    expect(resultado.ok).toBe(true)
    expect(resultado.roteiro).toBe(5)
  })

  test('o protocolo e as fotos passam de um passo para o outro; a correção leva os itens novos e a foto 2', async () => {
    const { por } = await rodar()
    expect(por('moderacao devolver')?.args).toEqual(expect.arrayContaining(['--id', '123', '--motivo', 'itens']))
    expect(valorDe(por('cupom corrigir'), '--protocolo')).toBe('C-123')
    expect(valorDe(por('cupom corrigir'), '--foto')).toBe(FOTO_2)
    const itens = por('cupom corrigir')?.args.filter((_, i, a) => a[i - 1] === '--item')
    expect(itens).toEqual([...CONTRATO_DA_CLI_5.correcao])
    expect(valorDe(por('moderacao abrir', 2), '--protocolo')).toBe('C-123')
    expect(valorDe(por('moderacao foto', 2), '--foto')).toBe(FOTO_2)
    // A correção pelo auditor (só para menos), de ponta a ponta pela moderação: 3 → 2 Tradicional.
    expect(por('moderacao decidir')?.args).toEqual(
      expect.arrayContaining(['--id', '123', '--decisao', 'corrigir', '--itens', CONTRATO_DA_CLI_5.correcaoDoAuditor]),
    )
    expect(valorDe(por('moderacao decidir'), '--pagina')).toBe('confere')
    expect(por('moderacao decidir')?.args).not.toContain('--aprovar')
  })

  test('falha se a correção do auditor não credita os pontos corrigidos, ou a cartela não fica com eles', async () => {
    const semCorrecao = await rodar({
      'moderacao decidir': () => okJson({ id: 123, status: 'aprovado', pontos_creditados: 12 }),
    })
    expect(semCorrecao.resultado.ok).toBe(false)
    const cartela = await rodar({
      cartela: () => okJson({ acumulado: 12, teto: 200, pontos_perdidos: 0, em_analise: 0, faixas: [], atividade: [] }),
    })
    expect(cartela.resultado.ok).toBe(false)
  })

  test('falha se o histórico não mostra o devolvido com "Corrigir", ou se o auditor não vê a correção', async () => {
    const semCorrigir = await rodar({
      'historico cupons': () =>
        okJson({ itens: [{ id: 123, protocolo: 'C-123', status: 'devolvido', pontos: 0, devolucao: null }] }),
    })
    expect(semCorrigir.resultado.ok).toBe(false)
    const semCorrecao = await rodar({
      'moderacao ver': () =>
        okJson({
          id: 123,
          protocolo: 'C-123',
          chave: '…',
          participante: { nome: 'Persona C.', cpf: '***' },
          fotos: [],
          pagina: { obrigatoria: false, url: null },
          sinais: [],
        }),
    })
    expect(semCorrecao.resultado.ok).toBe(false)
  })

  test('falha se a correção devolve outro cupom ou os pontos antigos', async () => {
    const outro = await rodar({
      'cupom corrigir': () => okJson({ id: 124, protocolo: 'C-124', pontos: 12, status: 'em_analise' }),
    })
    expect(outro.resultado.ok).toBe(false)
    const antigos = await rodar({
      'cupom corrigir': () => okJson({ id: 123, protocolo: 'C-123', pontos: 9, status: 'em_analise' }),
    })
    expect(antigos.resultado.ok).toBe(false)
  })
})
