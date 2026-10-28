import { z } from 'zod'
import { classificarErroDoAuth, detalheDoAuth } from '../conta/regras.ts'
import { mascararEmail } from '../cripto/mascaras.ts'
import { falha, ok } from '../nucleo/erros.ts'
import type { CodigoErro, Resultado } from '../nucleo/erros.ts'
import { servico } from '../nucleo/servico.ts'
import type { AjudaComSessao } from '../nucleo/servico.ts'
import { cifrarEndereco, hashDoEndereco } from './endereco.ts'
import { entradaPedirResgate, saidaPedirResgate, STATUS_DO_RESGATE } from './esquemas.ts'
import type { SaidaPedirResgate } from './esquemas.ts'

/**
 * `resgate pedir` (S-07; CONTRATO-TELAS P4), na ordem da spec: (1) Turnstile `resgate` validado pelo serviço (com a
 * chave secreta, o Auth pula o próprio CAPTCHA); (2) a senha de novo, conferida pelo Auth com o e-mail da conta da
 * sessão, com o bloqueio de 5 erros em 15 min; a sessão que o Auth abre é encerrada na hora e nunca guardada; (3)
 * endereço cifrado (AAD do dono) e HMAC feitos aqui; (4) `redeem`, que confere sessão, conta, idempotência, saldo e
 * estoque sob trava. Conta sinalizada recebe o neutro `conta_restrita`, nunca `conta_sinalizada` (§4.5).
 */

/** Resgates pedidos por participante por hora (P-088): contados aqui, porque a recusa lançada desfaz o contador do banco. */
export const RESGATES_POR_HORA = 10

const BLOQUEIO = z.object({ bloqueado: z.boolean(), ate: z.string().nullish() })

const RESPOSTA = z.object({
  ok: z.literal(true),
  id: z.int().positive(),
  protocolo: z.string(),
  status: z.enum(STATUS_DO_RESGATE),
  eventos: z.array(z.object({ status: z.enum(STATUS_DO_RESGATE), em: z.string() })),
  saldo_apos: z.int(),
})

function segundosAte(ate: string | null | undefined): number {
  const fim = Date.parse(ate ?? '')
  return Number.isFinite(fim) ? Math.max(1, Math.ceil((fim - Date.now()) / 1000)) : 900
}

function lerBloqueio(dados: unknown): Resultado<null, CodigoErro> {
  const lido = BLOQUEIO.safeParse(dados)
  if (!lido.success) return falha('erro_interno')
  return lido.data.bloqueado ? falha('acesso_bloqueado', { aguarde_s: segundosAte(lido.data.ate) }) : ok(null)
}

/**
 * Reautenticação: a senha é conferida pelo Auth com o e-mail da própria conta (nunca um e-mail vindo do cliente). O
 * bloqueio é por conta, em qualquer IP: com um token roubado, ninguém testa senhas trocando de rede. Devolve o
 * e-mail, para a resposta mascarada. A senha nunca vai a log, erro nem banco.
 */
async function reautenticar(ajuda: AjudaComSessao, senha: string): Promise<Resultado<string, CodigoErro>> {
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

export const pedir = servico({
  nome: 'resgate.pedir',
  entrada: entradaPedirResgate,
  saida: saidaPedirResgate,
  erros: [
    'senha_incorreta',
    'acesso_bloqueado',
    'saldo_insuficiente',
    'esgotado',
    'premio_indisponivel',
    'endereco_incompleto',
    'conta_restrita',
  ],
  turnstile: 'resgate',
  semSessao: ['login_check_srv', 'login_fail_srv'],
  limite: (_dados, { sessao }) => [
    { uso: 'resgate', valor: sessao.user_id, maximo: RESGATES_POR_HORA, janela_s: 3600 },
  ],
  registrarAcesso: 'resgate.pedir',
  executar: async (dados, ajuda) => {
    const reautenticado = await reautenticar(ajuda, dados.senha)
    if (!reautenticado.ok) return reautenticado

    const uid = ajuda.sessao.user_id
    const r = await ajuda.sql.chamar('redeem', {
      p_reward_id: dados.premio_id,
      p_idem: dados.idem,
      p_endereco_enc: cifrarEndereco(ajuda.cripto(), uid, dados.endereco),
      p_endereco_hash: hashDoEndereco(ajuda.sinais(), dados.endereco),
    })
    if (!r.ok) return r
    const lido = RESPOSTA.safeParse(r.dados)
    if (!lido.success) return falha('erro_interno')
    const { id, protocolo, status, eventos, saldo_apos } = lido.data
    return ok<SaidaPedirResgate>({
      id,
      protocolo,
      status,
      eventos,
      saldo_apos,
      email: mascararEmail(reautenticado.dados),
    })
  },
})
