/**
 * Corridas pelos serviços (plano v3 §6, item 12; P-106; S-09): muitos `resgate pedir` simultâneos, de várias personas
 * com saldo (o pedido foi desligado: todos voltam `resgate_desativado` e nada é gravado); o mesmo participante
 * confirmando o resgate do mesmo brinde em paralelo (resgate_confirmado: confirmado uma vez só, sob as travas do perfil
 * e do resgate, com um e-mail só na fila); e dois cadastros simultâneos com o mesmo CPF. A `fase1` ataca o banco direto (o teto de 200 pontos e as
 * faixas com aprovações simultâneas); aqui o caminho é o do site. `pnpm cli ataque corridas`.
 *
 * Tamanho: `BALY_CORRIDA_PEDIDOS` (11 a 400). Sem ela, 24 pedidos no dev (12 personas × 2: cada persona com cupom fica
 * no dev, P-076) e 200 no modo local do CI (50 × 4).
 *
 * Para todo código inesperado, a evidência traz o que o `servico()` registrou naquela resposta (P-154: um
 * `erro_interno` em 200 pedidos no CI, sem causa visível): os 3 detalhes mais frequentes, com a contagem.
 */
import { conta } from '@baly/core/conta'
import type { FonteDeEnv } from '@baly/core/config'
import { modoDoAmbiente } from '@baly/core/config'
import { confirmarCadastroPeloDev } from '../dev/codigoEmail.ts'
import { apagarContaDoRoteiro, fonteDeContasDoAlvo } from '../roteiros/limpeza.ts'
import { ErroDeUso } from '../saida.ts'
import { TOKEN_DE_TESTE_TURNSTILE } from './alvo.ts'
import { erroDe, PalcoComEquipe, resultado } from './equipe.ts'
import type { CenarioNoPalco, FaseComPalco, Limpeza, Participante } from './palco.ts'
import { gerarDadosSinteticos } from './personas.ts'

const FAIXA = 30
/** Confirmações simultâneas do mesmo brinde pela mesma persona (abaixo do limite de 20 por hora). */
const CONFIRMACOES_EM_PARALELO = 8

/** Pedidos e pedidos por persona (abaixo de qualquer limite por hora: quem responde é o pedido desligado). */
export function tamanhoDaCorrida(env: FonteDeEnv): { readonly pedidos: number; readonly porPersona: number } {
  const local = modoDoAmbiente(env) === 'local'
  const porPersona = local ? 4 : 2
  const bruto = env.BALY_CORRIDA_PEDIDOS
  if (bruto === undefined || bruto === '') return { pedidos: local ? 200 : 24, porPersona }
  const pedidos = Number(bruto)
  if (!Number.isInteger(pedidos) || pedidos < 11 || pedidos > 400) {
    throw new ErroDeUso('BALY_CORRIDA_PEDIDOS: um inteiro de 11 a 400.')
  }
  return { pedidos, porPersona }
}

interface Resposta {
  readonly ok: boolean
  readonly erro?: string
}

/** Recusas legítimas do pedido desligado sob carga: o próprio código, `lock_timeout` e o banco sobrecarregado. */
const RECUSAS_DO_PEDIDO = ['resgate_desativado', 'tente_novamente', 'servico_pausado']

/**
 * S-09: nenhum pedido aceito, toda recusa da lista (e ao menos uma `resgate_desativado`: se a carga barrou tudo
 * antes, o desligamento não foi provado), nenhum resgate gravado para o prêmio e nenhum débito nas contas.
 */
export function avaliarResgateDesligado(
  respostas: readonly Resposta[],
  gravado: { readonly resgates: number; readonly debitos: number },
): boolean {
  const desativados = respostas.filter((r) => !r.ok && r.erro === 'resgate_desativado').length
  return (
    respostas.length > 0 &&
    respostas.every((r) => !r.ok && RECUSAS_DO_PEDIDO.includes(r.erro ?? '')) &&
    desativados > 0 &&
    gravado.resgates === 0 &&
    gravado.debitos === 0
  )
}

/**
 * Recusas legítimas da confirmação em paralelo: já confirmado (o esperado), trava ocupada, limite por hora e o Auth
 * sobrecarregado na senha.
 */
const RECUSAS_DA_CONFIRMACAO = ['resgate_ja_confirmado', 'tente_novamente', 'limite_excedido', 'servico_pausado']

/**
 * O brinde é confirmado uma vez só: exatamente uma resposta aceita, as outras recusadas pela lista, o brinde fica
 * `solicitado` com endereço, a linha do tempo tem um `solicitado` só e a fila de e-mails leva o protocolo uma vez.
 */
