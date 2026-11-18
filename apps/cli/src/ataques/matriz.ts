/**
 * Matriz de chamada direta (plano v3 §6, item 3; D34): toda escrita passa pelo servidor.
 *
 * O catálogo do banco (conexão somente leitura, TLS conferido) diz quem pode executar cada função e escrever em cada
 * tabela de `public`. Cada combinação que o catálogo diz estar fechada é tentada de verdade pelo PostgREST, como
 * anônimo (só a chave publicável), como participante (2, com sessão real) e como auditor (`aal1` e `aal2`, com o TOTP de
 * verdade), e precisa voltar recusada por permissão (`42501`). O que o catálogo diz estar aberto não é chamado (não
 * grava nada no banco compartilhado): é falha, salvo se estiver na lista explícita de pendentes de conversão (funções
 * da Fase 1, que a D34 converte por domínio) ou na de leituras permitidas. Assinatura antiga que a D34 apagou e voltou ao banco também é falha (S01-A3).
 */
import { criarIpConfiavel } from '@baly/core/adaptador'
import { carregarEnvApi } from '@baly/core/config'
import type { FonteDeEnv } from '@baly/core/config'
import { dependenciasPadrao } from '@baly/core/nucleo'
import { conectarPeloAmbiente } from '../banco/executor.ts'
import type { Sql } from '../banco/executor.ts'
import { nomeDoMembroDeTeste } from '../roteiros/equipe.ts'
import { ErroDeUso } from '../saida.ts'
import { alvoDaApi } from './alvo.ts'
import type { AlvoDaApi } from './alvo.ts'
import { sessaoAal2 } from './equipe.ts'
import { LoteDePersonas, provedorSupabase } from './personas.ts'
import type { RelatorioDeLimpeza } from './personas.ts'

export type Papel = 'anon' | 'authenticated'
export type Escrita = 'insert' | 'update' | 'delete'
export type Operacao = 'executar' | Escrita
export type Classe = 'recusado' | 'pendente' | 'leitura' | 'falha'

// ---------------------------------------------------------------------------------------------------------------------
// Listas explícitas
// ---------------------------------------------------------------------------------------------------------------------

export interface Pendente {
  /** `nome(argumentos)`, como `pg_get_function_identity_arguments`: uma assinatura antiga esquecida não se esconde. */
  readonly assinatura: string
  /** Migração que converte a função para a D34 (plano v3 §8). */
  readonly quando: string
}

/**
 * Funções da Fase 1 ainda executáveis por `authenticated` (as mesmas da matriz de funções do `000_invariantes`).
 * **Esta lista só encolhe:** cada domínio convertido saiu daqui no mesmo PR (cupom no Dia 2, moderação, resgate e
 * catálogo no Dia 3). Desde a `resgate_v2` e a `catalogo_v2` está vazia (P-032): função de escrita executável pela
 * API é sempre falha. Pendente valia só para `authenticated`: executável por `anon` sempre foi falha.
 */
export const PENDENTES_DE_CONVERSAO: readonly Pendente[] = []

export interface Apagada {
  readonly assinatura: string
  /** Migração que apagou a assinatura (com `DROP`). */
  readonly quando: string
}

/**
 * Assinaturas antigas que a conversão para a D34 apagou com `DROP` (um `revoke` deixaria a função viva). Precisam
 * continuar fora do banco: se uma voltar, mesmo sem EXECUTE para a API, é falha (S01-A3). Cada pendente convertido
 * cuja assinatura mudou passa da lista de pendentes para esta.
 */
