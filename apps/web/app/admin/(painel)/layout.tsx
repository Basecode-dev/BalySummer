import { redirect } from 'next/navigation'
import type { ReactNode } from 'react'
import { px } from '@/components/painel/colega'
import { Icone } from '@/components/app/Icone'
import { MenuPainel } from '@/components/painel/MenuPainel'
import { BotaoSair, FimDaSessao } from '@/components/painel/SessaoDaEquipe'
import { lerEu, lerFila, lerPainel, lerPedidosLgpd } from '@/lib/dados/equipe'
import { contadoresDoMenu, itensDoMenu } from '@/lib/equipe/telas'
import { rotulosDoPainel } from '@/lib/mensagens'

/**
 * Moldura do painel (Q6), portada 1:1 do `admin.html` do colega: `equipe.eu` ∥ `moderacao.fila` ∥ `admin painel`,
 * dinâmica, com a sessão do cookie `HttpOnly` da **equipe**. Sem sessão completa (senha + TOTP, até 8 h),
 * `/admin/entrar`. O menu tem **só** as telas que o servidor mandou; quem barra cada leitura e cada ação é o serviço
 * (página fora das telas responde `sem_permissao`). Contadores: a fila (auditor); entregas com endereço confirmado e
 * alertas não vistos (o painel da gestão, para quem o lê); pedidos LGPD pendentes e exclusões com o acesso ainda não
 * encerrado (S-10, gestão).
 */
const PAPEIS: Readonly<Record<string, string>> = {
  auditor: 'Auditor',
  logistica: 'Logística',
  gestao: 'Gestão',
  leitura: 'Leitura',
}

function iniciais(nome: string): string {
  // Só as letras de cada palavra ("[teste] Ana Ribeiro" → "AR"; nada de colchete ou número no avatar).
  const partes = nome
    .split(/\s+/)
    .map((p) => p.replace(/[^\p{L}]/gu, ''))
    .filter((p) => p !== '')
  const [primeira, ...resto] = partes
  const ultima = resto.at(-1)
  return `${primeira?.[0] ?? ''}${ultima?.[0] ?? ''}`.toUpperCase()
}

export default async function LayoutDoPainel({ children }: { readonly children: ReactNode }) {
  const eu = await lerEu()

  if (!eu.ok) {
    return (
      <div className={px('raiz')}>
        <main className={px('acesso-painel')} id="conteudo">
          <div className={px('acesso-painel__cartao')}>
            <div className={px('aviso aviso--erro')} role="status">
              <Icone nome="alerta" />
              <div>{eu.mensagem}</div>
            </div>
            <BotaoSair />
          </div>
        </main>
      </div>
    )
  }

  // Telas vazias: MFA pendente (sessão `aal1`) ou convite ainda não ativado.
  if (eu.dados.telas.length === 0) redirect('/admin/entrar')
  const telas = eu.dados.telas
  // A fila só conta para quem tem a moderação; o painel, para quem tem o dashboard; os pedidos LGPD, para quem tem a
  // tela deles (o serviço recusa os outros). A lista LGPD é a mesma leitura da primeira página (`cache()`: uma vez só).
  const [fila, painel, lgpd] = await Promise.all([
    telas.includes('moderacao') ? lerFila() : null,
    telas.includes('dashboard') ? lerPainel() : null,
    telas.includes('lgpd') ? lerPedidosLgpd(undefined) : null,
  ])
  const contadores = contadoresDoMenu({
    fila: fila?.ok === true ? fila.dados : null,
    painel: painel?.ok === true ? painel.dados : null,
    lgpd: lgpd?.ok === true ? lgpd.dados : null,
  })

  const papel = eu.dados.papeis[0]
  const nome = eu.dados.nome === '' ? rotulosDoPainel.sem_nome : eu.dados.nome
  const pe = (
    <>
      <div className={px('pessoa')}>
        <span className={px('avatar')}>{iniciais(nome)}</span>
        <span>
          <b>{nome}</b>
          <small>{papel === undefined ? '' : (PAPEIS[papel] ?? papel)}</small>
          <FimDaSessao expiraEm={eu.dados.sessao_expira_em} />
        </span>
      </div>
      <BotaoSair />
    </>
  )

  return (
    <MenuPainel itens={itensDoMenu(telas)} contadores={contadores} pe={pe}>
      {children}
    </MenuPainel>
  )
}
