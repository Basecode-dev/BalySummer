/**
 * Roteiro 4 · Reprovação e reavaliação (plano v3 §8; S-06 decisão, S-23 cupom do participante, S-24 planilha e
 * reavaliação), pela própria CLI, em caixa-preta:
 *
 * 1. participante: `conta criar` (o nome leva a marca da execução, para a busca da planilha) → `conta confirmar` →
 *    `cupom checar-chave` → `cupom url` → `processar` → `cupom enviar` (2 Tradicional + 1 Limão Sem Açúcar, 473 ml:
 *    9 pontos);
 * 2. auditor de teste: `admin entrar` (TOTP) → `moderacao abrir` → `ver` → `foto` → `decidir --decisao reprovar
 *    --motivo foto` (S-24: o motivo interno; o participante continua com o genérico, sem reenvio);
 * 3. participante: `avisos listar` (o aviso genérico com o protocolo e o "Ver mais") → `cupom ver` (recusado, o
 *    genérico, sem reenvio, sem dado da equipe nem o motivo interno) → `historico cupons`;
 * 4. auditor, pela planilha: `participantes listar --busca <marca>` (nome, CPF só mascarado) → `participantes ver`
 *    (o cupom recusado com o motivo interno) → `participantes cupom` (o genérico e o interno, quem recusou, o histórico
 *    com o motivo interno e o "Reavaliar"; sem a chave inteira nem caminho de foto);
 * 5. gestão de teste: `admin entrar` (TOTP) → `participantes foto` (vista) → `participantes reavaliar --decisao aprovar`
 *    com justificativa (9 pontos);
 * 5a. gestão de teste (S-26): `participantes corrigir-pontos` para mais (3 Tradicional + 1 Limão Sem Açúcar: 12
 *    pontos, +3), ainda com a foto vista na reavaliação;
 * 5b. logística de teste (S-25: a logística é o SAC e consulta como o auditor): `admin entrar` (TOTP) →
 *    `participantes cupom` (o cupom reavaliado, com o motivo interno de antes, os sinais, o risco e a foto) →
 *    `participantes foto` (vista);
 * 6. participante: `cupom ver` (aprovado, 12 pontos, com a correção da equipe, sem as justificativas nem quem
 *    reavaliou ou corrigiu) → `cartela` (12) → `conta sair`.
 *
 * A correção para menos (o estorno, o cupom zerado e o brinde cancelado) fica no pgTAP e no Vitest: aqui há um cupom
 * só, e a correção é uma por cupom.
 *
 * Desde a `recusa_unica` (10/11) nenhuma recusa do painel permite reenvio: o reenvio, que o roteiro cobria, ficou sem
 * caminho pela moderação (o `cupom reenviar` segue nos testes do núcleo). A correção pelo auditor (`moderacao decidir
 * --decisao corrigir`, só para menos) continua na moderação e passou para o roteiro 5, no cupom corrigido.
 */
