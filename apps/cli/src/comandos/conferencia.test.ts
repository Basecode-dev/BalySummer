import { describe, expect, test } from 'vitest'
import { saidaConferenciaVer, saidaConferenciaVerPessoa } from '@baly/core/resgate'
import { grupoParaImprimir, idsDaOpcao, pedidoParaImprimir, textoDoGrupo, textoDoPedido } from './conferencia.ts'

/**
 * `conferencia ver` legível: endereço, celular e e-mail mascarados (a tela do auditor é que os mostra inteiros). S-11
 * (revisão de 13/11): a troca do endereço ou do celular pelo titular depois da liberação aparece em destaque (a
 * confirmação exige abrir o pedido de novo). Dados sintéticos.
 */
const PEDIDO = saidaConferenciaVer.parse({
  id: 41,
  protocolo: 'BALY-2026-000041',
  status: 'solicitado',
  pontos: 30,
  premio: { nome: 'Ioiô Baly', modelo: 'Azul' },
  confirmado_em: '2026-11-12T12:00:00.000Z',
  prazo_postagem_ate: '2026-12-12T12:00:00.000Z',
  atrasado: false,
  participante: {
    nome: 'Ana Sintética',
    cpf: '529.982.247-25',
    email: 'ana@teste.local',
    celular: '(11) 90000-0001',
    situacao: 'ativo',
    conta_dias: 12,
    acumulado: 45,
    cupons_aprovados: 6,
  },
  endereco: null,
  dados_atualizados_em: null,
  enderecos_outras_contas: 0,
  outros_brindes: [],
})

describe('conferencia ver (texto)', () => {
  test('sem troca depois da liberação: nenhum destaque; contato mascarado', () => {
    const texto = textoDoPedido(pedidoParaImprimir(PEDIDO))
    expect(texto).not.toContain('ATENÇÃO')
    expect(texto).not.toContain('90000-0001')
    expect(texto).not.toContain('ana@teste.local')
  })

  test('04/12: o serviço devolve o CPF completo (NF-e do envio), e a CLI continua mascarando (texto e --json)', () => {
    const imprimivel = pedidoParaImprimir(PEDIDO)
    expect(imprimivel.participante.cpf).toBe('***.982.247-**')
    expect(JSON.stringify(imprimivel)).not.toMatch(/529\.982\.247-25|52998224725/)
    expect(textoDoPedido(imprimivel)).toContain('CPF ***.982.247-**')
  })

  test('com troca: o destaque com a hora da última troca', () => {
    const texto = textoDoPedido(pedidoParaImprimir({ ...PEDIDO, dados_atualizados_em: '2026-11-13T13:01:00.000Z' }))
    expect(texto).toContain(
      'ATENÇÃO: o participante alterou o endereço ou o celular em 2026-11-13T13:01:00.000Z, depois da liberação',
    )
  })
})

describe('S-21: conferencia ver-pessoa (texto) e --ids', () => {
  const GRUPO = saidaConferenciaVerPessoa.parse({
    id: 41,
    participante: PEDIDO.participante,
    endereco: {
      cep: '01310100',
      logradouro: 'Avenida Paulista',
      numero: '1578',
      complemento: 'Apto 12',
      bairro: 'Bela Vista',
      cidade: 'São Paulo',
      uf: 'SP',
      referencia: 'Portão azul',
    },
    enderecos_outras_contas: 0,
    brindes: [41, 57].map((id) => ({
      id,
      protocolo: `BALY-2026-0000${String(id)}`,
      status: 'solicitado',
      pontos: id === 41 ? 30 : 45,
      premio: { nome: 'Ioiô Baly', modelo: 'Azul' },
      confirmado_em: '2026-11-12T12:00:00.000Z',
      prazo_postagem_ate: '2026-12-12T12:00:00.000Z',
      atrasado: false,
      dados_atualizados_em: id === 57 ? '2026-11-13T13:01:00.000Z' : null,
    })),
    outros_brindes: [],
  })

  test('o grupo com os brindes e o comando para confirmar; endereço, celular e e-mail mascarados', () => {
    const impresso = grupoParaImprimir(GRUPO)
    const texto = textoDoGrupo(impresso)
    expect(texto).toContain('2 brindes no mesmo envio:')
    expect(texto).toContain('ATENÇÃO: dados alterados em 2026-11-13T13:01:00.000Z')
    expect(texto).toContain('conferencia confirmar-todos --ids 41,57')
    const tudo = JSON.stringify(impresso) + texto
    for (const dado of [
      '529.982.247-25',
      '90000-0001',
      'ana@teste.local',
      'Paulista',
      '1578',
      'Apto 12',
      'Portão azul',
      '01310100',
    ]) {
      expect(tudo).not.toContain(dado)
    }
  })

  test('--ids: números separados por vírgula; vazio vira lista vazia (o serviço recusa)', () => {
    expect(idsDaOpcao('41, 57,63')).toEqual([41, 57, 63])
    expect(idsDaOpcao(undefined)).toEqual([])
    expect(idsDaOpcao('41,x')).toEqual([41, 'x'])
  })
})
