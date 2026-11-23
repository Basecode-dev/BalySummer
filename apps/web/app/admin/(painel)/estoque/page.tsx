import type { Metadata } from 'next'
import { Aviso } from '@/components/painel/Aviso'
import { px } from '@/components/painel/colega'
import { Estoque } from '@/components/painel/Estoque'
import { ModelosDeIoio } from '@/components/painel/ModelosDeIoio'
import { lerEstoque, lerEu, lerModelos } from '@/lib/dados/equipe'
import { podeAjustar, podeRepor } from '@/lib/equipe/papeis'

export const metadata: Metadata = { title: 'Estoque' }

/**
 * T1, T2, G8, portada 1:1 do `admin-estoque.html` do colega: o estoque dos prêmios, inclusive os inativos (auditor,
 * logística e gestão). Os botões seguem o papel do `equipe.eu`; quem barra é o serviço.
 */
export default async function PaginaDoEstoque() {
  const [eu, estoque, modelos] = await Promise.all([lerEu(), lerEstoque(), lerModelos()])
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
      {estoque.ok ? (
        <Estoque itens={estoque.dados} podeRepor={podeRepor(papeis)} podeAjustar={podeAjustar(papeis)} />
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
        modelos de ioiô: logística, auditor e gestão.
      </p>
    </>
  )
}
