'use client'

import Link from 'next/link'
import { useEffect, useRef, useState, useTransition } from 'react'
import type { SubmitEvent } from 'react'
import { Turnstile } from '@/components/seguranca/Turnstile'
import type { TurnstileControle } from '@/components/seguranca/Turnstile'
import { baixarLgpdAcao, pedidosLgpdAcao, pedirLgpdAcao } from '@/lib/acoes/perfil'
import { ehErroDeSessao } from '@/lib/cupom/erros'
import { baixarArquivoJson, devolverOFoco, erroDoDownload, situacaoDoTitular } from '@/lib/lgpd/titular'
import type { AlvosDoFoco, FimDaCaixaBaixar } from '@/lib/lgpd/titular'
import { mensagem, preencher, rotulosDaLgpd, rotulosDoSite } from '@/lib/mensagens'
import { CampoSenha } from './CampoSenha.tsx'
import { ax, cx } from './estilos.ts'

/**
 * "Seus dados (LGPD)" no regulamento, logo depois da política de privacidade (08/11, decisão do responsável: o pedido
 * sai do perfil e fica aqui). Os textos são os do bloco do perfil do colega (`app-perfil.html`). A página é pública e
 * estática: só este bloco consulta a sessão, pela Server Action, depois de carregar. Sem sessão, o convite para entrar.
 * Pedir os dados e pedir a exclusão só registram o pedido; a resposta traz o protocolo.
 *
 * S-10 (12/11): a situação de cada pedido vem do `conta.lgpdPedidos` (com o prazo, até quando dá para baixar e o
 * motivo da resposta). Com a cópia liberada pela gestão (`pode_baixar`, do núcleo), "Baixar" abre aqui mesmo a senha e
 * o Turnstile (`lgpd_baixar`); o arquivo volta na resposta da Server Action e o navegador monta o JSON e baixa (nada
 * fica guardado no site). Recusa definitiva (prazo encerrado, cópia não liberada, pedido não encontrado): a caixa fecha,
 * o texto vai ao aviso do bloco e a lista é relida. Ao fechar a caixa, o foco volta ao "Baixar" que a abriu (cancelar)
 * ou ao aviso (sucesso ou recusa), e não cai no `body`.
 */

type Leitura = Awaited<ReturnType<typeof pedidosLgpdAcao>>
type Estado = Leitura | { readonly estado: 'carregando' }
export type PedidoDoSite = Extract<Leitura, { estado: 'logado' }>['pedidos'][number]

export interface PropsTabelaDosPedidosLgpd {
  readonly pedidos: readonly PedidoDoSite[]
  readonly aoBaixar: (protocolo: string) => void
  /** O protocolo cuja caixa "Baixar" está aberta. */
  readonly aberto: string | null
}

