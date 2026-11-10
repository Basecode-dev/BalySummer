/**
 * Resgate, logística, estoque, catálogo da equipe e prêmios (frente A; S-07; CONTRATO-TELAS P4, L1 a L5, T1, T2,
 * G1 a G8 e U4), de `@baly/core/resgate`. Cada serviço segue o `servico()` do núcleo; as dependências reais vêm de
 * `dependenciasPadrao(env)`. O endereço é cifrado e decifrado só aqui (`endereco.ts`); os esquemas são puros.
 */
import {
  estoqueAjustar,
  estoqueListar,
  estoqueRepor,
  premiosApagar,
  premiosAtivar,
  premiosCriar,
  premiosDesativar,
  premiosEditar,
  produtosAtivar,
  produtosDesativar,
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
import { avancar, cancelar, listar, sinalizar, ver } from './logistica.ts'
import { confirmar } from './confirmar.ts'
import { pedir } from './pedir.ts'

/**
 * `pedir` desligado na S-09 (sempre `resgate_desativado`): os brindes vêm das faixas. `confirmar` (resgate_confirmado,
 * regulamento 8.6.1): o participante confirma o resgate de cada brinde disponível, com a senha e o Turnstile `resgate`.
 */
export const resgate = { pedir, confirmar } as const
export { CONFIRMACOES_POR_HORA } from './confirmar.ts'

/** auditoria_resgates (10/11): a conferência saiu da logística e é do auditor (`conferencia`). */
export const logistica = { listar, ver, avancar, cancelar } as const

export const conferencia = {
  listar: conferenciaListar,
  ver: conferenciaVer,
  confirmar: conferenciaConfirmar,
  devolver: conferenciaDevolver,
  cancelar: conferenciaCancelar,
} as const

/** U4 (gestão). */
export const participante = { sinalizar } as const

export const estoque = { listar: estoqueListar, repor: estoqueRepor, ajustar: estoqueAjustar } as const

/** G1 a G3: o `produtos listar` público continua em `@baly/core/catalogo`. */
export const produtosEquipe = {
  listar: produtosListar,
  pontos: produtosPontos,
  nome: produtosNome,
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
