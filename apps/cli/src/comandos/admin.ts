/**
 * `pnpm cli admin <ação>` (frente A; S-02): a equipe pela CLI, com os mesmos serviços que o painel vai usar. Senha e
 * códigos vêm pela entrada padrão (nunca em argumento); a sessão fica em `…\sessoes\<frente>\equipe\<rótulo>.json`,
 * só de contas de teste. O TOTP de teste sai do cofre do dev (`apps/cli/src/dev/`); nada sensível é impresso: nem
 * token, nem código, nem segredo ou QR do TOTP, nem CPF.
 *
 * Contrato com o Roteiro 2 da frente M: `admin entrar --email <e> --turnstile <t> --json` (senha pela entrada padrão)
 * imprime `{proximo}` quando falta cadastrar o TOTP e `{sessao_expira_em}` depois do TOTP; `admin mfa` (cadastrar e
 * confirmar de uma vez) imprime `{mfa_ativo: true}`.
 */
import { randomBytes } from 'node:crypto'
import { parseArgs } from 'node:util'
import { admin, equipe } from '@baly/core/admin'
import { ok } from '@baly/core/nucleo'
import { gerarDadosSinteticos } from '../ataques/personas.ts'
import type { Comando } from '../comando.ts'
import { exigirAmbienteDeDesenvolvimento } from '../dev/ambiente.ts'
import {
  codigoDoConvitePeloDev,
  codigoTotpDaPersona,
  consultaPeloBanco,
  dependenciasComCofreDaPersona,
} from '../dev/equipe.ts'
import { ErroDeUso } from '../saida.ts'
import { ambienteDaEquipe, comGuardaDoDev, guardarSessaoDaEquipe, sessaoDaPersona } from './adminCli.ts'
import {
  exigirOpcao,
  imprimirResultado,
  linhasDaEntrada,
  OPCOES_COMUNS,
  OPCOES_TURNSTILE,
  sessaoDoEmail,
  tokenTurnstile,
} from './contaCli.ts'
import { contextoDaSessao, contextoDoServico, exigirEmailDeTeste, gravarSessao, lerSessao } from './contaSessao.ts'
import type { SessaoDaCli } from './contaSessao.ts'

const minusculo = (email: string) => email.trim().toLowerCase()

/** O que identifica a persona para regravar a sessão (sem os tokens antigos). */
function baseDaPersona(sessao: SessaoDaCli) {
  return {
    versao: 1 as const,
    email: sessao.email,
    contexto: sessao.contexto,
    ...(sessao.senha_de_teste === undefined ? {} : { senha_de_teste: sessao.senha_de_teste }),
  }
}

const entrar: Comando = {
  uso: 'admin entrar [--email <e>]  (entrada padrão: senha; 2ª linha opcional: código do autenticador)',
  resumo: 'Entra no painel (Q1 + Q2): senha + Turnstile e depois o TOTP (no dev, o da persona de teste)',
  async executar({ raiz, args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, ...OPCOES_TURNSTILE, email: { type: 'string' } },
    })
    return comGuardaDoDev(values.json, async () => {
      const amb = ambienteDaEquipe()
      const gravada = lerSessao(amb.pasta, values.sessao)
      const email = minusculo(values.email ?? gravada?.email ?? '')
      if (email === '') throw new ErroDeUso('Informe --email.')
      exigirEmailDeTeste(email)
      const anterior = sessaoDoEmail(gravada, email)
      const [digitada = '', totpDigitado = ''] = await linhasDaEntrada()
      const senha = digitada === '' ? anterior?.senha_de_teste : digitada
      if (senha === undefined) throw new ErroDeUso('Passe a senha pela entrada padrão (nunca como argumento).')
      const contexto = contextoDaSessao(anterior)
      const ctx = contextoDoServico(contexto)
      const base = {
        versao: 1 as const,
        email,
        contexto,
        ...(anterior?.senha_de_teste === undefined ? {} : { senha_de_teste: anterior.senha_de_teste }),
      }

      const passo1 = await equipe.entrar(amb.deps, {
        entrada: { email, senha, ...tokenTurnstile(values, amb.env) },
        ctx,
      })
      if (!passo1.ok) return imprimirResultado(passo1, values.json, () => '')
      const aal1 = await guardarSessaoDaEquipe(amb, values.sessao, base, passo1.dados.sessao)
      if (passo1.dados.proximo === 'cadastrar_totp') {
        return imprimirResultado(
          ok({ proximo: passo1.dados.proximo }),
          values.json,
          () => 'Senha conferida. Cadastre o autenticador: pnpm cli admin mfa (sessão salva).',
        )
      }

      const totp =
        totpDigitado.trim() === ''
          ? (
              await codigoTotpDaPersona(
                amb.env,
                { pasta: amb.pasta, rotulo: values.sessao, userId: aal1.user_id ?? '' },
                consultaPeloBanco(raiz, process.env),
              )
            ).codigo
          : totpDigitado.trim()
      const passo2 = await equipe.entrarTotp(amb.deps, {
        entrada: { totp },
        token: passo1.dados.sessao.access_token,
        ctx,
      })
      if (!passo2.ok) return imprimirResultado(passo2, values.json, () => '')
      await guardarSessaoDaEquipe(amb, values.sessao, base, passo2.dados.sessao)
      return imprimirResultado(
        ok({ sessao_expira_em: passo2.dados.sessao_expira_em }),
        values.json,
        (d) => `Painel liberado até ${d.sessao_expira_em} (sessão salva).`,
      )
    })
  },
}

