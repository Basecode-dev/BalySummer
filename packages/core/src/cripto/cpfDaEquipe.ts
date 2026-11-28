import type { Cripto } from './index.ts'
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
