import { redirect } from 'next/navigation'
import type { ReactNode } from 'react'
import { ProvedorDeAvisos } from '@/components/painel/Avisos'
import { MenuPainel } from '@/components/painel/MenuPainel'
import estilos from '@/components/painel/painel.module.css'
import { BotaoSair, FimDaSessao } from '@/components/painel/SessaoDaEquipe'
import { Alerta } from '@/components/ui/Alerta'
import { lerEu, lerFila } from '@/lib/dados/equipe'
import { itensDoMenu } from '@/lib/equipe/telas'
import { rotulosDoPainel } from '@/lib/mensagens'

/**
 * Moldura do painel (Q6): `equipe.eu` ∥ `moderacao.fila`, dinâmica, com a sessão do cookie `HttpOnly` da **equipe**.
 * Sem sessão completa (senha + TOTP, até 8 h), `/admin/entrar`. O menu tem **só** as telas que o servidor mandou;
 * quem barra cada leitura e cada ação é o serviço (página fora das telas responde `sem_permissao`).
 */
const PAPEIS: Readonly<Record<string, string>> = {
  auditor: 'Auditoria',
  logistica: 'Logística',
  gestao: 'Gestão',
  leitura: 'Leitura',
}

export default async function LayoutDoPainel({ children }: { readonly children: ReactNode }) {
  // A fila só conta para quem tem a moderação; para os outros, o serviço recusa antes de registrar acesso.
  const [eu, fila] = await Promise.all([lerEu(), lerFila()])

  if (!eu.ok) {
    return (
      <main id="conteudo" className={estilos.acesso}>
        <div className={estilos.acessoCartao}>
          <Alerta tipo="erro">{eu.mensagem}</Alerta>
          <BotaoSair />
        </div>
      </main>
    )
  }

  const itens = itensDoMenu(eu.dados.telas)
  // Telas vazias: MFA pendente (sessão `aal1`) ou convite ainda não ativado.
  if (eu.dados.telas.length === 0) redirect('/admin/entrar')

  const papel = eu.dados.papeis[0]
  const pe = (
    <>
      <p className={estilos.pessoa}>
        <b>{eu.dados.nome === '' ? rotulosDoPainel.sem_nome : eu.dados.nome}</b>
        <small>
          {papel === undefined ? '' : (PAPEIS[papel] ?? papel)}
          {eu.dados.mfa_ativo ? ` · ${rotulosDoPainel.mfa_ativo}` : ''}
        </small>
      </p>
      <FimDaSessao expiraEm={eu.dados.sessao_expira_em} />
      <BotaoSair />
    </>
  )

  return (
    <ProvedorDeAvisos>
      <MenuPainel
        itens={itens}
        contadorDaFila={fila.ok && eu.dados.telas.includes('moderacao') ? fila.dados.total : null}
        pe={pe}
      >
        {children}
      </MenuPainel>
    </ProvedorDeAvisos>
  )
}
