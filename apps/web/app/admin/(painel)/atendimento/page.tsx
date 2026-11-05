import type { CSSProperties } from 'react'
import type { Metadata } from 'next'
import { Aviso } from '@/components/painel/Aviso'
import { CanalAtendimento } from '@/components/painel/CanalAtendimento'
import { px } from '@/components/painel/colega'
import { lerEu } from '@/lib/dados/equipe'
import { rotulosDoAtendimento } from '@/lib/mensagens'
import { publico } from '@/lib/servicos'

export const metadata: Metadata = { title: 'Canal de atendimento' }

/**
 * Canal de atendimento (brindes_especificacao): o `suporte_url` que o site mostra no rodapé e o app na área do
 * participante. Só o administrador (`eu.adm`) altera; o valor atual vem da mesma leitura pública do site (`regras`).
 * Para os outros, a tela só mostra o aviso (o serviço também recusa: esconder não é controle de acesso). O mockup do
 * colega não tem esta tela: ela usa o desenho das telas de gestão dele.
 */
export default async function PaginaDoAtendimento() {
  const { chamar, leituras } = publico()
  const [eu, regras] = await Promise.all([lerEu(), chamar(leituras.regras, {})])
  const adm = eu.ok && eu.dados.adm
  return (
    <>
      <div className={px('cabeca')}>
        <div>
          <span className={px('rotulo')}>{rotulosDoAtendimento.rotulo}</span>
          <h1>{rotulosDoAtendimento.titulo}</h1>
        </div>
        <div className={px('linha')} />
      </div>
      <Aviso>{rotulosDoAtendimento.explicacao}</Aviso>
      {!regras.ok ? (
        <Aviso tipo="erro">{regras.mensagem}</Aviso>
      ) : adm ? (
        <CanalAtendimento atual={regras.dados.suporte_url} />
      ) : (
        <section className={px('cartao pilha')} style={{ '--g': '14px' } as CSSProperties}>
          <dl className={px('dados')}>
            <dt>{rotulosDoAtendimento.atual}</dt>
            <dd>{regras.dados.suporte_url ?? rotulosDoAtendimento.nenhum}</dd>
          </dl>
          <p className={px('mini suave')}>{rotulosDoAtendimento.so_administrador}</p>
        </section>
      )}
    </>
  )
}
