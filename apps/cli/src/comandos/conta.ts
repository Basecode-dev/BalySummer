/**
 * `pnpm cli conta <ação>` (frente A; S-01): a conta do participante pela CLI, com os mesmos serviços que a tela vai
 * usar. Senha e código vêm pela entrada padrão (nunca em argumento); a sessão fica no arquivo da CLI (`contaSessao`).
 * Nada sensível é impresso: nem token, nem código, nem CPF completo.
 */
import { randomBytes } from 'node:crypto'
import { parseArgs } from 'node:util'
import { conta } from '@baly/core/conta'
import type { SessaoDoAuth } from '@baly/core/conta'
import type { CodigoErro, Resultado } from '@baly/core/nucleo'
import { gerarDadosSinteticos } from '../ataques/personas.ts'
import type { Comando } from '../comando.ts'
import { exigirAmbienteDeDesenvolvimento } from '../dev/ambiente.ts'
import { confirmarCadastroPeloDev } from '../dev/codigoEmail.ts'
import { apagarContaDeTeste, registrosPeloBanco } from '../dev/contaDeTeste.ts'
import { ErroDeUso } from '../saida.ts'
import {
  ambienteDaCli,
  chamadaComSessao,
  exigirOpcao,
  imprimirContaMantida,
  imprimirResultado,
  linhasDaEntrada,
  OPCOES_COMUNS,
  OPCOES_TURNSTILE,
  sessaoDoEmail,
  tokenTurnstile,
} from './contaCli.ts'
import type { AmbienteDaCli } from './contaCli.ts'
import {
  apagarSessao,
  contextoDaSessao,
  contextoDoServico,
  exigirEmailDeTeste,
  gravarSessao,
  lerSessao,
} from './contaSessao.ts'
import type { SessaoDaCli } from './contaSessao.ts'

const minusculo = (email: string) => email.trim().toLowerCase()

/** Grava a sessão do Auth que o serviço devolveu, com o `user_id` lido do próprio token (getClaims verificado). */
async function guardarSessao(
  amb: AmbienteDaCli,
  rotulo: string,
  base: Omit<SessaoDaCli, 'atualizada_em' | 'sessao' | 'user_id' | 'token_cadastro'>,
  sessao: SessaoDoAuth,
): Promise<void> {
  const verificada = await amb.deps.verificarSessao(sessao.access_token)
  gravarSessao(amb.pasta, rotulo, {
    ...base,
    user_id: verificada.ok ? verificada.dados.user_id : null,
    sessao,
  })
}

/** Dados de uma persona sintética nova (só no desenvolvimento): CPF com DV, e-mail @teste.local, IP e aparelho. */
function personaNova(rotulo: string, comCelular: boolean) {
  const dados = gerarDadosSinteticos(randomBytes(4).toString('hex'), rotulo)
  const celular = `119${String(10_000_000 + Math.floor(Math.random() * 89_999_999))}`
  return {
    entrada: {
      nome: 'Persona Teste Sintetica',
      cpf: dados.cpf,
      nascimento: '1990-01-15',
      email: dados.email,
      ...(comCelular ? { celular } : {}),
      senha: dados.senha,
    },
    contexto: { ip: dados.ip, user_agent: dados.userAgent, aparelho: dados.aparelho },
  }
}

