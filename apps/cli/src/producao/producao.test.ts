/**
 * Comandos `pnpm cli producao …` com dublês (nenhuma rede, nenhum banco): onde podem rodar, o primeiro administrador
 * (recusas, papel gravado, limpeza do convite) e a conferência do Auth e do banco. Nada sensível sai na tela.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { REF_DESENVOLVIMENTO } from '@baly/core/config'
import { rodarPrimeiroAdmin } from '../comandos/producao.ts'
import type { DependenciasDoPrimeiroAdmin } from '../comandos/producao.ts'
import { ErroDeUso } from '../saida.ts'
import { ligarProtecoesDoAuth, PROTECOES_DO_AUTH } from './ajuste.ts'
import { exigirAlvoDaProducao, exigirPoolerDaProducao } from './alvo.ts'
import { avaliarAuth, avaliarBanco, conferirSmtpEscolhido, EMAILS_POR_HORA, smtpEsperado } from './conferencia.ts'
import { MODELOS_DE_EMAIL, WORKFLOW_DE_PRODUCAO, WORKFLOW_DO_PRIMEIRO_ADMIN } from './constantes.ts'
import { criarPrimeiroAdmin, lerPedido, pedidoDoEvento } from './primeiroAdmin.ts'
import type { AuthDoPrimeiroAdmin, BancoDoPrimeiroAdmin, PedidoDoPrimeiroAdmin } from './primeiroAdmin.ts'

const REF = 'abcdefghijklmnopqrst'
const EMAIL = 'ana.souza@teste.local'
const NOME = 'Ana Souza'
// Montada em partes: o `ataque fase0` varre o Git atrás de texto com formato de chave secreta (P-251).
const CHAVE = ['sb', 'secret', 'chave-de-teste-nao-real-123'].join('_')
const SENHA = 'senha-de-teste-do-banco'
const USUARIO = '6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f'

function ambiente(workflow: string, extra: Record<string, string> = {}): Record<string, string> {
  return {
    GITHUB_ACTIONS: 'true',
    GITHUB_REF: 'refs/heads/main',
    GITHUB_WORKFLOW_REF: `Basecode-dev/Baly/${workflow}@refs/heads/main`,
    BALY_REF_PRODUCAO: REF,
    SUPABASE_SECRET_KEY: CHAVE,
    SUPABASE_DB_PASSWORD: SENHA,
    ...extra,
  }
}

describe('onde os comandos de produção rodam', () => {
  test('aceita só o GitHub Actions, na main, pelo workflow certo e com um ref que não é o do dev', () => {
    expect(exigirAlvoDaProducao(ambiente(WORKFLOW_DE_PRODUCAO), WORKFLOW_DE_PRODUCAO)).toEqual({ ref: REF })
  })

  test.each([
    ['fora do Actions', { GITHUB_ACTIONS: '' }, 'só rodam no GitHub Actions'],
    ['outra branch', { GITHUB_REF: 'refs/heads/sprint/producao' }, 'a partir da main'],
    [
      'outro workflow',
      { GITHUB_WORKFLOW_REF: 'Basecode-dev/Baly/.github/workflows/ci.yml@refs/heads/main' },
      'só roda pelo',
    ],
    [
      'workflow de outra branch',
      { GITHUB_WORKFLOW_REF: `Basecode-dev/Baly/${WORKFLOW_DE_PRODUCAO}@refs/heads/x` },
      'só roda pelo',
    ],
    ['ref vazio', { BALY_REF_PRODUCAO: '' }, 'fora do formato'],
    ['ref com maiúscula', { BALY_REF_PRODUCAO: REF.toUpperCase() }, 'fora do formato'],
    ['o ref do dev', { BALY_REF_PRODUCAO: REF_DESENVOLVIMENTO }, 'desenvolvimento (BalySummer)'],
  ])('recusa: %s', (_caso, mudanca, mensagem) => {
    expect(() => exigirAlvoDaProducao({ ...ambiente(WORKFLOW_DE_PRODUCAO), ...mudanca }, WORKFLOW_DE_PRODUCAO)).toThrow(
      mensagem,
    )
  })

  test('o pooler do link precisa ser o do ref de produção, sem senha na URL', () => {
    const certo = `postgresql://postgres.${REF}@aws-0-sa-east-1.pooler.supabase.com:5432/postgres`
    expect(exigirPoolerDaProducao(certo, { ref: REF }).hostname).toBe('aws-0-sa-east-1.pooler.supabase.com')
    for (const errado of [
      `postgresql://postgres.${REF_DESENVOLVIMENTO}@aws-0-sa-east-1.pooler.supabase.com:5432/postgres`,
      `postgresql://postgres.zyxwvutsrqponmlkjihg@aws-0-sa-east-1.pooler.supabase.com:5432/postgres`,
      `postgresql://postgres.${REF}@db.exemplo.com:5432/postgres`,
      `postgresql://postgres.${REF}:segredo@aws-0-sa-east-1.pooler.supabase.com:5432/postgres`,
      `https://postgres.${REF}@aws-0-sa-east-1.pooler.supabase.com/postgres`,
      'não é url',
    ]) {
      expect(() => exigirPoolerDaProducao(errado, { ref: REF })).toThrow(ErroDeUso)
    }
    expect(() =>
      exigirPoolerDaProducao(
        `postgresql://postgres.${REF_DESENVOLVIMENTO}@aws-0-sa-east-1.pooler.supabase.com:5432/postgres`,
        { ref: REF_DESENVOLVIMENTO },
      ),
    ).toThrow(ErroDeUso)
  })
})

describe('pedido do primeiro administrador', () => {
  test('normaliza o e-mail, o nome e o papel (auditor por padrão)', () => {
    expect(lerPedido({ email: '  Ana.Souza@TESTE.local ', nome: '  Ana   Souza ' })).toEqual({
      email: EMAIL,
      nome: NOME,
      papel: 'auditor',
    })
    expect(lerPedido({ email: EMAIL, nome: NOME, papel: 'gestao' }).papel).toBe('gestao')
    expect(lerPedido({ email: EMAIL, nome: NOME, papel: 'logistica' }).papel).toBe('logistica')
  })

  test.each([
    [{ email: 'sem-arroba', nome: NOME }],
    [{ email: EMAIL, nome: 'An' }],
    [{ email: EMAIL, nome: 'Ana <script>' }],
    [{ email: EMAIL, nome: NOME, papel: 'leitura' }],
    [{ email: EMAIL, nome: NOME, papel: 'auditor_senior' }],
  ])('recusa sem repetir o valor: %j', (entrada) => {
    let erro: unknown = null
    try {
      lerPedido(entrada)
    } catch (e) {
      erro = e
    }
    expect(erro).toBeInstanceOf(ErroDeUso)
    expect(String(erro)).not.toContain(entrada.email)
  })

  describe('lido do evento do workflow_dispatch', () => {
    let pasta = ''
    beforeEach(async () => {
      pasta = await mkdtemp(join(tmpdir(), 'baly-evento-'))
    })
    afterEach(async () => {
      await rm(pasta, { recursive: true, force: true })
    })

    test('usa as entradas do evento', async () => {
      const caminho = join(pasta, 'evento.json')
      await writeFile(caminho, JSON.stringify({ inputs: { email: EMAIL, nome: NOME, papel: 'gestao' } }))
      expect(await pedidoDoEvento(caminho)).toEqual({ email: EMAIL, nome: NOME, papel: 'gestao' })
    })

    test('recusa evento sem entradas ou sem arquivo', async () => {
      const caminho = join(pasta, 'evento.json')
      await writeFile(caminho, JSON.stringify({ ref: 'refs/heads/main' }))
      await expect(pedidoDoEvento(caminho)).rejects.toThrow('não traz as entradas')
      await expect(pedidoDoEvento(undefined)).rejects.toThrow('GITHUB_EVENT_PATH')
      await expect(pedidoDoEvento(join(pasta, 'nao-existe.json'))).rejects.toThrow('Não foi possível ler')
    })
  })
})

// ── Dublês do banco e do Auth ─────────────────────────────────────────────────────────────────────────────────────

interface Linha {
  readonly usuario: string
  readonly email: string
  readonly papel: 'auditor' | 'gestao' | 'logistica'
  readonly adm: boolean
  readonly ativado: boolean
  readonly expira: number
}

/** Banco em memória com as mesmas regras de ocupação do `situacao()` real. */
function bancoEmMemoria(linhas: Linha[] = []) {
  const gravados: { pedido: PedidoDoPrimeiroAdmin; usuario: string }[] = []
  const ocupado = (pedido: PedidoDoPrimeiroAdmin) => {
    const cargo = linhas.filter((l) => (pedido.papel === 'auditor' ? l.adm : l.papel === pedido.papel))
    if (cargo.some((l) => l.ativado)) return 'ja_existe' as const
    if (cargo.some((l) => !l.ativado && l.expira > Date.now() && l.email !== pedido.email))
      return 'convite_pendente' as const
    return null
  }
  const gravar = vi.fn<BancoDoPrimeiroAdmin['gravar']>((pedido, usuario) => {
    const antes = ocupado(pedido)
    if (antes !== null) return Promise.resolve({ ok: false as const, motivo: antes })
    gravados.push({ pedido, usuario })
    return Promise.resolve({ ok: true as const, expira_em: '2026-11-06T12:00:00.000Z', reenvio: false })
  })
  const banco: BancoDoPrimeiroAdmin = { conferir: (pedido) => Promise.resolve(ocupado(pedido)), gravar }
  return { banco, gravar, gravados }
}

