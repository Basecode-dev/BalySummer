import { createHash, randomUUID } from 'node:crypto'
import { describe, expect, test, vi } from 'vitest'
import { REF_DESENVOLVIMENTO, TURNSTILE_SEGREDOS_DE_TESTE } from '../config/env.ts'
import {
  ARQUIVOS_HOSTIS,
  FOTOS_LIMPAVEIS,
  fotoCupomSintetica,
  fotoCupomSinteticaLimpa,
  jpegMinimo,
  MAIS_ARQUIVOS_HOSTIS,
} from '../foto/sintetico.ts'
import { CODIGO_SQL_DA_CHAVE, formatarCnpj } from '../nfce/chave.ts'
import { gerarChave, gerarCnpj, gerarQr } from '../nfce/sintetico.ts'
import { criarIpConfiavel } from '../nucleo/adaptador.ts'
import { mensagens } from '../nucleo/mensagens.ts'
import type { Contexto } from '../nucleo/servico.ts'
import { criarVerificadorTurnstile } from '../nucleo/turnstile.ts'
import {
  argsDe,
  armazemDublado,
  dublesDoCupom,
  excecaoSql,
  hashesDublados,
  okSql,
  recusaSql,
  TOKEN,
  URL_UPLOAD_DUBLADA,
} from './dubles.fixture.ts'
import { checarChave, criarPedirUpload, criarProcessarFoto } from './index.ts'

const CTX: Contexto = { ip: criarIpConfiavel('198.51.100.77'), user_agent: 'cli-teste/1.0', aparelho: 'aparelho-x' }
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

/** Nada que identifique a foto, o QR ou o caminho pode sair num resultado (S03-05). */
function semVazamento(resultado: unknown, ...proibidos: string[]): void {
  const texto = JSON.stringify(resultado)
  for (const termo of ['cupons-upload', '.jpg', 'qr', 'versao', 'ambiente', 'origem', 'proprio', ...proibidos]) {
    expect(texto).not.toContain(termo)
  }
}

// ── cupom checar-chave ─────────────────────────────────────────────────────────────────────────────────────────────

