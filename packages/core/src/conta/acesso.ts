import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { primeiroNome } from '../cripto/mascaras.ts'
import { falha, ok } from '../nucleo/erros.ts'
import type { CodigoErro, Resultado } from '../nucleo/erros.ts'
import { faixaDoIp } from '../nucleo/ip.ts'
import { servico, servicoPublico } from '../nucleo/servico.ts'
import type { AjudaComSessao, AjudaPublica } from '../nucleo/servico.ts'
import { concluirPendente } from './cadastro.ts'
import type { Conclusao } from './cadastro.ts'
import { emailCanonico } from './email.ts'
import {
  entradaEntrar,
  entradaRecuperar,
  entradaRedefinir,
  entradaVazia,
  esquemaSenhaDaEquipe,
  saidaContaConfirmada,
  saidaRecuperacao,
  saidaVazia,
} from './esquemas.ts'
import {
  classificarErroDoAuth,
  codigoDaSenhaRecusada,
  comTempoMinimo,
  contarEnvio,
  contarTentativaDeCodigo,
  contarTentativaDeLogin,
  detalheDoAuth,
  emIso,
  encerrarSemVerificar,
  INTERVALO_DE_REENVIO_S,
  sessaoDoAuth,
  TEMPO_MINIMO_MS,
} from './regras.ts'

/**
 * Entrar, recuperar a senha e sair (S-01; CONTRATO-TELAS E1 a E4). Mesma resposta e tempo para senha errada, e-mail
 * inexistente, e-mail não confirmado e conta sem perfil (inclusive a da equipe). Desde a S-29, a conta confirmada no
 * Auth e sem perfil, com o cadastro pendente válido, conclui o cadastro no login (só depois da senha certa).
 */

/** 50 falhas de login na hora para um e-mail, somando todas as faixas de IP, avisam o titular (força bruta distribuída). */
const FALHAS_PARA_AVISO = 50

const BLOQUEIO = z.object({ bloqueado: z.boolean(), ate: z.string().nullish() })

function segundosAte(ate: string | null | undefined): number {
  const fim = Date.parse(ate ?? '')
  return Number.isFinite(fim) ? Math.max(1, Math.ceil((fim - Date.now()) / 1000)) : 900
}

export type FuncoesDoLogin = 'login_check_srv' | 'login_fail_srv' | 'login_alerta_srv' | 'rate_hit_srv'

/** As duas chaves de `valor` (e-mail + faixa; na equipe, com o prefixo `admin:`, S-02): o bloqueio e as tentativas. */
export function chavesDoLogin(ajuda: AjudaPublica<FuncoesDoLogin>, valor: string) {
  const sinais = ajuda.sinais()
  return { bloqueio: sinais.chave('login', valor), tentativa: sinais.chave('login_tentativa', valor) }
}

/**
 * Bloqueio da chave, sem chamar o Auth; livre, a tentativa já conta (`contarTentativaDeLogin`), antes do Auth: a
 * falha só é contada depois da resposta dele, e várias tentativas em paralelo passariam todas da leitura.
 */
export async function consultarBloqueio(
  ajuda: AjudaPublica<FuncoesDoLogin>,
  chaves: { readonly bloqueio: string; readonly tentativa: string },
): Promise<Resultado<null, CodigoErro>> {
  const consulta = await ajuda.sql.chamar('login_check_srv', { p_chave: chaves.bloqueio })
  if (!consulta.ok) return consulta
  const bloqueio = BLOQUEIO.parse(consulta.dados)
  if (bloqueio.bloqueado) return falha('acesso_bloqueado', { aguarde_s: segundosAte(bloqueio.ate) })
  return contarTentativaDeLogin(ajuda.sql, chaves.tentativa)
}

