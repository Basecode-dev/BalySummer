import type { Metadata } from 'next'
import { estoquePorItem } from '@baly/core/resgate/estoquePorItem'
import { Aviso } from '@/components/painel/Aviso'
import { px } from '@/components/painel/colega'
import { Estoque } from '@/components/painel/Estoque'
import { EstoquePorItem } from '@/components/painel/graficos/EstoquePorItem'
import { ModelosDeIoio } from '@/components/painel/ModelosDeIoio'
import { lerEstoque, lerEu, lerModelos, lerPecas, lerRitmo } from '@/lib/dados/equipe'
import { podeAjustar, podeRepor } from '@/lib/equipe/papeis'

export const metadata: Metadata = { title: 'Estoque' }

/**
 * T1, T2, G8, portada 1:1 do `admin-estoque.html` do colega: o estoque dos prêmios, inclusive os inativos (auditor,
 * logística e gestão). Os botões seguem o papel do `equipe.eu`; quem barra é o serviço. S-15: o fardo, peça comum às
 * faixas de 45, 75 e 200, numa linha própria no topo da tabela (antes do `aplicar` da fardo_comum, só um aviso).
 * S-28: embaixo de tudo, a seção "Estoque por item" (para apresentar), com as mesmas leituras e o ritmo das
 * concessões; sem o ritmo (antes do `aplicar` da estoque_por_item), o "Dura" fica com traço.
 */
export default async function PaginaDoEstoque() {
  const [eu, estoque, modelos, pecas, ritmo] = await Promise.all([
    lerEu(),
    lerEstoque(),
    lerModelos(),
    lerPecas(),
    lerRitmo(),
  ])
  const papeis = eu.ok ? eu.dados.papeis : []
  return (
    <>
      <div className={px('cabeca')}>
        <div>
          <span className={px('rotulo')}>Recompensas</span>
          <h1>Estoque</h1>
        </div>
        <div className={px('linha')} />
      </div>
      <Aviso>
        Pelo regulamento, o direito à recompensa não depende de estoque (item 2.5). Mantenha o estoque acima da demanda
        das faixas; se faltar, a recompensa é substituída por produtos Baly ou outra recompensa de valor equivalente,
        com aviso ao participante (item 9.5).
      </Aviso>
      {pecas.ok ? null : <Aviso tipo="erro">{pecas.mensagem}</Aviso>}
      {estoque.ok ? (
        <Estoque
          itens={estoque.dados}
          pecas={pecas.ok ? pecas.dados : []}
          podeRepor={podeRepor(papeis)}
          podeAjustar={podeAjustar(papeis)}
        />
      ) : (
        <Aviso tipo="erro">{estoque.mensagem}</Aviso>
      )}
      {modelos.ok ? (
        <ModelosDeIoio dados={modelos.dados} podeRepor={podeRepor(papeis)} podeAjustar={podeAjustar(papeis)} />
      ) : (
        <Aviso tipo="erro">{modelos.mensagem}</Aviso>
      )}
      <p className={px('mini suave')}>
        Repor: logística e gestão. Ajustar o total: auditor e gestão, e gera alerta para a gestão. Criar e remover
        modelos de ioiô: logística, auditor e gestão. O fardo de Baly Limão tem estoque próprio, comum às faixas que o
        levam: cada brinde dessas faixas reserva 1 fardo, e os números da faixa são os da outra peça.
      </p>
      {estoque.ok ? (
        <EstoquePorItem
          dados={estoquePorItem({
            faixas: estoque.dados,
            pecas: pecas.ok ? pecas.dados : [],
            modelos: modelos.ok ? modelos.dados : null,
            ritmo: ritmo.ok ? ritmo.dados : null,
          })}
          atualizadoEm={new Date().toISOString()}
        />
      ) : null}
    </>
  )
}
