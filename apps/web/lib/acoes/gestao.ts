'use server'

import { revalidatePath } from 'next/cache'
import { alertaVisto } from '@baly/core/painel'
import { estoque, premios, produtosEquipe } from '@baly/core/resgate'
import type { ServicosDaImagemDoPremio } from '@baly/core/resgate'
import { mensagem } from '@/lib/mensagens'
import { equipe, limpar, nucleo } from '@/lib/servicos'
import type { RespostaFalha } from '@/lib/servicos'
import { comoInteiro, comoTexto, decimal, inteiro, opcional, texto } from '@/lib/equipe/formulario'

/**
 * Ações dos prêmios (as faixas do regulamento) e do estoque (G5 a G9, T2, G8). Todo auditor e a gestão editam prêmios
 * (com auditoria e alerta à gestão, no banco); repor é da logística e da gestão; ajustar, do auditor e da gestão. O
 * `idem` é gerado pela tela ao abrir o formulário e repetido no "tentar de novo" (P-130).
 */

function releitura(): void {
  revalidatePath('/admin/catalogo')
  revalidatePath('/admin/estoque')
  // brindes_especificacao: a página pública dos brindes (estática) mostra a descrição e a foto de cada faixa.
  revalidatePath('/premios')
}

/** Os serviços da foto do brinde (Storage); sem ambiente, `null` e a ação responde `erro_interno`. */
function servicosDaImagem(): ServicosDaImagemDoPremio | null {
  try {
    return nucleo().premios
  } catch {
    return null
  }
}

function falhaInterna(): RespostaFalha {
  return { ok: false, erro: 'erro_interno', mensagem: mensagem('erro_interno') }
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

/**
 * G6: só os campos que mudaram (a tela manda só esses; vazio não vai). `faixa_pontos` só sem resgate. A descrição
 * (brindes_especificacao) vai sempre que a tela a manda, **mesmo vazia** (vazio tira a descrição); o serviço normaliza
 * e recusa HTML ou mais de 600 caracteres (`descricao_invalida`).
 */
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
    ...(form.has('descricao') ? { descricao: texto(form, 'descricao') } : {}),
  })
  if (r.ok) releitura()
  return limpar(r)
}

/**
 * Foto do brinde, passo 1 (só o administrador): a URL de upload assinada do caminho que o banco decide. Volta ao
 * navegador (é para o PUT direto, sem cookie), como no cupom; o caminho nunca sai.
 */
export async function pedirUploadImagemPremio(id: unknown) {
  const servicos = servicosDaImagem()
  if (servicos === null) return limpar(falhaInterna())
  return limpar(await (await equipe()).chamar(servicos.pedirUploadImagem, { id: comoInteiro(id) }))
}

/** Passo 2: o servidor trata a foto que o navegador enviou (sem decodificar) e troca a foto da faixa. */
export async function processarImagemPremio(uploadId: unknown) {
  const servicos = servicosDaImagem()
  if (servicos === null) return limpar(falhaInterna())
  // Só o texto (o Zod do serviço exige um UUID): nada de caminho, bucket ou tamanho do cliente.
  const r = await (await equipe()).chamar(servicos.processarImagem, { upload_id: comoTexto(uploadId) })
  if (r.ok) releitura()
  return limpar(r)
}

