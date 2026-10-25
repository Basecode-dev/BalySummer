import { z } from 'zod'
import { mascararEmail, primeiroNome } from '../cripto/mascaras.ts'
import { criarHashesDoContexto } from '../nucleo/contadores.ts'
import { falha, ok } from '../nucleo/erros.ts'
import type { CodigoErro, Resultado } from '../nucleo/erros.ts'
import { faixaDoIp } from '../nucleo/ip.ts'
import { servico, servicoPublico } from '../nucleo/servico.ts'
import type { AjudaComSessao, AjudaPublica } from '../nucleo/servico.ts'
import { emailCanonico } from './email.ts'
import {
  entradaConfirmar,
  entradaCriar,
  entradaReenviar,
  entradaVazia,
  saidaCadastroPendente,
  saidaContaConfirmada,
  saidaReenvio,
  ufDoCelular,
} from './esquemas.ts'
import type { EntradaCriar, SessaoDoAuth } from './esquemas.ts'
import {
  classificarErroDoAuth,
  comTempoMinimo,
  contarEnvio,
  contarEnvioDoCadastro,
  contarTentativaDeCodigo,
  detalheDoAuth,
  emIso,
  ENVIOS_POR_DIA,
  ENVIOS_POR_HORA,
  INTERVALO_DE_REENVIO_S,
  sessaoDoAuth,
  TEMPO_MINIMO_MS,
  USO_ENVIO_DIA,
  USO_ENVIO_HORA,
  VALIDADE_DO_CADASTRO_MS,
  VALIDADE_DO_CODIGO_S,
} from './regras.ts'
import { abrirTokenCadastro, selarTokenCadastro } from './token.ts'

/**
 * Cadastro do participante (S-01; CONTRATO-TELAS C3, V1, V2): os dados ficam pendentes e cifrados por 24 h, e o CPF
 * sÃƒÂ³ ÃƒÂ© reservado na confirmaÃƒÂ§ÃƒÂ£o do cÃƒÂ³digo, quando o perfil nasce (`create_profile`). NinguÃƒÂ©m descobre pelo cadastro
 * se um e-mail ou CPF jÃƒÂ¡ existe: resposta e tempo iguais em qualquer caso, menos o CPF impedido (R3).
 */

/** O que fica cifrado no pendente (AAD `cadastros_pendentes.dados:<user_id>`): nada disso vai em claro ao banco. */
const DADOS_DO_PENDENTE = z.object({
  nome: z.string().min(3).max(120),
  cpf: z.string().regex(/^\d{11}$/),
  nascimento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  celular: z
    .string()
    .regex(/^\d{11}$/)
    .optional(),
})

const aadDoPendente = (userId: string) => `cadastros_pendentes.dados:${userId}`

/** `conta criar`: sempre a mesma resposta (e-mail mascarado, prazos calculados agora), com o token selado. */
function respostaDoCadastro(ajuda: { cripto: AjudaPublica<never>['cripto'] }, email: string) {
  const agora = Date.now()
  return ok({
    email: mascararEmail(email),
    reenviar_em: emIso(agora + INTERVALO_DE_REENVIO_S * 1000),
    expira_em: emIso(agora + VALIDADE_DO_CODIGO_S * 1000),
    token_cadastro: selarTokenCadastro(ajuda.cripto(), email, agora + VALIDADE_DO_CADASTRO_MS),
  })
}

type FuncoesDoCadastro = 'cpf_impedido_srv' | 'signup_pending_status' | 'signup_pending_save' | 'rate_hit_srv'

async function haPendente(
  ajuda: AjudaPublica<'signup_pending_status'>,
  email: string,
): Promise<Resultado<boolean, CodigoErro>> {
  const r = await ajuda.sql.chamar('signup_pending_status', { p_email_hash: ajuda.sinais().hash('email', email) })
  if (!r.ok) return r
  const lido = z.object({ pendente: z.boolean() }).safeParse(r.dados)
  return lido.success ? ok(lido.data.pendente) : falha('erro_interno')
}

