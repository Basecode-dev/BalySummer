import type { Metadata } from 'next'
import { connection } from 'next/server'
import estilos from '@/components/app/app.module.css'
import { AssistenteCupom } from '@/components/cupom/AssistenteCupom'
import { Alerta } from '@/components/ui/Alerta'
import { classes } from '@/components/ui/classes'
import { formatarDia } from '@/lib/cupom/formatos'
import { lerCatalogo, lerRegras, lerResumo } from '@/lib/dados/participante'
import { preencher, rotulosDoParticipante as r } from '@/lib/mensagens'
import { lerNonce, origemDoSupabase } from '@/lib/servicos'

export const metadata: Metadata = { title: 'Enviar nota fiscal' }

/**
 * `/app/cupom` (K1 a K14): o servidor lê `catalogo` ∥ `regras` e o nonce da CSP (para o Turnstile do passo da foto) e
 * entrega ao assistente só os campos que ele usa, mais a origem do Supabase do projeto (a mesma da CSP), a única para
 * onde a foto pode ir. Sem catálogo não há como marcar os produtos: a página mostra o erro. Sem `regras` o assistente
 * segue com os padrões do contrato (3 MB) e sem a frase do período.
 */
export default async function EnviarNota() {
  await connection()
  // O resumo (o mesmo do layout, pelo `cache()`) confere a sessão também nesta página.
  const [, catalogo, regras, nonce] = await Promise.all([lerResumo(), lerCatalogo(), lerRegras(), lerNonce()])
  return (
    <>
      <div className={estilos.cabeca}>
        <div>
          <span className={estilos.rotulo}>{r.cupom_rotulo}</span>
          <h1>{r.cupom_titulo}</h1>
        </div>
        {regras.ok ? (
          <span className={classes(estilos.peq, estilos.suave)}>
            {preencher(r.periodo, {
              inicio: formatarDia(regras.dados.compras_inicio),
              fim: formatarDia(regras.dados.compras_fim),
            })}
          </span>
        ) : null}
      </div>
      {catalogo.ok ? (
        <AssistenteCupom
          catalogo={catalogo.dados.map(({ sku, nome, embalagem, pontos, ordem }) => ({
            sku,
            nome,
            embalagem,
            pontos,
            ordem,
          }))}
          regras={{
            max_cupons_dia: regras.ok ? regras.dados.max_cupons_dia : null,
            foto_max_bytes: regras.ok ? regras.dados.foto_max_bytes : null,
          }}
          nonce={nonce}
          origemDoUpload={origemDoSupabase()}
        />
      ) : (
        <Alerta tipo="erro">{catalogo.mensagem}</Alerta>
      )}
    </>
  )
}
