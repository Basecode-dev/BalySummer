/**
 * Ações da aba **Cliente** do app provisório: cada uma chama os serviços de `@baly/core` como o site vai chamar (o
 * servidor do app faz o papel do adaptador e do celular, como a CLI). Toda escrita leva a sessão real da persona e o
 * Turnstile de teste do dev; o código de e-mail usa o atalho do dev (`confirmarCadastroPeloDev`, sem e-mail na semana);
 * a foto é sintética, montada em bytes. Só contas `@teste.local`.
 */
import { randomBytes, randomUUID } from 'node:crypto'
import { ehAmbienteDeDesenvolvimento } from '@baly/core/config'
import { conta, avisos } from '@baly/core/conta'
import type { SessaoDoAuth } from '@baly/core/conta'
import { checarChave, enviarCupom, reenviarCupom, verCupom } from '@baly/core/cupom'
import {
  cartela,
  criarConsultarCep,
  criarLeiturasPublicas,
  criarLeitorPublico,
  historicoCupons,
  historicoResgates,
  premiosLogado,
} from '@baly/core/leituras'
import { lerQr } from '@baly/core/nfce'
import { gerarChave, gerarQr } from '@baly/core/nfce/sintetico'
import { falha } from '@baly/core/nucleo'
import type { CodigoErro, Servico, ServicoPublico } from '@baly/core/nucleo'
import { resgate } from '@baly/core/resgate'
import { gerarDadosSinteticos } from '../ataques/personas.ts'
import { contextoDoServico, exigirEmailDeTeste, gravarSessao } from '../comandos/contaSessao.ts'
import type { SessaoDaCli } from '../comandos/contaSessao.ts'
import { TOKEN_DE_TESTE_TURNSTILE } from '../comandos/contaCli.ts'
import { enviarArquivo, fotoSinteticaVariada } from '../comandos/cupomArquivo.ts'
import { confirmarCadastroPeloDev } from '../dev/codigoEmail.ts'
import { ErroDeUso } from '../saida.ts'
import { campos, inteiro, texto } from './acoes.ts'
import type { Acao, AmbienteDoApp, Pedido } from './acoes.ts'
import {
  abrirPersona,
  contextoNovo,
  exigirRotulo,
  listarPersonas,
  novoRotulo,
  personaDoEmail,
  tirarTokens,
} from './personas.ts'
import type { PersonaComSessao } from './personas.ts'

/** O token de teste da Cloudflare: só passa com o segredo de teste do dev (fora do dev, o serviço recusa). */
function turnstile(amb: AmbienteDoApp): { turnstile?: string } {
  return ehAmbienteDeDesenvolvimento(amb.env) ? { turnstile: TOKEN_DE_TESTE_TURNSTILE } : {}
}

function persona(amb: AmbienteDoApp, pedido: Pedido): PersonaComSessao {
  return abrirPersona(amb.pastaClientes, exigirRotulo(pedido.persona, 'cliente'))
}

const chamada = (p: PersonaComSessao, entrada: unknown) => ({ entrada, token: p.token, ctx: p.ctx })

/** Grava a sessão que o serviço devolveu, com o `user_id` lido do próprio token (getClaims verificado). */
async function guardarSessao(
  amb: AmbienteDoApp,
  rotulo: string,
  base: Pick<SessaoDaCli, 'email' | 'contexto' | 'senha_de_teste'>,
  sessao: SessaoDoAuth,
): Promise<void> {
  const verificada = await amb.deps.verificarSessao(sessao.access_token)
  gravarSessao(amb.pastaClientes, rotulo, {
    versao: 1,
    email: base.email,
    contexto: base.contexto,
    ...(base.senha_de_teste === undefined ? {} : { senha_de_teste: base.senha_de_teste }),
    user_id: verificada.ok ? verificada.dados.user_id : null,
    sessao,
  })
}

const minusculo = (email: string) => email.trim().toLowerCase()

// ── Personas e conta (S-01) ──────────────────────────────────────────────────────────────────────────────────────

const personas: Acao = (amb, _pedido, rastro) =>
  Promise.resolve(rastro.sucesso(listarPersonas(amb.pastaClientes, 'cliente')))

