import { randomUUID } from 'node:crypto'
import { describe, expect, test, vi } from 'vitest'
import { urlPublicaDaImagemDoPremio } from '../db/imagensPublicas.ts'
import { ARQUIVOS_HOSTIS, fotoCupomSintetica, fotoCupomSinteticaLimpa, jpegMinimo } from '../foto/sintetico.ts'
import { contexto, montarResgate, PROJETO } from './dubles.fixture.ts'
import { criarArmazemDeImagensDoPremio, criarServicosDaImagemDoPremio } from './imagemDoPremio.ts'
import type { ArmazemDeImagensDoPremio, DownloadDaImagem, StorageDosPremios } from './imagemDoPremio.ts'

/**
 * Foto do brinde (brindes_especificacao): URL de upload só para o administrador, tratamento sem decodificar (assinatura,
 * SOF, metadados fora, 1 MB, 1.600 px), versão final no bucket público e o caminho sempre do banco.
 */

type Amb = ReturnType<typeof montarResgate>

const URL_UPLOAD = `${PROJETO}/storage/v1/object/upload/sign/premios-upload/9/x.jpg?token=t`

function armazemDublado() {
  const originais = new Map<string, Uint8Array>()
  const finais = new Map<string, Uint8Array>()
  const apagados: string[] = []
  const controle = { urlFalha: false, gravarFalha: false, download: null as DownloadDaImagem | null }
  const armazem = {
    urlDeUpload: vi.fn<ArmazemDeImagensDoPremio['urlDeUpload']>(() =>
      Promise.resolve(controle.urlFalha ? null : URL_UPLOAD),
    ),
    baixarOriginal: vi.fn<ArmazemDeImagensDoPremio['baixarOriginal']>((caminho, maxBytes) => {
      if (controle.download !== null) return Promise.resolve(controle.download)
      const bytes = originais.get(caminho)
      if (bytes === undefined) return Promise.resolve({ ok: false, motivo: 'ausente' })
      return Promise.resolve(bytes.length > maxBytes ? { ok: false, motivo: 'grande' } : { ok: true, bytes })
    }),
    gravarFinal: vi.fn<ArmazemDeImagensDoPremio['gravarFinal']>((caminho, bytes) => {
      if (controle.gravarFalha) return Promise.resolve(false)
      finais.set(caminho, bytes)
      return Promise.resolve(true)
    }),
    apagarFinal: vi.fn<ArmazemDeImagensDoPremio['apagarFinal']>((caminho) => {
      apagados.push(`final:${caminho}`)
      finais.delete(caminho)
      return Promise.resolve(true)
    }),
    apagarOriginal: vi.fn<ArmazemDeImagensDoPremio['apagarOriginal']>((caminho) => {
      apagados.push(`original:${caminho}`)
      originais.delete(caminho)
      return Promise.resolve(true)
    }),
  } satisfies ArmazemDeImagensDoPremio
  return { armazem, originais, finais, apagados, controle }
}

function montar() {
  const amb = montarResgate()
  const imagens = armazemDublado()
  const servicos = criarServicosDaImagemDoPremio({ imagens: imagens.armazem })
  return { amb, imagens, servicos }
}

function chamar<T>(
  servico: (
    deps: Amb['deps'],
    chamada: { entrada: unknown; token: string | null; ctx: ReturnType<typeof contexto> },
  ) => T,
  amb: Amb,
  token: string,
  entrada: unknown,
) {
  return servico(amb.deps, { entrada, token, ctx: contexto() })
}

/** O banco do jeito da migração: emite, reserva (uma vez) e registra, guardando o caminho atual da faixa. */
function bancoDaFoto(amb: Amb, premioId = 9) {
  const estado = { atual: null as string | null, status: new Map<string, string>(), rejeitados: [] as string[] }
  amb.responder('issue_reward_upload', (args) => {
    if (args.p_id !== premioId) return { data: null, error: { code: 'P0002', message: 'reward_not_found' } }
    const id = randomUUID()
    estado.status.set(id, 'emitido')
    const expira = new Date(Date.now() + 300_000).toISOString().replace('Z', '+00:00')
    return { data: { ok: true, id, path: `${String(premioId)}/${id}.jpg`, expira_em: expira }, error: null }
  })
  amb.responder('claim_reward_upload', (args) => {
    const id = String(args.p_upload_id)
    const s = estado.status.get(id)
    if (s === undefined) return { data: null, error: { code: 'P0002', message: 'upload_not_found' } }
    if (s !== 'emitido') return { data: null, error: { code: 'P0001', message: 'upload_already_processed' } }
    estado.status.set(id, 'processando')
    return { data: { ok: true, path: `${String(premioId)}/${id}.jpg`, premio_id: premioId }, error: null }
  })
  amb.responder('set_reward_image', (args) => {
    const id = String(args.p_upload_id)
    const anterior = estado.atual
    estado.atual = `${String(premioId)}/${id}.jpg`
    estado.status.set(id, 'processado')
    return { data: { ok: true, id: premioId, anterior }, error: null }
  })
  amb.responder('reject_reward_upload', (args) => {
    estado.rejeitados.push(String(args.p_motivo))
    estado.status.set(String(args.p_upload_id), 'recusado')
    return { data: { ok: true }, error: null }
  })
  amb.responder('remove_reward_image', (args) => {
    const anterior = estado.atual
    estado.atual = null
    return { data: { ok: true, id: args.p_id, anterior }, error: null }
  })
  return estado
}

