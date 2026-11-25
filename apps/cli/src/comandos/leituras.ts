/**
 * Leituras do participante (frente U; S-05; CONTRATO-TELAS S2 a S4, A4 a A7, P1, H2 a H4):
 *
 * - públicas, pela chave publicável e sem sessão: `catalogo`, `regras`, `premios listar`;
 * - logadas, sobre a sessão da CLI da frente A (`--sessao`): `cartela`, `historico cupons|resgates`,
 *   `premios listar --logado` e `cupom ver`.
 *
 * `--json` imprime `{ok, dados}` com os campos do contrato; o texto legível usa os rótulos de `@baly/core/leituras`
 * (o `solicitado` do resgate aparece como "Solicitado ✓ · Aprovado em andamento").
 */
import { parseArgs } from 'node:util'
import { verCupom } from '@baly/core/cupom'
import {
  cartela,
  criarLeiturasPublicas,
  criarLeitorPublico,
  historicoCupons,
  historicoResgates,
  premiosLogado,
  rotuloDaAtividade,
  rotuloDaEtapa,
  rotuloDoCupom,
  rotuloDoResgate,
} from '@baly/core/leituras'
import type { FaixaDoParticipante, ItemHistoricoCupom, PremioPublico } from '@baly/core/leituras'
import type { Comando } from '../comando.ts'
import { ErroDeUso } from '../saida.ts'
import { ambienteDaCli, chamadaComSessao, exigirOpcao, imprimirResultado, OPCOES_COMUNS } from './contaCli.ts'
import { contextoDaSessao, contextoDoServico } from './contaSessao.ts'

const DATA_E_HORA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  dateStyle: 'short',
  timeStyle: 'short',
})
const quando = (iso: string) => DATA_E_HORA.format(new Date(iso))
const pontos = (n: number) => `${String(n)} ${Math.abs(n) === 1 ? 'ponto' : 'pontos'}`
const comSinal = (n: number) => (n > 0 ? `+${String(n)}` : n < 0 ? `−${String(-n)}` : '0')
const dia = (aaaaMmDd: string) => aaaaMmDd.split('-').reverse().join('/')
const HORA_DE_SAO_PAULO = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  dateStyle: 'short',
  timeStyle: 'short',
})
/** Instante ISO (UTC) → `28/02/2027, 23:59` no horário de São Paulo. */
const horaDeSaoPaulo = (iso: string) => HORA_DE_SAO_PAULO.format(new Date(iso))
const NOME_DO_MODELO = { nfce: 'NFC-e', nfe: 'NF-e' } as const

function inteiro(valor: string | undefined, nome: string): number | undefined {
  if (valor === undefined) return undefined
  if (!/^\d{1,15}$/.test(valor)) throw new ErroDeUso(`${nome} precisa ser um número inteiro.`)
  return Number(valor)
}

const OPCOES_DA_LISTA = { ...OPCOES_COMUNS, cursor: { type: 'string' }, limite: { type: 'string' } } as const

function entradaDaLista(values: { cursor?: string | undefined; limite?: string | undefined }) {
  const limite = inteiro(values.limite, '--limite')
  return {
    ...(values.cursor === undefined ? {} : { cursor: values.cursor }),
    ...(limite === undefined ? {} : { limite }),
  }
}

const mais = (cursor: string | null) => (cursor === null ? [] : [`Mais: --cursor ${cursor}`])

/** Leituras públicas: o contexto sintético (ou o das variáveis `BALY_CLI_*`), sem sessão. */
function ambientePublico() {
  const amb = ambienteDaCli()
  return {
    amb,
    leituras: criarLeiturasPublicas(criarLeitorPublico(amb.env)),
    ctx: contextoDoServico(contextoDaSessao(null)),
  }
}

// ── Públicas ───────────────────────────────────────────────────────────────────────────────────────────────────

const catalogo: Comando = {
  uso: 'catalogo [--json]',
  resumo: 'Produtos ativos e pontos (S3), como o site público vê (chave publicável, sem login)',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { json: { type: 'boolean', default: false } } })
    const { amb, leituras, ctx } = ambientePublico()
    const r = await leituras.catalogo(amb.deps, { entrada: {}, ctx })
    return imprimirResultado(r, values.json, (produtos) =>
      [
        'Produtos participantes',
        ...produtos.map(
          (p) =>
            `  ${p.sku.padEnd(8)} ${`${p.nome} ${p.embalagem}`.padEnd(38)} ${pontos(p.pontos)}${p.acelerador ? ' · 2×' : ''}`,
        ),
        `${String(produtos.length)} produtos.`,
      ].join('\n'),
    )
  },
}

