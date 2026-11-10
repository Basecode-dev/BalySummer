'use server'

import { revalidatePath } from 'next/cache'
import { equipe as servicosDaEquipe } from '@baly/core/admin'
import { conta } from '@baly/core/conta'
import { anonimo, apagarSessao, equipe, gravarSessao, limpar } from '@/lib/servicos'
import { comoTexto, texto } from '@/lib/equipe/formulario'

/**
 * Ações do acesso da equipe (Q1 a Q4, Q7). Cada uma monta a entrada **campo a campo** e devolve `limpar(resposta)`:
 * a sessão vai só para os cookies `HttpOnly` da **equipe** (nunca os do participante) e nunca volta ao cliente. O
 * `qr_svg` do TOTP passa só no `iniciarMfa` (mostrado uma vez e descartado pela tela).
 */

/** Q1: e-mail, senha e Turnstile (`admin_entrar`). Sessão `aal1` nos cookies da equipe, que não abre tela nenhuma. */
export async function entrar(form: FormData) {
  const r = await (
    await anonimo()
  ).chamar(servicosDaEquipe.entrar, {
    email: texto(form, 'email'),
    senha: texto(form, 'senha'),
    turnstile: texto(form, 'cf-turnstile-response'),
  })
  if (r.ok) await gravarSessao('equipe', r.dados.sessao)
  return limpar(r)
}

/** Q2: o código do autenticador sobre a sessão `aal1`. Sessão `aal2` de até 8 h nos cookies da equipe. */
export async function entrarTotp(form: FormData) {
  const r = await (await equipe()).chamar(servicosDaEquipe.entrarTotp, { totp: texto(form, 'totp').replace(/\s/g, '') })
  if (r.ok) await gravarSessao('equipe', r.dados.sessao)
  return limpar(r)
}

/** Q3, iniciar: o QR em SVG (uma vez). Única ação que deixa o `qr_svg` sair. */
export async function iniciarMfa() {
  const r = await (await equipe()).chamar(servicosDaEquipe.cadastrarTotp, { acao: 'iniciar' })
  return limpar(r, { manter: ['qr_svg'] })
}

/** Q3, confirmar: o fator do `iniciar` + o primeiro código. Ativa o papel; sessão `aal2` nos cookies da equipe. */
export async function confirmarMfa(fatorId: unknown, form: FormData) {
  const r = await (
    await equipe()
  ).chamar(servicosDaEquipe.cadastrarTotp, {
    acao: 'confirmar',
    fator_id: comoTexto(fatorId),
    codigo: texto(form, 'codigo').replace(/\s/g, ''),
  })
  if (r.ok && 'sessao' in r.dados) await gravarSessao('equipe', r.dados.sessao)
  return limpar(r)
}

/** Q4: e-mail, código do convite (10 dígitos) e senha própria, sem Turnstile. Sessão `aal1`, só para o Q3. */
export async function ativar(form: FormData) {
  const r = await (
    await anonimo()
  ).chamar(servicosDaEquipe.ativar, {
    email: texto(form, 'email'),
    codigo: texto(form, 'codigo').replace(/\D/g, ''),
    senha: texto(form, 'senha'),
  })
  if (r.ok) await gravarSessao('equipe', r.dados.sessao)
  return limpar(r)
}

const PAPEIS = new Set(['auditor', 'logistica', 'gestao', 'leitura'])

/** Só um dos papéis da lista fechada passa; o resto vai cru e o Zod do serviço recusa. */
function papelDe(valor: unknown): string {
  return typeof valor === 'string' && PAPEIS.has(valor) ? valor : comoTexto(valor)
}

/** X2 (só gestão): convite com nome, e-mail, CPF e papel; o código vai por e-mail e o convite vale 72 h no banco. */
export async function convidar(form: FormData) {
  const r = await (
    await equipe()
  ).chamar(servicosDaEquipe.convidar, {
    nome: texto(form, 'nome'),
    email: texto(form, 'email'),
    cpf: texto(form, 'cpf').replace(/\D/g, ''),
    papel: papelDe(texto(form, 'papel')),
  })
  if (r.ok) revalidatePath('/admin/usuarios')
  return limpar(r)
}

/**
 * Reenviar convite (10/11, só gestão): só o id da pessoa. O banco confere que o convite ainda está pendente (vencido ou
 * não), renova as 24 h e o servidor reenvia o código pelo Auth; o e-mail não volta ao cliente.
 */
export async function reenviarConvite(usuarioId: unknown) {
  const r = await (await equipe()).chamar(servicosDaEquipe.reenviarConvite, { usuario_id: comoTexto(usuarioId) })
  if (r.ok) revalidatePath('/admin/usuarios')
  return limpar(r)
}

/** X3 (só gestão): dar ou tirar um papel (uma pessoa tem um papel por vez; ninguém muda o próprio, o banco confere). */
export async function definirPapel(usuarioId: unknown, papel: unknown, acao: unknown) {
  const r = await (
    await equipe()
  ).chamar(servicosDaEquipe.definirPapel, {
    usuario_id: comoTexto(usuarioId),
    papel: papelDe(papel),
    acao: acao === 'tirar' ? 'tirar' : 'dar',
  })
  if (r.ok) revalidatePath('/admin/usuarios')
  return limpar(r)
}

/** Q7: encerra a sessão no Auth e apaga os cookies da equipe em qualquer resultado (a do participante continua). */
export async function sair() {
  const r = await (await equipe()).chamar(conta.sair, {})
  await apagarSessao('equipe')
  return limpar(r)
}