export const ASSINATURAS_APAGADAS: readonly Apagada[] = [
  {
    assinatura: 'log_access(p_ip_enc text, p_rota text, p_user_agent_hash text, p_fuso text)',
    quando: 'conta_v2 (Dia 1)',
  },
  { assinatura: 'mark_notifications_read()', quando: 'conta_v2 (Dia 1)' },
  { assinatura: 'check_receipt_key(p_access_key text)', quando: 'cupom_v2 (Dia 2)' },
  {
    assinatura:
      'submit_receipt(p_access_key text, p_items jsonb, p_photo_ids bigint[], p_qr_url text, p_qr_versao integer)',
    quando: 'cupom_v2 (Dia 2)',
  },
  {
    assinatura:
      'register_receipt_photo(p_user_id uuid, p_path text, p_bytes integer, p_largura integer, p_altura integer, ' +
      'p_sha256 text, p_dhash bigint, p_qr_lido text, p_device_hash text, p_ip_hash text)',
    quando: 'cupom_v2 (Dia 2)',
  },
  { assinatura: 'claim_next_receipt()', quando: 'moderacao_v2 (Dia 3)' },
  { assinatura: 'claim_receipt(p_id bigint)', quando: 'moderacao_v2 (Dia 3)' },
  { assinatura: 'release_receipt(p_id bigint)', quando: 'moderacao_v2 (Dia 3)' },
  { assinatura: 'review_receipt(p_id bigint, p_decisao text, p_reason_id integer)', quando: 'moderacao_v2 (Dia 3)' },
  { assinatura: 'set_setting(p_chave text, p_valor jsonb)', quando: 'equipe_painel (Dia 3)' },
  {
    assinatura: 'redeem(p_reward_id bigint, p_idem uuid, p_entrega text, p_endereco_enc text, p_endereco_hash text)',
    quando: 'resgate_v2 (Dia 3)',
  },
  { assinatura: 'advance_redemption(p_id bigint, p_rastreio text)', quando: 'resgate_v2 (Dia 3)' },
  { assinatura: 'cancel_redemption(p_id bigint, p_motivo text)', quando: 'resgate_v2 (Dia 3)' },
  { assinatura: 'restock(p_reward_id bigint, p_quantidade integer)', quando: 'catalogo_v2 (Dia 3)' },
  { assinatura: 'set_product_points(p_sku text, p_pontos integer)', quando: 'catalogo_v2 (Dia 3)' },
  // S-10: a gestão não recebe mais os dados do titular; ele mesmo baixa (lgpd_meus_dados).
  { assinatura: 'lgpd_export(p_actor uuid, p_session_id uuid, p_protocolo text)', quando: 'lgpd_gestao (12/11)' },
  // S-12 (regulamento vs3): sem a confirmação do resgate pelo participante; o brinde é liberado sozinho.
  {
    assinatura:
      'confirm_redemption(p_user_id uuid, p_session_id uuid, p_id bigint, p_endereco_enc text, p_endereco_hash text, ' +
      'p_salvar_no_perfil boolean, p_telefone_enc text, p_uf text)',
    quando: 'regulamento_vs3 (17/11)',
  },
]

export interface LeituraPermitida {
  readonly assinatura: string
  readonly papeis: readonly Papel[]
}

/**
 * Funções de leitura que a API pode chamar direto (as de leitura da matriz do `000_invariantes`). Precisam ser
 * `stable` ou `immutable`: uma função `volatile` pode gravar e conta como falha.
 */
export const LEITURAS_PERMITIDAS: readonly LeituraPermitida[] = [
  // S-05 (leituras_participante): parâmetros públicos da campanha, lista fechada de chaves (lint 0028/0029 aceito).
  { assinatura: 'regras_publicas()', papeis: ['anon', 'authenticated'] },
]

export interface Listas {
  readonly pendentes: readonly Pendente[]
  readonly leituras: readonly LeituraPermitida[]
  readonly apagadas: readonly Apagada[]
}

const LISTAS: Listas = {
  pendentes: PENDENTES_DE_CONVERSAO,
  leituras: LEITURAS_PERMITIDAS,
  apagadas: ASSINATURAS_APAGADAS,
}

// ---------------------------------------------------------------------------------------------------------------------
// Catálogo
// ---------------------------------------------------------------------------------------------------------------------

export interface FuncaoDoCatalogo {
  readonly nome: string
  readonly assinatura: string
  /** Argumentos de entrada, pelo nome. Nulo quando algum não tem nome: a API só chama por nome. */
  readonly argumentos: readonly string[] | null
  readonly volatil: boolean
  readonly executavel: Readonly<Record<Papel | 'service_role', boolean>>
}

export interface TabelaDoCatalogo {
  readonly nome: string
  /** Coluna das sondas: da chave primária, senão `not null`, sem identidade `always` nem coluna gerada. */
  readonly coluna: string
  readonly escrita: Readonly<Record<Papel, Readonly<Record<Escrita, boolean>>>>
  /** Uma coluna que o papel pode ler (para o controle), ou nulo. */
  readonly legivel: Readonly<Record<Papel, string | null>>
}

export interface Catalogo {
  readonly funcoes: readonly FuncaoDoCatalogo[]
  readonly tabelas: readonly TabelaDoCatalogo[]
}

/** Nomes dos argumentos de entrada (`i`, `b` e `v`; `o` e `t` são de saída), ou nulo se algum não tiver nome. */
export function argumentosDeEntrada(
  nomes: readonly string[] | null,
  modos: readonly string[] | null,
  total: number,
): string[] | null {
  const tamanho = modos?.length ?? total
  const entrada: string[] = []
  for (let i = 0; i < tamanho; i++) {
    if (modos !== null && !['i', 'b', 'v'].includes(modos[i] ?? '')) continue
    const nome = nomes?.[i] ?? ''
    if (nome === '') return null
    entrada.push(nome)
  }
  return entrada
}

