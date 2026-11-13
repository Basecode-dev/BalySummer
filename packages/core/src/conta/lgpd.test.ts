import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cifrarEndereco } from '../resgate/endereco.ts'
import { esquemaEndereco } from '../resgate/esquemas.ts'
import {
  CODIGO_CERTO,
  contexto,
  CPF_LIVRE,
  entradaCriar,
  montarAmbiente,
  protocoloLgpd,
  semEsperar,
  SENHA,
  TURNSTILE,
} from './dubles.fixture.ts'
import type { Ambiente, PedidoLgpdDaConta } from './dubles.fixture.ts'
import { conta, TEXTOS_DOS_MOTIVOS_LGPD } from './index.ts'

/**
 * Os pedidos LGPD do titular e a cópia dos dados (S-10): a lista pela RLS (sem decifrar nada) e o download com senha e
 * Turnstile, decifrado no servidor com a AAD do dono, tolerante a cifra que não abre. As regras do banco (só o próprio,
 * só liberado e no prazo, 5 por dia) são provadas no pgTAP 018; aqui, o serviço.
 */

let amb: Ambiente
let token: string
let uid: string
const CTX = contexto()
const AGORA = new Date('2026-11-12T10:00:00-03:00')
const CELULAR = '11987654821'
const ENDERECO = {
  cep: '01310-100',
  logradouro: 'Avenida Paulista',
  numero: '1578',
  complemento: 'Apto 12',
  bairro: 'Bela Vista',
  cidade: 'São Paulo',
  uf: 'SP',
}

beforeEach(async () => {
  vi.useFakeTimers()
  vi.setSystemTime(AGORA)
  amb = montarAmbiente()
  const criado = await semEsperar(conta.criar(amb.deps, { entrada: entradaCriar(), ctx: CTX }))
  if (!criado.ok) throw new Error(criado.erro)
  const entrada = { token_cadastro: criado.dados.token_cadastro, codigo: CODIGO_CERTO }
  const confirmado = await semEsperar(conta.confirmar(amb.deps, { entrada, ctx: CTX }))
  if (!confirmado.ok) throw new Error(confirmado.erro)
  token = confirmado.dados.sessao.access_token
  uid = amb.usuarios.get('ana@teste.local')?.id ?? ''
})

afterEach(() => {
  vi.useRealTimers()
})

function pedido(extra: Partial<PedidoLgpdDaConta> = {}): PedidoLgpdDaConta {
  const novo: PedidoLgpdDaConta = {
    id: amb.pedidosLgpd.length + 123,
    uid,
    tipo: 'acesso',
    status: 'executado',
    em: '2026-11-10T13:00:00.000Z',
    executado_em: '2026-11-11T13:00:00.000Z',
    disponivel_ate: '2026-11-18T13:00:00.000Z',
    ...extra,
  }
  amb.pedidosLgpd.push(novo)
  return novo
}

const baixar = (entrada: Record<string, unknown>, deps = amb.deps) =>
  conta.lgpdBaixar(deps, { entrada: { senha: SENHA, turnstile: TURNSTILE, ...entrada }, token, ctx: CTX })

/** Resgate como o `lgpd_meus_dados` devolve, com as cifras de verdade do dono. */
function resgate(extra: Record<string, unknown> = {}) {
  return {
    protocolo: 'BALY-2026-000001',
    origem: 'faixa',
    premio: { nome: 'Ioiô Baly', modelo: 'Ioiô azul' },
    pontos: 30,
    status: 'entregue',
    entrega: 'casa',
    endereco_enc: cifrarEndereco(amb.cripto, uid, esquemaEndereco.parse(ENDERECO)),
    telefone_enc: amb.cripto.cifrar(CELULAR, `profiles.telefone_enc:${uid}`),
    rastreio: 'AA123456789BR',
    confirmado_em: '2026-11-01T13:00:00.000Z',
    prazo_postagem_ate: '2026-12-01T13:00:00.000Z',
    correcao_pedida: null,
    criado_em: '2026-10-30T13:00:00.000Z',
    atualizado_em: '2026-11-05T13:00:00.000Z',
    eventos: [{ status: 'entregue', em: '2026-11-05T13:00:00.000Z' }],
    ...extra,
  }
}

