'use client'

import { useId, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { PREMIO_FOTO_LADO_MAXIMO, PREMIO_FOTO_MAX_BYTES } from '@baly/core/resgate/esquemas'
import { pedirUploadImagemPremio, processarImagemPremio, removerImagemPremio } from '@/lib/acoes/gestao'
import { enviarFoto } from '@/lib/cupom/enviarFoto'
import { prepararFoto } from '@/lib/cupom/prepararFoto'
import { enviarFotoDoBrinde } from '@/lib/equipe/fotoDoBrinde'
import { mensagem, preencher, rotulosDosPremios as r } from '@/lib/mensagens'
import { Aviso } from './Aviso.tsx'
import { useAvisos } from './Avisos'
import { px } from './colega.ts'
import { useAcao } from './useAcao'

/**
 * A "Imagem" do prêmio, no campo do colega (`.campo` com `input type=file` na `.entrada`; brindes_especificacao; só o
 * administrador): a foto atual (bucket público), escolher outra (comprimida aqui, lado maior ≤ 1.600 px, PUT direto
 * na URL assinada que o servidor emitiu, tratamento sem decodificar no servidor) e remover (com confirmação). A URL de
 * upload nunca é mostrada nem guardada.
 */
export interface PropsFotoDoBrinde {
  readonly premioId: number
  readonly nome: string
  readonly imagemUrl: string | null
  /** Origem do Supabase do projeto (a mesma da CSP): o PUT só sai para ela; `null` = a foto não sai. */
  readonly origemSupabase: string | null
  readonly aoMudar: () => void
}

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

export function FotoDoBrinde({ premioId, nome, imagemUrl, origemSupabase, aoMudar }: PropsFotoDoBrinde) {
  const avisar = useAvisos()
  const executar = useAcao()
  const campo = useRef<HTMLInputElement>(null)
  const idDoCampo = useId()
  const [arquivo, setArquivo] = useState<File | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [confirmarRemocao, setConfirmarRemocao] = useState(false)

  async function enviar() {
    if (arquivo === null) return
    setEnviando(true)
    setErro(null)
    const r2 = await enviarFotoDoBrinde({
      preparar: () => prepararFoto(arquivo, PREMIO_FOTO_MAX_BYTES, PREMIO_FOTO_LADO_MAXIMO),
      pedir: () => executar(() => pedirUploadImagemPremio(premioId)),
      enviar: (url, foto) => enviarFoto(url, foto, origemSupabase),
      processar: (uploadId) => executar(() => processarImagemPremio(uploadId)),
    })
    setEnviando(false)
    if (!r2.ok) {
      setErro(
        r2.etapa === 'preparar' ? mensagem(r2.codigo) : r2.etapa === 'enviar' ? r.foto_nao_enviada : r2.falha.mensagem,
      )
      return
    }
    setArquivo(null)
    if (campo.current !== null) campo.current.value = ''
    avisar(r.ok_foto)
    aoMudar()
  }

  async function remover() {
    setEnviando(true)
    setErro(null)
    const resposta = await executar(() => removerImagemPremio(premioId))
    setEnviando(false)
    if (!resposta.ok) {
      setErro(resposta.mensagem)
      return
    }
    setConfirmarRemocao(false)
    avisar(r.ok_foto_removida)
    aoMudar()
  }

  return (
    <div className={px('pilha')} style={g('10px')}>
      {imagemUrl === null ? null : (
        <img
          src={imagemUrl}
          width={88}
          height={88}
          alt={preencher(r.foto_miniatura, { nome })}
          referrerPolicy="no-referrer"
          style={{ width: 88, height: 88, objectFit: 'contain', background: '#fbf8ea', borderRadius: 8, padding: 6 }}
        />
      )}
      <div className={px('campo')}>
        <label htmlFor={idDoCampo}>Imagem</label>
        <input
          ref={campo}
          className={px('entrada')}
          id={idDoCampo}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          aria-describedby={`${idDoCampo}-dica`}
          onChange={(e) => {
            setArquivo(e.target.files?.[0] ?? null)
            setErro(null)
          }}
        />
        <small id={`${idDoCampo}-dica`}>{imagemUrl === null ? r.sem_foto : r.dica_foto}</small>
      </div>
      {erro === null ? null : <Aviso tipo="erro">{erro}</Aviso>}
      <div className={px('linha')} style={g('8px')}>
        <button
          className={px('botao botao--peq')}
          type="button"
          disabled={enviando || arquivo === null}
          onClick={() => void enviar()}
        >
          {enviando ? r.enviando_foto : r.enviar_foto}
        </button>
        {imagemUrl === null ? null : (
          <button
            className={px('botao botao--texto peq')}
            type="button"
            disabled={enviando}
            onClick={() => {
              setConfirmarRemocao(true)
            }}
          >
            {r.remover_foto}
          </button>
        )}
      </div>
      {confirmarRemocao ? (
        <Aviso tipo="alerta">
          {r.confirmar_remover_foto}
          <div style={{ marginTop: '10px' }}>
            <button className={px('botao botao--peq')} type="button" disabled={enviando} onClick={() => void remover()}>
              {r.remover_foto}
            </button>
          </div>
        </Aviso>
      ) : null}
    </div>
  )
}
