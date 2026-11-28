import { describe, expect, test, vi } from 'vitest'
import { gerarChave, sorteioComSemente } from '../nfce/sintetico.ts'
import { falha } from '../nucleo/erros.ts'
import type { CodigoErro } from '../nucleo/erros.ts'
import { codigoDoErroSql, codigoDoMotivoSql } from '../nucleo/mapaSql.ts'
import { ehCodigoErro, mensagens, sinais as textosDosSinais } from '../nucleo/mensagens.ts'
import type { Servico } from '../nucleo/servico.ts'
import {
  argsDe,
  assinadorDublado,
  CAMINHO,
  CHAVE,
  contexto,
  CPF_CIFRADO,
  cripto,
  CPF_DO_PARTICIPANTE,
  cupomParaRevisao,
  DONO,
  dublesDaModeracao,
  excecaoSql,
  FOTO,
  okSql,
  recusaSql,
  TOKEN,
  URL_ASSINADA,
} from './dubles.fixture.ts'
import type { RespostaDublada } from './dubles.fixture.ts'
import type { UrlDeLeitura } from './index.ts'
import {
  abrir,
  criarAssinadorDeFotos,
  criarServicosDaModeracao,
  decidir,
  entradaDecidir,
  ficha,
  fila,
  FUNCOES_SQL_DA_MODERACAO as F,
  MOTIVOS_INTERNOS,
  motivos,
  proximo,
  SINAIS,
  textoDoSinal,
  VALIDADE_DA_URL_DA_FOTO_S,
  ver,
} from './index.ts'

type Dubles = ReturnType<typeof dublesDaModeracao>

function chamar<S, C extends CodigoErro>(servico: Servico<S, C>, deps: Dubles['deps'], entrada: unknown) {
  return servico(deps, { entrada, token: TOKEN, ctx: contexto() })
}

async function rodar<S, C extends CodigoErro>(
  servico: Servico<S, C>,
  entrada: unknown,
  respostas: Readonly<Record<string, RespostaDublada>> = {},
  opcoes: Parameters<typeof dublesDaModeracao>[1] = {},
) {
  const dubles = dublesDaModeracao(respostas, opcoes)
  const r = await chamar(servico, dubles.deps, entrada)
  return { r, ...dubles }
}

/** Forma real da `moderacao_v2` (`reserva_resposta`): os campos a mais não saem (contrato M2). */
const RESERVA = okSql({
  ok: true,
  id: 123,
  protocolo: 'C-123',
  reservado_ate: '2026-10-25T13:05:00.5+00:00',
  pagina_obrigatoria: true,
})

// ── Pipeline: papel auditor + MFA, registro de acesso, sessão do auditor nas funções (D34) ─────────────────────────

describe('pipeline da moderação (S-06: papel auditor ou gestão + MFA → registro de acesso → função SQL)', () => {
  test('todo serviço exige auditor ou gestão (gestao_audita), registra o acesso e passa p_user_id + p_session_id', async () => {
    const { r, ordem, rpc, auditor, sessao } = await rodar(
      fila,
      {},
      { [F.fila]: okSql({ total: 0, por_sinal: [], mais_antigo_em: null }) },
    )
    expect(r.ok).toBe(true)
    expect(ordem).toEqual(['sessao', 'papel:auditor,gestao', 'acesso:moderacao.fila', `sql:${F.fila}`])
    expect(argsDe(rpc, F.fila)).toEqual({ p_user_id: auditor, p_session_id: sessao })
  })

  test('sessão aal1 → mfa_obrigatorio, sem conferir o papel nem chamar o banco', async () => {
    const { r, ordem } = await rodar(proximo, {}, { [F.proximo]: RESERVA }, { aal: 'aal1' })
    expect(r).toEqual({ ok: false, erro: 'mfa_obrigatorio' })
    expect(ordem).toEqual(['sessao'])
  })

  test('leitura ou logística (papel recusado no banco) → sem_permissao, sem chamar a função', async () => {
    const { r, ordem } = await rodar(decidir, { id: 1, decisao: 'aprovar' }, {}, { papel: falha('sem_permissao') })
    expect(r).toEqual({ ok: false, erro: 'sem_permissao' })
    expect(ordem).toEqual(['sessao', 'papel:auditor,gestao'])
  })

  test('gestao_audita: CADA serviço da moderação confere auditor ou gestão (fila, próximo, abrir, ver, foto, ficha, motivos, decidir)', async () => {
    const foto = criarServicosDaModeracao({ fotos: assinadorDublado().assinador }).foto
    const casos: readonly (readonly [string, (entrada: unknown) => ReturnType<typeof rodar>])[] = [
      ['fila', (e) => rodar(fila, e, {}, { papel: falha('sem_permissao') })],
      ['proximo', (e) => rodar(proximo, e, {}, { papel: falha('sem_permissao') })],
      ['abrir', (e) => rodar(abrir, e, {}, { papel: falha('sem_permissao') })],
      ['ver', (e) => rodar(ver, e, {}, { papel: falha('sem_permissao') })],
      ['foto', (e) => rodar(foto, e, {}, { papel: falha('sem_permissao') })],
      ['ficha', (e) => rodar(ficha, e, {}, { papel: falha('sem_permissao') })],
      ['motivos', (e) => rodar(motivos, e, {}, { papel: falha('sem_permissao') })],
      ['decidir', (e) => rodar(decidir, e, {}, { papel: falha('sem_permissao') })],
    ]
    const entradas: Readonly<Record<string, unknown>> = {
      fila: {},
      proximo: {},
      abrir: { protocolo: 'C-1', motivo: 'conferência pedida pela gestão' },
      ver: { id: 1 },
      foto: { id: 1, foto_id: '0b6c7d2e-0000-4000-8000-000000000001' },
      ficha: { protocolo: 'C-1' },
      motivos: {},
      decidir: { id: 1, decisao: 'aprovar' },
    }
    for (const [nome, chamarServico] of casos) {
      const { r, ordem } = await chamarServico(entradas[nome])
      expect([nome, r]).toEqual([nome, { ok: false, erro: 'sem_permissao' }])
      expect([nome, ordem]).toEqual([nome, ['sessao', 'papel:auditor,gestao']])
    }
  })

  test('sessão da equipe vencida (8 h) → sessao_equipe_expirada', async () => {
    const { r } = await rodar(fila, {}, {}, { papel: falha('sessao_equipe_expirada') })
    expect(r).toEqual({ ok: false, erro: 'sessao_equipe_expirada' })
  })

  test('registro de acesso falhou (Marco Civil) → tente_novamente, sem chamar a função', async () => {
    const { r, ordem } = await rodar(abrir, { protocolo: 'C-1', motivo: 'motivo de teste ok' }, {}, { acesso: false })
    expect(r).toEqual({ ok: false, erro: 'tente_novamente' })
    expect(ordem.some((etapa) => etapa.startsWith('sql:'))).toBe(false)
  })

  test('sem token → nao_autenticado', async () => {
    const { deps } = dublesDaModeracao()
    expect(await fila(deps, { entrada: {}, token: null, ctx: contexto() })).toEqual({
      ok: false,
      erro: 'nao_autenticado',
    })
  })
})

