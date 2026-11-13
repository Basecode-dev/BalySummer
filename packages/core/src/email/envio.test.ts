import { describe, expect, test, vi } from 'vitest'
import type { RespostaSql } from '../db/dbAdmin.ts'
import { classificarFalhaSmtp, enviarEmailsPendentes, TEMPO_MAXIMO_DO_LOTE_MS } from './envio.ts'
import type { MensagemDeEmail, ResultadoDoTransporte, TransporteDeEmail } from './envio.ts'

/**
 * O job da fila com um dublê do banco (reserva e marcação, como as funções da resgate_confirmado respondem) e um
 * dublê do transporte (nada sai de verdade). As regras da fila (reserva, tentativas, espera) são provadas no pgTAP
 * `031_resgate_confirmado`; aqui o alvo é o job: o que envia, o que marca, quando para e o que registra.
 */
const RESERVA = '0b6f1f8e-7a2e-4f0b-9a49-0f6c9d3d2a11'
const DADOS = {
  brindes: [
    {
      protocolo: 'BALY-2026-000123',
      nome: 'Ioiô Baly',
      modelo: 'Ioiô azul',
      faixa_pontos: 30,
      prazo_postagem_ate: '2026-12-05T19:14:28+00:00',
    },
  ],
}

interface Item {
  id: number
  email: string
  modelo?: string
  dados?: unknown
}

function montar(itens: Item[], opcoes: { erroNaReserva?: RespostaSql['error']; falharMarcacao?: boolean } = {}) {
  const marcas: { id: number; resultado: string; erro?: string }[] = []
  const rpc = vi.fn((funcao: string, args: Readonly<Record<string, unknown>>): Promise<RespostaSql> => {
    if (funcao === 'email_saida_reservar') {
      if (opcoes.erroNaReserva !== undefined) return Promise.resolve({ data: null, error: opcoes.erroNaReserva })
      return Promise.resolve({
        data: {
          reserva: itens.length === 0 ? null : RESERVA,
          itens: itens.map((i) => ({
            id: i.id,
            modelo: i.modelo ?? 'resgate_confirmado',
            dados: i.dados ?? DADOS,
            email: i.email,
          })),
        },
        error: null,
      })
    }
    if (opcoes.falharMarcacao === true) {
      return Promise.resolve({ data: null, error: { code: '08006', message: 'conexão caiu para fila-1@teste.local' } })
    }
    const lote = args.p_itens as { id: number; resultado: string; erro?: string }[]
    marcas.push(...lote)
    const conta = (r: string) => lote.filter((m) => m.resultado === r).length
    return Promise.resolve({
      data: {
        ok: true,
        enviados: conta('enviado'),
        falhas: conta('falha'),
        desistidos: conta('permanente'),
        devolvidos: conta('devolvido'),
        ignorados: 0,
      },
      error: null,
    })
  })
  const enviadas: MensagemDeEmail[] = []
  const respostas: ResultadoDoTransporte[] = []
  const transporte: { enviar: TransporteDeEmail['enviar']; fechar: () => void } = {
    enviar: vi.fn((m: MensagemDeEmail): Promise<ResultadoDoTransporte> => {
      enviadas.push(m)
      return Promise.resolve(respostas.shift() ?? ({ ok: true } as const))
    }),
    fechar: vi.fn<() => void>(),
  }
  const registros: string[] = []
  const registrar = (detalhe: string) => registros.push(detalhe)
  return { rpc, marcas, enviadas, respostas, transporte, registros, registrar }
}

describe('job enviar-emails: sem SMTP', () => {
  test('transporte nulo → smtp_nao_configurado, sem reservar nada (a fila fica como está)', async () => {
    const { rpc } = montar([{ id: 1, email: 'fila-1@teste.local' }])
    expect(await enviarEmailsPendentes({ rpc, transporte: null }, { limite: 20 })).toEqual({
      situacao: 'smtp_nao_configurado',
      reservados: 0,
      enviados: 0,
      falhas: 0,
      desistidos: 0,
      devolvidos: 0,
      ignorados: 0,
      nao_marcados: 0,
    })
    expect(rpc).not.toHaveBeenCalled()
  })
})

