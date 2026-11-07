import { describe, expect, test } from 'vitest'
import {
  esquemaCelular,
  esquemaCodigo,
  esquemaCpf,
  esquemaEmail,
  esquemaNascimento,
  esquemaNome,
  esquemaSenha,
} from '@baly/core/conta'
import {
  forcaDaSenha,
  mostraAvisoDeSenhaAceita,
  validarCadastro,
  validarCelular,
  validarCodigo,
  validarCpf,
  validarEmail,
  validarNascimento,
  validarNome,
  validarSenha,
} from './cadastro.ts'
import { cpfValido } from './cpf.ts'
import { dataBrParaDia, hojeEmSaoPaulo, nascidoAte } from './datas.ts'
import { marcado, texto } from './formulario.ts'
import { urlDeAtendimento, urlHttps } from './url.ts'

/**
 * A pré-validação da tela é um espelho dos esquemas do servidor (`packages/core/src/conta/esquemas.ts`): os mesmos
 * exemplos passam pelas duas regras e têm de dar o mesmo resultado. Se o servidor mudar uma regra, este teste quebra.
 */

interface Esquema {
  safeParse(valor: unknown): { success: true } | { success: false; error: { issues: readonly { message: string }[] } }
}

function doServidor(esquema: Esquema, valor: string): string | null {
  const r = esquema.safeParse(valor)
  return r.success ? null : (r.error.issues[0]?.message ?? 'sem_codigo')
}

function brDe(dia: string): string {
  const [a, m, d] = dia.split('-')
  return `${d ?? ''}/${m ?? ''}/${a ?? ''}`
}

/** `dia` + n dias, em AAAA-MM-DD. */
function somarDias(dia: string, n: number): string {
  const data = new Date(`${dia}T12:00:00Z`)
  data.setUTCDate(data.getUTCDate() + n)
  return data.toISOString().slice(0, 10)
}

describe('espelho dos esquemas do servidor', () => {
  test.each([
    'Teste Site Silva',
    'Ana',
    'Ana Maria',
    ' Ana  Maria ',
    'A B',
    'Jo',
    "D'Ávila Souza",
    'João da Silva Júnior',
    'Ana-Maria Souza',
    'Maria 2 Silva',
    '1Ana Souza',
    'Ana Souza!',
    '',
    `${'A'.repeat(60)} ${'B'.repeat(60)}`,
    'Ana .',
  ])('nome %j', (valor) => {
    expect(validarNome(valor)).toBe(doServidor(esquemaNome, valor))
  })

  test.each([
    '16769571544',
    '167.695.715-44',
    '167695715-44',
    '16769571545',
    '11111111111',
    '123.456.789-00',
    '1676957154',
    '167.695.715-444',
    ' 167.695.715-44 ',
    '167 695 715 44',
    '',
    'abcdefghijk',
  ])('CPF %j', (valor) => {
    expect(validarCpf(valor)).toBe(doServidor(esquemaCpf, valor))
  })

  const hoje = hojeEmSaoPaulo()
  const limite = nascidoAte(18, hoje)
  test.each([
    brDe(limite),
    brDe(somarDias(limite, 1)),
    brDe(somarDias(limite, -1)),
    '15/03/1990',
    '01/01/1900',
    '31/12/1899',
    '31/02/1990',
    '29/02/2000',
    '29/02/2001',
    brDe(hoje),
    brDe(somarDias(hoje, 1)),
    '15/3/1990',
    '',
  ])('nascimento %j', (valor) => {
    expect(validarNascimento(valor)).toBe(doServidor(esquemaNascimento(), dataBrParaDia(valor) ?? valor))
  })

  test.each([
    'pessoa@teste.local',
    ' Pessoa@Teste.Local ',
    'nome.sobrenome+tag@exemplo.com.br',
    'a@b.co',
    'a@b.c',
    'sem-arroba.com',
    'dois@@teste.local',
    '.ponto@teste.local',
    'ponto.@teste.local',
    'a..b@teste.local',
    'a@-teste.local',
    'a@teste',
    "o'neil@teste.local",
    '',
    `${'a'.repeat(250)}@b.co`,
  ])('e-mail %j', (valor) => {
    expect(validarEmail(valor)).toBe(doServidor(esquemaEmail, valor))
  })

  test.each([
    '48999991234',
    '(48) 99999-1234',
    '(48) 89999-1234',
    '(20) 99999-1234',
    '(11) 9999-1234',
    '4899999123',
    '+55 48 99999-1234',
    '(99) 91234-5678',
    '(10) 91234-5678',
    '48.99999.1234',
  ])('celular preenchido %j', (valor) => {
    expect(validarCelular(valor)).toBe(doServidor(esquemaCelular, valor))
  })

  test('celular vazio vale (opcional: a ação nem o envia)', () => {
    expect(validarCelular('')).toBeNull()
    expect(validarCelular('   ')).toBeNull()
  })

  test.each([
    'Senha123',
    'senha123',
    'SENHA123',
    'Senha12',
    'SenhaSemNumero',
    '12345678',
    '        1a',
    'çççççç12',
    `a1${'x'.repeat(70)}`,
    `a1${'x'.repeat(71)}`,
    `a1${'é'.repeat(35)}`,
    `a1${'é'.repeat(36)}`,
    '',
  ])('senha %j', (valor) => {
    expect(validarSenha(valor)).toBe(doServidor(esquemaSenha, valor))
  })

  test.each(['1234567890', '123456789', '12345678901', '12345 67890', 'abcdefghij', ''])('código %j', (valor) => {
    expect(validarCodigo(valor)).toBe(doServidor(esquemaCodigo, valor))
  })
})

