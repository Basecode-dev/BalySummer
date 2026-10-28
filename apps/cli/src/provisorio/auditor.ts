/**
 * Ações da aba **Auditor** do app provisório (S-02, S-06, S-07): o auditor de teste nasce como nos roteiros (API de
 * administração do Auth, marca de teste, `admin_roles.origem = 'teste'`) e o papel só passa a valer depois do TOTP de
 * verdade, cadastrado e verificado no Auth pelo serviço; o segredo vai para o cofre do dev (ao lado da sessão, fora do
 * repositório) e o código sai dele na hora do servidor. Moderação, ficha, decisão e prêmios pelos mesmos serviços que o
 * painel vai usar. A foto é buscada pelo servidor (URL de 60 s, registrada como vista) e entregue à página em bytes.
 */
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { equipe } from '@baly/core/admin'
import { ehAmbienteDeDesenvolvimento } from '@baly/core/config'
import { conta } from '@baly/core/conta'
import type { SessaoDoAuth } from '@baly/core/conta'
import type { CodigoErro, Servico } from '@baly/core/nucleo'
import { estoque, premios } from '@baly/core/resgate'
import { alvoDaApi } from '../ataques/alvo.ts'
import { senhaDeTeste } from '../ataques/ambiente.ts'
import { DOMINIO_DE_TESTE } from '../ataques/personas.ts'
import { TOKEN_DE_TESTE_TURNSTILE } from '../comandos/contaCli.ts'
import { gravarSessao } from '../comandos/contaSessao.ts'
import { baixarFoto } from '../comandos/moderacaoFoto.ts'
import { exigirAmbienteDeDesenvolvimento } from '../dev/ambiente.ts'
import { codigoTotpDaPersona, consultaPeloBanco, dependenciasComCofreDaPersona } from '../dev/equipe.ts'
import { fonteDeEquipeDoAlvo } from '../roteiros/equipe.ts'
import { ErroDeUso } from '../saida.ts'
import { campos, inteiro, Rastro, texto } from './acoes.ts'
import type { Acao, AmbienteDoApp, Pedido, RespostaDaAcao } from './acoes.ts'
import { abrirPersona, contextoNovo, exigirRotulo, listarPersonas, novoRotulo, tirarTokens } from './personas.ts'
import type { PersonaComSessao } from './personas.ts'

function turnstile(amb: AmbienteDoApp): { turnstile?: string } {
  return ehAmbienteDeDesenvolvimento(amb.env) ? { turnstile: TOKEN_DE_TESTE_TURNSTILE } : {}
}

function persona(amb: AmbienteDoApp, pedido: Pedido): PersonaComSessao {
  return abrirPersona(amb.pastaEquipe, exigirRotulo(pedido.persona, 'auditor'))
}

const chamada = (p: PersonaComSessao, entrada: unknown) => ({ entrada, token: p.token, ctx: p.ctx })

/** A execução que marcou a conta (`app-<execucao>-auditor@teste.local`): a limpeza confere de novo e-mail e marca. */
function execucaoDoEmail(email: string): string | null {
  return /^app-([0-9a-f]{8})-auditor@teste\.local$/.exec(email)?.[1] ?? null
}

async function guardarSessao(amb: AmbienteDoApp, p: PersonaComSessao, sessao: SessaoDoAuth): Promise<void> {
  const verificada = await amb.deps.verificarSessao(sessao.access_token)
  gravarSessao(amb.pastaEquipe, p.rotulo, {
    versao: 1,
    email: p.sessao.email,
    contexto: p.sessao.contexto,
    ...(p.sessao.senha_de_teste === undefined ? {} : { senha_de_teste: p.sessao.senha_de_teste }),
    user_id: verificada.ok ? verificada.dados.user_id : p.sessao.user_id,
    sessao,
  })
}

/**
 * Entra no painel como o `admin entrar` da CLI: senha + Turnstile (aal1) e, depois, o TOTP. Na primeira vez, cadastra
 * o autenticador (`equipe.cadastrarTotp` iniciar → código do cofre → confirmar), o que ativa o papel no banco.
 */