/** `conta criar` com uma persona sintética: CPF com DV, e-mail `@teste.local`, senha sorteada (guardada no arquivo). */
const criarPersona: Acao = async (amb, _pedido, rastro) => {
  const rotulo = novoRotulo('cliente')
  const dados = gerarDadosSinteticos(randomBytes(4).toString('hex'), 'app')
  const contexto = { ip: dados.ip, user_agent: contextoNovo().user_agent, aparelho: dados.aparelho }
  const celular = `119${String(10_000_000 + Math.floor(Math.random() * 89_999_999))}`
  const entrada = {
    nome: 'Persona Teste Sintetica',
    cpf: dados.cpf,
    nascimento: '1990-01-15',
    email: dados.email,
    celular,
    senha: dados.senha,
    aceite_termos: true,
    marketing: false,
    ...turnstile(amb),
  }
  const r = await rastro.servico('conta.criar', () =>
    conta.criar(amb.deps, { entrada, ctx: contextoDoServico(contexto) }),
  )
  if (!r.ok) return rastro.falha(r)
  gravarSessao(amb.pastaClientes, rotulo, {
    versao: 1,
    email: dados.email,
    user_id: null,
    contexto,
    token_cadastro: r.dados.token_cadastro,
    senha_de_teste: dados.senha,
  })
  return rastro.sucesso({ persona: rotulo, email: dados.email, expira_em: r.dados.expira_em })
}

/** `conta criar` com os campos digitados na página (o serviço valida tudo e responde campo a campo). */
const cadastrar: Acao = async (amb, pedido, rastro) => {
  const email = minusculo(texto(pedido.dados, 'email') ?? '')
  exigirEmailDeTeste(email)
  const senha = texto(pedido.dados, 'senha') ?? ''
  const rotulo = novoRotulo('cliente')
  const contexto = contextoNovo()
  const entrada = {
    ...campos(pedido.dados, ['nome', 'cpf', 'nascimento', 'celular', 'aceite_termos', 'marketing']),
    email,
    senha,
    ...turnstile(amb),
  }
  const r = await rastro.servico('conta.criar', () =>
    conta.criar(amb.deps, { entrada, ctx: contextoDoServico(contexto) }),
  )
  if (!r.ok) return rastro.falha(r)
  gravarSessao(amb.pastaClientes, rotulo, {
    versao: 1,
    email,
    user_id: null,
    contexto,
    token_cadastro: r.dados.token_cadastro,
    senha_de_teste: senha,
  })
  return rastro.sucesso({ persona: rotulo, email, expira_em: r.dados.expira_em })
}

/** `conta confirmar` pelo atalho do dev: o código de 10 dígitos é gerado e usado por dentro, nunca mostrado. */
const confirmar: Acao = async (amb, pedido, rastro) => {
  const p = persona(amb, pedido)
  const r = await rastro.servico('conta.confirmar (atalho do dev)', () =>
    confirmarCadastroPeloDev(amb.env, amb.deps, { email: p.sessao.email, ctx: p.ctx }),
  )
  if (!r.ok) return rastro.falha(r)
  await guardarSessao(amb, p.rotulo, p.sessao, r.dados.sessao)
  return rastro.sucesso({ primeiro_nome: r.dados.primeiro_nome })
}

/** `conta entrar`: com a senha guardada da persona ou com e-mail e senha digitados (reaproveita a persona do e-mail). */
const entrar: Acao = async (amb, pedido, rastro) => {
  let rotulo: string
  let base: Pick<SessaoDaCli, 'email' | 'contexto' | 'senha_de_teste'>
  let senha: string
  if (pedido.dados.usar_senha_guardada === true) {
    const p = persona(amb, pedido)
    if (p.sessao.senha_de_teste === undefined)
      throw new ErroDeUso('Esta persona não tem senha guardada: digite a senha.')
    rotulo = p.rotulo
    base = p.sessao
    senha = p.sessao.senha_de_teste
  } else {
    const email = minusculo(texto(pedido.dados, 'email') ?? '')
    exigirEmailDeTeste(email)
    senha = texto(pedido.dados, 'senha') ?? ''
    const existente = personaDoEmail(amb.pastaClientes, email)
    if (existente === null) {
      rotulo = novoRotulo('cliente')
      base = { email, contexto: contextoNovo(), senha_de_teste: senha }
    } else {
      const p = abrirPersona(amb.pastaClientes, existente)
      rotulo = existente
      base = { email, contexto: p.sessao.contexto, senha_de_teste: senha }
    }
  }
  const r = await rastro.servico('conta.entrar', () =>
    conta.entrar(amb.deps, {
      entrada: { email: base.email, senha, ...turnstile(amb) },
      ctx: contextoDoServico(base.contexto),
    }),
  )
  if (!r.ok) return rastro.falha(r)
  await guardarSessao(amb, rotulo, base, r.dados.sessao)
  return rastro.sucesso({ persona: rotulo, primeiro_nome: r.dados.primeiro_nome })
}