describe('checarChave (cupom checar-chave): recebe só a chave', () => {
  const chaveValida = gerarChave({ cnpj: gerarCnpj({ alfanumerico: true }) })
  const respostaOk = okSql({ ok: true, loja: 'MERCADO SINTETICO LTDA', cidade: 'Campinas' })

  test('S03-V2: o schema recusa qr_texto (entrada_invalida, sem sessão nem banco)', async () => {
    const { deps, ordem } = dublesDoCupom({ check_receipt_key: respostaOk })
    const qr = gerarQr(2, chaveValida)
    for (const entrada of [{ qr_texto: qr }, { chave: chaveValida, qr_texto: qr }, { qr: qr }]) {
      expect(await checarChave(deps, { entrada, token: TOKEN, ctx: CTX })).toMatchObject({
        ok: false,
        erro: 'entrada_invalida',
      })
    }
    expect(ordem).toEqual([])
  })

  test('S03-02: minúsculas, espaços e CNPJ com letras → normalizada, aceita e devolvida como K3', async () => {
    const { deps, rpc, usuario, sessao } = dublesDoCupom({ check_receipt_key: respostaOk })
    const digitada = chaveValida.toLowerCase().replace(/(.{4})/g, '$1 ')
    const r = await checarChave(deps, { entrada: { chave: ` ${digitada} ` }, token: TOKEN, ctx: CTX })
    expect(argsDe(rpc, 'check_receipt_key')).toEqual({
      p_access_key: chaveValida,
      p_user_id: usuario,
      p_session_id: sessao,
    })
    expect(r).toEqual({
      ok: true,
      dados: {
        chave: chaveValida,
        uf: 'SP',
        cnpj: formatarCnpj(chaveValida.slice(6, 20)),
        loja: 'MERCADO SINTETICO LTDA',
        cidade: 'Campinas',
        emissao: `${chaveValida.slice(4, 6)}/20${chaveValida.slice(2, 4)}`,
        modelo: 65,
      },
    })
  })

  test('S03-05: saída só com os campos do contrato, mesmo se o banco devolver mais (sem dados do QR)', async () => {
    const { deps } = dublesDoCupom({
      check_receipt_key: okSql({
        ok: true,
        loja: null,
        proprio: false,
        qr_url: 'https://evil.test/?p=x',
        versao: 3,
        ambiente: 1,
        origem: 'qr',
        user_id: randomUUID(),
      }),
    })
    const r = await checarChave(deps, { entrada: { chave: chaveValida }, token: TOKEN, ctx: CTX })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(Object.keys(r.dados).sort()).toEqual(['chave', 'cidade', 'cnpj', 'emissao', 'loja', 'modelo', 'uf'])
    expect(r.dados.loja).toBeNull()
    expect(r.dados.cidade).toBeNull()
    semVazamento(r, 'evil.test', 'user_id')
  })

  test('K3: loja e cidade presentes e nulas (sem nome conhecido) → null na saída', async () => {
    const { deps } = dublesDoCupom({ check_receipt_key: okSql({ ok: true, loja: null, cidade: null }) })
    const r = await checarChave(deps, { entrada: { chave: chaveValida }, token: TOKEN, ctx: CTX })
    expect(r).toMatchObject({
      ok: true,
      dados: { loja: null, cidade: null, cnpj: formatarCnpj(chaveValida.slice(6, 20)) },
    })
  })

  test('chave fora do formato → chave_formato, sem chamar o banco', async () => {
    const { deps, rpc } = dublesDoCupom({ check_receipt_key: respostaOk })
    for (const chave of ['123', `${chaveValida}0`, `${chaveValida.slice(0, 43)}X`, 'Ç'.repeat(44)]) {
      expect(await checarChave(deps, { entrada: { chave }, token: TOKEN, ctx: CTX })).toEqual({
        ok: false,
        erro: 'chave_formato',
      })
    }
    expect(rpc).not.toHaveBeenCalled()
  })

  test('S03-06: chave ocupada (inclusive cupom próprio reprovado, com proprio) → chave_ja_usada', async () => {
    const { deps } = dublesDoCupom({
      check_receipt_key: okSql({ ok: false, motivo: 'key_already_used', proprio: true }),
    })
    const r = await checarChave(deps, { entrada: { chave: chaveValida }, token: TOKEN, ctx: CTX })
    expect(r).toEqual({ ok: false, erro: 'chave_ja_usada' })
  })

  test('S-09: chave de NF-e (modelo 55) → aceita, com modelo 55 na saída (K3)', async () => {
    const nfe = gerarChave({ modelo: '55', tpEmis: '6' })
    const { deps } = dublesDoCupom({ check_receipt_key: respostaOk })
    expect(await checarChave(deps, { entrada: { chave: nfe }, token: TOKEN, ctx: CTX })).toMatchObject({
      ok: true,
      dados: { chave: nfe, modelo: 55 },
    })
  })

  test.each([
    ['cadastro_encerrado', 'cadastro_encerrado'],
    ['limite_campanha', 'limite_campanha'],
  ])('S-09: recusa devolvida %s pelo banco → %s', async (sql, contrato) => {
    const { deps } = dublesDoCupom({ check_receipt_key: okSql({ ok: false, motivo: sql }) })
    expect(await checarChave(deps, { entrada: { chave: chaveValida }, token: TOKEN, ctx: CTX })).toEqual({
      ok: false,
      erro: contrato,
    })
  })

  test.each(Object.entries(CODIGO_SQL_DA_CHAVE))('recusa %s ← %s do banco', async (contrato, sql) => {
    const { deps } = dublesDoCupom({ check_receipt_key: recusaSql(sql) })
    expect(await checarChave(deps, { entrada: { chave: chaveValida }, token: TOKEN, ctx: CTX })).toEqual({
      ok: false,
      erro: contrato,
    })
  })

  test('31ª conferência na hora (rate_limited devolvido) → limite_excedido', async () => {
    const { deps } = dublesDoCupom({ check_receipt_key: recusaSql('rate_limited') })
    expect(await checarChave(deps, { entrada: { chave: chaveValida }, token: TOKEN, ctx: CTX })).toEqual({
      ok: false,
      erro: 'limite_excedido',
    })
  })

  test('recusa devolvida com aguarde_s ({ok:false, motivo, aguarde_s}) → aguarde_s chega à tela', async () => {
    const { deps } = dublesDoCupom({
      check_receipt_key: okSql({ ok: false, motivo: 'rate_limited', aguarde_s: 1799.2 }),
    })
    expect(await checarChave(deps, { entrada: { chave: chaveValida }, token: TOKEN, ctx: CTX })).toEqual({
      ok: false,
      erro: 'limite_excedido',
      aguarde_s: 1800,
    })
  })

  test('S03-V11: checar-chave não chama o Turnstile', async () => {
    const { deps } = dublesDoCupom({ check_receipt_key: respostaOk })
    await checarChave(deps, { entrada: { chave: chaveValida }, token: TOKEN, ctx: CTX })
    expect(deps.turnstile).not.toHaveBeenCalled()
  })

  test('sem login → nao_autenticado, sem chamar o banco', async () => {
    const { deps, rpc } = dublesDoCupom({ check_receipt_key: respostaOk })
    expect(await checarChave(deps, { entrada: { chave: chaveValida }, token: null, ctx: CTX })).toEqual({
      ok: false,
      erro: 'nao_autenticado',
    })
    expect(rpc).not.toHaveBeenCalled()
  })

  test('S03-V10: erro do banco com details ou Failing row → erro_interno, sem o texto original (AC-30)', async () => {
    const vazamento = 'Failing row contains (35261012ABC34501DE3565001000000123100000001X, 123.456.789-09)'
    for (const erro of [excecaoSql(vazamento, '23514'), excecaoSql('duplicate key value', '23505')]) {
      const { deps } = dublesDoCupom({ check_receipt_key: erro })
      const r = await checarChave(deps, { entrada: { chave: chaveValida }, token: TOKEN, ctx: CTX })
      expect(r).toEqual({ ok: false, erro: 'erro_interno' })
      const registrado = JSON.stringify(deps.falhou.mock.calls)
      for (const texto of ['Failing row', '123.456.789-09', 'duplicate key']) {
        expect(JSON.stringify(r)).not.toContain(texto)
        expect(registrado).not.toContain(texto)
      }
    }
  })
})

