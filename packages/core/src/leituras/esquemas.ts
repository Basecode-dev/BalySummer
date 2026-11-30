import { z } from 'zod'
import { REGEX_CHAVE } from '../nfce/chave.ts'
import { decodificarCursor } from './cursor.ts'

/**
 * Entrada e saída das leituras do participante (S-05; CONTRATO-TELAS S2 a S4, A4 a A7, P1, H2 a H4, §1.2). Puro (Zod,
 * a regra da chave e o cursor), para a tela usar os mesmos tipos (`@baly/core/leituras/esquemas`).
 *
 * A saída é montada campo a campo e ainda passa por estes esquemas, que descartam o que não é do contrato: score,
 * sinais, página obrigatória, sinalização, endereço ou motivo interno nunca chegam ao participante (§4.4; contrato §4,
 * regra 7). Campo opcional do contrato (`loja?`, `motivo?`…) sai sempre, como `null` quando não há valor.
 */

/** S-14 (25/11): `devolvido` = devolvido pela equipe para o participante corrigir (sem pontos até a correção). */
export const STATUS_DO_CUPOM = ['em_analise', 'aprovado', 'reprovado', 'estornado', 'devolvido'] as const
export type StatusCupom = (typeof STATUS_DO_CUPOM)[number]

/**
 * Estados do banco (DECISOES §4, S8). S-12 (regulamento vs3, 17/11): o brinde é concedido automaticamente; nasce
 * `solicitado` quando o perfil tem endereço e celular, e `disponivel` (agora "aguardando endereço e celular") quando
 * falta um deles, até o perfil ficar completo. `nao_entregue`: 3 tentativas de entrega sem sucesso, sem reenvio
 * (regulamento 9.11; terminal). `aguardando_endereco` é legado (S-09), não é mais gravado.
 */
export const STATUS_DO_RESGATE = [
  'disponivel',
  'aguardando_endereco',
  'solicitado',
  'aprovado',
  'separado',
  'enviado',
  'entregue',
  'nao_entregue',
  'cancelado',
] as const
export type StatusResgate = (typeof STATUS_DO_RESGATE)[number]

export const ESTADOS_DO_PREMIO = ['disponivel', 'ultimas_unidades', 'esgotado'] as const
export type EstadoPremio = (typeof ESTADOS_DO_PREMIO)[number]

export const LIMITE_PADRAO = 20
export const LIMITE_MAXIMO = 200

// ── Entradas ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** Leituras sem parâmetro: qualquer campo (`user_id`, filtro de outro participante…) é `entrada_invalida`. */
export const entradaVazia = z.strictObject({})

const cursor = z
  .string()
  .max(400)
  .transform((texto, ctx) => {
    const posicao = decodificarCursor(texto)
    if (posicao === null) {
      ctx.addIssue({ code: 'custom', message: 'entrada_invalida' })
      return z.NEVER
    }
    return posicao
  })

/** §1.2: `cursor` opaco e `limite` de 1 a 200 (padrão 20). Cursor adulterado → `entrada_invalida`. */
export const entradaLista = z.strictObject({
  cursor: cursor.optional(),
  limite: z.int().min(1).max(LIMITE_MAXIMO).optional(),
})

/** O protocolo do cupom como a tela e o sino mostram: `C-` e até 15 dígitos (cabe num inteiro seguro). */
export const REGEX_PROTOCOLO_DO_CUPOM = /^C-[1-9][0-9]{0,14}$/

/** S-23: a tela do cupom (`cupom ver`), só pelo protocolo `C-<id>`; o serviço recebe o id. */
export const entradaCupomDoParticipante = z.strictObject({
  protocolo: z
    .string()
    .regex(REGEX_PROTOCOLO_DO_CUPOM)
    .transform((protocolo) => Number(protocolo.slice(2))),
})

// ── Saídas ─────────────────────────────────────────────────────────────────────────────────────────────────────────

const ts = z.iso.datetime()
const dia = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const texto = (maximo: number) => z.string().min(1).max(maximo)
const imagemUrl = z.string().nullable()
const statusDoCupom = z.enum(STATUS_DO_CUPOM)
const statusDoResgate = z.enum(STATUS_DO_RESGATE)

/** S3 (`catalogo`): só ativos. `imagem_url` nulo até o upload de imagens (L25). */
export const produtoDoCatalogo = z.object({
  sku: texto(31),
  nome: texto(80),
  embalagem: texto(40),
  pontos: z.int().positive(),
  acelerador: z.boolean(),
  imagem_url: imagemUrl,
  ordem: z.int(),
})
export const saidaCatalogo = z.array(produtoDoCatalogo)

/** S-09: os modelos de documento que a chave aceita (NFC-e 65 e NF-e 55). */
export const MODELOS_DO_DOCUMENTO = ['nfce', 'nfe'] as const