const regras: Comando = {
  uso: 'regras [--json]',
  resumo:
    'Regras públicas da campanha (S4): limite diário, fotos, período, fim do cadastro, teto, notas, prazo e termos',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { json: { type: 'boolean', default: false } } })
    const { amb, leituras, ctx } = ambientePublico()
    const r = await leituras.regras(amb.deps, { entrada: {}, ctx })
    return imprimirResultado(r, values.json, (d) =>
      [
        `Até ${String(d.max_cupons_dia)} cupons por dia · ${String(d.max_fotos_cupom)} foto(s) por cupom (até ${String(Math.floor(d.foto_max_bytes / 1_048_576))} MB) · ${d.max_pontos_cupom === null ? 'sem teto de pontos por cupom' : `até ${pontos(d.max_pontos_cupom)} por cupom`}`,
        `Compras de ${dia(d.compras_inicio)} a ${dia(d.compras_fim)} · análise em até ${String(d.prazo_analise_h)} h · a partir de ${String(d.idade_minima)} anos`,
        `Cadastro de notas até ${horaDeSaoPaulo(d.cadastro_fim)} (São Paulo) · até ${pontos(d.max_pontos_cpf)} por CPF · notas aceitas: ${d.modelos_aceitos.map((m) => NOME_DO_MODELO[m]).join(' e ')}`,
        `Termos: regulamento ${d.termos.regulamento} · privacidade ${d.termos.privacidade}`,
        ...(d.suporte_url === null ? [] : [`Suporte: ${d.suporte_url}`]),
      ].join('\n'),
    )
  },
}

function linhaDoPremio(p: PremioPublico): string {
  return `  ${pontos(p.faixa_pontos).padEnd(11)} ${p.nome} (${p.modelo})`
}

/** S-09: a faixa com "atingida" e o brinde do participante (protocolo, status e prazo de postagem). */
function linhaDaFaixa(f: FaixaDoParticipante): string {
  const marca = f.atingida ? '✓' : ' '
  const brinde =
    f.brinde === null
      ? ''
      : ` · ${f.brinde.protocolo} · ${rotuloDoResgate(f.brinde.status)}` +
        (f.brinde.prazo_postagem_ate === null ? '' : ` · postagem até ${quando(f.brinde.prazo_postagem_ate)}`)
  return `  ${marca} ${pontos(f.faixa_pontos).padEnd(11)} ${f.nome} (${f.modelo})${brinde}`
}

const premiosListar: Comando = {
  uso: 'premios listar [--logado] [--json]',
  resumo: 'Faixas de brinde ativas (S2, sem estoque); com --logado, pela sessão, atingidas e com o brinde (P1)',
  async executar({ args }) {
    const { values } = parseArgs({
      args: [...args],
      options: { ...OPCOES_COMUNS, logado: { type: 'boolean', default: false } },
    })
    if (values.logado) {
      const amb = ambienteDaCli()
      const { token, ctx } = chamadaComSessao(amb.pasta, values.sessao)
      return imprimirResultado(await premiosLogado(amb.deps, { entrada: {}, token, ctx }), values.json, (lista) =>
        lista.length === 0 ? 'Nenhuma faixa ativa.' : ['Faixas', ...lista.map(linhaDaFaixa)].join('\n'),
      )
    }
    const { amb, leituras, ctx } = ambientePublico()
    return imprimirResultado(await leituras.premios(amb.deps, { entrada: {}, ctx }), values.json, (lista) =>
      lista.length === 0 ? 'Nenhuma faixa ativa.' : ['Faixas', ...lista.map(linhaDoPremio)].join('\n'),
    )
  },
}

// ── Logadas ────────────────────────────────────────────────────────────────────────────────────────────────────

const cartelaDoParticipante: Comando = {
  uso: 'cartela [--json]',
  resumo: 'Cartela (S-09): acumulado até o teto, em análise, as faixas com os brindes, a próxima faixa e a atividade',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { ...OPCOES_COMUNS } })
    const amb = ambienteDaCli()
    const { token, ctx } = chamadaComSessao(amb.pasta, values.sessao)
    const r = await cartela(amb.deps, { entrada: {}, token, ctx })
    return imprimirResultado(r, values.json, (d) =>
      [
        `Acumulado: ${String(d.acumulado)} de ${pontos(d.teto)} · +${String(d.em_analise)} em análise` +
          (d.pontos_perdidos === 0 ? '' : ` · ${pontos(d.pontos_perdidos)} acima do limite (não creditados)`),
        d.proxima_faixa === null
          ? 'Você já atingiu todas as faixas ativas.'
          : `Próxima faixa: ${d.proxima_faixa.nome} (${pontos(d.proxima_faixa.faixa_pontos)}): faltam ${String(d.proxima_faixa.faltam)}.`,
        ...(d.faixas.length === 0 ? [] : ['Faixas:', ...d.faixas.map(linhaDaFaixa)]),
        'Atividade recente:',
        ...(d.atividade.length === 0
          ? ['  Cadastre seu primeiro cupom para começar a juntar selos.']
          : d.atividade.map(
              (a) => `  ${rotuloDaAtividade(a.tipo, a.status)} · ${a.rotulo} · ${quando(a.em)} · ${comSinal(a.pontos)}`,
            )),
      ].join('\n'),
    )
  },
}

