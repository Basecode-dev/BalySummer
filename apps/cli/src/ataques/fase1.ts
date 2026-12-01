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
 * Pedido de resgate pelo caminho do servidor (`redeem` como `service_role`, com a sessão da conta, o endereço já
 * cifrado e o HMAC dele). Desde a S-09, recusa sempre (`resgate_desativado`): os brindes vêm das faixas.
 */
function resgatar(amb: Ambiente, conta: Resgatante, produto: string, idem: string) {
  return peloServidor<RespostaDoResgate>(
    amb,
    (tx) =>
      tx`select public.redeem(${conta.sub}, ${conta.sid}, ${produto}, ${idem}, ${ENDERECO_CIFRADO_FICTICIO},
                              ${conta.enderecoHash}) as r`,
  )
}

const resgateDesligado: Cenario = {
  id: 'resgate-desligado',
  ataque: '20 pedidos de resgate simultâneos (redeem pelo servidor), de quem tem saldo de sobra, por um prêmio ativo',
  async executar(ctx): Promise<ResultadoDoCenario> {
    const amb = await Ambiente.abrir(ctx, 20)
    try {
      const contas = await resgatantes(amb, 4, 300)
      const produto = await amb.criarProdutoDeResgate(30, 10)

      // S-09: o regulamento não tem pedido de resgate (8.1). Mesmo com saldo, prêmio ativo e estoque, nada é gravado.
      const fila = Array.from({ length: 20 }, (_, i) => contas[i % contas.length]).filter(
        (c): c is Resgatante => c !== undefined,
      )
      const tentativas = await Promise.all(fila.map((conta) => resgatar(amb, conta, produto, randomUUID())))
      const [gravado] = await amb.sql<{ resgates: string; debitos: string; reservado: number }[]>`
        select (select count(*) from public.redemptions r where r.reward_product_id = ${produto}) as resgates,
               (select count(*) from public.points_ledger l
                 where l.user_id in ${amb.sql(contas.map((c) => c.sub))} and l.tipo = 'debito_resgate') as debitos,
               (select w.reservado from public.reward_products w where w.id = ${produto}) as reservado`
      await amb.desativarProduto(produto)

      const contagem = contar(tentativas)
      const bloqueado =
        contagem.resgate_desativado === 20 &&
        numero(gravado?.resgates) === 0 &&
        numero(gravado?.debitos) === 0 &&
        gravado?.reservado === 0
      return {
        bloqueado,
        evidencia:
          `20 pedidos: ${resumo(contagem)}; gravado: ${String(gravado?.resgates)} resgates, ` +
          `${String(gravado?.debitos)} débitos e ${String(gravado?.reservado)} unidades reservadas`,
      }
    } finally {
      await amb.encerrar()
    }
  },
}

const APROVACOES_NO_TETO = 12

