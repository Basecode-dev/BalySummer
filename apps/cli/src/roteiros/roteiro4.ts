/**
 * Roteiro 4 · Reprovação e correção (plano v3 §8; S-04 reenvio, S-06 decisão, S-05 cartela e histórico), pela própria
 * CLI, em caixa-preta:
 *
 * 1. participante: `conta criar` → `conta confirmar` → `cupom checar-chave` → `cupom url` (foto 1) → `processar` →
 *    `cupom enviar` (2 Tradicional + 1 Limão Sem Açúcar, 473 ml: 9 pontos);
 * 2. auditor de teste: `admin entrar` (TOTP) → `moderacao abrir` → `ver` → `foto` → `motivos` → `decidir --reprovar`
 *    com "Foto ilegível" (o único motivo que permite reenvio);
 * 3. participante: `avisos listar` (S-23: o aviso "Cupom reprovado" com o cupom, o "Ver mais", e o texto da recusa
 *    com o protocolo, "Cupom C-<id>: <motivo>") → `cupom ver --protocolo` (a tela do cupom: recusado, o mesmo motivo
 *    que o aviso levou, pode reenviar, com a foto e sem dado da equipe nem quem decidiu) →
 *    `historico cupons` (reprovado, pode reenviar) → `cupom url` (foto 2) → `processar` →
 *    `cupom reenviar --protocolo` (só foto nova; itens e pontos do 1º envio);
 * 4. auditor: `moderacao abrir` do reenvio → `ver` (`reenvio_de`) → `foto` → `decidir --corrigir --itens trad_473:1`
 *    (só para menos: 6 pontos);
 * 5. participante: `cartela` com os 6 pontos corrigidos → `conta sair`.
 */
import type { AlvoDaApi } from '../ataques/alvo.ts'
import type { FonteDeEquipeComPapel } from './equipe.ts'
import { nomeDoMembroDeTeste } from './equipe.ts'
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
import type { Ator, ChavesDoCupom, DefinicaoDoRoteiro, EntradasDoRoteiro, ResultadoDoRoteiro } from './comum.ts'

/**
 * Como o roteiro chama os comandos que só ele usa (nomes do contrato H2, K6, M9 a M11 e da S-06). **Ponto único de
 * ajuste** se as opções mudarem.
 */
export const CONTRATO_DA_CLI_4 = {
  comandos: {
    avisos: ['avisos', 'listar'],
    cupomVer: ['cupom', 'ver'],
    historicoCupons: ['historico', 'cupons'],
    reenviar: ['cupom', 'reenviar'],
    motivos: ['moderacao', 'motivos'],
    decidir: ['moderacao', 'decidir'],
  },
  /**
   * 2 Tradicional 473 ml + 1 Limão Sem Açúcar 473 ml (3 pontos cada, Anexo I) = 9 pontos, sem página obrigatória por
   * pontos.
   */
  itens: ['trad_473=2', 'limao_sa_473=1'],
  /** A correção só diminui: 1 Tradicional + 1 Limão = 6 pontos. */
  correcao: 'trad_473:1',
  pontosCorrigidos: 6,
  /** O texto do protótipo do motivo que permite reenvio (`rejection_reasons`). */
  motivoIlegivel: /^Foto ileg[ií]vel/i,
  motivoDoAbrir: 'roteiro de aceite 4',
  motivoDoAbrirReenvio: 'roteiro de aceite 4, reenvio',
} as const

export const NOME_DO_PARTICIPANTE_4 = 'Persona Roteiro Quatro'

const REENVIO: ChavesDoCupom = { id: 'id_reenvio', protocolo: 'protocolo_reenvio' }

/** O auditor vê o participante só mascarado (S06-03): nome abreviado, CPF parcial, nunca e-mail nem a chave inteira. */
function doAuditor(e: EntradasDoRoteiro): Proibido[] {
  return [
    { nome: 'a chave inteira', valor: e.chave },
    { nome: 'o e-mail do participante', valor: e.participante.persona.email },
    { nome: 'o nome completo do participante', valor: NOME_DO_PARTICIPANTE_4 },
  ]
}

