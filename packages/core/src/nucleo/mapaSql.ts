import type { CodigoErro } from './erros.ts'

/**
 * Códigos das funções SQL → códigos do contrato (CONTRATO-TELAS §1.4). A função SQL lança o código como mensagem da
 * exceção ou o devolve em `{ok:false, motivo}` (recusa que deixa rastro). Código SQL novo das migrações = linha
 * nova aqui, no mesmo PR da migração (cada frente no próprio bloco). O que não está no mapa vira `erro_interno`:
 * `message`, `details` e `hint` do Postgres nunca saem do serviço.
 */
export const MAPA_SQL = {
  // ── Comuns e conta ─────────────────────────────────────────────────────────────────────────────────────────────
  not_authenticated: 'nao_autenticado',
  forbidden: 'sem_permissao',
  profile_not_found: 'sem_permissao',
  rate_limited: 'limite_excedido',
  // papel_srv (frente B, P-025): sessão da equipe vencida (8 h) e falta do 2º fator.
  staff_session_expired: 'sessao_equipe_expirada',
  mfa_required: 'mfa_obrigatorio',
  service_paused: 'servico_pausado',
  account_blocked: 'conta_restrita',
  /** Participante recebe `conta_restrita`; `logistica conferir` e `avancar` sobrescrevem para `conta_sinalizada`. */
  account_flagged: 'conta_restrita',
  cpf_indisponivel: 'cadastro_nao_concluido',
  // conta_v2 (P-021): recusas devolvidas pelo cadastro pendente e pela create_profile. Os serviços da conta tratam
  // cada uma pelo motivo (apagar o usuário novo, encerrar a sessão); estes são os destinos de quem não trata.
  usuario_invalido: 'cadastro_nao_concluido',
  pendente_existente: 'cadastro_nao_concluido',
  inelegivel: 'cadastro_nao_concluido',
  cpf_impedido: 'cpf_impedido',
  email_nao_confirmado: 'cadastro_nao_concluido',
  cadastro_expirado: 'cadastro_expirado',
  sem_pendente: 'cadastro_expirado',
  cpf_divergente: 'cadastro_nao_concluido',
  conta_equipe: 'cadastro_nao_concluido',
  // Equipe (S-02; migração equipe_painel da frente B): staff_invite_check e staff_invite devolvem; set_staff_role e
  // staff_activate lançam. `staff_not_found`: o alvo do `admin papel` não está na equipe (ou foi revogado).
  staff_not_found: 'papel_invalido',
  ja_na_equipe: 'ja_na_equipe',
  cpf_ja_na_equipe: 'cpf_ja_na_equipe',
  // convite_reenviar (10/11): `staff_invite_resend`.
  invite_not_pending: 'convite_nao_pendente',
  cpf_participante: 'cpf_participante',
  email_indisponivel: 'email_indisponivel',
  proprio_papel: 'proprio_papel',
  ultimo_gestor: 'ultimo_gestor',
  convite_invalido: 'convite_invalido',
  idempotency_conflict: 'erro_interno',
  invalid_decision: 'entrada_invalida',
  invalid_delivery: 'entrada_invalida',
  idempotency_required: 'entrada_invalida',

  // ── Cupom ──────────────────────────────────────────────────────────────────────────────────────────────────────
  key_invalid_format: 'chave_formato',
  key_invalid_dv: 'chave_dv',
  key_invalid_uf: 'chave_uf',
  key_invalid_model: 'chave_modelo',
  key_out_of_period: 'chave_fora_periodo',
  key_already_used: 'chave_ja_usada',
  daily_limit: 'limite_diario',
  photo_invalid: 'foto_invalida',
  photo_invalid_path: 'foto_invalida',
  items_invalid: 'itens_invalidos',
  resend_same_photo: 'reenvio_mesma_foto',
  // migração `cupom_v2` (S-03, S-04): chave (regras novas), upload, foto, envio e reenvio
  key_invalid_cnpj: 'chave_cnpj_dv',
  key_invalid_tpemis: 'chave_tpemis',
  key_invalid_number: 'chave_numero',
  key_future_month: 'chave_futura',
  upload_not_found: 'foto_invalida',
  upload_expired: 'upload_expirado',
  upload_already_processed: 'foto_ja_processada',
  photo_not_jpeg: 'foto_tipo_invalido',
  photo_too_big: 'foto_grande',
  photo_too_many_pixels: 'foto_grande',
  photo_unprocessable: 'foto_corrompida',
  storage_unavailable: 'servico_pausado',
  product_inactive: 'produto_inativo',
  resend_not_allowed: 'reenvio_nao_permitido',
  /** Registro ou recusa de upload que não está `processando` (fora do fluxo, ou liberado pelo job de órfãs). */
  upload_not_claimed: 'foto_invalida',
  /** Invariante dos pontos violada na `submit_receipt` (AC-28): defeito, não recusa do participante. */
  points_mismatch: 'erro_interno',

  // ── Moderação, painel e auditoria ──────────────────────────────────────────────────────────────────────────────
  receipt_not_found: 'cupom_nao_encontrado',
  receipt_not_pending: 'cupom_ja_decidido',
  receipt_claimed: 'reservado_por_outro',
  receipt_not_claimed: 'reserva_expirada',
  self_review: 'conflito_interesse',
  reason_required: 'motivo_obrigatorio',
  claim_active: 'reserva_ativa',
  photo_not_viewed: 'foto_nao_vista',
  decision_cap: 'teto_decisoes',
  owner_impeded: 'conta_impedida',
  correction_zero: 'correcao_zera',
  alert_not_found: 'alerta_nao_encontrado',
  alert_own: 'alerta_proprio',
  setting_not_found: 'parametro_desconhecido',
  setting_migration_only: 'parametro_so_migracao',
  // moderacao_v2 (S-06; nomes SQL propostos pela spec, a confirmar no PR da B): fila vazia devolvida, conflito de
  // interesse devolvido (auditado), página obrigatória sem `confere` (ou `diverge`), conta bloqueada ou sinalizada e
  // correção que não diminui.
  queue_empty: 'fila_vazia',
  conflict_of_interest: 'conflito_interesse',
  page_pending: 'pagina_pendente',
  owner_restricted: 'conta_nao_aprovavel',
  correction_invalid: 'correcao_invalida',
  /** `moderacao foto` com um `foto_id` que não é deste cupom: a entrada do cliente é que está errada. */
  photo_not_found: 'entrada_invalida',
  /** Entrada que o banco recusa na forma (sinal fora da lista no `proximo`; o serviço já valida antes). */
  invalid_input: 'entrada_invalida',

  // ── Resgate, logística e estoque ───────────────────────────────────────────────────────────────────────────────
  address_required: 'endereco_incompleto',
  reward_not_found: 'premio_indisponivel',
  out_of_stock: 'esgotado',
  insufficient_points: 'saldo_insuficiente',
  redemption_not_found: 'resgate_nao_encontrado',
  redemption_final: 'resgate_final',
  tracking_required: 'rastreio_obrigatorio',
  // S-16 (rastreio_link): o link de rastreio e a correção do brinde enviado.
  tracking_link_required: 'link_de_rastreio_obrigatorio',
  tracking_link_invalid: 'link_de_rastreio_invalido',
  tracking_not_editable: 'rastreio_nao_editavel',
  redemption_not_cancellable: 'nao_cancelavel',
  invalid_quantity: 'quantidade_invalida',
  // P-048 (contrato §1.4 v1.4): `set_product_points` e `set_setting`. No `admin config` (S-08), o serviço põe o
  // código em `campos.valor`.
  product_not_found: 'sku_inexistente',
  invalid_points: 'pontos_invalidos',
  // produto_nome (09/11): `set_product_name`.
  invalid_product_name: 'nome_do_produto_invalido',
  // S-17 (embalagem_produto): `edit_product`.
  invalid_product_packaging: 'embalagem_do_produto_invalida',
  setting_invalid_type: 'entrada_invalida',
  setting_out_of_range: 'entrada_invalida',
  // P-088 (S-07; migrações resgate_v2 e catalogo_v2): conferência pela logística, teto de endereços por hora
  // (devolvido), estoque abaixo do reservado e prêmio já usado. `invalid_input` → `entrada_invalida` já está no bloco
  // da moderação (uma chave só no mapa).
  not_in_review: 'resgate_fora_de_conferencia',
  not_released: 'resgate_em_conferencia',
  address_cap: 'limite_excedido',
  stock_below_reserved: 'estoque_abaixo_reservado',
  reward_in_use: 'premio_com_resgate',
  // S-13 (estoque_por_modelo): os modelos de ioiô e a separação com o modelo.
  stock_by_model: 'estoque_por_modelo',
  model_required: 'modelo_obrigatorio',
  model_out_of_stock: 'modelo_sem_saldo',
  model_not_found: 'modelo_nao_encontrado',
  model_exists: 'modelo_existente',
  model_has_stock: 'modelo_com_saldo',
  // S-15 (fardo_comum): a peça comum às faixas.
  part_not_found: 'peca_nao_encontrada',
  // P-130 (frente B, Dia 6): `restock` e `create_reward` com `p_idem`; o mesmo idem com outros parâmetros.
  idem_reutilizado: 'idem_reutilizado',
  // perfil_editavel (S-11, revisão de 13/11): `release_redemption` com troca do titular depois da última abertura.
  redemption_changed: 'resgate_alterado',
  // S-21 (conferencia_por_pessoa): `release_redemptions` e `return_redemptions` com pedidos de donos, endereços ou
  // entregas diferentes.
  redemptions_not_grouped: 'pedidos_nao_agrupados',
  // S-22 (envio_por_pessoa): `advance_redemptions` com um pedido que já não está na situação do passo.
  shipment_changed: 'envio_alterado',

  // ── R1 (S-09; migração regulamento_oficial): recusas devolvidas por check_receipt_key, issue_upload e
  // submit_receipt depois de cadastro_fim (12.6) e com 200 pontos aprovados (6.6).
  cadastro_encerrado: 'cadastro_encerrado',
  limite_campanha: 'limite_campanha',
  // ── R2 (S-09, migração brindes_por_faixa): resgate desligado, faixa ativa e CPFs impedidos ─────────────────────
  resgate_desativado: 'resgate_desativado',
  reward_active: 'faixa_ativa',
  cpf_already_impeded: 'cpf_ja_impedido',
  impeded_not_found: 'impedido_nao_encontrado',
  // ── faixas-adm (S-09, migração faixas_so_adm): nome e modelo da faixa com brinde concedido, recusa devolvida ────
  faixa_com_brindes: 'faixa_com_brindes',
  // ── brindes_especificacao: descrição da faixa e canal de atendimento fora da regra (o Zod barra antes) ────────
  reward_description_invalid: 'descricao_invalida',
  support_url_invalid: 'canal_invalido',
  // ── lgpd_gestao (S-10, 12/11): atendimento pela gestão (detalhe, liberar, excluir, fim do login, responder) e a
  // cópia do titular (`lgpd_meus_dados`). Conta sinalizada ou bloqueada na exclusão tem código próprio (só equipe).
  lgpd_request_not_found: 'pedido_lgpd_nao_encontrado',
  lgpd_wrong_type: 'pedido_lgpd_tipo_errado',
  lgpd_request_not_pending: 'pedido_lgpd_nao_pendente',
  lgpd_holder_deleted: 'titular_excluido',
  lgpd_account_flagged: 'exclusao_conta_sinalizada',
  lgpd_account_blocked: 'exclusao_conta_bloqueada',
  lgpd_access_pending: 'acesso_lgpd_pendente',
  receipt_pending: 'cupom_na_fila',
  redemption_in_transit: 'brinde_a_caminho',
  lgpd_login_not_closed: 'login_nao_encerrado',
  lgpd_request_not_released: 'dados_nao_liberados',
  lgpd_download_expired: 'download_expirado',
  // ── devolver_para_correcao (S-14, 25/11): devolver ao participante e corrigir ────────────────────────────────
  return_not_allowed: 'devolucao_nao_permitida',
  return_reason_invalid: 'entrada_invalida',
  correction_not_allowed: 'correcao_nao_permitida',
  // ── planilha_de_participantes (S-24, 28/11): a pessoa, a recusa com o motivo interno e a reavaliação ───────────
  // (`invalid_input`, `reason_required`, `invalid_decision` e `photo_not_found` já estão nos blocos acima.)
  participant_not_found: 'participante_nao_encontrado',
  receipt_not_rejected: 'cupom_nao_recusado',
  receipt_resubmitted: 'cupom_reenviado',
  key_in_use: 'chave_em_uso',
  /** `reject_receipt` sem o motivo genérico da `recusa_unica` no banco: defeito, nunca uma recusa para o auditor. */
  generic_reason_missing: 'erro_interno',
  // ── corrigir_cupom_aprovado (S-26, 30/11): a correção dos pontos do cupom aprovado pela gestão ────────────────
  // (`forbidden`, `reason_required`, `correction_invalid`, `receipt_not_found`, `photo_not_viewed`, `owner_restricted`
  // e `owner_impeded` já estão nos blocos acima.)
  receipt_not_approved: 'cupom_nao_aprovado',
  receipt_already_corrected: 'cupom_ja_corrigido',
  correction_unchanged: 'correcao_sem_mudanca',
  /** Para mais, com os 200 pontos da campanha já creditados (regulamento 6.6); o texto é para a equipe. */
  points_cap_reached: 'teto_de_pontos',
} as const satisfies Readonly<Record<string, CodigoErro>>

