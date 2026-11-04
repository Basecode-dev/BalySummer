/**
 * Roteiro do painel (S-08: S08-01, S08-02 e S08-03), pela própria CLI, em caixa-preta:
 *
 * 1. participante envia um cupom e o auditor de teste o aprova (o registro `cupom_aprovado` na auditoria);
 * 2. leitura de teste: `admin painel` (só agregados) → `auditoria listar --de hoje` (autor abreviado e papel,
 *    `cupom_aprovado` com o protocolo) → o dia anterior sem registro de hoje → o cursor sem repetir;
 * 3. gestão A: `admin config listar` → `definir` de um parâmetro "só por migração" (recusado) → `definir` de
 *    `captcha_ativo` com **o mesmo valor** (nada muda no dev; o registro e o alerta nascem) → o alerta pendente →
 *    `alerta visto` do próprio alerta (`alerta_proprio`); a leitura também não marca (`sem_permissao`);
 * 4. gestão B: `alerta visto` (marca) → o alerta sai dos pendentes e aparece visto por ela.
 *
 * Personas e equipe de teste novas a cada execução (motor comum dos roteiros 3 e 4).
 */
import type { AlvoDaApi } from '../ataques/alvo.ts'
import type { FonteDeEquipeComPapel } from './equipe.ts'
import { nomeDoMembroDeTeste } from './equipe.ts'
import type { ExecutorDaCli } from './executor.ts'
import type { FonteDeContas } from './limpeza.ts'
import { exigirRecusa, exigirSucesso } from './passos.ts'
import type { DefinicaoDoPasso, Objeto, Proibido } from './passos.ts'
import type { ArquivosDoRoteiro } from './roteiro2.ts'
import {
  certo,
  CUPOM_ENVIADO,
  falhou,
  formatarResultado,
  inteiro,
  inteiroPositivo,
  json,
  lido,
  lista,
  objeto,
  passoAbrir,
  passoAprovar,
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

export const NOME_DO_PARTICIPANTE_PAINEL = 'Persona Roteiro Painel'

/** O nome de teste abreviado como o serviço o devolve ("[teste] Auditor do roteiro" → "[teste] R."). */
const AUTOR_DE_TESTE = '[teste] R.'

/** 2 Tradicional 473 ml + 1 Limão Sem Açúcar 473 ml (Anexo I): 9 pontos. */
const ITENS = ['trad_473=2', 'limao_sa_473=1'] as const

/** O que a auditoria pode mostrar do participante: nada (S08-01, S08-02). */
function semParticipante(e: EntradasDoRoteiro): Proibido[] {
  return [
    { nome: 'a chave inteira', valor: e.chave },
    { nome: 'o e-mail do participante', valor: e.participante.persona.email },
    { nome: 'o nome completo do participante', valor: NOME_DO_PARTICIPANTE_PAINEL },
  ]
}

const itensDe = (d: Objeto): Objeto[] =>
  lista(d.itens).flatMap((i) => {
    const item = objeto(i)
    return item === null ? [] : [item]
  })

function autorDe(item: Objeto): string {
  const autor = item.autor
  if (autor === 'sistema') return 'sistema'
  const a = objeto(autor)
  return `${texto(a?.nome) ?? '?'} (${texto(a?.papel) ?? '?'})`
}

function ontemEmSaoPaulo(agora: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(
    new Date(agora.getTime() - 86_400_000),
  )
}

/** 00:00 de hoje em São Paulo (UTC−3, sem horário de verão desde 2019), em UTC. */
function inicioDeHojeEmSaoPaulo(agora: Date = new Date()): number {
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(agora)
  return Date.parse(`${hoje}T03:00:00.000Z`)
}

/** Contagem do painel: inteiro ≥ 0 (o retrato pode ser de antes das personas desta execução, com total 0). */
const contagem = (valor: unknown): boolean => {
  const n = inteiro(valor)
  return n !== null && n >= 0
}

/**
 * O retrato tem no máximo 60 s (o `pg_cron` refaz a cada minuto e a função refaz o vencido): aceito até 2 min de
 * idade, mais 30 s de folga para o relógio desta máquina (atrasado ~18 s em relação ao servidor), nos dois sentidos.
 */
const IDADE_MAXIMA_DO_RETRATO_MS = 120_000
const FOLGA_DO_RELOGIO_MS = 30_000

export function problemaDoPainel(d: Objeto, agora: number = Date.now()): string | null {
  const participantes = objeto(d.participantes)
  const cupons = objeto(d.cupons)
  const pontos = objeto(d.pontos)
  const resgates = objeto(d.resgates)
  if (!contagem(participantes?.total) || !contagem(participantes?.hoje)) return 'participantes fora do contrato D1'
  if (!['na_fila', 'aprovados_hoje', 'reprovados_hoje'].every((k) => contagem(cupons?.[k]))) {
    return 'cupons fora do contrato D1'
  }
  if (!contagem(pontos?.emitidos)) return 'pontos fora do contrato D1'
  if (
    !['solicitado', 'aprovado', 'separado', 'enviado', 'entregue', 'cancelado'].every((k) => contagem(resgates?.[k]))
  ) {
    return 'resgates fora do contrato D1'
  }
  if (!Array.isArray(d.estoque_baixo) || !contagem(d.alertas_nao_vistos)) {
    return 'estoque_baixo ou alertas_nao_vistos fora do contrato'
  }
  const atualizado = Date.parse(texto(d.atualizado_em) ?? '')
  if (Number.isNaN(atualizado)) return 'atualizado_em não é uma data'
  if (
    atualizado < agora - IDADE_MAXIMA_DO_RETRATO_MS - FOLGA_DO_RELOGIO_MS ||
    atualizado > agora + FOLGA_DO_RELOGIO_MS
  ) {
    return `retrato de ${texto(d.atualizado_em) ?? '?'}: fora da janela de 2 min`
  }
  return null
}

function passoPainel(l: Ator, proibidos: readonly Proibido[]): DefinicaoDoPasso {
  return {
    comando: 'admin painel',
    chamada: { args: json(['admin', 'painel']), env: l.env },
    verificar: (r) =>
      exigirSucesso(r, (d) => {
        const problema = problemaDoPainel(d)
        if (problema !== null) return falhou(problema)
        return certo(
          `instantâneo de ${texto(d.atualizado_em) ?? '?'}: ${String(objeto(d.participantes)?.total)} participantes, ` +
            `${String(objeto(d.cupons)?.na_fila)} na fila, ${String(d.alertas_nao_vistos)} alertas não vistos (só agregados)`,
        )
      }),
    proibidos,
  }
}

function passoAuditoriaDeHoje(l: Ator, proibidos: readonly Proibido[]): DefinicaoDoPasso {
  return {
    comando: 'auditoria listar',
    chamada: { args: json(['auditoria', 'listar'], '--de', 'hoje', '--limite', '200'), env: l.env },
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        const aprovado = itensDe(d).find((i) => i.acao === 'cupom_aprovado' && i.alvo === m.protocolo)
        if (aprovado === undefined)
          return falhou(`cupom_aprovado de ${lido(m, 'protocolo')} não está na auditoria de hoje`)
        if (autorDe(aprovado) !== `${AUTOR_DE_TESTE} (auditor)`) {
          return falhou(`autor ${autorDe(aprovado)}, esperado ${AUTOR_DE_TESTE} (auditor)`)
        }
        return certo(`${AUTOR_DE_TESTE} (auditor) · cupom_aprovado · ${lido(m, 'protocolo')}`)
      }),
    proibidos,
  }
}

