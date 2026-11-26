import { z } from 'zod'
import { dominioDoLink, ehLinkDeRastreio } from '../nucleo/link.ts'

/**
 * Modelos dos e-mails da fila (`private.email_saida`; migrações resgate_confirmado, lgpd_gestao e regulamento_vs3) e o
 * da exclusão LGPD, que o serviço envia direto. Recebem só os `dados` da fila (protocolo, nome e modelo do brinde, faixa e prazo;
 * na LGPD, o protocolo e a data: nada de dado pessoal) e devolvem o assunto, o texto puro e o HTML. Regras: assunto
 * fixo (nada da fila vai a cabeçalho); todo valor da fila passa por {@link limparTexto} e, no HTML, por
 * {@link escaparHtml}; nenhum link (nem de login: o participante entra pelo site, como sempre), exceto o da página de
 * rastreio da transportadora no `brinde_enviado` (S-16), que a logística informa e o banco confere; o aviso de que é
 * automático. A campanha com o nome do site (`components/site/conteudo.ts`).
 */

export const CAMPANHA = 'Baly Energia Boa Sempre Volta'
export const RODAPE = 'Baly Energia Boa Sempre Volta · Bebidas Grassi do Brasil Ltda. · CNPJ 01.731.172/0001-06'
export const ASSUNTO_DO_RESGATE = `Resgate confirmado · ${CAMPANHA}`
/** S-10: textos novos, para aprovação do responsável no PR. */
export const ASSUNTO_DO_LGPD_LIBERADO = `Seus dados estão prontos · ${CAMPANHA}`
export const ASSUNTO_DO_LGPD_RESPONDIDO = `Resposta ao seu pedido · ${CAMPANHA}`
export const ASSUNTO_DA_EXCLUSAO = `Seus dados foram excluídos · ${CAMPANHA}`
/** S-12 (regulamento vs3, 9.11): texto novo, para aprovação do responsável no PR. */
export const ASSUNTO_DO_BRINDE_NAO_ENTREGUE = `Brinde não entregue · ${CAMPANHA}`
/** S-16 (link de rastreio): textos novos, para aprovação do responsável no PR. */
export const ASSUNTO_DO_BRINDE_ENVIADO = `Seu brinde foi enviado · ${CAMPANHA}`
export const ASSUNTO_DO_RASTREIO_ATUALIZADO = `Rastreio do seu brinde atualizado · ${CAMPANHA}`
/** S-22 (envio por pessoa): texto novo, para aprovação do responsável no PR. */
export const ASSUNTO_DOS_BRINDES_ENVIADOS = `Seus brindes foram enviados · ${CAMPANHA}`

/**
 * Os modelos da fila (`private.email_saida.modelo`), os mesmos que o CHECK do banco aceita. S-12: o banco não enfileira
 * mais o `resgate_confirmado` (saiu a confirmação do resgate); o modelo fica para esvaziar o que já estava na fila.
 */
export const MODELOS_DE_EMAIL = [
  'resgate_confirmado',
  'lgpd_liberado',
  'lgpd_respondido',
  'brinde_nao_entregue',
  'brinde_enviado',
] as const
export type ModeloDeEmail = (typeof MODELOS_DE_EMAIL)[number]

export interface ConteudoDoEmail {
  readonly assunto: string
  readonly texto: string
  readonly html: string
}

const PROTOCOLO = /^BALY-2026-\d{6,12}$/

/** A mesma forma que o CHECK do banco confere (`private.email_saida_dados_validos`), aqui de novo. */
export const dadosDoResgateConfirmado = z.strictObject({
  brindes: z
    .array(
      z.strictObject({
        protocolo: z.string().regex(PROTOCOLO),
        nome: z.string().min(1).max(200),
        modelo: z.string().min(1).max(200),
        faixa_pontos: z.int().positive(),
        prazo_postagem_ate: z.string().refine((valor) => Number.isFinite(Date.parse(valor))),
      }),
    )
    .min(1)
    .max(50),
})