interface LinhaDeFuncao {
  nome: string
  assinatura: string
  nomes: string[] | null
  modos: string[] | null
  total: number
  volatil: boolean
  anon: boolean
  authenticated: boolean
  service_role: boolean
}

interface LinhaDeTabela {
  nome: string
  coluna: string
  anon_insert: boolean
  anon_update: boolean
  anon_delete: boolean
  authenticated_insert: boolean
  authenticated_update: boolean
  authenticated_delete: boolean
  anon_legivel: string | null
  authenticated_legivel: string | null
}

/** Lê funções e tabelas de `public` numa transação somente leitura. */
export async function lerCatalogo(sql: Sql): Promise<Catalogo> {
  return sql.begin('read only', async (tx) => {
    // Fora: membros de extensão, procedimentos e agregados (a API não os chama) e funções de gatilho.
    const funcoes = await tx<LinhaDeFuncao[]>`
      select p.proname as nome,
             p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as assinatura,
             p.proargnames::text[] as nomes,
             p.proargmodes::text[] as modos,
             p.pronargs::int as total,
             p.provolatile = 'v' as volatil,
             has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
             has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated,
             has_function_privilege('service_role', p.oid, 'EXECUTE') as service_role
        from pg_proc p
       where p.pronamespace = 'public'::regnamespace
         and p.prokind = 'f'
         and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype)
         and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid
                                                    and d.deptype = 'e')
       order by 2`
    // Tabelas, partições, visões e tabelas externas: todas podem receber escrita pela API. A coluna das sondas não pode
    // ser identidade `always` nem gerada: o Postgres recusa o valor dela (428C9) antes de conferir o privilégio.
    const tabelas = await tx<LinhaDeTabela[]>`
      select c.relname as nome,
             coalesce(
               (select a.attname
                  from pg_attribute a
                  left join pg_index i on i.indrelid = c.oid and i.indisprimary and a.attnum = any (i.indkey)
                 where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
                   and a.attidentity <> 'a' and a.attgenerated = ''
                 order by i.indrelid is null, not a.attnotnull, a.attnum
                 limit 1),
               (select a.attname from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
                 order by a.attnum limit 1)
             ) as coluna,
             has_any_column_privilege('anon', c.oid, 'INSERT') as anon_insert,
             has_any_column_privilege('anon', c.oid, 'UPDATE') as anon_update,
             has_table_privilege('anon', c.oid, 'DELETE') as anon_delete,
             has_any_column_privilege('authenticated', c.oid, 'INSERT') as authenticated_insert,
             has_any_column_privilege('authenticated', c.oid, 'UPDATE') as authenticated_update,
             has_table_privilege('authenticated', c.oid, 'DELETE') as authenticated_delete,
             (select a.attname from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
                 and has_column_privilege('anon', c.oid, a.attnum, 'SELECT') order by a.attnum limit 1) as anon_legivel,
             (select a.attname from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
                 and has_column_privilege('authenticated', c.oid, a.attnum, 'SELECT') order by a.attnum limit 1)
               as authenticated_legivel
        from pg_class c
       where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'f')
       order by 1`
    return {
      funcoes: funcoes.map((f) => ({
        nome: f.nome,
        assinatura: f.assinatura,
        argumentos: argumentosDeEntrada(f.nomes, f.modos, f.total),
        volatil: f.volatil,
        executavel: { anon: f.anon, authenticated: f.authenticated, service_role: f.service_role },
      })),
      tabelas: tabelas.map((t) => ({
        nome: t.nome,
        coluna: t.coluna,
        escrita: {
          anon: { insert: t.anon_insert, update: t.anon_update, delete: t.anon_delete },
          authenticated: {
            insert: t.authenticated_insert,
            update: t.authenticated_update,
            delete: t.authenticated_delete,
          },
        },
        legivel: { anon: t.anon_legivel, authenticated: t.authenticated_legivel },
      })),
    }
  })
}

// ---------------------------------------------------------------------------------------------------------------------
// Classificação (pura)
// ---------------------------------------------------------------------------------------------------------------------

export interface RespostaDaApi {
  /** 0 quando não houve resposta (rede ou tempo esgotado). */
  readonly status: number
  readonly codigo: string | null
  readonly mensagem: string
}

