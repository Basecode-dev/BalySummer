import type { CSSProperties } from 'react'
import type { Metadata } from 'next'
import { connection } from 'next/server'
import { AceiteTermos } from '@/components/app/AceiteTermos'
import { cx } from '@/components/app/colega'
import { dataDoDia } from '@/components/app/datas'
import { lerDatasDaCampanha, lerRegras } from '@/lib/dados/participante'

export const metadata: Metadata = { title: 'Atualização do regulamento' }

/**
 * Atualização do regulamento (F5), portada 1:1 do `app-termos.html` do colega, com o texto dele (decisão do
 * responsável). A versão do regulamento e as datas da campanha vêm do `regras` (uma data `AAAA-MM-DD` aparece como
 * 02/11/2026); as do item 3 eram as de exemplo do mockup (P-259).
 */
export default async function Termos() {
  await connection()
  const [regras, datas] = await Promise.all([lerRegras(), lerDatasDaCampanha()])
  const versao = regras.ok ? dataDoDia(regras.dados.termos.regulamento) : null
  return (
    <>
      <div className={cx('cabeca')}>
        <div>
          <span className={cx('rotulo')}>Atualização</span>
          <h1>Atualizamos o regulamento</h1>
        </div>
        {versao === null ? null : <span className={cx('peq suave')}>Nova versão · {versao}</span>}
      </div>
      <section
        className={cx('cartao cartao--grande pilha')}
        style={{ '--g': '18px', maxWidth: '760px' } as CSSProperties}
      >
        <p>
          Leia o que mudou e aceite a nova versão para continuar cadastrando cupons. Seus pontos e recompensas já
          conquistados continuam garantidos.
        </p>
        <div className={cx('texto-doc')} tabIndex={0} aria-label="Resumo das mudanças">
          <h3>O que mudou</h3>
          <p>
            Item 3 (Período):{' '}
            <span className={cx('mudou')}>
              compras e cadastros de {datas.inicio} a {datas.fim}, até as 23h59 (horário de Brasília)
            </span>
            .
          </p>
          <p>
            Item 7 (Validação):{' '}
            <span className={cx('mudou')}>a análise dos documentos fiscais leva até 5 dias úteis</span>.
          </p>
          <p>
            Item 13 (Dados pessoais):{' '}
            <span className={cx('mudou')}>inclusão do e-mail sac@baly.com.br para pedidos sobre seus dados</span>.
          </p>
          <p className={cx('suave mini')}>
            Os demais itens não mudaram. O texto completo está no <a href="/regulamento">regulamento</a>.
          </p>
        </div>
        <AceiteTermos />
      </section>
    </>
  )
}
