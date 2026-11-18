import type { CSSProperties } from 'react'
import type { Metadata } from 'next'
import { connection } from 'next/server'
import { Abas } from '@/components/app/Abas'
import { cx } from '@/components/app/colega'
import { Icone } from '@/components/app/Icone'
import { ListaDeNotas } from '@/components/app/ListaDeNotas'
import { ListaDeBrindes } from '@/components/premios/ListaDeBrindes'
import { lerBrindes, lerCartela, lerHistoricoCupons, lerResumo } from '@/lib/dados/participante'

export const metadata: Metadata = { title: 'Histórico' }

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

function Erro({ texto }: { readonly texto: string }) {
  return (
    <div className={cx('aviso aviso--erro')} role="status">
      <Icone nome="alerta" />
      <div>{texto}</div>
    </div>
  )
}

/**
 * Histórico (H1 a H4), portado 1:1 do `app-historico.html` do colega: a aba "Cupons" (`historico cupons`, com
 * "Carregar mais") e a aba "Recompensas" (`historico resgates`: os brindes por faixa, com a linha do tempo). Os totais
 * das abas vêm do `conta.resumo` (o mesmo do layout). `#recompensas` no endereço abre a segunda aba. S-12: o texto do
 * que o auditor pediu para corrigir (brinde devolvido) vem da `cartela`, lida em paralelo (o histórico não o traz);
 * sem ela, o brinde aparece só como aguardando.
 */
export default async function Historico() {
  await connection()
  const [resumo, historico, brindes, cartela] = await Promise.all([
    lerResumo(),
    lerHistoricoCupons(),
    lerBrindes(),
    lerCartela(),
  ])
  const correcoes = new Map(
    (cartela.ok ? cartela.dados.faixas : []).flatMap((f) =>
      f.brinde?.correcao === null || f.brinde?.correcao === undefined ? [] : [[f.brinde.protocolo, f.brinde.correcao]],
    ),
  )
  const totalCupons = resumo.ok ? resumo.dados.total_cupons : historico.ok ? historico.dados.itens.length : 0
  const totalBrindes = brindes.ok ? brindes.dados.itens.length : resumo.ok ? resumo.dados.total_resgates : 0

  return (
    <>
      <div className={cx('cabeca')}>
        <div>
          <span className={cx('rotulo')}>Histórico</span>
          <h1>Cupons e recompensas</h1>
        </div>
      </div>
      <Abas
        classeDoEscopo={cx('pilha')}
        estiloDoEscopo={g('18px')}
        classes={{ lista: cx('abas-sec'), painel: cx('pilha') }}
        estiloDoPainel={g('12px')}
        abas={[
          {
            nome: 'cupons',
            rotulo: `Cupons (${String(totalCupons)})`,
            conteudo: historico.ok ? (
              <ListaDeNotas iniciais={historico.dados.itens} cursorInicial={historico.dados.proximo_cursor} />
            ) : (
              <Erro texto={historico.mensagem} />
            ),
          },
          {
            nome: 'recompensas',
            rotulo: `Recompensas (${String(totalBrindes)})`,
            conteudo: brindes.ok ? (
              <ListaDeBrindes
                brindes={brindes.dados.itens.map((b) => ({ ...b, correcao: correcoes.get(b.protocolo) ?? null }))}
              />
            ) : (
              <Erro texto={brindes.mensagem} />
            ),
          },
        ]}
      />
    </>
  )
}
