'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { Icone } from '@/components/app/Icone'
import { Aviso } from '@/components/painel/Aviso'
import { px } from '@/components/painel/colega'
import { useAcao } from '@/components/painel/useAcao'
import type { FalhaDaAcao } from '@/components/painel/useAcao'
import { normalizarChave } from '@baly/core/nfce'
import { verFoto } from '@/lib/acoes/moderacao'
import { rotulosDoPainel } from '@/lib/mensagens'
import { chaveDoQr } from '@/lib/qr/chaveLida'

/**
 * O visor do `admin-moderacao-cupom.html` do colega (M5): a foto abre no "Abrir foto" (como no mockup: "A foto abre
 * por 60 segundos e cada abertura fica registrada"), pela `moderacao foto`, que registra a visualização só depois de
 * assinar a URL (P-171). A URL vai **só** no `src` de um `<img referrerPolicy="no-referrer">` direto do Storage: sem
 * `next/image`, sem passar a imagem pelo servidor, sem baixar, sem guardar a URL. "Zoom" e "Girar" na própria tela;
 * com mais de uma foto, "Foto 1, 2…". Depois de carregar, o navegador lê o QR da foto (`BarcodeDetector`, se houver)
 * e compara com a chave, sem gravar nem enviar nada. Arquivo ausente do Storage (`foto_indisponivel`): aviso fixo.
 */
export interface PropsFotoCupom {
  readonly id: number
  readonly protocolo: string
  readonly chave: string
  readonly fotos: readonly { readonly foto_id: string; readonly ordem: number }[]
  readonly aoVer: () => void
  /** Erro que encerra o cupom (reserva vencida, conflito, decidido): a tela volta à fila. */
  readonly aoEncerrar: (falha: FalhaDaAcao) => void
}

const ENCERRAM = new Set(['reserva_expirada', 'conflito_interesse', 'cupom_nao_encontrado', 'cupom_ja_decidido'])
/** P-171: o arquivo não está no Storage. Pedir de novo não muda nada: fica o aviso e o "Liberar" do cupom. */
const SEM_ARQUIVO = 'foto_indisponivel'
const ZOOMS = [1, 1.5, 2, 3] as const

type LeituraDoQr = 'confere' | 'diverge' | 'sem_qr' | 'sem_leitor' | null

interface DetectorDeQr {
  detect(fonte: ImageBitmapSource): Promise<readonly { readonly rawValue: string }[]>
}

/** Lê o QR da foto no navegador (uma cópia por `fetch`, para a foto da tela não depender de CORS). */
async function lerQrDaFoto(url: string): Promise<{ readonly texto: string | null } | 'sem_leitor'> {
  const Nativo: unknown = Reflect.get(globalThis, 'BarcodeDetector')
  if (typeof Nativo !== 'function') return 'sem_leitor'
  const Construtor = Nativo as {
    new (o: { formats: string[] }): DetectorDeQr
    getSupportedFormats(): Promise<string[]>
  }
  if (!(await Construtor.getSupportedFormats()).includes('qr_code')) return 'sem_leitor'
  const resposta = await fetch(url, { referrerPolicy: 'no-referrer', credentials: 'omit' })
  if (!resposta.ok) return { texto: null }
  const imagem = await createImageBitmap(await resposta.blob())
  try {
    const [lido] = await new Construtor({ formats: ['qr_code'] }).detect(imagem)
    return { texto: lido?.rawValue ?? null }
  } finally {
    imagem.close()
  }
}

