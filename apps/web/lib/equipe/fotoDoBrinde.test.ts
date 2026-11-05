import { describe, expect, test, vi } from 'vitest'
import { enviarFotoDoBrinde } from './fotoDoBrinde.ts'
import type { EtapasDaFoto } from './fotoDoBrinde.ts'

/** A foto do brinde no navegador (brindes_especificacao): a ordem das etapas e onde cada falha para. */

const FOTO = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' })
const URL_UPLOAD = 'https://abcdefghij0123456789.supabase.co/storage/v1/object/upload/sign/premios-upload/9/x.jpg?t=1'
const UPLOAD = '1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed'
const PUBLICA = 'https://abcdefghij0123456789.supabase.co/storage/v1/object/public/premios/9/x.jpg'

function etapas(sobrescrever: Partial<EtapasDaFoto> = {}) {
  const ordem: string[] = []
  const enviar = vi.fn<EtapasDaFoto['enviar']>(() => {
    ordem.push('enviar')
    return Promise.resolve({ ok: true })
  })
  const processar = vi.fn<EtapasDaFoto['processar']>(() => {
    ordem.push('processar')
    return Promise.resolve({ ok: true as const, dados: { imagem_url: PUBLICA } })
  })
  const e: EtapasDaFoto = {
    preparar: () => {
      ordem.push('preparar')
      return Promise.resolve({ ok: true as const, blob: FOTO })
    },
    pedir: () => {
      ordem.push('pedir')
      return Promise.resolve({ ok: true as const, dados: { upload_id: UPLOAD, url_upload: URL_UPLOAD } })
    },
    enviar,
    processar,
    ...sobrescrever,
  }
  return { e, ordem, enviar, processar }
}

describe('foto do brinde no navegador do administrador', () => {
  test('comprime, pede a URL, faz o PUT nela e manda processar o upload devolvido', async () => {
    const { e, ordem, enviar, processar } = etapas()
    expect(await enviarFotoDoBrinde(e)).toEqual({ ok: true, imagemUrl: PUBLICA })
    expect(ordem).toEqual(['preparar', 'pedir', 'enviar', 'processar'])
    expect(enviar).toHaveBeenCalledWith(URL_UPLOAD, FOTO)
    expect(processar).toHaveBeenCalledWith(UPLOAD)
  })

  test('foto que não abre: para antes de pedir a URL (não gasta o limite)', async () => {
    const { e, ordem } = etapas({ preparar: () => Promise.resolve({ ok: false, erro: 'foto_tipo_invalido' }) })
    expect(await enviarFotoDoBrinde(e)).toEqual({ ok: false, etapa: 'preparar', codigo: 'foto_tipo_invalido' })
    expect(ordem).toEqual([])
  })

  test('servidor recusa a URL (sem a marca de administrador): nada é enviado', async () => {
    const falha = { ok: false as const, erro: 'sem_permissao', mensagem: 'Seu acesso não permite esta ação.' }
    const { e, ordem } = etapas({ pedir: () => Promise.resolve(falha) })
    expect(await enviarFotoDoBrinde(e)).toEqual({ ok: false, etapa: 'pedir', falha })
    expect(ordem).toEqual(['preparar'])
  })

  test('PUT recusado: não manda processar; processamento recusado: devolve a falha do servidor', async () => {
    const semPut = etapas({ enviar: () => Promise.resolve({ ok: false }) })
    expect(await enviarFotoDoBrinde(semPut.e)).toEqual({ ok: false, etapa: 'enviar' })
    expect(semPut.ordem).toEqual(['preparar', 'pedir'])
    const falha = { ok: false as const, erro: 'foto_grande', mensagem: 'A foto ficou grande demais. Tire outra.' }
    const recusada = etapas({ processar: () => Promise.resolve(falha) })
    expect(await enviarFotoDoBrinde(recusada.e)).toEqual({ ok: false, etapa: 'processar', falha })
  })
})