function registros(): string {
  return JSON.stringify(amb.deps.falhou.mock.calls)
}

describe('conta lgpd-pedidos (S-10): os pedidos do titular pela RLS, sem decifrar nada', () => {
  test('os 20 mais novos, prazo como fim do dia em SP, motivo da resposta e se dá para baixar agora', async () => {
    const decifrar = vi.spyOn(amb.cripto, 'decifrar')
    const liberado = pedido()
    const vencido = pedido({ disponivel_ate: '2026-11-12T12:59:59.000Z', baixado_em: '2026-11-11T14:00:00.000Z' })
    const respondido = pedido({
      tipo: 'exclusao',
      status: 'respondido',
      disponivel_ate: null,
      resposta_motivo: 'analise_de_fraude',
    })
    const pendente = pedido({ status: 'pendente', executado_em: null, disponivel_ate: null, em: AGORA.toISOString() })

    const r = await conta.lgpdPedidos(amb.deps, { entrada: {}, token, ctx: CTX })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.dados.itens.map((p) => p.protocolo)).toEqual(
      [pendente, respondido, vencido, liberado].map((p) => protocoloLgpd(p.id)),
    )
    expect(r.dados.itens[3]).toEqual({
      protocolo: protocoloLgpd(liberado.id),
      tipo: 'acesso',
      status: 'executado',
      em: '2026-11-10T13:00:00.000Z',
      prazo_ate: '2026-11-26T02:59:59.000Z',
      executado_em: '2026-11-11T13:00:00.000Z',
      disponivel_ate: '2026-11-18T13:00:00.000Z',
      baixado_em: null,
      resposta_motivo: null,
      pode_baixar: true,
    })
    expect(r.dados.itens[2]).toMatchObject({ pode_baixar: false, baixado_em: '2026-11-11T14:00:00.000Z' })
    expect(r.dados.itens[1]).toMatchObject({ status: 'respondido', resposta_motivo: 'analise_de_fraude' })
    expect(r.dados.itens[1]?.pode_baixar).toBe(false)
    expect(r.dados.itens[0]).toMatchObject({ status: 'pendente', prazo_ate: '2026-11-28T02:59:59.000Z' })
    expect(r.dados.itens[0]?.pode_baixar).toBe(false)
    expect(amb.selecoes).toEqual([
      {
        tabela: 'lgpd_requests',
        colunas: 'protocolo, tipo, status, at, executado_em, disponivel_ate, baixado_em, resposta_motivo',
        filtros: [['user_id', uid]],
        limite: 20,
      },
    ])
    expect(decifrar).not.toHaveBeenCalled()
    // A sessão é conferida no banco pelo registro de acesso (o JWT sozinho não basta para ler).
    expect(amb.deps.registrarAcesso).toHaveBeenCalledWith(expect.anything(), CTX, 'conta.lgpdPedidos')
  })

  test('sessão que a RLS deixa ler todos os pedidos (gestão, aal2): só os do próprio titular saem', async () => {
    // A política `lgpd_requests_select` também abre a tabela inteira para a gestão (`private.papel`): sem o filtro pelo
    // dono, o bloco "Seus dados" de uma sessão da gestão listaria os pedidos de todo mundo como se fossem dela.
    const meu = pedido()
    const alheio = pedido({ uid: 'outra-pessoa' })
    amb.rlsDaGestao.add(uid)
    const r = await conta.lgpdPedidos(amb.deps, { entrada: {}, token, ctx: CTX })
    expect(r.ok && r.dados.itens.map((p) => p.protocolo)).toEqual([protocoloLgpd(meu.id)])
    expect(JSON.stringify(r)).not.toContain(protocoloLgpd(alheio.id))
  })

  test('sem sessão → nao_autenticado; sessão encerrada no banco → sessao_encerrada, sem ler a tabela', async () => {
    expect(await conta.lgpdPedidos(amb.deps, { entrada: {}, token: null, ctx: CTX })).toEqual({
      ok: false,
      erro: 'nao_autenticado',
    })
    amb.deps.registrarAcesso.mockResolvedValueOnce('sessao_encerrada')
    expect(await conta.lgpdPedidos(amb.deps, { entrada: {}, token, ctx: CTX })).toEqual({
      ok: false,
      erro: 'sessao_encerrada',
    })
    expect(amb.selecoes).toEqual([])
  })

  test('os textos dos motivos da resposta, para o site mostrar ao titular', () => {
    expect(TEXTOS_DOS_MOTIVOS_LGPD).toEqual({
      // Neutro: não conta a quem frauda que a conta foi sinalizada (o nome curto, "Análise de fraude", é só da equipe).
      analise_de_fraude:
        'Há uma verificação em andamento na sua participação na promoção. Os dados precisam ser mantidos até ela ' +
        'terminar.',
      obrigacao_legal: 'Os dados precisam ser mantidos para cumprir uma obrigação legal ou regulatória da promoção.',
    })
    expect(TEXTOS_DOS_MOTIVOS_LGPD.analise_de_fraude).not.toMatch(/fraude|suspeit|irregular|sinaliz|análise/i)
  })

  test('conta perfil continua lendo os pedidos com o status novo (respondido)', async () => {
    pedido({ tipo: 'exclusao', status: 'respondido', resposta_motivo: 'obrigacao_legal' })
    const r = await conta.perfil(amb.deps, { entrada: {}, token, ctx: CTX })
    expect(r.ok && r.dados.pedidos_lgpd.map((p) => p.status)).toEqual(['respondido'])
  })
})

