import { formatarCnpj } from '../nfce/chave.ts'
import type { EstadoPremio, StatusCupom, StatusResgate } from './esquemas.ts'

/**
 * Rótulos e formatos das leituras do participante (CONTRATO-TELAS §1.3; S-05, regras de exibição). Puro: a tela usa
 * os mesmos textos que a CLI. O serviço devolve os códigos (`status`), e o rótulo é só apresentação.
 */

export const ROTULOS_DO_CUPOM: Readonly<Record<StatusCupom, string>> = {
  em_analise: 'Em análise',
  aprovado: 'Aprovado',
  reprovado: 'Reprovado',
  estornado: 'Estornado',
  devolvido: 'Devolvido para correção',
}

/** "Aprovado com correção" quando o auditor corrigiu para menos (`corrigido`). */
export function rotuloDoCupom(status: StatusCupom, corrigido: boolean): string {
  return status === 'aprovado' && corrigido ? 'Aprovado com correção' : ROTULOS_DO_CUPOM[status]
}

/**
 * Para o participante (DECISOES §4, S8; contrato L22): `solicitado` aparece como "Solicitado ✓ · Aprovado em
 * andamento" (a conferência da logística é a passagem para `aprovado`). S-09: o brinde da faixa que espera o
 * endereço pede o cadastro, e `cancelado` não fala de pontos (o brinde não debita), nem do motivo interno. S-12
 * (regulamento vs3): sem confirmação do participante; o brinde espera o endereço e o celular no perfil, e o envio sem
 * sucesso depois das 3 tentativas (9.11) é "Não entregue".
 */
export const ROTULOS_DO_RESGATE: Readonly<Record<StatusResgate, string>> = {
  /** S-12: liberado sozinho para a entrega quando o perfil tiver endereço e celular. */
  disponivel: 'Aguardando endereço e celular',
  aguardando_endereco: 'Cadastre o endereço de entrega no seu perfil',
  solicitado: 'Solicitado ✓ · Aprovado em andamento',
  aprovado: 'Aprovado',
  separado: 'Separado',
  enviado: 'Enviado',
  entregue: 'Entregue',
  nao_entregue: 'Não entregue',
  cancelado: 'Cancelado',
}

export function rotuloDoResgate(status: StatusResgate): string {
  return ROTULOS_DO_RESGATE[status]
}

/**
 * Cada etapa da linha do tempo do resgate, com os nomes do protótipo (`STATUS_R`, l. 772), `cancelado` e, desde a S-12,
 * `nao_entregue` e o `disponivel` como "aguardando endereço e celular".
 */
export const ETAPAS_DO_RESGATE: Readonly<Record<StatusResgate, string>> = {
  disponivel: 'Aguardando endereço e celular',
  aguardando_endereco: 'Aguardando endereço',
  solicitado: 'Solicitado',
  aprovado: 'Aprovado',
  separado: 'Separado',
  enviado: 'Enviado',
  entregue: 'Entregue',
  nao_entregue: 'Não entregue',
  cancelado: 'Cancelado',
}

export function rotuloDaEtapa(status: StatusResgate): string {
  return ETAPAS_DO_RESGATE[status]
}

/** Rótulo do status de um item da atividade da cartela (A7): o do cupom ou o do brinde, pelo tipo. */
export function rotuloDaAtividade(tipo: 'cupom' | 'brinde', status: StatusCupom | StatusResgate): string {
  if (tipo === 'cupom' && Object.hasOwn(ROTULOS_DO_CUPOM, status)) return ROTULOS_DO_CUPOM[status as StatusCupom]
  if (tipo === 'brinde' && Object.hasOwn(ROTULOS_DO_RESGATE, status)) return ROTULOS_DO_RESGATE[status as StatusResgate]
  return status
}

export const ROTULOS_DO_ESTOQUE: Readonly<Record<EstadoPremio, string>> = {
  disponivel: 'Disponível',
  ultimas_unidades: 'Últimas unidades',
  esgotado: 'Esgotado',
}

export function rotuloDoEstoque(estado: EstadoPremio): string {
  return ROTULOS_DO_ESTOQUE[estado]
}

/** `AAMM` da chave → `MM/AAAA` (a chave só traz ano e mês; v2.0 A.2). `null` fora do formato. */
export function emissaoDoAamm(aamm: string): string | null {
  const partes = /^(\d{2})(0[1-9]|1[0-2])$/.exec(aamm)
  return partes === null ? null : `${partes[2] ?? ''}/20${partes[1] ?? ''}`
}

/** A mesma sequência que `private.nome_loja` remove: 11 dígitos de CPF, com ou sem pontuação, isolados. */
const SEQUENCIA_DE_CPF = /(^|[^0-9])[0-9]{3}\.?[0-9]{3}\.?[0-9]{3}-?[0-9]{2}(?![0-9])/g

/**
 * Razão social sem a sequência de CPF (MEI; contrato §4, regra 12). O banco já limpa em `private.nome_loja`; aqui é a
 * segunda barreira, na saída. Só o CPF, ou nada, → `null` (a tela mostra o CNPJ).
 */
export function semCpf(nome: string | null): string | null {
  if (nome === null) return null
  const limpo = nome.replace(SEQUENCIA_DE_CPF, '$1').replace(/\s+/g, ' ').trim()
  return limpo === '' ? null : limpo
}

/** Rótulo de um cupom na atividade (A7): a razão social limpa ou, sem nome conhecido, o CNPJ formatado. */
export function rotuloDaLoja(loja: string | null, cnpj: string): string {
  return semCpf(loja) ?? formatarCnpj(cnpj)
}
