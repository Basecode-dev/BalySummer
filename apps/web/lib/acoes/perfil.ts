'use server'

import { revalidatePath } from 'next/cache'
import { conta } from '@baly/core/conta'
import { texto, textoDoForm } from '@/lib/cupom/entrada'
import { ehErroDeSessao } from '@/lib/cupom/erros'
import { mensagem } from '@/lib/mensagens'
import { limpar, nucleo, participante } from '@/lib/servicos'
import type { RespostaFalha } from '@/lib/servicos'

/**
 * Perfil, LGPD e endereço de entrega (F2 a F5; S-09). Cada entrada é montada aqui, campo a campo, a partir de um valor
 * fechado (booleano, um dos dois tipos de pedido) ou dos campos do formulário; nada do cliente passa direto ao serviço.
 */

/** F2: consentimento de marketing (opcional e separado, regulamento 11.4). */
export async function alterarMarketingAcao(marketing: unknown) {
  const r = await (await participante()).chamar(conta.alterarMarketing, { marketing: marketing === true })
  if (r.ok) revalidatePath('/app/perfil')
  return limpar(r)
}

/** F3/F4: só registra o pedido e devolve o prazo; repetido com outro aberto, o mesmo protocolo. */
export async function pedirLgpdAcao(tipo: unknown) {
  const r = await (await participante()).chamar(conta.pedirLgpd, { tipo: tipo === 'exclusao' ? 'exclusao' : 'acesso' })
  return limpar(r)
}

/**
 * Os pedidos de dados de quem está logado, para o bloco "Seus dados" do regulamento (08/11, decisão do responsável: o
 * pedido sai do perfil e fica junto da política de privacidade). A página é pública e estática: sem sessão, só
 * `sem_sessao`, sem redirecionar. Do perfil sai só protocolo, tipo e situação, nunca dado pessoal.
 */
export async function pedidosLgpdAcao() {
  const r = await (await participante()).chamar(conta.perfil, {})
  if (r.ok) {
    return {
      estado: 'logado' as const,
      pedidos: r.dados.pedidos_lgpd.map(({ protocolo, tipo, status }) => ({ protocolo, tipo, status })),
    }
  }
  if (ehErroDeSessao(r.erro)) return { estado: 'sem_sessao' as const }
  return { estado: 'erro' as const, mensagem: r.mensagem }
}

/** F5: aceite das versões vigentes do regulamento e da privacidade (a caixa precisa estar marcada). */
export async function aceitarTermosAcao(form: FormData) {
  const r = await (
    await participante()
  ).chamar(conta.aceitarTermos, { aceite_termos: form.get('aceite_termos') === 'sim' })
  if (r.ok) revalidatePath('/app', 'layout')
  return limpar(r)
}

/**
 * Endereço de entrega (S-09, R2 item 3; regulamento 9.6): o endereço campo a campo, a senha de novo e o Turnstile
 * (`endereco`). Sucesso libera os brindes que esperavam o endereço; a resposta traz só o resumo mascarado. A senha
 * nunca volta.
 */
export async function definirEnderecoAcao(form: FormData) {
  const complemento = textoDoForm(form, 'complemento', 80).trim()
  const referencia = textoDoForm(form, 'referencia', 100).trim()
  const r = await (
    await participante()
  ).chamar(conta.definirEndereco, {
    endereco: {
      cep: textoDoForm(form, 'cep', 12),
      logradouro: textoDoForm(form, 'logradouro', 140),
      numero: textoDoForm(form, 'numero', 12),
      ...(complemento === '' ? {} : { complemento }),
      bairro: textoDoForm(form, 'bairro', 100),
      cidade: textoDoForm(form, 'cidade', 100),
      uf: textoDoForm(form, 'uf', 2),
      ...(referencia === '' ? {} : { referencia }),
    },
    senha: textoDoForm(form, 'senha', 72),
    turnstile: textoDoForm(form, 'cf-turnstile-response', 4096),
  })
  if (r.ok) revalidatePath('/app', 'layout')
  return limpar(r)
}

function falhaInterna(): RespostaFalha {
  return { ok: false, erro: 'erro_interno', mensagem: mensagem('erro_interno') }
}

/** CEP → logradouro, bairro, cidade e UF (P3), para preencher o formulário; falhou, a pessoa digita. */
export async function buscarCepAcao(cep: unknown) {
  let consultar
  try {
    consultar = nucleo().cep
  } catch {
    return limpar(falhaInterna())
  }
  return limpar(await (await participante()).chamar(consultar, { cep: texto(cep, 12) }))
}
