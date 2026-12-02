import { z } from 'zod'
import { chavesDoLogin, consultarBloqueio, registrarFalha } from '../conta/acesso.ts'
import { emailCanonico } from '../conta/email.ts'
import {
  bater,
  classificarErroDoAuth,
  codigoDaSenhaRecusada,
  comTempoMinimo,
  detalheDoAuth,
  emIso,
  encerrarSemVerificar,
  sessaoDoAuth,
  TEMPO_MINIMO_MS,
} from '../conta/regras.ts'
import { segundosAteVirar } from '../nucleo/contadores.ts'
import { falha, ok } from '../nucleo/erros.ts'
import type { CodigoErro, Resultado } from '../nucleo/erros.ts'
import { faixaDoIp } from '../nucleo/ip.ts'
import { servico, servicoPublico } from '../nucleo/servico.ts'
import type { AjudaComSessao } from '../nucleo/servico.ts'
import { encerrarToken, erroDoVerify, fatoresTotp, linhaDaEquipe, podeEntrar } from './comum.ts'
import {
  entradaAtivar,
  entradaEntrarEquipe,
  entradaEntrarTotp,
  saidaAtivar,
  saidaEntrarEquipe,
  saidaEntrarTotp,
} from './esquemas.ts'
import { sessaoEquipeDe } from './sessaoEquipe.ts'

/**
 * Entrada da equipe no painel (S-02; CONTRATO-TELAS Q1, Q2, Q4). Duas etapas: e-mail + senha + Turnstile, com
 * resposta única (`credenciais_invalidas` também para quem não é da equipe, §4.3), e o código do autenticador, que
 * transforma a sessão `aal1` em `aal2`. Sem TOTP, o papel não vale: o banco confere a cada função (`private.papel`).
 */

const TOTP_CHECK = z.object({ bloqueado: z.boolean(), aguarde_s: z.number().int().nullable() })

/**
 * Falhas de TOTP da conta na hora (`staff_totp_check` da frente B): com `falhou = false`, só consulta; com `true`,
 * conta a falha. 10 falhas bloqueiam até a hora virar, e a 10ª gera o alerta à gestão (`totp_falhas`). Falha fechado.
 */
async function falhasDeTotp(ajuda: AjudaComSessao, falhou: boolean): Promise<Resultado<null, CodigoErro>> {
  const r = await ajuda.sql.chamar('staff_totp_check', { p_falhou: falhou })
  if (!r.ok) return r
  const lido = TOTP_CHECK.safeParse(r.dados)
  if (!lido.success) return falha('erro_interno')
  if (!lido.data.bloqueado) return ok(null)
  return falha('limite_excedido', { aguarde_s: lido.data.aguarde_s ?? 3600 })
}

/** `admin entrar`, 1º passo (Q1, Turnstile `admin_entrar`): bloqueio da S-01 com chave própria (`admin:`). */
export const entrar = servicoPublico({
  nome: 'equipe.entrar',
  entrada: entradaEntrarEquipe,
  saida: saidaEntrarEquipe,
  erros: ['credenciais_invalidas', 'acesso_bloqueado'],
  turnstile: 'admin_entrar',
  semSessao: ['login_check_srv', 'login_fail_srv', 'login_alerta_srv', 'rate_hit_srv'],
  executar: (dados, ajuda) =>
    comTempoMinimo(TEMPO_MINIMO_MS, async () => {
      const chaves = chavesDoLogin(ajuda, `admin:${emailCanonico(dados.email)}|${faixaDoIp(ajuda.ctx.ip)}`)
      const chave = chaves.bloqueio
      const bloqueio = await consultarBloqueio(ajuda, chaves)
      if (!bloqueio.ok) return bloqueio

      const { data, error } = await ajuda.auth().signInWithPassword({ email: dados.email, password: dados.senha })
      if (error !== null) {
        const tipo = classificarErroDoAuth(error)
        if (tipo === 'pausado') return falha('servico_pausado')
        if (tipo === 'limite') return falha('limite_excedido')
        if (tipo === 'credenciais') return registrarFalha(ajuda, dados.email, chave)
        ajuda.registrar(detalheDoAuth('signInWithPassword', error))
        return falha('erro_interno')
      }

      const comSessao = await ajuda.comSessao(data.session.access_token)
      if (!comSessao.ok) return encerrarSemVerificar(ajuda, data.session.access_token)
      const sessao = comSessao.dados
      const linha = await linhaDaEquipe(sessao)
      if (!linha.ok) {
        await sessao.encerrar('local')
        return linha
      }
      // Participante com a senha certa, papel revogado ou convite vencido: a mesma resposta e a mesma contagem.
      if (!podeEntrar(linha.dados)) {
        await sessao.encerrar('local')
        return registrarFalha(ajuda, dados.email, chave)
      }
      const fatores = await fatoresTotp(sessao)
      if (!fatores.ok) {
        await sessao.encerrar('local')
        return fatores
      }
      return ok({
        proximo: fatores.dados.verificados.length > 0 ? ('totp' as const) : ('cadastrar_totp' as const),
        sessao: sessaoDoAuth(data.session),
      })
    }),
})