async function pedir(amb: Amb, servicos: ReturnType<typeof montar>['servicos']) {
  const r = await chamar(servicos.pedirUploadImagem, amb, amb.auditor.token, { id: 9 })
  if (!r.ok) throw new Error(`pedir falhou: ${r.erro}`)
  return r.dados
}

describe('premios imagem url (pedirUploadImagem)', () => {
  test('administrador: caminho do banco, URL assinada no premios-upload, 1 MB e 1.600 px', async () => {
    const { amb, imagens, servicos } = montar()
    bancoDaFoto(amb)
    const r = await chamar(servicos.pedirUploadImagem, amb, amb.auditor.token, { id: 9 })
    expect(r).toMatchObject({
      ok: true,
      dados: { url_upload: URL_UPLOAD, max_bytes: 1_048_576, lado_maximo: 1600, tipo: 'image/jpeg' },
    })
    const uploadId = r.ok ? r.dados.upload_id : ''
    expect(imagens.armazem.urlDeUpload).toHaveBeenCalledWith(`9/${uploadId}.jpg`)
    expect(amb.chamadasDe('issue_reward_upload')[0]?.args).toMatchObject({ p_id: 9 })
    expect(amb.acessos).toContain('premios.pedirUploadImagem')
  })

  test('leitura, logística e participante: barrados antes do banco; auditor sem a marca: o banco recusa', async () => {
    const { amb, servicos } = montar()
    bancoDaFoto(amb)
    expect(await chamar(servicos.pedirUploadImagem, amb, amb.leitura.token, { id: 9 })).toEqual({
      ok: false,
      erro: 'sem_permissao',
    })
    expect(await chamar(servicos.pedirUploadImagem, amb, amb.logistica.token, { id: 9 })).toEqual({
      ok: false,
      erro: 'sem_permissao',
    })
    expect(await chamar(servicos.pedirUploadImagem, amb, amb.participante.token, { id: 9 })).toEqual({
      ok: false,
      erro: 'mfa_obrigatorio',
    })
    expect(amb.chamadasDe('issue_reward_upload')).toHaveLength(0)
    amb.lancar('issue_reward_upload', 'forbidden', '42501')
    expect(await chamar(servicos.pedirUploadImagem, amb, amb.auditor.token, { id: 9 })).toEqual({
      ok: false,
      erro: 'sem_permissao',
    })
  })

  test('limite (recusa devolvida) → limite_uploads com espera; faixa inexistente → premio_indisponivel', async () => {
    const { amb, servicos } = montar()
    amb.responder('issue_reward_upload', () => ({
      data: { ok: false, motivo: 'rate_limited', aguarde_s: 120 },
      error: null,
    }))
    expect(await chamar(servicos.pedirUploadImagem, amb, amb.auditor.token, { id: 9 })).toEqual({
      ok: false,
      erro: 'limite_uploads',
      aguarde_s: 120,
    })
    bancoDaFoto(amb)
    expect(await chamar(servicos.pedirUploadImagem, amb, amb.auditor.token, { id: 10 })).toEqual({
      ok: false,
      erro: 'premio_indisponivel',
    })
  })

  test('caminho do banco de outro prêmio ou Storage indisponível: nada de URL', async () => {
    const { amb, imagens, servicos } = montar()
    const id = randomUUID()
    amb.responder('issue_reward_upload', () => ({
      data: { ok: true, id, path: `10/${id}.jpg`, expira_em: '2026-11-05T10:00:00+00:00' },
      error: null,
    }))
    expect(await chamar(servicos.pedirUploadImagem, amb, amb.auditor.token, { id: 9 })).toEqual({
      ok: false,
      erro: 'erro_interno',
    })
    expect(imagens.armazem.urlDeUpload).not.toHaveBeenCalled()
    bancoDaFoto(amb)
    imagens.controle.urlFalha = true
    expect(await chamar(servicos.pedirUploadImagem, amb, amb.auditor.token, { id: 9 })).toEqual({
      ok: false,
      erro: 'servico_pausado',
    })
  })

  test('entrada: só o id da faixa (nada de caminho, bucket ou tamanho do cliente)', async () => {
    const { amb, servicos } = montar()
    bancoDaFoto(amb)
    for (const entrada of [{}, { id: 0 }, { id: 9, path: '9/x.jpg' }, { id: 9, bucket: 'premios' }]) {
      expect(await chamar(servicos.pedirUploadImagem, amb, amb.auditor.token, entrada)).toMatchObject({
        ok: false,
        erro: 'entrada_invalida',
      })
    }
  })
})

