/**
 * Ambiente dos ataques que precisam de dados gravados e de sessões simultâneas (corridas).
 *
 * Cada "sessão" é uma transação própria que assume o papel e as credenciais de um usuário, do mesmo jeito que a API
 * do Supabase faz a cada requisição. É no banco que uma corrida se decide, então é ali que ela é atacada.
 *
 * Os dados criados ficam marcados como teste (`origem = 'teste'`, e-mail `@teste.local`, nome `[teste]`) para a
 * limpeza da Fase 11 (D28). No CI, o alvo é um Postgres descartável.
 */
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import postgres from 'postgres'
import { carregarEnv } from '@baly/core/config'
import { criarClienteAdmin } from '@baly/core/db'
import { destinoDoBanco } from '../banco/destino.ts'
import { conectarPeloAmbiente } from '../banco/executor.ts'
import type { Sql } from '../banco/executor.ts'
import type { ContextoDeAtaque } from './tipos.ts'

const CIFRA_FICTICIA = 'v1:aXY=:Y2lmcmE=:dGFn'

/**
 * Senha das contas de teste criadas pela API de administração: 192 bits sorteados mais uma letra e um dígito. O Auth
 * exige letras e números (`password_requirements = "letters_digits"`): sem o sufixo, cerca de 1 senha em 230 sai sem
 * dígito e o Auth recusa a conta (HTTP 422), o que derrubava as corridas de resgate, que criam centenas de contas.
 */
export function senhaDeTeste(): string {
  return `${randomBytes(24).toString('base64url')}a1`
}

export type Tentativa<T> = { readonly ok: true; readonly valor: T } | { readonly ok: false; readonly erro: string }

/**
 * `lock_timeout` (SQLSTATE 55P03): a trava de 2 s das funções de escrita esgotou com muita disputa. É recusa por
 * concorrência (nada foi gravado) e aparece com este nome na contagem, nunca escondida.
 */
export const TRAVA_OCUPADA = 'lock_timeout_55P03'

export interface Sessao {
  readonly sub?: string
  readonly papel: 'authenticated' | 'service_role'
  readonly aal?: 'aal1' | 'aal2'
}

/** Dígito verificador da chave NFC-e (módulo 11, valor = ASCII − 48). Só para gerar chaves de teste. */
function dvDaChave(base: string): number {
  let soma = 0
  let peso = 2
  for (let i = base.length - 1; i >= 0; i--) {
    soma += (base.charCodeAt(i) - 48) * peso
    peso = peso === 9 ? 2 : peso + 1
  }
  const resto = soma % 11
  return resto < 2 ? 0 : 11 - resto
}

export class Ambiente {
  /** Identificador da execução: separa os dados de uma rodada dos de outra. */
  readonly execucao = randomBytes(4).toString('hex')
  readonly sql: Sql
  private readonly local: boolean
  private readonly ctx: ContextoDeAtaque
  private aamm = ''

  private constructor(sql: Sql, local: boolean, ctx: ContextoDeAtaque) {
    this.sql = sql
    this.local = local
    this.ctx = ctx
  }

  static async abrir(ctx: ContextoDeAtaque, conexoes: number): Promise<Ambiente> {
    const local = destinoDoBanco(ctx.env).modo === 'local'
    const sql = await conectarPeloAmbiente(ctx.raiz, ctx.env, conexoes)
    return new Ambiente(sql, local, ctx)
  }

  async encerrar(): Promise<void> {
    await this.sql.end({ timeout: 5 })
  }

  /** Roda `acao` numa transação própria, com o papel e as credenciais da sessão. Erro do banco vira resultado. */
  async como<T>(sessao: Sessao, acao: (tx: postgres.TransactionSql) => Promise<T>): Promise<Tentativa<T>> {
    const credenciais = JSON.stringify({ sub: sessao.sub, role: sessao.papel, aal: sessao.aal ?? 'aal1' })
    try {
      const valor = await this.sql.begin(async (tx) => {
        await tx`select set_config('request.jwt.claims', ${credenciais}, true)`
        await tx.unsafe(`set local role ${sessao.papel}`)
        return acao(tx)
      })
      return { ok: true, valor: valor as T }
    } catch (erro) {
      if (!(erro instanceof postgres.PostgresError)) return { ok: false, erro: 'erro_de_conexao' }
      return { ok: false, erro: erro.code === '55P03' ? TRAVA_OCUPADA : erro.message }
    }
  }

  /** Chave NFC-e válida e inédita, dentro do período da campanha. */
  async chave(): Promise<string> {
    if (this.aamm === '') {
      const [linha] = await this.sql<{ inicio: string }[]>`
        select valor #>> '{}' as inicio from public.settings where chave = 'compras_inicio'`
      const inicio = linha?.inicio ?? ''
      this.aamm = inicio.slice(2, 4) + inicio.slice(5, 7)
    }
    const numero = String(randomInt(1, 999_999_999)).padStart(9, '0')
    const codigo = String(randomInt(0, 99_999_999)).padStart(8, '0')
    const base = `35${this.aamm}1122233300018165999${numero}1${codigo}`
    return base + String(dvDaChave(base))
  }