function passoMotivos(a: Ator, proibidos: readonly Proibido[]): DefinicaoDoPasso {
  const ilegivel = (d: unknown) => {
    const m = objeto(d)
    return m !== null && m.permite_reenvio === true && CONTRATO_DA_CLI_4.motivoIlegivel.test(texto(m.texto) ?? '')
  }
  return {
    comando: 'moderacao motivos',
    chamada: { args: json(CONTRATO_DA_CLI_4.comandos.motivos), env: a.env },
    // A lista vem em `dados` (um array): `lerResposta` devolve o JSON inteiro em `d`.
    verificar: (r) =>
      exigirSucesso(r, (d) => {
        const motivo = objeto(lista(d.dados).find(ilegivel))
        return motivo === null
          ? falhou('nenhum motivo "Foto ilegível" que permita reenvio')
          : certo(`motivo ${String(motivo.id)} "Foto ilegível" permite reenvio`)
      }),
    guardar: (d) => {
      const motivo = objeto(lista(d.dados).find(ilegivel))
      // O texto vai para o aviso e para a tela do cupom do participante (S-23).
      return { motivo_ilegivel: inteiroPositivo(motivo?.id) ?? 0, motivo_texto: texto(motivo?.texto) ?? '' }
    },
    proibidos,
  }
}

function passoReprovar(a: Ator, proibidos: readonly Proibido[]): DefinicaoDoPasso {
  return {
    comando: 'moderacao decidir',
    chamada: (m) => ({
      args: json(
        CONTRATO_DA_CLI_4.comandos.decidir,
        ...['--id', lido(m, 'id'), '--reprovar', '--motivo', lido(m, 'motivo_ilegivel')],
      ),
      env: a.env,
    }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        if (d.id !== m.id || d.status !== 'reprovado') {
          return falhou(`status ${JSON.stringify(d.status ?? null)}, esperado reprovado`)
        }
        if (d.permite_reenvio !== true) return falhou('a reprovação por foto ilegível não permitiu o reenvio')
        return certo(`${lido(m, 'protocolo')} reprovado por foto ilegível; pode reenviar com foto nova`)
      }),
    proibidos,
  }
}

/** S-23: o participante não vê quem decidiu (o auditor de teste desta execução), nem no sino nem na tela do cupom. */
function quemDecidiu(a: Ator): Proibido[] {
  return [
    { nome: 'o e-mail do auditor', valor: a.persona.email },
    { nome: 'o nome do auditor', valor: nomeDoMembroDeTeste('auditor') },
  ]
}

/** Os protocolos inteiros citados num texto ("C-1234" não cita "C-123"). */
const protocolosDoTexto = (t: string): string[] => t.match(/C-[0-9]+/g) ?? []

/**
 * S-23: o sino traz o aviso "Cupom reprovado" com o cupom (o "Ver mais") e o texto da recusa com o protocolo. O "Foto
 * ilegível" é um motivo antigo (o genérico não permite reenvio): o texto é "Cupom C-<id>: <motivo>" (texto_da_recusa).
 */
function passoAvisoDaRecusa(p: Ator, proibidos: readonly Proibido[]): DefinicaoDoPasso {
  return {
    comando: 'avisos listar',
    chamada: { args: json(CONTRATO_DA_CLI_4.comandos.avisos), env: p.env },
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        const protocolo = lido(m, 'protocolo')
        const aviso = objeto(
          lista(d.itens).find((i) => objeto(i)?.tipo === 'cupom_reprovado' && objeto(i)?.cupom === protocolo),
        )
        if (aviso === null) return falhou(`nenhum aviso de recusa com o cupom ${protocolo}`)
        const textoDoAviso = texto(aviso.texto) ?? ''
        if (!protocolosDoTexto(textoDoAviso).includes(protocolo)) {
          return falhou(`o aviso de recusa não cita ${protocolo} no texto`)
        }
        if (aviso.titulo !== 'Cupom reprovado') {
          return falhou(`o aviso de ${protocolo} não tem o título "Cupom reprovado"`)
        }
        if (textoDoAviso !== `Cupom ${protocolo}: ${lido(m, 'motivo_texto')}`) {
          return falhou(`o texto do aviso de ${protocolo} não é "Cupom ${protocolo}: " seguido do motivo da recusa`)
        }
        return certo(`aviso "Cupom reprovado" de ${protocolo}: o protocolo e o motivo no texto, com o "Ver mais"`)
      }),
    proibidos,
  }
}

