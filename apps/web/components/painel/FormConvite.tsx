'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { SubmitEvent } from 'react'
import { Alerta } from '@/components/ui/Alerta'
import { Botao } from '@/components/ui/Botao'
import { Campo } from '@/components/ui/Campo'
import { ativar } from '@/lib/acoes/equipe'
import { rotulosDoPainel } from '@/lib/mensagens'
import estilos from './painel.module.css'
import { erroDoCampo, tentar } from './useAcao'
import type { FalhaDaAcao } from './useAcao'

/**
 * `/admin/convite` (Q4): e-mail, código de 10 números do e-mail do convite e senha própria, **sem Turnstile** (o
 * convite tem código). Nada vai na URL. Depois, `/admin/mfa` para cadastrar o autenticador. A regra da senha é a do
 * servidor (8+ caracteres com letras e números): a tela não promete outra.
 */
export function FormConvite() {
  const router = useRouter()
  const [enviando, setEnviando] = useState(false)
  const [falha, setFalha] = useState<FalhaDaAcao | null>(null)

  async function enviar(evento: SubmitEvent<HTMLFormElement>) {
    evento.preventDefault()
    const form = new FormData(evento.currentTarget)
    setEnviando(true)
    setFalha(null)
    const r = await tentar(() => ativar(form))
    if (!r.ok) {
      setEnviando(false)
      setFalha(r)
      return
    }
    router.replace('/admin/mfa')
  }

  const mensagemGeral = falha !== null && falha.campos === undefined ? falha.mensagem : null

  return (
    <form className={estilos.pilha} onSubmit={(e) => void enviar(e)} noValidate>
      <h1>{rotulosDoPainel.convite_titulo}</h1>
      <p className={estilos.suave}>{rotulosDoPainel.convite_dica}</p>
      {mensagemGeral === null ? null : <Alerta tipo="erro">{mensagemGeral}</Alerta>}
      <Campo
        rotulo="E-mail"
        nome="email"
        tipo="email"
        autoComplete="username"
        required
        erro={erroDoCampo(falha, 'email')}
      />
      <Campo
        rotulo="Código do convite"
        nome="codigo"
        autoComplete="one-time-code"
        inputMode="numeric"
        dica="Os 10 números que chegaram no e-mail do convite."
        required
        erro={erroDoCampo(falha, 'codigo')}
      />
      <Campo
        rotulo="Crie sua senha"
        nome="senha"
        tipo="password"
        autoComplete="new-password"
        dica="Use 8+ caracteres com letras e números."
        required
        erro={erroDoCampo(falha, 'senha')}
      />
      <Botao type="submit" bloco carregando={enviando}>
        {rotulosDoPainel.convite_aceitar}
      </Botao>
    </form>
  )
}
