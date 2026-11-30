'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useState } from 'react'
import type { CSSProperties } from 'react'
import { Icone } from '@/components/app/Icone'
import { DevolverRecusado } from '@/components/moderacao/DevolverRecusado'
import { FotoCupom } from '@/components/moderacao/FotoCupom'
import { Aviso } from '@/components/painel/Aviso'
import { useAvisos } from '@/components/painel/Avisos'
import { px } from '@/components/painel/colega'
import { TEXTOS_DA_DEVOLUCAO } from '@baly/core/moderacao/esquemas'
import type { SaidaCupomDaEquipe } from '@baly/core/moderacao/esquemas'
import { dataHora } from '@/lib/equipe/datas'
import { detalheDoHistorico, SELO_DA_CONTA, SELO_DO_CUPOM } from '@/lib/equipe/participantes'
import { preencher, rotulosDaPlanilha as R, rotulosDoPainel, textosDaModeracao } from '@/lib/mensagens'
import { chaveEmGrupos, diasForaDoPeriodo, linkSeguro, nivelRisco } from '@/lib/moderacao/regras'
import { CorrigirPontos } from './CorrigirPontos'
import { Reavaliar } from './Reavaliar'

/**
 * A visualização do cupom da planilha de participantes (S-24), no visual do cupom aberto da moderação do colega, em
 * **qualquer situação e sem reserva** (nada aqui decide o cupom na fila): os dados, a foto (pedida a cada exibição, URL
 * de 60 s só no `src` do `<img>`), os itens e os pontos, os sinais e o risco, a página oficial (link de `consulta_uf` e
 * "Copiar chave"), a correção e a devolução, quem decidiu, o motivo que o participante vê e o **motivo interno**, a
 * reavaliação e o histórico. Para a **gestão** (pelo papel da sessão, como as outras telas), os quadros "Reavaliar" e
 * "Devolver para correção" (S-14), cada um só quando o banco diz que ele pode (`pode_reavaliar` e `pode_devolver`, com
 * as condições das funções que executam), e a página oficial exigida na reavaliação também vem dele. O auditor vê tudo,
 * sem os dois quadros; o núcleo e o banco conferem o papel e cada regra de novo.
 */
type Cupom = SaidaCupomDaEquipe
type PessoaDaEquipe = Cupom['decidido_por']

const NIVEL = {
  baixo: ['baixo', 'status--ok'],
  medio: ['médio', 'status--analise'],
  alto: ['alto', 'status--erro'],
} as const

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties
const nada = '—'

function quem(p: PessoaDaEquipe): string {
  if (p === null) return nada
  return p.nome === null ? p.papel_texto : `${p.nome} (${p.papel_texto})`
}

export interface PropsCupomDaEquipe {
  readonly cupom: Cupom
  /** A sessão é da gestão (`admin eu`): só ela vê "Reavaliar", "Devolver para correção" e "Corrigir pontos". */
  readonly gestao: boolean
  readonly periodo: { readonly inicio: string; readonly fim: string } | null
}

