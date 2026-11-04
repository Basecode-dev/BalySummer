import type { Metadata } from 'next'
import Link from 'next/link'
import { connection } from 'next/server'
import { Faixas } from '@/components/app/Faixas'
import estilos from '@/components/app/app.module.css'
import { ListaDeBrindes } from '@/components/premios/ListaDeBrindes'
import { Alerta } from '@/components/ui/Alerta'
import { classes } from '@/components/ui/classes'
import { acumuladoNaCartela } from '@/lib/cartela/faixas'
import { lerBrindes, lerCartela, lerEndereco } from '@/lib/dados/participante'
import { rotulosDoParticipante as r } from '@/lib/mensagens'

export const metadata: Metadata = { title: 'Brindes' }

/**
 * Brindes (S-09): os brindes concedidos automaticamente a cada faixa (`historico resgates`), com a linha do tempo e o
 * prazo de postagem, as faixas da `cartela` e o aviso de endereço quando falta (o endereço é cadastrado no perfil).
 * Não há pedido de resgate (o `resgate pedir` está desligado).
 */
export default async function Brindes() {
  await connection()
  const [brindes, cartela, endereco] = await Promise.all([lerBrindes(), lerCartela(), lerEndereco()])
  return (
    <>
      <div className={estilos.cabeca}>
        <div>
          <span className={estilos.rotulo}>{r.brindes_rotulo}</span>
          <h1>{r.brindes_titulo}</h1>
        </div>
      </div>
      <p className={classes(estilos.peq, estilos.suave)}>{r.brindes_dica}</p>
      {endereco.ok && !endereco.dados.cadastrado ? (
        <Alerta tipo="atencao">
          {r.endereco_dica} <Link href="/app/perfil#endereco">{r.aviso_endereco_link}</Link>
        </Alerta>
      ) : null}
      <div className={estilos.colunas}>
        <div className={estilos.pilha}>
          {brindes.ok ? (
            <ListaDeBrindes brindes={brindes.dados.itens} />
          ) : (
            <Alerta tipo="erro">{brindes.mensagem}</Alerta>
          )}
        </div>
        <div className={estilos.pilha}>
          {cartela.ok ? (
            <Faixas
              acumulado={acumuladoNaCartela(cartela.dados.acumulado, cartela.dados.teto)}
              faixas={cartela.dados.faixas}
            />
          ) : (
            <Alerta tipo="erro">{cartela.mensagem}</Alerta>
          )}
        </div>
      </div>
    </>
  )
}
