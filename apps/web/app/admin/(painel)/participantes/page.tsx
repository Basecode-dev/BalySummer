import type { Metadata } from 'next'
import { AbrirCupomPeloProtocolo } from '@/components/painel/participantes/AbrirCupomPeloProtocolo'
import { Planilha } from '@/components/painel/participantes/Planilha'
import { Aviso } from '@/components/painel/Aviso'
import { px } from '@/components/painel/colega'
import { lerParticipantes } from '@/lib/dados/equipe'
import { rotulosDaPlanilha as R } from '@/lib/mensagens'

export const metadata: Metadata = { title: 'Participantes' }

/**
 * S-24 (27/11, decisão do responsável com a Baly): a planilha de participantes do painel (auditor, auditor
 * administrador e gestão; quem não tem a tela recebe `sem_permissao` do serviço). Dinâmica (a sessão da equipe vem do
 * cookie, e o `/admin` responde `private, no-store`): nada de cache compartilhado. **Não lê a URL**: a primeira página
 * é sempre a lista inteira, e a busca e o "Carregar mais" vão pela Server Action, com o termo e o cursor no estado do
 * cliente. O atalho abre o cupom pelo protocolo.
 */
export default async function Participantes() {
  const lista = await lerParticipantes()
  return (
    <>
      <div className={px('cabeca')}>
        <div>
          <span className={px('rotulo')}>{R.rotulo}</span>
          <h1>{R.titulo}</h1>
        </div>
      </div>
      <p className={px('peq suave')}>{R.dica}</p>
      {lista.ok ? (
        <Planilha inicial={lista.dados}>
          <AbrirCupomPeloProtocolo />
        </Planilha>
      ) : (
        <>
          <Aviso tipo="erro">{lista.mensagem}</Aviso>
          <AbrirCupomPeloProtocolo />
        </>
      )}
      <p className={px('mini suave')}>{R.so_mascarado}</p>
    </>
  )
}
