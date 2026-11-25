/**
 * `pnpm cli estoque <ação>` (frente A; S-07, CONTRATO-TELAS T1, T2 e G8), com a sessão da equipe. Papéis: listar =
 * logística, auditor e gestão; repor = logística e gestão; ajustar = auditor e gestão (conferidos no banco).
 *
 * Contrato (`--sessao <rótulo> --json`): `estoque listar` → T1 (lista); `estoque repor --id n --quantidade q
 * [--idem <uuid>]` → `{estoque_total, disponivel, estado, repetido}` (P-130); `estoque ajustar --id n --total t
 * [--motivo avaria|contagem|devolucao_fornecedor|correcao]` → `{estoque_total, disponivel, estado}`. S-13: `estoque
 * modelos`, `modelo-criar --nome`, `modelo-remover --id`, `modelo-repor --id --quantidade [--idem]` e `modelo-ajustar
 * --id --total [--motivo]` (os modelos de ioiô, estoque comum às faixas de ioiô). S-15: `estoque pecas`, `peca-repor
 * --id --quantidade [--idem]` e `peca-ajustar --id --total [--motivo]` (o fardo, comum às faixas de 45, 75 e 200).
 */
import { randomUUID } from 'node:crypto'
import { parseArgs } from 'node:util'
import { estoque } from '@baly/core/resgate'
import type { Comando } from '../comando.ts'
import { ambienteDaEquipe, sessaoDaPersona } from './adminCli.ts'
import { imprimirResultado, OPCOES_COMUNS } from './contaCli.ts'
import { numeroOuTexto } from './resgate.ts'

const ESTADOS: Readonly<Record<string, string>> = {
  disponivel: 'Disponível',
  ultimas_unidades: 'Últimas unidades',
  esgotado: 'Esgotado',
}

const listar: Comando = {
  uso: 'estoque listar',
  resumo: 'Estoque e prêmios (T1, G4): total, reservado, restante, estado e "no site"',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: OPCOES_COMUNS })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const r = await estoque.listar(amb.deps, { entrada: {}, token, ctx })
    return imprimirResultado(r, values.json, (itens) =>
      itens.length === 0
        ? 'Nenhum prêmio.'
        : itens
            .map(
              (p) =>
                `#${String(p.premio_id)} ${p.nome} (${p.modelo}) · ${String(p.faixa_pontos)} pts · ` +
                `${String(p.disponivel)}/${String(p.estoque_total)} (${String(p.pct_restante)}%) · ` +
                (p.por_modelo ? 'estoque por modelo (veja estoque modelos)' : (ESTADOS[p.estado] ?? p.estado)) +
                ` · ${p.ativo ? 'no site' : 'fora do site'}` +
                (p.teve_resgate ? ' · teve resgate' : ''),
            )
            .join('\n'),
    )
  },
}

const repor: Comando = {
  uso: 'estoque repor --id <prêmio> --quantidade <n> [--idem <uuid>]',
  resumo: 'Repõe unidades (T2; logística e gestão), de 1 até o teto; o mesmo --idem não soma de novo',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, id: { type: 'string' }, quantidade: { type: 'string' }, idem: { type: 'string' } },
    })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    // P-130: gerado aqui, como a tela gera ao abrir a folha; repetir com o mesmo --idem depois de um timeout é seguro.
    const idem = values.idem ?? randomUUID()
    const entrada = { premio_id: numeroOuTexto(values.id), quantidade: numeroOuTexto(values.quantidade), idem }
    const r = await estoque.repor(amb.deps, { entrada, token, ctx })
    return imprimirResultado(
      r,
      values.json,
      (d) =>
        (d.repetido
          ? 'Reposição já feita com este idem (nada somado de novo).'
          : `+${String(values.quantidade)} unidades.`) +
        ` Total ${String(d.estoque_total)}, disponível ${String(d.disponivel)} (${ESTADOS[d.estado] ?? d.estado}).` +
        ` idem ${idem}`,
    )
  },
}

