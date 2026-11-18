/**
 * Palco com a equipe de teste (S-02, S-06, S-08) e os brindes por faixa (S-09), para os ataques `idor`,
 * `corridas`, `moderacao` e `painel`. A conta da equipe nasce como a dos roteiros (API de administração, marca de teste,
 * `admin_roles.origem = 'teste'`, convite vigente) e chega a `aal2` pelo `admin mfa` de verdade (TOTP cadastrado e
 * verificado no Auth; o segredo fica no cofre do dev, nunca aqui nem no terminal).
 */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { randomInt } from 'node:crypto'
import { equipe } from '@baly/core/admin'
import type { EnvApi } from '@baly/core/config'
import { conta } from '@baly/core/conta'
import type { CodigoErro, Dependencias, Servico } from '@baly/core/nucleo'
import { resgate } from '@baly/core/resgate'
import type { Sql } from '../banco/executor.ts'
import { pastaDeSessoes } from '../comandos/contaSessao.ts'
import { codigoTotpDaPersona, consultaPeloBanco, dependenciasComCofreDaPersona } from '../dev/equipe.ts'
import { nomeDoMembroDeTeste } from '../roteiros/equipe.ts'
import type { PapelDeTeste } from '../roteiros/equipe.ts'
import { ErroDeUso } from '../saida.ts'
import { TOKEN_DE_TESTE_TURNSTILE } from './alvo.ts'
import { Ambiente } from './ambiente.ts'
import { PalcoDeParticipantes } from './palco.ts'
import type { Participante } from './palco.ts'
import type { ContextoDeAtaque, ResultadoDoCenario } from './tipos.ts'

/** Celular sintético do perfil (S-12: com o endereço, libera o brinde para a entrega): DDD 11, nenhum SMS sai. */
const CELULAR_SINTETICO = '11900000000'

/** O brinde como o banco o guarda, só o que os ataques conferem (nada da cifra nem do protocolo sai daqui). */
export interface BrindeNoBanco {
  readonly status: string
  readonly com_endereco: boolean
  readonly com_celular: boolean
  /** Quantos `solicitado` na linha do tempo (a liberação vale uma vez só). */
  readonly solicitados: number
  /** Quantas vezes o protocolo está na fila de e-mails do titular, em qualquer modelo. */
  readonly nos_emails: number
}

const BRINDE_AUSENTE: BrindeNoBanco = {
  status: '?',
  com_endereco: false,
  com_celular: false,
  solicitados: -1,
  nos_emails: -1,
}

/** A leitura de {@link BrindeNoBanco}, pela conexão do dono do banco (dados de teste do palco). */
export async function lerBrindeNoBanco(sql: Sql, id: number): Promise<BrindeNoBanco> {
  // O protocolo vai na fila como `dados.protocolo` (brinde_nao_entregue) ou dentro de `dados.brindes`
  // (resgate_confirmado, que o banco não enfileira mais desde a regulamento_vs3).
  const [linha] = await sql<BrindeNoBanco[]>`
    select d.status, d.endereco_enc is not null as com_endereco, d.telefone_enc is not null as com_celular,
           (select count(*) from public.redemption_events e
             where e.redemption_id = d.id and e.status = 'solicitado')::int as solicitados,
           (select count(*) from private.email_saida s
             where s.user_id = d.user_id
               and (s.dados ->> 'protocolo' = d.protocolo
                    or exists (select 1 from jsonb_array_elements(coalesce(s.dados -> 'brindes', '[]'::jsonb)) b
                                where b ->> 'protocolo' = d.protocolo)))::int as nos_emails
      from public.redemptions d where d.id = ${id}`
  return linha ?? BRINDE_AUSENTE
}

/** Soma dos `brindes_liberados` das respostas aceitas (`conta endereco definir` e `conta dados`). */
export function liberadosEm(
  respostas: readonly (
    { readonly ok: true; readonly dados: { readonly brindes_liberados: number } } | { readonly ok: false }
  )[],
): number {
  return respostas.reduce((total, r) => total + (r.ok ? r.dados.brindes_liberados : 0), 0)
}

export const resultado = (bloqueado: boolean, evidencia: string): ResultadoDoCenario => ({ bloqueado, evidencia })
/** O código da recusa, ou `aceito`: nunca os dados (que podem trazer protocolo, saldo ou e-mail mascarado). */
export const erroDe = (r: { readonly ok: boolean; readonly erro?: string }) => (r.ok ? 'aceito' : (r.erro ?? '?'))

/** Todas as respostas recusadas com um dos códigos esperados. */
export function todasRecusadas(
  respostas: readonly { readonly ok: boolean; readonly erro?: string }[],
  esperados: readonly string[],
): boolean {
  return respostas.length > 0 && respostas.every((r) => !r.ok && esperados.includes(r.erro ?? ''))
}

