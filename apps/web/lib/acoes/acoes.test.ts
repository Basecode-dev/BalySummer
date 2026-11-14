import { beforeEach, describe, expect, test, vi } from 'vitest'
import { avisos, conta, TEXTOS_DOS_MOTIVOS_LGPD } from '@baly/core/conta'
import { checarChave, enviarCupom, reenviarCupom } from '@baly/core/cupom'
import { historicoCupons } from '@baly/core/leituras'
import { resgate } from '@baly/core/resgate'
import type * as ModuloLimpar from '@/lib/servicos/limpar'

/**
 * As Server Actions da área do participante com `@/lib/servicos` dublado: a entrada de cada serviço é montada campo a
 * campo (o que o cliente manda a mais some), a saída passa pelo `limpar` (sessão e tokens nunca voltam) e a
 * revalidação só acontece quando o serviço aceita.
 */

const { chamar, apagarSessao, revalidatePath, redirect, participante, PEDIR_UPLOAD, PROCESSAR_FOTO, CONSULTAR_CEP } =
  vi.hoisted(() => {
    const chamar = vi.fn()
    return {
      chamar,
      PEDIR_UPLOAD: vi.fn(),
      PROCESSAR_FOTO: vi.fn(),
      CONSULTAR_CEP: vi.fn(),
      apagarSessao: vi.fn(() => Promise.resolve()),
      revalidatePath: vi.fn(),
      redirect: vi.fn(() => {
        throw new Error('NEXT_REDIRECT')
      }),
      participante: vi.fn(() => Promise.resolve({ chamar })),
    }
  })

vi.mock('@/lib/servicos', async () => {
  const { limpar } = await vi.importActual<typeof ModuloLimpar>('@/lib/servicos/limpar')
  return {
    participante,
    limpar,
    apagarSessao,
    exigirSessao: (r: unknown) => r,
    publico: () => ({ chamar, leituras: {} }),
    nucleo: () => ({ cupom: { pedirUpload: PEDIR_UPLOAD, processarFoto: PROCESSAR_FOTO }, cep: CONSULTAR_CEP }),
  }
})
vi.mock('next/cache', () => ({ revalidatePath }))
vi.mock('next/navigation', () => ({ redirect }))

const cupom = await import('./cupom.ts')
const sessao = await import('./sessao.ts')
const sino = await import('./avisos.ts')
const perfil = await import('./perfil.ts')
const resgateAcoes = await import('./resgate.ts')

const OK = { ok: true, dados: {} }
const RECUSA = { ok: false, erro: 'chave_ja_usada', mensagem: 'Cupom já utilizado.' }
const UUID_1 = '0b6f1f8e-7a2e-4f0b-9a49-0f6c9d3d2a11'
const UUID_2 = '7d1c1c39-3f5e-4d8b-8e0f-3a8a8b8d9e12'

function ultimaChamada(): [unknown, unknown] {
  const ultima = chamar.mock.calls.at(-1)
  if (ultima === undefined) throw new Error('nenhuma chamada')
  return [ultima[0], ultima[1]]
}

beforeEach(() => {
  chamar.mockReset()
  chamar.mockResolvedValue(OK)
  participante.mockClear()
  apagarSessao.mockClear()
  revalidatePath.mockClear()
  redirect.mockClear()
})