// ── M1 fila ────────────────────────────────────────────────────────────────────────────────────────────────────────

describe('moderacao fila (M1)', () => {
  test('só agregados: total, contagem por sinal conhecido e o mais antigo, em UTC', async () => {
    const { r } = await rodar(
      fila,
      {},
      {
        [F.fila]: okSql({
          total: 7,
          por_sinal: [
            { sinal: 'foto_repetida', quantidade: 2 },
            { sinal: 'sinal_inventado', quantidade: 1 },
          ],
          mais_antigo_em: '2026-10-25T10:00:00+00:00',
          ids: [1, 2, 3],
        }),
      },
    )
    expect(r).toEqual({
      ok: true,
      dados: {
        total: 7,
        por_sinal: [{ sinal: 'foto_repetida', quantidade: 2 }],
        mais_antigo_em: '2026-10-25T10:00:00.000Z',
      },
    })
  })

  test('entrada com campo a mais → entrada_invalida', async () => {
    const { r, rpc } = await rodar(fila, { user_id: DONO })
    expect(r).toMatchObject({ ok: false, erro: 'entrada_invalida' })
    expect(rpc).not.toHaveBeenCalled()
  })
})

// ── M2 próximo e M3 abrir ──────────────────────────────────────────────────────────────────────────────────────────

describe('moderacao proximo (M2)', () => {
  test('sorteio no banco, com o filtro de sinal; devolve id, protocolo e reserva (sem pagina_obrigatoria: contrato M2)', async () => {
    const { r, rpc } = await rodar(proximo, { sinal: 'foto_repetida' }, { [F.proximo]: RESERVA })
    expect(argsDe(rpc, F.proximo)).toMatchObject({ p_sinal: 'foto_repetida' })
    expect(r).toEqual({ ok: true, dados: { id: 123, protocolo: 'C-123', reservado_ate: '2026-10-25T13:05:00.500Z' } })
  })

  test('sem filtro, p_sinal vai nulo; sinal fora da lista → entrada_invalida sem chamar o banco', async () => {
    const semFiltro = await rodar(proximo, {}, { [F.proximo]: RESERVA })
    expect(argsDe(semFiltro.rpc, F.proximo)).toMatchObject({ p_sinal: null })
    const inventado = await rodar(proximo, { sinal: 'risco_alto' }, { [F.proximo]: RESERVA })
    expect(inventado.r).toMatchObject({ ok: false, erro: 'entrada_invalida' })
    expect(inventado.rpc).not.toHaveBeenCalled()
  })

  // fila_mais_antigo (19/11, P-324): o botão "Pegar o mais antigo".
  test('mais_antigo: p_mais_antigo vai true (com ou sem sinal); sem ele, o parâmetro nem vai ao banco', async () => {
    const antigo = await rodar(proximo, { mais_antigo: true }, { [F.proximo]: RESERVA })
    expect(argsDe(antigo.rpc, F.proximo)).toMatchObject({ p_sinal: null, p_mais_antigo: true })
    expect(antigo.r).toMatchObject({ ok: true, dados: { id: 123, protocolo: 'C-123' } })
    const comSinal = await rodar(proximo, { sinal: 'conta_nova', mais_antigo: true }, { [F.proximo]: RESERVA })
    expect(argsDe(comSinal.rpc, F.proximo)).toMatchObject({ p_sinal: 'conta_nova', p_mais_antigo: true })
    const sorteio = await rodar(proximo, { mais_antigo: false }, { [F.proximo]: RESERVA })
    expect(argsDe(sorteio.rpc, F.proximo)).not.toHaveProperty('p_mais_antigo')
    const invalido = await rodar(proximo, { mais_antigo: 'sim' }, { [F.proximo]: RESERVA })
    expect(invalido.r).toMatchObject({ ok: false, erro: 'entrada_invalida' })
    expect(invalido.rpc).not.toHaveBeenCalled()
  })

  test.each([
    ['fila sem elegível (nulo)', okSql(null), 'fila_vazia'],
    ['fila sem elegível (recusa)', recusaSql('queue_empty'), 'fila_vazia'],
    ['reserva vigente', excecaoSql('claim_active'), 'reserva_ativa'],
    ['teto de decisões', recusaSql('decision_cap'), 'teto_decisoes'],
  ])('%s → %s', async (_caso, resposta, codigo) => {
    const { r } = await rodar(proximo, {}, { [F.proximo]: resposta })
    expect(r).toEqual({ ok: false, erro: codigo })
  })
})

describe('moderacao abrir (M3)', () => {
  const motivo10 = 'a'.repeat(10)

  test('protocolo C-123 → p_id 123; o motivo vai sem os espaços das pontas', async () => {
    const { r, rpc } = await rodar(abrir, { protocolo: 'C-123', motivo: `  ${motivo10}  ` }, { [F.abrir]: RESERVA })
    expect(argsDe(rpc, F.abrir)).toMatchObject({ p_id: 123, p_motivo: motivo10 })
    expect(r).toEqual({ ok: true, dados: { id: 123, protocolo: 'C-123', reservado_ate: '2026-10-25T13:05:00.500Z' } })
  })

  test.each([
    ['9 caracteres', 'a'.repeat(9)],
    ['201 caracteres', 'a'.repeat(201)],
    ['só espaços', ' '.repeat(12)],
  ])('motivo com %s → motivo_obrigatorio no campo, sem chamar o banco', async (_caso, texto) => {
    const { r, rpc } = await rodar(abrir, { protocolo: 'C-1', motivo: texto }, { [F.abrir]: RESERVA })
    expect(r).toEqual({ ok: false, erro: 'entrada_invalida', campos: { motivo: 'motivo_obrigatorio' } })
    expect(rpc).not.toHaveBeenCalled()
  })

  test('200 caracteres passa', async () => {
    const { r } = await rodar(abrir, { protocolo: 'C-1', motivo: 'a'.repeat(200) }, { [F.abrir]: RESERVA })
    expect(r.ok).toBe(true)
  })

  test.each(['123', 'C-0', 'C-0123', 'c-123', 'C-1234567890123', 'BALY-2026-000001'])(
    'protocolo %s → entrada_invalida',
    async (protocolo) => {
      const { r, rpc } = await rodar(abrir, { protocolo, motivo: motivo10 }, { [F.abrir]: RESERVA })
      expect(r).toMatchObject({ ok: false, erro: 'entrada_invalida' })
      expect(rpc).not.toHaveBeenCalled()
    },
  )

  test.each([
    [recusaSql('conflict_of_interest'), 'conflito_interesse'],
    [recusaSql('reason_required'), 'motivo_obrigatorio'],
    [excecaoSql('receipt_not_found', 'P0002'), 'cupom_nao_encontrado'],
    [excecaoSql('receipt_not_pending'), 'cupom_ja_decidido'],
    [excecaoSql('receipt_claimed'), 'reservado_por_outro'],
    [excecaoSql('claim_active'), 'reserva_ativa'],
  ])('recusa do banco → %s', async (resposta, codigo) => {
    const { r } = await rodar(abrir, { protocolo: 'C-9', motivo: motivo10 }, { [F.abrir]: resposta })
    expect(r).toEqual({ ok: false, erro: codigo })
  })
})