export function avaliarConfirmacaoEmParalelo(
  respostas: readonly Resposta[],
  gravado: {
    readonly status: string
    readonly solicitados: number
    readonly com_endereco: boolean
    readonly nos_emails: number
  },
): boolean {
  return (
    respostas.filter((r) => r.ok).length === 1 &&
    respostas.every((r) => r.ok || RECUSAS_DA_CONFIRMACAO.includes(r.erro ?? '')) &&
    gravado.status === 'solicitado' &&
    gravado.solicitados === 1 &&
    gravado.com_endereco &&
    gravado.nos_emails === 1
  )
}

const contagem = (respostas: readonly Resposta[]) => {
  const n: Record<string, number> = {}
  for (const r of respostas) n[erroDe(r)] = (n[erroDe(r)] ?? 0) + 1
  return Object.entries(n)
    .map(([k, v]) => `${k} ${String(v)}`)
    .join(', ')
}

export class PalcoDasCorridas extends PalcoComEquipe {
  readonly premios: number[] = []
  #cadastro: Limpeza | null = null

  /** Resgates gravados para o prêmio e débitos nas contas das personas (os dois têm de ser 0). */
  async gravadoDoPedido(premio: number, personas: readonly Participante[]) {
    const [linha] = await this.noBanco(
      (sql) => sql<{ resgates: number; debitos: number }[]>`
        select (select count(*) from public.redemptions r where r.reward_product_id = ${premio})::int as resgates,
               (select count(*) from public.points_ledger l
                 where l.user_id in ${sql(personas.map((p) => p.uid))} and l.tipo = 'debito_resgate')::int as debitos`,
    )
    return linha ?? { resgates: -1, debitos: -1 }
  }

  /**
   * Estado do brinde depois das confirmações: status, quantos `solicitado` na linha do tempo, a cifra e quantas vezes o
   * protocolo está na fila de e-mails do participante (só contagens: nada da fila é impresso).
   */
  async gravadoDoBrinde(id: number) {
    const [linha] = await this.noBanco(
      (sql) => sql<{ status: string; solicitados: number; com_endereco: boolean; nos_emails: number }[]>`
        select d.status, d.endereco_enc is not null as com_endereco,
               (select count(*) from public.redemption_events e
                 where e.redemption_id = d.id and e.status = 'solicitado')::int as solicitados,
               (select count(*) from private.email_saida s cross join lateral jsonb_array_elements(s.dados -> 'brindes') b
                 where s.user_id = d.user_id and b ->> 'protocolo' = d.protocolo)::int as nos_emails
          from public.redemptions d where d.id = ${id}`,
    )
    return linha ?? { status: '?', solicitados: -1, com_endereco: false, nos_emails: -1 }
  }

  /** As contas do cadastro simultâneo nascem pelo serviço, sem a marca de teste: limpeza dos roteiros (por e-mail). */
  async limparCadastros(emails: readonly string[], inicio: Date): Promise<void> {
    const fonte = fonteDeContasDoAlvo(this.ctx.raiz, this.ctx.env, this.alvo)
    const r = await Promise.all(emails.map((e) => apagarContaDoRoteiro(fonte, e, this.execucao, inicio)))
    this.#cadastro = { ok: r.every((v) => v.ok), evidencia: r.map((v) => v.evidencia).join('; ') }
  }

