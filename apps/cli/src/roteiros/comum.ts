/**
 * Peças comuns dos roteiros 3 e 4 (plano v3 §8), em caixa-preta pela própria CLI:
 *
 * - passos do participante (conta, cupom em passos, cartela, sair) e da equipe (entrar com TOTP, abrir, ver a foto);
 * - o motor: cria a equipe de teste (papel sem TOTP: a própria CLI cadastra o fator), grava as fotos montadas em
 *   bytes, roda os passos e limpa sempre (o que os passos criaram fora das contas, as fotos, a equipe, o participante
 *   sem cupom e as pastas de sessão). O participante com cupom ou foto fica no dev (P-076), marcado como teste.
 *
 * Personas novas a cada execução, cada uma com IP, aparelho e pasta de sessões próprios (sem conta ligada entre elas).
 */
import { randomBytes } from 'node:crypto'
import { gerarChave } from '@baly/core/nfce/sintetico'
import { tokenTurnstileDeTeste } from '../ataques/alvo.ts'
import type { AlvoDaApi } from '../ataques/alvo.ts'
import { mascararCpf } from '../ataques/cpf.ts'
import { gerarDadosSinteticos } from '../ataques/personas.ts'
import type { DadosSinteticos } from '../ataques/personas.ts'
import { ErroDeUso } from '../saida.ts'
import type { FonteDeEquipeComPapel, PapelDeTeste } from './equipe.ts'
import type { ExecutorDaCli } from './executor.ts'
import { apagarContaDoRoteiro } from './limpeza.ts'
import type { FonteDeContas } from './limpeza.ts'
import { executarPassosComMemoria, exigirSucesso, linhasDosPassos } from './passos.ts'
import type { DefinicaoDoPasso, Memoria, Objeto, PassoExecutado, Proibido, Verificacao } from './passos.ts'
import { CONTRATO_DA_CLI_2, fotoDoRoteiro } from './roteiro2.ts'
import type { ArquivosDoRoteiro } from './roteiro2.ts'

// ── Leitura defensiva do JSON da CLI ─────────────────────────────────────────────────────────────────────────────────

export const texto = (valor: unknown): string | null => (typeof valor === 'string' && valor !== '' ? valor : null)
export const inteiroPositivo = (valor: unknown): number | null =>
  typeof valor === 'number' && Number.isSafeInteger(valor) && valor > 0 ? valor : null
export const inteiro = (valor: unknown): number | null =>
  typeof valor === 'number' && Number.isSafeInteger(valor) ? valor : null
export const objeto = (valor: unknown): Objeto | null =>
  typeof valor === 'object' && valor !== null && !Array.isArray(valor) ? (valor as Objeto) : null
export const lista = (valor: unknown): readonly unknown[] => (Array.isArray(valor) ? valor : [])
export const falhou = (evidencia: string): Verificacao => ({ ok: false, evidencia })
export const certo = (evidencia: string): Verificacao => ({ ok: true, evidencia })
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export const json = (args: readonly string[], ...opcoes: string[]): string[] => [...args, ...opcoes, '--json']
export const lido = (m: Memoria, chave: string): string => String(m[chave] ?? '')

/** Quem chama a CLI num passo: a persona (senha pela entrada padrão) e o contexto sintético dela. */
export interface Ator {
  readonly persona: DadosSinteticos
  readonly env: Readonly<Record<string, string>>
}

export function ator(persona: DadosSinteticos, frente: string): Ator {
  return {
    persona,
    env: {
      [CONTRATO_DA_CLI_2.envIp]: persona.ip,
      [CONTRATO_DA_CLI_2.envAparelho]: persona.aparelho,
      [CONTRATO_DA_CLI_2.envUserAgent]: persona.userAgent,
      [CONTRATO_DA_CLI_2.envSessoes]: frente,
    },
  }
}

const { comandos: c, opcoes: o } = CONTRATO_DA_CLI_2

// ── Participante ─────────────────────────────────────────────────────────────────────────────────────────────────

export function passoContaCriar(p: Ator, nome: string, turnstile: string, celular?: string): DefinicaoDoPasso {
  return {
    comando: 'conta criar',
    chamada: {
      args: json(
        ['conta', 'criar'],
        ...['--nome', nome, '--cpf', p.persona.cpf, '--nascimento', '1990-01-15'],
        ...['--email', p.persona.email, '--aceite-termos', '--turnstile', turnstile],
        // S-27: o celular só quando o roteiro o usa (o 4 acha o participante por ele na planilha).
        ...(celular === undefined ? [] : ['--celular', celular]),
      ),
      entrada: `${p.persona.senha}\n`,
      env: p.env,
    },
    verificar: (r) => exigirSucesso(r, () => certo('cadastro pendente, código enviado')),
  }
}

