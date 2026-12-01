import { resolve } from 'node:path'
import { arquivoDeAmbiente, EnvInvalidoError } from '@baly/core/config'
import type { Comando } from './comando.ts'
import { comandosDaEquipe } from './comandos/admin.ts'
import { comandosDoCanal } from './comandos/adminCanal.ts'
import { comandosDosImpedidos } from './comandos/adminImpedidos.ts'
import { limparPendentesComando } from './comandos/adminJob.ts'
import { ataque, ataqueMatriz } from './comandos/ataque.ts'
import { banco } from './comandos/banco.ts'
import { comandosDaConta } from './comandos/conta.ts'
import { comandosDosAvisos } from './comandos/contaAvisos.ts'
import { comandosDosDadosDaConta } from './comandos/contaDados.ts'
import { comandosDoEnderecoDaConta } from './comandos/contaEndereco.ts'
import { comandosDaLgpdDaConta } from './comandos/contaLgpd.ts'
import { comandosDoCupom } from './comandos/cupom.ts'
import { comandosDoCupomDoParticipante } from './comandos/cupomVer.ts'
import { comandosDoEndereco } from './comandos/endereco.ts'
import { emailsComando } from './comandos/jobEmails.ts'
import { limparFotosComando } from './comandos/jobFotos.ts'
import { comandosDasLeituras } from './comandos/leituras.ts'
import { diagnostico } from './comandos/diagnostico.ts'
import { comandosDoEstoque } from './comandos/estoque.ts'
import { comandosDaConferencia } from './comandos/conferencia.ts'
import { comandosDaLogistica, comandosDoParticipante } from './comandos/logistica.ts'
import { comandosDaModeracao } from './comandos/moderacao.ts'
import { comandosDosParticipantes } from './comandos/participantes.ts'
import { comandosDaAuditoria } from './comandos/auditoria.ts'
import { comandosDaConfig } from './comandos/config.ts'
import { comandosDoPainel } from './comandos/painel.ts'
import { comandosDosPremios } from './comandos/premios.ts'
import { comandosDaProducao } from './comandos/producao.ts'
import { produtos } from './comandos/produtos.ts'
import { comandosDoResgate } from './comandos/resgate.ts'
import { comandosDoResumo } from './comandos/resumo.ts'
import { seed } from './comandos/seed.ts'
import { roteiro } from './roteiros/comando.ts'
import { ErroDeUso, escrever, escreverErro } from './saida.ts'

const RAIZ = resolve(import.meta.dirname, '..', '..', '..')