/**
 * Apaga o usuÃƒÂ¡rio que o `signUp` desta chamada acabou de criar, quando o pendente nÃƒÂ£o pÃƒÂ´de ser gravado. Nunca apaga
 * usuÃƒÂ¡rio antigo, convidado ou que jÃƒÂ¡ tenha pendente (ex.: a mesma pessoa com o cadastro de outra aba).
 */
async function apagarUsuarioNovo(
  ajuda: AjudaPublica<FuncoesDoCadastro>,
  email: string,
  usuario: { id: string; created_at?: string; invited_at?: string },
): Promise<void> {
  const criadoEm = Date.parse(usuario.created_at ?? '')
  const novo = Number.isFinite(criadoEm) && Date.now() - criadoEm < 60_000 && usuario.invited_at === undefined
  const pendente = await haPendente(ajuda, email)
  if (!novo || !pendente.ok || pendente.dados) return
  const { error } = await ajuda.auth().admin.deleteUser(usuario.id)
  if (error !== null) ajuda.registrar(detalheDoAuth('deleteUser', error))
}

async function criarConta(dados: EntradaCriar, ajuda: AjudaPublica<FuncoesDoCadastro>) {
  const cripto = ajuda.cripto()
  const sinais = ajuda.sinais()
  const cpfHash = cripto.hmacCpf(dados.cpf)
  const impedido = await ajuda.sql.chamar('cpf_impedido_srv', { p_cpf_hash: cpfHash })
  if (!impedido.ok) return impedido
  // R3: o funcionÃƒÂ¡rio da Baly ÃƒÂ© recusado jÃƒÂ¡ aqui, antes do Auth, sem gravar nada (a ÃƒÂºnica resposta diferente).
  if (impedido.dados === true) return falha('cpf_impedido')

  // O 1Ã‚Âº cÃƒÂ³digo sai agora: conta para o intervalo do reenvio (o limite por hora e por dia jÃƒÂ¡ passou no `limite`).
  const contado = await contarEnvioDoCadastro(ajuda.sql, sinais, dados.email)
  if (!contado.ok) return contado

  const pendente = await haPendente(ajuda, dados.email)
  if (!pendente.ok) return pendente
  if (pendente.dados) return respostaDoCadastro(ajuda, dados.email)

  const { data, error } = await ajuda.auth().signUp({ email: dados.email, password: dados.senha })
  if (error !== null) {
    const tipo = classificarErroDoAuth(error)
    ajuda.registrar(detalheDoAuth('signUp', error))
    if (tipo === 'pausado') return falha('servico_pausado')
    if (tipo === 'limite') return falha('limite_excedido')
    if (tipo === 'email_invalido') return falha('entrada_invalida', { campos: { email: 'email_invalido' } })
    if (tipo === 'senha_fraca') return falha('entrada_invalida', { campos: { senha: 'senha_fraca' } })
    return falha('erro_interno')
  }
  const usuario = data.user
  // Com a confirmaÃƒÂ§ÃƒÂ£o ligada, e-mail jÃƒÂ¡ confirmado volta como usuÃƒÂ¡rio fictÃƒÂ­cio, sem identidades: mesma resposta.
  if (usuario === null || (usuario.identities?.length ?? 0) === 0) return respostaDoCadastro(ajuda, dados.email)

  const conteudo = JSON.stringify({
    nome: dados.nome,
    cpf: dados.cpf,
    nascimento: dados.nascimento,
    ...(dados.celular === undefined ? {} : { celular: dados.celular }),
  })
  const hashes = criarHashesDoContexto(() => ajuda.sinais())
  const salvo = await ajuda.sql.chamar('signup_pending_save', {
    p_user_id: usuario.id,
    p_email_hash: sinais.hash('email', dados.email),
    p_cpf_hash: cpfHash,
    p_dados_enc: cripto.cifrar(conteudo, aadDoPendente(usuario.id)),
    p_nascimento: dados.nascimento,
    p_marketing: dados.marketing,
    p_ip_hash: hashes.ip(ajuda.ctx.ip),
    p_device_hash: ajuda.ctx.aparelho === null ? null : hashes.aparelho(ajuda.ctx.aparelho),
  })
  if (salvo.ok) return respostaDoCadastro(ajuda, dados.email)
  switch (salvo.motivo) {
    // UsuÃƒÂ¡rio antigo ainda nÃƒÂ£o confirmado, ou o pendente de outra aba: nada a desfazer, mesma resposta.
    case 'usuario_invalido':
    case 'pendente_existente':
      ajuda.registrar(`signup_pending_save: ${salvo.motivo}`)
      return respostaDoCadastro(ajuda, dados.email)
    case 'cpf_impedido':
      await apagarUsuarioNovo(ajuda, dados.email, usuario)
      return falha('cpf_impedido')
    case 'inelegivel':
      // A idade mÃƒÂ­nima do parÃƒÂ¢metro pode ser maior que a do esquema (18 a 21).
      await apagarUsuarioNovo(ajuda, dados.email, usuario)
      return falha('entrada_invalida', { campos: { nascimento: 'menor_de_idade' } })
    default:
      await apagarUsuarioNovo(ajuda, dados.email, usuario)
      return salvo
  }
}