import { TEXTO_DA_RECUSA, TEXTOS_DOS_MOTIVOS_INTERNOS } from '@baly/core/moderacao/esquemas'
import type { AlvoDaApi } from '../ataques/alvo.ts'
import type { FonteDeEquipeComPapel } from './equipe.ts'
import { nomeDoMembroDeTeste } from './equipe.ts'
import type { ExecutorDaCli } from './executor.ts'
import type { FonteDeContas } from './limpeza.ts'
import { exigirSucesso } from './passos.ts'
import type { DefinicaoDoPasso, Objeto, Proibido } from './passos.ts'
import type { ArquivosDoRoteiro } from './roteiro2.ts'
import {
  certo,
  CUPOM_ENVIADO,
  falhou,
  formatarResultado,
  inteiro,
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

/**
 * Como o roteiro chama os comandos que só ele usa (nomes do contrato H2, A2, M9 e da S-24). **Ponto único de ajuste**
 * se as opções mudarem.
 */
export const CONTRATO_DA_CLI_4 = {
  comandos: {
    avisos: ['avisos', 'listar'],
    cupomVer: ['cupom', 'ver'],
    historicoCupons: ['historico', 'cupons'],
    decidir: ['moderacao', 'decidir'],
    listar: ['participantes', 'listar'],
    pessoa: ['participantes', 'ver'],
    cupomDaEquipe: ['participantes', 'cupom'],
    fotoDaEquipe: ['participantes', 'foto'],
    reavaliar: ['participantes', 'reavaliar'],
    corrigirPontos: ['participantes', 'corrigir-pontos'],
  },
  /** 2 Tradicional 473 ml + 1 Limão Sem Açúcar 473 ml (3 pontos cada, Anexo I) = 9 pontos. */
  itens: ['trad_473=2', 'limao_sa_473=1'],
  /** S-24: o motivo interno da recusa (só a equipe vê). */
  motivoInterno: 'foto',
  /** Sem dado pessoal (a tela e a CLI avisam): fica fora da auditoria, em `receipt_reavaliacoes`. */
  justificativa: 'Roteiro de aceite 4: a foto confere com os itens.',
  /** S-26: a gestão corrige para mais pelos itens da foto: 3 Tradicional + 1 Limão Sem Açúcar, 473 ml = 12 pontos. */
  itensCorrigidos: 'trad_473:3,limao_sa_473:1',
  pontosCorrigidos: 12,
  justificativaDaCorrecao: 'Roteiro de aceite 4: a foto mostra 3 Tradicional.',
  motivoDoAbrir: 'roteiro de aceite 4',
} as const

const TEXTO_DO_MOTIVO_INTERNO = TEXTOS_DOS_MOTIVOS_INTERNOS[CONTRATO_DA_CLI_4.motivoInterno]

/** A marca da execução em letras (`0`–`f` → `a`–`p`), para o nome caber na regra do cadastro e a busca achar só ele. */
export function marcaDaExecucao(execucao: string): string {
  // A execução é hexadecimal (`randomBytes(4).toString('hex')`): um caractere ASCII por posição.
  const letras = execucao.toLowerCase().replace(/[0-9a-f]/g, (c) => String.fromCharCode(97 + Number.parseInt(c, 16)))
  return letras.charAt(0).toUpperCase() + letras.slice(1)
}

export function nomeDoParticipante4(execucao: string): string {
  return `Persona Roteiro Quatro ${marcaDaExecucao(execucao)}`
}

/** S-27: o celular sintético do participante (DDD 11, da marca da execução), para a busca da planilha por ele. */
export function celularDoParticipante4(execucao: string): string {
  const numero = Number.parseInt(execucao.slice(0, 8), 16) % 100_000_000
  return `119${String(numero).padStart(8, '0')}`
}

/** O celular como a equipe digita no WhatsApp: `+55 (11) 9XXXX-XXXX`. */
function celularDigitado(celular: string): string {
  return `+55 (${celular.slice(0, 2)}) ${celular.slice(2, 7)}-${celular.slice(7)}`
}

/** O auditor vê o participante só mascarado na moderação (S06-03): nome abreviado, CPF parcial, nunca e-mail nem a chave inteira. */
function doAuditor(e: EntradasDoRoteiro): Proibido[] {
  return [...daPlanilha(e), { nome: 'o nome completo do participante', valor: nomeDoParticipante4(e.execucao) }]
}

/** Na planilha o nome sai completo (é por ele que a equipe busca); o e-mail e a chave inteira, nunca. */
function daPlanilha(e: EntradasDoRoteiro): Proibido[] {
  return [
    { nome: 'a chave inteira', valor: e.chave },
    { nome: 'o e-mail do participante', valor: e.participante.persona.email },
  ]
}

/** O participante não vê quem decidiu nem quem reavaliou, nem o motivo interno, nem a justificativa da gestão. */
function doParticipante(a: Ator, g: Ator): Proibido[] {
  return [
    { nome: 'o e-mail do auditor', valor: a.persona.email },
    { nome: 'o nome do auditor', valor: nomeDoMembroDeTeste('auditor') },
    { nome: 'o e-mail da gestão', valor: g.persona.email },
    { nome: 'o nome da gestão', valor: nomeDoMembroDeTeste('gestao') },
    { nome: 'o motivo interno da recusa', valor: TEXTO_DO_MOTIVO_INTERNO },
    { nome: 'a justificativa da gestão', valor: CONTRATO_DA_CLI_4.justificativa },
    { nome: 'a justificativa da correção', valor: CONTRATO_DA_CLI_4.justificativaDaCorrecao },
  ]
}

const status = (d: Objeto) => JSON.stringify(d.status ?? null)

function passoReprovar(a: Ator, proibidos: readonly Proibido[]): DefinicaoDoPasso {
  const { motivoInterno } = CONTRATO_DA_CLI_4
  return {
    comando: 'moderacao decidir',
    chamada: (m) => ({
      args: json(
        CONTRATO_DA_CLI_4.comandos.decidir,
        ...['--id', lido(m, 'id'), '--decisao', 'reprovar', '--motivo', motivoInterno],
      ),
      env: a.env,
    }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        if (d.id !== m.id || d.status !== 'reprovado') return falhou(`status ${status(d)}, esperado reprovado`)
        if (d.motivo_interno !== motivoInterno) return falhou(`o motivo interno "${motivoInterno}" não voltou gravado`)
        if (d.permite_reenvio === true) return falhou('a recusa com o motivo genérico permitiu o reenvio')
        return certo(`${lido(m, 'protocolo')} reprovado com o motivo interno "${TEXTO_DO_MOTIVO_INTERNO}"`)
      }),
    proibidos,
  }
}

