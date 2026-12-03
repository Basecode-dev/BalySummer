import { z } from 'zod'
import { mascararEmail, primeiroNome } from '../cripto/mascaras.ts'
import { criarHashesDoContexto } from '../nucleo/contadores.ts'
import { falha, ok } from '../nucleo/erros.ts'
import type { CodigoErro, Falha, Resultado } from '../nucleo/erros.ts'
import { faixaDoIp } from '../nucleo/ip.ts'
import { servico, servicoPublico } from '../nucleo/servico.ts'
import type { AjudaComSessao, AjudaPublica } from '../nucleo/servico.ts'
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
  codigoDaSenhaRecusada,
  comTempoMinimo,
  contarEnvio,
  contarEnvioDoCadastro,
  contarFormulario,
  contarTentativaDeCodigo,
  detalheDoAuth,
  emIso,
  encerrarSemVerificar,
  INTERVALO_DE_REENVIO_S,
  sessaoDoAuth,
  TEMPO_MINIMO_MS,
  VALIDADE_DO_CADASTRO_MS,
  VALIDADE_DO_CODIGO_S,
} from './regras.ts'
import { abrirTokenCadastro, selarTokenCadastro } from './token.ts'

/**
 * Cadastro do participante (S-01; CONTRATO-TELAS C3, V1, V2): os dados ficam pendentes e cifrados por 24 h, e o CPF
 * só é reservado na confirmação do código, quando o perfil nasce (`create_profile`). Ninguém descobre pelo cadastro
 * se um e-mail ou CPF já existe: resposta e tempo iguais em qualquer caso, menos o CPF impedido (R3).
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
 * Apaga o usuário que o `signUp` desta chamada acabou de criar, quando o pendente não pôde ser gravado. Nunca apaga
 * usuário antigo, convidado ou que já tenha pendente (ex.: a mesma pessoa com o cadastro de outra aba).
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
  // S-30: antes de tudo e em qualquer estado da conta, nos contadores próprios do formulário (o reenvio e a
  // recuperação ficam livres, mesmo com o formulário refeito).
  const formulario = await contarFormulario(ajuda.sql, sinais, dados.email, (detalhe) => {
    ajuda.registrar(detalhe)
  })
  if (!formulario.ok) return formulario
  const cpfHash = cripto.hmacCpf(dados.cpf)
  const impedido = await ajuda.sql.chamar('cpf_impedido_srv', { p_cpf_hash: cpfHash })
  if (!impedido.ok) return impedido
  // R3: o funcionário da Baly é recusado já aqui, antes do Auth, sem gravar nada (a única resposta diferente).
  if (impedido.dados === true) return falha('cpf_impedido')

  // O 1º código sai agora: conta para o intervalo do reenvio (a hora e o dia do formulário já foram contados acima).
  const contado = await contarEnvioDoCadastro(ajuda.sql, sinais, dados.email)
  if (!contado.ok) return contado

  const pendente = await haPendente(ajuda, dados.email)
  if (!pendente.ok) return pendente
  if (pendente.dados) return respostaDoCadastro(ajuda, dados.email)

  const { data, error } = await ajuda.auth().signUp({ email: dados.email, password: dados.senha })
  if (error !== null) {
    const tipo = classificarErroDoAuth(error)
    ajuda.registrar(detalheDoAuth('signUp', error))
    // Cota de e-mails do Auth esgotada: só o e-mail novo chega a enviar (o já confirmado recebe o usuário fictício,
    // sem envio). Responder `limite_excedido` diria quem tem conta; a resposta é a de sempre, e o incidente fica no
    // registro acima. O limite por IP do Auth (`over_request_rate_limit`) vem antes da busca e vale para todos.
    if (error.code === 'over_email_send_rate_limit') return respostaDoCadastro(ajuda, dados.email)
    if (tipo === 'pausado') return falha('servico_pausado')
    if (tipo === 'limite') return falha('limite_excedido')
    if (tipo === 'email_invalido') return falha('entrada_invalida', { campos: { email: 'email_invalido' } })
    if (tipo === 'senha_fraca') return falha('entrada_invalida', { campos: { senha: codigoDaSenhaRecusada(error) } })
    return falha('erro_interno')
  }
  const usuario = data.user
  // Com a confirmação ligada, e-mail já confirmado volta como usuário fictício, sem identidades: mesma resposta.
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
    // Usuário antigo ainda não confirmado, ou o pendente de outra aba: nada a desfazer, mesma resposta.
    case 'usuario_invalido':
    case 'pendente_existente':
      ajuda.registrar(`signup_pending_save: ${salvo.motivo}`)
      return respostaDoCadastro(ajuda, dados.email)
    case 'cpf_impedido':
      await apagarUsuarioNovo(ajuda, dados.email, usuario)
      return falha('cpf_impedido')
    case 'inelegivel':
      // A idade mínima do parâmetro pode ser maior que a do esquema (18 a 21).
      await apagarUsuarioNovo(ajuda, dados.email, usuario)
      return falha('entrada_invalida', { campos: { nascimento: 'menor_de_idade' } })
    default:
      await apagarUsuarioNovo(ajuda, dados.email, usuario)
      return salvo
  }
}

/** `conta criar` (C3, Turnstile): cadastro pendente; o CPF só é reservado na confirmação. */
export const criar = servicoPublico({
  nome: 'conta.criar',
  entrada: entradaCriar,
  saida: saidaCadastroPendente,
  erros: ['cpf_impedido'],
  turnstile: 'cadastro',
  semSessao: ['cpf_impedido_srv', 'signup_pending_status', 'signup_pending_save', 'rate_hit_srv'],
  // 120/min por faixa de IP (08/11, decisão do responsável; eram 30: no 4G a operadora divide o IP, CGNAT). Os 3/h e
  // 5/dia por caixa de e-mail são do próprio formulário, contados em sequência no `criarConta` (S-30).
  limite: (_dados, { ctx }) => [{ uso: 'cadastro_ip', valor: faixaDoIp(ctx.ip), maximo: 120, janela_s: 60 }],
  executar: (dados, ajuda) => comTempoMinimo(TEMPO_MINIMO_MS, () => criarConta(dados, ajuda)),
})