function passoDiaAnterior(l: Ator): DefinicaoDoPasso {
  const ontem = ontemEmSaoPaulo()
  return {
    comando: 'auditoria listar',
    chamada: { args: json(['auditoria', 'listar'], '--de', ontem, '--ate', ontem, '--limite', '200'), env: l.env },
    verificar: (r) =>
      exigirSucesso(r, (d) => {
        const hoje = inicioDeHojeEmSaoPaulo()
        const deHoje = itensDe(d).filter((i) => Date.parse(texto(i.em) ?? '') >= hoje)
        return deHoje.length === 0
          ? certo(`dia anterior: ${String(itensDe(d).length)} registros, nenhum de hoje`)
          : falhou(`${String(deHoje.length)} registros de hoje no filtro do dia anterior`)
      }),
  }
}

function passosDoCursor(l: Ator): DefinicaoDoPasso[] {
  return [
    {
      comando: 'auditoria listar',
      chamada: { args: json(['auditoria', 'listar'], '--de', 'hoje', '--limite', '2'), env: l.env },
      verificar: (r) =>
        exigirSucesso(r, (d) =>
          itensDe(d).length === 2 && texto(d.proximo_cursor) !== null
            ? certo('página 1 com 2 registros e cursor para a seguinte')
            : falhou('a página 1 não veio com 2 registros e cursor'),
        ),
      guardar: (d) => ({
        cursor: texto(d.proximo_cursor) ?? '',
        pagina1: itensDe(d)
          .map((i) => String(i.id))
          .join(','),
      }),
    },
    {
      comando: 'auditoria listar',
      chamada: (m) => ({
        args: json(['auditoria', 'listar'], '--de', 'hoje', '--limite', '2', '--cursor', lido(m, 'cursor')),
        env: l.env,
      }),
      verificar: (r, m) =>
        exigirSucesso(r, (d) => {
          const anteriores = lido(m, 'pagina1').split(',').map(Number)
          const ids = itensDe(d).map((i) => Number(i.id))
          const menor = Math.min(...anteriores)
          if (ids.length === 0) return falhou('a página 2 veio vazia')
          if (ids.some((id) => anteriores.includes(id))) return falhou('a página 2 repetiu registros da página 1')
          if (ids.some((id) => id >= menor)) return falhou('a página 2 não continua depois da página 1')
          return certo('página 2 continua a 1, sem repetir')
        }),
    },
  ]
}

