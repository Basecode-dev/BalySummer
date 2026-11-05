import type { Metadata } from 'next'
import Link from 'next/link'
import { connection } from 'next/server'
import { notFound } from 'next/navigation'
import { cx } from '@/components/app/colega'
import { Icone } from '@/components/app/Icone'
import { ReenvioCupom } from '@/components/cupom/ReenvioCupom'
import { lerCatalogo, lerCupom, lerRegras } from '@/lib/dados/participante'
import { lerNonce, origemDoSupabase } from '@/lib/servicos'

export const metadata: Metadata = { title: 'Complementar documento' }

/** Só o protocolo do cupom vai na rota (nunca a chave); outro formato → 404. */
const PROTOCOLO = /^C-[1-9][0-9]{0,14}$/

/**
 * `/app/cupom/reenviar/[protocolo]` (K6), portada 1:1 do `app-cupom-reenviar.html` do colega: `cupom ver` (só de
 * cupom do próprio participante; de outra pessoa, a mesma resposta de inexistente) ∥ `catalogo` (os pontos por
 * unidade, para agrupar os itens como o mockup) ∥ `regras` ∥ nonce, e a origem do Supabase do projeto. Sem
 * `pode_reenviar`, o aviso "não aceita complemento" do mockup (ou, se o cupom já voltou para análise, o aviso de que
 * a foto nova foi recebida).
 */
export default async function ComplementarDocumento({
  params,
}: {
  readonly params: Promise<{ readonly protocolo: string }>
}) {
  await connection()
  const { protocolo } = await params
  if (!PROTOCOLO.test(protocolo)) notFound()
  const [cupom, catalogo, regras, nonce] = await Promise.all([
    lerCupom(protocolo),
    lerCatalogo(),
    lerRegras(),
    lerNonce(),
  ])

  const cabeca = (
    <div className={cx('cabeca')}>
      <div>
        <span className={cx('rotulo')}>Complementar documento</span>
        <h1>Cupom {protocolo}</h1>
      </div>
    </div>
  )
  const voltar = (
    <div className={cx('acoes')}>
      <Link className={cx('botao botao--contorno')} href="/app/historico">
        Cancelar
      </Link>
      <span />
    </div>
  )

  if (!cupom.ok) {
    return (
      <>
        {cabeca}
        <div className={cx('aviso aviso--erro')} role="status">
          <Icone nome="alerta" />
          <div>{cupom.mensagem}</div>
        </div>
        {voltar}
      </>
    )
  }

  if (!cupom.dados.pode_reenviar) {
    return (
      <>
        {cabeca}
        {cupom.dados.status === 'em_analise' ? (
          <div className={cx('aviso aviso--ok')} role="status">
            <Icone nome="check" />
            <div>A foto nova foi recebida e o cupom está em análise de novo.</div>
          </div>
        ) : (
          <div className={cx('aviso aviso--erro')} role="status">
            <Icone nome="alerta" />
            <div>Este documento não aceita complemento. Se discordar da decisão, peça uma revisão pelo histórico.</div>
          </div>
        )}
        {voltar}
      </>
    )
  }

  const pontosDoCatalogo = new Map(
    (catalogo.ok ? catalogo.dados : []).map((p) => [p.sku, { pontos: p.pontos, ordem: p.ordem }] as const),
  )

  return (
    <>
      {cabeca}
      <div className={cx('aviso aviso--alerta')} role="status">
        <Icone nome="alerta" />
        <div>
          {cupom.dados.motivo === null ? null : (
            <>
              Motivo: <b>{cupom.dados.motivo}</b>.{' '}
            </>
          )}
          Envie uma foto nova e legível do mesmo documento. A chave e os produtos continuam os do primeiro envio.
        </div>
      </div>
      <ReenvioCupom
        protocolo={cupom.dados.protocolo}
        itens={cupom.dados.itens.map(({ sku, nome, embalagem, qtd }, i) => ({
          sku,
          nome,
          embalagem,
          qtd,
          pontos: pontosDoCatalogo.get(sku)?.pontos ?? 0,
          ordem: pontosDoCatalogo.get(sku)?.ordem ?? i,
        }))}
        pontos={cupom.dados.pontos}
        maxBytes={regras.ok ? regras.dados.foto_max_bytes : null}
        maxCuponsDia={regras.ok ? regras.dados.max_cupons_dia : null}
        nonce={nonce}
        origemDoUpload={origemDoSupabase()}
      />
    </>
  )
}
