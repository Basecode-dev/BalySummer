import type { CodigoErro } from './erros.ts'

/**
 * Textos dos códigos de erro, palavra por palavra do CONTRATO-TELAS §1.3 (o mesmo arquivo que as telas vão usar).
 * Arquivo compartilhado: cada frente só **acrescenta**, no próprio bloco. O `satisfies` faz o compilador recusar
 * código sem texto e texto sem código. A tela nunca mostra o código nem a mensagem do banco.
 */

const LIMITE_HORA = 'Limite por hora atingido. Tente de novo mais tarde.'
const CHAVE_INVALIDA = 'Chave inválida: confira os números.'
const FORA_PERIODO = 'Cupom fora do período da campanha.'
const FOTO_DE_NOVO = 'Envie a foto de novo.'

export const mensagens = {
  // ── Comuns (núcleo, frente A) ──────────────────────────────────────────────────────────────────────────────────
  nao_autenticado: 'Entre na sua conta para continuar.',
  sessao_encerrada: 'Sua sessão terminou. Entre de novo.',
  sessao_equipe_expirada: 'Sessão do painel expirada. Entre de novo com senha e código.',
  mfa_obrigatorio: 'Digite o código do aplicativo autenticador.',
  sem_permissao: 'Seu acesso não permite esta ação.',
  /** (novo) o texto de cada campo vem do código em `campos` */
  entrada_invalida: 'Confira os campos destacados.',
  captcha_invalido: 'Aguarde a verificação anti-robô.',
  limite_excedido: 'Muitas tentativas. Tente de novo em alguns minutos.',
  servico_pausado: 'Estamos com instabilidade. Tente de novo em alguns minutos.',
  tente_novamente: 'Tente novamente em instantes.',
  erro_interno: 'Algo deu errado. Tente de novo.',

  // ── Frente A: conta, equipe, prêmios, resgate, logística, estoque e catálogo ──────────────────────────────────
  nome_invalido: 'Informe nome e sobrenome.',
  cpf_invalido: 'CPF inválido. Confira os números.',
  nascimento_invalido: 'Data inválida.',
  menor_de_idade: 'A campanha é para maiores de {idade} anos.',
  email_invalido: 'E-mail inválido.',
  celular_invalido: 'Celular inválido.',
  senha_fraca: 'Use 8+ caracteres com letras e números.',
  senha_fraca_equipe: 'Na equipe, use 12+ caracteres com letras e números.',
  // S-29 (P-374), texto aprovado pelo responsável em 02/12.
  senha_vazada: 'Essa senha aparece em vazamentos de outros sites. Escolha outra.',
  aceite_obrigatorio: 'Aceite o regulamento e a política de privacidade para continuar.',
  cpf_impedido: 'Este CPF não pode participar da campanha, conforme o regulamento.',
  codigo_incompleto: 'Digite os 10 números do código.',
  codigo_incorreto: 'Código incorreto ou vencido. Confira ou peça um novo.',
  codigo_expirado: 'O código expirou. Peça um novo.',
  codigo_invalidado: 'Muitas tentativas erradas. Peça um novo código.',
  cadastro_expirado: 'Seu cadastro expirou. Comece de novo.',
  cadastro_nao_concluido: 'Não foi possível concluir o cadastro com esses dados. Fale com o suporte.',
  aguarde_reenvio: 'Reenviar em {s}s',
  // S-30: sem o "em 1 hora" (falso no limite do dia); a tela mostra quanto falta pelo `aguarde_s`.
  limite_reenvios: 'Você pediu muitos códigos. Tente de novo mais tarde.',
  credenciais_invalidas: 'E-mail ou senha incorretos.',
  acesso_bloqueado: 'Após 5 tentativas erradas, o acesso fica bloqueado por 15 minutos.',
  conta_restrita: 'Não foi possível concluir. Fale com o suporte.',
  saldo_insuficiente: 'Faltam {n} pontos',
  esgotado: 'Ops, este prêmio acabou de esgotar.',
  premio_indisponivel: 'Este prêmio não está disponível.',
  endereco_incompleto: 'Informe CEP e número.',
  cep_nao_encontrado: 'CEP não encontrado. Preencha o endereço.',
  cep_indisponivel: 'Não conseguimos buscar o CEP agora. Preencha o endereço.',
  /** código de campo (`campos.cep`) do `endereco cep` e do endereço do resgate (pedido da frente U, 25/10) */
  cep_invalido: 'CEP inválido: são 8 números.',
  senha_incorreta: 'Senha incorreta.',
  totp_incorreto: 'Código do autenticador incorreto.',
  fator_ja_cadastrado: 'Este autenticador já está cadastrado.',
  convite_invalido: 'Convite inválido ou expirado.',
  ja_na_equipe: 'Esta pessoa já está na equipe.',
  cpf_ja_na_equipe: 'Este CPF já está na equipe.',
  convite_nao_pendente: 'Este convite não está mais pendente: a pessoa já entrou ou o acesso foi revogado.',
  cpf_participante: 'Este CPF já tem conta de participante. Uma conta por pessoa.',
  email_indisponivel: 'Este e-mail já é usado por outra conta.',
  papel_invalido: 'Papel inválido.',
  ultimo_gestor: 'É preciso manter ao menos uma pessoa na gestão.',
  proprio_papel: 'Você não pode mudar o seu próprio papel.',
  resgate_nao_encontrado: 'Resgate não encontrado.',
  resgate_fora_de_conferencia: 'Este resgate não está aguardando conferência.',
  resgate_em_conferencia: 'Confira o resgate antes de avançar.',
  // S-11 (revisão de 13/11) e regulamento_vs3 (D30): só a equipe (conferência). Geral: vale para a troca do endereço
  // ou do celular, para a nova liberação do brinde e para o pedido nunca aberto. Texto para aprovação no PR.
  resgate_alterado: 'O pedido mudou desde a sua última abertura. Abra de novo e confira.',
  // S-21: texto para aprovação no PR.
  pedidos_nao_agrupados: 'Estes pedidos não vão juntos (outra pessoa ou outro endereço). Abra de novo e confira.',
  // S-22: texto para aprovação no PR.
  envio_alterado: 'O envio mudou desde que você abriu a tela. Abra de novo e confira.',
  /** só equipe (`logistica conferir`); o participante recebe `conta_restrita` */
  conta_sinalizada: 'Conta sinalizada: o resgate não pode ser aprovado. Cancele com motivo.',
  resgate_final: 'Concluído',
  rastreio_obrigatorio: 'Informe o código de rastreio para marcar como Enviado.',
  // S-16: o link de rastreio (qualquer transportadora).
  link_de_rastreio_obrigatorio: 'Informe o link de rastreio da transportadora (começa com https://).',
  link_de_rastreio_invalido: 'O link de rastreio deve começar com https:// e não pode ter espaços, aspas nem < >.',
  rastreio_nao_editavel: 'Só dá para corrigir o rastreio de um brinde enviado. Atualize a tela.',
  nao_cancelavel: 'Este resgate não pode mais ser cancelado.',
  quantidade_invalida: 'Quantidade inválida.',
  estoque_abaixo_reservado: 'O estoque não pode ficar abaixo do que já foi reservado.',
  sku_inexistente: 'Produto não encontrado.',
  pontos_invalidos: 'Pontos devem ficar entre 1 e 1.000.',
  nome_do_produto_invalido: 'O nome do produto deve ter de 2 a 80 caracteres.',
  embalagem_do_produto_invalida: 'A embalagem deve ter de 1 a 40 caracteres (ex.: 473 ml, 2 L).',
  premio_com_resgate: 'Prêmio com resgate: só é possível desativar.',
  /** P-130: `estoque repor` e `premios criar` com o mesmo `idem` e outros dados */
  idem_reutilizado: 'Este pedido já foi feito com outros dados. Atualize a tela e tente de novo.',
  // S-13: estoque por modelo de ioiô.
  estoque_por_modelo: 'Esta faixa usa o estoque por modelo: reponha e ajuste nos modelos de ioiô.',
  modelo_obrigatorio: 'Escolha o modelo do ioiô para separar.',
  modelo_sem_saldo: 'Este modelo não tem unidade em estoque. Escolha outro ou reponha no Estoque.',
  modelo_nao_encontrado: 'Modelo não encontrado. Atualize a tela.',
  modelo_existente: 'Já existe um modelo com este nome.',
  modelo_com_saldo: 'Este modelo ainda tem unidades em estoque. Ajuste o total antes de remover.',
  nome_do_modelo_invalido: 'O nome do modelo deve ter de 2 a 60 caracteres.',
  // S-15: o fardo, peça comum às faixas.
  peca_nao_encontrada: 'Item não encontrado. Atualize a tela.',

  // ── Frente U: chave, foto e envio do cupom ─────────────────────────────────────────────────────────────────────
  qr_nao_reconhecido: 'Este QR code não é de um cupom fiscal eletrônico. Digite a chave.',
  qr_homologacao: 'Este cupom é de teste e não vale na campanha.',
  chave_formato: 'A chave tem 44 caracteres.',
  chave_dv: 'Dígito verificador inválido: confira os números.',
  chave_uf: CHAVE_INVALIDA,
  chave_cnpj_dv: CHAVE_INVALIDA,
  chave_numero: CHAVE_INVALIDA,
  chave_tpemis: CHAVE_INVALIDA,
  /** S-09 (R1): a NF-e (modelo 55) também vale; o texto fala em "nota fiscal" */
  chave_modelo: 'Só valem notas fiscais eletrônicas: NFC-e (cupom fiscal) ou NF-e.',
  chave_fora_periodo: FORA_PERIODO,
  chave_futura: FORA_PERIODO,
  chave_ja_usada:
    'Cupom já utilizado. Cada cupom vale uma única vez. A tentativa foi registrada para a equipe antifraude.',
  reenvio_nao_permitido: 'Este cupom não pode ser enviado de novo.',
  correcao_nao_permitida: 'Este cupom não está aguardando correção.',
  reenvio_mesma_foto: 'Envie uma foto nova do cupom.',
  limite_uploads: 'Você enviou muitas fotos. Tente de novo mais tarde.',
  foto_tipo_invalido: 'Envie uma imagem (JPG ou PNG).',
  foto_grande: 'A foto ficou grande demais. Tire outra.',
  foto_corrompida: 'Não conseguimos abrir a foto. Tire outra.',
  upload_expirado: FOTO_DE_NOVO,
  foto_ja_processada: FOTO_DE_NOVO,
  foto_invalida: FOTO_DE_NOVO,
  limite_diario: 'Você já enviou {n} cupons hoje. Volte amanhã.',
  itens_invalidos: 'Marque os produtos Baly do cupom.',
  produto_inativo: 'Um produto marcado saiu da campanha. Revise os itens.',

  // ── Frente M: moderação, painel e auditoria ────────────────────────────────────────────────────────────────────
  fila_vazia: 'Fila zerada! Todos os cupons foram analisados.',
  cupom_nao_encontrado: 'Cupom não encontrado.',
  cupom_ja_decidido: 'Este cupom já foi decidido.',
  reservado_por_outro: 'Outro auditor está com este cupom.',
  reserva_expirada: 'Sua reserva deste cupom expirou.',
  reserva_ativa: 'Você já tem um cupom reservado. Decida ou libere antes de pegar outro.',
  conflito_interesse: 'Você não pode analisar este cupom.',
  motivo_obrigatorio: 'Informe o motivo.',
  foto_nao_vista: 'Abra a foto do cupom antes de decidir.',
  teto_decisoes: LIMITE_HORA,
  pagina_pendente: 'Abra a página oficial da nota e registre "Confere" antes de aprovar.',
  correcao_invalida: 'A correção só pode diminuir quantidades.',
  correcao_zera: 'A correção zera os pontos: reprove o cupom.',
  conta_nao_aprovavel: 'Conta bloqueada ou sinalizada: o cupom não pode ser aprovado.',
  conta_impedida: 'Participante impedido pelo regulamento: reprove o cupom.',
  alerta_nao_encontrado: 'Alerta não encontrado.',
  alerta_proprio: 'Este alerta precisa ser visto por outra pessoa da gestão.',
  parametro_desconhecido: 'Parâmetro desconhecido.',
  parametro_so_migracao: 'Este parâmetro só muda por migração durante a semana.',

  // ── R1 (S-09): regulamento oficial no envio do cupom ───────────────────────────────────────────────────────────
  cadastro_encerrado: 'Cadastros encerrados em 28/02/2027. Não é mais possível cadastrar notas fiscais.',
  limite_campanha: 'Você atingiu o limite de 200 pontos da campanha. Novas notas fiscais não somam pontos.',
  // ── Frente R2 (S-09): brindes por faixa, endereço no perfil e CPFs impedidos ──────────────────────────────────
  resgate_desativado:
    'Não é preciso pedir: os brindes são concedidos automaticamente a cada faixa de pontos atingida. Confira a cartela.',
  faixa_ativa: 'Desative a faixa antes de mudar a pontuação.',
  cpf_ja_impedido: 'Este CPF já está na lista de impedidos.',
  impedido_nao_encontrado: 'Este registro não está mais na lista de impedidos.',
  // ── faixas-adm (S-09, 04/11): faixas só pelo administrador ───────────────────────────────────────────────────
  faixa_com_brindes: 'Esta faixa já tem brindes concedidos: o nome e o modelo não mudam mais.',
  // ── P-171 (correção, 04/11): foto do cupom ausente do Storage, na moderação ──────────────────────────────────
  foto_indisponivel: 'A foto deste cupom não está disponível. Libere o cupom e avise a equipe técnica.',
  // ── brindes_especificacao (04/11): descrição e foto das faixas e canal de atendimento, só o administrador ─────
  descricao_invalida: 'Descrição: texto simples, até 600 caracteres, sem os sinais < e >.',
  canal_invalido: 'Informe um link https:// (ex.: https://wa.me/55…) ou mailto:, com até 300 caracteres.',
  // ── lgpd_gestao (S-10, 12/11): atendimento LGPD pela gestão e cópia dos dados pelo titular ──────────────────────
  pedido_lgpd_nao_encontrado: 'Pedido não encontrado.',
  pedido_lgpd_tipo_errado: 'Esta ação não vale para este tipo de pedido.',
  pedido_lgpd_nao_pendente: 'Este pedido já foi atendido ou respondido.',
  titular_excluido: 'Os dados deste titular já foram excluídos: não há cópia para liberar.',
  /** só equipe; o participante recebe `conta_restrita` */
  exclusao_conta_sinalizada:
    'Conta sinalizada (análise de fraude em aberto): a exclusão não pode ser feita agora. Responda o pedido com o motivo.',
  /** só equipe; o participante recebe `conta_restrita` */
  exclusao_conta_bloqueada: 'Conta bloqueada: a exclusão não pode ser feita agora. Responda o pedido com o motivo.',
  acesso_lgpd_pendente:
    'Este titular tem um pedido de acesso ainda não entregue. Libere a cópia e espere o download (ou o fim do prazo) antes de excluir.',
  cupom_na_fila: 'Há cupons deste titular na fila de moderação. Decida os cupons antes de excluir.',
  brinde_a_caminho: 'Há brinde enviado e ainda não entregue. Aguarde a entrega para excluir.',
  login_nao_encerrado: 'Os dados foram apagados, mas o acesso da conta não foi encerrado. Tente de novo.',
  dados_nao_liberados: 'A cópia dos seus dados ainda não foi liberada. Avisaremos quando estiver pronta.',
  download_expirado: 'O prazo para baixar esta cópia terminou. Faça um novo pedido.',
  // ── devolver_para_correcao (S-14, 25/11) ─────────────────────────────────────────────────────────────────────
  devolucao_nao_permitida:
    'Este cupom não pode ser devolvido: ele já foi devolvido uma vez, ou não está recusado (aprovado não volta).',
  // ── planilha_de_participantes (S-24, 28/11): a pessoa na planilha e a reavaliação pela gestão ─────────────────
  participante_nao_encontrado: 'Participante não encontrado (ou com os dados excluídos a pedido do titular).',
  cupom_nao_recusado: 'Só um cupom recusado pode ser reavaliado. Abra o cupom de novo para ver a situação atual.',
  cupom_reenviado: 'O participante já reenviou este cupom: a decisão é no cupom reenviado, pela moderação.',
  chave_em_uso:
    'Esta nota já está em outro cupom (em análise, aprovado ou devolvido): o cupom recusado não pode ser aprovado.',
  // ── corrigir_cupom_aprovado (S-26, 30/11): a correção dos pontos pela gestão ──────────────────────────────────
  cupom_nao_aprovado: 'Só um cupom aprovado tem os pontos corrigidos. Abra o cupom de novo para ver a situação atual.',
  cupom_ja_corrigido: 'Os pontos deste cupom já foram corrigidos uma vez.',
  correcao_sem_mudanca: 'Os itens corrigidos dão os mesmos pontos de agora: nada a corrigir.',
  teto_de_pontos:
    'O participante já tem todos os pontos da campanha creditados (o limite por CPF): não há pontos a mais para lançar.',
} as const satisfies Record<CodigoErro, string>

