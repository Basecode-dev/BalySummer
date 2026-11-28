import 'server-only'
import { carregarEnvApi, lerConfigSmtp } from '@baly/core/config'
import type { EnvApi, FonteDeEnv } from '@baly/core/config'
import { criarArmazemDeFotos, criarServicosDoCupom } from '@baly/core/cupom'
import type { ServicosDoCupom } from '@baly/core/cupom'
import { criarDbAdmin } from '@baly/core/db'
import type { TransporteDeEmail } from '@baly/core/email'
import { criarTransporteSmtp } from '@baly/core/email/smtp'
import {
  criarConsultarCep,
  criarLeiturasPublicas,
  criarLeitorPublico,
  criarServicosDasLeituras,
} from '@baly/core/leituras'
import type { LeiturasPublicas, ServicosDasLeituras } from '@baly/core/leituras'
import { criarAssinadorDeFotos, criarServicosDaModeracao } from '@baly/core/moderacao'
import type { ServicosDaModeracao } from '@baly/core/moderacao'
import { dependenciasPadrao, hashesDoContextoPadrao } from '@baly/core/nucleo'
import type { Dependencias, RegistroDeFalha } from '@baly/core/nucleo'
import { criarArmazemDeImagensDoPremio, criarServicosDaImagemDoPremio } from '@baly/core/resgate'
import type { ServicosDaImagemDoPremio } from '@baly/core/resgate'
import { origemSupabasePermitida } from '../cabecalhos.ts'

/**
 * As dependências reais dos serviços, montadas **uma vez por instância** do servidor (arquitetura do apps/web §1).
 * Nenhuma guarda sessão: o token e o contexto chegam a cada chamada. As variáveis vêm do ambiente do processo (na
 * Vercel, variáveis só de servidor; no dev, o `scripts/dev.ts` carrega o arquivo de `BALY_ENV_FILE`). Só este
 * módulo lê o ambiente; nada daqui vai para o cliente (`server-only`).
 */
export interface Nucleo {
  readonly env: EnvApi
  readonly deps: Dependencias
  /** Os cinco serviços do cupom, com o Storage (URL de upload) e o HMAC do contexto. */
  readonly cupom: ServicosDoCupom
  /** Os serviços da moderação, com o Storage (URL de leitura de 60 s). */
  readonly moderacao: ServicosDaModeracao
  /** S-23: as leituras do participante que assinam a foto dele (a tela do cupom), com o mesmo assinador de 60 s. */
  readonly leituras: ServicosDasLeituras
  /** Foto do brinde (só o administrador): URL de upload, tratamento sem decodificar e bucket público. */
  readonly premios: ServicosDaImagemDoPremio
  /** `endereco cep` com o cache curto por CEP: um por instância, nunca um por requisição. */
  readonly cep: ReturnType<typeof criarConsultarCep>
  /** Leituras públicas (catálogo, regras, prêmios): chave publicável, sem sessão. */
  readonly publicas: LeiturasPublicas
}

let instancia: Nucleo | undefined

/**
 * Registro de falha do núcleo: só serviço, etapa e código (o núcleo nunca passa `message`, `details` nem dado
 * pessoal). Uma linha no erro padrão, que a plataforma guarda.
 */
export function registrarFalha(registro: RegistroDeFalha): void {
  const detalhe = registro.detalhe.replace(/[^\w .:/?-]/g, '').slice(0, 160)
  process.stderr.write(`[baly] ${registro.servico} · ${registro.etapa} · ${detalhe}\n`)
}

/**
 * S-10: o transporte do e-mail que sai **direto** do serviço, fora da fila (o e-mail da exclusão LGPD, que precisa sair
 * antes de o e-mail da conta ser trocado no Auth), pelo mesmo SMTP do cron (`SMTP_PROVEDOR`, `lerConfigSmtp`). Uma
 * fábrica: um transporte novo por chamada, que o serviço fecha depois de usar. Sem SMTP configurado (dev), `null`: o
 * serviço segue sem enviar. Nunca lança: configuração inválida ou transporte que falha na montagem viram `null`, e o
 * registro leva só os nomes das variáveis ou o nome da exceção (nunca valores, endereço ou senha).
 */
export function fabricaDeEmail(fonte: FonteDeEnv = process.env): () => TransporteDeEmail | null {
  const falhou = (detalhe: string) => {
    registrarFalha({ servico: 'nucleo.email', etapa: 'execucao', detalhe })
  }
  return () => {
    try {
      const smtp = lerConfigSmtp(fonte)
      if (smtp.estado === 'ok') return criarTransporteSmtp(smtp.config)
      if (smtp.estado === 'invalido') falhou(`smtp_invalido ${smtp.variaveis.join(' ')}`)
      return null
    } catch (erro) {
      falhou(`smtp_montagem ${erro instanceof Error ? erro.name : 'desconhecido'}`)
      return null
    }
  }
}

export function nucleo(): Nucleo {
  if (instancia !== undefined) return instancia
  // Lança `EnvInvalidoError` só com os nomes das variáveis que faltam (nunca os valores).
  const env = carregarEnvApi(process.env)
  const deps: Dependencias = { ...dependenciasPadrao(env, { falhou: registrarFalha }), email: fabricaDeEmail() }
  const storage = criarDbAdmin(env).storage
  const assinador = criarAssinadorDeFotos(storage)
  instancia = {
    env,
    deps,
    cupom: criarServicosDoCupom({ fotos: criarArmazemDeFotos(storage), hashes: hashesDoContextoPadrao() }),
    moderacao: criarServicosDaModeracao({ fotos: assinador }),
    leituras: criarServicosDasLeituras({ fotos: assinador }),
    premios: criarServicosDaImagemDoPremio({ imagens: criarArmazemDeImagensDoPremio(storage) }),
    cep: criarConsultarCep(),
    publicas: criarLeiturasPublicas(criarLeitorPublico(env)),
  }
  return instancia
}

/**
 * A origem do Supabase do projeto (`https://<ref>.supabase.co`; loopback só na pilha local), a **mesma fonte** da CSP
 * da borda e do envio da foto: a página do cupom a passa ao cliente, que só faz o PUT nela. Não é segredo (já está na
 * CSP). Ambiente inválido → `null` (a CSP fica só com o site e a foto não sai).
 */
export function origemDoSupabase(): string | null {
  try {
    const { env } = nucleo()
    return origemSupabasePermitida({
      url: env.SUPABASE_URL,
      local: env.modo === 'local',
      naVercel: process.env.VERCEL === '1',
    })
  } catch {
    return null
  }
}
