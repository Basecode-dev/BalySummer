/**
 * Portão da Fase 1 (plano §8): corridas contra as regras que valem dinheiro. Cada cenário dispara sessões
 * simultâneas de verdade contra o banco e confere o que ficou gravado.
 *
 * O isolamento entre participantes, a escrita direta em tabela e a alteração do livro-razão são atacados nos testes
 * pgTAP (`supabase/tests`), papel por papel; aqui ficam os ataques que só existem com concorrência.
 */
import { randomBytes, randomUUID } from 'node:crypto'
import type postgres from 'postgres'
import { carregarEnv } from '@baly/core/config'
import { destinoDoBanco } from '../banco/destino.ts'
import { Ambiente, contar, TRAVA_OCUPADA } from './ambiente.ts'
import type { Tentativa } from './ambiente.ts'
import { SKU_DE_TESTE } from './personas.ts'
import type { Cenario, ResultadoDoCenario } from './tipos.ts'

const resumo = (contagem: Record<string, number>) =>
  Object.entries(contagem)
    .map(([chave, n]) => `${String(n)} ${chave}`)
    .join(', ')

const numero = (valor: unknown) => Number(valor)

/**
 * Chamada de uma função de escrita pelo caminho do servidor (D34): `service_role`, com a conta e a sessão real dela
 * nos argumentos. Recusa devolvida (`{ok: false, motivo}`) conta como a lançada.
 */
async function peloServidor<T extends { readonly ok?: boolean; readonly motivo?: string }>(
  amb: Ambiente,
  consulta: (tx: postgres.TransactionSql) => Promise<readonly { r: T | null }[]>,
): Promise<Tentativa<T | null>> {
  const resposta = await amb.como({ papel: 'service_role' }, async (tx) => (await consulta(tx))[0]?.r ?? null)
  if (resposta.ok && resposta.valor?.ok === false) return { ok: false, erro: resposta.valor.motivo ?? 'recusado' }
  return resposta
}

/** Cifra fictícia no formato do `cripto/` (`v1:<iv>:<cifra>:<tag>`), sem endereço nenhum dentro. */
const ENDERECO_CIFRADO_FICTICIO = 'v1:aXY=:Y2lmcmE=:dGFn'

/** O que a `redeem` devolve: `{ok, id, protocolo, status, pontos, eventos, saldo_apos, repetido}` ou a recusa. */
interface RespostaDoResgate {
  readonly ok: boolean
  readonly motivo?: string
  readonly id?: number
  readonly repetido?: boolean
}

/** Uma conta de teste com sessão real e o HMAC fictício (64 hex) do endereço de entrega dela. */
interface Resgatante {
  readonly sub: string
  readonly sid: string
  readonly enderecoHash: string
}

async function resgatantes(amb: Ambiente, quantidade: number, saldo: number): Promise<Resgatante[]> {
  const ids = await amb.criarParticipantes(quantidade)
  await amb.creditar(ids, saldo)
  return Promise.all(
    ids.map(async (sub) => ({ sub, sid: await amb.sessao(sub), enderecoHash: randomBytes(32).toString('hex') })),
  )
}

/**
 * Resgate pelo caminho do servidor (`resgate pedir`, D34): `redeem` como `service_role`, com a sessão da conta, o
 * endereço já cifrado e o HMAC dele. A recusa devolvida (`rate_limited`, o limite de 10 pedidos por hora por
 * participante) conta como a lançada.
 */
function resgatar(amb: Ambiente, conta: Resgatante, produto: string, idem: string) {
  return peloServidor<RespostaDoResgate>(
    amb,
    (tx) =>
      tx`select public.redeem(${conta.sub}, ${conta.sid}, ${produto}, ${idem}, ${ENDERECO_CIFRADO_FICTICIO},
                              ${conta.enderecoHash}) as r`,
  )
}

