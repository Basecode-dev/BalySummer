import type { CSSProperties, ReactNode } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import type { SaidaResumoCompleto, SaidaResumoLogistica } from '@baly/core/painel/esquemas'
import { diaMesAno, diaMesHora, hora } from '@/components/app/datas'
import { Aviso } from '@/components/painel/Aviso'
import { px } from '@/components/painel/colega'
import { BarraEmPartes } from '@/components/painel/graficos/BarraEmPartes'
import { BarrasHorizontais } from '@/components/painel/graficos/BarrasHorizontais'
import { BrindesPorFaixa, PrazosDePostagem } from '@/components/painel/graficos/BrindesPorFaixa'
import { COR, gx } from '@/components/painel/graficos/classes'
import { Colunas } from '@/components/painel/graficos/Colunas'
import { GraficoDeLinhas } from '@/components/painel/graficos/GraficoDeLinhas'
import { SELO_DO_RESGATE } from '@/components/painel/statusDoResgate'
import { lerEu, lerResumo } from '@/lib/dados/equipe'
import { haQuanto, numero } from '@/lib/equipe/datas'
import {
  estadoDaMadrugada,
  maioresPrimeiro,
  numeroDoCartao,
  porcentagem,
  ROTULOS_DA_IDADE,
  rotuloDaFaixaDePontos,
  textoDeDiasUteis,
  textoDeHoras,
  textoPorcento,
} from '@/lib/equipe/graficos'
import { primeiraRota } from '@/lib/equipe/telas'
import { rotulosDoPainel } from '@/lib/mensagens'

export const metadata: Metadata = { title: 'Resumo' }

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

/** S-18 (26/11): a série vai do primeiro dia da campanha (no mínimo 30 dias) até hoje. */
const PERIODO_DA_SERIE = 'Dia a dia desde o início da campanha, e hoje (parcial).'

const PAPEIS: Readonly<Record<SaidaResumoCompleto['equipe_7d'][number]['papel'], string>> = {
  auditor: 'Auditor',
  logistica: 'Logística',
  gestao: 'Gestão',
  leitura: 'Leitura',
}

/** As horas que ganham rótulo no eixo dos horários (as 24 colunas ficam desenhadas). */
const HORAS_NO_EIXO = [0, 6, 12, 18, 23] as const

/**
 * `/admin/resumo` (12/11): indicadores e gráficos da campanha, tudo agregado e sem dado pessoal. Quem vê o quê decide o
 * banco (`admin resumo`, pelo papel): auditor, gestão e leitura recebem a visão completa; a logística, a dela (pedidos,
 * brindes por faixa com o estoque, prazos e a série de liberações, envios e entregas). Dinâmica pela sessão da
 * equipe; os números vêm do instantâneo de 60 s e do cálculo da madrugada, nunca de uma varredura por visita. Os
 * gráficos são SVG e HTML desenhados aqui, sem biblioteca (`components/painel/graficos/`).
 */
export default async function Resumo() {
  const eu = await lerEu()
  if (!eu.ok) return null
  const telas = eu.dados.telas
  if (!telas.includes('resumo')) {
    const rota = primeiraRota(telas)
    if (rota !== null && rota !== '/admin/resumo') redirect(rota)
    return <Aviso>{rotulosDoPainel.sem_telas}</Aviso>
  }

  const resumo = await lerResumo()
  if (!resumo.ok) {
    return (
      <>
        <Cabecalho rotulo="Indicadores" />
        <Aviso tipo="erro">{resumo.mensagem}</Aviso>
      </>
    )
  }
  const r = resumo.dados
  return r.visao === 'completa' ? <VisaoCompleta r={r} telas={telas} /> : <VisaoLogistica r={r} telas={telas} />
}

