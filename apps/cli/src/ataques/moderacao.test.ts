import { describe, expect, test } from 'vitest'
import { faseCorridas } from './corridas.ts'
import { faseIdor } from './idor.ts'
import { faseModeracao, recusaDeCampo } from './moderacao.ts'
import { fasePainel } from './painel.ts'

describe('ataque moderacao (S-06 S06-04)', () => {
  test('motivo recusado no campo, com o código do contrato', () => {
    expect(
      recusaDeCampo(
        { ok: false, erro: 'entrada_invalida', campos: { motivo: 'motivo_obrigatorio' } },
        'motivo',
        'motivo_obrigatorio',
      ),
    ).toBe(true)
  })

  test('dublê sem a validação do motivo: a reserva sai, ou a recusa é de outra coisa', () => {
    expect(recusaDeCampo({ ok: true }, 'motivo', 'motivo_obrigatorio')).toBe(false)
    expect(recusaDeCampo({ ok: false, erro: 'conflito_interesse' }, 'motivo', 'motivo_obrigatorio')).toBe(false)
    expect(
      recusaDeCampo(
        { ok: false, erro: 'entrada_invalida', campos: { protocolo: 'entrada_invalida' } },
        'motivo',
        'motivo_obrigatorio',
      ),
    ).toBe(false)
  })
})

describe('fases do Dia 5 pelos serviços: cobertura do §6 sem id repetido', () => {
  test('idor, corridas, moderacao e painel cobrem os itens 3, 8, 9 e 12', () => {
    const fases = [faseIdor, faseCorridas, faseModeracao, fasePainel]
    const ids = fases.flatMap((f) => f.cenarios.map((c) => c.id))
    expect(new Set(ids).size).toBe(ids.length)
    const esperados = [
      'IDOR-cupom-ver',
      'PAPEL-desfechos-so-da-logistica',
      'IDOR-liberacao-so-pelo-titular',
      'IDOR-token-encerrado',
      'CORRIDA-resgate-pedido-desligado',
      'CORRIDA-liberacao-do-brinde-em-paralelo',
      'CORRIDA-dois-cadastros-com-o-mesmo-cpf',
      'MOD-proprio-cupom',
      'MOD-conta-ligada-aparelho',
      'MOD-abrir-sem-motivo',
      'MOD-teto-de-300-decisoes-por-hora',
      'MOD-aprovar-sem-confere',
      'MOD-leitura-e-aal1-nao-moderam',
      'MOD-sessao-da-equipe-com-mais-de-8h',
      'MOD-url-da-foto-depois-de-61s',
      'MOD-foto-ausente-nao-conta-como-vista',
      'PAINEL-funcoes-sql-direto-com-jwt-da-gestao',
    ]
    for (const id of esperados) expect(ids).toContain(id)
  })
})
