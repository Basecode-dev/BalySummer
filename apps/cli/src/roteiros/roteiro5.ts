/**
 * Roteiro 5 · Devolver para correção (S-14, 25/11; P-334), pela própria CLI, em caixa-preta:
 *
 * 1. participante: `conta criar` → `conta confirmar` → `cupom checar-chave` → `cupom url` (foto 1) → `processar` →
 *    `cupom enviar` (2 Tradicional + 1 Limão Sem Açúcar, 473 ml: 9 pontos);
 * 2. auditor de teste: `admin entrar` (TOTP) → `moderacao abrir` → `ver` → `foto` → `moderacao devolver --motivo itens`;
 * 3. participante: `historico cupons` (devolvido, com o motivo e "Corrigir") → `cupom url` (foto 2) → `processar` →
 *    `cupom corrigir --protocolo` (3 Tradicional + 1 Limão: 12 pontos, com a foto nova);
 * 4. auditor: `moderacao abrir` do mesmo protocolo → `ver` (`correcao`: motivo, 9 pontos de antes, foto nova; só a foto
 *    nova) → `foto` → `decidir --decisao corrigir --itens trad_473:2 --pagina confere` (a correção pelo auditor, só
 *    para menos: a foto mostra 2 Tradicional, e não 3; 9 dos 12 pontos);
 * 5. participante: `cartela` com os 9 pontos aprovados → `conta sair`.
 *
 * Desde a S-24 é este roteiro que cobre, de ponta a ponta, a correção pelo auditor na moderação (o roteiro 4 passou a
 * cobrir a reavaliação pela gestão).
 */
import type { AlvoDaApi } from '../ataques/alvo.ts'
import type { FonteDeEquipeComPapel } from './equipe.ts'
import type { ExecutorDaCli } from './executor.ts'
import type { FonteDeContas } from './limpeza.ts'
import { exigirSucesso } from './passos.ts'
import type { DefinicaoDoPasso, Proibido } from './passos.ts'
import type { ArquivosDoRoteiro } from './roteiro2.ts'
import {
  certo,
  CUPOM_ENVIADO,
  falhou,
  formatarResultado,
  inteiroPositivo,
  json,
  lido,
  lista,
  objeto,
  passoAbrir,
  passoCartela,
  passoChecarChave,
  passoContaConfirmar,
  passoContaCriar,
  passoEnviar,
  passoFotoDaModeracao,
  passoProcessar,
  passoSair,
  passosDeEntrada,
  passoUrl,
  passoVer,
  rodarRoteiro,
  texto,
} from './comum.ts'
import type { Ator, DefinicaoDoRoteiro, EntradasDoRoteiro, ResultadoDoRoteiro } from './comum.ts'

/** Como o roteiro chama os comandos que só ele usa (S-14). **Ponto único de ajuste** se as opções mudarem. */
export const CONTRATO_DA_CLI_5 = {
  comandos: {
    historicoCupons: ['historico', 'cupons'],
    devolver: ['moderacao', 'devolver'],
    corrigir: ['cupom', 'corrigir'],
    decidir: ['moderacao', 'decidir'],
  },
  /** 2 Tradicional 473 ml + 1 Limão Sem Açúcar 473 ml (3 pontos cada, Anexo I) = 9 pontos. */
  itens: ['trad_473=2', 'limao_sa_473=1'],
  /** A correção do participante: 3 Tradicional + 1 Limão = 12 pontos (sobe: o banco recalcula pelo catálogo). */
  correcao: ['trad_473=3', 'limao_sa_473=1'],
  pontosCorrigidos: 12,
  /** A correção pelo auditor, só para menos: 2 Tradicional (e não 3) + 1 Limão = 9 pontos. */
  correcaoDoAuditor: 'trad_473:2',
  pontosDoAuditor: 9,
  motivo: 'itens',
  motivoDoAbrir: 'roteiro de aceite 5',
  motivoDoAbrirCorrigido: 'roteiro de aceite 5, corrigido',
} as const

export const NOME_DO_PARTICIPANTE_5 = 'Persona Roteiro Cinco'

