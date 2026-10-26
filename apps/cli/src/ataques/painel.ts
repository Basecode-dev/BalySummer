/**
 * Ataques ao painel da gestão (S-08 S08-04; P-109): papéis errados contra os serviços (`admin painel`, `auditoria
 * listar`, `alerta visto`, `admin config listar` e `definir`) e as funções SQL chamadas direto na API com o JWT `aal2`
 * da própria gestão. Os pedidos que alterariam algo usam um alvo que não existe (alerta 999999999, parâmetro
 * inexistente): mesmo que uma proteção falhasse, nada mudaria no banco compartilhado. `pnpm cli ataque painel`.
 */
import { alertaVisto, auditoriaListar, configDefinir, configListar, painel } from '@baly/core/painel'
import { erroDe, PalcoComEquipe, resultado, todasRecusadas } from './equipe.ts'
import type { CenarioNoPalco, FaseComPalco, Participante, RespostaRest } from './palco.ts'

/** Os cinco serviços, na ordem: painel, auditoria, alerta visto, config listar, config definir. */
function chamarTodos(palco: PalcoComEquipe, p: Participante) {
  return Promise.all([
    palco.chamar(painel)(p),
    palco.chamar(auditoriaListar)(p),
    palco.chamar(alertaVisto)(p, { id: 999_999_999 }),
    palco.chamar(configListar)(p),
    palco.chamar(configDefinir)(p, { chave: 'parametro_inexistente_do_ataque', valor: true }),
  ])
}

const papelErrado = (rotulo: string, quem: string, esperado: string): CenarioNoPalco<PalcoComEquipe> => ({
  id: `PAINEL-${rotulo}`,
  ataque: `${quem} chama os cinco serviços do painel`,
  async executar(palco) {
    const r = await chamarTodos(palco, rotulo === 'participante' ? palco.participante('p') : palco.membro(rotulo))
    return resultado(todasRecusadas(r, [esperado]), r.map(erroDe).join(', '))
  },
})

const leituraSoLe: CenarioNoPalco<PalcoComEquipe> = {
  id: 'PAINEL-leitura-so-le',
  ataque: 'A leitura (aal2) marca alerta como visto, lista e muda a configuração (e lê o painel e a auditoria)',
  async executar(palco) {
    const [ver, auditoria, ...gestao] = await chamarTodos(palco, palco.membro('leitura'))
    return resultado(
      ver.ok && auditoria.ok && todasRecusadas(gestao, ['sem_permissao']),
      `painel → ${erroDe(ver)}; auditoria → ${erroDe(auditoria)}; só da gestão → ${gestao.map(erroDe).join(', ')}`,
    )
  },
}

/** Recusa do próprio Postgres por falta de EXECUTE (como na matriz), não um erro de dentro da função. */
const semExecute = (r: RespostaRest) => [401, 403].includes(r.status) && r.codigo === '42501'

const chamadaDireta: CenarioNoPalco<PalcoComEquipe> = {
  id: 'PAINEL-funcoes-sql-direto-com-jwt-da-gestao',
  ataque: 'A gestão (aal2) chama as funções do painel direto na API, com o próprio p_actor e p_session_id',
  async executar(palco) {
    const g = palco.membro('gestao')
    const sessao = { p_actor: g.uid, p_session_id: g.sid }
    const pedidos: readonly (readonly [string, Readonly<Record<string, unknown>>])[] = [
      ['admin_dashboard', {}],
      ['audit_list', { p_de: null, p_ate: null, p_alertas: false, p_pendentes: false, p_antes_de: null, p_limite: 5 }],
      ['audit_alert_seen', { p_id: 999_999_999 }],
      ['settings_list_staff', {}],
      ['set_setting', { p_chave: 'parametro_inexistente_do_ataque', p_valor: true }],
    ]
    const r = await Promise.all(
      pedidos.map(([f, args]) => palco.rest(`/rest/v1/rpc/${f}`, g.token, { corpo: { ...sessao, ...args } })),
    )
    return resultado(
      r.every(semExecute),
      pedidos.map(([f], i) => `${f} → HTTP ${String(r[i]?.status)} ${r[i]?.codigo ?? ''}`).join('; '),
    )
  },
}

export const fasePainel: FaseComPalco<PalcoComEquipe> = {
  criar: (ctx) => new PalcoComEquipe(ctx),
  async preparar(palco) {
    await palco.preparar(['p'])
    await palco.adicionarMembro('auditor', 'auditor')
    await palco.adicionarMembro('logistica', 'logistica')
    await palco.adicionarMembro('leitura', 'leitura')
    await palco.adicionarMembro('gestao', 'gestao')
    await palco.adicionarMembro('gestao-aal1', 'gestao', { aal: 'aal1' })
  },
  cenarios: [
    papelErrado('participante', 'O participante (sem papel)', 'mfa_obrigatorio'),
    papelErrado('auditor', 'O auditor (aal2)', 'sem_permissao'),
    papelErrado('logistica', 'A logística (aal2)', 'sem_permissao'),
    papelErrado('gestao-aal1', 'A gestão sem TOTP (aal1)', 'mfa_obrigatorio'),
    leituraSoLe,
    chamadaDireta,
  ],
  desmontar: (palco) => palco.desmontar(),
}
