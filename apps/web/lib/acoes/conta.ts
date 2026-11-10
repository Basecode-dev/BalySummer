'use server'

import { conta } from '@baly/core/conta'
import type { CodigoErro } from '@baly/core/erros'
import { mensagem } from '@/lib/mensagens'
import {
  anonimo,
  apagarSessao,
  apagarTokenCadastro,
  gravarSessao,
  gravarTokenCadastro,
  lerTokenCadastro,
  limpar,
} from '@/lib/servicos'
import type { Limpo, Resposta, RespostaFalha } from '@/lib/servicos'
import { somenteDigitos } from '@/lib/formatos/mascaras'
import { IDADE_MINIMA } from '@/lib/validacao/cadastro'
import { dataBrParaDia } from '@/lib/validacao/datas'
import { CAMPO_DO_TURNSTILE, marcado, texto } from '@/lib/validacao/formulario'

/**
 * Ações da conta do participante (CONTRATO-TELAS C3, V1, V2, E1 a E3; guia do front §6.3 e §6.4). Cada uma monta a
 * entrada **campo a campo** a partir do `FormData` (campo a mais do cliente nunca chega ao serviço), chama o serviço
 * pelo `@/lib/servicos` e devolve **sempre** `limpar(...)`. Sessão e token do cadastro vão só para cookie `HttpOnly`:
 * nunca voltam ao navegador. Erro sai com o texto de `@baly/core/mensagens`.
 *
 * Assinatura do `useActionState`: `(estadoAnterior, formData) => estado`.
 */

/** O que a tela recebe: `null` antes do primeiro envio. */
export type EstadoDaAcao<T> = Limpo<Resposta<T, CodigoErro>> | null

export type EstadoCadastro = EstadoDaAcao<{ email: string; reenviar_em: string; expira_em: string }>
export type EstadoConfirmar = EstadoDaAcao<Record<string, never>>
export type EstadoReenvio = EstadoDaAcao<{ reenviar_em: string; expira_em: string }>
export type EstadoEntrar = EstadoDaAcao<Record<string, never>>
export type EstadoRecuperar = EstadoDaAcao<{ reenviar_em: string }>
export type EstadoRedefinir = EstadoDaAcao<Record<string, never>>

/**
 * O token do cadastro é selado pelo servidor por 24 h (`conta/token.ts`); o `expira_em` da resposta é o do **código**
 * (10 min). O cookie vive o mesmo que o token, senão o "Reenviar código" deixaria de funcionar depois de 10 minutos.
 */
const VALIDADE_DO_CADASTRO_MS = 24 * 3600_000

function falhaLocal(erro: CodigoErro): RespostaFalha<CodigoErro> {
  return { ok: false, erro, mensagem: mensagem(erro) }
}

/** O texto de `menor_de_idade` tem `{idade}`; o serviço devolve o código do campo sem o número. */
function comIdade<T>(r: Resposta<T, CodigoErro>): Resposta<T, CodigoErro> {
  if (r.ok || r.campos?.nascimento?.erro !== 'menor_de_idade') return r
  return {
    ...r,
    campos: {
      ...r.campos,
      nascimento: { erro: 'menor_de_idade', mensagem: mensagem('menor_de_idade', { idade: IDADE_MINIMA }) },
    },
  }
}

// ── Cadastro (C3) ────────────────────────────────────────────────────────────────────────────────────────────────

export async function criarConta(_anterior: EstadoCadastro, form: FormData): Promise<EstadoCadastro> {
  const nascimento = texto(form, 'nascimento')
  const celular = somenteDigitos(texto(form, 'celular'))
  const entrada = {
    nome: texto(form, 'nome'),
    cpf: somenteDigitos(texto(form, 'cpf')),
    // A tela mostra dd/mm/aaaa; o serviço recebe AAAA-MM-DD (o texto como veio, se não for data: o serviço recusa).
    nascimento: dataBrParaDia(nascimento) ?? nascimento,
    email: texto(form, 'email'),
    // Opcional: vazio não é enviado.
    ...(celular === '' ? {} : { celular }),
    senha: texto(form, 'senha'),
    aceite_termos: marcado(form, 'aceite_termos'),
    marketing: marcado(form, 'marketing'),
    turnstile: texto(form, CAMPO_DO_TURNSTILE),
  }
  const r = await (await anonimo()).chamar(conta.criar, entrada)
  if (!r.ok) return limpar(comIdade(r))
  await gravarTokenCadastro(r.dados.token_cadastro, new Date(Date.now() + VALIDADE_DO_CADASTRO_MS).toISOString())
  // Só o que a tela usa; o token do cadastro fica no cookie.
  return limpar({
    ok: true,
    dados: { email: r.dados.email, reenviar_em: r.dados.reenviar_em, expira_em: r.dados.expira_em },
  })
}

