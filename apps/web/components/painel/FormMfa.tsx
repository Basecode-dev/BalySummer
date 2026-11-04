'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { SubmitEvent } from 'react'
import { Alerta } from '@/components/ui/Alerta'
import { Botao } from '@/components/ui/Botao'
import { Campo } from '@/components/ui/Campo'
import { confirmarMfa, iniciarMfa } from '@/lib/acoes/equipe'
import { srcQrTotp } from '@/lib/equipe/qrTotp'
import { rotulosDoPainel } from '@/lib/mensagens'
import estilos from './painel.module.css'
import { erroDoCampo, falhaInterna, tentar } from './useAcao'
import type { FalhaDaAcao } from './useAcao'

/**
 * `/admin/mfa` (Q3): cadastrar o autenticador. O QR (traz o segredo do TOTP dentro) chega **uma vez** pela ação, vai
 * só para o `src` de um `<img>` (URL `data:` de SVG, nunca HTML no DOM) e sai do estado ao confirmar ou ao sair da
 * tela (o estado da página some com ela). Sem pacote gerador de QR e sem "digitar a chave": o contrato só entrega o `qr_svg`.
 */
interface Iniciado {
  readonly fatorId: string
  readonly src: string
}

export function FormMfa() {
  const router = useRouter()
  const [iniciado, setIniciado] = useState<Iniciado | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)

  async function iniciar() {
    setEnviando(true)
    setFalha(null)
    setIniciado(null)
    const r = await tentar(() => iniciarMfa())
    setEnviando(false)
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
  }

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

  const mensagemGeral = falha !== null && falha.campos === undefined ? falha.mensagem : null
  const semSessao = falha !== null && ['nao_autenticado', 'sessao_encerrada'].includes(falha.erro)
  const jaTem = falha?.erro === 'fator_ja_cadastrado'

  return (
    <div className={estilos.pilha}>
      <h1>{rotulosDoPainel.mfa_titulo}</h1>
      <p className={estilos.suave}>{rotulosDoPainel.mfa_dica}</p>
      {mensagemGeral === null ? null : (
        <Alerta tipo="erro">
          {mensagemGeral}
          {semSessao || jaTem ? (
            <>
              {' '}
              <Link href="/admin/entrar">{rotulosDoPainel.ir_para_entrar}</Link>
            </>
          ) : null}
        </Alerta>
      )}
      {iniciado === null ? (
        <Botao bloco carregando={enviando} onClick={() => void iniciar()}>
          {rotulosDoPainel.mfa_gerar_qr}
        </Botao>
      ) : (
        <form className={estilos.pilha} onSubmit={(e) => void confirmar(e)} noValidate>
          {/* QR exibido uma vez: dentro de <img>, o SVG não executa script nem carrega nada externo. */}
          <img
            className={estilos.qr}
            src={iniciado.src}
            alt="QR code para o aplicativo autenticador"
            width={220}
            height={220}
            referrerPolicy="no-referrer"
          />
          <p className={estilos.peq}>{rotulosDoPainel.mfa_escaneie}</p>
          <Campo
            rotulo="Código de 6 números"
            nome="codigo"
            autoComplete="one-time-code"
            inputMode="numeric"
            required
            erro={erroDoCampo(falha, 'codigo')}
          />
          <Botao type="submit" bloco carregando={enviando}>
            {rotulosDoPainel.mfa_confirmar}
          </Botao>
          <Botao variante="texto" onClick={() => void iniciar()} disabled={enviando}>
            {rotulosDoPainel.mfa_novo_qr}
          </Botao>
        </form>
      )}
      <p className={estilos.mini}>{rotulosDoPainel.mfa_aviso}</p>
    </div>
  )
}
