import { z } from 'zod'
import { cursorDoId, esquemaCursor } from '../conta/avisos.ts'
import { esquemaCpf } from '../conta/esquemas.ts'
import { mascararCpf } from '../cripto/mascaras.ts'
import { falha, ok } from '../nucleo/erros.ts'
import { servico } from '../nucleo/servico.ts'

/**
 * CPFs impedidos de participar (S-09, decisão 4; D6), só para o **administrador**: auditor com `admin_roles.adm`
 * (ligado só no banco). O pipeline confere o papel auditor (aal2, TOTP, sessão ≤ 8 h); a função SQL confere de novo,
 * com a marca, em `private.eh_adm` (sem ela: `sem_permissao`). O CPF chega em claro, é validado aqui e vai ao banco só
 * como HMAC (`CPF_HMAC_PEPPER`, o mesmo do perfil) e mascarado (`***.123.456-**`): o banco nunca vê o CPF inteiro, e
 * a lista nunca devolve o HMAC. Incluir e remover geram alerta à gestão, sem o CPF.
 */

const id = z.int().positive()
const ORIGENS = ['baly', 'teste', 'painel'] as const
/** Linha antiga, de antes do painel (carga da Baly ou de teste): o banco não tem o mascarado. */
const SEM_MASCARA = '***.***.***-**'

/** Texto livre do administrador: 10 a 200 caracteres, sem caractere de controle (a tela avisa: sem dado pessoal). */
const esquemaMotivo = z
  .string({ error: 'motivo_obrigatorio' })
  .trim()
  .min(10, { error: 'motivo_obrigatorio' })
  .max(200, { error: 'motivo_obrigatorio' })
  .refine((motivo) => !/\p{Cc}/u.test(motivo), { error: 'motivo_obrigatorio' })

export const entradaImpedidosListar = z.strictObject({
  cursor: esquemaCursor.optional(),
  limite: z.int().min(1).max(200).optional(),
})

export const saidaImpedidosListar = z.object({
  itens: z.array(
    z.object({
      id,
      /** Sempre mascarado: `***.123.456-**`. */
      cpf: z.string().regex(/^\*\*\*\.(\d{3}|\*{3})\.(\d{3}|\*{3})-\*\*$/),
      motivo: z.string().nullable(),
      origem: z.enum(ORIGENS),
      criado_em: z.string(),
      /** Nome de quem incluiu (da equipe); nulo na carga antiga. */
      criado_por: z.string().nullable(),
    }),
  ),
  proximo_cursor: z.string().nullable(),
})
export type SaidaImpedidosListar = z.output<typeof saidaImpedidosListar>

export const entradaImpedidoAdicionar = z.strictObject({ cpf: esquemaCpf, motivo: esquemaMotivo })

/** `ja_cadastrado`: já existe conta de participante com o CPF (ela passa a ser impedida: aprovação e logística barram). */
export const saidaImpedidoAdicionar = z.object({ id, ja_cadastrado: z.boolean() })

export const entradaImpedidoRemover = z.strictObject({ id })
export const saidaImpedidoRemover = z.object({ id })

const LISTA = z.object({
  itens: z.array(
    z.object({
      id,
      cpf: z.string().nullable(),
      motivo: z.string().nullable(),
      origem: z.enum(ORIGENS),
      criado_em: z.string(),
      criado_por: z.string().nullable(),
    }),
  ),
  proximo: id.nullable(),
})

/** `admin impedidos listar`: do mais novo para o mais antigo, por cursor; o acesso fica registrado (Marco Civil). */
export const impedidosListar = servico({
  nome: 'admin.impedidosListar',
  entrada: entradaImpedidosListar,
  saida: saidaImpedidosListar,
  papeis: ['auditor', 'gestao'],
  registrarAcesso: 'admin.impedidosListar',
  executar: async (dados, { sql }) => {
    const r = await sql.chamar(
      'impedidos_list',
      { p_cursor: dados.cursor ?? null, p_limite: dados.limite ?? 20 },
      { ator: 'p_actor' },
    )
    if (!r.ok) return r
    const lido = LISTA.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const { itens, proximo } = lido.data
    return ok<SaidaImpedidosListar>({
      itens: itens.map(({ cpf, ...resto }) => ({ ...resto, cpf: cpf ?? SEM_MASCARA })),
      proximo_cursor: proximo === null ? null : cursorDoId(proximo),
    })
  },
})

const ADICIONADO = z.object({ ok: z.literal(true), id, ja_cadastrado: z.boolean() })

/** `admin impedidos adicionar`: CPF validado aqui; ao banco só o HMAC e o mascarado. */
export const impedidoAdicionar = servico({
  nome: 'admin.impedidoAdicionar',
  entrada: entradaImpedidoAdicionar,
  saida: saidaImpedidoAdicionar,
  erros: ['cpf_invalido', 'cpf_ja_impedido', 'motivo_obrigatorio'],
  papeis: ['auditor', 'gestao'],
  registrarAcesso: 'admin.impedidoAdicionar',
  executar: async (dados, ajuda) => {
    const r = await ajuda.sql.chamar(
      'impedido_add',
      {
        p_cpf_hash: ajuda.cripto().hmacCpf(dados.cpf),
        p_cpf_mascarado: mascararCpf(dados.cpf),
        p_motivo: dados.motivo,
      },
      { ator: 'p_actor' },
    )
    if (!r.ok) return r
    const lido = ADICIONADO.safeParse(r.dados)
    return lido.success ? ok({ id: lido.data.id, ja_cadastrado: lido.data.ja_cadastrado }) : falha('erro_interno')
  },
})

const REMOVIDO = z.object({ ok: z.literal(true), id })

/** `admin impedidos remover`: o registro (e o HMAC) sai da lista; a conta deixa de ser impedida. */
export const impedidoRemover = servico({
  nome: 'admin.impedidoRemover',
  entrada: entradaImpedidoRemover,
  saida: saidaImpedidoRemover,
  erros: ['impedido_nao_encontrado'],
  papeis: ['auditor', 'gestao'],
  registrarAcesso: 'admin.impedidoRemover',
  executar: async (dados, { sql }) => {
    const r = await sql.chamar('impedido_remove', { p_id: dados.id }, { ator: 'p_actor' })
    if (!r.ok) return r
    const lido = REMOVIDO.safeParse(r.dados)
    return lido.success && lido.data.id === dados.id ? ok({ id: lido.data.id }) : falha('erro_interno')
  },
})