// ── cupom url ──────────────────────────────────────────────────────────────────────────────────────────────────────

describe('pedirUpload (cupom url): Turnstile, caminho do servidor e limites no banco', () => {
  function cenario(respostaEmissao?: (uid: string) => unknown) {
    const dubles = dublesDoCupom({
      issue_upload: () => {
        const id = randomUUID()
        const padrao = {
          ok: true,
          id,
          path: `${dubles.usuario}/${id}.jpg`,
          expira_em: '2026-10-26T15:05:00.123456+00:00',
        }
        return okSql(respostaEmissao === undefined ? padrao : respostaEmissao(dubles.usuario))
      },
    })
    const { armazem } = armazemDublado(dubles.ordem)
    const pedirUpload = criarPedirUpload({ fotos: armazem, hashes: hashesDublados })
    return { ...dubles, armazem, pedirUpload }
  }

  test('S03-V11: sem token do Turnstile → captcha_invalido, sem sessão, banco nem rede', async () => {
    const { deps, rpc, getClaims, pedirUpload, armazem } = cenario()
    const buscar = vi.fn<typeof fetch>()
    const turnstile = criarVerificadorTurnstile({
      segredo: () => TURNSTILE_SEGREDOS_DE_TESTE[0] ?? '',
      ambiente: { modo: 'ligado', ref: REF_DESENVOLVIMENTO },
      fetch: buscar,
    })
    for (const entrada of [{}, { turnstile: '' }, { turnstile: 42 }]) {
      const r = await pedirUpload({ ...deps, turnstile }, { entrada, token: TOKEN, ctx: CTX })
      expect(r).toEqual({ ok: false, erro: 'captcha_invalido' })
    }
    expect(buscar).not.toHaveBeenCalled()
    expect(getClaims).not.toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalled()
    expect(armazem.urlDeUpload).not.toHaveBeenCalled()
  })

  test('ordem: Zod → Turnstile (cupom_url) → sessão → acesso → issue_upload → URL do Storage', async () => {
    const { deps, ordem, pedirUpload } = cenario()
    const r = await pedirUpload(deps, { entrada: { turnstile: 'token-do-widget' }, token: TOKEN, ctx: CTX })
    expect(r.ok).toBe(true)
    expect(ordem).toEqual(['turnstile', 'sessao', 'acesso:cupom.url', 'sql:issue_upload', 'armazem:url'])
    expect(deps.turnstile).toHaveBeenCalledWith({ token: 'token-do-widget', acao: 'cupom_url', ip: CTX.ip })
    // Os limites (20 por participante, 60 por IP) ficam na issue_upload, que devolve a recusa (S-03).
    expect(deps.consumirLimite).not.toHaveBeenCalled()
  })

  test('o banco recebe só o HMAC do IP e do aparelho; o caminho nasce no banco', async () => {
    const { deps, rpc, usuario, sessao, pedirUpload, armazem } = cenario()
    await pedirUpload(deps, { entrada: { turnstile: 't' }, token: TOKEN, ctx: CTX })
    const args = argsDe(rpc, 'issue_upload')
    expect(args).toEqual({
      p_ip_hash: hashesDublados.ip(CTX.ip),
      p_device_hash: hashesDublados.aparelho('aparelho-x'),
      p_user_id: usuario,
      p_session_id: sessao,
    })
    expect(JSON.stringify(args)).not.toContain('198.51.100.77')
    expect(JSON.stringify(args)).not.toContain('aparelho-x')
    const [caminho] = armazem.urlDeUpload.mock.calls[0] ?? []
    expect(caminho).toMatch(new RegExp(`^${usuario}/[0-9a-f-]{36}\\.jpg$`))
  })

  test('sem aparelho → p_device_hash nulo', async () => {
    const { deps, rpc, pedirUpload } = cenario()
    await pedirUpload(deps, { entrada: { turnstile: 't' }, token: TOKEN, ctx: { ...CTX, aparelho: null } })
    expect(argsDe(rpc, 'issue_upload')).toMatchObject({ p_device_hash: null })
  })

  test('saída do K7: foto_id, url_upload, max_bytes de 3 MB, tipo e expira_em em UTC', async () => {
    const { deps, pedirUpload } = cenario()
    const r = await pedirUpload(deps, { entrada: { turnstile: 't' }, token: TOKEN, ctx: CTX })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(Object.keys(r.dados).sort()).toEqual(['expira_em', 'foto_id', 'max_bytes', 'tipo', 'url_upload'])
    expect(r.dados).toMatchObject({
      url_upload: URL_UPLOAD_DUBLADA,
      max_bytes: 3_145_728,
      tipo: 'image/jpeg',
      expira_em: '2026-10-26T15:05:00.123Z',
    })
    // O caminho não sai como campo; ele está só dentro da `url_upload` (uso único), que a CLI não imprime.
    expect(r.dados.foto_id).toMatch(/^[0-9a-f-]{36}$/)
  })

  test('21º upload do participante ou 61º do IP (rate_limited devolvido) → limite_uploads', async () => {
    const { deps, pedirUpload, armazem } = cenario(() => ({ ok: false, motivo: 'rate_limited' }))
    expect(await pedirUpload(deps, { entrada: { turnstile: 't' }, token: TOKEN, ctx: CTX })).toEqual({
      ok: false,
      erro: 'limite_uploads',
    })
    expect(armazem.urlDeUpload).not.toHaveBeenCalled()
  })

  test('S-09: depois do fim do cadastro, sem cupom para reenviar (cadastro_encerrado devolvido) → sem URL', async () => {
    const { deps, pedirUpload, armazem } = cenario(() => ({ ok: false, motivo: 'cadastro_encerrado' }))
    expect(await pedirUpload(deps, { entrada: { turnstile: 't' }, token: TOKEN, ctx: CTX })).toEqual({
      ok: false,
      erro: 'cadastro_encerrado',
    })
    expect(armazem.urlDeUpload).not.toHaveBeenCalled()
  })

  test('limite de uploads com aguarde_s → limite_uploads com aguarde_s', async () => {
    const { deps, pedirUpload } = cenario(() => ({ ok: false, motivo: 'rate_limited', aguarde_s: 600 }))
    expect(await pedirUpload(deps, { entrada: { turnstile: 't' }, token: TOKEN, ctx: CTX })).toEqual({
      ok: false,
      erro: 'limite_uploads',
      aguarde_s: 600,
    })
  })

  test('modo instabilidade (service_paused) → servico_pausado', async () => {
    const dubles = dublesDoCupom({ issue_upload: excecaoSql('service_paused') })
    const { armazem } = armazemDublado(dubles.ordem)
    const pedirUpload = criarPedirUpload({ fotos: armazem, hashes: hashesDublados })
    expect(await pedirUpload(dubles.deps, { entrada: { turnstile: 't' }, token: TOKEN, ctx: CTX })).toEqual({
      ok: false,
      erro: 'servico_pausado',
    })
  })

  test('caminho, bucket, nome de arquivo ou user_id vindos do cliente → entrada_invalida, antes do Turnstile', async () => {
    const { deps, ordem, pedirUpload } = cenario()
    for (const extra of [
      { path: 'outro/arquivo.jpg' },
      { caminho: 'x.jpg' },
      { bucket: 'cupons' },
      { nome: 'a.jpg' },
      { user_id: randomUUID() },
      { expira_em: '2030-01-01T00:00:00Z' },
    ]) {
      const r = await pedirUpload(deps, { entrada: { turnstile: 't', ...extra }, token: TOKEN, ctx: CTX })
      expect(r).toMatchObject({ ok: false, erro: 'entrada_invalida' })
    }
    expect(ordem).toEqual([])
  })

  test('caminho devolvido fora de {uid}/{id}.jpg → erro_interno, sem emitir URL', async () => {
    for (const forma of [
      (uid: string) => ({ ok: true, id: randomUUID(), path: `${uid}/outro.jpg`, expira_em: '2026-10-26T15:05:00Z' }),
      () => ({ ok: true, id: randomUUID(), path: `${randomUUID()}/x.jpg`, expira_em: '2026-10-26T15:05:00Z' }),
      (uid: string) => ({ ok: true, id: 'nao-uuid', path: `${uid}/nao-uuid.jpg`, expira_em: '2026-10-26T15:05:00Z' }),
    ]) {
      const { deps, pedirUpload, armazem } = cenario(forma)
      expect(await pedirUpload(deps, { entrada: { turnstile: 't' }, token: TOKEN, ctx: CTX })).toEqual({
        ok: false,
        erro: 'erro_interno',
      })
      expect(armazem.urlDeUpload).not.toHaveBeenCalled()
    }
  })

  test('Storage indisponível ao assinar a URL → servico_pausado', async () => {
    const { deps, pedirUpload, armazem } = cenario()
    armazem.urlDeUpload.mockResolvedValueOnce(null)
    expect(await pedirUpload(deps, { entrada: { turnstile: 't' }, token: TOKEN, ctx: CTX })).toEqual({
      ok: false,
      erro: 'servico_pausado',
    })
  })
})

