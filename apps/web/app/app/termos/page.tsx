import type { Metadata } from 'next'
import { connection } from 'next/server'
import { AceiteTermos } from '@/components/app/AceiteTermos'
import estilos from '@/components/app/app.module.css'
import { classes } from '@/components/ui/classes'
import { lerRegras } from '@/lib/dados/participante'
import { preencher, rotulosDoParticipante as r } from '@/lib/mensagens'

export const metadata: Metadata = { title: 'Atualização do regulamento' }

/**
 * F5: aceitar a versão vigente do regulamento e do aviso de privacidade (as versões vêm do `regras`). O regulamento
 * é o PDF oficial publicado em `/regulamento`, sem alteração; aqui não há resumo nem texto próprio da mecânica.
 */
export default async function Termos() {
  await connection()
  const regras = await lerRegras()
  return (
    <>
      <div className={estilos.cabeca}>
        <div>
          <span className={estilos.rotulo}>{r.termos_rotulo}</span>
          <h1>{r.termos_titulo}</h1>
        </div>
        {regras.ok ? (
          <span className={classes(estilos.peq, estilos.suave)}>
            {preencher(r.termos_versoes, {
              regulamento: regras.dados.termos.regulamento,
              privacidade: regras.dados.termos.privacidade,
            })}
          </span>
        ) : null}
      </div>
      <section className={classes(estilos.cartao, estilos.cartaoGrande)} aria-labelledby="termos-texto">
        <p id="termos-texto">{r.termos_texto}</p>
        <AceiteTermos />
      </section>
    </>
  )
}