/** `conta criar` (C3, Turnstile): cadastro pendente; o CPF sÃƒÂ³ ÃƒÂ© reservado na confirmaÃƒÂ§ÃƒÂ£o. */
export const criar = servicoPublico({
  nome: 'conta.criar',
  entrada: entradaCriar,
  saida: saidaCadastroPendente,
  erros: ['cpf_impedido'],
  turnstile: 'cadastro',
  semSessao: ['cpf_impedido_srv', 'signup_pending_status', 'signup_pending_save', 'rate_hit_srv'],
  // 30/min por faixa de IP (CGNAT: generoso); 3/h e 5/dia por caixa de e-mail, os mesmos contadores do reenvio.
  limite: (dados, { ctx }) => [
    { uso: 'cadastro_ip', valor: faixaDoIp(ctx.ip), maximo: 30, janela_s: 60 },
    { uso: USO_ENVIO_HORA, valor: emailCanonico(dados.email), maximo: ENVIOS_POR_HORA, janela_s: 3600 },
    { uso: USO_ENVIO_DIA, valor: emailCanonico(dados.email), maximo: ENVIOS_POR_DIA, janela_s: 86_400 },
  ],
  executar: (dados, ajuda) => comTempoMinimo(TEMPO_MINIMO_MS, () => criarConta(dados, ajuda)),
})

// Ã¢â€â‚¬Ã¢â€â‚¬ ConfirmaÃƒÂ§ÃƒÂ£o: o perfil nasce aqui Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬

/**
 * Com a sessÃƒÂ£o nova (e-mail jÃƒÂ¡ confirmado no Auth): lÃƒÂª o pendente, decifra, cria o perfil e registra o acesso.
 * Serve ao `conta confirmar` e ao atalho de desenvolvimento (`apps/cli/src/dev/`), pelo `concluirCadastro`.
 */