/** Canal de atendimento (`suporte_url`, brindes_especificacao): até 300 caracteres. */
export const CANAL_DE_ATENDIMENTO_MAXIMO = 300

/**
 * O mesmo formato de `private.canal_de_atendimento_valido` (um pouco mais estrito: recusa também espaço Unicode e
 * controle C1): `https://host[:porta][/caminho]` sem usuário nem senha antes do host, ou `mailto:endereco[?assunto]`.
 */
const REGEX_CANAL_DE_ATENDIMENTO =
  /^(?:https:\/\/[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}(?::[0-9]{1,5})?(?:[/?#][^\p{Cc}\s<>"'`]*)?|mailto:[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}(?:\?[^\p{Cc}\s<>"'`]*)?)$/u

/**
 * Canal aceito para o link "Atendimento" (site e app): só `https://` ou `mailto:`, até 300 caracteres. Nada de
 * `javascript:`, `data:`, `http:` ou caminho relativo. Puro: a tela usa o mesmo antes de mostrar o link.
 */
export function canalDeAtendimentoValido(valor: string): boolean {
  if (valor.length === 0 || valor.length > CANAL_DE_ATENDIMENTO_MAXIMO || !REGEX_CANAL_DE_ATENDIMENTO.test(valor)) {
    return false
  }
  if (!URL.canParse(valor)) return false
  const url = new URL(valor)
  return (url.protocol === 'https:' || url.protocol === 'mailto:') && url.username === '' && url.password === ''
}

/**
 * S4 (`regras`): a lista fechada de `regras_publicas()`. `max_pontos_cupom` nulo = sem teto (a frase some). S-09:
 * `cadastro_fim` (instante do fim do cadastro, em UTC; a tela mostra 28/02/2027 23:59 em São Paulo),
 * `max_pontos_cpf` (teto da campanha) e `modelos_aceitos`.
 */
export const saidaRegras = z.object({
  max_pontos_cupom: z.int().positive().nullable(),
  max_cupons_dia: z.int().positive(),
  max_fotos_cupom: z.int().positive(),
  foto_max_bytes: z.int().positive(),
  prazo_analise_h: z.int().positive(),
  compras_inicio: dia,
  compras_fim: dia,
  cadastro_fim: ts,
  max_pontos_cpf: z.int().positive(),
  modelos_aceitos: z.array(z.enum(MODELOS_DO_DOCUMENTO)).min(1),
  idade_minima: z.int().positive(),
  /**
   * Canal de atendimento (https:// ou mailto:), nulo enquanto a Baly não confirmar. Valor fora da regra (o banco já
   * barra; aqui é a segunda barreira) sai como nulo, e o link some: um canal estranho não derruba as regras do site.
   */
  suporte_url: z
    .string()
    .nullable()
    .transform((url) => (url !== null && canalDeAtendimentoValido(url) ? url : null)),
  termos: z.object({ regulamento: texto(40), privacidade: texto(40) }),
})

/**
 * S2 (`premios listar` sem login): as faixas, sem estoque (S-09, D9: o estoque é só controle interno; o brinde
 * devido nunca é recusado nem aparece como "Esgotado").
 */
export const premioPublico = z.object({
  id: z.int().positive(),
  nome: texto(80),
  modelo: texto(80),
  faixa_pontos: z.int().positive(),
  /**
   * O que vem no brinde (texto simples, com quebras de linha; brindes_especificacao). O banco conta até 600 caracteres
   * (pontos de código); aqui, unidades UTF-16 (um emoji conta 2), daí a folga.
   */
  descricao: texto(1200).nullable(),
  /** URL pública da foto (bucket `premios`), montada pelo servidor; nula sem foto. */
  imagem_url: imagemUrl,
})
export const saidaPremiosPublico = z.array(premioPublico)

/** O brinde concedido ao participante numa faixa (S-09): o último, mesmo cancelado. */
export const brindeDaFaixa = z.object({
  /** O id da concessão (o mesmo do histórico de resgates). Nulo só num banco ainda sem a migração resgate_confirmado. */
  id: z.int().positive().nullable(),
  protocolo: texto(40),
  status: statusDoResgate,
  /** S-12: quando o brinde foi liberado para a entrega (perfil com endereço e celular); nulo enquanto `disponivel`. */
  confirmado_em: ts.nullable(),
  /** Postagem até esta data: liberação + 30 dias (regulamento 4.4 e 9.2, vs3); nulo enquanto `disponivel`. */
  prazo_postagem_ate: ts.nullable(),
  /** auditoria_resgates (10/11): o que o auditor pediu para corrigir; nulo se não houve devolução. */
  correcao: z.string().nullable(),
})

/** Uma faixa para quem está logado (S-09): atingida pelo acumulado e o brinde dela, se já concedido. */
export const faixaDoParticipante = premioPublico.extend({
  atingida: z.boolean(),
  brinde: brindeDaFaixa.nullable(),
})

/** P1 (`premios listar` logado, S-09): as faixas, com atingida e o brinde; nunca o estoque. */
export const saidaPremiosLogado = z.array(faixaDoParticipante)

/**
 * A4 a A7 (`cartela`, S-09): acumulado até o teto (os pontos só identificam as faixas; não há débito), os pontos
 * perdidos pelo teto, em análise, as faixas com o brinde de cada uma, a próxima faixa e a atividade recente.
 */
export const saidaCartela = z.object({
  acumulado: z.int().nonnegative(),
  teto: z.int().positive(),
  pontos_perdidos: z.int().nonnegative(),
  em_analise: z.int().nonnegative(),
  faixas: z.array(faixaDoParticipante),
  proxima_faixa: z
    .object({
      id: z.int().positive(),
      nome: texto(80),
      faixa_pontos: z.int().positive(),
      faltam: z.int().positive(),
    })
    .nullable(),
  atividade: z
    .array(
      z.object({
        tipo: z.enum(['cupom', 'brinde']),
        status: z.union([statusDoCupom, statusDoResgate]),
        /** Loja (sem CPF), CNPJ formatado ou nome do brinde. */
        rotulo: texto(200),
        em: ts,
        /** Cupom: o crédito de fato (+N), 0 se reprovado; brinde: 0 (sem débito). */
        pontos: z.int(),
      }),
    )
    .max(5),
})

/** H2 (`historico cupons`, `cupom ver`). */
export const itemHistoricoCupom = z.object({
  id: z.int().positive(),
  protocolo: z.string().regex(/^C-[1-9][0-9]*$/),
  loja: texto(200).nullable(),
  cnpj: z.string().max(18),
  uf: z.string().regex(/^[A-Z]{2}$/),
  emissao: z.string().regex(/^(0[1-9]|1[0-2])\/20[0-9]{2}$/),
  enviado_em: ts,
  status: statusDoCupom,
  pontos: z.int().nonnegative(),
  corrigido: z.boolean(),
  qtd_total: z.int().nonnegative(),
  itens: z.array(
    z.object({
      sku: texto(31),
      nome: texto(80),
      embalagem: texto(40),
      qtd: z.int().positive(),
      qtd_aprovada: z.int().nonnegative().nullable(),
    }),
  ),
  chave: z.string().regex(REGEX_CHAVE),
  motivo: texto(200).nullable(),
  pode_reenviar: z.boolean(),
  prazo_ate: ts.nullable(),
  /** S-14: só no devolvido: o motivo (da lista da equipe), o texto que o participante vê e o prazo (fim do cadastro). */
  devolucao: z.object({ motivo: z.enum(['itens', 'foto', 'outra_nota']), texto: texto(200), ate: ts }).nullable(),
  /** S-14: devolvido e ainda dentro do prazo: "Corrigir cupom". */
  pode_corrigir: z.boolean(),
  /** S-23: recusado, com a tela do cupom no banco: "Ver mais". */
  ver_mais: z.boolean(),
})
export const saidaHistoricoCupons = z.object({
  itens: z.array(itemHistoricoCupom),
  proximo_cursor: z.string().nullable(),
})

/**
 * S-23: a tela do cupom do participante (`cupom ver`), de qualquer cupom dele. A nota (loja sem CPF ou o CNPJ, UF,
 * emissão, série e número), as datas, os pontos (os da tela, declarados, aprovados e creditados), os itens, o motivo que
 * o aviso de recusa já levava (só no recusado), a devolução (S-14) e a foto em uso por uma URL de 60 s (`foto_url`,
 * nula se a assinatura falhar). Nunca: o caminho da foto, sinais, risco, página oficial, quem decidiu nem o motivo
 * interno da equipe.
 */
export const saidaCupomDoParticipante = z.object({
  id: z.int().positive(),
  protocolo: z.string().regex(REGEX_PROTOCOLO_DO_CUPOM),
  status: statusDoCupom,
  loja: texto(200).nullable(),
  cnpj: z.string().max(18),
  uf: z.string().regex(/^[A-Z]{2}$/),
  emissao: z.string().regex(/^(0[1-9]|1[0-2])\/20[0-9]{2}$/),
  serie: z.string().regex(/^[0-9]{3}$/),
  numero: z.string().regex(/^[0-9]{9}$/),
  enviado_em: ts,
  /** Nulo em análise e no devolvido (a devolução de um recusado zera a decisão). */
  decidido_em: ts.nullable(),
  /** Os pontos da tela, pela regra do status (como no histórico). */
  pontos: z.int().nonnegative(),
  pontos_declarados: z.int().nonnegative(),
  pontos_aprovados: z.int().nonnegative().nullable(),
  /** O que entrou na cartela (o teto por CPF pode cortar). */
  pontos_creditados: z.int().nonnegative().nullable(),
  corrigido: z.boolean(),
  itens: z.array(
    z.object({
      sku: texto(31),
      nome: texto(80),
      embalagem: texto(40),
      qtd: z.int().positive(),
      qtd_aprovada: z.int().nonnegative().nullable(),
      /** Os pontos declarados do item (quantidade × pontos do produto no envio). */
      pontos: z.int().nonnegative(),
    }),
  ),
  /** Só no recusado: o texto que o aviso de recusa levava (S-23, decisão 4: nunca o motivo interno). */
  motivo: texto(200).nullable(),
  /** S-14: a devolução para correção, se houve; `ate` só enquanto devolvido. */
  devolucao: z
    .object({
      motivo: z.enum(['itens', 'foto', 'outra_nota']),
      texto: texto(200),
      devolvido_em: ts,
      corrigido_em: ts.nullable(),
      ate: ts.nullable(),
    })
    .nullable(),
  pode_reenviar: z.boolean(),
  pode_corrigir: z.boolean(),
  /**
   * S-26: a correção dos pontos pela equipe depois da aprovação (os itens como estão na foto e os pontos de antes e de
   * depois). Nunca: quem corrigiu nem a justificativa.
   */
  correcao_equipe: z
    .object({
      pontos_antes: z.int().nonnegative(),
      pontos_depois: z.int().nonnegative(),
      em: ts,
      itens: z.array(
        z.object({
          sku: texto(31),
          nome: texto(80),
          embalagem: texto(40),
          qtd: z.int().positive(),
          pontos: z.int().nonnegative(),
        }),
      ),
    })
    .nullable(),
  /** URL de leitura de 60 s da foto em uso (bucket privado); nula sem foto ou se a assinatura falhar. */
  foto_url: z.string().nullable(),
})

/** H4 (`historico resgates`, S-09): os brindes, com a faixa (não é custo) e o prazo; `cancelado` sem o motivo interno. */
export const itemHistoricoResgate = z.object({
  id: z.int().positive(),
  protocolo: texto(40),
  /** `faixa`: brinde automático; `pedido`: resgate antigo (de antes da S-09). */
  origem: z.enum(['faixa', 'pedido']),
  premio: z.object({ nome: texto(80), modelo: texto(80), imagem_url: imagemUrl }),
  faixa_pontos: z.int().positive(),
  em: ts,
  status: statusDoResgate,
  eventos: z.array(z.object({ status: statusDoResgate, em: ts })),
  rastreio: texto(60).nullable(),
  /** S-16: o link da página de rastreio da transportadora (só `https://`); nulo sem link. */
  rastreio_url: z.string().max(300).nullable(),
  cancelado: z.boolean(),
  /** S-12: quando o brinde foi liberado para a entrega; nulo enquanto `disponivel` (e no resgate antigo). */
  confirmado_em: ts.nullable(),
  prazo_postagem_ate: ts.nullable(),
})
export const saidaHistoricoResgates = z.object({
  itens: z.array(itemHistoricoResgate),
  proximo_cursor: z.string().nullable(),
})

export type EntradaLista = z.input<typeof entradaLista>
export type ProdutoDoCatalogo = z.output<typeof produtoDoCatalogo>
export type SaidaRegras = z.output<typeof saidaRegras>
export type PremioPublico = z.output<typeof premioPublico>
export type SaidaPremiosLogado = z.output<typeof saidaPremiosLogado>
export type SaidaCartela = z.output<typeof saidaCartela>
export type FaixaDoParticipante = z.output<typeof faixaDoParticipante>
export type ItemHistoricoCupom = z.output<typeof itemHistoricoCupom>
export type SaidaHistoricoCupons = z.output<typeof saidaHistoricoCupons>
export type EntradaCupomDoParticipante = z.input<typeof entradaCupomDoParticipante>
export type SaidaCupomDoParticipante = z.output<typeof saidaCupomDoParticipante>
export type ItemHistoricoResgate = z.output<typeof itemHistoricoResgate>
export type SaidaHistoricoResgates = z.output<typeof saidaHistoricoResgates>

// `endereco cep` (S-05; CONTRATO-TELAS P3): os esquemas moram em `src/endereco/`.
export { entradaCep, REGEX_CEP, saidaCep, UFS } from '../endereco/esquemas.ts'
export type { EntradaCep, SaidaCep, Uf } from '../endereco/esquemas.ts'