/** Comandos por `<área>` ou `<área> <ação>` (plano §4.3). Cada fase acrescenta os seus. */
const COMANDOS: Readonly<Record<string, Comando>> = {
  diagnostico,
  ataque,
  'banco testar': banco.testar,
  'produtos listar': produtos.listar,
  seed,
  // Frente M
  'ataque matriz': ataqueMatriz,
  roteiro,
  'moderacao fila': comandosDaModeracao.fila,
  'moderacao proximo': comandosDaModeracao.proximo,
  'moderacao abrir': comandosDaModeracao.abrir,
  'moderacao ver': comandosDaModeracao.ver,
  'moderacao foto': comandosDaModeracao.foto,
  'moderacao ficha': comandosDaModeracao.ficha,
  'moderacao motivos': comandosDaModeracao.motivos,
  'moderacao decidir': comandosDaModeracao.decidir,
  'moderacao devolver': comandosDaModeracao.devolver,
  'moderacao devolver-recusado': comandosDaModeracao.devolverRecusado,
  'admin painel': comandosDoPainel.painel,
  'auditoria listar': comandosDaAuditoria.listar,
  'alerta visto': comandosDaAuditoria.visto,
  'admin config': comandosDaConfig.config,
  // Frente A: conta do participante (S-01) e sino
  'conta criar': comandosDaConta.criar,
  'conta confirmar': comandosDaConta.confirmar,
  'conta reenviar-codigo': comandosDaConta.reenviarCodigo,
  'conta entrar': comandosDaConta.entrar,
  'conta recuperar': comandosDaConta.recuperar,
  'conta redefinir-senha': comandosDaConta.redefinirSenha,
  'conta sair': comandosDaConta.sair,
  'conta resumo': comandosDaConta.resumo,
  'conta perfil': comandosDaConta.perfil,
  'conta pedir-lgpd': comandosDaConta.pedirLgpd,
  'conta apagar-teste': comandosDaConta.apagarTeste,
  'avisos listar': comandosDosAvisos.listar,
  'avisos marcar-lidas': comandosDosAvisos.marcarLidas,
  // Frente U: cupom em passos (S-03, S-04)
  'cupom checar-chave': comandosDoCupom.checar,
  'cupom url': comandosDoCupom.url,
  'cupom processar': comandosDoCupom.processar,
  'cupom enviar': comandosDoCupom.enviar,
  'cupom reenviar': comandosDoCupom.reenviar,
  'cupom corrigir': comandosDoCupom.corrigir,
  // Frente U: leituras do participante (S-05)
  catalogo: comandosDasLeituras.catalogo,
  regras: comandosDasLeituras.regras,
  'premios listar': comandosDasLeituras.premiosListar,
  cartela: comandosDasLeituras.cartela,
  'historico cupons': comandosDasLeituras.historicoCupons,
  'historico resgates': comandosDasLeituras.historicoResgates,
  // Frente U: limpeza das fotos (P-061) e CEP do resgate (S-05)
  'job limpar-fotos': limparFotosComando,
  'endereco cep': comandosDoEndereco.cep,
  // Frente A: equipe e MFA (S-02), pedidos LGPD da gestão e o job do cadastro (P-070)
  'admin entrar': comandosDaEquipe.entrar,
  'admin ativar': comandosDaEquipe.ativar,
  'admin mfa': comandosDaEquipe.mfa,
  'admin eu': comandosDaEquipe.eu,
  'admin convidar': comandosDaEquipe.convidar,
  'admin reenviar-convite': comandosDaEquipe.reenviarConvite,
  'admin papel': comandosDaEquipe.papel,
  'admin lgpd': comandosDaEquipe.lgpd,
  'admin usuarios': comandosDaEquipe.usuarios,
  'job limpar-pendentes': limparPendentesComando,
  // Frente A: resgate, logística, estoque, produtos e prêmios da equipe e a sinalização da conta (S-07)
  'resgate pedir': comandosDoResgate.pedir,
  'logistica listar': comandosDaLogistica.listar,
  'logistica ver': comandosDaLogistica.ver,
  'conferencia listar': comandosDaConferencia.listar,
  'conferencia ver': comandosDaConferencia.ver,
  'conferencia confirmar': comandosDaConferencia.confirmar,
  'conferencia devolver': comandosDaConferencia.devolver,
  'conferencia cancelar': comandosDaConferencia.cancelar,
  // S-21: a conferência por pessoa
  'conferencia pessoas': comandosDaConferencia.pessoas,
  'conferencia ver-pessoa': comandosDaConferencia.verPessoa,
  'conferencia confirmar-todos': comandosDaConferencia.confirmarTodos,
  'conferencia devolver-todos': comandosDaConferencia.devolverTodos,
  'logistica avancar': comandosDaLogistica.avancar,
  'logistica cancelar': comandosDaLogistica.cancelar,
  'participante sinalizar': comandosDoParticipante.sinalizar,
  'estoque listar': comandosDoEstoque.listar,
  'estoque repor': comandosDoEstoque.repor,
  'estoque ajustar': comandosDoEstoque.ajustar,
  // S-13: os modelos de ioiô.
  'estoque modelos': comandosDoEstoque.modelos,
  'estoque modelo-criar': comandosDoEstoque.modeloCriar,
  'estoque modelo-remover': comandosDoEstoque.modeloRemover,
  'estoque modelo-repor': comandosDoEstoque.modeloRepor,
  'estoque modelo-ajustar': comandosDoEstoque.modeloAjustar,
  // S-15: o fardo, peça comum às faixas de 45, 75 e 200
  'estoque pecas': comandosDoEstoque.pecas,
  'estoque peca-repor': comandosDoEstoque.pecaRepor,
  'estoque peca-ajustar': comandosDoEstoque.pecaAjustar,
  // S-28: cada item físico uma vez, com o farol e quanto dura
  'estoque por-item': comandosDoEstoque.porItem,
  'produtos pontos': produtos.pontos,
  'produtos ativar': produtos.ativar,
  'produtos desativar': produtos.desativar,
  'produtos historico': produtos.historico,
  // S-17: o nome e a embalagem do produto
  'produtos editar': produtos.editar,
  'produtos nome': produtos.nome,
  'premios criar': comandosDosPremios.criar,
  'premios editar': comandosDosPremios.editar,
  'premios ativar': comandosDosPremios.ativar,
  'premios desativar': comandosDosPremios.desativar,
  'premios apagar': comandosDosPremios.apagar,
  // Frente R2 (S-09): endereço de entrega no perfil e CPFs impedidos (administrador)
  'conta endereco': comandosDoEnderecoDaConta.endereco,
  'admin impedidos': comandosDosImpedidos.impedidos,
  // brindes_especificacao: foto da faixa e canal de atendimento (administrador)
  'premios imagem': comandosDosPremios.imagem,
  'admin canal': comandosDoCanal.canal,
  // Frente de produção (D37, P-122, P-185): só rodam nos workflows de produção do GitHub Actions
  'producao conferir': comandosDaProducao.conferir,
  'producao smtp': comandosDaProducao.smtp,
  'producao ajustar': comandosDaProducao.ajustar,
  'producao primeiro-admin': comandosDaProducao.primeiroAdmin,
  // Fila dos e-mails (resgate_confirmado; S-12: saiu o 'brindes confirmar', o brinde é liberado sozinho)
  'job emails': emailsComando,
  // Tela "Resumo" (12/11): indicadores agregados; a logística vê só a parte dela
  'admin resumo': comandosDoResumo.resumo,
  // S-10 (frente A): pedidos LGPD do titular e a cópia dos dados; o atendimento da gestão fica no 'admin lgpd'
  'conta lgpd-pedidos': comandosDaLgpdDaConta.lgpdPedidos,
  'conta baixar-lgpd': comandosDaLgpdDaConta.baixarLgpd,
  // S-11 (frente A): o participante corrige nome, nascimento e celular; o endereço segue no 'conta endereco definir'
  'conta dados': comandosDosDadosDaConta.dados,
  // S-12 (frente A): os dois desfechos do brinde enviado, só da logística (regulamento vs3, 9.9 e 9.11)
  'logistica nao-entregue': comandosDaLogistica.naoEntregue,
  'logistica reenviar': comandosDaLogistica.reenviar,
  // S-16: o código e o link de rastreio do brinde enviado
  'logistica rastreio': comandosDaLogistica.rastreio,
  // S-19: a planilha dos brindes a enviar
  'logistica planilha': comandosDaLogistica.planilha,
  // S-22: um envio só por pessoa
  'logistica envios': comandosDaLogistica.envios,
  'logistica envio': comandosDaLogistica.envio,
  'logistica avancar-envio': comandosDaLogistica.avancarEnvio,
  // S-23: a tela do cupom do participante (o "Ver mais" do aviso de recusa), com a foto em uso sem a URL
  'cupom ver': comandosDoCupomDoParticipante.ver,
  // S-24: a planilha de participantes (auditor e gestão) e a reavaliação do cupom recusado (só a gestão)
  'participantes listar': comandosDosParticipantes.listar,
  'participantes ver': comandosDosParticipantes.ver,
  'participantes cupom': comandosDosParticipantes.cupom,
  'participantes foto': comandosDosParticipantes.foto,
  'participantes reavaliar': comandosDosParticipantes.reavaliar,
  // S-26: a correção dos pontos do cupom aprovado (só a gestão)
  'participantes corrigir-pontos': comandosDosParticipantes['corrigir-pontos'],
  // S-27: a preparação da busca por celular dos já cadastrados (só a gestão)
  'participantes preparar-celulares': comandosDosParticipantes['preparar-celulares'],
}

