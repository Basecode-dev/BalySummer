import type { Metadata } from 'next'
import Link from 'next/link'
import { connection } from 'next/server'
import { notFound } from 'next/navigation'
import { cx } from '@/components/app/colega'
import { diaMesAno } from '@/components/app/datas'
import { Icone } from '@/components/app/Icone'
import { CorrecaoCupom } from '@/components/cupom/CorrecaoCupom'
import { lerCatalogo, lerCupom, lerRegras } from '@/lib/dados/participante'
import { lerNonce, origemDoSupabase } from '@/lib/servicos'

export const metadata: Metadata = { title: 'Corrigir cupom' }

/** Só o protocolo do cupom vai na rota (nunca a chave); outro formato → 404. */
const PROTOCOLO = /^C-[1-9][0-9]{0,14}$/

/**
 * `/app/cupom/corrigir/[protocolo]` (S-14, 25/11): o cupom que a equipe devolveu para correção. `cupom ver` (só de
 * cupom do próprio participante; de outra pessoa, a mesma resposta de inexistente) ∥ `catalogo` ∥ `regras` ∥ nonce, e
 * a origem do Supabase do projeto. Sem `pode_corrigir`, o aviso do estado (corrigido e em análise, prazo encerrado ou
 * não devolvido).
 */
export default async function CorrigirCupom({ params }: { readonly params: Promise<{ readonly protocolo: string }> }) {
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
        <span className={cx('rotulo')}>Corrigir cupom</span>
        <h1>Cupom {protocolo}</h1>
      </div>
    </div>
  )
  const voltar = (
    <div className={cx('acoes')}>
      <Link className={cx('botao botao--contorno')} href="/app/historico">
        Voltar
      </Link>
      <span />
    </div>
  )
  const aviso = (tipo: 'ok' | 'erro', texto: string) => (
    <>
      {cabeca}
      <div className={cx('aviso', tipo === 'ok' ? 'aviso--ok' : 'aviso--erro')} role="status">
        <Icone nome={tipo === 'ok' ? 'check' : 'alerta'} />
        <div>{texto}</div>
      </div>
      {voltar}
    </>
  )

  if (!cupom.ok) return aviso('erro', cupom.mensagem)
  const { dados } = cupom
  if (!dados.pode_corrigir || dados.devolucao === null) {
    if (dados.status === 'em_analise') return aviso('ok', 'Este cupom está em análise.')
    if (dados.status === 'devolvido') return aviso('erro', 'O prazo para corrigir terminou com o fim do cadastro.')
    return aviso('erro', 'Este cupom não está aguardando correção.')
  }
  if (!catalogo.ok) return aviso('erro', catalogo.mensagem)

  const produtos = catalogo.dados.map(({ sku, nome, embalagem, pontos, ordem }) => ({
    sku,
    nome,
    embalagem,
    pontos,
    ordem,
  }))
  const noCatalogo = new Set(produtos.map((p) => p.sku))
  const iniciais = Object.fromEntries(dados.itens.filter((i) => noCatalogo.has(i.sku)).map((i) => [i.sku, i.qtd]))
  // Produto do envio que saiu do catálogo depois: não pode ir na correção (o banco recusaria), e a pessoa fica sabendo.
  const foraDoCatalogo = dados.itens.filter((i) => !noCatalogo.has(i.sku))

  return (
    <>
      {cabeca}
      <div className={cx('aviso aviso--alerta')} role="status">
        <Icone nome="alerta" />
        <div>
          A equipe devolveu este cupom para você corrigir: <b>{dados.devolucao.texto}</b> Corrija os produtos e, se
          precisar, envie uma foto nova do mesmo documento, até {diaMesAno(dados.devolucao.ate)}. Depois, o cupom volta
          para a análise.
        </div>
      </div>
      {foraDoCatalogo.length === 0 ? null : (
        <div className={cx('aviso aviso--alerta')} role="status">
          <Icone nome="info" />
          <div>
            Não participa mais da campanha e ficou fora da correção:{' '}
            {foraDoCatalogo.map((i) => `${String(i.qtd)}× ${i.nome} ${i.embalagem}`).join(', ')}.
          </div>
        </div>
      )}
      <CorrecaoCupom
        protocolo={dados.protocolo}
        catalogo={produtos}
        iniciais={iniciais}
        maxBytes={regras.ok ? regras.dados.foto_max_bytes : null}
        nonce={nonce}
        origemDoUpload={origemDoSupabase()}
      />
    </>
  )
}
