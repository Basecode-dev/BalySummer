import { z } from 'zod'
import { falha, ok } from '../nucleo/erros.ts'
import type { CodigoErro, Resultado } from '../nucleo/erros.ts'
import type { AjudaComSessao } from '../nucleo/servico.ts'
import { classificarErroDoAuth, detalheDoAuth } from './regras.ts'

/**
 * Reautenticação do participante (S-07; desde a S-09, no `conta endereco definir`): a senha é conferida pelo Auth com
 * o e-mail da própria conta (nunca um e-mail vindo do cliente), com o bloqueio de 5 erros em 15 min por conta, em
 * qualquer IP (com um token roubado, ninguém testa senhas trocando de rede). A sessão que o Auth abre só prova a senha:
 * é encerrada na hora e nunca guardada. A senha nunca vai a log, erro nem banco. Quem chama declara `semSessao`
 * com `login_check_srv` e `login_fail_srv`.
 */

const BLOQUEIO = z.object({ bloqueado: z.boolean(), ate: z.string().nullish() })

function segundosAte(ate: string | null | undefined): number {
  const fim = Date.parse(ate ?? '')
  return Number.isFinite(fim) ? Math.max(1, Math.ceil((fim - Date.now()) / 1000)) : 900
}

function lerBloqueio(dados: unknown): Resultado<null, CodigoErro> {
  const lido = BLOQUEIO.safeParse(dados)
  if (!lido.success) return falha('erro_interno')
  return lido.data.bloqueado ? falha('acesso_bloqueado', { aguarde_s: segundosAte(lido.data.ate) }) : ok(null)
}

/** Devolve o e-mail da conta (para a resposta mascarada) ou a recusa do contrato. */
export async function reautenticar(ajuda: AjudaComSessao, senha: string): Promise<Resultado<string, CodigoErro>> {
  const uid = ajuda.sessao.user_id
  const conta = await ajuda.auth().admin.getUserById(uid)
  if (conta.error !== null) {
    ajuda.registrar(detalheDoAuth('getUserById', conta.error))
    // P-154: o Auth limitando (429) é limite, como no `signInWithPassword` abaixo, e não defeito nosso.
    const tipo = classificarErroDoAuth(conta.error)
    if (tipo === 'pausado') return falha('servico_pausado')
    return falha(tipo === 'limite' ? 'limite_excedido' : 'erro_interno')
  }
  const email = conta.data.user.email
  if (email === undefined || email === '') return falha('erro_interno')

  const chave = ajuda.sinais().chave('reautenticacao', uid)
  const consulta = await ajuda.semSessao.chamar('login_check_srv', { p_chave: chave })
  if (!consulta.ok) return consulta
  const livre = lerBloqueio(consulta.dados)
  if (!livre.ok) return livre

  const entrada = await ajuda.auth().signInWithPassword({ email, password: senha })
  if (entrada.error !== null) {
    const tipo = classificarErroDoAuth(entrada.error)
    if (tipo === 'pausado') return falha('servico_pausado')
    if (tipo === 'limite') return falha('limite_excedido')
    if (tipo !== 'credenciais') {
      ajuda.registrar(detalheDoAuth('signInWithPassword', entrada.error))
      return falha('erro_interno')
    }
    const falhou = await ajuda.semSessao.chamar('login_fail_srv', { p_chave: chave })
    if (!falhou.ok) return falhou
    const bloqueio = lerBloqueio(falhou.dados)
    return bloqueio.ok ? falha('senha_incorreta') : bloqueio
  }

  // A sessão nova só provou a senha: encerrada já, nunca guardada nem devolvida.
  const nova = entrada.data.session.access_token
  const saiu = await ajuda.auth().admin.signOut(nova, 'local')
  if (saiu.error !== null) ajuda.registrar(detalheDoAuth('signOut reautenticacao', saiu.error))
  return entrada.data.user.id === uid ? ok(email) : falha('erro_interno')
}
