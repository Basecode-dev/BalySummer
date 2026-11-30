import type { z } from 'zod'
import { paraTs } from '../cupom/sql.ts'
import type { AssinadorDeFotos } from '../moderacao/fotos.ts'
import { REGEX_CAMINHO_DA_FOTO } from '../moderacao/sql.ts'
import { formatarCnpj } from '../nfce/chave.ts'
import { falha, ok } from '../nucleo/erros.ts'
import type { CodigoErro, Resultado } from '../nucleo/erros.ts'
import { servico } from '../nucleo/servico.ts'
import type { AjudaComSessao, Servico } from '../nucleo/servico.ts'
import { entradaCupomDoParticipante, saidaCupomDoParticipante } from './esquemas.ts'
import type { SaidaCupomDoParticipante } from './esquemas.ts'
import { semCpf } from './formatos.ts'
import { FUNCOES_SQL_DAS_LEITURAS, respostaCupomDoDono } from './sql.ts'

/**
 * S-23 (`cupom ver`; a tela aberta pelo "Ver mais" do aviso de recusa e pela linha do Histórico): o cupom do próprio
 * participante, pelo protocolo. O banco (`receipt_for_owner`) confere a sessão, responde igual para o cupom de outro
 * dono e para o inexistente (`cupom_nao_encontrado`) e devolve o caminho da foto em uso só para este serviço, que
 * assina a URL de leitura de 60 s (o mesmo assinador da moderação) e descarta o caminho: ele nunca sai, nem no
 * registro. Assinatura que falha não derruba a tela: `foto_url` nula. Antes do `aplicar` da migração a função não
 * existe, e a resposta também é `cupom_nao_encontrado` (o site pode subir antes).
 */

/** Por participante, por hora: cada abertura assina uma URL da foto (a tela pede uma por exibição). */
export const CUPONS_VISTOS_POR_HORA = 60

export const ERROS_DO_CUPOM_DO_PARTICIPANTE = ['cupom_nao_encontrado'] as const satisfies readonly CodigoErro[]
type CodigoDoCupom = (typeof ERROS_DO_CUPOM_DO_PARTICIPANTE)[number]

type DoBanco = z.output<typeof respostaCupomDoDono>

/** Datas do banco → ISO; `undefined` se alguma não for data (a resposta inteira vira `erro_interno`). */
function datas(c: DoBanco) {
  const enviado_em = paraTs(c.enviado_em)
  const decidido_em = c.decidido_em === null ? null : paraTs(c.decidido_em)
  if (enviado_em === null || (c.decidido_em !== null && decidido_em === null)) return undefined
  const d = c.devolucao
  if (d === null) return { enviado_em, decidido_em, devolucao: null }
  const devolvido_em = paraTs(d.devolvido_em)
  const corrigido_em = d.corrigido_em === null ? null : paraTs(d.corrigido_em)
  // O prazo só vale enquanto devolvido, mesmo que o banco mande outra coisa.
  const ate = c.status === 'devolvido' && d.ate !== null ? paraTs(d.ate) : null
  if (devolvido_em === null || (d.corrigido_em !== null && corrigido_em === null)) return undefined
  if (c.status === 'devolvido' && d.ate !== null && ate === null) return undefined
  return {
    enviado_em,
    decidido_em,
    devolucao: { motivo: d.motivo, texto: d.texto, devolvido_em, corrigido_em, ate },
  }
}

/**
 * S-26: a correção da equipe, campo a campo (sem quem corrigiu nem a justificativa, que o banco já não manda). Nula sem
 * correção, antes do `aplicar` e com uma data que não é data (o serviço então responde `erro_interno`).
 */
function correcaoDaEquipe(c: DoBanco) {
  const x = c.correcao_equipe
  if (x === null || x === undefined) return null
  const em = paraTs(x.em)
  if (em === null) return null
  return {
    pontos_antes: x.pontos_antes,
    pontos_depois: x.pontos_depois,
    em,
    itens: x.itens.map(({ sku, nome, embalagem, qtd, pontos }) => ({ sku, nome, embalagem, qtd, pontos })),
  }
}

