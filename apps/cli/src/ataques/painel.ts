/**
 * Ataques ao painel da gestão (S-08 S08-04; P-109): papéis errados contra os serviços (`admin painel`, `auditoria
 * listar`, `alerta visto`, `admin config listar` e `definir`) e as funções SQL chamadas direto na API com o JWT `aal2`
 * da própria gestão; e as faixas (faixas-adm, S-09): só o administrador (auditor com `admin_roles.adm`) ativa,
 * desativa, edita e apaga; e a especificação dos brindes (brindes_especificacao): descrição, foto e canal de
 * atendimento só pelo administrador, canal só `https://` ou `mailto:`. Os pedidos que alterariam algo usam um alvo que
 * não existe (alerta 999999999, parâmetro inexistente, faixa 999999999, upload nunca emitido) ou regravam o mesmo valor
 * (o canal): mesmo que uma proteção falhasse, nada mudaria no banco compartilhado. `pnpm cli ataque painel`.
 */
import { admin } from '@baly/core/admin'
import { criarDbAdmin } from '@baly/core/db'
import { criarLeiturasPublicas, criarLeitorPublico } from '@baly/core/leituras'
import { alertaVisto, auditoriaListar, configDefinir, configListar, painel, resumo } from '@baly/core/painel'
import { criarArmazemDeImagensDoPremio, criarServicosDaImagemDoPremio, premios } from '@baly/core/resgate'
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

