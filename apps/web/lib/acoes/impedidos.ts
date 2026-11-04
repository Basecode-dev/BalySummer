'use server'

import { revalidatePath } from 'next/cache'
import { admin } from '@baly/core/admin'
import { equipe, limpar } from '@/lib/servicos'
import { comoInteiro, texto } from '@/lib/equipe/formulario'

/**
 * Ações dos CPFs impedidos (S-09, decisão 4), só para o administrador (auditor com `admin_roles.adm`, conferido no
 * banco). O CPF digitado vai ao serviço só com os dígitos, que o valida e manda ao banco só o HMAC e o mascarado; ele
 * nunca volta ao cliente (a resposta traz só `id` e `ja_cadastrado`).
 */

/** Incluir um CPF, com motivo de 10 a 200 caracteres (sem dado pessoal). */
export async function adicionarImpedido(form: FormData) {
  const r = await (
    await equipe()
  ).chamar(admin.impedidoAdicionar, {
    cpf: texto(form, 'cpf').replace(/\D/g, ''),
    motivo: texto(form, 'motivo'),
  })
  if (r.ok) revalidatePath('/admin/impedidos')
  return limpar(r)
}

/** Remover da lista (a conta deixa de ser impedida). */
export async function removerImpedido(id: unknown) {
  const r = await (await equipe()).chamar(admin.impedidoRemover, { id: comoInteiro(id) })
  if (r.ok) revalidatePath('/admin/impedidos')
  return limpar(r)
}
