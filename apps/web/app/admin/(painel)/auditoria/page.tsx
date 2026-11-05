import type { CSSProperties } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { Abas } from '@/components/app/Abas'
import { diaMesHora } from '@/components/app/datas'
import { Alertas } from '@/components/painel/Alertas'
import { Aviso } from '@/components/painel/Aviso'
import { px } from '@/components/painel/colega'
import { FiltroDeDatas } from '@/components/painel/FiltroDeDatas'
import { lerAuditoria, lerEu } from '@/lib/dados/equipe'
import { filtroDaAuditoria, rotuloDaAcao, rotuloDoPapel, urlDaAuditoria } from '@/lib/equipe/auditoria'

export const metadata: Metadata = { title: 'Auditoria e alertas' }

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

/**
 * U1 a U3, portada 1:1 do `admin-auditoria.html` do colega (gestão e leitura): a aba "Auditoria" (`auditoria listar`
 * por período, com "Carregar mais" pelo cursor; nunca CPF) e a aba "Alertas" (os alertas à gestão, com "Marcar como
 * visto" só para a gestão). `#alertas` no endereço abre a segunda aba. Parâmetros da URL: só as datas e o cursor.
 */
export default async function Auditoria({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const busca = await searchParams
  const filtro = filtroDaAuditoria(busca)
  const [eu, auditoria, alertas] = await Promise.all([lerEu(), lerAuditoria(filtro), lerAuditoria({ alertas: true })])
  const naoVistos = alertas.ok ? alertas.dados.itens.filter((a) => a.visto === null).length : 0
  const podeMarcar = eu.ok && eu.dados.papeis.includes('gestao')

  return (
    <>
      <div className={px('cabeca')}>
        <div>
          <span className={px('rotulo')}>Sistema</span>
          <h1>Auditoria e alertas</h1>
        </div>
        <div className={px('linha')} />
      </div>
      <Abas
        classeDoEscopo={px('pilha')}
        estiloDoEscopo={g('16px')}
        classes={{ lista: px('abas-sec'), painel: px('pilha') }}
        estiloDoPainel={g('12px')}
        abas={[
          {
            nome: 'auditoria',
            rotulo: 'Auditoria',
            conteudo: (
              <>
                <FiltroDeDatas de={filtro.de} ate={filtro.ate} />
                {!auditoria.ok ? (
                  <Aviso tipo="erro">{auditoria.mensagem}</Aviso>
                ) : (
                  <>
                    <div className={px('cartao tabela-cartao')}>
                      <div className={px('rolagem')}>
                        <table className={px('tabela')}>
                          <thead>
                            <tr>
                              <th>Data e hora</th>
                              <th>Quem</th>
                              <th>Ação</th>
                              <th>Alvo</th>
                            </tr>
                          </thead>
                          <tbody>
                            {auditoria.dados.itens.length === 0 ? (
                              <tr>
                                <td colSpan={4} className={px('suave')}>
                                  Nenhum registro neste período.
                                </td>
                              </tr>
                            ) : (
                              auditoria.dados.itens.map((item) => (
                                <tr key={item.id}>
                                  <td className={px('num')}>{diaMesHora(item.em)}</td>
                                  <td>
                                    {item.autor === 'sistema' ? (
                                      'Sistema'
                                    ) : (
                                      <>
                                        {item.autor.nome}{' '}
                                        <span className={px('suave')}>· {rotuloDoPapel(item.autor.papel)}</span>
                                      </>
                                    )}
                                  </td>
                                  <td>{rotuloDaAcao(item.acao)}</td>
                                  <td className={px('mono mini')}>{item.alvo ?? '—'}</td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                    {auditoria.dados.proximo_cursor === null ? null : (
                      <Link
                        className={px('botao botao--contorno')}
                        href={urlDaAuditoria(filtro, auditoria.dados.proximo_cursor)}
                        style={{ justifySelf: 'center' }}
                      >
                        Carregar mais
                      </Link>
                    )}
                  </>
                )}
                <p className={px('mini suave')}>A auditoria nunca mostra CPF, nem mascarado.</p>
              </>
            ),
          },
          {
            nome: 'alertas',
            rotulo: `Alertas (${String(naoVistos)})`,
            conteudo: alertas.ok ? (
              <Alertas itens={alertas.dados.itens} podeMarcar={podeMarcar} />
            ) : (
              <Aviso tipo="erro">{alertas.mensagem}</Aviso>
            ),
          },
        ]}
      />
    </>
  )
}