const criar: Comando = {
  uso: 'conta criar (--persona | --nome --cpf --nascimento --email [--celular]) --aceite-termos [--marketing]',
  resumo: 'Cadastro pendente (C3); senha pela entrada padrão; --persona gera uma conta sintética (dev)',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: {
        ...OPCOES_COMUNS,
        ...OPCOES_TURNSTILE,
        persona: { type: 'boolean', default: false },
        'com-celular': { type: 'boolean', default: false },
        nome: { type: 'string' },
        cpf: { type: 'string' },
        nascimento: { type: 'string' },
        email: { type: 'string' },
        celular: { type: 'string' },
        'aceite-termos': { type: 'boolean', default: false },
        marketing: { type: 'boolean', default: false },
      },
    })
    const amb = ambienteDaCli()
    let entrada: Record<string, unknown>
    let contexto = contextoDaSessao(null)
    let senhaDeTeste: string | undefined
    if (values.persona) {
      exigirAmbienteDeDesenvolvimento(amb.env)
      const persona = personaNova(values.sessao, values['com-celular'])
      entrada = { ...persona.entrada, aceite_termos: true }
      contexto = contextoDaSessao({
        versao: 1,
        email: persona.entrada.email,
        user_id: null,
        contexto: persona.contexto,
        atualizada_em: '',
      })
      senhaDeTeste = persona.entrada.senha
    } else {
      const [senha = ''] = await linhasDaEntrada()
      if (senha === '')
        throw new ErroDeUso('Passe a senha pela entrada padrão (nunca como argumento), ou use --persona.')
      entrada = {
        nome: exigirOpcao(values.nome, '--nome'),
        cpf: exigirOpcao(values.cpf, '--cpf'),
        nascimento: exigirOpcao(values.nascimento, '--nascimento'),
        email: exigirOpcao(values.email, '--email'),
        ...(values.celular === undefined ? {} : { celular: values.celular }),
        senha,
        aceite_termos: values['aceite-termos'],
      }
    }
    const email = minusculo(String(entrada.email))
    exigirEmailDeTeste(email)
    const r = await conta.criar(amb.deps, {
      entrada: { ...entrada, marketing: values.marketing, ...tokenTurnstile(values, amb.env) },
      ctx: contextoDoServico(contexto),
    })
    if (r.ok) {
      gravarSessao(amb.pasta, values.sessao, {
        versao: 1,
        email,
        user_id: null,
        contexto,
        token_cadastro: r.dados.token_cadastro,
        ...(senhaDeTeste === undefined ? {} : { senha_de_teste: senhaDeTeste }),
      })
    }
    return imprimirResultado(
      r,
      values.json,
      (d) =>
        `Cadastro pendente: código enviado para ${d.email} (vale até ${d.expira_em}; reenviar a partir de ${d.reenviar_em}).`,
    )
  },
}

const confirmar: Comando = {
  uso: 'conta confirmar [--email <e>] (--codigo-dev | código pela entrada padrão)',
  resumo: 'Confirma o código de 10 dígitos (V1) e entra; --codigo-dev confirma por dentro, só no dev',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, email: { type: 'string' }, 'codigo-dev': { type: 'boolean', default: false } },
    })
    const amb = ambienteDaCli()
    const gravada = lerSessao(amb.pasta, values.sessao)
    const email = minusculo(values.email ?? gravada?.email ?? '')
    if (email === '') throw new ErroDeUso('Informe --email (ou rode antes o conta criar nesta sessão).')
    exigirEmailDeTeste(email)
    const sessao = sessaoDoEmail(gravada, email)
    const contexto = contextoDaSessao(sessao)
    const ctx = contextoDoServico(contexto)

    let r: Resultado<{ primeiro_nome: string; sessao: SessaoDoAuth }, CodigoErro>
    if (values['codigo-dev']) {
      // O atalho confirma pelo link de `signup`, com a senha do cadastro (a da persona, ou a digitada).
      const [digitada = ''] = sessao?.senha_de_teste === undefined ? await linhasDaEntrada() : []
      const senha = sessao?.senha_de_teste ?? digitada
      if (senha === '') throw new ErroDeUso('Passe a senha do cadastro pela entrada padrão (nunca como argumento).')
      r = await confirmarCadastroPeloDev(amb.env, amb.deps, { email, senha, ctx })
    } else {
      const [codigo = ''] = await linhasDaEntrada()
      const origem = sessao?.token_cadastro === undefined ? { email } : { token_cadastro: sessao.token_cadastro }
      r = await conta.confirmar(amb.deps, { entrada: { ...origem, codigo: codigo.trim() }, ctx })
    }
    if (r.ok) {
      await guardarSessao(
        amb,
        values.sessao,
        {
          versao: 1,
          email,
          contexto,
          ...(sessao?.senha_de_teste === undefined ? {} : { senha_de_teste: sessao.senha_de_teste }),
        },
        r.dados.sessao,
      )
    }
    return imprimirResultado(r, values.json, (d) => `Conta criada! Bem-vindo, ${d.primeiro_nome}.`)
  },
}

