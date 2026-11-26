/**
 * Marco Civil, art. 15 (plano v3 §6, item 11; P-149): login, envio de cupom, endereço de entrega (S-09: o resgate
 * pedido foi desligado; o endereço do perfil é a ação do participante sobre o brinde), correção dos dados do cadastro
 * (S-11), os desfechos da entrega pela logística (S-12: reenviar e não entregue, no lugar da confirmação do resgate,
 * que saiu) e decisão **pelos serviços** gravam uma linha em `private.access_logs`. O pgTAP `021_marco_civil` prova a
 * função; aqui é o caminho do serviço, de ponta a ponta, no dev e na pilha local. `pnpm cli ataque acessos`.
 *
 * O registro é deduplicado por pessoa, IP e hora. Para cada ação ter a linha só dela, a ação roda com um IP sintético
 * novo; os passos que a preparam (a URL e a foto do cupom, abrir e ver na moderação) vão com o IP da persona. A
 * conferência usa a conexão do dono do banco, numa transação só de leitura, e olha só as linhas desta execução: a conta
 * de teste criada agora, o IP novo e a hora em que a ação começou. Esperado: uma linha, com a rota do serviço, o IP só
 * cifrado (e decifrável com a AAD da linha) e em HMAC, o HMAC do navegador e nenhum dado pessoal em claro.
 */
import { randomUUID } from 'node:crypto'
import { criarIpConfiavel } from '@baly/core/adaptador'
import { conta } from '@baly/core/conta'
import { enviarCupom } from '@baly/core/cupom'
import { gerarChave } from '@baly/core/nfce/sintetico'
import { criarHashesDoContexto } from '@baly/core/nucleo'
import type { HashesDoContexto } from '@baly/core/nucleo'
import { conferencia, logistica } from '@baly/core/resgate'
import { ErroDeUso } from '../saida.ts'
import { TOKEN_DE_TESTE_TURNSTILE } from './alvo.ts'
import { erroDe, resultado } from './equipe.ts'
import { PalcoDaModeracao } from './moderacao.ts'
import type { CenarioNoPalco, FaseComPalco, Limpeza, Participante } from './palco.ts'
import { ipSintetico, SKU_DE_TESTE } from './personas.ts'
import type { ResultadoDoCenario } from './tipos.ts'

/** S-16: o link de rastreio que vai com o código (o domínio dos Correios, com o código na consulta). */
const linkDe = (codigo: string) => `https://rastreamento.correios.com.br/app/index.php?objeto=${codigo}`

const FAIXA = 30
/** O formato que a `log_access_srv` exige no `ip_enc` (cifra versionada, nunca o IP). */
const CIFRA = /^v[1-9][0-9]*:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/

/** Uma linha de `private.access_logs`, como a conferência a lê. */
export interface LinhaDeAcesso {
  readonly rota: string | null
  readonly ip_enc: string
  readonly ip_hash: string | null
  readonly user_agent_hash: string | null
  /** A linha inteira como texto (`to_jsonb`), para conferir que nada sai em claro em coluna nenhuma. */
  readonly bruta: string
}

export interface AcaoEsperada {
  readonly rota: string
  readonly ip: string
  readonly ipHash: string
  readonly uaHash: string | null
  /** O que não pode aparecer em claro na linha, pelo nome que vai na evidência (o valor nunca vai). */
  readonly emClaro: Readonly<Record<string, string>>
  /** Abre o `ip_enc` com a AAD da linha (`access_logs.ip_enc:<user_id>`); `null` se não abrir. */
  readonly decifrar: (ipEnc: string) => string | null
}

interface Resposta {
  readonly ok: boolean
  readonly erro?: string
}

const contar = (n: number, um: string, varios: string) => `${String(n)} ${n === 1 ? um : varios}`

function emLista(nomes: readonly string[]): string {
  if (nomes.length <= 1) return nomes.join('')
  return `${nomes.slice(0, -1).join(', ')} nem ${nomes.at(-1) ?? ''}`
}

