/**
 * `pnpm cli estoque <ação>` (frente A; S-07, CONTRATO-TELAS T1, T2 e G8), com a sessão da equipe. Papéis: listar =
 * logística, auditor e gestão; repor = logística e gestão; ajustar = auditor e gestão (conferidos no banco).
 *
 * Contrato (`--sessao <rótulo> --json`): `estoque listar` → T1 (lista); `estoque repor --id n --quantidade q
 * [--idem <uuid>]` → `{estoque_total, disponivel, estado, repetido}` (P-130); `estoque ajustar --id n --total t
 * [--motivo avaria|contagem|devolucao_fornecedor|correcao]` → `{estoque_total, disponivel, estado}`.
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
                `${ESTADOS[p.estado] ?? p.estado} · ${p.ativo ? 'no site' : 'fora do site'}` +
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

export const comandosDoEstoque = { listar, repor, ajustar }
