import { describe, expect, test } from 'vitest'
import { verificarNode, verificarPnpm } from './ferramentas.ts'

describe('verificarNode', () => {
  test('aceita a linha 24', () => {
    expect(verificarNode('24.15.0')).toMatchObject({ estado: 'ok', titulo: 'Node.js 24.15.0' })
    expect(verificarNode('v24.0.0').estado).toBe('ok')
  })

  test.each(['22.20.0', '26.1.0', '20.19.0'])('recusa a versão %s', (versao) => {
    expect(verificarNode(versao).estado).toBe('falha')
  })
})

describe('verificarPnpm', () => {
  test('lê a versão do user agent definido pelo pnpm', () => {
    expect(verificarPnpm('pnpm/11.28.2 npm/? node/v24.15.0 win32 x64')).toMatchObject({
      estado: 'ok',
      titulo: 'pnpm 11.28.2',
    })
  })

  test.each(['pnpm/10.30.0 npm/? node/v24.15.0 win32 x64', 'pnpm/12.9.1 npm/? node/v24.15.0 linux x64'])(
    'recusa outra linha do pnpm (%s)',
    (userAgent) => {
      expect(verificarPnpm(userAgent).estado).toBe('falha')
    },
  )

  test.each([undefined, '', 'npm/11.6.0 node/v24.15.0 win32 x64', 'yarn/4.9.0 npm/? node/v24.15.0'])(
    'falha quando o comando não foi rodado pelo pnpm (%s)',
    (userAgent) => {
      expect(verificarPnpm(userAgent).estado).toBe('falha')
    },
  )
})