// ── M4 a M8 ver ────────────────────────────────────────────────────────────────────────────────────────────────────

describe('moderacao ver (M4, M6, M7, M8)', () => {
  test('participante mascarado (S06-V2): nome abreviado e CPF decifrado só para mascarar', async () => {
    const { r } = await rodar(ver, { id: 123 }, { [F.ver]: okSql(cupomParaRevisao()) })
    if (!r.ok) throw new Error(r.erro)
    expect(r.dados.participante).toEqual({
      nome: 'Carlos M.',
      cpf: `***.${CPF_DO_PARTICIPANTE.slice(3, 6)}.${CPF_DO_PARTICIPANTE.slice(6, 9)}-**`,
      uf: 'SP',
      conta_dias: 12,
      email_confirmado_dias: 12,
      cupons_aprovados: 3,
    })
  })

  test('CPF que não abre (AAD de outra linha, cifra corrompida) → oculto, o cupom continua visível e a falha é registrada', async () => {
    const deOutraLinha = cripto.cifrar(CPF_DO_PARTICIPANTE, 'profiles.cpf_enc:outra-linha')
    for (const cpf_enc of [deOutraLinha, 'v1:nao:e:cifra']) {
      const linha = cupomParaRevisao()
      const participante = { ...(linha.participante as Record<string, unknown>), cpf_enc }
      const { r, deps } = await rodar(ver, { id: 123 }, { [F.ver]: okSql({ ...linha, participante }) })
      const { falhou } = deps
      if (!r.ok) throw new Error(r.erro)
      expect(r.dados.participante.cpf).toBe('***.***.***-**')
      expect(falhou).toHaveBeenCalledWith(expect.objectContaining({ detalhe: 'cpf_enc_nao_abre' }))
      expect(JSON.stringify(falhou.mock.calls)).not.toContain(CPF_DO_PARTICIPANTE)
    }
  })

  test('cupom: protocolo, emissão e loja pela chave, chave inteira (para "Copiar chave"), itens, teto e fotos', async () => {
    const { r } = await rodar(ver, { id: 123 }, { [F.ver]: okSql(cupomParaRevisao({ reenvio_de: 99 })) })
    if (!r.ok) throw new Error(r.erro)
    const d = r.dados
    expect(d).toMatchObject({
      id: 123,
      protocolo: 'C-123',
      enviado_em: '2026-10-25T13:00:00.123Z',
      emissao: '10/2026',
      chave: CHAVE,
      reenvio_de: 'C-99',
      risco: 40,
      reservado_ate: '2026-10-25T13:05:00.000Z',
      pontos_declarados: 4,
      teto: null,
      fotos: [{ foto_id: FOTO, ordem: 1 }],
      pagina: { obrigatoria: true, url: 'https://www.nfce.fazenda.sp.gov.br/consulta' },
    })
    expect(d.loja.uf).toBe('SP')
    expect(d.loja.cnpj).toMatch(/^[0-9A-Z]{2}\.[0-9A-Z]{3}\.[0-9A-Z]{3}\/[0-9A-Z]{4}-\d{2}$/)
    expect(d.itens).toHaveLength(2)
  })

  test('sinais com gravidade (peso ≥ 20 é alerta) e só parâmetros numéricos ou protocolo (nunca dado pessoal)', async () => {
    const sinais = [
      { codigo: 'foto_repetida', peso: 40, params: { fotos: 1, protocolo: 'C-77', cpf: '123.456.789-09' } },
      { codigo: 'conta_nova', peso: 10, params: null },
      { codigo: 'conta_sinalizada', peso: 40 },
      { codigo: 'sinal_que_nao_existe', peso: 99, params: {} },
    ]
    const { r } = await rodar(ver, { id: 123 }, { [F.ver]: okSql(cupomParaRevisao({ sinais })) })
    if (!r.ok) throw new Error(r.erro)
    expect(r.dados.sinais).toEqual([
      { codigo: 'foto_repetida', gravidade: 'alerta', params: { fotos: 1, protocolo: 'C-77' } },
      { codigo: 'conta_nova', gravidade: 'info', params: {} },
      { codigo: 'conta_sinalizada', gravidade: 'alerta', params: {} },
    ])
  })

  test('S-09: modelo do documento pela chave (nfce ou nfe), com a página oficial que o banco mandou', async () => {
    const nfce = await rodar(ver, { id: 123 }, { [F.ver]: okSql(cupomParaRevisao()) })
    if (!nfce.r.ok) throw new Error(nfce.r.erro)
    expect(nfce.r.dados.modelo).toBe('nfce')
    const nfe = gerarChave({ aamm: '2611', modelo: '55', sorteio: sorteioComSemente(55) })
    const portal =
      'https://www.nfe.fazenda.gov.br/portal/consultaRecaptcha.aspx?tipoConsulta=resumo&tipoConteudo=7PhJ+gAVw2g='
    const { r } = await rodar(
      ver,
      { id: 123 },
      { [F.ver]: okSql(cupomParaRevisao({ chave: nfe, pagina: { obrigatoria: true, url: portal } })) },
    )
    if (!r.ok) throw new Error(r.erro)
    expect(r.dados).toMatchObject({ chave: nfe, modelo: 'nfe', pagina: { obrigatoria: true, url: portal } })
  })

  test('página sem endereço cadastrado (ou fora de https) → url nula: a tela manda usar o impresso no cupom', async () => {
    for (const url of [null, 'http://site.exemplo.test/consulta', 'javascript:alert(1)']) {
      const { r } = await rodar(
        ver,
        { id: 1 },
        { [F.ver]: okSql(cupomParaRevisao({ pagina: { obrigatoria: false, url } })) },
      )
      if (!r.ok) throw new Error(r.erro)
      expect(r.dados.pagina).toEqual({ obrigatoria: false, url: null })
    }
  })

  test('S06-P16/S06-03: a saída nunca traz caminho, qr_url, *_enc, e-mail, celular, IP, aparelho nem CPF inteiro', async () => {
    const { r } = await rodar(ver, { id: 123 }, { [F.ver]: okSql(cupomParaRevisao()) })
    const texto = JSON.stringify(r)
    for (const proibido of [
      CAMINHO,
      '.jpg',
      'qr_url',
      '_enc',
      CPF_CIFRADO,
      '"email"',
      'teste.local',
      'celular',
      'ip_hash',
      'device_hash',
      DONO,
      CPF_DO_PARTICIPANTE,
    ]) {
      expect(texto).not.toContain(proibido)
    }
  })

  test.each([
    [excecaoSql('receipt_not_claimed'), 'reserva_expirada'],
    [recusaSql('conflict_of_interest'), 'conflito_interesse'],
    [excecaoSql('receipt_not_pending'), 'cupom_ja_decidido'],
  ])('recusa do banco → %s', async (resposta, codigo) => {
    const { r } = await rodar(ver, { id: 5 }, { [F.ver]: resposta })
    expect(r).toEqual({ ok: false, erro: codigo })
  })

  test('resposta do banco fora da forma esperada → erro_interno (nada cru sai)', async () => {
    const { r } = await rodar(ver, { id: 5 }, { [F.ver]: okSql({ id: 5, chave: 'nao-e-chave' }) })
    expect(r).toEqual({ ok: false, erro: 'erro_interno' })
  })
})

