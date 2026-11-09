/**
 * Os workflows de produção (`.github/workflows/producao*.yml`) conferidos como texto (nenhum pacote de YAML novo): só
 * `workflow_dispatch` na main, environment `producao` em todo job, Actions fixadas por SHA e as mesmas do CI, token
 * mínimo, sem cancelar no meio, ref do dev recusado, `--dry-run` antes do push e nada de seed, reset ou pgTAP. Também
 * confere que nenhuma migração depois da `d34_infra` toca no schema `tests`, que o workflow apaga na produção (P-122).
 */
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'
import { REF_DESENVOLVIMENTO } from '@baly/core/config'
import { MARCADOR_DO_REF_DE_PRODUCAO, WORKFLOW_DE_PRODUCAO, WORKFLOW_DO_PRIMEIRO_ADMIN } from './constantes.ts'
import { PAPEIS_INICIAIS } from './primeiroAdmin.ts'

const RAIZ = resolve(import.meta.dirname, '..', '..', '..', '..')
const ler = (caminho: string) => readFileSync(resolve(RAIZ, caminho), 'utf8')

const PRODUCAO = ler(WORKFLOW_DE_PRODUCAO)
const PRIMEIRO_ADMIN = ler(WORKFLOW_DO_PRIMEIRO_ADMIN)
const CI = ler('.github/workflows/ci.yml')

/** Linhas `uses:` sem o comentário de versão. */
function acoes(texto: string): string[] {
  return [...texto.matchAll(/^\s*-?\s*uses:\s*(\S+)/gm)].map((m) => m[1] ?? '')
}

/** Os blocos de cada job (do nome do job até o próximo, com 2 espaços de recuo). */
function jobs(texto: string): Map<string, string> {
  const corpo = texto.slice(texto.indexOf('\njobs:\n') + '\njobs:\n'.length)
  const partes = corpo.split(/^ {2}(?=[a-z_-]+:\s*$)/m).filter((p) => p.trim() !== '')
  return new Map(partes.map((p) => [p.slice(0, p.indexOf(':')), p]))
}