/**
 * Depois do verify do TOTP (`admin entrar` e `admin mfa confirmar`): o token novo (`aal2`, mesma sessão) passa pela
 * `getClaims`, as outras sessões da conta são encerradas (uma sessão por conta; o Auth já apagou as `aal1`) e o acesso
 * é registrado (Marco Civil). Qualquer falha encerra a sessão nova.
 */
export async function concluirEntradaDaEquipe(
  ajuda: AjudaComSessao,
  novo: { access_token: string; refresh_token: string; expires_at?: number | undefined; expires_in?: number },
  rota: string,
) {
  const verificada = await ajuda.verificar(novo.access_token)
  const equipe =
    verificada.ok && verificada.dados.user_id === ajuda.sessao.user_id ? sessaoEquipeDe(verificada.dados) : null
  if (equipe === null) {
    await encerrarToken(ajuda, novo.access_token, 'local')
    return falha('erro_interno')
  }
  if (!(await encerrarToken(ajuda, novo.access_token, 'others')) || !(await ajuda.registrarAcesso(rota))) {
    await encerrarToken(ajuda, novo.access_token, 'local')
    return falha('tente_novamente')
  }
  return ok({ expira_em: equipe.expira_em, sessao: sessaoDoAuth(novo) })
}

/** `admin entrar`, 2º passo (Q2): o código do autenticador sobre a sessão `aal1` do 1º passo. */
export const entrarTotp = servico({
  nome: 'equipe.entrarTotp',
  entrada: entradaEntrarTotp,
  saida: saidaEntrarTotp,
  erros: ['totp_incorreto'],
  semSessao: ['rate_hit_srv'],
  executar: async (dados, ajuda) => {
    const linha = await linhaDaEquipe(ajuda)
    if (!linha.ok) return linha
    if (!podeEntrar(linha.dados)) return falha('sem_permissao')
    const fatores = await fatoresTotp(ajuda)
    if (!fatores.ok) return fatores
    const [fator] = fatores.dados.verificados
    if (fator === undefined) return falha('totp_incorreto')

    // 10 falhas na hora: nem chama o Auth.
    const bloqueio = await falhasDeTotp(ajuda, false)
    if (!bloqueio.ok) return bloqueio
    // A falha só é contada depois do verify: em paralelo, todas passariam da leitura acima. A tentativa conta antes,
    // no mesmo teto de 10 por hora por conta, acertos inclusive.
    const tentativa = await bater(ajuda.semSessao, ajuda.sinais().chave('admin_totp', ajuda.sessao.user_id), 10, 3600)
    if (!tentativa.ok) return tentativa
    if (!tentativa.dados) return falha('limite_excedido', { aguarde_s: segundosAteVirar(3600) })

    const { data, error } = await ajuda.mfa().challengeAndVerify({ factorId: fator, code: dados.totp })
    if (error !== null) {
      const codigo = erroDoVerify(ajuda, error)
      if (codigo !== 'totp_incorreto') return falha(codigo)
      const contada = await falhasDeTotp(ajuda, true)
      // A falha desta tentativa é `totp_incorreto` mesmo quando bloqueia (a próxima dá limite_excedido).
      return !contada.ok && contada.erro !== 'limite_excedido' ? contada : falha('totp_incorreto')
    }
    const concluida = await concluirEntradaDaEquipe(ajuda, data, 'admin.entrar')
    if (!concluida.ok) return concluida
    return ok({ sessao_expira_em: emIso(concluida.dados.expira_em), sessao: concluida.dados.sessao })
  },
})