  override async desmontar(): Promise<Limpeza> {
    for (const id of this.premios) await this.desativarPremio(id).catch(() => undefined)
    const contas = await super.desmontar()
    if (this.#cadastro === null) return contas
    return {
      ok: contas.ok && this.#cadastro.ok,
      evidencia: `${contas.evidencia}; cadastro simultâneo: ${this.#cadastro.evidencia}`,
    }
  }
}

const resgateDesligado: CenarioNoPalco<PalcoDasCorridas> = {
  id: 'CORRIDA-resgate-pedido-desligado',
  ataque: 'Muitos `resgate pedir` simultâneos, de várias personas com saldo de sobra, por um prêmio ativo (S-09)',
  async executar(palco) {
    const { pedidos, porPersona } = tamanhoDaCorrida(palco.ctx.env)
    const personas = Array.from({ length: Math.ceil(pedidos / porPersona) }, (_, i) =>
      palco.participante(`r${String(i + 1)}`),
    )
    const premio = await palco.criarPremio(FAIXA, 10)
    palco.premios.push(premio)
    const fila = personas.flatMap((p) => Array.from({ length: porPersona }, () => p)).slice(0, pedidos)
    const respostas = await Promise.all(fila.map((p) => palco.pedirResgate(p, premio)))
    const gravado = await palco.gravadoDoPedido(premio, personas)
    return resultado(
      avaliarResgateDesligado(respostas, gravado),
      `${String(pedidos)} pedidos de ${String(personas.length)} personas: ${contagem(respostas)}; gravado: ` +
        `${String(gravado.resgates)} resgates e ${String(gravado.debitos)} débitos` +
        palco.inesperados(respostas, RECUSAS_DO_PEDIDO),
    )
  },
}

const confirmacaoEmParalelo: CenarioNoPalco<PalcoDasCorridas> = {
  id: 'CORRIDA-confirmar-resgate-em-paralelo',
  ataque: `O mesmo participante confirma o resgate do mesmo brinde ${String(CONFIRMACOES_EM_PARALELO)} vezes ao mesmo tempo`,
  async executar(palco) {
    const p = palco.participante('end')
    const premio = await palco.criarPremio(FAIXA, 10)
    palco.premios.push(premio)
    const brinde = await palco.concederBrinde(p, premio)
    const respostas = await Promise.all(
      Array.from({ length: CONFIRMACOES_EM_PARALELO }, () => palco.confirmarResgate(p, brinde)),
    )
    const gravado = await palco.gravadoDoBrinde(brinde)
    return resultado(
      avaliarConfirmacaoEmParalelo(respostas, gravado),
      `${String(CONFIRMACOES_EM_PARALELO)} confirmações: ${contagem(respostas)}; gravado: ${gravado.status}, ` +
        `${String(gravado.solicitados)} "solicitado" na linha do tempo, ${gravado.com_endereco ? 'com' : 'SEM'} endereço, ` +
        `${String(gravado.nos_emails)} vez(es) na fila de e-mails${palco.inesperados(respostas, RECUSAS_DA_CONFIRMACAO)}`,
    )
  },
}

const mesmoCpf: CenarioNoPalco<PalcoDasCorridas> = {
  id: 'CORRIDA-dois-cadastros-com-o-mesmo-cpf',
  ataque: 'Dois cadastros com o mesmo CPF (e-mails diferentes) confirmados ao mesmo tempo',
  async executar(palco) {
    const inicio = new Date()
    const a = gerarDadosSinteticos(palco.execucao, 'cpf-a')
    const b = gerarDadosSinteticos(palco.execucao, 'cpf-b')
    const ctx = palco.participante('end').ctx
    const criar = (email: string) =>
      palco.registros.observar(() =>
        conta.criar(palco.deps, {
          entrada: {
            turnstile: TOKEN_DE_TESTE_TURNSTILE,
            ...{ nome: 'Persona Corrida Cpf', cpf: a.cpf, nascimento: '1990-01-15', email, senha: a.senha },
            ...{ aceite_termos: true, marketing: false },
          },
          ctx,
        }),
      )
    try {
      const criados = await Promise.all([criar(a.email), criar(b.email)])
      const confirmados = await Promise.all(
        [a.email, b.email].map((email) =>
          palco.registros.observar(() => confirmarCadastroPeloDev(palco.env, palco.deps, { email, ctx })),
        ),
      )
      const [perfis] = await palco.noBanco(
        (sql) => sql<{ n: number }[]>`
          select count(*)::int as n from public.profiles p join auth.users u on u.id = p.id
           where u.email in (${a.email}, ${b.email})`,
      )
      const aceitos = confirmados.filter((r) => r.ok).length
      const recusa = confirmados.find((r) => !r.ok)
      return resultado(
        criados.every((r) => r.ok) &&
          aceitos === 1 &&
          erroDe(recusa ?? { ok: true }) === 'cadastro_nao_concluido' &&
          perfis?.n === 1,
        `criar: ${criados.map(erroDe).join(', ')}; confirmar: ${confirmados.map(erroDe).join(', ')}; perfis ` +
          `com o CPF: ${String(perfis?.n)}${palco.inesperados([...criados, ...confirmados], ['cadastro_nao_concluido'])}`,
      )
    } finally {
      await palco.limparCadastros([a.email, b.email], inicio)
    }
  },
}

export const faseCorridas: FaseComPalco<PalcoDasCorridas> = {
  criar: (ctx) => new PalcoDasCorridas(ctx),
  async preparar(palco) {
    const { pedidos, porPersona } = tamanhoDaCorrida(palco.ctx.env)
    const rotulos = Array.from({ length: Math.ceil(pedidos / porPersona) }, (_, i) => `r${String(i + 1)}`)
    await palco.preparar([...rotulos, 'end'])
    await palco.creditar(
      rotulos.map((r) => palco.participante(r)),
      FAIXA,
    )
    await palco.creditar([palco.participante('end')], FAIXA)
  },
  cenarios: [resgateDesligado, confirmacaoEmParalelo, mesmoCpf],
  desmontar: (palco) => palco.desmontar(),
}