/**
 * `admin mfa` pelo serviço, como a CLI faz (`apps/cli/src/comandos/admin.ts`): o segredo do `enroll` vai para o cofre
 * do dev (numa pasta só desta chamada, apagada no fim) e o código sai de `codigoTotpDaPersona`, na hora do servidor; o
 * segredo nunca passa por aqui. O `confirmar` verifica o TOTP (a sessão vira `aal2`, e o Auth apaga as outras `aal1`) e
 * ativa o papel (`staff_activate`). Devolve o token novo, conferido pela `getClaims` dos serviços.
 */
export async function sessaoAal2(
  ctx: ContextoDeAtaque,
  deps: Dependencias,
  env: EnvApi,
  p: Pick<Participante, 'rotulo' | 'uid' | 'sid' | 'token' | 'ctx'>,
): Promise<string> {
  const base = pastaDeSessoes(ctx.env)
  mkdirSync(base, { recursive: true, mode: 0o700 })
  const pasta = mkdtempSync(join(base, 'ataque-'))
  try {
    const consulta = consultaPeloBanco(ctx.raiz, ctx.env)
    const persona = { pasta, rotulo: 'equipe', userId: p.uid }
    const chamada = { token: p.token, ctx: p.ctx }
    const comCofre = await dependenciasComCofreDaPersona(env, deps, persona, consulta)
    const iniciado = await equipe.cadastrarTotp(comCofre, { ...chamada, entrada: { acao: 'iniciar' } })
    if (!iniciado.ok) throw new ErroDeUso(`TOTP de ${p.rotulo} não cadastrado (${iniciado.erro}).`)
    const { codigo, fator_id } = await codigoTotpDaPersona(env, persona, consulta)
    const confirmado = await equipe.cadastrarTotp(deps, {
      ...chamada,
      entrada: { acao: 'confirmar', fator_id, codigo },
    })
    if (!confirmado.ok || !('sessao' in confirmado.dados)) {
      throw new ErroDeUso(`TOTP de ${p.rotulo} não confirmado (${erroDe(confirmado)}).`)
    }
    const token = confirmado.dados.sessao.access_token
    const sessao = await deps.verificarSessao(token)
    if (!sessao.ok || sessao.dados.aal !== 'aal2' || sessao.dados.session_id !== p.sid) {
      throw new ErroDeUso(`A sessão de ${p.rotulo} não virou aal2.`)
    }
    return token
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
}

export interface OpcoesDoMembro {
  /** `aal1`: só a senha, sem TOTP (o papel não vale). Padrão: `aal2`. */
  readonly aal?: 'aal1' | 'aal2'
  /** `admin_roles.cpf_hash`: o mesmo do perfil de um participante faz dele "a mesma pessoa" (S-06, conta ligada). */
  readonly cpfHash?: string
  /** O aparelho de outra persona (conta ligada por aparelho, S-06). */
  readonly aparelho?: string
  /** `admin_roles.adm` (faixas-adm): o auditor administrador, único que cria, edita, ativa e apaga faixas. */
  readonly adm?: boolean
}

export class PalcoComEquipe extends PalcoDeParticipantes {
  readonly #membros = new Map<string, Participante>()

  /**
   * `aal2`: convite vigente, como nos roteiros, e o papel ativado pelo próprio `admin mfa`. `aal1`: papel já ativado e
   * a sessão só com a senha (o 1º passo do `admin entrar`). O `cpfHash` entra depois da ativação.
   */
  async adicionarMembro(rotulo: string, papel: PapelDeTeste, opcoes: OpcoesDoMembro = {}): Promise<Participante> {
    if (opcoes.adm === true && papel !== 'auditor') throw new ErroDeUso('Só o auditor de teste pode ser administrador.')
    const { id, dados } = await this.novaConta(rotulo)
    const ativado = opcoes.aal === 'aal1'
    // A marca de administrador só entra na linha nova (`origem = 'teste'`) da conta que este palco acabou de criar.
    await this.noBanco(
      (sql) => sql`
        insert into public.admin_roles (user_id, papel, nome, origem, convite_expira_em, ativado_em, adm)
        values (${id}, ${papel}, ${nomeDoMembroDeTeste(papel)}, 'teste', now() + interval '1 hour',
                ${ativado ? sql`now()` : null}, ${opcoes.adm === true})`,
    )
    const sessao = await this.entrar(rotulo, id, dados, opcoes.aparelho)
    const membro = ativado ? sessao : { ...sessao, token: await sessaoAal2(this.ctx, this.deps, this.env, sessao) }
    const { cpfHash } = opcoes
    if (cpfHash !== undefined) {
      await this.noBanco((sql) => sql`update public.admin_roles set cpf_hash = ${cpfHash} where user_id = ${id}`)
    }
    this.#membros.set(rotulo, membro)
    return membro
  }

  /** Um serviço com a sessão e o contexto da persona: `palco.chamar(conta.resumo)(p)`. Registros observados (P-154). */
  chamar<S, C extends CodigoErro>(servico: Servico<S, C>) {
    return (p: Participante, entrada: unknown = {}) =>
      this.registros.observar(() => servico(this.deps, { entrada, token: p.token, ctx: p.ctx }))
  }

  membro(rotulo: string): Participante {
    const m = this.#membros.get(rotulo)
    if (m === undefined) throw new ErroDeUso(`Membro da equipe ${rotulo} não preparado.`)
    return m
  }

  /** Saldo inicial de cada um (cupom aprovado + crédito no livro-razão, como a `fase1`). Prende a conta no dev (P-076). */
  async creditar(participantes: readonly Participante[], pontos: number): Promise<void> {
    const amb = await Ambiente.abrir(this.ctx, 1)
    try {
      await amb.creditar(
        participantes.map((p) => p.uid),
        pontos,
      )
    } finally {
      await amb.encerrar()
    }
  }

  /** Prêmio de teste ativo; quem chama o desativa no fim (`desativarPremio`). */
  async criarPremio(faixa: number, estoque: number): Promise<number> {
    const amb = await Ambiente.abrir(this.ctx, 1)
    try {
      return Number(await amb.criarProdutoDeResgate(faixa, estoque))
    } finally {
      await amb.encerrar()
    }
  }

  async desativarPremio(id: number): Promise<void> {
    await this.noBanco((sql) => sql`update public.reward_products set ativo = false where id = ${id}`)
  }

  /** `resgate pedir` pelo serviço (desligado na S-09: tem de voltar `resgate_desativado`). */
  pedirResgate(p: Participante, premioId: number) {
    const entrada = { premio_id: premioId }
    return this.registros.observar(() => resgate.pedir(this.deps, { entrada, token: p.token, ctx: p.ctx }))
  }

  /** `conta endereco definir` pelo serviço, com a senha da persona (reautenticação) e um endereço sintético. */
  definirEndereco(p: Participante) {
    const endereco = {
      cep: '01001000',
      logradouro: 'Rua de Teste',
      numero: String(randomInt(1, 9999)),
      bairro: 'Centro',
      cidade: 'São Paulo',
      uf: 'SP',
    }
    const entrada = { turnstile: TOKEN_DE_TESTE_TURNSTILE, endereco, senha: this.senhaDe(p) }
    return this.registros.observar(() => conta.definirEndereco(this.deps, { entrada, token: p.token, ctx: p.ctx }))
  }

  /**
   * `conta dados` pelo serviço (S-11), com a senha da persona e um nome e um celular sintéticos. S-12: com o endereço
   * também no perfil, o banco libera os brindes que esperavam (`brindes_liberados`).
   */
  definirCelular(p: Participante, celular: string = CELULAR_SINTETICO) {
    const entrada = {
      turnstile: TOKEN_DE_TESTE_TURNSTILE,
      nome: 'Teste Ataque Celular',
      nascimento: '1990-01-15',
      celular,
      senha: this.senhaDe(p),
    }
    return this.registros.observar(() => conta.alterarDados(this.deps, { entrada, token: p.token, ctx: p.ctx }))
  }

  /** O brinde `id` como o banco o guarda (status, cópias do endereço e do celular, linha do tempo e fila de e-mails). */
  brindeNoBanco(id: number): Promise<BrindeNoBanco> {
    return this.noBanco((sql) => lerBrindeNoBanco(sql, id))
  }

  /**
   * Um brinde da faixa, como a aprovação o concede (`private.conceder_brinde` e a reserva da unidade). S-12
   * (regulamento vs3): nasce `solicitado` se o perfil já tem endereço e celular, e `disponivel` (aguardando) se falta
   * um deles. Preparo de cenário (a concessão pela aprovação é provada no pgTAP). Devolve o id.
   */
  async concederBrinde(p: Participante, premioId: number): Promise<number> {
    const [linha] = await this.noBanco(
      (sql) => sql<{ id: number }[]>`
        select private.conceder_brinde(${p.uid}, w.id, w.nome, w.faixa_pontos, ${p.uid})::int as id
          from public.reward_products w where w.id = ${premioId}`,
    )
    await this.noBanco((sql) => sql`update public.reward_products set reservado = reservado + 1 where id = ${premioId}`)
    if (linha === undefined) throw new ErroDeUso('brinde de teste não concedido')
    return linha.id
  }
}
