import { z } from 'zod'
import { falha, ok } from '../nucleo/erros.ts'
import type { CodigoErro } from '../nucleo/erros.ts'
import { faixaDoIp } from '../nucleo/ip.ts'
import { servico } from '../nucleo/servico.ts'
import type { Servico } from '../nucleo/servico.ts'
import { entradaCep, saidaCep, UFS } from './esquemas.ts'
import type { SaidaCep } from './esquemas.ts'

/**
 * `endereco cep` (S-05; CONTRATO-TELAS P3; skill `seguranca-web` §9): preenche o endereço do resgate pelo ViaCEP.
 *
 * - **Host fixo** numa constante; a URL é montada só com os 8 dígitos já validados pelo Zod. Nada de URL, host ou
 *   caminho vem do cliente (SSRF), e o `fetch` recusa redirecionamento (`redirect: 'error'`).
 * - Timeout de 3 s (também na leitura do corpo), só HTTP 200 com `content-type` JSON e corpo lido até 8 KB.
 * - Resposta conferida por Zod (dado não confiável): todo campo é texto de até 120 caracteres (no máximo 20 campos),
 *   `uf` entre as 27 e `cep` igual ao pedido. `erro: true` (ou `"true"`) → `cep_nao_encontrado`; qualquer outra
 *   falha → `cep_indisponivel`, e a tela libera a digitação manual. Campo novo do ViaCEP em texto não derruba a
 *   consulta; campo com outro tipo, sim.
 * - Exige sessão, conferida também no banco (sessão encerrada → `sessao_encerrada`, sem rede); limite pelo
 *   `servico()`: 30 por hora por participante e 60 por minuto por faixa de IP (generoso: CGNAT junta muita gente na
 *   mesma faixa).
 * - Cache curto em memória por CEP (endereço e "não encontrado"; indisponível não fica guardado), criado junto com o
 *   serviço (nada de estado no escopo do módulo). A chave do cache é só o CEP, sem nada da pessoa.
 * - O registro de falha leva só o motivo técnico (`http 500`, `timeout`…): nunca o CEP, a URL nem o usuário.
 */

export const ORIGEM_VIACEP = 'https://viacep.com.br'
export const TEMPO_LIMITE_CEP_MS = 3000
export const LIMITE_DO_CORPO_CEP = 8192
export const VALIDADE_DO_CACHE_CEP_MS = 10 * 60_000
const MAX_ENTRADAS_PADRAO = 1000
/** Confere `p_user_id` + `p_session_id` no banco (`private.sessao_valida`); leitura só do próprio participante. */
export const FUNCAO_DA_SESSAO = 'account_summary'

export const ERROS_DO_CEP = ['cep_nao_encontrado', 'cep_indisponivel'] as const satisfies readonly CodigoErro[]
export type CodigoDoCep = (typeof ERROS_DO_CEP)[number]

export interface ExtrasDoCep {
  /** `fetch` dublado nos testes (sem rede); padrão: o global. */
  readonly fetch?: typeof fetch
  /** Relógio do cache, em ms (padrão: `Date.now`). */
  readonly agora?: () => number
  readonly validade_ms?: number
  readonly max_entradas?: number
}

/** A URL do ViaCEP para um CEP de 8 dígitos (lança para qualquer outra coisa: o Zod já barrou antes). */
export function urlDoViaCep(cep: string): string {
  if (!/^\d{8}$/.test(cep)) throw new Error('cep_fora_do_formato')
  return `${ORIGEM_VIACEP}/ws/${cep}/json/`
}

type Consulta = { readonly tipo: 'endereco'; readonly dados: SaidaCep } | { readonly tipo: 'nao_encontrado' }
interface Indisponivel {
  readonly tipo: 'indisponivel'
  readonly motivo: string
}

const indisponivel = (motivo: string): Indisponivel => ({ tipo: 'indisponivel', motivo })

/** Todo campo da resposta é texto curto (o `erro: true` é conferido antes). */
const camposDoViaCep = z
  .record(z.string().max(40), z.string().max(120))
  .refine((campos) => Object.keys(campos).length <= 20)

const enderecoDoViaCep = z.object({
  cep: z.string().regex(/^\d{5}-?\d{3}$/),
  logradouro: z.string().trim(),
  bairro: z.string().trim(),
  localidade: z.string().trim().min(1),
  uf: z.enum(UFS),
})

function interpretar(cep: string, corpo: unknown): Consulta | Indisponivel {
  if (typeof corpo === 'object' && corpo !== null && !Array.isArray(corpo) && 'erro' in corpo) {
    if (corpo.erro === true || corpo.erro === 'true') return { tipo: 'nao_encontrado' }
  }
  if (!camposDoViaCep.safeParse(corpo).success) return indisponivel('resposta fora do formato')
  const lido = enderecoDoViaCep.safeParse(corpo)
  if (!lido.success) return indisponivel('resposta fora do formato')
  if (lido.data.cep.replace('-', '') !== cep) return indisponivel('cep diferente do pedido')
  const { logradouro, bairro, localidade, uf } = lido.data
  return { tipo: 'endereco', dados: { logradouro, bairro, cidade: localidade, uf } }
}

async function descartarCorpo(resposta: Response): Promise<void> {
  try {
    await resposta.body?.cancel()
  } catch {
    // o corpo já estava fechado
  }
}

