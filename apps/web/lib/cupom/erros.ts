/**
 * Para onde cada recusa do envio leva no assistente (guia do front §6.6, K13): a tela volta ao passo que a pessoa
 * precisa refazer e mostra o texto do contrato. Puro e testável.
 */

export type PassoDoCupom = 'chave' | 'foto' | 'itens' | 'revisao'

/** Recusas que encerram a sessão no cliente (vai para `/entrar`). */
export function ehErroDeSessao(erro: string): boolean {
  return erro === 'nao_autenticado' || erro === 'sessao_encerrada'
}

const DA_CHAVE = new Set([
  'chave_ja_usada',
  'chave_formato',
  'chave_dv',
  'chave_uf',
  'chave_cnpj_dv',
  'chave_modelo',
  'chave_tpemis',
  'chave_numero',
  'chave_fora_periodo',
  'chave_futura',
  'cadastro_encerrado',
  'limite_campanha',
])

const DA_FOTO = new Set([
  'foto_invalida',
  'foto_tipo_invalido',
  'foto_grande',
  'foto_corrompida',
  'upload_expirado',
  'foto_ja_processada',
  'reenvio_mesma_foto',
])

const DOS_ITENS = new Set(['itens_invalidos', 'produto_inativo'])

/** O passo a refazer depois de uma recusa do `cupom enviar`; o resto fica na revisão (tentar de novo, mesmo `idem`). */
export function passoDoErro(erro: string): PassoDoCupom {
  if (DA_CHAVE.has(erro)) return 'chave'
  if (DA_FOTO.has(erro)) return 'foto'
  if (DOS_ITENS.has(erro)) return 'itens'
  return 'revisao'
}
