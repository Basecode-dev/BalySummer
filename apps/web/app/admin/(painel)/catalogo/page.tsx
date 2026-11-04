import type { Metadata } from 'next'
import { Premios } from '@/components/painel/Premios'
import estilos from '@/components/painel/painel.module.css'
import { Alerta } from '@/components/ui/Alerta'
import { lerEstoque, lerEu } from '@/lib/dados/equipe'
import { podeEditarPremios } from '@/lib/equipe/papeis'
import { rotulosDosPremios } from '@/lib/mensagens'

export const metadata: Metadata = { title: 'Prêmios' }

/** G4 a G7 e G9: os prêmios da campanha (as faixas do regulamento), editados por todo auditor e pela gestão. */
export default async function PaginaDosPremios() {
  const [eu, estoque] = await Promise.all([lerEu(), lerEstoque()])
  const papeis = eu.ok ? eu.dados.papeis : []
  return (
    <>
      <div className={estilos.cabeca}>
        <div>
          <span className={estilos.rotulo}>{rotulosDosPremios.rotulo}</span>
          <h1>{rotulosDosPremios.titulo}</h1>
        </div>
      </div>
      <p className={estilos.suave}>{rotulosDosPremios.explicacao}</p>
      <Alerta>{rotulosDosPremios.aviso_auditoria}</Alerta>
      {estoque.ok ? (
        <Premios itens={estoque.dados} podeEditar={podeEditarPremios(papeis)} />
      ) : (
        <Alerta tipo="erro">{estoque.mensagem}</Alerta>
      )}
    </>
  )
}
