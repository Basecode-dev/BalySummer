/**
 * Resgate, logística, estoque, catálogo da equipe e prêmios (frente A; S-07; CONTRATO-TELAS P4, L1 a L5, T1, T2,
 * G1 a G8 e U4), de `@baly/core/resgate`. Cada serviço segue o `servico()` do núcleo; as dependências reais vêm de
 * `dependenciasPadrao(env)`. O endereço é cifrado e decifrado só aqui (`endereco.ts`); os esquemas são puros.
 */
import {
  estoqueAjustar,
  estoqueListar,
  estoqueModeloAjustar,
  estoqueModeloCriar,
  estoqueModeloRemover,
  estoqueModeloRepor,
  estoqueModelos,
  estoquePecaAjustar,
  estoquePecaRepor,
  estoquePecas,
  estoqueRepor,
  estoqueRitmo,
  premiosApagar,
  premiosAtivar,
  premiosCriar,
  premiosDesativar,
  premiosEditar,
  produtosAtivar,
  produtosDesativar,
  produtosEditar,
  produtosHistorico,
  produtosListar,
  produtosNome,
  produtosPontos,
} from './catalogo.ts'
import {
  cancelar as conferenciaCancelar,
  confirmar as conferenciaConfirmar,
  devolver as conferenciaDevolver,
  listar as conferenciaListar,
  ver as conferenciaVer,
} from './conferencia.ts'
import { confirmarTodos, devolverTodos, pessoas, verPessoa } from './conferenciaPorPessoa.ts'
import { avancarEnvio, envio, envios } from './envio.ts'
import { avancar, cancelar, corrigirRastreio, listar, naoEntregue, reenviar, sinalizar, ver } from './logistica.ts'
import { pedir } from './pedir.ts'
import { planilha } from './planilha.ts'

export { COLUNAS_DA_PLANILHA } from './planilha.ts'

/**
 * `pedir` desligado na S-09 (sempre `resgate_desativado`): os brindes vêm das faixas. S-12 (regulamento vs3): saiu o
 * `confirmar`; o brinde é concedido e liberado para a entrega sozinho, quando o perfil tem endereço e celular.
 */
export const resgate = { pedir } as const

/**
 * auditoria_resgates (10/11): a conferência saiu da logística e é do auditor (`conferencia`). S-12: os dois desfechos
 * do brinde enviado, `naoEntregue` (9.11) e `reenviar` (9.9).
 */
/** S-16: `corrigirRastreio`, o código e o link do brinde enviado. */
export const logistica = {
  listar,
  ver,
  avancar,
  // S-22: um envio só por pessoa (a lista por envio, o envio de um brinde e o avanço do envio inteiro)
  envios,
  envio,
  avancarEnvio,
  cancelar,
  naoEntregue,
  reenviar,
  corrigirRastreio,
  // S-19 e S-32: a planilha das entregas, com a situação do filtro (CSV)
  planilha,
} as const

export const conferencia = {
  listar: conferenciaListar,
  ver: conferenciaVer,
  confirmar: conferenciaConfirmar,
  devolver: conferenciaDevolver,
  cancelar: conferenciaCancelar,
  // S-21: a conferência por pessoa (o grupo de brindes no mesmo endereço)
  pessoas,
  verPessoa,
  confirmarTodos,
  devolverTodos,
} as const

/** U4 (gestão). */
export const participante = { sinalizar } as const

/** S-13: os modelos de ioiô (estoque comum às faixas de ioiô). */
export const estoque = {
  listar: estoqueListar,
  repor: estoqueRepor,
  ajustar: estoqueAjustar,
  modelos: estoqueModelos,
  modeloCriar: estoqueModeloCriar,
  modeloRemover: estoqueModeloRemover,
  modeloRepor: estoqueModeloRepor,
  modeloAjustar: estoqueModeloAjustar,
  /** S-15: o fardo, peça comum às faixas de 45, 75 e 200. */
  pecas: estoquePecas,
  pecaRepor: estoquePecaRepor,
  pecaAjustar: estoquePecaAjustar,
  /** S-28: o ritmo das concessões dos últimos 14 dias, para a seção Estoque por item. */
  ritmo: estoqueRitmo,
} as const

/** G1 a G3: o `produtos listar` público continua em `@baly/core/catalogo`. */
export const produtosEquipe = {
  listar: produtosListar,
  pontos: produtosPontos,
  nome: produtosNome,
  // S-17: o nome e a embalagem de uma vez
  editar: produtosEditar,
  ativar: produtosAtivar,
  desativar: produtosDesativar,
  historico: produtosHistorico,
} as const

export const premios = {
  criar: premiosCriar,
  editar: premiosEditar,
  ativar: premiosAtivar,
  desativar: premiosDesativar,
  apagar: premiosApagar,
} as const

export * from './esquemas.ts'
export { resumoDoEndereco } from './endereco.ts'

/**
 * Foto do brinde (brindes_especificacao): os três serviços precisam do Storage (URL de upload, tratamento sem
 * decodificar e bucket público), então saem de uma fábrica, como os do cupom.
 */
export {
  criarArmazemDeImagensDoPremio,
  criarServicosDaImagemDoPremio,
  ERROS_DO_PEDIR_IMAGEM,
  ERROS_DO_PROCESSAR_IMAGEM,
  ERROS_DO_REMOVER_IMAGEM,
} from './imagemDoPremio.ts'
export type {
  ArmazemDeImagensDoPremio,
  ArquivosDoBucketDePremios,
  CodigoDoPedirImagem,
  CodigoDoProcessarImagem,
  CodigoDoRemoverImagem,
  DownloadDaImagem,
  ServicosDaImagemDoPremio,
  StorageDosPremios,
} from './imagemDoPremio.ts'
export { BUCKET_PREMIOS, BUCKET_PREMIOS_UPLOAD, urlPublicaDaImagemDoPremio } from '../db/imagensPublicas.ts'