async function concluirNaSessao(ajuda: AjudaComSessao): Promise<Resultado<{ primeiro_nome: string }, CodigoErro>> {
  const uid = ajuda.sessao.user_id
  const lido = await ajuda.sql.chamar('signup_pending_get')
  if (!lido.ok) {
    if (lido.motivo === 'sem_pendente' || lido.motivo === 'cadastro_expirado') await ajuda.encerrar('local')
    return lido
  }
  const pendente = z.object({ dados_enc: z.string(), cpf_hash: z.string() }).parse(lido.dados)
  const cripto = ajuda.cripto()
  const dados = DADOS_DO_PENDENTE.parse(JSON.parse(cripto.decifrar(pendente.dados_enc, aadDoPendente(uid))))
  const cpfHash = cripto.hmacCpf(dados.cpf)
  if (cpfHash !== pendente.cpf_hash) {
    ajuda.registrar('cpf_divergente')
    return falha('erro_interno')
  }
  const uf = dados.celular === undefined ? null : ufDoCelular(dados.celular)
  const criado = await ajuda.sql.chamar('create_profile', {
    p_nome: dados.nome,
    p_cpf_hash: cpfHash,
    p_cpf_enc: cripto.cifrar(dados.cpf, `profiles.cpf_enc:${uid}`),
    p_nascimento: dados.nascimento,
    p_telefone_enc:
      dados.celular === undefined || uf === null ? null : cripto.cifrar(dados.celular, `profiles.telefone_enc:${uid}`),
    p_uf: uf,
  })
  if (!criado.ok) {
    switch (criado.motivo) {
      // O CPF jÃƒÂ¡ ÃƒÂ© de outra conta (ela recebe o aviso no banco), ÃƒÂ© de funcionÃƒÂ¡rio ou a idade mudou: o usuÃƒÂ¡rio do Auth
      // que acabou de confirmar nÃƒÂ£o vira participante e ÃƒÂ© apagado (S01-03).
      case 'cpf_indisponivel':
      case 'cpf_impedido':
      case 'inelegivel': {
        const { error } = await ajuda.auth().admin.deleteUser(uid)
        if (error !== null) ajuda.registrar(detalheDoAuth('deleteUser', error))
        return falha('cadastro_nao_concluido')
      }
      // Conta da equipe: nunca apagar; sÃƒÂ³ encerrar esta sessÃƒÂ£o.
      case 'conta_equipe':
        await ajuda.encerrar('local')
        return falha('cadastro_nao_concluido')
      case 'sem_pendente':
      case 'cadastro_expirado':
        await ajuda.encerrar('local')
        return criado
      default:
        return criado
    }
  }
  // Marco Civil: a confirmaÃƒÂ§ÃƒÂ£o jÃƒÂ¡ entra na conta. Sem o registro, a pessoa entra de novo (o perfil fica).
  if (!(await ajuda.registrarAcesso('conta.confirmar'))) {
    await ajuda.encerrar('local')
    return falha('tente_novamente')
  }
  return ok({ primeiro_nome: primeiroNome(dados.nome) })
}

/** Para o atalho de desenvolvimento: conclui o cadastro de quem jÃƒÂ¡ confirmou o e-mail no Auth (sessÃƒÂ£o nova). */
export const concluirCadastro = servico({
  nome: 'conta.concluirCadastro',
  entrada: entradaVazia,
  saida: z.object({ primeiro_nome: z.string() }),
  erros: ['cadastro_expirado', 'cadastro_nao_concluido'],
  executar: (_dados, ajuda) => concluirNaSessao(ajuda),
})

/** O e-mail do token (cookie ou arquivo de sessÃƒÂ£o) ou o informado. `null` = token adulterado, vencido ou de outra chave. */
function emailDaEntrada(
  ajuda: { cripto: AjudaPublica<never>['cripto'] },
  dados: { token_cadastro?: string | undefined; email?: string | undefined },
): { email: string; vencido: boolean } | null {
  if (dados.email !== undefined) return { email: dados.email, vencido: false }
  return abrirTokenCadastro(ajuda.cripto(), dados.token_cadastro ?? '')
}

