import { describe, expect, test } from 'vitest'
import { formatarCnpj } from '../nfce/chave.ts'
import {
  emissaoDoAamm,
  ETAPAS_DO_RESGATE,
  ROTULOS_DO_RESGATE,
  rotuloDaAtividade,
  rotuloDaEtapa,
  rotuloDaLoja,
  rotuloDoCupom,
  rotuloDoEstoque,
  rotuloDoResgate,
  semCpf,
} from './formatos.ts'

describe('S05-V5 formatação', () => {
  test('mês/ano da emissão a partir do AAMM da chave', () => {
    expect(emissaoDoAamm('2610')).toBe('10/2026')
    expect(emissaoDoAamm('2701')).toBe('01/2027')
    expect(emissaoDoAamm('2613')).toBeNull()
    expect(emissaoDoAamm('2600')).toBeNull()
    expect(emissaoDoAamm('26a0')).toBeNull()
  })

  test('CNPJ alfanumérico formatado', () => {
    expect(formatarCnpj('H17UGQ3PHUND84')).toBe('H1.7UG.Q3P/HUND-84')
  })

  test('rótulos do cupom (contrato §1.3), com "Aprovado com correção"', () => {
    expect(rotuloDoCupom('em_analise', false)).toBe('Em análise')
    expect(rotuloDoCupom('aprovado', false)).toBe('Aprovado')
    expect(rotuloDoCupom('aprovado', true)).toBe('Aprovado com correção')
    expect(rotuloDoCupom('reprovado', false)).toBe('Reprovado')
    expect(rotuloDoCupom('estornado', false)).toBe('Estornado')
  })

  test('rótulos do resgate para o participante: solicitado = "Solicitado ✓ · Aprovado em andamento"', () => {
    expect(rotuloDoResgate('solicitado')).toBe('Solicitado ✓ · Aprovado em andamento')
    expect(rotuloDoResgate('aprovado')).toBe('Aprovado')
    expect(rotuloDoResgate('separado')).toBe('Separado')
    expect(rotuloDoResgate('enviado')).toBe('Enviado')
    expect(rotuloDoResgate('entregue')).toBe('Entregue')
    // S-09: o brinde não debita, então o cancelado não fala de pontos; nunca o motivo interno.
    expect(rotuloDoResgate('cancelado')).toBe('Cancelado')
    expect(rotuloDoResgate('aguardando_endereco')).toBe('Cadastre o endereço de entrega no seu perfil')
  })

  test('S-12 (regulamento vs3): sem "confirme o resgate"; o brinde aguarda endereço e celular; "Não entregue" (9.11)', () => {
    expect(rotuloDoResgate('disponivel')).toBe('Aguardando endereço e celular')
    expect(rotuloDoResgate('nao_entregue')).toBe('Não entregue')
    expect(rotuloDaEtapa('disponivel')).toBe('Aguardando endereço e celular')
    expect(rotuloDaEtapa('nao_entregue')).toBe('Não entregue')
    expect(rotuloDaAtividade('brinde', 'nao_entregue')).toBe('Não entregue')
    for (const rotulo of [...Object.values(ROTULOS_DO_RESGATE), ...Object.values(ETAPAS_DO_RESGATE)]) {
      expect(rotulo).not.toMatch(/confirm/i)
    }
  })

  test('rótulo da atividade da cartela pelo tipo; etapas da linha do tempo com os nomes do protótipo', () => {
    expect(rotuloDaAtividade('cupom', 'aprovado')).toBe('Aprovado')
    expect(rotuloDaAtividade('brinde', 'solicitado')).toBe('Solicitado ✓ · Aprovado em andamento')
    expect(rotuloDaAtividade('brinde', 'aprovado')).toBe('Aprovado')
    expect(rotuloDaEtapa('aguardando_endereco')).toBe('Aguardando endereço')
    expect(rotuloDaEtapa('solicitado')).toBe('Solicitado')
    expect(rotuloDaEtapa('cancelado')).toBe('Cancelado')
  })

  test('rótulos do estoque', () => {
    expect(rotuloDoEstoque('disponivel')).toBe('Disponível')
    expect(rotuloDoEstoque('ultimas_unidades')).toBe('Últimas unidades')
    expect(rotuloDoEstoque('esgotado')).toBe('Esgotado')
  })
})

describe('nome da loja sem a sequência de CPF (contrato §4, regra 12; S05-P6 no serviço)', () => {
  test.each([
    ['FULANO 12345678909', 'FULANO'],
    ['MARIA 123.456.789-09 ME', 'MARIA ME'],
    ['12345678909 JOSE', 'JOSE'],
    ['MERCADO BOM PRECO', 'MERCADO BOM PRECO'],
    ['LOJA 2000', 'LOJA 2000'],
    ['ACME 1234567890123', 'ACME 1234567890123'],
  ])('"%s" → "%s"', (razao, esperado) => {
    expect(semCpf(razao)).toBe(esperado)
  })

  test('só o CPF ou vazio → null', () => {
    expect(semCpf('123.456.789-09')).toBeNull()
    expect(semCpf('   ')).toBeNull()
    expect(semCpf(null)).toBeNull()
  })

  test('rótulo da atividade: razão social limpa ou, sem nome, o CNPJ formatado', () => {
    expect(rotuloDaLoja('FULANO 12345678909', 'H17UGQ3PHUND84')).toBe('FULANO')
    expect(rotuloDaLoja('12345678909', 'H17UGQ3PHUND84')).toBe('H1.7UG.Q3P/HUND-84')
    expect(rotuloDaLoja(null, 'H17UGQ3PHUND84')).toBe('H1.7UG.Q3P/HUND-84')
  })
})