/** O auditor vê o participante só mascarado (S06-03): nome abreviado, CPF parcial, nunca e-mail nem a chave inteira. */
function doAuditor(e: EntradasDoRoteiro): Proibido[] {
  return [
    { nome: 'a chave inteira', valor: e.chave },
    { nome: 'o e-mail do participante', valor: e.participante.persona.email },
    { nome: 'o nome completo do participante', valor: NOME_DO_PARTICIPANTE_5 },
  ]
}

function passoDevolver(a: Ator, proibidos: readonly Proibido[]): DefinicaoDoPasso {
  return {
    comando: 'moderacao devolver',
    chamada: (m) => ({
      args: json(CONTRATO_DA_CLI_5.comandos.devolver, '--id', lido(m, 'id'), '--motivo', CONTRATO_DA_CLI_5.motivo),
      env: a.env,
    }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) =>
        d.id === m.id && d.status === 'devolvido'
          ? certo(`${lido(m, 'protocolo')} devolvido ao participante (motivo: itens)`)
          : falhou(`status ${JSON.stringify(d.status ?? null)}, esperado devolvido`),
      ),
    proibidos,
  }
}

function passoHistoricoDevolvido(p: Ator): DefinicaoDoPasso {
  return {
    comando: 'historico cupons',
    chamada: { args: json(CONTRATO_DA_CLI_5.comandos.historicoCupons), env: p.env },
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        const cupom = objeto(lista(d.itens).find((i) => objeto(i)?.protocolo === m.protocolo))
        if (cupom === null) return falhou(`${lido(m, 'protocolo')} não está no histórico`)
        if (cupom.status !== 'devolvido')
          return falhou(`status ${JSON.stringify(cupom.status ?? null)}, esperado devolvido`)
        const devolucao = objeto(cupom.devolucao)
        if (devolucao?.motivo !== CONTRATO_DA_CLI_5.motivo || texto(devolucao.texto) === null)
          return falhou('sem o motivo e o texto da devolução')
        if (cupom.pode_corrigir !== true) return falhou('pode_corrigir não veio verdadeiro')
        if (cupom.pontos !== 0) return falhou(`pontos ${JSON.stringify(cupom.pontos ?? null)}, esperado 0`)
        return certo(`${lido(m, 'protocolo')} devolvido, com o motivo, 0 pontos e "Corrigir cupom"`)
      }),
  }
}

function passoCorrigir(p: Ator): DefinicaoDoPasso {
  const { correcao, pontosCorrigidos } = CONTRATO_DA_CLI_5
  return {
    comando: 'cupom corrigir',
    chamada: (m) => ({
      args: json(
        CONTRATO_DA_CLI_5.comandos.corrigir,
        '--protocolo',
        lido(m, 'protocolo'),
        ...correcao.flatMap((item) => ['--item', item]),
        '--foto',
        lido(m, 'foto_2'),
      ),
      env: p.env,
    }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        if (d.id !== m.id || d.protocolo !== m.protocolo || d.status !== 'em_analise')
          return falhou('o cupom corrigido não é o mesmo, ou não voltou para a análise')
        if (d.pontos !== pontosCorrigidos)
          return falhou(`pontos ${JSON.stringify(d.pontos ?? null)}, esperado ${String(pontosCorrigidos)}`)
        return certo(
          `${lido(m, 'protocolo')} corrigido (o mesmo protocolo) e em análise: ${String(pontosCorrigidos)} pontos`,
        )
      }),
    // O crédito esperado na aprovação passa a ser o da correção.
    guardar: (d) => ({ pontos: inteiroPositivo(d.pontos) ?? 0 }),
  }
}