// ── M5 foto ────────────────────────────────────────────────────────────────────────────────────────────────────────

describe('moderacao foto (M5; L11; P-171: a vista só depois da URL)', () => {
  const foto = (resultado?: UrlDeLeitura) => {
    const { assinador, urlDeLeitura } = assinadorDublado(resultado)
    return { servico: criarServicosDaModeracao({ fotos: assinador }).foto, urlDeLeitura }
  }
  const CAMINHO_OK = { [F.foto]: okSql({ ok: true, bucket: 'cupons', path: CAMINHO }) }
  const VISTA_OK = { [F.fotoVista]: okSql({ ok: true }) }
  const chamadasDe = (rpc: Dubles['rpc'], funcao: string) => rpc.mock.calls.filter(([nome]) => nome === funcao).length

  test('o banco devolve o caminho só ao serviço, que assina por 60 s e só então grava a vista', async () => {
    const { servico, urlDeLeitura } = foto()
    const { r, rpc, ordem, auditor, sessao } = await rodar(
      servico,
      { id: 123, foto_id: FOTO.toUpperCase() },
      { ...CAMINHO_OK, ...VISTA_OK },
    )
    expect(argsDe(rpc, F.foto)).toEqual({ p_id: 123, p_foto_id: FOTO, p_user_id: auditor, p_session_id: sessao })
    expect(argsDe(rpc, F.fotoVista)).toEqual({ p_id: 123, p_foto_id: FOTO, p_user_id: auditor, p_session_id: sessao })
    expect(urlDeLeitura).toHaveBeenCalledWith(CAMINHO)
    expect(ordem.filter((etapa) => etapa.startsWith('sql:'))).toEqual([`sql:${F.foto}`, `sql:${F.fotoVista}`])
    // A assinatura acontece entre o caminho e a vista.
    const [ordemDoCaminho, ordemDaVista] = rpc.mock.invocationCallOrder
    const [ordemDaAssinatura] = urlDeLeitura.mock.invocationCallOrder
    expect(ordemDaAssinatura).toBeGreaterThan(ordemDoCaminho ?? Infinity)
    expect(ordemDaAssinatura).toBeLessThan(ordemDaVista ?? -Infinity)
    if (!r.ok) throw new Error(r.erro)
    expect(r.dados.url).toBe(URL_ASSINADA)
    const restante = Date.parse(r.dados.expira_em) - Date.now()
    expect(restante).toBeGreaterThan(50_000)
    expect(restante).toBeLessThanOrEqual(60_000)
  })

  test('arquivo ausente do Storage → foto_indisponivel, sem gravar a vista e sem o caminho no registro', async () => {
    const { servico } = foto({ ok: false, motivo: 'ausente' })
    const { r, rpc, deps } = await rodar(servico, { id: 1, foto_id: FOTO }, { ...CAMINHO_OK, ...VISTA_OK })
    expect(r).toEqual({ ok: false, erro: 'foto_indisponivel' })
    expect(chamadasDe(rpc, F.fotoVista)).toBe(0)
    expect(JSON.stringify(deps.falhou.mock.calls)).toContain('ausente')
    expect(JSON.stringify(deps.falhou.mock.calls)).not.toContain(CAMINHO)
    expect(JSON.stringify(deps.falhou.mock.calls)).not.toContain(FOTO)
  })

  test('Storage fora (não assinou) → servico_pausado, sem gravar a vista', async () => {
    const { servico } = foto({ ok: false, motivo: 'indisponivel' })
    const { r, rpc } = await rodar(servico, { id: 1, foto_id: FOTO }, { ...CAMINHO_OK, ...VISTA_OK })
    expect(r).toEqual({ ok: false, erro: 'servico_pausado' })
    expect(chamadasDe(rpc, F.fotoVista)).toBe(0)
  })

  test.each([
    ['reserva vencida entre a assinatura e a vista', 'reserva_expirada', excecaoSql('receipt_not_claimed')],
    ['conflito de interesse na vista (recusa devolvida)', 'conflito_interesse', recusaSql('conflict_of_interest')],
    ['cupom decidido entre a assinatura e a vista', 'cupom_ja_decidido', excecaoSql('receipt_not_pending')],
    ['resposta da vista sem ok', 'erro_interno', okSql({ bucket: 'cupons' })],
  ] as const)('%s → %s, e a URL não sai', async (_caso, erro, resposta) => {
    const { servico } = foto()
    const { r } = await rodar(servico, { id: 1, foto_id: FOTO }, { ...CAMINHO_OK, [F.fotoVista]: resposta })
    expect(r).toEqual({ ok: false, erro })
  })

  test.each([
    ['caminho de outra foto', `${DONO}/dddddddd-0000-4000-8000-000000000004.jpg`],
    ['caminho fora do formato', '../../outro-bucket/x.jpg'],
    ['caminho com barra no começo', `/${CAMINHO}`],
  ])('%s → erro_interno, sem assinar, sem gravar a vista e sem registrar o caminho', async (_caso, path) => {
    const { servico, urlDeLeitura } = foto()
    const { r, rpc, deps } = await rodar(servico, { id: 1, foto_id: FOTO }, { [F.foto]: okSql({ path }), ...VISTA_OK })
    expect(r).toEqual({ ok: false, erro: 'erro_interno' })
    expect(urlDeLeitura).not.toHaveBeenCalled()
    expect(chamadasDe(rpc, F.fotoVista)).toBe(0)
    expect(JSON.stringify(deps.falhou.mock.calls)).not.toContain(path)
  })

  test('caminho de outro bucket → erro_interno, sem assinar', async () => {
    const { servico, urlDeLeitura } = foto()
    const { r } = await rodar(
      servico,
      { id: 1, foto_id: FOTO },
      { [F.foto]: okSql({ ok: true, bucket: 'cupons-upload', path: CAMINHO }), ...VISTA_OK },
    )
    expect(r).toEqual({ ok: false, erro: 'erro_interno' })
    expect(urlDeLeitura).not.toHaveBeenCalled()
  })

  test('foto_id que não é deste cupom (photo_not_found) → entrada_invalida', async () => {
    const { servico } = foto()
    const { r } = await rodar(servico, { id: 1, foto_id: FOTO }, { [F.foto]: excecaoSql('photo_not_found', 'P0002') })
    expect(r).toEqual({ ok: false, erro: 'entrada_invalida' })
  })

  test('cupom já decidido (receipt_not_pending) → cupom_ja_decidido, sem assinar (P-091; contrato v1.5, M5)', async () => {
    const { servico, urlDeLeitura } = foto()
    const { r, rpc } = await rodar(servico, { id: 1, foto_id: FOTO }, { [F.foto]: excecaoSql('receipt_not_pending') })
    expect(r).toEqual({ ok: false, erro: 'cupom_ja_decidido' })
    expect(urlDeLeitura).not.toHaveBeenCalled()
    expect(chamadasDe(rpc, F.fotoVista)).toBe(0)
  })

  test('sem reserva vigente → reserva_expirada; foto_id que não é uuid → entrada_invalida', async () => {
    const { servico } = foto()
    const semReserva = await rodar(servico, { id: 1, foto_id: FOTO }, { [F.foto]: excecaoSql('receipt_not_claimed') })
    expect(semReserva.r).toEqual({ ok: false, erro: 'reserva_expirada' })
    const caminho = await rodar(servico, { id: 1, foto_id: CAMINHO }, { [F.foto]: okSql({ path: CAMINHO }) })
    expect(caminho.r).toMatchObject({ ok: false, erro: 'entrada_invalida' })
  })
})

