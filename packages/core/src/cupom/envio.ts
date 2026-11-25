import { normalizarChave, REGEX_CHAVE } from '../nfce/chave.ts'
import { falha, ok } from '../nucleo/erros.ts'
import type { CodigoErro, Resultado } from '../nucleo/erros.ts'
import { servico } from '../nucleo/servico.ts'
import type { ResultadoSql } from '../nucleo/servico.ts'
import { ERROS_DA_CHAVE } from './checarChave.ts'
import { entradaCorrigirCupom, entradaEnviarCupom, entradaReenviarCupom, saidaEnvio } from './esquemas.ts'
import type { SaidaEnvio } from './esquemas.ts'
import { FUNCOES_SQL_DO_CUPOM, paraTs, respostaEnvio } from './sql.ts'

/**
 * K13. O participante recebe `conta_restrita` para conta bloqueada (e nunca `conta_sinalizada`, §4.5). S-09:
 * `cadastro_encerrado` depois do fim do cadastro (12.6) e `limite_campanha` com 200 pontos aprovados (6.6).
 */
export const ERROS_DO_ENVIO = [
  'limite_diario',
  'chave_ja_usada',
  'foto_invalida',
  'itens_invalidos',
  'produto_inativo',
  'conta_restrita',
  'cadastro_encerrado',
  'limite_campanha',
  ...ERROS_DA_CHAVE,
] as const satisfies readonly CodigoErro[]

/** K6. */
export const ERROS_DO_REENVIO = [
  'reenvio_nao_permitido',
  'reenvio_mesma_foto',
  'limite_diario',
  'foto_invalida',
  'cupom_nao_encontrado',
  'conta_restrita',
] as const satisfies readonly CodigoErro[]

/** S-14: a correção do cupom devolvido. */
export const ERROS_DA_CORRECAO = [
  'correcao_nao_permitida',
  'cupom_nao_encontrado',
  'foto_invalida',
  'itens_invalidos',
  'produto_inativo',
  'conta_restrita',
  'cadastro_encerrado',
] as const satisfies readonly CodigoErro[]

/**
 * O cupom gravado → K14. Pontos e prazo vêm do banco (pontos lidos uma vez dos produtos, ou copiados do original no
 * reenvio); score, sinais, sinalização e página obrigatória ficam de fora mesmo se vierem (§4.4).
 */
function cupomRecebido(resultado: ResultadoSql): Resultado<SaidaEnvio, CodigoErro> {
  if (!resultado.ok) return resultado
  const lido = respostaEnvio.safeParse(resultado.dados)
  if (!lido.success) return falha('erro_interno')
  const { id, pontos, prazo_ate } = lido.data
  const prazo = paraTs(prazo_ate)
  if (prazo === null) return falha('erro_interno')
  return ok<SaidaEnvio>({ id, protocolo: `C-${String(id)}`, pontos, status: 'em_analise', prazo_ate: prazo })
}

/**
 * `cupom enviar` (K13; S-04): chave, fotos (os `foto_id` processados), itens (SKU e quantidade) e `idem`. Sem
 * Turnstile (ele vai só no `cupom url`): vale a posse das fotos processadas e os limites no banco. A `submit_receipt`
 * confere a sessão, o limite diário (`max_cupons_dia`) sob trava, o fim do cadastro e o teto de 200 pontos (S-09), a
 * chave, as fotos do dono, lê os pontos uma vez e calcula sinais, score e página obrigatória. O mesmo `idem` devolve o
 * mesmo cupom (L07).
 */
export const enviarCupom = servico({
  nome: 'cupom.enviar',
  entrada: entradaEnviarCupom,
  saida: saidaEnvio,
  erros: ERROS_DO_ENVIO,
  registrarAcesso: 'cupom.enviar',
  executar: async ({ chave, fotos, itens, idem }, { sql }) => {
    const normalizada = normalizarChave(chave)
    if (!REGEX_CHAVE.test(normalizada)) return falha('chave_formato')
    return cupomRecebido(
      await sql.chamar(FUNCOES_SQL_DO_CUPOM.enviar, {
        p_access_key: normalizada,
        p_items: itens.map(({ sku, qtd }) => ({ sku, qtd })),
        p_foto_ids: fotos,
        p_idem: idem,
      }),
    )
  },
})

/**
 * `cupom reenviar` (K6; S-04; DECISOES §4, S5): pelo protocolo (a chave nunca vai na URL), só com foto nova. Chave,
 * itens e pontos são copiados do primeiro envio pelo banco; aqui eles nem existem na entrada. O banco confere o dono
 * (`cupom_nao_encontrado`, igual a inexistente), o motivo com reenvio, o reenvio único, a mesma foto pelo SHA-256 do
 * original e o limite diário (`max_cupons_dia`).
 */
export const reenviarCupom = servico({
  nome: 'cupom.reenviar',
  entrada: entradaReenviarCupom,
  saida: saidaEnvio,
  erros: ERROS_DO_REENVIO,
  registrarAcesso: 'cupom.reenviar',
  executar: async ({ protocolo, fotos, idem }, { sql }) =>
    cupomRecebido(
      await sql.chamar(FUNCOES_SQL_DO_CUPOM.reenviar, { p_receipt_id: protocolo, p_foto_ids: fotos, p_idem: idem }),
    ),
})

/**
 * `cupom corrigir` (S-14, 25/11): o cupom que a equipe devolveu para correção, pelo protocolo (a chave nunca vai na
 * URL), com os itens e, se quiser, uma foto nova. O banco confere o dono (`cupom_nao_encontrado`, igual a
 * inexistente), que o cupom está devolvido (`correcao_nao_permitida`), o fim do cadastro, os itens e a foto como no
 * envio; refaz os pontos pelo catálogo e devolve o cupom à fila com a data do envio original. Não conta no limite
 * diário. O mesmo `idem` devolve a mesma correção.
 */
export const corrigirCupom = servico({
  nome: 'cupom.corrigir',
  entrada: entradaCorrigirCupom,
  saida: saidaEnvio,
  erros: ERROS_DA_CORRECAO,
  registrarAcesso: 'cupom.corrigir',
  executar: async ({ protocolo, itens, fotos, idem }, { sql }) =>
    cupomRecebido(
      await sql.chamar(FUNCOES_SQL_DO_CUPOM.corrigir, {
        p_id: protocolo,
        p_items: itens.map(({ sku, qtd }) => ({ sku, qtd })),
        p_foto_ids: fotos,
        p_idem: idem,
      }),
    ),
})
