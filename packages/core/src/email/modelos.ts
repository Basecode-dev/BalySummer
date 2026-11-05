import { z } from 'zod'

/**
 * Modelos dos e-mails da fila (`private.email_saida`; migração resgate_confirmado). Recebem só os `dados` da fila
 * (protocolo, nome e modelo do brinde, faixa e prazo: nada de dado pessoal) e devolvem o assunto, o texto puro e o
 * HTML. Regras: assunto fixo (nada da fila vai a cabeçalho); todo valor da fila passa por {@link limparTexto} e, no
 * HTML, por {@link escaparHtml}; nenhum link (nem de login: o participante entra pelo site, como sempre); o aviso de
 * que é automático. A campanha com o nome do site (`components/site/conteudo.ts`).
 */

export const CAMPANHA = 'Baly Energia Boa Sempre Volta'
export const RODAPE = 'Baly Energia Boa Sempre Volta · Bebidas Grassi do Brasil Ltda. · CNPJ 01.731.172/0001-06'
export const ASSUNTO_DO_RESGATE = `Resgate confirmado · ${CAMPANHA}`

export const MODELOS_DE_EMAIL = ['resgate_confirmado'] as const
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

/** O conteúdo de um item da fila pelo modelo; `null` com modelo desconhecido ou dados fora da forma. */
export function conteudoDoEmail(modelo: string, dados: unknown): ConteudoDoEmail | null {
  return modelo === 'resgate_confirmado' ? emailDoResgateConfirmado(dados) : null
}