/**
 * A URL da foto em uso, ou nula. Só assina o caminho no formato do envio (`{uid}/{uuid}.jpg`) e da própria conta: um
 * caminho de outra conta ou de outro formato não é assinado. Nada do caminho vai ao registro.
 */
async function urlDaFoto(fotos: AssinadorDeFotos, ajuda: AjudaComSessao, caminho: string | null) {
  if (caminho === null) return null
  const daConta = caminho.startsWith(`${ajuda.sessao.user_id.toLowerCase()}/`)
  if (!daConta || !REGEX_CAMINHO_DA_FOTO.test(caminho)) {
    ajuda.registrar('caminho da foto fora do formato ou de outra conta')
    return null
  }
  const assinada = await fotos.urlDeLeitura(caminho)
  if (assinada.ok) return assinada.url
  ajuda.registrar(`foto ${assinada.motivo} no Storage`)
  return null
}

export function criarCupomDoParticipante(fotos: AssinadorDeFotos): Servico<SaidaCupomDoParticipante, CodigoDoCupom> {
  return servico({
    nome: 'leituras.cupom',
    entrada: entradaCupomDoParticipante,
    saida: saidaCupomDoParticipante,
    erros: ERROS_DO_CUPOM_DO_PARTICIPANTE,
    limite: (_dados, { sessao }) => [
      { uso: 'cupom_ver', valor: sessao.user_id, maximo: CUPONS_VISTOS_POR_HORA, janela_s: 3600 },
    ],
    registrarAcesso: 'leituras.cupom',
    executar: async ({ protocolo: id }, ajuda): Promise<Resultado<SaidaCupomDoParticipante, CodigoErro>> => {
      const r = await ajuda.sql.chamar(
        FUNCOES_SQL_DAS_LEITURAS.cupom,
        { p_id: id },
        { seAusente: 'cupom_nao_encontrado' },
      )
      if (!r.ok) return r
      const lido = respostaCupomDoDono.safeParse(r.dados)
      if (!lido.success) return falha('erro_interno')
      const c = lido.data
      const quando = datas(c)
      if (c.id !== id || c.protocolo !== `C-${String(id)}` || quando === undefined) return falha('erro_interno')
      if (c.correcao_equipe !== null && c.correcao_equipe !== undefined && correcaoDaEquipe(c) === null)
        return falha('erro_interno')
      const reprovado = c.status === 'reprovado'
      return ok<SaidaCupomDoParticipante>({
        id: c.id,
        protocolo: c.protocolo,
        status: c.status,
        loja: semCpf(c.loja),
        cnpj: formatarCnpj(c.cnpj),
        uf: c.uf,
        emissao: c.emissao,
        serie: c.serie,
        numero: c.numero,
        enviado_em: quando.enviado_em,
        decidido_em: quando.decidido_em,
        pontos: c.pontos,
        pontos_declarados: c.pontos_declarados,
        pontos_aprovados: c.pontos_aprovados,
        pontos_creditados: c.pontos_creditados,
        corrigido: c.corrigido,
        itens: c.itens.map(({ sku, nome, embalagem, qtd, qtd_aprovada, pontos }) => ({
          sku,
          nome,
          embalagem,
          qtd,
          qtd_aprovada,
          pontos,
        })),
        // Motivo e "Enviar nova foto" só no recusado; "Corrigir" só no devolvido, mesmo que o banco mande outra coisa.
        motivo: reprovado ? c.motivo : null,
        devolucao: quando.devolucao,
        pode_reenviar: reprovado && c.pode_reenviar,
        pode_corrigir: c.status === 'devolvido' && c.pode_corrigir,
        correcao_equipe: correcaoDaEquipe(c),
        foto_url: await urlDaFoto(fotos, ajuda, c.foto_caminho),
      })
    },
  })
}