describe('assinatura da URL de leitura (criarAssinadorDeFotos; P-171)', () => {
  const storage = (resposta: () => Promise<{ data: { signedUrl: string } | null; error: unknown }>) => {
    const createSignedUrl = vi.fn(resposta)
    const from = vi.fn(() => ({ createSignedUrl }))
    return { assinador: criarAssinadorDeFotos({ from }), from, createSignedUrl }
  }

  test('assina no bucket cupons por 60 s', async () => {
    const { assinador, from, createSignedUrl } = storage(() =>
      Promise.resolve({ data: { signedUrl: URL_ASSINADA }, error: null }),
    )
    expect(await assinador.urlDeLeitura(CAMINHO)).toEqual({ ok: true, url: URL_ASSINADA })
    expect(from).toHaveBeenCalledWith('cupons')
    expect(createSignedUrl).toHaveBeenCalledWith(CAMINHO, VALIDADE_DA_URL_DA_FOTO_S)
  })

  test.each([
    ['HTTP 400 com statusCode 404 (a forma do Storage hospedado)', { status: 400, statusCode: '404' }],
    ['HTTP 404', { status: 404, statusCode: '404' }],
    ['código NoSuchKey', { status: 400, statusCode: '400', code: 'NoSuchKey' }],
  ])('arquivo inexistente (%s) → ausente', async (_caso, error) => {
    const { assinador } = storage(() => Promise.resolve({ data: null, error }))
    expect(await assinador.urlDeLeitura(CAMINHO)).toEqual({ ok: false, motivo: 'ausente' })
  })

  test.each([
    ['erro 500 do Storage', () => Promise.resolve({ data: null, error: { status: 500, statusCode: '500' } })],
    ['erro sem forma conhecida', () => Promise.resolve({ data: null, error: new Error('fetch failed') })],
    ['URL que não é URL', () => Promise.resolve({ data: { signedUrl: 'nao é url' }, error: null })],
    ['sem dados e sem erro', () => Promise.resolve({ data: null, error: null })],
    ['exceção do cliente', () => Promise.reject(new Error('rede'))],
  ])('%s → indisponivel (passageiro)', async (_caso, resposta) => {
    const { assinador } = storage(resposta)
    expect(await assinador.urlDeLeitura(CAMINHO)).toEqual({ ok: false, motivo: 'indisponivel' })
  })
})

// ── M16 ficha ──────────────────────────────────────────────────────────────────────────────────────────────────────