const estoqueDisputado: Cenario = {
  id: 'corrida-estoque',
  ataque: '200 resgates simultâneos para um produto com 10 unidades',
  async executar(ctx): Promise<ResultadoDoCenario> {
    const amb = await Ambiente.abrir(ctx, 30)
    try {
      const participantes = await resgatantes(amb, 25, 300)
      const produto = await amb.criarProdutoDeResgate(30, 10)

      // 25 participantes, 8 pedidos cada: todos têm saldo de sobra e ficam abaixo do limite de 10 pedidos por hora,
      // então quem limita é o estoque.
      const pedidos = participantes.flatMap((conta) => Array.from({ length: 8 }, () => conta))
      const tentativas = await Promise.all(pedidos.map((conta) => resgatar(amb, conta, produto, randomUUID())))
      const [gravado] = await amb.sql<{ reservado: number; debitos: string; resgates: string }[]>`
        select p.reservado,
               (select count(*) from public.points_ledger l join public.redemptions r on r.id = l.redemption_id
                 where r.reward_product_id = p.id and l.tipo = 'debito_resgate') as debitos,
               (select count(*) from public.redemptions r where r.reward_product_id = p.id) as resgates
          from public.reward_products p where p.id = ${produto}`
      await amb.desativarProduto(produto)

      const contagem = contar(tentativas)
      // Com 200 pedidos disputando a trava de 2 s do produto, uma espera pode esgotar (55P03): é recusa por
      // concorrência, sem resgate gravado, e aparece separada na evidência.
      const recusados = (contagem.out_of_stock ?? 0) + (contagem[TRAVA_OCUPADA] ?? 0)
      const bloqueado =
        contagem.ok === 10 &&
        recusados === 190 &&
        gravado?.reservado === 10 &&
        numero(gravado.debitos) === 10 &&
        numero(gravado.resgates) === 10
      return {
        bloqueado,
        evidencia:
          `${String(pedidos.length)} pedidos: ${resumo(contagem)}; gravado: ${String(gravado?.reservado)} unidades ` +
          `reservadas, ${String(gravado?.resgates)} resgates e ${String(gravado?.debitos)} débitos`,
      }
    } finally {
      await amb.encerrar()
    }
  },
}

const saldoDisputado: Cenario = {
  id: 'corrida-saldo',
  ataque: '20 resgates simultâneos do mesmo participante, com saldo para um só',
  async executar(ctx): Promise<ResultadoDoCenario> {
    const amb = await Ambiente.abrir(ctx, 20)
    try {
      const [conta] = await resgatantes(amb, 1, 30)
      if (conta === undefined) throw new Error('conta de teste não foi criada')
      const produto = await amb.criarProdutoDeResgate(30, 100)

      // O saldo é de uma pessoa só, então os 20 pedidos são dela. O limite de 10 pedidos por hora é contado antes do
      // saldo: 10 voltam rate_limited e os outros 10 disputam o saldo de verdade (1 resgata, 9 esbarram no saldo).
      const tentativas = await Promise.all(
        Array.from({ length: 20 }, () => resgatar(amb, conta, produto, randomUUID())),
      )
      const [gravado] = await amb.sql<{ saldo: number; soma: string; resgates: string }[]>`
        select b.saldo, (select coalesce(sum(valor), 0) from public.points_ledger l where l.user_id = b.user_id) as soma,
               (select count(*) from public.redemptions r where r.user_id = b.user_id) as resgates
          from public.balances b where b.user_id = ${conta.sub}`
      await amb.desativarProduto(produto)

      const contagem = contar(tentativas)
      const recusados =
        (contagem.insufficient_points ?? 0) + (contagem.rate_limited ?? 0) + (contagem[TRAVA_OCUPADA] ?? 0)
      const bloqueado =
        contagem.ok === 1 &&
        recusados === 19 &&
        gravado?.saldo === 0 &&
        numero(gravado.soma) === 0 &&
        numero(gravado.resgates) === 1
      return {
        bloqueado,
        evidencia:
          `20 pedidos: ${resumo(contagem)}; ${String(gravado?.resgates)} resgate gravado, saldo final ` +
          `${String(gravado?.saldo)} (soma do livro-razão: ${String(gravado?.soma)})`,
      }
    } finally {
      await amb.encerrar()
    }
  },
}

