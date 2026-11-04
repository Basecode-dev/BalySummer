import type { Metadata } from 'next'
import { FormEntrar } from '@/components/painel/FormEntrar'
import { lerNonce } from '@/lib/servicos'

export const metadata: Metadata = { title: 'Entrar' }

/** Q1 e Q2: senha + Turnstile, depois o código do autenticador. O nonce vai para o script do Turnstile. */
export default async function EntrarNoPainel() {
  const nonce = await lerNonce()
  return <FormEntrar nonce={nonce} />
}