describe('validação do cadastro inteiro', () => {
  const certo = {
    nome: 'Teste Site Silva',
    cpf: '167.695.715-44',
    nascimento: '15/03/1990',
    email: 'pessoa@teste.local',
    celular: '',
    senha: 'Senha123',
    aceite_termos: true,
  }

  test('tudo certo: nenhum erro', () => {
    expect(validarCadastro(certo)).toStrictEqual({})
  })

  test('um código por campo, na ordem da tela; sem aceite, aceite_obrigatorio; menor de idade', () => {
    expect(
      validarCadastro({
        nome: 'Ana',
        cpf: '123.456.789-00',
        nascimento: brDe(somarDias(nascidoAte(18), 1)),
        email: 'x',
        celular: '(48) 1234',
        senha: 'curta',
        aceite_termos: false,
      }),
    ).toStrictEqual({
      nome: 'nome_invalido',
      cpf: 'cpf_invalido',
      nascimento: 'menor_de_idade',
      email: 'email_invalido',
      celular: 'celular_invalido',
      senha: 'senha_fraca',
      aceite_termos: 'aceite_obrigatorio',
    })
  })

  test('medidor de senha (4 barras): abaixo da regra é fraca; a regra cumprida já é razoável; o verde é alcançável', () => {
    expect(forcaDaSenha('')).toBe(0)
    // Fora da regra do servidor (8+ caracteres, com letras e números): sempre 1 barra, mesmo longa ou com símbolo.
    expect(forcaDaSenha('a')).toBe(1)
    expect(forcaDaSenha('abcdefgh')).toBe(1)
    expect(forcaDaSenha('Abcdefghijklmn!@')).toBe(1)
    expect(forcaDaSenha('abc12')).toBe(1)
    // A regra cumprida: 2 barras.
    expect(forcaDaSenha('abcdefg1')).toBe(2)
    // Um extra (10+ caracteres, maiúscula e minúscula, ou símbolo): 3 barras.
    expect(forcaDaSenha('abcdefghi1')).toBe(3)
    expect(forcaDaSenha('Abcdefg1')).toBe(3)
    expect(forcaDaSenha('abcdefg1!')).toBe(3)
    expect(forcaDaSenha('abcdefghij12')).toBe(3)
    // Dois extras: verde. Uma senha de 10 ou 11 caracteres com maiúscula ou símbolo já chega lá; 14+ também.
    expect(forcaDaSenha('Abcdefghi1')).toBe(4)
    expect(forcaDaSenha('abcdefghi1!')).toBe(4)
    expect(forcaDaSenha('Abcdefg1!')).toBe(4)
    expect(forcaDaSenha('abcdefghijklm1')).toBe(4)
  })

  test('aviso "já pode ser usada": com a regra cumprida e o medidor no laranja ou no amarelo; nunca fora da regra', () => {
    expect([0, 1, 2, 3, 4].map((n) => mostraAvisoDeSenhaAceita(n as 0 | 1 | 2 | 3 | 4))).toStrictEqual([
      false,
      false,
      true,
      true,
      false,
    ])
    expect(mostraAvisoDeSenhaAceita(forcaDaSenha('abcdefg1'))).toBe(true)
    expect(mostraAvisoDeSenhaAceita(forcaDaSenha('abcdefghij12'))).toBe(true)
    expect(mostraAvisoDeSenhaAceita(forcaDaSenha('abcdefgh'))).toBe(false)
    expect(mostraAvisoDeSenhaAceita(forcaDaSenha('Abcdefghi1'))).toBe(false)
  })
})

