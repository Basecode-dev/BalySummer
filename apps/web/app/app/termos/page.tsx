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
 * 02/11/2026); as do item 3 eram as de exemplo do mockup (P-259). S-12 (17/11): "O que mudou" resume as mudanças da
 * vs3 (validação sem prazo, concessão automática e entrega pelos Correios), no lugar dos "10 dias úteis" da vs2, e sai
 * o "Os demais itens não mudaram" (a vs3 muda também trechos dos itens 2, 5, 11 e 12). A página só aparece com um
 * novo aceite (`versao_regulamento`), que a vs3 não pede.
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
            Itens 4 e 7 (Validação):{' '}
            <span className={cx('mudou')}>
              os documentos fiscais cadastrados no período podem ser validados depois, sem prazo fixo
            </span>
            .
          </p>
          <p>
            Item 8 (Brindes):{' '}
            <span className={cx('mudou')}>concessão automática a cada faixa atingida, sem solicitação de resgate</span>.
          </p>
          <p>
            Item 9 (Entrega):{' '}
            <span className={cx('mudou')}>
              postagem em até 30 dias corridos da confirmação da faixa, só pelos Correios (PAC), com até 3 tentativas de
              entrega
            </span>
            .
          </p>
          <p className={cx('suave mini')}>
            O texto completo está no <a href="/regulamento">regulamento</a>.
          </p>
        </div>
        <AceiteTermos />
      </section>
    </>
  )
}