// ── cupom processar ────────────────────────────────────────────────────────────────────────────────────────────────

describe('processarFoto (cupom processar): sem decodificar, com reject_upload em toda recusa', () => {
  function cenario(respostas: Parameters<typeof dublesDoCupom>[0] = {}) {
    const fotoId = randomUUID()
    const dubles = dublesDoCupom({
      claim_upload: () => okSql({ ok: true, path: `${dubles.usuario}/${fotoId}.jpg` }),
      register_receipt_photo: okSql({ ok: true }),
      reject_upload: okSql({ ok: true }),
      ...respostas,
    })
    const caminho = `${dubles.usuario}/${fotoId}.jpg`
    const armazenamento = armazemDublado(dubles.ordem)
    const processarFoto = criarProcessarFoto({ fotos: armazenamento.armazem })
    const chamar = (entrada: unknown = { foto_id: fotoId }) =>
      processarFoto(dubles.deps, { entrada, token: TOKEN, ctx: CTX })
    return { ...dubles, ...armazenamento, fotoId, caminho, chamar }
  }

  test('S03-03: metadados removidos, lixo depois do EOI cortado, hashes e dimensões registrados', async () => {
    const { ordem, rpc, originais, finais, caminho, fotoId, usuario, sessao, chamar } = cenario()
    const original = fotoCupomSintetica()
    originais.set(caminho, original)
    const r = await chamar()
    const limpa = fotoCupomSinteticaLimpa()
    expect(r).toEqual({ ok: true, dados: { foto_id: fotoId, bytes_final: limpa.length, metadados_removidos: true } })
    expect(limpa.length).toBeLessThan(original.length)
    expect(finais.get(caminho)).toEqual(limpa)
    // P-108: o original fica para o job `limpar-fotos` (o caminho ocupado faz a url_upload recusar outro PUT).
    expect(originais.get(caminho)).toEqual(original)
    expect(argsDe(rpc, 'register_receipt_photo')).toEqual({
      p_upload_id: fotoId,
      p_bytes: limpa.length,
      p_largura: 600,
      p_altura: 1200,
      p_sha256: sha256(limpa),
      p_sha256_original: sha256(original),
      p_user_id: usuario,
      p_session_id: sessao,
    })
    expect(ordem).toEqual([
      'sessao',
      'acesso:cupom.processar',
      'sql:claim_upload',
      'armazem:metadados',
      'armazem:baixar',
      'armazem:gravar',
      'sql:register_receipt_photo',
    ])
    semVazamento(r)
  })

  test('S03-V11: processar não chama o Turnstile', async () => {
    const { deps, originais, caminho, chamar } = cenario()
    originais.set(caminho, jpegMinimo())
    await chamar()
    expect(deps.turnstile).not.toHaveBeenCalled()
  })

  test('S03-V9: o mesmo arquivo dá o mesmo SHA-256 final, e o original é o dos bytes recebidos', async () => {
    const shas: unknown[] = []
    for (let i = 0; i < 2; i++) {
      const { rpc, originais, caminho, chamar } = cenario()
      originais.set(caminho, fotoCupomSintetica())
      await chamar()
      const args = argsDe(rpc, 'register_receipt_photo')
      expect(args.p_sha256_original).toBe(sha256(fotoCupomSintetica()))
      shas.push(args.p_sha256)
    }
    expect(shas[0]).toBe(shas[1])
  })

  const casosHostis = Object.entries(ARQUIVOS_HOSTIS).map(([nome, arquivo]) => [nome, arquivo] as const)
  const MOTIVO = {
    foto_tipo_invalido: ['photo_not_jpeg'],
    foto_grande: ['photo_too_many_pixels', 'photo_too_big'],
    foto_corrompida: ['photo_unprocessable'],
  } as const

  test.each(casosHostis)(
    'S03-V12: %s → reject_upload com o motivo, nada gravado nem registrado',
    async (_, arquivo) => {
      const { rpc, originais, finais, caminho, fotoId, chamar } = cenario()
      originais.set(caminho, arquivo.bytes())
      const r = await chamar()
      expect(r).toEqual({ ok: false, erro: arquivo.erro })
      const args = argsDe(rpc, 'reject_upload')
      expect(args.p_upload_id).toBe(fotoId)
      expect(MOTIVO[arquivo.erro]).toContain(args.p_motivo)
      expect(rpc.mock.calls.some(([nome]) => nome === 'register_receipt_photo')).toBe(false)
      expect(finais.size).toBe(0)
    },
  )

  test.each(Object.entries(MAIS_ARQUIVOS_HOSTIS))(
    'Dia 5: %s → reject_upload com o motivo exato, nada gravado nem registrado',
    async (_, arquivo) => {
      const { rpc, originais, finais, caminho, chamar } = cenario()
      originais.set(caminho, arquivo.bytes())
      expect(await chamar()).toEqual({ ok: false, erro: arquivo.erro })
      expect(argsDe(rpc, 'reject_upload').p_motivo).toBe(arquivo.motivo)
      expect(rpc.mock.calls.some(([nome]) => nome === 'register_receipt_photo')).toBe(false)
      expect(finais.size).toBe(0)
    },
  )

  test.each(Object.entries(FOTOS_LIMPAVEIS))(
    'Dia 5: %s → gravada limpa, com o SHA-256 do arquivo limpo e o do recebido',
    async (_, caso) => {
      const { rpc, originais, finais, caminho, chamar } = cenario()
      const original = caso.bytes()
      const limpa = caso.limpa()
      originais.set(caminho, original)
      expect(await chamar()).toMatchObject({ ok: true, dados: { bytes_final: limpa.length } })
      expect(finais.get(caminho)).toEqual(limpa)
      expect(argsDe(rpc, 'register_receipt_photo')).toMatchObject({
        p_bytes: limpa.length,
        p_sha256: sha256(limpa),
        p_sha256_original: sha256(original),
      })
      expect(rpc.mock.calls.some(([nome]) => nome === 'reject_upload')).toBe(false)
    },
  )

  test('S03-04: PNG renomeado → foto_tipo_invalido; lado de 3.000 px no SOF → foto_grande (motivos exatos)', async () => {
    const png = cenario()
    png.originais.set(png.caminho, ARQUIVOS_HOSTIS.png.bytes())
    expect(await png.chamar()).toEqual({ ok: false, erro: 'foto_tipo_invalido' })
    expect(argsDe(png.rpc, 'reject_upload').p_motivo).toBe('photo_not_jpeg')

    const grande = cenario()
    grande.originais.set(grande.caminho, jpegMinimo({ largura: 3000, altura: 2000 }))
    expect(await grande.chamar()).toEqual({ ok: false, erro: 'foto_grande' })
    expect(argsDe(grande.rpc, 'reject_upload').p_motivo).toBe('photo_too_many_pixels')
  })

  test('S03-V5: metadados de 5 MB → foto_grande (photo_too_big), sem baixar', async () => {
    const { rpc, armazem, originais, tamanhos, caminho, chamar } = cenario()
    originais.set(caminho, jpegMinimo())
    tamanhos.set(caminho, 5 * 1024 * 1024)
    expect(await chamar()).toEqual({ ok: false, erro: 'foto_grande' })
    expect(armazem.baixarOriginal).not.toHaveBeenCalled()
    expect(argsDe(rpc, 'reject_upload').p_motivo).toBe('photo_too_big')
  })

  test('arquivo baixado maior que 3 MB (metadados sem tamanho) → photo_too_big', async () => {
    const { rpc, armazem, originais, caminho, chamar } = cenario()
    originais.set(caminho, jpegMinimo())
    armazem.metadadosDoOriginal.mockResolvedValueOnce({ existe: true, bytes: null })
    armazem.baixarOriginal.mockResolvedValueOnce({ ok: false, motivo: 'grande' })
    expect(await chamar()).toEqual({ ok: false, erro: 'foto_grande' })
    expect(argsDe(rpc, 'reject_upload').p_motivo).toBe('photo_too_big')
  })

  test('processar sem ter enviado o arquivo → foto_corrompida (photo_unprocessable)', async () => {
    const { rpc, armazem, chamar } = cenario()
    expect(await chamar()).toEqual({ ok: false, erro: 'foto_corrompida' })
    expect(argsDe(rpc, 'reject_upload').p_motivo).toBe('photo_unprocessable')
    expect(armazem.baixarOriginal).not.toHaveBeenCalled()
  })

  test('Storage indisponível (metadados, download ou gravação) → servico_pausado com storage_unavailable', async () => {
    const falhas: ((c: ReturnType<typeof cenario>) => void)[] = [
      (c) => c.armazem.metadadosDoOriginal.mockResolvedValueOnce(null),
      (c) => c.armazem.baixarOriginal.mockResolvedValueOnce({ ok: false, motivo: 'indisponivel' }),
      (c) => c.armazem.gravarFinal.mockResolvedValueOnce(false),
    ]
    for (const falhar of falhas) {
      const c = cenario()
      c.originais.set(c.caminho, jpegMinimo())
      falhar(c)
      expect(await c.chamar()).toEqual({ ok: false, erro: 'servico_pausado' })
      expect(argsDe(c.rpc, 'reject_upload').p_motivo).toBe('storage_unavailable')
      expect(c.rpc.mock.calls.some(([nome]) => nome === 'register_receipt_photo')).toBe(false)
    }
  })

  test.each([
    ['upload_not_found', 'foto_invalida'],
    ['upload_expired', 'upload_expirado'],
    ['upload_already_processed', 'foto_ja_processada'],
  ])('S03-A5/A6: claim_upload recusa %s → %s, sem tocar no Storage', async (motivo, erro) => {
    for (const resposta of [recusaSql(motivo), excecaoSql(motivo)]) {
      const { armazem, originais, caminho, chamar } = cenario({ claim_upload: resposta })
      originais.set(caminho, jpegMinimo())
      expect(await chamar()).toEqual({ ok: false, erro })
      expect(armazem.metadadosDoOriginal).not.toHaveBeenCalled()
      expect(armazem.baixarOriginal).not.toHaveBeenCalled()
    }
  })

  test('caminho devolvido pela claim_upload diferente de {uid}/{foto_id}.jpg → erro_interno, sem tocar no Storage', async () => {
    const outro = randomUUID()
    for (const resposta of [okSql({ ok: true, path: `${outro}/${outro}.jpg` }), okSql({ ok: true })]) {
      const { rpc, armazem, fotoId, chamar } = cenario({ claim_upload: resposta })
      expect(await chamar()).toEqual({ ok: false, erro: 'erro_interno' })
      expect(armazem.metadadosDoOriginal).not.toHaveBeenCalled()
      // O upload reservado é encerrado (reject_upload aceita erro_interno), em vez de ficar em processando.
      expect(argsDe(rpc, 'reject_upload')).toMatchObject({ p_upload_id: fotoId, p_motivo: 'erro_interno' })
    }
  })

  test('registro de upload que não está reservado (upload_not_claimed devolvido) → foto_invalida, final apagado', async () => {
    const { armazem, originais, finais, caminho, chamar } = cenario({
      register_receipt_photo: recusaSql('upload_not_claimed'),
    })
    originais.set(caminho, jpegMinimo())
    expect(await chamar()).toEqual({ ok: false, erro: 'foto_invalida' })
    expect(armazem.apagarFinal).toHaveBeenCalledWith(caminho)
    expect(finais.size).toBe(0)
  })

  test('registro recusado → apaga a foto final e devolve o código mapeado', async () => {
    const { armazem, originais, finais, caminho, chamar } = cenario({
      register_receipt_photo: excecaoSql('not_authenticated', '28000'),
    })
    originais.set(caminho, jpegMinimo())
    // Com a sessão já verificada, `not_authenticated` do banco quer dizer sessão encerrada (núcleo, frente A).
    expect(await chamar()).toEqual({ ok: false, erro: 'sessao_encerrada' })
    expect(armazem.apagarFinal).toHaveBeenCalledWith(caminho)
    expect(finais.size).toBe(0)
  })

  test('foto_id em maiúsculas é normalizado (o caminho do banco é minúsculo)', async () => {
    const { originais, caminho, fotoId, chamar } = cenario()
    originais.set(caminho, jpegMinimo())
    expect(await chamar({ foto_id: fotoId.toUpperCase() })).toMatchObject({ ok: true, dados: { foto_id: fotoId } })
  })

  test('caminho, bucket, hashes, dimensões ou user_id vindos do cliente → entrada_invalida, sem banco', async () => {
    const { ordem, fotoId, chamar } = cenario()
    for (const entrada of [
      { foto_id: 'nao-e-uuid' },
      {},
      { foto_id: fotoId, path: 'x/y.jpg' },
      { foto_id: fotoId, bucket: 'cupons' },
      { foto_id: fotoId, sha256: 'a'.repeat(64) },
      { foto_id: fotoId, largura: 10, altura: 10 },
      { foto_id: fotoId, user_id: randomUUID() },
      { foto_id: fotoId, url: 'https://x.test' },
    ]) {
      expect(await chamar(entrada)).toMatchObject({ ok: false, erro: 'entrada_invalida' })
    }
    expect(ordem).toEqual([])
  })

  test('a mensagem de cada recusa da foto existe', () => {
    for (const codigo of ['foto_tipo_invalido', 'foto_grande', 'foto_corrompida', 'upload_expirado'] as const) {
      expect(mensagens[codigo]).toBeTruthy()
    }
  })
})
