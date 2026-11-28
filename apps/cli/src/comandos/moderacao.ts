/**
 * `pnpm cli moderacao <ação>` (frente M; S-06; CONTRATO-TELAS M1 a M13 e M16): a moderação pela CLI, com os mesmos
 * serviços que a tela vai usar e a sessão da equipe que o `admin entrar` (frente A) guardou (`aal2`, TOTP, até 8 h).
 * Nunca imprime URL assinada, caminho de foto, CPF completo nem a chave inteira (só os 6 últimos caracteres).
 */
import { parseArgs } from 'node:util'
import { criarDbAdmin } from '@baly/core/db'
import { textosDaModeracao } from '@baly/core/mensagens'
import {
  criarAssinadorDeFotos,
  criarServicosDaModeracao,
  MOTIVOS_DA_DEVOLUCAO,
  MOTIVOS_INTERNOS,
  PAGINAS,
  SINAIS,
} from '@baly/core/moderacao'
import type { ServicosDaModeracao } from '@baly/core/moderacao'
import type { CodigoErro, Resultado } from '@baly/core/nucleo'
import type { Comando } from '../comando.ts'
import { ErroDeUso, escreverErro } from '../saida.ts'
import type { FonteDeEnv } from '@baly/core/config'
import { ambienteDaEquipe, pastaDaEquipe } from './adminCli.ts'
import { chamadaComSessao, exigirOpcao, imprimirResultado, OPCOES_COMUNS } from './contaCli.ts'
import type { AmbienteDaCli } from './contaCli.ts'
import { abrirFoto, baixarFoto, copiarParaAreaDeTransferencia, salvarFoto } from './moderacaoFoto.ts'
import {
  fotoParaCli,
  textoDaDecisao,
  textoDaFicha,
  textoDaFila,
  textoDaFoto,
  textoDaReserva,
  textoDoVer,
  textoDosMotivos,
  verParaCli,
} from './moderacaoSaida.ts'
import type { DecisaoPedida } from './moderacaoSaida.ts'

function servicos(amb: AmbienteDaCli): ServicosDaModeracao {
  return criarServicosDaModeracao({ fotos: criarAssinadorDeFotos(criarDbAdmin(amb.env).storage) })
}

function inteiro(valor: string | undefined, nome: string): number {
  const texto = exigirOpcao(valor, nome)
  if (!/^[1-9]\d{0,14}$/.test(texto)) throw new ErroDeUso(`${nome} precisa ser um número inteiro positivo.`)
  return Number(texto)
}

/**
 * Dependências reais e a pasta das sessões **da equipe** (`…\sessoes\<frente>\equipe\`), onde o `admin entrar`
 * guarda a sessão do auditor. A pasta de participante não tem essa sessão (o Roteiro 2 falhava com `nao_autenticado`).
 */
export function ambienteDaModeracao(): AmbienteDaCli {
  return ambienteDaEquipe()
}

/** A pasta de onde a moderação lê a sessão: a mesma da equipe. */
export function pastaDaModeracao(fonte: FonteDeEnv = process.env): string {
  return pastaDaEquipe(fonte)
}

/** Monta a chamada com a sessão da equipe (`--sessao`) e devolve o resultado do serviço. */
async function comSessao<S>(
  rotulo: string,
  entrada: unknown,
  chamar: (
    s: ServicosDaModeracao,
    amb: AmbienteDaCli,
    chamada: Parameters<ServicosDaModeracao['fila']>[1],
  ) => Promise<Resultado<S, CodigoErro>>,
): Promise<{ r: Resultado<S, CodigoErro>; amb: AmbienteDaCli }> {
  const amb = ambienteDaModeracao()
  const { token, ctx } = chamadaComSessao(amb.pasta, rotulo)
  return { r: await chamar(servicos(amb), amb, { entrada, token, ctx }), amb }
}

function mapear<A, B>(r: Resultado<A, CodigoErro>, f: (dados: A) => B): Resultado<B, CodigoErro> {
  return r.ok ? { ok: true, dados: f(r.dados) } : r
}

const fila: Comando = {
  uso: 'moderacao fila',
  resumo: 'Fila cega (M1): total, contagem por sinal e o mais antigo',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { ...OPCOES_COMUNS } })
    const { r } = await comSessao(values.sessao, {}, (s, _amb, c) => s.fila(_amb.deps, c))
    return imprimirResultado(r, values.json, textoDaFila)
  },
}