/** Os protocolos inteiros citados num texto ("C-1234" não cita "C-123"). */
const protocolosDoTexto = (t: string): string[] => t.match(/C-[0-9]+/g) ?? []

/** S-23: o sino traz o aviso "Cupom reprovado" com o cupom (o "Ver mais") e o texto genérico com o protocolo. */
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
        if (textoDoAviso !== `O cupom ${protocolo} não foi aprovado na análise.`) {
          return falhou(`o texto do aviso de ${protocolo} não é o da recusa genérica`)
        }
        return certo(`aviso "Cupom reprovado" de ${protocolo}: o texto genérico com o protocolo, com o "Ver mais"`)
      }),
    proibidos,
  }
}

/** O que a tela do cupom do participante nunca traz (S-23, S-24): dado da equipe, a URL e o caminho da foto. */
const DA_EQUIPE_NA_TELA = [
  'risco',
  'risk_score',
  'sinais',
  'signals',
  'pagina',
  'participante',
  'reviewed_by',
  'claimed_by',
  'decidido_por',
  'reservado_ate',
  'justificativa',
  'motivo_interno',
  'reavaliacao',
  'historico',
  'foto_url',
  'foto_caminho',
]

/** S-23: a tela do cupom recusado: o genérico que o aviso levou, sem "Enviar nova foto", com a foto e nada da equipe. */
function passoCupomRecusado(p: Ator, proibidos: readonly Proibido[]): DefinicaoDoPasso {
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
          return falhou(`protocolo ${JSON.stringify(d.protocolo ?? null)} e status ${status(d)}`)
        }
        if (d.motivo !== TEXTO_DA_RECUSA) return falhou('o motivo não é o genérico que o aviso levou')
        if (d.pode_reenviar === true) return falhou('a recusa com o motivo genérico permitiu o reenvio')
        if (d.foto !== true) return falhou('a foto do cupom não veio')
        return certo(`${protocolo} recusado na tela do cupom, com o genérico e a foto (link não impresso)`)
      }),
    proibidos,
  }
}

function passoHistorico(p: Ator, proibidos: readonly Proibido[]): DefinicaoDoPasso {
  return {
    comando: 'historico cupons',
    chamada: { args: json(CONTRATO_DA_CLI_4.comandos.historicoCupons), env: p.env },
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        const cupom = objeto(lista(d.itens).find((i) => objeto(i)?.protocolo === m.protocolo))
        if (cupom === null) return falhou(`${lido(m, 'protocolo')} não está no histórico`)
        if (cupom.status !== 'reprovado') return falhou(`status ${status(cupom)}, esperado reprovado`)
        if (cupom.pode_reenviar === true) return falhou('a recusa com o motivo genérico permitiu o reenvio')
        if (cupom.motivo !== TEXTO_DA_RECUSA) return falhou('o motivo não é o genérico')
        return certo(`${lido(m, 'protocolo')} reprovado no histórico, com o genérico e sem "Enviar novamente"`)
      }),
    proibidos,
  }
}

// ── S-24: a planilha ─────────────────────────────────────────────────────────────────────────────────────────────

