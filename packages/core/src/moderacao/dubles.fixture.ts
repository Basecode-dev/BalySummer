import { randomUUID } from 'node:crypto'
import { vi } from 'vitest'
import { envDeTeste } from '../config/env.fixture.ts'
import { criarCripto } from '../cripto/index.ts'
import type { RespostaSql } from '../db/dbAdmin.ts'
import { gerarChave, sorteioComSemente } from '../nfce/sintetico.ts'
import { criarIpConfiavel } from '../nucleo/adaptador.ts'
import { ok } from '../nucleo/erros.ts'
import type { Resultado } from '../nucleo/erros.ts'
import type { Contexto, Dependencias } from '../nucleo/servico.ts'
import { criarVerificadorDeSessao } from '../nucleo/sessao.ts'
import type { AssinadorDeFotos, UrlDeLeitura } from './fotos.ts'

/**
 * Dublês dos testes dos serviços da moderação (só testes). Respondem às funções SQL pelo nome, como a migração
 * `moderacao_v2` da frente B deve responder (S-06), e registram a ordem das etapas. Função sem resposta = função
 * inexistente. As regras do banco são provadas no pgTAP da B (S06-P*); aqui o alvo é o serviço.
 */

const EMISSOR = 'https://abcdefghij0123456789.supabase.co/auth/v1'
export const TOKEN = 'cabecalho.carga.assinatura'
export const CPF_DO_PARTICIPANTE = '52998224725'
export const DONO = 'bbbbbbbb-0000-4000-8000-000000000002'
export const FOTO = 'cccccccc-0000-4000-8000-000000000003'
export const CAMINHO = `${DONO}/${FOTO}.jpg`
export const URL_ASSINADA = 'https://abcdefghij0123456789.supabase.co/storage/v1/object/sign/cupons/x.jpg?token=t'
/** Chave sintética válida (SP, out/2026, CNPJ alfanumérico com DV, modelo 65), sempre a mesma nos testes. */
export const CHAVE = gerarChave({ aamm: '2610', sorteio: sorteioComSemente(42) })

export type ArgsSql = Readonly<Record<string, unknown>>
export type RespostaDublada = RespostaSql | ((args: ArgsSql) => RespostaSql)

export const okSql = (data: unknown): RespostaSql => ({ data, error: null })
export const recusaSql = (motivo: string): RespostaSql => ({ data: { ok: false, motivo }, error: null })
export const excecaoSql = (message: string, code = 'P0001'): RespostaSql => ({ data: null, error: { code, message } })

export const cripto = criarCripto(envDeTeste())
export const CPF_CIFRADO = cripto.cifrar(CPF_DO_PARTICIPANTE, `profiles.cpf_enc:${DONO}`)

export function contexto(): Contexto {
  return { ip: criarIpConfiavel('198.51.100.20'), user_agent: 'teste/1.0', aparelho: 'aparelho-do-auditor' }
}

interface OpcoesDosDubles {
  readonly aal?: 'aal1' | 'aal2'
  readonly papel?: Resultado<null>
  readonly acesso?: boolean
}

