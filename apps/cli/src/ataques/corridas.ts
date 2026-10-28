/**
 * Corridas pelos serviços (plano v3 §6, item 12; P-106; S07-V5 a V7): muitos `resgate pedir` simultâneos, de várias
 * personas, por um prêmio de 10 unidades; o mesmo pedido (mesmo `idem`) repetido em paralelo; e dois cadastros
 * simultâneos com o mesmo CPF. A `fase1` já ataca o banco direto; aqui o caminho é o do site (Turnstile, reautenticação,
 * limite de 10 resgates por hora, endereço cifrado e `redeem`). `pnpm cli ataque corridas`.
 *
 * Tamanho: `BALY_CORRIDA_PEDIDOS` (11 a 400). Sem ela, 24 pedidos no dev (12 personas × 2: cada persona com cupom fica
 * no dev, P-076) e 200 no modo local do CI (50 × 4). Cada persona tem saldo para um prêmio só.
 *
 * Para todo código inesperado, a evidência traz o que o `servico()` registrou naquela resposta (P-154: um
 * `erro_interno` em 200 pedidos no CI, sem causa visível): os 3 detalhes mais frequentes, com a contagem.
 */
import { randomUUID } from 'node:crypto'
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
const ESTOQUE = 10

/** Pedidos e pedidos por persona (abaixo do limite de 10 por hora: quem decide é o estoque e o saldo). */
export function tamanhoDaCorrida(env: FonteDeEnv): { readonly pedidos: number; readonly porPersona: number } {
  const local = modoDoAmbiente(env) === 'local'
  const porPersona = local ? 4 : 2
  const bruto = env.BALY_CORRIDA_PEDIDOS
  if (bruto === undefined || bruto === '') return { pedidos: local ? 200 : 24, porPersona }
  const pedidos = Number(bruto)
  if (!Number.isInteger(pedidos) || pedidos < 11 || pedidos > 400) {
    throw new ErroDeUso('BALY_CORRIDA_PEDIDOS: um inteiro de 11 a 400 (o estoque é de 10).')
  }
  return { pedidos, porPersona }
}

export interface ContaDepois {
  readonly saldo: number
  readonly soma: number
  readonly resgates: number
}

/**
 * Recusas legítimas sob carga: estoque ou saldo acabou, `lock_timeout` (`tente_novamente`), o limite por hora e o Auth
 * sobrecarregado na reautenticação (`servico_pausado`). Qualquer outro código reprova.
 */
const RECUSAS_DA_CORRIDA = ['esgotado', 'saldo_insuficiente', 'tente_novamente', 'limite_excedido', 'servico_pausado']

/**
 * Exatamente `estoque` resgates (respostas e banco), o estoque fechado, ninguém com mais de um, e o saldo de cada um
 * igual à soma do livro-razão: 0 para quem resgatou, a faixa para quem não. Menos aceitos que o estoque reprova: se a
 * carga não deixou chegar a ele, a corrida não foi provada.
 */
export function avaliarCorridaDeEstoque(
  respostas: readonly { readonly ok: boolean; readonly erro?: string }[],
  gravado: { readonly reservado: number; readonly resgates: number },
  contas: readonly ContaDepois[],
): boolean {
  const aceitos = respostas.filter((r) => r.ok).length
  const recusasCertas = respostas.every((r) => r.ok || RECUSAS_DA_CORRIDA.includes(r.erro ?? ''))
  const saldos = contas.every(
    (c) => c.saldo === c.soma && c.resgates <= 1 && c.saldo === (c.resgates === 1 ? 0 : FAIXA),
  )
  const ganhadores = contas.filter((c) => c.resgates === 1).length
  return (
    aceitos === ESTOQUE &&
    recusasCertas &&
    gravado.reservado === ESTOQUE &&
    gravado.resgates === ESTOQUE &&
    ganhadores === ESTOQUE &&
    saldos
  )
}

const contagem = (respostas: readonly { readonly ok: boolean; readonly erro?: string }[]) => {
  const n: Record<string, number> = {}
  for (const r of respostas) n[erroDe(r)] = (n[erroDe(r)] ?? 0) + 1
  return Object.entries(n)
    .map(([k, v]) => `${k} ${String(v)}`)
    .join(', ')
}

export class PalcoDasCorridas extends PalcoComEquipe {
  readonly premios: number[] = []
  #cadastro: Limpeza | null = null

