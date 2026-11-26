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
 *
 * S-21 (P-346, 26/11): a conferência por pessoa, o que a tela usa.
 * - `conferencia pessoas [--cursor c] [--limite n]` → `{itens[{id, participante, situacao, brindes[], confirmado_em,
 *   prazo_postagem_ate, atrasado, abertos_da_pessoa}], proximo_cursor}`: uma linha por pessoa;
 * - `conferencia ver-pessoa --id n` → o grupo do brinde `n` (os da pessoa em conferência no mesmo endereço), com o
 *   endereço, o celular e o e-mail mascarados; abre (e audita) todos os do grupo;
 * - `conferencia confirmar-todos --ids 41,57` → `{ids, status:'aprovado'}` (D30: abrir antes com o `ver-pessoa`);
 * - `conferencia devolver-todos --ids 41,57 --texto "10 a 400"` → `{ids, status:'disponivel'}`.
 */
import { parseArgs } from 'node:util'
import { mascararCelular, mascararEmail } from '@baly/core/cripto'
import { conferencia } from '@baly/core/resgate'
import type { SaidaConferenciaVer, SaidaConferenciaVerPessoa } from '@baly/core/resgate'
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

// ── S-21: a conferência por pessoa ─────────────────────────────────────────────────────────────────────────────

/** `--ids 41,57` → `[41, 57]` (o que não for número vai como texto, e o serviço recusa). */
export function idsDaOpcao(valor: string | undefined): unknown[] {
  if (valor === undefined || valor.trim() === '') return []
  return valor.split(',').map((x) => numeroOuTexto(x.trim()))
}

/** O grupo sem o endereço, o celular e o e-mail completos, com a marca de que as cifras abriram. */
export function grupoParaImprimir(d: SaidaConferenciaVerPessoa) {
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

/** O grupo legível (já mascarado por {@link grupoParaImprimir}). */
export function textoDoGrupo(d: ReturnType<typeof grupoParaImprimir>): string {
  const p = d.participante
  const e = d.endereco
  return [
    `Participante: ${p.nome} · CPF ${p.cpf} · ${p.situacao} · ${String(p.acumulado)} pontos · ` +
      `${String(p.cupons_aprovados)} cupons aprovados · conta há ${String(p.conta_dias)} dias`,
    `Contato: ${p.email ?? 'sem e-mail'} · ${p.celular ?? 'celular não cadastrado'}`,
    e === null
      ? 'Endereço: não foi possível decifrar'
      : `Endereço: ${e.logradouro}, ${e.numero} · ${e.bairro} · ${e.cidade}/${e.uf} · CEP ${e.cep}`,
    `Mesmo endereço em outras contas: ${String(d.enderecos_outras_contas)}`,
    `${String(d.brindes.length)} ${d.brindes.length === 1 ? 'brinde' : 'brindes'} no mesmo envio:`,
    ...d.brindes.map(
      (b) =>
        `  ${String(b.id).padStart(6)} ${b.protocolo} · ${b.premio.modelo} (${String(b.pontos)} pts)` +
        ` · postar até ${b.prazo_postagem_ate ?? '—'}${b.atrasado ? ' (ATRASADO)' : ''}` +
        (b.dados_atualizados_em === null ? '' : ` · ATENÇÃO: dados alterados em ${b.dados_atualizados_em}`),
    ),
    ...(d.outros_brindes.length === 0
      ? []
      : [`Outros brindes: ${d.outros_brindes.map((o) => `${o.protocolo} (${o.status})`).join(', ')}`]),
    `Confirmar: conferencia confirmar-todos --ids ${d.brindes.map((b) => String(b.id)).join(',')}`,
  ].join('\n')
}

const pessoas: Comando = {
  uso: 'conferencia pessoas [--cursor <c>] [--limite <n>]',
  resumo: 'Fila da conferência por pessoa (S-21): uma linha por pessoa, com os brindes dela e o prazo mais curto',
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
    const r = await conferencia.pessoas(amb.deps, { entrada, token, ctx })
    return imprimirResultado(r, values.json, (d) =>
      [
        ...(d.itens.length === 0 ? ['Nenhum pedido em conferência.'] : []),
        ...d.itens.map(
          (i) =>
            `${String(i.id).padStart(6)} ${i.participante} · ${String(i.brindes.length)} ` +
            `${i.brindes.length === 1 ? 'brinde' : 'brindes'} (${i.brindes.map((b) => String(b.pontos)).join(', ')} pts)` +
            ` · postar até ${i.prazo_postagem_ate ?? '—'}${i.atrasado ? ' (ATRASADO)' : ''}`,
        ),
        ...(d.proximo_cursor === null ? [] : [`Mais: --cursor ${d.proximo_cursor}`]),
      ].join('\n'),
    )
  },
}

const verPessoa: Comando = {
  uso: 'conferencia ver-pessoa --id <n>',
  resumo: 'O grupo do pedido (S-21): os brindes da pessoa em conferência no mesmo endereço; cada um é auditado',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { ...OPCOES_COMUNS, id: { type: 'string' } } })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const r = await conferencia.verPessoa(amb.deps, { entrada: { id: numeroOuTexto(values.id) }, token, ctx })
    const imprimivel = r.ok ? { ok: true as const, dados: grupoParaImprimir(r.dados) } : r
    return imprimirResultado(imprimivel, values.json, textoDoGrupo)
  },
}

const confirmarTodos: Comando = {
  uso: 'conferencia confirmar-todos --ids <n,n>',
  resumo: 'Confirma o grupo de uma vez (S-21): todos vão para a logística, ou nenhum',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { ...OPCOES_COMUNS, ids: { type: 'string' } } })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const r = await conferencia.confirmarTodos(amb.deps, { entrada: { ids: idsDaOpcao(values.ids) }, token, ctx })
    return imprimirResultado(
      r,
      values.json,
      (d) =>
        `${String(d.ids.length)} ${d.ids.length === 1 ? 'pedido confirmado' : 'pedidos confirmados'}: ${d.ids.join(', ')}.`,
    )
  },
}

const devolverTodos: Comando = {
  uso: 'conferencia devolver-todos --ids <n,n> --texto "o que corrigir (10 a 400)"',
  resumo: 'Devolve o grupo ao participante (S-21), com um texto só; todos voltam a disponível',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, ids: { type: 'string' }, texto: { type: 'string' } },
    })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const r = await conferencia.devolverTodos(amb.deps, {
      entrada: { ids: idsDaOpcao(values.ids), texto: values.texto ?? '' },
      token,
      ctx,
    })
    return imprimirResultado(
      r,
      values.json,
      (d) =>
        `${String(d.ids.length)} ${d.ids.length === 1 ? 'pedido devolvido' : 'pedidos devolvidos'}: ${d.ids.join(', ')}.`,
    )
  },
}

export const comandosDaConferencia = {
  listar,
  ver,
  confirmar,
  devolver,
  cancelar,
  pessoas,
  verPessoa,
  confirmarTodos,
  devolverTodos,
}
