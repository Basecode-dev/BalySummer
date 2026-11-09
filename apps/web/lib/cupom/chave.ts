import { lerQr, modeloDoDocumento, validarEstruturaChave } from '@baly/core/nfce'
import type { CodigoChave, ModeloDoDocumento } from '@baly/core/nfce'

/**
 * A chave digitada (contrato K2): **alfanumérica** (letras nas posições 7 a 18, CNPJ novo), em maiúsculas, mostrada de
 * 4 em 4. A tela pré-valida a estrutura com a regra do core (a mesma do banco); período, repetição e o resto são do
 * serviço (`checarChave`).
 */

export const TAMANHO_DA_CHAVE = 44

/** O que a pessoa digitou ou colou → só `0-9A-Z`, em maiúsculas, até 44 caracteres. */
export function normalizarDigitada(entrada: string): string {
  return entrada
    .replace(/[a-z]/g, (letra) => letra.toUpperCase())
    .replace(/[^0-9A-Z]/g, '')
    .slice(0, TAMANHO_DA_CHAVE)
}

export type TextoColado = { readonly chave: string } | { readonly erro: 'link_nao_reconhecido' }

/**
 * O que a pessoa colou ou digitou no campo da chave (08/11, P-202): os 44 caracteres ou o **link do QR** da NFC-e (no
 * iPhone, a câmera lê o QR e deixa copiar o link). O link é lido aqui, no aparelho, pelo `lerQr` (v1, v2 e v3, só
 * produção): só a chave segue para o serviço; a URL nunca é aberta nem enviada. Link de outra coisa → recusado, para as
 * letras do endereço não virarem uma chave falsa.
 */
export function chaveDoTextoColado(texto: string): TextoColado {
  const limpo = texto.trim()
  if (!/^https?:\/\//i.test(limpo)) return { chave: normalizarDigitada(texto) }
  const leitura = lerQr(limpo)
  return leitura.ok ? { chave: leitura.chave } : { erro: 'link_nao_reconhecido' }
}

/** `3526…` → `3526 1112 …` (grupos de 4, para ler e conferir). */
export function formatarChave(chave: string): string {
  return chave.replace(/(.{4})(?=.)/g, '$1 ')
}

/** Pré-validação de UX: formato, DV, UF, DV do CNPJ, modelo, tpEmis e número. `null` = pode ir ao serviço. */
export function prevalidarChave(chave: string): CodigoChave | null {
  return validarEstruturaChave(chave)
}

/** `nfce` (65) ou `nfe` (55) pela própria chave; outra coisa → `null`. */
export function documentoDaChave(chave: string): ModeloDoDocumento | null {
  return modeloDoDocumento(chave)
}