const reenviarCodigo: Comando = {
  uso: 'conta reenviar-codigo [--email <e>]',
  resumo: 'Reenvia o código do cadastro (V2): 60 s entre envios, 3 por hora',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, ...OPCOES_TURNSTILE, email: { type: 'string' } },
    })
    const amb = ambienteDaCli()
    const gravada = lerSessao(amb.pasta, values.sessao)
    const email = minusculo(values.email ?? gravada?.email ?? '')
    if (email === '') throw new ErroDeUso('Informe --email (ou rode antes o conta criar nesta sessão).')
    exigirEmailDeTeste(email)
    const sessao = sessaoDoEmail(gravada, email)
    const origem = sessao?.token_cadastro === undefined ? { email } : { token_cadastro: sessao.token_cadastro }
    const r = await conta.reenviarCodigo(amb.deps, {
      entrada: { ...origem, ...tokenTurnstile(values, amb.env) },
      ctx: contextoDoServico(contextoDaSessao(sessao)),
    })
    return imprimirResultado(r, values.json, (d) => `Código reenviado (vale até ${d.expira_em}).`)
  },
}

const entrar: Comando = {
  uso: 'conta entrar [--email <e>]',
  resumo: 'Entra com e-mail e senha (E1); senha pela entrada padrão ou a da persona de teste',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, ...OPCOES_TURNSTILE, email: { type: 'string' } },
    })
    const amb = ambienteDaCli()
    const gravada = lerSessao(amb.pasta, values.sessao)
    const email = minusculo(values.email ?? gravada?.email ?? '')
    if (email === '') throw new ErroDeUso('Informe --email.')
    exigirEmailDeTeste(email)
    const sessao = sessaoDoEmail(gravada, email)
    const [digitada = ''] = await linhasDaEntrada()
    const senha = digitada === '' ? sessao?.senha_de_teste : digitada
    if (senha === undefined) throw new ErroDeUso('Passe a senha pela entrada padrão (nunca como argumento).')
    const contexto = contextoDaSessao(sessao)
    const r = await conta.entrar(amb.deps, {
      entrada: { email, senha, ...tokenTurnstile(values, amb.env) },
      ctx: contextoDoServico(contexto),
    })
    if (r.ok) {
      await guardarSessao(
        amb,
        values.sessao,
        {
          versao: 1,
          email,
          contexto,
          ...(sessao?.senha_de_teste === undefined ? {} : { senha_de_teste: sessao.senha_de_teste }),
        },
        r.dados.sessao,
      )
    }
    return imprimirResultado(r, values.json, (d) => `Olá, ${d.primeiro_nome}! Sessão salva.`)
  },
}

const recuperar: Comando = {
  uso: 'conta recuperar [--email <e>]',
  resumo: 'Pede o código para redefinir a senha (E2); resposta sempre igual',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, ...OPCOES_TURNSTILE, email: { type: 'string' } },
    })
    const amb = ambienteDaCli()
    const gravada = lerSessao(amb.pasta, values.sessao)
    const email = minusculo(values.email ?? gravada?.email ?? '')
    if (email === '') throw new ErroDeUso('Informe --email.')
    exigirEmailDeTeste(email)
    const r = await conta.recuperar(amb.deps, {
      entrada: { email, ...tokenTurnstile(values, amb.env) },
      ctx: contextoDoServico(contextoDaSessao(sessaoDoEmail(gravada, email))),
    })
    return imprimirResultado(
      r,
      values.json,
      () => 'Se houver uma conta com este e-mail, enviamos um código de 10 dígitos.',
    )
  },
}

