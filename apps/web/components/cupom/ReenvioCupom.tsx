'use client'

import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useState, useTransition } from 'react'
import { Icone } from '@/components/app/Icone'
import { Alerta } from '@/components/ui/Alerta'
import { Botao, LinkBotao } from '@/components/ui/Botao'
import { classes } from '@/components/ui/classes'
import { reenviarCupomAcao } from '@/lib/acoes/cupom'
import { ehErroDeSessao, passoDoErro } from '@/lib/cupom/erros'
import { contagem } from '@/lib/cupom/formatos'
import { mensagem, preencher, rotulosDoParticipante as r } from '@/lib/mensagens'
import { useToast } from '@/components/app/Toast'
import { PassoFoto } from './PassoFoto.tsx'
import type { FotoEnviada } from './PassoFoto.tsx'
import estilos from './cupom.module.css'

/**
 * Reenvio da foto (K6): só uma foto nova; a chave, os itens e os pontos do primeiro envio ficam congelados (vêm do
 * `cupom ver`, só para mostrar). O `idem` é deste reenvio e se repete se a pessoa tentar de novo depois de uma falha.
 */

export interface CupomParaReenvio {
  readonly protocolo: string
  readonly itens: readonly {
    readonly sku: string
    readonly nome: string
    readonly embalagem: string
    readonly qtd: number
  }[]
}

export function ReenvioCupom({
  cupom,
  maxBytes,
  maxCuponsDia,
  nonce,
  origemDoUpload,
}: {
  readonly cupom: CupomParaReenvio
  readonly maxBytes: number | null
  readonly maxCuponsDia: number | null
  readonly nonce: string | undefined
  /** A origem do Supabase do projeto (do servidor): a foto só vai para ela. */
  readonly origemDoUpload: string | null
}) {
  const router = useRouter()
  const { mostrar } = useToast()
  const [idem] = useState(() => crypto.randomUUID())
  const [foto, setFoto] = useState<FotoEnviada | null>(null)
  const [erroDaFoto, setErroDaFoto] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [pontosEnviados, setPontosEnviados] = useState<number | null>(null)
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
        if (ehErroDeSessao(processada.erro)) sessaoEncerrada()
        else {
          setFoto(null)
          setErroDaFoto(processada.mensagem)
        }
        return
      }
      const resposta = await reenviarCupomAcao({ protocolo: cupom.protocolo, fotos: [atual.foto_id], idem })
      if (resposta.ok) {
        // A ação revalida `/app`: esta página volta do servidor já sem o reenvio. O toast e a ida ao histórico
        // garantem a resposta à pessoa.
        setPontosEnviados(resposta.dados.pontos)
        mostrar(preencher(r.reenvio_sucesso, { n: resposta.dados.pontos }))
        router.push('/app/historico')
        return
      }
      if (ehErroDeSessao(resposta.erro)) {
        sessaoEncerrada()
        return
      }
      if (passoDoErro(resposta.erro) === 'foto') {
        setFoto(null)
        setErroDaFoto(resposta.mensagem)
        return
      }
      setErro(
        resposta.erro === 'limite_diario' && maxCuponsDia !== null
          ? mensagem('limite_diario', { n: maxCuponsDia })
          : resposta.mensagem,
      )
    })
  }

  if (pontosEnviados !== null) {
    return (
      <div className={estilos.assistente}>
        <section className={estilos.sucesso}>
          <span className={estilos.sucessoIcone}>
            <Icone nome="ok" />
          </span>
          <h2>{preencher(r.reenvio_sucesso, { n: pontosEnviados })}</h2>
          <p>
            {r.protocolo} <b className={estilos.mono}>{cupom.protocolo}</b>
          </p>
          <LinkBotao href="/app/historico">{r.voltar_historico}</LinkBotao>
        </section>
      </div>
    )
  }

  return (
    <div className={estilos.assistente}>
      <section className={estilos.painel} aria-labelledby="reenvio-foto">
        <h2 id="reenvio-foto">{r.foto_titulo}</h2>
        <PassoFoto
          nonce={nonce}
          origemDoUpload={origemDoUpload}
          maxBytes={maxBytes}
          foto={foto}
          erroInicial={erroDaFoto}
          aoEnviar={setFoto}
          aoDescartar={descartarFoto}
          aoSessaoEncerrada={sessaoEncerrada}
        />
      </section>
      <section className={estilos.painel} aria-labelledby="reenvio-itens">
        <h2 id="reenvio-itens">{r.reenvio_itens}</h2>
        <p className={classes(estilos.peq, estilos.suave)}>{r.reenvio_itens_dica}</p>
        <ul className={estilos.itensRevisao}>
          {cupom.itens.map((item) => (
            <li key={item.sku}>
              <span className={estilos.qtdRevisao}>{item.qtd}×</span>
              <span>
                {item.nome} {item.embalagem}
              </span>
              <span />
            </li>
          ))}
        </ul>
        <div className={estilos.totalRevisao}>
          <span>
            {contagem(
              cupom.itens.reduce((soma, item) => soma + item.qtd, 0),
              r.itens_unidade,
              r.itens_unidades,
            )}
          </span>
        </div>
      </section>
      {erro === null ? null : <Alerta tipo="erro">{erro}</Alerta>}
      <div className={estilos.acoes}>
        <LinkBotao href="/app/historico" variante="contorno">
          {r.cancelar}
        </LinkBotao>
        <Botao variante="destaque" carregando={pendente} disabled={foto === null} onClick={enviar}>
          {pendente ? r.enviando : r.reenvio_enviar}
        </Botao>
      </div>
    </div>
  )
}
