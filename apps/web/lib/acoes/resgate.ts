'use server'

import { revalidatePath } from 'next/cache'
import { resgate } from '@baly/core/resgate'
import { textoDoForm } from '@/lib/cupom/entrada'
import { limpar, participante } from '@/lib/servicos'

/**
 * Confirmar o resgate de um brinde disponível (regulamento oficial novo, 8.6.1; serviço `resgate.confirmar` da
 * migração resgate_confirmado). Para a tela de resgate da frente que porta o visual do colega. A entrada vai campo a
 * campo, a partir do formulário:
 *
 * - `id`: o id da concessão (`faixas[].brinde.id` da cartela ou dos prêmios, ou o `id` do histórico), só dígitos;
 * - `usar_endereco_do_perfil` = `sim`: confirma com o endereço do perfil (nenhum campo de endereço vai);
 * - senão, `cep`, `logradouro`, `numero`, `complemento` (opcional), `bairro`, `cidade`, `uf` e `referencia`
 *   (opcional; 10/11) (o serviço o grava também como o endereço do perfil);
 * - `celular` (obrigatório, 10/11: vira o do perfil e vai, cifrado, para a logística);
 * - `senha` (conferida de novo pelo Auth) e o token do Turnstile (`cf-turnstile-response`, ação `resgate`).
 *
 * Aceito: `{ id, protocolo, status: 'solicitado', confirmado_em, prazo_postagem_ate, endereco_salvo, email }` (e-mail
 * mascarado, para "Enviamos os detalhes para a***@…"). A senha e o endereço nunca voltam.
 */
export async function confirmarResgateAcao(form: FormData) {
  const id = textoDoForm(form, 'id', 20).trim()
  const doPerfil = form.get('usar_endereco_do_perfil') === 'sim'
  const complemento = textoDoForm(form, 'complemento', 80).trim()
  const referencia = textoDoForm(form, 'referencia', 100).trim()
  const r = await (
    await participante()
  ).chamar(resgate.confirmar, {
    // Só dígitos viram número; o resto vai como texto e o serviço recusa (entrada_invalida).
    id: /^\d{1,15}$/.test(id) ? Number(id) : id,
    ...(doPerfil
      ? {}
      : {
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
        }),
    celular: textoDoForm(form, 'celular', 20),
    senha: textoDoForm(form, 'senha', 72),
    turnstile: textoDoForm(form, 'cf-turnstile-response', 4096),
  })
  if (r.ok) revalidatePath('/app', 'layout')
  return limpar(r)
}