const proximo: Comando = {
  uso: `moderacao proximo [--sinal <${SINAIS[0]}|…>] [--mais-antigo]`,
  resumo: 'Próximo cupom (M2): sorteio entre os 10 primeiros da fila (ou o mais antigo), com reserva de 30 min',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, sinal: { type: 'string' }, 'mais-antigo': { type: 'boolean', default: false } },
    })
    const entrada = {
      ...(values.sinal === undefined ? {} : { sinal: values.sinal }),
      ...(values['mais-antigo'] ? { mais_antigo: true } : {}),
    }
    const { r } = await comSessao(values.sessao, entrada, (s, amb, c) => s.proximo(amb.deps, c))
    if (!r.ok && r.erro === 'fila_vazia' && values.sinal !== undefined && !values.json) {
      escreverErro(textosDaModeracao.fila_vazia_com_sinal)
      return 1
    }
    return imprimirResultado(r, values.json, textoDaReserva)
  },
}

const abrir: Comando = {
  uso: 'moderacao abrir --protocolo C-123 --motivo "…"',
  resumo: 'Abre um cupom pelo protocolo (M3), com motivo de 10 a 200 caracteres, sem dados pessoais',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, protocolo: { type: 'string' }, motivo: { type: 'string' } },
    })
    escreverErro(`Aviso: ${textosDaModeracao.aviso_motivo}`)
    const entrada = { protocolo: exigirOpcao(values.protocolo, '--protocolo'), motivo: values.motivo ?? '' }
    const { r } = await comSessao(values.sessao, entrada, (s, amb, c) => s.abrir(amb.deps, c))
    return imprimirResultado(r, values.json, textoDaReserva)
  },
}

const ver: Comando = {
  uso: 'moderacao ver --id 123 [--copiar-chave]',
  resumo: 'Cupom reservado (M4, M6–M8): participante mascarado, itens, sinais e página oficial',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, id: { type: 'string' }, 'copiar-chave': { type: 'boolean', default: false } },
    })
    const { r } = await comSessao(values.sessao, { id: inteiro(values.id, '--id') }, (s, amb, c) => s.ver(amb.deps, c))
    if (r.ok && values['copiar-chave']) {
      const copiada = await copiarParaAreaDeTransferencia(r.dados.chave)
      escreverErro(copiada ? 'Chave copiada para a área de transferência.' : 'Não foi possível copiar a chave aqui.')
    }
    return imprimirResultado(mapear(r, verParaCli), values.json, textoDoVer)
  },
}

const foto: Comando = {
  uso: 'moderacao foto --id 123 --foto <foto_id> [--abrir | --salvar <arquivo.jpg>]',
  resumo: 'Foto do cupom (M5) por URL de 60 s, registrada como vista; a URL nunca é impressa',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: {
        ...OPCOES_COMUNS,
        id: { type: 'string' },
        foto: { type: 'string' },
        abrir: { type: 'boolean', default: false },
        salvar: { type: 'string' },
      },
    })
    if (values.abrir && values.salvar !== undefined) throw new ErroDeUso('Use --abrir ou --salvar, não os dois.')
    const fotoId = exigirOpcao(values.foto, '--foto')
    const entrada = { id: inteiro(values.id, '--id'), foto_id: fotoId }
    const { r, amb } = await comSessao(values.sessao, entrada, (s, a, c) => s.foto(a.deps, c))
    let destino: 'nenhum' | 'salva' | 'aberta' = 'nenhum'
    if (r.ok && (values.abrir || values.salvar !== undefined)) {
      const bytes = await baixarFoto(r.dados.url, amb.env.SUPABASE_URL)
      if (values.salvar === undefined) {
        await abrirFoto(bytes)
        destino = 'aberta'
      } else {
        salvarFoto(values.salvar, bytes)
        destino = 'salva'
      }
    }
    return imprimirResultado(
      mapear(r, (d) => fotoParaCli(fotoId.toLowerCase(), d)),
      values.json,
      (d) => textoDaFoto(d, destino),
    )
  },
}

