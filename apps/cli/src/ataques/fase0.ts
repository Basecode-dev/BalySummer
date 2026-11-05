/**
 * Portão da Fase 0 (plano §8): segredos fora do Git, `.gitignore`, permissões do CI e versões travadas.
 * As conferências puras (`procurarCredenciais`, `conferirWorkflow`, `conferirPacote`, `conferirWorkspace`) também
 * rodam nos testes automáticos, para que uma regressão seja barrada em todo PR.
 */
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { segredosPresentes } from '@baly/core/config'
import type { SegredoPresente } from '@baly/core/config'
import { caminhosPorSha, git, linhasDoGit, objetosDoRepositorio } from './git.ts'
import type { Cenario, ResultadoDoCenario } from './tipos.ts'

// ---------------------------------------------------------------------------------------------------------------
// Credenciais
// ---------------------------------------------------------------------------------------------------------------

const PADROES_DE_CREDENCIAL: readonly (readonly [string, RegExp])[] = [
  ['chave secreta do Supabase', /sb_secret_[A-Za-z0-9_-]{16,}/],
  ['token pessoal do Supabase', /sbp_[A-Za-z0-9]{20,}/],
  ['token do GitHub', /\bgh[pousr]_[A-Za-z0-9]{30,}/],
  ['chave do Resend', /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{16,}/],
  ['chave privada (PEM)', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
]

export interface Achado {
  readonly onde: string
  readonly oQue: string
}

/** Procura, num conteúdo, os valores reais das credenciais e textos com o formato de credenciais conhecidas. */
/**
 * Valores fictícios que já estão no histórico do Git com formato de credencial (SHA-256 do texto exato). Só os
 * formatos conhecidos são perdoados, e só estes textos; o valor real de cada credencial do `.env.local` é sempre
 * procurado. Um novo valor de teste deve ser montado em partes (`['sb', 'secret', '…'].join('_')`), nunca entrar aqui.
 */
const FICTICIOS_NO_HISTORICO: ReadonlySet<string> = new Set([
  // `apps/cli/src/producao/producao.test.ts` até 05/11/2026 ("chave de teste não real"; P-251).
  '09027b9b28c3ea99c866e11ebcb262963b87cbfe108b69c52245f1e6eddbcf57',
])

function ehFicticioConhecido(trecho: string): boolean {
  return FICTICIOS_NO_HISTORICO.has(createHash('sha256').update(trecho).digest('hex'))
}

export function procurarCredenciais(onde: string, conteudo: Buffer, segredos: readonly SegredoPresente[]): Achado[] {
  const achados: Achado[] = []
  for (const { nome, trechos } of segredos) {
    if (trechos.some((trecho) => conteudo.includes(trecho))) achados.push({ onde, oQue: `valor de ${nome}` })
  }
  const texto = conteudo.toString('latin1')
  for (const [nome, padrao] of PADROES_DE_CREDENCIAL) {
    const todos = new RegExp(padrao.source, padrao.flags.includes('g') ? padrao.flags : `${padrao.flags}g`)
    if ([...texto.matchAll(todos)].some(([trecho]) => !ehFicticioConhecido(trecho))) achados.push({ onde, oQue: nome })
  }
  return achados
}

function listar(achados: readonly Achado[]): string {
  return achados.map((a) => `${a.onde} (${a.oQue})`).join('; ')
}

const credencialNoGit: Cenario = {
  id: 'credencial-no-git',
  ataque: 'Achar uma credencial em qualquer commit, branch ou arquivo prestes a ser versionado',
  async executar({ raiz, env }): Promise<ResultadoDoCenario> {
    const segredos = segredosPresentes(env)
    if (segredos.length === 0) {
      return { bloqueado: false, evidencia: 'nenhuma credencial carregada do .env.local: não há o que procurar' }
    }

    const [objetos, caminhos, novos] = await Promise.all([
      objetosDoRepositorio(raiz),
      caminhosPorSha(raiz),
      linhasDoGit(raiz, ['ls-files', '--others', '--exclude-standard']),
    ])
    const dosObjetos = objetos.flatMap((objeto) =>
      procurarCredenciais(
        caminhos.get(objeto.sha) ?? `${objeto.tipo} ${objeto.sha.slice(0, 8)}`,
        objeto.conteudo,
        segredos,
      ),
    )
    const dosNovos = (
      await Promise.all(
        novos.map(async (caminho) => procurarCredenciais(caminho, await readFile(join(raiz, caminho)), segredos)),
      )
    ).flat()

    const achados = [...dosObjetos, ...dosNovos]
    const alcance =
      `${String(objetos.length)} objetos do Git e ${String(novos.length)} arquivos ainda não versionados; ` +
      `${String(segredos.length)} credenciais do .env.local e ${String(PADROES_DE_CREDENCIAL.length)} formatos conhecidos`
    if (achados.length === 0) return { bloqueado: true, evidencia: `nada encontrado em ${alcance}` }
    return { bloqueado: false, evidencia: `encontrado em: ${listar(achados)}` }
  },
}

// ---------------------------------------------------------------------------------------------------------------
// Arquivos que nunca podem ser versionados
// ---------------------------------------------------------------------------------------------------------------

/** `.env.local` (segredos) e os documentos internos da equipe, que o responsável decidiu manter fora do repositório. */
const NUNCA_VERSIONAR = ['.env.local', 'BRIEFING.md', 'PLANO-DESENVOLVIMENTO.md', 'briefing-baly.html'] as const

const arquivoProibidoNoGit: Cenario = {
  id: 'arquivo-proibido-no-git',
  ataque: 'Versionar o .env.local ou um documento interno, agora ou em algum commit do histórico',
  async executar({ raiz }): Promise<ResultadoDoCenario> {
    const problemas = (
      await Promise.all(
        NUNCA_VERSIONAR.map(async (arquivo) => {
          const [ignorado, noHistorico, preparado] = await Promise.all([
            git(raiz, ['check-ignore', '-q', arquivo]),
            linhasDoGit(raiz, ['log', '--all', '--format=%h', '--', arquivo]),
            linhasDoGit(raiz, ['ls-files', '--', arquivo]),
          ])
          return [
            ...(ignorado.codigo === 0 ? [] : [`${arquivo} não está no .gitignore`]),
            ...(noHistorico.length === 0 ? [] : [`${arquivo} aparece em ${String(noHistorico.length)} commit(s)`]),
            ...(preparado.length === 0 ? [] : [`${arquivo} está preparado para commit`]),
          ]
        }),
      )
    ).flat()

    if (problemas.length > 0) return { bloqueado: false, evidencia: problemas.join('; ') }
    return {
      bloqueado: true,
      evidencia: `${NUNCA_VERSIONAR.join(', ')}: ignorados pelo Git e ausentes de todo o histórico`,
    }
  },
}

// ---------------------------------------------------------------------------------------------------------------
// CI
// ---------------------------------------------------------------------------------------------------------------

const ACTION_POR_SHA = /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/

/** Confere um workflow do GitHub Actions contra as regras da skill dependencias-seguras §3. */
export function conferirWorkflow(yaml: string): string[] {
  const linhas = yaml.split(/\r?\n/).map((linha) => linha.replace(/(^|\s)#.*$/, ''))
  const problemas: string[] = []

  for (const linha of linhas) {
    const uso = /^\s*(?:-\s*)?uses:\s*(\S+)/.exec(linha)?.[1]
    if (uso !== undefined && !uso.startsWith('./') && !ACTION_POR_SHA.test(uso)) {
      problemas.push(`Action sem SHA completo: ${uso}`)
    }
  }

  const inicio = linhas.findIndex((linha) => linha.startsWith('permissions:'))
  if (inicio === -1) {
    problemas.push('falta o bloco `permissions` no topo (o padrão do GitHub pode ser leitura e escrita)')
  } else {
    const naMesmaLinha = (linhas[inicio] ?? '').replace('permissions:', '').trim()
    const bloco: string[] = []
    for (const linha of linhas.slice(inicio + 1)) {
      if (linha.trim() === '') continue
      if (!/^\s/.test(linha)) break
      bloco.push(linha.trim())
    }
    const soLeitura = bloco.every((linha) => /^[\w-]+:\s*(read|none)$/.test(linha))
    if ((naMesmaLinha !== '' && naMesmaLinha !== '{}') || !soLeitura) {
      problemas.push('`permissions` do topo concede mais do que leitura')
    }
  }

  const texto = linhas.join('\n')
  if (/\bpull_request_target\b/.test(texto)) problemas.push('usa `pull_request_target`')
  if (/secrets:\s*inherit/.test(texto)) problemas.push('usa `secrets: inherit`')
  return problemas
}

const ciPermissivo: Cenario = {
  id: 'ci-permissivo',
  ataque: 'Comprometer o CI por uma Action fixada por tag ou por um token com permissão de escrita',
  async executar({ raiz }): Promise<ResultadoDoCenario> {
    const pasta = join(raiz, '.github', 'workflows')
    const arquivos = (await readdir(pasta)).filter((nome) => /\.ya?ml$/.test(nome))
    if (arquivos.length === 0) return { bloqueado: false, evidencia: 'nenhum workflow encontrado para conferir' }

    const problemas = (
      await Promise.all(
        arquivos.map(async (nome) =>
          conferirWorkflow(await readFile(join(pasta, nome), 'utf8')).map((p) => `${nome}: ${p}`),
        ),
      )
    ).flat()
    if (problemas.length > 0) return { bloqueado: false, evidencia: problemas.join('; ') }
    return {
      bloqueado: true,
      evidencia: `${arquivos.join(', ')}: toda Action por SHA de 40 caracteres e token só de leitura`,
    }
  },
}

// ---------------------------------------------------------------------------------------------------------------
// Versões e cadeia de pacotes
// ---------------------------------------------------------------------------------------------------------------

const VERSAO_EXATA = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/
const CAMPOS_DE_DEPENDENCIA = ['dependencies', 'devDependencies', 'optionalDependencies'] as const

function registro(valor: unknown): Record<string, unknown> {
  return typeof valor === 'object' && valor !== null ? (valor as Record<string, unknown>) : {}
}

/** Confere um package.json: dependências em versão exata e, na raiz, Node 24 e pnpm 11 travados. */
export function conferirPacote(json: string, ehRaiz: boolean): string[] {
  const pacote = registro(JSON.parse(json))
  const problemas: string[] = []

  for (const campo of CAMPOS_DE_DEPENDENCIA) {
    for (const [nome, versao] of Object.entries(registro(pacote[campo]))) {
      const exata = typeof versao === 'string' && (VERSAO_EXATA.test(versao) || versao.startsWith('workspace:'))
      if (!exata) problemas.push(`${nome} sem versão exata (${String(versao)})`)
    }
  }

  if (ehRaiz) {
    const gerenciador = pacote.packageManager
    if (typeof gerenciador !== 'string' || !/^pnpm@11\.\d+\.\d+$/.test(gerenciador)) {
      problemas.push('`packageManager` precisa fixar uma versão do pnpm 11')
    }
    const node = registro(pacote.engines).node
    if (typeof node !== 'string' || !/^>=24(\.\d+)* <25$/.test(node)) {
      problemas.push('`engines.node` precisa restringir ao Node 24 (>=24 <25)')
    }
  }
  return problemas
}

/** Pacotes autorizados a rodar script de instalação. Acrescentar aqui é uma decisão revisada (D24). */
const SCRIPTS_DE_INSTALACAO_APROVADOS: readonly string[] = []

/** Confere o pnpm-workspace.yaml contra o endurecimento do BRIEFING D24. */
export function conferirWorkspace(yaml: string): string[] {
  const linhas = yaml.split(/\r?\n/).map((linha) => linha.replace(/(^|\s)#.*$/, ''))
  const valor = (chave: string) =>
    linhas
      .find((l) => l.startsWith(`${chave}:`))
      ?.slice(chave.length + 1)
      .trim()
  const problemas: string[] = []

  const idadeMinima = Number(valor('minimumReleaseAge'))
  if (!(idadeMinima >= 1440)) problemas.push('`minimumReleaseAge` precisa ser de pelo menos 1440 minutos (24 h)')
  if (valor('strictDepBuilds') !== 'true') problemas.push('`strictDepBuilds` precisa ser true')
  if (valor('blockExoticSubdeps') !== 'true') problemas.push('`blockExoticSubdeps` precisa ser true')
  if (valor('dangerouslyAllowAllBuilds') === 'true') problemas.push('`dangerouslyAllowAllBuilds` não pode ser ligado')

  const inicio = linhas.findIndex((l) => l.startsWith('allowBuilds:'))
  if (inicio === -1) problemas.push('falta `allowBuilds` (lista explícita de scripts de instalação)')
  for (const linha of inicio === -1 ? [] : linhas.slice(inicio + 1)) {
    if (linha.trim() === '') continue
    if (!/^\s/.test(linha)) break
    const nome = /^\s+(.+?):\s*true$/.exec(linha)?.[1]?.replace(/^['"]|['"]$/g, '')
    if (nome !== undefined && !SCRIPTS_DE_INSTALACAO_APROVADOS.includes(nome)) {
      problemas.push(`script de instalação liberado sem revisão: ${nome}`)
    }
  }
  return problemas
}

/**
 * Os `package.json` dos pacotes internos. Pacote é a pasta de `packages/` ou `apps/` que tem `package.json`, como no
 * pnpm: uma pasta sem ele (ex.: `apps/aceite`, o front provisório de aceite) não instala nada e fica fora.
 */
export async function pacotesDoWorkspace(raiz: string): Promise<string[]> {
  const grupos = await Promise.all(
    ['packages', 'apps'].map(async (grupo) =>
      (await readdir(join(raiz, grupo), { withFileTypes: true }))
        .filter((entrada) => entrada.isDirectory())
        .map((entrada) => join(grupo, entrada.name, 'package.json'))
        .filter((pacote) => existsSync(join(raiz, pacote))),
    ),
  )
  return grupos.flat()
}

const versaoSolta: Cenario = {
  id: 'versao-solta',
  ataque: 'Receber um pacote sequestrado por versão com ^ ou ~, publicação recente ou script de instalação',
  async executar({ raiz }): Promise<ResultadoDoCenario> {
    const internos = await pacotesDoWorkspace(raiz)
    const [daRaiz, workspace, ...dosInternos] = await Promise.all([
      readFile(join(raiz, 'package.json'), 'utf8'),
      readFile(join(raiz, 'pnpm-workspace.yaml'), 'utf8'),
      ...internos.map((caminho) => readFile(join(raiz, caminho), 'utf8')),
    ])
    const problemas = [
      ...conferirPacote(daRaiz, true).map((p) => `package.json: ${p}`),
      ...conferirWorkspace(workspace).map((p) => `pnpm-workspace.yaml: ${p}`),
      ...dosInternos.flatMap((json, i) => conferirPacote(json, false).map((p) => `${internos[i] ?? ''}: ${p}`)),
    ]
    if (problemas.length > 0) return { bloqueado: false, evidencia: problemas.join('; ') }
    return {
      bloqueado: true,
      evidencia:
        `${String(internos.length + 1)} package.json com versões exatas; Node 24 e pnpm 11 travados; idade mínima ` +
        'de 24 h, scripts de instalação bloqueados e subdependências só do registro',
    }
  },
}

export const fase0: readonly Cenario[] = [credencialNoGit, arquivoProibidoNoGit, ciPermissivo, versaoSolta]