/** O que a tela do cupom nunca traz (S-23): dado da equipe, a URL e o caminho da foto. */
const DA_EQUIPE_NA_TELA = [
  'risco',
  'risk_score',
  'sinais',
  'signals',
  'pagina',
  'participante',
  'reviewed_by',
  'claimed_by',
  'reservado_ate',
  'justificativa',
  'motivo_interno',
  'foto_url',
  'foto_caminho',
]

/**
 * S-23: a tela do cupom (`cupom ver`) do recusado: o mesmo motivo que o aviso levou (`rejection_reasons.texto`, nunca o
 * motivo interno), o "Enviar nova foto", a foto (sem a URL) e nada da equipe.
 */
function passoCupomVer(p: Ator, proibidos: readonly Proibido[]): DefinicaoDoPasso {
  return {
    comando: 'cupom ver',
    chamada: (m) => ({
      args: json(CONTRATO_DA_CLI_4.comandos.cupomVer, '--protocolo', lido(m, 'protocolo')),
      env: p.env,
    }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        const protocolo = lido(m, 'protocolo')
        const daEquipe = DA_EQUIPE_NA_TELA.find((campo) => Object.hasOwn(d, campo))
        if (daEquipe !== undefined) return falhou(`a tela do cupom trouxe ${daEquipe}`)
        if (d.protocolo !== protocolo || d.status !== 'reprovado') {
          return falhou(`protocolo ${JSON.stringify(d.protocolo ?? null)} e status ${JSON.stringify(d.status ?? null)}`)
        }
        if (d.pode_reenviar !== true) return falhou('pode_reenviar não veio verdadeiro')
        if (d.motivo !== lido(m, 'motivo_texto')) return falhou('o motivo não é o texto que o aviso de recusa levava')
        if (d.foto !== true) return falhou('a foto do cupom não veio')
        return certo(`${protocolo} recusado na tela do cupom, com a foto (link não impresso) e sem dado da equipe`)
      }),
    proibidos,
  }
}

function passoHistorico(p: Ator): DefinicaoDoPasso {
  return {
    comando: 'historico cupons',
    chamada: { args: json(CONTRATO_DA_CLI_4.comandos.historicoCupons), env: p.env },
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        const cupom = objeto(lista(d.itens).find((i) => objeto(i)?.protocolo === m.protocolo))
        if (cupom === null) return falhou(`${lido(m, 'protocolo')} não está no histórico`)
        if (cupom.status !== 'reprovado')
          return falhou(`status ${JSON.stringify(cupom.status ?? null)}, esperado reprovado`)
        if (cupom.pode_reenviar !== true) return falhou('pode_reenviar não veio verdadeiro')
        if (!CONTRATO_DA_CLI_4.motivoIlegivel.test(texto(cupom.motivo) ?? '')) return falhou('o motivo não é o da foto')
        return certo(`${lido(m, 'protocolo')} reprovado, com o motivo e "Enviar novamente"`)
      }),
  }
}

function passoReenviar(p: Ator): DefinicaoDoPasso {
  return {
    comando: 'cupom reenviar',
    chamada: (m) => ({
      args: json(CONTRATO_DA_CLI_4.comandos.reenviar, '--protocolo', lido(m, 'protocolo'), '--foto', lido(m, 'foto_2')),
      env: p.env,
    }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        const n = inteiroPositivo(d.id)
        if (n === null || d.protocolo !== `C-${String(n)}` || d.status !== 'em_analise') {
          return falhou('id, protocolo ou status fora do contrato')
        }
        if (n === m.id) return falhou('o reenvio devolveu o mesmo cupom, e não um novo')
        // Os pontos são copiados do 1º envio (§4.4): os itens ficam congelados.
        if (d.pontos !== m.pontos)
          return falhou(`pontos ${JSON.stringify(d.pontos ?? null)}, esperado ${String(m.pontos)}`)
        return certo(
          `C-${String(n)} em análise (reenvio de ${lido(m, 'protocolo')}), ${String(m.pontos)} pontos do 1º envio`,
        )
      }),
    guardar: (d) => ({ id_reenvio: inteiroPositivo(d.id) ?? 0, protocolo_reenvio: texto(d.protocolo) ?? '' }),
  }
}