export function passoContaConfirmar(p: Ator, primeiroNome: string): DefinicaoDoPasso {
  return {
    comando: 'conta confirmar',
    // 17/11: o atalho do dev confirma pelo link de `signup`, com a senha do cadastro, pela entrada padrão (o
    // `magiclink` fazia o Auth apagar a senha da conta pendente).
    chamada: {
      args: json(['conta', 'confirmar'], '--email', p.persona.email, CONTRATO_DA_CLI_2.codigoDoDev),
      env: p.env,
      entrada: `${p.persona.senha}\n`,
    },
    verificar: (r) =>
      exigirSucesso(r, (d) =>
        d.primeiro_nome === primeiroNome ? certo('perfil criado e sessão salva') : falhou('primeiro_nome não confere'),
      ),
  }
}

export function passoChecarChave(p: Ator, chave: string): DefinicaoDoPasso {
  return {
    comando: 'cupom checar-chave',
    chamada: { args: json(c.checarChave, o.chave, chave), env: p.env },
    verificar: (r) =>
      exigirSucesso(r, (d) =>
        d.chave === chave
          ? certo(`chave válida e inédita (${texto(d.uf) ?? '?'}, emissão ${texto(d.emissao) ?? '?'})`)
          : falhou('a chave devolvida não é a enviada'),
      ),
  }
}

/** `cupom url --arquivo` (foto montada em bytes) e o PUT; guarda o `foto_id` em `guardarEm`. */
export function passoUrl(p: Ator, arquivo: string, turnstile: string, guardarEm: string): DefinicaoDoPasso {
  return {
    comando: 'cupom url',
    chamada: { args: json(c.url, o.arquivo, arquivo, '--turnstile', turnstile), env: p.env },
    verificar: (r) =>
      exigirSucesso(r, (d) =>
        UUID.test(texto(d.foto_id) ?? '')
          ? certo('URL de upload emitida (não impressa) e foto enviada')
          : falhou(`foto_id ${JSON.stringify(d.foto_id ?? null)}, esperado um uuid`),
      ),
    guardar: (d) => ({ [guardarEm]: texto(d.foto_id) ?? '' }),
  }
}

export function passoProcessar(p: Ator, fotoDe: string): DefinicaoDoPasso {
  return {
    comando: 'cupom processar',
    chamada: (m) => ({ args: json(c.processar, o.foto, lido(m, fotoDe)), env: p.env }),
    verificar: (r) =>
      exigirSucesso(r, (d) =>
        d.metadados_removidos === true
          ? certo(`metadados removidos (${String(inteiroPositivo(d.bytes_final) ?? '?')} bytes)`)
          : falhou('metadados_removidos não veio verdadeiro'),
      ),
  }
}

/** O cupom em análise que o envio (ou o reenvio) devolveu. */
function cupomEmAnalise(d: Objeto): { id: number; pontos: number } | string {
  const n = inteiroPositivo(d.id)
  const pontos = inteiroPositivo(d.pontos)
  if (n === null || d.protocolo !== `C-${String(n)}` || pontos === null)
    return 'id, protocolo ou pontos fora do contrato'
  if (d.status !== 'em_analise') return `status ${JSON.stringify(d.status ?? null)}, esperado em_analise`
  return { id: n, pontos }
}

/** `cupom enviar`: guarda `id`, `protocolo` e `pontos` (os declarados, lidos dos produtos pelo banco). */
export function passoEnviar(p: Ator, chave: string, itens: readonly string[], fotoDe: string): DefinicaoDoPasso {
  return {
    comando: 'cupom enviar',
    chamada: (m) => ({
      args: json(c.enviar, o.chave, chave, ...itens.flatMap((item) => [o.item, item]), o.foto, lido(m, fotoDe)),
      env: p.env,
    }),
    verificar: (r) =>
      exigirSucesso(r, (d) => {
        const cupom = cupomEmAnalise(d)
        if (typeof cupom === 'string') return falhou(cupom)
        return certo(`C-${String(cupom.id)} em análise, ${String(cupom.pontos)} pontos declarados`)
      }),
    guardar: (d) => ({
      id: inteiroPositivo(d.id) ?? 0,
      protocolo: texto(d.protocolo) ?? '',
      pontos: inteiroPositivo(d.pontos) ?? 0,
    }),
  }
}

