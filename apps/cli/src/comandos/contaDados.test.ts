import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'
import { ErroDeUso } from '../saida.ts'
import { comandosDosDadosDaConta, entradaDosDados, textoDosDadosAlterados } from './contaDados.ts'

/** `pnpm cli conta dados` (S-11): a entrada campo a campo e o texto, que diz só quais campos mudaram. */

const RAIZ = resolve(import.meta.dirname, '..', '..', '..', '..')

describe('conta dados: a entrada do serviço, campo a campo', () => {
  test('nome e nascimento obrigatórios; o celular só vai quando informado (sem ele, o atual fica)', () => {
    expect(entradaDosDados({ nome: 'Ana Souza', nascimento: '1990-05-20' })).toEqual({
      nome: 'Ana Souza',
      nascimento: '1990-05-20',
    })
    expect(entradaDosDados({ nome: 'Ana Souza', nascimento: '1990-05-20', celular: '21987654321' })).toEqual({
      nome: 'Ana Souza',
      nascimento: '1990-05-20',
      celular: '21987654321',
    })
    expect(() => entradaDosDados({ nascimento: '1990-05-20' })).toThrow('Informe --nome')
    expect(() => entradaDosDados({ nome: 'Ana Souza', nascimento: ' ' })).toThrow('Informe --nascimento')
  })

  test('sem --nome ou --nascimento, ou com argumento solto → erro de uso, antes de qualquer sessão ou chamada', async () => {
    const rodar = (args: string[]) => comandosDosDadosDaConta.dados.executar({ raiz: RAIZ, args })
    await expect(rodar(['--nascimento', '1990-05-20'])).rejects.toThrow('Informe --nome')
    await expect(rodar(['--nome', 'Ana Souza'])).rejects.toThrow('Informe --nascimento')
    await expect(rodar(['cpf', '--nome', 'Ana Souza', '--nascimento', '1990-05-20'])).rejects.toThrow(ErroDeUso)
  })

  test('o CPF, o e-mail e a senha não são opções (a senha só pela entrada padrão)', async () => {
    const rodar = (args: string[]) => comandosDosDadosDaConta.dados.executar({ raiz: RAIZ, args })
    for (const opcao of ['--cpf', '--email', '--senha', '--uf']) {
      await expect(rodar(['--nome', 'Ana Souza', '--nascimento', '1990-05-20', opcao, 'x'])).rejects.toThrow()
    }
  })
})

describe('conta dados: o texto diz quais campos mudaram e os brindes, nunca os valores', () => {
  test('os campos alterados, pelo nome, e os brindes em conferência que receberam o celular novo', () => {
    expect(
      textoDosDadosAlterados({
        alterados: ['nome', 'nascimento', 'celular'],
        brindes_liberados: 0,
        brindes_atualizados: 1,
        brindes_com_a_logistica: 0,
      }),
    ).toBe(
      'Dados atualizados: nome, data de nascimento e celular.\n1 brinde(s) em conferência receberam o celular novo.',
    )
    expect(
      textoDosDadosAlterados({
        alterados: ['nascimento'],
        brindes_liberados: 0,
        brindes_atualizados: 0,
        brindes_com_a_logistica: 0,
      }),
    ).toBe('Dados atualizados: data de nascimento.')
  })

  test('celular novo com brinde já na logística: o aviso de que ele não muda e o atendimento', () => {
    expect(
      textoDosDadosAlterados({
        alterados: ['celular'],
        brindes_liberados: 0,
        brindes_atualizados: 0,
        brindes_com_a_logistica: 2,
      }),
    ).toBe(
      'Dados atualizados: celular.\n2 brinde(s) já com a logística seguem com o celular que já estava no pedido: ' +
        'para corrigir, fale com o atendimento.',
    )
  })

  test('S-12: o celular completou o perfil e os brindes que esperavam foram liberados para a entrega', () => {
    expect(
      textoDosDadosAlterados({
        alterados: ['celular'],
        brindes_liberados: 1,
        brindes_atualizados: 0,
        brindes_com_a_logistica: 0,
      }),
    ).toBe(
      'Dados atualizados: celular.\n1 brinde(s) liberado(s) para a entrega: o prazo de postagem de 30 dias começa agora.',
    )
  })

  test('nada mudou: diz isso, sem erro', () => {
    expect(
      textoDosDadosAlterados({
        alterados: [],
        brindes_liberados: 0,
        brindes_atualizados: 0,
        brindes_com_a_logistica: 3,
      }),
    ).toBe('Nada mudou: os dados informados já são os do cadastro.')
  })
})
