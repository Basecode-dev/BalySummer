import type { Metadata } from 'next'
import { connection } from 'next/server'
import { ListaDeNotas } from '@/components/app/ListaDeNotas'
import estilos from '@/components/app/app.module.css'
import { Alerta } from '@/components/ui/Alerta'
import { classes } from '@/components/ui/classes'
import { lerHistoricoCupons, lerResumo } from '@/lib/dados/participante'
import { preencher, rotulosDoParticipante as r } from '@/lib/mensagens'

export const metadata: Metadata = { title: 'Minhas notas' }

/**
 * Minhas notas (H1 a H3): o total vem do `conta.resumo` (o mesmo do layout) e a primeira página do `historico cupons`;
 * as seguintes, pelo "Carregar mais". Os brindes (antes H4, "Resgates") vão para `/app/brindes` na fase 2 (S-09).
 */
export default async function MinhasNotas() {
  await connection()
  const [resumo, historico] = await Promise.all([lerResumo(), lerHistoricoCupons()])
  return (
    <>
      <div className={estilos.cabeca}>
        <div>
          <span className={estilos.rotulo}>{r.historico_rotulo}</span>
          <h1>{r.historico_titulo}</h1>
        </div>
        {resumo.ok ? (
          <span className={classes(estilos.peq, estilos.suave)}>
            {preencher(r.historico_total, { n: resumo.dados.total_cupons })}
          </span>
        ) : null}
      </div>
      {historico.ok ? (
        <ListaDeNotas iniciais={historico.dados.itens} cursorInicial={historico.dados.proximo_cursor} />
      ) : (
        <Alerta tipo="erro">{historico.mensagem}</Alerta>
      )}
    </>
  )
}