/** As respostas da ação e as linhas dela: exatamente uma, completa e sem dado pessoal em claro. */
export function avaliarLinhaDeAcesso(
  respostas: readonly Resposta[],
  linhas: readonly LinhaDeAcesso[],
  esperado: AcaoEsperada,
): ResultadoDoCenario {
  const recusada = respostas.find((r) => !r.ok)
  if (respostas.length === 0 || recusada !== undefined) {
    return resultado(false, `a ação não foi aceita (${recusada?.erro ?? 'sem resposta'}): o registro não foi provado`)
  }
  const acoes = contar(respostas.length, 'ação aceita', 'ações aceitas')
  const [linha] = linhas
  if (linha === undefined || linhas.length !== 1) {
    return resultado(false, `${acoes}, mas ${contar(linhas.length, 'linha', 'linhas')} na hora (esperada 1)`)
  }
  if (linha.rota !== esperado.rota) return resultado(false, `rota ${linha.rota ?? 'vazia'}, esperada ${esperado.rota}`)
  const bruta = linha.bruta.toLowerCase()
  for (const [nome, valor] of Object.entries(esperado.emClaro)) {
    if (valor !== '' && bruta.includes(valor.toLowerCase())) return resultado(false, `a linha traz ${nome} em claro`)
  }
  if (!CIFRA.test(linha.ip_enc)) return resultado(false, 'o ip_enc não tem o formato da cifra (v1:…)')
  if (esperado.decifrar(linha.ip_enc) !== esperado.ip) {
    return resultado(false, 'o ip_enc não abre com a AAD da linha no IP da ação')
  }
  if (linha.ip_hash !== esperado.ipHash) return resultado(false, 'o ip_hash não é o HMAC do IP da ação')
  if (linha.user_agent_hash !== esperado.uaHash) {
    return resultado(false, 'o user_agent_hash não é o HMAC do navegador da ação')
  }
  return resultado(
    true,
    `${acoes}, 1 linha na hora: rota ${linha.rota}; IP só cifrado (abre com a AAD da linha) e em HMAC; ` +
      `HMAC do navegador; sem ${emLista(Object.keys(esperado.emClaro))} em claro`,
  )
}

export class PalcoDosAcessos extends PalcoDaModeracao {
  readonly premios: number[] = []
  #hashes: HashesDoContexto | null = null

  /** Os HMACs do contexto com a mesma chave dos serviços (`SIGNALS_HMAC_KEY` das dependências do palco). */
  get hashes(): HashesDoContexto {
    const sinais = this.deps.sinais
    if (sinais === undefined) throw new ErroDeUso('As dependências não trazem a chave dos sinais.')
    this.#hashes ??= criarHashesDoContexto(sinais)
    return this.#hashes
  }

  /** A persona com um IP sintético novo: a ação é a primeira da hora neste IP, e a linha é só dela. */
  comIpNovo(p: Participante): Participante {
    return { ...p, ctx: { ...p.ctx, ip: criarIpConfiavel(ipSintetico()) } }
  }

  /** A hora cheia do banco (a mesma conta da `log_access_srv`), lida antes da ação. */
  async horaDoBanco(): Promise<Date> {
    const [linha] = await this.noBanco((sql) =>
      sql.begin('read only', async (tx) => [
        ...(await tx<{ hora: Date }[]>`
          select date_bin(interval '1 hour', now(), timestamptz '2000-01-01 00:00:00+00') as hora`),
      ]),
    )
    if (linha === undefined) throw new ErroDeUso('O banco não devolveu a hora.')
    return linha.hora
  }

  /** As linhas da persona naquele IP desde a hora da ação: só o que esta execução gravou. Transação só de leitura. */
  linhasDe(p: Participante, desde: Date): Promise<LinhaDeAcesso[]> {
    const ipHash = this.hashes.ip(p.ctx.ip)
    return this.noBanco((sql) =>
      sql.begin('read only', async (tx) => [
        ...(await tx<LinhaDeAcesso[]>`
          select l.rota, l.ip_enc, l.ip_hash, l.user_agent_hash, to_jsonb(l)::text as bruta
            from private.access_logs l
           where l.user_id = ${p.uid} and l.ip_hash = ${ipHash} and l.hora >= ${desde}
           order by l.id`),
      ]),
    )
  }

  /** O que a linha da ação precisa ter. A decifração do IP fica aqui dentro: o IP nunca vai para a evidência. */
  esperado(p: Participante, rota: string): AcaoEsperada {
    const cripto = this.deps.cripto?.()
    if (cripto === undefined) throw new ErroDeUso('As dependências não trazem a cifra.')
    return {
      rota,
      ip: p.ctx.ip,
      ipHash: this.hashes.ip(p.ctx.ip),
      uaHash: p.ctx.user_agent === '' ? null : this.hashes.userAgent(p.ctx.user_agent),
      emClaro: { IP: p.ctx.ip, 'e-mail': this.emailDe(p), navegador: p.ctx.user_agent },
      decifrar: (ipEnc) => {
        try {
          return cripto.decifrar(ipEnc, `access_logs.ip_enc:${p.uid}`)
        } catch {
          return null
        }
      },
    }
  }