/** "às 03:12" quando o cálculo da madrugada é do mesmo dia do instantâneo; senão, com a data ("em 10/11 03:12"). */
function quandoFoiCalculado(noturnoEm: string, atualizadoEm: string): string {
  return diaMesAno(noturnoEm) === diaMesAno(atualizadoEm) ? `às ${hora(noturnoEm)}` : `em ${diaMesHora(noturnoEm)}`
}

/**
 * Quando os dias e as distribuições foram calculados: "calculando…" antes do 1º cálculo da madrugada e, se o último não
 * é de hoje em São Paulo (`estadoDaMadrugada`, com 15 min de folga), um aviso discreto de que os totais (até ontem da
 * madrugada + hoje), os dias e as distribuições podem estar incompletos.
 */
function Madrugada({ noturnoEm, atualizadoEm }: { readonly noturnoEm: string | null; readonly atualizadoEm: string }) {
  if (noturnoEm === null) return <span className={px('mini suave')}>Totais, dias e distribuições: calculando…</span>
  return (
    <>
      <span className={px('mini suave')}>
        Dias e distribuições calculados de madrugada ({quandoFoiCalculado(noturnoEm, atualizadoEm)})
      </span>
      {estadoDaMadrugada(noturnoEm, atualizadoEm) === 'atrasado' ? (
        <span className={gx('atraso')}>
          O cálculo da madrugada está atrasado: totais, dias e distribuições podem estar incompletos.
        </span>
      ) : null}
    </>
  )
}

function Cabecalho({
  rotulo,
  atualizadoEm,
  noturnoEm = null,
}: {
  readonly rotulo: string
  readonly atualizadoEm?: string
  readonly noturnoEm?: string | null
}) {
  return (
    <div className={px('cabeca')}>
      <div>
        <span className={px('rotulo')}>{rotulo}</span>
        <h1>Resumo</h1>
      </div>
      {atualizadoEm === undefined ? null : (
        <div>
          <span className={px('ao-vivo')}>Atualizado às {hora(atualizadoEm)}</span>
          <Madrugada noturnoEm={noturnoEm} atualizadoEm={atualizadoEm} />
        </div>
      )}
    </div>
  )
}

/** Um cartão do Resumo: título (que dá nome à seção), uma linha de contexto e, se houver, o link para a tela dele. */
function Cartao({
  id,
  titulo,
  subtitulo,
  acao,
  children,
}: {
  readonly id: string
  readonly titulo: string
  readonly subtitulo?: string
  readonly acao?: ReactNode
  readonly children: ReactNode
}) {
  return (
    <section className={px('cartao pilha')} style={{ ...g('14px'), minWidth: 0 }} aria-labelledby={id}>
      <div className={px('linha entre')} style={g('8px')}>
        <div className={px('pilha')} style={g('2px')}>
          <h2 id={id}>{titulo}</h2>
          {subtitulo === undefined ? null : <p className={px('mini suave')}>{subtitulo}</p>}
        </div>
        {acao}
      </div>
      {children}
    </section>
  )
}

/**
 * Um cartão de KPI. A partir de 1 milhão o número sai curto ("18,8 mi": o inteiro não cabe na fonte de 28 px); o
 * completo fica na dica (`title`) e, para o leitor de tela, no lugar do curto (que fica escondido dele).
 */
function Kpi({
  rotulo,
  valor,
  detalhe,
}: {
  readonly rotulo: string
  readonly valor: number
  readonly detalhe?: string
}) {
  const n = numeroDoCartao(valor)
  return (
    <div className={px('cartao kpi')}>
      <span>{rotulo}</span>
      {n.texto === n.completo ? (
        <b>{n.completo}</b>
      ) : (
        <>
          <b title={n.completo} aria-hidden="true">
            {n.texto}
          </b>
          <span className={px('sr')}>{n.completo}</span>
        </>
      )}
      {detalhe === undefined ? null : <span>{detalhe}</span>}
    </div>
  )
}

interface Estatistica {
  readonly rotulo: string
  readonly valor: string
  readonly detalhe?: string
  readonly alerta?: boolean
}