/** Sem caractere de controle (C0, DEL, C1) nem separador de linha Unicode: vira espaço; espaços repetidos saem. */
export function limparTexto(texto: string): string {
  return texto
    .replace(/[\p{Cc}\u2028\u2029]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const ENTIDADES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

/** Escapa para conteúdo e atributo HTML (os cinco caracteres com significado), depois de {@link limparTexto}. */
export function escaparHtml(texto: string): string {
  return limparTexto(texto).replace(/[&<>"']/g, (c) => ENTIDADES[c] ?? '')
}

const DATA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})

/** Data do prazo no fuso de Brasília (dd/mm/aaaa), como o site mostra. */
export function formatarData(iso: string): string {
  return DATA.format(new Date(iso))
}

type Brinde = z.output<typeof dadosDoResgateConfirmado>['brindes'][number]

function linhasDeTexto(b: Brinde): string[] {
  return [
    `- ${limparTexto(b.nome)} (${limparTexto(b.modelo)}), faixa de ${String(b.faixa_pontos)} pontos`,
    `  Protocolo: ${b.protocolo}`,
    `  Postagem até: ${formatarData(b.prazo_postagem_ate)}`,
  ]
}

function itemHtml(b: Brinde): string {
  return [
    '<li style="margin:0 0 12px">',
    `<strong>${escaparHtml(b.nome)}</strong> (${escaparHtml(b.modelo)}), faixa de ${String(b.faixa_pontos)} pontos<br>`,
    `Protocolo: <strong>${escaparHtml(b.protocolo)}</strong><br>`,
    `Postagem até: ${escaparHtml(formatarData(b.prazo_postagem_ate))}`,
    '</li>',
  ].join('')
}

const AVISO_AUTOMATICO = 'Este é um e-mail automático: não responda, as respostas não são lidas.'
const AVISO_NAO_RECONHECE = 'Se você não confirmou este resgate, entre no site da campanha e fale com o atendimento.'

/**
 * `resgate_confirmado`: os brindes confirmados (um ou mais, quando o participante confirmou vários antes do envio),
 * com o protocolo e o prazo de postagem de cada um. `null` se os dados não tiverem a forma esperada.
 */
export function emailDoResgateConfirmado(dados: unknown): ConteudoDoEmail | null {
  const lido = dadosDoResgateConfirmado.safeParse(dados)
  if (!lido.success) return null
  const { brindes } = lido.data
  const um = brindes.length === 1
  const abertura = um
    ? 'Recebemos a confirmação do resgate do seu brinde. Ele vai para o endereço de entrega que você confirmou na plataforma.'
    : 'Recebemos a confirmação do resgate dos seus brindes. Eles vão para o endereço de entrega que você confirmou na plataforma.'
  const prazo =
    'A postagem acontece até a data indicada (30 dias corridos da confirmação, regulamento 9.2). Para acompanhar, ' +
    'entre no site da campanha e abra o histórico de resgates.'

  const texto = [
    CAMPANHA,
    '',
    'Olá!',
    '',
    abertura,
    '',
    ...brindes.flatMap(linhasDeTexto),
    '',
    prazo,
    '',
    AVISO_AUTOMATICO,
    AVISO_NAO_RECONHECE,
    '',
    RODAPE,
    '',
  ].join('\n')

  const html = [
    '<!doctype html>',
    '<html lang="pt-BR"><head><meta charset="utf-8">',
    `<title>${escaparHtml(ASSUNTO_DO_RESGATE)}</title></head>`,
    '<body style="margin:0;padding:24px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1f1f1f">',
    `<p style="margin:0 0 16px;font-size:18px"><strong>${escaparHtml(CAMPANHA)}</strong></p>`,
    '<p style="margin:0 0 12px">Olá!</p>',
    `<p style="margin:0 0 12px">${escaparHtml(abertura)}</p>`,
    `<ul style="margin:0 0 12px;padding-left:20px">${brindes.map(itemHtml).join('')}</ul>`,
    `<p style="margin:0 0 12px">${escaparHtml(prazo)}</p>`,
    `<p style="margin:0 0 4px;color:#555;font-size:13px">${escaparHtml(AVISO_AUTOMATICO)}</p>`,
    `<p style="margin:0 0 16px;color:#555;font-size:13px">${escaparHtml(AVISO_NAO_RECONHECE)}</p>`,
    `<p style="margin:0;color:#777;font-size:12px">${escaparHtml(RODAPE)}</p>`,
    '</body></html>',
  ].join('\n')

  return { assunto: ASSUNTO_DO_RESGATE, texto, html }
}

// ── LGPD (S-10, migração lgpd_gestao): só o protocolo (e, no liberado, até quando baixar), sem link ─────────────────

const PROTOCOLO_LGPD = /^LGPD-\d{6,12}$/

/** As mesmas formas do CHECK `private.email_saida_dados_validos` para `lgpd_liberado` e `lgpd_respondido`. */
export const dadosDoLgpdLiberado = z.strictObject({
  protocolo: z.string().regex(PROTOCOLO_LGPD),
  disponivel_ate: z.string().refine((valor) => Number.isFinite(Date.parse(valor))),
})
export const dadosDoLgpdRespondido = z.strictObject({ protocolo: z.string().regex(PROTOCOLO_LGPD) })

/** Um e-mail de um parágrafo: a campanha, o texto, o aviso de automático e o rodapé (texto puro e HTML escapado). */
function emailSimples(assunto: string, corpo: string): ConteudoDoEmail {
  const texto = [CAMPANHA, '', limparTexto(corpo), '', AVISO_AUTOMATICO, '', RODAPE, ''].join('\n')
  const html = [
    '<!doctype html>',
    '<html lang="pt-BR"><head><meta charset="utf-8">',
    `<title>${escaparHtml(assunto)}</title></head>`,
    '<body style="margin:0;padding:24px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1f1f1f">',
    `<p style="margin:0 0 16px;font-size:18px"><strong>${escaparHtml(CAMPANHA)}</strong></p>`,
    `<p style="margin:0 0 12px">${escaparHtml(corpo)}</p>`,
    `<p style="margin:0 0 16px;color:#555;font-size:13px">${escaparHtml(AVISO_AUTOMATICO)}</p>`,
    `<p style="margin:0;color:#777;font-size:12px">${escaparHtml(RODAPE)}</p>`,
    '</body></html>',
  ].join('\n')
  return { assunto, texto, html }
}

/** `lgpd_liberado`: a cópia dos dados está pronta para o titular baixar no site, até a data (em Brasília). */
export function emailDoLgpdLiberado(dados: unknown): ConteudoDoEmail | null {
  const lido = dadosDoLgpdLiberado.safeParse(dados)
  if (!lido.success) return null
  const { protocolo, disponivel_ate } = lido.data
  return emailSimples(
    ASSUNTO_DO_LGPD_LIBERADO,
    `A cópia dos seus dados pedida no protocolo ${protocolo} está pronta. Para baixar, entre na sua conta no site da ` +
      `promoção e abra Regulamento > Seus dados. O arquivo fica disponível até ${formatarData(disponivel_ate)}.`,
  )
}

/** `lgpd_respondido`: o pedido de exclusão foi respondido sem atender; o motivo fica no site, não no e-mail. */
export function emailDoLgpdRespondido(dados: unknown): ConteudoDoEmail | null {
  const lido = dadosDoLgpdRespondido.safeParse(dados)
  if (!lido.success) return null
  return emailSimples(
    ASSUNTO_DO_LGPD_RESPONDIDO,
    `Respondemos o seu pedido ${lido.data.protocolo}. Para ver a resposta, entre na sua conta no site da promoção e ` +
      'abra Regulamento > Seus dados.',
  )
}

/**
 * E-mail da exclusão (`admin lgpd excluir`): **não** vai pela fila. O serviço envia direto pelo transporte, antes de
 * trocar o e-mail no Auth: o e-mail do titular fica no Auth, e a troca põe ali o `excluido-<uid>@excluido.invalid` (o
 * `lgpd_login_encerrado` alinha a identidade e os metadados); depois dela, o serviço não tem mais para onde mandar.
 * Só o protocolo. O texto diz o que sai e o que fica, sem prometer mais do que a exclusão faz.
 */
export function emailDaExclusao(protocolo: string): ConteudoDoEmail | null {
  const lido = dadosDoLgpdRespondido.safeParse({ protocolo })
  if (!lido.success) return null
  return emailSimples(
    ASSUNTO_DA_EXCLUSAO,
    `Atendemos o seu pedido ${lido.data.protocolo}: apagamos os seus dados de cadastro (nome, CPF, nascimento, ` +
      'celular, endereço e e-mail) e encerramos o acesso à sua conta. Ficam guardados os cupons enviados, os pontos, ' +
      'o registro dos brindes já entregues e os registros de acesso ao site, pelo tempo previsto no regulamento e na ' +
      'lei.',
  )
}

// ── Brinde não entregue (S-12, migração regulamento_vs3; regulamento 9.11): só o protocolo, sem link ──────────────

/** A mesma forma do CHECK `private.email_saida_dados_validos` para `brinde_nao_entregue`: só o protocolo do brinde. */
export const dadosDoBrindeNaoEntregue = z.strictObject({ protocolo: z.string().regex(PROTOCOLO) })

/**
 * `brinde_nao_entregue` (regulamento 9.11: "A Promotora comunicará o participante sobre o insucesso da entrega pelos
 * canais cadastrados"): as 3 tentativas de entrega terminaram sem sucesso e o brinde não é reenviado. Só o protocolo:
 * nem o nome do brinde, nem o endereço, nem o rastreio.
 */
export function emailDoBrindeNaoEntregue(dados: unknown): ConteudoDoEmail | null {
  const lido = dadosDoBrindeNaoEntregue.safeParse(dados)
  if (!lido.success) return null
  return emailSimples(
    ASSUNTO_DO_BRINDE_NAO_ENTREGUE,
    `Não foi possível entregar o brinde do protocolo ${lido.data.protocolo}: as 3 tentativas de entrega terminaram ` +
      'sem sucesso. Conforme o item 9.5 do regulamento, esgotadas as 3 tentativas, o direito a este brinde se ' +
      'encerra, sem reenvio. Para acompanhar os seus brindes, entre na sua conta no site da promoção.',
  )
}

// ── Brinde enviado (S-16, migração rastreio_link): o código e o link da página de rastreio ─────────────────────────

/** A mesma forma do CHECK `private.email_saida_dados_validos` para `brinde_enviado`. */
export const dadosDoBrindeEnviado = z.strictObject({
  protocolo: z.string().regex(PROTOCOLO),
  nome: z.string().min(1).max(200),
  rastreio: z.string().min(3).max(60),
  link: z.string().refine((link) => ehLinkDeRastreio(link)),
  corrigido: z.boolean(),
  /** S-22: os outros brindes do mesmo envio (o mesmo código), de 1 a 19 (`private.junto_do_envio_valido`). */
  junto: z
    .array(z.strictObject({ protocolo: z.string().regex(PROTOCOLO), nome: z.string().min(1).max(200) }))
    .min(1)
    .max(19)
    .optional(),
})

/**
 * `brinde_enviado`: a logística marcou o brinde como enviado (ou corrigiu o rastreio, `corrigido`), com o código e o
 * link da transportadora. O link é o único do e-mail: o banco e este Zod conferem que é `https://` e sem caractere que
 * quebre o HTML; o domínio vai escrito ao lado, para o participante ver aonde vai.
 */
export function emailDoBrindeEnviado(dados: unknown): ConteudoDoEmail | null {
  const lido = dadosDoBrindeEnviado.safeParse(dados)
  if (!lido.success) return null
  const { protocolo, nome, rastreio, link, corrigido, junto } = lido.data
  // S-22: o envio com vários brindes (um código só) lista todos.
  const brindes = [{ protocolo, nome }, ...(junto ?? [])]
  const varios = brindes.length > 1
  const assunto = corrigido
    ? ASSUNTO_DO_RASTREIO_ATUALIZADO
    : varios
      ? ASSUNTO_DOS_BRINDES_ENVIADOS
      : ASSUNTO_DO_BRINDE_ENVIADO
  const abertura = corrigido
    ? 'O rastreio do seu brinde foi atualizado. Use o código e o link abaixo.'
    : varios
      ? `Seus ${String(brindes.length)} brindes foram enviados juntos, no mesmo pacote, para o endereço de entrega que você confirmou na plataforma.`
      : 'Seu brinde foi enviado para o endereço de entrega que você confirmou na plataforma.'
  const dominio = dominioDoLink(link)
  const site = 'Você também vê o rastreio no site da campanha, em Histórico > Recompensas.'

  const texto = [
    CAMPANHA,
    '',
    'Olá!',
    '',
    abertura,
    '',
    ...(varios
      ? brindes.map((b) => `Brinde: ${limparTexto(b.nome)} · protocolo ${b.protocolo}`)
      : [`Brinde: ${limparTexto(nome)}`, `Protocolo: ${protocolo}`]),
    `Código de rastreio: ${limparTexto(rastreio)}`,
    `Acompanhe a entrega (${dominio}): ${link}`,
    '',
    site,
    '',
    AVISO_AUTOMATICO,
    '',
    RODAPE,
    '',
  ].join('\n')

  const html = [
    '<!doctype html>',
    '<html lang="pt-BR"><head><meta charset="utf-8">',
    `<title>${escaparHtml(assunto)}</title></head>`,
    '<body style="margin:0;padding:24px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1f1f1f">',
    `<p style="margin:0 0 16px;font-size:18px"><strong>${escaparHtml(CAMPANHA)}</strong></p>`,
    '<p style="margin:0 0 12px">Olá!</p>',
    `<p style="margin:0 0 12px">${escaparHtml(abertura)}</p>`,
    '<p style="margin:0 0 12px">',
    ...(varios
      ? brindes.map(
          (b) => `Brinde: <strong>${escaparHtml(b.nome)}</strong> · protocolo ${escaparHtml(b.protocolo)}<br>`,
        )
      : [
          `Brinde: <strong>${escaparHtml(nome)}</strong><br>`,
          `Protocolo: <strong>${escaparHtml(protocolo)}</strong><br>`,
        ]),
    `Código de rastreio: <strong>${escaparHtml(rastreio)}</strong>`,
    '</p>',
    `<p style="margin:0 0 12px"><a href="${escaparHtml(link)}">Acompanhar a entrega</a> (${escaparHtml(dominio)})</p>`,
    `<p style="margin:0 0 12px">${escaparHtml(site)}</p>`,
    `<p style="margin:0 0 16px;color:#555;font-size:13px">${escaparHtml(AVISO_AUTOMATICO)}</p>`,
    `<p style="margin:0;color:#777;font-size:12px">${escaparHtml(RODAPE)}</p>`,
    '</body></html>',
  ].join('\n')

  return { assunto, texto, html }
}

const POR_MODELO: Readonly<Record<ModeloDeEmail, (dados: unknown) => ConteudoDoEmail | null>> = {
  resgate_confirmado: emailDoResgateConfirmado,
  lgpd_liberado: emailDoLgpdLiberado,
  lgpd_respondido: emailDoLgpdRespondido,
  brinde_nao_entregue: emailDoBrindeNaoEntregue,
  brinde_enviado: emailDoBrindeEnviado,
}

function ehModelo(modelo: string): modelo is ModeloDeEmail {
  return Object.hasOwn(POR_MODELO, modelo)
}

/** O conteúdo de um item da fila pelo modelo; `null` com modelo desconhecido ou dados fora da forma. */
export function conteudoDoEmail(modelo: string, dados: unknown): ConteudoDoEmail | null {
  return ehModelo(modelo) ? POR_MODELO[modelo](dados) : null
}
