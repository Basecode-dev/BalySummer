import { z } from 'zod'
import type { Cripto } from '../cripto/index.ts'
import { CAMPANHA } from '../email/modelos.ts'
import { falha, ok } from '../nucleo/erros.ts'
import { servico } from '../nucleo/servico.ts'
import { decifrarEndereco } from '../resgate/endereco.ts'
import {
  entradaLgpdBaixar,
  entradaVazia,
  esquemaMotivoDaRespostaLgpd,
  saidaLgpdPedidos,
  STATUS_LGPD,
  TIPOS_LGPD,
} from './esquemas.ts'
import type { SaidaPedidoLgpdDoTitular } from './esquemas.ts'
import { prazoDoPedidoLgpd } from './prazos.ts'
import { reautenticar } from './reautenticacao.ts'

/**
 * Os pedidos LGPD do titular e a cópia dos próprios dados (S-10, P-298). A gestão libera; o titular entra no site,
 * confirma a senha (com o Turnstile) e baixa por 7 dias. O banco devolve as cifras como estão; este serviço decifra cada
 * campo com a AAD do dono e, se um não abrir, devolve `null` nele e o lista em `sobre.campos_ilegiveis` (o arquivo
 * nunca falha inteiro por um campo). O arquivo não traz os registros de acesso (IP) nem as fotos dos cupons: o titular
 * os pede pelos canais de atendimento (o `sobre` do arquivo diz isso).
 */

/** Os pedidos mais novos do titular, na lista do site. */
export const PEDIDOS_DO_TITULAR = 20

const PEDIDOS_DO_BANCO = z.array(
  z.object({
    protocolo: z.string(),
    tipo: z.enum(TIPOS_LGPD),
    status: z.enum(STATUS_LGPD),
    at: z.string(),
    executado_em: z.string().nullable(),
    disponivel_ate: z.string().nullable(),
    baixado_em: z.string().nullable(),
    resposta_motivo: esquemaMotivoDaRespostaLgpd.nullable(),
  }),
)

/** Acesso liberado e ainda no prazo de 7 dias: o site mostra "Baixar". */
function podeBaixar(p: { tipo: string; status: string; disponivel_ate: string | null }, agora: number): boolean {
  return (
    p.tipo === 'acesso' && p.status === 'executado' && p.disponivel_ate !== null && Date.parse(p.disponivel_ate) > agora
  )
}

/**
 * `conta lgpd-pedidos` (S-10): os 20 pedidos mais novos, lidos com a RLS (`lgpd_requests`, GRANT de coluna), sem nada
 * a decifrar. O registro de acesso confere a sessão no banco antes da leitura (o JWT sozinho não basta). Filtrado pelo
 * dono: a política também abre a tabela inteira para a gestão, e "Seus dados" é só do próprio titular.
 */
export const lgpdPedidos = servico({
  nome: 'conta.lgpdPedidos',
  entrada: entradaVazia,
  saida: saidaLgpdPedidos,
  registrarAcesso: 'conta.lgpdPedidos',
  executar: async (_dados, ajuda) => {
    const lidos = await ajuda
      .dbUsuario()
      .from('lgpd_requests')
      .select('protocolo, tipo, status, at, executado_em, disponivel_ate, baixado_em, resposta_motivo')
      .eq('user_id', ajuda.sessao.user_id)
      .order('id', { ascending: false })
      .limit(PEDIDOS_DO_TITULAR)
    if (lidos.error !== null) {
      ajuda.registrar(`lgpd_requests: ${typeof lidos.error.code === 'string' ? lidos.error.code : '?'}`)
      return falha('erro_interno')
    }
    const linhas: unknown = lidos.data
    const pedidos = PEDIDOS_DO_BANCO.safeParse(linhas)
    if (!pedidos.success) return falha('erro_interno')
    const agora = Date.now()
    return ok({
      itens: pedidos.data.map((p): SaidaPedidoLgpdDoTitular => ({
        protocolo: p.protocolo,
        tipo: p.tipo,
        status: p.status,
        em: p.at,
        prazo_ate: prazoDoPedidoLgpd(p.at),
        executado_em: p.executado_em,
        disponivel_ate: p.disponivel_ate,
        baixado_em: p.baixado_em,
        resposta_motivo: p.resposta_motivo,
        pode_baixar: podeBaixar(p, agora),
      })),
    })
  },
})

