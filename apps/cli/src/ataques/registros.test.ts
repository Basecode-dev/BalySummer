import { setTimeout as esperar } from 'node:timers/promises'
import { describe, expect, test } from 'vitest'
import { criarIpConfiavel } from '@baly/core/adaptador'
import { entradaVazia } from '@baly/core/conta'
import { criarSinais } from '@baly/core/cripto'
import { criarConsumidorDeLimite, criarVerificadorDeSessao, falha, ok, servico } from '@baly/core/nucleo'
import type { Contexto, Dependencias, RegistroDeFalha } from '@baly/core/nucleo'
import { PalcoComEquipe } from './equipe.ts'
import type { Participante } from './palco.ts'
import { dependenciasObservadas, detalhesDosInesperados, RegistrosDoServico } from './registros.ts'
import type { Falhou } from './registros.ts'

/**
 * P-154: a evidência das fases que contam códigos traz, para todo código inesperado, o detalhe que o núcleo registrou
 * naquela resposta. Os testes usam o `servico()` e o contador do limite de verdade, com dublês só no banco, no Auth e
 * no Turnstile: o caminho do registro é o mesmo da CLI. Desde a classificação da frente A (P-154), a falha passageira
 * do banco (`57014`, `40P01`…) vira `tente_novamente` e fica registrada com o SQLSTATE, também no contador do limite.
 */

const EMISSOR = 'https://abcdefghij0123456789.supabase.co/auth/v1'
const CTX: Contexto = { ip: criarIpConfiavel('198.51.100.7'), user_agent: 'teste/1', aparelho: null }
const SINAIS = criarSinais(Buffer.alloc(32, 7).toString('base64'))