  /**
   * Lê a hora, roda a ação e confere as linhas dela. `emClaro`: o que a própria ação mandou e também não pode aparecer
   * na linha (pelo nome que vai na evidência; o valor nunca vai).
   */
  async conferir(
    p: Participante,
    rota: string,
    acao: () => Promise<readonly Resposta[]>,
    emClaro: Readonly<Record<string, string>> = {},
  ): Promise<ResultadoDoCenario> {
    const desde = await this.horaDoBanco()
    const respostas = await acao()
    const esperado = this.esperado(p, rota)
    return avaliarLinhaDeAcesso(respostas, await this.linhasDe(p, desde), {
      ...esperado,
      emClaro: { ...esperado.emClaro, ...emClaro },
    })
  }

  /**
   * S-12: um brinde de `p` já enviado, pelos serviços: endereço e celular no perfil → concessão (nasce `solicitado`) →
   * conferência pelo auditor (abre e confirma) → separado → enviado. Devolve o id, ou o passo que recusou.
   */
  async brindeEnviado(p: Participante, rastreio: string): Promise<number | string> {
    for (const r of [await this.definirEndereco(p), await this.definirCelular(p)]) {
      if (!r.ok) return `perfil → ${r.erro}`
    }
    const premio = await this.criarPremio(FAIXA, 5)
    this.premios.push(premio)
    const id = await this.concederBrinde(p, premio)
    const aud = this.membro('aud')
    const log = this.membro('log')
    const passos: [string, () => Promise<Resposta>][] = [
      ['conferencia ver', () => this.chamar(conferencia.ver)(aud, { id })],
      ['conferencia confirmar', () => this.chamar(conferencia.confirmar)(aud, { id })],
      ['logistica avancar (separado)', () => this.chamar(logistica.avancar)(log, { id })],
      // S-16: enviar à casa pede o código e o link da transportadora.
      [
        'logistica avancar (enviado)',
        () => this.chamar(logistica.avancar)(log, { id, rastreio, rastreio_url: linkDe(rastreio) }),
      ],
    ]
    for (const [nome, passo] of passos) {
      const r = await passo()
      if (!r.ok) return `${nome} → ${r.erro ?? '?'}`
    }
    return id
  }

  /** Encerra no Auth a sessão que o `conta entrar` abriu (o token nunca sai daqui). */
  async encerrar(p: Participante, token: string): Promise<void> {
    await this.deps.auth(p.ctx.ip).admin.signOut(token, 'local')
  }

  override async desmontar(): Promise<Limpeza> {
    for (const id of this.premios) await this.desativarPremio(id).catch(() => undefined)
    return super.desmontar()
  }
}

const login: CenarioNoPalco<PalcoDosAcessos> = {
  id: 'MARCO-CIVIL-login',
  ataque:
    'Entrar pelo serviço (`conta entrar`) duas vezes, do mesmo IP e na mesma hora, sem deixar a linha (ou com duas)',
  async executar(palco) {
    const p = palco.comIpNovo(palco.participante('p'))
    const entrada = { turnstile: TOKEN_DE_TESTE_TURNSTILE, email: palco.emailDe(p), senha: palco.senhaDe(p) }
    return palco.conferir(p, 'conta.entrar', async () => {
      const respostas: Resposta[] = []
      for (let i = 0; i < 2; i++) {
        const r = await palco.registros.observar(() => conta.entrar(palco.deps, { entrada, ctx: p.ctx }))
        if (r.ok) await palco.encerrar(p, r.dados.sessao.access_token)
        respostas.push(r)
      }
      return respostas
    })
  },
}

const envio: CenarioNoPalco<PalcoDosAcessos> = {
  id: 'MARCO-CIVIL-envio-de-cupom',
  ataque: 'Enviar um cupom pelo serviço (`cupom enviar`) sem deixar a linha do Marco Civil',
  async executar(palco) {
    const dono = palco.participante('p')
    const foto = await palco.fotoPronta(dono)
    const p = palco.comIpNovo(dono)
    const entrada = { chave: gerarChave(), fotos: [foto], itens: [{ sku: SKU_DE_TESTE, qtd: 1 }], idem: randomUUID() }
    return palco.conferir(p, 'cupom.enviar', async () => [await palco.chamar(enviarCupom)(p, entrada)])
  },
}

const endereco: CenarioNoPalco<PalcoDosAcessos> = {
  id: 'MARCO-CIVIL-endereco',
  ataque: 'Gravar o endereço de entrega pelo serviço (`conta endereco definir`) sem deixar a linha do Marco Civil',
  async executar(palco) {
    const p = palco.comIpNovo(palco.participante('p'))
    return palco.conferir(p, 'conta.definirEndereco', async () => [await palco.definirEndereco(p)])
  },
}

/** A correção sintética do cadastro (S-11): nome com a marca de teste, 18+ e celular de DDD 11 (nenhum SMS sai). */
const DADOS_SINTETICOS = { nome: 'Teste Ataque Dados', nascimento: '1990-01-16', celular: '11900000001' } as const