// ── O arquivo do titular ──────────────────────────────────────────────────────────────────────────────────────────

/** Textos do `sobre` do arquivo (S-10; textos novos, para aprovação do responsável no PR). */
export const SOBRE_O_ARQUIVO_LGPD = {
  campanha: CAMPANHA,
  finalidade: 'Participação na promoção, conforme o regulamento (seção 13, política de privacidade).',
  origem:
    'Informados por você no cadastro, nos cupons enviados e na confirmação dos brindes, e gerados pelo uso do site ' +
    '(pontos, avisos e pedidos).',
  observacao:
    'Os registros de acesso ao site (data, hora e IP) são guardados por 6 meses, como exige o Marco Civil da Internet, ' +
    'e as fotos dos cupons enviados ficam guardadas com os cupons; nenhum dos dois faz parte deste arquivo. Você pode ' +
    'pedi-los pelos canais de atendimento da promoção.',
} as const

/** Qualquer campo pode vir nulo (ou faltar): vira `null`. Só valores simples: objeto inesperado não passa. */
const folha = z
  .union([z.string(), z.number(), z.boolean()])
  .nullish()
  .transform((v) => v ?? null)
/** Lista nula ou ausente vira vazia. */
const lista = <T extends z.ZodType>(item: T) =>
  z
    .array(item)
    .nullish()
    .transform((v) => v ?? [])
/** Cifra como o banco guarda: decifrada à parte, com a AAD do dono (qualquer tipo; o que não for texto é ilegível). */
const cifra = z.unknown()
const texto = z.string().nullable()

const CONSENTIMENTO = z.object({ tipo: folha, versao: folha, concedido: folha, em: folha })
const ITEM_DO_CUPOM = z.object({
  sku: folha,
  produto: folha,
  qtd: folha,
  qtd_aprovada: folha,
  pontos_unit: folha,
  pontos: folha,
})
const CUPOM = z.object({
  protocolo: folha,
  chave: folha,
  cnpj: folha,
  uf: folha,
  emissao: folha,
  status: folha,
  pontos_declarados: folha,
  pontos_aprovados: folha,
  pontos_creditados: folha,
  corrigido: folha,
  motivo_reprovacao: folha,
  reenvio_de: folha,
  enviado_em: folha,
  decidido_em: folha,
  itens: lista(ITEM_DO_CUPOM),
})
const PONTO = z.object({ tipo: folha, valor: folha, cupom: folha, resgate: folha, em: folha })
const SALDO = z
  .object({ saldo: folha, acumulado: folha, resgatado: folha })
  .nullish()
  .transform((v) => v ?? null)
const PREMIO = z
  .object({ nome: folha, modelo: folha })
  .nullish()
  .transform((v) => v ?? null)
const EVENTO = z.object({ status: folha, em: folha })
const AVISO = z.object({ tipo: folha, titulo: folha, texto: folha, lida: folha, em: folha, link: folha })
const PEDIDO = z.object({
  protocolo: folha,
  tipo: folha,
  status: folha,
  em: folha,
  executado_em: folha,
  disponivel_ate: folha,
  resposta_motivo: folha,
})

/** Os campos do resgate que vão como estão (sem endereço e celular, que são decifrados). */
const CAMPOS_DO_RESGATE = {
  protocolo: folha,
  origem: folha,
  premio: PREMIO,
  pontos: folha,
  status: folha,
  entrega: folha,
  rastreio: folha,
  rastreio_url: folha,
  confirmado_em: folha,
  prazo_postagem_ate: folha,
  correcao_pedida: folha,
  criado_em: folha,
  atualizado_em: folha,
  eventos: lista(EVENTO),
}

