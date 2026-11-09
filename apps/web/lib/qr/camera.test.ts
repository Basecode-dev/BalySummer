import { describe, expect, test, vi } from 'vitest'
import { criarControleDaCamera } from './camera.ts'
import type { DependenciasDaCamera } from './camera.ts'

/**
 * 09/11: no Android, a câmera do passo da chave virava "Não foi possível usar a câmera" sempre que a página ficava
 * escondida (a galeria do "Ler de uma foto", outra aba, o bloqueio de tela) e não voltava mais; depois de um QR que não
 * é de cupom, também parava de ler.
 */
const tique = () => new Promise((resolver) => setTimeout(resolver, 0))

/** Uma câmera dublada: `ler` entrega os textos da fila e depois espera até a câmera parar. */
function dublar(textos: string[] = []) {
  const fila = [...textos]
  const parar = vi.fn()
  const lidos: string[] = []
  let ultimo: string | null = null
  const deps: DependenciasDaCamera = {
    abrir: vi.fn(() => Promise.resolve({ parar })),
    ler: (sinal) =>
      new Promise((resolver) => {
        const proximo = fila.shift()
        if (proximo !== undefined) resolver(proximo)
        else
          sinal.addEventListener('abort', () => {
            resolver(null)
          })
      }),
    aoLer: vi.fn((texto: string) => {
      ultimo = texto
      lidos.push(texto)
    }),
    ignorar: (texto) => texto === ultimo,
    aoFalhar: vi.fn(),
    esperar: () => Promise.resolve(),
  }
  return { deps, parar, lidos }
}

describe('câmera ao vivo do passo da chave', () => {
  test('página escondida para a câmera sem acusar falha; quando ela volta, a câmera abre de novo', async () => {
    const { deps, parar } = dublar()
    const camera = criarControleDaCamera(deps)
    camera.iniciar()
    await tique()
    expect(deps.abrir).toHaveBeenCalledTimes(1)

    camera.visibilidade('hidden')
    await tique()
    expect(parar).toHaveBeenCalledTimes(1)
    expect(deps.aoFalhar).not.toHaveBeenCalled()

    camera.visibilidade('visible')
    await tique()
    expect(deps.abrir).toHaveBeenCalledTimes(2)
    expect(deps.aoFalhar).not.toHaveBeenCalled()
  })

  test('câmera recusada (permissão negada ou ocupada) → aoFalhar uma vez', async () => {
    const { deps } = dublar()
    deps.abrir = vi.fn(() => Promise.reject(new Error('NotAllowedError')))
    criarControleDaCamera(deps).iniciar()
    await tique()
    expect(deps.aoFalhar).toHaveBeenCalledTimes(1)
  })

  test('depois de um QR que não serve, a câmera segue lendo e ignora o mesmo código', async () => {
    const { deps, lidos } = dublar(['PIX', 'PIX', 'https://nfce/qr?p=chave'])
    criarControleDaCamera(deps).iniciar()
    await tique()
    await tique()
    expect(lidos).toEqual(['PIX', 'https://nfce/qr?p=chave'])
  })

  test('encerrada (a tela trocou de passo), a página voltar não reabre a câmera', async () => {
    const { deps, parar } = dublar()
    const camera = criarControleDaCamera(deps)
    camera.iniciar()
    await tique()
    camera.encerrar()
    camera.visibilidade('visible')
    await tique()
    expect(parar).toHaveBeenCalled()
    expect(deps.abrir).toHaveBeenCalledTimes(1)
  })
})