const NAO_ACHOU = 'o participante de teste não está na planilha (busca pela marca da execução)'

/**
 * S-27: a mesma pessoa achada pelo celular completo (como chega pelo WhatsApp, com +55 e separadores), sem o número
 * na saída.
 */
function passoPlanilhaPorCelular(a: Ator, e: EntradasDoRoteiro): DefinicaoDoPasso {
  const nome = nomeDoParticipante4(e.execucao)
  const celular = celularDoParticipante4(e.execucao)
  return {
    comando: 'participantes listar',
    chamada: {
      args: json(CONTRATO_DA_CLI_4.comandos.listar, '--busca', celularDigitado(celular)),
      env: a.env,
    },
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        const pessoa = objeto(lista(d.itens).find((i) => objeto(i)?.id === m.participante_id))
        if (pessoa?.nome !== nome) return falhou('o participante de teste não foi achado pelo celular')
        if (d.proximo_cursor !== null) return falhou('a busca pelo celular voltou com "Mais"')
        return certo(`achado pelo celular completo (${String(lista(d.itens).length)} na busca), sem o número na saída`)
      }),
    proibidos: [...daPlanilha(e), { nome: 'o celular do participante', valor: celular }],
  }
}

/** A busca pela marca da execução acha só o participante de teste: nome completo, CPF mascarado, um cupom. */
function passoPlanilha(a: Ator, e: EntradasDoRoteiro): DefinicaoDoPasso {
  const nome = nomeDoParticipante4(e.execucao)
  return {
    comando: 'participantes listar',
    chamada: {
      args: json(CONTRATO_DA_CLI_4.comandos.listar, '--busca', marcaDaExecucao(e.execucao)),
      env: a.env,
    },
    verificar: (r) =>
      exigirSucesso(r, (d) => {
        const pessoa = objeto(lista(d.itens).find((i) => objeto(i)?.nome === nome))
        if (pessoa?.cpf !== e.cpfMascarado) return falhou(NAO_ACHOU)
        if (pessoa.cupons !== 1) return falhou(`cupons ${JSON.stringify(pessoa.cupons ?? null)}, esperado 1`)
        return certo(`${String(lista(d.itens).length)} na busca; o participante de teste com o CPF mascarado e 1 cupom`)
      }),
    guardar: (d) => ({
      participante_id: texto(objeto(lista(d.itens).find((i) => objeto(i)?.nome === nome))?.id) ?? '',
    }),
    proibidos: daPlanilha(e),
  }
}

const temMotivoInterno = (valor: unknown) => objeto(valor)?.codigo === CONTRATO_DA_CLI_4.motivoInterno

/** A pessoa: o cupom recusado com o motivo interno, sem reavaliação. */
function passoPessoa(a: Ator, e: EntradasDoRoteiro): DefinicaoDoPasso {
  return {
    comando: 'participantes ver',
    chamada: (m) => ({
      args: json(CONTRATO_DA_CLI_4.comandos.pessoa, '--id', lido(m, 'participante_id')),
      env: a.env,
    }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        const protocolo = lido(m, 'protocolo')
        const pessoa = objeto(d.participante)
        if (pessoa === null || pessoa.id !== m.participante_id) {
          return falhou('a pessoa aberta não é o participante de teste')
        }
        if (pessoa.cpf !== e.cpfMascarado) return falhou('o CPF da pessoa não saiu mascarado como o contrato')
        const cupom = objeto(lista(objeto(d.cupons)?.itens).find((i) => objeto(i)?.protocolo === protocolo))
        if (cupom === null) return falhou(`${protocolo} não está nos cupons da pessoa`)
        if (cupom.status !== 'reprovado') {
          return falhou(`${protocolo} com status ${status(cupom)} na pessoa, esperado reprovado`)
        }
        if (!temMotivoInterno(cupom.motivo_interno)) {
          return falhou(`${protocolo} sem o motivo interno "${CONTRATO_DA_CLI_4.motivoInterno}" na pessoa`)
        }
        return certo(`a pessoa com ${protocolo} recusado e o motivo interno (abertura auditada no banco)`)
      }),
    proibidos: daPlanilha(e),
  }
}