function passoCorrigir(a: Ator, proibidos: readonly Proibido[]): DefinicaoDoPasso {
  const { correcao, pontosCorrigidos } = CONTRATO_DA_CLI_4
  return {
    comando: 'moderacao decidir',
    chamada: (m) => ({
      args: json(
        CONTRATO_DA_CLI_4.comandos.decidir,
        ...['--id', lido(m, REENVIO.id), '--corrigir', '--itens', correcao, '--pagina', 'confere'],
      ),
      env: a.env,
    }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        if (d.id !== m[REENVIO.id] || d.status !== 'aprovado') {
          return falhou(`status ${JSON.stringify(d.status ?? null)}, esperado aprovado`)
        }
        if (d.pontos_creditados !== pontosCorrigidos) {
          return falhou(
            `pontos_creditados ${JSON.stringify(d.pontos_creditados ?? null)}, esperado ${String(pontosCorrigidos)}`,
          )
        }
        return certo(
          `${lido(m, REENVIO.protocolo)} corrigido para menos (${correcao}): ${String(pontosCorrigidos)} de ` +
            `${String(m.pontos)} pontos creditados`,
        )
      }),
    proibidos,
  }
}

export function passosDoRoteiro4(e: EntradasDoRoteiro): DefinicaoDoPasso[] {
  const p = e.participante
  const a = e.equipe.auditor
  if (a === undefined) throw new Error('o Roteiro 4 precisa do auditor de teste')
  const proibidos = doAuditor(e)
  const [foto1 = '', foto2 = ''] = e.fotos
  const { motivoDoAbrir, motivoDoAbrirReenvio } = CONTRATO_DA_CLI_4
  return [
    passoContaCriar(p, NOME_DO_PARTICIPANTE_4, e.turnstile),
    passoContaConfirmar(p, 'Persona'),
    passoChecarChave(p, e.chave),
    passoUrl(p, foto1, e.turnstile, 'foto_1'),
    passoProcessar(p, 'foto_1'),
    passoEnviar(p, e.chave, CONTRATO_DA_CLI_4.itens, 'foto_1'),
    ...passosDeEntrada(a, e.turnstile),
    passoAbrir(a, motivoDoAbrir, CUPOM_ENVIADO, proibidos),
    passoVer(a, e, CUPOM_ENVIADO, 'foto_1', proibidos),
    passoFotoDaModeracao(a, CUPOM_ENVIADO, proibidos),
    passoMotivos(a, proibidos),
    passoReprovar(a, proibidos),
    passoAvisoDaRecusa(p, quemDecidiu(a)),
    passoCupomVer(p, quemDecidiu(a)),
    passoHistorico(p),
    passoUrl(p, foto2, e.turnstile, 'foto_2'),
    passoProcessar(p, 'foto_2'),
    passoReenviar(p),
    passoAbrir(a, motivoDoAbrirReenvio, REENVIO, proibidos),
    passoVer(a, e, REENVIO, 'foto_2', proibidos, (d, m) =>
      d.reenvio_de === m.protocolo
        ? null
        : `reenvio_de ${JSON.stringify(d.reenvio_de ?? null)}, esperado ${lido(m, 'protocolo')}`,
    ),
    passoFotoDaModeracao(a, REENVIO, proibidos),
    passoCorrigir(a, proibidos),
    passoCartela(p, () => CONTRATO_DA_CLI_4.pontosCorrigidos),
    passoSair(p),
  ]
}

export const ROTEIRO_4: DefinicaoDoRoteiro = {
  numero: 4,
  titulo: 'Reprovação e correção',
  equipe: [{ rotulo: 'auditor', papel: 'auditor' }],
  fotos: 2,
  passos: passosDoRoteiro4,
}

export interface DependenciasDoRoteiro4 {
  readonly alvo: AlvoDaApi
  readonly executor: ExecutorDaCli
  readonly contas: FonteDeContas
  readonly equipe: FonteDeEquipeComPapel
  readonly arquivos: ArquivosDoRoteiro
}

export function rodarRoteiro4(deps: DependenciasDoRoteiro4): Promise<ResultadoDoRoteiro> {
  return rodarRoteiro(ROTEIRO_4, deps)
}

export function formatarRoteiro4(r: ResultadoDoRoteiro): string {
  return formatarResultado(ROTEIRO_4.titulo, r)
}