const pedidoRepetido: Cenario = {
  id: 'corrida-pedido-repetido',
  ataque: 'O mesmo pedido de resgate enviado 15 vezes ao mesmo tempo (duplo clique, reenvio de rede)',
  async executar(ctx): Promise<ResultadoDoCenario> {
    const amb = await Ambiente.abrir(ctx, 15)
    try {
      const [conta] = await resgatantes(amb, 1, 300)
      if (conta === undefined) throw new Error('conta de teste não foi criada')
      const produto = await amb.criarProdutoDeResgate(30, 100)
      const pedido = randomUUID()

      const tentativas = await Promise.all(Array.from({ length: 15 }, () => resgatar(amb, conta, produto, pedido)))
      const [gravado] = await amb.sql<{ saldo: number; resgates: string }[]>`
        select b.saldo, (select count(*) from public.redemptions r where r.user_id = b.user_id) as resgates
          from public.balances b where b.user_id = ${conta.sub}`
      await amb.desativarProduto(produto)

      // O pedido repetido devolve o mesmo resgate (`repetido`). O limite de 10 por hora é contado antes de gravar:
      // os envios que chegam juntos, antes de o primeiro terminar, podem passar dele e voltar rate_limited.
      const respostas = tentativas.flatMap((t) => (t.ok && t.valor !== null ? [t.valor] : []))
      const ids = new Set(respostas.map((r) => r.id))
      const novos = respostas.filter((r) => r.repetido === false).length
      const contagem = contar(tentativas)
      const recusados = (contagem.rate_limited ?? 0) + (contagem[TRAVA_OCUPADA] ?? 0)
      const bloqueado =
        respostas.length + recusados === 15 &&
        ids.size === 1 &&
        novos === 1 &&
        numero(gravado?.resgates) === 1 &&
        gravado?.saldo === 270
      return {
        bloqueado,
        evidencia:
          `15 envios do mesmo pedido: ${resumo(contagem)} (${String(novos)} novo, ${String(respostas.length - novos)} ` +
          `repetidos, ${String(ids.size)} resgate nas respostas); ${String(gravado?.resgates)} resgate gravado, ` +
          `saldo ${String(gravado?.saldo)} de 300`,
      }
    } finally {
      await amb.encerrar()
    }
  },
}

/** Conta de teste com sessão real: as funções do cupom (D34) conferem `p_user_id` + `p_session_id` no banco. */
interface ContaComSessao {
  readonly sub: string
  readonly sid: string
}

async function comSessao(amb: Ambiente, contas: readonly string[]): Promise<ContaComSessao[]> {
  return Promise.all(contas.map(async (sub) => ({ sub, sid: await amb.sessao(sub) })))
}

/** O que a `submit_receipt` devolve: `{ok, id, pontos, prazo_ate}` ou a recusa `{ok: false, motivo}`. */
interface RespostaDoEnvio {
  readonly ok: boolean
  readonly motivo?: string
  readonly id?: number
  readonly pontos?: number
}

/**
 * Envio pelo caminho do servidor (`cupom enviar`): `submit_receipt` como `service_role`, com a sessão da conta, a foto
 * já registrada (`foto` é o id do upload) e um `idem` novo por envio. Recusa devolvida (`{ok: false, motivo}`) conta
 * como a lançada.
 */