describe('premios imagem processar (processarImagem): sem decodificar', () => {
  test('foto com metadados: final limpa no bucket público, registro com as dimensões do SOF, URL pública', async () => {
    const { amb, imagens, servicos } = montar()
    const banco = bancoDaFoto(amb)
    const { upload_id } = await pedir(amb, servicos)
    const caminho = `9/${upload_id}.jpg`
    imagens.originais.set(caminho, fotoCupomSintetica({ largura: 1200, altura: 900 }))

    const r = await chamar(servicos.processarImagem, amb, amb.auditor.token, { upload_id })
    const limpa = fotoCupomSinteticaLimpa({ largura: 1200, altura: 900 })
    expect(r).toEqual({
      ok: true,
      dados: {
        id: 9,
        imagem_url: urlPublicaDaImagemDoPremio(PROJETO, caminho),
        bytes_final: limpa.length,
        metadados_removidos: true,
      },
    })
    expect(imagens.finais.get(caminho)).toEqual(limpa)
    expect(amb.chamadasDe('set_reward_image')[0]?.args).toMatchObject({
      p_upload_id: upload_id,
      p_bytes: limpa.length,
      p_largura: 1200,
      p_altura: 900,
    })
    expect(banco.atual).toBe(caminho)
    // O original sai do bucket privado depois do tratamento.
    expect(imagens.apagados).toEqual([`original:${caminho}`])
  })

  test('a foto nova apaga a anterior do bucket público (o banco devolve o caminho antigo)', async () => {
    const { amb, imagens, servicos } = montar()
    bancoDaFoto(amb)
    const primeira = await pedir(amb, servicos)
    imagens.originais.set(`9/${primeira.upload_id}.jpg`, jpegMinimo({ largura: 800, altura: 600 }))
    await chamar(servicos.processarImagem, amb, amb.auditor.token, { upload_id: primeira.upload_id })
    const segunda = await pedir(amb, servicos)
    imagens.originais.set(`9/${segunda.upload_id}.jpg`, jpegMinimo({ largura: 800, altura: 600 }))
    expect(
      await chamar(servicos.processarImagem, amb, amb.auditor.token, { upload_id: segunda.upload_id }),
    ).toMatchObject({ ok: true })
    expect(imagens.apagados).toContain(`final:9/${primeira.upload_id}.jpg`)
    expect([...imagens.finais.keys()]).toEqual([`9/${segunda.upload_id}.jpg`])
  })

  test('lado maior que 1.600 px: foto_grande (photo_too_many_pixels), lido só do SOF; nada no bucket público', async () => {
    const { amb, imagens, servicos } = montar()
    const banco = bancoDaFoto(amb)
    const { upload_id } = await pedir(amb, servicos)
    imagens.originais.set(`9/${upload_id}.jpg`, jpegMinimo({ largura: 1601, altura: 900 }))
    expect(await chamar(servicos.processarImagem, amb, amb.auditor.token, { upload_id })).toEqual({
      ok: false,
      erro: 'foto_grande',
    })
    expect(banco.rejeitados).toEqual(['photo_too_many_pixels'])
    expect(imagens.finais.size).toBe(0)
    expect(amb.chamadasDe('set_reward_image')).toHaveLength(0)
  })

  test('arquivo que não é JPEG, corrompido, acima de 1 MB ou ausente: recusa com o motivo da lista fechada', async () => {
    const casos: readonly (readonly [Uint8Array | null, string, string])[] = [
      [ARQUIVOS_HOSTIS.svg.bytes(), 'foto_tipo_invalido', 'photo_not_jpeg'],
      [ARQUIVOS_HOSTIS.truncado.bytes(), 'foto_corrompida', 'photo_unprocessable'],
      [new Uint8Array(1_048_577), 'foto_grande', 'photo_too_big'],
      [null, 'foto_corrompida', 'photo_unprocessable'],
    ]
    for (const [bytes, erro, motivo] of casos) {
      const { amb, imagens, servicos } = montar()
      const banco = bancoDaFoto(amb)
      const { upload_id } = await pedir(amb, servicos)
      if (bytes !== null) imagens.originais.set(`9/${upload_id}.jpg`, bytes)
      expect(await chamar(servicos.processarImagem, amb, amb.auditor.token, { upload_id })).toEqual({ ok: false, erro })
      expect(banco.rejeitados).toEqual([motivo])
      expect(imagens.finais.size).toBe(0)
    }
  })

  test('Storage indisponível (baixar ou gravar): servico_pausado, upload recusado com storage_unavailable', async () => {
    for (const falha of ['baixar', 'gravar'] as const) {
      const { amb, imagens, servicos } = montar()
      const banco = bancoDaFoto(amb)
      const { upload_id } = await pedir(amb, servicos)
      imagens.originais.set(`9/${upload_id}.jpg`, jpegMinimo())
      if (falha === 'baixar') imagens.controle.download = { ok: false, motivo: 'indisponivel' }
      else imagens.controle.gravarFalha = true
      expect(await chamar(servicos.processarImagem, amb, amb.auditor.token, { upload_id })).toEqual({
        ok: false,
        erro: 'servico_pausado',
      })
      expect(banco.rejeitados).toEqual(['storage_unavailable'])
    }
  })

  test('registro recusado pelo banco: a foto final sai do bucket público; processar duas vezes: foto_ja_processada', async () => {
    const { amb, imagens, servicos } = montar()
    bancoDaFoto(amb)
    const { upload_id } = await pedir(amb, servicos)
    imagens.originais.set(`9/${upload_id}.jpg`, jpegMinimo())
    amb.lancar('set_reward_image', 'reward_not_found', 'P0002')
    expect(await chamar(servicos.processarImagem, amb, amb.auditor.token, { upload_id })).toEqual({
      ok: false,
      erro: 'premio_indisponivel',
    })
    expect(imagens.finais.size).toBe(0)
    expect(imagens.apagados).toContain(`final:9/${upload_id}.jpg`)
    expect(await chamar(servicos.processarImagem, amb, amb.auditor.token, { upload_id })).toEqual({
      ok: false,
      erro: 'foto_ja_processada',
    })
  })

  test('caminho devolvido pelo banco fora do formato: nada é baixado nem gravado', async () => {
    const { amb, imagens, servicos } = montar()
    bancoDaFoto(amb)
    amb.responder('claim_reward_upload', () => ({
      data: { ok: true, path: '../cupons/alheio.jpg', premio_id: 9 },
      error: null,
    }))
    const upload_id = randomUUID()
    expect(await chamar(servicos.processarImagem, amb, amb.auditor.token, { upload_id })).toEqual({
      ok: false,
      erro: 'erro_interno',
    })
    expect(imagens.armazem.baixarOriginal).not.toHaveBeenCalled()
    expect(amb.chamadasDe('reject_reward_upload')[0]?.args).toMatchObject({ p_motivo: 'erro_interno' })
  })

  test('não-administrador: sem_permissao; upload de outro (ou inexistente): foto_invalida; vencido: upload_expirado', async () => {
    const { amb, servicos } = montar()
    expect(await chamar(servicos.processarImagem, amb, amb.logistica.token, { upload_id: randomUUID() })).toEqual({
      ok: false,
      erro: 'sem_permissao',
    })
    amb.lancar('claim_reward_upload', 'forbidden', '42501')
    expect(await chamar(servicos.processarImagem, amb, amb.auditor.token, { upload_id: randomUUID() })).toEqual({
      ok: false,
      erro: 'sem_permissao',
    })
    amb.lancar('claim_reward_upload', 'upload_not_found', 'P0002')
    expect(await chamar(servicos.processarImagem, amb, amb.auditor.token, { upload_id: randomUUID() })).toEqual({
      ok: false,
      erro: 'foto_invalida',
    })
    amb.lancar('claim_reward_upload', 'upload_expired')
    expect(await chamar(servicos.processarImagem, amb, amb.auditor.token, { upload_id: randomUUID() })).toEqual({
      ok: false,
      erro: 'upload_expirado',
    })
    expect(await chamar(servicos.processarImagem, amb, amb.auditor.token, { upload_id: 'x' })).toMatchObject({
      ok: false,
      erro: 'entrada_invalida',
    })
  })
})