function linhasDoCupom(c: ItemHistoricoCupom): string[] {
  const linhas = [
    `${c.protocolo} · ${rotuloDoCupom(c.status, c.corrigido)} · ${c.loja ?? c.cnpj} (${c.uf}) · emissão ${c.emissao} · ${pontos(c.pontos)} · ${String(c.qtd_total)} itens · enviado ${quando(c.enviado_em)} · chave …${c.chave.slice(-6)}`,
  ]
  if (c.prazo_ate !== null) linhas.push(`   Análise normalmente até ${quando(c.prazo_ate)}.`)
  if (c.motivo !== null) linhas.push(`   Motivo: ${c.motivo}`)
  if (c.pode_reenviar) linhas.push(`   Pode enviar de novo: cupom reenviar --protocolo ${c.protocolo} --foto <foto_id>`)
  // S-14: devolvido pela equipe para correção.
  if (c.devolucao !== null) linhas.push(`   Devolvido para correção: ${c.devolucao.texto} Prazo: ${c.devolucao.ate}`)
  if (c.pode_corrigir)
    linhas.push(`   Corrija: cupom corrigir --protocolo ${c.protocolo} --item sku=qtd… [--foto <foto_id>]`)
  return linhas
}

const historicoDeCupons: Comando = {
  uso: 'historico cupons [--cursor <c>] [--limite 1-200]',
  resumo: 'Cupons enviados (H2), do mais novo para o mais antigo, por cursor',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: OPCOES_DA_LISTA })
    const amb = ambienteDaCli()
    const { token, ctx } = chamadaComSessao(amb.pasta, values.sessao)
    const r = await historicoCupons(amb.deps, { entrada: entradaDaLista(values), token, ctx })
    return imprimirResultado(r, values.json, (d) =>
      d.itens.length === 0 && d.proximo_cursor === null
        ? 'Nenhum cupom ainda.'
        : [...d.itens.flatMap(linhasDoCupom), ...mais(d.proximo_cursor)].join('\n'),
    )
  },
}

const historicoDeResgates: Comando = {
  uso: 'historico resgates [--cursor <c>] [--limite 1-200]',
  resumo: 'Brindes (H4, S-09) com a faixa, o prazo de postagem, a linha do tempo e o rastreio, por cursor',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: OPCOES_DA_LISTA })
    const amb = ambienteDaCli()
    const { token, ctx } = chamadaComSessao(amb.pasta, values.sessao)
    const r = await historicoResgates(amb.deps, { entrada: entradaDaLista(values), token, ctx })
    return imprimirResultado(r, values.json, (d) =>
      d.itens.length === 0 && d.proximo_cursor === null
        ? 'Nenhum brinde ainda.'
        : [
            ...d.itens.flatMap((g) => [
              `${g.protocolo} · ${rotuloDoResgate(g.status)} · ${g.premio.nome} (${g.premio.modelo}) · faixa de ${pontos(g.faixa_pontos)} · ${quando(g.em)}` +
                (g.prazo_postagem_ate === null ? '' : ` · postagem até ${quando(g.prazo_postagem_ate)}`),
              `   Linha do tempo: ${g.eventos.map((e) => `${rotuloDaEtapa(e.status)} ${quando(e.em)}`).join(' → ')}`,
              ...(g.rastreio === null ? [] : [`   Rastreio: ${g.rastreio}`]),
            ]),
            ...mais(d.proximo_cursor),
          ].join('\n'),
    )
  },
}

const cupomVer: Comando = {
  uso: 'cupom ver --id <C-123>',
  resumo: 'Um cupom do histórico (H2), pelo protocolo',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { ...OPCOES_COMUNS, id: { type: 'string' } } })
    const id = exigirOpcao(values.id, '--id')
    const amb = ambienteDaCli()
    const { token, ctx } = chamadaComSessao(amb.pasta, values.sessao)
    const r = await verCupom(amb.deps, { entrada: { id }, token, ctx })
    return imprimirResultado(r, values.json, (c) => linhasDoCupom(c).join('\n'))
  },
}

export const comandosDasLeituras = {
  catalogo,
  regras,
  premiosListar,
  cartela: cartelaDoParticipante,
  historicoCupons: historicoDeCupons,
  historicoResgates: historicoDeResgates,
  cupomVer,
}
