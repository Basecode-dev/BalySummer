import 'server-only'
import { cache } from 'react'
import { admin, equipe as servicosDaEquipe } from '@baly/core/admin'
import { MOTIVOS_DA_RESPOSTA_LGPD, TEXTOS_DOS_MOTIVOS_LGPD } from '@baly/core/conta'
import { textoDoSinal } from '@baly/core/moderacao'
import type { CodigoSinal } from '@baly/core/moderacao/esquemas'
import { auditoriaListar, painel, resumo } from '@baly/core/painel'
import { conferencia, estoque, logistica, produtosEquipe } from '@baly/core/resgate'
import type { StatusDoResgate } from '@baly/core/resgate/esquemas'
import { equipe, exigirSessao, nucleo, publico } from '@/lib/servicos'
import type { MotivoDaRespostaNaTela } from '@/lib/lgpd/gestao'

/**
 * Leituras da equipe para os Server Components do painel. `cache()` do React: o layout e a página que pedem a mesma
 * leitura na mesma requisição chamam o serviço uma vez só. Erro de sessão (ausente, encerrada, 8 h vencidas, TOTP
 * velho) vira redirecionamento para `/admin/entrar`; qualquer outro erro (inclusive `sem_permissao`) volta para a tela.
 *
 * Leituras auditadas (`moderacao ver`, `logistica ver`, `participantes ver` e `cupom`) **nunca** são pedidas por prefetch: os links que levam a elas
 * usam `prefetch={false}`.
 */

/** `admin eu` (Q6). */
export const lerEu = cache(async () => exigirSessao(await (await equipe()).chamar(servicosDaEquipe.eu, {}), 'equipe'))

/** `moderacao fila` (M1): contagem cega, sem lista de cupons. */
export const lerFila = cache(async () =>
  exigirSessao(await (await equipe()).chamar(nucleo().moderacao.fila, {}), 'equipe'),
)

/** `moderacao ver` (M4 a M8): só com o cupom reservado por esta pessoa. */
export const lerCupom = cache(async (id: number) =>
  exigirSessao(await (await equipe()).chamar(nucleo().moderacao.ver, { id }), 'equipe'),
)

/**
 * S-24: a primeira página da planilha de participantes, **sem busca** (o termo só vai pela Server Action, nunca pela
 * URL; o "Carregar mais" também). Auditor e gestão; o CPF já vem mascarado do núcleo.
 */
export const lerParticipantes = cache(async () =>
  exigirSessao(await (await equipe()).chamar(nucleo().moderacao.participantes.listar, {}), 'equipe'),
)

/** S-27: quantos cadastros com celular ainda não entraram na busca por celular (o quadro da gestão). */
export const lerCelularesPendentes = cache(async () =>
  exigirSessao(await (await equipe()).chamar(nucleo().moderacao.participantes.celularesPendentes, {}), 'equipe'),
)

/** S-24: a pessoa e a primeira página dos cupons dela (leitura auditada: os links para cá usam `prefetch={false}`). */
export const lerParticipante = cache(async (id: string) =>
  exigirSessao(await (await equipe()).chamar(nucleo().moderacao.participantes.ver, { id }), 'equipe'),
)

/** S-24: o cupom em qualquer situação, sem reserva (leitura auditada, uma por render; links com `prefetch={false}`). */
export const lerCupomDaEquipe = cache(async (protocolo: string) =>
  exigirSessao(await (await equipe()).chamar(nucleo().moderacao.participantes.cupom, { protocolo }), 'equipe'),
)

/** O texto do sinal para o auditor (`mensagens.sinais`, com os parâmetros seguros do contrato). */
export function textoDeSinal(codigo: CodigoSinal, params: Readonly<Record<string, unknown>>): string {
  return textoDoSinal(codigo, params)
}

/** `regras` (público): o período de compras, para o aviso do dia da compra na moderação. */
export const lerRegras = cache(async () => {
  const { chamar, leituras } = publico()
  return chamar(leituras.regras, {})
})

/** `estoque listar` (T1, G4): os prêmios (faixas), inclusive os inativos. */
export const lerEstoque = cache(async () => exigirSessao(await (await equipe()).chamar(estoque.listar, {}), 'equipe'))
/** S-13: os modelos de ioiô e o estoque comum das faixas de ioiô. */
export const lerModelos = cache(async () => exigirSessao(await (await equipe()).chamar(estoque.modelos, {}), 'equipe'))
/** S-15: as peças comuns às faixas (o fardo das faixas de 45, 75 e 200). */
export const lerPecas = cache(async () => exigirSessao(await (await equipe()).chamar(estoque.pecas, {}), 'equipe'))
/** S-28: o ritmo das concessões dos últimos 14 dias, por faixa (o "Dura" do Estoque por item). */
export const lerRitmo = cache(async () => exigirSessao(await (await equipe()).chamar(estoque.ritmo, {}), 'equipe'))

export interface FiltroDaLogistica {
  readonly status?: StatusDoResgate
  readonly protocolo?: string
  readonly cursor?: string
}