export type CodigoSql = keyof typeof MAPA_SQL

/** Troca pontual do destino, só onde o contrato manda (ex.: `account_flagged` → `conta_sinalizada` na logística). */
export type SobrescritaSql = Partial<Record<CodigoSql, CodigoErro>>

/** O que o cliente do Supabase devolve num erro do PostgREST (só `code`, `message` e o status HTTP são lidos). */
export interface ErroDoBanco {
  readonly code?: string | undefined
  readonly message?: string | undefined
  /** Status HTTP da resposta; 0 = sem resposta (rede, conexão recusada ou derrubada). Ausente nos dublês antigos. */
  readonly status?: number | undefined
}

/**
 * P-154: falhas passageiras sob carga, que não são defeito nosso (`erro_interno`). Concorrência e capacidade (a
 * transação foi desfeita, ou nem começou): `tente_novamente`, como o `lock_timeout` do §1.4. Banco ou API fora do ar:
 * `servico_pausado`. Nenhuma função nossa lança com estes SQLSTATEs (usamos P0001, P0002, 22023, 28000 e 42501).
 */
const SQLSTATE_TENTE_NOVAMENTE: ReadonlySet<string> = new Set([
  '55P03', // lock_not_available: `lock_timeout`, trava ocupada (§1.4)
  '40P01', // deadlock_detected: o Postgres desfez uma das transações
  '40001', // serialization_failure
  '57014', // query_canceled: `statement_timeout`
  '53300', // too_many_connections
  'PGRST003', // PostgREST: tempo esgotado esperando uma conexão do pool
])
const SQLSTATE_PAUSADO: ReadonlySet<string> = new Set([
  'PGRST000', // PostgREST sem conexão com o banco
  'PGRST001', // PostgREST: erro interno de conexão
  'PGRST002', // PostgREST sem o cache do esquema (banco subindo)
  '57P01', // admin_shutdown
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now (banco subindo)
])
/** connection_exception (classe 08). */
const CLASSE_DE_CONEXAO = /^08[0-9A-Z]{3}$/

