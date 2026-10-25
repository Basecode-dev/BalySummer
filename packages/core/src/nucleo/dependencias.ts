import { lerSegredoTurnstile } from '../config/env.ts'
import type { EnvApi, FonteDeEnv } from '../config/env.ts'
import { criarAuthSessao, criarAuthVerificacao } from '../db/authSessao.ts'
import { criarDbAdmin } from '../db/dbAdmin.ts'
import { criarDbUsuario } from '../db/dbUsuario.ts'
import { falha } from './erros.ts'
import type { Dependencias, RegistroDeFalha } from './servico.ts'
import { criarVerificadorDeSessao } from './sessao.ts'
import { criarVerificadorTurnstile } from './turnstile.ts'

export interface OpcoesDasDependencias {
  /** De onde ler o segredo do Turnstile (padrão: `process.env`). */
  readonly fonte?: FonteDeEnv
  /** Hosts do site aceitos no token do Turnstile (etapa das telas). */
  readonly hostnames?: readonly string[]
  readonly falhou?: (registro: RegistroDeFalha) => void
}

/** Até a função SQL existir, a etapa recusa: nunca "passa" por falta de implementação. */
const recusar = () => Promise.resolve(falha('erro_interno'))

/**
 * As dependências reais dos serviços, montadas uma vez por processo (CLI) ou por requisição (site). Nenhuma guarda
 * sessão. Pendentes, que **falham fechado** até a frente B entregar as funções:
 * - `conferirPapel` (Dia 3): `private.papel` por uma função `service_role`;
 * - `consumirLimite` (Dia 2): `rate_hit_srv`, com a chave em HMAC (`SIGNALS_HMAC_KEY`);
 * - `registrarAcesso` (Dia 2): `log_access_srv`, com o IP cifrado e o HMAC do IP.
 */
export function dependenciasPadrao(env: EnvApi, opcoes: OpcoesDasDependencias = {}): Dependencias {
  const fonte = opcoes.fonte ?? process.env
  const deps: Dependencias = {
    verificarSessao: criarVerificadorDeSessao(criarAuthVerificacao(env), { emissor: `${env.SUPABASE_URL}/auth/v1` }),
    turnstile: criarVerificadorTurnstile({
      segredo: () => lerSegredoTurnstile(fonte),
      ambiente: { modo: env.modo, ref: env.ref },
      hostnames: opcoes.hostnames ?? [],
    }),
    conferirPapel: recusar,
    consumirLimite: recusar,
    registrarAcesso: () => Promise.resolve(false),
    sql: criarDbAdmin(env),
    auth: (ip) => criarAuthSessao(env, ip),
    dbUsuario: (token) => criarDbUsuario(env, token),
  }
  return opcoes.falhou === undefined ? deps : { ...deps, falhou: opcoes.falhou }
}
