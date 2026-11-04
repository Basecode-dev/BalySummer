import type { Metadata } from 'next'
import { Estoque } from '@/components/painel/Estoque'
import estilos from '@/components/painel/painel.module.css'
import { Alerta } from '@/components/ui/Alerta'
import { lerEstoque, lerEu } from '@/lib/dados/equipe'
import { podeAjustar, podeRepor } from '@/lib/equipe/papeis'
import { rotulosDoEstoque } from '@/lib/mensagens'

export const metadata: Metadata = { title: 'Estoque' }

/** T1, T2, G8: o estoque dos prêmios, inclusive os inativos (auditor, logística e gestão). */
export default async function PaginaDoEstoque() {
  const [eu, estoque] = await Promise.all([lerEu(), lerEstoque()])
  const papeis = eu.ok ? eu.dados.papeis : []
  return (
    <>
      <div className={estilos.cabeca}>
        <div>
          <span className={estilos.rotulo}>{rotulosDoEstoque.rotulo}</span>
          <h1>{rotulosDoEstoque.titulo}</h1>
        </div>
      </div>
      <p className={estilos.suave}>{rotulosDoEstoque.explicacao}</p>
      {estoque.ok ? (
        <Estoque itens={estoque.dados} podeRepor={podeRepor(papeis)} podeAjustar={podeAjustar(papeis)} />
      ) : (
        <Alerta tipo="erro">{estoque.mensagem}</Alerta>
      )}
    </>
  )
}
