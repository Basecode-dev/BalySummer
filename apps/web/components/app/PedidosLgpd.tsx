'use client'

import { useRouter } from 'next/navigation'
import { useRef, useState, useTransition } from 'react'
import type { CSSProperties } from 'react'
import { pedirLgpdAcao } from '@/lib/acoes/perfil'
import { ehErroDeSessao } from '@/lib/cupom/erros'
import { cx } from './colega.ts'
import { Icone } from './Icone.tsx'
import { useToast } from './Toast.tsx'

/**
 * "Seus dados (LGPD)" do `app-perfil.html` do colega (F3, F4): pedir os dados e pedir a exclusão (com a janela de
 * confirmação dele) só registram o pedido; o toast traz o protocolo real. A tabela lista os pedidos (sem dado pessoal).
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
  const janela = useRef<HTMLDialogElement>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [pendente, iniciar] = useTransition()

  function pedir(tipo: PedidoLgpd['tipo']): void {
    setErro(null)
    iniciar(async () => {
      const resposta = await pedirLgpdAcao(tipo)
      janela.current?.close()
      if (resposta.ok) {
        mostrar(`Pedido registrado. Protocolo ${resposta.dados.protocolo}.`)
        router.refresh()
        return
      }
      if (ehErroDeSessao(resposta.erro)) router.replace('/entrar')
      else setErro(resposta.mensagem)
    })
  }

  return (
    <section className={cx('cartao pilha')} style={{ '--g': '14px' } as CSSProperties}>
      <h2>Seus dados (LGPD)</h2>
      <div className={cx('linha entre')}>
        <div>
          <b>Pedir meus dados</b>
          <p className={cx('peq suave')}>Você recebe uma cópia dos dados que temos sobre você.</p>
        </div>
        <button
          className={cx('botao botao--contorno botao--peq')}
          type="button"
          disabled={pendente}
          onClick={() => {
            pedir('acesso')
          }}
        >
          <Icone nome="documento" />
          Pedir
        </button>
      </div>
      <hr />
      <div className={cx('linha entre')}>
        <div>
          <b>Excluir minha conta</b>
          <p className={cx('peq suave')}>A conta segue ativa até o atendimento.</p>
        </div>
        <button
          className={cx('botao botao--contorno botao--peq')}
          type="button"
          onClick={() => {
            janela.current?.showModal()
          }}
        >
          <Icone nome="lixeira" />
          Excluir
        </button>
      </div>
      {erro === null ? null : (
        <div className={cx('aviso aviso--erro')} role="status">
          <Icone nome="alerta" />
          <div>{erro}</div>
        </div>
      )}
      {pedidos.length === 0 ? null : (
        <>
          <hr />
          <div className={cx('rolagem')}>
            <table className={cx('tabela')}>
              <thead>
                <tr>
                  <th>Protocolo</th>
                  <th>Tipo</th>
                  <th>Situação</th>
                </tr>
              </thead>
              <tbody>
                {pedidos.map((p) => (
                  <tr key={p.protocolo}>
                    <td className={cx('mono')}>{p.protocolo}</td>
                    <td>{p.tipo === 'acesso' ? 'Acesso' : 'Exclusão'}</td>
                    <td>
                      {p.status === 'pendente' ? (
                        <span className={cx('status status--analise')}>Em atendimento</span>
                      ) : (
                        <span className={cx('status status--ok')}>Atendido</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <p className={cx('mini suave')}>
        Também pelo e-mail <a href="mailto:sac@baly.com.br">sac@baly.com.br</a>. Saiba mais no{' '}
        <a href="/regulamento#privacidade">aviso de privacidade</a>.
      </p>
      <dialog
        ref={janela}
        className={cx('janela')}
        id="excluir"
        aria-labelledby="excluir-t"
        onClick={(evento) => {
          if (evento.target === janela.current) janela.current.close()
        }}
      >
        <div className={cx('janela__topo')}>
          <h2 id="excluir-t">Excluir minha conta</h2>
          <button
            className={cx('fechar')}
            type="button"
            aria-label="Fechar"
            onClick={() => {
              janela.current?.close()
            }}
          >
            ×
          </button>
        </div>
        <div className={cx('janela__corpo')}>
          <p>
            Vamos registrar o pedido de exclusão. A conta continua ativa até o atendimento. Pontos e recompensas ainda
            não entregues serão perdidos.
          </p>
          <div className={cx('acoes')}>
            <button
              className={cx('botao botao--contorno')}
              type="button"
              onClick={() => {
                janela.current?.close()
              }}
            >
              Cancelar
            </button>
            <button
              className={cx('botao')}
              type="button"
              disabled={pendente}
              onClick={() => {
                pedir('exclusao')
              }}
            >
              Registrar pedido
            </button>
          </div>
        </div>
      </dialog>
    </section>
  )
}
