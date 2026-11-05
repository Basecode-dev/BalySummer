import { lerChaveSinais, lerHostnamesTurnstile, lerSegredoTurnstile } from '../config/env.ts'
import type { EnvApi, FonteDeEnv } from '../config/env.ts'
import { criarCripto } from '../cripto/index.ts'
import type { Cripto } from '../cripto/index.ts'
import { criarSinais } from '../cripto/sinais.ts'
import type { Sinais } from '../cripto/sinais.ts'
import { criarAuthSessao, criarAuthVerificacao, criarMfaDoUsuario } from '../db/authSessao.ts'
import { criarDbAdmin } from '../db/dbAdmin.ts'
import { criarDbUsuario } from '../db/dbUsuario.ts'
import { urlPublicaDaImagemDoPremio } from '../db/imagensPublicas.ts'
import { criarConsumidorDeLimite, criarHashesDoContexto, criarRegistroDeAcesso } from './contadores.ts'
import type { HashesDoContexto } from './contadores.ts'
import { criarConferidorDePapel } from './papel.ts'
import type { Dependencias, RegistroDeFalha } from './servico.ts'
import { criarVerificadorDeSessao } from './sessao.ts'
import { criarVerificadorTurnstile } from './turnstile.ts'

export interface OpcoesDasDependencias {
  /** De onde ler os segredos do Turnstile e dos sinais (padrão: `process.env`). */
  readonly fonte?: FonteDeEnv
  /** Hosts do site aceitos no token do Turnstile (etapa das telas). */
  readonly hostnames?: readonly string[]
  readonly falhou?: (registro: RegistroDeFalha) => void
}

/** A chave dos sinais, lida na primeira vez que alguém precisa (lança `EnvInvalidoError` sem ela). */
function sinaisDaFonte(fonte: FonteDeEnv): () => Sinais {
  let sinais: Sinais | undefined
  return () => (sinais ??= criarSinais(lerChaveSinais(fonte)))
}

/**
 * HMAC do IP, do aparelho e do user-agent com a chave e a derivação do registro de acesso (`SIGNALS_HMAC_KEY`). Para
 * quem precisa dos hashes fora do `servico()`, como o `cupom url` da frente U (`criarServicosDoCupom`).
 */
export function hashesDoContextoPadrao(fonte: FonteDeEnv = process.env): HashesDoContexto {
  return criarHashesDoContexto(sinaisDaFonte(fonte))
}

/**
 * As dependências reais dos serviços, montadas uma vez por processo (CLI) ou por requisição (site). Nenhuma guarda
 * sessão. Limite (`rate_hit_srv`) e registro de acesso (`log_access_srv`) ligados (P-028), e o papel da equipe pelo
 * `papel_srv` da frente B (P-025). Todos falham fechado: sem `SIGNALS_HMAC_KEY`, sem a função ou com erro do banco.
 */
export function dependenciasPadrao(env: EnvApi, opcoes: OpcoesDasDependencias = {}): Dependencias {
  const fonte = opcoes.fonte ?? process.env
  const sql = criarDbAdmin(env)
  let cripto: Cripto | undefined
  const lerCripto = () => (cripto ??= criarCripto(env))
  const lerSinais = sinaisDaFonte(fonte)
  const deps: Dependencias = {
    verificarSessao: criarVerificadorDeSessao(criarAuthVerificacao(env), { emissor: `${env.SUPABASE_URL}/auth/v1` }),
    turnstile: criarVerificadorTurnstile({
      segredo: () => lerSegredoTurnstile(fonte),
      ambiente: { modo: env.modo, ref: env.ref },
      // P-034: da opção ou de `TURNSTILE_HOSTNAMES` (opcional), lida a cada validação, como o segredo.
      hostnames: opcoes.hostnames ?? (() => lerHostnamesTurnstile(fonte)),
    }),
    conferirPapel: criarConferidorDePapel(sql),
    // P-154: o SQLSTATE de um contador que falhou (o `servico()` registra depois a recusa, com o nome do serviço).
    consumirLimite: criarConsumidorDeLimite(sql, lerSinais, (detalhe) => {
      opcoes.falhou?.({ servico: 'nucleo.limite', etapa: 'limite', detalhe })
    }),
    registrarAcesso: criarRegistroDeAcesso(sql, lerCripto, lerSinais),
    sql,
    auth: (ip) => criarAuthSessao(env, ip),
    mfa: (ip, token) => criarMfaDoUsuario(env, ip, token),
    dbUsuario: (token) => criarDbUsuario(env, token),
    cripto: lerCripto,
    sinais: lerSinais,
    // brindes_especificacao: a URL pública da foto do brinde, só com a URL do projeto (nunca com dado do cliente).
    urlDaImagemDoPremio: (caminho) => urlPublicaDaImagemDoPremio(env.SUPABASE_URL, caminho),
  }
  return opcoes.falhou === undefined ? deps : { ...deps, falhou: opcoes.falhou }
}