const ajustar: Comando = {
  uso: 'estoque ajustar --id <prêmio> --total <n> [--motivo avaria|contagem|devolucao_fornecedor|correcao]',
  resumo: 'Ajusta o total (G8; auditor e gestão): nunca abaixo do reservado; alerta a gestão',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, id: { type: 'string' }, total: { type: 'string' }, motivo: { type: 'string' } },
    })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const entrada = {
      premio_id: numeroOuTexto(values.id),
      estoque_total: numeroOuTexto(values.total),
      ...(values.motivo === undefined ? {} : { motivo: values.motivo }),
    }
    const r = await estoque.ajustar(amb.deps, { entrada, token, ctx })
    return imprimirResultado(
      r,
      values.json,
      (d) =>
        `Estoque ajustado: total ${String(d.estoque_total)}, disponível ${String(d.disponivel)} ` +
        `(${ESTADOS[d.estado] ?? d.estado}).`,
    )
  },
}

// ── S-13: estoque por modelo de ioiô ────────────────────────────────────────────────────────────────────────────

const modelos: Comando = {
  uso: 'estoque modelos',
  resumo: 'Os modelos de ioiô (S-13): total, separados ou enviados e saldo; e o estoque comum das faixas de ioiô',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: OPCOES_COMUNS })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const r = await estoque.modelos(amb.deps, { entrada: {}, token, ctx })
    return imprimirResultado(r, values.json, (d) =>
      [
        ...d.modelos.map(
          (m) =>
            `#${String(m.id)} ${m.nome} · total ${String(m.estoque_total)} · separados ou enviados ` +
            `${String(m.separado)} · saldo ${String(m.disponivel)}${m.ativo ? '' : ' · removido'}`,
        ),
        `Estoque comum: em mãos ${String(d.estoque.em_maos)} · concedidos à espera da separação ` +
          `${String(d.estoque.pendentes)} · restante ${String(d.estoque.restante)}`,
        `Faixas por modelo: ${d.faixas.map((f) => String(f.faixa_pontos)).join(', ') || 'nenhuma'}`,
      ].join('\n'),
    )
  },
}

const modeloCriar: Comando = {
  uso: 'estoque modelo-criar --nome "<2 a 60 caracteres>"',
  resumo: 'Cria um modelo de ioiô com estoque zero (S-13; logística, auditor e gestão)',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { ...OPCOES_COMUNS, nome: { type: 'string' } } })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const r = await estoque.modeloCriar(amb.deps, { entrada: { nome: values.nome }, token, ctx })
    return imprimirResultado(r, values.json, (d) => `Modelo #${String(d.id)} criado: ${d.nome}, com estoque zero.`)
  },
}

const modeloRemover: Comando = {
  uso: 'estoque modelo-remover --id <modelo>',
  resumo: 'Remove um modelo sem saldo (S-13): o já usado em pedido é desativado, o nunca usado é apagado',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { ...OPCOES_COMUNS, id: { type: 'string' } } })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const r = await estoque.modeloRemover(amb.deps, { entrada: { id: numeroOuTexto(values.id) }, token, ctx })
    return imprimirResultado(r, values.json, (d) => `Modelo #${String(d.id)} ${d.removido}.`)
  },
}

const modeloRepor: Comando = {
  uso: 'estoque modelo-repor --id <modelo> --quantidade <n> [--idem <uuid>]',
  resumo: 'Repõe unidades de um modelo (S-13; logística e gestão); o mesmo --idem não soma de novo',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, id: { type: 'string' }, quantidade: { type: 'string' }, idem: { type: 'string' } },
    })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const idem = values.idem ?? randomUUID()
    const entrada = { modelo_id: numeroOuTexto(values.id), quantidade: numeroOuTexto(values.quantidade), idem }
    const r = await estoque.modeloRepor(amb.deps, { entrada, token, ctx })
    return imprimirResultado(
      r,
      values.json,
      (d) =>
        (d.repetido ? 'Reposição já feita com este idem (nada somado de novo).' : `+${String(values.quantidade)}.`) +
        ` Modelo #${String(d.id)}: total ${String(d.estoque_total)}, saldo ${String(d.disponivel)}. idem ${idem}`,
    )
  },
}