describe('job enviar-emails: um lote', () => {
  test('reserva o lote pedido, envia cada e-mail ao destinatário do Auth, marca na hora e fecha o transporte', async () => {
    const m = montar([
      { id: 1, email: 'fila-1@teste.local' },
      { id: 2, email: 'fila-2@teste.local' },
    ])
    const r = await enviarEmailsPendentes(
      { rpc: m.rpc, transporte: m.transporte, registrar: m.registrar },
      { limite: 2 },
    )
    expect(m.rpc).toHaveBeenNthCalledWith(1, 'email_saida_reservar', { p_limite: 2 })
    expect(m.enviadas.map((e) => e.para)).toEqual(['fila-1@teste.local', 'fila-2@teste.local'])
    expect(m.enviadas[0]?.texto).toContain('BALY-2026-000123')
    expect(m.marcas).toEqual([
      { id: 1, resultado: 'enviado' },
      { id: 2, resultado: 'enviado' },
    ])
    // Uma marcação por e-mail, com a reserva do lote.
    expect(m.rpc.mock.calls.filter(([f]) => f === 'email_saida_marcar').map(([, a]) => a.p_reserva)).toEqual([
      RESERVA,
      RESERVA,
    ])
    expect(r).toMatchObject({ situacao: 'executado', reservados: 2, enviados: 2, falhas: 0, desistidos: 0 })
    expect(m.transporte.fechar).toHaveBeenCalledTimes(1)
  })

  test('S-10: a mesma fila leva os e-mails da LGPD (liberado e respondido), cada um com o seu modelo', async () => {
    const m = montar([
      {
        id: 1,
        email: 'fila-1@teste.local',
        modelo: 'lgpd_liberado',
        dados: { protocolo: 'LGPD-000123', disponivel_ate: '2026-11-20T02:30:00Z' },
      },
      { id: 2, email: 'fila-2@teste.local', modelo: 'lgpd_respondido', dados: { protocolo: 'LGPD-000124' } },
      { id: 3, email: 'fila-3@teste.local', modelo: 'lgpd_respondido', dados: { protocolo: 'LGPD-1' } },
    ])
    await enviarEmailsPendentes({ rpc: m.rpc, transporte: m.transporte, registrar: m.registrar }, { limite: 3 })
    expect(m.enviadas.map((e) => e.assunto)).toEqual([
      'Seus dados estão prontos · Baly Energia Boa Sempre Volta',
      'Resposta ao seu pedido · Baly Energia Boa Sempre Volta',
    ])
    expect(m.enviadas[0]?.texto).toContain('LGPD-000123')
    expect(m.enviadas[1]?.texto).toContain('LGPD-000124')
    expect(m.marcas).toEqual([
      { id: 1, resultado: 'enviado' },
      { id: 2, resultado: 'enviado' },
      { id: 3, resultado: 'permanente', erro: 'dados_invalidos' },
    ])
  })

  test('limite fora da faixa vira 1 a 100; fila vazia → nada enviado, nada marcado', async () => {
    const m = montar([])
    expect(await enviarEmailsPendentes({ rpc: m.rpc, transporte: m.transporte }, { limite: 5000 })).toMatchObject({
      situacao: 'executado',
      reservados: 0,
    })
    expect(m.rpc).toHaveBeenCalledWith('email_saida_reservar', { p_limite: 100 })
    await enviarEmailsPendentes({ rpc: m.rpc, transporte: m.transporte }, { limite: 0 })
    expect(m.rpc).toHaveBeenLastCalledWith('email_saida_reservar', { p_limite: 1 })
    expect(m.transporte.enviar).not.toHaveBeenCalled()
  })

  test('recusa permanente desiste; falha passageira espera; nada da resposta do servidor vai ao registro', async () => {
    const m = montar([
      { id: 1, email: 'fila-1@teste.local' },
      { id: 2, email: 'fila-2@teste.local' },
      { id: 3, email: 'fila-3@teste.local' },
    ])
    m.respostas.push(
      { ok: false, codigo: 'smtp_recusado', permanente: true, interromper: false },
      { ok: false, codigo: 'smtp_falha', permanente: false, interromper: false },
    )
    const r = await enviarEmailsPendentes({ rpc: m.rpc, transporte: m.transporte, registrar: m.registrar }, {})
    expect(m.marcas).toEqual([
      { id: 1, resultado: 'permanente', erro: 'smtp_recusado' },
      { id: 2, resultado: 'falha', erro: 'smtp_falha' },
      { id: 3, resultado: 'enviado' },
    ])
    expect(r).toMatchObject({ enviados: 1, falhas: 1, desistidos: 1, devolvidos: 0 })
    expect(m.registros).toEqual(['email.smtp_recusado', 'email.smtp_falha'])
  })

  test.each(['smtp_autenticacao', 'smtp_indisponivel'] as const)(
    'falha de configuração ou de conexão (%s) interrompe e devolve o lote inteiro, sem gastar tentativa',
    async (codigo) => {
      const m = montar([
        { id: 1, email: 'fila-1@teste.local' },
        { id: 2, email: 'fila-2@teste.local' },
        { id: 3, email: 'fila-3@teste.local' },
      ])
      m.respostas.push({ ok: false, codigo, permanente: false, interromper: true })
      const r = await enviarEmailsPendentes({ rpc: m.rpc, transporte: m.transporte, registrar: m.registrar }, {})
      expect(m.transporte.enviar).toHaveBeenCalledTimes(1)
      // Senha errada ou relay fora do ar não é culpa do e-mail: nenhum item perde tentativa nem desiste por isso.
      expect(m.marcas).toEqual([
        { id: 1, resultado: 'devolvido' },
        { id: 2, resultado: 'devolvido' },
        { id: 3, resultado: 'devolvido' },
      ])
      expect(r).toMatchObject({ enviados: 0, falhas: 0, devolvidos: 3 })
      expect(m.registros).toEqual([`email.${codigo}`])
      expect(m.transporte.fechar).toHaveBeenCalledTimes(1)
    },
  )

  test('limite do relay (4xx) interrompe, mas o item tentado conta a tentativa (pode ser só daquele destinatário)', async () => {
    const m = montar([
      { id: 1, email: 'fila-1@teste.local' },
      { id: 2, email: 'fila-2@teste.local' },
    ])
    m.respostas.push({ ok: false, codigo: 'smtp_limite', permanente: false, interromper: true })
    const r = await enviarEmailsPendentes({ rpc: m.rpc, transporte: m.transporte, registrar: m.registrar }, {})
    expect(m.marcas).toEqual([
      { id: 1, resultado: 'falha', erro: 'smtp_limite' },
      { id: 2, resultado: 'devolvido' },
    ])
    expect(r).toMatchObject({ falhas: 1, devolvidos: 1 })
  })

  test('o lote para de tentar com folga para a rota de 60 s (primeira conexão + um envio cabem)', () => {
    expect(TEMPO_MAXIMO_DO_LOTE_MS).toBeLessThanOrEqual(20_000)
  })

  test('transporte que lança vira falha passageira (sem a mensagem da exceção)', async () => {
    const m = montar([{ id: 1, email: 'fila-1@teste.local' }])
    m.transporte.enviar = vi.fn(() => Promise.reject(new Error('550 fila-1@teste.local rejected')))
    await enviarEmailsPendentes({ rpc: m.rpc, transporte: m.transporte, registrar: m.registrar }, {})
    expect(m.marcas).toEqual([{ id: 1, resultado: 'falha', erro: 'smtp_falha' }])
    expect(JSON.stringify(m.registros)).not.toContain('@')
  })

  test('destinatário fora da forma ou dados inesperados desistem sem ir ao servidor', async () => {
    const m = montar([
      { id: 1, email: 'Fulano <fila-1@teste.local>' },
      { id: 2, email: 'a@b.c, outro@teste.local' },
      { id: 3, email: 'fila-3@teste.local', dados: { brindes: [{ protocolo: 'x' }] } },
      { id: 4, email: 'fila-4@teste.local', modelo: 'desconhecido' },
    ])
    await enviarEmailsPendentes({ rpc: m.rpc, transporte: m.transporte, registrar: m.registrar }, {})
    expect(m.transporte.enviar).not.toHaveBeenCalled()
    expect(m.marcas).toEqual([
      { id: 1, resultado: 'permanente', erro: 'destinatario_invalido' },
      { id: 2, resultado: 'permanente', erro: 'destinatario_invalido' },
      { id: 3, resultado: 'permanente', erro: 'dados_invalidos' },
      { id: 4, resultado: 'permanente', erro: 'dados_invalidos' },
    ])
  })

  test('marcação que não chega ao banco: para de enviar (o que saiu sem marca sairia de novo) e conta', async () => {
    const m = montar(
      [
        { id: 1, email: 'fila-1@teste.local' },
        { id: 2, email: 'fila-2@teste.local' },
      ],
      { falharMarcacao: true },
    )
    const r = await enviarEmailsPendentes({ rpc: m.rpc, transporte: m.transporte, registrar: m.registrar }, {})
    expect(m.transporte.enviar).toHaveBeenCalledTimes(1)
    expect(r).toMatchObject({ enviados: 0, nao_marcados: 2 })
    expect(m.registros).toEqual(['email_saida_marcar: sqlstate 08006', 'email_saida_marcar: sqlstate 08006'])
    expect(JSON.stringify(m.registros)).not.toContain('@')
  })

  test('tempo do lote esgotado: o que falta volta sem tentar', async () => {
    const m = montar([
      { id: 1, email: 'fila-1@teste.local' },
      { id: 2, email: 'fila-2@teste.local' },
    ])
    let agora = 0
    m.transporte.enviar = vi.fn(() => {
      agora += TEMPO_MAXIMO_DO_LOTE_MS + 1
      return Promise.resolve({ ok: true } as const)
    })
    const r = await enviarEmailsPendentes({ rpc: m.rpc, transporte: m.transporte, agora: () => agora }, {})
    expect(m.transporte.enviar).toHaveBeenCalledTimes(1)
    expect(r).toMatchObject({ enviados: 1, devolvidos: 1 })
  })

  test('erro na reserva → lança só com o SQLSTATE; resposta fora da forma → lança', async () => {
    const m = montar([], { erroNaReserva: { code: '42501', message: 'permission denied for table users' } })
    await expect(enviarEmailsPendentes({ rpc: m.rpc, transporte: m.transporte }, {})).rejects.toThrow(
      /^email_saida_reservar: sqlstate 42501$/,
    )
    const estranho = vi.fn(() => Promise.resolve({ data: { reserva: 'x', itens: [] }, error: null }))
    await expect(enviarEmailsPendentes({ rpc: estranho, transporte: m.transporte }, {})).rejects.toThrow()
  })
})

