import { z } from 'zod'

/**
 * Entrada e saída do `endereco cep` (S-05; CONTRATO-TELAS P3). Puro (só Zod), para a tela pré-validar o CEP com a
 * mesma regra do servidor (`@baly/core/endereco/esquemas`; também reexportado em `@baly/core/leituras/esquemas`).
 */

/** As 27 UFs, pela sigla: a resposta do ViaCEP e, na S-07, o endereço do resgate. */
export const UFS = [
  'AC',
  'AL',
  'AM',
  'AP',
  'BA',
  'CE',
  'DF',
  'ES',
  'GO',
  'MA',
  'MG',
  'MS',
  'MT',
  'PA',
  'PB',
  'PE',
  'PI',
  'PR',
  'RJ',
  'RN',
  'RO',
  'RR',
  'RS',
  'SC',
  'SE',
  'SP',
  'TO',
] as const
export type Uf = (typeof UFS)[number]

/** 8 dígitos ASCII, com ou sem o hífen depois do 5º (`\d` sem a flag `u` não aceita dígitos de outras escritas). */
export const REGEX_CEP = /^\d{5}-?\d{3}$/

/** Código de campo do contrato (§1.3) para CEP mal formado: "CEP inválido: são 8 números." */
const CEP_INVALIDO = { error: 'cep_invalido' } as const

/**
 * O CEP chega normalizado para 8 dígitos; mal formado → `campos.cep: cep_invalido`. Qualquer outro campo (URL, host…)
 * é `entrada_invalida`.
 */
export const entradaCep = z.strictObject({
  cep: z
    .string(CEP_INVALIDO)
    .max(12, CEP_INVALIDO)
    .trim()
    .regex(REGEX_CEP, CEP_INVALIDO)
    .transform((cep) => cep.replace('-', '')),
})
export type EntradaCep = z.input<typeof entradaCep>

/** Só os 4 campos do contrato. Logradouro e bairro vêm vazios no CEP geral de uma cidade (a tela libera a digitação). */
export const saidaCep = z.strictObject({
  logradouro: z.string().max(120),
  bairro: z.string().max(120),
  cidade: z.string().min(1).max(120),
  uf: z.enum(UFS),
})
export type SaidaCep = z.output<typeof saidaCep>
