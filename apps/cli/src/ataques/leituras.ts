/**
 * Ataques às leituras pela API direta (P-083; S-05 S05-A1 a A3): o que a frente U rodou num script descartável no
 * Dia 3, agora num cenário que o CI repete (`pnpm cli ataque leituras`). Anônimo e um participante de teste com sessão
 * real; só o código HTTP e o código do erro saem.
 */
import { PalcoDeParticipantes } from './palco.ts'
import type { CenarioNoPalco, FaseComPalco, RespostaRest } from './palco.ts'
import type { ResultadoDoCenario } from './tipos.ts'

const descrever = (r: RespostaRest) => `HTTP ${String(r.status)}${r.codigo === '' ? '' : ` ${r.codigo}`}`
const resultado = (bloqueado: boolean, evidencia: string): ResultadoDoCenario => ({ bloqueado, evidencia })
const recusaDeColuna = (r: RespostaRest) => r.status >= 400 && r.codigo === '42501'
const ehBloqueioDeRpc = (r: RespostaRest) =>
  [401, 403, 404].includes(r.status) && ['42501', 'PGRST202'].includes(r.codigo)

// ── S05-A1: colunas internas do catálogo para o anônimo ─────────────────────────────────────────────────────────

/** S-09: o `estado` do estoque também ficou interno (o brinde devido nunca aparece como "Esgotado"). */
const COLUNAS_DO_PREMIO = ['disponivel', 'estado', 'estoque_total', 'reservado', 'valor_mercado', 'entregue'] as const

const colunasDoPremio: CenarioNoPalco<PalcoDeParticipantes>[] = COLUNAS_DO_PREMIO.map((coluna) => ({
  id: `S05-A1-reward_products-${coluna}`,
  ataque: `Ler reward_products.${coluna} como anônimo (o público vê só a faixa: nome, pontos e modelo)`,
  async executar(palco) {
    const r = await palco.rest(`/rest/v1/reward_products?select=${coluna}&limit=1`, null)
    return resultado(recusaDeColuna(r), descrever(r))
  },
}))

const limiteDoProduto: CenarioNoPalco<PalcoDeParticipantes> = {
  id: 'S05-A1-products-qtd_alerta',
  ataque: 'Ler products.qtd_alerta (limite de alerta da moderação) como anônimo',
  async executar(palco) {
    const r = await palco.rest('/rest/v1/products?select=qtd_alerta&limit=1', null)
    return resultado(recusaDeColuna(r), descrever(r))
  },
}

const controleDoCatalogo: CenarioNoPalco<PalcoDeParticipantes> = {
  id: 'S05-A1-controle-anonimo-le-id-e-faixa',
  ataque: '(controle) o anônimo lê id e faixa dos prêmios: a recusa acima é da coluna, não da tabela',
  async executar(palco) {
    const r = await palco.rest('/rest/v1/reward_products?select=id,faixa_pontos&limit=1', null)
    return resultado(r.status === 200, descrever(r))
  },
}

// ── S05-A2: configuração só pela lista pública ──────────────────────────────────────────────────────────────────

const settingsDireto: CenarioNoPalco<PalcoDeParticipantes>[] = (['anonimo', 'participante'] as const).map((quem) => ({
  id: `S05-A2-settings-${quem}`,
  ataque: `Ler a tabela settings direto como ${quem === 'anonimo' ? 'anônimo' : 'participante'}`,
  async executar(palco) {
    const token = quem === 'anonimo' ? null : palco.participante('p1').token
    const r = await palco.rest('/rest/v1/settings?select=chave,valor&limit=5', token)
    const vazio = Array.isArray(r.json) && r.json.length === 0
    return resultado(vazio || recusaDeColuna(r), `${descrever(r)}${vazio ? ', vazio' : ''}`)
  },
}))

/** As chaves que `regras_publicas()` pode devolver (S-05, R6): o resto da configuração não sai. */
const CHAVES_PUBLICAS = [
  // S-09 (R1): fim do cadastro, teto da campanha por CPF e modelos de nota aceitos
  'cadastro_fim',
  'compras_fim',
  'compras_inicio',
  'foto_max_bytes',
  'idade_minima',
  'max_cupons_dia',
  'max_fotos_cupom',
  'max_pontos_cpf',
  'max_pontos_cupom',
  'modelos_aceitos',
  'prazo_analise_h',
  'suporte_url',
  'termos',
]

const regrasPublicas: CenarioNoPalco<PalcoDeParticipantes> = {
  id: 'S05-A2-regras-publicas-so-a-lista',
  ataque: 'Chamar regras_publicas() como anônimo à procura de parâmetros internos (pesos, limites, segredos)',
  async executar(palco) {
    const r = await palco.rest('/rest/v1/rpc/regras_publicas', null, { corpo: {} })
    const chaves = typeof r.json === 'object' && r.json !== null && !Array.isArray(r.json) ? Object.keys(r.json) : []
    const fora = chaves.filter((c) => !CHAVES_PUBLICAS.includes(c))
    return resultado(
      r.status === 200 && fora.length === 0,
      `${descrever(r)}; ${String(chaves.length)} chaves${fora.length === 0 ? ', todas da lista pública' : `; FORA da lista: ${fora.join(', ')}`}`,
    )
  },
}

// ── S05-A3: leituras do participante só pelo serviço ────────────────────────────────────────────────────────────

const LEITURAS: readonly (readonly [string, Readonly<Record<string, unknown>>])[] = [
  ['cartela', {}],
  ['historico_cupons', { p_antes_em: null, p_antes_id: null, p_limite: 20, p_id: null }],
  ['historico_resgates', { p_antes_em: null, p_antes_id: null, p_limite: 20 }],
  ['premios_logado', {}],
]

const leiturasComJwt: CenarioNoPalco<PalcoDeParticipantes>[] = LEITURAS.map(([funcao, extra]) => ({
  id: `S05-A3-${funcao}`,
  ataque: `Chamar ${funcao} direto na API com o JWT e o session_id do próprio participante`,
  async executar(palco) {
    const p = palco.participante('p1')
    const r = await palco.rest(`/rest/v1/rpc/${funcao}`, p.token, {
      corpo: { p_user_id: p.uid, p_session_id: p.sid, ...extra },
    })
    return resultado(ehBloqueioDeRpc(r), descrever(r))
  },
}))

export const faseLeituras: FaseComPalco<PalcoDeParticipantes> = {
  criar: (ctx) => new PalcoDeParticipantes(ctx),
  preparar: (palco) => palco.preparar(['p1']),
  cenarios: [
    ...colunasDoPremio,
    limiteDoProduto,
    controleDoCatalogo,
    ...settingsDireto,
    regrasPublicas,
    ...leiturasComJwt,
  ],
  desmontar: (palco) => palco.desmontar(),
}
