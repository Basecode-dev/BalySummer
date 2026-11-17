/**
 * `pnpm cli conferencia <ação>` (auditoria_resgates, 10/11): a conferência dos pedidos de resgate pelo auditor, com a
 * sessão da equipe (`admin entrar`, pasta `…\equipe\`). Como no `logistica ver`, o endereço, o celular e o e-mail que
 * o `conferencia ver` traz **não** saem inteiros na CLI (nem no `--json`): a tela do auditor é que os mostra.
 *
 * - `conferencia listar [--cursor c] [--limite n]` → `{itens[{id, protocolo, participante, situacao, premio, pontos,
 *   confirmado_em, prazo_postagem_ate, atrasado, abertos_da_pessoa}], proximo_cursor}`;
 * - `conferencia ver --id n` → o pedido, com endereço, celular e e-mail mascarados (S-11: `dados_atualizados_em`, a
 *   última troca do endereço ou do celular pelo titular depois da liberação; a confirmação exige abrir de novo);
 * - `conferencia confirmar --id n` → `{id, status:'aprovado'}` (vai para a logística; D30: abrir antes com o
 *   `conferencia ver`, senão `resgate_alterado`);
 * - `conferencia devolver --id n --texto "10 a 400"` → `{id, status:'disponivel'}` (o participante corrige);
 * - `conferencia cancelar --id n --motivo "10 a 200"` → `{id, status:'cancelado', pontos_devolvidos}`.
 */
import { parseArgs } from 'node:util'
import { mascararCelular, mascararEmail } from '@baly/core/cripto'
import { conferencia } from '@baly/core/resgate'
import type { SaidaConferenciaVer } from '@baly/core/resgate'
import type { Comando } from '../comando.ts'
import { ambienteDaEquipe, sessaoDaPersona } from './adminCli.ts'
import { imprimirResultado, OPCOES_COMUNS } from './contaCli.ts'
import { enderecoMascarado } from './logistica.ts'
import { numeroOuTexto } from './resgate.ts'

/** O pedido sem o endereço, o celular e o e-mail completos, com a marca de que as cifras abriram. */
export function pedidoParaImprimir(d: SaidaConferenciaVer) {
  const p = d.participante
  return {
    ...d,
    participante: {
      ...p,
      email: p.email === null ? null : mascararEmail(p.email),
      celular: p.celular === null ? null : mascararCelular(p.celular),
    },
    endereco:
      d.endereco === null
        ? null
        : { ...enderecoMascarado(d.endereco), referencia: d.endereco.referencia === null ? null : '***' },
    endereco_decifrado: d.endereco !== null,
  }
}

/** O pedido legível (já mascarado por {@link pedidoParaImprimir}). */
export function textoDoPedido(d: ReturnType<typeof pedidoParaImprimir>): string {
  const p = d.participante
  const e = d.endereco
  return [
    `${d.protocolo} · ${d.premio.nome} (${d.premio.modelo}) · faixa de ${String(d.pontos)} pontos`,
    `Participante: ${p.nome} · CPF ${p.cpf} · ${p.situacao} · ${String(p.acumulado)} pontos · ` +
      `${String(p.cupons_aprovados)} cupons aprovados · conta há ${String(p.conta_dias)} dias`,
    `Contato: ${p.email ?? 'sem e-mail'} · ${p.celular ?? 'celular não cadastrado'}`,
    e === null
      ? 'Endereço: não foi possível decifrar'
      : `Endereço: ${e.logradouro}, ${e.numero} · ${e.bairro} · ${e.cidade}/${e.uf} · CEP ${e.cep}`,
    // S-11: o titular trocou o endereço ou o celular depois da liberação para a entrega (a confirmação exige esta abertura).
    ...(d.dados_atualizados_em === null
      ? []
      : [`ATENÇÃO: o participante alterou o endereço ou o celular em ${d.dados_atualizados_em}, depois da liberação`]),
    `Mesmo endereço em outras contas: ${String(d.enderecos_outras_contas)}`,
    ...(d.prazo_postagem_ate === null
      ? []
      : [`Postagem até ${d.prazo_postagem_ate}${d.atrasado ? ' (ATRASADO)' : ''}`]),
    ...(d.outros_brindes.length === 0
      ? []
      : [`Outros brindes: ${d.outros_brindes.map((o) => `${o.protocolo} (${o.status})`).join(', ')}`]),
  ].join('\n')
}