  async contasDepois(personas: readonly Participante[]): Promise<ContaDepois[]> {
    return this.noBanco(
      (sql) => sql<ContaDepois[]>`
        select coalesce(b.saldo, 0)::int as saldo,
               (select coalesce(sum(l.valor), 0) from public.points_ledger l where l.user_id = u.id)::int as soma,
               (select count(*) from public.redemptions r where r.user_id = u.id)::int as resgates
          from unnest(${personas.map((p) => p.uid)}::uuid[]) as u (id)
          left join public.balances b on b.user_id = u.id`,
    )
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

const estoqueESaldo: CenarioNoPalco<PalcoDasCorridas> = {
  id: 'CORRIDA-resgates-pelo-servico',
  ataque: 'Muitos `resgate pedir` simultâneos, de várias personas com saldo para um prêmio, por 10 unidades',
  async executar(palco) {
    const { pedidos, porPersona } = tamanhoDaCorrida(palco.ctx.env)
    const personas = Array.from({ length: Math.ceil(pedidos / porPersona) }, (_, i) =>
      palco.participante(`r${String(i + 1)}`),
    )
    const premio = await palco.criarPremio(FAIXA, ESTOQUE)
    palco.premios.push(premio)
    const fila = personas.flatMap((p) => Array.from({ length: porPersona }, () => p)).slice(0, pedidos)
    const respostas = await Promise.all(fila.map((p) => palco.pedirResgate(p, premio, randomUUID())))
    const [gravado] = await palco.noBanco(
      (sql) => sql<{ reservado: number; resgates: number }[]>`
        select p.reservado::int as reservado,
               (select count(*) from public.redemptions r where r.reward_product_id = p.id)::int as resgates
          from public.reward_products p where p.id = ${premio}`,
    )
    const contas = await palco.contasDepois(personas)
    const ganhadores = contas.filter((c) => c.resgates === 1).length
    return resultado(
      gravado !== undefined && avaliarCorridaDeEstoque(respostas, gravado, contas),
      `${String(pedidos)} pedidos de ${String(personas.length)} personas: ${contagem(respostas)}; gravado: ` +
        `${String(gravado?.reservado)} reservadas, ${String(gravado?.resgates)} resgates; ${String(ganhadores)} ` +
        `personas com 1 resgate; saldo = livro-razão em ${String(contas.filter((c) => c.saldo === c.soma).length)} ` +
        `de ${String(contas.length)}${palco.inesperados(respostas, RECUSAS_DA_CORRIDA)}`,
    )
  },
}

const mesmoIdem: CenarioNoPalco<PalcoDasCorridas> = {
  id: 'CORRIDA-mesmo-pedido-em-paralelo',
  ataque: 'O mesmo pedido de resgate (mesmo `idem`) enviado 8 vezes ao mesmo tempo (duplo clique, reenvio de rede)',
  async executar(palco) {
    const p = palco.participante('idem')
    const premio = await palco.criarPremio(FAIXA, 100)
    palco.premios.push(premio)
    const idem = randomUUID()
    const respostas = await Promise.all(Array.from({ length: 8 }, () => palco.pedirResgate(p, premio, idem)))
    const ids = new Set(respostas.flatMap((r) => (r.ok ? [r.dados.id] : [])))
    const [depois] = await palco.contasDepois([p])
    const recusas = respostas.every((r) => r.ok || r.erro === 'tente_novamente')
    return resultado(
      ids.size === 1 && recusas && depois?.resgates === 1 && depois.saldo === FAIXA && depois.soma === FAIXA,
      `8 envios: ${contagem(respostas)}; ${String(ids.size)} resgate nas respostas; gravado: ` +
        `${String(depois?.resgates)} resgate, saldo ${String(depois?.saldo)} de ${String(2 * FAIXA)} ` +
        `(livro-razão ${String(depois?.soma)})${palco.inesperados(respostas, ['tente_novamente'])}`,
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
    const ctx = palco.participante('idem').ctx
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
    await palco.preparar([...rotulos, 'idem'])
    await palco.creditar(
      rotulos.map((r) => palco.participante(r)),
      FAIXA,
    )
    await palco.creditar([palco.participante('idem')], 2 * FAIXA)
  },
  cenarios: [estoqueESaldo, mesmoIdem, mesmoCpf],
  desmontar: (palco) => palco.desmontar(),
}
