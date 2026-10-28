import { setTimeout as esperar } from 'node:timers/promises'
import { describe, expect, test } from 'vitest'
import { criarIpConfiavel } from '@baly/core/adaptador'
import { entradaVazia } from '@baly/core/conta'
import { criarVerificadorDeSessao, falha, ok, servico } from '@baly/core/nucleo'
import type { Contexto, Dependencias, RegistroDeFalha } from '@baly/core/nucleo'
import { PalcoComEquipe } from './equipe.ts'
import type { Participante } from './palco.ts'
import { dependenciasObservadas, detalhesDosInesperados, RegistrosDoServico } from './registros.ts'

/**
 * P-154: a evidência das fases que contam códigos traz, para todo código inesperado, o detalhe que o `servico()` do
 * núcleo registrou naquela resposta. Os testes usam o `servico()` de verdade, com dublês só nas dependências (banco,
 * Auth, Turnstile): o caminho do registro é o mesmo da CLI.
 */

const EMISSOR = 'https://abcdefghij0123456789.supabase.co/auth/v1'
const CTX: Contexto = { ip: criarIpConfiavel('198.51.100.7'), user_agent: 'teste/1', aparelho: null }

/** Cada pedido com a sua persona: o token `t-<n>` vira a conta `…-<n>` (o banco dublado decide por ela). */
const contaDoPedido = (n: number) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`
const token = (n: number) => `t-${String(n)}`

function depsDublados(rpc: Dependencias['sql']['rpc'], extras: Partial<Dependencias> = {}): Dependencias {
  const getClaims = (jwt: string) => {
    const claims = {
      iss: EMISSOR,
      sub: contaDoPedido(Number(jwt.slice(2))),
      session_id: 'bbbbbbbb-0000-4000-8000-000000000002',
      role: 'authenticated',
      aal: 'aal1',
      amr: [{ method: 'password', timestamp: Math.floor(Date.now() / 1000) }],
    }
    return Promise.resolve({ data: { claims }, error: null })
  }
  return {
    verificarSessao: criarVerificadorDeSessao({ getClaims }, { emissor: EMISSOR }),
    turnstile: () => Promise.resolve(ok(null)),
    conferirPapel: () => Promise.resolve(ok(null)),
    consumirLimite: () => Promise.resolve(ok(null)),
    registrarAcesso: () => Promise.resolve(true),
    sql: { rpc },
    auth: () => {
      throw new Error('sem Auth no dublê')
    },
    dbUsuario: () => {
      throw new Error('sem dbUsuario no dublê')
    },
    ...extras,
  }
}

/** Um serviço como o `resgate pedir`: chama uma função SQL; o banco dublado decide pelo número do pedido. */
const pedido = servico({
  nome: 'teste.pedido',
  entrada: entradaVazia,
  erros: ['esgotado'],
  limite: () => [{ uso: 'teste', valor: 'x', maximo: 10, janela_s: 60 }],
  registrarAcesso: 'teste.pedido',
  executar: async (_dados, { sql }) => {
    const r = await sql.chamar('funcao_do_teste')
    return r.ok ? ok(null) : r
  },
})

/** Pares dão certo; múltiplos de 3 caem no tempo do banco (57014); o resto, no esgotado devolvido pela função. */
async function bancoDublado(_funcao: string, args: Readonly<Record<string, unknown>>) {
  const n = Number(String(args.p_user_id).slice(-12))
  await esperar((n * 7) % 5)
  if (n % 2 === 0) return { data: n, error: null }
  if (n % 3 === 0)
    return { data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } }
  return { data: { ok: false, motivo: 'out_of_stock' }, error: null }
}

const chave = (r: RegistroDeFalha) => `${r.servico} · ${r.etapa} · ${r.detalhe}`

describe('RegistrosDoServico (P-154): o registro do servico() preso à resposta da própria chamada', () => {
  test('30 chamadas simultâneas: cada resposta fica só com o que o serviço registrou nela', async () => {
    const registros = new RegistrosDoServico()
    const deps = dependenciasObservadas(depsDublados(bancoDublado), registros)
    const ns = Array.from({ length: 30 }, (_, i) => i + 1)
    const respostas = await Promise.all(
      ns.map((n) => registros.observar(() => pedido(deps, { entrada: {}, token: token(n), ctx: CTX }))),
    )
    for (const [i, r] of respostas.entries()) {
      const n = ns[i] ?? 0
      const esperado = n % 2 !== 0 && n % 3 === 0 ? ['teste.pedido · execucao · sqlstate 57014'] : []
      expect({ n, registros: registros.de(r).map(chave) }).toEqual({ n, registros: esperado })
    }
    expect(respostas.filter((r) => !r.ok && r.erro === 'erro_interno')).toHaveLength(5)
  })

  test('o que é registrado fora de uma chamada observada não vai para resposta nenhuma', async () => {
    const registros = new RegistrosDoServico()
    const deps = dependenciasObservadas(depsDublados(bancoDublado), registros)
    const solta = await pedido(deps, { entrada: {}, token: token(3), ctx: CTX })
    const observada = await registros.observar(() => pedido(deps, { entrada: {}, token: token(2), ctx: CTX }))
    expect(registros.de(solta)).toEqual([])
    expect(registros.de(observada)).toEqual([])
  })
})

describe('dependenciasObservadas: as etapas da linha do serviço que recusam sem chamar o falhou', () => {
  test('o limite que cai com erro_interno (erro do rate_hit_srv) aparece com a etapa', async () => {
    const registros = new RegistrosDoServico()
    const base = depsDublados(bancoDublado, { consumirLimite: () => Promise.resolve(falha('erro_interno')) })
    const deps = dependenciasObservadas(base, registros)
    const r = await registros.observar(() => pedido(deps, { entrada: {}, token: token(2), ctx: CTX }))
    expect(r).toEqual({ ok: false, erro: 'erro_interno' })
    expect(registros.de(r).map(chave)).toEqual(['núcleo · limite · consumirLimite → erro_interno'])
  })

  test('Turnstile, sessão e registro de acesso que recusam também ficam com a etapa', async () => {
    const registros = new RegistrosDoServico()
    const recusas: readonly [Partial<Dependencias>, string][] = [
      [
        { turnstile: () => Promise.resolve(falha('servico_pausado')) },
        'núcleo · turnstile · turnstile → servico_pausado',
      ],
      [
        { verificarSessao: () => Promise.resolve(falha('sessao_encerrada')) },
        'núcleo · sessao · verificarSessao → sessao_encerrada',
      ],
      [{ registrarAcesso: () => Promise.resolve(false) }, 'núcleo · acesso · registrarAcesso teste.pedido → falhou'],
    ]
    const comTurnstile = servico({
      nome: 'teste.captcha',
      entrada: entradaVazia,
      turnstile: 'resgate',
      registrarAcesso: 'teste.pedido',
      executar: () => Promise.resolve(ok(null)),
    })
    for (const [extras, esperado] of recusas) {
      const deps = dependenciasObservadas(depsDublados(bancoDublado, extras), registros)
      const r = await registros.observar(() =>
        comTurnstile(deps, { entrada: { turnstile: 't' }, token: token(2), ctx: CTX }),
      )
      expect(registros.de(r).map(chave)).toEqual([esperado])
    }
  })

  test('mantém o falhou que já existia (o da CLI com BALY_DEPURAR)', async () => {
    const vistos: RegistroDeFalha[] = []
    const registros = new RegistrosDoServico()
    const deps = dependenciasObservadas(depsDublados(bancoDublado, { falhou: (r) => vistos.push(r) }), registros)
    const r = await registros.observar(() => pedido(deps, { entrada: {}, token: token(3), ctx: CTX }))
    expect(vistos.map(chave)).toEqual(['teste.pedido · execucao · sqlstate 57014'])
    expect(registros.de(r).map(chave)).toEqual(['teste.pedido · execucao · sqlstate 57014'])
  })
})

describe('palco: as chamadas pelo palco saem com o detalhe na evidência', () => {
  /** O palco com as dependências dubladas no lugar das reais (o `preparar` liga as reais do mesmo jeito). */
  class PalcoDublado extends PalcoComEquipe {
    readonly #deps = dependenciasObservadas(depsDublados(bancoDublado), this.registros)
    override get deps(): Dependencias {
      return this.#deps
    }
  }
  const participante = (n: number): Participante => ({
    rotulo: `p${String(n)}`,
    uid: contaDoPedido(n),
    sid: 'bbbbbbbb-0000-4000-8000-000000000002',
    token: token(n),
    ctx: CTX,
  })

  test('palco.chamar em paralelo: só os inesperados, com o detalhe registrado em cada um', async () => {
    const palco = new PalcoDublado({ raiz: '.', env: {} })
    const respostas = await Promise.all([1, 2, 3, 5, 9].map((n) => palco.chamar(pedido)(participante(n))))
    expect(respostas.map((r) => (r.ok ? 'aceito' : r.erro))).toEqual([
      'esgotado',
      'aceito',
      'erro_interno',
      'esgotado',
      'erro_interno',
    ])
    expect(palco.inesperados(respostas, ['esgotado'])).toBe(
      '; detalhe do serviço nos 2 código(s) inesperado(s): erro_interno ← teste.pedido · execucao · sqlstate 57014 ×2',
    )
    expect(palco.inesperados(respostas, ['esgotado', 'erro_interno'])).toBe('')
  })
})

describe('detalhesDosInesperados: o texto da evidência', () => {
  const reg = (detalhe: string, etapa: RegistroDeFalha['etapa'] = 'execucao'): RegistroDeFalha => ({
    servico: 'resgate.pedir',
    etapa,
    detalhe,
  })

  test('para cada código inesperado, os 3 detalhes mais frequentes com a contagem, e os sem registro à parte', () => {
    const presos = new Map<object, readonly RegistroDeFalha[]>()
    const resposta = (erro: string | null, ...registros: RegistroDeFalha[]) => {
      const r = erro === null ? { ok: true } : { ok: false, erro }
      presos.set(r, registros)
      return r
    }
    const respostas = [
      resposta(null),
      resposta('esgotado'),
      resposta('esgotado'),
      resposta('erro_interno', reg('sqlstate 57014')),
      resposta('erro_interno', reg('sqlstate 57014'), reg('sqlstate 57014')),
      resposta('erro_interno', reg('sqlstate 40P01')),
      resposta('erro_interno', reg('getUserById: 500 unexpected_failure')),
      resposta('erro_interno', reg('motivo sem mapa: novo_motivo')),
      resposta('erro_interno'),
      resposta('sem_permissao'),
    ]
    expect(detalhesDosInesperados(respostas, ['esgotado'], (r) => presos.get(r) ?? [])).toBe(
      'detalhe do serviço nos 7 código(s) inesperado(s): ' +
        'erro_interno ← resgate.pedir · execucao · sqlstate 57014 ×2; ' +
        'erro_interno ← resgate.pedir · execucao · getUserById: 500 unexpected_failure ×1; ' +
        'erro_interno ← resgate.pedir · execucao · motivo sem mapa: novo_motivo ×1; +1 outro(s); ' +
        'erro_interno: sem registro ×1; sem_permissao: sem registro ×1',
    )
  })

  test('sem código inesperado: nada a acrescentar', () => {
    const respostas = [{ ok: true }, { ok: false, erro: 'esgotado' }]
    expect(detalhesDosInesperados(respostas, ['esgotado'], () => [reg('sqlstate 57014')])).toBe('')
  })

  test('detalhe comprido é cortado (a evidência vai para o log do CI)', () => {
    const r = { ok: false, erro: 'erro_interno' }
    const texto = detalhesDosInesperados([r], [], () => [reg('x'.repeat(300))])
    expect(texto).not.toContain('x'.repeat(120))
    expect(texto).toContain(`${'x'.repeat(119)}…`)
  })
})
