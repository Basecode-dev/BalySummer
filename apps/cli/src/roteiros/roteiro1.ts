/**
 * Roteiro 1 · Conta (plano v3 §8; S-01, S01-01): criar → confirmar → entrar → resumo → sair, pela própria CLI.
 *
 * Caixa-preta: cada passo é um `pnpm cli conta …` num processo próprio, como o responsável rodaria, com uma persona
 * nova a cada execução (CPF com DV, e-mail `@teste.local`, IP e aparelho sintéticos) e a limpeza no fim, que apaga só a
 * conta que esta execução criou. Depois do `conta sair`, o `conta resumo` precisa ser recusado.
 */
import { randomBytes } from 'node:crypto'
import { tokenTurnstileDeTeste } from '../ataques/alvo.ts'
import type { AlvoDaApi } from '../ataques/alvo.ts'
import { mascararCpf } from '../ataques/cpf.ts'
import { gerarDadosSinteticos } from '../ataques/personas.ts'
import type { DadosSinteticos } from '../ataques/personas.ts'
import type { ExecutorDaCli } from './executor.ts'
import { apagarContaDoRoteiro } from './limpeza.ts'
import type { FonteDeContas } from './limpeza.ts'
import { executarPassos, exigirRecusa, exigirSucesso } from './passos.ts'
import type { DefinicaoDoPasso, Objeto, PassoExecutado, Verificacao } from './passos.ts'

/**
 * Como o roteiro chama os comandos `conta` da frente A: nomes e campos da S-01 (opções em kebab-case), senha pela
 * entrada padrão, contexto sintético por variável de ambiente. **Ponto único de ajuste** quando a frente A fechar as
 * opções dos comandos.
 */
export const CONTRATO_DA_CLI = {
  /** IP sintético da persona: o adaptador da CLI cria o `IpConfiavel` a partir dele. */
  envIp: 'BALY_CLI_IP',
  envAparelho: 'BALY_CLI_APARELHO',
  envUserAgent: 'BALY_CLI_USER_AGENT',
  /** Pasta das sessões: `%LOCALAPPDATA%\baly-cli\sessoes\<valor>\`, uma por execução do roteiro. */
  envSessoes: 'BALY_CLI_FRENTE',
  /** `conta confirmar` busca o código pelo atalho do dev (`apps/cli/src/dev/`, `generateLink`), sem imprimi-lo. */
  codigoDoDev: '--codigo-dev',
} as const

/** Persona do roteiro: os dados sintéticos das personas mais os do cadastro. */
export interface PersonaDoRoteiro extends DadosSinteticos {
  readonly nome: string
  readonly primeiroNome: string
  readonly nascimento: string
}

export function personaDoRoteiro(execucao: string): PersonaDoRoteiro {
  return {
    ...gerarDadosSinteticos(execucao, 'roteiro1'),
    nome: 'Persona Roteiro Um',
    primeiroNome: 'Persona',
    // Adulto em qualquer fuso e com qualquer idade mínima do parâmetro (18 a 21).
    nascimento: '1990-01-15',
  }
}

const confereNome = (persona: PersonaDoRoteiro, dados: Objeto): Verificacao | null =>
  dados.primeiro_nome === persona.primeiroNome
    ? null
    : {
        ok: false,
        evidencia: `primeiro_nome ${JSON.stringify(dados.primeiro_nome ?? null)}, esperado "${persona.primeiroNome}"`,
      }

function conferirResumo(persona: PersonaDoRoteiro, dados: Objeto): Verificacao {
  const nome = confereNome(persona, dados)
  if (nome !== null) return nome
  // `saldo` na S-01; `disponivel` no contrato das telas (A1).
  const saldo = dados.saldo ?? dados.disponivel
  if (saldo !== 0) return { ok: false, evidencia: `saldo ${JSON.stringify(saldo ?? null)}, esperado 0` }
  const naoLidas = dados.nao_lidas
  if (typeof naoLidas !== 'number' || !Number.isInteger(naoLidas) || naoLidas < 0) {
    return { ok: false, evidencia: `nao_lidas ${JSON.stringify(naoLidas ?? null)}, esperado um inteiro ≥ 0` }
  }
  return { ok: true, evidencia: `primeiro_nome confere; saldo 0; ${String(naoLidas)} avisos não lidos` }
}