describe('moderacao ficha (M16)', () => {
  const CELULAR = '11987654321'
  const respostaFicha = (extra: Record<string, unknown> = {}, participante: Record<string, unknown> = {}) =>
    okSql({
      participante: {
        id: DONO,
        nome: 'Carlos Alberto Mendes',
        cpf_enc: CPF_CIFRADO,
        conta_dias: 12,
        situacao: 'ativo',
        cupons_aprovados: 3,
        email: 'carlos@teste.local',
        telefone_enc: cripto.cifrar(CELULAR, `profiles.telefone_enc:${DONO}`),
        ...participante,
      },
      cupons: [
        {
          id: 123,
          enviado_em: '2026-10-25T13:00:00+00:00',
          status: 'em_analise',
          pontos: 4,
          risco: 40,
          sinais: ['foto_repetida'],
        },
        { id: 99, enviado_em: '2026-10-20T13:00:00+00:00', status: 'aprovado', pontos: 6, risco: 0, sinais: [] },
      ],
      proximo_antes_de: 99,
      contas_ligadas: [
        { nome: 'Maria Souza Lima', ligacao: 'aparelho', situacao: 'sinalizado', cupons_aprovados: 1, cpf_enc: 'x' },
      ],
      ...extra,
    })

  test('pelo protocolo reservado: nome e CPF mascarados, e-mail e celular completos, cupons por cursor', async () => {
    const { r, rpc } = await rodar(ficha, { protocolo: 'C-123' }, { [F.ficha]: respostaFicha() })
    expect(argsDe(rpc, F.ficha)).toMatchObject({ p_id: 123, p_antes_de: null, p_limite: 20 })
    if (!r.ok) throw new Error(r.erro)
    expect(r.dados.participante).toEqual({
      nome: 'Carlos M.',
      cpf: `***.${CPF_DO_PARTICIPANTE.slice(3, 6)}.${CPF_DO_PARTICIPANTE.slice(6, 9)}-**`,
      email: 'carlos@teste.local',
      celular: '(11) 98765-4321',
      conta_dias: 12,
      situacao: 'ativo',
      cupons_aprovados: 3,
    })
    expect(r.dados.cupons.itens.map((c) => c.protocolo)).toEqual(['C-123', 'C-99'])
    expect(r.dados.contas_ligadas).toEqual([
      { nome: 'Maria L.', ligacao: 'aparelho', situacao: 'sinalizado', cupons_aprovados: 1 },
    ])
    expect(JSON.stringify(r)).not.toMatch(/_enc|Alberto|Souza|11987654321/)
    expect(JSON.stringify(r.dados.contas_ligadas)).not.toMatch(/teste\.local|email|celular/)

    // O cursor devolvido leva à página seguinte, a partir do último cupom.
    const cursor = r.dados.cupons.proximo_cursor
    expect(cursor).not.toBeNull()
    const seguinte = await rodar(
      ficha,
      { protocolo: 'C-123', cursor, limite: 5 },
      { [F.ficha]: respostaFicha({ proximo_antes_de: null }) },
    )
    expect(argsDe(seguinte.rpc, F.ficha)).toMatchObject({ p_antes_de: 99, p_limite: 5 })
    expect(seguinte.r).toMatchObject({ ok: true, dados: { cupons: { proximo_cursor: null } } })
  })

  // ficha_contato (10/11, decisão do responsável): e-mail e celular do dono do cupom, completos, só na ficha.
  test('sem celular cadastrado → celular null ("Não cadastrado"); banco antes do aplicar (sem as chaves) → null', async () => {
    const semCelular = await rodar(
      ficha,
      { protocolo: 'C-123' },
      { [F.ficha]: respostaFicha({}, { telefone_enc: null }) },
    )
    expect(semCelular.r).toMatchObject({
      ok: true,
      dados: { participante: { email: 'carlos@teste.local', celular: null } },
    })
    const linha = respostaFicha()
    const antigo = { ...(linha.data as { participante: Record<string, unknown> }).participante }
    delete antigo.email
    delete antigo.telefone_enc
    const antes = await rodar(
      ficha,
      { protocolo: 'C-123' },
      { [F.ficha]: okSql({ ...(linha.data as object), participante: antigo }) },
    )
    expect(antes.r).toMatchObject({ ok: true, dados: { participante: { email: null, celular: null } } })
  })

  test('celular que não abre (AAD de outra linha, cifra corrompida) → null, a ficha continua e a falha é registrada', async () => {
    const deOutraLinha = cripto.cifrar(CELULAR, 'profiles.telefone_enc:outra-linha')
    for (const telefone_enc of [deOutraLinha, 'v1:nao:e:cifra']) {
      const { r, deps } = await rodar(ficha, { protocolo: 'C-123' }, { [F.ficha]: respostaFicha({}, { telefone_enc }) })
      if (!r.ok) throw new Error(r.erro)
      expect(r.dados.participante.celular).toBeNull()
      expect(deps.falhou).toHaveBeenCalledWith(expect.objectContaining({ detalhe: 'telefone_enc_nao_abre' }))
      expect(JSON.stringify(deps.falhou.mock.calls)).not.toContain(CELULAR)
    }
  })

  test('cursor adulterado ou limite fora da faixa → entrada_invalida, sem chamar o banco', async () => {
    for (const entrada of [
      { protocolo: 'C-1', cursor: 'nao-e-cursor!' },
      { protocolo: 'C-1', cursor: Buffer.from('c-5').toString('base64url') },
      { protocolo: 'C-1', limite: 0 },
      { protocolo: 'C-1', limite: 201 },
    ]) {
      const { r, rpc } = await rodar(ficha, entrada, { [F.ficha]: respostaFicha() })
      expect(r).toMatchObject({ ok: false, erro: 'entrada_invalida' })
      expect(rpc).not.toHaveBeenCalled()
    }
  })

  test.each([
    [excecaoSql('receipt_not_claimed'), 'reserva_expirada'],
    [excecaoSql('receipt_not_found', 'P0002'), 'cupom_nao_encontrado'],
    [recusaSql('conflict_of_interest'), 'conflito_interesse'],
    [excecaoSql('forbidden', '42501'), 'sem_permissao'],
    // P-091 (contrato v1.5, M16): o cupom decidido não pode sair como erro_interno.
    [excecaoSql('receipt_not_pending'), 'cupom_ja_decidido'],
  ])('recusa do banco → %s', async (resposta, codigo) => {
    const { r } = await rodar(ficha, { protocolo: 'C-1' }, { [F.ficha]: resposta })
    expect(r).toEqual({ ok: false, erro: codigo })
  })
})

// ── M11 motivos ────────────────────────────────────────────────────────────────────────────────────────────────────

describe('moderacao motivos (M11)', () => {
  test('os ativos, na ordem, com permite_reenvio e sinaliza_conta (só para a equipe)', async () => {
    const lista = [
      { id: 1, texto: 'Foto ilegível', permite_reenvio: true, sinaliza_conta: false, ordem: 1 },
      { id: 4, texto: 'Suspeita de fraude', permite_reenvio: false, sinaliza_conta: true, ordem: 4 },
    ]
    const { r } = await rodar(motivos, {}, { [F.motivos]: okSql(lista) })
    expect(r).toEqual({
      ok: true,
      dados: [
        { id: 1, texto: 'Foto ilegível', permite_reenvio: true, sinaliza_conta: false },
        { id: 4, texto: 'Suspeita de fraude', permite_reenvio: false, sinaliza_conta: true },
      ],
    })
  })
})

// ── M9 a M12 decidir ───────────────────────────────────────────────────────────────────────────────────────────────