/** `moderacao decidir --decisao corrigir`: o auditor aprova o corrigido só com o que a foto mostra (só para menos). */
function passoCorrigirPeloAuditor(a: Ator, proibidos: readonly Proibido[]): DefinicaoDoPasso {
  const { correcaoDoAuditor, pontosDoAuditor } = CONTRATO_DA_CLI_5
  return {
    comando: 'moderacao decidir',
    chamada: (m) => ({
      args: json(
        CONTRATO_DA_CLI_5.comandos.decidir,
        ...['--id', lido(m, 'id'), '--decisao', 'corrigir', '--itens', correcaoDoAuditor, '--pagina', 'confere'],
      ),
      env: a.env,
    }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        if (d.id !== m.id || d.status !== 'aprovado') {
          return falhou(`status ${JSON.stringify(d.status ?? null)}, esperado aprovado`)
        }
        if (d.pontos_creditados !== pontosDoAuditor) {
          return falhou(
            `pontos_creditados ${JSON.stringify(d.pontos_creditados ?? null)}, esperado ${String(pontosDoAuditor)}`,
          )
        }
        return certo(
          `${lido(m, 'protocolo')} aprovado com correção pelo auditor (${correcaoDoAuditor}): ` +
            `${String(pontosDoAuditor)} de ${String(m.pontos)} pontos creditados`,
        )
      }),
    proibidos,
  }
}

export function passosDoRoteiro5(e: EntradasDoRoteiro): DefinicaoDoPasso[] {
  const p = e.participante
  const a = e.equipe.auditor
  if (a === undefined) throw new Error('o Roteiro 5 precisa do auditor de teste')
  const proibidos = doAuditor(e)
  const [foto1 = '', foto2 = ''] = e.fotos
  const { motivoDoAbrir, motivoDoAbrirCorrigido } = CONTRATO_DA_CLI_5
  return [
    passoContaCriar(p, NOME_DO_PARTICIPANTE_5, e.turnstile),
    passoContaConfirmar(p, 'Persona'),
    passoChecarChave(p, e.chave),
    passoUrl(p, foto1, e.turnstile, 'foto_1'),
    passoProcessar(p, 'foto_1'),
    passoEnviar(p, e.chave, CONTRATO_DA_CLI_5.itens, 'foto_1'),
    ...passosDeEntrada(a, e.turnstile),
    passoAbrir(a, motivoDoAbrir, CUPOM_ENVIADO, proibidos),
    passoVer(a, e, CUPOM_ENVIADO, 'foto_1', proibidos),
    passoFotoDaModeracao(a, CUPOM_ENVIADO, proibidos),
    passoDevolver(a, proibidos),
    passoHistoricoDevolvido(p),
    passoUrl(p, foto2, e.turnstile, 'foto_2'),
    passoProcessar(p, 'foto_2'),
    passoCorrigir(p),
    passoAbrir(a, motivoDoAbrirCorrigido, CUPOM_ENVIADO, proibidos),
    passoVer(a, e, CUPOM_ENVIADO, 'foto_2', proibidos, (d) => {
      const correcao = objeto(d.correcao)
      if (correcao === null) return 'sem "correcao" no cupom corrigido'
      if (correcao.motivo !== CONTRATO_DA_CLI_5.motivo) return 'o motivo da devolução não veio'
      if (correcao.pontos_antes !== 9)
        return `pontos_antes ${JSON.stringify(correcao.pontos_antes ?? null)}, esperado 9`
      if (correcao.foto_nova !== true) return 'a foto nova não veio marcada'
      if (lista(d.fotos).length !== 1) return 'a foto anterior continua na tela do auditor'
      return null
    }),
    passoFotoDaModeracao(a, CUPOM_ENVIADO, proibidos),
    passoCorrigirPeloAuditor(a, proibidos),
    passoCartela(p, () => CONTRATO_DA_CLI_5.pontosDoAuditor),
    passoSair(p),
  ]
}

export const ROTEIRO_5: DefinicaoDoRoteiro = {
  numero: 5,
  titulo: 'Devolver para correção',
  equipe: [{ rotulo: 'auditor', papel: 'auditor' }],
  fotos: 2,
  passos: passosDoRoteiro5,
}

export interface DependenciasDoRoteiro5 {
  readonly alvo: AlvoDaApi
  readonly executor: ExecutorDaCli
  readonly contas: FonteDeContas
  readonly equipe: FonteDeEquipeComPapel
  readonly arquivos: ArquivosDoRoteiro
}

export function rodarRoteiro5(deps: DependenciasDoRoteiro5): Promise<ResultadoDoRoteiro> {
  return rodarRoteiro(ROTEIRO_5, deps)
}

export function formatarRoteiro5(r: ResultadoDoRoteiro): string {
  return formatarResultado(ROTEIRO_5.titulo, r)
}