function authDuble(resposta: Awaited<ReturnType<AuthDoPrimeiroAdmin['convidar']>>) {
  const convidar = vi.fn<AuthDoPrimeiroAdmin['convidar']>(() => Promise.resolve(resposta))
  const apagar = vi.fn<AuthDoPrimeiroAdmin['apagar']>(() => Promise.resolve())
  const auth: AuthDoPrimeiroAdmin = { convidar, apagar }
  return { auth, convidar, apagar }
}

const CONVITE_NOVO = { ok: true as const, usuario_id: USUARIO, novo: true }

describe('criarPrimeiroAdmin', () => {
  const pedido: PedidoDoPrimeiroAdmin = { email: EMAIL, nome: NOME, papel: 'auditor' }

  test('sucesso: grava auditor com adm e convite de 24 h', async () => {
    const { banco, gravados } = bancoEmMemoria()
    const { auth, convidar } = authDuble(CONVITE_NOVO)
    const r = await criarPrimeiroAdmin(pedido, { banco, auth })
    expect(r).toEqual({ ok: true, papel: 'auditor', adm: true, expira_em: '2026-11-06T12:00:00.000Z', reenvio: false })
    expect(convidar).toHaveBeenCalledWith(EMAIL)
    expect(gravados).toEqual([{ pedido, usuario: USUARIO }])
  })

  test.each(['gestao', 'logistica'] as const)('primeira %s: grava o papel sem adm', async (papel) => {
    const { banco, gravados } = bancoEmMemoria()
    const r = await criarPrimeiroAdmin({ ...pedido, papel }, { banco, auth: authDuble(CONVITE_NOVO).auth })
    expect(r).toMatchObject({ ok: true, papel, adm: false })
    expect(gravados[0]?.pedido.papel).toBe(papel)
  })

  test('logística ativa recusa a segunda pelo CI (as próximas vêm pela gestão)', async () => {
    const ativa = {
      usuario: 'l',
      email: 'log@teste.local',
      papel: 'logistica',
      adm: false,
      ativado: true,
      expira: 0,
    } as const
    const { banco } = bancoEmMemoria([ativa])
    const { auth, convidar } = authDuble(CONVITE_NOVO)
    expect(await criarPrimeiroAdmin({ ...pedido, papel: 'logistica' }, { banco, auth })).toEqual({
      ok: false,
      motivo: 'ja_existe',
    })
    expect(convidar).not.toHaveBeenCalled()
  })

  test('já existe administrador ativo: recusa sem convidar ninguém', async () => {
    const outro = {
      usuario: 'x',
      email: 'outra@teste.local',
      papel: 'auditor',
      adm: true,
      ativado: true,
      expira: 0,
    } as const
    const { banco, gravados } = bancoEmMemoria([outro])
    const { auth, convidar } = authDuble(CONVITE_NOVO)
    expect(await criarPrimeiroAdmin(pedido, { banco, auth })).toEqual({ ok: false, motivo: 'ja_existe' })
    expect(convidar).not.toHaveBeenCalled()
    expect(gravados).toEqual([])
  })

  test('convite de outra pessoa no prazo: recusa; vencido ou da mesma pessoa: segue', async () => {
    const pendente = { usuario: 'x', email: 'outra@teste.local', papel: 'auditor', adm: true, ativado: false } as const
    const { auth } = authDuble(CONVITE_NOVO)
    const noPrazo = bancoEmMemoria([{ ...pendente, expira: Date.now() + 3600_000 }])
    expect(await criarPrimeiroAdmin(pedido, { banco: noPrazo.banco, auth })).toEqual({
      ok: false,
      motivo: 'convite_pendente',
    })
    const vencido = bancoEmMemoria([{ ...pendente, expira: Date.now() - 1000 }])
    expect((await criarPrimeiroAdmin(pedido, { banco: vencido.banco, auth })).ok).toBe(true)
    const mesmaPessoa = bancoEmMemoria([{ ...pendente, email: EMAIL, expira: Date.now() + 3600_000 }])
    expect((await criarPrimeiroAdmin(pedido, { banco: mesmaPessoa.banco, auth })).ok).toBe(true)
  })

  test('gestão ativa não impede o primeiro administrador (e vice-versa)', async () => {
    const gestao = {
      usuario: 'g',
      email: 'gestao@teste.local',
      papel: 'gestao',
      adm: false,
      ativado: true,
      expira: 0,
    } as const
    const { banco } = bancoEmMemoria([gestao])
    expect((await criarPrimeiroAdmin(pedido, { banco, auth: authDuble(CONVITE_NOVO).auth })).ok).toBe(true)
    const gestaoDeNovo = await criarPrimeiroAdmin(
      { ...pedido, papel: 'gestao' },
      { banco, auth: authDuble(CONVITE_NOVO).auth },
    )
    expect(gestaoDeNovo).toEqual({ ok: false, motivo: 'ja_existe' })
  })

  test('o banco recusa depois do convite: apaga a conta recém-criada (e só ela)', async () => {
    const { banco, gravar } = bancoEmMemoria()
    gravar.mockResolvedValueOnce({ ok: false, motivo: 'ja_existe' })
    const novo = authDuble(CONVITE_NOVO)
    expect(await criarPrimeiroAdmin(pedido, { banco, auth: novo.auth })).toEqual({ ok: false, motivo: 'ja_existe' })
    expect(novo.apagar).toHaveBeenCalledWith(USUARIO)

    gravar.mockResolvedValueOnce({ ok: false, motivo: 'usuario_invalido' })
    const reenvio = authDuble({ ok: true, usuario_id: USUARIO, novo: false })
    await criarPrimeiroAdmin(pedido, { banco, auth: reenvio.auth })
    expect(reenvio.apagar).not.toHaveBeenCalled()
  })

  test('o Auth recusa o convite: nada é gravado', async () => {
    const { banco, gravados } = bancoEmMemoria()
    const { auth } = authDuble({ ok: false, motivo: 'email_indisponivel' })
    expect(await criarPrimeiroAdmin(pedido, { banco, auth })).toEqual({ ok: false, motivo: 'email_indisponivel' })
    expect(gravados).toEqual([])
  })
})