/**
 * `admin ativar` (Q4, sem Turnstile: o convite tem código, §4.4): código do e-mail do convite + senha própria. 5
 * tentativas por hora por e-mail e faixa de IP. Devolve a sessão `aal1`, que só serve para cadastrar o TOTP.
 */
export const ativar = servicoPublico({
  nome: 'equipe.ativar',
  entrada: entradaAtivar,
  saida: saidaAtivar,
  erros: ['convite_invalido', 'codigo_incorreto'],
  limite: (dados, { ctx }) => [
    { uso: 'admin_ativar', valor: `${emailCanonico(dados.email)}|${faixaDoIp(ctx.ip)}`, maximo: 5, janela_s: 3600 },
  ],
  executar: async (dados, ajuda) => {
    const verificado = await ajuda.auth().verifyOtp({ email: dados.email, token: dados.codigo, type: 'invite' })
    if (verificado.error !== null) {
      const tipo = classificarErroDoAuth(verificado.error)
      if (tipo === 'pausado') return falha('servico_pausado')
      if (tipo === 'limite') return falha('limite_excedido')
      // O Auth responde `otp_expired` tanto para o código errado quanto para o vencido (10 min).
      if (tipo === 'codigo' || tipo === 'credenciais') return falha('codigo_incorreto')
      ajuda.registrar(detalheDoAuth('verifyOtp', verificado.error))
      return falha('erro_interno')
    }
    const nova = verificado.data.session
    if (nova === null) return falha('erro_interno')
    const comSessao = await ajuda.comSessao(nova.access_token)
    if (!comSessao.ok) return encerrarSemVerificar(ajuda, nova.access_token)
    const sessao = comSessao.dados

    const linha = await linhaDaEquipe(sessao)
    if (!linha.ok || !podeEntrar(linha.dados)) {
      await sessao.encerrar('local')
      return linha.ok ? falha('convite_invalido') : linha
    }
    const { error } = await sessao.auth().admin.updateUserById(sessao.sessao.user_id, { password: dados.senha })
    if (error !== null) {
      await sessao.encerrar('local')
      if (classificarErroDoAuth(error) === 'senha_fraca') {
        return falha('entrada_invalida', { campos: { senha: codigoDaSenhaRecusada(error) } })
      }
      ajuda.registrar(detalheDoAuth('updateUserById', error))
      return falha('erro_interno')
    }
    // Trocar a senha pela API de administração encerra todas as sessões da pessoa, inclusive a do código (experimento
    // de 08/11, no dev e na produção). A sessão `aal1` que cadastra o TOTP vem de uma entrada com a senha recém-criada.
    const entrada = await ajuda.auth().signInWithPassword({ email: dados.email, password: dados.senha })
    if (entrada.error !== null) {
      const tipo = classificarErroDoAuth(entrada.error)
      if (tipo === 'pausado') return falha('servico_pausado')
      if (tipo === 'limite') return falha('limite_excedido')
      ajuda.registrar(detalheDoAuth('signInWithPassword', entrada.error))
      return falha('erro_interno')
    }
    const depois = await ajuda.comSessao(entrada.data.session.access_token)
    if (!depois.ok) return encerrarSemVerificar(ajuda, entrada.data.session.access_token)
    if (!(await depois.dados.registrarAcesso('admin.ativar'))) {
      await depois.dados.encerrar('local')
      return falha('tente_novamente')
    }
    return ok({ proximo: 'cadastrar_totp' as const, sessao: sessaoDoAuth(entrada.data.session) })
  },
})