// ── Confirmação: o perfil nasce aqui ──────────────────────────────────────────────────────────────────────────

/** Como terminou a conclusão do cadastro numa sessão nova (a da confirmação do código ou a do login). */
export type Conclusao =
  | { readonly ok: true; readonly primeiro_nome: string }
  | {
      readonly ok: false
      readonly falha: Falha<CodigoErro>
      /**
       * Não há cadastro de participante a concluir: sem pendente, pendente vencido, e-mail ainda não confirmado no
       * Auth ou conta da equipe. No login, a resposta é a de senha errada, como antes da S-29.
       */
      readonly semCadastro: boolean
      /** A sessão nova já foi encerrada aqui (ou o usuário do Auth, apagado): quem chamou não encerra de novo. */
      readonly encerrada: boolean
    }

const naoConcluiu = (falhaDoCadastro: Falha<CodigoErro>, semCadastro: boolean, encerrada: boolean): Conclusao => ({
  ok: false,
  falha: falhaDoCadastro,
  semCadastro,
  encerrada,
})

/**
 * Com a sessão nova (e-mail já confirmado no Auth): lê o pendente, decifra, cria o perfil e registra o acesso com a
 * `rota` de quem chamou. Serve ao `conta confirmar` e ao atalho de desenvolvimento (`concluirCadastro`), pela
 * `concluirNaSessao`, e ao `conta entrar` (S-29, P-374): a conta confirmada no Auth e sem perfil (o "Esqueci a senha"
 * antes do código, ou uma falha entre o `verifyOtp` e o `create_profile`) conclui o cadastro no login.
 */