describe('peças puras', () => {
  test('CPF pelo DV, com ou sem máscara', () => {
    expect(cpfValido('167.695.715-44')).toBe(true)
    expect(cpfValido('16769571544')).toBe(true)
    expect(cpfValido('16769571545')).toBe(false)
    expect(cpfValido('000.000.000-00')).toBe(false)
  })

  test('datas: dd/mm/aaaa → AAAA-MM-DD; 29/02 vira 28/02 nos anos sem 29', () => {
    expect(dataBrParaDia('15/03/1990')).toBe('1990-03-15')
    expect(dataBrParaDia('31/04/1990')).toBeNull()
    expect(dataBrParaDia('1990-03-15')).toBeNull()
    expect(nascidoAte(18, '2026-11-05')).toBe('2008-11-05')
    expect(nascidoAte(18, '2028-02-29')).toBe('2010-02-28')
  })

  test('formulário: texto como veio, arquivo vira vazio, caixa só com "on"', () => {
    const dados = new FormData()
    dados.set('senha', '  x  ')
    dados.set('arquivo', new Blob(['oi']), 'oi.txt')
    dados.set('aceite', 'on')
    dados.set('falso', 'true')
    expect(texto(dados, 'senha')).toBe('  x  ')
    expect(texto(dados, 'arquivo')).toBe('')
    expect(texto(dados, 'ausente')).toBe('')
    expect(marcado(dados, 'aceite')).toBe(true)
    expect(marcado(dados, 'falso')).toBe(false)
    expect(marcado(dados, 'ausente')).toBe(false)
  })

  test('link externo só https, sem usuário e senha', () => {
    expect(urlHttps('https://wa.me/554800000000')).toBe('https://wa.me/554800000000')
    expect(urlHttps(' https://baly.com.br/atendimento ')).toBe('https://baly.com.br/atendimento')
    expect(urlHttps('http://baly.com.br')).toBeNull()
    expect(urlHttps('javascript:alert(1)')).toBeNull()
    expect(urlHttps('data:text/html,oi')).toBeNull()
    expect(urlHttps('/atendimento')).toBeNull()
    expect(urlHttps('https://usuario:senha@baly.com.br')).toBeNull()
    expect(urlHttps('')).toBeNull()
    expect(urlHttps(null)).toBeNull()
  })

  test('canal de atendimento (brindes_especificacao): https ou mailto, pela regra do servidor', () => {
    expect(urlDeAtendimento(' https://wa.me/554800000000 ')).toBe('https://wa.me/554800000000')
    expect(urlDeAtendimento('mailto:atendimento@baly.com.br')).toBe('mailto:atendimento@baly.com.br')
    for (const ruim of [
      'javascript:alert(1)',
      'http://baly.com.br',
      'data:text/html,oi',
      '/atendimento',
      'https://usuario:senha@baly.com.br',
      'mailto:',
      `https://wa.me/${'5'.repeat(287)}`,
      '',
      null,
      undefined,
    ]) {
      expect(urlDeAtendimento(ruim)).toBeNull()
    }
  })
})