describe.each([
  ['producao.yml', PRODUCAO, ['plano', 'aplicar']],
  ['producao-primeiro-admin.yml', PRIMEIRO_ADMIN, ['convidar']],
] as const)('%s', (_nome, texto, nomesDosJobs) => {
  test('só à mão (workflow_dispatch), nada de push, PR, agendamento ou pull_request_target', () => {
    const gatilhos = texto.slice(texto.indexOf('\non:\n'), texto.indexOf('\npermissions:'))
    expect(gatilhos).toMatch(/^\non:\n {2}workflow_dispatch:/)
    expect(gatilhos).not.toMatch(/^\s{2}(push|pull_request|pull_request_target|schedule|workflow_run):/m)
  })

  test('token mínimo, sem cancelar no meio e um de cada vez com o outro workflow de produção', () => {
    expect(texto).toMatch(/\npermissions:\n {2}contents: read\n/)
    expect(texto).not.toMatch(/:\s*write\b/)
    // Fila `producao-v2` desde 09/11: a `producao` ficou presa numa execução travada do GitHub.
    expect(texto).toMatch(/\nconcurrency:\n {2}group: producao-v2\n {2}cancel-in-progress: false\n/)
    expect(texto).not.toContain('secrets: inherit')
  })

  test('todo job usa o environment producao, só na main, e confere o alvo e quem disparou antes de tudo', () => {
    const blocos = jobs(texto)
    expect([...blocos.keys()]).toEqual(nomesDosJobs)
    for (const [nome, bloco] of blocos) {
      expect(bloco, nome).toMatch(/\n {4}environment: producao\n/)
      expect(bloco, nome).toMatch(/\n {4}if: github\.ref == 'refs\/heads\/main'( && inputs\.acao == 'aplicar')?\n/)
      const primeiroPasso = bloco.slice(bloco.indexOf('steps:'))
      expect(primeiroPasso, nome).toMatch(/^steps:\n {6}- name: Conferir o alvo/)
      expect(bloco, nome).toContain(`[[ " $RESPONSAVEIS " != *" $GITHUB_TRIGGERING_ACTOR "* ]]`)
      expect(bloco, nome).toContain('[ "$BALY_REF_PRODUCAO" = "$REF_DESENVOLVIMENTO" ]')
      expect(bloco, nome).toContain('[[ "$BALY_REF_PRODUCAO" =~ ^[a-z]{20}$ ]]')
    }
  })

  test('o ref recusado é o do dev, igual ao do código', () => {
    expect(texto).toContain(`\n  REF_DESENVOLVIMENTO: ${REF_DESENVOLVIMENTO}\n`)
  })

  test('só roda quem é dono do .github/ no CODEOWNERS', () => {
    const donos = /^\/\.github\/\s+(.+)$/m.exec(ler('.github/CODEOWNERS'))?.[1]?.trim().split(/\s+/) ?? []
    expect(donos.length).toBeGreaterThan(0)
    expect(texto).toContain(`\n  RESPONSAVEIS: ${donos.map((d) => d.replace(/^@/, '')).join(' ')}\n`)
  })

  test('Actions fixadas por SHA completo e só as que o CI já usa', () => {
    const usadas = acoes(texto)
    expect(usadas.length).toBeGreaterThan(0)
    for (const uso of usadas) expect(uso).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/)
    const doCi = new Set(acoes(CI))
    for (const uso of usadas) expect(doCi.has(uso), uso).toBe(true)
  })

  test('segredos só nos passos (nunca no env do workflow ou do job) e nenhuma entrada interpolada em script', () => {
    const blocos = jobs(texto)
    for (const [nome, bloco] of blocos) {
      const cabecalho = bloco.slice(0, bloco.indexOf('steps:'))
      expect(cabecalho, nome).not.toContain('secrets.')
    }
    expect(texto.slice(0, texto.indexOf('\njobs:\n'))).not.toContain('secrets.')
    expect(texto).not.toMatch(/\$\{\{\s*(inputs|github\.event)\./)
  })

  test('nada de seed, reset, pgTAP, ataque ou roteiro contra a produção', () => {
    const semComentarios = texto.replace(/^\s*#.*$/gm, '')
    for (const proibido of ['--include-seed', '--include-all', 'db reset', 'test db', 'banco testar', 'cli seed']) {
      expect(semComentarios, proibido).not.toContain(proibido)
    }
    expect(semComentarios).not.toMatch(/cli (ataque|roteiro)/)
  })
})

describe('producao.yml', () => {
  test('duas rodadas: a entrada acao começa em plano, e só aplicar roda o job que grava', () => {
    expect(PRODUCAO).toMatch(
      /\n {6}acao:\n(?: {8}.+\n)* {8}options:\n {10}- plano\n {10}- aplicar\n {8}default: plano\n/,
    )
    expect(jobs(PRODUCAO).get('plano')).toMatch(/\n {4}if: github\.ref == 'refs\/heads\/main'\n/)
    expect(jobs(PRODUCAO).get('aplicar')).toMatch(
      /\n {4}if: github\.ref == 'refs\/heads\/main' && inputs\.acao == 'aplicar'\n/,
    )
  })

  test('o plano só lê: dry-run e config diff, sem push', () => {
    const plano = jobs(PRODUCAO).get('plano') ?? ''
    expect(plano).toContain('pnpm supabase db push --linked --dry-run')
    expect(plano).toContain('pnpm supabase config diff --project-ref "$BALY_REF_PRODUCAO"')
    expect(plano).not.toMatch(/db push --linked --yes|config push|cli producao (ajustar|primeiro-admin)/)
  })

  test('aplicar: dry-run impresso antes do push, config diff antes do config push, ajustes, lint e conferência', () => {
    const aplicar = jobs(PRODUCAO).get('aplicar') ?? ''
    const ordem = [
      'pnpm supabase link --project-ref "$BALY_REF_PRODUCAO"',
      'pnpm supabase db push --linked --dry-run',
      'pnpm supabase db push --linked --yes',
      'pnpm supabase config diff --project-ref "$BALY_REF_PRODUCAO"',
      'pnpm supabase config push --project-ref "$BALY_REF_PRODUCAO" --yes',
      'pnpm cli producao ajustar',
      'pnpm supabase db lint --linked --schema public,private --fail-on warning',
      'pnpm cli producao conferir',
    ]
    const posicoes = ordem.map((trecho) => aplicar.indexOf(trecho))
    for (const [i, posicao] of posicoes.entries()) expect(posicao, ordem[i]).toBeGreaterThan(-1)
    expect([...posicoes].sort((a, b) => a - b)).toEqual(posicoes)
    expect(aplicar).toMatch(/\n {4}needs: plano\n/)
  })

  test('o marcador do [remotes.producao] é o mesmo do config.toml e vira o ref antes do link', () => {
    expect(PRODUCAO).toContain(`\n  MARCADOR_DO_REF: ${MARCADOR_DO_REF_DE_PRODUCAO}\n`)
    expect(ler('supabase/config.toml')).toContain(`project_id = "${MARCADOR_DO_REF_DE_PRODUCAO}"`)
    for (const nome of ['plano', 'aplicar']) {
      const bloco = jobs(PRODUCAO).get(nome) ?? ''
      expect(bloco.indexOf('sed -i'), nome).toBeGreaterThan(-1)
      expect(bloco.indexOf('sed -i'), nome).toBeLessThan(bloco.indexOf('pnpm supabase link'))
      expect(bloco, nome).toContain("grep -q 'remotes\\.producao'")
    }
  })
})

/** O passo (do `- name:` até o próximo) que contém o trecho. */
function passo(bloco: string, trecho: string): string {
  const fim = bloco.indexOf(trecho)
  if (fim < 0) return ''
  const inicio = bloco.lastIndexOf('\n      - name:', fim)
  const proximo = bloco.indexOf('\n      - name:', fim)
  return bloco.slice(inicio, proximo < 0 ? undefined : proximo)
}

describe('SMTP alternável: Google (principal) ou Resend (reserva) por SMTP_PROVEDOR (09/11)', () => {
  const ESCOLHA = "vars.SMTP_PROVEDOR == 'google'"

  test.each([
    ['plano', 'pnpm supabase config diff'],
    ['aplicar', 'pnpm supabase config push'],
  ])('%s: confere as variáveis do serviço escolhido antes e monta o SMTP dele no config', (nome, comando) => {
    const bloco = jobs(PRODUCAO).get(nome) ?? ''
    const conferencia = bloco.indexOf('pnpm cli producao smtp')
    expect(conferencia, nome).toBeGreaterThan(-1)
    expect(conferencia, nome).toBeLessThan(bloco.indexOf('pnpm supabase config diff'))
    const config = passo(bloco, comando)
    expect(config).toContain(`SMTP_HOST: \${{ ${ESCOLHA} && vars.SMTP_HOST_GOOGLE || 'smtp.resend.com' }}`)
    expect(config).toContain(`SMTP_USER: \${{ ${ESCOLHA} && secrets.SMTP_USER_GOOGLE || secrets.SMTP_USER }}`)
    expect(config).toContain(`SMTP_PASS: \${{ ${ESCOLHA} && secrets.SMTP_PASS_GOOGLE || secrets.SMTP_PASS }}`)
    expect(config).toContain(
      `SMTP_ADMIN_EMAIL: \${{ ${ESCOLHA} && vars.SMTP_ADMIN_EMAIL_GOOGLE || vars.SMTP_ADMIN_EMAIL }}`,
    )
    // A conferência recebe as duas contas, para acusar o Google escolhido sem as variáveis dele (o `||` cairia na
    // Resend sem aviso).
    const smtp = passo(bloco, 'pnpm cli producao smtp')
    for (const nomeDaVariavel of [
      'SMTP_PROVEDOR',
      'SMTP_USER',
      'SMTP_PASS',
      'SMTP_ADMIN_EMAIL',
      'SMTP_SENDER_NAME',
      'SMTP_HOST_GOOGLE',
      'SMTP_USER_GOOGLE',
      'SMTP_PASS_GOOGLE',
      'SMTP_ADMIN_EMAIL_GOOGLE',
    ]) {
      expect(smtp, nomeDaVariavel).toMatch(
        new RegExp(`\\n {10}${nomeDaVariavel}: \\$\\{\\{ (vars|secrets)\\.${nomeDaVariavel} \\}\\}`),
      )
    }
  })

  test.each([
    ['producao.yml', PRODUCAO, 'aplicar'],
    ['producao-primeiro-admin.yml', PRIMEIRO_ADMIN, 'convidar'],
  ])('%s: a conferência sabe qual servidor cobrar', (_nome, texto, job) => {
    const conferir = passo(jobs(texto).get(job) ?? '', 'pnpm cli producao conferir')
    expect(conferir).toContain('SMTP_PROVEDOR: ${{ vars.SMTP_PROVEDOR }}')
    expect(conferir).toContain('SMTP_HOST_GOOGLE: ${{ vars.SMTP_HOST_GOOGLE }}')
    expect(conferir).not.toContain('SMTP_PASS')
  })
})

describe('producao-primeiro-admin.yml', () => {
  test('entradas email, nome e papel (os mesmos cargos do comando), lidas do evento pelo comando', () => {
    expect(PRIMEIRO_ADMIN).toMatch(/\n {6}email:\n {8}description: .+\n {8}required: true\n {8}type: string\n/)
    expect(PRIMEIRO_ADMIN).toMatch(/\n {6}nome:\n {8}description: .+\n {8}required: true\n {8}type: string\n/)
    const opcoes = PAPEIS_INICIAIS.map((papel) => ` {10}- ${papel}\\n`).join('')
    expect(PRIMEIRO_ADMIN).toMatch(new RegExp(`\\n {8}options:\\n${opcoes} {8}default: auditor\\n`))
    expect(PRIMEIRO_ADMIN).toContain('pnpm cli producao primeiro-admin --do-evento')
  })

  test('confere a produção antes de convidar e não aplica nada além do convite', () => {
    const convidar = jobs(PRIMEIRO_ADMIN).get('convidar') ?? ''
    expect(convidar.indexOf('pnpm cli producao conferir')).toBeGreaterThan(-1)
    expect(convidar.indexOf('pnpm cli producao conferir')).toBeLessThan(convidar.indexOf('primeiro-admin --do-evento'))
    expect(convidar).not.toMatch(/db push|config push|producao ajustar/)
  })
})

describe('migrações e o schema tests (P-122)', () => {
  test('nenhuma migração depois da d34_infra cria ou altera objeto do schema tests', () => {
    const pasta = resolve(RAIZ, 'supabase', 'migrations')
    const depois = readdirSync(pasta)
      .filter((nome) => /^\d{14}_.+\.sql$/.test(nome) && nome > '20261024172514_d34_infra.sql')
      .filter((nome) =>
        /\btests\s*\.|\bschema\s+(if\s+not\s+exists\s+)?tests\b/i.test(readFileSync(resolve(pasta, nome), 'utf8')),
      )
    expect(depois).toEqual([])
  })
})
