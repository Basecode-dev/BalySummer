'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useRef, useState, useTransition } from 'react'
import { listarAvisosAcao, marcarLidasAcao } from '@/lib/acoes/avisos'
import { ICONE_DO_AVISO, rotulosDoCupomDoParticipante } from '@/lib/mensagens'
import { cx } from './colega.ts'
import { tempoRelativo } from './datas.ts'
import { Icone } from './Icone.tsx'
import type { NomeDoIcone } from './Icone.tsx'
import { caminhoDaTelaDoCupom } from './telaDoCupom.ts'

/**
 * Sino e janela "Avisos" (A2, A3), como no `app.html` do colega (`.icone-btn` com `.contador` e a janela lateral). O
 * contador vem do `conta.resumo` do layout; ao abrir, a janela busca `avisos listar` (o texto foi gravado pelo banco)
 * e marca como lidos só até o maior id mostrado. Erro de sessão → `/entrar`. Com mais avisos, "Carregar mais". S-23: o
 * aviso com cupom (a recusa) leva o "Ver mais" para a tela do cupom.
 */

type Lista = Awaited<ReturnType<typeof listarAvisosAcao>>
type Aviso = Extract<Lista, { ok: true }>['dados']['itens'][number]

const SESSAO_ACABOU = new Set(['nao_autenticado', 'sessao_encerrada'])

const ICONE: Readonly<Record<string, NomeDoIcone>> = {
  nota: 'recibo',
  ok: 'check',
  alerta: 'alerta',
  brinde: 'presente',
  conta: 'info',
}

function iconeDoTipo(tipo: string): NomeDoIcone {
  const nome: string = Object.hasOwn(ICONE_DO_AVISO, tipo)
    ? ICONE_DO_AVISO[tipo as keyof typeof ICONE_DO_AVISO]
    : 'conta'
  return ICONE[nome] ?? 'info'
}

/**
 * Um aviso da janela. O "Acompanhar entrega" do rastreio é externo, em outra aba. S-23: o "Ver mais" do aviso com cupom
 * é interno e sem prefetch (a tela assina a URL da foto e conta no limite) e fecha a janela ao navegar, porque a
 * moldura do `/app` (e o sino com ela) continua montada entre as páginas.
 */
export function ItemDoAviso({ aviso: a, aoNavegar }: { readonly aviso: Aviso; readonly aoNavegar: () => void }) {
  const icone = iconeDoTipo(a.tipo)
  return (
    <div className={cx('aviso-item', !a.lida && 'aviso-item--novo')}>
      <span className={cx('item__ico', icone === 'alerta' && 'item__ico--alerta')}>
        <Icone nome={icone} />
      </span>
      <div>
        <b>{a.titulo}</b>
        <p className={cx('peq suave')}>{a.texto}</p>
        {a.link === null ? null : (
          <p className={cx('peq')}>
            <a href={a.link} target="_blank" rel="noopener noreferrer">
              Acompanhar entrega
            </a>{' '}
            <span className={cx('mini suave')}>({new URL(a.link).hostname})</span>
          </p>
        )}
        {a.cupom === null ? null : (
          <p className={cx('peq')}>
            <Link href={caminhoDaTelaDoCupom(a.cupom)} prefetch={false} onClick={aoNavegar}>
              {rotulosDoCupomDoParticipante.ver_mais}
            </Link>
          </p>
        )}
        <p className={cx('mini suave')}>
          <time dateTime={a.em}>{tempoRelativo(a.em)}</time>
        </p>
      </div>
    </div>
  )
}

export function Sino({ naoLidas }: { readonly naoLidas: number }) {
  const router = useRouter()
  const janela = useRef<HTMLDialogElement>(null)
  const [contador, setContador] = useState(naoLidas)
  const [avisos, setAvisos] = useState<readonly Aviso[] | null>(null)
  const [cursor, setCursor] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [pendente, iniciar] = useTransition()

  function carregar(proximo: string | null): void {
    iniciar(async () => {
      const resposta = await listarAvisosAcao(proximo ?? undefined)
      if (!resposta.ok) {
        if (SESSAO_ACABOU.has(resposta.erro)) {
          router.replace('/entrar')
          return
        }
        setErro(resposta.mensagem)
        return
      }
      setErro(null)
      const itens = resposta.dados.itens
      setAvisos((atuais) => (proximo === null || atuais === null ? itens : [...atuais, ...itens]))
      setCursor(resposta.dados.proximo_cursor)
      const maior = itens.reduce((m, a) => Math.max(m, a.id), 0)
      if (proximo === null && maior > 0 && itens.some((a) => !a.lida)) {
        const marcadas = await marcarLidasAcao(maior)
        if (marcadas.ok) setContador(Math.max(0, resposta.dados.nao_lidas - marcadas.dados.marcadas))
      } else if (proximo === null) {
        setContador(resposta.dados.nao_lidas)
      }
    })
  }

  function abrir(): void {
    janela.current?.showModal()
    carregar(null)
  }

  function fechar(): void {
    janela.current?.close()
  }

  return (
    <>
      <button
        className={cx('icone-btn')}
        type="button"
        aria-label={contador > 0 ? `Avisos, ${String(contador)} não lidos` : 'Avisos'}
        aria-haspopup="dialog"
        onClick={abrir}
      >
        <Icone nome="sino" />
        {contador > 0 ? <span className={cx('contador')}>{contador > 99 ? '99+' : contador}</span> : null}
      </button>
      <dialog
        ref={janela}
        className={cx('janela janela--lateral')}
        id="avisos"
        aria-labelledby="avisos-t"
        onClick={(evento) => {
          if (evento.target === janela.current) janela.current.close()
        }}
      >
        <div className={cx('janela__topo')}>
          <h2 id="avisos-t">Avisos</h2>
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
          {erro === null ? null : (
            <div className={cx('aviso aviso--erro')} role="status">
              <Icone nome="alerta" />
              <div>{erro}</div>
            </div>
          )}
          {avisos === null ? (
            pendente ? (
              <p className={cx('peq suave')} role="status">
                Carregando…
              </p>
            ) : null
          ) : avisos.length === 0 ? (
            <div className={cx('vazio')}>
              <Icone nome="sino" />
              <p>Nenhum aviso por enquanto.</p>
            </div>
          ) : (
            <div className={cx('lista')}>
              {avisos.map((a) => (
                <ItemDoAviso key={a.id} aviso={a} aoNavegar={fechar} />
              ))}
            </div>
          )}
          {cursor === null ? null : (
            <button
              className={cx('botao botao--contorno')}
              type="button"
              disabled={pendente}
              onClick={() => {
                carregar(cursor)
              }}
            >
              Carregar mais
            </button>
          )}
        </div>
      </dialog>
    </>
  )
}