describe('cupom: a entrada vai campo a campo', () => {
  test('checar a chave manda só a chave (até 100 caracteres)', async () => {
    await cupom.checarChaveAcao('3526 11AB')
    expect(ultimaChamada()).toEqual([checarChave, { chave: '3526 11AB' }])
    await cupom.checarChaveAcao('9'.repeat(500))
    expect(ultimaChamada()[1]).toEqual({ chave: '9'.repeat(100) })
  })

  test('chave que não é texto (objeto do cliente) vira vazio: nada do objeto passa', async () => {
    await cupom.checarChaveAcao({ chave: 'x', qr_texto: 'https://…?p=…' })
    expect(ultimaChamada()[1]).toEqual({ chave: '' })
  })

  test('URL de upload: só o token do Turnstile; processar: só o foto_id', async () => {
    await cupom.pedirUploadAcao('token-do-widget')
    expect(ultimaChamada()).toEqual([PEDIR_UPLOAD, { turnstile: 'token-do-widget' }])
    await cupom.processarFotoAcao(UUID_1)
    expect(ultimaChamada()).toEqual([PROCESSAR_FOTO, { foto_id: UUID_1 }])
  })

  test('enviar: chave, fotos, itens (sku e qtd) e idem; pontos, user_id, status e URL do cliente somem', async () => {
    await cupom.enviarCupomAcao({
      chave: 'CHAVE',
      fotos: [UUID_1, 42],
      itens: [{ sku: 'trad_473', qtd: 2, pontos: 999 }, { sku: 'trop_2l', qtd: '3' }, 'lixo'],
      idem: UUID_2,
      pontos: 5000,
      user_id: 'outra-pessoa',
      status: 'aprovado',
      url_upload: 'https://exemplo.test',
    })
    const [servico, entrada] = ultimaChamada()
    expect(servico).toBe(enviarCupom)
    expect(entrada).toEqual({
      chave: 'CHAVE',
      fotos: [UUID_1, ''],
      itens: [
        { sku: 'trad_473', qtd: 2 },
        { sku: 'trop_2l', qtd: 0 },
        { sku: '', qtd: 0 },
      ],
      idem: UUID_2,
    })
  })

  test('enviar: listas cortadas no teto (3 fotos, 50 itens)', async () => {
    await cupom.enviarCupomAcao({
      chave: 'C',
      fotos: Array.from({ length: 10 }, () => UUID_1),
      itens: Array.from({ length: 80 }, (_, i) => ({ sku: `s${String(i)}`, qtd: 1 })),
      idem: UUID_2,
    })
    const entrada = ultimaChamada()[1] as { fotos: unknown[]; itens: unknown[] }
    expect(entrada.fotos).toHaveLength(3)
    expect(entrada.itens).toHaveLength(50)
  })

  test('enviar aceito revalida a moldura; recusado não', async () => {
    chamar.mockResolvedValueOnce({ ok: true, dados: { id: 1, protocolo: 'C-1', pontos: 6, status: 'em_analise' } })
    await cupom.enviarCupomAcao({ chave: 'C', fotos: [UUID_1], itens: [], idem: UUID_2 })
    expect(revalidatePath).toHaveBeenCalledWith('/app', 'layout')
    revalidatePath.mockClear()
    chamar.mockResolvedValueOnce(RECUSA)
    expect(await cupom.enviarCupomAcao({ chave: 'C', fotos: [UUID_1], itens: [], idem: UUID_2 })).toEqual(RECUSA)
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  test('reenviar: só protocolo, fotos e idem (chave e itens do cliente somem)', async () => {
    await cupom.reenviarCupomAcao({
      protocolo: 'C-12',
      fotos: [UUID_1],
      idem: UUID_2,
      chave: 'X',
      itens: [{ sku: 'a' }],
    })
    expect(ultimaChamada()).toEqual([reenviarCupom, { protocolo: 'C-12', fotos: [UUID_1], idem: UUID_2 }])
  })

  test('a saída passa pelo limpar: sessão e tokens nunca voltam ao cliente', async () => {
    chamar.mockResolvedValueOnce({
      ok: true,
      dados: {
        protocolo: 'C-9',
        sessao: { access_token: 'a' },
        access_token: 'eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0.assinatura',
      },
    })
    expect(await cupom.checarChaveAcao('C')).toEqual({ ok: true, dados: { protocolo: 'C-9' } })
  })

  test('a URL assinada de upload passa (o navegador precisa dela para o PUT)', async () => {
    const url =
      'https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/upload/sign/x.jpg?token=eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0.a'
    chamar.mockResolvedValueOnce({ ok: true, dados: { foto_id: UUID_1, url_upload: url } })
    expect(await cupom.pedirUploadAcao('t')).toEqual({ ok: true, dados: { foto_id: UUID_1, url_upload: url } })
  })

  test('"Carregar mais" do histórico: com cursor, rótulo do status pronto; sem cursor, nem chama', async () => {
    chamar.mockResolvedValueOnce({
      ok: true,
      dados: { itens: [{ id: 1, status: 'aprovado', corrigido: true }], proximo_cursor: null },
    })
    const r = await cupom.maisCuponsAcao('cursor-opaco')
    expect(ultimaChamada()).toEqual([historicoCupons, { cursor: 'cursor-opaco' }])
    expect(r).toMatchObject({ ok: true, dados: { itens: [{ id: 1, rotulo: 'Aprovado com correção' }] } })
    chamar.mockClear()
    expect(await cupom.maisCuponsAcao(undefined)).toMatchObject({ ok: false, erro: 'erro_interno' })
    expect(chamar).not.toHaveBeenCalled()
  })
})

describe('sair', () => {
  test('encerra no Auth, apaga os cookies do participante e vai para /', async () => {
    await expect(sessao.sairAcao()).rejects.toThrow('NEXT_REDIRECT')
    expect(ultimaChamada()).toEqual([conta.sair, {}])
    expect(apagarSessao).toHaveBeenCalledWith('participante')
    expect(redirect).toHaveBeenCalledWith('/')
  })

  test('mesmo com o serviço recusando ou lançando, os cookies saem e a pessoa vai para /', async () => {
    chamar.mockResolvedValueOnce({ ok: false, erro: 'nao_autenticado', mensagem: '…' })
    await expect(sessao.sairAcao()).rejects.toThrow('NEXT_REDIRECT')
    expect(apagarSessao).toHaveBeenCalledTimes(1)
    participante.mockRejectedValueOnce(new Error('ambiente'))
    await expect(sessao.sairAcao()).rejects.toThrow('NEXT_REDIRECT')
    expect(apagarSessao).toHaveBeenCalledTimes(2)
    expect(apagarSessao).not.toHaveBeenCalledWith('equipe')
  })
})

describe('sino', () => {
  test('lista: com cursor (texto) ou sem; outro tipo de cursor é ignorado', async () => {
    await sino.listarAvisosAcao()
    expect(ultimaChamada()).toEqual([avisos.listar, { limite: 20 }])
    await sino.listarAvisosAcao('abc')
    expect(ultimaChamada()[1]).toEqual({ cursor: 'abc', limite: 20 })
    await sino.listarAvisosAcao({ cursor: 'abc' })
    expect(ultimaChamada()[1]).toEqual({ limite: 20 })
  })

  test('marcar lidas só até o id mostrado; sem id válido, nada é marcado (nunca "todos")', async () => {
    chamar.mockResolvedValueOnce({ ok: true, dados: { marcadas: 3 } })
    expect(await sino.marcarLidasAcao(17)).toEqual({ ok: true, dados: { marcadas: 3 } })
    expect(ultimaChamada()).toEqual([avisos.marcarLidas, { ate_id: 17 }])
    expect(revalidatePath).toHaveBeenCalledWith('/app', 'layout')
    chamar.mockClear()
    for (const invalido of [undefined, '17', 0, -1, 1.5]) {
      expect(await sino.marcarLidasAcao(invalido)).toEqual({ ok: true, dados: { marcadas: 0 } })
    }
    expect(chamar).not.toHaveBeenCalled()
  })
})

describe('perfil', () => {
  test('marketing: só o booleano true liga', async () => {
    await perfil.alterarMarketingAcao(true)
    expect(ultimaChamada()).toEqual([conta.alterarMarketing, { marketing: true }])
    await perfil.alterarMarketingAcao('true')
    expect(ultimaChamada()[1]).toEqual({ marketing: false })
  })

  test('pedido LGPD: só "acesso" ou "exclusao"', async () => {
    await perfil.pedirLgpdAcao('exclusao')
    expect(ultimaChamada()).toEqual([conta.pedirLgpd, { tipo: 'exclusao' }])
    await perfil.pedirLgpdAcao({ tipo: 'exclusao' })
    expect(ultimaChamada()[1]).toEqual({ tipo: 'acesso' })
  })

  test('pedidos LGPD no regulamento (S-10): pelo conta.lgpdPedidos, só o que o bloco mostra; sem sessão, "sem_sessao"', async () => {
    chamar.mockResolvedValueOnce({
      ok: true,
      dados: {
        itens: [
          {
            protocolo: 'LGPD-000002',
            tipo: 'exclusao',
            status: 'respondido',
            em: '2026-11-08T10:00:00Z',
            prazo_ate: '2026-11-24T02:59:59.000Z',
            executado_em: '2026-11-09T10:00:00Z',
            disponivel_ate: null,
            baixado_em: null,
            resposta_motivo: 'obrigacao_legal',
            pode_baixar: false,
          },
          {
            protocolo: 'LGPD-000001',
            tipo: 'acesso',
            status: 'executado',
            em: '2026-11-08T09:00:00Z',
            prazo_ate: '2026-11-24T02:59:59.000Z',
            executado_em: '2026-11-09T09:00:00Z',
            disponivel_ate: '2026-11-16T09:00:00Z',
            baixado_em: '2026-11-10T09:00:00Z',
            resposta_motivo: null,
            pode_baixar: true,
          },
        ],
      },
    })
    expect(await perfil.pedidosLgpdAcao()).toEqual({
      estado: 'logado',
      pedidos: [
        {
          protocolo: 'LGPD-000002',
          tipo: 'exclusao',
          status: 'respondido',
          prazo_ate: '2026-11-24T02:59:59.000Z',
          disponivel_ate: null,
          pode_baixar: false,
          resposta: TEXTOS_DOS_MOTIVOS_LGPD.obrigacao_legal,
        },
        {
          protocolo: 'LGPD-000001',
          tipo: 'acesso',
          status: 'executado',
          prazo_ate: '2026-11-24T02:59:59.000Z',
          disponivel_ate: '2026-11-16T09:00:00Z',
          pode_baixar: true,
          resposta: null,
        },
      ],
    })
    expect(ultimaChamada()).toEqual([conta.lgpdPedidos, {}])
    chamar.mockResolvedValueOnce({ ok: false, erro: 'nao_autenticado', mensagem: 'Entre de novo.' })
    expect(await perfil.pedidosLgpdAcao()).toEqual({ estado: 'sem_sessao' })
    chamar.mockResolvedValueOnce({ ok: false, erro: 'erro_interno', mensagem: 'Algo deu errado.' })
    expect(await perfil.pedidosLgpdAcao()).toEqual({ estado: 'erro', mensagem: 'Algo deu errado.' })
  })

  test('baixar a cópia (S-10): protocolo, senha e Turnstile, campo a campo; o resto do formulário não passa', async () => {
    const form = new FormData()
    form.set('senha', 'senha-de-teste')
    form.set('cf-turnstile-response', 'token-lgpd')
    form.set('user_id', 'outra-pessoa')
    form.set('protocolo', 'LGPD-999999')
    await perfil.baixarLgpdAcao('LGPD-000001', form)
    expect(ultimaChamada()).toEqual([
      conta.lgpdBaixar,
      { protocolo: 'LGPD-000001', senha: 'senha-de-teste', turnstile: 'token-lgpd' },
    ])
    await perfil.baixarLgpdAcao({ protocolo: 'LGPD-000001' }, new FormData())
    expect(ultimaChamada()[1]).toEqual({ protocolo: '', senha: '', turnstile: '' })
  })

  test('baixar: o arquivo volta para o navegador montar o download; a senha nunca volta', async () => {
    const arquivo = { sobre: { protocolo: 'LGPD-000001' }, dados: { perfil: { nome: 'Ana Sintética' } } }
    chamar.mockResolvedValueOnce({
      ok: true,
      dados: { protocolo: 'LGPD-000001', nome_do_arquivo: 'dados-LGPD-000001.json', arquivo },
    })
    const form = new FormData()
    form.set('senha', 'senha-de-teste')
    const r = await perfil.baixarLgpdAcao('LGPD-000001', form)
    expect(r).toEqual({
      ok: true,
      dados: { protocolo: 'LGPD-000001', nome_do_arquivo: 'dados-LGPD-000001.json', arquivo },
    })
    expect(JSON.stringify(r)).not.toContain('senha-de-teste')
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  test('termos: o aceite vem da caixa marcada no formulário', async () => {
    const marcado = new FormData()
    marcado.set('aceite_termos', 'sim')
    marcado.set('user_id', 'outra-pessoa')
    await perfil.aceitarTermosAcao(marcado)
    expect(ultimaChamada()).toEqual([conta.aceitarTermos, { aceite_termos: true }])
    expect(revalidatePath).toHaveBeenCalledWith('/app', 'layout')
    await perfil.aceitarTermosAcao(new FormData())
    expect(ultimaChamada()[1]).toEqual({ aceite_termos: false })
  })
})

describe('endereço de entrega (S-09)', () => {
  function formulario(extra: Record<string, string> = {}): FormData {
    const form = new FormData()
    const campos: Record<string, string> = {
      cep: '88703-105',
      logradouro: 'Rua Sintética',
      numero: '10',
      complemento: '',
      bairro: 'Centro',
      cidade: 'Tubarão',
      uf: 'SC',
      senha: 'senha-de-teste',
      'cf-turnstile-response': 'token-endereco',
      ...extra,
    }
    for (const [nome, valor] of Object.entries(campos)) form.set(nome, valor)
    return form
  }

  test('o endereço vai campo a campo, com a senha e o Turnstile; complemento vazio não vai', async () => {
    await perfil.definirEnderecoAcao(formulario({ user_id: 'outra-pessoa', brindes_liberados: '9' }))
    expect(ultimaChamada()).toEqual([
      conta.definirEndereco,
      {
        endereco: {
          cep: '88703-105',
          logradouro: 'Rua Sintética',
          numero: '10',
          bairro: 'Centro',
          cidade: 'Tubarão',
          uf: 'SC',
        },
        senha: 'senha-de-teste',
        turnstile: 'token-endereco',
      },
    ])
  })

  test('complemento preenchido vai aparado', async () => {
    await perfil.definirEnderecoAcao(formulario({ complemento: '  apto 2  ' }))
    const entrada = ultimaChamada()[1] as { endereco: Record<string, string> }
    expect(entrada.endereco.complemento).toBe('apto 2')
  })

  test('ponto de referência (10/11): preenchido vai aparado; vazio não vai', async () => {
    await perfil.definirEnderecoAcao(formulario({ referencia: '  portão azul ' }))
    expect((ultimaChamada()[1] as { endereco: Record<string, string> }).endereco.referencia).toBe('portão azul')
    await perfil.definirEnderecoAcao(formulario({ referencia: '   ' }))
    expect((ultimaChamada()[1] as { endereco: Record<string, string> }).endereco).not.toHaveProperty('referencia')
  })

  test('aceito revalida a moldura e devolve só o resumo mascarado e as contagens dos brindes (sem a senha)', async () => {
    chamar.mockResolvedValueOnce({
      ok: true,
      dados: {
        resumo: 'Rua S*********, 1* · Centro · Tubarão/SC · CEP 88703-***',
        atualizado_em: 'x',
        brindes_liberados: 0,
        brindes_atualizados: 2,
        brindes_com_a_logistica: 1,
      },
    })
    const r = await perfil.definirEnderecoAcao(formulario())
    expect(revalidatePath).toHaveBeenCalledWith('/app', 'layout')
    expect(r).toMatchObject({ ok: true, dados: { brindes_atualizados: 2, brindes_com_a_logistica: 1 } })
    expect(JSON.stringify(r)).not.toContain('senha-de-teste')
  })

  test('senha errada não revalida', async () => {
    chamar.mockResolvedValueOnce({ ok: false, erro: 'senha_incorreta', mensagem: 'Senha incorreta.' })
    expect(await perfil.definirEnderecoAcao(formulario())).toMatchObject({ ok: false, erro: 'senha_incorreta' })
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  test('busca do CEP: só o CEP (texto)', async () => {
    await perfil.buscarCepAcao('88703-105')
    expect(ultimaChamada()).toEqual([CONSULTAR_CEP, { cep: '88703-105' }])
    await perfil.buscarCepAcao({ cep: '1' })
    expect(ultimaChamada()[1]).toEqual({ cep: '' })
  })
})

describe('dados do cadastro (S-11): nome, nascimento e celular', () => {
  function formulario(extra: Record<string, string> = {}): FormData {
    const form = new FormData()
    const campos: Record<string, string> = {
      nome: 'Ana Sintética',
      nascimento: '05/03/1990',
      celular: '(48) 99999-0000',
      senha: 'senha-de-teste',
      'cf-turnstile-response': 'token-perfil',
      ...extra,
    }
    for (const [nome, valor] of Object.entries(campos)) form.set(nome, valor)
    return form
  }

  test('campo a campo: nascimento em AAAA-MM-DD, a senha e o Turnstile; CPF, e-mail, UF e user_id do cliente somem', async () => {
    await perfil.alterarDadosAcao(
      formulario({
        user_id: 'outra-pessoa',
        cpf: '529.982.247-25',
        email: 'outra@teste.local',
        uf: 'SP',
        telefone_enc: 'v1:aaa:bbb:ccc',
        alterados: 'nome',
      }),
    )
    expect(ultimaChamada()).toEqual([
      conta.alterarDados,
      {
        nome: 'Ana Sintética',
        nascimento: '1990-03-05',
        celular: '(48) 99999-0000',
        senha: 'senha-de-teste',
        turnstile: 'token-perfil',
      },
    ])
  })

  test('celular em branco: a chave não vai (o celular atual fica)', async () => {
    await perfil.alterarDadosAcao(formulario({ celular: '' }))
    expect(ultimaChamada()[1]).not.toHaveProperty('celular')
    await perfil.alterarDadosAcao(formulario({ celular: '   ' }))
    expect(ultimaChamada()[1]).not.toHaveProperty('celular')
    const semCampo = formulario()
    semCampo.delete('celular')
    await perfil.alterarDadosAcao(semCampo)
    expect(ultimaChamada()[1]).not.toHaveProperty('celular')
  })

  test('nascimento que não é data vai como veio (o serviço recusa); campo que não é texto vira vazio', async () => {
    await perfil.alterarDadosAcao(formulario({ nascimento: '31/02/1990' }))
    expect((ultimaChamada()[1] as Record<string, string>).nascimento).toBe('31/02/1990')
    const form = formulario()
    form.set('nome', new Blob(['x']))
    await perfil.alterarDadosAcao(form)
    expect((ultimaChamada()[1] as Record<string, string>).nome).toBe('')
  })

  test('nome longo não é cortado em 120 (o serviço recusa em vez de gravar um nome truncado)', async () => {
    const longo = `Ana ${'x'.repeat(130)}`
    await perfil.alterarDadosAcao(formulario({ nome: longo }))
    expect((ultimaChamada()[1] as Record<string, string>).nome).toBe(longo)
  })

  test('aceito revalida a moldura e devolve só os nomes dos campos e as contagens (sem a senha)', async () => {
    chamar.mockResolvedValueOnce({
      ok: true,
      dados: { alterados: ['nome', 'celular'], brindes_atualizados: 1, brindes_com_a_logistica: 0 },
    })
    const r = await perfil.alterarDadosAcao(formulario())
    expect(revalidatePath).toHaveBeenCalledWith('/app', 'layout')
    expect(r).toEqual({
      ok: true,
      dados: { alterados: ['nome', 'celular'], brindes_atualizados: 1, brindes_com_a_logistica: 0 },
    })
    expect(JSON.stringify(r)).not.toContain('senha-de-teste')
  })

  test('menor de idade: o texto do campo traz a idade mínima; nada é revalidado', async () => {
    chamar.mockResolvedValueOnce({
      ok: false,
      erro: 'entrada_invalida',
      mensagem: 'Confira os campos destacados.',
      campos: { nascimento: { erro: 'menor_de_idade', mensagem: 'A campanha é para maiores de anos.' } },
    })
    const r = await perfil.alterarDadosAcao(formulario({ nascimento: '05/03/2015' }))
    expect(r).toMatchObject({
      ok: false,
      erro: 'entrada_invalida',
      campos: { nascimento: { erro: 'menor_de_idade', mensagem: 'A campanha é para maiores de 18 anos.' } },
    })
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  test('senha errada não revalida', async () => {
    chamar.mockResolvedValueOnce({ ok: false, erro: 'senha_incorreta', mensagem: 'Senha incorreta.' })
    expect(await perfil.alterarDadosAcao(formulario())).toMatchObject({ ok: false, erro: 'senha_incorreta' })
    expect(revalidatePath).not.toHaveBeenCalled()
  })
})

describe('resgate: confirmar o resgate de um brinde disponível (resgate_confirmado)', () => {
  function formulario(campos: Record<string, string>): FormData {
    const form = new FormData()
    for (const [nome, valor] of Object.entries({
      id: '12',
      celular: '(11) 98765-4321',
      senha: 'senha-de-teste',
      'cf-turnstile-response': 'token-resgate',
      ...campos,
    }))
      form.set(nome, valor)
    return form
  }
  const ENDERECO = {
    cep: '88703-105',
    logradouro: 'Rua Sintética',
    numero: '10',
    bairro: 'Centro',
    cidade: 'Tubarão',
    uf: 'SC',
  }

  test('com o endereço do perfil: só o id, a senha e o Turnstile (campos a mais do cliente somem)', async () => {
    await resgateAcoes.confirmarResgateAcao(
      formulario({ usar_endereco_do_perfil: 'sim', user_id: 'outra-pessoa', status: 'solicitado', ...ENDERECO }),
    )
    expect(ultimaChamada()).toEqual([
      resgate.confirmar,
      { id: 12, celular: '(11) 98765-4321', senha: 'senha-de-teste', turnstile: 'token-resgate' },
    ])
  })

  test('com outro endereço: campo a campo; complemento vazio não vai; um salvar_no_perfil forjado não passa', async () => {
    await resgateAcoes.confirmarResgateAcao(formulario({ ...ENDERECO, complemento: '  ', salvar_no_perfil: 'nao' }))
    expect(ultimaChamada()).toEqual([
      resgate.confirmar,
      {
        id: 12,
        endereco: ENDERECO,
        celular: '(11) 98765-4321',
        senha: 'senha-de-teste',
        turnstile: 'token-resgate',
      },
    ])
    await resgateAcoes.confirmarResgateAcao(formulario({ ...ENDERECO, complemento: ' apto 2 ', referencia: ' bar ' }))
    expect(ultimaChamada()[1]).toMatchObject({ endereco: { complemento: 'apto 2', referencia: 'bar' } })
  })

  test('id que não é só dígitos vai como texto (o serviço recusa); nunca vira outro número', async () => {
    await resgateAcoes.confirmarResgateAcao(formulario({ id: '12; drop', usar_endereco_do_perfil: 'sim' }))
    expect(ultimaChamada()[1]).toMatchObject({ id: '12; drop' })
  })

  test('aceito revalida a moldura e não devolve a senha; recusado não revalida', async () => {
    chamar.mockResolvedValueOnce({
      ok: true,
      dados: {
        id: 12,
        protocolo: 'BALY-2026-000012',
        status: 'solicitado',
        confirmado_em: 'x',
        prazo_postagem_ate: 'y',
        endereco_salvo: false,
        email: 'p***@teste.local',
      },
    })
    const r = await resgateAcoes.confirmarResgateAcao(formulario({ usar_endereco_do_perfil: 'sim' }))
    expect(revalidatePath).toHaveBeenCalledWith('/app', 'layout')
    expect(JSON.stringify(r)).not.toContain('senha-de-teste')
    revalidatePath.mockClear()
    chamar.mockResolvedValueOnce({
      ok: false,
      erro: 'resgate_ja_confirmado',
      mensagem: 'Este resgate já foi confirmado.',
    })
    expect(await resgateAcoes.confirmarResgateAcao(formulario({ usar_endereco_do_perfil: 'sim' }))).toMatchObject({
      ok: false,
      erro: 'resgate_ja_confirmado',
    })
    expect(revalidatePath).not.toHaveBeenCalled()
  })
})
