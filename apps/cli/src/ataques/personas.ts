/**
 * Personas sintéticas dos ataques, da matriz e dos roteiros (skill testes §4; plano v3 §8).
 *
 * Cada persona é uma conta nova a cada execução: CPF gerado com DV, e-mail `@teste.local`, IP e aparelho sintéticos
 * próprios (senão todas as personas da mesma máquina viram "conta ligada"). A conta nasce pela API de administração
 * do Auth, já confirmada (o projeto só envia 2 e-mails por hora), e a sessão é real: `signInWithPassword` com a chave
 * publicável, como o participante entraria, com o JWT conferido (`getClaims`) e o `session_id` presente.
 *
 * Toda conta leva a marca de teste em `app_metadata` (que só a chave secreta grava) e é apagada no fim por
 * `LoteDePersonas.limpar()`, que só apaga o que o próprio lote criou e ainda traz a marca da execução.
 */
import { randomBytes, randomUUID } from 'node:crypto'
import { criarClienteAdmin, criarClientePublico } from '@baly/core/db'
import { ErroDeUso } from '../saida.ts'
import { tokenTurnstileDeTeste } from './alvo.ts'
import type { AlvoDaApi } from './alvo.ts'
import { gerarCpf, mascararCpf } from './cpf.ts'

export const DOMINIO_DE_TESTE = '@teste.local'

/**
 * Produto dos cupons dos ataques: Baly Tradicional 473 ml, 3 pontos por unidade (Anexo I do regulamento, migração
 * `regulamento_oficial`; os SKUs provisórios `trad`, `limao`, `fardo`… ficaram inativos).
 */
export const SKU_DE_TESTE = 'trad_473'

export interface MarcaDeTeste {
  readonly origem: 'teste'
  readonly execucao: string
}

export interface DadosSinteticos {
  readonly email: string
  readonly senha: string
  /** Só dígitos, com DV válido. Nunca sai da CLI inteiro. */
  readonly cpf: string
  /** Endereço de documentação (RFC 3849, 2001:db8::/32): nunca é de alguém, e cada persona cai num /64 próprio. */
  readonly ip: string
  /** Identificador de aparelho, como o navegador guardaria. */
  readonly aparelho: string
  readonly userAgent: string
}

/** IPv6 de documentação com 96 bits sorteados: personas diferentes nunca dividem a mesma faixa. */
export function ipSintetico(): string {
  const grupos = Array.from({ length: 6 }, () => randomBytes(2).toString('hex'))
  return ['2001', 'db8', ...grupos].join(':')
}

export function gerarDadosSinteticos(execucao: string, rotulo: string): DadosSinteticos {
  const sufixo = randomBytes(3).toString('hex')
  return {
    email: `persona-${execucao}-${rotulo}-${sufixo}${DOMINIO_DE_TESTE}`,
    // 128 bits sorteados, só letras e números (35 caracteres): passa na regra do Auth e na do `conta criar` (S-01).
    senha: `${randomBytes(16).toString('hex')}Aa1`,
    cpf: gerarCpf(),
    ip: ipSintetico(),
    aparelho: randomUUID(),
    userAgent: `baly-cli-persona/1 (${execucao})`,
  }
}

export interface SessaoDaPersona {
  readonly userId: string
  readonly sessionId: string
  readonly accessToken: string
  readonly aal: string
}

/** Contexto da requisição que o adaptador monta para os serviços (`IpConfiavel`, user-agent e aparelho). */
export interface ContextoDaPersona {
  readonly ip: string
  readonly userAgent: string
  readonly aparelho: string
}

/**
 * Persona com sessão. Senha, CPF e token ficam em campos privados: `JSON.stringify` e a saída da CLI só veem o
 * resumo mascarado de `toJSON()`.
 */
export class Persona {
  readonly rotulo: string
  readonly userId: string
  readonly sessionId: string
  readonly contexto: ContextoDaPersona
  readonly #dados: DadosSinteticos
  readonly #sessao: SessaoDaPersona