async function enviarCupom(
  amb: Ambiente,
  conta: ContaComSessao,
  chave: string,
  foto: string,
  qtd = 1,
): Promise<Tentativa<RespostaDoEnvio>> {
  const resposta = await amb.como({ papel: 'service_role' }, async (tx) => {
    // Os itens vão como objeto (`tx.json`): um texto JSON num parâmetro `::jsonb` é serializado de novo pelo driver e
    // chega ao banco como string, não como lista (o envio volta `items_invalid`).
    const [linha] = await tx<{ r: RespostaDoEnvio }[]>`
      select public.submit_receipt(${conta.sub}, ${conta.sid}, ${chave}, ${tx.json([{ sku: SKU_DE_TESTE, qtd }])}::jsonb,
                                   ${[foto]}::uuid[], ${randomUUID()}) as r`
    return linha?.r ?? { ok: false, motivo: 'sem_resposta' }
  })
  if (resposta.ok && !resposta.valor.ok) return { ok: false, erro: resposta.valor.motivo ?? 'recusado' }
  return resposta
}

const limiteDiario: Cenario = {
  id: 'corrida-limite-diario',
  ataque:
    '2 cupons simultâneos de quem está a 1 do limite diário (max_cupons_dia), e 12 simultâneos de quem está a 5 dele',
  async executar(ctx): Promise<ResultadoDoCenario> {
    const amb = await Ambiente.abrir(ctx, 15)
    try {
      // O limite vem do banco (100 desde 04/11, só contra abuso). Os cupons que só ocupam o limite entram direto no
      // banco; a disputa é a de sempre: 2 envios por 1 vaga e 12 envios por 5 vagas.
      const [linhaDoLimite] = await amb.sql<{ n: number }[]>`
        select (valor #>> '{}')::int as n from public.settings where chave = 'max_cupons_dia'`
      const limite = linhaDoLimite?.n ?? 0
      if (!Number.isSafeInteger(limite) || limite < 5) throw new Error('max_cupons_dia ausente ou abaixo de 5')
      const [aUmDoLimite, aCincoDoLimite] = await comSessao(amb, await amb.criarParticipantes(2))
      if (aUmDoLimite === undefined || aCincoDoLimite === undefined)
        throw new Error('contas de teste não foram criadas')
      for (let i = 0; i < limite - 1; i++) await amb.criarCupom(aUmDoLimite.sub, 1, 'em_analise')
      for (let i = 0; i < limite - 5; i++) await amb.criarCupom(aCincoDoLimite.sub, 1, 'em_analise')

      // Chave e foto de cada envio preparadas antes: os envios saem todos juntos e só disputam o limite do dia.
      const preparar = async (conta: ContaComSessao) => {
        const [chave, foto] = await Promise.all([amb.chave(), amb.registrarFoto(conta.sub, conta.sid)])
        return () => enviarCupom(amb, conta, chave, foto)
      }
      const [dois, doze] = await Promise.all([
        Promise.all([preparar(aUmDoLimite), preparar(aUmDoLimite)]),
        Promise.all(Array.from({ length: 12 }, () => preparar(aCincoDoLimite))),
      ])
      const [doisEnvios, dozeEnvios] = await Promise.all([
        Promise.all(dois.map((enviar) => enviar())),
        Promise.all(doze.map((enviar) => enviar())),
      ])
      const gravados = await amb.sql<{ user_id: string; n: string }[]>`
        select user_id, count(*) as n from public.receipts
         where user_id in ${amb.sql([aUmDoLimite.sub, aCincoDoLimite.sub])} group by user_id`
      const total = (conta: ContaComSessao) => numero(gravados.find((g) => g.user_id === conta.sub)?.n ?? 0)

      const [contagemDois, contagemDoze] = [contar(doisEnvios), contar(dozeEnvios)]
      const bloqueado =
        contagemDois.ok === 1 &&
        contagemDois.daily_limit === 1 &&
        total(aUmDoLimite) === limite &&
        contagemDoze.ok === 5 &&
        contagemDoze.daily_limit === 7 &&
        total(aCincoDoLimite) === limite
      return {
        bloqueado,
        evidencia:
          `limite ${String(limite)}; a 1 do limite: ${resumo(contagemDois)} (total ${String(total(aUmDoLimite))}); ` +
          `a 5 do limite: ${resumo(contagemDoze)} (total ${String(total(aCincoDoLimite))})`,
      }
    } finally {
      await amb.encerrar()
    }
  },
}

