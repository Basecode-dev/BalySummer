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
 * - (a conferência saiu da logística: `conferencia confirmar`, do auditor, auditoria_resgates);
 * - `logistica avancar --id n [--rastreio r --link https://…]` → `{id, status, rastreio, rastreio_url}` (S-16: para
 *   enviar à casa do participante, o código e o link da transportadora); `logistica rastreio --id n --rastreio r
 *   --link https://…` → `{id, protocolo, rastreio, rastreio_url, alterado}` (S-16: corrige o brinde enviado);
 * - `logistica cancelar --id n --motivo "10 a 200"` → `{id, status:'cancelado', pontos_devolvidos}`;
 * - S-12 (regulamento vs3), os dois desfechos do brinde enviado, com `--confirmar` obrigatório (como a janela de
 *   confirmação da tela): `logistica nao-entregue --id n --confirmar` → `{id, protocolo, status:'nao_entregue'}` (3
 *   tentativas, sem reenvio, 9.11) e `logistica reenviar --id n --confirmar` → `{id, protocolo, status:'separado'}`
 *   (extraviado ou avariado, 9.9: volta para a separação sem rastreio; o `avancar --rastreio` envia de novo);
 * - `participante sinalizar --protocolo C-n|BALY-2026-n --motivo "10 a 200"` → `{situacao}`;
 * - S-19 e S-32: `logistica planilha [--status <s>]` → `{linhas, cortado, arquivo, colunas}`. A planilha tem nome,
 *   e-mail, CPF, celular e endereço completos: a CLI **nunca** mostra as linhas (nem no `--json`), só quantas são e as
 *   colunas.
 */
import { parseArgs } from 'node:util'
import { mascararCelular, mascararCpf } from '@baly/core/cripto'
import { logistica, participante } from '@baly/core/resgate'
import type { SaidaLogisticaVer, SaidaNaoEntregue, SaidaReenviar } from '@baly/core/resgate'
import type { CodigoErro, Resultado } from '@baly/core/nucleo'
import type { Comando } from '../comando.ts'
import { ErroDeUso } from '../saida.ts'
import { ambienteDaEquipe, sessaoDaPersona } from './adminCli.ts'
import { imprimirResultado, OPCOES_COMUNS } from './contaCli.ts'
import { idsDaOpcao, numeroOuTexto } from './resgate.ts'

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
    // resgate_celular: o celular também não sai inteiro na CLI (a tela da logística mostra).
    celular: d.celular === null ? null : mascararCelular(d.celular),
    // P-393: a tela da logística mostra o CPF inteiro; a CLI, nunca.
    cpf: mascararCpf(d.cpf),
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
        `Destinatário: ${d.destinatario} · CPF ${d.cpf}`,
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
        ...(d.rastreio_url === null ? [] : [`Link de rastreio: ${d.rastreio_url}`]),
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

const avancar: Comando = {
  uso: 'logistica avancar --id <n> [--rastreio <código> --link <https://…>] [--modelo <id>]',
  resumo:
    'Avança o resgate (L4; só logística): aprovado → separado (ioiô: --modelo) → enviado (código e link) → entregue',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: {
        ...OPCOES_COMUNS,
        id: { type: 'string' },
        rastreio: { type: 'string' },
        link: { type: 'string' },
        modelo: { type: 'string' },
      },
    })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const entrada = semIndefinidos({
      id: numeroOuTexto(values.id),
      rastreio: values.rastreio,
      rastreio_url: values.link,
      modelo_id: values.modelo === undefined ? undefined : numeroOuTexto(values.modelo),
    })
    const r = await logistica.avancar(amb.deps, { entrada, token, ctx })
    return imprimirResultado(
      r,
      values.json,
      (d) =>
        `Resgate ${String(d.id)}: ${d.status}${d.rastreio === null ? '' : ` · rastreio ${d.rastreio}`}` +
        (d.rastreio_url === null ? '' : ` · ${d.rastreio_url}`) +
        (d.modelo === null ? '' : ` · modelo ${d.modelo.nome}`),
    )
  },
}