describe('producao primeiro-admin (comando)', () => {
  let saida = ''
  beforeEach(() => {
    saida = ''
    const capturar = (texto: string | Uint8Array) => {
      saida += String(texto)
      return true
    }
    vi.spyOn(process.stdout, 'write').mockImplementation(capturar)
    vi.spyOn(process.stderr, 'write').mockImplementation(capturar)
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  function dependencias(banco: BancoDoPrimeiroAdmin, auth: AuthDoPrimeiroAdmin) {
    const fechar = vi.fn(() => Promise.resolve())
    const abrirBanco = vi.fn<DependenciasDoPrimeiroAdmin['abrirBanco']>(() => Promise.resolve({ banco, fechar }))
    const criarAuth = vi.fn<DependenciasDoPrimeiroAdmin['auth']>(() => auth)
    const deps: DependenciasDoPrimeiroAdmin = { abrirBanco, auth: criarAuth }
    return { deps, abrirBanco, criarAuth, fechar }
  }

  const ARGS = ['--email', EMAIL, '--nome', NOME]

  test('recusa fora do Actions e contra o dev antes de abrir banco ou Auth', async () => {
    for (const env of [
      { ...ambiente(WORKFLOW_DO_PRIMEIRO_ADMIN), GITHUB_ACTIONS: '' },
      { ...ambiente(WORKFLOW_DO_PRIMEIRO_ADMIN), BALY_REF_PRODUCAO: REF_DESENVOLVIMENTO },
      ambiente(WORKFLOW_DE_PRODUCAO),
    ]) {
      const { deps, abrirBanco, criarAuth } = dependencias(bancoEmMemoria().banco, authDuble(CONVITE_NOVO).auth)
      await expect(rodarPrimeiroAdmin('.', ARGS, env, deps)).rejects.toThrow(ErroDeUso)
      expect(abrirBanco).not.toHaveBeenCalled()
      expect(criarAuth).not.toHaveBeenCalled()
    }
  })

  test('recusa sem a chave secreta da produção', async () => {
    const { deps, abrirBanco } = dependencias(bancoEmMemoria().banco, authDuble(CONVITE_NOVO).auth)
    const env = { ...ambiente(WORKFLOW_DO_PRIMEIRO_ADMIN), SUPABASE_SECRET_KEY: '' }
    await expect(rodarPrimeiroAdmin('.', ARGS, env, deps)).rejects.toThrow('SUPABASE_SECRET_KEY')
    expect(abrirBanco).not.toHaveBeenCalled()
  })

  test('sucesso: grava o papel certo e imprime só o e-mail mascarado', async () => {
    const { banco, gravados } = bancoEmMemoria()
    const { deps, criarAuth, fechar } = dependencias(banco, authDuble(CONVITE_NOVO).auth)
    expect(await rodarPrimeiroAdmin('.', ARGS, ambiente(WORKFLOW_DO_PRIMEIRO_ADMIN), deps)).toBe(0)
    expect(gravados).toEqual([{ pedido: { email: EMAIL, nome: NOME, papel: 'auditor' }, usuario: USUARIO }])
    expect(criarAuth).toHaveBeenCalledWith({ ref: REF }, CHAVE)
    expect(fechar).toHaveBeenCalled()
    expect(saida).toContain('a***@teste.local')
    expect(saida).toContain('auditor com adm (administrador)')
    for (const sensivel of [EMAIL, 'ana.souza', NOME, CHAVE, SENHA, USUARIO]) expect(saida).not.toContain(sensivel)
  })

  test('--json também sem dado sensível; recusa sai com código 1', async () => {
    const ativo = {
      usuario: 'x',
      email: 'outra@teste.local',
      papel: 'auditor',
      adm: true,
      ativado: true,
      expira: 0,
    } as const
    const { deps } = dependencias(bancoEmMemoria([ativo]).banco, authDuble(CONVITE_NOVO).auth)
    expect(await rodarPrimeiroAdmin('.', [...ARGS, '--json'], ambiente(WORKFLOW_DO_PRIMEIRO_ADMIN), deps)).toBe(1)
    expect(JSON.parse(saida)).toMatchObject({ ok: false, erro: 'ja_existe' })
    for (const sensivel of [EMAIL, NOME, CHAVE, SENHA, 'outra@teste.local']) expect(saida).not.toContain(sensivel)
  })

  test('exige --do-evento ou --email/--nome, nunca os dois', async () => {
    const { deps } = dependencias(bancoEmMemoria().banco, authDuble(CONVITE_NOVO).auth)
    const env = ambiente(WORKFLOW_DO_PRIMEIRO_ADMIN)
    await expect(rodarPrimeiroAdmin('.', [], env, deps)).rejects.toThrow('--do-evento')
    await expect(rodarPrimeiroAdmin('.', [...ARGS, '--do-evento'], env, deps)).rejects.toThrow('--do-evento')
  })
})

// ── Conferência e ajustes ─────────────────────────────────────────────────────────────────────────────────────────

const SEGREDOS_NA_RESPOSTA = { smtp_pass: 'senha-do-relay-123', security_captcha_secret: '0x4AAAAsegredo-turnstile' }

function authCerto(): Record<string, unknown> {
  const modelos = Object.fromEntries(
    Object.keys(MODELOS_DE_EMAIL).flatMap((m) => [
      [`mailer_templates_${m}_content`, '<p>{{ .Token }}</p>'],
      [`mailer_subjects_${m}`, 'Assunto · Baly Energia Boa Sempre Volta'],
    ]),
  )
  return {
    mailer_otp_length: 10,
    mailer_otp_exp: 600,
    mailer_autoconfirm: false,
    external_email_enabled: true,
    external_anonymous_users_enabled: false,
    security_captcha_enabled: true,
    security_captcha_provider: 'turnstile',
    security_sb_forwarded_for_enabled: true,
    password_hibp_enabled: true,
    password_min_length: 8,
    mfa_totp_enroll_enabled: true,
    mfa_totp_verify_enabled: true,
    hook_send_email_enabled: false,
    smtp_host: 'smtp.resend.com',
    smtp_port: '587',
    smtp_admin_email: 'nao-responda@teste.local',
    smtp_user: 'resend',
    rate_limit_email_sent: EMAILS_POR_HORA,
    site_url: 'https://promobaly.com.br',
    ...modelos,
    ...SEGREDOS_NA_RESPOSTA,
  }
}

describe('conferência do Auth', () => {
  test('a produção configurada passa em tudo, e nenhum segredo ou e-mail aparece no resultado', () => {
    const achados = avaliarAuth(authCerto())
    expect(achados.filter((a) => !a.ok)).toEqual([])
    const texto = JSON.stringify(achados)
    for (const valor of [...Object.values(SEGREDOS_NA_RESPOSTA), 'nao-responda@teste.local']) {
      expect(texto).not.toContain(valor)
    }
  })

  test.each([
    ['encaminhamento de IP desligado', { security_sb_forwarded_for_enabled: false }, 'auth.encaminhamento_de_ip'],
    ['senha vazada desligada', { password_hibp_enabled: false }, 'auth.senha_vazada'],
    ['código de 8 dígitos', { mailer_otp_length: 8 }, 'auth.codigo_10_digitos'],
    ['sem SMTP próprio', { smtp_host: null }, 'auth.smtp_servidor'],
    ['no Google com a Resend escolhida', { smtp_host: 'smtp-relay.gmail.com' }, 'auth.smtp_servidor'],
    ['hook do dev ligado', { hook_send_email_enabled: true }, 'auth.sem_hook_de_email'],
    ['site do dev', { site_url: 'http://localhost:3000' }, 'auth.site'],
    ['limite de e-mails do dev', { rate_limit_email_sent: 2 }, 'auth.emails_por_hora'],
    [
      'modelo padrão com link',
      { mailer_templates_invite_content: '<a href="{{ .ConfirmationURL }}">' },
      'auth.modelo_invite',
    ],
  ])('acusa: %s', (_caso, mudanca, item) => {
    const falhas = avaliarAuth({ ...authCerto(), ...mudanca }).filter((a) => !a.ok)
    expect(falhas.map((a) => a.item)).toEqual([item])
  })

  // 09/11: o Google como principal e a Resend de reserva; a conferência cobra o servidor do serviço escolhido.
  test('com o Google escolhido, cobra o servidor dele; sem escolha válida, acusa', () => {
    const google = smtpEsperado({ SMTP_PROVEDOR: 'google', SMTP_HOST_GOOGLE: 'smtp-relay.gmail.com' })
    expect(google).toEqual({ provedor: 'google', host: 'smtp-relay.gmail.com' })
    const noGoogle = { ...authCerto(), smtp_host: 'smtp-relay.gmail.com', smtp_user: 'nao-responda@teste.local' }
    expect(avaliarAuth(noGoogle, google).filter((a) => !a.ok)).toEqual([])
    expect(
      avaliarAuth(authCerto(), google)
        .filter((a) => !a.ok)
        .map((a) => a.item),
    ).toEqual(['auth.smtp_servidor'])
    expect(
      avaliarAuth(authCerto(), null)
        .filter((a) => !a.ok)
        .map((a) => a.item),
    ).toEqual(['auth.smtp_servidor'])
  })

  test.each([
    [{}, { provedor: 'resend', host: 'smtp.resend.com' }],
    [
      { SMTP_PROVEDOR: 'resend', SMTP_HOST_GOOGLE: 'smtp.gmail.com' },
      { provedor: 'resend', host: 'smtp.resend.com' },
    ],
    [
      { SMTP_PROVEDOR: 'google', SMTP_HOST_GOOGLE: 'smtp.gmail.com' },
      { provedor: 'google', host: 'smtp.gmail.com' },
    ],
    [{ SMTP_PROVEDOR: 'google' }, null],
    [{ SMTP_PROVEDOR: 'Google', SMTP_HOST_GOOGLE: 'smtp.gmail.com' }, null],
    [{ SMTP_PROVEDOR: ' google', SMTP_HOST_GOOGLE: 'smtp.gmail.com' }, null],
  ])('o servidor esperado de %j', (env, esperado) => {
    expect(smtpEsperado(env)).toEqual(esperado)
  })
})

describe('producao smtp: o serviço escolhido antes do config push (09/11)', () => {
  const RESEND = {
    SMTP_USER: 'resend',
    SMTP_PASS: 're_ChaveFicticia_123456789',
    SMTP_ADMIN_EMAIL: 'nao-responda@email.teste.local',
    SMTP_SENDER_NAME: 'Baly Energia Boa Sempre Volta',
  }
  const GOOGLE = {
    SMTP_HOST_GOOGLE: 'smtp-relay.gmail.com',
    SMTP_USER_GOOGLE: 'nao-responda@teste.local',
    SMTP_PASS_GOOGLE: 'abcdefghijklmnop',
    SMTP_ADMIN_EMAIL_GOOGLE: 'nao-responda@teste.local',
  }

  test('google com as variáveis dele → ok, com o serviço e o servidor, sem senha nem e-mail inteiro', () => {
    const achado = conferirSmtpEscolhido({ ...RESEND, ...GOOGLE, SMTP_PROVEDOR: 'google' })
    expect(achado.ok).toBe(true)
    expect(achado.detalhe).toContain('google')
    expect(achado.detalhe).toContain('smtp-relay.gmail.com')
    for (const valor of [GOOGLE.SMTP_PASS_GOOGLE, RESEND.SMTP_PASS, GOOGLE.SMTP_ADMIN_EMAIL_GOOGLE]) {
      expect(achado.detalhe).not.toContain(valor)
    }
  })

  test('sem escolha, a Resend de antes; com o Google escolhido e sem as variáveis dele, para com os nomes', () => {
    expect(conferirSmtpEscolhido(RESEND)).toMatchObject({ ok: true })
    const semGoogle = conferirSmtpEscolhido({ ...RESEND, SMTP_PROVEDOR: 'google' })
    expect(semGoogle.ok).toBe(false)
    expect(semGoogle.detalhe).toContain('SMTP_PASS_GOOGLE')
    expect(semGoogle.detalhe).not.toContain(RESEND.SMTP_PASS)
    expect(conferirSmtpEscolhido({}).ok).toBe(false)
  })
})

describe('conferência do banco', () => {
  const certo = {
    aplicadas: ['20261006232225', '20261024172514'],
    schemaTests: false,
    comAuthDoUsuario: [],
    definerSemSearchPath: [],
    tabelasSemRls: [],
  }

  test('migrações iguais às do repositório e invariantes em dia', () => {
    expect(avaliarBanco(certo, ['20261006232225', '20261024172514']).filter((a) => !a.ok)).toEqual([])
  })

  test('acusa migração faltando, aplicada fora do repositório, schema tests e função fora da D34', () => {
    const falhas = avaliarBanco(
      { ...certo, aplicadas: ['20261006232225', '20991231000000'], schemaTests: true, comAuthDoUsuario: ['private.x'] },
      ['20261006232225', '20261024172514'],
    ).filter((a) => !a.ok)
    expect(falhas.map((a) => a.item)).toEqual(['banco.migracoes', 'banco.schema_tests', 'banco.auth_do_usuario'])
    expect(falhas[0]?.detalhe).toContain('faltam 20261024172514')
    expect(falhas[0]?.detalhe).toContain('20991231000000')
  })

  test('repositório sem migrações nunca passa', () => {
    expect(avaliarBanco({ ...certo, aplicadas: [] }, [])[0]?.ok).toBe(false)
  })
})

describe('ajustes do Auth', () => {
  test('PATCH com só os dois campos, pelo ref da produção; a falha não repete o token', async () => {
    const buscar = vi.fn<typeof fetch>(() => Promise.resolve(new Response(null, { status: 200 })))
    await ligarProtecoesDoAuth({ ref: REF }, 'sbp_token-de-teste', buscar)
    const [url, init] = buscar.mock.calls[0] ?? []
    expect(url).toBe(`https://api.supabase.com/v1/projects/${REF}/config/auth`)
    expect(init?.method).toBe('PATCH')
    expect(JSON.parse(typeof init?.body === 'string' ? init.body : '')).toEqual(PROTECOES_DO_AUTH)
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer sbp_token-de-teste')

    buscar.mockResolvedValueOnce(new Response('{"message":"x"}', { status: 402 }))
    const erro: unknown = await ligarProtecoesDoAuth({ ref: REF }, 'sbp_token-de-teste', buscar).catch(
      (e: unknown) => e,
    )
    expect(erro).toBeInstanceOf(ErroDeUso)
    expect(String(erro)).toContain('HTTP 402')
    expect(String(erro)).not.toContain('sbp_')
  })
})