export async function concluirPendente(ajuda: AjudaComSessao, rota: string): Promise<Conclusao> {
  const uid = ajuda.sessao.user_id
  const lido = await ajuda.sql.chamar('signup_pending_get')
  if (!lido.ok) {
    const vencido = lido.motivo === 'sem_pendente' || lido.motivo === 'cadastro_expirado'
    if (vencido) await ajuda.encerrar('local')
    return naoConcluiu(lido, vencido || lido.motivo === 'email_nao_confirmado', vencido)
  }
  const pendente = z.object({ dados_enc: z.string(), cpf_hash: z.string() }).parse(lido.dados)
  const cripto = ajuda.cripto()
  const dados = DADOS_DO_PENDENTE.parse(JSON.parse(cripto.decifrar(pendente.dados_enc, aadDoPendente(uid))))
  const cpfHash = cripto.hmacCpf(dados.cpf)
  if (cpfHash !== pendente.cpf_hash) {
    ajuda.registrar('cpf_divergente')
    return naoConcluiu(falha('erro_interno'), false, false)
  }
  const uf = dados.celular === undefined ? null : ufDoCelular(dados.celular)
  const telefoneEnc =
    dados.celular === undefined || uf === null ? null : cripto.cifrar(dados.celular, `profiles.telefone_enc:${uid}`)
  const criado = await ajuda.sql.chamar('create_profile', {
    p_nome: dados.nome,
    p_cpf_hash: cpfHash,
    p_cpf_enc: cripto.cifrar(dados.cpf, `profiles.cpf_enc:${uid}`),
    p_nascimento: dados.nascimento,
    p_telefone_enc: telefoneEnc,
    p_uf: uf,
  })
  // S-27: o hash da busca da planilha pelo celular. Antes do `aplicar`, a função não existe: registra e segue (a
  // preparação da gestão cobre depois).
  if (criado.ok && dados.celular !== undefined && telefoneEnc !== null) {
    const hash = await ajuda.sql.chamar('profile_phone_hash_set', {
      p_telefone_enc: telefoneEnc,
      p_hash: cripto.hmacCelular(dados.celular),
    })
    if (!hash.ok) ajuda.registrar('hash do celular não gravado no cadastro')
  }
  if (!criado.ok) {
    switch (criado.motivo) {
      // O CPF já é de outra conta (ela recebe o aviso no banco), é de funcionário ou a idade mudou: o usuário do Auth
      // que acabou de confirmar não vira participante e é apagado (S01-03).
      case 'cpf_indisponivel':
      case 'cpf_impedido':
      case 'inelegivel': {
        const { error } = await ajuda.auth().admin.deleteUser(uid)
        if (error !== null) ajuda.registrar(detalheDoAuth('deleteUser', error))
        return naoConcluiu(falha('cadastro_nao_concluido'), false, error === null)
      }
      // Conta da equipe: nunca apagar; só encerrar esta sessão.
      case 'conta_equipe':
        await ajuda.encerrar('local')
        return naoConcluiu(falha('cadastro_nao_concluido'), true, true)
      case 'sem_pendente':
      case 'cadastro_expirado':
        await ajuda.encerrar('local')
        return naoConcluiu(criado, true, true)
      default:
        return naoConcluiu(criado, false, false)
    }
  }
  // Marco Civil: a confirmação já entra na conta. Sem o registro, a pessoa entra de novo (o perfil fica).
  if (!(await ajuda.registrarAcesso(rota))) {
    await ajuda.encerrar('local')
    return naoConcluiu(falha('tente_novamente'), false, true)
  }
  return { ok: true, primeiro_nome: primeiroNome(dados.nome) }
}

/** O `conta confirmar` e o atalho do dev: a conclusão no formato do serviço, com as mesmas respostas de antes. */
async function concluirNaSessao(ajuda: AjudaComSessao): Promise<Resultado<{ primeiro_nome: string }, CodigoErro>> {
  const conclusao = await concluirPendente(ajuda, 'conta.confirmar')
  return conclusao.ok ? ok({ primeiro_nome: conclusao.primeiro_nome }) : conclusao.falha
}

/** Para o atalho de desenvolvimento: conclui o cadastro de quem já confirmou o e-mail no Auth (sessão nova). */
export const concluirCadastro = servico({
  nome: 'conta.concluirCadastro',
  entrada: entradaVazia,
  saida: z.object({ primeiro_nome: z.string() }),
  erros: ['cadastro_expirado', 'cadastro_nao_concluido'],
  executar: (_dados, ajuda) => concluirNaSessao(ajuda),
})