  constructor(rotulo: string, dados: DadosSinteticos, sessao: SessaoDaPersona) {
    this.rotulo = rotulo
    this.userId = sessao.userId
    this.sessionId = sessao.sessionId
    this.contexto = { ip: dados.ip, userAgent: dados.userAgent, aparelho: dados.aparelho }
    this.#dados = dados
    this.#sessao = sessao
  }

  get email(): string {
    return this.#dados.email
  }

  get senha(): string {
    return this.#dados.senha
  }

  get cpf(): string {
    return this.#dados.cpf
  }

  get accessToken(): string {
    return this.#sessao.accessToken
  }

  toJSON() {
    return {
      rotulo: this.rotulo,
      cpf: mascararCpf(this.#dados.cpf),
      aal: this.#sessao.aal,
      jwt_com_session_id: this.sessionId !== '',
      ip: this.contexto.ip,
      aparelho: this.contexto.aparelho,
    }
  }
}

/** O que o lote precisa do Auth. Injetável nos testes; a implementação real é `provedorSupabase`. */
export interface ProvedorDeContas {
  /** Cria a conta já confirmada e devolve o id. */
  criar(email: string, senha: string, marca: MarcaDeTeste): Promise<string>
  entrar(email: string, senha: string): Promise<SessaoDaPersona>
  /** E-mail e `app_metadata` atuais da conta, lidos de novo antes de apagar. */
  conta(id: string): Promise<{ readonly email: string | null; readonly marca: unknown }>
  apagar(id: string): Promise<void>
}

export interface RelatorioDeLimpeza {
  readonly criadas: number
  readonly apagadas: number
  /** Contas que ficaram para trás, pelo início do id. Nunca traz e-mail, CPF ou senha. */
  readonly falhas: readonly string[]
}

function marcaConfere(marca: unknown, execucao: string): boolean {
  if (typeof marca !== 'object' || marca === null) return false
  const { origem, execucao: daConta } = marca as Record<string, unknown>
  return origem === 'teste' && daConta === execucao
}

const inicioDoId = (id: string) => id.slice(0, 8)

/** Contas de teste de uma execução: cria, guarda o que criou e apaga só isso no fim. */
export class LoteDePersonas {
  readonly execucao: string
  readonly #provedor: ProvedorDeContas
  /** id → e-mail das contas que este lote criou e ainda não apagou. */
  readonly #criadas = new Map<string, string>()
  #total = 0

  constructor(provedor: ProvedorDeContas, execucao: string = randomBytes(4).toString('hex')) {
    this.#provedor = provedor
    this.execucao = execucao
  }

  async criar(rotulo: string): Promise<Persona> {
    const dados = gerarDadosSinteticos(this.execucao, rotulo)
    const id = await this.#provedor.criar(dados.email, dados.senha, { origem: 'teste', execucao: this.execucao })
    // Registrada antes de entrar: se a sessão falhar, a conta ainda é apagada no fim.
    this.#criadas.set(id, dados.email)
    this.#total++
    const sessao = await this.#provedor.entrar(dados.email, dados.senha)
    if (sessao.userId !== id) throw new ErroDeUso(`A sessão de ${rotulo} não é da conta de teste criada.`)
    if (sessao.sessionId === '') throw new ErroDeUso(`O JWT de ${rotulo} não traz session_id.`)
    return new Persona(rotulo, dados, sessao)
  }