/** O cupom da equipe: os dois motivos, quem recusou, o histórico com o motivo interno, a foto e o "Reavaliar". */
function passoCupomDaEquipe(a: Ator, e: EntradasDoRoteiro): DefinicaoDoPasso {
  return {
    comando: 'participantes cupom',
    chamada: (m) => ({
      args: json(CONTRATO_DA_CLI_4.comandos.cupomDaEquipe, '--protocolo', lido(m, 'protocolo')),
      env: a.env,
    }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        if (d.id !== m.id || d.status !== 'reprovado') return falhou(`status ${status(d)}, esperado reprovado`)
        if (!temMotivoInterno(d.motivo_interno)) {
          return falhou(`sem o motivo interno "${CONTRATO_DA_CLI_4.motivoInterno}" no cupom`)
        }
        if (d.motivo_recusa !== TEXTO_DA_RECUSA) return falhou('o motivo que o participante vê não é o genérico')
        if (objeto(d.participante)?.cpf !== e.cpfMascarado) {
          return falhou('o CPF do participante não saiu mascarado como o contrato')
        }
        if (objeto(d.decidido_por)?.nome !== nomeDoMembroDeTeste('auditor')) {
          return falhou('a recusa não aparece como do auditor de teste')
        }
        const historico = lista(d.historico).map(objeto)
        const interno = historico.find((h) => h?.acao === 'cupom_motivo_interno')
        if (interno === undefined || objeto(interno?.dados)?.motivo !== CONTRATO_DA_CLI_4.motivoInterno) {
          return falhou('o histórico não tem o motivo interno da recusa')
        }
        if (d.pode_reavaliar !== true) return falhou('o cupom recusado não pode ser reavaliado')
        const fotos = lista(d.fotos).map((f) => texto(objeto(f)?.foto_id))
        if (!fotos.includes(texto(m.foto_1))) return falhou('o cupom não traz a foto enviada')
        return certo(
          `${lido(m, 'protocolo')} recusado: o genérico para o participante, "${TEXTO_DO_MOTIVO_INTERNO}" para a ` +
            `equipe; ${String(historico.length)} eventos no histórico; "Reavaliar" disponível`,
        )
      }),
    guardar: (d) => ({ foto_planilha: texto(objeto(lista(d.fotos)[0])?.foto_id) ?? '' }),
    proibidos: daPlanilha(e),
  }
}

/**
 * A foto pela planilha: a gestão a vê antes de reavaliar (a reavaliação exige a foto vista por quem reavalia, em 30
 * min); a logística, como SAC (S-25).
 */
function passoFotoDaPlanilha(
  ator: Ator,
  e: EntradasDoRoteiro,
  quem: 'pela gestão' | 'pela logística',
  foto: 'foto_planilha' | 'foto_logistica',
): DefinicaoDoPasso {
  return {
    comando: 'participantes foto',
    chamada: (m) => ({
      args: json(
        CONTRATO_DA_CLI_4.comandos.fotoDaEquipe,
        ...['--protocolo', lido(m, 'protocolo'), '--foto', lido(m, foto)],
      ),
      env: ator.env,
    }),
    verificar: (r) =>
      exigirSucesso(r, (d) =>
        d.vista === true
          ? certo(`foto vista ${quem} (URL de 60 s não impressa)`)
          : falhou('a foto não veio como vista'),
      ),
    proibidos: daPlanilha(e),
  }
}

/**
 * S-25: a logística (o SAC) abre o cupom pela planilha como o auditor: depois da reavaliação, o aprovado com o motivo
 * interno de antes, os sinais, o risco e a foto; o "Reavaliar" não aparece (o cupom já não está recusado).
 */