async function entrarNoPainel(amb: AmbienteDoApp, p: PersonaComSessao, rastro: Rastro): Promise<RespostaDaAcao> {
  const senha = p.sessao.senha_de_teste
  if (senha === undefined) throw new ErroDeUso('Este auditor de teste não tem senha guardada: crie outro.')
  const passo1 = await rastro.servico('equipe.entrar (senha + Turnstile)', () =>
    equipe.entrar(amb.deps, { entrada: { email: p.sessao.email, senha, ...turnstile(amb) }, ctx: p.ctx }),
  )
  if (!passo1.ok) return rastro.falha(passo1)
  await guardarSessao(amb, p, passo1.dados.sessao)
  const cofre = {
    pasta: amb.pastaEquipe,
    rotulo: p.rotulo,
    userId: abrirPersona(amb.pastaEquipe, p.rotulo).sessao.user_id ?? '',
  }
  const consulta = consultaPeloBanco(amb.raiz, amb.fonte)
  const token = passo1.dados.sessao.access_token
  let sessao: SessaoDoAuth

  if (passo1.dados.proximo === 'cadastrar_totp') {
    const comCofre = await dependenciasComCofreDaPersona(amb.env, amb.deps, cofre, consulta)
    const iniciado = await rastro.servico('equipe.cadastrarTotp (iniciar)', () =>
      equipe.cadastrarTotp(comCofre, { entrada: { acao: 'iniciar' }, token, ctx: p.ctx }),
    )
    if (!iniciado.ok) return rastro.falha(iniciado)
    const inicio = performance.now()
    const { codigo, fator_id } = await codigoTotpDaPersona(amb.env, cofre, consulta)
    rastro.anotar('código do autenticador (cofre de teste)', true, 'gerado na hora do servidor', inicio)
    const confirmado = await rastro.servico('equipe.cadastrarTotp (confirmar)', () =>
      equipe.cadastrarTotp(amb.deps, { entrada: { acao: 'confirmar', fator_id, codigo }, token, ctx: p.ctx }),
    )
    if (!confirmado.ok) return rastro.falha(confirmado)
    if (!('sessao' in confirmado.dados)) return rastro.recusa('erro_interno', 'O TOTP não devolveu a sessão do painel.')
    sessao = confirmado.dados.sessao
  } else {
    const inicio = performance.now()
    const { codigo } = await codigoTotpDaPersona(amb.env, cofre, consulta)
    rastro.anotar('código do autenticador (cofre de teste)', true, 'gerado na hora do servidor', inicio)
    const passo2 = await rastro.servico('equipe.entrarTotp', () =>
      equipe.entrarTotp(amb.deps, { entrada: { totp: codigo }, token, ctx: p.ctx }),
    )
    if (!passo2.ok) return rastro.falha(passo2)
    sessao = passo2.dados.sessao
  }
  await guardarSessao(amb, p, sessao)
  const atual = abrirPersona(amb.pastaEquipe, p.rotulo)
  const eu = await rastro.servico('equipe.eu', () => equipe.eu(amb.deps, chamada(atual, {})))
  return rastro.responder(eu, (d) => ({ persona: p.rotulo, ...d }))
}

const personas: Acao = (amb, _pedido, rastro) =>
  Promise.resolve(rastro.sucesso(listarPersonas(amb.pastaEquipe, 'auditor')))

/** Conta de teste da equipe com o papel auditor (ainda sem TOTP) e, em seguida, a entrada no painel com o TOTP. */
const criar: Acao = async (amb, _pedido, rastro) => {
  exigirAmbienteDeDesenvolvimento(amb.env)
  const rotulo = novoRotulo('auditor')
  const execucao = rotulo.slice('auditor-'.length)
  const email = `app-${execucao}-auditor${DOMINIO_DE_TESTE}`
  const senha = senhaDeTeste()
  const inicio = performance.now()
  const id = await fonteDeEquipeDoAlvo(amb.raiz, amb.fonte, alvoDaApi(amb.fonte)).criarMembro(
    email,
    senha,
    execucao,
    'auditor',
  )
  rastro.anotar('conta de teste da equipe (Auth admin + admin_roles)', true, 'papel auditor, sem TOTP', inicio)
  gravarSessao(amb.pastaEquipe, rotulo, {
    versao: 1,
    email,
    user_id: id,
    contexto: contextoNovo(),
    senha_de_teste: senha,
  })
  return entrarNoPainel(amb, abrirPersona(amb.pastaEquipe, rotulo), rastro)
}

const entrar: Acao = (amb, pedido, rastro) => entrarNoPainel(amb, persona(amb, pedido), rastro)

const sair: Acao = async (amb, pedido, rastro) => {
  const p = persona(amb, pedido)
  const r = await rastro.servico('conta.sair', () => conta.sair(amb.deps, chamada(p, {})))
  if (r.ok || r.erro === 'nao_autenticado' || r.erro === 'sessao_encerrada') tirarTokens(amb.pastaEquipe, p)
  return rastro.responder(r)
}