/** S-09: a cartela mostra o acumulado até o teto (não há mais "disponível": o brinde não debita). */
export function passoCartela(p: Ator, esperado: (m: Memoria) => number): DefinicaoDoPasso {
  return {
    comando: 'cartela',
    chamada: { args: json(c.cartela), env: p.env },
    verificar: (r, m) =>
      exigirSucesso(r, (d) =>
        d.acumulado === esperado(m) && d.em_analise === 0
          ? certo(`acumulado ${String(esperado(m))}, em análise 0`)
          : falhou(
              `acumulado ${JSON.stringify(d.acumulado ?? null)} e em_analise ${JSON.stringify(d.em_analise ?? null)}; ` +
                `esperado ${String(esperado(m))} e 0`,
            ),
      ),
  }
}

export function passoSair(p: Ator): DefinicaoDoPasso {
  return {
    comando: 'conta sair',
    chamada: { args: json(['conta', 'sair']), env: p.env },
    verificar: (r) => exigirSucesso(r, () => certo('sessões do participante encerradas')),
  }
}

// ── Equipe ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** `admin entrar` (aal1) → `admin mfa` (TOTP de teste, frente A) → `admin entrar` (senha + TOTP: aal2). */
export function passosDeEntrada(a: Ator, turnstile: string): DefinicaoDoPasso[] {
  const entrar = { args: json(c.adminEntrar, '--email', a.persona.email, '--turnstile', turnstile), env: a.env }
  return [
    {
      comando: 'admin entrar',
      chamada: { ...entrar, entrada: `${a.persona.senha}\n` },
      verificar: (r) =>
        exigirSucesso(r, (d) =>
          d.proximo === 'cadastrar_totp' || d.proximo === 'totp'
            ? certo(`sessão aal1; próximo passo: ${d.proximo}`)
            : falhou(`proximo ${JSON.stringify(d.proximo ?? null)}, esperado cadastrar_totp ou totp`),
        ),
    },
    {
      comando: 'admin mfa',
      chamada: { args: json(c.adminMfa), env: a.env },
      verificar: (r) =>
        exigirSucesso(r, (d) =>
          d.mfa_ativo === true
            ? certo('TOTP de teste cadastrado (segredo e QR não impressos)')
            : falhou('mfa_ativo não veio verdadeiro'),
        ),
    },
    {
      comando: 'admin entrar',
      chamada: { ...entrar, entrada: `${a.persona.senha}\n` },
      verificar: (r) =>
        exigirSucesso(r, (d) =>
          texto(d.sessao_expira_em) === null
            ? falhou('sem sessao_expira_em: a sessão não chegou a aal2')
            : certo(`senha + TOTP: sessão aal2 até ${String(d.sessao_expira_em)}`),
        ),
    },
  ]
}

/** Chaves da memória de um cupom: o envio guarda `id`/`protocolo`; o reenvio, `id_reenvio`/`protocolo_reenvio`. */
export interface ChavesDoCupom {
  readonly id: string
  readonly protocolo: string
}

export const CUPOM_ENVIADO: ChavesDoCupom = { id: 'id', protocolo: 'protocolo' }

/** `moderacao abrir --protocolo --motivo`: a reserva precisa ser do cupom pedido. */
export function passoAbrir(
  a: Ator,
  motivo: string,
  cupom: ChavesDoCupom,
  proibidos: readonly Proibido[],
): DefinicaoDoPasso {
  return {
    comando: 'moderacao abrir',
    chamada: (m) => ({
      args: json(['moderacao', 'abrir'], '--protocolo', lido(m, cupom.protocolo), '--motivo', motivo),
      env: a.env,
    }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) =>
        d.id === m[cupom.id] && texto(d.reservado_ate) !== null
          ? certo(`${lido(m, cupom.protocolo)} reservado até ${String(d.reservado_ate)}`)
          : falhou('a reserva não é do cupom pedido'),
      ),
    proibidos,
  }
}

/**
 * `moderacao ver`: o cupom aberto, com a chave só nos 6 últimos caracteres, o CPF mascarado e a foto esperada; guarda
 * o `foto_id` que a moderação mostra em `foto_moderacao`. `extra` confere o resto (ex.: `reenvio_de`).
 */