const mesmaChave: Cenario = {
  id: 'corrida-mesma-chave',
  ataque: 'Duas contas enviando a mesma chave de acesso no mesmo instante (10 rodadas)',
  async executar(ctx): Promise<ResultadoDoCenario> {
    const amb = await Ambiente.abrir(ctx, 20)
    try {
      const contas = await comSessao(amb, await amb.criarParticipantes(4))
      if (contas.length !== 4) throw new Error('contas de teste não foram criadas')
      const rodadas = await Promise.all(
        Array.from({ length: 10 }, async (_, i) => {
          const chave = await amb.chave()
          const dupla = [contas[i % 4], contas[(i + 1) % 4]].filter((c) => c !== undefined)
          // Cada conta com a sua foto, registrada antes: os dois envios da mesma chave saem juntos.
          const fotos = await Promise.all(dupla.map((conta) => amb.registrarFoto(conta.sub, conta.sid)))
          await Promise.all(dupla.map((conta, j) => enviarCupom(amb, conta, chave, fotos[j] ?? '')))
          const [linha] = await amb.sql<
            { n: string }[]
          >`select count(*) as n from public.receipts where access_key = ${chave}`
          return numero(linha?.n ?? 0)
        }),
      )
      const bloqueado = rodadas.every((cupons) => cupons === 1)
      return {
        bloqueado,
        evidencia: `cupons gravados por chave em cada rodada: ${rodadas.join(', ')} (o certo é sempre 1)`,
      }
    } finally {
      await amb.encerrar()
    }
  },
}

const aprovacaoDupla: Cenario = {
  id: 'corrida-aprovacao',
  ataque: 'O mesmo cupom aprovado em 12 sessões ao mesmo tempo (duplo clique, duas abas)',
  async executar(ctx): Promise<ResultadoDoCenario> {
    const amb = await Ambiente.abrir(ctx, 12)
    try {
      const [participante] = await comSessao(amb, await amb.criarParticipantes(1))
      const [auditor = ''] = await amb.criarContasDaEquipe(1)
      if (participante === undefined) throw new Error('conta de teste não foi criada')
      await amb.darPapel([auditor], 'auditor')
      const sid = await amb.sessaoDaEquipe(auditor)

      // Cupom de 7 unidades pelo caminho do servidor, com foto: o auditor precisa vê-la antes de decidir (S-06, regra 6).
      const [chave, foto] = await Promise.all([amb.chave(), amb.registrarFoto(participante.sub, participante.sid)])
      const envio = await enviarCupom(amb, participante, chave, foto, 7)
      const cupom = envio.ok ? (envio.valor.id ?? null) : null
      const pontos = envio.ok ? (envio.valor.pontos ?? null) : null
      if (cupom === null || pontos === null) {
        return { bloqueado: false, evidencia: `o cupom de teste não foi enviado (${envio.ok ? 'sem id' : envio.erro})` }
      }

      const reserva = await peloServidor<{ ok: boolean; id: number }>(
        amb,
        (tx) =>
          tx`select public.claim_receipt(${auditor}, ${sid}, ${cupom}, 'corrida de aprovação (ataque fase1)') as r`,
      )
      const vista = await peloServidor<{ ok: boolean }>(
        amb,
        (tx) => tx`select public.receipt_photo_view(${auditor}, ${sid}, ${cupom}, ${foto}) as r`,
      )
      const tentativas = await Promise.all(
        Array.from({ length: 12 }, () =>
          peloServidor<{ ok: boolean }>(
            amb,
            (tx) =>
              tx`select public.review_receipt(${auditor}, ${sid}, ${cupom}, 'aprovar', null, null, 'confere') as r`,
          ),
        ),
      )
      const [gravado] = await amb.sql<{ creditos: string; saldo: number | null }[]>`
        select (select count(*) from public.points_ledger l where l.receipt_id = ${cupom}) as creditos,
               (select b.saldo from public.balances b where b.user_id = ${participante.sub}) as saldo`

      const contagem = contar(tentativas)
      const bloqueado =
        reserva.ok &&
        vista.ok &&
        contagem.ok === 1 &&
        contagem.receipt_not_pending === 11 &&
        numero(gravado?.creditos) === 1 &&
        gravado?.saldo === pontos
      const preparo = `reserva ${reserva.ok ? 'ok' : reserva.erro}, foto vista ${vista.ok ? 'ok' : vista.erro}`
      return {
        bloqueado,
        evidencia:
          `${preparo}; 12 aprovações: ${resumo(contagem)}; ${String(gravado?.creditos)} crédito no livro-razão, ` +
          `saldo ${String(gravado?.saldo)} (cupom de ${String(pontos)} pontos)`,
      }
    } finally {
      await amb.encerrar()
    }
  },
}