const rastreio: Comando = {
  uso: 'logistica rastreio --id <n> --rastreio <código> --link <https://…>',
  resumo: 'Corrige o código e o link de rastreio do brinde enviado (S-16; só logística): avisa o participante de novo',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, id: { type: 'string' }, rastreio: { type: 'string' }, link: { type: 'string' } },
    })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const entrada = semIndefinidos({
      id: numeroOuTexto(values.id),
      rastreio: values.rastreio,
      rastreio_url: values.link,
    })
    const r = await logistica.corrigirRastreio(amb.deps, { entrada, token, ctx })
    return imprimirResultado(r, values.json, (d) =>
      d.alterado
        ? `${d.protocolo}: rastreio ${d.rastreio} · ${d.rastreio_url}. O participante foi avisado.`
        : `${d.protocolo}: o código e o link já eram estes; nada mudou.`,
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

/** S-12: o que a CLI imprime em cada desfecho (só o protocolo e o status novo, nada da pessoa). */
export function textoDoDesfecho(d: SaidaNaoEntregue | SaidaReenviar): string {
  return d.status === 'nao_entregue'
    ? `Brinde ${d.protocolo} encerrado como não entregue (3 tentativas, regulamento 9.11): sem reenvio. ` +
        'O participante é avisado no sino e por e-mail; a gestão recebe o alerta.'
    : `Brinde ${d.protocolo} de volta para a separação, sem rastreio (extraviado ou avariado, regulamento 9.9). ` +
        'Envie de novo com logistica avancar --rastreio; a gestão recebe o alerta.'
}

/**
 * As conferências de uso dos desfechos, antes de qualquer sessão ou chamada: `--id` e `--confirmar` (os dois mudam o
 * brinde de vez; o "não entregue" é definitivo).
 */
export function lerOpcoesDoDesfecho(args: readonly string[], acao: string) {
  const { values } = parseArgs({
    args: [...args],
    options: { ...OPCOES_COMUNS, id: { type: 'string' }, confirmar: { type: 'boolean', default: false } },
  })
  if (values.id === undefined) throw new ErroDeUso('Informe --id <n> (o brinde enviado, em logistica listar).')
  if (!values.confirmar) throw new ErroDeUso(`${acao}: confirme com --confirmar.`)
  return { id: numeroOuTexto(values.id), sessao: values.sessao, json: values.json }
}

const naoEntregue: Comando = {
  uso: 'logistica nao-entregue --id <n> --confirmar',
  resumo: 'Encerra o brinde enviado como não entregue (S-12, 9.11: 3 tentativas, sem reenvio; só logística)',
  async executar({ args }) {
    const opcoes = lerOpcoesDoDesfecho(
      args,
      'Encerrar como não entregue é definitivo (o participante perde o brinde, sem reenvio)',
    )
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, opcoes.sessao)
    const r = await logistica.naoEntregue(amb.deps, { entrada: { id: opcoes.id }, token, ctx })
    return imprimirResultado(r, opcoes.json, textoDoDesfecho)
  },
}

const reenviar: Comando = {
  uso: 'logistica reenviar --id <n> --confirmar',
  resumo: 'Brinde enviado extraviado ou avariado volta para a separação, sem rastreio (S-12, 9.9; só logística)',
  async executar({ args }) {
    const opcoes = lerOpcoesDoDesfecho(args, 'Reenviar tira o rastreio atual do brinde (fica na auditoria)')
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, opcoes.sessao)
    const r = await logistica.reenviar(amb.deps, { entrada: { id: opcoes.id }, token, ctx })
    return imprimirResultado(r, opcoes.json, textoDoDesfecho)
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

interface ResumoDaPlanilha {
  readonly linhas: number
  readonly cortado: boolean
  readonly arquivo: string
  readonly colunas: readonly string[]
}

const planilha: Comando = {
  uso: 'logistica planilha [--status <s>]',
  resumo: 'Planilha das entregas (S-19, S-32; só logística, 5 por hora): quantas linhas e as colunas, nunca os dados',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { ...OPCOES_COMUNS, status: { type: 'string' } } })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const r = await logistica.planilha(amb.deps, { entrada: semIndefinidos({ status: values.status }), token, ctx })
    // Só o cabeçalho do CSV sai daqui (as linhas têm dado pessoal).
    const resumo: Resultado<ResumoDaPlanilha, CodigoErro> = r.ok
      ? {
          ok: true,
          dados: {
            linhas: r.dados.linhas,
            cortado: r.dados.cortado,
            arquivo: r.dados.arquivo,
            colunas: (r.dados.csv.replace(/^\uFEFF/, '').split('\r\n')[0] ?? '')
              .split(';')
              .map((c) => c.replace(/^"|"$/g, '')),
          },
        }
      : r
    return imprimirResultado(
      resumo,
      values.json,
      (d) =>
        `Planilha: ${String(d.linhas)} ${d.linhas === 1 ? 'brinde' : 'brindes'}` +
        `${d.cortado ? ' (cortada em 5.000)' : ''} · ${d.arquivo} · ${String(d.colunas.length)} colunas.`,
    )
  },
}

// ── S-22: um envio só por pessoa ─────────────────────────────────────────────────────────────────────────────────

/**
 * `--modelos 41:3,57:4` → `{ '41': 3, '57': 4 }` (id do pedido → id do modelo). O que não for par de números vai como
 * veio, e o serviço recusa.
 */
export function modelosDaOpcao(valor: string | undefined): unknown {
  if (valor === undefined || valor.trim() === '') return undefined
  const pares = valor.split(',').map((par) => par.trim().split(':'))
  if (pares.some((par) => par.length !== 2)) return valor
  return Object.fromEntries(pares.map(([pedido = '', modelo = '']) => [pedido.trim(), numeroOuTexto(modelo.trim())]))
}