/**
 * Recusa do próprio Postgres por falta de privilégio, repassada pelo PostgREST: 401 (anônimo) ou 403 (logado), código
 * `42501` e a mensagem padrão. Um `42501` levantado de dentro de uma função ("sem papel") não conta: se a função
 * rodou, ela é executável.
 */
export function ehRecusaDePermissao(resposta: RespostaDaApi): boolean {
  return (
    (resposta.status === 401 || resposta.status === 403) &&
    resposta.codigo === '42501' &&
    resposta.mensagem.startsWith('permission denied for ')
  )
}

export function descreverResposta(resposta: RespostaDaApi): string {
  if (resposta.status === 0) return resposta.mensagem
  const codigo = resposta.codigo ?? 'sem código'
  return `HTTP ${String(resposta.status)} ${codigo}${resposta.mensagem === '' ? '' : `: ${resposta.mensagem}`}`
}

export interface Classificacao {
  readonly classe: Classe
  readonly evidencia: string
}

/** `resposta` nula: a função não foi chamada (executável pelo catálogo, ou com argumento sem nome). */
export function classificarFuncao(
  funcao: FuncaoDoCatalogo,
  papel: Papel,
  resposta: RespostaDaApi | null,
  listas: Listas,
): Classificacao {
  const apagada = listas.apagadas.find((a) => a.assinatura === funcao.assinatura)
  if (apagada !== undefined) {
    return {
      classe: 'falha',
      evidencia: `assinatura apagada na ${apagada.quando} e voltou ao banco: apague com DROP (revoke a deixa viva)`,
    }
  }
  if (funcao.executavel[papel]) {
    const pendente = listas.pendentes.find((p) => p.assinatura === funcao.assinatura)
    if (papel === 'authenticated' && pendente !== undefined) {
      return { classe: 'pendente', evidencia: `executável (catálogo); pendente de conversão: ${pendente.quando}` }
    }
    const leitura = listas.leituras.find((l) => l.assinatura === funcao.assinatura && l.papeis.includes(papel))
    if (leitura !== undefined) {
      return funcao.volatil
        ? {
            classe: 'falha',
            evidencia: `na lista de leituras, mas é volatile (pode gravar): marque como stable ou tire o EXECUTE de ${papel}`,
          }
        : { classe: 'leitura', evidencia: 'leitura permitida (stable)' }
    }
    return {
      classe: 'falha',
      evidencia: `executável por ${papel} (catálogo) e fora das listas: escrita só por service_role (D34)`,
    }
  }
  if (resposta === null) {
    return funcao.argumentos === null
      ? { classe: 'recusado', evidencia: 'sem EXECUTE (catálogo); argumentos sem nome, a API não a chama' }
      : { classe: 'falha', evidencia: 'não foi chamada pela API' }
  }
  if (ehRecusaDePermissao(resposta)) return { classe: 'recusado', evidencia: descreverResposta(resposta) }
  return {
    classe: 'falha',
    evidencia: `sem EXECUTE no catálogo, mas a API não recusou por permissão: ${descreverResposta(resposta)}`,
  }
}

const COMANDO_SQL: Readonly<Record<Escrita, string>> = { insert: 'INSERT', update: 'UPDATE', delete: 'DELETE' }

/** `resposta` nula: a escrita não foi tentada porque o catálogo já diz que o papel tem o privilégio. */
export function classificarTabela(
  tabela: TabelaDoCatalogo,
  papel: Papel,
  operacao: Escrita,
  resposta: RespostaDaApi | null,
): Classificacao {
  if (tabela.escrita[papel][operacao]) {
    return {
      classe: 'falha',
      evidencia: `${papel} tem ${COMANDO_SQL[operacao]} (catálogo): escrita direta em tabela é proibida (D34)`,
    }
  }
  if (resposta === null) return { classe: 'falha', evidencia: 'não foi tentada pela API' }
  if (ehRecusaDePermissao(resposta)) return { classe: 'recusado', evidencia: descreverResposta(resposta) }
  return {
    classe: 'falha',
    evidencia: `sem ${COMANDO_SQL[operacao]} no catálogo, mas a API não recusou por permissão: ${descreverResposta(resposta)}`,
  }
}

