import type { Metadata } from 'next'
import { DevolverRecusado } from '@/components/moderacao/DevolverRecusado'
import { FilaCega } from '@/components/moderacao/FilaCega'
import { Aviso } from '@/components/painel/Aviso'
import { px } from '@/components/painel/colega'
import { lerEu, lerFila } from '@/lib/dados/equipe'

export const metadata: Metadata = { title: 'Moderação' }

/**
 * M1, portada 1:1 do `admin-moderacao.html` do colega: a fila cega (total, por sinal e o mais antigo). Quem não é
 * auditor recebe `sem_permissao` do serviço. S-14: só para a gestão, o cartão "Devolver cupom recusado".
 */
export default async function Moderacao() {
  const [fila, eu] = await Promise.all([lerFila(), lerEu()])
  const gestao = eu.ok && eu.dados.papeis.includes('gestao')
  return (
    <>
      <div className={px('cabeca')}>
        <div>
          <span className={px('rotulo')}>Moderação</span>
          <h1>Fila de cupons</h1>
        </div>
        <div className={px('linha')} />
      </div>
      {fila.ok ? (
        <FilaCega total={fila.dados.total} porSinal={fila.dados.por_sinal} maisAntigoEm={fila.dados.mais_antigo_em} />
      ) : (
        <Aviso tipo="erro">{fila.mensagem}</Aviso>
      )}
      {gestao ? <DevolverRecusado /> : null}
    </>
  )
}