  /** Contas de participante fictícias. No projeto ligado, pelo caminho oficial (API de administração do Auth). */
  async criarParticipantes(quantidade: number): Promise<string[]> {
    const ids: string[] = []
    if (this.local) {
      for (let i = 0; i < quantidade; i++) ids.push(randomUUID())
      await this.sql`
        insert into auth.users (id, email)
        select id, 'ataque-' || ${this.execucao} || '-' || id || '@teste.local' from unnest(${ids}::uuid[]) as id`
    } else {
      const admin = criarClienteAdmin(carregarEnv(this.ctx.env))
      for (let i = 0; i < quantidade; i++) {
        const { data, error } = await admin.auth.admin.createUser({
          email: `ataque-${this.execucao}-${randomUUID()}@teste.local`,
          password: senhaDeTeste(),
          email_confirm: true,
        })
        if (error !== null) throw new Error(`não foi possível criar a conta de teste (HTTP ${String(error.status)})`)
        ids.push(data.user.id)
      }
    }
    const perfis = ids.map((id) => ({
      id,
      nome: '[teste] Participante',
      cpf_hash: createHash('sha256').update(id).digest('hex'),
      cpf_enc: CIFRA_FICTICIA,
      nascimento: '1990-01-15',
      telefone_enc: CIFRA_FICTICIA,
      origem: 'teste',
    }))
    await this.sql`insert into public.profiles ${this.sql(perfis)}`
    return ids
  }

  /**
   * Contas da equipe fictícias: como as de participante, mas **sem perfil** (S-02: quem tem papel não tem perfil, e
   * vice-versa). O papel vem depois, por `darPapel`.
   */
  async criarContasDaEquipe(quantidade: number): Promise<string[]> {
    const ids: string[] = []
    if (this.local) {
      for (let i = 0; i < quantidade; i++) ids.push(randomUUID())
      await this.sql`
        insert into auth.users (id, email)
        select id, 'equipe-' || ${this.execucao} || '-' || id || '@teste.local' from unnest(${ids}::uuid[]) as id`
      return ids
    }
    const admin = criarClienteAdmin(carregarEnv(this.ctx.env))
    for (let i = 0; i < quantidade; i++) {
      const { data, error } = await admin.auth.admin.createUser({
        email: `equipe-${this.execucao}-${randomUUID()}@teste.local`,
        password: senhaDeTeste(),
        email_confirm: true,
      })
      if (error !== null) throw new Error(`não foi possível criar a conta de teste (HTTP ${String(error.status)})`)
      ids.push(data.user.id)
    }
    return ids
  }

  /**
   * Dá um papel do painel a contas de teste, já ativado (como depois do cadastro do TOTP): desde a `d34_infra`, papel
   * sem `ativado_em` não vale (S-02).
   */
  async darPapel(ids: readonly string[], papel: string): Promise<void> {
    const ativadoEm = new Date()
    const linhas = ids.map((user_id) => ({ user_id, papel, origem: 'teste', ativado_em: ativadoEm }))
    await this.sql`insert into public.admin_roles ${this.sql(linhas)}`
  }

  /** Cupom gravado direto, já no estado pedido. Devolve o id. */
  async criarCupom(
    userId: string,
    pontos: number,
    status: 'em_analise' | 'aprovado',
    criadoEm?: Date,
  ): Promise<string> {
    const chave = await this.chave()
    const [linha] = await this.sql<{ id: string }[]>`
      insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, status, pontos_declarados,
                                   pontos_aprovados, reviewed_at, created_at)
      values (${userId}, ${chave}, ${chave.slice(6, 20)}, 'SP', ${chave.slice(2, 6)}, ${chave.slice(22, 25)},
              ${chave.slice(25, 34)}, ${status}, ${pontos}, ${status === 'aprovado' ? pontos : null},
              ${status === 'aprovado' ? this.sql`now()` : null}, ${criadoEm ?? this.sql`now()`})
      returning id`
    if (linha === undefined) throw new Error('cupom de teste não foi criado')
    await this.sql`
      insert into public.receipt_items (receipt_id, user_id, sku, qtd, pontos_unit)
      values (${linha.id}, ${userId}, 'trad', 1, ${pontos})`
    return linha.id
  }

