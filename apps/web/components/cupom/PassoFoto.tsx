'use client'

import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { cx } from '@/components/app/colega'
import { Icone } from '@/components/app/Icone'
import { Turnstile } from '@/components/seguranca/Turnstile'
import type { TurnstileControle } from '@/components/seguranca/Turnstile'
import { pedirUploadAcao, processarFotoAcao } from '@/lib/acoes/cupom'
import { formatarBytes, limiteDeBytes } from '@/lib/cupom/compressao'
import { enviarFoto } from '@/lib/cupom/enviarFoto'
import { ehErroDeSessao } from '@/lib/cupom/erros'
import { prepararFoto } from '@/lib/cupom/prepararFoto'
import { semQueda } from '@/lib/cupom/semQueda'
import type { SemResposta } from '@/lib/cupom/semQueda'
import { mensagem, rotulosDoParticipante as r } from '@/lib/mensagens'

/**
 * A foto do `app-cupom.html` do colega (K7 a K10; também no reenvio K6, com `variante="reenvio"`). Sequência:
 * comprimir no aparelho (JPEG, lado ≤ 2.000 px, ≤ `max_bytes`) → `cupom url` com o Turnstile (o único do cupom, no
 * lugar do quadro de exemplo; reiniciado a cada uso) → **PUT direto** do navegador na URL assinada (sem a chave do
 * Supabase), só se ela for da origem do Supabase do projeto → `cupom processar` só com o `foto_id`, disparado sem
 * esperar. A URL de upload não é guardada; a prévia é local (`blob:`), e a foto nunca volta do servidor. As recusas
 * aparecem com os textos do mockup (foto grande, corrompida, tipo inválido, envio expirado, muitos envios).
 */

/** `sem_resposta`: o processamento falhou inteiro (rede, tempo esgotado) e não se sabe se a foto ficou pronta (S-29). */
export type ResultadoDoProcessar = Awaited<ReturnType<typeof processarFotoAcao>> | SemResposta

export interface FotoEnviada {
  readonly foto_id: string
  readonly previa: string
  readonly antes: number
  readonly depois: number
  readonly processamento: Promise<ResultadoDoProcessar>
}

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

/** O texto do mockup para cada recusa da foto; outra, o texto do serviço. */
export function textoDaFoto(erro: string, texto: string): string {
  switch (erro) {
    case 'foto_grande':
      return 'A foto ficou grande demais. Tire outra.'
    case 'foto_corrompida':
      return 'Não conseguimos abrir a foto. Tire outra.'
    case 'foto_tipo_invalido':
      return 'Envie uma imagem (JPG ou PNG).'
    case 'upload_expirado':
      return 'O envio expirou. Envie a foto de novo.'
    case 'limite_uploads':
    case 'limite_excedido':
      return 'Muitos envios em pouco tempo. Tente de novo em alguns minutos.'
    case 'reenvio_mesma_foto':
      return 'Envie uma foto nova do documento.'
    default:
      return texto
  }
}

type Etapa = 'parado' | 'preparando' | 'enviando'

