import { describe, expect, test } from 'vitest'
import { nomeAbreviado } from '@baly/core/cripto'
import { ALVO_DEV, cliFalsa, dublesDoMotor, erroJson, nomeDoComando, okJson, valorDe } from './dubles.fixture.ts'
import type { Resposta } from './dubles.fixture.ts'
import type { ChamadaDaCli } from './executor.ts'
import { formatarRoteiroPainel, NOMES_DE_TESTE, problemaDoPainel, rodarRoteiroPainel } from './roteiroPainel.ts'

const FOTO = 'cccccccc-0000-4000-8000-000000000003'
const AUTOR = NOMES_DE_TESTE.abreviado

const pasta = (c: ChamadaDaCli) => c.env?.BALY_CLI_FRENTE ?? ''
const de = (c: ChamadaDaCli, rotulo: string) => pasta(c).endsWith(`-${rotulo}`)

/** A CLI com os serviços do painel (S-08) e o fluxo do Roteiro 2 até a aprovação. */
function padrao(): Record<string, Resposta> {
  let chave = ''
  let cpf = '***.***.***-**'
  let visto: { por: string; em: string } | null = null
  const alerta = () => ({
    id: 4174,
    em: '2026-10-25T18:00:00.000Z',
    autor: { nome: AUTOR, papel: 'gestao' },
    acao: 'configuracao_alterada',
    alvo: 'captcha_ativo',
    dados: { antes: true, depois: true },
    alerta: true,
    visto,
  })
  return {
    'conta criar': (c) => {
      const digitos = valorDe(c, '--cpf') ?? ''
      cpf = `***.${digitos.slice(3, 6)}.${digitos.slice(6, 9)}-**`
      return okJson({})
    },
    'conta confirmar': () => okJson({ primeiro_nome: 'Persona' }),
    'cupom checar-chave': (c) => {
      chave = valorDe(c, '--chave') ?? ''
      return okJson({ chave, uf: 'SP' })
    },
    'cupom url': () => okJson({ foto_id: FOTO }),
    'cupom processar': () => okJson({ metadados_removidos: true, bytes_final: 900 }),
    'cupom enviar': () => okJson({ id: 123, protocolo: 'C-123', pontos: 4, status: 'em_analise' }),
    'admin entrar': (_c, vez) =>
      vez % 2 === 1 ? okJson({ proximo: 'cadastrar_totp' }) : okJson({ sessao_expira_em: '2026-10-25T21:00:00.000Z' }),
    'admin mfa': () => okJson({ mfa_ativo: true }),
    'moderacao abrir': () => okJson({ id: 123, reservado_ate: '2026-10-25T13:10:00.000Z' }),
    'moderacao ver': () =>
      okJson({
        protocolo: 'C-123',
        chave: `…${chave.slice(-6)}`,
        participante: { cpf },
        fotos: [{ foto_id: FOTO }],
        pagina: { obrigatoria: false },
        sinais: [],
      }),
    'moderacao foto': () => okJson({ vista: true }),
    'moderacao decidir': () => okJson({ id: 123, status: 'aprovado', pontos_creditados: 4 }),
    'admin painel': () =>
      okJson({
        atualizado_em: new Date().toISOString(),
        participantes: { total: 10, hoje: 2 },
        cupons: { na_fila: 3, aprovados_hoje: 1, reprovados_hoje: 0 },
        pontos: { emitidos: 4 },
        resgates: { solicitado: 0, aprovado: 0, separado: 0, enviado: 0, entregue: 0, cancelado: 0 },
        estoque_baixo: [],
        alertas_nao_vistos: 1,
      }),
    'auditoria listar': (c) => {
      if (c.args.includes('--alertas')) {
        const pendentes = c.args.includes('--pendentes')
        return okJson({ itens: pendentes && visto !== null ? [] : [alerta()], proximo_cursor: null })
      }
      if (valorDe(c, '--de') !== 'hoje') return okJson({ itens: [], proximo_cursor: null })
      if (valorDe(c, '--limite') === '2') {
        const cursor = valorDe(c, '--cursor')
        const ids = cursor === undefined ? [905, 904] : [903, 902]
        return okJson({
          itens: ids.map((id) => ({ id, em: '2026-10-25T18:00:00.000Z', autor: 'sistema', acao: 'x', alvo: null })),
          proximo_cursor: cursor === undefined ? 'dTkwNA' : 'dTkwMg',
        })
      }
      return okJson({
        itens: [
          {
            id: 905,
            em: '2026-10-25T18:00:00.000Z',
            autor: { nome: AUTOR, papel: 'auditor' },
            acao: 'cupom_aprovado',
            alvo: 'C-123',
            dados: { pontos: 4 },
            alerta: false,
            visto: null,
          },
        ],
        proximo_cursor: null,
      })
    },
    'admin config': (c) => {
      if (c.args.includes('listar')) {
        return okJson({
          itens: [
            { chave: 'captcha_ativo', valor: true, so_migracao: false },
            { chave: 'max_cupons_dia', valor: 5, so_migracao: true },
          ],
        })
      }
      if (valorDe(c, '--chave') === 'max_cupons_dia') return erroJson('parametro_so_migracao')
      const valor = valorDe(c, '--valor') === 'true'
      return okJson({ chave: 'captcha_ativo', antes: true, depois: valor })
    },
    'alerta visto': (c) => {
      if (de(c, 'gestao-a')) return erroJson('alerta_proprio')
      if (de(c, 'leitura')) return erroJson('sem_permissao')
      visto = { por: AUTOR, em: '2026-10-25T18:05:00.000Z' }
      return okJson({ id: 4174, visto_em: visto.em })
    },
    'conta sair': () => okJson({}),
  }
}

