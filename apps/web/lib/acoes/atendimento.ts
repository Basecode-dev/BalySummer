'use server'

import { revalidatePath } from 'next/cache'
import { admin } from '@baly/core/admin'
import { comoTexto } from '@/lib/equipe/formulario'
import { equipe, limpar } from '@/lib/servicos'

/**
 * Canal de atendimento (brindes_especificacao), só o administrador: `https://` (ex.: `https://wa.me/55…`) ou `mailto:`,
 * até 300 caracteres. Do cliente vem só o texto (ou nulo, para tirar); o serviço valida (Zod) e o banco confere de
 * novo, com alerta à gestão. Depois de gravar, as páginas públicas (estáticas) são relidas: o rodapé mostra o link.
 */
export async function definirCanalAtendimento(url: unknown) {
  const r = await (
    await equipe()
  ).chamar(admin.canalAtendimento, { url: url === null ? null : comoTexto(url).slice(0, 2000) })
  if (r.ok) {
    revalidatePath('/', 'layout')
    revalidatePath('/admin/atendimento')
  }
  return limpar(r)
}