describe('conta baixar-lgpd (S-10): senha + Turnstile, decifrado no servidor', () => {
  test('caminho feliz: o arquivo com sobre e dados, CPF, celular e endereços decifrados; nada cifrado sai', async () => {
    // O cadastro do beforeEach avançou o relógio falso (tempo mínimo das ações de Auth): "agora" é o de depois dele.
    const agora = new Date().toISOString()
    const p = pedido()
    amb.dadosDoTitular.resgates = [resgate()]
    const r = await baixar({ protocolo: protocoloLgpd(p.id) })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(amb.deps.turnstile).toHaveBeenCalledWith(expect.objectContaining({ acao: 'lgpd_baixar' }))
    expect(r.dados.protocolo).toBe(protocoloLgpd(p.id))
    expect(r.dados.nome_do_arquivo).toBe(`dados-${protocoloLgpd(p.id)}.json`)
    expect(r.dados.arquivo.sobre).toEqual({
      protocolo: protocoloLgpd(p.id),
      gerado_em: agora,
      campanha: 'Baly Energia Boa Sempre Volta',
      finalidade: 'Participação na promoção, conforme o regulamento (seção 13, política de privacidade).',
      origem:
        'Informados por você no cadastro, nos cupons enviados e na confirmação dos brindes, e gerados pelo uso do ' +
        'site (pontos, avisos e pedidos).',
      observacao:
        'Os registros de acesso ao site (data, hora e IP) são guardados por 6 meses, como exige o Marco Civil da ' +
        'Internet, e as fotos dos cupons enviados ficam guardadas com os cupons; nenhum dos dois faz parte deste ' +
        'arquivo. Você pode pedi-los pelos canais de atendimento da promoção.',
      campos_ilegiveis: [],
    })
    const { dados } = r.dados.arquivo
    expect(dados.perfil).toMatchObject({
      nome: 'Ana Teste Souza',
      cpf: CPF_LIVRE,
      celular: CELULAR,
      nascimento: '1990-05-20',
      uf: 'SP',
      email: 'ana@teste.local',
      endereco: null,
    })
    expect(dados.resgates[0]).toMatchObject({
      protocolo: 'BALY-2026-000001',
      premio: { nome: 'Ioiô Baly', modelo: 'Ioiô azul' },
      // O endereço como foi cifrado (o esquema do endereço guarda o CEP só com os números).
      endereco: { ...ENDERECO, cep: '01310100', referencia: null },
      celular: CELULAR,
      eventos: [{ status: 'entregue', em: '2026-11-05T13:00:00.000Z' }],
    })
    expect(dados.pedidos_lgpd).toEqual([expect.objectContaining({ protocolo: protocoloLgpd(p.id) })])
    const texto = JSON.stringify(r)
    expect(texto).not.toMatch(/_enc"/)
    expect(texto).not.toMatch(/v\d+:[A-Za-z0-9+/=_-]+:/)
    expect(texto).not.toContain(SENHA)
    // A senha foi conferida pelo Auth com o e-mail da própria conta; a sessão que provou a senha foi encerrada.
    expect(amb.auth.signInWithPassword).toHaveBeenCalledWith({ email: 'ana@teste.local', password: SENHA })
    expect(amb.auth.admin.signOut).toHaveBeenCalledWith(expect.any(String), 'local')
    expect(amb.deps.registrarAcesso).toHaveBeenCalledWith(expect.anything(), CTX, 'conta.lgpdBaixar')
    expect(amb.pedidosLgpd.find((x) => x.id === p.id)?.baixado_em).toBe(agora)
    const args = amb.chamadasSql.find((c) => c.funcao === 'lgpd_meus_dados')?.args ?? {}
    expect(Object.keys(args).sort()).toEqual(['p_protocolo', 'p_session_id', 'p_user_id'])
  })

  test('decifra tolerante: cifra que não abre (AAD de outra conta, lixo, tipo errado) vira null e é listada', async () => {
    const p = pedido()
    const outro = '6e1f2a3b-4c5d-4e6f-8a9b-0c1d2e3f4a5b'
    const padrao = await baixar({ protocolo: protocoloLgpd(p.id) })
    if (!padrao.ok) throw new Error(padrao.erro)
    amb.dadosDoTitular.perfil = {
      ...padrao.dados.arquivo.dados.perfil,
      cpf_enc: amb.cripto.cifrar(CPF_LIVRE, `profiles.cpf_enc:${outro}`),
      telefone_enc: amb.cripto.cifrar(CELULAR, `profiles.telefone_enc:${uid}`),
      endereco_enc: cifrarEndereco(amb.cripto, uid, esquemaEndereco.parse(ENDERECO)),
    }
    amb.dadosDoTitular.resgates = [
      resgate(),
      resgate({ endereco_enc: cifrarEndereco(amb.cripto, outro, esquemaEndereco.parse(ENDERECO)) }),
      resgate({ telefone_enc: 'v1:lixo:lixo:lixo', endereco_enc: 42 }),
    ]
    const r = await baixar({ protocolo: protocoloLgpd(p.id) })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.dados.arquivo.sobre.campos_ilegiveis).toEqual([
      'perfil.cpf',
      'resgates[1].endereco',
      'resgates[2].endereco',
      'resgates[2].celular',
    ])
    const { perfil, resgates } = r.dados.arquivo.dados
    expect(perfil).toMatchObject({ cpf: null, celular: CELULAR, endereco: { numero: '1578' } })
    expect(resgates.map((x) => [x.endereco === null, x.celular])).toEqual([
      [false, CELULAR],
      [true, CELULAR],
      [true, null],
    ])
    // O registro diz só quantos campos não abriram: nada do titular.
    expect(registros()).toContain('lgpd_campos_ilegiveis 4')
    expect(registros()).not.toContain(uid)
    expect(registros()).not.toContain('perfil.cpf')
  })

  test('qualquer campo nulo do banco sai nulo (não é ilegível); lista nula vira vazia', async () => {
    const p = pedido()
    amb.dadosDoTitular.perfil = null
    amb.dadosDoTitular.saldo = null
    amb.dadosDoTitular.cupons = null
    amb.dadosDoTitular.resgates = [
      { protocolo: null, premio: null, endereco_enc: null, telefone_enc: null, eventos: null, status: null },
    ]
    const r = await baixar({ protocolo: protocoloLgpd(p.id) })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.dados.arquivo.sobre.campos_ilegiveis).toEqual([])
    expect(r.dados.arquivo.dados.perfil).toBeNull()
    expect(r.dados.arquivo.dados.saldo).toBeNull()
    expect(r.dados.arquivo.dados.cupons).toEqual([])
    expect(r.dados.arquivo.dados.resgates[0]).toMatchObject({
      protocolo: null,
      premio: null,
      endereco: null,
      celular: null,
      eventos: [],
      rastreio: null,
    })
  })

  test('o que o contrato não tem não sai (hash, ids, caminho de foto)', async () => {
    const p = pedido()
    amb.dadosDoTitular.cupons = [
      {
        protocolo: 'C-1',
        status: 'aprovado',
        user_id: uid,
        foto_path: 'cupons/x.jpg',
        itens: [{ sku: 'BALY-1', qtd: 2, receipt_id: 1 }],
      },
    ]
    const r = await baixar({ protocolo: protocoloLgpd(p.id) })
    expect(r.ok).toBe(true)
    const texto = JSON.stringify(r)
    for (const pedaco of ['foto_path', 'cupons/x.jpg', 'user_id', 'receipt_id', uid])
      expect(texto).not.toContain(pedaco)
    expect(r.ok && r.dados.arquivo.dados.cupons[0]).toMatchObject({ protocolo: 'C-1', itens: [{ sku: 'BALY-1' }] })
  })

  test('sem Turnstile → captcha_invalido, nada roda (nem a senha nem o banco)', async () => {
    const p = pedido()
    const r = await conta.lgpdBaixar(amb.deps, {
      entrada: { protocolo: protocoloLgpd(p.id), senha: SENHA },
      token,
      ctx: CTX,
    })
    expect(r).toEqual({ ok: false, erro: 'captcha_invalido' })
    expect(amb.auth.signInWithPassword).not.toHaveBeenCalled()
    expect(amb.funcoesChamadas()).not.toContain('lgpd_meus_dados')
  })

  test('senha errada → senha_incorreta, sem chamar o banco; 5 erros → acesso_bloqueado', async () => {
    const p = pedido()
    for (let i = 0; i < 4; i++) {
      expect(await baixar({ protocolo: protocoloLgpd(p.id), senha: 'outraSenha99' })).toEqual({
        ok: false,
        erro: 'senha_incorreta',
      })
    }
    expect(await baixar({ protocolo: protocoloLgpd(p.id), senha: 'outraSenha99' })).toMatchObject({
      ok: false,
      erro: 'acesso_bloqueado',
    })
    expect(amb.funcoesChamadas()).not.toContain('lgpd_meus_dados')
    expect(registros()).not.toContain('outraSenha99')
  })

  test('recusas do banco: de outra pessoa ou inexistente, exclusão, não liberado, vencido, 6º no dia', async () => {
    const alheio = pedido({ uid: 'outra-pessoa' })
    expect(await baixar({ protocolo: protocoloLgpd(alheio.id) })).toEqual({
      ok: false,
      erro: 'pedido_lgpd_nao_encontrado',
    })
    expect(await baixar({ protocolo: 'LGPD-999999' })).toEqual({ ok: false, erro: 'pedido_lgpd_nao_encontrado' })
    const exclusao = pedido({ tipo: 'exclusao' })
    expect(await baixar({ protocolo: protocoloLgpd(exclusao.id) })).toEqual({
      ok: false,
      erro: 'pedido_lgpd_tipo_errado',
    })
    const pendente = pedido({ status: 'pendente', disponivel_ate: null })
    expect(await baixar({ protocolo: protocoloLgpd(pendente.id) })).toEqual({ ok: false, erro: 'dados_nao_liberados' })
    const vencido = pedido({ disponivel_ate: '2026-11-12T12:00:00.000Z' })
    expect(await baixar({ protocolo: protocoloLgpd(vencido.id) })).toEqual({ ok: false, erro: 'download_expirado' })
    const liberado = pedido()
    for (let i = 0; i < 5; i++) expect((await baixar({ protocolo: protocoloLgpd(liberado.id) })).ok).toBe(true)
    expect(await baixar({ protocolo: protocoloLgpd(liberado.id) })).toEqual({ ok: false, erro: 'limite_excedido' })
  })

  test('protocolo fora da forma, campo a mais ou senha vazia → entrada_invalida, sem Auth nem banco', async () => {
    const p = pedido()
    for (const entrada of [
      { protocolo: 'LGPD-12' },
      { protocolo: 'BALY-2026-000001' },
      { protocolo: protocoloLgpd(p.id), senha: '' },
      { protocolo: protocoloLgpd(p.id), user_id: uid },
    ]) {
      expect(await baixar(entrada)).toMatchObject({ ok: false, erro: 'entrada_invalida' })
    }
    expect(amb.auth.signInWithPassword).not.toHaveBeenCalled()
    expect(amb.funcoesChamadas()).not.toContain('lgpd_meus_dados')
  })
})