  /** Apaga as contas criadas, conferindo de novo e-mail e marca. Nunca lança: o que sobrar vem em `falhas`. */
  async limpar(): Promise<RelatorioDeLimpeza> {
    const falhas: string[] = []
    for (const [id, email] of [...this.#criadas]) {
      try {
        const atual = await this.#provedor.conta(id)
        const deTeste = atual.email === email && email.endsWith(DOMINIO_DE_TESTE)
        if (!deTeste || !marcaConfere(atual.marca, this.execucao)) {
          falhas.push(`${inicioDoId(id)}: não apagada, o e-mail ou a marca de teste não conferem`)
          continue
        }
        await this.#provedor.apagar(id)
        this.#criadas.delete(id)
      } catch (erro) {
        const motivo = erro instanceof ErroDeUso ? erro.message : 'erro inesperado'
        falhas.push(`${inicioDoId(id)}: não apagada (${motivo})`)
      }
    }
    return { criadas: this.#total, apagadas: this.#total - this.#criadas.size, falhas }
  }
}

interface ErroDoAuth {
  readonly status?: number | undefined
  readonly code?: string | undefined
}

/** Só o status HTTP e o código do Auth: a mensagem pode ecoar o que foi enviado. */
function descreverErroDoAuth(acao: string, erro: ErroDoAuth): ErroDeUso {
  return new ErroDeUso(`Não foi possível ${acao} (HTTP ${String(erro.status ?? '?')}, ${erro.code ?? 'sem código'}).`)
}

/**
 * Contas pelo Auth do alvo: administração com a chave secreta, entrada com a chave publicável. A entrada manda o token
 * fictício do Turnstile ao CAPTCHA do Auth (ligado pelo `config push`; desligado, o Auth o ignora): só no dev e na
 * pilha local, e o alvo é conferido aqui, antes de qualquer requisição (P-047).
 */
export function provedorSupabase(alvo: AlvoDaApi): ProvedorDeContas {
  const captchaToken = tokenTurnstileDeTeste(alvo)
  const admin = criarClienteAdmin({ SUPABASE_URL: alvo.url, SUPABASE_SECRET_KEY: alvo.chaveSecreta })
  return {
    async criar(email, senha, marca) {
      const { data, error } = await admin.auth.admin.createUser({
        email,
        password: senha,
        email_confirm: true,
        app_metadata: marca,
      })
      if (error !== null) throw descreverErroDoAuth('criar a conta de teste', error)
      return data.user.id
    },

    async entrar(email, senha) {
      // Um cliente por entrada: nenhuma sessão é compartilhada entre personas.
      const publico = criarClientePublico({ SUPABASE_URL: alvo.url, SUPABASE_PUBLISHABLE_KEY: alvo.chavePublicavel })
      const entrada = await publico.auth.signInWithPassword({
        email,
        password: senha,
        options: { captchaToken },
      })
      if (entrada.error !== null) throw descreverErroDoAuth('entrar com a conta de teste', entrada.error)
      const token = entrada.data.session.access_token
      const conferido = await publico.auth.getClaims(token)
      if (conferido.error !== null) throw descreverErroDoAuth('conferir o JWT da conta de teste', conferido.error)
      if (conferido.data === null) throw new ErroDeUso('O Auth não devolveu as claims do JWT da conta de teste.')
      // Lidas como desconhecidas: o tipo da biblioteca promete as claims, mas quem decide é o JWT que chegou.
      const claims: Readonly<Record<string, unknown>> = conferido.data.claims
      const texto = (valor: unknown) => (typeof valor === 'string' ? valor : '')
      if (claims.role !== 'authenticated') throw new ErroDeUso('O JWT da conta de teste não tem o papel authenticated.')
      return {
        userId: texto(claims.sub),
        sessionId: texto(claims.session_id),
        accessToken: token,
        aal: texto(claims.aal),
      }
    },

    async conta(id) {
      const { data, error } = await admin.auth.admin.getUserById(id)
      if (error !== null) throw descreverErroDoAuth('ler a conta de teste', error)
      return { email: data.user.email ?? null, marca: data.user.app_metadata }
    },

    async apagar(id) {
      const { error } = await admin.auth.admin.deleteUser(id)
      if (error !== null) throw descreverErroDoAuth('apagar a conta de teste', error)
    },
  }
}