const ativar: Comando = {
  uso: 'admin ativar [--email <e>] (--codigo-dev | código na 1ª linha da entrada padrão)  (senha: próxima linha)',
  resumo: 'Aceita o convite (Q4): código + senha própria, sem Turnstile; --codigo-dev só no dev (gera a senha)',
  async executar({ raiz, args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, email: { type: 'string' }, 'codigo-dev': { type: 'boolean', default: false } },
    })
    return comGuardaDoDev(values.json, async () => {
      const amb = ambienteDaEquipe()
      const gravada = lerSessao(amb.pasta, values.sessao)
      const email = minusculo(values.email ?? gravada?.email ?? '')
      if (email === '') throw new ErroDeUso('Informe --email (ou rode antes o admin convidar com --sessao-convidado).')
      exigirEmailDeTeste(email)
      const anterior = sessaoDoEmail(gravada, email)
      const linhas = await linhasDaEntrada()
      let codigo: string
      let senha: string
      let senhaDeTeste: string | undefined
      if (values['codigo-dev']) {
        codigo = await codigoDoConvitePeloDev(amb.env, email, { consulta: consultaPeloBanco(raiz, process.env) })
        // Sem senha na entrada padrão, a persona de teste ganha uma sorteada (guardada só no arquivo da sessão).
        const digitada = linhas[0] ?? ''
        if (digitada === '') senhaDeTeste = gerarDadosSinteticos(randomBytes(4).toString('hex'), 'equipe').senha
        senha = senhaDeTeste ?? digitada
      } else {
        codigo = (linhas[0] ?? '').trim()
        senha = linhas[1] ?? ''
        if (codigo === '' || senha === '') {
          throw new ErroDeUso('Passe o código (1ª linha) e a senha (2ª linha) pela entrada padrão.')
        }
      }
      const contexto = contextoDaSessao(anterior)
      const r = await equipe.ativar(amb.deps, {
        entrada: { email, codigo, senha },
        ctx: contextoDoServico(contexto),
      })
      if (r.ok) {
        const guardada = senhaDeTeste ?? anterior?.senha_de_teste
        await guardarSessaoDaEquipe(
          amb,
          values.sessao,
          { versao: 1, email, contexto, ...(guardada === undefined ? {} : { senha_de_teste: guardada }) },
          r.dados.sessao,
        )
      }
      return imprimirResultado(r, values.json, () => 'Convite aceito. Cadastre o autenticador: pnpm cli admin mfa.')
    })
  },
}

