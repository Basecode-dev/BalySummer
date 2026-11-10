import type { Cripto } from '../cripto/index.ts'
import { BUCKET_FOTOS } from '../cupom/armazem.ts'
import { mascararCpf, nomeAbreviado } from '../cripto/mascaras.ts'
import { decomporChave } from '../nfce/chave.ts'
import { falha, ok } from '../nucleo/erros.ts'
import type { CodigoErro } from '../nucleo/erros.ts'
import { servico } from '../nucleo/servico.ts'
import type { Servico } from '../nucleo/servico.ts'
import {
  entradaFicha,
  entradaFoto,
  entradaVer,
  LIMITE_PADRAO_DA_FICHA,
  protocoloDoCupom,
  saidaFicha,
  saidaFoto,
  saidaVer,
} from './esquemas.ts'
import type { SaidaFicha, SaidaFoto, SaidaVer } from './esquemas.ts'
import { VALIDADE_DA_URL_DA_FOTO_S } from './fotos.ts'
import type { AssinadorDeFotos } from './fotos.ts'
import {
  ATOR_DA_MODERACAO,
  FUNCOES_SQL_DA_MODERACAO as F,
  REGEX_CAMINHO_DA_FOTO,
  respostaFicha,
  respostaFoto,
  respostaFotoVista,
  respostaVer,
} from './sql.ts'
import { ehSinal, gravidadeDoSinal, parametrosSeguros } from './textos.ts'

/**
 * O cupom reservado (M4 a M8), a foto (M5) e a ficha do participante (M16). Tudo só com a reserva vigente do auditor,
 * conferida no banco. O que é pessoal sai mascarado daqui: o banco devolve o `cpf_enc` só ao serviço, que decifra,
 * mascara e descarta. Nunca saem `*_enc`, caminho da foto, `qr_url`, endereço, aparelho nem IP; e-mail e celular, só
 * do dono do cupom e só na ficha (ficha_contato, 10/11: para a equipe falar com a pessoa).
 */

const PAPEIS = ['auditor'] as const
const COM_ATOR = { ator: ATOR_DA_MODERACAO } as const

export const ERROS_DO_VER = [
  'reserva_expirada',
  'conflito_interesse',
  'cupom_ja_decidido',
  'cupom_nao_encontrado',
] as const satisfies readonly CodigoErro[]
// `cupom_ja_decidido`: o banco recusa a foto e a ficha de cupom já decidido (P-091; contrato v1.5, M5 e M16).
// `foto_indisponivel` (P-171): o arquivo não está no Storage; Storage fora continua `servico_pausado`.
export const ERROS_DA_FOTO = [
  'reserva_expirada',
  'conflito_interesse',
  'cupom_nao_encontrado',
  'cupom_ja_decidido',
  'foto_indisponivel',
] as const satisfies readonly CodigoErro[]
export const ERROS_DA_FICHA = [
  'reserva_expirada',
  'cupom_nao_encontrado',
  'conflito_interesse',
  'cupom_ja_decidido',
] as const satisfies readonly CodigoErro[]

const CPF_OCULTO = '***.***.***-**'

/**
 * O CPF só existe aqui, decifrado com o AAD da linha (`profiles.cpf_enc:<id>`), e só sai mascarado. Cifra que não
 * abre (AAD de outra linha, valor corrompido) sai oculta e fica registrada, sem derrubar a análise do cupom (como o
 * endereço na logística).
 */
function cpfMascarado(
  ajuda: { cripto(): Cripto; registrar(detalhe: string): void },
  participante: { id: string; cpf_enc: string | null },
): string {
  if (participante.cpf_enc === null) return CPF_OCULTO
  let cpf: string
  try {
    cpf = ajuda.cripto().decifrar(participante.cpf_enc, `profiles.cpf_enc:${participante.id}`)
  } catch {
    ajuda.registrar('cpf_enc_nao_abre')
    return CPF_OCULTO
  }
  return mascararCpf(cpf)
}

/** Mesmo formato do CHECK de `consulta_uf`; outro endereço (http, javascript:…) não chega à tela. */
const URL_DA_PAGINA = /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/[^\s]*)?$/

function urlDaPagina(url: string | null | undefined): string | null {
  return typeof url === 'string' && url.length <= 300 && URL_DA_PAGINA.test(url) && URL.canParse(url) ? url : null
}

