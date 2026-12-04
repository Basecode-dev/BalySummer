import type { Cripto } from './index.ts'
import { normalizarCpf } from './cpf.ts'
import { mascararCpf } from './mascaras.ts'

/** O CPF que não existe (anonimizado) ou que não abriu: a equipe vê só a máscara. */
export const CPF_OCULTO = '***.***.***-**'

/**
 * O CPF que a equipe vê (moderação, conferência, planilha de participantes; S-24: num lugar só). O banco devolve o
 * `cpf_enc` só ao serviço, que decifra com o AAD da linha (`profiles.cpf_enc:<id>`), mascara e descarta: o CPF inteiro
 * nunca sai daqui, nem no registro. Cifra que não abre (AAD de outra linha, valor corrompido) sai oculta e fica
 * registrada, sem derrubar a tela.
 */
export function cpfMascaradoDaCifra(
  ajuda: { cripto(): Cripto; registrar(detalhe: string): void },
  id: string,
  cifra: string | null,
): string {
  if (cifra === null) return CPF_OCULTO
  try {
    return mascararCpf(ajuda.cripto().decifrar(cifra, `profiles.cpf_enc:${id}`))
  } catch {
    ajuda.registrar('cpf_enc_nao_abre')
    return CPF_OCULTO
  }
}

/**
 * O CPF inteiro (000.000.000-00), só para o envio do brinde (P-393, 04/12, decisão do responsável a pedido da
 * logística da Baly: a NF-e e a DACE do envio exigem o CPF do destinatário): a conferência do resgate (pedido e "Neste
 * envio"; auditor, gestão e logística) e Entregas (detalhe e planilha; só a logística), com papel, TOTP e cada abertura
 * registrada. Fora dali vale {@link cpfMascaradoDaCifra}. Nunca vai a registro, log nem CLI. Cifra que não abre →
 * oculto e registrado, como na máscara.
 */
export function cpfCompletoDaCifra(
  ajuda: { cripto(): Cripto; registrar(detalhe: string): void },
  id: string,
  cifra: string | null,
): string {
  if (cifra === null) return CPF_OCULTO
  try {
    const digitos = normalizarCpf(ajuda.cripto().decifrar(cifra, `profiles.cpf_enc:${id}`))
    if (digitos === null) throw new Error('cpf_invalido')
    return `${digitos.slice(0, 3)}.${digitos.slice(3, 6)}.${digitos.slice(6, 9)}-${digitos.slice(9)}`
  } catch {
    ajuda.registrar('cpf_enc_nao_abre')
    return CPF_OCULTO
  }
}
