/**
 * `pnpm cli logistica <ação>` e `participante sinalizar` (frente A; S-07, CONTRATO-TELAS L1 a L5 e U4), com a sessão
 * da equipe (`admin entrar`, pasta `…\equipe\`). O endereço que o `logistica ver` decifra **não** sai inteiro na CLI
 * (nem no `--json`): número e complemento mascarados, CEP pela metade, logradouro abreviado; a tela da logística é
 * que mostra o endereço completo. O destinatário (nome completo) é campo da logística (**L**).
 *
 * Contrato com o Roteiro 3 da frente M (todos com `--sessao <rótulo da equipe> --json`):
 * - `logistica listar [--status s] [--protocolo BALY-2026-000123] [--cursor c] [--limite n]` →
 *   `{itens[{id, protocolo, participante, premio{modelo}, em, status, rastreio, origem, prazo_postagem_ate,
 *   atrasado}], proximo_cursor}` (S-09: `--status aguardando_endereco` lista os brindes sem endereço);
 * - `logistica ver --id n [--cursor c] [--limite n]` → L2 com `endereco` mascarado (`endereco_decifrado: bool`);
 * - `logistica conferir --id n` → `{id, status:'aprovado'}`;
 * - `logistica avancar --id n [--rastreio r]` → `{id, status, rastreio}`;
 * - `logistica cancelar --id n --motivo "10 a 200"` → `{id, status:'cancelado', pontos_devolvidos}`;
 * - `participante sinalizar --protocolo C-n|BALY-2026-n --motivo "10 a 200"` → `{situacao}`.
 */
import { parseArgs } from 'node:util'
import { logistica, participante } from '@baly/core/resgate'
import type { SaidaLogisticaVer } from '@baly/core/resgate'
import type { Comando } from '../comando.ts'
import { ambienteDaEquipe, sessaoDaPersona } from './adminCli.ts'
import { imprimirResultado, OPCOES_COMUNS } from './contaCli.ts'
import { numeroOuTexto } from './resgate.ts'

const OPCOES_DA_LISTA = { cursor: { type: 'string' }, limite: { type: 'string' } } as const

function semIndefinidos(objeto: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(objeto).filter(([, valor]) => valor !== undefined))
}

type EnderecoCompleto = NonNullable<SaidaLogisticaVer['endereco']>

/** O que pode sair no terminal: cidade, UF e bairro; o resto pela metade ou mascarado. */
export function enderecoMascarado(endereco: EnderecoCompleto) {
  const [primeira = ''] = endereco.logradouro.split(' ')
  return {
    cep: `${endereco.cep.slice(0, 5)}-***`,
    logradouro: `${primeira} ***`,
    numero: '***',
    complemento: endereco.complemento === null ? null : '***',
    bairro: endereco.bairro,
    cidade: endereco.cidade,
    uf: endereco.uf,
  }
}

/** O L2 sem o endereço completo, com a marca de que a cifra abriu. */
export function detalheParaImprimir(d: SaidaLogisticaVer) {
  return {
    ...d,
    endereco: d.endereco === null ? null : enderecoMascarado(d.endereco),
    endereco_decifrado: d.endereco !== null,
  }
}

const listar: Comando = {
  uso: 'logistica listar [--status <s>] [--protocolo <p>] [--cursor <c>] [--limite <n>]',
  resumo: 'Resgates para a logística (L1; logística e gestão): nome abreviado, abertos do mais antigo',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, ...OPCOES_DA_LISTA, status: { type: 'string' }, protocolo: { type: 'string' } },
    })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const entrada = semIndefinidos({
      status: values.status,
      protocolo: values.protocolo,
      cursor: values.cursor,
      limite: numeroOuTexto(values.limite),
    })
    const r = await logistica.listar(amb.deps, { entrada, token, ctx })
    return imprimirResultado(r, values.json, (d) =>
      [
        ...d.itens.map(
          (g) =>
            `${g.protocolo} · id ${String(g.id)} · ${g.participante} · ${g.premio.modelo} · ${g.status} · ${g.em}` +
            (g.prazo_postagem_ate === null ? '' : ` · postar até ${g.prazo_postagem_ate}`) +
            (g.atrasado ? ' · ATRASADO' : '') +
            (g.rastreio === null ? '' : ` · rastreio ${g.rastreio}`),
        ),
        d.itens.length === 0 ? 'Nenhum resgate.' : '',
        d.proximo_cursor === null ? '' : `Mais: --cursor ${d.proximo_cursor}`,
      ]
        .filter((linha) => linha !== '')
        .join('\n'),
    )
  },
}

