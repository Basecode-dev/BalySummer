import { carregarEnv, conferirEnv, EnvInvalidoError } from '../config/env.ts'
import type { ConferenciaVariavel, Env, FonteDeEnv } from '../config/env.ts'
import {
  verificarArquivoDeAmbiente,
  verificarCliSupabase,
  verificarEnvLocalIgnorado,
  verificarMcp,
  verificarProjetoLigado,
} from './arquivos.ts'
import { verificarNode, verificarPnpm } from './ferramentas.ts'
import {
  dependenciasDeRedeReais,
  verificarChavePublicavel,
  verificarChaveSecreta,
  verificarProjeto,
} from './supabase.ts'
import type { DependenciasDeRede } from './supabase.ts'
import type { ResultadoDiagnostico, Verificacao } from './tipos.ts'

export type { DependenciasDeRede } from './supabase.ts'
export type { EstadoVerificacao, GrupoVerificacao, ResultadoDiagnostico, Verificacao } from './tipos.ts'

export interface OpcoesDiagnostico {
  /** Pasta raiz do repositório. */
  readonly raiz: string
  readonly env: FonteDeEnv
  readonly versaoNode: string
  /** `npm_config_user_agent`, de onde sai a versão do pnpm. */
  readonly userAgent: string | undefined
  /** Só para testes: troca as chamadas de rede por dublês. */
  readonly rede?: DependenciasDeRede
}

function verificacaoDaVariavel(variavel: ConferenciaVariavel): Verificacao {
  const base = { id: `env:${variavel.nome}`, grupo: 'Arquivo .env.local', titulo: variavel.nome } as const
  if (variavel.estado === 'ok') return { ...base, estado: 'ok' }
  if (variavel.estado === 'em_branco') {
    const acao = variavel.origem === 'gerada' ? 'chave gerada pela CLI: avise o Claude' : 'preencha no .env.local'
    return { ...base, estado: 'falha', detalhe: `em branco: ${acao}` }
  }
  return { ...base, estado: 'falha', detalhe: `formato inesperado (esperado: ${variavel.dica ?? ''})` }
}

function envCompleto(fonte: FonteDeEnv): Env | null {
  try {
    return carregarEnv(fonte)
  } catch (erro) {
    if (erro instanceof EnvInvalidoError) return null
    throw erro
  }
}

async function verificarSupabase(raiz: string, env: Env | null, rede: DependenciasDeRede): Promise<Verificacao[]> {
  if (env === null) {
    return [
      {
        id: 'supabase-conexao',
        grupo: 'Supabase',
        titulo: 'Conexão com o Supabase',
        estado: 'aviso',
        detalhe: 'não testada: complete o .env.local primeiro',
      },
    ]
  }
  const [publicavel, secreta, projeto, ligado] = await Promise.all([
    verificarChavePublicavel(env, rede.buscar),
    verificarChaveSecreta(env, rede.testarChaveSecreta),
    verificarProjeto(env, rede.buscar),
    verificarProjetoLigado(raiz, env.SUPABASE_PROJECT_REF),
  ])
  return [publicavel, secreta, ...projeto, ligado]
}

/** Confere versões, o `.env.local`, a conexão com o Supabase e o MCP (plano §8, Fase 0). */
export async function executarDiagnostico(opcoes: OpcoesDiagnostico): Promise<ResultadoDiagnostico> {
  const { raiz, env: fonte, versaoNode, userAgent, rede = dependenciasDeRedeReais } = opcoes
  const env = envCompleto(fonte)

  const [cli, arquivo, ignorado, supabase, mcp] = await Promise.all([
    verificarCliSupabase(raiz),
    verificarArquivoDeAmbiente(raiz, fonte),
    verificarEnvLocalIgnorado(raiz),
    verificarSupabase(raiz, env, rede),
    verificarMcp(raiz, env?.SUPABASE_PROJECT_REF),
  ])

  const verificacoes: Verificacao[] = [
    verificarNode(versaoNode),
    verificarPnpm(userAgent),
    cli,
    arquivo,
    ignorado,
    ...conferirEnv(fonte).map(verificacaoDaVariavel),
    ...supabase,
    mcp,
  ]
  return { ok: verificacoes.every((v) => v.estado !== 'falha'), verificacoes }
}
