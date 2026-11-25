'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import type { CSSProperties } from 'react'
import type { ItemHistoricoCupom } from '@baly/core/leituras/esquemas'
import { maisCuponsAcao } from '@/lib/acoes/cupom'
import { ehErroDeSessao } from '@/lib/cupom/erros'
import { cx } from './colega.ts'
import { diaMesAno, diaRelativo } from './datas.ts'
import { Icone } from './Icone.tsx'

/**
 * A aba "Cupons" do `app-historico.html` do colega (H2, H3): cada cupom com a loja (ou o CNPJ), o estado, a compra
 * (mês/ano: a chave só traz isso), quando foi enviado, os itens e o protocolo. Recusado aparece só como "Reprovado",
 * **sem o motivo** (10/11, pedido da Baly: o auditor só recusa); "Enviar nova foto" só nos cupons antigos cujo motivo
 * permitia (o reenvio vai pelo **protocolo**, nunca pela chave). "Carregar mais" pelo cursor. S-14: o cupom devolvido
 * pela equipe mostra o motivo e "Corrigir cupom" até o fim do cadastro.
 */

export type NotaDaLista = ItemHistoricoCupom

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

function estado(nota: NotaDaLista): { readonly rotulo: string; readonly classe: string } {
  switch (nota.status) {
    case 'em_analise':
      return { rotulo: 'Em análise', classe: 'status--analise' }
    case 'aprovado':
      return nota.corrigido
        ? { rotulo: 'Validado com ajuste', classe: 'status--ok' }
        : { rotulo: 'Validado', classe: 'status--ok' }
    case 'reprovado':
      return { rotulo: 'Recusado', classe: 'status--erro' }
    case 'estornado':
      return { rotulo: 'Estornado', classe: 'status--erro' }
    case 'devolvido':
      return { rotulo: 'Devolvido para correção', classe: 'status--alerta' }
  }
}

function itens(nota: NotaDaLista): string {
  const total = `${String(nota.qtd_total)} ${nota.qtd_total === 1 ? 'item' : 'itens'}`
  if (!nota.corrigido) return total
  const aprovados = nota.itens.reduce((soma, i) => soma + (i.qtd_aprovada ?? i.qtd), 0)
  return `${total} (${String(aprovados)} participantes)`
}

function Nota({ nota }: { readonly nota: NotaDaLista }) {
  const e = estado(nota)
  const zerado = nota.status === 'reprovado' || nota.status === 'estornado' || nota.status === 'devolvido'
  return (
    <article className={cx('cartao pilha')} style={g('8px')}>
      <div className={cx('linha entre')}>
        <b>
          {nota.loja ?? `CNPJ ${nota.cnpj}`} · {nota.uf}
        </b>
        <span className={cx('status', e.classe)}>{e.rotulo}</span>
      </div>
      <p className={cx('peq suave')}>
        Compra {nota.emissao} · enviado {diaRelativo(nota.enviado_em)} · {itens(nota)} ·{' '}
        <span className={cx('mono')}>{nota.protocolo}</span>
      </p>
      <span className={cx('pts', nota.status === 'aprovado' && 'pts--mais')}>
        {zerado ? '0' : `+${String(nota.pontos)}`} pts
      </span>
      {nota.status === 'reprovado' && nota.pode_reenviar ? (
        <div className={cx('aviso aviso--erro')}>
          <Icone nome="alerta" />
          <div className={cx('pilha')} style={g('8px')}>
            <div className={cx('linha')} style={g('8px')}>
              <Link className={cx('botao botao--peq')} href={`/app/cupom/reenviar/${nota.protocolo}`} prefetch={false}>
                Enviar nova foto
              </Link>
            </div>
          </div>
        </div>
      ) : null}
      {nota.status === 'devolvido' && nota.devolucao !== null ? (
        <div className={cx('aviso aviso--alerta')}>
          <Icone nome="alerta" />
          <div className={cx('pilha')} style={g('8px')}>
            <p>A equipe devolveu este cupom para você corrigir. {nota.devolucao.texto}</p>
            {nota.pode_corrigir ? (
              <>
                <p className={cx('peq suave')}>Corrija até {diaMesAno(nota.devolucao.ate)}.</p>
                <div className={cx('linha')} style={g('8px')}>
                  <Link
                    className={cx('botao botao--peq')}
                    href={`/app/cupom/corrigir/${nota.protocolo}`}
                    prefetch={false}
                  >
                    Corrigir cupom
                  </Link>
                </div>
              </>
            ) : (
              <p className={cx('peq suave')}>O prazo para corrigir terminou com o fim do cadastro.</p>
            )}
          </div>
        </div>
      ) : null}
    </article>
  )
}

export function ListaDeNotas({
  iniciais,
  cursorInicial,
}: {
  readonly iniciais: readonly NotaDaLista[]
  readonly cursorInicial: string | null
}) {
  const router = useRouter()
  const [notas, setNotas] = useState(iniciais)
  const [cursor, setCursor] = useState(cursorInicial)
  const [erro, setErro] = useState<string | null>(null)
  const [pendente, iniciar] = useTransition()

  if (notas.length === 0) {
    return (
      <div className={cx('cartao vazio')}>
        <Icone nome="recibo" />
        <p>Nenhum cupom ainda.</p>
        <Link className={cx('botao')} href="/app/cupom">
          Cadastrar cupom
        </Link>
      </div>
    )
  }

  return (
    <div className={cx('pilha')} style={g('12px')}>
      {notas.map((n) => (
        <Nota key={n.id} nota={n} />
      ))}
      {erro === null ? null : (
        <div className={cx('aviso aviso--erro')} role="status">
          <Icone nome="alerta" />
          <div>{erro}</div>
        </div>
      )}
      {cursor === null ? null : (
        <button
          className={cx('botao botao--contorno')}
          type="button"
          style={{ justifySelf: 'center' }}
          disabled={pendente}
          onClick={() => {
            iniciar(async () => {
              const r = await maisCuponsAcao(cursor)
              if (!r.ok) {
                if (ehErroDeSessao(r.erro)) {
                  router.replace('/entrar')
                  return
                }
                setErro(r.mensagem)
                return
              }
              setErro(null)
              setNotas((atuais) => [...atuais, ...r.dados.itens])
              setCursor(r.dados.proximo_cursor)
            })
          }}
        >
          Carregar mais
        </button>
      )}
    </div>
  )
}
