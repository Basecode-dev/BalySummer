'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import type { CSSProperties } from 'react'
import { cx } from '@/components/app/colega'
import { Icone } from '@/components/app/Icone'
import { useToast } from '@/components/app/Toast'
import { reenviarCupomAcao } from '@/lib/acoes/cupom'
import { ehErroDeSessao, passoDoErro } from '@/lib/cupom/erros'
import { proximaTentativa, semQueda } from '@/lib/cupom/semQueda'
import type { Tentativa } from '@/lib/cupom/semQueda'
import { mensagem, rotulosDoParticipante } from '@/lib/mensagens'
import { PassoFoto, textoDaFoto } from './PassoFoto.tsx'
import type { FotoEnviada } from './PassoFoto.tsx'
import { gruposPorPontos, nomeDoProduto, pontosPorUnidade, rotuloDoGrupo } from './PassoItens.tsx'

/**
 * O complemento do `app-cupom-reenviar.html` do colega (K6): só uma foto nova; a chave, os itens e os pontos do
 * primeiro envio ficam congelados (vêm do `cupom ver`, só para mostrar, agrupados pelos pontos do catálogo). O `idem`
 * acompanha a foto do reenvio (`proximaTentativa`, S-29): repetido com a mesma foto depois de uma falha, novo com outra.
 * Sucesso → toast e histórico.
 */

export interface ItemDoPrimeiroEnvio {
  readonly sku: string
  readonly nome: string
  readonly embalagem: string
  readonly qtd: number
  /** Pontos por unidade no catálogo (só para agrupar e mostrar; o total é o do cupom). */
  readonly pontos: number
  readonly ordem: number
}

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

export function ReenvioCupom({
  protocolo,
  itens,
  pontos,
  maxBytes,
  maxCuponsDia,
  nonce,
  origemDoUpload,
}: {
  readonly protocolo: string
  readonly itens: readonly ItemDoPrimeiroEnvio[]
  readonly pontos: number
  readonly maxBytes: number | null
  readonly maxCuponsDia: number | null
  readonly nonce: string | undefined
  /** A origem do Supabase do projeto (do servidor): a foto só vai para ela. */
  readonly origemDoUpload: string | null
}) {
  const router = useRouter()
  const { mostrar } = useToast()
  const tentativa = useRef<Tentativa | null>(null)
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

  function enviar(): void {
    const atual = foto
    if (atual === null) return
    setErro(null)
    setErroDaFoto(null)
    iniciar(async () => {
      const processada = await atual.processamento
      if (!processada.ok) {
        // S-29 (P-344): o processamento não respondeu; a foto é pedida de novo.
        if (processada.erro === 'sem_resposta') {
          setFoto(null)
          setErroDaFoto(rotulosDoParticipante.foto_nao_conferida)
        } else if (ehErroDeSessao(processada.erro)) sessaoEncerrada()
        else {
          setFoto(null)
          setErroDaFoto(textoDaFoto(processada.erro, processada.mensagem))
        }
        return
      }
      tentativa.current = proximaTentativa(tentativa.current, atual.foto_id, () => crypto.randomUUID())
      const { idem } = tentativa.current
      const resposta = await semQueda(() => reenviarCupomAcao({ protocolo, fotos: [atual.foto_id], idem }))
      if (resposta.ok) {
        mostrar(`Foto enviada. Seus ${String(resposta.dados.pontos)} pontos voltaram para análise.`)
        router.push('/app/historico')
        return
      }
      // S-29 (P-344): o reenvio não respondeu; o 2º toque com a mesma foto leva o mesmo `idem` (o banco não reenvia duas
      // vezes).
      if (resposta.erro === 'sem_resposta') {
        setErro(rotulosDoParticipante.envio_nao_confirmado)
        return
      }
      if (ehErroDeSessao(resposta.erro)) {
        sessaoEncerrada()
        return
      }
      if (resposta.erro === 'reenvio_mesma_foto') {
        setFoto(null)
        setErro('Envie uma foto nova do documento.')
        return
      }
      if (resposta.erro === 'reenvio_nao_permitido') {
        setErro('Este documento não aceita complemento.')
        return
      }
      if (passoDoErro(resposta.erro) === 'foto') {
        setFoto(null)
        setErroDaFoto(textoDaFoto(resposta.erro, resposta.mensagem))
        return
      }
      setErro(
        resposta.erro === 'limite_diario' && maxCuponsDia !== null
          ? mensagem('limite_diario', { n: maxCuponsDia })
          : resposta.mensagem,
      )
    })
  }

  return (
    <>
      <div className={cx('colunas')}>
        <section className={cx('cartao pilha')} style={g('14px')}>
          <h2>Nova foto</h2>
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
        <section className={cx('cartao pilha')} style={g('6px')}>
          <h2>Produtos do primeiro envio</h2>
          <p className={cx('peq suave')}>Não podem ser alterados no complemento.</p>
          {gruposPorPontos(itens).map((grupo) => (
            <div key={grupo.pontos} className={cx('grupo-pts')}>
              <h3>
                <i>{rotuloDoGrupo(grupo.pontos)}</i>
              </h3>
              {grupo.produtos.map((item) => (
                <div key={item.sku} className={cx('produto')}>
                  <div>
                    <b>{nomeDoProduto(item)}</b>
                    <p className={cx('mini suave')}>{pontosPorUnidade(item.pontos)}</p>
                  </div>
                  <b className={cx('num')}>{item.qtd} un.</b>
                </div>
              ))}
            </div>
          ))}
          <div className={cx('linha entre')} style={{ paddingTop: '12px', borderTop: '1px solid var(--linha)' }}>
            <b>Total</b>
            <b className={cx('num')}>{pontos} pontos</b>
          </div>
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
        <button
          className={cx('botao botao--destaque')}
          type="button"
          disabled={pendente || foto === null}
          onClick={enviar}
        >
          {pendente ? 'Enviando…' : 'Enviar foto'}
        </button>
      </div>
    </>
  )
}