// ── Frente M: textos da moderação que não são erro (CONTRATO-TELAS §1.3: sinais, sucesso e rótulos) ──────────────

/**
 * `mensagens.sinais[codigo]`: o texto que o auditor vê para cada sinal do cupom (só equipe; §4 S7 e §4.4). O
 * participante nunca vê score, sinais nem sinalização.
 */
export const sinais = {
  muitos_itens: '{n} unidades no cupom.',
  pontos_altos: 'Cupom de {n} pontos.',
  foto_repetida: 'Foto igual à de outro cupom ({protocolo}).',
  chave_ja_tentada: 'Chave já tentada por outra conta.',
  conta_nova: 'Conta criada há menos de 3 dias.',
  mesma_loja_repetida: '{n} notas da mesma loja hoje nesta conta.',
  aparelho_compartilhado: 'Aparelho usado por outras {n} contas.',
  conta_sinalizada: 'Conta sinalizada.',
} as const

/** Sucesso e rótulos da moderação (contrato §1.3; corrigido e liberado aprovados pelo responsável, DECISOES §4.6). */
export const textosDaModeracao = {
  ok_cupom_aprovado: '{protocolo} aprovado · {n} pontos creditados',
  ok_cupom_reprovado: '{protocolo} reprovado · participante notificado',
  /** `{n}` = `pontos_creditados` do M10 */
  ok_cupom_corrigido: '{protocolo} corrigido · {n} pontos creditados',
  ok_cupom_liberado: '{protocolo} devolvido à fila',
  aviso_motivo: 'Não escreva dados pessoais no motivo.',
  pagina_sem_endereco: 'Use o endereço de consulta impresso no cupom.',
  fila_vazia_com_sinal: 'Nenhum cupom com este sinal na fila.',
  pagina: { confere: 'Confere', diverge: 'Diverge', nao_consegui: 'Não consegui' },
  situacao: { ativo: 'Ativa', sinalizado: 'Sinalizada', bloqueado: 'Bloqueada' },
  ligacao: { aparelho: 'Mesmo aparelho', endereco: 'Mesmo endereço' },
  risco: { baixo: 'Risco baixo', medio: 'Risco médio', alto: 'Risco alto' },
} as const

export type ParametrosMensagem = Readonly<Record<string, string | number | null | undefined>>

/** Troca `{chave}` pelo parâmetro; parâmetro ausente some sem deixar espaço duplo. */
export function preencher(texto: string, params: ParametrosMensagem = {}): string {
  return texto.replace(/\{(\w+)\}/g, (_: string, chave: string) => String(params[chave] ?? '')).replace(/ {2,}/g, ' ')
}

export function mensagem(codigo: CodigoErro, params: ParametrosMensagem = {}): string {
  return preencher(mensagens[codigo], params)
}

export function ehCodigoErro(valor: string): valor is CodigoErro {
  return Object.hasOwn(mensagens, valor)
}