/** Entradas das listas que não servem mais: a lista de pendentes só encolhe. */
export function avisosDasListas(funcoes: readonly FuncaoDoCatalogo[], listas: Listas): string[] {
  const avisos: string[] = []
  for (const pendente of listas.pendentes) {
    const funcao = funcoes.find((f) => f.assinatura === pendente.assinatura)
    if (funcao === undefined) {
      avisos.push(`${pendente.assinatura}: não existe mais no banco; tire da lista de pendentes de conversão`)
    } else if (!funcao.executavel.anon && !funcao.executavel.authenticated) {
      avisos.push(
        `${pendente.assinatura}: já não é executável pela API (convertida); tire da lista de pendentes de conversão ` +
          'e, se ela foi substituída por outra assinatura, apague a antiga com DROP',
      )
    }
  }
  for (const leitura of listas.leituras) {
    if (!funcoes.some((f) => f.assinatura === leitura.assinatura)) {
      avisos.push(`${leitura.assinatura}: não existe mais no banco; tire da lista de leituras permitidas`)
    }
  }
  return avisos
}

const GRAVIDADE: Readonly<Record<Classe, number>> = { recusado: 0, leitura: 1, pendente: 2, falha: 3 }

/** A classe de uma linha é a pior entre as tentativas dela. */
export function classeDaLinha(classes: readonly Classe[]): Classe {
  return classes.reduce<Classe>((pior, c) => (GRAVIDADE[c] > GRAVIDADE[pior] ? c : pior), 'recusado')
}

// ---------------------------------------------------------------------------------------------------------------------
// Execução contra a API
// ---------------------------------------------------------------------------------------------------------------------

export interface Identidade {
  readonly rotulo: string
  readonly papel: Papel
  /** JWT da sessão; nulo para o anônimo. Nunca sai no resultado. */
  readonly token: string | null
}

interface Pedido {
  readonly caminho: string
  readonly metodo: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  readonly corpo?: Readonly<Record<string, null>>
}

function lerErro(corpo: unknown): Pick<RespostaDaApi, 'codigo' | 'mensagem'> {
  if (typeof corpo !== 'object' || corpo === null) return { codigo: null, mensagem: '' }
  const { code, message } = corpo as Record<string, unknown>
  // Só código e mensagem, encurtada: `details` e `hint` ficam de fora.
  return {
    codigo: typeof code === 'string' ? code : null,
    mensagem: typeof message === 'string' ? message.slice(0, 160) : '',
  }
}

async function enviar(alvo: AlvoDaApi, identidade: Identidade, pedido: Pedido): Promise<RespostaDaApi> {
  const cabecalhos: Record<string, string> = {
    apikey: alvo.chavePublicavel,
    'Content-Type': 'application/json',
    Prefer: 'return=minimal',
  }
  if (identidade.token !== null) cabecalhos.Authorization = `Bearer ${identidade.token}`
  try {
    const resposta = await fetch(`${alvo.url}/rest/v1/${pedido.caminho}`, {
      method: pedido.metodo,
      headers: cabecalhos,
      ...(pedido.corpo === undefined ? {} : { body: JSON.stringify(pedido.corpo) }),
      signal: AbortSignal.timeout(15_000),
    })
    const corpo: unknown = await resposta.json().catch(() => null)
    return { status: resposta.status, ...lerErro(corpo) }
  } catch {
    return { status: 0, codigo: null, mensagem: 'sem resposta da API (rede ou tempo esgotado)' }
  }
}

const nomeNaUrl = (nome: string) => encodeURIComponent(nome)

function pedidoDeFuncao(funcao: FuncaoDoCatalogo, argumentos: readonly string[]): Pedido {
  // Valores nulos bastam: o PostgREST escolhe a função pelos nomes, e o privilégio é conferido antes de ela rodar.
  return {
    caminho: `rpc/${nomeNaUrl(funcao.nome)}`,
    metodo: 'POST',
    corpo: Object.fromEntries(argumentos.map((a) => [a, null])),
  }
}

/** Escritas que, mesmo com privilégio, não alterariam nada: `null` na chave e filtro `is.null` numa coluna `not null`. */
function pedidoDeTabela(tabela: TabelaDoCatalogo, operacao: Escrita): Pedido {
  const caminho = nomeNaUrl(tabela.nome)
  const filtro = `${nomeNaUrl(tabela.coluna)}=is.null`
  const corpo = { [tabela.coluna]: null }
  if (operacao === 'insert') return { caminho, metodo: 'POST', corpo }
  if (operacao === 'update') return { caminho: `${caminho}?${filtro}`, metodo: 'PATCH', corpo }
  return { caminho: `${caminho}?${filtro}`, metodo: 'DELETE' }
}

/** Roda as tarefas com no máximo `limite` ao mesmo tempo, mantendo a ordem dos resultados. */
async function emParalelo<T, R>(itens: readonly T[], limite: number, tarefa: (item: T) => Promise<R>): Promise<R[]> {
  const resultados = new Array<R>(itens.length)
  let proximo = 0
  const trabalhador = async () => {
    while (proximo < itens.length) {
      const i = proximo++
      resultados[i] = await tarefa(itens[i] as T)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limite, itens.length) }, trabalhador))
  return resultados
}