/** `conta confirmar` (V1, sem Turnstile): 5 erros por cÃƒÂ³digo invalidam o cÃƒÂ³digo; o perfil nasce na sessÃƒÂ£o nova. */
export const confirmar = servicoPublico({
  nome: 'conta.confirmar',
  entrada: entradaConfirmar,
  saida: saidaContaConfirmada,
  erros: ['codigo_incorreto', 'codigo_expirado', 'codigo_invalidado', 'cadastro_expirado', 'cadastro_nao_concluido'],
  semSessao: ['signup_pending_status', 'rate_hit_srv'],
  executar: async (dados, ajuda) => {
    const origem = emailDaEntrada(ajuda, dados)
    // S01-V6: token adulterado ou vencido nÃƒÂ£o diz nada alÃƒÂ©m de "cÃƒÂ³digo incorreto".
    if (origem === null || origem.vencido) return falha('codigo_incorreto')
    const { email } = origem

    const status = await ajuda.sql.chamar('signup_pending_status', {
      p_email_hash: ajuda.sinais().hash('email', email),
    })
    if (!status.ok) return status
    const envios = z.object({ envios: z.number().int().nullable() }).parse(status.dados).envios ?? 0
    // A chave muda a cada reenvio: o cÃƒÂ³digo novo ganha 5 tentativas novas (S01-07).
    const chave = ajuda.sinais().chave('codigo_cadastro', `${email}|${String(envios)}`)
    const tentativa = await contarTentativaDeCodigo(ajuda.sql, chave)
    if (!tentativa.ok) return tentativa

    const verificado = await ajuda.auth().verifyOtp({ email, token: dados.codigo, type: 'signup' })
    if (verificado.error !== null) {
      const tipo = classificarErroDoAuth(verificado.error)
      if (tipo === 'pausado') return falha('servico_pausado')
      if (tipo === 'limite') return falha('limite_excedido')
      // O Auth responde `otp_expired` tanto para o cÃƒÂ³digo errado quanto para o vencido.
      if (tipo === 'codigo' || tipo === 'credenciais') return falha('codigo_incorreto')
      ajuda.registrar(detalheDoAuth('verifyOtp', verificado.error))
      return falha('erro_interno')
    }
    const sessaoDoAuthNova = verificado.data.session
    if (sessaoDoAuthNova === null) return falha('erro_interno')
    const comSessao = await ajuda.comSessao(sessaoDoAuthNova.access_token)
    if (!comSessao.ok) return falha('erro_interno')
    const concluido = await concluirNaSessao(comSessao.dados)
    if (!concluido.ok) return concluido
    const sessao: SessaoDoAuth = sessaoDoAuth(sessaoDoAuthNova)
    return ok({ primeiro_nome: concluido.dados.primeiro_nome, sessao })
  },
})

/** `conta reenviar-codigo` (V2, Turnstile): mesmas respostas com ou sem cadastro; sÃƒÂ³ reenvia se hÃƒÂ¡ pendente. */
export const reenviarCodigo = servicoPublico({
  nome: 'conta.reenviarCodigo',
  entrada: entradaReenviar,
  saida: saidaReenvio,
  erros: ['aguarde_reenvio', 'limite_reenvios', 'cadastro_expirado'],
  turnstile: 'reenviar_codigo',
  semSessao: ['signup_pending_status', 'rate_hit_srv'],
  executar: (dados, ajuda) =>
    comTempoMinimo(TEMPO_MINIMO_MS, async () => {
      const origem = emailDaEntrada(ajuda, dados)
      // O vencimento vem do prÃƒÂ³prio token (24 h), nÃƒÂ£o do banco: nÃƒÂ£o revela se hÃƒÂ¡ cadastro.
      if (origem === null || origem.vencido) return falha('cadastro_expirado')
      const contado = await contarEnvio(ajuda.sql, ajuda.sinais(), origem.email)
      if (!contado.ok) return contado

      const status = await ajuda.sql.chamar('signup_pending_status', {
        p_email_hash: ajuda.sinais().hash('email', origem.email),
        p_novo_envio: true,
      })
      if (!status.ok) return status
      if (z.object({ pendente: z.boolean() }).parse(status.dados).pendente) {
        const { error } = await ajuda.auth().resend({ type: 'signup', email: origem.email })
        // Falha do Auth nÃƒÂ£o muda a resposta (nÃƒÂ£o pode revelar que havia cadastro); fica registrada.
        if (error !== null) ajuda.registrar(detalheDoAuth('resend', error))
      }
      const agora = Date.now()
      return ok({
        reenviar_em: emIso(agora + INTERVALO_DE_REENVIO_S * 1000),
        expira_em: emIso(agora + VALIDADE_DO_CODIGO_S * 1000),
      })
    }),
})