/** Razão social de MEI traz o CPF do dono: a loja nunca sai com uma sequência de CPF (contrato §4, regra 12). */
function semCpf(texto: string | null | undefined): string | null {
  if (typeof texto !== 'string') return null
  const limpo = texto
    .replace(/\d{3}\.?\d{3}\.?\d{3}-?\d{2}/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
  return limpo === '' ? null : limpo
}

/** M4, M6, M7 e M8. Emissão, CNPJ e UF da loja saem da própria chave (S-03). */
export const ver = servico({
  nome: 'moderacao.ver',
  entrada: entradaVer,
  saida: saidaVer,
  erros: ERROS_DO_VER,
  papeis: PAPEIS,
  registrarAcesso: 'moderacao.ver',
  executar: async ({ id }, ajuda) => {
    const r = await ajuda.sql.chamar(F.ver, { p_id: id }, COM_ATOR)
    if (!r.ok) return r
    const lido = respostaVer.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const c = lido.data
    const chave = decomporChave(c.chave)
    if (chave === null) return falha('erro_interno')
    const p = c.participante
    return ok<SaidaVer>({
      id: c.id,
      protocolo: protocoloDoCupom(c.id),
      enviado_em: c.enviado_em,
      emissao: chave.emissao,
      chave: c.chave,
      modelo: chave.documento,
      reenvio_de: c.reenvio_de === null || c.reenvio_de === undefined ? null : protocoloDoCupom(c.reenvio_de),
      participante: {
        nome: nomeAbreviado(p.nome ?? ''),
        cpf: cpfMascarado(ajuda, p),
        uf: p.uf ?? null,
        conta_dias: p.conta_dias,
        email_confirmado_dias: p.email_confirmado_dias ?? 0,
        cupons_aprovados: p.cupons_aprovados,
      },
      loja: { cnpj: chave.cnpjFormatado, nome: semCpf(c.loja?.nome), cidade: c.loja?.cidade ?? null, uf: chave.uf },
      risco: c.risco,
      reservado_ate: c.reservado_ate,
      itens: c.itens.map(({ sku, nome, embalagem, qtd, pontos_unit, pontos, acima_limite }) => ({
        sku,
        nome,
        embalagem,
        qtd,
        pontos_unit,
        pontos,
        acima_limite: acima_limite ?? false,
      })),
      pontos_declarados: c.pontos_declarados,
      teto: c.teto ?? null,
      fotos: c.fotos.map(({ foto_id, ordem }) => ({ foto_id: foto_id.toLowerCase(), ordem })),
      sinais: c.sinais.flatMap(({ codigo, peso, params }) =>
        ehSinal(codigo)
          ? [{ codigo, gravidade: gravidadeDoSinal(codigo, peso), params: parametrosSeguros(params) }]
          : [],
      ),
      pagina: { obrigatoria: c.pagina.obrigatoria, url: urlDaPagina(c.pagina.url) },
    })
  },
})

/**
 * M5 (P-171: a vista só depois da URL). 1) O banco confere a reserva e devolve o caminho (`receipt_photo_path`, sem
 * gravar nada); o serviço confere que é o da foto pedida. 2) Assina por 60 s: arquivo ausente do Storage →
 * `foto_indisponivel`; Storage fora → `servico_pausado`; nos dois, a vista **não** é gravada e decidir continua
 * recusado (`foto_nao_vista`). 3) Só então grava a vista (`receipt_photo_view`, que confere tudo de novo); se ela
 * recusar (reserva vencida no meio), a URL não sai. `expira_em` é calculado antes da assinatura: nunca promete mais
 * do que a URL vale.
 */
export function criarFoto(fotos: AssinadorDeFotos): Servico<SaidaFoto, (typeof ERROS_DA_FOTO)[number]> {
  return servico({
    nome: 'moderacao.foto',
    entrada: entradaFoto,
    saida: saidaFoto,
    erros: ERROS_DA_FOTO,
    papeis: PAPEIS,
    registrarAcesso: 'moderacao.foto',
    executar: async ({ id, foto_id }, ajuda) => {
      const args = { p_id: id, p_foto_id: foto_id }
      const r = await ajuda.sql.chamar(F.foto, args, COM_ATOR)
      if (!r.ok) return r
      const lido = respostaFoto.safeParse(r.dados)
      const caminho = lido.success ? lido.data.path : ''
      const doBucket = !lido.success || lido.data.bucket === undefined || lido.data.bucket === BUCKET_FOTOS
      if (!doBucket || REGEX_CAMINHO_DA_FOTO.exec(caminho)?.[1] !== foto_id) {
        ajuda.registrar('caminho da foto fora do formato, de outra foto ou de outro bucket')
        return falha('erro_interno')
      }
      const expira_em = new Date(Date.now() + VALIDADE_DA_URL_DA_FOTO_S * 1000).toISOString()
      const assinada = await fotos.urlDeLeitura(caminho)
      if (!assinada.ok) {
        // Sem caminho nem protocolo no registro: só o motivo (o cupom já está no registro de acesso do auditor).
        ajuda.registrar(`foto ${assinada.motivo} no Storage`)
        return falha(assinada.motivo === 'ausente' ? 'foto_indisponivel' : 'servico_pausado')
      }
      const vista = await ajuda.sql.chamar(F.fotoVista, args, COM_ATOR)
      if (!vista.ok) return vista
      if (!respostaFotoVista.safeParse(vista.dados).success) return falha('erro_interno')
      return ok<SaidaFoto>({ url: assinada.url, expira_em })
    },
  })
}

/**
 * Ficha (ficha_contato, 10/11): o celular do dono do cupom, decifrado com o AAD da linha (`profiles.telefone_enc:<id>`)
 * e formatado, `(11) 98765-4321`. Sem celular, `null` ("Não cadastrado"); cifra que não abre também vira `null` e fica
 * registrada, sem derrubar a ficha.
 */
function celularDaFicha(
  ajuda: { cripto(): Cripto; registrar(detalhe: string): void },
  participante: { id: string; telefone_enc?: string | null | undefined },
): string | null {
  const cifrado = participante.telefone_enc
  if (cifrado === undefined || cifrado === null) return null
  let celular: string
  try {
    celular = ajuda.cripto().decifrar(cifrado, `profiles.telefone_enc:${participante.id}`)
  } catch {
    ajuda.registrar('telefone_enc_nao_abre')
    return null
  }
  const d = celular.replace(/\D/g, '')
  if (!/^\d{11}$/.test(d)) {
    ajuda.registrar('telefone_fora_do_formato')
    return null
  }
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
}

/** Cursor opaco dos cupons da ficha: o id do último cupom da página anterior, em base64url. */
export function cursorDoCupom(id: number): string {
  return Buffer.from(`f${String(id)}`).toString('base64url')
}

function idDoCursor(cursor: string): number | null {
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(cursor)) return null
  const texto = Buffer.from(cursor, 'base64url').toString('utf8')
  if (!/^f[1-9]\d{0,14}$/.test(texto)) return null
  const id = Number(texto.slice(1))
  return Number.isSafeInteger(id) ? id : null
}

