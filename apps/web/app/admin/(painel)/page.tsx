import { redirect } from 'next/navigation'
import { Alerta } from '@/components/ui/Alerta'
import { lerEu } from '@/lib/dados/equipe'
import { primeiraRota } from '@/lib/equipe/telas'
import { rotulosDoPainel } from '@/lib/mensagens'

/**
 * `/admin`: a entrada do painel depois do TOTP. Leva à primeira tela que o servidor mandou em `eu.telas` (auditor:
 * moderação; logística: resgates). O layout já tratou a sessão e o `sem_permissao`.
 */
export default async function EntradaDoPainel() {
  const eu = await lerEu()
  if (!eu.ok) return null
  const rota = primeiraRota(eu.dados.telas)
  if (rota !== null && rota !== '/admin') redirect(rota)
  return <Alerta>{rotulosDoPainel.sem_telas}</Alerta>
}