function ajuda(): string {
  const linhas = Object.values(COMANDOS).map((c) => `  pnpm cli ${c.uso.padEnd(28)} ${c.resumo}`)
  return ['Vai de Baly: CLI do backend', '', 'Comandos:', ...linhas].join('\n')
}

/**
 * Lê o arquivo de ambiente para o processo, como o Next.js fará no site: o `BALY_ENV_FILE` (obrigatório quando
 * indicado, para rodar de uma worktree) ou o `.env.local` da raiz (opcional).
 */
function carregarEnvLocal(): void {
  let arquivo: ReturnType<typeof arquivoDeAmbiente>
  try {
    arquivo = arquivoDeAmbiente(RAIZ)
  } catch (erro) {
    throw new ErroDeUso(erro instanceof Error ? erro.message : 'BALY_ENV_FILE inválido.')
  }
  try {
    process.loadEnvFile(arquivo.caminho)
  } catch (erro) {
    const ausente = erro instanceof Error && 'code' in erro && erro.code === 'ENOENT'
    if (ausente && !arquivo.explicito) return
    const qual = arquivo.explicito ? 'o arquivo indicado em BALY_ENV_FILE' : 'o .env.local'
    throw new ErroDeUso(`Não foi possível ler ${qual}: confira se ele existe e o formato.`)
  }
}

