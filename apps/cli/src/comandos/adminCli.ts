/**
 * Peças dos comandos `admin` (frente A; S-02): sessões da equipe numa pasta própria (`…\sessoes\<frente>\equipe\`,
 * só contas de teste), a gravação da sessão que o serviço devolveu e a saída do `ambiente_nao_permitido`. A saída
 * passa pelo `imprimirResultado` da conta, que tira sessão, token e o QR do TOTP; nada de segredo, código ou CPF.
 */
import { join } from 'node:path'
import type { FonteDeEnv } from '@baly/core/config'
import { ErroAmbienteNaoPermitido, AMBIENTE_NAO_PERMITIDO, MENSAGEM_AMBIENTE_NAO_PERMITIDO } from '../dev/ambiente.ts'
import { escreverErro, escreverJson } from '../saida.ts'
import { ambienteDaCli } from './contaCli.ts'
import type { AmbienteDaCli } from './contaCli.ts'
import { gravarSessao, pastaDeSessoes } from './contaSessao.ts'
import type { SessaoDaCli } from './contaSessao.ts'

/** A pasta das sessões da equipe, separada das de participante (uma persona por arquivo). */
export function pastaDaEquipe(fonte: FonteDeEnv = process.env): string {
  return join(pastaDeSessoes(fonte), 'equipe')
}

/** Dependências reais e a pasta das sessões da equipe. */
export function ambienteDaEquipe(): AmbienteDaCli {
  return { ...ambienteDaCli(), pasta: pastaDaEquipe(process.env) }
}

/** Grava a sessão que o serviço devolveu, com o `user_id` lido do próprio token (getClaims verificado). */
export async function guardarSessaoDaEquipe(
  amb: AmbienteDaCli,
  rotulo: string,
  base: Omit<SessaoDaCli, 'atualizada_em' | 'sessao' | 'user_id' | 'token_cadastro'>,
  sessao: NonNullable<SessaoDaCli['sessao']>,
): Promise<SessaoDaCli> {
  const verificada = await amb.deps.verificarSessao(sessao.access_token)
  return gravarSessao(amb.pasta, rotulo, { ...base, user_id: verificada.ok ? verificada.dados.user_id : null, sessao })
}

/** Imprime o `ambiente_nao_permitido` (código só desta CLI) no formato dos outros erros. */
export function imprimirAmbienteNaoPermitido(json: boolean): number {
  if (json) {
    escreverJson({ ok: false, erro: AMBIENTE_NAO_PERMITIDO, mensagem: MENSAGEM_AMBIENTE_NAO_PERMITIDO })
  } else {
    escreverErro(`✗ ${MENSAGEM_AMBIENTE_NAO_PERMITIDO} (${AMBIENTE_NAO_PERMITIDO})`)
  }
  return 1
}

/** Roda o comando; a recusa de um atalho de desenvolvimento sai como `ambiente_nao_permitido`. */
export async function comGuardaDoDev(json: boolean, comando: () => Promise<number>): Promise<number> {
  try {
    return await comando()
  } catch (erro) {
    if (erro instanceof ErroAmbienteNaoPermitido) return imprimirAmbienteNaoPermitido(json)
    throw erro
  }
}