export function PassoFoto({
  nonce,
  origemDoUpload,
  maxBytes,
  foto,
  erroInicial,
  variante = 'cupom',
  aoEnviar,
  aoDescartar,
  aoSessaoEncerrada,
}: {
  readonly nonce: string | undefined
  /** Origem do Supabase do projeto (`origemDoSupabase()` do servidor); `null` → a foto não sai. */
  readonly origemDoUpload: string | null
  readonly maxBytes: number | null
  readonly foto: FotoEnviada | null
  readonly erroInicial: string | null
  /** `reenvio`: a "Nova foto" do complemento (prévia ao lado do "Foto recebida", sem o botão "Tirar outra foto"). */
  readonly variante?: 'cupom' | 'reenvio'
  readonly aoEnviar: (foto: FotoEnviada) => void
  readonly aoDescartar: () => void
  readonly aoSessaoEncerrada: () => void
}) {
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

  // "Foto recebida" quando o processamento voltar; recusada → volta a pedir a foto, com o texto do mockup.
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
      // S-29 (P-344): antes, a falha inteira não avisava aqui (ficava "Conferindo a foto…" e o "Continuar" seguia) e
      // só estourava no "Enviar", na página de erro. Agora o passo 2 pede a foto de novo na hora.
      if (resultado.erro === 'sem_resposta') {
        setErro(r.foto_nao_conferida)
        aoDescartar()
        return
      }
      if (ehErroDeSessao(resultado.erro)) {
        aoSessaoEncerrada()
        return
      }
      setErro(textoDaFoto(resultado.erro, resultado.mensagem))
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
        setErro(textoDaFoto(preparada.erro, mensagem(preparada.erro)))
        return
      }
      setEtapa('enviando')
      const url = await pedirUploadAcao(token)
      // Token de uso único: a próxima foto pede outro.
      turnstile.current?.reiniciar()
      if (!url.ok) {
        if (ehErroDeSessao(url.erro)) aoSessaoEncerrada()
        else setErro(textoDaFoto(url.erro, url.mensagem))
        return
      }
      if (preparada.blob.size > url.dados.max_bytes) {
        preparada = await prepararFoto(arquivo, limiteDeBytes(url.dados.max_bytes))
        if (!preparada.ok) {
          setErro(textoDaFoto(preparada.erro, mensagem(preparada.erro)))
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
        processamento: semQueda(() => processarFotoAcao(url.dados.foto_id)),
      })
    } catch {
      setErro(r.foto_falha_envio)
    } finally {
      setEtapa('parado')
    }
  }

  const ocupado = etapa !== 'parado'

  const previa =
    foto === null ? null : (
      <div className={cx('foto')}>
        <img
          src={foto.previa}
          alt={variante === 'reenvio' ? 'Prévia da nova foto' : 'Prévia da foto'}
          style={{ width: '100%', height: '100%', objectFit: 'contain' }}
        />
      </div>
    )
  const conferido =
    foto === null ? null : (
      <div className={cx('conferido')}>
        {recebida === true ? <span>Foto recebida</span> : null}
        <span>Localização removida</span>
      </div>
    )

  return (
    <>
      <div className={cx('linha')}>
        <button
          className={cx('botao')}
          type="button"
          disabled={token === null || ocupado}
          onClick={() => {
            camera.current?.click()
          }}
        >
          <Icone nome="camera" />
          Tirar foto
        </button>
        <button
          className={cx('botao botao--contorno')}
          type="button"
          disabled={token === null || ocupado}
          onClick={() => {
            galeria.current?.click()
          }}
        >
          <Icone nome="galeria" />
          Escolher da galeria
        </button>
        <input
          ref={camera}
          className={cx('sr')}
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
          className={cx('sr')}
          type="file"
          accept="image/*"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(evento) => {
            void aoEscolher(evento.currentTarget.files, galeria.current)
          }}
        />
      </div>
      <Turnstile ref={turnstile} acao="cupom_url" aoMudar={setToken} {...(nonce === undefined ? {} : { nonce })} />
      {ocupado ? (
        <p className={cx('peq suave')} role="status">
          {etapa === 'preparando' ? r.foto_preparando : r.foto_enviando}
        </p>
      ) : null}
      {erro === null ? null : (
        <div className={cx('aviso aviso--erro')} role="status">
          <Icone nome="alerta" />
          <div>{erro}</div>
        </div>
      )}
      {foto === null ? null : variante === 'reenvio' ? (
        <div className={cx('linha')} style={{ alignItems: 'flex-start', ...g('16px') }}>
          {previa}
          {conferido}
        </div>
      ) : (
        <div className={cx('linha')} style={{ alignItems: 'flex-start', ...g('18px') }}>
          {previa}
          <div className={cx('pilha')} style={g('8px')}>
            {conferido}
            <p className={cx('mini suave')}>{recebida === null ? r.foto_conferindo : formatarBytes(foto.depois)}</p>
            <button
              className={cx('botao botao--contorno botao--peq')}
              type="button"
              style={{ justifySelf: 'start' }}
              disabled={token === null || ocupado}
              onClick={() => {
                camera.current?.click()
              }}
            >
              Tirar outra foto
            </button>
          </div>
        </div>
      )}
    </>
  )
}