/** `lgpd_meus_dados` (frente B): `{ok, protocolo, gerado_em, dados}` com as cifras como estão. */
const MEUS_DADOS = z.object({
  ok: z.literal(true),
  protocolo: z.string(),
  gerado_em: z.string(),
  dados: z.object({
    perfil: z
      .object({
        nome: folha,
        cpf_enc: cifra,
        nascimento: folha,
        telefone_enc: cifra,
        uf: folha,
        email: folha,
        email_confirmado_em: folha,
        criado_em: folha,
        endereco_enc: cifra,
        endereco_em: folha,
      })
      .nullish()
      .transform((v) => v ?? null),
    consentimentos: lista(CONSENTIMENTO),
    cupons: lista(CUPOM),
    pontos: lista(PONTO),
    saldo: SALDO,
    resgates: lista(z.object({ ...CAMPOS_DO_RESGATE, endereco_enc: cifra, telefone_enc: cifra })),
    avisos: lista(AVISO),
    pedidos_lgpd: lista(PEDIDO),
  }),
})

const ENDERECO = z
  .object({
    cep: z.string(),
    logradouro: z.string(),
    numero: z.string(),
    complemento: texto,
    bairro: z.string(),
    cidade: z.string(),
    uf: z.string(),
    referencia: texto,
  })
  .nullable()

/** Os dados do arquivo: os mesmos do banco, com CPF, celular e endereços decifrados no lugar das cifras. */
export const dadosDoArquivoLgpd = z.object({
  perfil: z
    .object({
      nome: folha,
      cpf: texto,
      nascimento: folha,
      celular: texto,
      uf: folha,
      email: folha,
      email_confirmado_em: folha,
      criado_em: folha,
      endereco: ENDERECO,
      endereco_em: folha,
    })
    .nullable(),
  consentimentos: z.array(CONSENTIMENTO),
  cupons: z.array(CUPOM),
  pontos: z.array(PONTO),
  saldo: SALDO,
  resgates: z.array(
    z.object({
      ...CAMPOS_DO_RESGATE,
      endereco: ENDERECO,
      celular: texto,
    }),
  ),
  avisos: z.array(AVISO),
  pedidos_lgpd: z.array(PEDIDO),
})

export const saidaLgpdBaixar = z.object({
  protocolo: z.string(),
  nome_do_arquivo: z.string().regex(/^dados-LGPD-\d{6,12}\.json$/),
  arquivo: z.object({
    sobre: z.object({
      protocolo: z.string(),
      gerado_em: z.string(),
      campanha: z.string(),
      finalidade: z.string(),
      origem: z.string(),
      observacao: z.string(),
      /** Caminho de cada campo que não decifrou (ex.: `resgates[2].endereco`); o valor dele no arquivo é `null`. */
      campos_ilegiveis: z.array(z.string()),
    }),
    dados: dadosDoArquivoLgpd,
  }),
})
export type SaidaLgpdBaixar = z.output<typeof saidaLgpdBaixar>

/** Decifra tolerante: `null` sem cifra; cifra que não abre (AAD, chave, formato ou tipo) → `null` e o caminho listado. */
function criarDecifrador(cripto: Cripto, uid: string) {
  const ilegiveis: string[] = []
  const abrir = <T>(valor: unknown, caminho: string, decifrar: (cifra: string) => T | null): T | null => {
    if (valor === null || valor === undefined) return null
    let aberto: T | null = null
    if (typeof valor === 'string') {
      try {
        aberto = decifrar(valor)
      } catch {
        aberto = null
      }
    }
    if (aberto === null) ilegiveis.push(caminho)
    return aberto
  }
  return {
    ilegiveis,
    cpf: (valor: unknown, caminho: string) =>
      abrir(valor, caminho, (c) => cripto.decifrar(c, `profiles.cpf_enc:${uid}`)),
    celular: (valor: unknown, caminho: string) =>
      abrir(valor, caminho, (c) => cripto.decifrar(c, `profiles.telefone_enc:${uid}`)),
    endereco: (valor: unknown, caminho: string) => abrir(valor, caminho, (c) => decifrarEndereco(cripto, uid, c)),
  }
}

