import { describe, expect, test } from 'vitest'
import { codigoDoErroSql, codigoDoMotivoSql, MAPA_SQL } from './mapaSql.ts'
import { ehCodigoErro } from './mensagens.ts'

describe('mapa SQL → contrato (CONTRATO-TELAS §1.4)', () => {
  test('todo destino é um código do contrato', () => {
    for (const destino of Object.values(MAPA_SQL)) expect(ehCodigoErro(destino)).toBe(true)
  })

  test.each([
    ['not_authenticated', 'nao_autenticado'],
    ['forbidden', 'sem_permissao'],
    ['profile_not_found', 'sem_permissao'],
    ['key_already_used', 'chave_ja_usada'],
    ['account_blocked', 'conta_restrita'],
    ['idempotency_conflict', 'erro_interno'],
    ['cpf_indisponivel', 'cadastro_nao_concluido'],
    ['setting_migration_only', 'parametro_so_migracao'],
  ])('exceção %s vira %s', (sql, contrato) => {
    expect(codigoDoErroSql({ code: 'P0001', message: sql })).toBe(contrato)
  })

  test('conta sinalizada vira conta_restrita por padrão; só a equipe a vê com o nome real (§4.5)', () => {
    expect(codigoDoErroSql({ message: 'account_flagged' })).toBe('conta_restrita')
    expect(codigoDoErroSql({ message: 'account_flagged' }, { account_flagged: 'conta_sinalizada' })).toBe(
      'conta_sinalizada',
    )
  })

  test('lock_timeout (55P03) vira tente_novamente, qualquer que seja a mensagem', () => {
    expect(codigoDoErroSql({ code: '55P03', message: 'canceling statement due to lock timeout' })).toBe(
      'tente_novamente',
    )
  })

  test('erro desconhecido, com dados ou herdado do Object vira erro_interno', () => {
    expect(codigoDoErroSql({ code: '23505', message: 'duplicate key value violates unique constraint' })).toBe(
      'erro_interno',
    )
    expect(codigoDoErroSql({ code: '23514', message: 'Failing row contains (123.456.789-09)' })).toBe('erro_interno')
    expect(codigoDoErroSql({ message: 'constructor' })).toBe('erro_interno')
    expect(codigoDoErroSql({ message: '__proto__' })).toBe('erro_interno')
    expect(codigoDoErroSql({})).toBe('erro_interno')
  })

  test('recusa devolvida ({ok:false, motivo}) usa o mesmo mapa', () => {
    expect(codigoDoMotivoSql('rate_limited')).toBe('limite_excedido')
    expect(codigoDoMotivoSql('key_already_used')).toBe('chave_ja_usada')
    expect(codigoDoMotivoSql('motivo_que_nao_existe')).toBe('erro_interno')
  })

  // P-021: motivos devolvidos pelas funções da conta_v2 (cadastro pendente e criação do perfil).
  test.each([
    ['usuario_invalido', 'cadastro_nao_concluido'],
    ['pendente_existente', 'cadastro_nao_concluido'],
    ['inelegivel', 'cadastro_nao_concluido'],
    ['cpf_impedido', 'cpf_impedido'],
    ['email_nao_confirmado', 'cadastro_nao_concluido'],
    ['cadastro_expirado', 'cadastro_expirado'],
    ['sem_pendente', 'cadastro_expirado'],
    ['cpf_divergente', 'cadastro_nao_concluido'],
    ['conta_equipe', 'cadastro_nao_concluido'],
    ['cpf_indisponivel', 'cadastro_nao_concluido'],
    ['rate_limited', 'limite_excedido'],
  ])('motivo %s da conta_v2 vira %s (nunca erro_interno)', (motivo, contrato) => {
    expect(codigoDoMotivoSql(motivo)).toBe(contrato)
  })
})
