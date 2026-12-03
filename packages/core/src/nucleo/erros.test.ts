import { describe, expect, test } from 'vitest'
import { CODIGOS_SO_EQUIPE, falha, ok } from './erros.ts'
import type { CodigoErro } from './erros.ts'
import { ehCodigoErro, mensagem, mensagens } from './mensagens.ts'

/**
 * Os 117 códigos do CONTRATO-TELAS §1.3 (11 comuns + 106 por domínio), na ordem das tabelas. `cep_invalido` (código de
 * campo do `endereco cep`) entrou por pedido da frente U ao coordenador em 25/10, `idem_reutilizado` (P-130,
 * `estoque repor` e `premios criar`) pelo coordenador no Dia 6, e a S-09 acrescentou `cadastro_encerrado` e
 * `limite_campanha` (frente R1) e `resgate_desativado`, `faixa_ativa`, `cpf_ja_impedido` e `impedido_nao_encontrado`
 * (frente R2) e `faixa_com_brindes` (faixas-adm), a P-171 `foto_indisponivel` (moderação) e a brindes_especificacao
 * `descricao_invalida` e `canal_invalido`, e a lgpd_gestao (S-10) os 12 do atendimento LGPD, para o §1.3 da próxima
 * versão. A S-12 (regulamento vs3, 17/11) tirou os dois da confirmação do resgate (`resgate_ja_confirmado` e
 * `resgate_indisponivel`), que saiu. A S-13 (estoque por modelo de ioiô, 23/11) acrescentou os 7 dos modelos, e a S-14 (devolver para correção, 25/11)
 * `correcao_nao_permitida` e `devolucao_nao_permitida`, e a S-24 (planilha de participantes, 28/11) os 4 da pessoa e da
 * reavaliação pela gestão. A S-29 (02/12) acrescentou `senha_vazada`.
 */