export function passoVer(
  a: Ator,
  e: { readonly chave: string; readonly cpfMascarado: string },
  cupom: ChavesDoCupom,
  fotoDe: string,
  proibidos: readonly Proibido[],
  extra: (d: Objeto, m: Memoria) => string | null = () => null,
): DefinicaoDoPasso {
  return {
    comando: 'moderacao ver',
    chamada: (m) => ({ args: json(['moderacao', 'ver'], '--id', lido(m, cupom.id)), env: a.env }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        const participante = objeto(d.participante)
        const fotos = lista(d.fotos).map((f) => texto(objeto(f)?.foto_id))
        const pagina = objeto(d.pagina)
        if (d.protocolo !== m[cupom.protocolo]) return falhou('o cupom aberto não é o pedido')
        if (d.chave !== `…${e.chave.slice(-6)}`) return falhou('a chave não saiu só com os 6 últimos caracteres')
        if (participante?.cpf !== e.cpfMascarado)
          return falhou('o CPF do participante não saiu mascarado como o contrato')
        if (!fotos.includes(texto(m[fotoDe]))) return falhou('a foto enviada não está no cupom')
        if (typeof pagina?.obrigatoria !== 'boolean') return falhou('sem pagina.obrigatoria')
        const problema = extra(d, m)
        if (problema !== null) return falhou(problema)
        return certo(
          `participante e CPF mascarados; página oficial ${pagina.obrigatoria ? 'obrigatória' : 'opcional'}; ` +
            `${String(lista(d.sinais).length)} sinais`,
        )
      }),
    guardar: (d) => ({ foto_moderacao: texto(objeto(lista(d.fotos)[0])?.foto_id) ?? '' }),
    proibidos,
  }
}

/** `moderacao foto`: registrada como vista (a decisão exige), com a URL de 60 s nunca impressa. */
export function passoFotoDaModeracao(a: Ator, cupom: ChavesDoCupom, proibidos: readonly Proibido[]): DefinicaoDoPasso {
  return {
    comando: 'moderacao foto',
    chamada: (m) => ({
      args: json(['moderacao', 'foto'], '--id', lido(m, cupom.id), o.foto, lido(m, 'foto_moderacao')),
      env: a.env,
    }),
    verificar: (r) =>
      exigirSucesso(r, (d) =>
        d.vista === true ? certo('foto vista (URL de 60 s não impressa)') : falhou('a foto não veio como vista'),
      ),
    proibidos,
  }
}

/** `moderacao decidir --aprovar --pagina confere`: o crédito precisa ser o declarado no envio. */
export function passoAprovar(a: Ator, cupom: ChavesDoCupom, proibidos: readonly Proibido[]): DefinicaoDoPasso {
  return {
    comando: 'moderacao decidir',
    chamada: (m) => ({
      args: json(['moderacao', 'decidir'], '--id', lido(m, cupom.id), '--aprovar', '--pagina', 'confere'),
      env: a.env,
    }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        if (d.status !== 'aprovado') return falhou(`status ${JSON.stringify(d.status ?? null)}, esperado aprovado`)
        if (d.pontos_creditados !== m.pontos) {
          return falhou(
            `pontos_creditados ${JSON.stringify(d.pontos_creditados ?? null)}, esperado ${String(m.pontos)}`,
          )
        }
        return certo(`aprovado com a página "confere": ${String(m.pontos)} pontos creditados`)
      }),
    proibidos,
  }
}

// ── Motor ────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface MembroDoRoteiro {
  /** Rótulo da persona e da pasta de sessões (ex.: `auditor`, `gestao-a`): minúsculas, números e hífen. */
  readonly rotulo: string
  readonly papel: PapelDeTeste
  /** Auditor administrador (`admin_roles.adm`; faixas-adm): cria, edita, ativa e apaga faixas. Padrão: não. */
  readonly adm?: boolean
}

export interface EntradasDoRoteiro {
  readonly execucao: string
  readonly participante: Ator
  /** Pelo rótulo do membro. */
  readonly equipe: Readonly<Record<string, Ator>>
  readonly turnstile: string
  readonly chave: string
  readonly cpfMascarado: string
  /** Caminhos das fotos temporárias, na ordem pedida. */
  readonly fotos: readonly string[]
}

