/**
 * Roteiro 2 · Cupom e moderação (plano v3 §8; S-06, S06-01; S-05, S05-03), pela própria CLI, em caixa-preta:
 *
 * 1. participante: `conta criar` → `conta confirmar` → `cupom checar-chave` → `cupom url --arquivo` (foto montada em
 *    bytes na hora) → `cupom processar` → `cupom enviar`;
 * 2. auditor de teste: `admin entrar` → `admin mfa` (TOTP de teste, frente A) → `admin entrar` (`aal2`) →
 *    `moderacao abrir --protocolo --motivo "roteiro de aceite 2"` → `ver` → `foto` → `ficha` →
 *    `decidir --aprovar --pagina confere`;
 * 3. participante: `cartela` com os pontos creditados → `conta sair`;
 * 4. limpeza: auditor, foto temporária e pastas de sessão desta execução. O participante com cupom ou foto fica no dev
 *    (P-076: as tabelas só de inserção prendem a conta), marcado como teste (`@teste.local`, `origem = 'teste'`).
 *
 * Personas novas a cada execução, cada uma com IP, aparelho e pasta de sessões próprios (sem conta ligada entre elas).
 */
import { randomBytes, randomInt } from 'node:crypto'
import { rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { FonteDeEnv } from '@baly/core/config'
import { app0Jfif, comentario, dadosCinza, dht, dqt, montarJpeg, sof, sos } from '@baly/core/foto/sintetico'
import { gerarChave } from '@baly/core/nfce/sintetico'
import { tokenTurnstileDeTeste } from '../ataques/alvo.ts'
import type { AlvoDaApi } from '../ataques/alvo.ts'
import { mascararCpf } from '../ataques/cpf.ts'
import { gerarDadosSinteticos } from '../ataques/personas.ts'
import type { DadosSinteticos } from '../ataques/personas.ts'
import { pastaDeSessoes } from '../comandos/contaSessao.ts'
import type { FonteDeEquipe } from './equipe.ts'
import type { ExecutorDaCli } from './executor.ts'
import { apagarContaDoRoteiro } from './limpeza.ts'
import type { FonteDeContas } from './limpeza.ts'
import { CONTRATO_DA_CLI } from './roteiro1.ts'
import { executarPassos, exigirSucesso, linhasDosPassos } from './passos.ts'
import type { DefinicaoDoPasso, Memoria, Objeto, PassoExecutado, Verificacao } from './passos.ts'
import { ErroDeUso } from '../saida.ts'

/**
 * Como o roteiro chama os comandos das outras frentes (nomes das specs S-02 a S-06 e do contrato). **Ponto único de
 * ajuste** quando `admin` (A), `cupom` e `cartela` (U) chegarem à `main`.
 */
export const CONTRATO_DA_CLI_2 = {
  ...CONTRATO_DA_CLI,
  comandos: {
    checarChave: ['cupom', 'checar-chave'],
    url: ['cupom', 'url'],
    processar: ['cupom', 'processar'],
    enviar: ['cupom', 'enviar'],
    adminEntrar: ['admin', 'entrar'],
    /** S-02: na CLI, só para conta de teste no dev; o segredo vai para `apps/cli/src/dev/`, nunca para a saída. */
    adminMfa: ['admin', 'mfa'],
    cartela: ['cartela'],
  },
  opcoes: { chave: '--chave', arquivo: '--arquivo', foto: '--foto', item: '--item' },
  /**
   * Itens do catálogo do Anexo I (Tradicional 473 ml e Limão Sem Açúcar 473 ml, 3 pontos cada): 9 pontos, sem página
   * obrigatória por pontos.
   */
  itens: ['trad_473=2', 'limao_sa_473=1'],
  motivoDoAbrir: 'roteiro de aceite 2',
} as const

/** Foto temporária e pastas de sessão da execução (injetável nos testes). Nada aqui lança. */
export interface ArquivosDoRoteiro {
  /** Grava a foto e devolve o caminho local, para o `cupom url --arquivo`. */
  gravarFoto(nome: string, bytes: Uint8Array): string
  apagarFoto(caminho: string): void
  apagarSessoes(frente: string): void
}

export function arquivosDoSistema(fonte: FonteDeEnv = process.env): ArquivosDoRoteiro {
  return {
    gravarFoto(nome, bytes) {
      const caminho = join(tmpdir(), nome)
      writeFileSync(caminho, bytes, { flag: 'wx', mode: 0o600 })
      return caminho
    },
    apagarFoto(caminho) {
      rmSync(caminho, { force: true })
    },
    apagarSessoes(frente) {
      rmSync(pastaDeSessoes({ ...fonte, BALY_CLI_FRENTE: frente }), { recursive: true, force: true })
    },
  }
}

/**
 * JPEG mínimo montado em bytes, com dimensões sorteadas: SHA-256 novo a cada foto, também no arquivo final (sem
 * `foto_repetida` entre rodadas e sem `reenvio_mesma_foto` no reenvio do Roteiro 4). O comentário, com o rótulo e a
 * execução, sai no tratamento (COM é removido): sozinho, ele não muda o SHA-256 final.
 */
export function fotoDoRoteiro(execucao: string, rotulo = 'roteiro2'): Uint8Array {
  const largura = 600 + randomInt(400)
  const altura = 1200 + randomInt(600)
  return montarJpeg([
    app0Jfif(),
    comentario(`${rotulo}-${execucao}`),
    dqt(),
    sof(largura, altura),
    dht(),
    sos(),
    dadosCinza(largura, altura),
  ])
}

const NOME_DO_PARTICIPANTE = 'Persona Roteiro Dois'

interface Personas {
  readonly participante: DadosSinteticos
  readonly auditor: DadosSinteticos
}

const texto = (valor: unknown): string | null => (typeof valor === 'string' && valor !== '' ? valor : null)
const inteiroPositivo = (valor: unknown): number | null =>
  typeof valor === 'number' && Number.isSafeInteger(valor) && valor > 0 ? valor : null
const objeto = (valor: unknown): Objeto | null =>
  typeof valor === 'object' && valor !== null && !Array.isArray(valor) ? (valor as Objeto) : null
const lista = (valor: unknown): readonly unknown[] => (Array.isArray(valor) ? valor : [])
const falhou = (evidencia: string): Verificacao => ({ ok: false, evidencia })
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

function ambiente(persona: DadosSinteticos, frente: string): Readonly<Record<string, string>> {
  return {
    [CONTRATO_DA_CLI_2.envIp]: persona.ip,
    [CONTRATO_DA_CLI_2.envAparelho]: persona.aparelho,
    [CONTRATO_DA_CLI_2.envUserAgent]: persona.userAgent,
    [CONTRATO_DA_CLI_2.envSessoes]: frente,
  }
}

export function frentesDoRoteiro2(execucao: string) {
  return { participante: `roteiro2-${execucao}-participante`, auditor: `roteiro2-${execucao}-auditor` } as const
}

interface Entradas {
  readonly execucao: string
  readonly personas: Personas
  readonly turnstile: string
  readonly chave: string
  readonly arquivoDaFoto: string
}

export function passosDoRoteiro2(e: Entradas): DefinicaoDoPasso[] {
  const { participante: p, auditor: a } = e.personas
  const frentes = frentesDoRoteiro2(e.execucao)
  const envP = ambiente(p, frentes.participante)
  const envA = ambiente(a, frentes.auditor)
  const { comandos: c, opcoes: o } = CONTRATO_DA_CLI_2
  const json = (args: readonly string[], ...opcoes: string[]) => [...args, ...opcoes, '--json']
  const cpfMascarado = mascararCpf(p.cpf)
  // O auditor vê o participante só mascarado (S06-03): nome abreviado, CPF parcial, nunca e-mail nem a chave inteira.
  // Exceção, a ficha (ficha_contato, 10/11): ela traz o e-mail e o celular do dono do cupom, para a equipe falar com
  // ele; o resto continua proibido nela.
  const naFicha = [
    { nome: 'a chave inteira', valor: e.chave },
    { nome: 'o nome completo do participante', valor: NOME_DO_PARTICIPANTE },
  ]
  const doAuditor = [...naFicha, { nome: 'o e-mail do participante', valor: p.email }]
  const id = (m: Memoria) => String(m.id ?? '')
  const protocolo = (m: Memoria) => String(m.protocolo ?? '')

  return [
    {
      comando: 'conta criar',
      chamada: {
        args: json(
          ['conta', 'criar'],
          ...['--nome', NOME_DO_PARTICIPANTE, '--cpf', p.cpf, '--nascimento', '1990-01-15'],
          ...['--email', p.email, '--aceite-termos', '--turnstile', e.turnstile],
        ),
        entrada: `${p.senha}\n`,
        env: envP,
      },
      verificar: (r) => exigirSucesso(r, () => ({ ok: true, evidencia: 'cadastro pendente, código enviado' })),
    },
    {
      comando: 'conta confirmar',
      // 17/11: o atalho do dev confirma pelo link de `signup`, com a senha do cadastro pela entrada padrão.
      chamada: {
        args: json(['conta', 'confirmar'], '--email', p.email, CONTRATO_DA_CLI_2.codigoDoDev),
        entrada: `${p.senha}\n`,
        env: envP,
      },
      verificar: (r) =>
        exigirSucesso(r, (d) =>
          d.primeiro_nome === 'Persona'
            ? { ok: true, evidencia: 'perfil criado e sessão salva' }
            : falhou('primeiro_nome não confere'),
        ),
    },
    {
      comando: 'cupom checar-chave',
      chamada: { args: json(c.checarChave, o.chave, e.chave), env: envP },
      verificar: (r) =>
        exigirSucesso(r, (d) =>
          d.chave === e.chave
            ? {
                ok: true,
                evidencia: `chave válida e inédita (${texto(d.uf) ?? '?'}, emissão ${texto(d.emissao) ?? '?'})`,
              }
            : falhou('a chave devolvida não é a enviada'),
        ),
    },
    {
      comando: 'cupom url',
      chamada: { args: json(c.url, o.arquivo, e.arquivoDaFoto, '--turnstile', e.turnstile), env: envP },
      verificar: (r) =>
        exigirSucesso(r, (d) =>
          UUID.test(texto(d.foto_id) ?? '')
            ? { ok: true, evidencia: 'URL de upload emitida (não impressa) e foto enviada' }
            : falhou(`foto_id ${JSON.stringify(d.foto_id ?? null)}, esperado um uuid`),
        ),
      guardar: (d) => ({ foto_id: texto(d.foto_id) ?? '' }),
    },
    {
      comando: 'cupom processar',
      chamada: (m) => ({ args: json(c.processar, o.foto, String(m.foto_id ?? '')), env: envP }),
      verificar: (r) =>
        exigirSucesso(r, (d) =>
          d.metadados_removidos === true
            ? { ok: true, evidencia: `metadados removidos (${String(inteiroPositivo(d.bytes_final) ?? '?')} bytes)` }
            : falhou('metadados_removidos não veio verdadeiro'),
        ),
    },
    {
      comando: 'cupom enviar',
      chamada: (m) => ({
        args: json(
          c.enviar,
          o.chave,
          e.chave,
          ...CONTRATO_DA_CLI_2.itens.flatMap((item) => [o.item, item]),
          o.foto,
          String(m.foto_id ?? ''),
        ),
        env: envP,
      }),
      verificar: (r) =>
        exigirSucesso(r, (d) => {
          const n = inteiroPositivo(d.id)
          const pontos = inteiroPositivo(d.pontos)
          if (n === null || d.protocolo !== `C-${String(n)}` || pontos === null)
            return falhou('id, protocolo ou pontos fora do contrato')
          if (d.status !== 'em_analise')
            return falhou(`status ${JSON.stringify(d.status ?? null)}, esperado em_analise`)
          return { ok: true, evidencia: `C-${String(n)} em análise, ${String(pontos)} pontos declarados` }
        }),
      guardar: (d) => ({
        id: inteiroPositivo(d.id) ?? 0,
        protocolo: texto(d.protocolo) ?? '',
        pontos: inteiroPositivo(d.pontos) ?? 0,
      }),
    },
    {
      comando: 'admin entrar',
      chamada: {
        args: json(c.adminEntrar, '--email', a.email, '--turnstile', e.turnstile),
        entrada: `${a.senha}\n`,
        env: envA,
      },
      verificar: (r) =>
        exigirSucesso(r, (d) =>
          d.proximo === 'cadastrar_totp' || d.proximo === 'totp'
            ? { ok: true, evidencia: `sessão aal1; próximo passo: ${d.proximo}` }
            : falhou(`proximo ${JSON.stringify(d.proximo ?? null)}, esperado cadastrar_totp ou totp`),
        ),
    },
    {
      comando: 'admin mfa',
      chamada: { args: json(c.adminMfa), env: envA },
      verificar: (r) =>
        exigirSucesso(r, (d) =>
          d.mfa_ativo === true
            ? { ok: true, evidencia: 'TOTP de teste cadastrado (segredo e QR não impressos)' }
            : falhou('mfa_ativo não veio verdadeiro'),
        ),
    },
    {
      comando: 'admin entrar',
      chamada: {
        args: json(c.adminEntrar, '--email', a.email, '--turnstile', e.turnstile),
        entrada: `${a.senha}\n`,
        env: envA,
      },
      verificar: (r) =>
        exigirSucesso(r, (d) =>
          texto(d.sessao_expira_em) === null
            ? falhou('sem sessao_expira_em: a sessão não chegou a aal2')
            : { ok: true, evidencia: `senha + TOTP: sessão aal2 até ${String(d.sessao_expira_em)}` },
        ),
    },
    {
      comando: 'moderacao abrir',
      chamada: (m) => ({
        args: json(['moderacao', 'abrir'], '--protocolo', protocolo(m), '--motivo', CONTRATO_DA_CLI_2.motivoDoAbrir),
        env: envA,
      }),
      verificar: (r, m) =>
        exigirSucesso(r, (d) =>
          d.id === m.id && texto(d.reservado_ate) !== null
            ? { ok: true, evidencia: `${protocolo(m)} reservado até ${String(d.reservado_ate)}` }
            : falhou('a reserva não é do cupom enviado'),
        ),
      proibidos: doAuditor,
    },
    {
      comando: 'moderacao ver',
      chamada: (m) => ({ args: json(['moderacao', 'ver'], '--id', id(m)), env: envA }),
      verificar: (r, m) =>
        exigirSucesso(r, (d) => {
          const participante = objeto(d.participante)
          const fotos = lista(d.fotos).map((f) => texto(objeto(f)?.foto_id))
          const pagina = objeto(d.pagina)
          if (d.protocolo !== m.protocolo) return falhou('o cupom aberto não é o enviado')
          if (d.chave !== `…${e.chave.slice(-6)}`) return falhou('a chave não saiu só com os 6 últimos caracteres')
          if (participante?.cpf !== cpfMascarado)
            return falhou('o CPF do participante não saiu mascarado como o contrato')
          if (!fotos.includes(texto(m.foto_id))) return falhou('a foto enviada não está no cupom')
          if (typeof pagina?.obrigatoria !== 'boolean') return falhou('sem pagina.obrigatoria')
          return {
            ok: true,
            evidencia:
              `participante e CPF mascarados; página oficial ${pagina.obrigatoria ? 'obrigatória' : 'opcional'}; ` +
              `${String(lista(d.sinais).length)} sinais`,
          }
        }),
      guardar: (d) => ({ foto_moderacao: texto(objeto(lista(d.fotos)[0])?.foto_id) ?? '' }),
      proibidos: doAuditor,
    },
    {
      comando: 'moderacao foto',
      chamada: (m) => ({
        args: json(['moderacao', 'foto'], '--id', id(m), o.foto, String(m.foto_moderacao ?? '')),
        env: envA,
      }),
      verificar: (r) =>
        exigirSucesso(r, (d) =>
          d.vista === true
            ? { ok: true, evidencia: 'foto vista (URL de 60 s não impressa)' }
            : falhou('a foto não veio como vista'),
        ),
      proibidos: doAuditor,
    },
    {
      comando: 'moderacao ficha',
      chamada: (m) => ({ args: json(['moderacao', 'ficha'], '--protocolo', protocolo(m)), env: envA }),
      verificar: (r, m) =>
        exigirSucesso(r, (d) => {
          const cupons = lista(objeto(d.cupons)?.itens).map((cupom) => objeto(cupom)?.protocolo)
          if (objeto(d.participante)?.cpf !== cpfMascarado)
            return falhou('o CPF da ficha não saiu mascarado como o contrato')
          if (objeto(d.participante)?.email !== p.email) return falhou('a ficha não trouxe o e-mail do participante')
          if (!cupons.includes(m.protocolo)) return falhou('o cupom reservado não está na ficha')
          return {
            ok: true,
            evidencia: `ficha aberta (auditada): e-mail do participante, ${String(cupons.length)} cupons, ${String(lista(d.contas_ligadas).length)} contas ligadas`,
          }
        }),
      proibidos: naFicha,
    },
    {
      comando: 'moderacao decidir',
      chamada: (m) => ({
        args: json(['moderacao', 'decidir'], '--id', id(m), '--aprovar', '--pagina', 'confere'),
        env: envA,
      }),
      verificar: (r, m) =>
        exigirSucesso(r, (d) => {
          if (d.status !== 'aprovado') return falhou(`status ${JSON.stringify(d.status ?? null)}, esperado aprovado`)
          if (d.pontos_creditados !== m.pontos) {
            return falhou(
              `pontos_creditados ${JSON.stringify(d.pontos_creditados ?? null)}, esperado ${String(m.pontos)}`,
            )
          }
          return { ok: true, evidencia: `aprovado com a página "confere": ${String(m.pontos)} pontos creditados` }
        }),
      proibidos: doAuditor,
    },
    {
      comando: 'cartela',
      chamada: { args: json(c.cartela), env: envP },
      // S-09: a cartela mostra o acumulado (não há mais "disponível": o brinde não debita).
      verificar: (r, m) =>
        exigirSucesso(r, (d) =>
          d.acumulado === m.pontos && d.em_analise === 0
            ? { ok: true, evidencia: `acumulado ${String(m.pontos)}, em análise 0` }
            : falhou(
                `acumulado ${JSON.stringify(d.acumulado ?? null)} e em_analise ${JSON.stringify(d.em_analise ?? null)}; ` +
                  `esperado ${String(m.pontos)} e 0`,
              ),
        ),
    },
    {
      comando: 'conta sair',
      chamada: { args: json(['conta', 'sair']), env: envP },
      verificar: (r) => exigirSucesso(r, () => ({ ok: true, evidencia: 'sessões do participante encerradas' })),
    },
  ]
}

export interface ResultadoDoRoteiro2 {
  readonly roteiro: 2
  readonly ok: boolean
  readonly execucao: string
  readonly alvo: { readonly modo: AlvoDaApi['modo']; readonly projeto: string | null }
  /** Só o que pode sair da CLI: rótulo, CPF mascarado, IP e aparelho sintéticos. */
  readonly personas: {
    readonly participante: { readonly cpf: string; readonly ip: string; readonly aparelho: string }
    readonly auditor: { readonly ip: string; readonly aparelho: string }
  }
  readonly preparacao: Verificacao
  readonly passos: readonly PassoExecutado[]
  readonly limpeza: Verificacao
}

export interface DependenciasDoRoteiro2 {
  readonly alvo: AlvoDaApi
  readonly executor: ExecutorDaCli
  readonly contas: FonteDeContas
  readonly equipe: FonteDeEquipe
  readonly arquivos: ArquivosDoRoteiro
}

const semExcecao = (acao: () => void, rotulo: string): Verificacao => {
  try {
    acao()
    return { ok: true, evidencia: rotulo }
  } catch {
    return { ok: false, evidencia: `${rotulo}: falhou` }
  }
}

export async function rodarRoteiro2(deps: DependenciasDoRoteiro2): Promise<ResultadoDoRoteiro2> {
  // Recusa qualquer alvo que não seja o dev ou a pilha local antes de criar qualquer coisa (o token é de teste).
  const turnstile = tokenTurnstileDeTeste(deps.alvo)
  const execucao = randomBytes(4).toString('hex')
  const inicio = new Date()
  const personas: Personas = {
    participante: gerarDadosSinteticos(execucao, 'roteiro2'),
    auditor: gerarDadosSinteticos(execucao, 'auditor'),
  }
  const frentes = frentesDoRoteiro2(execucao)
  const chave = gerarChave()

  let preparacao: Verificacao = { ok: false, evidencia: 'não executada' }
  let passos: PassoExecutado[] = []
  let idDoAuditor: string | null = null
  let arquivoDaFoto: string | null = null
  const limpezas: Verificacao[] = []
  try {
    try {
      idDoAuditor = await deps.equipe.criarAuditor(personas.auditor.email, personas.auditor.senha, execucao)
      arquivoDaFoto = deps.arquivos.gravarFoto(`roteiro2-${execucao}.jpg`, fotoDoRoteiro(execucao))
      preparacao = { ok: true, evidencia: 'auditor de teste criado (papel sem TOTP); foto montada em bytes' }
    } catch (erro) {
      const motivo = erro instanceof ErroDeUso ? erro.message : 'erro inesperado'
      preparacao = {
        ok: false,
        evidencia: idDoAuditor === null ? `auditor de teste não criado (${motivo})` : 'foto temporária não gravada',
      }
    }
    const definicoes = passosDoRoteiro2({ execucao, personas, turnstile, chave, arquivoDaFoto: arquivoDaFoto ?? '' })
    passos = preparacao.ok
      ? await executarPassos(deps.executor, definicoes, {
          senha: personas.participante.senha,
          cpf: personas.participante.cpf,
          outros: [{ nome: 'a senha do auditor', valor: personas.auditor.senha }],
        })
      : definicoes.map((d, i): PassoExecutado => ({
          n: i + 1,
          comando: d.comando,
          estado: 'pulado',
          ms: null,
          codigo_saida: null,
          codigo_erro: null,
          evidencia: '',
        }))
  } finally {
    // A limpeza roda sempre, mesmo se o motor falhar, e nunca lança.
    if (arquivoDaFoto !== null) {
      const caminho = arquivoDaFoto
      limpezas.push(
        semExcecao(() => {
          deps.arquivos.apagarFoto(caminho)
        }, 'foto temporária apagada'),
      )
    }
    if (idDoAuditor !== null) limpezas.push(await deps.equipe.apagar(idDoAuditor, personas.auditor.email, execucao))
    // A conta do participante com cupom ou foto fica no dev (P-076); sem eles, é apagada.
    limpezas.push(await apagarContaDoRoteiro(deps.contas, personas.participante.email, execucao, inicio))
    for (const frente of [frentes.participante, frentes.auditor]) {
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
    roteiro: 2,
    ok: preparacao.ok && passos.every((p) => p.estado === 'ok') && limpeza.ok,
    execucao,
    alvo: { modo: deps.alvo.modo, projeto: deps.alvo.projeto },
    personas: {
      participante: {
        cpf: mascararCpf(personas.participante.cpf),
        ip: personas.participante.ip,
        aparelho: personas.participante.aparelho,
      },
      auditor: { ip: personas.auditor.ip, aparelho: personas.auditor.aparelho },
    },
    preparacao,
    passos,
    limpeza,
  }
}

export function formatarRoteiro2(r: ResultadoDoRoteiro2): string {
  const onde = r.alvo.modo === 'local' ? 'pilha local' : `projeto ligado ${r.alvo.projeto ?? ''}`.trimEnd()
  const { participante: p, auditor: a } = r.personas
  return [
    `Roteiro 2 · Cupom e moderação · ${onde} · execução ${r.execucao}`,
    `Participante: CPF ${p.cpf} · IP ${p.ip} · aparelho ${p.aparelho}`,
    `Auditor de teste: IP ${a.ip} · aparelho ${a.aparelho}`,
    `Preparação: ${r.preparacao.ok ? '✓' : '✗'} ${r.preparacao.evidencia}`,
    '',
    ...linhasDosPassos(r.passos),
    '',
    `Limpeza: ${r.limpeza.ok ? '✓' : '✗'} ${r.limpeza.evidencia}`,
    r.ok ? 'Roteiro 2 PASSOU.' : 'Roteiro 2 NÃO PASSOU: veja o passo que falhou acima.',
  ].join('\n')
}