export function CupomDaEquipe({ cupom, gestao, periodo }: PropsCupomDaEquipe) {
  const router = useRouter()
  const avisar = useAvisos()
  const [fotoVista, setFotoVista] = useState(false)
  const aoVer = useCallback(() => {
    setFotoVista(true)
  }, [])
  // Sem reserva, nada se encerra: o próprio visor mostra a recusa (conflito de interesse, não encontrado).
  const aoEncerrar = useCallback(() => undefined, [])
  const reler = useCallback(() => {
    router.refresh()
  }, [router])

  const selo = SELO_DO_CUPOM[cupom.status]
  const rotuloDoSelo = cupom.status === 'aprovado' && cupom.corrigido ? R.aprovado_com_correcao : selo.rotulo
  const [rotuloDoNivel, classeDoNivel] = NIVEL[nivelRisco(cupom.risco)]
  const p = cupom.participante
  const link = linkSeguro(cupom.pagina.url)
  const foraDoPeriodo = periodo === null ? null : diasForaDoPeriodo(cupom.emissao, periodo.inicio, periodo.fim)
  const comAprovada = cupom.itens.some((i) => i.qtd_aprovada !== null)
  const podeReavaliar = gestao && cupom.pode_reavaliar
  const podeDevolver = gestao && cupom.pode_devolver
  const previa = cupom.correcao_previa
  const podeCorrigir = gestao && cupom.pode_corrigir && previa !== null && previa.produtos.length > 0
  const correcao = cupom.correcao_gestao
  const nomeDaPessoa = p.nome ?? R.sem_nome

  return (
    <>
      <div className={px('cabeca')}>
        <div>
          <span className={px('rotulo')}>
            <Link href="/admin/participantes">{R.rotulo}</Link>
            {p.anonimizado ? null : (
              <>
                {' · '}
                <Link href={`/admin/participantes/${p.id}`} prefetch={false}>
                  {nomeDaPessoa}
                </Link>
              </>
            )}
          </span>
          <h1>{preencher(R.cupom_titulo, { protocolo: cupom.protocolo })}</h1>
        </div>
        {/* Um `span`: o `div` filho de `.cabeca` vira grade (e o selo se esticaria). */}
        <span className={px('linha')}>
          <span className={px('risco')}>
            Risco {cupom.risco}{' '}
            <div
              className={px('barra')}
              role="progressbar"
              aria-valuenow={cupom.risco}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`Risco ${String(cupom.risco)} de 100`}
            >
              <span style={{ width: `${String(cupom.risco)}%` }} />
            </div>{' '}
            <span className={px('status', classeDoNivel)}>{rotuloDoNivel}</span>
          </span>
          <span className={px('status', selo.classe)}>{rotuloDoSelo}</span>
        </span>
      </div>

      <p className={px('peq suave')}>{R.sem_reserva}</p>
      {p.anonimizado ? <Aviso tipo="alerta">{R.anonimizado}</Aviso> : null}
      {cupom.reservado_ate === null ? null : (
        <Aviso>{preencher(R.reservado_na_moderacao, { data: dataHora(cupom.reservado_ate) })}</Aviso>
      )}
      {cupom.reenvio_de === null ? null : (
        <Aviso>
          {preencher(R.reenvio_de, { protocolo: cupom.reenvio_de })}{' '}
          <Link href={`/admin/participantes/cupom/${cupom.reenvio_de}`} prefetch={false}>
            {cupom.reenvio_de}
          </Link>
        </Aviso>
      )}
      {cupom.reenviado_como === null ? null : (
        <Aviso tipo="alerta">
          {preencher(R.reenviado_como, { protocolo: cupom.reenviado_como })}{' '}
          <Link href={`/admin/participantes/cupom/${cupom.reenviado_como}`} prefetch={false}>
            {cupom.reenviado_como}
          </Link>
        </Aviso>
      )}
      {foraDoPeriodo === null ? null : (
        <Aviso tipo="alerta">
          {preencher(rotulosDoPainel.dia_da_compra_alerta, {
            emissao: cupom.emissao,
            de: foraDoPeriodo.de,
            ate: foraDoPeriodo.ate,
          })}
        </Aviso>
      )}

      <section className={px('cartao')}>
        <dl className={px('dados')}>
          <dt>Participante</dt>
          <dd>
            {p.anonimizado ? (
              nomeDaPessoa
            ) : (
              <Link href={`/admin/participantes/${p.id}`} prefetch={false}>
                {nomeDaPessoa}
              </Link>
            )}{' '}
            · CPF <span className={px('mono')}>{p.cpf}</span>
            {p.uf === null ? '' : ` · ${preencher(R.uf_pelo_ddd, { uf: p.uf })}`}
          </dd>
          <dt>Conta</dt>
          <dd>
            <span className={px('status', SELO_DA_CONTA[p.situacao])}>{p.situacao_texto}</span> · criada há{' '}
            {p.conta_dias} {p.conta_dias === 1 ? 'dia' : 'dias'} · {p.cupons_aprovados}{' '}
            {p.cupons_aprovados === 1 ? 'cupom aprovado' : 'cupons aprovados'}
          </dd>
          <dt>Loja</dt>
          <dd>
            {cupom.loja.nome === null ? '' : `${cupom.loja.nome} · `}CNPJ {cupom.loja.cnpj} ·{' '}
            {cupom.loja.cidade === null ? cupom.loja.uf : `${cupom.loja.cidade}/${cupom.loja.uf}`}
          </dd>
          <dt>Emissão</dt>
          <dd>
            {cupom.emissao} · enviado em {dataHora(cupom.enviado_em)}
            {cupom.modelo === 'nfe' ? ' · NF-e' : ''}
          </dd>
          <dt>Chave</dt>
          <dd className={px('mono mini')}>{chaveEmGrupos(cupom.chave)}</dd>
        </dl>
      </section>

      <div className={px('moderar')}>
        {cupom.fotos.length === 0 ? (
          <Aviso tipo="alerta">{R.sem_foto}</Aviso>
        ) : (
          <FotoCupom
            id={cupom.id}
            protocolo={cupom.protocolo}
            chave={cupom.chave}
            fotos={cupom.fotos}
            aoVer={aoVer}
            aoEncerrar={aoEncerrar}
            origem="planilha"
          />
        )}

        <div className={px('pilha')} style={g('16px')}>
          <section className={px('cartao pilha')} style={g('10px')}>
            <div className={px('linha entre')}>
              <h2>{rotulosDoPainel.itens_declarados}</h2>
              <b className={px('num')}>{cupom.pontos_declarados} pts</b>
            </div>
            <div className={px('rolagem')}>
              <table className={px('tabela')}>
                <thead>
                  <tr>
                    <th scope="col">{R.produto}</th>
                    <th scope="col" className={px('dir')}>
                      {R.qtd}
                    </th>
                    {comAprovada ? (
                      <th scope="col" className={px('dir')}>
                        {R.qtd_aprovada}
                      </th>
                    ) : null}
                    <th scope="col" className={px('dir')}>
                      {R.pts_un}
                    </th>
                    <th scope="col" className={px('dir')}>
                      {R.pts}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {cupom.itens.map((item) => (
                    <tr key={item.sku}>
                      <td className={px('quebra')}>
                        {item.nome} {item.embalagem}{' '}
                        {item.acima_limite ? (
                          <span className={px('status status--alerta')}>quantidade alta</span>
                        ) : null}
                      </td>
                      <td className={px('dir')}>{item.qtd}</td>
                      {comAprovada ? <td className={px('dir')}>{item.qtd_aprovada ?? item.qtd}</td> : null}
                      <td className={px('dir')}>{item.pontos_unit}</td>
                      <td className={px('dir')}>{item.pontos}</td>
                    </tr>
                  ))}
                  {cupom.teto === null ? null : (
                    <tr>
                      <td className={px('quebra')} colSpan={comAprovada ? 4 : 3}>
                        {preencher(rotulosDoPainel.teto_aplicado, { de: cupom.teto.de, para: cupom.teto.para })}
                      </td>
                      <td className={px('dir')}>{cupom.teto.para}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className={px('peq')}>
              <b>{R.pontos}:</b>{' '}
              {cupom.pontos_aprovados === null
                ? preencher(R.pontos_resumo_sem_decisao, { declarados: cupom.pontos_declarados })
                : preencher(R.pontos_resumo, {
                    declarados: cupom.pontos_declarados,
                    aprovados: cupom.pontos_aprovados,
                    creditados: cupom.pontos_creditados ?? 0,
                  })}
            </p>
          </section>

          <section className={px('cartao pilha')} style={g('6px')}>
            <h2>{rotulosDoPainel.sinais}</h2>
            {cupom.sinais.length === 0 ? (
              <p className={px('peq suave')}>{rotulosDoPainel.sem_sinais}</p>
            ) : (
              <div className={px('lista')}>
                {cupom.sinais.map((s) => (
                  <div key={s.codigo} className={px('item')}>
                    <span className={px('item__ico', s.gravidade === 'alerta' && 'item__ico--alerta')}>
                      <Icone nome={s.gravidade === 'alerta' ? 'alerta' : 'info'} />
                    </span>
                    <span>{s.texto}</span>
                    <span className={px('status', s.gravidade === 'alerta' ? 'status--erro' : 'status--info')}>
                      {s.gravidade === 'alerta' ? 'alerta' : 'info'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className={px('cartao pilha')} style={g('12px')}>
            <div className={px('linha entre')}>
              <h2>Página oficial da nota</h2>
              {cupom.pagina.obrigatoria ? (
                <span className={px('status status--alerta')}>{rotulosDoPainel.obrigatoria}</span>
              ) : null}
            </div>
            {cupom.pagina.resultado_texto === null ? null : (
              <p className={px('peq')}>{preencher(R.pagina_registrada, { resultado: cupom.pagina.resultado_texto })}</p>
            )}
            <div className={px('linha')} style={g('8px')}>
              {link === null ? (
                <p className={px('peq')}>{textosDaModeracao.pagina_sem_endereco}</p>
              ) : (
                <a
                  className={px('botao botao--contorno botao--peq')}
                  href={link}
                  target="_blank"
                  rel="noopener noreferrer"
                  referrerPolicy="no-referrer"
                >
                  <Icone nome="externo" />
                  Abrir SEFAZ-{cupom.loja.uf}
                </a>
              )}
              <button
                className={px('botao botao--contorno botao--peq')}
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(cupom.chave.replace(/\s/g, '')).then(
                    () => {
                      avisar(rotulosDoPainel.chave_copiada)
                    },
                    () => {
                      avisar(rotulosDoPainel.chave_nao_copiada, { erro: true })
                    },
                  )
                }}
              >
                <Icone nome="copiar" />
                {rotulosDoPainel.copiar_chave}
              </button>
            </div>
          </section>

          <section className={px('cartao pilha')} style={g('10px')}>
            <h2>{R.decisao_titulo}</h2>
            <dl className={px('dados')}>
              <dt>{R.situacao_do_cupom}</dt>
              <dd>
                <span className={px('status', selo.classe)}>{rotuloDoSelo}</span>
              </dd>
              <dt>{R.decidido_por}</dt>
              <dd>{quem(cupom.decidido_por)}</dd>
              <dt>{R.decidido_em}</dt>
              <dd>{cupom.decidido_em === null ? R.sem_decisao : dataHora(cupom.decidido_em)}</dd>
              {cupom.status === 'reprovado' ? (
                <>
                  <dt>{R.motivo_do_participante}</dt>
                  <dd>{cupom.motivo_recusa ?? nada}</dd>
                  <dt>{R.motivo_interno_equipe}</dt>
                  <dd>
                    {cupom.motivo_interno === null ? (
                      <span className={px('suave')}>{R.sem_motivo_interno}</span>
                    ) : (
                      <b>{cupom.motivo_interno.texto}</b>
                    )}
                  </dd>
                </>
              ) : null}
            </dl>
          </section>

          {cupom.correcao === null ? null : (
            <Aviso tipo="alerta">
              <b>Corrigido pelo participante</b> em {dataHora(cupom.correcao.corrigido_em)}, depois de devolvido (
              {TEXTOS_DA_DEVOLUCAO[cupom.correcao.motivo]})
              {cupom.correcao.foto_nova ? ', com foto nova' : ', com a mesma foto'}. Antes:{' '}
              {cupom.correcao.itens_antes.map((i) => `${String(i.qtd)}× ${i.nome} ${i.embalagem}`).join(', ')} ={' '}
              {cupom.correcao.pontos_antes} pts.
            </Aviso>
          )}

          {cupom.devolucao === null ? null : (
            <section className={px('cartao pilha')} style={g('10px')}>
              <h2>{R.devolucao_titulo}</h2>
              <dl className={px('dados')}>
                <dt>Motivo</dt>
                <dd>{cupom.devolucao.texto}</dd>
                <dt>Devolvido</dt>
                <dd>
                  {cupom.devolucao.por === null
                    ? preencher(R.devolvido_em, { data: dataHora(cupom.devolucao.devolvido_em) })
                    : preencher(R.devolvido_por, {
                        por: quem(cupom.devolucao.por),
                        data: dataHora(cupom.devolucao.devolvido_em),
                      })}{' '}
                  (
                  {preencher(R.estava, {
                    situacao: SELO_DO_CUPOM[cupom.devolucao.status_anterior].rotulo.toLowerCase(),
                  })}
                  )
                </dd>
                <dt>Correção</dt>
                <dd>
                  {cupom.devolucao.corrigido_em === null
                    ? R.aguardando_correcao
                    : preencher(R.corrigido_em, { data: dataHora(cupom.devolucao.corrigido_em) })}
                </dd>
                {cupom.devolucao.justificativa === null ? null : (
                  <>
                    <dt>{R.justificativa_da_gestao}</dt>
                    <dd>{cupom.devolucao.justificativa}</dd>
                  </>
                )}
              </dl>
            </section>
          )}

          {cupom.reavaliacao === null ? null : (
            <section className={px('cartao pilha')} style={g('10px')}>
              <div className={px('linha entre')}>
                <h2>{R.reavaliacao_titulo}</h2>
                <span className={px('status status--info')}>{cupom.reavaliacao.decisao_texto}</span>
              </div>
              <dl className={px('dados')}>
                <dt>{R.reavaliado_por}</dt>
                <dd>{quem(cupom.reavaliacao.por)}</dd>
                <dt>{R.reavaliado_em}</dt>
                <dd>{dataHora(cupom.reavaliacao.em)}</dd>
                <dt>{R.recusado_antes}</dt>
                <dd>{quem(cupom.reavaliacao.recusado_por)}</dd>
                <dt>{R.recusado_antes_em}</dt>
                <dd>{dataHora(cupom.reavaliacao.recusado_em)}</dd>
                <dt>{R.motivo_interno_antes}</dt>
                <dd>{cupom.reavaliacao.motivo_interno_antes?.texto ?? nada}</dd>
                <dt>{R.justificativa}</dt>
                <dd>{cupom.reavaliacao.justificativa}</dd>
              </dl>
            </section>
          )}

          {podeReavaliar ? (
            <Reavaliar
              protocolo={cupom.protocolo}
              itens={cupom.itens}
              pontosDeclarados={cupom.pontos_declarados}
              paginaExigida={cupom.pagina.exigida_na_reavaliacao}
              fotoVista={fotoVista}
              aoReavaliar={reler}
            />
          ) : null}
          {podeDevolver ? <DevolverRecusado protocolo={cupom.protocolo} aoDevolver={reler} /> : null}

          {correcao === null ? null : (
            <section className={px('cartao pilha')} style={g('10px')}>
              <h2>{R.correcao_gestao_titulo}</h2>
              <dl className={px('dados')}>
                <dt>{R.correcao_gestao_pontos}</dt>
                <dd>
                  {preencher(R.correcao_gestao_valor, {
                    antes: correcao.pontos_antes,
                    depois: correcao.pontos_depois,
                    lancamento:
                      correcao.lancamento > 0 ? `+${String(correcao.lancamento)}` : String(correcao.lancamento),
                  })}
                </dd>
                <dt>{R.correcao_gestao_itens}</dt>
                <dd>
                  {correcao.itens.length === 0
                    ? R.correcao_gestao_estornado
                    : correcao.itens
                        .map((i) => `${String(i.qtd)}× ${i.nome} ${i.embalagem} = ${String(i.pontos)} pts`)
                        .join(', ')}
                </dd>
                <dt>{R.correcao_gestao_brindes}</dt>
                <dd>
                  {preencher(R.correcao_gestao_brindes_valor, {
                    concedidos: correcao.brindes_concedidos,
                    cancelados: correcao.brindes_cancelados,
                    mantidos: correcao.brindes_mantidos,
                  })}
                </dd>
                <dt>{R.correcao_gestao_por}</dt>
                <dd>{quem(correcao.por)}</dd>
                <dt>{R.correcao_gestao_em}</dt>
                <dd>{dataHora(correcao.em)}</dd>
                <dt>{R.justificativa}</dt>
                <dd>{correcao.justificativa}</dd>
              </dl>
            </section>
          )}

          {podeCorrigir ? (
            <CorrigirPontos
              protocolo={cupom.protocolo}
              itens={cupom.itens}
              pontosAprovados={cupom.pontos_aprovados ?? 0}
              previa={previa}
              fotoVista={fotoVista}
              aoCorrigir={reler}
            />
          ) : null}
        </div>
      </div>

      <section className={px('cartao pilha')} style={g('10px')}>
        <h2>{R.historico_titulo}</h2>
        <p className={px('peq suave')}>{R.historico_dica}</p>
        <div className={px('rolagem')}>
          <table className={px('tabela')}>
            <caption className={px('sr')}>{R.historico_legenda}</caption>
            <thead>
              <tr>
                <th scope="col">{R.quando}</th>
                <th scope="col">{R.acao}</th>
                <th scope="col">{R.quem}</th>
                <th scope="col">{R.detalhe}</th>
              </tr>
            </thead>
            <tbody>
              {cupom.historico.length === 0 ? (
                <tr>
                  <td colSpan={4} className={px('suave')}>
                    {R.historico_vazio}
                  </td>
                </tr>
              ) : (
                cupom.historico.map((h, n) => (
                  <tr key={`${h.em}-${h.acao}-${String(n)}`}>
                    <td className={px('num')}>{dataHora(h.em)}</td>
                    <td>{h.rotulo}</td>
                    <td>{h.autor.texto}</td>
                    <td className={px('quebra')}>{detalheDoHistorico(h.acao, h.dados) ?? nada}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}