export interface DefinicaoDoRoteiro {
  /** 3, 4 ou `painel`: vai para o rótulo das personas e das pastas (`roteiro4-…`, `roteiropainel-…`). */
  readonly numero: IdDoRoteiro
  readonly titulo: string
  readonly equipe: readonly MembroDoRoteiro[]
  /** Quantas fotos montadas em bytes (cada uma com SHA-256 próprio). */
  readonly fotos: number
  passos(e: EntradasDoRoteiro): DefinicaoDoPasso[]
  /** Trechos proibidos em todos os passos, além da senha, do CPF e das senhas da equipe (ex.: o endereço). */
  proibidos?(e: EntradasDoRoteiro): readonly Proibido[]
  /**
   * Desfaz o que os passos criaram fora das contas (ex.: desativa o prêmio de teste), ainda com as sessões da equipe.
   * Nunca lança: devolve as verificações para a limpeza.
   */
  desfazer?(e: EntradasDoRoteiro, memoria: Memoria, executor: ExecutorDaCli): Promise<readonly Verificacao[]>
}

export interface DependenciasDoRoteiro {
  readonly alvo: AlvoDaApi
  readonly executor: ExecutorDaCli
  readonly contas: FonteDeContas
  readonly equipe: FonteDeEquipeComPapel
  readonly arquivos: ArquivosDoRoteiro
}

export interface ResultadoDoRoteiro {
  readonly roteiro: IdDoRoteiro
  readonly ok: boolean
  readonly execucao: string
  readonly alvo: { readonly modo: AlvoDaApi['modo']; readonly projeto: string | null }
  /** Só o que pode sair da CLI: CPF mascarado, IP e aparelho sintéticos, papel. */
  readonly personas: {
    readonly participante: { readonly cpf: string; readonly ip: string; readonly aparelho: string }
    readonly equipe: readonly { readonly papel: PapelDeTeste; readonly ip: string; readonly aparelho: string }[]
  }
  readonly preparacao: Verificacao
  readonly passos: readonly PassoExecutado[]
  readonly limpeza: Verificacao
}

export type IdDoRoteiro = number | 'painel'

export const frenteDoRoteiro = (numero: IdDoRoteiro, execucao: string, rotulo: string): string =>
  `roteiro${String(numero)}-${execucao}-${rotulo}`

const semExcecao = (acao: () => void, rotulo: string): Verificacao => {
  try {
    acao()
    return certo(rotulo)
  } catch {
    return falhou(`${rotulo}: falhou`)
  }
}

const NOME_DO_PAPEL: Readonly<Record<PapelDeTeste, string>> = {
  auditor: 'a senha do auditor',
  logistica: 'a senha da logística',
  gestao: 'a senha da gestão',
  leitura: 'a senha da leitura',
}

