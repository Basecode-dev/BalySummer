'use client'

import { useId, useRef, useState } from 'react'
import { PREMIO_FOTO_LADO_MAXIMO, PREMIO_FOTO_MAX_BYTES } from '@baly/core/resgate/esquemas'
import { Alerta } from '@/components/ui/Alerta'
import { Botao } from '@/components/ui/Botao'
import { pedirUploadImagemPremio, processarImagemPremio, removerImagemPremio } from '@/lib/acoes/gestao'
import { enviarFoto } from '@/lib/cupom/enviarFoto'
import { prepararFoto } from '@/lib/cupom/prepararFoto'
import { enviarFotoDoBrinde } from '@/lib/equipe/fotoDoBrinde'
import { mensagem, preencher, rotulosDosPremios as r } from '@/lib/mensagens'
import { useAvisos } from './Avisos'
import estilos from './painel.module.css'
import { useAcao } from './useAcao'

/**
 * Foto do brinde no painel (brindes_especificacao; só o administrador): a foto atual (bucket público), escolher outra
 * (comprimida aqui, lado maior ≤ 1.600 px, PUT direto na URL assinada que o servidor emitiu, tratamento sem
 * decodificar no servidor) e remover (com confirmação). A URL de upload nunca é mostrada nem guardada.
 */
export interface PropsFotoDoBrinde {
  readonly premioId: number
  readonly nome: string
  readonly imagemUrl: string | null
  /** Origem do Supabase do projeto (a mesma da CSP): o PUT só sai para ela; `null` = a foto não sai. */
  readonly origemSupabase: string | null
  readonly aoMudar: () => void
}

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
    <section className={estilos.pilha} aria-labelledby={`${idDoCampo}-titulo`}>
      <h3 id={`${idDoCampo}-titulo`} className={estilos.peq}>
        {r.foto}
      </h3>
      {imagemUrl === null ? (
        <p className={estilos.mini}>{r.sem_foto}</p>
      ) : (
        <img
          className={estilos.fotoDoBrinde}
          src={imagemUrl}
          width={160}
          height={160}
          alt={preencher(r.foto_miniatura, { nome })}
          referrerPolicy="no-referrer"
        />
      )}
      <p id={`${idDoCampo}-dica`} className={estilos.mini}>
        {r.dica_foto}
      </p>
      <label htmlFor={idDoCampo} className={estilos.peq}>
        {r.escolher_foto}
      </label>
      <input
        ref={campo}
        id={idDoCampo}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        aria-describedby={`${idDoCampo}-dica`}
        onChange={(e) => {
          setArquivo(e.target.files?.[0] ?? null)
          setErro(null)
        }}
      />
      {erro === null ? null : <Alerta tipo="erro">{erro}</Alerta>}
      <span className={estilos.linha}>
        <Botao pequeno carregando={enviando} disabled={arquivo === null} onClick={() => void enviar()}>
          {enviando ? r.enviando_foto : r.enviar_foto}
        </Botao>
        {imagemUrl === null ? null : (
          <Botao
            pequeno
            variante="texto"
            disabled={enviando}
            onClick={() => {
              setConfirmarRemocao(true)
            }}
          >
            {r.remover_foto}
          </Botao>
        )}
      </span>
      {confirmarRemocao ? (
        <Alerta tipo="atencao">
          {r.confirmar_remover_foto}{' '}
          <Botao pequeno variante="destaque" carregando={enviando} onClick={() => void remover()}>
            {r.remover_foto}
          </Botao>
        </Alerta>
      ) : null}
    </section>
  )
}
