/**
 * Códigos de erro e formato de resposta dos serviços (CONTRATO-TELAS §1.1 e §1.3; DECISOES-DIA-0 §4.3 a §4.5).
 *
 * Os nomes dos tipos são os do `lib/servicos/tipos.ts` do front (GUIA-FRONT-PARA-IA §5.2): na integração, aquele
 * arquivo vira reexportação deste. União fechada: código novo entra só por acréscimo, no grupo do domínio, junto com
 * o texto em `mensagens.ts` (o compilador recusa código sem texto). Mudar texto não muda código.
 */

export type CodigoComum =
  | 'nao_autenticado'
  | 'sessao_encerrada'
  | 'sessao_equipe_expirada'
  | 'mfa_obrigatorio'
  | 'sem_permissao'
  | 'entrada_invalida'
  | 'captcha_invalido'
  | 'limite_excedido'
  | 'servico_pausado'
  | 'tente_novamente'
  | 'erro_interno'

export type CodigoCampoCadastro =
  | 'nome_invalido'
  | 'cpf_invalido'
  | 'nascimento_invalido'
  | 'menor_de_idade'
  | 'email_invalido'
  | 'celular_invalido'
  | 'senha_fraca'
  | 'senha_fraca_equipe'
  // S-29 (P-374): o Auth recusou a senha por aparecer em vazamentos (HIBP).
  | 'senha_vazada'
  | 'aceite_obrigatorio'

export type CodigoCodigoEmail = 'codigo_incompleto' | 'codigo_incorreto' | 'codigo_expirado' | 'codigo_invalidado'

export type CodigoChave =
  | 'chave_formato'
  | 'chave_dv'
  | 'chave_uf'
  | 'chave_cnpj_dv'
  | 'chave_numero'
  | 'chave_tpemis'
  | 'chave_modelo'
  | 'chave_fora_periodo'
  | 'chave_futura'

export type CodigoConta =
  | 'cpf_impedido'
  | 'cadastro_expirado'
  | 'cadastro_nao_concluido'
  | 'aguarde_reenvio'
  | 'limite_reenvios'
  | 'credenciais_invalidas'
  | 'acesso_bloqueado'
  /** conta bloqueada ou sinalizada: o texto não revela qual */
  | 'conta_restrita'

export type CodigoCupom =
  | 'qr_nao_reconhecido'
  | 'qr_homologacao'
  | 'chave_ja_usada'
  | 'reenvio_nao_permitido'
  /** S-14: só o cupom devolvido para correção se corrige, uma vez */
  | 'correcao_nao_permitida'
  | 'reenvio_mesma_foto'
  | 'limite_uploads'
  | 'foto_tipo_invalido'
  | 'foto_grande'
  | 'foto_corrompida'
  | 'upload_expirado'
  | 'foto_ja_processada'
  | 'foto_invalida'
  | 'limite_diario'
  | 'itens_invalidos'
  | 'produto_inativo'

export type CodigoResgate =
  | 'saldo_insuficiente'
  | 'esgotado'
  | 'premio_indisponivel'
  | 'endereco_incompleto'
  | 'cep_nao_encontrado'
  | 'cep_indisponivel'
  /** código de campo: CEP sem 8 números */
  | 'cep_invalido'
  | 'senha_incorreta'
  /** R2 (S-09): o pedido de resgate foi desligado; os brindes vêm das faixas, sem débito */
  | 'resgate_desativado'

export type CodigoEquipe =
  | 'totp_incorreto'
  | 'fator_ja_cadastrado'
  | 'convite_invalido'
  | 'ja_na_equipe'
  | 'cpf_ja_na_equipe'
  /** Reenviar convite (10/11): o convite já foi aceito, revogado ou não existe. */
  | 'convite_nao_pendente'
  | 'cpf_participante'
  | 'email_indisponivel'
  | 'papel_invalido'
  | 'ultimo_gestor'
  | 'proprio_papel'

export type CodigoModeracao =
  | 'fila_vazia'
  | 'cupom_nao_encontrado'
  | 'cupom_ja_decidido'
  | 'reservado_por_outro'
  | 'reserva_expirada'
  | 'reserva_ativa'
  | 'conflito_interesse'
  | 'motivo_obrigatorio'
  | 'foto_nao_vista'
  | 'teto_decisoes'
  | 'pagina_pendente'
  | 'correcao_invalida'
  | 'correcao_zera'
  | 'conta_nao_aprovavel'
  | 'conta_impedida'
  /** P-171: o arquivo da foto não está no Storage (a vista não é gravada); o auditor libera o cupom e avisa */
  | 'foto_indisponivel'
  /** S-14: o cupom já foi devolvido uma vez, ou não está recusado (aprovado é estorno, em análise volta pela moderação) */
  | 'devolucao_nao_permitida'
  /** S-24: a pessoa da planilha não existe ou teve os dados excluídos (LGPD) */
  | 'participante_nao_encontrado'
  /** S-24: só o cupom recusado é reavaliado pela gestão */
  | 'cupom_nao_recusado'
  /** S-24: o participante já reenviou este cupom recusado: quem decide é a moderação, no reenvio */
  | 'cupom_reenviado'
  /** S-24: a mesma nota está em outro cupom (em análise, aprovado, devolvido ou que prende a chave) */
  | 'chave_em_uso'
  /** S-26: só o cupom aprovado tem os pontos corrigidos pela gestão (em análise e recusado têm caminho próprio) */
  | 'cupom_nao_aprovado'
  /** S-26: uma correção por cupom */
  | 'cupom_ja_corrigido'
  /** S-26: os itens corrigidos dão os mesmos pontos de agora */
  | 'correcao_sem_mudanca'
  /** S-26: para mais, com os 200 pontos da campanha já creditados (o texto é para a equipe, não o do participante) */
  | 'teto_de_pontos'