/** Cada pedido com a sua persona: o token `t-<n>` vira a conta `…-<n>` (o banco dublado decide por ela). */
const contaDoPedido = (n: number) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`
const token = (n: number) => `t-${String(n)}`
/** O contador de cada pedido (`teste:<HMAC da conta>`), para o banco dublado saber de qual pedido é o `rate_hit_srv`. */
const pedidoDoContador = new Map(
  Array.from({ length: 40 }, (_, i) => [SINAIS.chave('teste', contaDoPedido(i + 1)), i + 1] as const),
)

/**
 * As dependências dubladas, montadas como a `dependenciasPadrao`: o `falhou` da fábrica vale para o serviço e para o
 * contador do limite (o de verdade, com o banco dublado), que registra como `nucleo.limite`.
 */
function fabricaDublada(rpc: Dependencias['sql']['rpc'], extras: Partial<Dependencias> = {}) {
  return (falhou: Falhou): Dependencias => ({
    ...depsDublados(rpc, falhou),
    ...extras,
  })
}

function depsDublados(rpc: Dependencias['sql']['rpc'], falhou: Falhou): Dependencias {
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
    consumirLimite: criarConsumidorDeLimite(
      { rpc },
      () => SINAIS,
      (detalhe) => {
        falhou({ servico: 'nucleo.limite', etapa: 'limite', detalhe })
      },
    ),
    registrarAcesso: () => Promise.resolve(true),
    sql: { rpc },
    auth: () => {
      throw new Error('sem Auth no dublê')
    },
    dbUsuario: () => {
      throw new Error('sem dbUsuario no dublê')
    },
    falhou,
  }
}

/** Um serviço como o `resgate pedir`: um contador por conta e uma função SQL; o banco dublado decide pelo pedido. */
const pedido = servico({
  nome: 'teste.pedido',
  entrada: entradaVazia,
  erros: ['esgotado'],
  limite: (_dados, { sessao }) => [{ uso: 'teste', valor: sessao.user_id, maximo: 10, janela_s: 60 }],
  registrarAcesso: 'teste.pedido',
  executar: async (_dados, { sql }) => {
    const r = await sql.chamar('funcao_do_teste')
    return r.ok ? ok(null) : r
  },
})

/** Pedidos cujo contador cai: o 7 com falha passageira (deadlock), o 11 com erro interno do banco. */
const CONTADOR_CAI: ReadonlyMap<number, string> = new Map([
  [7, '40P01'],
  [11, 'XX000'],
])

/**
 * Pares dão certo; ímpares múltiplos de 3 caem no tempo do banco (`57014`, passageira); múltiplos de 5, numa função
 * que não existe (`42883`, defeito nosso); 7 e 11, no contador; o resto, no esgotado devolvido pela função.
 */
async function bancoDublado(funcao: string, args: Readonly<Record<string, unknown>>) {
  if (funcao === 'rate_hit_srv') {
    const n = pedidoDoContador.get(String(args.p_chave)) ?? 0
    await esperar((n * 3) % 4)
    const code = CONTADOR_CAI.get(n)
    const erro = { code, message: 'texto livre do banco' }
    return code === undefined ? { data: true, error: null } : { data: null, error: erro }
  }
  const n = Number(String(args.p_user_id).slice(-12))
  await esperar((n * 7) % 5)
  if (n % 2 === 0) return { data: n, error: null }
  if (n % 3 === 0)
    return { data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } }
  if (n % 5 === 0) return { data: null, error: { code: '42883', message: 'function does not exist' } }
  return { data: { ok: false, motivo: 'out_of_stock' }, error: null }
}

/** O que cada pedido do `bancoDublado` responde e registra, na ordem em que o núcleo registra. */
function esperadoPara(n: number): { readonly resposta: string; readonly registros: readonly string[] } {
  const contador = CONTADOR_CAI.get(n)
  if (contador !== undefined) {
    const recusa = contador === '40P01' ? 'tente_novamente' : 'erro_interno'
    return {
      resposta: recusa,
      registros: [
        `nucleo.limite · limite · rate_hit_srv: sqlstate ${contador}`,
        `núcleo · limite · consumirLimite → ${recusa}`,
        `teste.pedido · limite · ${recusa}`,
      ],
    }
  }
  if (n % 2 === 0) return { resposta: 'aceito', registros: [] }
  if (n % 3 === 0) return { resposta: 'tente_novamente', registros: ['teste.pedido · execucao · sqlstate 57014'] }
  if (n % 5 === 0) return { resposta: 'erro_interno', registros: ['teste.pedido · execucao · sqlstate 42883'] }
  return { resposta: 'esgotado', registros: [] }
}

const chave = (r: RegistroDeFalha) => `${r.servico} · ${r.etapa} · ${r.detalhe}`
const codigo = (r: { readonly ok: boolean; readonly erro?: string }) => (r.ok ? 'aceito' : (r.erro ?? '?'))

describe('RegistrosDoServico (P-154): o registro do núcleo preso à resposta da própria chamada', () => {
  test('30 chamadas simultâneas: cada resposta fica só com o que o serviço e o contador registraram nela', async () => {
    const registros = new RegistrosDoServico()
    const deps = dependenciasObservadas(registros, fabricaDublada(bancoDublado))
    const ns = Array.from({ length: 30 }, (_, i) => i + 1)
    const respostas = await Promise.all(
      ns.map((n) => registros.observar(() => pedido(deps, { entrada: {}, token: token(n), ctx: CTX }))),
    )
    for (const [i, r] of respostas.entries()) {
      const n = ns[i] ?? 0
      const { resposta, registros: esperados } = esperadoPara(n)
      expect({ n, resposta: codigo(r), registros: registros.de(r).map(chave) }).toEqual({
        n,
        resposta,
        registros: esperados,
      })
    }
    // 3, 9, 15, 21 e 27 (tempo do banco) e 7 (contador); 5 e 25 (função) e 11 (contador).
    expect(respostas.filter((r) => codigo(r) === 'tente_novamente')).toHaveLength(6)
    expect(respostas.filter((r) => codigo(r) === 'erro_interno')).toHaveLength(3)
  })

  test('o que é registrado fora de uma chamada observada não vai para resposta nenhuma', async () => {
    const registros = new RegistrosDoServico()
    const deps = dependenciasObservadas(registros, fabricaDublada(bancoDublado))
    const solta = await pedido(deps, { entrada: {}, token: token(3), ctx: CTX })
    const observada = await registros.observar(() => pedido(deps, { entrada: {}, token: token(2), ctx: CTX }))
    expect(codigo(solta)).toBe('tente_novamente')
    expect(registros.de(solta)).toEqual([])
    expect(registros.de(observada)).toEqual([])
  })
})

describe('dependenciasObservadas: o falhou na fábrica e as etapas da linha do serviço', () => {
  test('o rate_hit_srv que falha: a evidência traz o SQLSTATE que o contador registrou (frente A, P-154)', async () => {
    const registros = new RegistrosDoServico()
    const deps = dependenciasObservadas(registros, fabricaDublada(bancoDublado))
    const respostas = await Promise.all(
      [7, 11].map((n) => registros.observar(() => pedido(deps, { entrada: {}, token: token(n), ctx: CTX }))),
    )
    expect(respostas.map(codigo)).toEqual(['tente_novamente', 'erro_interno'])
    expect(detalhesDosInesperados(respostas, ['tente_novamente'], (r) => registros.de(r))).toBe(
      'detalhe do serviço nos 1 código(s) inesperado(s): ' +
        'erro_interno ← núcleo · limite · consumirLimite → erro_interno ×1; ' +
        'erro_interno ← nucleo.limite · limite · rate_hit_srv: sqlstate XX000 ×1; ' +
        'erro_interno ← teste.pedido · limite · erro_interno ×1',
    )
  })

  test('o limite que recusa sem registrar a causa (resposta fora do formato) aparece pela etapa', async () => {
    const registros = new RegistrosDoServico()
    const fabrica = fabricaDublada(bancoDublado, { consumirLimite: () => Promise.resolve(falha('erro_interno')) })
    const deps = dependenciasObservadas(registros, fabrica)
    const r = await registros.observar(() => pedido(deps, { entrada: {}, token: token(2), ctx: CTX }))
    expect(r).toEqual({ ok: false, erro: 'erro_interno' })
    expect(registros.de(r).map(chave)).toEqual([
      'núcleo · limite · consumirLimite → erro_interno',
      'teste.pedido · limite · erro_interno',
    ])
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
      [
        { registrarAcesso: () => Promise.resolve('sessao_encerrada' as const) },
        'núcleo · acesso · registrarAcesso teste.pedido → sessao_encerrada',
      ],
    ]
    const comTurnstile = servico({
      nome: 'teste.captcha',
      entrada: entradaVazia,
      turnstile: 'endereco',
      registrarAcesso: 'teste.pedido',
      executar: () => Promise.resolve(ok(null)),
    })
    for (const [extras, esperado] of recusas) {
      const deps = dependenciasObservadas(registros, fabricaDublada(bancoDublado, extras))
      const r = await registros.observar(() =>
        comTurnstile(deps, { entrada: { turnstile: 't' }, token: token(2), ctx: CTX }),
      )
      expect(registros.de(r).map(chave)).toEqual([esperado])
    }
  })

  test('a fábrica recebe o falhou dos registros: cada registro chega uma vez, também a quem a fábrica repassa', async () => {
    const vistos: RegistroDeFalha[] = []
    const registros = new RegistrosDoServico()
    const fabrica = (falhou: Falhou) =>
      fabricaDublada(bancoDublado)((r) => {
        vistos.push(r) // como o `falhou` da CLI com BALY_DEPURAR
        falhou(r)
      })
    const deps = dependenciasObservadas(registros, fabrica)
    const [porTempo, porContador] = await Promise.all(
      [3, 7].map((n) => registros.observar(() => pedido(deps, { entrada: {}, token: token(n), ctx: CTX }))),
    )
    expect(vistos.map(chave).sort()).toEqual([
      'nucleo.limite · limite · rate_hit_srv: sqlstate 40P01',
      'teste.pedido · execucao · sqlstate 57014',
      'teste.pedido · limite · tente_novamente',
    ])
    expect(registros.de(porTempo ?? {}).map(chave)).toEqual(['teste.pedido · execucao · sqlstate 57014'])
    expect(registros.de(porContador ?? {}).map(chave)).toEqual(esperadoPara(7).registros)
  })
})

describe('palco: as chamadas pelo palco saem com o detalhe na evidência', () => {
  /** O palco com as dependências dubladas no lugar das reais (o `preparar` liga as reais do mesmo jeito). */
  class PalcoDublado extends PalcoComEquipe {
    readonly #deps = dependenciasObservadas(this.registros, fabricaDublada(bancoDublado))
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
    const respostas = await Promise.all([1, 2, 3, 5, 9, 25].map((n) => palco.chamar(pedido)(participante(n))))
    expect(respostas.map(codigo)).toEqual([
      'esgotado',
      'aceito',
      'tente_novamente',
      'erro_interno',
      'tente_novamente',
      'erro_interno',
    ])
    // Na corrida, `tente_novamente` é recusa legítima: só o defeito nosso sai, com o SQLSTATE.
    expect(palco.inesperados(respostas, ['esgotado', 'tente_novamente'])).toBe(
      '; detalhe do serviço nos 2 código(s) inesperado(s): erro_interno ← teste.pedido · execucao · sqlstate 42883 ×2',
    )
    expect(palco.inesperados(respostas, ['esgotado'])).toBe(
      '; detalhe do serviço nos 4 código(s) inesperado(s): ' +
        'erro_interno ← teste.pedido · execucao · sqlstate 42883 ×2; ' +
        'tente_novamente ← teste.pedido · execucao · sqlstate 57014 ×2',
    )
    expect(palco.inesperados(respostas, ['esgotado', 'tente_novamente', 'erro_interno'])).toBe('')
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