const tetoEFaixa: Cenario = {
  id: 'corrida-teto-e-faixa',
  ataque:
    `${String(APROVACOES_NO_TETO)} aprovações simultâneas de cupons de 4 pontos do mesmo participante, ` +
    'a 10 pontos do teto de 200 e de uma faixa de 200',
  async executar(ctx): Promise<ResultadoDoCenario> {
    const amb = await Ambiente.abrir(ctx, APROVACOES_NO_TETO + 2)
    try {
      const [participante = ''] = await amb.criarParticipantes(1)
      await amb.creditar([participante], 190)
      const faixa = await amb.criarProdutoDeResgate(200, 5)
      const auditores = await amb.criarContasDaEquipe(APROVACOES_NO_TETO)
      await amb.darPapel(auditores, 'auditor')
      const cupons: { id: string; foto: string }[] = []
      for (let i = 0; i < APROVACOES_NO_TETO; i++) cupons.push(await amb.criarCupomComFoto(participante, 4))
      const sessoes = await Promise.all(auditores.map(async (sub) => ({ sub, sid: await amb.sessaoDaEquipe(sub) })))

      // Cada auditor abre um cupom e vê a foto (S-06, regra 6); depois as decisões saem juntas e disputam a trava do
      // perfil, que é onde o teto é lido (S-09: crédito = least(pontos, 200 − acumulado)).
      const preparo = await Promise.all(
        sessoes.map(async ({ sub, sid }, i) => {
          const cupom = cupons[i]
          if (cupom === undefined) return false
          const aberto = await peloServidor<{ ok: boolean }>(
            amb,
            (tx) => tx`select public.claim_receipt(${sub}, ${sid}, ${cupom.id}, 'corrida do teto (ataque fase1)') as r`,
          )
          const vista = await peloServidor<{ ok: boolean }>(
            amb,
            (tx) => tx`select public.receipt_photo_view(${sub}, ${sid}, ${cupom.id}, ${cupom.foto}) as r`,
          )
          return aberto.ok && vista.ok
        }),
      )
      const tentativas = await Promise.all(
        sessoes.map(({ sub, sid }, i) =>
          peloServidor<{ ok: boolean }>(
            amb,
            (tx) =>
              tx`select public.review_receipt(${sub}, ${sid}, ${cupons[i]?.id ?? '0'}, 'aprovar', null, null, 'confere') as r`,
          ),
        ),
      )
      const ids = cupons.map((c) => c.id)
      const [gravado] = await amb.sql<
        { acumulado: number; creditados: string; concessoes: string; repetidas: string; aprovados: string }[]
      >`
        select b.acumulado,
               (select coalesce(sum(r.pontos_creditados), 0) from public.receipts r where r.id in ${amb.sql(ids)}) as creditados,
               (select count(*) from public.receipts r where r.id in ${amb.sql(ids)} and r.status = 'aprovado') as aprovados,
               (select count(*) from public.redemptions d
                 where d.user_id = ${participante} and d.reward_product_id = ${faixa}) as concessoes,
               (select count(*) from (select d.reward_product_id from public.redemptions d
                                        where d.user_id = ${participante} and d.origem = 'faixa' and d.status <> 'cancelado'
                                        group by d.reward_product_id having count(*) > 1) x) as repetidas
          from public.balances b where b.user_id = ${participante}`
      await amb.desativarProduto(faixa)

      const contagem = contar(tentativas)
      const aceitas = contagem.ok ?? 0
      const recusas = contagem[TRAVA_OCUPADA] ?? 0
      // Com 3 aprovações (12 pontos), o teto já é alcançado: com menos, a corrida não foi provada.
      const bloqueado =
        preparo.every(Boolean) &&
        aceitas + recusas === APROVACOES_NO_TETO &&
        aceitas >= 3 &&
        numero(gravado?.aprovados) === aceitas &&
        gravado?.acumulado === 200 &&
        numero(gravado.creditados) === 10 &&
        numero(gravado.concessoes) === 1 &&
        numero(gravado.repetidas) === 0
      return {
        bloqueado,
        evidencia:
          `preparo ${String(preparo.filter(Boolean).length)} de ${String(APROVACOES_NO_TETO)}; aprovações: ` +
          `${resumo(contagem)}; gravado: acumulado ${String(gravado?.acumulado)}, ${String(gravado?.creditados)} ` +
          `pontos creditados nos ${String(gravado?.aprovados)} cupons aprovados, ${String(gravado?.concessoes)} ` +
          `concessão da faixa de 200 e ${String(gravado?.repetidas)} faixa repetida`,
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
  // S-09: o estado do estoque também é só interno (o brinde devido nunca aparece como "Esgotado").
  'reward_products?select=estado',
  // S-15: a peça comum da faixa (o fardo) é só interna.
  'reward_products?select=peca_id',
  // S-28: o nome do item no estoque também.
  'reward_products?select=nome_no_estoque',
  // S-24: o motivo interno da recusa é só da equipe (fora do GRANT de coluna; o participante vê o genérico).
  'receipts?select=motivo_interno',
] as const
const FUNCOES = [
  'submit_receipt',
  'check_receipt_key',
  'redeem',
  'review_receipt',
  'claim_next_receipt',
  'set_setting',
  'set_product_points',
  'set_product_name',
  // S-17 (embalagem_produto): só service_role
  'edit_product',
  // S-19 (planilha_logistica): só service_role
  'logistics_sheet',
  // S-21 (conferencia_por_pessoa): só service_role
  'redemptions_for_review_by_person',
  'redemption_review_person',
  'release_redemptions',
  'return_redemptions',
  // S-22 (envio_por_pessoa): só service_role
  'redemptions_for_logistics_by_shipment',
  'shipment_for_logistics',
  'advance_redemptions',
  'register_receipt_photo',
  'restock',
  'cancel_redemption',
  'log_access_srv',
  'staff_invite_resend',
  'redemptions_for_review',
  'redemption_review_detail',
  'return_redemption',
  // Tela "Resumo" (12/11): só service_role; anônimo recebe a recusa do próprio Postgres
  'admin_resumo',
  // S-14 (devolver para correção): só service_role
  'correct_receipt',
  'return_receipt',
  'return_rejected_receipt',
  // S-15 (o fardo, peça comum às faixas): só service_role
  'stock_parts',
  'restock_part',
  'adjust_part_stock',
  // S-28 (o ritmo do estoque por item): só service_role
  'stock_pace',
  // S-24 (planilha_de_participantes): a planilha, o cupom e a foto sem reserva, a recusa e a reavaliação, só service_role
  'participants_list',
  'participant_for_staff',
  'receipt_for_staff',
  'receipt_photo_path_for_staff',
  'receipt_photo_view_for_staff',
  'reject_receipt',
  'reapprove_receipt',
  // S-26 (corrigir_cupom_aprovado): a correção dos pontos do cupom aprovado, só service_role
  'correct_approved_receipt',
  // S-27 (busca_celular_sem_teto): a busca pelo celular, o hash do perfil e a preparação, só service_role
  'participants_by_phone',
  'profile_phone_hash_set',
  'phone_hash_pending',
  'phone_hash_fill',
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
  resgateDesligado,
  tetoEFaixa,
  limiteDiario,
  mesmaChave,
  aprovacaoDupla,
  filaDisputada,
]