export type CodigoLogisticaCatalogo =
  | 'resgate_nao_encontrado'
  | 'resgate_fora_de_conferencia'
  | 'resgate_em_conferencia'
  /** só equipe (`logistica conferir`, L3): o participante nunca recebe este código (§4.5) */
  | 'conta_sinalizada'
  | 'resgate_final'
  | 'rastreio_obrigatorio'
  /** S-16: o link da página de rastreio, obrigatório para marcar como enviado */
  | 'link_de_rastreio_obrigatorio'
  /** S-16: o link de rastreio começa com https:// e não tem espaço, aspas nem < > */
  | 'link_de_rastreio_invalido'
  /** S-16: só o brinde enviado tem o rastreio corrigido */
  | 'rastreio_nao_editavel'
  | 'nao_cancelavel'
  | 'quantidade_invalida'
  | 'estoque_abaixo_reservado'
  | 'sku_inexistente'
  | 'pontos_invalidos'
  /** Mudar o nome do produto (09/11): de 2 a 80 caracteres, sem caractere de controle */
  | 'nome_do_produto_invalido'
  /** S-17: a embalagem do produto, de 1 a 40 caracteres, sem caractere de controle */
  | 'embalagem_do_produto_invalida'
  | 'premio_com_resgate'
  /**
   * S-11 (revisão de 13/11) e regulamento_vs3: o pedido em conferência mudou depois da última abertura de quem
   * confirma (troca do endereço ou do celular, nova liberação do brinde) ou nunca foi aberto por ele; ele abre o
   * pedido de novo e confere (D30: a decisão vale para o dado que ele viu)
   */
  | 'resgate_alterado'
  /** S-21: os pedidos do grupo não são do mesmo dono, ou não vão para o mesmo endereço com a mesma entrega */
  | 'pedidos_nao_agrupados'
  /** S-22: a situação de um pedido do envio mudou desde que a tela abriu (outra aba, outra pessoa, um cancelamento) */
  | 'envio_alterado'
  /** P-130: o mesmo `idem` de um pedido já feito (repor, criar prêmio) chegou com outros dados */
  | 'idem_reutilizado'
  /** R2 (S-09): `premios editar` muda a faixa só com o prêmio desativado */
  | 'faixa_ativa'
  /** faixas-adm (S-09, 04/11): `premios editar` não muda nome nem modelo da faixa que já tem brinde concedido */
  | 'faixa_com_brindes'
  /** S-13 (estoque por modelo): a faixa de ioiô não tem estoque próprio; repor e ajustar são pelos modelos */
  | 'estoque_por_modelo'
  /** S-13: separar um ioiô pede o modelo */
  | 'modelo_obrigatorio'
  /** S-13: o modelo escolhido não tem unidade em mãos */
  | 'modelo_sem_saldo'
  /** S-13: modelo que não existe ou já foi removido */
  | 'modelo_nao_encontrado'
  /** S-13: já há um modelo ativo com este nome */
  | 'modelo_existente'
  /** S-13: remover um modelo pede saldo zero */
  | 'modelo_com_saldo'
  /** S-13: o nome do modelo, de 2 a 60 caracteres */
  | 'nome_do_modelo_invalido'
  /** S-15: peça comum (o fardo) que não existe */
  | 'peca_nao_encontrada'

export type CodigoGestao =
  | 'alerta_nao_encontrado'
  | 'alerta_proprio'
  /** `admin config`: sem tela neste contrato */
  | 'parametro_desconhecido'
  | 'parametro_so_migracao'
  /** R2 (S-09): CPFs impedidos, só o administrador */
  | 'cpf_ja_impedido'
  | 'impedido_nao_encontrado'

/** S-09, frente R1: recusas do regulamento oficial no envio do cupom (chave, URL de foto e envio). */
export type CodigoRegulamentoR1 =
  /** depois de `cadastro_fim` (28/02/2027 23:59:59, São Paulo), nenhum documento novo (regulamento 12.6) */
  | 'cadastro_encerrado'
  /** o participante já tem 200 pontos aprovados (regulamento 6.6) */
  | 'limite_campanha'

