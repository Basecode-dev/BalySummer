import { z } from 'zod'
import { CANAL_DE_ATENDIMENTO_MAXIMO, canalDeAtendimentoValido } from '../leituras/esquemas.ts'
import { falha, ok } from '../nucleo/erros.ts'
import { servico } from '../nucleo/servico.ts'

/**
 * Canal de atendimento (`settings.suporte_url`; brindes_especificacao, pedido do responsável de 04/11), só para o
 * **administrador**: auditor com `admin_roles.adm`. O pipeline confere o papel auditor (aal2, TOTP, sessão ≤ 8 h); a
 * função SQL (`set_support_url`) confere a marca em `private.eh_adm` (sem ela: `sem_permissao`) e o formato de novo
 * (também em CHECK da tabela), e gera o alerta à gestão (`configuracao_alterada`, antes e depois). O canal aparece no
 * rodapé do site e no app (`regras.suporte_url`), que é de onde a tela lê o valor atual.
 */

const CANAL_INVALIDO = { error: 'canal_invalido' } as const

/** `https://` (ex.: `https://wa.me/55…`) ou `mailto:`, até 300 caracteres; vazio ou nulo tira o canal. */
export const entradaCanalAtendimento = z.strictObject({
  url: z
    .string(CANAL_INVALIDO)
    .trim()
    .max(CANAL_DE_ATENDIMENTO_MAXIMO, CANAL_INVALIDO)
    .refine((url) => url === '' || canalDeAtendimentoValido(url), CANAL_INVALIDO)
    .nullable(),
})

export const saidaCanalAtendimento = z.object({
  /** O canal gravado; nulo = sem canal (o link "Atendimento" some). */
  suporte_url: z.string().nullable(),
  /** Falso quando o valor já era esse (nada gravado nem alertado). */
  alterado: z.boolean(),
})
export type SaidaCanalAtendimento = z.output<typeof saidaCanalAtendimento>

const RESPOSTA = z.object({
  ok: z.literal(true),
  suporte_url: z.string().max(CANAL_DE_ATENDIMENTO_MAXIMO).nullable(),
  alterado: z.boolean(),
})

/** `admin canal definir` (tela Atendimento do painel). */
export const canalAtendimento = servico({
  nome: 'admin.canalAtendimento',
  entrada: entradaCanalAtendimento,
  saida: saidaCanalAtendimento,
  erros: ['canal_invalido'],
  papeis: ['auditor', 'gestao'],
  registrarAcesso: 'admin.canalAtendimento',
  executar: async ({ url }, { sql }) => {
    const r = await sql.chamar('set_support_url', { p_url: url === null || url === '' ? null : url })
    if (!r.ok) return r
    const lido = RESPOSTA.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    return ok({ suporte_url: lido.data.suporte_url, alterado: lido.data.alterado })
  },
})
