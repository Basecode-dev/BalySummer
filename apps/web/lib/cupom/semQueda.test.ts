import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error'
import { notFound, redirect } from 'next/navigation'
import { describe, expect, test } from 'vitest'
import { proximaTentativa, SEM_RESPOSTA, semQueda } from './semQueda.ts'

/** O erro que o Next lança (o redirecionamento e o "não encontrado"), como uma Server Action o faria chegar. */
function erroDo(lancar: () => never): Error {
  try {
    lancar()
  } catch (erro) {
    if (erro instanceof Error) return erro
  }
  throw new Error('não lançou um Error')
}

describe('semQueda (S-29, P-344)', () => {
  test('a chamada que falha inteira (rede, 5xx, tempo esgotado) vira sem_resposta, sem lançar', async () => {
    expect(await semQueda(() => Promise.reject(new TypeError('Failed to fetch')))).toEqual(SEM_RESPOSTA)
    expect(
      await semQueda(() => Promise.reject(new Error('An unexpected response was received from the server.'))),
    ).toEqual(SEM_RESPOSTA)
    expect(
      await semQueda(() => {
        throw new Error('falha antes da promessa')
      }),
    ).toEqual(SEM_RESPOSTA)
  })

  test('a resposta do serviço passa como está: sucesso e erro tratado', async () => {
    const sucesso = { ok: true as const, dados: { protocolo: 'C-1' } }
    expect(await semQueda(() => Promise.resolve(sucesso))).toBe(sucesso)
    const tratado = { ok: false as const, erro: 'limite_diario' as const, mensagem: 'Limite do dia.' }
    expect(await semQueda(() => Promise.resolve(tratado))).toBe(tratado)
  })

  test('o redirecionamento e o "não encontrado" do Next voltam a ser lançados: quem cuida deles é o Next', async () => {
    const paraEntrar = erroDo(() => redirect('/entrar'))
    await expect(semQueda(() => Promise.reject(paraEntrar))).rejects.toBe(paraEntrar)
    const naoEncontrado = erroDo(() => notFound())
    await expect(semQueda(() => Promise.reject(naoEncontrado))).rejects.toBe(naoEncontrado)
  })

  test('a ação que o servidor não conhece (aba aberta de antes de um deploy) também volta a ser lançada', async () => {
    // Tocar de novo falharia igual para sempre; a página de erro recarrega a página no "Tentar de novo".
    const deOutroDeploy = new UnrecognizedActionError('Server Action "abc" was not found on the server.')
    await expect(semQueda(() => Promise.reject(deOutroDeploy))).rejects.toBe(deOutroDeploy)
  })
})

describe('proximaTentativa: o idem acompanha o conteúdo do envio (S-29)', () => {
  let n = 0
  const novoIdem = () => `idem-${String(++n)}`

  test('o 1º envio ganha um idem novo; repetir o mesmo conteúdo (o 2º toque sem resposta) leva o mesmo idem', () => {
    const primeira = proximaTentativa(null, '["chave-A",["foto-1"],3]', novoIdem)
    const segunda = proximaTentativa(primeira, '["chave-A",["foto-1"],3]', novoIdem)
    expect(segunda.idem).toBe(primeira.idem)
  })

  test('com a chave, a foto ou os itens mudados, vai um idem novo (o banco devolveria o cupom do 1º toque)', () => {
    const primeira = proximaTentativa(null, '["chave-A",["foto-1"],3]', novoIdem)
    const outraChave = proximaTentativa(primeira, '["chave-B",["foto-1"],3]', novoIdem)
    expect(outraChave.idem).not.toBe(primeira.idem)
    const outrosItens = proximaTentativa(outraChave, '["chave-B",["foto-1"],4]', novoIdem)
    expect(outrosItens.idem).not.toBe(outraChave.idem)
    expect(proximaTentativa(outrosItens, '["chave-B",["foto-1"],4]', novoIdem).idem).toBe(outrosItens.idem)
  })
})