const listar: Comando = {
  uso: 'conferencia listar [--cursor <c>] [--limite <n>]',
  resumo: 'Pedidos de resgate em conferência (auditor), do mais antigo: nome abreviado, prazo e brindes da pessoa',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, cursor: { type: 'string' }, limite: { type: 'string' } },
    })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const entrada = {
      ...(values.cursor === undefined ? {} : { cursor: values.cursor }),
      ...(values.limite === undefined ? {} : { limite: numeroOuTexto(values.limite) }),
    }
    const r = await conferencia.listar(amb.deps, { entrada, token, ctx })
    return imprimirResultado(r, values.json, (d) =>
      [
        ...(d.itens.length === 0 ? ['Nenhum pedido em conferência.'] : []),
        ...d.itens.map(
          (i) =>
            `${String(i.id).padStart(6)} ${i.protocolo} · ${i.participante} · ${i.premio.modelo} (${String(i.pontos)} pts)` +
            ` · postar até ${i.prazo_postagem_ate ?? '—'}${i.atrasado ? ' (ATRASADO)' : ''}` +
            (i.abertos_da_pessoa > 1 ? ` · ${String(i.abertos_da_pessoa)} brindes` : ''),
        ),
        ...(d.proximo_cursor === null ? [] : [`Mais: --cursor ${d.proximo_cursor}`]),
      ].join('\n'),
    )
  },
}

const ver: Comando = {
  uso: 'conferencia ver --id <n>',
  resumo: 'O pedido para conferir (auditor): endereço, celular e e-mail mascarados na CLI; cada abertura é auditada',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { ...OPCOES_COMUNS, id: { type: 'string' } } })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const r = await conferencia.ver(amb.deps, { entrada: { id: numeroOuTexto(values.id) }, token, ctx })
    const imprimivel = r.ok ? { ok: true as const, dados: pedidoParaImprimir(r.dados) } : r
    return imprimirResultado(imprimivel, values.json, textoDoPedido)
  },
}

const confirmar: Comando = {
  uso: 'conferencia confirmar --id <n>',
  resumo: 'Confirma o pedido (auditor): solicitado → aprovado, vai para a logística',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { ...OPCOES_COMUNS, id: { type: 'string' } } })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const r = await conferencia.confirmar(amb.deps, { entrada: { id: numeroOuTexto(values.id) }, token, ctx })
    return imprimirResultado(
      r,
      values.json,
      (d) => `Pedido ${String(d.id)} confirmado: ${d.status} (fila da logística).`,
    )
  },
}

const devolver: Comando = {
  uso: 'conferencia devolver --id <n> --texto "o que corrigir (10 a 400)"',
  resumo: 'Devolve o pedido ao participante (auditor), com o texto do que corrigir; volta a disponível',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, id: { type: 'string' }, texto: { type: 'string' } },
    })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const r = await conferencia.devolver(amb.deps, {
      entrada: { id: numeroOuTexto(values.id), texto: values.texto ?? '' },
      token,
      ctx,
    })
    return imprimirResultado(r, values.json, (d) => `Pedido ${String(d.id)} devolvido ao participante: ${d.status}.`)
  },
}

const cancelar: Comando = {
  uso: 'conferencia cancelar --id <n> --motivo "10 a 200"',
  resumo: 'Cancela o pedido em conferência (auditor), com motivo; definitivo',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, id: { type: 'string' }, motivo: { type: 'string' } },
    })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const r = await conferencia.cancelar(amb.deps, {
      entrada: { id: numeroOuTexto(values.id), motivo: values.motivo ?? '' },
      token,
      ctx,
    })
    return imprimirResultado(r, values.json, (d) => `Pedido ${String(d.id)} cancelado.`)
  },
}

export const comandosDaConferencia = { listar, ver, confirmar, devolver, cancelar }