/** brindes_especificacao (04/11): especificação dos brindes e canal de atendimento, só o administrador. */
export type CodigoBrindesEspecificacao =
  /** descrição da faixa com HTML (`<`, `>`), controle ou acima de 600 caracteres (código de campo e do banco) */
  | 'descricao_invalida'
  /** canal de atendimento que não é `https://` nem `mailto:`, ou acima de 300 caracteres (código de campo e do banco) */
  | 'canal_invalido'

/** lgpd_gestao (S-10, 12/11): atendimento LGPD pela gestão e cópia dos dados pelo titular. */
export type CodigoLgpd =
  /** protocolo que não existe (ou, para o titular, de outra pessoa) */
  | 'pedido_lgpd_nao_encontrado'
  /** liberar ou baixar uma exclusão; excluir ou responder um pedido de acesso */
  | 'pedido_lgpd_tipo_errado'
  /** o pedido já foi atendido ou respondido */
  | 'pedido_lgpd_nao_pendente'
  /** liberar a cópia de quem já teve os dados excluídos */
  | 'titular_excluido'
  /** só equipe: exclusão recusada com análise de fraude aberta (a gestão responde com o motivo) */
  | 'exclusao_conta_sinalizada'
  /** só equipe: exclusão recusada com a conta bloqueada (a gestão responde com o motivo) */
  | 'exclusao_conta_bloqueada'
  /** o titular tem um pedido de acesso pendente: liberar a cópia antes de excluir */
  | 'acesso_lgpd_pendente'
  /** o titular tem cupom na fila de moderação: decidir antes de excluir */
  | 'cupom_na_fila'
  /** o titular tem brinde enviado e ainda não entregue: esperar a entrega */
  | 'brinde_a_caminho'
  /** os dados foram apagados, mas o login não foi encerrado no Auth: repetir a exclusão */
  | 'login_nao_encerrado'
  /** o titular pediu a cópia, mas a gestão ainda não liberou */
  | 'dados_nao_liberados'
  /** os 7 dias para baixar a cópia terminaram */
  | 'download_expirado'

export type CodigoErro =
  | CodigoComum
  | CodigoCampoCadastro
  | CodigoCodigoEmail
  | CodigoChave
  | CodigoConta
  | CodigoCupom
  | CodigoResgate
  | CodigoEquipe
  | CodigoModeracao
  | CodigoLogisticaCatalogo
  | CodigoGestao
  | CodigoRegulamentoR1
  | CodigoBrindesEspecificacao
  | CodigoLgpd

/** O compilador exige uma chave por código comum (nem a mais, nem a menos). */
const COMUNS: Readonly<Record<CodigoComum, true>> = {
  nao_autenticado: true,
  sessao_encerrada: true,
  sessao_equipe_expirada: true,
  mfa_obrigatorio: true,
  sem_permissao: true,
  entrada_invalida: true,
  captcha_invalido: true,
  limite_excedido: true,
  servico_pausado: true,
  tente_novamente: true,
  erro_interno: true,
}

/** Os comuns valem em todo serviço, sem precisar declarar. */
export function ehCodigoComum(codigo: string): codigo is CodigoComum {
  return Object.hasOwn(COMUNS, codigo)
}

/** Códigos que só a equipe recebe. Num serviço de participante, o `servico()` troca por `conta_restrita` (§4.5). */
export const CODIGOS_SO_EQUIPE: ReadonlySet<CodigoErro> = new Set<CodigoErro>([
  'conta_sinalizada',
  // S-10: a situação da conta na exclusão (sinalizada ou bloqueada) nunca chega ao participante como código. Se a
  // gestão responder sem atender, ele lê só o texto neutro do motivo (`TEXTOS_DOS_MOTIVOS_LGPD`), que não diz que a
  // conta foi sinalizada.
  'exclusao_conta_sinalizada',
  'exclusao_conta_bloqueada',
])

export interface Ok<T> {
  ok: true
  dados: T
}

export interface Falha<E extends CodigoErro = never> {
  ok: false
  erro: E | CodigoComum
  /** Só com `entrada_invalida`: um código por campo da entrada. */
  campos?: Partial<Record<string, CodigoErro>>
  /** Segundos de espera, nos limites e no reenvio. */
  aguarde_s?: number
}

/** E = códigos próprios do serviço; os comuns valem sempre. */
export type Resultado<T, E extends CodigoErro = never> = Ok<T> | Falha<E>

/** limite: 1 a 200 (padrão 20). O cursor é opaco. */
export interface EntradaLista {
  cursor?: string
  limite?: number
}

export interface Pagina<T> {
  itens: T[]
  proximo_cursor: string | null
}

export function ok<T>(dados: T): Ok<T> {
  return { ok: true, dados }
}

export interface ExtrasDaFalha {
  readonly campos?: Partial<Record<string, CodigoErro>>
  readonly aguarde_s?: number
}

export function falha<E extends CodigoErro>(erro: E, extras: ExtrasDaFalha = {}): Falha<E> {
  const resposta: Falha<E> = { ok: false, erro }
  if (extras.campos !== undefined) resposta.campos = extras.campos
  if (extras.aguarde_s !== undefined) resposta.aguarde_s = extras.aguarde_s
  return resposta
}
