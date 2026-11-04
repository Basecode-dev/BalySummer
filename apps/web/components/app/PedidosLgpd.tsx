'use client'

import { useRouter } from 'next/navigation'
import { useRef, useState, useTransition } from 'react'
import { Alerta } from '@/components/ui/Alerta'
import { Botao } from '@/components/ui/Botao'
import { classes } from '@/components/ui/classes'
import { pedirLgpdAcao } from '@/lib/acoes/perfil'
import { ehErroDeSessao } from '@/lib/cupom/erros'
import { formatarData } from '@/lib/cupom/formatos'
import { preencher, rotulosDoParticipante as r } from '@/lib/mensagens'
import { useToast } from './Toast.tsx'
import estilos from './app.module.css'

/**
 * Pedidos LGPD (F3, F4): só registram o pedido e mostram o prazo (o atendimento é da administração). Excluir pede
 * confirmação num diálogo nativo (foco preso, `Esc` fecha). Pedido repetido com outro aberto devolve o mesmo protocolo.
 */

export interface PedidoLgpd {
  readonly protocolo: string
  readonly tipo: 'acesso' | 'exclusao'
  readonly status: 'pendente' | 'executado'
  readonly em: string
  readonly prazo_ate: string
}

export function PedidosLgpd({ pedidos }: { readonly pedidos: readonly PedidoLgpd[] }) {
  const router = useRouter()
  const { mostrar } = useToast()
  const confirmar = useRef<HTMLDialogElement>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [pendente, iniciar] = useTransition()

  function pedir(tipo: PedidoLgpd['tipo']): void {
    setErro(null)
    iniciar(async () => {
      const resposta = await pedirLgpdAcao(tipo)
      confirmar.current?.close()
      if (resposta.ok) {
        mostrar(preencher(r.ok_pedido_lgpd, { data: formatarData(resposta.dados.prazo_ate) }))
        router.refresh()
        return
      }
      if (ehErroDeSessao(resposta.erro)) router.replace('/entrar')
      else setErro(resposta.mensagem)
    })
  }

  return (
    <section className={estilos.cartao} aria-labelledby="lgpd-titulo">
      <h2 id="lgpd-titulo">{r.lgpd_titulo}</h2>
      <div className={classes(estilos.linha, estilos.entre)}>
        <div>
          <b>{r.lgpd_acesso}</b>
          <p className={classes(estilos.peq, estilos.suave)}>{r.lgpd_acesso_dica}</p>
        </div>
        <Botao
          variante="contorno"
          pequeno
          carregando={pendente}
          onClick={() => {
            pedir('acesso')
          }}
        >
          {r.lgpd_pedir}
        </Botao>
      </div>
      <hr className={estilos.separador} />
      <div className={classes(estilos.linha, estilos.entre)}>
        <div>
          <b>{r.lgpd_exclusao}</b>
          <p className={classes(estilos.peq, estilos.suave)}>{r.lgpd_exclusao_dica}</p>
        </div>
        <Botao
          variante="contorno"
          pequeno
          disabled={pendente}
          aria-haspopup="dialog"
          onClick={() => {
            confirmar.current?.showModal()
          }}
        >
          {r.lgpd_excluir}
        </Botao>
      </div>
      {erro === null ? null : <Alerta tipo="erro">{erro}</Alerta>}
      {pedidos.length === 0 ? null : (
        <div className={estilos.rolagem}>
          <table className={estilos.tabela}>
            <thead>
              <tr>
                <th scope="col">{r.lgpd_protocolo}</th>
                <th scope="col">{r.lgpd_tipo}</th>
                <th scope="col">{r.lgpd_situacao}</th>
                <th scope="col">{r.lgpd_prazo}</th>
              </tr>
            </thead>
            <tbody>
              {pedidos.map((p) => (
                <tr key={p.protocolo}>
                  <td className={estilos.mono}>{p.protocolo}</td>
                  <td>{p.tipo === 'acesso' ? r.lgpd_tipo_acesso : r.lgpd_tipo_exclusao}</td>
                  <td>
                    <span
                      className={classes(
                        estilos.status,
                        p.status === 'pendente' ? estilos.statusAnalise : estilos.statusOk,
                      )}
                    >
                      {p.status === 'pendente' ? r.lgpd_pendente : r.lgpd_executado}
                    </span>
                  </td>
                  <td>{formatarData(p.prazo_ate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <dialog ref={confirmar} className={estilos.janela} aria-labelledby="excluir-titulo">
        <div className={estilos.janelaTopo}>
          <h2 id="excluir-titulo">{r.lgpd_confirmar_titulo}</h2>
          <button
            type="button"
            className={estilos.fechar}
            aria-label={r.fechar}
            onClick={() => {
              confirmar.current?.close()
            }}
          >
            ×
          </button>
        </div>
        <div className={estilos.janelaCorpo}>
          <p>{r.lgpd_confirmar_texto}</p>
          <div className={estilos.acoes}>
            <Botao
              variante="contorno"
              onClick={() => {
                confirmar.current?.close()
              }}
            >
              {r.cancelar}
            </Botao>
            <Botao
              variante="destaque"
              carregando={pendente}
              onClick={() => {
                pedir('exclusao')
              }}
            >
              {r.lgpd_confirmar}
            </Botao>
          </div>
        </div>
      </dialog>
    </section>
  )
}