describe('classificarFalhaSmtp: só pelo código, nunca pela mensagem', () => {
  test.each([
    [{ code: 'EAUTH', responseCode: 535 }, 'smtp_autenticacao', false, true],
    [{ code: 'ENOAUTH' }, 'smtp_autenticacao', false, true],
    [{ code: 'ECONNECTION' }, 'smtp_indisponivel', false, true],
    [{ code: 'ETIMEDOUT' }, 'smtp_indisponivel', false, true],
    [{ code: 'ETLS' }, 'smtp_indisponivel', false, true],
    [{ code: 'EENVELOPE', responseCode: 421 }, 'smtp_limite', false, true],
    [{ code: 'EENVELOPE', responseCode: 450, command: 'RCPT TO' }, 'smtp_limite', false, true],
    [{ code: 'EENVELOPE', responseCode: 550, command: 'RCPT TO' }, 'smtp_recusado', true, false],
    [{ code: 'EENVELOPE', rejected: ['x@y.z'] }, 'smtp_recusado', true, false],
    // 5xx do remetente ou do conteúdo é da configuração: valeria para toda a fila; não desiste, interrompe.
    [{ code: 'EENVELOPE', responseCode: 550, command: 'MAIL FROM' }, 'smtp_falha', false, true],
    [{ code: 'EMESSAGE', responseCode: 554, command: 'DATA' }, 'smtp_falha', false, true],
    [{ code: 'EENVELOPE', responseCode: 503, command: 'RCPT TO' }, 'smtp_falha', false, true],
    [{ code: 'ESTREAM' }, 'smtp_falha', false, false],
    ['texto solto', 'smtp_falha', false, false],
  ] as const)('%o → %s', (erro, codigo, permanente, interromper) => {
    expect(classificarFalhaSmtp(erro)).toEqual({ codigo, permanente, interromper })
  })
})
