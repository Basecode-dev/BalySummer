import type { Metadata } from 'next'
import { connection } from 'next/server'
import { cx } from '@/components/app/colega'
import { Icone } from '@/components/app/Icone'
import { AssistenteCupom } from '@/components/cupom/AssistenteCupom'
import { lerCatalogo, lerRegras, lerResumo } from '@/lib/dados/participante'
import { lerNonce, origemDoSupabase } from '@/lib/servicos'

export const metadata: Metadata = { title: 'Cadastrar cupom' }

/**
 * `/app/cupom` (K1 a K14), portada 1:1 do `app-cupom.html` do colega: o servidor lê `catalogo` ∥ `regras` e o nonce
 * da CSP (para o Turnstile do passo da foto) e entrega ao assistente só os campos que ele usa, mais a origem do
 * Supabase do projeto (a mesma da CSP), a única para onde a foto pode ir. Sem catálogo não há como marcar os
 * produtos: a página mostra o erro. Sem `regras` o assistente segue com os padrões do contrato (3 MB).
 */
export default async function CadastrarCupom() {
  await connection()
  // O resumo (o mesmo do layout, pelo `cache()`) confere a sessão também nesta página.
  const [, catalogo, regras, nonce] = await Promise.all([lerResumo(), lerCatalogo(), lerRegras(), lerNonce()])
  return (
    <>
      <div className={cx('cabeca')}>
        <div>
          <span className={cx('rotulo')}>Cupom em 4 passos</span>
          <h1>Cadastrar cupom</h1>
        </div>
        <span className={cx('peq suave')}>Compras de 03/11/2026 a 26/02/2027</span>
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
        <div className={cx('aviso aviso--erro')} role="status">
          <Icone nome="alerta" />
          <div>{catalogo.mensagem}</div>
        </div>
      )}
    </>
  )
}