function passoCupomDaLogistica(l: Ator, e: EntradasDoRoteiro): DefinicaoDoPasso {
  return {
    comando: 'participantes cupom',
    chamada: (m) => ({
      args: json(CONTRATO_DA_CLI_4.comandos.cupomDaEquipe, '--protocolo', lido(m, 'protocolo')),
      env: l.env,
    }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        if (d.id !== m.id || d.status !== 'aprovado') return falhou(`status ${status(d)}, esperado aprovado`)
        const antes = objeto(objeto(d.reavaliacao)?.motivo_interno_antes)
        if (antes?.codigo !== CONTRATO_DA_CLI_4.motivoInterno) {
          return falhou('a logística não vê o motivo interno de antes da reavaliação')
        }
        if (!Array.isArray(d.sinais) || typeof d.risco !== 'number') {
          return falhou('a logística não vê os sinais e o risco (decisão 3 da S-25)')
        }
        const fotos = lista(d.fotos).map((f) => texto(objeto(f)?.foto_id))
        if (!fotos.includes(texto(m.foto_1))) return falhou('a logística não vê a foto enviada')
        if (d.pode_reavaliar !== false) return falhou('o cupom aprovado ainda oferece "Reavaliar"')
        return certo(
          `${lido(m, 'protocolo')} aberto pela logística (SAC): aprovado na reavaliação, com o motivo interno de ` +
            `antes "${TEXTO_DO_MOTIVO_INTERNO}", ${String(d.sinais.length)} sinais, o risco e a foto`,
        )
      }),
    guardar: (d) => ({ foto_logistica: texto(objeto(lista(d.fotos)[0])?.foto_id) ?? '' }),
    proibidos: daPlanilha(e),
  }
}

function passoReavaliar(g: Ator, e: EntradasDoRoteiro): DefinicaoDoPasso {
  return {
    comando: 'participantes reavaliar',
    chamada: (m) => ({
      args: json(
        CONTRATO_DA_CLI_4.comandos.reavaliar,
        ...['--protocolo', lido(m, 'protocolo'), '--decisao', 'aprovar', '--pagina', 'confere'],
        ...['--justificativa', CONTRATO_DA_CLI_4.justificativa],
      ),
      env: g.env,
    }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        if (d.id !== m.id || d.status !== 'aprovado') return falhou(`status ${status(d)}, esperado aprovado`)
        if (d.pontos_creditados !== m.pontos || d.pontos_aprovados !== m.pontos) {
          return falhou(
            `pontos_creditados ${JSON.stringify(d.pontos_creditados ?? null)}, esperado ${String(m.pontos)}`,
          )
        }
        if (d.corrigido !== false) return falhou('a reavaliação "aprovar" voltou como corrigida')
        return certo(
          `${lido(m, 'protocolo')} aprovado pela gestão na reavaliação: ${String(m.pontos)} pontos creditados`,
        )
      }),
    proibidos: daPlanilha(e),
  }
}

/**
 * S-26: a gestão corrige os pontos do cupom reavaliado para mais (a foto vista na reavaliação vale por 30 minutos); o
 * lançamento é a diferença e o participante passa a ter os pontos corrigidos (guardados para a tela e a cartela).
 */
function passoCorrigirPontos(g: Ator, e: EntradasDoRoteiro): DefinicaoDoPasso {
  const { itensCorrigidos, pontosCorrigidos, justificativaDaCorrecao } = CONTRATO_DA_CLI_4
  return {
    comando: 'participantes corrigir-pontos',
    chamada: (m) => ({
      args: json(
        CONTRATO_DA_CLI_4.comandos.corrigirPontos,
        ...['--protocolo', lido(m, 'protocolo'), '--itens', itensCorrigidos],
        ...['--justificativa', justificativaDaCorrecao],
      ),
      env: g.env,
    }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        if (d.id !== m.id || d.status !== 'aprovado') return falhou(`status ${status(d)}, esperado aprovado`)
        const antes = Number(m.pontos)
        if (d.direcao !== 'mais' || d.pontos_antes !== antes || d.pontos_depois !== pontosCorrigidos) {
          return falhou(
            `correção ${JSON.stringify(d.direcao ?? null)} de ${JSON.stringify(d.pontos_antes ?? null)} para ` +
              `${JSON.stringify(d.pontos_depois ?? null)}; esperada para mais, de ${String(antes)} para ` +
              String(pontosCorrigidos),
          )
        }
        if (d.lancamento !== pontosCorrigidos - antes) {
          return falhou(
            `lançamento ${JSON.stringify(d.lancamento ?? null)}, esperado ${String(pontosCorrigidos - antes)}`,
          )
        }
        return certo(
          `${lido(m, 'protocolo')} corrigido pela gestão para mais: ${String(antes)} → ${String(pontosCorrigidos)} ` +
            `pontos (+${String(pontosCorrigidos - antes)})`,
        )
      }),
    guardar: () => ({ pontos: pontosCorrigidos }),
    proibidos: daPlanilha(e),
  }
}

