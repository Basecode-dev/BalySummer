import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { CupomAberto } from '@/components/moderacao/CupomAberto'
import Link from 'next/link'
import { Aviso } from '@/components/painel/Aviso'
import { px } from '@/components/painel/colega'
import { lerCupom, lerMotivos, lerRegras, textoDeSinal } from '@/lib/dados/equipe'
import { ordemValida, sinalValido } from '@/lib/moderacao/regras'

export const metadata: Metadata = { title: 'Cupom' }

const ID = /^[1-9]\d{0,11}$/

/**
 * M4 a M12 e M16: o cupom reservado por esta pessoa (`moderacao ver` ∥ `motivos`, e o período das `regras` para o aviso
 * do dia da compra). Leitura auditada: os links para cá usam `prefetch={false}`. Sem reserva (vencida, de outro
 * auditor, conflito de interesse, já decidido), só a mensagem e "Voltar à fila".
 */
export default async function CupomReservado({
  params,
  searchParams,
}: {
  readonly params: Promise<{ id: string }>
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const [{ id }, busca] = await Promise.all([params, searchParams])
  if (!ID.test(id)) notFound()
  const [cupom, motivos, regras] = await Promise.all([lerCupom(Number(id)), lerMotivos(), lerRegras()])

  if (!cupom.ok) {
    return (
      <>
        <div className={px('cabeca')}>
          <div>
            <span className={px('rotulo')}>
              <Link href="/admin/moderacao">Moderação</Link>
            </span>
            <h1>Cupom</h1>
          </div>
        </div>
        <Aviso tipo="erro">
          {cupom.erro === 'reserva_expirada' ? 'Sua reserva deste cupom expirou.' : cupom.mensagem}{' '}
          <Link href="/admin/moderacao">Voltar à fila</Link>
        </Aviso>
      </>
    )
  }

  const { sinais, ...dados } = cupom.dados
  return (
    <CupomAberto
      key={dados.id}
      cupom={dados}
      sinais={sinais.map((s) => ({
        codigo: s.codigo,
        gravidade: s.gravidade,
        texto: textoDeSinal(s.codigo, s.params),
      }))}
      motivos={motivos.ok ? motivos.dados : null}
      periodo={regras.ok ? { inicio: regras.dados.compras_inicio, fim: regras.dados.compras_fim } : null}
      sinalDoFiltro={sinalValido(busca.sinal) ? busca.sinal : ''}
      ordem={ordemValida(busca.ordem)}
    />
  )
}