function resolverComando(args: readonly string[]): { comando: Comando; resto: readonly string[] } {
  const [area, acao] = args
  if (area !== undefined && acao !== undefined && !acao.startsWith('-')) {
    const composto = COMANDOS[`${area} ${acao}`]
    if (composto !== undefined) return { comando: composto, resto: args.slice(2) }
  }
  const simples = area === undefined ? undefined : COMANDOS[area]
  if (simples !== undefined) return { comando: simples, resto: args.slice(1) }
  throw new ErroDeUso(`Comando desconhecido: ${args.slice(0, 2).join(' ')}\n\n${ajuda()}`)
}

async function principal(args: readonly string[]): Promise<number> {
  if (args.length === 0 || args[0] === '--ajuda' || args[0] === '-h') {
    escrever(ajuda())
    return 0
  }
  const { comando, resto } = resolverComando(args)
  carregarEnvLocal()
  return comando.executar({ raiz: RAIZ, args: resto })
}

try {
  process.exitCode = await principal(process.argv.slice(2))
} catch (erro) {
  if (erro instanceof ErroDeUso || erro instanceof EnvInvalidoError) {
    escreverErro(erro.message)
  } else if (erro instanceof TypeError && 'code' in erro && String(erro.code).startsWith('ERR_PARSE_ARGS')) {
    escreverErro(`Opção inválida: ${erro.message}`)
  } else if (process.env.BALY_DEPURAR === '1' && erro instanceof Error) {
    escreverErro(erro.stack ?? erro.message)
  } else {
    // Erros inesperados podem carregar dados sensíveis na mensagem: por padrão, só o tipo é exibido.
    const tipo = erro instanceof Error ? erro.name : 'desconhecido'
    escreverErro(`Erro inesperado (${tipo}). Rode de novo com BALY_DEPURAR=1 para ver os detalhes.`)
  }
  process.exitCode = 1
}