const mfa: Comando = {
  uso: 'admin mfa [iniciar|confirmar] [--nome-fator <n>] [--fator-id <id>]  (código: entrada padrão ou do dev)',
  resumo: 'Cadastra o TOTP (Q3), 1 por pessoa; sem ação, inicia e confirma (só conta de teste, no dev)',
  async executar({ raiz, args }) {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { ...OPCOES_COMUNS, 'nome-fator': { type: 'string' }, 'fator-id': { type: 'string' } },
    })
    const acao = positionals[0] ?? 'cadastrar'
    if (!['cadastrar', 'iniciar', 'confirmar'].includes(acao) || positionals.length > 1) {
      throw new ErroDeUso('Use admin mfa, admin mfa iniciar ou admin mfa confirmar.')
    }
    return comGuardaDoDev(values.json, async () => {
      const amb = ambienteDaEquipe()
      const { sessao, token, ctx } = sessaoDaPersona(amb, values.sessao)
      const persona = { pasta: amb.pasta, rotulo: values.sessao, userId: sessao.user_id ?? '' }
      const consulta = consultaPeloBanco(raiz, process.env)
      // Só conta de teste no dev (S02-08): o segredo do enroll vai ao cofre da persona, nunca ao terminal.
      const deps = await dependenciasComCofreDaPersona(amb.env, amb.deps, persona, consulta)

      let fatorId = values['fator-id']
      if (acao !== 'confirmar') {
        const nome = values['nome-fator']
        const iniciado = await equipe.cadastrarTotp(deps, {
          entrada: { acao: 'iniciar', ...(nome === undefined ? {} : { nome_fator: nome }) },
          token,
          ctx,
        })
        if (!iniciado.ok || !('fator_id' in iniciado.dados)) return imprimirResultado(iniciado, values.json, () => '')
        if (acao === 'iniciar') {
          return imprimirResultado(
            ok({ fator_id: iniciado.dados.fator_id }),
            values.json,
            (d) =>
              `Autenticador iniciado (fator ${d.fator_id}); o QR não é mostrado na CLI. Confirme: pnpm cli admin mfa confirmar`,
          )
        }
        fatorId = iniciado.dados.fator_id
      }

      const [digitado = ''] = acao === 'confirmar' ? await linhasDaEntrada() : []
      const doCofre = digitado.trim() === '' ? await codigoTotpDaPersona(amb.env, persona, consulta) : null
      const fator = fatorId ?? doCofre?.fator_id
      if (fator === undefined) throw new ErroDeUso('Informe --fator-id (o do admin mfa iniciar).')
      const confirmado = await equipe.cadastrarTotp(deps, {
        entrada: { acao: 'confirmar', fator_id: fator, codigo: doCofre?.codigo ?? digitado.trim() },
        token,
        ctx,
      })
      if (!confirmado.ok || !('mfa_ativo' in confirmado.dados))
        return imprimirResultado(confirmado, values.json, () => '')
      await guardarSessaoDaEquipe(amb, values.sessao, baseDaPersona(sessao), confirmado.dados.sessao)
      return imprimirResultado(
        ok({ mfa_ativo: confirmado.dados.mfa_ativo }),
        values.json,
        () => 'Autenticador cadastrado: MFA ativo (sessão do painel salva).',
      )
    })
  },
}

const eu: Comando = {
  uso: 'admin eu',
  resumo: 'Moldura do painel (Q6): nome, papel, MFA, fim da sessão e telas do papel',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: OPCOES_COMUNS })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const r = await equipe.eu(amb.deps, { entrada: {}, token, ctx })
    return imprimirResultado(r, values.json, (d) =>
      [
        `${d.nome === '' ? '(sem nome)' : d.nome} · ${d.papeis.join(', ') || 'sem papel'} · ${d.mfa_ativo ? 'MFA ativo' : 'MFA pendente'}`,
        `Sessão até ${d.sessao_expira_em}`,
        `Telas: ${d.telas.join(', ') || 'nenhuma'}`,
      ].join('\n'),
    )
  },
}

const convidar: Comando = {
  uso: 'admin convidar (--persona | --email <e> --cpf <c> --nome <n>) --papel <p> [--sessao-convidado <r>]',
  resumo: 'Convida para a equipe (X2, gestão): e-mail, CPF, nome e papel; convite de 24 h',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: {
        ...OPCOES_COMUNS,
        persona: { type: 'boolean', default: false },
        email: { type: 'string' },
        cpf: { type: 'string' },
        nome: { type: 'string' },
        papel: { type: 'string' },
        'sessao-convidado': { type: 'string' },
      },
    })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    let convidado: { email: string; cpf: string; nome: string }
    if (values.persona) {
      exigirAmbienteDeDesenvolvimento(amb.env)
      const dados = gerarDadosSinteticos(randomBytes(4).toString('hex'), 'equipe')
      convidado = { email: dados.email, cpf: dados.cpf, nome: 'Equipe Teste Sintetica' }
    } else {
      convidado = {
        email: minusculo(exigirOpcao(values.email, '--email')),
        cpf: exigirOpcao(values.cpf, '--cpf'),
        nome: exigirOpcao(values.nome, '--nome'),
      }
    }
    exigirEmailDeTeste(convidado.email)
    const r = await equipe.convidar(amb.deps, {
      entrada: { ...convidado, papel: exigirOpcao(values.papel, '--papel') },
      token,
      ctx,
    })
    const rotulo = values['sessao-convidado']
    if (r.ok && rotulo !== undefined) {
      // Só o e-mail e um contexto sintético próprio: o admin ativar continua daqui.
      gravarSessao(amb.pasta, rotulo, {
        versao: 1,
        email: convidado.email,
        user_id: null,
        contexto: contextoDaSessao(null),
      })
    }
    return imprimirResultado(r, values.json, (d) => `Convite enviado; vale até ${d.expira_em}.`)
  },
}