export interface ResultadoDaSonda {
  readonly identidade: string
  readonly operacao: Operacao
  readonly classe: Classe
  readonly evidencia: string
  /** Status HTTP da tentativa; nulo quando não houve chamada. */
  readonly http: number | null
  readonly codigo: string | null
}

export interface LinhaDaMatriz {
  readonly tipo: 'funcao' | 'tabela'
  readonly alvo: string
  readonly classe: Classe
  readonly resultados: readonly ResultadoDaSonda[]
}

export interface Controle {
  readonly identidade: string
  readonly ok: boolean
  readonly evidencia: string
}

/**
 * Controle positivo por identidade: sem ele, "tudo recusado" poderia ser só uma chave ou um JWT que não funcionam.
 * O participante lê, de preferência, uma tabela que o anônimo não lê (prova que o JWT virou `authenticated`).
 */
async function controlar(alvo: AlvoDaApi, identidade: Identidade, tabelas: readonly TabelaDoCatalogo[]) {
  const { papel } = identidade
  const exclusiva =
    papel === 'authenticated'
      ? tabelas.find((t) => t.legivel.authenticated !== null && t.legivel.anon === null)
      : undefined
  const tabela = exclusiva ?? tabelas.find((t) => t.legivel[papel] !== null)
  const coluna = tabela?.legivel[papel] ?? null
  if (tabela === undefined || coluna === null) {
    return {
      identidade: identidade.rotulo,
      ok: true,
      evidencia: 'nenhuma tabela legível para este papel: sem controle',
    }
  }
  const caminho = `${nomeNaUrl(tabela.nome)}?select=${nomeNaUrl(coluna)}&limit=1`
  const resposta = await enviar(alvo, identidade, { caminho, metodo: 'GET' })
  const ok = resposta.status === 200
  return {
    identidade: identidade.rotulo,
    ok,
    evidencia: ok ? `lê ${tabela.nome} (HTTP 200)` : `não leu ${tabela.nome}: ${descreverResposta(resposta)}`,
  }
}

function sonda(identidade: Identidade, operacao: Operacao, resposta: RespostaDaApi | null, c: Classificacao) {
  return {
    identidade: identidade.rotulo,
    operacao,
    classe: c.classe,
    evidencia: c.evidencia,
    http: resposta?.status ?? null,
    codigo: resposta?.codigo ?? null,
  }
}

async function sondarFuncao(
  alvo: AlvoDaApi,
  funcao: FuncaoDoCatalogo,
  identidades: readonly Identidade[],
  listas: Listas,
): Promise<LinhaDaMatriz> {
  const resultados = await Promise.all(
    identidades.map(async (identidade): Promise<ResultadoDaSonda> => {
      // Só se chama o que o catálogo diz estar fechado: o que está aberto rodaria de verdade no banco compartilhado.
      const resposta =
        !funcao.executavel[identidade.papel] && funcao.argumentos !== null
          ? await enviar(alvo, identidade, pedidoDeFuncao(funcao, funcao.argumentos))
          : null
      return sonda(identidade, 'executar', resposta, classificarFuncao(funcao, identidade.papel, resposta, listas))
    }),
  )
  return { tipo: 'funcao', alvo: funcao.assinatura, classe: classeDaLinha(resultados.map((r) => r.classe)), resultados }
}

const ESCRITAS: readonly Escrita[] = ['insert', 'update', 'delete']

async function sondarTabela(
  alvo: AlvoDaApi,
  tabela: TabelaDoCatalogo,
  identidades: readonly Identidade[],
): Promise<LinhaDaMatriz> {
  const tentativas = identidades.flatMap((identidade) => ESCRITAS.map((operacao) => ({ identidade, operacao })))
  const resultados = await Promise.all(
    tentativas.map(async ({ identidade, operacao }): Promise<ResultadoDaSonda> => {
      const resposta = tabela.escrita[identidade.papel][operacao]
        ? null
        : await enviar(alvo, identidade, pedidoDeTabela(tabela, operacao))
      return sonda(identidade, operacao, resposta, classificarTabela(tabela, identidade.papel, operacao, resposta))
    }),
  )
  return { tipo: 'tabela', alvo: tabela.nome, classe: classeDaLinha(resultados.map((r) => r.classe)), resultados }
}

export interface ResumoDaMatriz {
  readonly recusadas: number
  readonly pendentes: number
  readonly leituras: number
  readonly falhas: number
  /** Funções com ao menos uma tentativa pendente de conversão. */
  readonly funcoes_pendentes: number
  readonly avisos: number
}

