import { describe, expect, test } from 'vitest'
import { mensagem } from '@/lib/mensagens'
import { IDADE_MINIMA } from '@/lib/validacao/cadastro'
import { falhaDosDados, validarDados } from './dadosNaTela.ts'

/**
 * S-11 (P-304): o que a janela "Editar meus dados" faz com a recusa (do espelho local ou do servidor), em funções puras
 * (o Vitest do site roda sem DOM). Menor de 18 → o erro no campo e a orientação de falar com o atendimento (alerta);
 * senha errada → no campo da senha; sessão caída → /entrar; o resto (sem campo) → aviso de erro.
 */
const MENOR = mensagem('menor_de_idade', { idade: IDADE_MINIMA })
const ORIENTACAO = 'Nada foi alterado. Se precisar corrigir a data de nascimento, fale com o atendimento.'

function falha(erro: string, extra: Record<string, unknown> = {}) {
  return { ok: false as const, erro, mensagem: `texto de ${erro}`, ...extra }
}

describe('a recusa do servidor na tela', () => {
  test('menor de 18 pelo servidor (ou pelo banco): o erro no nascimento e a orientação, como alerta', () => {
    const r = falhaDosDados(
      falha('entrada_invalida', { campos: { nascimento: { erro: 'menor_de_idade', mensagem: MENOR } } }),
    )
    expect(r).toEqual({ destino: null, erros: { nascimento: MENOR }, aviso: { texto: ORIENTACAO, alerta: true } })
  })

  test('senha incorreta: no campo da senha, sem aviso geral', () => {
    expect(falhaDosDados(falha('senha_incorreta'))).toEqual({
      destino: null,
      erros: { senha: 'texto de senha_incorreta' },
      aviso: null,
    })
  })

  test('erros de campo do servidor: cada um no seu campo; campo desconhecido é ignorado', () => {
    const r = falhaDosDados(
      falha('entrada_invalida', {
        campos: {
          nome: { erro: 'nome_invalido', mensagem: 'Nome inválido.' },
          celular: { erro: 'celular_invalido', mensagem: 'Celular inválido.' },
          user_id: { erro: 'entrada_invalida', mensagem: 'não deveria aparecer' },
        },
      }),
    )
    expect(r).toEqual({
      destino: null,
      erros: { nome: 'Nome inválido.', celular: 'Celular inválido.' },
      aviso: null,
    })
  })

  test.each(['nao_autenticado', 'sessao_encerrada'])('%s: a sessão caiu, vai para /entrar', (erro) => {
    expect(falhaDosDados(falha(erro))).toEqual({ destino: '/entrar', erros: {}, aviso: null })
  })

  test.each(['captcha_invalido', 'limite_excedido', 'acesso_bloqueado', 'conta_restrita', 'tente_novamente'])(
    '%s: sem campo, o texto do serviço num aviso de erro',
    (erro) => {
      expect(falhaDosDados(falha(erro))).toEqual({
        destino: null,
        erros: {},
        aviso: { texto: `texto de ${erro}`, alerta: false },
      })
    },
  )

  test('entrada inválida só com campo desconhecido: o texto geral num aviso (nada some sem explicação)', () => {
    expect(
      falhaDosDados(falha('entrada_invalida', { campos: { cpf: { erro: 'entrada_invalida', mensagem: 'x' } } })),
    ).toEqual({ destino: null, erros: {}, aviso: { texto: 'texto de entrada_invalida', alerta: false } })
  })
})

describe('o espelho local (antes de chamar o servidor)', () => {
  const validos = { nome: 'Ana Sintética', nascimento: '05/03/1990', celular: '', senha: 'x' }

  test('tudo certo: nenhum erro, nenhum aviso', () => {
    expect(validarDados(validos)).toEqual({ erros: {}, aviso: null })
  })

  test('menor de 18: o erro no nascimento e a orientação, como alerta', () => {
    const ano = new Date().getFullYear() - 10
    expect(validarDados({ ...validos, nascimento: `01/01/${String(ano)}` })).toEqual({
      erros: { nascimento: MENOR },
      aviso: { texto: ORIENTACAO, alerta: true },
    })
  })

  test('nome de uma palavra, celular sem DDD válido e senha vazia: um erro por campo, sem aviso geral', () => {
    const r = validarDados({ nome: 'Ana', nascimento: '05/03/1990', celular: '(00) 90000-0000', senha: '' })
    expect(Object.keys(r.erros)).toEqual(['nome', 'celular', 'senha'])
    expect(r.erros.senha).toBe('Digite sua senha.')
    expect(r.aviso).toBeNull()
  })
})