export function falhaPassageiraDoBanco(erro: ErroDoBanco): 'tente_novamente' | 'servico_pausado' | null {
  const codigo = erro.code ?? ''
  if (SQLSTATE_TENTE_NOVAMENTE.has(codigo)) return 'tente_novamente'
  if (SQLSTATE_PAUSADO.has(codigo) || CLASSE_DE_CONEXAO.test(codigo)) return 'servico_pausado'
  // Sem código: a resposta não é do PostgREST (rede, ou um proxy na frente dele com 5xx).
  const status = erro.status
  if (codigo === '' && status !== undefined && (status === 0 || status >= 500)) return 'servico_pausado'
  return null
}

/** Para o registro de falha: o SQLSTATE e, se a mensagem tiver cara de código nosso (snake_case), o código. */
export function detalheDoBanco(erro: ErroDoBanco): string {
  const sqlstate = erro.code === undefined || erro.code === '' ? '?' : erro.code
  const mensagem = erro.message?.trim() ?? ''
  const codigo = /^[a-z][a-z0-9_]{2,59}$/.test(mensagem) ? ` ${mensagem}` : ''
  const http = sqlstate === '?' && erro.status !== undefined ? ` http ${String(erro.status)}` : ''
  return `sqlstate ${sqlstate}${codigo}${http}`
}

/** `Object.hasOwn`: `constructor` ou `__proto__` vindos do banco não podem casar com o protótipo. */
function ehCodigoSql(valor: string): valor is CodigoSql {
  return Object.hasOwn(MAPA_SQL, valor)
}

export function codigoDoMotivoSql(motivo: string, sobrescrita: SobrescritaSql = {}): CodigoErro {
  if (!ehCodigoSql(motivo)) return 'erro_interno'
  return sobrescrita[motivo] ?? MAPA_SQL[motivo]
}

/** A falha passageira vale qualquer que seja a mensagem; senão, o código nosso que a função lançou. */
export function codigoDoErroSql(erro: ErroDoBanco, sobrescrita: SobrescritaSql = {}): CodigoErro {
  return falhaPassageiraDoBanco(erro) ?? codigoDoMotivoSql(erro.message?.trim() ?? '', sobrescrita)
}