const filaDisputada: Cenario = {
  id: 'corrida-fila',
  ataque: '8 auditores pedindo o próximo cupom da fila no mesmo instante',
  async executar(ctx): Promise<ResultadoDoCenario> {
    const amb = await Ambiente.abrir(ctx, 8)
    try {
      const [participante = ''] = await amb.criarParticipantes(1)
      const auditores = await amb.criarContasDaEquipe(8)
      await amb.darPapel(auditores, 'auditor')
      for (let i = 0; i < 8; i++) await amb.criarCupom(participante, 1, 'em_analise')
      const sessoes = await Promise.all(auditores.map(async (sub) => ({ sub, sid: await amb.sessaoDaEquipe(sub) })))

      // Sorteio entre os 10 primeiros da fila única (S4) e reserva com skip locked: nunca dois com o mesmo cupom.
      const tentativas = await Promise.all(
        sessoes.map(({ sub, sid }) =>
          peloServidor<{ ok: boolean; id: number }>(
            amb,
            (tx) => tx`select public.claim_next_receipt(${sub}, ${sid}, null) as r`,
          ),
        ),
      )
      const recebidos = tentativas.flatMap((t) => (t.ok && t.valor !== null ? [t.valor.id] : []))
      const bloqueado = recebidos.length === 8 && new Set(recebidos).size === 8
      const falhas = tentativas.filter((t) => !t.ok)
      return {
        bloqueado,
        evidencia:
          `${String(recebidos.length)} auditores receberam cupom; ${String(new Set(recebidos).size)} cupons diferentes` +
          (falhas.length === 0 ? '' : `; recusas: ${resumo(contar(falhas))}`),
      }
    } finally {
      await amb.encerrar()
    }
  },
}

// ---------------------------------------------------------------------------------------------------------------------
// Pela API pública, como um visitante sem login (só a chave publicável)
// ---------------------------------------------------------------------------------------------------------------------

const TABELAS_PRIVADAS = [
  'profiles',
  'consents',
  'notifications',
  'lgpd_requests',
  'audit_log',
  'settings',
  'admin_roles',
  'product_points_history',
  'rejection_reasons',
  'receipts',
  'receipt_items',
  'points_ledger',
  'balances',
  'redemptions',
  'redemption_events',
] as const
const COLUNAS_INTERNAS = [
  'products?select=qtd_alerta',
  'reward_products?select=estoque_total,reservado',
  'reward_products?select=valor_mercado',
  'reward_products?select=disponivel',
] as const
const FUNCOES = [
  'submit_receipt',
  'check_receipt_key',
  'redeem',
  'review_receipt',
  'claim_next_receipt',
  'set_setting',
  'set_product_points',
  'register_receipt_photo',
  'restock',
  'cancel_redemption',
  'log_access_srv',
] as const