async function rodar(sobrescritas: Readonly<Record<string, Resposta>> = {}) {
  const cli = cliFalsa({ ...padrao(), ...sobrescritas })
  const motor = dublesDoMotor(cli.chamadas)
  const resultado = await rodarRoteiroPainel({ alvo: ALVO_DEV, executor: cli.executor, ...motor })
  return { resultado, ...cli, ...motor }
}

describe('Roteiro do painel (S08-01 a S08-03), caixa-preta pela própria CLI', () => {
  test('aprova um cupom; leitura vê painel e auditoria; gestão A não marca o próprio alerta; gestão B marca', async () => {
    const { resultado, membros } = await rodar()
    expect(resultado.passos.filter((p) => p.estado !== 'ok')).toEqual([])
    expect(resultado.ok).toBe(true)
    expect(membros.map((m) => m.papel)).toEqual(['auditor', 'leitura', 'gestao', 'gestao'])
  })

  test('o nome de teste abreviado é o do serviço ("[teste] R.")', () => {
    expect(nomeAbreviado(NOMES_DE_TESTE.gravado)).toBe(NOMES_DE_TESTE.abreviado)
  })

  test('cada comando do painel vai com a persona certa: leitura, gestão A e gestão B', async () => {
    const { chamadas } = await rodar()
    expect(chamadas.filter((c) => nomeDoComando(c) === 'admin painel').every((c) => de(c, 'leitura'))).toBe(true)
    expect(chamadas.filter((c) => nomeDoComando(c) === 'admin config').every((c) => de(c, 'gestao-a'))).toBe(true)
    const vistos = chamadas.filter((c) => nomeDoComando(c) === 'alerta visto').map(pasta)
    expect(vistos.map((p) => p.split('-').slice(2).join('-'))).toEqual(['gestao-a', 'leitura', 'gestao-b'])
    for (const c of chamadas.filter((x) => nomeDoComando(x) === 'alerta visto')) expect(valorDe(c, '--id')).toBe('4174')
  })

  test('o captcha é regravado com o mesmo valor lido (nada muda no dev)', async () => {
    const { chamadas } = await rodar({
      'admin config': (c) =>
        c.args.includes('listar')
          ? okJson({
              itens: [
                { chave: 'captcha_ativo', valor: false, so_migracao: false },
                { chave: 'max_cupons_dia', valor: 5, so_migracao: true },
              ],
            })
          : valorDe(c, '--chave') === 'max_cupons_dia'
            ? erroJson('parametro_so_migracao')
            : okJson({ chave: 'captcha_ativo', antes: false, depois: false }),
    })
    const definir = chamadas.filter(
      (c) => nomeDoComando(c) === 'admin config' && valorDe(c, '--chave') === 'captcha_ativo',
    )
    expect(definir.map((c) => valorDe(c, '--valor'))).toEqual(['false'])
  })

  test('gestão A conseguindo marcar o próprio alerta reprova o passo', async () => {
    const proprio = await rodar({ 'alerta visto': () => okJson({ id: 4174, visto_em: '2026-10-25T18:05:00.000Z' }) })
    const passo = proprio.resultado.passos.find((p) => p.comando === 'alerta visto')
    expect(passo).toMatchObject({ estado: 'falhou', evidencia: 'deu certo, mas devia ser recusado com alerta_proprio' })
  })

  test('auditoria sem o cupom aprovado, com autor errado ou com registro de hoje no dia anterior reprova o passo', async () => {
    const semAprovado = await rodar({ 'auditoria listar': () => okJson({ itens: [], proximo_cursor: null }) })
    expect(semAprovado.resultado.passos.find((p) => p.comando === 'auditoria listar')?.evidencia).toBe(
      'cupom_aprovado de C-123 não está na auditoria de hoje',
    )
    const base = padrao()['auditoria listar']
    const comHoje = await rodar({
      'auditoria listar': (c, vez) =>
        valorDe(c, '--de') !== 'hoje' && !c.args.includes('--alertas')
          ? okJson({ itens: [{ id: 1, em: new Date().toISOString(), autor: 'sistema', acao: 'x' }] })
          : (base?.(c, vez) ?? erroJson('sem_resposta')),
    })
    const passos = comHoje.resultado.passos.filter((p) => p.comando === 'auditoria listar')
    expect(passos[1]?.evidencia).toBe('1 registros de hoje no filtro do dia anterior')
  })

  test('cursor que repete a página anterior reprova o passo', async () => {
    const base = padrao()['auditoria listar']
    const { resultado } = await rodar({
      'auditoria listar': (c, vez) =>
        valorDe(c, '--cursor') === undefined
          ? (base?.(c, vez) ?? erroJson('sem_resposta'))
          : okJson({ itens: [{ id: 904, em: '2026-10-25T18:00:00.000Z', autor: 'sistema' }], proximo_cursor: null }),
    })
    expect(resultado.passos.some((p) => p.evidencia === 'a página 2 repetiu registros da página 1')).toBe(true)
  })

  test('banco novo (CI): retrato de antes das personas, com tudo zerado, passa', async () => {
    const zerado = {
      atualizado_em: new Date(Date.now() - 55_000).toISOString(),
      participantes: { total: 0, hoje: 0 },
      cupons: { na_fila: 0, aprovados_hoje: 0, reprovados_hoje: 0 },
      pontos: { emitidos: 0 },
      resgates: { solicitado: 0, aprovado: 0, separado: 0, enviado: 0, entregue: 0, cancelado: 0 },
      estoque_baixo: [],
      alertas_nao_vistos: 0,
    }
    const { resultado } = await rodar({ 'admin painel': () => okJson(zerado) })
    expect(resultado.passos.find((p) => p.comando === 'admin painel')).toMatchObject({ estado: 'ok' })
    expect(resultado.ok).toBe(true)
  })

  test('painel com número negativo, fracionário ou ausente, ou retrato velho ou sem data, reprova o passo', () => {
    const agora = Date.parse('2026-10-25T18:00:00.000Z')
    const base = {
      atualizado_em: '2026-10-25T17:59:10.000Z',
      participantes: { total: 0, hoje: 0 },
      cupons: { na_fila: 0, aprovados_hoje: 0, reprovados_hoje: 0 },
      pontos: { emitidos: 0 },
      resgates: { solicitado: 0, aprovado: 0, separado: 0, enviado: 0, entregue: 0, cancelado: 0 },
      estoque_baixo: [],
      alertas_nao_vistos: 0,
    }
    expect(problemaDoPainel(base, agora)).toBeNull()
    expect(problemaDoPainel({ ...base, participantes: { total: -1, hoje: 0 } }, agora)).toBe(
      'participantes fora do contrato D1',
    )
    expect(problemaDoPainel({ ...base, participantes: { hoje: 0 } }, agora)).toBe('participantes fora do contrato D1')
    expect(problemaDoPainel({ ...base, cupons: { na_fila: 1.5, aprovados_hoje: 0, reprovados_hoje: 0 } }, agora)).toBe(
      'cupons fora do contrato D1',
    )
    expect(problemaDoPainel({ ...base, resgates: { solicitado: 0 } }, agora)).toBe('resgates fora do contrato D1')
    expect(problemaDoPainel({ ...base, atualizado_em: 'ontem' }, agora)).toBe('atualizado_em não é uma data')
    expect(problemaDoPainel({ ...base, atualizado_em: '2026-10-25T17:55:00.000Z' }, agora)).toBe(
      'retrato de 2026-10-25T17:55:00.000Z: fora da janela de 2 min',
    )
    expect(problemaDoPainel({ ...base, atualizado_em: '2026-10-25T18:05:00.000Z' }, agora)).toBe(
      'retrato de 2026-10-25T18:05:00.000Z: fora da janela de 2 min',
    )
  })

  test('saída sem e-mail, nome completo, CPF nem chave do participante', async () => {
    const { resultado, chamadas } = await rodar()
    const criar = chamadas[0]
    const legivel = formatarRoteiroPainel(resultado)
    for (const saida of [legivel, JSON.stringify(resultado)]) {
      for (const valor of [valorDe(criar, '--email'), valorDe(criar, '--cpf'), valorDe(chamadas[2], '--chave')]) {
        expect(saida).not.toContain(valor ?? '-')
      }
    }
    expect(legivel).toContain('Roteiro painel · Painel, auditoria e alertas (S-08)')
    expect(legivel).toContain('Roteiro painel PASSOU.')
  })
})
