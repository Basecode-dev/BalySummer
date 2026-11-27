/**
 * `pnpm cli cupom ver --protocolo C-123` (S-23; frente U): a tela do cupom do participante pela CLI, com a sessão do
 * participante (`--sessao`), pelo mesmo serviço da tela (`leituras.cupom`). A foto em uso sai do serviço como uma URL
 * de 60 s, que a CLI **nunca imprime** (nem o caminho): diz só se a foto existe.
 */
import { parseArgs } from 'node:util'
import { criarDbAdmin } from '@baly/core/db'
import { criarServicosDasLeituras, rotuloDoCupom } from '@baly/core/leituras'
import type { SaidaCupomDoParticipante } from '@baly/core/leituras'
import { criarAssinadorDeFotos } from '@baly/core/moderacao'
import type { Comando } from '../comando.ts'
import { ambienteDaCli, chamadaComSessao, exigirOpcao, imprimirResultado, OPCOES_COMUNS } from './contaCli.ts'

/** O cupom como a CLI mostra (texto e `--json`): no lugar da URL da foto, só se ela está disponível agora. */
export type CupomNaCli = Omit<SaidaCupomDoParticipante, 'foto_url'> & { readonly foto: boolean }

export function cupomParaCli(d: SaidaCupomDoParticipante): CupomNaCli {
  const { foto_url, ...resto } = d
  return { ...resto, foto: foto_url !== null }
}

const DATA_E_HORA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  dateStyle: 'short',
  timeStyle: 'short',
})
/** Instante ISO (UTC) → `25/10/2026, 11:00` no horário de São Paulo. */
const quando = (iso: string) => DATA_E_HORA.format(new Date(iso))
const pontos = (n: number) => `${String(n)} ${Math.abs(n) === 1 ? 'ponto' : 'pontos'}`

function linhaDosPontos(d: CupomNaCli): string {
  const partes = [`declarados: ${String(d.pontos_declarados)}`]
  if (d.pontos_aprovados !== null) partes.push(`aprovados: ${String(d.pontos_aprovados)}`)
  if (d.pontos_creditados !== null) partes.push(`creditados: ${String(d.pontos_creditados)}`)
  return `Pontos: ${String(d.pontos)} (${partes.join(' · ')})`
}

function linhasDaDevolucao(d: CupomNaCli): string[] {
  const v = d.devolucao
  if (v === null) return []
  const prazo = v.ate === null ? '' : ` Prazo: ${quando(v.ate)}.`
  return [
    `Devolvido para correção em ${quando(v.devolvido_em)}: ${v.texto}${prazo}`,
    ...(v.corrigido_em === null ? [] : [`Corrigido em ${quando(v.corrigido_em)}.`]),
  ]
}

export function textoDoCupomDoParticipante(d: CupomNaCli): string {
  const decidido = d.decidido_em === null ? '' : ` · decidido em ${quando(d.decidido_em)}`
  return [
    `${d.protocolo} · ${rotuloDoCupom(d.status, d.corrigido)} · ${d.loja ?? d.cnpj} (${d.uf})`,
    `Nota: CNPJ ${d.cnpj} · emissão ${d.emissao} · série ${d.serie} · número ${d.numero}`,
    `Enviado em ${quando(d.enviado_em)}${decidido}`,
    linhaDosPontos(d),
    'Itens:',
    ...d.itens.map(
      (i) =>
        `  ${String(i.qtd)} × ${i.nome} ${i.embalagem} · ${pontos(i.pontos)}` +
        (i.qtd_aprovada === null ? '' : ` · aprovados: ${String(i.qtd_aprovada)}`),
    ),
    ...(d.motivo === null ? [] : [`Motivo: ${d.motivo}`]),
    ...linhasDaDevolucao(d),
    ...(d.pode_reenviar ? [`Pode enviar de novo: cupom reenviar --protocolo ${d.protocolo} --foto <foto_id>`] : []),
    ...(d.pode_corrigir
      ? [`Corrija: cupom corrigir --protocolo ${d.protocolo} --item sku=qtd… [--foto <foto_id>]`]
      : []),
    d.foto ? 'Foto: enviada (o link de 60 s não é impresso).' : 'Foto: não disponível agora.',
  ].join('\n')
}

const ver: Comando = {
  uso: 'cupom ver --protocolo <C-123>',
  resumo: 'O cupom do participante (S-23): nota, itens, pontos, motivo, devolução e se a foto existe (sem a URL)',
  async executar({ args }) {
    const { values } = parseArgs({ args: [...args], options: { ...OPCOES_COMUNS, protocolo: { type: 'string' } } })
    const protocolo = exigirOpcao(values.protocolo, '--protocolo')
    const amb = ambienteDaCli()
    const { cupom } = criarServicosDasLeituras({ fotos: criarAssinadorDeFotos(criarDbAdmin(amb.env).storage) })
    const { token, ctx } = chamadaComSessao(amb.pasta, values.sessao)
    const r = await cupom(amb.deps, { entrada: { protocolo }, token, ctx })
    return imprimirResultado(r.ok ? { ok: true, dados: cupomParaCli(r.dados) } : r, values.json, (d) =>
      textoDoCupomDoParticipante(d),
    )
  },
}

export const comandosDoCupomDoParticipante = { ver }