const reenviarConvite: Comando = {
  uso: 'admin reenviar-convite --usuario-id <uuid>',
  resumo: 'Reenvia o convite pendente (10/11, gestão): renova as 24 h; o id sai do admin usuarios',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, 'usuario-id': { type: 'string' } },
    })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const r = await equipe.reenviarConvite(amb.deps, {
      entrada: { usuario_id: exigirOpcao(values['usuario-id'], '--usuario-id') },
      token,
      ctx,
    })
    return imprimirResultado(r, values.json, (d) => `Convite reenviado; vale até ${d.expira_em}.`)
  },
}

const papel: Comando = {
  uso: 'admin papel (--usuario-id <uuid> | --sessao-alvo <r>) --papel <p> --acao dar|tirar',
  resumo: 'Dá ou tira um papel (X3, gestão); tirar vale na hora',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: {
        ...OPCOES_COMUNS,
        'usuario-id': { type: 'string' },
        'sessao-alvo': { type: 'string' },
        papel: { type: 'string' },
        acao: { type: 'string' },
      },
    })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const alvo = values['sessao-alvo']
    const usuario = values['usuario-id'] ?? (alvo === undefined ? undefined : lerSessao(amb.pasta, alvo)?.user_id)
    if (usuario === undefined || usuario === null) throw new ErroDeUso('Informe --usuario-id ou --sessao-alvo.')
    const r = await equipe.definirPapel(amb.deps, {
      entrada: { usuario_id: usuario, papel: values.papel, acao: values.acao },
      token,
      ctx,
    })
    return imprimirResultado(r, values.json, (d) => `Papéis agora: ${d.papeis.join(', ') || 'nenhum'}.`)
  },
}

const lgpd: Comando = {
  uso: 'admin lgpd listar [--cursor <c>] [--limite <n>]',
  resumo: 'Pedidos LGPD dos participantes (W1, gestão), sem dado pessoal',
  async executar({ args }) {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { ...OPCOES_COMUNS, cursor: { type: 'string' }, limite: { type: 'string' } },
    })
    if (positionals.length !== 1 || positionals[0] !== 'listar') throw new ErroDeUso('Use admin lgpd listar.')
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const r = await admin.lgpdListar(amb.deps, {
      entrada: {
        ...(values.cursor === undefined ? {} : { cursor: values.cursor }),
        ...(values.limite === undefined ? {} : { limite: Number(values.limite) }),
      },
      token,
      ctx,
    })
    return imprimirResultado(r, values.json, (d) =>
      [
        ...d.itens.map((p) => `${p.protocolo} · ${p.tipo} · ${p.status} · prazo ${p.prazo_ate}`),
        d.itens.length === 0 ? 'Nenhum pedido.' : '',
        d.proximo_cursor === null ? '' : `Mais: --cursor ${d.proximo_cursor}`,
      ]
        .filter((linha) => linha !== '')
        .join('\n'),
    )
  },
}

const usuarios: Comando = {
  uso: 'admin usuarios [--cursor <c>] [--limite <n>]',
  resumo: 'Equipe (X1, gestão): nome, e-mail, papel, situação, MFA e último acesso',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, cursor: { type: 'string' }, limite: { type: 'string' } },
    })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const r = await admin.usuarios(amb.deps, {
      entrada: {
        ...(values.cursor === undefined ? {} : { cursor: values.cursor }),
        ...(values.limite === undefined ? {} : { limite: Number(values.limite) }),
      },
      token,
      ctx,
    })
    return imprimirResultado(r, values.json, (d) =>
      [
        ...d.itens.map(
          (u) =>
            `${u.nome === '' ? '(sem nome)' : u.nome} · ${u.email} · ${u.papeis.join(', ')} · ${u.situacao} · ` +
            `${u.mfa_ativo ? 'MFA ativo' : 'MFA pendente'} · último acesso ${u.ultimo_acesso_em ?? 'nunca'}`,
        ),
        d.itens.length === 0 ? 'Ninguém na equipe.' : '',
        d.proximo_cursor === null ? '' : `Mais: --cursor ${d.proximo_cursor}`,
      ]
        .filter((linha) => linha !== '')
        .join('\n'),
    )
  },
}

export const comandosDaEquipe = { entrar, ativar, mfa, eu, convidar, reenviarConvite, papel, lgpd, usuarios }
