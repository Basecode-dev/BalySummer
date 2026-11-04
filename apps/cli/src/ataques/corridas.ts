/**
 * Corridas pelos serviços (plano v3 §6, item 12; P-106; S-09): muitos `resgate pedir` simultâneos, de várias personas
 * com saldo (o pedido foi desligado: todos voltam `resgate_desativado` e nada é gravado); o mesmo participante
 * gravando o endereço de entrega em paralelo, com um brinde esperando (o brinde é liberado uma vez só, sob a trava do
 * perfil); e dois cadastros simultâneos com o mesmo CPF. A `fase1` ataca o banco direto (o teto de 200 pontos e as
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
/** Gravações simultâneas do endereço pela mesma persona (abaixo do limite de 10 por hora). */
const ENDERECOS_EM_PARALELO = 8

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

/** Recusas legítimas do endereço em paralelo: trava ocupada, limite por hora e o Auth sobrecarregado na senha. */
const RECUSAS_DO_ENDERECO = ['tente_novamente', 'limite_excedido', 'servico_pausado']

export type RespostaDoEndereco =
  | { readonly ok: true; readonly dados: { readonly brindes_liberados: number } }
  | { readonly ok: false; readonly erro?: string }

/**
 * O brinde que esperava o endereço é liberado uma vez só: a soma de `brindes_liberados` das respostas é 1, ele fica
 * `solicitado` com endereço e a linha do tempo tem um `solicitado` só. Pelo menos uma gravação aceita.
 */
export function avaliarEnderecoEmParalelo(
  respostas: readonly RespostaDoEndereco[],
  gravado: { readonly status: string; readonly solicitados: number; readonly com_endereco: boolean },
): boolean {
  const liberados = respostas.reduce((soma, r) => soma + (r.ok ? r.dados.brindes_liberados : 0), 0)
  return (
    respostas.some((r) => r.ok) &&
    respostas.every((r) => r.ok || RECUSAS_DO_ENDERECO.includes(r.erro ?? '')) &&
    liberados === 1 &&
    gravado.status === 'solicitado' &&
    gravado.solicitados === 1 &&
    gravado.com_endereco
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

  /** Estado do brinde depois das gravações do endereço: status, quantos `solicitado` na linha do tempo e a cifra. */
  async gravadoDoBrinde(id: number) {
    const [linha] = await this.noBanco(
      (sql) => sql<{ status: string; solicitados: number; com_endereco: boolean }[]>`
        select d.status, d.endereco_enc is not null as com_endereco,
               (select count(*) from public.redemption_events e
                 where e.redemption_id = d.id and e.status = 'solicitado')::int as solicitados
          from public.redemptions d where d.id = ${id}`,
    )
    return linha ?? { status: '?', solicitados: -1, com_endereco: false }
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

const enderecoEmParalelo: CenarioNoPalco<PalcoDasCorridas> = {
  id: 'CORRIDA-endereco-em-paralelo',
  ataque: `O mesmo participante grava o endereço ${String(ENDERECOS_EM_PARALELO)} vezes ao mesmo tempo, com um brinde esperando`,
  async executar(palco) {
    const p = palco.participante('end')
    const premio = await palco.criarPremio(FAIXA, 10)
    palco.premios.push(premio)
    const brinde = await palco.concederBrinde(p, premio)
    const respostas = await Promise.all(Array.from({ length: ENDERECOS_EM_PARALELO }, () => palco.definirEndereco(p)))
    const gravado = await palco.gravadoDoBrinde(brinde)
    const liberados = respostas.reduce((soma, r) => soma + (r.ok ? r.dados.brindes_liberados : 0), 0)
    return resultado(
      avaliarEnderecoEmParalelo(respostas, gravado),
      `${String(ENDERECOS_EM_PARALELO)} gravações: ${contagem(respostas)}; brindes liberados nas respostas: ` +
        `${String(liberados)}; gravado: ${gravado.status}, ${String(gravado.solicitados)} "solicitado" na linha do ` +
        `tempo, ${gravado.com_endereco ? 'com' : 'SEM'} endereço${palco.inesperados(respostas, RECUSAS_DO_ENDERECO)}`,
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
  cenarios: [resgateDesligado, enderecoEmParalelo, mesmoCpf],
  desmontar: (palco) => palco.desmontar(),
}
