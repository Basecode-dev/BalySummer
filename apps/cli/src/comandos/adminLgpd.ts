/**
 * `pnpm cli admin lgpd <ação>` (frente A; S-10, P-298): o atendimento LGPD da gestão pela CLI, com os mesmos serviços
 * do painel. A gestão nunca vê os dados do titular (nem nome, CPF, e-mail ou `user_id`): só protocolos, situações,
 * prazos e contagens. Na CLI não há transporte de e-mail: a exclusão segue sem o e-mail ao titular
 * (`email_enviado: false`); os e-mails de liberar e responder vão pela fila do banco.
 *
 * - `listar [--cursor <c>] [--limite <n>]`: os pedidos e os totais (pendentes, vencendo em até 3 dias, vencidos);
 * - `ver --protocolo <LGPD-…>`: o pedido e o que trava a exclusão (cupons na fila, brindes, acesso pendente);
 * - `liberar --protocolo <LGPD-…>`: o titular baixa a cópia no site por 7 dias;
 * - `excluir --protocolo <LGPD-…> --confirmar`: apaga os dados pessoais e encerra o login (repetir conclui o que faltou);
 * - `responder --protocolo <LGPD-…> --motivo analise_de_fraude|obrigacao_legal`: responde a exclusão sem atender.
 */
import { parseArgs } from 'node:util'
import { admin } from '@baly/core/admin'
import type { SaidaLgpdExcluir, SaidaLgpdListar, SaidaLgpdVer } from '@baly/core/admin'
import { TEXTOS_DOS_MOTIVOS_LGPD } from '@baly/core/conta'
import type { MotivoDaRespostaLgpd } from '@baly/core/conta'
import type { Comando } from '../comando.ts'
import { ErroDeUso } from '../saida.ts'
import { sessaoDaPersona, ambienteDaEquipe } from './adminCli.ts'
import { exigirOpcao, imprimirResultado, OPCOES_COMUNS } from './contaCli.ts'

const ACOES = ['listar', 'ver', 'liberar', 'excluir', 'responder'] as const
type Acao = (typeof ACOES)[number]

const DIA = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short' })
const DIA_E_HORA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  dateStyle: 'short',
  timeStyle: 'short',
})

const dia = (iso: string) => DIA.format(new Date(iso))
const diaEHora = (iso: string) => DIA_E_HORA.format(new Date(iso))

const TIPO = { acesso: 'acesso', exclusao: 'exclusão' } as const
const SITUACAO = { pendente: 'pendente', executado: 'atendido', respondido: 'respondido' } as const
const PRAZO = { em_dia: 'em dia', vencendo: 'vence em até 3 dias', vencido: 'vencido' } as const

export function textoDoMotivo(motivo: MotivoDaRespostaLgpd | null): string {
  return motivo === null ? '' : TEXTOS_DOS_MOTIVOS_LGPD[motivo]
}

/** Um pedido da lista ou do detalhe (`a_concluir` só vem na lista; o detalhe diz o mesmo pelo fim do login). */
type Pedido = Omit<SaidaLgpdListar['itens'][number], 'a_concluir'> & { readonly a_concluir?: boolean }

function linhaDoPedido(p: Pedido): string {
  const prazo = p.prazo_situacao === null ? '' : ` (${PRAZO[p.prazo_situacao]})`
  // Exclusão feita com o acesso ainda aberto (o Auth falhou): o `excluir` de novo conclui.
  const situacao = p.a_concluir === true ? `${SITUACAO[p.status]} · acesso não encerrado` : SITUACAO[p.status]
  return `${p.protocolo} · ${TIPO[p.tipo]} · ${situacao} · aberto em ${dia(p.em)} · prazo ${dia(p.prazo_ate)}${prazo}`
}

/** `admin lgpd listar`: os totais primeiro (o contador do menu: pendentes e acessos a encerrar) e um pedido por linha. */
export function textoDaListaLgpd(d: SaidaLgpdListar): string {
  const aConcluir = d.a_concluir > 0 ? ` · com o acesso a encerrar: ${String(d.a_concluir)}` : ''
  return [
    `Pendentes: ${String(d.pendentes)} · vencendo em até 3 dias: ${String(d.vencendo)} · vencidos: ${String(d.vencidos)}${aConcluir}`,
    ...d.itens.map(linhaDoPedido),
    d.itens.length === 0 ? 'Nenhum pedido.' : '',
    d.proximo_cursor === null ? '' : `Mais: --cursor ${d.proximo_cursor}`,
  ]
    .filter((linha) => linha !== '')
    .join('\n')
}