/** O e-mail do token (cookie ou arquivo de sessão) ou o informado. `null` = token adulterado, vencido ou de outra chave. */
function emailDaEntrada(
  ajuda: { cripto: AjudaPublica<never>['cripto'] },
  dados: { token_cadastro?: string | undefined; email?: string | undefined },
): { email: string; vencido: boolean } | null {
  if (dados.email !== undefined) return { email: dados.email, vencido: false }
  return abrirTokenCadastro(ajuda.cripto(), dados.token_cadastro ?? '')
}

/** `conta confirmar` (V1, sem Turnstile): 5 erros por código invalidam o código; o perfil nasce na sessão nova. */
export const confirmar = servicoPublico({
  nome: 'conta.confirmar',
  entrada: entradaConfirmar,
  saida: saidaContaConfirmada,
  erros: ['codigo_incorreto', 'codigo_expirado', 'codigo_invalidado', 'cadastro_expirado', 'cadastro_nao_concluido'],
  semSessao: ['signup_pending_status', 'rate_hit_srv'],
  executar: async (dados, ajuda) => {
    const origem = emailDaEntrada(ajuda, dados)
    // S01-V6: token adulterado ou vencido não diz nada além de "código incorreto".
    if (origem === null || origem.vencido) return falha('codigo_incorreto')
    const { email } = origem

    const status = await ajuda.sql.chamar('signup_pending_status', {
      p_email_hash: ajuda.sinais().hash('email', email),
    })
    if (!status.ok) return status
    const envios = z.object({ envios: z.number().int().nullable() }).parse(status.dados).envios ?? 0
    // A chave muda a cada reenvio: o código novo ganha 5 tentativas novas (S01-07).
    const chave = ajuda.sinais().chave('codigo_cadastro', `${email}|${String(envios)}`)
    const tentativa = await contarTentativaDeCodigo(ajuda.sql, chave)
    if (!tentativa.ok) return tentativa

    const verificado = await ajuda.auth().verifyOtp({ email, token: dados.codigo, type: 'signup' })
    if (verificado.error !== null) {
      const tipo = classificarErroDoAuth(verificado.error)
      if (tipo === 'pausado') return falha('servico_pausado')
      if (tipo === 'limite') return falha('limite_excedido')
      // O Auth responde `otp_expired` tanto para o código errado quanto para o vencido.
      if (tipo === 'codigo' || tipo === 'credenciais') return falha('codigo_incorreto')
      ajuda.registrar(detalheDoAuth('verifyOtp', verificado.error))
      return falha('erro_interno')
    }
    const sessaoDoAuthNova = verificado.data.session
    if (sessaoDoAuthNova === null) return falha('erro_interno')
    const comSessao = await ajuda.comSessao(sessaoDoAuthNova.access_token)
    if (!comSessao.ok) return encerrarSemVerificar(ajuda, sessaoDoAuthNova.access_token)
    const concluido = await concluirNaSessao(comSessao.dados)
    if (!concluido.ok) return concluido
    const sessao: SessaoDoAuth = sessaoDoAuth(sessaoDoAuthNova)
    return ok({ primeiro_nome: concluido.dados.primeiro_nome, sessao })
  },
})

/** `conta reenviar-codigo` (V2, Turnstile): mesmas respostas com ou sem cadastro; só reenvia se há pendente. */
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
      // O vencimento vem do próprio token (24 h), não do banco: não revela se há cadastro.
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
        // Falha do Auth não muda a resposta (não pode revelar que havia cadastro); fica registrada.
        if (error !== null) ajuda.registrar(detalheDoAuth('resend', error))
      }
      const agora = Date.now()
      return ok({
        reenviar_em: emIso(agora + INTERVALO_DE_REENVIO_S * 1000),
        expira_em: emIso(agora + VALIDADE_DO_CODIGO_S * 1000),
      })
    }),
})
