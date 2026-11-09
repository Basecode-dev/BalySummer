/**
 * `pnpm cli producao …` (frente de produção; D37, P-122, P-185): comandos que só rodam nos workflows de produção do
 * GitHub Actions, contra o ref de `BALY_REF_PRODUCAO` e nunca o do dev (`producao/alvo.ts`). Nas máquinas da equipe,
 * recusam antes de ler qualquer credencial. A saída tem só nomes, números e o e-mail mascarado.
 *
 * - `producao ajustar`: depois do `db push` e do `config push`, tira o schema `tests` e liga o encaminhamento de IP e
 *   a senha vazada no Auth (`producao/ajuste.ts`).
 * - `producao conferir`: conferência só de leitura do banco e do Auth (`producao/conferencia.ts`).
 * - `producao smtp` (09/11): confere as variáveis do SMTP escolhido (Google ou Resend) antes do `config push`.
 * - `producao primeiro-admin`: convida o primeiro administrador ou a primeira gestão (`producao/primeiroAdmin.ts`).
 */
import { parseArgs } from 'node:util'
import { mascararEmail } from '@baly/core/cripto'
import type { FonteDeEnv } from '@baly/core/config'
import { lerMigracoes, versaoDaMigracao } from '../banco/arquivos.ts'
import type { Comando } from '../comando.ts'
import { tirarSchemaTests, ligarProtecoesDoAuth } from '../producao/ajuste.ts'
import type { AlvoDaProducao } from '../producao/alvo.ts'
import { conectarNaProducao, exigirAlvoDaProducao, senhaDoBanco } from '../producao/alvo.ts'
import {
  avaliarAuth,
  avaliarBanco,
  conferirSmtpEscolhido,
  lerAuth,
  lerDadosDoBanco,
  smtpEsperado,
  tokenDeGestao,
} from '../producao/conferencia.ts'
import type { Achado } from '../producao/conferencia.ts'
import { WORKFLOW_DE_PRODUCAO, WORKFLOW_DO_PRIMEIRO_ADMIN } from '../producao/constantes.ts'
import {
  authDaProducao,
  bancoDaProducao,
  criarPrimeiroAdmin,
  lerPedido,
  pedidoDoEvento,
} from '../producao/primeiroAdmin.ts'
import type {
  AuthDoPrimeiroAdmin,
  BancoDoPrimeiroAdmin,
  MotivoDaRecusa,
  PapelInicial,
  PedidoDoPrimeiroAdmin,
} from '../producao/primeiroAdmin.ts'
import { ErroDeUso, escrever, escreverErro, escreverJson } from '../saida.ts'

/** Os dois workflows podem conferir (o do primeiro administrador confere antes de convidar). */
function alvoDeQualquerWorkflow(env: FonteDeEnv): AlvoDaProducao {
  const doPrimeiroAdmin = env.GITHUB_WORKFLOW_REF?.includes(WORKFLOW_DO_PRIMEIRO_ADMIN) === true
  return exigirAlvoDaProducao(env, doPrimeiroAdmin ? WORKFLOW_DO_PRIMEIRO_ADMIN : WORKFLOW_DE_PRODUCAO)
}

function imprimirAchados(achados: readonly Achado[], json: boolean): number {
  const ok = achados.every((a) => a.ok)
  if (json) escreverJson({ ok, achados })
  else {
    for (const a of achados) escrever(`${a.ok ? '✓' : '✗'} ${a.item}: ${a.detalhe}`)
    escrever(ok ? 'Produção conferida: tudo certo.' : 'Produção com problema: veja os itens marcados com ✗.')
  }
  return ok ? 0 : 1
}

// ── producao conferir ─────────────────────────────────────────────────────────────────────────────────────────────

