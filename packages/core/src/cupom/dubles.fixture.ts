import { createHash, randomUUID } from 'node:crypto'
import { vi } from 'vitest'
import type { RespostaSql } from '../db/dbAdmin.ts'
import { urlPublicaDaImagemDoPremio } from '../db/imagensPublicas.ts'
import { ok } from '../nucleo/erros.ts'
import type { Dependencias } from '../nucleo/servico.ts'
import { criarVerificadorDeSessao } from '../nucleo/sessao.ts'
import type { ArmazemDeFotos } from './armazem.ts'
import type { HashesDoContexto } from './upload.ts'

/**
 * Dublês dos testes dos serviços do cupom (só testes). Registram a ordem das etapas em `ordem` e respondem às funções
 * SQL pelo nome, como a migração `cupom_v2` da frente B deve responder. Função sem resposta = função inexistente.
 */

const EMISSOR = 'https://abcdefghij0123456789.supabase.co/auth/v1'
export const TOKEN = 'cabecalho.carga.assinatura'

export type ArgsSql = Readonly<Record<string, unknown>>
export type RespostaDublada = RespostaSql | ((args: ArgsSql) => RespostaSql)

export const okSql = (data: unknown): RespostaSql => ({ data, error: null })
export const recusaSql = (motivo: string): RespostaSql => ({ data: { ok: false, motivo }, error: null })
export const excecaoSql = (message: string, code = 'P0001'): RespostaSql => ({ data: null, error: { code, message } })

export function dublesDoCupom(respostas: Readonly<Record<string, RespostaDublada>> = {}) {
  const usuario = randomUUID()
  const sessao = randomUUID()
  const ordem: string[] = []
  const anotar = (etapa: string) => {
    ordem.push(etapa)
  }
  const getClaims = vi.fn(() => {
    anotar('sessao')
    const claims = { iss: EMISSOR, sub: usuario, session_id: sessao, role: 'authenticated', aal: 'aal1', amr: [] }
    return Promise.resolve({ data: { claims }, error: null })
  })
  const rpc = vi.fn<Dependencias['sql']['rpc']>((funcao, args) => {
    anotar(`sql:${funcao}`)
    const resposta = respostas[funcao]
    if (resposta === undefined) return Promise.resolve(excecaoSql('funcao_nao_dublada', '42883'))
    return Promise.resolve(typeof resposta === 'function' ? resposta(args) : resposta)
  })
  const deps = {
    verificarSessao: criarVerificadorDeSessao({ getClaims }, { emissor: EMISSOR }),
    turnstile: vi.fn<Dependencias['turnstile']>(() => {
      anotar('turnstile')
      return Promise.resolve(ok(null))
    }),
    conferirPapel: vi.fn<Dependencias['conferirPapel']>(() => {
      anotar('papel')
      return Promise.resolve(ok(null))
    }),
    consumirLimite: vi.fn<Dependencias['consumirLimite']>(() => {
      anotar('limite')
      return Promise.resolve(ok(null))
    }),
    registrarAcesso: vi.fn<Dependencias['registrarAcesso']>((_sessao, _ctx, rota) => {
      anotar(`acesso:${rota}`)
      return Promise.resolve(true)
    }),
    sql: { rpc },
    auth: () => {
      throw new Error('o Auth não é usado pelos serviços do cupom')
    },
    dbUsuario: () => {
      throw new Error('o dbUsuario não é usado pelos serviços do cupom')
    },
    falhou: vi.fn<NonNullable<Dependencias['falhou']>>(),
    // brindes_especificacao: a URL pública da foto do brinde (leituras do participante).
    urlDaImagemDoPremio: (caminho: string) =>
      urlPublicaDaImagemDoPremio('https://abcdefghij0123456789.supabase.co', caminho),
  } satisfies Dependencias
  return { deps, ordem, usuario, sessao, rpc, getClaims }
}

/** Os argumentos da única chamada a `funcao` (falha o teste se houve zero ou mais de uma). */
export function argsDe(rpc: ReturnType<typeof dublesDoCupom>['rpc'], funcao: string): ArgsSql {
  const chamadas = rpc.mock.calls.filter(([nome]) => nome === funcao)
  if (chamadas.length !== 1) throw new Error(`${funcao} chamada ${chamadas.length} vezes`)
  const [, args] = chamadas[0] ?? []
  if (args === undefined) throw new Error(`${funcao} sem argumentos`)
  return args
}

const sha256 = (texto: string): string => createHash('sha256').update(texto).digest('hex')

/** HMAC fictício (determinístico) do IP e do aparelho; o real é da frente A (`SIGNALS_HMAC_KEY`). */
export const hashesDublados: HashesDoContexto = {
  ip: (ip) => sha256(`ip:${ip}`),
  aparelho: (aparelho) => sha256(`aparelho:${aparelho}`),
}

export const URL_UPLOAD_DUBLADA = 'https://abcdefghij0123456789.supabase.co/storage/v1/object/upload/sign/x?token=t'

/** Storage em memória: `originais` = bucket `cupons-upload`, `finais` = bucket `cupons`. */
export function armazemDublado(ordem: string[]) {
  const originais = new Map<string, Uint8Array>()
  const finais = new Map<string, Uint8Array>()
  /** Tamanho dos metadados, quando o teste quer um diferente do arquivo (ex.: 5 MB sem baixar). */
  const tamanhos = new Map<string, number>()
  const anotar = (etapa: string) => {
    ordem.push(etapa)
  }
  const armazem = {
    urlDeUpload: vi.fn<ArmazemDeFotos['urlDeUpload']>(() => {
      anotar('armazem:url')
      return Promise.resolve(URL_UPLOAD_DUBLADA)
    }),
    metadadosDoOriginal: vi.fn<ArmazemDeFotos['metadadosDoOriginal']>((caminho) => {
      anotar('armazem:metadados')
      const bytes = originais.get(caminho)
      if (bytes === undefined) return Promise.resolve({ existe: false, bytes: null })
      return Promise.resolve({ existe: true, bytes: tamanhos.get(caminho) ?? bytes.length })
    }),
    baixarOriginal: vi.fn<ArmazemDeFotos['baixarOriginal']>((caminho, maxBytes) => {
      anotar('armazem:baixar')
      const bytes = originais.get(caminho)
      if (bytes === undefined) return Promise.resolve({ ok: false, motivo: 'ausente' })
      if (bytes.length > maxBytes) return Promise.resolve({ ok: false, motivo: 'grande' })
      return Promise.resolve({ ok: true, bytes: Uint8Array.from(bytes) })
    }),
    gravarFinal: vi.fn<ArmazemDeFotos['gravarFinal']>((caminho, bytes) => {
      anotar('armazem:gravar')
      if (finais.has(caminho)) return Promise.resolve(false)
      finais.set(caminho, Uint8Array.from(bytes))
      return Promise.resolve(true)
    }),
    apagarFinal: vi.fn<ArmazemDeFotos['apagarFinal']>((caminho) => {
      anotar('armazem:apagarFinal')
      return Promise.resolve(finais.delete(caminho))
    }),
  } satisfies ArmazemDeFotos
  return { armazem, originais, finais, tamanhos }
}