const DO_CONTRATO = [
  // comuns
  'nao_autenticado',
  'sessao_encerrada',
  'sessao_equipe_expirada',
  'mfa_obrigatorio',
  'sem_permissao',
  'entrada_invalida',
  'captcha_invalido',
  'limite_excedido',
  'servico_pausado',
  'tente_novamente',
  'erro_interno',
  // por domínio
  'nome_invalido',
  'cpf_invalido',
  'nascimento_invalido',
  'menor_de_idade',
  'email_invalido',
  'celular_invalido',
  'senha_fraca',
  'senha_fraca_equipe',
  // S-29 (P-374): a senha que o Auth recusa por aparecer em vazamentos (HIBP)
  'senha_vazada',
  'aceite_obrigatorio',
  'cpf_impedido',
  'codigo_incompleto',
  'codigo_incorreto',
  'codigo_expirado',
  'codigo_invalidado',
  'cadastro_expirado',
  'cadastro_nao_concluido',
  'aguarde_reenvio',
  'limite_reenvios',
  'credenciais_invalidas',
  'acesso_bloqueado',
  'conta_restrita',
  'qr_nao_reconhecido',
  'qr_homologacao',
  'chave_formato',
  'chave_dv',
  'chave_uf',
  'chave_cnpj_dv',
  'chave_numero',
  'chave_tpemis',
  'chave_modelo',
  'chave_fora_periodo',
  'chave_futura',
  'chave_ja_usada',
  'reenvio_nao_permitido',
  'reenvio_mesma_foto',
  'limite_uploads',
  'foto_tipo_invalido',
  'foto_grande',
  'foto_corrompida',
  'upload_expirado',
  'foto_ja_processada',
  'foto_invalida',
  'limite_diario',
  'itens_invalidos',
  'produto_inativo',
  'saldo_insuficiente',
  'esgotado',
  'premio_indisponivel',
  'endereco_incompleto',
  'cep_nao_encontrado',
  'cep_indisponivel',
  'cep_invalido',
  'senha_incorreta',
  'totp_incorreto',
  'fator_ja_cadastrado',
  'convite_invalido',
  'ja_na_equipe',
  'papel_invalido',
  'ultimo_gestor',
  'cpf_ja_na_equipe',
  'convite_nao_pendente',
  'cpf_participante',
  'email_indisponivel',
  'proprio_papel',
  'fila_vazia',
  'cupom_nao_encontrado',
  'cupom_ja_decidido',
  'reservado_por_outro',
  'reserva_expirada',
  'reserva_ativa',
  'conflito_interesse',
  'motivo_obrigatorio',
  'foto_nao_vista',
  'teto_decisoes',
  'pagina_pendente',
  'correcao_invalida',
  'correcao_zera',
  'conta_nao_aprovavel',
  'conta_impedida',
  'resgate_nao_encontrado',
  'resgate_fora_de_conferencia',
  'resgate_em_conferencia',
  'conta_sinalizada',
  'resgate_final',
  'rastreio_obrigatorio',
  // S-16 (25/11): o link de rastreio
  'link_de_rastreio_obrigatorio',
  'link_de_rastreio_invalido',
  'rastreio_nao_editavel',
  'nao_cancelavel',
  'quantidade_invalida',
  'estoque_abaixo_reservado',
  'sku_inexistente',
  'pontos_invalidos',
  'nome_do_produto_invalido',
  // S-17: a embalagem do produto
  'embalagem_do_produto_invalida',
  'premio_com_resgate',
  // S-11 (revisão de 13/11) e regulamento_vs3 (D30): o pedido mudou depois da abertura de quem confirma
  'resgate_alterado',
  // S-21 (conferencia_por_pessoa): os pedidos do grupo não são do mesmo dono, do mesmo endereço ou da mesma entrega
  'pedidos_nao_agrupados',
  // S-22 (envio_por_pessoa): a situação de um pedido do envio mudou
  'envio_alterado',
  'idem_reutilizado',
  'alerta_nao_encontrado',
  'alerta_proprio',
  'parametro_desconhecido',
  'parametro_so_migracao',
  // R1 (S-09, regulamento oficial): fim do cadastro (12.6) e teto de 200 pontos por CPF (6.6)
  'cadastro_encerrado',
  'limite_campanha',
  // S-09 (frente R2): brindes por faixa e CPFs impedidos
  'resgate_desativado',
  'faixa_ativa',
  'cpf_ja_impedido',
  'impedido_nao_encontrado',
  // faixas-adm (S-09, 04/11): faixas só pelo administrador
  'faixa_com_brindes',
  // S-13 (23/11): estoque por modelo de ioiô
  'estoque_por_modelo',
  'modelo_obrigatorio',
  'modelo_sem_saldo',
  'modelo_nao_encontrado',
  'modelo_existente',
  'modelo_com_saldo',
  'nome_do_modelo_invalido',
  // S-15 (25/11): o fardo, peça comum às faixas
  'peca_nao_encontrada',
  // P-171 (04/11): arquivo da foto ausente do Storage, na moderação
  'foto_indisponivel',
  // brindes_especificacao (04/11): descrição da faixa e canal de atendimento, só o administrador
  'descricao_invalida',
  'canal_invalido',
  // lgpd_gestao (S-10, 12/11): atendimento LGPD pela gestão e cópia dos dados pelo titular
  'pedido_lgpd_nao_encontrado',
  'pedido_lgpd_tipo_errado',
  'pedido_lgpd_nao_pendente',
  'titular_excluido',
  'exclusao_conta_sinalizada',
  'exclusao_conta_bloqueada',
  'acesso_lgpd_pendente',
  'cupom_na_fila',
  'brinde_a_caminho',
  'login_nao_encerrado',
  'dados_nao_liberados',
  'download_expirado',
  // devolver_para_correcao (S-14, 25/11): devolver ao participante e corrigir
  'correcao_nao_permitida',
  'devolucao_nao_permitida',
  // planilha_de_participantes (S-24, 28/11): a pessoa na planilha e a reavaliação pela gestão
  'participante_nao_encontrado',
  'cupom_nao_recusado',
  'cupom_reenviado',
  'chave_em_uso',
  // corrigir_cupom_aprovado (S-26, 30/11): a correção dos pontos do cupom aprovado pela gestão
  'cupom_nao_aprovado',
  'cupom_ja_corrigido',
  'correcao_sem_mudanca',
  'teto_de_pontos',
] as const satisfies readonly CodigoErro[]

/** Códigos que o §4.3 e o §4.5 das DECISOES tiraram do contrato: não podem voltar sem decisão. */
const QUE_SAIRAM = [
  'sem_acesso_painel',
  'pedido_ja_aberto',
  'uf_sem_portal',
  'portal_indisponivel_uf',
  'teto_liberacoes',
  'resgate_retido',
  'notas_pendentes',
  'nota_divergente',
  'reenvio_aumento',
  'ambiente_nao_permitido',
  // S-12 (regulamento vs3): sem a confirmação do resgate pelo participante
  'resgate_ja_confirmado',
  'resgate_indisponivel',
]

