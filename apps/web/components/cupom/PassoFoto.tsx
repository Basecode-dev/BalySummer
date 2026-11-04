'use client'

import { useEffect, useRef, useState } from 'react'
import { Icone } from '@/components/app/Icone'
import { Turnstile } from '@/components/seguranca/Turnstile'
import type { TurnstileControle } from '@/components/seguranca/Turnstile'
import { Alerta } from '@/components/ui/Alerta'
import { Botao } from '@/components/ui/Botao'
import { Carregando } from '@/components/ui/Carregando'
import { classes } from '@/components/ui/classes'
import { pedirUploadAcao, processarFotoAcao } from '@/lib/acoes/cupom'
import { formatarBytes, limiteDeBytes } from '@/lib/cupom/compressao'
import { enviarFoto } from '@/lib/cupom/enviarFoto'
import { ehErroDeSessao } from '@/lib/cupom/erros'
import { prepararFoto } from '@/lib/cupom/prepararFoto'
import { mensagem, preencher, rotulosDoParticipante as r } from '@/lib/mensagens'
import estilos from './cupom.module.css'

/**
 * Passo da foto (K7 a K10; também no reenvio K6). Sequência: comprimir no aparelho (JPEG, lado ≤ 2.000 px, ≤
 * `max_bytes`) → `cupom url` com o Turnstile (o único do cupom; reiniciado a cada uso) → **PUT direto** do navegador
 * na URL assinada (sem a chave do Supabase), só se ela for da origem do Supabase do projeto (`origemDoUpload`, que a
 * página recebe do servidor) → `cupom processar` só com o `foto_id`, disparado sem esperar. A URL de upload não é
 * guardada; a prévia é local (`blob:`), e a foto nunca volta do servidor.
 */

export type ResultadoDoProcessar = Awaited<ReturnType<typeof processarFotoAcao>>

export interface FotoEnviada {
  readonly foto_id: string
  readonly previa: string
  readonly antes: number
  readonly depois: number
  readonly processamento: Promise<ResultadoDoProcessar>
}

export interface PropsPassoFoto {
  readonly nonce: string | undefined
  /** Origem do Supabase do projeto (`origemDoSupabase()` do servidor); `null` → a foto não sai. */
  readonly origemDoUpload: string | null
  readonly maxBytes: number | null
  readonly foto: FotoEnviada | null
  readonly erroInicial: string | null
  readonly aoEnviar: (foto: FotoEnviada) => void
  readonly aoDescartar: () => void
  readonly aoSessaoEncerrada: () => void
}

type Etapa = 'parado' | 'preparando' | 'enviando'