const envios: Comando = {
  uso: 'logistica envios [--status <s>|todos] [--protocolo BALY-2026-n] [--cursor <c>] [--limite <n>]',
  resumo: 'Entregas por envio (S-22; logística e gestão): uma linha por grupo, com os brindes e o prazo mais curto',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: {
        ...OPCOES_COMUNS,
        status: { type: 'string' },
        protocolo: { type: 'string' },
        cursor: { type: 'string' },
        limite: { type: 'string' },
      },
    })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const entrada = semIndefinidos({
      status: values.status === 'todos' ? undefined : values.status,
      protocolo: values.protocolo,
      cursor: values.cursor,
      limite: values.limite === undefined ? undefined : numeroOuTexto(values.limite),
    })
    const r = await logistica.envios(amb.deps, { entrada, token, ctx })
    return imprimirResultado(r, values.json, (d) =>
      [
        ...(d.itens.length === 0 ? ['Nenhuma entrega nesta situação.'] : []),
        ...d.itens.map(
          (i) =>
            `${String(i.id).padStart(6)} ${i.participante} · ${i.status} · ${String(i.brindes.length)} ` +
            `${i.brindes.length === 1 ? 'brinde' : 'brindes'} (${i.brindes.map((b) => b.protocolo).join(', ')})` +
            (i.rastreio === null ? '' : ` · rastreio ${i.rastreio}`) +
            ` · postar até ${i.prazo_postagem_ate ?? '—'}${i.atrasado ? ' (ATRASADO)' : ''}`,
        ),
        ...(d.proximo_cursor === null ? [] : [`Mais: --cursor ${d.proximo_cursor}`]),
      ].join('\n'),
    )
  },
}

const envio: Comando = {
  uso: 'logistica envio --id <n>',
  resumo: 'O envio do brinde (S-22; só logística): os brindes que vão juntos e os modelos com saldo (sem endereço)',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { ...OPCOES_COMUNS, id: { type: 'string' } } })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const r = await logistica.envio(amb.deps, { entrada: { id: numeroOuTexto(values.id) }, token, ctx })
    return imprimirResultado(r, values.json, (d) =>
      [
        `${String(d.brindes.length)} ${d.brindes.length === 1 ? 'brinde' : 'brindes'} no envio:`,
        ...d.brindes.map(
          (b) =>
            `  ${String(b.id).padStart(6)} ${b.protocolo} · ${b.premio.modelo} (${String(b.pontos)} pts) · ${b.status}` +
            (b.por_modelo ? ` · ioiô${b.modelo_escolhido === null ? '' : ` ${b.modelo_escolhido.nome}`}` : '') +
            (b.rastreio === null ? '' : ` · rastreio ${b.rastreio}`),
        ),
        ...(d.modelos_disponiveis.length === 0
          ? []
          : [
              `Modelos com saldo: ${d.modelos_disponiveis.map((m) => `${String(m.id)} ${m.nome} (${String(m.disponivel)})`).join(', ')}`,
            ]),
      ].join('\n'),
    )
  },
}

const avancarEnvio: Comando = {
  uso: 'logistica avancar-envio --ids <n,n> --para separado|enviado|entregue [--rastreio <código> --link <https://…>] [--modelos <pedido:modelo,…>]',
  resumo:
    'Avança o envio inteiro (S-22; só logística): separar (o modelo de cada ioiô), enviar (um código e um link) ou entregue',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: {
        ...OPCOES_COMUNS,
        ids: { type: 'string' },
        para: { type: 'string' },
        rastreio: { type: 'string' },
        link: { type: 'string' },
        modelos: { type: 'string' },
      },
    })
    const amb = ambienteDaEquipe()
    const { token, ctx } = sessaoDaPersona(amb, values.sessao)
    const entrada = semIndefinidos({
      ids: idsDaOpcao(values.ids),
      para: values.para,
      rastreio: values.rastreio,
      rastreio_url: values.link,
      modelos: modelosDaOpcao(values.modelos),
    })
    const r = await logistica.avancarEnvio(amb.deps, { entrada, token, ctx })
    return imprimirResultado(
      r,
      values.json,
      (d) =>
        `${String(d.ids.length)} ${d.ids.length === 1 ? 'brinde' : 'brindes'} (${d.ids.join(', ')}): ${d.status}` +
        (d.rastreio === null ? '' : ` · rastreio ${d.rastreio}`) +
        (d.rastreio_url === null ? '' : ` · ${d.rastreio_url}`),
    )
  },
}

export const comandosDaLogistica = {
  listar,
  ver,
  avancar,
  cancelar,
  naoEntregue,
  reenviar,
  rastreio,
  planilha,
  envios,
  envio,
  avancarEnvio,
}
export const comandosDoParticipante = { sinalizar }
