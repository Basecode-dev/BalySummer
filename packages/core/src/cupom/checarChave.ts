import { decomporChave, normalizarChave, REGEX_CHAVE } from '../nfce/chave.ts'
import { falha, ok } from '../nucleo/erros.ts'
import type { CodigoChave } from '../nucleo/erros.ts'
import { servico } from '../nucleo/servico.ts'
import { entradaChecarChave, saidaChecarChave } from './esquemas.ts'
import type { SaidaChecarChave } from './esquemas.ts'
import { FUNCOES_SQL_DO_CUPOM, respostaChecarChave } from './sql.ts'

/** Os códigos da chave (K5), na ordem das regras da S-03. */
export const ERROS_DA_CHAVE = [
  'chave_formato',
  'chave_dv',
  'chave_uf',
  'chave_cnpj_dv',
  'chave_modelo',
  'chave_tpemis',
  'chave_numero',
  'chave_fora_periodo',
  'chave_futura',
] as const satisfies readonly CodigoChave[]

/**
 * `cupom checar-chave` (K1 a K5): só a chave, de NFC-e (65) ou NF-e (55; S-09). O QR é lido no aparelho (`lerQr`), que
 * manda só a chave extraída; o esquema estrito recusa `qr_texto` sem chamar o banco (S03-V2). Sem Turnstile
 * (DECISOES §2). O banco é a autoridade das regras 1 a 8, do fim do cadastro e do teto de 200 pontos (S-09; recusas
 * devolvidas `cadastro_encerrado` e `limite_campanha`) e grava a tentativa e o limite de 30 por hora; aqui só sai o
 * formato, que nem chega a ele. UF, CNPJ, mês e modelo são lidos da própria chave (a mesma regra do banco); `loja` e
 * `cidade` vêm do banco.
 */
export const checarChave = servico({
  nome: 'cupom.checar_chave',
  entrada: entradaChecarChave,
  saida: saidaChecarChave,
  erros: [...ERROS_DA_CHAVE, 'chave_ja_usada', 'cadastro_encerrado', 'limite_campanha'],
  executar: async ({ chave }, { sql }) => {
    const normalizada = normalizarChave(chave)
    if (!REGEX_CHAVE.test(normalizada)) return falha('chave_formato')

    const conferida = await sql.chamar(FUNCOES_SQL_DO_CUPOM.checarChave, { p_access_key: normalizada })
    if (!conferida.ok) return conferida

    const loja = respostaChecarChave.safeParse(conferida.dados)
    const partes = decomporChave(normalizada)
    // Banco e núcleo aplicam a mesma regra: se discordam, é defeito, não chave válida.
    if (!loja.success || partes === null) return falha('erro_interno')
    return ok<SaidaChecarChave>({
      chave: partes.chave,
      uf: partes.uf,
      cnpj: partes.cnpjFormatado,
      loja: loja.data.loja ?? null,
      cidade: loja.data.cidade ?? null,
      emissao: partes.emissao,
      modelo: partes.modelo,
    })
  },
})
