/**
 * A auditoria e os alertas (U1 a U3) com as palavras do front do colega (`admin-auditoria.html`): o nome de cada ação
 * ("Cupom validado", "Ficha aberta", "Endereço lido"…) e o papel de quem fez. Ação que não está aqui vira a frase do
 * próprio código ("estoque_ajustado" → "Estoque ajustado"), sem inventar sentido. Puro.
 */

const ACOES: Readonly<Record<string, string>> = {
  cupom_aprovado: 'Cupom validado',
  cupom_reprovado: 'Cupom recusado',
  cupom_liberado: 'Cupom devolvido à fila',
  cupom_recebido: 'Cupom recebido',
  // S-14 (25/11): devolvido ao participante e corrigido por ele.
  cupom_devolvido: 'Cupom devolvido para correção',
  cupom_corrigido: 'Cupom corrigido pelo participante',
  cupom_aberto_por_protocolo: 'Cupom aberto por protocolo',
  // S-24 (28/11): o motivo interno da recusa, as consultas pela planilha de participantes e a reavaliação pela gestão
  // (as mesmas palavras do histórico do cupom no núcleo).
  cupom_motivo_interno: 'Motivo interno da recusa',
  cupom_consultado: 'Cupom consultado na planilha',
  cupom_reavaliado: 'Cupom reavaliado pela gestão',
  // S-26 (30/11): a correção dos pontos do cupom aprovado pela gestão (e o alerta dela).
  cupom_corrigido_gestao: 'Pontos corrigidos pela gestão',
  pontos_corrigidos: 'Pontos de cupom corrigidos',
  participante_consultado: 'Participante consultado na planilha',
  ficha_aberta: 'Ficha aberta',
  endereco_visto: 'Endereço lido',
  endereco_definido: 'Endereço cadastrado',
  estoque_reposto: 'Estoque reposto',
  estoque_baixo: 'Estoque baixo',
  pontos_do_produto_alterados: 'Pontos do produto alterados',
  // S-17: a embalagem do produto (o nome é `produto_renomeado`).
  produto_embalagem_alterada: 'Embalagem do produto alterada',
  resgate_cancelado: 'Entrega cancelada',
  resgate_conferido: 'Entrega conferida',
  resgate_avancado: 'Entrega avançou',
  resgate_criado: 'Recompensa criada',
  brinde_concedido: 'Recompensa desbloqueada',
  // S-12 (regulamento vs3): os dois desfechos do brinde enviado, com alerta à gestão (9.11 e 9.9).
  brinde_nao_entregue: 'Brinde não entregue (3 tentativas)',
  brinde_reenvio: 'Brinde reenviado (extravio ou avaria)',
  faixa_retroativa: 'Faixa ativada (retroativa)',
  convite_criado: 'Convite criado',
  conta_criada: 'Conta criada',
  conta_sinalizada: 'Conta sinalizada',
  cadastro_cpf_indisponivel: 'Cadastro com CPF indisponível',
  termos_aceitos: 'Termos aceitos',
  teto_decisoes_atingido: 'Limite de decisões por hora',
  configuracao_alterada: 'Configuração alterada',
  lgpd_pedido_criado: 'Pedido LGPD criado',
  // Do fluxo antigo (a gestão exportava os dados): continua no histórico.
  lgpd_exportado: 'Dados exportados (LGPD)',
  // S-10 (12/11): o atendimento pelo painel.
  lgpd_liberado: 'Cópia dos dados liberada (LGPD)',
  lgpd_baixado: 'Cópia dos dados baixada pelo titular (LGPD)',
  lgpd_anonimizado: 'Conta anonimizada (LGPD)',
  lgpd_anonimizado_repetido: 'Exclusão repetida (LGPD)',
  lgpd_login_encerrado: 'Acesso da conta encerrado (LGPD)',
  lgpd_respondido: 'Pedido LGPD respondido sem atender',
}

export function rotuloDaAcao(codigo: string): string {
  const conhecido = ACOES[codigo]
  if (conhecido !== undefined) return conhecido
  const frase = codigo.replace(/_/g, ' ').trim()
  return frase === '' ? codigo : frase.charAt(0).toUpperCase() + frase.slice(1)
}

const PAPEIS: Readonly<Record<string, string>> = {
  auditor: 'Auditor',
  logistica: 'Logística',
  gestao: 'Gestão',
  leitura: 'Leitura',
}

export function rotuloDoPapel(papel: string): string {
  return PAPEIS[papel] ?? papel
}

const DIA = /^\d{4}-\d{2}-\d{2}$/
const CURSOR = /^[A-Za-z0-9_-]{1,128}$/

export interface FiltroDaTelaDeAuditoria {
  readonly de?: string
  readonly ate?: string
  readonly cursor?: string
}

/** Os filtros da URL (`de`, `ate`, `cursor`): só datas `AAAA-MM-DD` e cursor opaco; o resto é ignorado. */
export function filtroDaAuditoria(
  busca: Readonly<Record<string, string | string[] | undefined>>,
): FiltroDaTelaDeAuditoria {
  const um = (v: string | string[] | undefined) => (typeof v === 'string' ? v.trim() : undefined)
  const de = um(busca.de)
  const ate = um(busca.ate)
  const cursor = um(busca.cursor)
  return {
    ...(de !== undefined && DIA.test(de) ? { de } : {}),
    ...(ate !== undefined && DIA.test(ate) ? { ate } : {}),
    ...(cursor !== undefined && CURSOR.test(cursor) ? { cursor } : {}),
  }
}

/** A URL da próxima página da auditoria, com o mesmo período. */
export function urlDaAuditoria(filtro: FiltroDaTelaDeAuditoria, cursor: string): `/admin/auditoria?${string}` {
  const busca = new URLSearchParams()
  if (filtro.de !== undefined) busca.set('de', filtro.de)
  if (filtro.ate !== undefined) busca.set('ate', filtro.ate)
  busca.set('cursor', cursor)
  return `/admin/auditoria?${busca.toString()}`
}
