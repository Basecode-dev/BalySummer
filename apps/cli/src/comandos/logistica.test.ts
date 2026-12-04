import { describe, expect, test } from 'vitest'
import type { SaidaLogisticaVer } from '@baly/core/resgate'
import { ErroDeUso } from '../saida.ts'
import {
  comandosDaLogistica,
  detalheParaImprimir,
  lerOpcoesDoDesfecho,
  modelosDaOpcao,
  textoDoDesfecho,
} from './logistica.ts'

const DETALHE: SaidaLogisticaVer = {
  id: 1,
  protocolo: 'BALY-2026-000001',
  status: 'solicitado',
  pontos: 30,
  premio: { nome: 'Garrafa', modelo: 'Inox 500 ml' },
  destinatario: 'Persona Teste Sintetica',
  cpf: '529.982.247-25',
  endereco: {
    cep: '01310100',
    logradouro: 'Avenida Paulista',
    numero: '1578',
    complemento: 'Apto 12',
    bairro: 'Bela Vista',
    cidade: 'São Paulo',
    uf: 'SP',
    referencia: null,
  },
  enderecos_outras_contas: 0,
  celular: null,
  confirmado_em: null,
  outros_brindes: [],
  eventos: [],
  rastreio: null,
  rastreio_url: null,
  origem: 'faixa',
  prazo_postagem_ate: '2026-12-04T12:00:00.000Z',
  atrasado: false,
  por_modelo: false,
  modelo_escolhido: null,
  modelos_disponiveis: [],
  cupons_aprovados: { itens: [], proximo_cursor: null },
}

describe('logistica ver na CLI: o endereço completo nunca sai no terminal (nem no --json)', () => {
  test('número, complemento, metade do CEP e o logradouro ficam mascarados; cidade e UF ficam', () => {
    const impresso = JSON.stringify(detalheParaImprimir(DETALHE))
    for (const pedaco of ['1578', 'Apto 12', '01310100', '01310-100', 'Paulista'])
      expect(impresso).not.toContain(pedaco)
    expect(impresso).toContain('01310-***')
    expect(impresso).toContain('São Paulo')
    expect(impresso).toContain('"endereco_decifrado":true')
  })

  test('P-393: a tela mostra o CPF inteiro; a CLI, só o meio (texto e --json)', () => {
    const impresso = detalheParaImprimir(DETALHE)
    expect(impresso.cpf).toBe('***.982.247-**')
    expect(JSON.stringify(impresso)).not.toMatch(/529\.982\.247-25|52998224725/)
  })

  test('cifra que não abriu: endereco nulo e a marca falsa', () => {
    const impresso = detalheParaImprimir({ ...DETALHE, endereco: null })
    expect(impresso.endereco).toBeNull()
    expect(impresso.endereco_decifrado).toBe(false)
  })
})

describe('logistica nao-entregue e reenviar (S-12): --id e --confirmar antes de qualquer sessão ou chamada', () => {
  test.each([
    ['nao-entregue', comandosDaLogistica.naoEntregue],
    ['reenviar', comandosDaLogistica.reenviar],
  ])('%s: sem --id ou sem --confirmar → erro de uso (nada é chamado)', async (_nome, comando) => {
    for (const [args, trecho] of [
      [['--confirmar'], 'Informe --id'],
      [['--id', '9'], '--confirmar'],
      [['--id', '9', '--json'], '--confirmar'],
    ] as const) {
      const erro = await comando.executar({ raiz: '.', args }).catch((e: unknown) => e)
      expect(erro).toBeInstanceOf(ErroDeUso)
      expect(erro instanceof Error ? erro.message : '').toContain(trecho)
    }
  })

  test('as opções: o id vira número (o resto segue cru para o Zod recusar); sessão e --json', () => {
    expect(lerOpcoesDoDesfecho(['--id', '9', '--confirmar', '--json', '--sessao', 'log'], 'x')).toEqual({
      id: 9,
      sessao: 'log',
      json: true,
    })
    expect(lerOpcoesDoDesfecho(['--id', '9; drop', '--confirmar'], 'x').id).toBe('9; drop')
  })

  test('o texto de cada desfecho: só o protocolo e o que acontece, sem dado da pessoa', () => {
    expect(textoDoDesfecho({ id: 9, protocolo: 'BALY-2026-000009', status: 'nao_entregue' })).toBe(
      'Brinde BALY-2026-000009 encerrado como não entregue (3 tentativas, regulamento 9.11): sem reenvio. ' +
        'O participante é avisado no sino e por e-mail; a gestão recebe o alerta.',
    )
    expect(textoDoDesfecho({ id: 9, protocolo: 'BALY-2026-000009', status: 'separado' })).toBe(
      'Brinde BALY-2026-000009 de volta para a separação, sem rastreio (extraviado ou avariado, regulamento 9.9). ' +
        'Envie de novo com logistica avancar --rastreio; a gestão recebe o alerta.',
    )
  })
})

describe('S-22: --modelos do avancar-envio', () => {
  test('pares pedido:modelo viram um objeto; sem a opção, nada; formato ruim vai como veio (o serviço recusa)', () => {
    expect(modelosDaOpcao('41:3, 57:4')).toEqual({ '41': 3, '57': 4 })
    expect(modelosDaOpcao(undefined)).toBeUndefined()
    expect(modelosDaOpcao('41-3')).toBe('41-3')
    expect(modelosDaOpcao('41:x')).toEqual({ '41': 'x' })
  })
})