/** `admin lgpd ver`: o pedido, o que trava a exclusão e o que dá para fazer agora (só protocolos e contagens). */
export function textoDoPedidoLgpd(d: SaidaLgpdVer): string {
  const linhas = [linhaDoPedido(d), `Conta do titular: ${d.conta}`]
  if (d.executado_em !== null) {
    const quem = d.executado_por_nome === null ? '' : ` por ${d.executado_por_nome}`
    linhas.push(`${d.status === 'respondido' ? 'Respondido' : 'Atendido'} em ${diaEHora(d.executado_em)}${quem}`)
  }
  if (d.disponivel_ate !== null) {
    const baixado = d.baixado_em === null ? 'ainda não baixada' : `baixada em ${diaEHora(d.baixado_em)}`
    linhas.push(`Cópia disponível até ${diaEHora(d.disponivel_ate)} (${baixado})`)
  }
  if (d.resposta_motivo !== null) linhas.push(`Resposta: ${textoDoMotivo(d.resposta_motivo)}`)
  if (d.tipo === 'exclusao' && d.status === 'executado') {
    linhas.push(
      d.login_encerrado_em === null
        ? 'Login ainda não encerrado: rode o excluir de novo para concluir.'
        : `Login encerrado em ${diaEHora(d.login_encerrado_em)}`,
    )
  }
  if (d.tipo === 'exclusao' && d.status === 'pendente') {
    if (d.acesso_pendente !== null) linhas.push(`Acesso pendente do titular: ${d.acesso_pendente} (libere antes)`)
    if (d.cupons_na_fila_total > 0) {
      const mais = d.cupons_na_fila_total > d.cupons_na_fila.length ? ' …' : ''
      linhas.push(
        `Cupons na fila (${String(d.cupons_na_fila_total)}): ${d.cupons_na_fila.join(', ')}${mais} (decida antes)`,
      )
    }
    if (d.brindes_a_caminho.length > 0) {
      linhas.push(`Brindes a caminho: ${d.brindes_a_caminho.join(', ')} (espere a entrega)`)
    }
    if (d.brindes_a_cancelar.length > 0) {
      const lista = d.brindes_a_cancelar.map((b) => `${b.protocolo} (${b.status})`).join(', ')
      linhas.push(`A exclusão cancela: ${lista}`)
    }
  }
  if (d.brindes_entregues > 0) linhas.push(`Brindes entregues: ${String(d.brindes_entregues)}`)
  const acoes = [
    d.acoes.liberar ? 'liberar' : '',
    d.acoes.excluir ? 'excluir --confirmar' : '',
    d.acoes.concluir_exclusao ? 'excluir --confirmar (concluir)' : '',
    d.acoes.responder ? 'responder --motivo analise_de_fraude|obrigacao_legal' : '',
  ].filter((acao) => acao !== '')
  linhas.push(`Ações: ${acoes.length === 0 ? 'nenhuma' : acoes.join(' · ')}`)
  return linhas.join('\n')
}

/**
 * `admin lgpd excluir`: o resultado. E-mail `false` = tentado e não saiu (ou sem transporte, como na CLI); `null` = nem
 * tentado, porque o acesso já estava encerrado (repetir depois de concluído).
 */
export function textoDaExclusaoLgpd(d: SaidaLgpdExcluir): string {
  return [
    d.repetido ? `Exclusão de ${d.protocolo} concluída (já executada antes).` : `Dados excluídos: ${d.protocolo}.`,
    `Brindes cancelados: ${String(d.cancelados)} · login encerrado · e-mail ao titular: ${emailDaExclusao(d.email_enviado)}`,
  ].join('\n')
}

function emailDaExclusao(enviado: boolean | null): string {
  if (enviado === null) return 'não tentado (o acesso já estava encerrado)'
  return enviado ? 'enviado' : 'não enviado'
}

function ehAcao(valor: string | undefined): valor is Acao {
  return ACOES.some((a) => a === valor)
}

function acaoDe(positionals: readonly string[]): Acao {
  const acao = positionals[0]
  if (positionals.length !== 1 || !ehAcao(acao)) throw new ErroDeUso(`Use admin lgpd ${ACOES.join('|')}.`)
  return acao
}

export const lgpd: Comando = {
  uso: 'admin lgpd listar|ver|liberar|excluir|responder [--protocolo <LGPD-…>] [--confirmar] [--motivo <m>]',
  resumo: 'Atendimento LGPD (S-10, gestão): listar, ver, liberar a cópia, excluir e responder; sem dado pessoal',
  async executar({ args }) {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: {
        ...OPCOES_COMUNS,
        cursor: { type: 'string' },
        limite: { type: 'string' },
        protocolo: { type: 'string' },
        motivo: { type: 'string' },
        confirmar: { type: 'boolean', default: false },
      },
    })
    const acao = acaoDe(positionals)
    // As conferências de uso vêm antes de qualquer sessão ou ambiente: nada é chamado sem elas.
    const protocolo = acao === 'listar' ? '' : exigirOpcao(values.protocolo, '--protocolo')
    if (acao === 'excluir' && !values.confirmar) {
      throw new ErroDeUso('A exclusão apaga os dados pessoais e encerra o login do titular: confirme com --confirmar.')
    }
    const motivo = acao === 'responder' ? exigirOpcao(values.motivo, '--motivo') : ''

    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const chamada = (entrada: unknown) => ({ entrada, token, ctx })

    if (acao === 'listar') {
      const r = await admin.lgpdListar(
        amb.deps,
        chamada({
          ...(values.cursor === undefined ? {} : { cursor: values.cursor }),
          ...(values.limite === undefined ? {} : { limite: Number(values.limite) }),
        }),
      )
      return imprimirResultado(r, values.json, textoDaListaLgpd)
    }
    if (acao === 'ver') {
      return imprimirResultado(await admin.lgpdVer(amb.deps, chamada({ protocolo })), values.json, textoDoPedidoLgpd)
    }
    if (acao === 'liberar') {
      const r = await admin.lgpdLiberar(amb.deps, chamada({ protocolo }))
      return imprimirResultado(
        r,
        values.json,
        (d) =>
          `Cópia liberada: ${d.protocolo}. O titular baixa no site até ${diaEHora(d.disponivel_ate)}.` +
          (d.repetido ? ' (Já estava liberada: nada mudou.)' : ' Aviso no sino e e-mail na fila, só com o protocolo.'),
      )
    }
    if (acao === 'excluir') {
      const r = await admin.lgpdExcluir(amb.deps, chamada({ protocolo }))
      return imprimirResultado(r, values.json, textoDaExclusaoLgpd)
    }
    const r = await admin.lgpdResponder(amb.deps, chamada({ protocolo, motivo }))
    return imprimirResultado(
      r,
      values.json,
      (d) => `Pedido ${d.protocolo} respondido: ${textoDoMotivo(d.motivo)} Aviso no sino e e-mail na fila.`,
    )
  },
}
