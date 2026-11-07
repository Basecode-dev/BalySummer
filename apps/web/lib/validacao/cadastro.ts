import type { CodigoErro } from '@baly/core/erros'
import { cpfValido } from './cpf.ts'
import { dataBrParaDia, hojeEmSaoPaulo, nascidoAte } from './datas.ts'

/**
 * Pré-validação do cadastro, do entrar e da recuperação (CONTRATO-TELAS C1, E1 a E3; guia do front §6.3 e §A.1). É um
 * espelho, campo a campo, dos esquemas do servidor (`packages/core/src/conta/esquemas.ts`), sem levar o Zod para o
 * navegador; o teste `cadastro.test.ts` compara as duas regras com os mesmos exemplos. Quem decide é sempre o
 * servidor: aqui só se evita uma ida e volta e se mostra o erro embaixo do campo.
 */

/** Idade mínima do regulamento (cláusula 5.1). O servidor usa a mesma (e o banco confere `idade_minima`). */
export const IDADE_MINIMA = 18

export type CampoDoCadastro = 'nome' | 'cpf' | 'nascimento' | 'email' | 'celular' | 'senha' | 'aceite_termos'

/** Os valores como estão no formulário (com máscara; nascimento em `dd/mm/aaaa`). */
export interface ValoresDoCadastro {
  readonly nome: string
  readonly cpf: string
  readonly nascimento: string
  readonly email: string
  readonly celular: string
  readonly senha: string
  readonly aceite_termos: boolean
}

export type ErrosDoCadastro = Partial<Record<CampoDoCadastro, CodigoErro>>

const NOME = /^\p{L}[\p{L}'’. -]*$/u

export function validarNome(valor: string): CodigoErro | null {
  const nome = valor.trim()
  if (nome.length < 3 || nome.length > 120 || !NOME.test(nome)) return 'nome_invalido'
  const palavras = nome.split(/\s+/).filter((parte) => /\p{L}/u.test(parte))
  return palavras.length >= 2 ? null : 'nome_invalido'
}

export function validarCpf(valor: string): CodigoErro | null {
  return valor.length <= 14 && cpfValido(valor) ? null : 'cpf_invalido'
}

/** `dd/mm/aaaa`: data que existe, de 1900 até hoje (São Paulo), e idade mínima completa. */
export function validarNascimento(valor: string, idadeMinima: number = IDADE_MINIMA): CodigoErro | null {
  const dia = dataBrParaDia(valor)
  if (dia === null || dia < '1900-01-01' || dia > hojeEmSaoPaulo()) return 'nascimento_invalido'
  return dia <= nascidoAte(idadeMinima) ? null : 'menor_de_idade'
}

/** O "e-mail prático" do Zod 4 (`z.email()`), o mesmo do servidor, depois de `trim` e minúsculas. */
const EMAIL = /^(?:[A-Za-z0-9_'+-]+\.)*[A-Za-z0-9_'+-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/

export function validarEmail(valor: string): CodigoErro | null {
  const email = valor.trim().toLowerCase()
  return email.length <= 254 && EMAIL.test(email) ? null : 'email_invalido'
}

/** DDDs em uso no Brasil (Anatel), a mesma lista do servidor. */
const DDDS = new Set([
  11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 24, 27, 28, 31, 32, 33, 34, 35, 37, 38, 41, 42, 43, 44, 45, 46, 47, 48,
  49, 51, 53, 54, 55, 61, 62, 63, 64, 65, 66, 67, 68, 69, 71, 73, 74, 75, 77, 79, 81, 82, 83, 84, 85, 86, 87, 88, 89,
  91, 92, 93, 94, 95, 96, 97, 98, 99,
])

/** Celular é opcional (vazio vale); preenchido: 11 dígitos, DDD que existe e 9 na frente. */
export function validarCelular(valor: string): CodigoErro | null {
  if (valor.trim() === '') return null
  const celular = valor.replace(/[\s().-]/g, '')
  if (valor.length > 20 || !/^\d{2}9\d{8}$/.test(celular)) return 'celular_invalido'
  return DDDS.has(Number(celular.slice(0, 2))) ? null : 'celular_invalido'
}

/** 8 a 72 bytes (limite do Auth), com letras e números. */
export function validarSenha(valor: string): CodigoErro | null {
  if (valor.length < 8 || new TextEncoder().encode(valor).length > 72) return 'senha_fraca'
  return /[A-Za-z]/.test(valor) && /\d/.test(valor) ? null : 'senha_fraca'
}

export function validarCodigo(valor: string): CodigoErro | null {
  return /^\d{10}$/.test(valor) ? null : 'codigo_incompleto'
}

export function validarCampoDoCadastro(campo: CampoDoCadastro, valores: ValoresDoCadastro): CodigoErro | null {
  switch (campo) {
    case 'nome':
      return validarNome(valores.nome)
    case 'cpf':
      return validarCpf(valores.cpf)
    case 'nascimento':
      return validarNascimento(valores.nascimento)
    case 'email':
      return validarEmail(valores.email)
    case 'celular':
      return validarCelular(valores.celular)
    case 'senha':
      return validarSenha(valores.senha)
    case 'aceite_termos':
      return valores.aceite_termos ? null : 'aceite_obrigatorio'
  }
}

export const CAMPOS_DO_CADASTRO: readonly CampoDoCadastro[] = [
  'nome',
  'cpf',
  'nascimento',
  'email',
  'celular',
  'senha',
  'aceite_termos',
]

/** Todos os erros, na ordem dos campos na tela (o foco vai para o primeiro). */
export function validarCadastro(valores: ValoresDoCadastro): ErrosDoCadastro {
  const erros: ErrosDoCadastro = {}
  for (const campo of CAMPOS_DO_CADASTRO) {
    const erro = validarCampoDoCadastro(campo, valores)
    if (erro !== null) erros[campo] = erro
  }
  return erros
}

/**
 * Medidor de 4 barras (protótipo 1048–1053; critério flexibilizado em 06/11 a pedido do colega, porque o verde exigia
 * 12+ caracteres e símbolo ao mesmo tempo). Fora da regra do servidor (8+ caracteres, com letras e números): 1 barra.
 * Cumprida: 2 barras, mais uma por extra (10+ caracteres, 14+ caracteres, maiúscula e minúscula, símbolo), até 4.
 * Só orienta; a regra que vale é a do servidor (`validarSenha`).
 */
export function forcaDaSenha(senha: string): 0 | 1 | 2 | 3 | 4 {
  if (senha === '') return 0
  const cumpreARegra = senha.length >= 8 && /[a-z]/i.test(senha) && /\d/.test(senha)
  if (!cumpreARegra) return 1
  const extras = [
    senha.length >= 10,
    senha.length >= 14,
    /[a-z]/.test(senha) && /[A-Z]/.test(senha),
    /[^a-z0-9]/i.test(senha),
  ].filter(Boolean).length
  return Math.min(4, 2 + extras) as 2 | 3 | 4
}

/**
 * O aviso "essa senha já pode ser usada" (06/11, a pedido do responsável): com a regra cumprida e o medidor ainda fora
 * do verde (2 ou 3 barras), para ninguém achar que precisa chegar ao verde.
 */
export function mostraAvisoDeSenhaAceita(nivel: 0 | 1 | 2 | 3 | 4): boolean {
  return nivel === 2 || nivel === 3
}