describe('S06-V1: Zod do decidir (uma decisão só; página ligada à decisão, §4.5)', () => {
  const valido = (entrada: unknown) => entradaDecidir.safeParse(entrada).success

  test.each([
    [{ id: 1, decisao: 'aprovar' }],
    [{ id: 1, decisao: 'aprovar', pagina: 'confere' }],
    [{ id: 1, decisao: 'corrigir', itens: [{ sku: 'trad', qtd_aprovada: 0 }], pagina: 'confere' }],
    // S-24: a recusa leva o motivo interno (só da equipe); o participante continua com o genérico.
    ...MOTIVOS_INTERNOS.map((motivo): [Record<string, unknown>] => [{ id: 1, decisao: 'reprovar', motivo }]),
    [{ id: 1, decisao: 'reprovar', motivo: 'fraude', pagina: 'diverge' }],
    [{ id: 1, decisao: 'liberar' }],
    [{ id: 1, decisao: 'liberar', pagina: 'nao_consegui' }],
  ])('aceita %j', (entrada) => {
    expect(valido(entrada)).toBe(true)
  })

  test.each([
    ['aprovar com diverge', { id: 1, decisao: 'aprovar', pagina: 'diverge' }],
    ['aprovar com nao_consegui', { id: 1, decisao: 'aprovar', pagina: 'nao_consegui' }],
    [
      'corrigir com diverge',
      { id: 1, decisao: 'corrigir', itens: [{ sku: 'trad', qtd_aprovada: 1 }], pagina: 'diverge' },
    ],
    ['reprovar com confere', { id: 1, decisao: 'reprovar', motivo: 'foto', pagina: 'confere' }],
    ['liberar com confere', { id: 1, decisao: 'liberar', pagina: 'confere' }],
    ['duas decisões (aprovar com motivo)', { id: 1, decisao: 'aprovar', motivo: 'foto' }],
    // S-24: o id do motivo (antigo) não vale mais; o motivo é um código da lista interna.
    ['reprovar com o id do motivo antigo', { id: 1, decisao: 'reprovar', motivo_id: 1 }],
    ['reprovar com o id e o motivo', { id: 1, decisao: 'reprovar', motivo_id: 1, motivo: 'foto' }],
    ['reprovar com motivo fora da lista', { id: 1, decisao: 'reprovar', motivo: 'ilegivel' }],
    ['reprovar com o texto do motivo', { id: 1, decisao: 'reprovar', motivo: 'Foto ilegível ou cortada' }],
    ['corrigir sem itens', { id: 1, decisao: 'corrigir' }],
    [
      'corrigir com SKU repetido',
      {
        id: 1,
        decisao: 'corrigir',
        itens: [
          { sku: 'trad', qtd_aprovada: 1 },
          { sku: 'trad', qtd_aprovada: 0 },
        ],
      },
    ],
    ['corrigir com 100 unidades', { id: 1, decisao: 'corrigir', itens: [{ sku: 'trad', qtd_aprovada: 100 }] }],
    ['corrigir com quantidade negativa', { id: 1, decisao: 'corrigir', itens: [{ sku: 'trad', qtd_aprovada: -1 }] }],
    ['decisão desconhecida', { id: 1, decisao: 'aprovar_tudo' }],
    ['pontos vindos do cliente', { id: 1, decisao: 'aprovar', pontos_creditados: 999 }],
    ['ator vindo do cliente', { id: 1, decisao: 'aprovar', user_id: DONO }],
    ['id zero', { id: 0, decisao: 'aprovar' }],
  ])('recusa %s', (_caso, entrada) => {
    expect(valido(entrada)).toBe(false)
  })

  test('S-24: reprovar sem motivo interno, ou com um fora da lista → motivo_obrigatorio no campo, sem chamar o banco', async () => {
    for (const entrada of [
      { id: 1, decisao: 'reprovar' },
      { id: 1, decisao: 'reprovar', motivo: 'ilegivel' },
      { id: 1, decisao: 'reprovar', motivo: '' },
    ]) {
      const { r, rpc } = await rodar(decidir, entrada)
      expect(r).toEqual({ ok: false, erro: 'entrada_invalida', campos: { motivo: 'motivo_obrigatorio' } })
      expect(rpc).not.toHaveBeenCalled()
    }
  })
})

describe('moderacao decidir (M9 a M12)', () => {
  // Forma real da `moderacao_v2` ao aprovar: `corrigido` a mais não sai.
  const aprovado = okSql({ ok: true, id: 123, status: 'aprovado', pontos_creditados: 4, corrigido: false })

  test('aprovar com confere: review_receipt com a decisão e a página; crédito é o do banco', async () => {
    const { r, rpc, auditor, sessao } = await rodar(
      decidir,
      { id: 123, decisao: 'aprovar', pagina: 'confere' },
      { [F.decidir]: aprovado },
    )
    expect(argsDe(rpc, F.decidir)).toEqual({
      p_user_id: auditor,
      p_session_id: sessao,
      p_id: 123,
      p_decisao: 'aprovar',
      p_reason_id: null,
      p_itens: null,
      p_pagina: 'confere',
    })
    expect(r).toEqual({ ok: true, dados: { id: 123, status: 'aprovado', pontos_creditados: 4 } })
  })

  test('aprovar sem página: p_pagina nulo (o banco decide se era obrigatória → pagina_pendente)', async () => {
    const { r, rpc } = await rodar(decidir, { id: 123, decisao: 'aprovar' }, { [F.decidir]: recusaSql('page_pending') })
    expect(argsDe(rpc, F.decidir)).toMatchObject({ p_pagina: null })
    expect(r).toEqual({ ok: false, erro: 'pagina_pendente' })
  })

  test('corrigir: só SKU e quantidade aprovada vão ao banco; o crédito menor volta do banco', async () => {
    const itens = [
      { sku: 'trad', qtd_aprovada: 2 },
      { sku: 'limao', qtd_aprovada: 0 },
    ]
    const { r, rpc } = await rodar(
      decidir,
      { id: 123, decisao: 'corrigir', itens, pagina: 'confere' },
      { [F.decidir]: okSql({ id: 123, status: 'aprovado', pontos: 2 }) },
    )
    expect(argsDe(rpc, F.decidir)).toMatchObject({
      p_decisao: 'corrigir',
      p_itens: itens,
      p_reason_id: null,
      p_pagina: 'confere',
    })
    expect(r).toEqual({ ok: true, dados: { id: 123, status: 'aprovado', pontos_creditados: 2 } })
  })

  // Forma da reject_receipt (S-24): a resposta da review_receipt com o motivo interno gravado.
  const recusado = (motivo = 'foto') =>
    okSql({ ok: true, id: 123, status: 'reprovado', permite_reenvio: false, motivo_interno: motivo })

  test('S-24: reprovar vai à reject_receipt com o motivo interno e a página (nunca à review_receipt)', async () => {
    const { r, rpc, ordem, auditor, sessao } = await rodar(
      decidir,
      { id: 123, decisao: 'reprovar', motivo: 'fraude', pagina: 'diverge' },
      { [F.recusar]: recusado('fraude') },
    )
    expect(argsDe(rpc, F.recusar)).toEqual({
      p_user_id: auditor,
      p_session_id: sessao,
      p_id: 123,
      p_motivo: 'fraude',
      p_pagina: 'diverge',
    })
    expect(ordem).not.toContain(`sql:${F.decidir}`)
    expect(ordem).toEqual(['sessao', 'papel:auditor,gestao', 'acesso:moderacao.decidir', `sql:${F.recusar}`])
    expect(r).toEqual({
      ok: true,
      dados: { id: 123, status: 'reprovado', permite_reenvio: false, motivo_interno: 'fraude' },
    })
  })

  test('S-24: reprovar sem página manda p_pagina nulo; o id do motivo genérico é do banco, nunca do cliente', async () => {
    const { rpc } = await rodar(
      decidir,
      { id: 123, decisao: 'reprovar', motivo: 'itens' },
      { [F.recusar]: recusado('itens') },
    )
    const args = argsDe(rpc, F.recusar)
    expect(args).toMatchObject({ p_motivo: 'itens', p_pagina: null })
    expect(Object.keys(args)).not.toContain('p_reason_id')
  })

  test.each([
    [recusaSql('conflict_of_interest'), 'conflito_interesse'],
    [recusaSql('decision_cap'), 'teto_decisoes'],
    [excecaoSql('photo_not_viewed'), 'foto_nao_vista'],
    [excecaoSql('receipt_not_claimed'), 'reserva_expirada'],
    [excecaoSql('receipt_not_pending'), 'cupom_ja_decidido'],
    [excecaoSql('receipt_not_found', 'P0002'), 'cupom_nao_encontrado'],
    [excecaoSql('reason_required', '22023'), 'motivo_obrigatorio'],
    [excecaoSql('invalid_decision', '22023'), 'entrada_invalida'],
    [excecaoSql('generic_reason_missing'), 'erro_interno'],
    // Antes do `aplicar` da migração (o site sobe antes): instabilidade, não defeito; fica registrado.
    [excecaoSql('Could not find the function public.reject_receipt', 'PGRST202'), 'servico_pausado'],
  ])('S-24: recusa da reject_receipt %j → %s', async (resposta, codigo) => {
    const { r } = await rodar(decidir, { id: 123, decisao: 'reprovar', motivo: 'foto' }, { [F.recusar]: resposta })
    expect(r).toEqual({ ok: false, erro: codigo })
  })

  test('S-24: resposta sem o motivo interno, com outro motivo ou de outro cupom → erro_interno', async () => {
    for (const resposta of [
      okSql({ ok: true, id: 123, status: 'reprovado', permite_reenvio: false }),
      recusado('outro'),
      okSql({ ok: true, id: 124, status: 'reprovado', permite_reenvio: false, motivo_interno: 'foto' }),
      okSql({ ok: true, id: 123, status: 'aprovado', pontos_creditados: 4, motivo_interno: 'foto' }),
    ]) {
      const { r } = await rodar(decidir, { id: 123, decisao: 'reprovar', motivo: 'foto' }, { [F.recusar]: resposta })
      expect(r).toEqual({ ok: false, erro: 'erro_interno' })
    }
  })

  test('liberar (adiar com nao_consegui): release_receipt, e o cupom volta a em_analise', async () => {
    const { r, rpc, ordem } = await rodar(
      decidir,
      { id: 123, decisao: 'liberar', pagina: 'nao_consegui' },
      { [F.liberar]: okSql({ ok: true, id: 123, status: 'em_analise', disponivel_em: '2026-10-25T14:00:00+00:00' }) },
    )
    expect(argsDe(rpc, F.liberar)).toMatchObject({ p_id: 123, p_pagina: 'nao_consegui' })
    expect(ordem).not.toContain(`sql:${F.decidir}`)
    expect(r).toEqual({ ok: true, dados: { id: 123, status: 'em_analise' } })
  })

  test.each([
    [recusaSql('page_pending'), 'pagina_pendente'],
    [excecaoSql('photo_not_viewed'), 'foto_nao_vista'],
    [recusaSql('decision_cap'), 'teto_decisoes'],
    [recusaSql('conflict_of_interest'), 'conflito_interesse'],
    [excecaoSql('self_review', '42501'), 'conflito_interesse'],
    [excecaoSql('owner_restricted'), 'conta_nao_aprovavel'],
    [excecaoSql('owner_impeded'), 'conta_impedida'],
    [excecaoSql('correction_invalid'), 'correcao_invalida'],
    [excecaoSql('correction_zero'), 'correcao_zera'],
    [excecaoSql('receipt_not_claimed'), 'reserva_expirada'],
    [excecaoSql('receipt_not_pending'), 'cupom_ja_decidido'],
    [excecaoSql('reason_required', '22023'), 'motivo_obrigatorio'],
    [excecaoSql('canceling statement due to lock timeout', '55P03'), 'tente_novamente'],
    [
      excecaoSql('new row violates check constraint "x" Failing row contains (123.456.789-09)', '23514'),
      'erro_interno',
    ],
  ])('recusa do banco → %s', async (resposta, codigo) => {
    const { r } = await rodar(decidir, { id: 123, decisao: 'aprovar', pagina: 'confere' }, { [F.decidir]: resposta })
    expect(r).toEqual({ ok: false, erro: codigo })
    expect(JSON.stringify(r)).not.toContain('Failing row')
  })
})