function passoConfigListar(g: Ator): DefinicaoDoPasso {
  return {
    comando: 'admin config',
    chamada: { args: json(['admin', 'config', 'listar']), env: g.env },
    verificar: (r) =>
      exigirSucesso(r, (d) => {
        const captcha = itensDe(d).find((p) => p.chave === 'captcha_ativo')
        if (captcha === undefined || typeof captcha.valor !== 'boolean')
          return falhou('captcha_ativo ausente ou não booleano')
        if (captcha.so_migracao !== false) return falhou('captcha_ativo devia mudar pelo painel')
        const soMigracao = itensDe(d).find((p) => p.chave === 'max_cupons_dia')
        if (soMigracao?.so_migracao !== true) return falhou('max_cupons_dia devia ser só por migração')
        return certo(`${String(itensDe(d).length)} parâmetros; captcha_ativo muda pelo painel, max_cupons_dia não`)
      }),
    guardar: (d) => ({ captcha: String(itensDe(d).find((p) => p.chave === 'captcha_ativo')?.valor) }),
  }
}

function passoConfigSoMigracao(g: Ator): DefinicaoDoPasso {
  return {
    comando: 'admin config',
    chamada: { args: json(['admin', 'config', 'definir'], '--chave', 'max_cupons_dia', '--valor', '50'), env: g.env },
    verificar: (r) => exigirRecusa(r, ['parametro_so_migracao']),
  }
}

/** O mesmo valor de antes: nada muda no dev, mas a mudança vai para a auditoria com alerta (S-08). */
function passoConfigMesmoValor(g: Ator): DefinicaoDoPasso {
  return {
    comando: 'admin config',
    chamada: (m) => ({
      args: json(['admin', 'config', 'definir'], '--chave', 'captcha_ativo', '--valor', lido(m, 'captcha')),
      env: g.env,
    }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) =>
        String(d.antes) === lido(m, 'captcha') && String(d.depois) === lido(m, 'captcha')
          ? certo(`captcha_ativo: ${lido(m, 'captcha')} → ${lido(m, 'captcha')} (mesmo valor; registrado com alerta)`)
          : falhou('antes e depois não são o valor lido'),
      ),
  }
}

function passoAlertaPendente(g: Ator, papelDoAutor: string): DefinicaoDoPasso {
  return {
    comando: 'auditoria listar',
    chamada: {
      args: json(['auditoria', 'listar'], '--alertas', '--pendentes', '--de', 'hoje', '--limite', '50'),
      env: g.env,
    },
    verificar: (r) =>
      exigirSucesso(r, (d) => {
        const alerta = itensDe(d).find((i) => i.acao === 'configuracao_alterada' && i.alvo === 'captcha_ativo')
        if (alerta === undefined) return falhou('o alerta configuracao_alterada não está entre os pendentes')
        if (alerta.alerta !== true || alerta.visto !== null) return falhou('o alerta não veio pendente')
        if (autorDe(alerta) !== `${AUTOR_DE_TESTE} (${papelDoAutor})`) return falhou(`autor ${autorDe(alerta)}`)
        return certo(`alerta #${String(alerta.id)} configuracao_alterada pendente, de ${autorDe(alerta)}`)
      }),
    guardar: (d) => ({
      alerta:
        inteiroPositivo(itensDe(d).find((i) => i.acao === 'configuracao_alterada' && i.alvo === 'captcha_ativo')?.id) ??
        0,
    }),
  }
}

function passoVistoRecusado(a: Ator, codigo: string): DefinicaoDoPasso {
  return {
    comando: 'alerta visto',
    chamada: (m) => ({ args: json(['alerta', 'visto'], '--id', lido(m, 'alerta')), env: a.env }),
    verificar: (r) => exigirRecusa(r, [codigo]),
  }
}