/**
 * O participante vê o cupom aprovado, com os pontos corrigidos pela gestão (S-26) e a correção da equipe, sem o motivo
 * e sem nada da equipe (nem quem corrigiu, nem a justificativa).
 */
function passoCupomAprovado(p: Ator, proibidos: readonly Proibido[]): DefinicaoDoPasso {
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
        if (d.protocolo !== protocolo || d.status !== 'aprovado' || inteiro(d.pontos_creditados) !== m.pontos) {
          return falhou(
            `${protocolo}: status ${status(d)} e pontos_creditados ${JSON.stringify(d.pontos_creditados ?? null)}; ` +
              `esperado aprovado com ${String(m.pontos)}`,
          )
        }
        if (d.motivo !== null && d.motivo !== undefined) return falhou('o aprovado ainda traz o motivo da recusa')
        const correcao = objeto(d.correcao_equipe)
        if (correcao?.pontos_depois !== m.pontos || lista(correcao.itens).length === 0) {
          return falhou('a tela do cupom não mostra a correção da equipe com os pontos corrigidos')
        }
        if (Object.hasOwn(correcao, 'por') || Object.hasOwn(correcao, 'justificativa')) {
          return falhou('a correção na tela do participante traz quem corrigiu ou a justificativa')
        }
        return certo(
          `${protocolo} aprovado na tela do cupom, com ${String(m.pontos)} pontos creditados e a correção da equipe ` +
            `(${String(correcao.pontos_antes)} → ${String(correcao.pontos_depois)})`,
        )
      }),
    proibidos,
  }
}

export function passosDoRoteiro4(e: EntradasDoRoteiro): DefinicaoDoPasso[] {
  const p = e.participante
  const { auditor: a, gestao: g, logistica: l } = e.equipe
  if (a === undefined || g === undefined || l === undefined) {
    throw new Error('o Roteiro 4 precisa do auditor, da gestão e da logística de teste')
  }
  const proibidos = doAuditor(e)
  const doDono = doParticipante(a, g)
  return [
    passoContaCriar(p, nomeDoParticipante4(e.execucao), e.turnstile, celularDoParticipante4(e.execucao)),
    passoContaConfirmar(p, 'Persona'),
    passoChecarChave(p, e.chave),
    passoUrl(p, e.fotos[0] ?? '', e.turnstile, 'foto_1'),
    passoProcessar(p, 'foto_1'),
    passoEnviar(p, e.chave, CONTRATO_DA_CLI_4.itens, 'foto_1'),
    ...passosDeEntrada(a, e.turnstile),
    passoAbrir(a, CONTRATO_DA_CLI_4.motivoDoAbrir, CUPOM_ENVIADO, proibidos),
    passoVer(a, e, CUPOM_ENVIADO, 'foto_1', proibidos),
    passoFotoDaModeracao(a, CUPOM_ENVIADO, proibidos),
    passoReprovar(a, proibidos),
    passoAvisoDaRecusa(p, doDono),
    passoCupomRecusado(p, doDono),
    passoHistorico(p, doDono),
    passoPlanilha(a, e),
    passoPlanilhaPorCelular(a, e),
    passoPessoa(a, e),
    passoCupomDaEquipe(a, e),
    ...passosDeEntrada(g, e.turnstile),
    passoFotoDaPlanilha(g, e, 'pela gestão', 'foto_planilha'),
    passoReavaliar(g, e),
    passoCorrigirPontos(g, e),
    ...passosDeEntrada(l, e.turnstile),
    passoCupomDaLogistica(l, e),
    passoFotoDaPlanilha(l, e, 'pela logística', 'foto_logistica'),
    passoCupomAprovado(p, doDono),
    passoCartela(p, (m) => Number(m.pontos)),
    passoSair(p),
  ]
}

export const ROTEIRO_4: DefinicaoDoRoteiro = {
  numero: 4,
  titulo: 'Reprovação, reavaliação e correção dos pontos',
  equipe: [
    { rotulo: 'auditor', papel: 'auditor' },
    { rotulo: 'gestao', papel: 'gestao' },
    // S-25: a logística consulta o cupom pela planilha (é o SAC).
    { rotulo: 'logistica', papel: 'logistica' },
  ],
  fotos: 1,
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
