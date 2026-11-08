'use client'

import Link from 'next/link'
import { useEffect, useState, useTransition } from 'react'
import { pedidosLgpdAcao, pedirLgpdAcao } from '@/lib/acoes/perfil'
import { ehErroDeSessao } from '@/lib/cupom/erros'
import { cx } from './estilos.ts'

/**
 * "Seus dados (LGPD)" no regulamento, logo depois da política de privacidade (08/11, decisão do responsável: o pedido
 * sai do perfil e fica aqui). Os textos são os do bloco do perfil do colega (`app-perfil.html`). A página é pública e
 * estática: só este bloco consulta a sessão, pela Server Action, depois de carregar. Sem sessão, o convite para entrar.
 * Pedir os dados e pedir a exclusão só registram o pedido; a resposta traz o protocolo.
 */

type Leitura = Awaited<ReturnType<typeof pedidosLgpdAcao>>
type Estado = Leitura | { readonly estado: 'carregando' }

export function PedidosLgpdDoSite() {
  const [estado, setEstado] = useState<Estado>({ estado: 'carregando' })
  const [aviso, setAviso] = useState<{ readonly tipo: 'ok' | 'erro'; readonly texto: string } | null>(null)
  const [confirmando, setConfirmando] = useState(false)
  const [pendente, iniciar] = useTransition()

  useEffect(() => {
    let ativo = true
    void pedidosLgpdAcao().then((lido) => {
      if (ativo) setEstado(lido)
    })
    return () => {
      ativo = false
    }
  }, [])

  function pedir(tipo: 'acesso' | 'exclusao'): void {
    setAviso(null)
    iniciar(async () => {
      const resposta = await pedirLgpdAcao(tipo)
      setConfirmando(false)
      if (resposta.ok) {
        setAviso({ tipo: 'ok', texto: `Pedido registrado. Protocolo ${resposta.dados.protocolo}.` })
        setEstado(await pedidosLgpdAcao())
        return
      }
      if (ehErroDeSessao(resposta.erro)) setEstado({ estado: 'sem_sessao' })
      else setAviso({ tipo: 'erro', texto: resposta.mensagem })
    })
  }

  if (estado.estado === 'carregando') return <p aria-busy="true">Carregando…</p>

  if (estado.estado === 'sem_sessao') {
    return (
      <div className={cx('seus-dados')}>
        <p>Para pedir uma cópia dos seus dados ou a exclusão da sua conta, entre na sua conta e volte a esta página.</p>
        <Link className={cx('botao botao--azul botao--pequeno')} href="/entrar">
          Entrar
        </Link>
      </div>
    )
  }

  if (estado.estado === 'erro') return <p role="status">{estado.mensagem}</p>

  return (
    <div className={cx('seus-dados')}>
      <div className={cx('seus-dados__item')}>
        <div>
          <b>Pedir meus dados</b>
          <p>Você recebe uma cópia dos dados que temos sobre você.</p>
        </div>
        <button
          className={cx('botao botao--azul botao--pequeno')}
          type="button"
          disabled={pendente}
          onClick={() => {
            pedir('acesso')
          }}
        >
          Pedir
        </button>
      </div>
      <div className={cx('seus-dados__item')}>
        <div>
          <b>Excluir minha conta</b>
          <p>A conta segue ativa até o atendimento.</p>
        </div>
        {confirmando ? null : (
          <button
            className={cx('botao botao--azul botao--pequeno')}
            type="button"
            disabled={pendente}
            onClick={() => {
              setConfirmando(true)
            }}
          >
            Excluir
          </button>
        )}
      </div>
      {confirmando ? (
        <div className={cx('seus-dados__confirmar')} role="group" aria-label="Confirmar a exclusão da conta">
          <p>
            Vamos registrar o pedido de exclusão. A conta continua ativa até o atendimento. Pontos e recompensas ainda
            não entregues serão perdidos.
          </p>
          <div className={cx('seus-dados__acoes')}>
            <button
              className={cx('botao botao--pequeno seus-dados__cancelar')}
              type="button"
              onClick={() => {
                setConfirmando(false)
              }}
            >
              Cancelar
            </button>
            <button
              className={cx('botao botao--azul botao--pequeno')}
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
      ) : null}
      <div aria-live="polite">
        {aviso === null ? null : (
          <p className={cx(aviso.tipo === 'ok' ? 'seus-dados__aviso' : 'seus-dados__aviso seus-dados__aviso--erro')}>
            {aviso.texto}
          </p>
        )}
      </div>
      {estado.pedidos.length === 0 ? null : (
        <div className={cx('documento__tabela')}>
          <table>
            <thead>
              <tr>
                <th scope="col">Protocolo</th>
                <th scope="col">Tipo</th>
                <th scope="col">Situação</th>
              </tr>
            </thead>
            <tbody>
              {estado.pedidos.map((p) => (
                <tr key={p.protocolo}>
                  <td>{p.protocolo}</td>
                  <td>{p.tipo === 'acesso' ? 'Acesso' : 'Exclusão'}</td>
                  <td>{p.status === 'pendente' ? 'Em atendimento' : 'Atendido'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