// ── S06-V4 e S06-V5 ────────────────────────────────────────────────────────────────────────────────────────────────

describe('S06-V4: todo código SQL da S-06 tem código do contrato e mensagem', () => {
  const CODIGOS_SQL_DA_S06 = {
    queue_empty: 'fila_vazia',
    forbidden: 'sem_permissao',
    staff_session_expired: 'sessao_equipe_expirada',
    mfa_required: 'mfa_obrigatorio',
    receipt_not_found: 'cupom_nao_encontrado',
    receipt_not_pending: 'cupom_ja_decidido',
    receipt_claimed: 'reservado_por_outro',
    receipt_not_claimed: 'reserva_expirada',
    claim_active: 'reserva_ativa',
    reason_required: 'motivo_obrigatorio',
    decision_cap: 'teto_decisoes',
    conflict_of_interest: 'conflito_interesse',
    self_review: 'conflito_interesse',
    photo_not_viewed: 'foto_nao_vista',
    page_pending: 'pagina_pendente',
    owner_restricted: 'conta_nao_aprovavel',
    owner_impeded: 'conta_impedida',
    correction_invalid: 'correcao_invalida',
    correction_zero: 'correcao_zera',
    photo_not_found: 'entrada_invalida',
    invalid_input: 'entrada_invalida',
    invalid_decision: 'entrada_invalida',
  } as const

  test.each(Object.entries(CODIGOS_SQL_DA_S06))('%s → %s, com texto', (sql, contrato) => {
    expect(codigoDoMotivoSql(sql)).toBe(contrato)
    expect(codigoDoErroSql({ code: 'P0001', message: sql })).toBe(contrato)
    expect(ehCodigoErro(contrato)).toBe(true)
    expect(mensagens[contrato].length).toBeGreaterThan(5)
  })
})

describe('S06-V5: todo sinal da S-04 tem texto para o auditor (mensagens.sinais)', () => {
  test.each(SINAIS)('%s', (sinal) => {
    expect(textosDosSinais[sinal].length).toBeGreaterThan(5)
  })

  test('o texto usa os parâmetros gravados pela cupom_v2 e some com o que falta', () => {
    expect(textoDoSinal('muitos_itens', { unidades: 20 })).toBe('20 unidades no cupom.')
    expect(textoDoSinal('pontos_altos', { pontos: 42 })).toBe('Cupom de 42 pontos.')
    expect(textoDoSinal('mesma_loja_repetida', { cupons: 3 })).toBe('3 notas da mesma loja hoje nesta conta.')
    expect(textoDoSinal('aparelho_compartilhado', { contas: 2 })).toBe('Aparelho usado por outras 2 contas.')
    expect(textoDoSinal('foto_repetida', { fotos: 1 })).toBe('Foto igual à de outro cupom.')
    expect(textoDoSinal('foto_repetida', { protocolo: 'C-77' })).toBe('Foto igual à de outro cupom (C-77).')
    expect(textoDoSinal('conta_sinalizada', {})).toBe('Conta sinalizada.')
  })
})