/**
 * M16: só com o cupom do protocolo reservado pelo auditor (o que já barra conta própria ou ligada); cada abertura vai
 * para a auditoria no banco; a gestão não abre (papel auditor). Contas ligadas: um salto, por aparelho ou endereço.
 * O e-mail e o celular do dono do cupom saem completos (decisão do responsável, 10/11); das contas ligadas, nunca.
 */
export const ficha = servico({
  nome: 'moderacao.ficha',
  entrada: entradaFicha,
  saida: saidaFicha,
  erros: ERROS_DA_FICHA,
  papeis: PAPEIS,
  registrarAcesso: 'moderacao.ficha',
  executar: async ({ protocolo, cursor, limite }, ajuda) => {
    const antesDe = cursor === undefined ? null : idDoCursor(cursor)
    if (cursor !== undefined && antesDe === null)
      return falha('entrada_invalida', { campos: { cursor: 'entrada_invalida' } })
    const r = await ajuda.sql.chamar(
      F.ficha,
      { p_id: protocolo, p_antes_de: antesDe, p_limite: limite ?? LIMITE_PADRAO_DA_FICHA },
      COM_ATOR,
    )
    if (!r.ok) return r
    const lido = respostaFicha.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const { participante: p, cupons, proximo_antes_de, contas_ligadas } = lido.data
    return ok<SaidaFicha>({
      participante: {
        nome: nomeAbreviado(p.nome ?? ''),
        cpf: cpfMascarado(ajuda, p),
        email: p.email ?? null,
        celular: celularDaFicha(ajuda, p),
        conta_dias: p.conta_dias,
        situacao: p.situacao,
        cupons_aprovados: p.cupons_aprovados,
      },
      cupons: {
        itens: cupons.map(({ id, enviado_em, status, pontos, risco, sinais }) => ({
          protocolo: protocoloDoCupom(id),
          enviado_em,
          status,
          pontos,
          risco,
          sinais: sinais.filter(ehSinal),
        })),
        proximo_cursor: proximo_antes_de === null ? null : cursorDoCupom(proximo_antes_de),
      },
      contas_ligadas: contas_ligadas.map(({ nome, ligacao, situacao, cupons_aprovados }) => ({
        nome: nomeAbreviado(nome ?? ''),
        ligacao,
        situacao,
        cupons_aprovados,
      })),
    })
  },
})