export const conferirComando: Comando = {
  uso: 'producao conferir [--json]',
  resumo: 'Só no CI de produção: confere (só leitura) migrações, schema tests, D34 e o Auth',
  async executar({ raiz, args }) {
    const { values } = parseArgs({ args: [...args], options: { json: { type: 'boolean', default: false } } })
    const env = process.env
    const alvo = alvoDeQualquerWorkflow(env)
    const token = tokenDeGestao(env.SUPABASE_ACCESS_TOKEN)
    const sql = await conectarNaProducao(raiz, alvo, senhaDoBanco(env))
    try {
      const [dados, migracoes, auth] = await Promise.all([
        lerDadosDoBanco(sql),
        lerMigracoes(raiz),
        lerAuth(alvo, token),
      ])
      const locais = migracoes.map((m) => versaoDaMigracao(m.caminho)).filter((v) => v !== null)
      // 09/11: o servidor SMTP cobrado é o do serviço escolhido (`SMTP_PROVEDOR`, Google ou Resend).
      return imprimirAchados([...avaliarBanco(dados, locais), ...avaliarAuth(auth, smtpEsperado(env))], values.json)
    } finally {
      await sql.end({ timeout: 5 })
    }
  },
}

// ── producao smtp ─────────────────────────────────────────────────────────────────────────────────────────────────

export const smtpComando: Comando = {
  uso: 'producao smtp [--json]',
  resumo: 'Só no CI de produção: confere as variáveis do SMTP escolhido (Google ou Resend) antes do config push',
  executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { json: { type: 'boolean', default: false } } })
    const env = process.env
    exigirAlvoDaProducao(env, WORKFLOW_DE_PRODUCAO)
    return Promise.resolve(imprimirAchados([conferirSmtpEscolhido(env)], values.json))
  },
}

// ── producao ajustar ──────────────────────────────────────────────────────────────────────────────────────────────

export const ajustarComando: Comando = {
  uso: 'producao ajustar',
  resumo: 'Só no CI de produção: tira o schema tests (P-122) e liga encaminhamento de IP e senha vazada no Auth',
  async executar({ raiz, args }) {
    if (args.length > 0) throw new ErroDeUso('producao ajustar não recebe opções.')
    const env = process.env
    const alvo = exigirAlvoDaProducao(env, WORKFLOW_DE_PRODUCAO)
    const token = tokenDeGestao(env.SUPABASE_ACCESS_TOKEN)
    const sql = await conectarNaProducao(raiz, alvo, senhaDoBanco(env))
    try {
      const tests = await tirarSchemaTests(sql)
      escrever(tests === 'removido' ? '✓ Schema tests removido (P-122).' : '✓ Schema tests já não existia.')
    } finally {
      await sql.end({ timeout: 5 })
    }
    await ligarProtecoesDoAuth(alvo, token)
    escrever('✓ Auth: encaminhamento de IP (Sb-Forwarded-For) e recusa de senha vazada ligados.')
    return 0
  },
}

// ── producao primeiro-admin ───────────────────────────────────────────────────────────────────────────────────────

export interface DependenciasDoPrimeiroAdmin {
  abrirBanco(
    raiz: string,
    alvo: AlvoDaProducao,
    senha: string,
  ): Promise<{ readonly banco: BancoDoPrimeiroAdmin; fechar(): Promise<void> }>
  auth(alvo: AlvoDaProducao, chaveSecreta: string): AuthDoPrimeiroAdmin
}

const DEPENDENCIAS_REAIS: DependenciasDoPrimeiroAdmin = {
  async abrirBanco(raiz, alvo, senha) {
    const sql = await conectarNaProducao(raiz, alvo, senha)
    return { banco: bancoDaProducao(sql), fechar: () => sql.end({ timeout: 5 }) }
  },
  auth: authDaProducao,
}

const CARGOS: Readonly<Record<PapelInicial, string>> = {
  auditor: 'auditor com adm (administrador)',
  gestao: 'gestão',
  logistica: 'logística',
}

const MENSAGENS: Readonly<Record<MotivoDaRecusa, string>> = {
  ja_existe: 'Já existe esse cargo ativo na produção (conta que aceitou o convite): nada foi feito.',
  convite_pendente:
    'Há um convite no prazo (24 h) para outra pessoa nesse cargo: peça que ela aceite ou espere vencer. Nada foi feito.',
  email_indisponivel:
    'Este e-mail já tem conta na produção (participante, cadastro em andamento ou outro papel na equipe): use outro.',
  usuario_invalido: 'O Auth não confirmou o convite recém-criado: nada foi gravado. Rode o workflow de novo.',
  auth_recusou: 'O Auth recusou o convite: nada foi gravado.',
}