export function dublesDaModeracao(
  respostas: Readonly<Record<string, RespostaDublada>> = {},
  opcoes: OpcoesDosDubles = {},
) {
  const auditor = randomUUID()
  const sessao = randomUUID()
  const ordem: string[] = []
  const anotar = (etapa: string) => {
    ordem.push(etapa)
  }
  const getClaims = vi.fn(() => {
    anotar('sessao')
    const claims = {
      iss: EMISSOR,
      sub: auditor,
      session_id: sessao,
      role: 'authenticated',
      aal: opcoes.aal ?? 'aal2',
      amr: [{ method: 'totp', timestamp: Math.floor(Date.now() / 1000) }],
    }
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
    conferirPapel: vi.fn<Dependencias['conferirPapel']>((_sessao, papeis) => {
      anotar(`papel:${papeis.join(',')}`)
      return Promise.resolve(opcoes.papel ?? ok(null))
    }),
    consumirLimite: vi.fn<Dependencias['consumirLimite']>(() => {
      anotar('limite')
      return Promise.resolve(ok(null))
    }),
    registrarAcesso: vi.fn<Dependencias['registrarAcesso']>((_sessao, _ctx, rota) => {
      anotar(`acesso:${rota}`)
      return Promise.resolve(opcoes.acesso ?? true)
    }),
    sql: { rpc },
    auth: () => {
      throw new Error('o Auth não é usado pelos serviços da moderação')
    },
    dbUsuario: () => {
      throw new Error('o dbUsuario não é usado pelos serviços da moderação')
    },
    cripto: () => cripto,
    falhou: vi.fn<NonNullable<Dependencias['falhou']>>(),
  } satisfies Dependencias
  return { deps, ordem, auditor, sessao, rpc }
}

/** Os argumentos da única chamada a `funcao` (falha o teste se houve zero ou mais de uma). */
export function argsDe(rpc: ReturnType<typeof dublesDaModeracao>['rpc'], funcao: string): ArgsSql {
  const chamadas = rpc.mock.calls.filter(([nome]) => nome === funcao)
  if (chamadas.length !== 1) throw new Error(`${funcao} chamada ${String(chamadas.length)} vezes`)
  const [, args] = chamadas[0] ?? []
  if (args === undefined) throw new Error(`${funcao} sem argumentos`)
  return args
}

export function assinadorDublado(resultado: UrlDeLeitura = { ok: true, url: URL_ASSINADA }) {
  const urlDeLeitura = vi.fn<AssinadorDeFotos['urlDeLeitura']>(() => Promise.resolve(resultado))
  return { assinador: { urlDeLeitura } satisfies AssinadorDeFotos, urlDeLeitura }
}

/**
 * O que a `receipt_for_review` da `moderacao_v2` devolve para um cupom reservado, com os campos a mais que ela manda
 * (`ok`, `status`, `emissao`, `situacao`, `qtd_aprovada`, `pagina.motivos`…) e lixo que nunca pode sair do serviço.
 */
export function cupomParaRevisao(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ok: true,
    id: 123,
    protocolo: 'C-123',
    status: 'em_analise',
    emissao: '10/2026',
    enviado_em: '2026-10-25T13:00:00.123456+00:00',
    chave: CHAVE,
    reenvio_de: null,
    participante: {
      id: DONO,
      nome: 'Carlos Alberto Mendes',
      cpf_enc: CPF_CIFRADO,
      uf: 'SP',
      situacao: 'ativo',
      conta_dias: 12,
      email_confirmado_dias: 12,
      cupons_aprovados: 3,
      email: 'carlos@teste.local',
      celular_enc: 'v1:x:y:z',
    },
    loja: { cnpj: CHAVE.slice(6, 20), uf: 'SP', nome: null, cidade: null },
    risco: 40,
    reservado_ate: '2026-10-25T13:05:00+00:00',
    itens: [
      {
        sku: 'trad',
        nome: 'Baly Tradicional',
        embalagem: '473 ml',
        qtd: 2,
        qtd_aprovada: null,
        pontos_unit: 1,
        pontos: 2,
        acima_limite: false,
      },
      { sku: 'limao', nome: 'Baly Limão', embalagem: '473 ml', qtd: 1, pontos_unit: 2, pontos: 2, acima_limite: false },
    ],
    pontos_declarados: 4,
    teto: null,
    fotos: [{ foto_id: FOTO, ordem: 1, path: CAMINHO }],
    sinais: [
      { codigo: 'foto_repetida', peso: 40, params: { fotos: 1 } },
      { codigo: 'conta_nova', peso: 10, params: {} },
    ],
    pagina: {
      obrigatoria: true,
      motivos: ['risco_alto'],
      url: 'https://www.nfce.fazenda.sp.gov.br/consulta',
      resultado: null,
    },
    ip_hash: 'a'.repeat(64),
    device_hash: 'b'.repeat(64),
    qr_url: 'https://qr.exemplo.test/?p=1',
    ...extra,
  }
}
