'use server'

import { revalidatePath } from 'next/cache'
import { conta, TEXTOS_DOS_MOTIVOS_LGPD } from '@baly/core/conta'
import { comIdade } from '@/lib/acoes/idade'
import { texto, textoDoForm } from '@/lib/cupom/entrada'
import { ehErroDeSessao } from '@/lib/cupom/erros'
import { mensagem } from '@/lib/mensagens'
import { limpar, nucleo, participante } from '@/lib/servicos'
import type { RespostaFalha } from '@/lib/servicos'
import { dataBrParaDia } from '@/lib/validacao/datas'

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
 * `sem_sessao`, sem redirecionar. S-10: pelo `conta.lgpdPedidos` (sem decifrar nada), só o que o bloco mostra:
 * protocolo, tipo, situação, prazo, até quando dá para baixar, se dá (`pode_baixar`, do núcleo) e o texto do motivo
 * da resposta (o do núcleo, que o titular lê).
 */
export async function pedidosLgpdAcao() {
  const r = await (await participante()).chamar(conta.lgpdPedidos, {})
  if (r.ok) {
    return {
      estado: 'logado' as const,
      pedidos: r.dados.itens.map((p) => ({
        protocolo: p.protocolo,
        tipo: p.tipo,
        status: p.status,
        prazo_ate: p.prazo_ate,
        disponivel_ate: p.disponivel_ate,
        pode_baixar: p.pode_baixar,
        resposta: p.resposta_motivo === null ? null : TEXTOS_DOS_MOTIVOS_LGPD[p.resposta_motivo],
      })),
    }
  }
  if (ehErroDeSessao(r.erro)) return { estado: 'sem_sessao' as const }
  return { estado: 'erro' as const, mensagem: r.mensagem }
}

/**
 * S-10: a cópia dos próprios dados (acesso liberado pela gestão, por 7 dias): o protocolo, a senha de novo e o
 * Turnstile (`lgpd_baixar`). O arquivo volta só nesta resposta, para o navegador montar o download; não fica salvo em
 * lugar nenhum. A senha nunca volta.
 */
export async function baixarLgpdAcao(protocolo: unknown, form: FormData) {
  const r = await (
    await participante()
  ).chamar(conta.lgpdBaixar, {
    protocolo: texto(protocolo, 20),
    senha: textoDoForm(form, 'senha', 72),
    turnstile: textoDoForm(form, 'cf-turnstile-response', 4096),
  })
  return limpar(r)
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
 * (`endereco`). A resposta traz só o resumo mascarado e, desde a S-11, quantos brindes em conferência receberam o
 * endereço novo e quantos já estão com a logística (não mudam). A senha nunca volta.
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

/**
 * S-11 (P-304; regulamento 9.6.1): o participante corrige nome, data de nascimento e celular, com a senha de novo e o
 * Turnstile (`perfil`). CPF e e-mail não entram (só pelo atendimento); `user_id`, UF e cifra nunca vêm do cliente. A
 * tela mostra o nascimento em dd/mm/aaaa e o serviço recebe AAAA-MM-DD (o texto como veio, se não for data: o serviço
 * recusa). Celular em branco não vai: o atual fica (só é trocado, nunca apagado). Os cortes ficam acima dos limites do
 * serviço, para ele recusar em vez de gravar um valor truncado. A resposta diz só **quais** campos mudaram e as
 * contagens dos brindes; a senha nunca volta.
 */
export async function alterarDadosAcao(form: FormData) {
  const nascimento = textoDoForm(form, 'nascimento', 20).trim()
  const celular = textoDoForm(form, 'celular', 40).trim()
  const r = await (
    await participante()
  ).chamar(conta.alterarDados, {
    nome: textoDoForm(form, 'nome', 200),
    nascimento: dataBrParaDia(nascimento) ?? nascimento,
    ...(celular === '' ? {} : { celular }),
    senha: textoDoForm(form, 'senha', 72),
    turnstile: textoDoForm(form, 'cf-turnstile-response', 4096),
  })
  if (r.ok) revalidatePath('/app', 'layout')
  return limpar(comIdade(r))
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