/** Conta a falha (bloqueio por e-mail + faixa; teto por e-mail) e devolve a resposta única. */
export async function registrarFalha(
  ajuda: AjudaPublica<FuncoesDoLogin>,
  email: string,
  chave: string,
): Promise<Resultado<never, CodigoErro>> {
  const falhou = await ajuda.sql.chamar('login_fail_srv', { p_chave: chave })
  const teto = await ajuda.sql.chamar('rate_hit_srv', {
    p_chave: ajuda.sinais().chave('login_falhas_email', emailCanonico(email)),
    p_limite: FALHAS_PARA_AVISO - 1,
    p_janela: '3600 seconds',
  })
  // Da 50ª falha em diante; o banco manda no máximo um aviso por hora ao titular (se a conta existir).
  if (teto.ok && teto.dados === false) {
    const aviso = await ajuda.sql.chamar('login_alerta_srv', { p_email: email })
    if (!aviso.ok) ajuda.registrar('login_alerta_srv falhou')
  }
  if (!falhou.ok) return falhou
  const bloqueio = BLOQUEIO.parse(falhou.dados)
  return bloqueio.bloqueado
    ? falha('acesso_bloqueado', { aguarde_s: segundosAte(bloqueio.ate) })
    : falha('credenciais_invalidas')
}

/** `conta entrar` (E1, Turnstile): bloqueio de 15 min depois de 5 falhas por e-mail + /24, sem chamar o Auth. */
export const entrar = servicoPublico({
  nome: 'conta.entrar',
  entrada: entradaEntrar,
  saida: saidaContaConfirmada,
  erros: ['credenciais_invalidas', 'acesso_bloqueado', 'cadastro_nao_concluido'],
  turnstile: 'entrar',
  semSessao: ['login_check_srv', 'login_fail_srv', 'login_alerta_srv', 'rate_hit_srv'],
  executar: (dados, ajuda) =>
    comTempoMinimo(TEMPO_MINIMO_MS, async () => {
      const chaves = chavesDoLogin(ajuda, `${emailCanonico(dados.email)}|${faixaDoIp(ajuda.ctx.ip)}`)
      const chave = chaves.bloqueio
      const bloqueio = await consultarBloqueio(ajuda, chaves)
      if (!bloqueio.ok) return bloqueio

      const { data, error } = await ajuda.auth().signInWithPassword({ email: dados.email, password: dados.senha })
      if (error !== null) {
        const tipo = classificarErroDoAuth(error)
        if (tipo === 'pausado') return falha('servico_pausado')
        if (tipo === 'limite') return falha('limite_excedido')
        // Senha errada, e-mail inexistente ou não confirmado: a mesma falha, contada do mesmo jeito.
        if (tipo === 'credenciais') return registrarFalha(ajuda, dados.email, chave)
        ajuda.registrar(detalheDoAuth('signInWithPassword', error))
        return falha('erro_interno')
      }

      const comSessao = await ajuda.comSessao(data.session.access_token)
      if (!comSessao.ok) return encerrarSemVerificar(ajuda, data.session.access_token)
      const sessao = comSessao.dados
      const resumo = await sessao.sql.chamar('account_summary')
      if (!resumo.ok && resumo.erro !== 'sem_permissao') {
        await sessao.encerrar('local')
        return resumo
      }
      if (!resumo.ok) {
        // S-29 (P-374): senha certa e sem perfil. O Auth confirmou o e-mail (o "Esqueci a senha" antes do código, ou
        // uma falha entre o `verifyOtp` e o `create_profile`) e o perfil não nasceu: o login conclui o cadastro pelo
        // mesmo caminho da confirmação do código. Antes, a pessoa ficava sem saída até o job apagar a conta.
        let conclusao: Conclusao
        try {
          conclusao = await concluirPendente(sessao, 'conta.entrar')
        } catch (erro) {
          // Pendente que não decifra ou resposta fora do formato: a sessão que o login abriu não fica para trás.
          await sessao.encerrar('local')
          throw erro
        }
        if (conclusao.ok) {
          return ok({ primeiro_nome: conclusao.primeiro_nome, sessao: sessaoDoAuth(data.session) })
        }
        if (!conclusao.encerrada) await sessao.encerrar('local')
        // Sem cadastro a concluir (inclusive a conta da equipe e o pendente vencido): a mesma resposta de senha errada.
        return conclusao.semCadastro ? falha('credenciais_invalidas') : conclusao.falha
      }
      // Marco Civil: sem o registro de acesso, não há entrada.
      if (!(await sessao.registrarAcesso('conta.entrar'))) {
        await sessao.encerrar('local')
        return falha('tente_novamente')
      }
      const nome = z.object({ nome: z.string() }).parse(resumo.dados).nome
      return ok({ primeiro_nome: primeiroNome(nome), sessao: sessaoDoAuth(data.session) })
    }),
})