const redefinirSenha: Comando = {
  uso: 'conta redefinir-senha [--email <e>]  (entrada padrão: código na 1ª linha, senha nova na 2ª)',
  resumo: 'Redefine a senha com o código (E3) e encerra todas as sessões',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { ...OPCOES_COMUNS, email: { type: 'string' } } })
    const amb = ambienteDaCli()
    const gravada = lerSessao(amb.pasta, values.sessao)
    const email = minusculo(values.email ?? gravada?.email ?? '')
    if (email === '') throw new ErroDeUso('Informe --email.')
    exigirEmailDeTeste(email)
    const [codigo = '', senha = ''] = await linhasDaEntrada()
    if (codigo === '' || senha === '') {
      throw new ErroDeUso('Passe o código (1ª linha) e a senha nova (2ª linha) pela entrada padrão.')
    }
    const sessao = sessaoDoEmail(gravada, email)
    const r = await conta.redefinirSenha(amb.deps, {
      entrada: { email, codigo: codigo.trim(), senha },
      ctx: contextoDoServico(contextoDaSessao(sessao)),
    })
    if (r.ok && sessao !== null) {
      // As sessões antigas acabaram no Auth; a senha de teste gravada (se havia) também não vale mais.
      gravarSessao(amb.pasta, values.sessao, { versao: 1, email, user_id: sessao.user_id, contexto: sessao.contexto })
    }
    return imprimirResultado(r, values.json, () => 'Senha alterada. Entre de novo com a senha nova.')
  },
}

const sair: Comando = {
  uso: 'conta sair',
  resumo: 'Encerra todas as sessões da conta (E4) e apaga os tokens desta sessão da CLI',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: OPCOES_COMUNS })
    const amb = ambienteDaCli()
    const { sessao, token, ctx } = chamadaComSessao(amb.pasta, values.sessao)
    const r = await conta.sair(amb.deps, { entrada: {}, token, ctx })
    const encerrada = r.ok || r.erro === 'nao_autenticado' || r.erro === 'sessao_encerrada'
    if (encerrada && sessao !== null) {
      // Fica só o que identifica a conta de teste (para entrar de novo ou apagar no fim); os tokens saem.
      gravarSessao(amb.pasta, values.sessao, {
        versao: 1,
        email: sessao.email,
        user_id: sessao.user_id,
        contexto: sessao.contexto,
        ...(sessao.senha_de_teste === undefined ? {} : { senha_de_teste: sessao.senha_de_teste }),
      })
    }
    return imprimirResultado(r, values.json, () => 'Você saiu da sua conta.')
  },
}

const resumo: Comando = {
  uso: 'conta resumo',
  resumo: 'Cabeçalho do app (A1): primeiro nome, iniciais, saldo e avisos não lidos',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: OPCOES_COMUNS })
    const amb = ambienteDaCli()
    const { token, ctx } = chamadaComSessao(amb.pasta, values.sessao)
    const r = await conta.resumo(amb.deps, { entrada: {}, token, ctx })
    return imprimirResultado(
      r,
      values.json,
      (d) =>
        `Olá, ${d.primeiro_nome} (${d.iniciais}) · ${String(d.disponivel)} pontos (+${String(d.em_analise)} em análise) · ` +
        `${String(d.nao_lidas)} avisos não lidos · ${String(d.total_cupons)} cupons · ${String(d.total_resgates)} resgates` +
        (d.termos_pendentes ? ' · termos novos: conta perfil --aceitar-termos' : ''),
    )
  },
}

