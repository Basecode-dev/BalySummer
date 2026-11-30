import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { CupomDaEquipe } from '@/components/painel/participantes/CupomDaEquipe'
import { Aviso } from '@/components/painel/Aviso'
import { px } from '@/components/painel/colega'
import { lerCupomDaEquipe, lerEu, lerRegras } from '@/lib/dados/equipe'
import { protocoloDaRota } from '@/lib/equipe/participantes'
import { rotulosDaPlanilha as R } from '@/lib/mensagens'

export const metadata: Metadata = { title: 'Cupom' }

/**
 * S-24: o cupom da planilha de participantes, em qualquer situação e sem reserva (`participantes cupom` ∥ `admin eu`
 * ∥ o período das `regras`, para o aviso do dia da compra). Leitura auditada (`cupom_consultado`, uma por render): os
 * links para cá usam `prefetch={false}`. O protocolo na URL é aceito (`C-123`, também em minúsculas); fora do formato,
 * "não encontrado" sem chamar o serviço. "Reavaliar", "Devolver para correção" e, desde a S-26, "Corrigir pontos" só para
 * a gestão, pelo papel da sessão (como a Moderação decide o "Devolver cupom recusado"); o núcleo e o banco conferem de
 * novo. Os produtos do "Corrigir pontos", com os pontos deles neste cupom, vêm na prévia do banco (só para a gestão).
 */
export default async function CupomDaPlanilha({ params }: { readonly params: Promise<{ protocolo: string }> }) {
  const protocolo = protocoloDaRota((await params).protocolo)
  if (protocolo === null) notFound()
  const [cupom, eu, regras] = await Promise.all([lerCupomDaEquipe(protocolo), lerEu(), lerRegras()])

  if (!cupom.ok) {
    return (
      <>
        <div className={px('cabeca')}>
          <div>
            <span className={px('rotulo')}>
              <Link href="/admin/participantes">{R.rotulo}</Link>
            </span>
            <h1>Cupom {protocolo}</h1>
          </div>
        </div>
        <Aviso tipo="erro">
          {cupom.mensagem} <Link href="/admin/participantes">{R.voltar}</Link>
        </Aviso>
      </>
    )
  }

  return (
    <CupomDaEquipe
      key={cupom.dados.id}
      cupom={cupom.dados}
      gestao={eu.ok && eu.dados.papeis.includes('gestao')}
      periodo={regras.ok ? { inicio: regras.dados.compras_inicio, fim: regras.dados.compras_fim } : null}
    />
  )
}