export function PassoFoto({
  nonce,
  origemDoUpload,
  maxBytes,
  foto,
  erroInicial,
  aoEnviar,
  aoDescartar,
  aoSessaoEncerrada,
}: PropsPassoFoto) {
  const [token, setToken] = useState<string | null>(null)
  const [etapa, setEtapa] = useState<Etapa>('parado')
  const [erro, setErro] = useState<string | null>(erroInicial)
  const [recebida, setRecebida] = useState<boolean | null>(null)
  const turnstile = useRef<TurnstileControle>(null)
  const camera = useRef<HTMLInputElement>(null)
  const galeria = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setErro(erroInicial)
  }, [erroInicial])

  // "Foto recebida" quando o processamento voltar; recusada → volta a pedir a foto, com o texto do contrato.
  useEffect(() => {
    if (foto === null) {
      setRecebida(null)
      return
    }
    let vivo = true
    setRecebida(null)
    void foto.processamento.then((resultado) => {
      if (!vivo) return
      if (resultado.ok) {
        setRecebida(true)
        return
      }
      if (ehErroDeSessao(resultado.erro)) {
        aoSessaoEncerrada()
        return
      }
      setErro(resultado.mensagem)
      aoDescartar()
    })
    return () => {
      vivo = false
    }
  }, [foto, aoDescartar, aoSessaoEncerrada])

  async function aoEscolher(lista: FileList | null, entrada: HTMLInputElement | null): Promise<void> {
    const arquivo = lista?.[0]
    if (entrada !== null) entrada.value = ''
    if (arquivo === undefined) return
    if (token === null) {
      setErro(r.foto_aguarde_robo)
      return
    }
    setErro(null)
    setEtapa('preparando')
    try {
      let preparada = await prepararFoto(arquivo, limiteDeBytes(maxBytes))
      if (!preparada.ok) {
        setErro(mensagem(preparada.erro))
        return
      }
      setEtapa('enviando')
      const url = await pedirUploadAcao(token)
      // Token de uso único: a próxima foto pede outro.
      turnstile.current?.reiniciar()
      if (!url.ok) {
        if (ehErroDeSessao(url.erro)) aoSessaoEncerrada()
        else setErro(url.mensagem)
        return
      }
      if (preparada.blob.size > url.dados.max_bytes) {
        preparada = await prepararFoto(arquivo, limiteDeBytes(url.dados.max_bytes))
        if (!preparada.ok) {
          setErro(mensagem(preparada.erro))
          return
        }
      }
      const envio = await enviarFoto(url.dados.url_upload, preparada.blob, origemDoUpload)
      if (!envio.ok) {
        setErro(r.foto_falha_envio)
        return
      }
      aoEnviar({
        foto_id: url.dados.foto_id,
        previa: URL.createObjectURL(preparada.blob),
        antes: preparada.bytesOriginal,
        depois: preparada.blob.size,
        processamento: processarFotoAcao(url.dados.foto_id),
      })
    } catch {
      setErro(r.foto_falha_envio)
    } finally {
      setEtapa('parado')
    }
  }

  const ocupado = etapa !== 'parado'

  return (
    <div className={estilos.painel}>
      <p className={estilos.suave}>{r.foto_dica}</p>
      <Turnstile ref={turnstile} acao="cupom_url" aoMudar={setToken} {...(nonce === undefined ? {} : { nonce })} />
      <div className={estilos.linha}>
        <Botao
          disabled={token === null}
          carregando={ocupado}
          onClick={() => {
            camera.current?.click()
          }}
        >
          <span className={estilos.botaoIcone}>
            <Icone nome="camera" />
          </span>
          {foto === null ? r.tirar_foto : r.tirar_outra}
        </Botao>
        <Botao
          variante="contorno"
          disabled={token === null || ocupado}
          onClick={() => {
            galeria.current?.click()
          }}
        >
          <span className={estilos.botaoIcone}>
            <Icone nome="galeria" />
          </span>
          {r.escolher_galeria}
        </Botao>
        <input
          ref={camera}
          className={estilos.arquivo}
          type="file"
          accept="image/*"
          capture="environment"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(evento) => {
            void aoEscolher(evento.currentTarget.files, camera.current)
          }}
        />
        <input
          ref={galeria}
          className={estilos.arquivo}
          type="file"
          accept="image/*"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(evento) => {
            void aoEscolher(evento.currentTarget.files, galeria.current)
          }}
        />
      </div>
      {token === null && !ocupado ? (
        <p className={classes(estilos.mini, estilos.suave)}>{r.foto_aguarde_robo}</p>
      ) : null}
      {ocupado ? <Carregando visivel rotulo={etapa === 'preparando' ? r.foto_preparando : r.foto_enviando} /> : null}
      {erro === null ? null : <Alerta tipo="erro">{erro}</Alerta>}

      {foto === null ? null : (
        <div className={estilos.foto}>
          <img className={estilos.previa} src={foto.previa} alt={r.foto_previa} />
          <div className={estilos.painel}>
            <ul className={estilos.conferido}>
              <li>
                {preencher(r.foto_comprimida, { antes: formatarBytes(foto.antes), depois: formatarBytes(foto.depois) })}
              </li>
              <li>{r.foto_gps}</li>
              {recebida === true ? <li>{r.foto_recebida}</li> : null}
            </ul>
            {recebida === null ? <Carregando visivel rotulo={r.foto_conferindo} /> : null}
          </div>
        </div>
      )}
      <p className={classes(estilos.mini, estilos.suave)}>{r.foto_guarde}</p>
    </div>
  )
}