/** Números dentro de um cartão, em grade que quebra em linhas no celular. */
function Estatisticas({ itens }: { readonly itens: readonly Estatistica[] }) {
  return (
    <div className={gx('estatisticas')}>
      {itens.map((item) => (
        <div key={item.rotulo} className={gx(item.alerta === true && 'alerta')}>
          <span>{item.rotulo}</span>
          <b>{item.valor}</b>
          {item.detalhe === undefined ? null : <small>{item.detalhe}</small>}
        </div>
      ))}
    </div>
  )
}

function Grupo({
  id,
  titulo,
  children,
}: {
  readonly id: string
  readonly titulo: string
  readonly children: ReactNode
}) {
  return (
    <section className={px('pilha')} aria-labelledby={id}>
      <h2 id={id}>{titulo}</h2>
      <div className={px('kpis')}>{children}</div>
    </section>
  )
}

function LinkDaTela({
  telas,
  tela,
  href,
  children,
}: {
  readonly telas: readonly string[]
  readonly tela: string
  readonly href: string
  readonly children: ReactNode
}) {
  if (!telas.includes(tela)) return null
  return (
    <Link className={px('peq')} href={href}>
      {children}
    </Link>
  )
}

function Nota() {
  return (
    <p className={px('mini suave')}>
      O que é de agora (hoje, fila, pedidos, brindes e prazos) vem de um retrato recalculado a cada 60 segundos; os dias
      fechados, as distribuições e os totais até ontem vêm do cálculo da madrugada. Só contagens, sem dado pessoal.
    </p>
  )
}