const ficha: Comando = {
  uso: 'moderacao ficha --protocolo C-123 [--cursor <c>] [--limite 1-200]',
  resumo: 'Ficha do participante (M16), só com o cupom reservado por você; cada abertura é auditada',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: {
        ...OPCOES_COMUNS,
        protocolo: { type: 'string' },
        cursor: { type: 'string' },
        limite: { type: 'string' },
      },
    })
    const entrada = {
      protocolo: exigirOpcao(values.protocolo, '--protocolo'),
      ...(values.cursor === undefined ? {} : { cursor: values.cursor }),
      ...(values.limite === undefined ? {} : { limite: inteiro(values.limite, '--limite') }),
    }
    const { r } = await comSessao(values.sessao, entrada, (s, amb, c) => s.ficha(amb.deps, c))
    return imprimirResultado(r, values.json, textoDaFicha)
  },
}

const motivos: Comando = {
  uso: 'moderacao motivos',
  resumo: 'Motivos de reprovação ativos (M11); desde a S-24 a recusa usa o motivo interno (decidir --motivo)',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { ...OPCOES_COMUNS } })
    const { r } = await comSessao(values.sessao, {}, (s, amb, c) => s.motivos(amb.deps, c))
    return imprimirResultado(r, values.json, textoDosMotivos)
  },
}

const DECISOES = ['aprovar', 'corrigir', 'reprovar', 'liberar', 'adiar'] as const
type Decisao = (typeof DECISOES)[number]

/** `trad:2,limao:0` (ou `trad=2`) → itens corrigidos. */
export function lerItensCorrigidos(texto: string): { sku: string; qtd_aprovada: number }[] {
  return texto.split(',').map((parte) => {
    const casou = /^\s*([a-z][a-z0-9_]{1,30})\s*[:=]\s*(\d{1,2})\s*$/.exec(parte)
    if (casou === null)
      throw new ErroDeUso('--itens no formato sku:quantidade, separados por vírgula (ex.: trad:2,limao:0).')
    return { sku: casou[1] ?? '', qtd_aprovada: Number(casou[2]) }
  })
}

interface ValoresDoDecidir {
  readonly id?: string | undefined
  /** S-24: a decisão também por `--decisao <d>` (como no `participantes reavaliar`). */
  readonly decisao?: string | undefined
  readonly itens?: string | undefined
  readonly motivo?: string | undefined
  readonly pagina?: string | undefined
}

const LISTA_DE_MOTIVOS_INTERNOS = MOTIVOS_INTERNOS.join(' | ')

/** S-24: o motivo interno da recusa, obrigatório e da lista curta (só a equipe vê; o participante, o genérico). */
function motivoInterno(valor: string | undefined): string {
  const motivo = exigirOpcao(valor, `--motivo (${LISTA_DE_MOTIVOS_INTERNOS})`)
  if (!(MOTIVOS_INTERNOS as readonly string[]).includes(motivo)) {
    throw new ErroDeUso(`--motivo aceita ${LISTA_DE_MOTIVOS_INTERNOS}.`)
  }
  return motivo
}

function ehDecisao(valor: string): valor is Decisao {
  return (DECISOES as readonly string[]).includes(valor)
}

/**
 * Uma decisão só, por posição (`decidir aprovar`) ou por opção (`--aprovar`). `adiar` = liberar com `nao_consegui`
 * (o cupom só volta à fila depois de 60 min). A página vai como veio: o esquema do serviço recusa a combinação errada.
 */