export function FotoCupom({ id, protocolo, chave, fotos, aoVer, aoEncerrar }: PropsFotoCupom) {
  const executar = useAcao()
  const ordenadas = [...fotos].sort((a, b) => a.ordem - b.ordem)
  const [indice, setIndice] = useState(0)
  const [aberta, setAberta] = useState(false)
  const [url, setUrl] = useState<string | null>(null)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)
  const [zoom, setZoom] = useState(0)
  const [giro, setGiro] = useState(0)
  const [qr, setQr] = useState<LeituraDoQr>(null)
  const repeticoes = useRef(0)
  const fotoId = ordenadas[indice]?.foto_id ?? null

  const pedir = useCallback(async () => {
    if (fotoId === null) return
    setUrl(null)
    setFalha(null)
    setQr(null)
    const r = await executar(() => verFoto(id, fotoId))
    if (!r.ok) {
      setFalha(r)
      if (ENCERRAM.has(r.erro)) aoEncerrar(r)
      return
    }
    setUrl(r.dados.url)
  }, [executar, id, fotoId, aoEncerrar])

  useEffect(() => {
    repeticoes.current = 0
    if (aberta) void pedir()
  }, [aberta, pedir])

  function conferirQr(endereco: string): void {
    void lerQrDaFoto(endereco)
      .then((lido) => {
        if (lido === 'sem_leitor') {
          setQr('sem_leitor')
          return
        }
        const lida = lido.texto === null ? null : chaveDoQr(lido.texto)
        if (!lida?.ok) setQr('sem_qr')
        else setQr(normalizarChave(lida.chave) === normalizarChave(chave) ? 'confere' : 'diverge')
      })
      .catch(() => {
        setQr('sem_qr')
      })
  }

  if (ordenadas.length === 0) return <Aviso tipo="erro">{rotulosDoPainel.sem_foto}</Aviso>

  const escala = ZOOMS[zoom] ?? 1

  return (
    <div className={px('visor')}>
      <div className={px('visor__foto')}>
        {url === null ? (
          falha === null ? (
            <span>
              {aberta
                ? rotulosDoPainel.carregando_foto
                : 'A foto abre por 60 segundos e cada abertura fica registrada.'}
            </span>
          ) : falha.erro === SEM_ARQUIVO ? (
            <Aviso tipo="erro">{falha.mensagem}</Aviso>
          ) : (
            <span>{falha.mensagem}</span>
          )
        ) : (
          <img
            src={url}
            alt={`Foto do cupom ${protocolo}`}
            referrerPolicy="no-referrer"
            draggable={false}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'contain',
              transform: `rotate(${String(giro)}deg) scale(${String(escala)})`,
            }}
            onLoad={() => {
              aoVer()
              conferirQr(url)
            }}
            onError={() => {
              // URL vencida ou falha de rede: pede outra uma vez.
              if (repeticoes.current < 1) {
                repeticoes.current += 1
                void pedir()
              } else {
                setUrl(null)
                setFalha({ ok: false, erro: 'erro_interno', mensagem: rotulosDoPainel.foto_nao_carregou })
              }
            }}
          />
        )}
      </div>
      <div className={px('linha')} style={{ '--g': '8px' } as CSSProperties}>
        <button
          className={px('botao botao--peq')}
          type="button"
          disabled={aberta && falha === null}
          onClick={() => {
            if (aberta) void pedir()
            else setAberta(true)
          }}
        >
          <Icone nome="olho" />
          {aberta && falha === null ? 'Foto aberta' : 'Abrir foto'}
        </button>
        <button
          className={px('botao botao--contorno botao--peq')}
          type="button"
          aria-label={`Zoom: ${String(escala)}x`}
          onClick={() => {
            setZoom((z) => (z + 1) % ZOOMS.length)
          }}
        >
          <Icone nome="zoom" />
          Zoom
        </button>
        <button
          className={px('botao botao--contorno botao--peq')}
          type="button"
          onClick={() => {
            setGiro((g) => (g + 90) % 360)
          }}
        >
          <Icone nome="girar" />
          Girar
        </button>
        {ordenadas.length > 1
          ? ordenadas.map((f, i) => (
              <button
                key={f.foto_id}
                className={px('botao botao--peq', i === indice ? '' : 'botao--contorno')}
                type="button"
                aria-pressed={i === indice}
                onClick={() => {
                  setIndice(i)
                  setAberta(true)
                }}
              >
                Foto {i + 1}
              </button>
            ))
          : null}
      </div>
      {qr === null ? null : (
        <div className={px('linha')} style={{ '--g': '8px' } as CSSProperties}>
          {qr === 'confere' ? (
            <span className={px('status status--ok')}>QR confere com a chave</span>
          ) : qr === 'diverge' ? (
            <span className={px('status status--erro')}>QR não confere com a chave</span>
          ) : qr === 'sem_qr' ? (
            <span className={px('status status--neutro')}>QR não lido na foto</span>
          ) : (
            <span className={px('status status--neutro')}>Leitura do QR indisponível neste navegador</span>
          )}
          <span className={px('mini suave')}>Leitura feita no navegador, sem gravar.</span>
        </div>
      )}
    </div>
  )
}