function lerOpcoes(args: readonly string[]) {
  const { values } = parseArgs({
    args: [...args],
    options: {
      email: { type: 'string' },
      nome: { type: 'string' },
      papel: { type: 'string' },
      'do-evento': { type: 'boolean', default: false },
      json: { type: 'boolean', default: false },
    },
  })
  const manual = values.email !== undefined || values.nome !== undefined || values.papel !== undefined
  if (values['do-evento'] === manual) {
    throw new ErroDeUso(
      'Use --do-evento (entradas do workflow) ou --email <e> --nome <n> [--papel auditor|gestao|logistica].',
    )
  }
  return values
}

/** Corpo do comando, com as dependências injetáveis (testes com dublês: nenhuma rede, nenhum banco). */
export async function rodarPrimeiroAdmin(
  raiz: string,
  args: readonly string[],
  env: FonteDeEnv,
  deps: DependenciasDoPrimeiroAdmin = DEPENDENCIAS_REAIS,
): Promise<number> {
  const opcoes = lerOpcoes(args)
  // O alvo vem antes de qualquer credencial: fora do Actions, ou contra o dev, nada é lido nem conectado.
  const alvo = exigirAlvoDaProducao(env, WORKFLOW_DO_PRIMEIRO_ADMIN)
  const pedido: PedidoDoPrimeiroAdmin = opcoes['do-evento']
    ? await pedidoDoEvento(env.GITHUB_EVENT_PATH)
    : lerPedido({ email: opcoes.email, nome: opcoes.nome, papel: opcoes.papel })
  const chave = env.SUPABASE_SECRET_KEY ?? ''
  if (!/^sb_secret_\S{10,}$/.test(chave)) {
    throw new ErroDeUso('SUPABASE_SECRET_KEY ausente no environment de produção (chave secreta sb_secret_ do projeto).')
  }
  const conexao = await deps.abrirBanco(raiz, alvo, senhaDoBanco(env))
  try {
    const resultado = await criarPrimeiroAdmin(pedido, { banco: conexao.banco, auth: deps.auth(alvo, chave) })
    const cargo = CARGOS[pedido.papel]
    if (opcoes.json) {
      escreverJson(
        resultado.ok
          ? {
              ok: true,
              dados: {
                email: mascararEmail(pedido.email),
                papel: resultado.papel,
                adm: resultado.adm,
                expira_em: resultado.expira_em,
                reenvio: resultado.reenvio,
              },
            }
          : { ok: false, erro: resultado.motivo, mensagem: MENSAGENS[resultado.motivo], codigo: resultado.codigo },
      )
    } else if (resultado.ok) {
      escrever(
        [
          `✓ Convite ${resultado.reenvio ? 'reenviado' : 'enviado'} para ${mascararEmail(pedido.email)}: ${cargo}.`,
          `  A pessoa abre /admin/convite, digita o e-mail e o código (vale 10 minutos), cria a senha e cadastra o`,
          `  autenticador. O convite vale até ${resultado.expira_em}; o papel só vale depois do autenticador.`,
        ].join('\n'),
      )
    } else {
      const codigo = resultado.codigo === undefined ? '' : ` (código do Auth: ${resultado.codigo})`
      escreverErro(`✗ ${MENSAGENS[resultado.motivo]}${codigo}`)
    }
    return resultado.ok ? 0 : 1
  } finally {
    await conexao.fechar()
  }
}

export const primeiroAdminComando: Comando = {
  uso: 'producao primeiro-admin (--do-evento | --email <e> --nome <n> [--papel auditor|gestao|logistica]) [--json]',
  resumo: 'Só no CI de produção: convida o 1º administrador (auditor com adm), a 1ª gestão ou a 1ª logística (P-185)',
  executar: ({ raiz, args }) => rodarPrimeiroAdmin(raiz, args, process.env),
}

export const comandosDaProducao = {
  conferir: conferirComando,
  smtp: smtpComando,
  ajustar: ajustarComando,
  primeiroAdmin: primeiroAdminComando,
}