/** `conta recuperar` (E2, Turnstile): sempre a mesma resposta; os mesmos contadores do reenvio do código. */
export const recuperar = servicoPublico({
  nome: 'conta.recuperar',
  entrada: entradaRecuperar,
  saida: saidaRecuperacao,
  erros: ['aguarde_reenvio', 'limite_reenvios'],
  turnstile: 'recuperar',
  semSessao: ['rate_hit_srv'],
  executar: (dados, ajuda) =>
    comTempoMinimo(TEMPO_MINIMO_MS, async () => {
      const agora = Date.now()
      const contado = await contarEnvio(ajuda.sql, ajuda.sinais(), dados.email)
      if (!contado.ok) return contado
      // O Auth não revela se a conta existe; um erro dele também não muda a resposta.
      const { error } = await ajuda.auth().resetPasswordForEmail(dados.email)
      if (error !== null) ajuda.registrar(detalheDoAuth('resetPasswordForEmail', error))
      return ok({ reenviar_em: emIso(agora + INTERVALO_DE_REENVIO_S * 1000) })
    }),
})

/**
 * `conta redefinir-senha` (E3, sem Turnstile): 5 tentativas por hora por e-mail e faixa de IP; com o código certo, a
 * senha muda, o titular é avisado no sino e todas as sessões são encerradas (a pessoa entra de novo). Serve também à
 * equipe. A faixa entra na chave porque aqui não há Turnstile: só pelo e-mail, qualquer um queimaria as 5 tentativas
 * do titular e travaria a recuperação dele; com a faixa, a força bruta distribuída continua inviável (10^10 códigos).
 */