/** `conta sair`: encerra as sessões da conta no Auth e apaga os tokens do arquivo (fica e-mail e senha de teste). */
const sair: Acao = async (amb, pedido, rastro) => {
  const p = persona(amb, pedido)
  const r = await rastro.servico('conta.sair', () => conta.sair(amb.deps, chamada(p, {})))
  if (r.ok || r.erro === 'nao_autenticado' || r.erro === 'sessao_encerrada') tirarTokens(amb.pastaClientes, p)
  return rastro.responder(r)
}

/** Leitura (ou escrita simples) com a sessão da persona. */
function leitura(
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

const listaComCursor = (pedido: Pedido) => campos(pedido.dados, ['cursor', 'limite'])

// ── Leituras públicas (sem sessão) ───────────────────────────────────────────────────────────────────────────────

function publica(nome: 'catalogo' | 'regras' | 'premios'): Acao {
  return async (amb, _pedido, rastro) => {
    const leituras = criarLeiturasPublicas(criarLeitorPublico(amb.env))
    const ctx = contextoDoServico(contextoNovo())
    const servico: ServicoPublico<unknown> = leituras[nome]
    const r = await rastro.servico(`leituras.${nome} (público)`, () => servico(amb.deps, { entrada: {}, ctx }))
    return rastro.responder(r)
  }
}

// ── Cupom em passos (S-03, S-04) ─────────────────────────────────────────────────────────────────────────────────

/** Chave sintética válida para o mês corrente (CNPJ e DV certos) e o texto do QR v2 dela. */
const gerarChaveFicticia: Acao = (_amb, _pedido, rastro) => {
  const chave = gerarChave()
  return Promise.resolve(rastro.sucesso({ chave, qr: gerarQr(2, chave) }))
}

/** `cupom checar-chave`: a chave digitada ou a lida do texto do QR (como o aparelho: só a chave vai ao serviço). */
const checar: Acao = async (amb, pedido, rastro) => {
  const p = persona(amb, pedido)
  const qr = texto(pedido.dados, 'qr', false)
  let chave = texto(pedido.dados, 'chave', qr === undefined) ?? ''
  if (qr !== undefined) {
    const inicio = performance.now()
    const lido = lerQr(qr)
    rastro.anotar('lerQr (no aparelho)', lido.ok, lido.ok ? `versão ${String(lido.versao)}` : lido.erro, inicio)
    if (!lido.ok) return rastro.falha(falha(lido.erro))
    chave = lido.chave
  }
  const r = await rastro.servico('cupom.checarChave', () => checarChave(amb.deps, chamada(p, { chave })))
  return rastro.responder(r, (d) => ({ ...d, chave }))
}

/** `cupom url` → PUT da foto sintética na URL de upload (papel do celular) → `cupom processar`. */
const enviarFoto: Acao = async (amb, pedido, rastro) => {
  const p = persona(amb, pedido)
  const upload = await rastro.servico('cupom.pedirUpload', () =>
    amb.cupom.pedirUpload(amb.deps, chamada(p, turnstile(amb))),
  )
  if (!upload.ok) return rastro.falha(upload)
  const bytes = fotoSinteticaVariada()
  const inicio = performance.now()
  const envio = await enviarArquivo(upload.dados.url_upload, bytes, {
    origem: amb.env.SUPABASE_URL,
    apikey: amb.env.SUPABASE_PUBLISHABLE_KEY,
  })
  rastro.anotar(
    'Storage PUT (papel do celular)',
    envio.enviado,
    `HTTP ${String(envio.status_http ?? 'sem resposta')}`,
    inicio,
  )
  if (!envio.enviado) {
    return rastro.recusa('arquivo_recusado', 'O Storage não aceitou o arquivo. Tente de novo (uma URL nova é pedida).')
  }
  const processada = await rastro.servico('cupom.processarFoto', () =>
    amb.cupom.processarFoto(amb.deps, chamada(p, { foto_id: upload.dados.foto_id })),
  )
  return rastro.responder(processada, (d) => ({ ...d, foto_id: upload.dados.foto_id, bytes_enviados: bytes.length }))
}

function itensDoPedido(dados: Pedido['dados']): unknown {
  const itens = dados.itens
  if (!Array.isArray(itens) || itens.length > 60) throw new ErroDeUso('Escolha os itens do cupom.')
  return itens.map((item: unknown) => {
    if (typeof item !== 'object' || item === null) throw new ErroDeUso('Item do cupom em formato inesperado.')
    return campos(item as Record<string, unknown>, ['sku', 'qtd'])
  })
}

function fotosDoPedido(dados: Pedido['dados']): unknown {
  const fotos = dados.fotos
  if (!Array.isArray(fotos) || fotos.length > 5) throw new ErroDeUso('Envie a foto do cupom antes.')
  return fotos
}

const idem = (dados: Pedido['dados']) => texto(dados, 'idem', false) ?? randomUUID()

const enviar: Acao = async (amb, pedido, rastro) => {
  const p = persona(amb, pedido)
  const entrada = {
    chave: texto(pedido.dados, 'chave'),
    itens: itensDoPedido(pedido.dados),
    fotos: fotosDoPedido(pedido.dados),
    idem: idem(pedido.dados),
  }
  const r = await rastro.servico('cupom.enviar', () => enviarCupom(amb.deps, chamada(p, entrada)))
  return rastro.responder(r)
}

const reenviar: Acao = async (amb, pedido, rastro) => {
  const p = persona(amb, pedido)
  const entrada = {
    protocolo: texto(pedido.dados, 'protocolo'),
    fotos: fotosDoPedido(pedido.dados),
    idem: idem(pedido.dados),
  }
  const r = await rastro.servico('cupom.reenviar', () => reenviarCupom(amb.deps, chamada(p, entrada)))
  return rastro.responder(r)
}

// ── Resgate (S-07) ───────────────────────────────────────────────────────────────────────────────────────────────

const ENDERECO = ['cep', 'logradouro', 'numero', 'complemento', 'bairro', 'cidade', 'uf'] as const

const resgatar: Acao = async (amb, pedido, rastro) => {
  const p = persona(amb, pedido)
  const senha = pedido.dados.usar_senha_guardada === true ? p.sessao.senha_de_teste : texto(pedido.dados, 'senha', true)
  if (senha === undefined) throw new ErroDeUso('Esta persona não tem senha guardada: digite a senha.')
  const enderecoBruto = pedido.dados.endereco
  if (typeof enderecoBruto !== 'object' || enderecoBruto === null) throw new ErroDeUso('Preencha o endereço.')
  const endereco = campos(enderecoBruto as Record<string, unknown>, ENDERECO)
  if (endereco.complemento === '') delete endereco.complemento
  const entrada = {
    premio_id: inteiro(pedido.dados, 'premio_id'),
    idem: idem(pedido.dados),
    endereco,
    senha,
    ...turnstile(amb),
  }
  const r = await rastro.servico('resgate.pedir', () => resgate.pedir(amb.deps, chamada(p, entrada)))
  return rastro.responder(r)
}

const cep: Acao = async (amb, pedido, rastro) => {
  const p = persona(amb, pedido)
  const r = await rastro.servico('endereco.cep (ViaCEP)', () =>
    criarConsultarCep()(amb.deps, chamada(p, { cep: texto(pedido.dados, 'cep') })),
  )
  return rastro.responder(r)
}

export const acoesDoCliente: Readonly<Record<string, Acao>> = {
  'cliente.personas': personas,
  'cliente.criarPersona': criarPersona,
  'cliente.cadastrar': cadastrar,
  'cliente.confirmar': confirmar,
  'cliente.entrar': entrar,
  'cliente.sair': sair,
  'cliente.resumo': leitura('conta.resumo', conta.resumo),
  'cliente.perfil': leitura('conta.perfil', conta.perfil),
  'cliente.cartela': leitura('leituras.cartela', cartela),
  'cliente.avisos': leitura('avisos.listar', avisos.listar, listaComCursor),
  'cliente.marcarLidas': leitura('avisos.marcarLidas', avisos.marcarLidas),
  'cliente.historicoCupons': leitura('leituras.historicoCupons', historicoCupons, listaComCursor),
  'cliente.verCupom': leitura('cupom.ver', verCupom, (p) => ({ id: p.dados.id })),
  'cliente.historicoResgates': leitura('leituras.historicoResgates', historicoResgates, listaComCursor),
  'cliente.premios': leitura('leituras.premiosLogado', premiosLogado),
  'cliente.catalogo': publica('catalogo'),
  'cliente.regras': publica('regras'),
  'cliente.gerarChave': gerarChaveFicticia,
  'cliente.checarChave': checar,
  'cliente.enviarFoto': enviarFoto,
  'cliente.enviarCupom': enviar,
  'cliente.reenviarCupom': reenviar,
  'cliente.cep': cep,
  'cliente.resgatar': resgatar,
}