const perfil: Comando = {
  uso: 'conta perfil [--marketing sim|nao | --aceitar-termos]',
  resumo:
    'Meus dados (F1), mascarados; --marketing registra o consentimento (F2); --aceitar-termos, a versão nova (F5)',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: {
        ...OPCOES_COMUNS,
        marketing: { type: 'string' },
        'aceitar-termos': { type: 'boolean', default: false },
      },
    })
    const amb = ambienteDaCli()
    const { token, ctx } = chamadaComSessao(amb.pasta, values.sessao)
    if (values['aceitar-termos']) {
      const r = await conta.aceitarTermos(amb.deps, { entrada: { aceite_termos: true }, token, ctx })
      return imprimirResultado(r, values.json, () => 'Aceite registrado com data e hora.')
    }
    if (values.marketing !== undefined) {
      if (values.marketing !== 'sim' && values.marketing !== 'nao')
        throw new ErroDeUso('--marketing aceita sim ou nao.')
      const r = await conta.alterarMarketing(amb.deps, {
        entrada: { marketing: values.marketing === 'sim' },
        token,
        ctx,
      })
      return imprimirResultado(r, values.json, (d) =>
        d.marketing ? 'Consentimento registrado com data e hora.' : 'Pronto, você não receberá mais novidades.',
      )
    }
    const r = await conta.perfil(amb.deps, { entrada: {}, token, ctx })
    return imprimirResultado(r, values.json, (d) =>
      [
        `Nome: ${d.nome}`,
        `CPF: ${d.cpf}`,
        `Nascimento: ${d.nascimento}`,
        `E-mail: ${d.email}${d.email_confirmado ? ' (confirmado)' : ''}`,
        `Celular: ${d.celular ?? 'não informado'}`,
        `Novidades da Baly: ${d.marketing ? 'sim' : 'não'}`,
        ...d.pedidos_lgpd.map((p) => `Pedido ${p.protocolo}: ${p.tipo}, ${p.status}, prazo ${p.prazo_ate}`),
      ].join('\n'),
    )
  },
}

const pedirLgpd: Comando = {
  uso: 'conta pedir-lgpd --tipo acesso|exclusao [--confirmar]',
  resumo: 'Registra um pedido LGPD (F3, F4); a exclusão pede --confirmar',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, tipo: { type: 'string' }, confirmar: { type: 'boolean', default: false } },
    })
    if (values.tipo === 'exclusao' && !values.confirmar) {
      throw new ErroDeUso('O pedido de exclusão precisa de --confirmar (a conta continua ativa até o atendimento).')
    }
    const amb = ambienteDaCli()
    const { token, ctx } = chamadaComSessao(amb.pasta, values.sessao)
    const r = await conta.pedirLgpd(amb.deps, { entrada: { tipo: values.tipo }, token, ctx })
    return imprimirResultado(r, values.json, (d) => `Pedido registrado: ${d.protocolo}. Atendemos até ${d.prazo_ate}.`)
  },
}

const apagarTeste: Comando = {
  uso: 'conta apagar-teste --confirmar',
  resumo: 'Só no dev: apaga a conta de teste desta sessão (com cupom ou foto, ela fica: P-076, saída 3)',
  async executar({ raiz, args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, confirmar: { type: 'boolean', default: false } },
    })
    if (!values.confirmar) throw new ErroDeUso('Apagar a conta de teste precisa de --confirmar.')
    const amb = ambienteDaCli()
    exigirAmbienteDeDesenvolvimento(amb.env)
    const sessao = lerSessao(amb.pasta, values.sessao)
    if (sessao?.user_id === null || sessao === null) {
      throw new ErroDeUso('Esta sessão não tem uma conta confirmada para apagar.')
    }
    const resultado = await apagarContaDeTeste(
      amb.env,
      { user_id: sessao.user_id, email: sessao.email },
      registrosPeloBanco(raiz, process.env),
    )
    // P-076: a conta com cupom ou foto fica no dev (marcada como teste); a sessão também fica, para consulta.
    if (resultado === 'mantida') return imprimirContaMantida(values.json)
    apagarSessao(amb.pasta, values.sessao)
    return imprimirResultado({ ok: true, dados: { conta: resultado } }, values.json, (d) =>
      d.conta === 'apagada' ? 'Conta de teste apagada.' : 'A conta de teste já não existia.',
    )
  },
}

export const comandosDaConta = {
  criar,
  confirmar,
  reenviarCodigo,
  entrar,
  recuperar,
  redefinirSenha,
  sair,
  resumo,
  perfil,
  pedirLgpd,
  apagarTeste,
}
