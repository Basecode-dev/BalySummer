import type { Metadata } from 'next'
import { connection } from 'next/server'
import { notFound } from 'next/navigation'
import estilos from '@/components/app/app.module.css'
import { ReenvioCupom } from '@/components/cupom/ReenvioCupom'
import { Alerta } from '@/components/ui/Alerta'
import { LinkBotao } from '@/components/ui/Botao'
import { lerCupom, lerRegras } from '@/lib/dados/participante'
import { comPontoFinal } from '@/lib/cupom/formatos'
import { mensagem, preencher, rotulosDoParticipante as r } from '@/lib/mensagens'
import { lerNonce, origemDoSupabase } from '@/lib/servicos'

export const metadata: Metadata = { title: 'Reenvio da foto' }

/** Só o protocolo do cupom vai na rota (nunca a chave); outro formato → 404. */
const PROTOCOLO = /^C-[1-9][0-9]{0,14}$/

/**
 * `/app/cupom/reenviar/[protocolo]` (K6): `cupom ver` (só de cupom do próprio participante; de outra pessoa, a mesma
 * resposta de inexistente) ∥ `regras` ∥ nonce, e a origem do Supabase do projeto (a única para onde a foto vai). Sem
 * `pode_reenviar`, o texto de `reenvio_nao_permitido` e nada de foto (ou, se a nota já voltou para análise, o aviso de
 * que a foto nova foi recebida).
 */
export default async function ReenviarFoto({ params }: { readonly params: Promise<{ readonly protocolo: string }> }) {
  await connection()
  const { protocolo } = await params
  if (!PROTOCOLO.test(protocolo)) notFound()
  const [cupom, regras, nonce] = await Promise.all([lerCupom(protocolo), lerRegras(), lerNonce()])

  return (
    <>
      <div className={estilos.cabeca}>
        <div>
          <span className={estilos.rotulo}>{r.reenvio_rotulo}</span>
          <h1>{preencher(r.reenvio_titulo, { protocolo })}</h1>
        </div>
      </div>
      {!cupom.ok ? (
        <>
          <Alerta tipo="erro">{cupom.mensagem}</Alerta>
          <div>
            <LinkBotao href="/app/historico" variante="contorno">
              {r.voltar_historico}
            </LinkBotao>
          </div>
        </>
      ) : !cupom.dados.pode_reenviar ? (
        <>
          {/* Já reenviada (a página é revalidada logo depois do envio): está em análise, não é recusa. */}
          {cupom.dados.status === 'em_analise' ? (
            <Alerta tipo="ok">{r.reenvio_em_analise}</Alerta>
          ) : (
            <Alerta tipo="erro">{mensagem('reenvio_nao_permitido')}</Alerta>
          )}
          <div>
            <LinkBotao href="/app/historico" variante="contorno">
              {r.voltar_historico}
            </LinkBotao>
          </div>
        </>
      ) : (
        <>
          <Alerta tipo="atencao">
            {cupom.dados.motivo === null ? null : (
              <b>{preencher(r.historico_motivo, { motivo: comPontoFinal(cupom.dados.motivo) })} </b>
            )}
            {r.reenvio_texto}
          </Alerta>
          <ReenvioCupom
            cupom={{
              protocolo: cupom.dados.protocolo,
              itens: cupom.dados.itens.map(({ sku, nome, embalagem, qtd }) => ({ sku, nome, embalagem, qtd })),
            }}
            maxBytes={regras.ok ? regras.dados.foto_max_bytes : null}
            maxCuponsDia={regras.ok ? regras.dados.max_cupons_dia : null}
            nonce={nonce}
            origemDoUpload={origemDoSupabase()}
          />
        </>
      )}
    </>
  )
}