/** Apaga a conta do auditor de teste (e-mail e marca conferidos de novo), a sessão e o cofre do TOTP. */
const apagar: Acao = async (amb, pedido, rastro) => {
  const p = persona(amb, pedido)
  const execucao = execucaoDoEmail(p.sessao.email)
  if (execucao === null || p.sessao.user_id === null) throw new ErroDeUso('Esta conta não foi criada pelo app.')
  const inicio = performance.now()
  const apagada = await fonteDeEquipeDoAlvo(amb.raiz, amb.fonte, alvoDaApi(amb.fonte)).apagar(
    p.sessao.user_id,
    p.sessao.email,
    execucao,
  )
  rastro.anotar('apagar conta de teste da equipe', apagada.ok, apagada.ok ? 'ok' : 'não apagada', inicio)
  if (!apagada.ok) return rastro.recusa('nao_apagado', apagada.evidencia)
  rmSync(join(amb.pastaEquipe, `${p.rotulo}.json`), { force: true })
  rmSync(join(amb.pastaEquipe, `${p.rotulo}.totp.json`), { force: true })
  return rastro.sucesso({ apagado: true, evidencia: apagada.evidencia })
}

function comSessao(
  nome: string,
  servico: Servico<unknown, CodigoErro>,
  entrada: (p: Pedido) => unknown = () => ({}),
): Acao {
  return async (amb, pedido, rastro) => {
    const p = persona(amb, pedido)
    const r = await rastro.servico(nome, () => servico(amb.deps, chamada(p, entrada(pedido))))
    return rastro.responder(r)
  }
}

/** A moderação vem do ambiente (o serviço da foto precisa do Storage). */
function daModeracao(
  nome: string,
  escolher: (m: AmbienteDoApp['moderacao']) => Servico<unknown, CodigoErro>,
  entrada: (p: Pedido) => unknown = () => ({}),
): Acao {
  return async (amb, pedido, rastro) => {
    const p = persona(amb, pedido)
    const r = await rastro.servico(nome, () => escolher(amb.moderacao)(amb.deps, chamada(p, entrada(pedido))))
    return rastro.responder(r)
  }
}

/** M5 pelo servidor: o serviço registra a foto como vista e devolve a URL de 60 s; o servidor baixa e entrega os bytes. */
export async function fotoDoCupom(
  amb: AmbienteDoApp,
  pedido: Pedido,
): Promise<
  { readonly ok: true; readonly bytes: Uint8Array } | { readonly ok: false; readonly resposta: RespostaDaAcao }
> {
  const rastro = new Rastro()
  const p = persona(amb, pedido)
  const entrada = { id: inteiro(pedido.dados, 'id'), foto_id: texto(pedido.dados, 'foto_id') }
  const r = await rastro.servico('moderacao.foto', () => amb.moderacao.foto(amb.deps, chamada(p, entrada)))
  if (!r.ok) return { ok: false, resposta: rastro.falha(r) }
  return { ok: true, bytes: await baixarFoto(r.dados.url, amb.env.SUPABASE_URL) }
}

export const acoesDoAuditor: Readonly<Record<string, Acao>> = {
  'auditor.personas': personas,
  'auditor.criar': criar,
  'auditor.entrar': entrar,
  'auditor.sair': sair,
  'auditor.apagar': apagar,
  'auditor.eu': comSessao('equipe.eu', equipe.eu),
  'auditor.fila': daModeracao('moderacao.fila', (m) => m.fila),
  'auditor.proximo': daModeracao(
    'moderacao.proximo',
    (m) => m.proximo,
    (p) => campos(p.dados, ['sinal']),
  ),
  'auditor.abrir': daModeracao(
    'moderacao.abrir',
    (m) => m.abrir,
    (p) => campos(p.dados, ['protocolo', 'motivo']),
  ),
  'auditor.ver': daModeracao(
    'moderacao.ver',
    (m) => m.ver,
    (p) => ({ id: inteiro(p.dados, 'id') }),
  ),
  'auditor.ficha': daModeracao(
    'moderacao.ficha',
    (m) => m.ficha,
    (p) => campos(p.dados, ['protocolo', 'cursor']),
  ),
  'auditor.motivos': daModeracao('moderacao.motivos', (m) => m.motivos),
  'auditor.decidir': daModeracao(
    'moderacao.decidir',
    (m) => m.decidir,
    (p) => ({
      ...campos(p.dados, ['decisao', 'itens', 'motivo_id', 'pagina']),
      id: inteiro(p.dados, 'id'),
    }),
  ),
  'auditor.estoque': comSessao('estoque.listar', estoque.listar),
  'auditor.criarPremio': comSessao('premios.criar', premios.criar, (p) =>
    campos(p.dados, ['nome', 'faixa_pontos', 'modelo', 'valor_mercado', 'estoque_inicial', 'idem']),
  ),
  'auditor.ativarPremio': comSessao('premios.ativar', premios.ativar, (p) => ({ id: inteiro(p.dados, 'id') })),
  'auditor.desativarPremio': comSessao('premios.desativar', premios.desativar, (p) => ({ id: inteiro(p.dados, 'id') })),
}