/**
 * `conta baixar-lgpd` (S-10), na ordem: (1) Turnstile `lgpd_baixar`; (2) a senha de novo, conferida pelo Auth com o
 * e-mail da conta (bloqueio de 5 erros em 15 min); (3) `lgpd_meus_dados`: só o próprio pedido de acesso liberado e no
 * prazo, 5 por dia (`limite_excedido`), grava `baixado_em`; (4) decifra cada campo com a AAD do dono. O arquivo não
 * fica salvo em lugar nenhum: sai só nesta resposta. A senha nunca sai.
 */
export const lgpdBaixar = servico({
  nome: 'conta.lgpdBaixar',
  entrada: entradaLgpdBaixar,
  saida: saidaLgpdBaixar,
  erros: [
    'senha_incorreta',
    'acesso_bloqueado',
    'pedido_lgpd_nao_encontrado',
    'pedido_lgpd_tipo_errado',
    'dados_nao_liberados',
    'download_expirado',
  ],
  turnstile: 'lgpd_baixar',
  semSessao: ['login_check_srv', 'login_fail_srv'],
  registrarAcesso: 'conta.lgpdBaixar',
  executar: async (dados, ajuda) => {
    const reautenticado = await reautenticar(ajuda, dados.senha)
    if (!reautenticado.ok) return reautenticado

    const r = await ajuda.sql.chamar('lgpd_meus_dados', { p_protocolo: dados.protocolo })
    if (!r.ok) return r
    const lido = MEUS_DADOS.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const { protocolo, gerado_em, dados: banco } = lido.data

    const abrir = criarDecifrador(ajuda.cripto(), ajuda.sessao.user_id)
    const perfil =
      banco.perfil === null
        ? null
        : (() => {
            const { cpf_enc, telefone_enc, endereco_enc, ...resto } = banco.perfil
            return {
              nome: resto.nome,
              cpf: abrir.cpf(cpf_enc, 'perfil.cpf'),
              nascimento: resto.nascimento,
              celular: abrir.celular(telefone_enc, 'perfil.celular'),
              uf: resto.uf,
              email: resto.email,
              email_confirmado_em: resto.email_confirmado_em,
              criado_em: resto.criado_em,
              endereco: abrir.endereco(endereco_enc, 'perfil.endereco'),
              endereco_em: resto.endereco_em,
            }
          })()
    const resgates = banco.resgates.map(({ endereco_enc, telefone_enc, ...resto }, i) => ({
      ...resto,
      endereco: abrir.endereco(endereco_enc, `resgates[${String(i)}].endereco`),
      celular: abrir.celular(telefone_enc, `resgates[${String(i)}].celular`),
    }))
    // Só a contagem: o caminho diria que campo da pessoa existe e não abriu.
    if (abrir.ilegiveis.length > 0) ajuda.registrar(`lgpd_campos_ilegiveis ${String(abrir.ilegiveis.length)}`)

    return ok({
      protocolo,
      nome_do_arquivo: `dados-${protocolo}.json`,
      arquivo: {
        sobre: { protocolo, gerado_em, ...SOBRE_O_ARQUIVO_LGPD, campos_ilegiveis: abrir.ilegiveis },
        dados: {
          perfil,
          consentimentos: banco.consentimentos,
          cupons: banco.cupons,
          pontos: banco.pontos,
          saldo: banco.saldo,
          resgates,
          avisos: banco.avisos,
          pedidos_lgpd: banco.pedidos_lgpd,
        },
      },
    })
  },
})
