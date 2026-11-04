import type { Metadata } from 'next'
import { Premios } from '@/components/painel/Premios'
import estilos from '@/components/painel/painel.module.css'
import { Alerta } from '@/components/ui/Alerta'
import { lerEstoque, lerEu } from '@/lib/dados/equipe'
import { podeEditarFaixas } from '@/lib/equipe/papeis'
import { rotulosDosPremios } from '@/lib/mensagens'

export const metadata: Metadata = { title: 'Prêmios' }

/**
 * G4 a G7 e G9: os prêmios da campanha (as faixas do regulamento). Quem tem a tela vê a lista; criar, ativar,
 * desativar, editar e apagar faixa, **só o administrador** (`eu.adm`), e o serviço também recusa aos demais.
 */
export default async function PaginaDosPremios() {
  const [eu, estoque] = await Promise.all([lerEu(), lerEstoque()])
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
        <Premios itens={estoque.dados} podeEditar={podeEditarFaixas(eu.ok ? eu.dados : null)} />
      ) : (
        <Alerta tipo="erro">{estoque.mensagem}</Alerta>
      )}
    </>
  )
}