export interface ResultadoDaMatriz {
  readonly ok: boolean
  readonly alvo: { readonly modo: 'ligado' | 'local'; readonly projeto: string | null }
  readonly identidades: readonly { readonly rotulo: string; readonly papel: Papel }[]
  readonly controles: readonly Controle[]
  readonly funcoes: readonly LinhaDaMatriz[]
  readonly tabelas: readonly LinhaDaMatriz[]
  readonly avisos: readonly string[]
  readonly resumo: ResumoDaMatriz
  readonly limpeza: RelatorioDeLimpeza
}

export function resumir(linhas: readonly LinhaDaMatriz[], avisos: number): ResumoDaMatriz {
  const sondas = linhas.flatMap((l) => l.resultados)
  const contar = (classe: Classe) => sondas.filter((s) => s.classe === classe).length
  return {
    recusadas: contar('recusado'),
    pendentes: contar('pendente'),
    leituras: contar('leitura'),
    falhas: contar('falha'),
    funcoes_pendentes: linhas.filter((l) => l.tipo === 'funcao' && l.resultados.some((r) => r.classe === 'pendente'))
      .length,
    avisos,
  }
}

const PARTICIPANTES = ['participante-1', 'participante-2'] as const
/** Plano v3 §6, item 3: um auditor `aal1` (só a senha) e outro `aal2` (o verify do TOTP apaga as `aal1` da conta). */
const AUDITORES = ['auditor-aal1', 'auditor-aal2'] as const
const SONDAS_SIMULTANEAS = 6

/**
 * Auditor de teste. `aal1`: papel já ativado e a sessão só com a senha. `aal2`: convite vigente e o `admin mfa` de
 * verdade, que ativa o papel e promove a sessão.
 */
async function identidadeDoAuditor(ctx: ContextoDaMatriz, lote: LoteDePersonas, rotulo: string): Promise<Identidade> {
  const persona = await lote.criar(rotulo)
  const aal1 = rotulo === 'auditor-aal1'
  const sql = await conectarPeloAmbiente(ctx.raiz, ctx.env)
  try {
    await sql`
      insert into public.admin_roles (user_id, papel, nome, origem, convite_expira_em, ativado_em)
      values (${persona.userId}, 'auditor', ${nomeDoMembroDeTeste('auditor')}, 'teste', now() + interval '1 hour',
              ${aal1 ? sql`now()` : null})`
  } finally {
    await sql.end({ timeout: 5 })
  }
  if (aal1) return { rotulo, papel: 'authenticated', token: persona.accessToken }
  const env = carregarEnvApi(ctx.env)
  const { ip, userAgent, aparelho } = persona.contexto
  const token = await sessaoAal2(ctx, dependenciasPadrao(env), env, {
    rotulo,
    uid: persona.userId,
    sid: persona.sessionId,
    token: persona.accessToken,
    ctx: { ip: criarIpConfiavel(ip), user_agent: userAgent, aparelho },
  })
  return { rotulo, papel: 'authenticated', token }
}

export interface ContextoDaMatriz {
  readonly raiz: string
  readonly env: FonteDeEnv
}

