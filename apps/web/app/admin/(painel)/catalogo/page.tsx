import type { CSSProperties } from 'react'
import type { Metadata } from 'next'
import { Abas } from '@/components/app/Abas'
import { Aviso } from '@/components/painel/Aviso'
import { px } from '@/components/painel/colega'
import { Premios } from '@/components/painel/Premios'
import { Produtos } from '@/components/painel/Produtos'
import { lerEstoque, lerEu, lerProdutosDaEquipe } from '@/lib/dados/equipe'
import { podeEditarFaixas } from '@/lib/equipe/papeis'
import { origemDoSupabase } from '@/lib/servicos'

export const metadata: Metadata = { title: 'Produtos e prêmios' }

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

/**
 * G1 a G7 e G9, portada 1:1 do `admin-catalogo.html` do colega, com as duas abas dele: "Produtos participantes"
 * (`produtos listar --equipe`: pontos, ativo e a última mudança; auditor e gestão) e "Faixas e recompensas" (os
 * prêmios = as faixas do regulamento; criar, ativar, desativar, editar e apagar, a descrição e a foto do brinde,
 * **só o administrador** `eu.adm`, e o serviço também recusa aos demais). A origem do Supabase (a mesma da CSP da
 * borda) vai ao cliente só para o PUT da foto. `#premios` no endereço abre a segunda aba.
 */
export default async function ProdutosEPremios() {
  const [eu, estoque, produtos] = await Promise.all([lerEu(), lerEstoque(), lerProdutosDaEquipe()])
  return (
    <>
      <div className={px('cabeca')}>
        <div>
          <span className={px('rotulo')}>Catálogo</span>
          <h1>Produtos e prêmios</h1>
        </div>
        <div className={px('linha')} />
      </div>
      <Aviso>Toda mudança fica registrada na auditoria e gera alerta para a gestão.</Aviso>
      <Abas
        classeDoEscopo={px('pilha')}
        estiloDoEscopo={g('16px')}
        classes={{ lista: px('abas-sec'), painel: px('pilha') }}
        estiloDoPainel={g('12px')}
        abas={[
          {
            nome: 'produtos',
            rotulo: 'Produtos participantes',
            conteudo: produtos.ok ? (
              <Produtos itens={produtos.dados} />
            ) : (
              <Aviso tipo="erro">{produtos.mensagem}</Aviso>
            ),
          },
          {
            nome: 'premios',
            rotulo: 'Faixas e recompensas',
            conteudo: estoque.ok ? (
              <Premios
                itens={estoque.dados}
                podeEditar={podeEditarFaixas(eu.ok ? eu.dados : null)}
                origemSupabase={origemDoSupabase()}
              />
            ) : (
              <Aviso tipo="erro">{estoque.mensagem}</Aviso>
            ),
          },
        ]}
      />
    </>
  )
}