describe('códigos de erro e mensagens', () => {
  test('são exatamente os 156 códigos do contrato, cada um com texto', () => {
    expect(DO_CONTRATO).toHaveLength(156)
    expect(new Set(DO_CONTRATO).size).toBe(156)
    expect(Object.keys(mensagens).sort()).toEqual([...DO_CONTRATO].sort())
    for (const codigo of DO_CONTRATO) expect(mensagens[codigo].trim()).not.toBe('')
  })

  test('os códigos que saíram do contrato não existem', () => {
    for (const codigo of QUE_SAIRAM) expect(ehCodigoErro(codigo)).toBe(false)
  })

  test('ehCodigoErro não aceita chaves herdadas do Object', () => {
    for (const nome of ['constructor', 'toString', '__proto__', 'hasOwnProperty'])
      expect(ehCodigoErro(nome)).toBe(false)
  })

  test('textos do contrato, palavra por palavra, nos casos mais usados', () => {
    expect(mensagens.captcha_invalido).toBe('Aguarde a verificação anti-robô.')
    expect(mensagens.conta_restrita).toBe('Não foi possível concluir. Fale com o suporte.')
    // S-29: texto aprovado pelo responsável em 02/12.
    expect(mensagens.senha_vazada).toBe('Essa senha aparece em vazamentos de outros sites. Escolha outra.')
    expect(mensagens.cpf_impedido).toBe('Este CPF não pode participar da campanha, conforme o regulamento.')
    expect(mensagens.cpf_impedido).not.toMatch(/funcion/i)
    expect(mensagens.chave_uf).toBe(mensagens.chave_tpemis)
    expect(mensagens.upload_expirado).toBe('Envie a foto de novo.')
    expect(mensagens.idem_reutilizado).toBe(
      'Este pedido já foi feito com outros dados. Atualize a tela e tente de novo.',
    )
    // P-171: arquivo ausente não é "instabilidade" (servico_pausado): o auditor libera o cupom e avisa.
    expect(mensagens.foto_indisponivel).toBe(
      'A foto deste cupom não está disponível. Libere o cupom e avise a equipe técnica.',
    )
    expect(mensagens.foto_indisponivel).not.toBe(mensagens.servico_pausado)
    // regulamento_vs3 (D30): geral, não só a troca do endereço ou do celular.
    expect(mensagens.resgate_alterado).toBe('O pedido mudou desde a sua última abertura. Abra de novo e confira.')
  })

  test('o texto ao participante nunca revela a sinalização da conta', () => {
    expect(mensagens.conta_restrita).not.toMatch(/sinaliz|bloque/i)
  })

  test('lgpd_gestao: a situação da conta na exclusão é só da equipe; o participante recebe conta_restrita', () => {
    expect(CODIGOS_SO_EQUIPE.has('exclusao_conta_sinalizada')).toBe(true)
    expect(CODIGOS_SO_EQUIPE.has('exclusao_conta_bloqueada')).toBe(true)
    expect(mensagens.exclusao_conta_sinalizada).toMatch(/sinaliz/i)
    expect(mensagens.exclusao_conta_bloqueada).toMatch(/bloquead/i)
    // O titular vê que a cópia ainda não saiu ou venceu, sem detalhe da equipe.
    for (const codigo of ['dados_nao_liberados', 'download_expirado', 'pedido_lgpd_nao_encontrado'] as const) {
      expect(mensagens[codigo]).not.toMatch(/sinaliz|bloque|fraude/i)
    }
  })

  test('mensagem() preenche os parâmetros e some com o ausente sem espaço duplo', () => {
    expect(mensagem('menor_de_idade', { idade: 18 })).toBe('A campanha é para maiores de 18 anos.')
    expect(mensagem('aguarde_reenvio', { s: 42 })).toBe('Reenviar em 42s')
    expect(mensagem('limite_diario')).toBe('Você já enviou cupons hoje. Volte amanhã.')
  })
})

describe('Resultado', () => {
  test('ok e falha no formato do contrato', () => {
    expect(ok({ saldo: 3 })).toEqual({ ok: true, dados: { saldo: 3 } })
    expect(falha('limite_excedido', { aguarde_s: 30 })).toEqual({ ok: false, erro: 'limite_excedido', aguarde_s: 30 })
    expect(falha('entrada_invalida', { campos: { cpf: 'cpf_invalido' } })).toEqual({
      ok: false,
      erro: 'entrada_invalida',
      campos: { cpf: 'cpf_invalido' },
    })
    expect(Object.keys(falha('erro_interno'))).toEqual(['ok', 'erro'])
  })
})