const ver: Comando = {
  uso: 'logistica ver --id <n> [--cursor <c>] [--limite <n>]',
  resumo: 'Detalhe para conferir (L2; só logística): cupons aprovados e endereço (mascarado na CLI)',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, ...OPCOES_DA_LISTA, id: { type: 'string' } },
    })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const entrada = semIndefinidos({
      id: numeroOuTexto(values.id),
      cursor: values.cursor,
      limite: numeroOuTexto(values.limite),
    })
    const r = await logistica.ver(amb.deps, { entrada, token, ctx })
    const imprimivel = r.ok ? { ok: true as const, dados: detalheParaImprimir(r.dados) } : r
    return imprimirResultado(imprimivel, values.json, (d) => {
      const e = d.endereco
      return [
        `${d.protocolo} · ${d.status} · ${d.premio.nome} (${d.premio.modelo}) · ${String(d.pontos)} pontos`,
        `Destinatário: ${d.destinatario}`,
        e === null
          ? d.status === 'aguardando_endereco'
            ? 'Endereço: aguardando o participante cadastrar no perfil'
            : 'Endereço: não foi possível decifrar'
          : `Endereço: ${e.logradouro}, ${e.numero} · ${e.bairro} · ${e.cidade}/${e.uf} · CEP ${e.cep}`,
        `Mesmo endereço em outras contas: ${String(d.enderecos_outras_contas)}`,
        ...(d.prazo_postagem_ate === null
          ? []
          : [`Postagem até ${d.prazo_postagem_ate}${d.atrasado ? ' (ATRASADO)' : ''}`]),
        `Eventos: ${d.eventos.map((ev) => `${ev.status} ${ev.em}${ev.por === null ? '' : ` (${ev.por})`}`).join(' → ')}`,
        ...(d.rastreio === null ? [] : [`Rastreio: ${d.rastreio}`]),
        `Cupons aprovados (${String(d.cupons_aprovados.itens.length)} nesta página):`,
        ...d.cupons_aprovados.itens.map(
          (c) =>
            `  ${c.protocolo} · ${c.emissao} · ${c.loja.nome ?? c.loja.cnpj}/${c.loja.uf} · ${String(c.pontos)} pontos`,
        ),
        ...(d.cupons_aprovados.proximo_cursor === null ? [] : [`Mais: --cursor ${d.cupons_aprovados.proximo_cursor}`]),
      ].join('\n')
    })
  },
}

const conferir: Comando = {
  uso: 'logistica conferir --id <n>',
  resumo: 'Confere o resgate (L3; só logística): solicitado → aprovado',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { ...OPCOES_COMUNS, id: { type: 'string' } } })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const r = await logistica.conferir(amb.deps, { entrada: { id: numeroOuTexto(values.id) }, token, ctx })
    return imprimirResultado(r, values.json, (d) => `Resgate ${String(d.id)} conferido: ${d.status}.`)
  },
}

const avancar: Comando = {
  uso: 'logistica avancar --id <n> [--rastreio <código>]',
  resumo: 'Avança o resgate (L4; só logística): aprovado → separado → enviado (rastreio) → entregue',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, id: { type: 'string' }, rastreio: { type: 'string' } },
    })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const entrada = semIndefinidos({ id: numeroOuTexto(values.id), rastreio: values.rastreio })
    const r = await logistica.avancar(amb.deps, { entrada, token, ctx })
    return imprimirResultado(
      r,
      values.json,
      (d) => `Resgate ${String(d.id)}: ${d.status}${d.rastreio === null ? '' : ` · rastreio ${d.rastreio}`}`,
    )
  },
}

const cancelar: Comando = {
  uso: 'logistica cancelar --id <n> --motivo "<10 a 200 caracteres>"',
  resumo: 'Cancela com motivo (L5; só logística): devolve os pontos e alerta a gestão',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, id: { type: 'string' }, motivo: { type: 'string' } },
    })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const entrada = semIndefinidos({ id: numeroOuTexto(values.id), motivo: values.motivo })
    const r = await logistica.cancelar(amb.deps, { entrada, token, ctx })
    return imprimirResultado(
      r,
      values.json,
      (d) => `Resgate ${String(d.id)} cancelado: ${String(d.pontos_devolvidos)} pontos devolvidos.`,
    )
  },
}

const sinalizar: Comando = {
  uso: 'participante sinalizar --protocolo <C-n | BALY-2026-n> --motivo "<10 a 200>"',
  resumo: 'Sinaliza a conta do participante (U4; gestão): não resgata. Não escreva dados pessoais no motivo',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, protocolo: { type: 'string' }, motivo: { type: 'string' } },
    })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const entrada = semIndefinidos({ protocolo: values.protocolo, motivo: values.motivo })
    const r = await participante.sinalizar(amb.deps, { entrada, token, ctx })
    return imprimirResultado(r, values.json, (d) => {
      if (d.situacao === 'bloqueado') return 'A conta já está bloqueada (nada mudou).'
      return d.novo ? 'Conta sinalizada: ela não pode resgatar.' : 'A conta já estava sinalizada (nada mudou).'
    })
  },
}

export const comandosDaLogistica = { listar, ver, conferir, avancar, cancelar }
export const comandosDoParticipante = { sinalizar }