export const redefinirSenha = servicoPublico({
  nome: 'conta.redefinirSenha',
  entrada: entradaRedefinir,
  saida: saidaVazia,
  erros: ['codigo_incorreto', 'codigo_expirado', 'codigo_invalidado'],
  semSessao: ['rate_hit_srv'],
  executar: async (dados, ajuda) => {
    const chave = ajuda.sinais().chave('codigo_recuperacao', `${emailCanonico(dados.email)}|${faixaDoIp(ajuda.ctx.ip)}`)
    const tentativa = await contarTentativaDeCodigo(ajuda.sql, chave, 3600)
    if (!tentativa.ok) return tentativa

    const verificado = await ajuda.auth().verifyOtp({ email: dados.email, token: dados.codigo, type: 'recovery' })
    if (verificado.error !== null) {
      const tipo = classificarErroDoAuth(verificado.error)
      if (tipo === 'pausado') return falha('servico_pausado')
      if (tipo === 'limite') return falha('limite_excedido')
      if (tipo === 'codigo' || tipo === 'credenciais') return falha('codigo_incorreto')
      ajuda.registrar(detalheDoAuth('verifyOtp', verificado.error))
      return falha('erro_interno')
    }
    const nova = verificado.data.session
    if (nova === null) return falha('erro_interno')
    const comSessao = await ajuda.comSessao(nova.access_token)
    if (!comSessao.ok) return encerrarSemVerificar(ajuda, nova.access_token)
    const sessao = comSessao.dados

    // A equipe usa este mesmo fluxo e precisa de 12+ caracteres (decisão do responsável, 05/11). Só dá para saber
    // quem é depois do código; a linha da equipe é lida com a RLS (cada pessoa lê a sua), e só se a senha for curta.
    if (!esquemaSenhaDaEquipe.safeParse(dados.senha).success) {
      const equipe = await sessao
        .dbUsuario()
        .from('admin_roles')
        .select('papel')
        .eq('user_id', sessao.sessao.user_id)
        .maybeSingle()
      if (equipe.error !== null || equipe.data !== null) {
        await sessao.encerrar('global')
        if (equipe.error !== null) {
          ajuda.registrar(`admin_roles: ${typeof equipe.error.code === 'string' ? equipe.error.code : '?'}`)
          return falha('erro_interno')
        }
        return falha('entrada_invalida', { campos: { senha: 'senha_fraca_equipe' } })
      }
    }

    const { error } = await sessao.auth().admin.updateUserById(sessao.sessao.user_id, { password: dados.senha })
    if (error !== null) {
      await descartarSenhaDoPendente(sessao)
      await sessao.encerrar('global')
      if (classificarErroDoAuth(error) === 'senha_fraca') {
        return falha('entrada_invalida', { campos: { senha: codigoDaSenhaRecusada(error) } })
      }
      ajuda.registrar(detalheDoAuth('updateUserById', error))
      return falha('erro_interno')
    }
    // Trocar a senha pela API de administração já encerra todas as sessões da pessoa, inclusive a que o código abriu
    // (experimento de 08/11): com a senha nova, ela entra de novo. O aviso do sino precisa de uma sessão válida: uma
    // entrada com a senha nova, encerrada logo depois. Sem ela (Auth fora, limite), a senha já mudou: só sem o aviso.
    const entrada = await ajuda.auth().signInWithPassword({ email: dados.email, password: dados.senha })
    if (entrada.error !== null) {
      ajuda.registrar(detalheDoAuth('signInWithPassword', entrada.error))
      return ok({})
    }
    const depois = await ajuda.comSessao(entrada.data.session.access_token)
    if (!depois.ok) {
      await encerrarSemVerificar(ajuda, entrada.data.session.access_token)
      return ok({})
    }
    const aviso = await depois.dados.sql.chamar('aviso_senha_alterada')
    if (!aviso.ok) ajuda.registrar('aviso_senha_alterada falhou')
    if (!(await depois.dados.encerrar('global'))) return falha('erro_interno')
    return ok({})
  },
})

/**
 * S-29: o código da recuperação confirma o e-mail no Auth. Se a troca da senha falha depois dele (senha vazada, Auth
 * fora) numa conta com o cadastro pendente, a senha que fica é a do formulário do cadastro, que pode ser de outra pessoa
 * (quem se cadastrou antes com este e-mail); e, com o e-mail confirmado, o login concluiria esse cadastro com ela. Uma
 * senha aleatória toma o lugar: o dono da caixa pede outro código (este já foi usado) e escolhe a dele. Conta sem
 * pendente (participante com perfil, equipe) fica como antes, com a senha antiga.
 */
async function descartarSenhaDoPendente(sessao: AjudaComSessao): Promise<void> {
  const pendente = await sessao.sql.chamar('signup_pending_get')
  if (!pendente.ok) return
  const aleatoria = `${randomBytes(32).toString('base64url')}Aa1`
  const { error } = await sessao.auth().admin.updateUserById(sessao.sessao.user_id, { password: aleatoria })
  if (error !== null) sessao.registrar(detalheDoAuth('updateUserById (senha do pendente)', error))
}

/** `conta sair` (E4): encerra todas as sessões da conta no Auth (o token antigo passa a ser recusado no banco). */
export const sair = servico({
  nome: 'conta.sair',
  entrada: entradaVazia,
  saida: saidaVazia,
  executar: async (_dados, ajuda) => ((await ajuda.encerrar('global')) ? ok({}) : falha('erro_interno')),
})