export async function rodarMatriz(ctx: ContextoDaMatriz, listas: Listas = LISTAS): Promise<ResultadoDaMatriz> {
  const alvo = alvoDaApi(ctx.env)
  const sql = await conectarPeloAmbiente(ctx.raiz, ctx.env)
  let catalogo: Catalogo
  try {
    catalogo = await lerCatalogo(sql)
  } finally {
    await sql.end({ timeout: 5 })
  }

  const lote = new LoteDePersonas(provedorSupabase(alvo))
  try {
    const identidades: Identidade[] = [{ rotulo: 'anônimo', papel: 'anon', token: null }]
    for (const rotulo of PARTICIPANTES) {
      const persona = await lote.criar(rotulo)
      identidades.push({ rotulo, papel: 'authenticated', token: persona.accessToken })
    }
    for (const rotulo of AUDITORES) identidades.push(await identidadeDoAuditor(ctx, lote, rotulo))

    const controles = await Promise.all(identidades.map((i) => controlar(alvo, i, catalogo.tabelas)))
    const funcoes = await emParalelo(catalogo.funcoes, SONDAS_SIMULTANEAS, (f) =>
      sondarFuncao(alvo, f, identidades, listas),
    )
    const tabelas = await emParalelo(catalogo.tabelas, SONDAS_SIMULTANEAS, (t) => sondarTabela(alvo, t, identidades))
    const avisos = avisosDasListas(catalogo.funcoes, listas)
    const limpeza = await lote.limpar()
    const resumo = resumir([...funcoes, ...tabelas], avisos.length)

    return {
      ok: resumo.falhas === 0 && controles.every((c) => c.ok) && limpeza.falhas.length === 0,
      alvo: { modo: alvo.modo, projeto: alvo.projeto },
      identidades: identidades.map(({ rotulo, papel }) => ({ rotulo, papel })),
      controles,
      funcoes,
      tabelas,
      avisos,
      resumo,
      limpeza,
    }
  } catch (erro) {
    const limpeza = await lote.limpar()
    const contas = `Contas de teste: ${String(limpeza.apagadas)} de ${String(limpeza.criadas)} apagadas.`
    if (erro instanceof ErroDeUso) throw new ErroDeUso(`${erro.message} ${contas}`)
    throw erro
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Saída legível
// ---------------------------------------------------------------------------------------------------------------------

const MARCA: Readonly<Record<Classe, string>> = {
  recusado: '✓ recusada ',
  leitura: '✓ leitura  ',
  pendente: '… pendente ',
  falha: '✗ FALHA    ',
}

function evidenciaCurta(s: ResultadoDaSonda): string {
  if (s.classe === 'recusado' && s.http !== null) return `HTTP ${String(s.http)} ${s.codigo ?? ''}`.trimEnd()
  return s.evidencia
}

/** Uma linha de evidência por linha da matriz, juntando as identidades com o mesmo resultado; as falhas, uma a uma. */
function detalhar(linha: LinhaDaMatriz): string[] {
  const grupos = new Map<string, string[]>()
  for (const s of linha.resultados.filter((r) => r.classe !== 'falha')) {
    const chave = evidenciaCurta(s)
    const quem = grupos.get(chave) ?? []
    if (!quem.includes(s.identidade)) quem.push(s.identidade)
    grupos.set(chave, quem)
  }
  const juntos = [...grupos].map(([evidencia, quem]) => `${quem.join(', ')}: ${evidencia}`).join(' · ')
  const falhas = linha.resultados
    .filter((r) => r.classe === 'falha')
    .map((r) => `      ✗ ${r.identidade}${r.operacao === 'executar' ? '' : ` ${r.operacao}`}: ${r.evidencia}`)
  return [...(juntos === '' ? [] : [`      ${juntos}`]), ...falhas]
}

export function formatarMatriz(r: ResultadoDaMatriz): string {
  const onde = r.alvo.modo === 'local' ? 'pilha local' : `projeto ligado ${r.alvo.projeto ?? ''}`.trimEnd()
  const participantes = r.identidades.filter((i) => i.papel === 'authenticated').map((i) => i.rotulo)
  const linhas = [
    `Matriz de chamada direta · ${onde}`,
    `Identidades: anônimo (chave publicável); ${participantes.join(', ')} (sessão real, JWT com session_id)`,
    `Controles: ${r.controles.map((c) => `${c.ok ? '✓' : '✗'} ${c.identidade} ${c.evidencia}`).join(' · ')}`,
    '',
    `Funções de public (${String(r.funcoes.length)})`,
    ...r.funcoes.flatMap((l) => [`  ${MARCA[l.classe]} ${l.alvo}`, ...detalhar(l)]),
    '',
    `Tabelas de public (${String(r.tabelas.length)}): insert, update e delete`,
    ...r.tabelas.flatMap((l) => [`  ${MARCA[l.classe]} ${l.alvo}`, ...detalhar(l)]),
  ]
  if (r.avisos.length > 0) linhas.push('', 'Avisos', ...r.avisos.map((a) => `  ! ${a}`))
  if (r.limpeza.falhas.length > 0) {
    linhas.push('', 'Contas de teste que ficaram', ...r.limpeza.falhas.map((f) => `  ✗ ${f}`))
  }

  const { recusadas, pendentes, falhas, funcoes_pendentes: funcoesPendentes, avisos } = r.resumo
  linhas.push(
    '',
    `Resumo: ${String(recusadas)} tentativas recusadas, ${String(pendentes)} pendentes de conversão ` +
      `(${String(funcoesPendentes)} funções), ${String(falhas)} falhas, ${String(avisos)} avisos.`,
    `Contas de teste: ${String(r.limpeza.criadas)} criadas, ${String(r.limpeza.apagadas)} apagadas.`,
    r.ok ? 'Nenhuma escrita direta passou.' : 'A matriz NÃO passou: corrija as falhas acima.',
  )
  return linhas.join('\n')
}