/** Lê o corpo até o limite (pelo `content-length` declarado e pelo que chega de fato). `null` = grande demais. */
async function lerCorpo(resposta: Response): Promise<string | null> {
  const declarado = resposta.headers.get('content-length')
  if (declarado !== null && !(Number(declarado) <= LIMITE_DO_CORPO_CEP)) {
    await descartarCorpo(resposta)
    return null
  }
  if (resposta.body === null) return ''
  // O tipo do `fetch` do Node deixa o corpo como `ReadableStream<any>`; o corpo de uma resposta é sempre de bytes.
  const leitor = (resposta.body as ReadableStream<Uint8Array>).getReader()
  const partes: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await leitor.read()
    if (done) break
    total += value.byteLength
    if (total > LIMITE_DO_CORPO_CEP) {
      await leitor.cancel()
      return null
    }
    partes.push(value)
  }
  const bytes = new Uint8Array(total)
  let posicao = 0
  for (const parte of partes) {
    bytes.set(parte, posicao)
    posicao += parte.byteLength
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
}

async function consultarViaCep(buscar: typeof fetch, cep: string): Promise<Consulta | Indisponivel> {
  let resposta: Response
  try {
    resposta = await buscar(urlDoViaCep(cep), {
      method: 'GET',
      headers: { accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(TEMPO_LIMITE_CEP_MS),
    })
  } catch (erro) {
    // Só o tipo: a mensagem do fetch pode trazer a URL (e, nela, o CEP).
    return indisponivel(erro instanceof Error && erro.name === 'TimeoutError' ? 'timeout' : 'rede')
  }
  try {
    if (resposta.status !== 200) {
      await descartarCorpo(resposta)
      return indisponivel(`http ${String(resposta.status)}`)
    }
    if (!/^application\/json\s*(;|$)/i.test(resposta.headers.get('content-type') ?? '')) {
      await descartarCorpo(resposta)
      return indisponivel('content-type')
    }
    const texto = await lerCorpo(resposta)
    if (texto === null) return indisponivel('corpo grande')
    let corpo: unknown
    try {
      corpo = JSON.parse(texto)
    } catch {
      return indisponivel('json')
    }
    return interpretar(cep, corpo)
  } catch (erro) {
    // Timeout ou queda no meio do corpo, UTF-8 inválido.
    return indisponivel(erro instanceof Error ? erro.name : 'desconhecido')
  }
}

interface CacheDeCep {
  ler(cep: string): Consulta | undefined
  guardar(cep: string, consulta: Consulta): void
}

/** Validade curta e tamanho máximo; cheio, sai o mais antigo (ordem de inserção do `Map`). */
function criarCacheDeCep(agora: () => number, validadeMs: number, maxEntradas: number): CacheDeCep {
  const entradas = new Map<string, { readonly expira: number; readonly consulta: Consulta }>()
  return {
    ler(cep) {
      const entrada = entradas.get(cep)
      if (entrada === undefined) return undefined
      if (entrada.expira <= agora()) {
        entradas.delete(cep)
        return undefined
      }
      return entrada.consulta
    },
    guardar(cep, consulta) {
      entradas.delete(cep)
      for (const antigo of entradas.keys()) {
        if (entradas.size < maxEntradas) break
        entradas.delete(antigo)
      }
      entradas.set(cep, { expira: agora() + validadeMs, consulta })
    },
  }
}

/**
 * O serviço, com o cache próprio: o adaptador cria um por processo (CLI) ou por instância do servidor (site).
 * `entrada: { cep }` → `{logradouro, bairro, cidade, uf}`.
 */
export function criarConsultarCep(extras: ExtrasDoCep = {}): Servico<SaidaCep, CodigoDoCep> {
  const buscar = extras.fetch ?? fetch
  const cache = criarCacheDeCep(
    extras.agora ?? Date.now,
    extras.validade_ms ?? VALIDADE_DO_CACHE_CEP_MS,
    Math.max(1, extras.max_entradas ?? MAX_ENTRADAS_PADRAO),
  )
  return servico({
    nome: 'endereco.cep',
    entrada: entradaCep,
    saida: saidaCep,
    erros: ERROS_DO_CEP,
    limite: (_dados, { ctx, sessao }) => [
      { uso: 'endereco_cep', valor: sessao.user_id, maximo: 30, janela_s: 3600 },
      { uso: 'endereco_cep_ip', valor: faixaDoIp(ctx.ip), maximo: 60, janela_s: 60 },
    ],
    executar: async ({ cep }, ajuda) => {
      // A sessão no banco antes do cache e da rede: o JWT continua válido por até 1 h depois do `conta sair`, e só a
      // `private.sessao_valida` sabe que a sessão acabou (`not_authenticated` → `sessao_encerrada`). A leitura é a do
      // `conta resumo` (só do próprio participante, sem campo cifrado); o resultado não é usado.
      const sessao = await ajuda.sql.chamar(FUNCAO_DA_SESSAO)
      if (!sessao.ok) return sessao
      let consulta = cache.ler(cep)
      if (consulta === undefined) {
        const nova = await consultarViaCep(buscar, cep)
        if (nova.tipo === 'indisponivel') {
          ajuda.registrar(`viacep: ${nova.motivo}`)
          return falha('cep_indisponivel')
        }
        cache.guardar(cep, nova)
        consulta = nova
      }
      return consulta.tipo === 'endereco' ? ok(consulta.dados) : falha('cep_nao_encontrado')
    },
  })
}