export function entradaDoDecidir(
  decisoes: readonly string[],
  valores: ValoresDoDecidir,
): { readonly pedida: DecisaoPedida; readonly entrada: Readonly<Record<string, unknown>> } {
  const pedidas = [...new Set([...decisoes, ...(valores.decisao === undefined ? [] : [valores.decisao])])]
  const [pedida] = pedidas
  if (pedidas.length !== 1 || pedida === undefined)
    throw new ErroDeUso(`Informe uma decisão só: ${DECISOES.join(', ')}.`)
  if (!ehDecisao(pedida)) throw new ErroDeUso(`Decisão desconhecida: use ${DECISOES.join(', ')}.`)
  if (valores.pagina !== undefined && !(PAGINAS as readonly string[]).includes(valores.pagina)) {
    throw new ErroDeUso(`--pagina aceita ${PAGINAS.join(', ')}.`)
  }
  if (pedida === 'adiar' && valores.pagina !== undefined && valores.pagina !== 'nao_consegui') {
    throw new ErroDeUso('adiar já registra a página como nao_consegui.')
  }
  const id = inteiro(valores.id, '--id')
  const pagina = pedida === 'adiar' ? 'nao_consegui' : valores.pagina
  const base = { id, ...(pagina === undefined ? {} : { pagina }) }
  switch (pedida) {
    case 'corrigir':
      return {
        pedida,
        entrada: { ...base, decisao: pedida, itens: lerItensCorrigidos(exigirOpcao(valores.itens, '--itens')) },
      }
    case 'reprovar':
      return { pedida, entrada: { ...base, decisao: pedida, motivo: motivoInterno(valores.motivo) } }
    case 'adiar':
      return { pedida: 'liberar', entrada: { ...base, decisao: 'liberar' } }
    default:
      return { pedida, entrada: { ...base, decisao: pedida } }
  }
}

const decidir: Comando = {
  uso: `moderacao decidir --id 123 (aprovar | corrigir --itens trad:2 | reprovar --motivo (${LISTA_DE_MOTIVOS_INTERNOS}) | liberar | adiar) [--decisao <d>] [--pagina …]`,
  resumo: 'Decide o cupom reservado (M9–M12); --pagina confere|diverge|nao_consegui ligado à decisão',
  async executar({ args }) {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: {
        ...OPCOES_COMUNS,
        id: { type: 'string' },
        decisao: { type: 'string' },
        itens: { type: 'string' },
        motivo: { type: 'string' },
        pagina: { type: 'string' },
        aprovar: { type: 'boolean', default: false },
        corrigir: { type: 'boolean', default: false },
        reprovar: { type: 'boolean', default: false },
        liberar: { type: 'boolean', default: false },
        adiar: { type: 'boolean', default: false },
      },
    })
    const porOpcao = DECISOES.filter((d) => values[d])
    const { pedida, entrada } = entradaDoDecidir([...positionals, ...porOpcao], values)
    const { r } = await comSessao(values.sessao, entrada, (s, amb, c) => s.decidir(amb.deps, c))
    return imprimirResultado(r, values.json, (d) => textoDaDecisao(d, pedida))
  },
}

const LISTA_DE_MOTIVOS = MOTIVOS_DA_DEVOLUCAO.join(' | ')

function textoDaDevolucao(d: { protocolo: string }): string {
  return `${d.protocolo} devolvido para correção. O participante foi avisado no sino.`
}

const devolver: Comando = {
  uso: `moderacao devolver --id 123 --motivo (${LISTA_DE_MOTIVOS})`,
  resumo: 'Devolve o cupom reservado ao participante para correção (S-14), com a foto vista; uma vez por cupom',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, id: { type: 'string' }, motivo: { type: 'string' } },
    })
    const entrada = { id: inteiro(values.id, '--id'), motivo: exigirOpcao(values.motivo, '--motivo') }
    const { r } = await comSessao(values.sessao, entrada, (s, amb, c) => s.devolver(amb.deps, c))
    return imprimirResultado(r, values.json, textoDaDevolucao)
  },
}

const devolverRecusado: Comando = {
  uso: `moderacao devolver-recusado --protocolo C-123 --motivo (${LISTA_DE_MOTIVOS}) --justificativa "10 a 200 caracteres"`,
  resumo: 'Só a gestão: devolve para correção um cupom já recusado (S-14), com justificativa (sem dado pessoal)',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: {
        ...OPCOES_COMUNS,
        protocolo: { type: 'string' },
        motivo: { type: 'string' },
        justificativa: { type: 'string' },
      },
    })
    const entrada = {
      protocolo: exigirOpcao(values.protocolo, '--protocolo'),
      motivo: exigirOpcao(values.motivo, '--motivo'),
      justificativa: exigirOpcao(values.justificativa, '--justificativa'),
    }
    const { r } = await comSessao(values.sessao, entrada, (s, amb, c) => s.devolverRecusado(amb.deps, c))
    return imprimirResultado(r, values.json, textoDaDevolucao)
  },
}

export const comandosDaModeracao = {
  fila,
  proximo,
  abrir,
  ver,
  foto,
  ficha,
  motivos,
  decidir,
  devolver,
  devolverRecusado,
}
