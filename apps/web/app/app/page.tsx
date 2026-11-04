import type { Metadata } from 'next'
import Link from 'next/link'
import { connection } from 'next/server'
import { Atividade } from '@/components/app/Atividade'
import { Cartela } from '@/components/app/Cartela'
import { Faixas } from '@/components/app/Faixas'
import estilos from '@/components/app/app.module.css'
import { Alerta } from '@/components/ui/Alerta'
import { LinkBotao } from '@/components/ui/Botao'
import { classes } from '@/components/ui/classes'
import {
  acumuladoNaCartela,
  brindesAguardandoEndereco,
  montarFaixas,
  pontosDasFaixas,
  proximaFaixa,
} from '@/lib/cartela/faixas'
import { formatarDia } from '@/lib/cupom/formatos'
import { lerCartela, lerRegras, lerResumo } from '@/lib/dados/participante'
import { preencher, rotulosDoParticipante as r } from '@/lib/mensagens'

export const metadata: Metadata = { title: 'Minha cartela' }

/**
 * Início (A4 a A7, S-09): acumulado até o teto (regulamento 6.6), pontos perdidos pelo teto (6.9), em análise, a
 * próxima faixa, a cartela de selos, as faixas com o brinde de cada uma e a atividade recente. `conta.resumo` (o
 * mesmo do layout, pelo `cache()`) ∥ `cartela` ∥ `regras` (só para o período; se falhar, a frase some).
 */
export default async function Inicio() {
  await connection()
  const [resumo, cartela, regras] = await Promise.all([lerResumo(), lerCartela(), lerRegras()])
  if (!cartela.ok) {
    return <Alerta tipo="erro">{cartela.mensagem}</Alerta>
  }
  const { acumulado, teto, pontos_perdidos: perdidos, em_analise: emAnalise, faixas, atividade } = cartela.dados
  const pontos = acumuladoNaCartela(acumulado, teto)
  const lista = montarFaixas(pontos, faixas)
  const proxima = proximaFaixa(lista)
  const aguardandoEndereco = brindesAguardandoEndereco(lista)
  const largura = proxima === null ? 100 : Math.round((pontos / proxima.pontos) * 100)

  return (
    <>
      <div className={estilos.cabeca}>
        <div>
          <span className={estilos.rotulo}>{r.minha_cartela}</span>
          <h1>{resumo.ok ? preencher(r.ola, { nome: resumo.dados.primeiro_nome }) : r.minha_cartela}</h1>
        </div>
        {regras.ok ? (
          <span className={classes(estilos.peq, estilos.suave)}>
            {preencher(r.periodo, {
              inicio: formatarDia(regras.dados.compras_inicio),
              fim: formatarDia(regras.dados.compras_fim),
            })}
          </span>
        ) : null}
      </div>

      {aguardandoEndereco > 0 ? (
        <Alerta tipo="atencao">
          {r.aviso_endereco} <Link href="/app/perfil#endereco">{r.aviso_endereco_link}</Link>
        </Alerta>
      ) : null}

      <div className={estilos.colunas}>
        <div className={estilos.pilha}>
          <section className={classes(estilos.cartao, estilos.cartaoGrande)} aria-labelledby="pontos-titulo">
            <h2 id="pontos-titulo" className="sr-only">
              {r.acumulados}
            </h2>
            <div className={classes(estilos.linha, estilos.entre)}>
              <p className={classes(estilos.grande, 'num')}>
                {pontos} <small>{r.acumulados}</small>
              </p>
              {emAnalise > 0 ? (
                <span className={classes(estilos.status, estilos.statusAnalise)}>
                  {preencher(r.em_analise, { n: emAnalise })}
                </span>
              ) : null}
            </div>
            <dl className={estilos.numeros}>
              <div>
                <dt>{r.pontos_em_analise}</dt>
                <dd className="num">{emAnalise}</dd>
              </div>
              <div>
                <dt>{preencher(r.ate_o_teto, { teto })}</dt>
                <dd className="num">{teto - pontos}</dd>
              </div>
            </dl>
            {proxima === null ? (
              <Alerta tipo="ok">{pontos >= teto ? preencher(r.teto_atingido, { teto }) : r.faixa_todas}</Alerta>
            ) : (
              <div className={estilos.pilha}>
                <div className={classes(estilos.linha, estilos.entre, estilos.peq)}>
                  <span>
                    {preencher(r.faixa_proxima, { n: proxima.pontos })}
                    {proxima.nome === null ? null : <b> · {proxima.nome}</b>}
                  </span>
                  <b>{preencher(r.faixa_faltam, { n: proxima.faltam })}</b>
                </div>
                <div
                  className={estilos.barra}
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={proxima.pontos}
                  aria-valuenow={pontos}
                  aria-label={preencher(r.faixa_proxima, { n: proxima.pontos })}
                >
                  <span className={estilos.barraCheia} style={{ width: `${String(largura)}%` }} />
                </div>
              </div>
            )}
            {perdidos > 0 ? (
              <p className={classes(estilos.peq, estilos.suave)}>
                {preencher(r.pontos_perdidos, { n: perdidos, teto })}
              </p>
            ) : null}
            <LinkBotao href="/app/cupom" variante="destaque">
              {r.enviar_nota}
            </LinkBotao>
          </section>
          <Cartela acumulado={pontos} emAnalise={emAnalise} teto={teto} faixas={pontosDasFaixas(faixas)} />
        </div>
        <div className={estilos.pilha}>
          <Faixas acumulado={pontos} faixas={faixas} comLinkParaBrindes />
          <Atividade itens={atividade} />
        </div>
      </div>
    </>
  )
}
