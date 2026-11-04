'use client'

import { useRouter } from 'next/navigation'
import { useRef, useState, useTransition } from 'react'
import { Alerta } from '@/components/ui/Alerta'
import { Botao } from '@/components/ui/Botao'
import { Carregando } from '@/components/ui/Carregando'
import { classes } from '@/components/ui/classes'
import { listarAvisosAcao, marcarLidasAcao } from '@/lib/acoes/avisos'
import { formatarDataHora } from '@/lib/cupom/formatos'
import { ICONE_DO_AVISO, preencher, rotulosDoParticipante as r } from '@/lib/mensagens'
import { Icone } from './Icone.tsx'
import type { NomeDoIcone } from './Icone.tsx'
import estilos from './app.module.css'

/**
 * Sino (A2, A3): o contador vem do `conta.resumo` do layout; ao abrir, a janela lateral busca `avisos listar`, mostra
 * os avisos (o texto foi gravado pelo banco) e marca como lidos só até o maior id mostrado. Erro de sessão → `/entrar`.
 */

type Lista = Awaited<ReturnType<typeof listarAvisosAcao>>
type Aviso = Extract<Lista, { ok: true }>['dados']['itens'][number]

const SESSAO_ACABOU = new Set(['nao_autenticado', 'sessao_encerrada'])

function iconeDoTipo(tipo: string): NomeDoIcone {
  const nome: string = Object.hasOwn(ICONE_DO_AVISO, tipo)
    ? ICONE_DO_AVISO[tipo as keyof typeof ICONE_DO_AVISO]
    : 'conta'
  if (nome === 'ok' || nome === 'alerta' || nome === 'nota' || nome === 'brinde') return nome
  return 'conta'
}

export function Sino({ naoLidas }: { readonly naoLidas: number }) {
  const router = useRouter()
  const janela = useRef<HTMLDialogElement>(null)
  const [contador, setContador] = useState(naoLidas)
  const [avisos, setAvisos] = useState<readonly Aviso[] | null>(null)
  const [cursor, setCursor] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [pendente, iniciar] = useTransition()

  function tratarFalha(falha: Extract<Lista, { ok: false }>): void {
    if (SESSAO_ACABOU.has(falha.erro)) {
      router.replace('/entrar')
      return
    }
    setErro(falha.mensagem)
  }

  function carregar(proximo: string | null): void {
    iniciar(async () => {
      const resposta = await listarAvisosAcao(proximo ?? undefined)
      if (!resposta.ok) {
        tratarFalha(resposta)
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

  return (
    <>
      <button
        type="button"
        className={estilos.iconeBotao}
        aria-label={preencher(r.avisos_rotulo, { n: contador })}
        aria-haspopup="dialog"
        onClick={abrir}
      >
        <Icone nome="sino" />
        {contador > 0 ? (
          <span className={estilos.contador} aria-hidden="true">
            {contador > 99 ? '99+' : contador}
          </span>
        ) : null}
      </button>
      <dialog
        ref={janela}
        className={classes(estilos.janela, estilos.janelaLateral)}
        aria-labelledby="sino-titulo"
        onClick={(evento) => {
          // Clique no fundo (fora do conteúdo) fecha.
          if (evento.target === janela.current) janela.current.close()
        }}
      >
        <div className={estilos.janelaTopo}>
          <h2 id="sino-titulo">{r.avisos}</h2>
          <button
            type="button"
            className={estilos.fechar}
            aria-label={r.fechar}
            onClick={() => {
              janela.current?.close()
            }}
          >
            ×
          </button>
        </div>
        <div className={estilos.janelaCorpo}>
          {erro === null ? null : <Alerta tipo="erro">{erro}</Alerta>}
          {avisos === null ? (
            pendente ? (
              <Carregando visivel />
            ) : null
          ) : avisos.length === 0 ? (
            <div className={estilos.vazio}>
              <Icone nome="sino" />
              <p>{r.avisos_vazio}</p>
            </div>
          ) : (
            <ul className={estilos.lista}>
              {avisos.map((a) => (
                <li key={a.id} className={classes(estilos.aviso, !a.lida && estilos.avisoNovo)}>
                  <span
                    className={classes(estilos.itemIcone, iconeDoTipo(a.tipo) === 'alerta' && estilos.itemIconeAlerta)}
                  >
                    <Icone nome={iconeDoTipo(a.tipo)} />
                  </span>
                  <div>
                    <b>{a.titulo}</b>
                    <p className={classes(estilos.peq, estilos.suave)}>{a.texto}</p>
                    <p className={classes(estilos.mini, estilos.suave)}>
                      <time dateTime={a.em}>{formatarDataHora(a.em)}</time>
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {cursor === null ? null : (
            <Botao
              variante="contorno"
              carregando={pendente}
              onClick={() => {
                carregar(cursor)
              }}
            >
              {r.avisos_mais}
            </Botao>
          )}
        </div>
      </dialog>
    </>
  )
}