describe('premios imagem remover (removerImagem)', () => {
  test('tira a foto e apaga o arquivo do bucket público; sem foto: removida falso', async () => {
    const { amb, imagens, servicos } = montar()
    const banco = bancoDaFoto(amb)
    banco.atual = '9/1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed.jpg'
    expect(await chamar(servicos.removerImagem, amb, amb.auditor.token, { id: 9 })).toEqual({
      ok: true,
      dados: { id: 9, removida: true },
    })
    expect(imagens.apagados).toEqual(['final:9/1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed.jpg'])
    expect(await chamar(servicos.removerImagem, amb, amb.auditor.token, { id: 9 })).toEqual({
      ok: true,
      dados: { id: 9, removida: false },
    })
    expect(imagens.apagados).toHaveLength(1)
  })

  test('não-administrador: sem_permissao; faixa inexistente: premio_indisponivel', async () => {
    const { amb, servicos } = montar()
    expect(await chamar(servicos.removerImagem, amb, amb.logistica.token, { id: 9 })).toEqual({
      ok: false,
      erro: 'sem_permissao',
    })
    amb.lancar('remove_reward_image', 'reward_not_found', 'P0002')
    expect(await chamar(servicos.removerImagem, amb, amb.auditor.token, { id: 999 })).toEqual({
      ok: false,
      erro: 'premio_indisponivel',
    })
  })
})

