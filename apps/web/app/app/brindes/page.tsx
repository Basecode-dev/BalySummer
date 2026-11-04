import type { Metadata } from 'next'
import { connection } from 'next/server'
import { Faixas } from '@/components/app/Faixas'
import estilos from '@/components/app/app.module.css'
import { Alerta } from '@/components/ui/Alerta'
import { acumuladoNaCartela } from '@/lib/cartela/faixas'
import { lerCartela } from '@/lib/dados/participante'
import { rotulosDoParticipante as r } from '@/lib/mensagens'

export const metadata: Metadata = { title: 'Brindes' }

/**
 * Brindes, fase 1: as faixas do regulamento com o progresso pelo acumulado. Fase 2 (S-09, R2): as concessões de cada
 * faixa, com a linha do tempo e o prazo de postagem, e o aviso de endereço de entrega.
 */
export default async function Brindes() {
  await connection()
  const cartela = await lerCartela()
  return (
    <>
      <div className={estilos.cabeca}>
        <div>
          <span className={estilos.rotulo}>{r.brindes_rotulo}</span>
          <h1>{r.brindes_titulo}</h1>
        </div>
      </div>
      {cartela.ok ? (
        <Faixas acumulado={acumuladoNaCartela(cartela.dados.acumulado)} />
      ) : (
        <Alerta tipo="erro">{cartela.mensagem}</Alerta>
      )}
    </>
  )
}