/** Tira a foto da faixa (o arquivo sai do bucket público). */
export async function removerImagemPremio(id: unknown) {
  const servicos = servicosDaImagem()
  if (servicos === null) return limpar(falhaInterna())
  const r = await (await equipe()).chamar(servicos.removerImagem, { id: comoInteiro(id) })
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

// ── Modelos de ioiô (S-13): estoque comum às faixas de ioiô ─────────────────────────────────────────────────────────

/** Novo modelo, com estoque zero (logística, auditor e gestão). */
export async function criarModelo(form: FormData) {
  const r = await (await equipe()).chamar(estoque.modeloCriar, { nome: texto(form, 'nome') })
  if (r.ok) releitura()
  return limpar(r)
}

/** Remover um modelo sem saldo: o já usado em pedido é desativado, o nunca usado é apagado. */
export async function removerModelo(id: unknown) {
  const r = await (await equipe()).chamar(estoque.modeloRemover, { id: comoInteiro(id) })
  if (r.ok) releitura()
  return limpar(r)
}

/** Repor um modelo (logística e gestão), com `idem` (P-130). */
export async function reporModelo(modeloId: unknown, form: FormData) {
  const r = await (
    await equipe()
  ).chamar(estoque.modeloRepor, {
    modelo_id: comoInteiro(modeloId),
    quantidade: inteiro(form, 'quantidade'),
    ...idemDe(form),
  })
  if (r.ok) releitura()
  return limpar(r)
}

/** Ajustar o total de um modelo (auditor e gestão), com o motivo da lista fechada; alerta à gestão. */
export async function ajustarModelo(modeloId: unknown, form: FormData) {
  const motivo = opcional(form, 'motivo')
  const r = await (
    await equipe()
  ).chamar(estoque.modeloAjustar, {
    modelo_id: comoInteiro(modeloId),
    estoque_total: inteiro(form, 'estoque_total'),
    ...(motivo === undefined ? {} : { motivo: comoTexto(motivo) }),
  })
  if (r.ok) releitura()
  return limpar(r)
}

// ── Peças comuns às faixas (S-15): o fardo das faixas de 45, 75 e 200 ───────────────────────────────────────────

/** Repor uma peça comum (logística e gestão), com `idem` (P-130). */
export async function reporPeca(pecaId: unknown, form: FormData) {
  const r = await (
    await equipe()
  ).chamar(estoque.pecaRepor, {
    peca_id: comoInteiro(pecaId),
    quantidade: inteiro(form, 'quantidade'),
    ...idemDe(form),
  })
  if (r.ok) releitura()
  return limpar(r)
}

/** Ajustar o total de uma peça comum (auditor e gestão), com o motivo da lista fechada; alerta à gestão. */
export async function ajustarPeca(pecaId: unknown, form: FormData) {
  const motivo = opcional(form, 'motivo')
  const r = await (
    await equipe()
  ).chamar(estoque.pecaAjustar, {
    peca_id: comoInteiro(pecaId),
    estoque_total: inteiro(form, 'estoque_total'),
    ...(motivo === undefined ? {} : { motivo: comoTexto(motivo) }),
  })
  if (r.ok) releitura()
  return limpar(r)
}

// ── Produtos participantes (G1 a G3; a aba "Produtos participantes" do catálogo) ─────────────────────────────────────

/** G2: pontos por unidade (1 a 1.000), só do SKU; vale para cupons enviados a partir de agora. */
export async function mudarPontosDoProduto(sku: unknown, form: FormData) {
  const r = await (
    await equipe()
  ).chamar(produtosEquipe.pontos, { sku: comoTexto(sku), pontos: inteiro(form, 'pontos') })
  if (r.ok) revalidatePath('/admin/catalogo')
  return limpar(r)
}

/**
 * Editar o produto (S-17, 26/11; antes, 09/11, só o nome): o SKU, o nome e a embalagem. O `/app/cupom` lê o catálogo
 * a cada visita; a lista da página inicial é a do colega, fixa.
 */
export async function editarProduto(sku: unknown, form: FormData) {
  const r = await (
    await equipe()
  ).chamar(produtosEquipe.editar, {
    sku: comoTexto(sku),
    nome: texto(form, 'nome'),
    embalagem: texto(form, 'embalagem'),
  })
  if (r.ok) revalidatePath('/admin/catalogo')
  return limpar(r)
}

/** G3: ativar ou desativar o produto (só o SKU e o liga/desliga fechado). */
export async function ativarProduto(sku: unknown, ativo: unknown) {
  const servico = ativo === true ? produtosEquipe.ativar : produtosEquipe.desativar
  const r = await (await equipe()).chamar(servico, { sku: comoTexto(sku) })
  if (r.ok) revalidatePath('/admin/catalogo')
  return limpar(r)
}

/** G2 (histórico): as últimas mudanças de pontos do SKU. */
export async function historicoDoProduto(sku: unknown) {
  return limpar(await (await equipe()).chamar(produtosEquipe.historico, { sku: comoTexto(sku) }))
}

// ── Painel da gestão (U3) ─────────────────────────────────────────────────────────────────────────────────────────

/** U3: marcar um alerta como visto (só gestão, e por outra pessoa que não quem o gerou; o banco confere). */
export async function marcarAlertaVisto(id: unknown) {
  const r = await (await equipe()).chamar(alertaVisto, { id: comoInteiro(id) })
  if (r.ok) {
    revalidatePath('/admin/auditoria')
    revalidatePath('/admin', 'layout')
  }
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