describe('armazém da foto do brinde (Storage)', () => {
  function storageDublado() {
    const chamadas: string[] = []
    const storage: StorageDosPremios = {
      from: (bucket) => ({
        createSignedUploadUrl: (caminho, opcoes) => {
          chamadas.push(`${bucket}:url:${caminho}:${String(opcoes?.upsert)}`)
          return Promise.resolve({ data: { signedUrl: URL_UPLOAD }, error: null })
        },
        download: (caminho) => {
          chamadas.push(`${bucket}:download:${caminho}`)
          return Promise.resolve({ data: new Blob([jpegMinimo()]), error: null })
        },
        upload: (caminho, _corpo, opcoes) => {
          chamadas.push(
            `${bucket}:upload:${caminho}:${opcoes.contentType}:${String(opcoes.upsert)}:${opcoes.cacheControl}`,
          )
          return Promise.resolve({ data: {}, error: null })
        },
        remove: (caminhos) => {
          chamadas.push(`${bucket}:remove:${caminhos.join(',')}`)
          return Promise.resolve({ data: [], error: null })
        },
      }),
    }
    return { storage, chamadas }
  }

  test('entrada no premios-upload (privado), final no premios (público), sem upsert e com cache longo', async () => {
    const { storage, chamadas } = storageDublado()
    const armazem = criarArmazemDeImagensDoPremio(storage)
    expect(await armazem.urlDeUpload('9/a.jpg')).toBe(URL_UPLOAD)
    expect(await armazem.baixarOriginal('9/a.jpg', 1_048_576)).toMatchObject({ ok: true })
    expect(await armazem.baixarOriginal('9/a.jpg', 10)).toEqual({ ok: false, motivo: 'grande' })
    expect(await armazem.gravarFinal('9/a.jpg', jpegMinimo())).toBe(true)
    expect(await armazem.apagarFinal('9/a.jpg')).toBe(true)
    expect(await armazem.apagarOriginal('9/a.jpg')).toBe(true)
    expect(chamadas).toEqual([
      'premios-upload:url:9/a.jpg:false',
      'premios-upload:download:9/a.jpg',
      'premios-upload:download:9/a.jpg',
      'premios:upload:9/a.jpg:image/jpeg:false:31536000',
      'premios:remove:9/a.jpg',
      'premios-upload:remove:9/a.jpg',
    ])
  })

  test('nada lança: exceção ou erro do Storage viram null, false ou indisponível', async () => {
    const quebrado: StorageDosPremios = {
      from: () => ({
        createSignedUploadUrl: () => Promise.reject(new Error('rede')),
        download: () => Promise.resolve({ data: null, error: { statusCode: '404' } }),
        upload: () => Promise.resolve({ data: null, error: { message: 'x' } }),
        remove: () => Promise.reject(new Error('rede')),
      }),
    }
    const armazem = criarArmazemDeImagensDoPremio(quebrado)
    expect(await armazem.urlDeUpload('9/a.jpg')).toBeNull()
    expect(await armazem.baixarOriginal('9/a.jpg', 100)).toEqual({ ok: false, motivo: 'ausente' })
    expect(await armazem.gravarFinal('9/a.jpg', jpegMinimo())).toBe(false)
    expect(await armazem.apagarFinal('9/a.jpg')).toBe(false)
  })
})