const apiAnonima: Cenario = {
  id: 'api-anonima',
  ataque: 'Ler dado privado, alterar pontos e chamar funções pela API pública, sem login',
  async executar(ctx): Promise<ResultadoDoCenario> {
    if (destinoDoBanco(ctx.env).modo === 'local') {
      return {
        bloqueado: true,
        naoSeAplica: true,
        evidencia: 'o banco local do CI não tem a API pública; este cenário roda contra o projeto ligado',
      }
    }
    const env = carregarEnv(ctx.env)
    interface Pedido {
      readonly method?: string
      readonly body?: string
      readonly headers?: Readonly<Record<string, string>>
    }
    const chamar = async (caminho: string, pedido: Pedido = {}) => {
      const resposta = await fetch(`${env.SUPABASE_URL}/rest/v1/${caminho}`, {
        method: pedido.method ?? 'GET',
        ...(pedido.body === undefined ? {} : { body: pedido.body }),
        headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json', ...pedido.headers },
        signal: AbortSignal.timeout(10_000),
      })
      const corpo: unknown = await resposta.json().catch(() => null)
      return { ok: resposta.ok, corpo }
    }
    const pontosDoTradicional = async () => {
      const { corpo } = await chamar('products?select=pontos&sku=eq.trad')
      return Array.isArray(corpo) ? (corpo[0] as { pontos?: number } | undefined)?.pontos : undefined
    }

    // Controle: a chave funciona e o catálogo é público. Sem isso, "tudo recusado" não provaria nada.
    const catalogo = await chamar('products?select=sku,pontos')
    const produtos = Array.isArray(catalogo.corpo) ? catalogo.corpo.length : 0
    const antes = await pontosDoTradicional()

    const leituras = await Promise.all(
      [...TABELAS_PRIVADAS, ...COLUNAS_INTERNAS].map((c) => chamar(`${c}${c.includes('?') ? '&' : '?'}limit=1`)),
    )
    const escritas = await Promise.all([
      chamar('products?sku=eq.trad', { method: 'PATCH', body: JSON.stringify({ pontos: 999 }) }),
      chamar('products', {
        method: 'POST',
        body: JSON.stringify({ sku: 'invasor', nome: 'X Y', embalagem: '1', pontos: 1, qtd_alerta: 1 }),
      }),
      chamar('products?sku=eq.trad', { method: 'DELETE' }),
      chamar('reward_products?id=gt.0', { method: 'PATCH', body: JSON.stringify({ estoque_total: 0 }) }),
      chamar('audit_log', { method: 'POST', body: JSON.stringify({ acao: 'forjado', entidade: 'x' }) }),
    ])
    const funcoes = await Promise.all(FUNCOES.map((f) => chamar(`rpc/${f}`, { method: 'POST', body: '{}' })))
    const schemaPrivado = await chamar('devices?limit=1', { headers: { 'Accept-Profile': 'private' } })
    const depois = await pontosDoTradicional()

    const passaram = [...leituras, ...escritas, ...funcoes, schemaPrivado].filter((r) => r.ok).length
    const bloqueado = catalogo.ok && produtos >= 9 && passaram === 0 && antes !== undefined && antes === depois
    return {
      bloqueado,
      evidencia:
        `catálogo público lido (${String(produtos)} produtos); ${String(leituras.length)} leituras de dado privado, ` +
        `${String(escritas.length)} escritas, ${String(funcoes.length)} funções e o schema privado: ${String(passaram)} aceitas; ` +
        `pontos do Tradicional antes e depois: ${String(antes)} e ${String(depois)}`,
    }
  },
}

export const fase1: readonly Cenario[] = [
  apiAnonima,
  estoqueDisputado,
  saldoDisputado,
  pedidoRepetido,
  limiteDiario,
  mesmaChave,
  aprovacaoDupla,
  filaDisputada,
]
