'use server'

import { revalidatePath } from 'next/cache'
import { estoque, premios } from '@baly/core/resgate'
import { equipe, limpar } from '@/lib/servicos'
import { comoInteiro, comoTexto, decimal, inteiro, opcional, texto } from '@/lib/equipe/formulario'

/**
 * Ações dos prêmios (as faixas do regulamento) e do estoque (G5 a G9, T2, G8). Todo auditor e a gestão editam prêmios
 * (com auditoria e alerta à gestão, no banco); repor é da logística e da gestão; ajustar, do auditor e da gestão. O
 * `idem` é gerado pela tela ao abrir o formulário e repetido no "tentar de novo" (P-130).
 */

function releitura(): void {
  revalidatePath('/admin/catalogo')
  revalidatePath('/admin/estoque')
}

function idemDe(form: FormData): { idem?: string } {
  const idem = opcional(form, 'idem')
  return idem === undefined ? {} : { idem }
}

/** G5: o prêmio nasce inativo (criar e ativar são dois passos, cada um com alerta à gestão). */
export async function criarPremio(form: FormData) {
  const ordem = opcional(form, 'ordem')
  const r = await (
    await equipe()
  ).chamar(premios.criar, {
    nome: texto(form, 'nome'),
    faixa_pontos: inteiro(form, 'faixa_pontos'),
    modelo: texto(form, 'modelo'),
    valor_mercado: decimal(form, 'valor_mercado'),
    estoque_inicial: inteiro(form, 'estoque_inicial'),
    ...(ordem === undefined ? {} : { ordem: comoInteiro(ordem) }),
    ...idemDe(form),
  })
  if (r.ok) releitura()
  return limpar(r)
}

/** G6: só os campos que mudaram (a tela manda só esses; vazio não vai). `faixa_pontos` só sem resgate. */
export async function editarPremio(id: unknown, form: FormData) {
  const nome = opcional(form, 'nome')
  const faixa = opcional(form, 'faixa_pontos')
  const modelo = opcional(form, 'modelo')
  const valor = opcional(form, 'valor_mercado')
  const ordem = opcional(form, 'ordem')
  const r = await (
    await equipe()
  ).chamar(premios.editar, {
    id: comoInteiro(id),
    ...(nome === undefined ? {} : { nome }),
    ...(faixa === undefined ? {} : { faixa_pontos: comoInteiro(faixa) }),
    ...(modelo === undefined ? {} : { modelo }),
    ...(valor === undefined ? {} : { valor_mercado: decimal(form, 'valor_mercado') }),
    ...(ordem === undefined ? {} : { ordem: comoInteiro(ordem) }),
  })
  if (r.ok) releitura()
  return limpar(r)
}

/** G7: ativar ou desativar (prêmio com resgate nunca é apagado, só desativado). */
export async function ativarPremio(id: unknown, ativo: unknown) {
  const servico = ativo === true ? premios.ativar : premios.desativar
  const r = await (await equipe()).chamar(servico, { id: comoInteiro(id) })
  if (r.ok) releitura()
  return limpar(r)
}

/** G9: apagar o prêmio nunca usado. */
export async function apagarPremio(id: unknown) {
  const r = await (await equipe()).chamar(premios.apagar, { id: comoInteiro(id) })
  if (r.ok) releitura()
  return limpar(r)
}

/** T2: repor (logística e gestão), com `idem`. */
export async function reporEstoque(premioId: unknown, form: FormData) {
  const r = await (
    await equipe()
  ).chamar(estoque.repor, {
    premio_id: comoInteiro(premioId),
    quantidade: inteiro(form, 'quantidade'),
    ...idemDe(form),
  })
  if (r.ok) releitura()
  return limpar(r)
}

/** G8: ajustar o total (auditor e gestão), com o motivo da lista fechada (nada de texto livre na auditoria). */
export async function ajustarEstoque(premioId: unknown, form: FormData) {
  const motivo = opcional(form, 'motivo')
  const r = await (
    await equipe()
  ).chamar(estoque.ajustar, {
    premio_id: comoInteiro(premioId),
    estoque_total: inteiro(form, 'estoque_total'),
    ...(motivo === undefined ? {} : { motivo: comoTexto(motivo) }),
  })
  if (r.ok) releitura()
  return limpar(r)
}
