import type { Metadata } from 'next'
import { FormConvite } from '@/components/painel/FormConvite'

export const metadata: Metadata = { title: 'Aceitar convite' }

/** Q4: aceitar o convite da equipe e criar a senha (sem Turnstile). */
export default function AceitarConvite() {
  return <FormConvite />
}