function passoVisto(b: Ator): DefinicaoDoPasso {
  return {
    comando: 'alerta visto',
    chamada: (m) => ({ args: json(['alerta', 'visto'], '--id', lido(m, 'alerta')), env: b.env }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) =>
        d.id === m.alerta && texto(d.visto_em) !== null
          ? certo(`alerta #${lido(m, 'alerta')} visto por outra pessoa da gestão`)
          : falhou('o alerta não voltou como visto'),
      ),
  }
}

function passoAlertaVisto(b: Ator): DefinicaoDoPasso {
  return {
    comando: 'auditoria listar',
    chamada: { args: json(['auditoria', 'listar'], '--alertas', '--de', 'hoje', '--limite', '50'), env: b.env },
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        const alerta = itensDe(d).find((i) => i.id === m.alerta)
        const visto = objeto(alerta?.visto)
        if (visto === null) return falhou('o alerta não aparece como visto')
        if (visto.por !== AUTOR_DE_TESTE) return falhou(`visto por ${JSON.stringify(visto.por ?? null)}`)
        return certo(`alerta #${lido(m, 'alerta')} visto por ${AUTOR_DE_TESTE}`)
      }),
  }
}

export function passosDoRoteiroPainel(e: EntradasDoRoteiro): DefinicaoDoPasso[] {
  const p = e.participante
  const { auditor: a, leitura: l, 'gestao-a': ga, 'gestao-b': gb } = e.equipe
  if (a === undefined || l === undefined || ga === undefined || gb === undefined) {
    throw new Error('o roteiro do painel precisa do auditor, da leitura e de duas pessoas da gestão')
  }
  const proibidos = semParticipante(e)
  return [
    passoContaCriar(p, NOME_DO_PARTICIPANTE_PAINEL, e.turnstile),
    passoContaConfirmar(p, 'Persona'),
    passoChecarChave(p, e.chave),
    passoUrl(p, e.fotos[0] ?? '', e.turnstile, 'foto_1'),
    passoProcessar(p, 'foto_1'),
    passoEnviar(p, e.chave, ITENS, 'foto_1'),
    ...passosDeEntrada(a, e.turnstile),
    passoAbrir(a, 'roteiro de aceite do painel', CUPOM_ENVIADO, proibidos),
    passoVer(a, e, CUPOM_ENVIADO, 'foto_1', proibidos),
    passoFotoDaModeracao(a, CUPOM_ENVIADO, proibidos),
    passoAprovar(a, CUPOM_ENVIADO, proibidos),
    ...passosDeEntrada(l, e.turnstile),
    passoPainel(l, proibidos),
    passoAuditoriaDeHoje(l, proibidos),
    passoDiaAnterior(l),
    ...passosDoCursor(l),
    ...passosDeEntrada(ga, e.turnstile),
    passoConfigListar(ga),
    passoConfigSoMigracao(ga),
    passoConfigMesmoValor(ga),
    passoAlertaPendente(ga, 'gestao'),
    passoVistoRecusado(ga, 'alerta_proprio'),
    passoVistoRecusado(l, 'sem_permissao'),
    ...passosDeEntrada(gb, e.turnstile),
    passoVisto(gb),
    passoAlertaVisto(gb),
    passoSair(p),
  ]
}

export const ROTEIRO_PAINEL: DefinicaoDoRoteiro = {
  numero: 'painel',
  titulo: 'Painel, auditoria e alertas (S-08)',
  equipe: [
    { rotulo: 'auditor', papel: 'auditor' },
    { rotulo: 'leitura', papel: 'leitura' },
    { rotulo: 'gestao-a', papel: 'gestao' },
    { rotulo: 'gestao-b', papel: 'gestao' },
  ],
  fotos: 1,
  passos: passosDoRoteiroPainel,
}

export interface DependenciasDoRoteiroPainel {
  readonly alvo: AlvoDaApi
  readonly executor: ExecutorDaCli
  readonly contas: FonteDeContas
  readonly equipe: FonteDeEquipeComPapel
  readonly arquivos: ArquivosDoRoteiro
}

export function rodarRoteiroPainel(deps: DependenciasDoRoteiroPainel): Promise<ResultadoDoRoteiro> {
  return rodarRoteiro(ROTEIRO_PAINEL, deps)
}

export function formatarRoteiroPainel(r: ResultadoDoRoteiro): string {
  return formatarResultado(ROTEIRO_PAINEL.titulo, r)
}

/** Para os testes: o nome que o banco grava e o que o serviço devolve. */
export const NOMES_DE_TESTE = { gravado: nomeDoMembroDeTeste('auditor'), abreviado: AUTOR_DE_TESTE } as const