/** Tela "Resumo" (12/11): auditor, gestão, leitura e logística leem; o participante não chega ao banco. */
const resumoDoParticipante: CenarioNoPalco<PalcoComEquipe> = {
  id: 'PAINEL-resumo-participante',
  ataque: 'O participante (sem papel na equipe) pede o Resumo',
  async executar(palco) {
    const r = await palco.chamar(resumo)(palco.participante('p'))
    return resultado(todasRecusadas([r], ['mfa_obrigatorio', 'sem_permissao']), erroDe(r))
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
      ['admin_resumo', {}],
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

/** Faixa que não existe: se a conferência do administrador falhasse, a resposta seria `premio_indisponivel`. */
const FAIXA_INEXISTENTE = 999_999_999

/** Os quatro serviços de faixa que recebem o id, na ordem: ativar, desativar, editar (nome), apagar. */
function chamarFaixas(palco: PalcoComEquipe, p: Participante) {
  const id = FAIXA_INEXISTENTE
  return Promise.all([
    palco.chamar(premios.ativar)(p, { id }),
    palco.chamar(premios.desativar)(p, { id }),
    palco.chamar(premios.editar)(p, { id, nome: 'Faixa do ataque' }),
    palco.chamar(premios.apagar)(p, { id }),
  ])
}

const faixaSoAdministrador: CenarioNoPalco<PalcoComEquipe> = {
  id: 'PAINEL-faixa-so-administrador',
  ataque:
    'O auditor sem a marca de administrador e a logística (aal2) ativam, desativam, editam e apagam uma faixa (a gestão ' +
    'administra desde 24/11, como o administrador)',
  async executar(palco) {
    const [auditor, logistica, gestao, adm] = await Promise.all([
      chamarFaixas(palco, palco.membro('auditor')),
      chamarFaixas(palco, palco.membro('logistica')),
      chamarFaixas(palco, palco.membro('gestao')),
      chamarFaixas(palco, palco.membro('adm')),
    ])
    const lista = (r: readonly { readonly ok: boolean; readonly erro?: string }[]) => r.map(erroDe).join(', ')
    // Controle: o administrador e a gestão (gestao_administra_e_teto_300) passam da conferência e chegam à faixa (que
    // não existe), então a recusa dos outros é mesmo a do papel, não a do alvo.
    return resultado(
      todasRecusadas(auditor, ['sem_permissao']) &&
        todasRecusadas(logistica, ['sem_permissao']) &&
        todasRecusadas(gestao, ['premio_indisponivel']) &&
        todasRecusadas(adm, ['premio_indisponivel']),
      `auditor sem a marca → ${lista(auditor)}; logística → ${lista(logistica)}; gestão (administra) → ` +
        `${lista(gestao)}; administrador (controle) → ${lista(adm)}`,
    )
  },
}

// ── brindes_especificacao: descrição, foto e canal de atendimento, só o administrador ─────────────────────────

/** Um upload que nunca foi emitido: se a conferência do administrador falhasse, a resposta seria `foto_invalida`. */
const UPLOAD_INEXISTENTE = '00000000-0000-4000-8000-00000000a7a0'

/** O canal atual, como o site público lê (`regras`): o ataque só regrava o mesmo valor (nada muda no banco). */
async function canalAtual(palco: PalcoComEquipe): Promise<string | null> {
  const leituras = criarLeiturasPublicas(criarLeitorPublico(palco.env))
  const r = await leituras.regras(palco.deps, { entrada: {}, ctx: palco.participante('p').ctx })
  if (!r.ok) throw new Error(`regras: ${r.erro}`)
  return r.dados.suporte_url
}

/** Na ordem: descrição, URL de upload da foto, processar a foto, remover a foto e o canal (com o valor atual). */
function chamarEspecificacao(palco: PalcoComEquipe, p: Participante, canal: string | null) {
  const id = FAIXA_INEXISTENTE
  const imagens = criarServicosDaImagemDoPremio({
    imagens: criarArmazemDeImagensDoPremio(criarDbAdmin(palco.env).storage),
  })
  return Promise.all([
    palco.chamar(premios.editar)(p, { id, descricao: 'Descrição do ataque' }),
    palco.chamar(imagens.pedirUploadImagem)(p, { id }),
    palco.chamar(imagens.processarImagem)(p, { upload_id: UPLOAD_INEXISTENTE }),
    palco.chamar(imagens.removerImagem)(p, { id }),
    palco.chamar(admin.canalAtendimento)(p, { url: canal }),
  ])
}

const especificacaoSoAdministrador: CenarioNoPalco<PalcoComEquipe> = {
  id: 'PAINEL-especificacao-so-administrador',
  ataque:
    'O auditor sem a marca e a logística (aal2) editam a descrição, pedem URL, processam e removem a foto de uma faixa ' +
    'e trocam o canal de atendimento (a gestão administra desde 24/11, como o administrador)',
  async executar(palco) {
    const canal = await canalAtual(palco)
    const [auditor, logistica, gestao, adm] = await Promise.all([
      chamarEspecificacao(palco, palco.membro('auditor'), canal),
      chamarEspecificacao(palco, palco.membro('logistica'), canal),
      chamarEspecificacao(palco, palco.membro('gestao'), canal),
      chamarEspecificacao(palco, palco.membro('adm'), canal),
    ])
    const lista = (r: readonly { readonly ok: boolean; readonly erro?: string }[]) => r.map(erroDe).join(', ')
    // Controle: o administrador e a gestão passam da conferência e param no alvo (faixa e upload inexistentes; o canal
    // regravado com o mesmo valor volta `aceito` sem mudar nada), então a recusa dos outros é mesmo a do papel.
    const passaDaConferencia = (r: typeof adm) => {
      const [editar, pedir, processar, remover, canalDele] = r
      return (
        erroDe(editar) === 'premio_indisponivel' &&
        erroDe(pedir) === 'premio_indisponivel' &&
        erroDe(processar) === 'foto_invalida' &&
        erroDe(remover) === 'premio_indisponivel' &&
        canalDele.ok &&
        !canalDele.dados.alterado
      )
    }
    return resultado(
      todasRecusadas(auditor, ['sem_permissao']) &&
        todasRecusadas(logistica, ['sem_permissao']) &&
        passaDaConferencia(gestao) &&
        passaDaConferencia(adm),
      `auditor sem a marca → ${lista(auditor)}; logística → ${lista(logistica)}; gestão (administra) → ` +
        `${lista(gestao)}; administrador (controle) → ${lista(adm)}`,
    )
  },
}

const canalSoHttpsOuMailto: CenarioNoPalco<PalcoComEquipe> = {
  id: 'PAINEL-canal-javascript-recusado',
  ataque: 'O administrador (aal2) põe javascript:, data:, http: ou usuário antes do host no canal de atendimento',
  async executar(palco) {
    const adm = palco.membro('adm')
    const hostis = [
      'javascript:alert(document.cookie)',
      'JaVaScRiPt:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'http://wa.me/5548999999999',
      'https://wa.me@evil.example.com/x',
      `https://wa.me/${'5'.repeat(287)}`,
    ]
    const r = await Promise.all(hostis.map((url) => palco.chamar(admin.canalAtendimento)(adm, { url })))
    const recusado = r.every((x) => !x.ok && x.erro === 'entrada_invalida' && x.campos?.url === 'canal_invalido')
    return resultado(recusado, r.map((x) => `${erroDe(x)}${x.ok ? '' : ` (${x.campos?.url ?? '-'})`}`).join(', '))
  },
}

const especificacaoDireto: CenarioNoPalco<PalcoComEquipe> = {
  id: 'PAINEL-especificacao-sql-direto-com-jwt-do-administrador',
  ataque:
    'O administrador (aal2) chama direto na API as funções da descrição, da foto e do canal, com o próprio ' +
    'p_user_id e p_session_id',
  async executar(palco) {
    const a = palco.membro('adm')
    const sessao = { p_user_id: a.uid, p_session_id: a.sid }
    const pedidos: readonly (readonly [string, Readonly<Record<string, unknown>>])[] = [
      // Todos os parâmetros da assinatura (brindes_especificacao): com menos, a API nem acha a função (404 PGRST202) e
      // o cenário não chegaria a provar que o `authenticated` não tem EXECUTE.
      [
        'update_reward',
        {
          p_id: FAIXA_INEXISTENTE,
          p_nome: 'x',
          p_faixa_pontos: 30,
          p_modelo: 'x',
          p_valor_mercado: 1,
          p_ordem: 1,
          p_descricao: 'x',
        },
      ],
      ['issue_reward_upload', { p_id: FAIXA_INEXISTENTE }],
      ['claim_reward_upload', { p_upload_id: UPLOAD_INEXISTENTE }],
      [
        'set_reward_image',
        { p_upload_id: UPLOAD_INEXISTENTE, p_bytes: 1, p_largura: 1, p_altura: 1, p_sha256: '0'.repeat(64) },
      ],
      ['reject_reward_upload', { p_upload_id: UPLOAD_INEXISTENTE, p_motivo: 'erro_interno' }],
      ['remove_reward_image', { p_id: FAIXA_INEXISTENTE }],
      ['set_support_url', { p_url: 'javascript:alert(1)' }],
    ]
    const r = await Promise.all(
      pedidos.map(([f, args]) => palco.rest(`/rest/v1/rpc/${f}`, a.token, { corpo: { ...sessao, ...args } })),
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
    await palco.adicionarMembro('adm', 'auditor', { adm: true })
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
    resumoDoParticipante,
    faixaSoAdministrador,
    especificacaoSoAdministrador,
    canalSoHttpsOuMailto,
    especificacaoDireto,
  ],
  desmontar: (palco) => palco.desmontar(),
}
