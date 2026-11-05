'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, SubmitEvent } from 'react'
import { confirmarMfa, iniciarMfa } from '@/lib/acoes/equipe'
import { srcQrTotp } from '@/lib/equipe/qrTotp'
import { rotulosDoPainel } from '@/lib/mensagens'
import { Aviso } from './Aviso.tsx'
import { px } from './colega.ts'
import { erroDoCampo, falhaInterna, tentar } from './useAcao'
import type { FalhaDaAcao } from './useAcao'

/**
 * `/admin/mfa` (Q3), portada 1:1 do `admin-mfa.html` do colega: o QR aparece já na tela (gerado ao abrir, uma vez por
 * visita) e o código de 6 números confirma. O QR (traz o segredo do TOTP dentro) chega **uma vez** pela ação, vai só
 * para o `src` de um `<img>` (URL `data:` de SVG, nunca HTML no DOM), no lugar do quadro de exemplo, e sai do estado
 * ao confirmar ou ao sair da tela. Sem o segredo em texto (decisão do coordenador: menos exposição).
 */
interface Iniciado {
  readonly fatorId: string
  readonly src: string
}

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

export function FormMfa() {
  const router = useRouter()
  const [iniciado, setIniciado] = useState<Iniciado | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)
  const pedido = useRef(false)

  useEffect(() => {
    // Uma vez por visita (o modo estrito do React roda o efeito duas vezes no desenvolvimento).
    if (pedido.current) return
    pedido.current = true
    void (async () => {
      const r = await tentar(() => iniciarMfa())
      if (!r.ok) {
        setFalha(r)
        return
      }
      if (!('qr_svg' in r.dados)) {
        setFalha(falhaInterna())
        return
      }
      const src = srcQrTotp(r.dados.qr_svg)
      if (src === null) {
        setFalha(falhaInterna())
        return
      }
      setIniciado({ fatorId: r.dados.fator_id, src })
    })()
  }, [])

  async function confirmar(evento: SubmitEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (iniciado === null) return
    const form = new FormData(evento.currentTarget)
    setEnviando(true)
    setFalha(null)
    const r = await tentar(() => confirmarMfa(iniciado.fatorId, form))
    if (!r.ok) {
      setEnviando(false)
      setFalha(r)
      return
    }
    setIniciado(null)
    router.replace('/admin')
  }

  const semSessao = falha !== null && ['nao_autenticado', 'sessao_encerrada'].includes(falha.erro)
  const jaTem = falha?.erro === 'fator_ja_cadastrado'
  const erroDoCodigo = erroDoCampo(falha, 'codigo')

  return (
    <section className={px('cartao cartao--grande pilha')} style={g('18px')}>
      <h1>Cadastrar o autenticador</h1>
      <p className={px('suave')}>
        Escaneie o QR code com um aplicativo autenticador (Google Authenticator, Microsoft Authenticator ou similar).
        Ele aparece uma única vez.
      </p>
      {iniciado === null ? (
        <div className={px('qr')} role="img" aria-label="QR code do autenticador" style={{ background: '#fff' }} />
      ) : (
        <img
          className={px('qr')}
          src={iniciado.src}
          alt="QR code do autenticador"
          width={180}
          height={180}
          referrerPolicy="no-referrer"
          style={{ background: '#fff' }}
        />
      )}
      <form className={px('pilha')} style={g('14px')} onSubmit={(e) => void confirmar(e)} noValidate>
        <div className={px('campo')}>
          <label htmlFor="totp">Código de 6 números</label>
          <input
            className={px('entrada codigo')}
            id="totp"
            name="codigo"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            placeholder="000000"
            required
            onInput={(e) => {
              e.currentTarget.value = e.currentTarget.value.replace(/\D/g, '')
            }}
          />
        </div>
        {falha === null ? null : (
          <Aviso tipo="erro">
            {jaTem ? 'Este autenticador já está cadastrado.' : (erroDoCodigo ?? falha.mensagem)}
            {semSessao || jaTem ? (
              <>
                {' '}
                <Link href="/admin/entrar">{rotulosDoPainel.ir_para_entrar}</Link>
              </>
            ) : null}
          </Aviso>
        )}
        <button className={px('botao botao--bloco')} type="submit" disabled={enviando || iniciado === null}>
          Confirmar
        </button>
      </form>
      <p className={px('mini suave')}>Cadastrar um autenticador novo gera um alerta para a gestão.</p>
    </section>
  )
}