const dados: CenarioNoPalco<PalcoDosAcessos> = {
  id: 'MARCO-CIVIL-dados',
  ataque: 'Corrigir nome, nascimento e celular pelo serviço (`conta dados`) sem deixar a linha do Marco Civil',
  async executar(palco) {
    const p = palco.comIpNovo(palco.participante('p'))
    const entrada = { turnstile: TOKEN_DE_TESTE_TURNSTILE, ...DADOS_SINTETICOS, senha: palco.senhaDe(p) }
    return palco.conferir(p, 'conta.alterarDados', async () => [await palco.chamar(conta.alterarDados)(p, entrada)], {
      nome: DADOS_SINTETICOS.nome,
      celular: DADOS_SINTETICOS.celular,
      'data de nascimento': DADOS_SINTETICOS.nascimento,
    })
  },
}

const desfechos: CenarioNoPalco<PalcoDosAcessos> = {
  id: 'MARCO-CIVIL-desfechos-da-entrega',
  ataque:
    'Reenviar e depois encerrar como não entregue um brinde enviado, pelos serviços (`logistica reenviar` e ' +
    '`logistica nao-entregue`, S-12), sem deixar a linha do Marco Civil de cada ação',
  async executar(palco) {
    const rastreio = (n: number) => `RT${palco.execucao.toUpperCase()}${String(n)}BR`
    const brinde = await palco.brindeEnviado(palco.participante('p'), rastreio(1))
    if (typeof brinde === 'string') return resultado(false, `${brinde}: o brinde não chegou a enviado`)
    const log = palco.membro('log')
    const noReenvio = palco.comIpNovo(log)
    const reenvio = await palco.conferir(noReenvio, 'logistica.reenviar', async () => [
      await palco.chamar(logistica.reenviar)(noReenvio, { id: brinde }),
    ])
    // Enviado de novo com o IP da persona: a linha de cada desfecho é só dele.
    const deNovo = await palco.chamar(logistica.avancar)(log, {
      id: brinde,
      rastreio: rastreio(2),
      rastreio_url: linkDe(rastreio(2)),
    })
    if (!deNovo.ok) {
      return resultado(false, `reenviar: ${reenvio.evidencia}; enviar de novo → ${deNovo.erro}: o fim não foi tentado`)
    }
    const noFim = palco.comIpNovo(log)
    const fim = await palco.conferir(noFim, 'logistica.naoEntregue', async () => [
      await palco.chamar(logistica.naoEntregue)(noFim, { id: brinde }),
    ])
    return resultado(
      reenvio.bloqueado && fim.bloqueado,
      `reenviar: ${reenvio.evidencia} · não entregue: ${fim.evidencia}`,
    )
  },
}

const decisao: CenarioNoPalco<PalcoDosAcessos> = {
  id: 'MARCO-CIVIL-decisao',
  ataque: 'Aprovar um cupom pelo serviço (`moderacao decidir`) sem deixar a linha do Marco Civil',
  async executar(palco) {
    const aud = palco.membro('aud')
    const id = palco.cupomDe('dono')
    const abrir = await palco.abrir(aud, 'dono')
    const ver = await palco.chamar(palco.mod.ver)(aud, { id })
    const fotoId = ver.ok ? ver.dados.fotos[0]?.foto_id : undefined
    if (!abrir.ok || fotoId === undefined) {
      return resultado(false, `abrir → ${erroDe(abrir)}; ver → ${erroDe(ver)}: a decisão não foi tentada`)
    }
    const foto = await palco.chamar(palco.mod.foto)(aud, { id, foto_id: fotoId })
    if (!foto.ok) return resultado(false, `foto → ${foto.erro}: a decisão não foi tentada`)
    const a = palco.comIpNovo(aud)
    const entrada = { id, decisao: 'aprovar', pagina: 'confere' }
    return palco.conferir(a, 'moderacao.decidir', async () => [await palco.chamar(palco.mod.decidir)(a, entrada)])
  },
}

export const faseAcessos: FaseComPalco<PalcoDosAcessos> = {
  criar: (ctx) => new PalcoDosAcessos(ctx),
  async preparar(palco) {
    await palco.preparar(['p', 'dono'])
    palco.cupons.set('dono', await palco.enviar(palco.participante('dono'), [{ sku: SKU_DE_TESTE, qtd: 1 }]))
    await palco.creditar([palco.participante('p')], FAIXA)
    await palco.adicionarMembro('aud', 'auditor')
    await palco.adicionarMembro('log', 'logistica')
  },
  cenarios: [login, envio, endereco, dados, desfechos, decisao],
  desmontar: (palco) => palco.desmontar(),
}