/** A tabela do bloco (Protocolo, Tipo, Situação), com o "Baixar" e o motivo da resposta na própria situação. */
export function TabelaDosPedidosLgpd({ pedidos, aoBaixar, aberto }: PropsTabelaDosPedidosLgpd) {
  return (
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
          {pedidos.map((p) => {
            const situacao = situacaoDoTitular(p)
            return (
              <tr key={p.protocolo}>
                <td>{p.protocolo}</td>
                <td>{p.tipo === 'acesso' ? 'Acesso' : 'Exclusão'}</td>
                <td>
                  {situacao.texto}
                  {situacao.baixar ? (
                    <>
                      {' '}
                      <button
                        className={cx('botao botao--azul botao--pequeno')}
                        type="button"
                        data-baixar={p.protocolo}
                        disabled={aberto === p.protocolo}
                        onClick={() => {
                          aoBaixar(p.protocolo)
                        }}
                      >
                        {rotulosDaLgpd.baixar}
                      </button>
                    </>
                  ) : null}
                  {p.resposta === null ? null : (
                    <>
                      <br />
                      <small>{p.resposta}</small>
                    </>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export interface PropsBaixarDadosLgpd {
  readonly protocolo: string
  readonly aoCancelar: () => void
  readonly aoConcluir: () => void
  /** Recusa que tentar de novo não resolve (prazo encerrado, cópia não liberada, pedido não encontrado). */
  readonly aoRecusar: (texto: string) => void
  readonly aoSemSessao: () => void
}

/**
 * A caixa "Baixar" (S-10): a senha de novo e o Turnstile da ação `lgpd_baixar`. O token é de uso único: reinicia a
 * cada tentativa, com sucesso ou não, e a senha é apagada do campo. Os erros são os textos do núcleo; o da senha leva o
 * foco de volta a ela (o botão desligado durante o envio tira o foco, e o erro do campo não é anunciado sozinho). As
 * recusas definitivas vão para o bloco (`aoRecusar`), que fecha a caixa e relê a lista. Durante o envio, "Cancelar"
 * fica desligado: a senha já foi enviada e o arquivo baixaria mesmo com a caixa fechada.
 */
export function BaixarDadosLgpd({ protocolo, aoCancelar, aoConcluir, aoRecusar, aoSemSessao }: PropsBaixarDadosLgpd) {
  const caixa = useRef<HTMLDivElement>(null)
  const turnstile = useRef<TurnstileControle>(null)
  const [senha, setSenha] = useState('')
  const [token, setToken] = useState<string | null>(null)
  const [erroDaSenha, setErroDaSenha] = useState<string | undefined>(undefined)
  const [erro, setErro] = useState<string | null>(null)
  /** Cada recusa da senha (vazia ou incorreta) leva o foco de volta a ela. */
  const [recusasDaSenha, setRecusasDaSenha] = useState(0)
  const [pendente, iniciar] = useTransition()

  // Ao abrir, o foco vai para a senha (o "Baixar" que abriu a caixa fica desligado); e de novo a cada recusa dela.
  useEffect(() => {
    caixa.current?.querySelector<HTMLInputElement>('input[name="senha"]')?.focus()
  }, [recusasDaSenha])

  function recusarSenha(texto: string): void {
    setErroDaSenha(texto)
    setRecusasDaSenha((n) => n + 1)
  }

  function enviar(evento: SubmitEvent<HTMLFormElement>): void {
    evento.preventDefault()
    if (token === null) {
      setErro(rotulosDaLgpd.baixar_aguarde_robo)
      return
    }
    if (senha === '') {
      recusarSenha(rotulosDoSite.senha_obrigatoria)
      return
    }
    const form = new FormData(evento.currentTarget)
    setErro(null)
    setErroDaSenha(undefined)
    iniciar(async () => {
      // Falha de rede ou do servidor lança no cliente: vira o texto de `erro_interno`, como nas outras telas.
      const resposta = await baixarLgpdAcao(protocolo, form).catch(() => null)
      turnstile.current?.reiniciar()
      setSenha('')
      if (resposta === null) {
        setErro(mensagem('erro_interno'))
        return
      }
      if (resposta.ok) {
        baixarArquivoJson(resposta.dados.nome_do_arquivo, resposta.dados.arquivo)
        aoConcluir()
        return
      }
      if (ehErroDeSessao(resposta.erro)) {
        aoSemSessao()
        return
      }
      const onde = erroDoDownload(resposta)
      if ('senha' in onde) recusarSenha(onde.senha)
      else if ('fechar' in onde) aoRecusar(onde.fechar)
      else setErro(onde.aviso)
    })
  }

  return (
    <div ref={caixa} className={cx('seus-dados__confirmar')} role="group" aria-label={rotulosDaLgpd.baixar}>
      <form className={ax('formulario')} onSubmit={enviar} noValidate>
        <p>{preencher(rotulosDaLgpd.baixar_texto, { protocolo })}</p>
        <CampoSenha
          rotulo={rotulosDaLgpd.baixar_senha}
          nome="senha"
          autoComplete="current-password"
          valor={senha}
          aoMudar={(v) => {
            setSenha(v)
            if (erroDaSenha !== undefined) setErroDaSenha(undefined)
          }}
          erro={erroDaSenha}
        />
        <div className={ax('turnstile')}>
          <Turnstile acao="lgpd_baixar" ref={turnstile} aoMudar={setToken} />
        </div>
        {erro === null ? null : (
          <p className={cx('seus-dados__aviso seus-dados__aviso--erro')} role="alert">
            {erro}
          </p>
        )}
        <div className={cx('seus-dados__acoes')}>
          <button
            className={cx('botao botao--pequeno seus-dados__cancelar')}
            type="button"
            disabled={pendente}
            onClick={aoCancelar}
          >
            Cancelar
          </button>
          <button
            className={cx('botao botao--azul botao--pequeno')}
            type="submit"
            disabled={pendente || token === null}
            aria-busy={pendente ? true : undefined}
          >
            {pendente ? rotulosDaLgpd.baixando : rotulosDaLgpd.baixar_arquivo}
          </button>
        </div>
      </form>
    </div>
  )
}

/** No bloco: o "Baixar" ligado de um pedido (pelo `data-baixar`) e o aviso, para devolver o foco. */
function alvosNoBloco(bloco: HTMLElement | null, aviso: HTMLElement | null): AlvosDoFoco {
  return {
    baixar: (protocolo) =>
      [...(bloco?.querySelectorAll<HTMLButtonElement>('button[data-baixar]') ?? [])].find(
        (b) => b.dataset.baixar === protocolo && !b.disabled,
      ) ?? null,
    aviso: () => aviso,
  }
}

export function PedidosLgpdDoSite() {
  const [estado, setEstado] = useState<Estado>({ estado: 'carregando' })
  const [aviso, setAviso] = useState<{ readonly tipo: 'ok' | 'erro'; readonly texto: string } | null>(null)
  const [confirmando, setConfirmando] = useState(false)
  const [baixando, setBaixando] = useState<string | null>(null)
  const [pendente, iniciar] = useTransition()
  const bloco = useRef<HTMLDivElement>(null)
  const avisoDoBloco = useRef<HTMLParagraphElement>(null)
  /** A caixa "Baixar" fechou: para onde o foco vai depois que a tela mostrar o botão ligado ou o aviso. */
  const focoPendente = useRef<{ readonly fim: FimDaCaixaBaixar; readonly protocolo: string } | null>(null)

  useEffect(() => {
    let ativo = true
    void pedidosLgpdAcao().then((lido) => {
      if (ativo) setEstado(lido)
    })
    return () => {
      ativo = false
    }
  }, [])

  // Depois de cada render: com a caixa já fechada, o foco vai ao "Baixar" (reativado) ou ao aviso, e não ao `body`.
  useEffect(() => {
    const pedido = focoPendente.current
    if (pedido === null || baixando !== null) return
    focoPendente.current = null
    devolverOFoco(pedido.fim, pedido.protocolo, alvosNoBloco(bloco.current, avisoDoBloco.current))
  })

  function fecharACaixa(fim: FimDaCaixaBaixar, protocolo: string): void {
    focoPendente.current = { fim, protocolo }
    setBaixando(null)
  }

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
    <div ref={bloco} className={cx('seus-dados')}>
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
          <p
            ref={avisoDoBloco}
            className={cx(aviso.tipo === 'ok' ? 'seus-dados__aviso' : 'seus-dados__aviso seus-dados__aviso--erro')}
            tabIndex={-1}
          >
            {aviso.texto}
          </p>
        )}
      </div>
      {estado.pedidos.length === 0 ? null : (
        <TabelaDosPedidosLgpd
          pedidos={estado.pedidos}
          aberto={baixando}
          aoBaixar={(protocolo) => {
            setAviso(null)
            setBaixando(protocolo)
          }}
        />
      )}
      {baixando === null ? null : (
        <BaixarDadosLgpd
          key={baixando}
          protocolo={baixando}
          aoCancelar={() => {
            fecharACaixa('cancelou', baixando)
          }}
          aoConcluir={() => {
            fecharACaixa('concluiu', baixando)
            setAviso({ tipo: 'ok', texto: rotulosDaLgpd.ok_baixado })
          }}
          aoRecusar={(texto) => {
            // Como o pedir(): o texto no aviso do bloco e a lista relida (o pedido não está mais como a tela mostrava).
            fecharACaixa('recusou', baixando)
            setAviso({ tipo: 'erro', texto })
            iniciar(async () => {
              setEstado(await pedidosLgpdAcao())
            })
          }}
          aoSemSessao={() => {
            setBaixando(null)
            setEstado({ estado: 'sem_sessao' })
          }}
        />
      )}
    </div>
  )
}
