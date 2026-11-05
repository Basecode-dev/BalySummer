import type { Metadata } from 'next'
import { CanalAtendimento } from '@/components/painel/CanalAtendimento'
import estilos from '@/components/painel/painel.module.css'
import { Alerta } from '@/components/ui/Alerta'
import { lerEu } from '@/lib/dados/equipe'
import { rotulosDoAtendimento } from '@/lib/mensagens'
import { publico } from '@/lib/servicos'

export const metadata: Metadata = { title: 'Canal de atendimento' }

/**
 * Canal de atendimento (brindes_especificacao): o `suporte_url` que o site mostra no rodapé e o app na área do
 * participante. Só o administrador (`eu.adm`) altera; o valor atual vem da mesma leitura pública do site (`regras`).
 * Para os outros, a tela só mostra o aviso (o serviço também recusa: esconder não é controle de acesso).
 */
export default async function PaginaDoAtendimento() {
  const { chamar, leituras } = publico()
  const [eu, regras] = await Promise.all([lerEu(), chamar(leituras.regras, {})])
  const adm = eu.ok && eu.dados.adm
  return (
    <>
      <div className={estilos.cabeca}>
        <div>
          <span className={estilos.rotulo}>{rotulosDoAtendimento.rotulo}</span>
          <h1>{rotulosDoAtendimento.titulo}</h1>
        </div>
      </div>
      <p className={estilos.suave}>{rotulosDoAtendimento.explicacao}</p>
      {!regras.ok ? (
        <Alerta tipo="erro">{regras.mensagem}</Alerta>
      ) : adm ? (
        <CanalAtendimento atual={regras.dados.suporte_url} />
      ) : (
        <>
          <p>
            <b>{rotulosDoAtendimento.atual}:</b> {regras.dados.suporte_url ?? rotulosDoAtendimento.nenhum}
          </p>
          <Alerta>{rotulosDoAtendimento.so_administrador}</Alerta>
        </>
      )}
    </>
  )
}