function VisaoCompleta({ r, telas }: { readonly r: SaidaResumoCompleto; readonly telas: readonly string[] }) {
  const dias = r.serie.map((d) => d.dia)
  const t = r.totais
  const atualizado = Date.parse(r.atualizado_em)
  const f = r.funil
  const etapas = [
    { chave: 'cadastros', rotulo: 'Cadastros', valor: f.cadastros },
    { chave: 'com_cupom', rotulo: 'Enviaram cupom', valor: f.com_cupom },
    { chave: 'com_aprovado', rotulo: 'Tiveram cupom aprovado', valor: f.com_aprovado },
    { chave: 'atingiram_faixa', rotulo: 'Atingiram uma faixa', valor: f.atingiram_faixa },
    // S-12 (regulamento vs3): sem confirmação do participante; conta quem teve brinde liberado (`confirmado_em`).
    { chave: 'confirmaram_resgate', rotulo: 'Tiveram brinde liberado', valor: f.confirmaram_resgate },
    { chave: 'receberam_brinde', rotulo: 'Receberam o brinde', valor: f.receberam_brinde },
  ]
  const fora = r.fila.fora_do_prazo
  const maisAntigo = r.fila.mais_antigo_em
  const equipe = maioresPrimeiro(r.equipe_7d, (p) => p.aprovados + p.recusados)

  return (
    <>
      <Cabecalho rotulo="Indicadores" atualizadoEm={r.atualizado_em} noturnoEm={r.noturno_em} />

      <Grupo id="resumo-hoje" titulo="Hoje">
        <Kpi rotulo="Cadastros" valor={r.hoje.cadastros} />
        <Kpi rotulo="Cupons enviados" valor={r.hoje.cupons_enviados} />
        <Kpi rotulo="Cupons aprovados" valor={r.hoje.cupons_aprovados} />
        <Kpi rotulo="Cupons recusados" valor={r.hoje.cupons_recusados} />
        <Kpi rotulo="Pontos creditados" valor={r.hoje.pontos_creditados} />
        <Kpi rotulo="Brindes concedidos" valor={r.hoje.brindes_concedidos} />
        <Kpi rotulo="Brindes liberados" valor={r.hoje.resgates_confirmados} />
        <Kpi rotulo="Resgates enviados" valor={r.hoje.resgates_enviados} />
        <Kpi rotulo="Resgates entregues" valor={r.hoje.resgates_entregues} />
      </Grupo>

      <Grupo id="resumo-totais" titulo="Desde o início">
        <Kpi rotulo="Participantes" valor={t.participantes} detalhe={`+${numero(r.hoje.cadastros)} hoje`} />
        <Kpi
          rotulo="Com cupom enviado"
          valor={t.participantes_com_cupom}
          detalhe={`${textoPorcento(porcentagem(t.participantes_com_cupom, t.participantes))} dos participantes`}
        />
        <Kpi rotulo="Cupons enviados" valor={t.cupons_enviados} />
        <Kpi
          rotulo="Cupons aprovados"
          valor={t.cupons_aprovados}
          detalhe={`${textoPorcento(porcentagem(t.cupons_aprovados, t.cupons_aprovados + t.cupons_recusados))} dos decididos`}
        />
        <Kpi rotulo="Cupons recusados" valor={t.cupons_recusados} />
        <Kpi rotulo="Pontos creditados" valor={t.pontos_creditados} />
        <Kpi rotulo="Brindes concedidos" valor={t.brindes_concedidos} />
        <Kpi rotulo="Brindes entregues" valor={t.brindes_entregues} />
      </Grupo>

      <Cartao id="resumo-cupons-por-dia" titulo="Cupons por dia" subtitulo={PERIODO_DA_SERIE}>
        <GraficoDeLinhas
          titulo="Cupons por dia"
          dias={dias}
          series={[
            { nome: 'Enviados', cor: COR.azul, valores: r.serie.map((d) => d.cupons_enviados) },
            { nome: 'Aprovados', cor: COR.verde, valores: r.serie.map((d) => d.cupons_aprovados) },
            { nome: 'Recusados', cor: COR.laranja, valores: r.serie.map((d) => d.cupons_recusados) },
          ]}
        />
      </Cartao>

      <div className={px('colunas colunas--meio')}>
        <Cartao id="resumo-cadastros-por-dia" titulo="Cadastros por dia" subtitulo={PERIODO_DA_SERIE}>
          <GraficoDeLinhas
            titulo="Cadastros por dia"
            dias={dias}
            baixo
            series={[{ nome: 'Cadastros', cor: COR.azul, valores: r.serie.map((d) => d.cadastros) }]}
          />
        </Cartao>
        <Cartao id="resumo-pontos-por-dia" titulo="Pontos creditados por dia" subtitulo={PERIODO_DA_SERIE}>
          <GraficoDeLinhas
            titulo="Pontos creditados por dia"
            dias={dias}
            baixo
            series={[{ nome: 'Pontos creditados', cor: COR.azul, valores: r.serie.map((d) => d.pontos_creditados) }]}
          />
        </Cartao>
      </div>

      <div className={px('colunas colunas--meio')}>
        <Cartao
          id="resumo-fila"
          titulo="Fila de moderação"
          subtitulo="Referência interna de análise: 10 dias úteis do envio."
          acao={
            <LinkDaTela telas={telas} tela="moderacao" href="/admin/moderacao">
              Abrir a moderação
            </LinkDaTela>
          }
        >
          <Estatisticas
            itens={[
              { rotulo: 'Na fila', valor: numero(r.fila.total) },
              {
                rotulo: 'Mais antigo',
                valor: maisAntigo === null ? '—' : haQuanto(maisAntigo, atualizado),
                detalhe: maisAntigo === null ? 'fila vazia' : `enviado em ${diaMesHora(maisAntigo)}`,
              },
              { rotulo: 'Fora do prazo', valor: numero(fora), detalhe: 'mais de 10 dias úteis', alerta: fora > 0 },
            ]}
          />
          {fora > 0 ? (
            <Aviso tipo="erro">
              {fora === 1
                ? '1 cupom está em análise há mais de 10 dias úteis, acima da referência interna.'
                : `${numero(fora)} cupons estão em análise há mais de 10 dias úteis, acima da referência interna.`}
            </Aviso>
          ) : null}
          <BarrasHorizontais
            titulo="Cupons na fila por idade, em dias úteis desde o envio"
            vazio="Nenhum cupom na fila."
            itens={
              // S-18: um dia útil por barra, de 0 até o cupom mais antigo; sem os dias (banco antes do `aplicar`), as
              // faixas de antes.
              r.fila.por_dia === null
                ? r.fila.por_idade.map((idade) => ({
                    chave: idade.faixa,
                    rotulo: ROTULOS_DA_IDADE[idade.faixa],
                    valor: idade.total,
                    cor: idade.faixa === 'mais_de_10' ? COR.erro : COR.azul,
                  }))
                : r.fila.por_dia.map((d) => ({
                    chave: String(d.dias_uteis),
                    rotulo: textoDeDiasUteis(d.dias_uteis),
                    valor: d.total,
                    cor: d.dias_uteis > 10 ? COR.erro : COR.azul,
                  }))
            }
          />
          {r.fila.por_dia === null || r.fila.total === 0 ? null : (
            <p className={px('mini suave')}>
              Dias úteis: de segunda a sexta, sem contar feriados. Uma barra por dia, do envio de hoje até o cupom mais
              antigo.
            </p>
          )}
        </Cartao>

        <Cartao
          id="resumo-analise"
          titulo="Análise dos últimos 7 dias"
          subtitulo="Até ontem; tempo contado do envio à decisão."
        >
          <Estatisticas
            itens={[
              { rotulo: 'Decisões', valor: numero(r.analise.decisoes_7d) },
              { rotulo: 'Aprovação', valor: textoPorcento(r.analise.taxa_aprovacao_7d) },
              {
                rotulo: 'Mediana',
                valor: textoDeHoras(r.analise.mediana_horas_7d),
                detalhe: 'metade decidida até aqui',
              },
              { rotulo: '90% decididos em', valor: textoDeHoras(r.analise.p90_horas_7d), detalhe: 'ou menos' },
            ]}
          />
          {equipe.length === 0 ? (
            <p className={px('peq suave')}>Sem decisões nos últimos 7 dias.</p>
          ) : (
            <div className={px('rolagem')}>
              <table className={px('tabela')}>
                <caption className={px('sr')}>Decisões por pessoa da equipe nos últimos 7 dias</caption>
                <thead>
                  <tr>
                    <th scope="col">Pessoa da equipe</th>
                    <th scope="col">Papel</th>
                    <th scope="col" className={px('dir')}>
                      Aprovados
                    </th>
                    <th scope="col" className={px('dir')}>
                      Recusados
                    </th>
                    <th scope="col" className={px('dir')}>
                      Total
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {equipe.map((pessoa, i) => (
                    <tr key={`${pessoa.nome}·${pessoa.papel}·${String(i)}`}>
                      <td>{pessoa.nome}</td>
                      <td>{PAPEIS[pessoa.papel]}</td>
                      <td className={px('dir num')}>{numero(pessoa.aprovados)}</td>
                      <td className={px('dir num')}>{numero(pessoa.recusados)}</td>
                      <td className={px('dir num')}>{numero(pessoa.aprovados + pessoa.recusados)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Cartao>
      </div>

      <div className={px('colunas colunas--meio')}>
        <Cartao id="resumo-ufs" titulo="Participantes por UF" subtitulo="Até ontem; pelo DDD do celular.">
          <BarrasHorizontais
            titulo="Participantes por UF"
            itens={maioresPrimeiro(r.participantes_por_uf, (u) => u.total).map((u) => ({
              chave: u.uf ?? 'sem-celular',
              rotulo: u.uf ?? 'Sem celular',
              valor: u.total,
            }))}
          />
        </Cartao>
        <div className={px('pilha')} style={{ ...g('20px'), minWidth: 0 }}>
          <Cartao id="resumo-funil" titulo="Funil da campanha" subtitulo="Até ontem; cada etapa sobre os cadastros.">
            <BarrasHorizontais
              titulo="Funil da campanha"
              base={f.cadastros}
              itens={etapas.map((etapa) => ({
                ...etapa,
                texto: `${numero(etapa.valor)} · ${textoPorcento(porcentagem(etapa.valor, f.cadastros))}`,
              }))}
            />
          </Cartao>
          <Cartao
            id="resumo-pontos-por-faixa"
            titulo="Participantes por pontos"
            subtitulo="Até ontem; pontos acumulados, nas faixas dos brindes ativos."
          >
            <BarrasHorizontais
              titulo="Participantes por pontos acumulados"
              itens={r.pontos_por_faixa.map((faixa) => ({
                chave: String(faixa.de),
                rotulo: rotuloDaFaixaDePontos(faixa.de, faixa.ate),
                valor: faixa.participantes,
              }))}
            />
          </Cartao>
        </div>
      </div>

      <div className={px('colunas colunas--meio')}>
        <Cartao
          id="resumo-produtos"
          titulo="Produtos mais citados"
          subtitulo="Até ontem; embalagens nos cupons aprovados."
        >
          <BarrasHorizontais
            titulo="Produtos mais citados nos cupons aprovados"
            itens={maioresPrimeiro(r.produtos, (p) => p.quantidade).map((p) => ({
              chave: p.sku,
              rotulo: p.nome,
              detalhe: [p.embalagem, `em ${numero(p.cupons)} ${p.cupons === 1 ? 'cupom' : 'cupons'}`]
                .filter((parte): parte is string => parte !== null && parte !== '')
                .join(' · '),
              valor: p.quantidade,
            }))}
          />
        </Cartao>
        <div className={px('pilha')} style={{ ...g('20px'), minWidth: 0 }}>
          <Cartao
            id="resumo-horarios"
            titulo="Horários de envio"
            subtitulo="Até ontem; cupons enviados por hora do dia (horário de Brasília), nos últimos 30 dias."
          >
            <Colunas
              titulo="Cupons enviados por hora do dia"
              nomeDoItem="Hora"
              unidade="cupons"
              rotulosX={HORAS_NO_EIXO}
              itens={r.horarios.map((h) => ({ chave: String(h.hora), rotulo: `${String(h.hora)}h`, valor: h.cupons }))}
            />
          </Cartao>
          <Cartao
            id="resumo-documentos"
            titulo="NFC-e × NF-e"
            subtitulo="Até ontem; cupons aprovados por tipo de documento."
          >
            <BarraEmPartes
              titulo="Cupons aprovados por tipo de documento"
              unidade="cupons"
              partes={[
                { chave: 'nfce', nome: 'NFC-e', valor: r.documentos.nfce, cor: COR.azul, tinta: 'clara' },
                { chave: 'nfe', nome: 'NF-e', valor: r.documentos.nfe, cor: COR.laranja, tinta: 'escura' },
              ]}
            />
          </Cartao>
        </div>
      </div>

      <div className={px('colunas')}>
        <Cartao
          id="resumo-brindes"
          titulo="Brindes por faixa"
          subtitulo="Concedidos por estado, sobre o estoque total."
          acao={
            <LinkDaTela telas={telas} tela="estoque" href="/admin/estoque">
              Ver estoque
            </LinkDaTela>
          }
        >
          <BrindesPorFaixa brindes={r.brindes_por_faixa} />
        </Cartao>
        <div className={px('pilha')} style={{ ...g('20px'), minWidth: 0 }}>
          <Cartao
            id="resumo-prazos"
            titulo="Prazos de postagem"
            subtitulo="30 dias da confirmação da faixa (regulamento 9.2), contados da liberação, dos pedidos ainda com a equipe."
            acao={
              <LinkDaTela telas={telas} tela="resgates" href="/admin/resgates">
                Ver entregas
              </LinkDaTela>
            }
          >
            <PrazosDePostagem prazos={r.prazos} porDia={r.prazos_por_dia} />
          </Cartao>
          <Cartao id="resumo-lojas" titulo="Lojas por UF" subtitulo="Até ontem; cupons aprovados pela UF da loja.">
            <BarrasHorizontais
              titulo="Cupons aprovados pela UF da loja"
              itens={maioresPrimeiro(r.lojas_por_uf, (l) => l.cupons).map((l) => ({
                chave: l.uf,
                rotulo: l.uf,
                valor: l.cupons,
              }))}
            />
          </Cartao>
        </div>
      </div>

      <Nota />
    </>
  )
}

function VisaoLogistica({ r, telas }: { readonly r: SaidaResumoLogistica; readonly telas: readonly string[] }) {
  const p = r.pedidos
  return (
    <>
      <Cabecalho rotulo="Logística" atualizadoEm={r.atualizado_em} noturnoEm={r.noturno_em} />

      <Grupo id="resumo-hoje" titulo="Hoje">
        <Kpi rotulo="Brindes liberados" valor={r.hoje.resgates_confirmados} />
        <Kpi rotulo="Enviados" valor={r.hoje.resgates_enviados} />
        <Kpi rotulo="Entregues" valor={r.hoje.resgates_entregues} />
      </Grupo>

      <div className={px('colunas colunas--meio')}>
        <Cartao
          id="resumo-pedidos"
          titulo="Pedidos por situação"
          subtitulo="Agora."
          acao={
            <LinkDaTela telas={telas} tela="resgates" href="/admin/resgates">
              Ver entregas
            </LinkDaTela>
          }
        >
          <BarrasHorizontais
            titulo="Pedidos por situação"
            vazio="Nenhum pedido ainda."
            itens={[
              { chave: 'em_conferencia', rotulo: SELO_DO_RESGATE.solicitado.rotulo, valor: p.em_conferencia },
              { chave: 'aprovado', rotulo: SELO_DO_RESGATE.aprovado.rotulo, valor: p.aprovado },
              { chave: 'separado', rotulo: SELO_DO_RESGATE.separado.rotulo, valor: p.separado },
              { chave: 'enviado', rotulo: SELO_DO_RESGATE.enviado.rotulo, valor: p.enviado },
              { chave: 'entregue', rotulo: SELO_DO_RESGATE.entregue.rotulo, valor: p.entregue },
            ]}
          />
        </Cartao>
        <Cartao
          id="resumo-prazos"
          titulo="Prazos de postagem"
          subtitulo="30 dias da confirmação da faixa (regulamento 9.2), contados da liberação, dos pedidos ainda com a equipe."
        >
          <PrazosDePostagem prazos={r.prazos} porDia={r.prazos_por_dia} />
        </Cartao>
      </div>

      <Cartao id="resumo-resgates-por-dia" titulo="Resgates por dia" subtitulo={PERIODO_DA_SERIE}>
        <GraficoDeLinhas
          titulo="Resgates por dia"
          dias={r.serie.map((d) => d.dia)}
          series={[
            { nome: 'Liberados', cor: COR.azul, valores: r.serie.map((d) => d.resgates_confirmados) },
            { nome: 'Enviados', cor: COR.laranja, valores: r.serie.map((d) => d.resgates_enviados) },
            { nome: 'Entregues', cor: COR.verde, valores: r.serie.map((d) => d.resgates_entregues) },
          ]}
        />
      </Cartao>

      <Cartao
        id="resumo-brindes"
        titulo="Brindes por faixa"
        subtitulo="Concedidos por estado, sobre o estoque total."
        acao={
          <LinkDaTela telas={telas} tela="estoque" href="/admin/estoque">
            Ver estoque
          </LinkDaTela>
        }
      >
        <BrindesPorFaixa brindes={r.brindes_por_faixa} />
      </Cartao>

      <Nota />
    </>
  )
}
