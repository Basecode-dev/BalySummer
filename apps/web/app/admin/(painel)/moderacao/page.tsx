import type { Metadata } from 'next'
import { FilaCega } from '@/components/moderacao/FilaCega'
import estilos from '@/components/painel/painel.module.css'
import { Alerta } from '@/components/ui/Alerta'
import { lerFila } from '@/lib/dados/equipe'
import { dataHora, numero } from '@/lib/equipe/datas'
import { mensagem, rotulosDoPainel } from '@/lib/mensagens'

export const metadata: Metadata = { title: 'Moderação' }

/** M1: a fila cega (total, por sinal e o mais antigo). Quem não é auditor recebe `sem_permissao` do serviço. */
export default async function Moderacao() {
  const fila = await lerFila()
  if (!fila.ok) return <Alerta tipo="erro">{fila.mensagem}</Alerta>
  const { total, por_sinal, mais_antigo_em } = fila.dados
  return (
    <>
      <div className={estilos.cabeca}>
        <div>
          <span className={estilos.rotulo}>{rotulosDoPainel.moderacao}</span>
          <h1>{rotulosDoPainel.fila_titulo}</h1>
        </div>
      </div>
      <section className={estilos.cartao} aria-label={rotulosDoPainel.fila_titulo}>
        <p>
          <span className={estilos.grandeNumero}>{numero(total)}</span> {rotulosDoPainel.na_fila}
        </p>
        {mais_antigo_em === null ? null : (
          <p className={estilos.suave}>
            {rotulosDoPainel.mais_antigo_desde} {dataHora(mais_antigo_em)}
          </p>
        )}
        {total === 0 ? <Alerta tipo="ok">{mensagem('fila_vazia')}</Alerta> : null}
      </section>
      <FilaCega total={total} porSinal={por_sinal} />
    </>
  )
}
