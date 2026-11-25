'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useState, useTransition } from 'react'
import type { CSSProperties } from 'react'
import { cx } from '@/components/app/colega'
import { Icone } from '@/components/app/Icone'
import { useToast } from '@/components/app/Toast'
import { corrigirCupomAcao } from '@/lib/acoes/cupom'
import { itensDoEnvio, limitarQuantidade, somarItens } from '@/lib/cupom/catalogo'
import type { Produto, Quantidades } from '@/lib/cupom/catalogo'
import { ehErroDeSessao, passoDoErro } from '@/lib/cupom/erros'
import { PassoFoto, textoDaFoto } from './PassoFoto.tsx'
import type { FotoEnviada } from './PassoFoto.tsx'
import { PassoItens } from './PassoItens.tsx'

/**
 * S-14 (25/11): a correção do cupom que a equipe devolveu. Os produtos começam com as quantidades enviadas e podem ser
 * mudados para mais ou para menos (o servidor recalcula os pontos pelo catálogo e o auditor confere de novo); a foto
 * nova é opcional (sem ela, fica a do envio). A chave (a nota) não muda. O `idem` é desta correção e se repete se a
 * pessoa tentar de novo depois de uma falha. Sucesso → toast e histórico.
 */

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

export function CorrecaoCupom({
  protocolo,
  catalogo,
  iniciais,
  maxBytes,
  nonce,
  origemDoUpload,
}: {
  readonly protocolo: string
  readonly catalogo: readonly Produto[]
  /** As quantidades do envio, por SKU (só as dos produtos que ainda estão no catálogo). */
  readonly iniciais: Quantidades
  readonly maxBytes: number | null
  readonly nonce: string | undefined
  /** A origem do Supabase do projeto (do servidor): a foto só vai para ela. */
  readonly origemDoUpload: string | null
}) {
  const router = useRouter()
  const { mostrar } = useToast()
  const [idem] = useState(() => crypto.randomUUID())
  const [qtds, setQtds] = useState<Quantidades>(iniciais)
  const [foto, setFoto] = useState<FotoEnviada | null>(null)
  const [erroDaFoto, setErroDaFoto] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [pendente, iniciar] = useTransition()

  useEffect(() => {
    const previa = foto?.previa
    return () => {
      if (previa !== undefined) URL.revokeObjectURL(previa)
    }
  }, [foto])

  const sessaoEncerrada = useCallback(() => {
    router.replace('/entrar')
  }, [router])

  const descartarFoto = useCallback(() => {
    setFoto(null)
  }, [])

  const itens = itensDoEnvio(catalogo, qtds)
  const soma = somarItens(catalogo, qtds)

  function enviar(): void {
    if (itens.length === 0) {
      setErro('Informe a quantidade de pelo menos um produto.')
      return
    }
    const atual = foto
    setErro(null)
    setErroDaFoto(null)
    iniciar(async () => {
      let fotos: string[] = []
      if (atual !== null) {
        const processada = await atual.processamento
        if (!processada.ok) {
          if (ehErroDeSessao(processada.erro)) sessaoEncerrada()
          else {
            setFoto(null)
            setErroDaFoto(textoDaFoto(processada.erro, processada.mensagem))
          }
          return
        }
        fotos = [atual.foto_id]
      }
      const resposta = await corrigirCupomAcao({ protocolo, itens, fotos, idem })
      if (resposta.ok) {
        mostrar(`Correção enviada. Seus ${String(resposta.dados.pontos)} pontos voltaram para análise.`)
        router.push('/app/historico')
        return
      }
      if (ehErroDeSessao(resposta.erro)) {
        sessaoEncerrada()
        return
      }
      if (passoDoErro(resposta.erro) === 'foto') {
        setFoto(null)
        setErroDaFoto(textoDaFoto(resposta.erro, resposta.mensagem))
        return
      }
      setErro(resposta.mensagem)
    })
  }

  return (
    <>
      <div className={cx('colunas')}>
        <section className={cx('cartao pilha')} style={g('12px')}>
          <h2>Produtos do cupom</h2>
          <p className={cx('peq suave')}>
            Confira cada produto e a quantidade com o cupom. Os pontos são conferidos de novo na análise.
          </p>
          <PassoItens
            catalogo={catalogo}
            quantidades={qtds}
            aoMudar={(sku, qtd) => {
              setQtds((atuais) => ({ ...atuais, [sku]: limitarQuantidade(qtd) }))
            }}
          />
          <div className={cx('total')} aria-live="polite">
            <span>
              <b>{soma.unidades}</b> itens
            </span>
            <span>
              Total: <b className={cx('num')}>{soma.pontos}</b> pontos
            </span>
          </div>
        </section>
        <section className={cx('cartao pilha')} style={g('14px')}>
          <h2>
            Foto nova <span className={cx('suave')}>(opcional)</span>
          </h2>
          <p className={cx('peq suave')}>
            Se a foto do envio estava ilegível, cortada ou era de outra nota, envie uma nova do mesmo documento. Sem
            foto nova, fica a do envio.
          </p>
          <PassoFoto
            nonce={nonce}
            origemDoUpload={origemDoUpload}
            maxBytes={maxBytes}
            foto={foto}
            erroInicial={erroDaFoto}
            variante="reenvio"
            aoEnviar={(nova) => {
              setErroDaFoto(null)
              setErro(null)
              setFoto(nova)
            }}
            aoDescartar={descartarFoto}
            aoSessaoEncerrada={sessaoEncerrada}
          />
        </section>
      </div>
      {erro === null ? null : (
        <div className={cx('aviso aviso--erro')} role="status">
          <Icone nome="alerta" />
          <div>{erro}</div>
        </div>
      )}
      <div className={cx('acoes')}>
        <Link className={cx('botao botao--contorno')} href="/app/historico">
          Cancelar
        </Link>
        <button className={cx('botao botao--destaque')} type="button" disabled={pendente} onClick={enviar}>
          {pendente ? 'Enviando…' : 'Enviar correção'}
        </button>
      </div>
    </>
  )
}