export function passosDoRoteiro1(persona: PersonaDoRoteiro, turnstile: string, execucao: string): DefinicaoDoPasso[] {
  const env = {
    [CONTRATO_DA_CLI.envIp]: persona.ip,
    [CONTRATO_DA_CLI.envAparelho]: persona.aparelho,
    [CONTRATO_DA_CLI.envUserAgent]: persona.userAgent,
    [CONTRATO_DA_CLI.envSessoes]: `roteiro-${execucao}`,
  }
  const senha = `${persona.senha}\n`
  const conta = (acao: string, ...opcoes: string[]) => ['conta', acao, ...opcoes, '--json']
  return [
    {
      comando: 'conta criar',
      chamada: {
        args: conta(
          'criar',
          ...['--nome', persona.nome, '--cpf', persona.cpf, '--nascimento', persona.nascimento],
          ...['--email', persona.email, '--aceite-termos', '--turnstile', turnstile],
        ),
        entrada: senha,
        env,
      },
      verificar: (r) => exigirSucesso(r, () => ({ ok: true, evidencia: 'cadastro pendente, código enviado' })),
    },
    {
      comando: 'conta confirmar',
      chamada: { args: conta('confirmar', '--email', persona.email, CONTRATO_DA_CLI.codigoDoDev), env },
      verificar: (r) =>
        exigirSucesso(
          r,
          (dados) => confereNome(persona, dados) ?? { ok: true, evidencia: 'perfil criado; primeiro_nome confere' },
        ),
    },
    {
      comando: 'conta entrar',
      chamada: { args: conta('entrar', '--email', persona.email, '--turnstile', turnstile), entrada: senha, env },
      verificar: (r) =>
        exigirSucesso(
          r,
          (dados) => confereNome(persona, dados) ?? { ok: true, evidencia: 'sessão salva; primeiro_nome confere' },
        ),
    },
    {
      comando: 'conta resumo',
      chamada: { args: conta('resumo'), env },
      verificar: (r) => exigirSucesso(r, (dados) => conferirResumo(persona, dados)),
    },
    {
      comando: 'conta sair',
      chamada: { args: conta('sair'), env },
      verificar: (r) => exigirSucesso(r, () => ({ ok: true, evidencia: 'sessões encerradas' })),
    },
    {
      comando: 'conta resumo depois de sair',
      chamada: { args: conta('resumo'), env },
      // `nao_autenticado`: a CLI já apagou a sessão local. O token antigo contra o servidor é o S01-10 (frente A).
      verificar: (r) => exigirRecusa(r, ['sessao_encerrada', 'nao_autenticado']),
    },
  ]
}

export interface ResultadoDoRoteiro {
  readonly roteiro: 1
  readonly ok: boolean
  readonly execucao: string
  readonly alvo: { readonly modo: AlvoDaApi['modo']; readonly projeto: string | null }
  /** Só o que pode sair da CLI: rótulo, CPF mascarado, IP e aparelho sintéticos. */
  readonly persona: { readonly rotulo: string; readonly cpf: string; readonly ip: string; readonly aparelho: string }
  readonly passos: readonly PassoExecutado[]
  readonly limpeza: Verificacao
}

export interface DependenciasDoRoteiro {
  readonly alvo: AlvoDaApi
  readonly executor: ExecutorDaCli
  readonly contas: FonteDeContas
}

export async function rodarRoteiro1(deps: DependenciasDoRoteiro): Promise<ResultadoDoRoteiro> {
  // Recusa qualquer alvo que não seja o dev ou a pilha local antes de chamar a CLI (o token é de teste).
  const turnstile = tokenTurnstileDeTeste(deps.alvo)
  const execucao = randomBytes(4).toString('hex')
  const inicio = new Date()
  const persona = personaDoRoteiro(execucao)

  let passos: PassoExecutado[] = []
  let limpeza: Verificacao = { ok: false, evidencia: 'não executada' }
  try {
    passos = await executarPassos(deps.executor, passosDoRoteiro1(persona, turnstile, execucao), persona)
  } finally {
    // A limpeza roda sempre, mesmo se o motor falhar, e nunca lança.
    limpeza = await apagarContaDoRoteiro(deps.contas, persona.email, execucao, inicio)
  }
  return {
    roteiro: 1,
    ok: passos.every((p) => p.estado === 'ok') && limpeza.ok,
    execucao,
    alvo: { modo: deps.alvo.modo, projeto: deps.alvo.projeto },
    persona: { rotulo: 'roteiro1', cpf: mascararCpf(persona.cpf), ip: persona.ip, aparelho: persona.aparelho },
    passos,
    limpeza,
  }
}

const MARCA: Readonly<Record<PassoExecutado['estado'], string>> = { ok: '✓', falhou: '✗', pulado: '–' }

export function formatarRoteiro(r: ResultadoDoRoteiro): string {
  const onde = r.alvo.modo === 'local' ? 'pilha local' : `projeto ligado ${r.alvo.projeto ?? ''}`.trimEnd()
  const largura = Math.max(...r.passos.map((p) => `${String(p.n)}. ${p.comando}`.length))
  const linhas = r.passos.map((p) => {
    const nome = `${String(p.n)}. ${p.comando}`.padEnd(largura)
    if (p.estado === 'pulado') return `  ${MARCA.pulado} ${nome}  ${' '.repeat(9)}  não executado`
    return `  ${MARCA[p.estado]} ${nome}  ${String(p.ms ?? 0).padStart(6)} ms  ${p.evidencia}`
  })
  return [
    `Roteiro 1 · Conta · ${onde} · execução ${r.execucao}`,
    `Persona: ${r.persona.rotulo} · CPF ${r.persona.cpf} · IP ${r.persona.ip} · aparelho ${r.persona.aparelho}`,
    '',
    ...linhas,
    '',
    `Limpeza: ${r.limpeza.ok ? '✓' : '✗'} ${r.limpeza.evidencia}`,
    r.ok ? 'Roteiro 1 PASSOU.' : 'Roteiro 1 NÃO PASSOU: veja o passo que falhou acima.',
  ].join('\n')
}