  /**
   * Cupom em análise com item, foto e upload processado, gravados direto (como na 013 do pgTAP): o auditor precisa ver
   * a foto antes de decidir (S-06, regra 6). Sem o limite de 5 envios por dia, para as corridas de aprovação (S-09).
   * Devolve o id do cupom e o `foto_id` (id do upload) da moderação.
   */
  async criarCupomComFoto(userId: string, pontos: number): Promise<{ id: string; foto: string }> {
    const id = await this.criarCupom(userId, pontos, 'em_analise')
    const foto = randomUUID()
    const caminho = `${userId}/${foto}.jpg`
    const [linha] = await this.sql<{ id: string }[]>`
      insert into private.receipt_photos (receipt_id, user_id, path, ordem, bytes, largura, altura, sha256)
      values (${id}, ${userId}, ${caminho}, 1, 1000, 100, 100, ${randomBytes(32).toString('hex')})
      returning id`
    if (linha === undefined) throw new Error('foto de teste não foi gravada')
    await this.sql`
      insert into private.uploads_emitidos (id, user_id, path, status, photo_id, ip_hash, expira_em, processado_em)
      values (${foto}, ${userId}, ${caminho}, 'processado', ${linha.id}, ${randomBytes(32).toString('hex')}, now(), now())`
    return { id, foto }
  }

  /** Saldo inicial: um cupom aprovado e o crédito correspondente no livro-razão. */
  async creditar(ids: readonly string[], pontos: number): Promise<void> {
    for (const id of ids) {
      const cupom = await this.criarCupom(id, pontos, 'aprovado')
      await this.sql`
        insert into public.points_ledger (user_id, tipo, valor, receipt_id)
        values (${id}, 'credito_cupom', ${pontos}, ${cupom})`
    }
  }

  async criarProdutoDeResgate(faixa: number, estoque: number): Promise<string> {
    const [linha] = await this.sql<{ id: string }[]>`
      insert into public.reward_products (nome, faixa_pontos, modelo, estoque_total)
      values (${`[teste] ataque ${this.execucao}`}, ${faixa}, 'Modelo de teste', ${estoque})
      returning id`
    if (linha === undefined) throw new Error('produto de teste não foi criado')
    return linha.id
  }

  /** Tira o produto de teste da vitrine pública assim que o cenário termina. */
  async desativarProduto(id: string): Promise<void> {
    await this.sql`update public.reward_products set ativo = false where id = ${id}`
  }

  /**
   * Sessão real da conta de teste em `auth.sessions` (D34: as funções de escrita conferem `p_user_id` + `p_session_id`
   * no banco). `tests.sessao()` só é executável pelo dono do banco, que é quem esta conexão usa. Devolve o session_id.
   */
  async sessao(userId: string): Promise<string> {
    const [linha] = await this.sql<{ sid: string }[]>`select tests.sessao(${userId})::text as sid`
    if (linha === undefined) throw new Error('sessão de teste não foi criada')
    return linha.sid
  }

  /**
   * Sessão da equipe como depois do `admin entrar` com TOTP: `aal2`, criada agora, com o `amr` de TOTP e um fator
   * verificado (`tests.sessao(uid, 'aal2', '0', true)`). Com o papel ativado, é o que `private.papel` exige.
   */
  async sessaoDaEquipe(userId: string): Promise<string> {
    const [linha] = await this.sql<{ sid: string }[]>`
      select tests.sessao(${userId}, 'aal2', interval '0', true)::text as sid`
    if (linha === undefined) throw new Error('sessão de teste da equipe não foi criada')
    return linha.sid
  }

  /**
   * Foto pelo mesmo caminho do servidor (`cupom url` → `cupom processar`, S-03): `issue_upload` → `claim_upload` →
   * `register_receipt_photo`, como `service_role` e com a sessão da conta. IP sorteado por foto (a cota é de 60 por IP
   * por hora), sem aparelho. Devolve o id do upload, que é o `foto_id` do envio.
   */
  async registrarFoto(userId: string, sessionId: string): Promise<string> {
    const ipHash = randomBytes(32).toString('hex')
    const [sha256, sha256Original] = [randomBytes(32).toString('hex'), randomBytes(32).toString('hex')]
    let recusa = 'sem resposta'
    const resultado = await this.como({ papel: 'service_role' }, async (tx) => {
      const [emitido] = await tx<{ r: { ok: boolean; id?: string; motivo?: string } }[]>`
        select public.issue_upload(${userId}, ${sessionId}, ${ipHash}, null) as r`
      const upload = emitido?.r.ok === true ? emitido.r.id : undefined
      if (upload === undefined) {
        recusa = emitido?.r.motivo ?? recusa
        return null
      }
      await tx`select public.claim_upload(${userId}, ${sessionId}, ${upload})`
      await tx`
        select public.register_receipt_photo(${userId}, ${sessionId}, ${upload}, 412000, 1500, 2000, ${sha256},
                                             ${sha256Original})`
      return upload
    })
    if (!resultado.ok || resultado.valor === null) {
      throw new Error(`foto de teste não foi registrada (${resultado.ok ? recusa : resultado.erro})`)
    }
    return resultado.valor
  }
}

/** Conta quantas tentativas terminaram de cada jeito: `ok` ou o código do erro. */
export function contar(tentativas: readonly Tentativa<unknown>[]): Record<string, number> {
  const contagem: Record<string, number> = {}
  for (const t of tentativas) {
    const chave = t.ok ? 'ok' : t.erro
    contagem[chave] = (contagem[chave] ?? 0) + 1
  }
  return contagem
}