const modeloAjustar: Comando = {
  uso: 'estoque modelo-ajustar --id <modelo> --total <n> [--motivo avaria|contagem|devolucao_fornecedor|correcao]',
  resumo: 'Ajusta o total de um modelo (S-13; auditor e gestão): nunca abaixo do separado; alerta a gestão',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, id: { type: 'string' }, total: { type: 'string' }, motivo: { type: 'string' } },
    })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const entrada = {
      modelo_id: numeroOuTexto(values.id),
      estoque_total: numeroOuTexto(values.total),
      ...(values.motivo === undefined ? {} : { motivo: values.motivo }),
    }
    const r = await estoque.modeloAjustar(amb.deps, { entrada, token, ctx })
    return imprimirResultado(
      r,
      values.json,
      (d) => `Modelo #${String(d.id)} ajustado: total ${String(d.estoque_total)}, saldo ${String(d.disponivel)}.`,
    )
  },
}

// ── S-15: o fardo, peça comum às faixas ─────────────────────────────────────────────────────────────────────────

const pecas: Comando = {
  uso: 'estoque pecas',
  resumo: 'As peças comuns às faixas (S-15, o fardo): total, reservado, entregue, disponível e as faixas que as levam',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: OPCOES_COMUNS })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const r = await estoque.pecas(amb.deps, { entrada: {}, token, ctx })
    return imprimirResultado(r, values.json, (itens) =>
      itens.length === 0
        ? 'Nenhuma peça comum.'
        : itens
            .map(
              (p) =>
                `#${String(p.id)} ${p.nome} · total ${String(p.estoque_total)} · reservado ${String(p.reservado)} · ` +
                `entregue ${String(p.entregue)} · disponível ${String(p.disponivel)} (${ESTADOS[p.estado] ?? p.estado})` +
                ` · faixas ${p.faixas.map((f) => String(f.faixa_pontos)).join(', ') || 'nenhuma'}`,
            )
            .join('\n'),
    )
  },
}

const pecaRepor: Comando = {
  uso: 'estoque peca-repor --id <peça> --quantidade <n> [--idem <uuid>]',
  resumo: 'Repõe unidades de uma peça comum (S-15; logística e gestão); o mesmo --idem não soma de novo',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, id: { type: 'string' }, quantidade: { type: 'string' }, idem: { type: 'string' } },
    })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const idem = values.idem ?? randomUUID()
    const entrada = { peca_id: numeroOuTexto(values.id), quantidade: numeroOuTexto(values.quantidade), idem }
    const r = await estoque.pecaRepor(amb.deps, { entrada, token, ctx })
    return imprimirResultado(
      r,
      values.json,
      (d) =>
        (d.repetido ? 'Reposição já feita com este idem (nada somado de novo).' : `+${String(values.quantidade)}.`) +
        ` Peça #${String(d.id)}: total ${String(d.estoque_total)}, disponível ${String(d.disponivel)}` +
        ` (${ESTADOS[d.estado] ?? d.estado}). idem ${idem}`,
    )
  },
}

const pecaAjustar: Comando = {
  uso: 'estoque peca-ajustar --id <peça> --total <n> [--motivo avaria|contagem|devolucao_fornecedor|correcao]',
  resumo: 'Ajusta o total de uma peça comum (S-15; auditor e gestão): nunca abaixo do reservado; alerta a gestão',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, id: { type: 'string' }, total: { type: 'string' }, motivo: { type: 'string' } },
    })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const entrada = {
      peca_id: numeroOuTexto(values.id),
      estoque_total: numeroOuTexto(values.total),
      ...(values.motivo === undefined ? {} : { motivo: values.motivo }),
    }
    const r = await estoque.pecaAjustar(amb.deps, { entrada, token, ctx })
    return imprimirResultado(
      r,
      values.json,
      (d) =>
        `Peça #${String(d.id)} ajustada: total ${String(d.estoque_total)}, disponível ${String(d.disponivel)}` +
        ` (${ESTADOS[d.estado] ?? d.estado}).`,
    )
  },
}

export const comandosDoEstoque = {
  listar,
  repor,
  ajustar,
  modelos,
  modeloCriar,
  modeloRemover,
  modeloRepor,
  modeloAjustar,
  pecas,
  pecaRepor,
  pecaAjustar,
}