export async function rodarRoteiro(def: DefinicaoDoRoteiro, deps: DependenciasDoRoteiro): Promise<ResultadoDoRoteiro> {
  // Recusa qualquer alvo que não seja o dev ou a pilha local antes de criar qualquer coisa (o token é de teste).
  const turnstile = tokenTurnstileDeTeste(deps.alvo)
  const execucao = randomBytes(4).toString('hex')
  const inicio = new Date()
  const rotulo = `roteiro${String(def.numero)}`
  const participante = ator(
    gerarDadosSinteticos(execucao, rotulo),
    frenteDoRoteiro(def.numero, execucao, 'participante'),
  )
  const membros = def.equipe.map((m) => ({
    ...m,
    ator: ator(gerarDadosSinteticos(execucao, m.rotulo), frenteDoRoteiro(def.numero, execucao, m.rotulo)),
  }))
  const chave = gerarChave()

  let preparacao: Verificacao = falhou('não executada')
  let passos: PassoExecutado[] = []
  let memoria: Memoria = {}
  const criados: { id: string; email: string }[] = []
  const fotos: string[] = []
  const limpezas: Verificacao[] = []
  const entradas = (): EntradasDoRoteiro => ({
    execucao,
    participante,
    equipe: Object.fromEntries(membros.map((m) => [m.rotulo, m.ator])),
    turnstile,
    chave,
    cpfMascarado: mascararCpf(participante.persona.cpf),
    fotos,
  })
  try {
    try {
      for (const m of membros) {
        const { email, senha } = m.ator.persona
        const id = await deps.equipe.criarMembro(email, senha, execucao, m.papel, { adm: m.adm ?? false })
        criados.push({ id, email })
      }
      for (let i = 1; i <= def.fotos; i++) {
        const nome = `${rotulo}-${execucao}-${String(i)}.jpg`
        fotos.push(deps.arquivos.gravarFoto(nome, fotoDoRoteiro(execucao, `${rotulo}-foto${String(i)}`)))
      }
      const papeis = def.equipe.map((m) => m.papel).join(' e ')
      preparacao = certo(
        `equipe de teste criada (${papeis}, papel sem TOTP); ${String(def.fotos)} foto(s) montada(s) em bytes`,
      )
    } catch (erro) {
      const motivo = erro instanceof ErroDeUso ? erro.message : 'erro inesperado'
      preparacao = falhou(
        criados.length < membros.length ? `equipe de teste não criada (${motivo})` : 'foto temporária não gravada',
      )
    }
    const e = entradas()
    const definicoes = def.passos(e)
    if (preparacao.ok) {
      const proibidos = {
        senha: participante.persona.senha,
        cpf: participante.persona.cpf,
        outros: [
          ...membros.map((m) => ({ nome: NOME_DO_PAPEL[m.papel], valor: m.ator.persona.senha })),
          ...(def.proibidos?.(e) ?? []),
        ],
      }
      const rodada = await executarPassosComMemoria(deps.executor, definicoes, proibidos)
      passos = rodada.passos
      memoria = rodada.memoria
    } else {
      passos = definicoes.map((d, i): PassoExecutado => ({
        n: i + 1,
        comando: d.comando,
        estado: 'pulado',
        ms: null,
        codigo_saida: null,
        codigo_erro: null,
        evidencia: '',
      }))
    }
  } finally {
    // A limpeza roda sempre, mesmo se o motor falhar, e nunca lança.
    if (def.desfazer !== undefined && preparacao.ok) {
      try {
        limpezas.push(...(await def.desfazer(entradas(), memoria, deps.executor)))
      } catch {
        limpezas.push(falhou('não foi possível desfazer o que os passos criaram'))
      }
    }
    for (const caminho of fotos) {
      limpezas.push(
        semExcecao(() => {
          deps.arquivos.apagarFoto(caminho)
        }, 'foto temporária apagada'),
      )
    }
    for (const { id, email } of criados) limpezas.push(await deps.equipe.apagar(id, email, execucao))
    // A conta do participante com cupom ou foto fica no dev (P-076); sem eles, é apagada.
    limpezas.push(await apagarContaDoRoteiro(deps.contas, participante.persona.email, execucao, inicio))
    for (const frente of [participante, ...membros.map((m) => m.ator)].map(
      (a) => a.env[CONTRATO_DA_CLI_2.envSessoes],
    )) {
      if (frente === undefined) continue
      limpezas.push(
        semExcecao(() => {
          deps.arquivos.apagarSessoes(frente)
        }, `sessões de ${frente} apagadas`),
      )
    }
  }
  const limpeza: Verificacao = {
    ok: limpezas.every((l) => l.ok),
    evidencia: limpezas.map((l) => l.evidencia).join('; '),
  }
  return {
    roteiro: def.numero,
    ok: preparacao.ok && passos.every((p) => p.estado === 'ok') && limpeza.ok,
    execucao,
    alvo: { modo: deps.alvo.modo, projeto: deps.alvo.projeto },
    personas: {
      participante: {
        cpf: mascararCpf(participante.persona.cpf),
        ip: participante.persona.ip,
        aparelho: participante.persona.aparelho,
      },
      equipe: membros.map((m) => ({ papel: m.papel, ip: m.ator.persona.ip, aparelho: m.ator.persona.aparelho })),
    },
    preparacao,
    passos,
    limpeza,
  }
}

export function formatarResultado(titulo: string, r: ResultadoDoRoteiro): string {
  const onde = r.alvo.modo === 'local' ? 'pilha local' : `projeto ligado ${r.alvo.projeto ?? ''}`.trimEnd()
  const { participante: p, equipe } = r.personas
  return [
    `Roteiro ${String(r.roteiro)} · ${titulo} · ${onde} · execução ${r.execucao}`,
    `Participante: CPF ${p.cpf} · IP ${p.ip} · aparelho ${p.aparelho}`,
    ...equipe.map((m) => `Equipe de teste (${m.papel}): IP ${m.ip} · aparelho ${m.aparelho}`),
    `Preparação: ${r.preparacao.ok ? '✓' : '✗'} ${r.preparacao.evidencia}`,
    '',
    ...linhasDosPassos(r.passos),
    '',
    `Limpeza: ${r.limpeza.ok ? '✓' : '✗'} ${r.limpeza.evidencia}`,
    r.ok
      ? `Roteiro ${String(r.roteiro)} PASSOU.`
      : `Roteiro ${String(r.roteiro)} NÃO PASSOU: veja o passo que falhou acima.`,
  ].join('\n')
}
