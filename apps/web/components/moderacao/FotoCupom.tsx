'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import estilos from '@/components/painel/painel.module.css'
import { useAcao } from '@/components/painel/useAcao'
import type { FalhaDaAcao } from '@/components/painel/useAcao'
import { Alerta } from '@/components/ui/Alerta'
import { Botao } from '@/components/ui/Botao'
import { Carregando } from '@/components/ui/Carregando'
import { verFoto } from '@/lib/acoes/moderacao'
import { rotulosDoPainel } from '@/lib/mensagens'
import m from './moderacao.module.css'

/**
 * A foto do cupom (M5): ao abrir (e a cada troca de foto ou nova exibição) pede a URL de 60 s pela `moderacao foto`,
 * que registra a visualização (`photo_views`) só depois de assinar a URL (P-171), e põe a URL **só** no `src` de um
 * `<img referrerPolicy="no-referrer">` direto do Storage: sem `next/image`, sem passar a imagem pelo servidor, sem
 * botão de baixar, sem guardar a URL. Zoom e giro na própria tela, com botões. A decisão só libera depois de a
 * primeira foto carregar (`foto_nao_vista`). Arquivo ausente do Storage (`foto_indisponivel`): aviso fixo, sem
 * "tentar de novo" (não adianta); o auditor libera o cupom e avisa a equipe técnica.
 */
export interface PropsFotoCupom {
  readonly id: number
  readonly protocolo: string
  readonly fotos: readonly { readonly foto_id: string; readonly ordem: number }[]
  readonly aoVer: () => void
  /** Erro que encerra o cupom (reserva vencida, conflito, decidido): a tela volta à fila. */
  readonly aoEncerrar: (falha: FalhaDaAcao) => void
}

const ENCERRAM = new Set(['reserva_expirada', 'conflito_interesse', 'cupom_nao_encontrado', 'cupom_ja_decidido'])
/** P-171: o arquivo não está no Storage. Pedir de novo não muda nada: fica o aviso e o "Liberar" do cupom. */
const SEM_ARQUIVO = 'foto_indisponivel'

export function FotoCupom({ id, protocolo, fotos, aoVer, aoEncerrar }: PropsFotoCupom) {
  const executar = useAcao()
  const ordenadas = [...fotos].sort((a, b) => a.ordem - b.ordem)
  const [indice, setIndice] = useState(0)
  const [url, setUrl] = useState<string | null>(null)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)
  const [zoom, setZoom] = useState(1)
  const [giro, setGiro] = useState(0)
  const repeticoes = useRef(0)
  const fotoId = ordenadas[indice]?.foto_id ?? null

  const pedir = useCallback(async () => {
    if (fotoId === null) return
    setUrl(null)
    setFalha(null)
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
    void pedir()
  }, [pedir])

  if (ordenadas.length === 0) return <Alerta tipo="erro">{rotulosDoPainel.sem_foto}</Alerta>

  return (
    <div className={m.visor}>
      {ordenadas.length > 1 ? (
        <div className={m.abas} role="group" aria-label={rotulosDoPainel.fotos_do_cupom}>
          {ordenadas.map((f, i) => (
            <Botao
              key={f.foto_id}
              pequeno
              variante={i === indice ? 'primaria' : 'contorno'}
              aria-pressed={i === indice}
              onClick={() => {
                setIndice(i)
              }}
            >
              Foto {i + 1}
            </Botao>
          ))}
        </div>
      ) : null}
      <div className={m.palco}>
        {url === null ? (
          falha === null ? (
            <Carregando visivel rotulo={rotulosDoPainel.carregando_foto} />
          ) : falha.erro === SEM_ARQUIVO ? (
            <Alerta tipo="erro">{falha.mensagem}</Alerta>
          ) : (
            <span>{falha.mensagem}</span>
          )
        ) : (
          <img
            className={m.foto}
            src={url}
            alt={`Foto do cupom ${protocolo}`}
            referrerPolicy="no-referrer"
            draggable={false}
            style={{ transform: `rotate(${String(giro)}deg) scale(${String(zoom)})` }}
            onLoad={aoVer}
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
      <div className={estilos.linha}>
        <Botao
          pequeno
          variante="contorno"
          aria-label={rotulosDoPainel.aumentar_zoom}
          onClick={() => {
            setZoom((z) => Math.min(4, z + 0.5))
          }}
        >
          +
        </Botao>
        <Botao
          pequeno
          variante="contorno"
          aria-label={rotulosDoPainel.diminuir_zoom}
          onClick={() => {
            setZoom((z) => Math.max(1, z - 0.5))
          }}
        >
          −
        </Botao>
        <Botao
          pequeno
          variante="contorno"
          onClick={() => {
            setGiro((g) => (g + 90) % 360)
          }}
        >
          {rotulosDoPainel.girar}
        </Botao>
        <Botao
          pequeno
          variante="texto"
          onClick={() => {
            setZoom(1)
            setGiro(0)
          }}
        >
          {rotulosDoPainel.ajustar}
        </Botao>
        {falha !== null && !ENCERRAM.has(falha.erro) && falha.erro !== SEM_ARQUIVO ? (
          <Botao pequeno variante="texto" onClick={() => void pedir()}>
            {rotulosDoPainel.tentar_de_novo}
          </Botao>
        ) : null}
      </div>
      <p className={estilos.mini}>{rotulosDoPainel.foto_registrada}</p>
    </div>
  )
}
