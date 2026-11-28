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

  // P-154: falha passageira do banco ou da API sob carga não é defeito nosso (erro_interno): a transação foi desfeita
  // (ou nem começou) e o usuário tenta de novo; banco ou API fora do ar é instabilidade.
  test.each([
    ['40P01', 'deadlock detected'],
    ['40001', 'could not serialize access due to concurrent update'],
    ['57014', 'canceling statement due to statement timeout'],
    ['53300', 'sorry, too many clients already'],
    ['PGRST003', 'Timed out acquiring connection from connection pool.'],
  ])('P-154: %s (%s) vira tente_novamente', (code, message) => {
    expect(codigoDoErroSql({ code, message })).toBe('tente_novamente')
  })

  test.each([
    ['PGRST000', 'Could not connect with the database due to an incorrect db-uri or due to the database being down.'],
    ['PGRST001', 'Could not connect with the database due to an internal error.'],
    ['PGRST002', 'Could not query the database for the schema cache. Retrying.'],
    ['08006', 'connection failure'],
    ['57P01', 'terminating connection due to administrator command'],
    ['57P03', 'the database system is starting up'],
  ])('P-154: %s (%s) vira servico_pausado', (code, message) => {
    expect(codigoDoErroSql({ code, message })).toBe('servico_pausado')
  })

  test('P-154: sem resposta da API (rede, status 0) ou 5xx sem código (proxy) → servico_pausado', () => {
    expect(codigoDoErroSql({ code: '', message: 'TypeError: fetch failed', status: 0 })).toBe('servico_pausado')
    expect(codigoDoErroSql({ message: '<html>502 Bad Gateway</html>', status: 502 })).toBe('servico_pausado')
    // Com código do PostgREST ou do Postgres, ou 4xx sem código, continua pelo código (defeito: erro_interno).
    expect(codigoDoErroSql({ code: 'PGRST202', message: 'Could not find the function', status: 404 })).toBe(
      'erro_interno',
    )
    expect(codigoDoErroSql({ message: 'Request Entity Too Large', status: 413 })).toBe('erro_interno')
    expect(codigoDoErroSql({ code: 'P0001', message: 'service_paused', status: 400 })).toBe('servico_pausado')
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

  // P-048: catálogo e parâmetros (contrato §1.4 v1.4); antes viravam erro_interno.
  test.each([
    ['product_not_found', 'sku_inexistente'],
    ['invalid_points', 'pontos_invalidos'],
    ['invalid_product_name', 'nome_do_produto_invalido'],
    ['setting_invalid_type', 'entrada_invalida'],
  ])('P-048: %s vira %s', (sql, contrato) => {
    expect(codigoDoErroSql({ code: 'P0001', message: sql })).toBe(contrato)
    expect(codigoDoMotivoSql(sql)).toBe(contrato)
  })

  // S-02: recusas das funções da equipe (migração moderacao_v2 da frente B; nomes assumidos iguais aos do contrato).
  test.each([
    ['ja_na_equipe', 'ja_na_equipe'],
    ['cpf_ja_na_equipe', 'cpf_ja_na_equipe'],
    ['invite_not_pending', 'convite_nao_pendente'],
    ['cpf_participante', 'cpf_participante'],
    ['email_indisponivel', 'email_indisponivel'],
    ['proprio_papel', 'proprio_papel'],
    ['ultimo_gestor', 'ultimo_gestor'],
    ['convite_invalido', 'convite_invalido'],
    ['staff_session_expired', 'sessao_equipe_expirada'],
    ['mfa_required', 'mfa_obrigatorio'],
    ['staff_not_found', 'papel_invalido'],
  ])('S-02: motivo %s vira %s', (motivo, contrato) => {
    expect(codigoDoMotivoSql(motivo)).toBe(contrato)
  })

  // Exceções lançadas pela migração equipe_painel da frente B (set_staff_role, staff_activate, set_setting).
  test.each([
    ['proprio_papel', '42501', 'proprio_papel'],
    ['ultimo_gestor', '42501', 'ultimo_gestor'],
    ['staff_not_found', 'P0002', 'papel_invalido'],
    ['convite_invalido', 'P0001', 'convite_invalido'],
    ['mfa_required', '42501', 'mfa_obrigatorio'],
    ['setting_out_of_range', 'P0001', 'entrada_invalida'],
  ])('equipe_painel: exceção %s (%s) vira %s', (sql, sqlstate, contrato) => {
    expect(codigoDoErroSql({ code: sqlstate, message: sql })).toBe(contrato)
  })

  // P-088 (S-07, migração resgate_v2 e catalogo_v2): códigos novos do resgate, da logística, do estoque e dos prêmios.
  test.each([
    ['not_in_review', 'P0001', 'resgate_fora_de_conferencia'],
    ['not_released', 'P0001', 'resgate_em_conferencia'],
    ['stock_below_reserved', 'P0001', 'estoque_abaixo_reservado'],
    ['reward_in_use', 'P0001', 'premio_com_resgate'],
    ['invalid_input', '22023', 'entrada_invalida'],
    ['redemption_not_found', 'P0002', 'resgate_nao_encontrado'],
    ['redemption_final', 'P0001', 'resgate_final'],
    ['tracking_required', '22023', 'rastreio_obrigatorio'],
    ['redemption_not_cancellable', 'P0001', 'nao_cancelavel'],
    ['invalid_quantity', '22023', 'quantidade_invalida'],
    ['reward_not_found', 'P0002', 'premio_indisponivel'],
    ['out_of_stock', 'P0001', 'esgotado'],
    ['insufficient_points', 'P0001', 'saldo_insuficiente'],
    ['address_required', '22023', 'endereco_incompleto'],
    ['service_paused', 'P0001', 'servico_pausado'],
    ['reason_required', '22023', 'motivo_obrigatorio'],
    ['receipt_not_found', 'P0002', 'cupom_nao_encontrado'],
  ])('P-088: exceção %s (%s) vira %s', (sql, sqlstate, contrato) => {
    expect(codigoDoErroSql({ code: sqlstate, message: sql })).toBe(contrato)
  })

  test('P-130: idem_reutilizado (mesmo idem com outros dados), lançado ou devolvido, vira idem_reutilizado', () => {
    expect(codigoDoErroSql({ code: 'P0001', message: 'idem_reutilizado' })).toBe('idem_reutilizado')
    expect(codigoDoMotivoSql('idem_reutilizado')).toBe('idem_reutilizado')
  })

  test('P-088: address_cap e rate_limited devolvidos viram limite_excedido', () => {
    expect(codigoDoMotivoSql('address_cap')).toBe('limite_excedido')
    expect(codigoDoMotivoSql('rate_limited')).toBe('limite_excedido')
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

  // lgpd_gestao (S-10, 12/11): o atendimento pela gestão e a cópia dos dados pelo titular. Conta sinalizada ou
  // bloqueada na exclusão tem código próprio (a gestão precisa saber qual, para responder com o motivo).
  test.each([
    ['lgpd_request_not_found', 'P0002', 'pedido_lgpd_nao_encontrado'],
    ['lgpd_wrong_type', 'P0001', 'pedido_lgpd_tipo_errado'],
    ['lgpd_request_not_pending', 'P0001', 'pedido_lgpd_nao_pendente'],
    ['lgpd_holder_deleted', 'P0001', 'titular_excluido'],
    ['lgpd_account_flagged', 'P0001', 'exclusao_conta_sinalizada'],
    ['lgpd_account_blocked', 'P0001', 'exclusao_conta_bloqueada'],
    ['lgpd_access_pending', 'P0001', 'acesso_lgpd_pendente'],
    ['receipt_pending', 'P0001', 'cupom_na_fila'],
    ['redemption_in_transit', 'P0001', 'brinde_a_caminho'],
    ['lgpd_login_not_closed', 'P0001', 'login_nao_encerrado'],
    ['lgpd_request_not_released', 'P0001', 'dados_nao_liberados'],
    ['lgpd_download_expired', 'P0001', 'download_expirado'],
  ])('lgpd_gestao: exceção %s (%s) vira %s', (sql, sqlstate, contrato) => {
    expect(codigoDoErroSql({ code: sqlstate, message: sql })).toBe(contrato)
  })

  // planilha_de_participantes (S-24, 28/11): a pessoa da planilha, a recusa com o motivo interno e a reavaliação.
  test.each([
    ['participant_not_found', 'P0002', 'participante_nao_encontrado'],
    ['receipt_not_rejected', 'P0001', 'cupom_nao_recusado'],
    ['receipt_resubmitted', 'P0001', 'cupom_reenviado'],
    ['key_in_use', 'P0001', 'chave_em_uso'],
    ['reason_required', '22023', 'motivo_obrigatorio'],
    ['invalid_input', '22023', 'entrada_invalida'],
    ['photo_not_found', 'P0002', 'entrada_invalida'],
    // Sem o motivo genérico da recusa_unica no banco: defeito, nunca uma recusa para o auditor.
    ['generic_reason_missing', 'P0001', 'erro_interno'],
  ])('S-24: exceção %s (%s) vira %s', (sql, sqlstate, contrato) => {
    expect(codigoDoErroSql({ code: sqlstate, message: sql })).toBe(contrato)
    expect(codigoDoMotivoSql(sql)).toBe(contrato)
  })

  test('S-24: generic_reason_missing está no mapa (o defeito é declarado, não esquecido)', () => {
    expect(Object.hasOwn(MAPA_SQL, 'generic_reason_missing')).toBe(true)
  })

  test('lgpd_gestao: sinalizada e bloqueada não viram a neutra conta_restrita (só a equipe chama a exclusão)', () => {
    expect(codigoDoErroSql({ message: 'lgpd_account_flagged' })).not.toBe('conta_restrita')
    expect(codigoDoErroSql({ message: 'lgpd_account_blocked' })).not.toBe('conta_restrita')
    expect(codigoDoErroSql({ message: 'lgpd_account_flagged' })).not.toBe(
      codigoDoErroSql({ message: 'lgpd_account_blocked' }),
    )
  })
})