/** `logistica envios` (L1; S-22: uma linha por envio): sem endereço; nome abreviado. */
export const lerLogistica = cache(async (filtro: FiltroDaLogistica) =>
  exigirSessao(
    await (
      await equipe()
    ).chamar(logistica.envios, {
      ...(filtro.status === undefined ? {} : { status: filtro.status }),
      ...(filtro.protocolo === undefined ? {} : { protocolo: filtro.protocolo }),
      ...(filtro.cursor === undefined ? {} : { cursor: filtro.cursor }),
    }),
    'equipe',
  ),
)

/** `admin impedidos listar` (S-09): só o administrador; CPF sempre mascarado. */
export const lerImpedidos = cache(async (cursor: string | undefined) =>
  exigirSessao(await (await equipe()).chamar(admin.impedidosListar, cursor === undefined ? {} : { cursor }), 'equipe'),
)

/** S-22: os brindes do envio do brinde (sem endereço, sem auditoria de leitura). Só logística. */
export const lerEnvio = cache(async (id: number) =>
  exigirSessao(await (await equipe()).chamar(logistica.envio, { id }), 'equipe'),
)

/** `logistica ver` (L2): endereço, auditado e com teto por hora. Só logística. */
export const lerResgate = cache(async (id: number, cursor: string | undefined) =>
  exigirSessao(
    await (await equipe()).chamar(logistica.ver, { id, ...(cursor === undefined ? {} : { cursor }) }),
    'equipe',
  ),
)

/**
 * auditoria_resgates (10/11): a fila da conferência (auditor, gestão e, desde a S-20, logística), por cursor. S-21: uma
 * linha por pessoa, com os brindes dela em conferência.
 */
export const lerConferencia = cache(async (cursor: string | undefined) =>
  exigirSessao(await (await equipe()).chamar(conferencia.pessoas, cursor === undefined ? {} : { cursor }), 'equipe'),
)

/**
 * O pedido para conferir: leitura auditada, uma por render. S-21: o grupo do brinde (os da pessoa em conferência no
 * mesmo endereço), com um registro de leitura por brinde.
 */
export const lerPedido = cache(async (id: number) =>
  exigirSessao(await (await equipe()).chamar(conferencia.verPessoa, { id }), 'equipe'),
)

/** `admin painel` (D1): só agregados do instantâneo de 60 s (leitura e gestão). Dashboard e contadores do menu. */
export const lerPainel = cache(async () => exigirSessao(await (await equipe()).chamar(painel, {}), 'equipe'))

/**
 * `admin resumo` (tela "Resumo", 12/11): indicadores e séries agregados, sem dado pessoal. Os quatro papéis; a visão
 * (completa ou da logística) quem decide é o banco, pelo papel. Instantâneo de 60 s + cálculo da madrugada.
 */
export const lerResumo = cache(async () => exigirSessao(await (await equipe()).chamar(resumo, {}), 'equipe'))

export interface FiltroDaAuditoria {
  readonly de?: string
  readonly ate?: string
  readonly alertas?: boolean
  readonly cursor?: string
}

/** `auditoria listar` (U1/U2): por período ou só os alertas; sem CPF. Gestão e leitura. */
export const lerAuditoria = cache(async (filtro: FiltroDaAuditoria) =>
  exigirSessao(
    await (
      await equipe()
    ).chamar(auditoriaListar, {
      ...(filtro.de === undefined ? {} : { de: filtro.de }),
      ...(filtro.ate === undefined ? {} : { ate: filtro.ate }),
      ...(filtro.alertas === true ? { alertas: true } : {}),
      ...(filtro.cursor === undefined ? {} : { cursor: filtro.cursor }),
    }),
    'equipe',
  ),
)

/** `admin usuarios` (X1): a equipe, só gestão. */
export const lerUsuarios = cache(async (cursor: string | undefined) =>
  exigirSessao(await (await equipe()).chamar(admin.usuarios, cursor === undefined ? {} : { cursor }), 'equipe'),
)

/** `admin lgpd listar` (W1): sem dado pessoal, só gestão; com os totais dos pendentes (topo e contador do menu). */
export const lerPedidosLgpd = cache(async (cursor: string | undefined) =>
  exigirSessao(await (await equipe()).chamar(admin.lgpdListar, cursor === undefined ? {} : { cursor }), 'equipe'),
)

/**
 * `admin lgpd ver` (S-10): o pedido, o que trava a exclusão (só protocolos e contagens) e as ações que ele aceita;
 * nenhum dado pessoal. Só gestão; cada leitura registra o acesso (por isso o link da lista não faz prefetch).
 */
export const lerPedidoLgpd = cache(async (protocolo: string) =>
  exigirSessao(await (await equipe()).chamar(admin.lgpdVer, { protocolo }), 'equipe'),
)

/** Os motivos da resposta sem atender (lista fixa do núcleo), com o texto que o titular lê. */
export function motivosDaRespostaLgpd(): readonly MotivoDaRespostaNaTela[] {
  return MOTIVOS_DA_RESPOSTA_LGPD.map((codigo) => ({ codigo, texto: TEXTOS_DOS_MOTIVOS_LGPD[codigo] }))
}

/** `produtos listar --equipe` (G1): com ativo e a última mudança de pontos (auditor e gestão). */
export const lerProdutosDaEquipe = cache(async () =>
  exigirSessao(await (await equipe()).chamar(produtosEquipe.listar, {}), 'equipe'),
)