// ── Verificação (V1, V2) ─────────────────────────────────────────────────────────────────────────────────────────

/** Recusas em que o cadastro pendente acabou: o cookie dele não serve mais. */
const CADASTRO_ENCERRADO: ReadonlySet<CodigoErro> = new Set(['cadastro_expirado', 'cadastro_nao_concluido'])

export async function confirmarCadastro(_anterior: EstadoConfirmar, form: FormData): Promise<EstadoConfirmar> {
  const token = await lerTokenCadastro()
  // Sem o cookie (vencido, ou cadastro feito em outro navegador): começar de novo.
  if (token === null) return limpar(falhaLocal('cadastro_expirado'))
  const r = await (
    await anonimo()
  ).chamar(conta.confirmar, {
    token_cadastro: token,
    codigo: somenteDigitos(texto(form, 'codigo')),
  })
  if (!r.ok) {
    if (CADASTRO_ENCERRADO.has(r.erro)) await apagarTokenCadastro()
    return limpar(r)
  }
  await apagarTokenCadastro()
  await gravarSessao('participante', r.dados.sessao)
  // Sem o redirecionamento do Next: ele navega sem recarregar, e a CSP da página pública seguiria valendo na área (P-286).
  // O formulário entra na área recarregando a página (`entrarNaArea`).
  return limpar({ ok: true, dados: {} })
}

export async function reenviarCodigo(_anterior: EstadoReenvio, form: FormData): Promise<EstadoReenvio> {
  const token = await lerTokenCadastro()
  if (token === null) return limpar(falhaLocal('cadastro_expirado'))
  const r = await (
    await anonimo()
  ).chamar(conta.reenviarCodigo, {
    token_cadastro: token,
    turnstile: texto(form, CAMPO_DO_TURNSTILE),
  })
  if (!r.ok && r.erro === 'cadastro_expirado') await apagarTokenCadastro()
  return limpar(r)
}

// ── Entrar (E1) ──────────────────────────────────────────────────────────────────────────────────────────────────

export async function entrar(_anterior: EstadoEntrar, form: FormData): Promise<EstadoEntrar> {
  const r = await (
    await anonimo()
  ).chamar(conta.entrar, {
    email: texto(form, 'email'),
    senha: texto(form, 'senha'),
    turnstile: texto(form, CAMPO_DO_TURNSTILE),
  })
  if (!r.ok) return limpar(r)
  await gravarSessao('participante', r.dados.sessao)
  // Como na confirmação: o formulário entra na área recarregando a página (P-286).
  return limpar({ ok: true, dados: {} })
}

// ── Recuperar a senha (E2, E3) ───────────────────────────────────────────────────────────────────────────────────

export async function recuperarSenha(_anterior: EstadoRecuperar, form: FormData): Promise<EstadoRecuperar> {
  const r = await (
    await anonimo()
  ).chamar(conta.recuperar, {
    email: texto(form, 'email'),
    turnstile: texto(form, CAMPO_DO_TURNSTILE),
  })
  return limpar(r)
}

/**
 * E3 (sem Turnstile: o código de 10 dígitos e os limites protegem). Com a senha nova, o servidor encerra **todas** as
 * sessões da conta; os cookies deste navegador também saem, e a tela leva a pessoa ao `/entrar`.
 */
export async function redefinirSenha(_anterior: EstadoRedefinir, form: FormData): Promise<EstadoRedefinir> {
  const r = await (
    await anonimo()
  ).chamar(conta.redefinirSenha, {
    email: texto(form, 'email'),
    codigo: somenteDigitos(texto(form, 'codigo')),
    senha: texto(form, 'senha'),
  })
  if (r.ok) await apagarSessao('participante')
  return limpar(r)
}
