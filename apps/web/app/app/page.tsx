import type { CSSProperties } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { connection } from 'next/server'
import { Atividade } from '@/components/app/Atividade'
import { Cartela } from '@/components/app/Cartela'
import { cx } from '@/components/app/colega'
import { Icone } from '@/components/app/Icone'
import { acumuladoNaCartela, montarFaixas, pontosDasFaixas, proximaFaixa } from '@/lib/cartela/faixas'
import {
  aguardaEnderecoECelular,
  fotosDasFaixas,
  imagemDaFaixa,
  pedeCorrecao,
  progressoAteAFaixa,
} from '@/lib/cartela/recompensas'
import { lerCartela, lerDatasDaCampanha, lerResumo } from '@/lib/dados/participante'
import { rotulosDoParticipante as r } from '@/lib/mensagens'

export const metadata: Metadata = { title: 'Minha cartela' }

const g = (valor: string): CSSProperties => ({ '--g': valor }) as CSSProperties

/**
 * Minha cartela (A4 a A7, S-09), portada 1:1 do `app.html` do colega. Os três estados dele vêm dos dados: "Com pontos"
 * (pontos ou cupom em análise), "Sem cupons" (nada ainda) e "Cartela completa" (todas as faixas atingidas). O cartão
 * "Recompensa desbloqueada!" aparece quando há brinde aguardando o endereço e o celular no perfil (S-12, regulamento
 * vs3: sem confirmação; com os dois, ele segue sozinho para o envio) e leva ao Perfil; o devolvido pelo auditor vem
 * antes, como "Correção pedida", com o texto do que corrigir. `conta.resumo` (o mesmo do
 * layout, pelo `cache()`) ∥ `cartela`.
 */
export default async function Inicio() {
  await connection()
  const [resumo, cartela, datas] = await Promise.all([lerResumo(), lerCartela(), lerDatasDaCampanha()])
  const nome = resumo.ok ? resumo.dados.primeiro_nome : null

  const cabeca = (
    <div className={cx('cabeca')}>
      <div>
        <span className={cx('rotulo')}>Minha cartela</span>
        <h1>{nome === null ? 'Minha cartela' : `Olá, ${nome}`}</h1>
      </div>
      <span className={cx('peq suave')}>
        Compras e cadastros de {datas.inicio} a {datas.fim}
      </span>
    </div>
  )

  if (!cartela.ok) {
    return (
      <>
        {cabeca}
        <div className={cx('aviso aviso--erro')} role="status">
          <Icone nome="alerta" />
          <div>{cartela.mensagem}</div>
        </div>
      </>
    )
  }

  const { acumulado, teto, pontos_perdidos: perdidos, em_analise: emAnalise, faixas, atividade } = cartela.dados
  const pontos = acumuladoNaCartela(acumulado, teto)
  const lista = montarFaixas(pontos, faixas)
  const proxima = proximaFaixa(lista)
  const desbloqueadas = lista.filter((f) => f.atingida).length
  const semCupons = pontos === 0 && emAnalise === 0
  const todas = proxima === null
  // O devolvido pelo auditor vem primeiro (há o que corrigir); depois, a faixa mais alta que aguarda o perfil.
  const aguardando = [...faixas]
    .filter((f) => aguardaEnderecoECelular(f.brinde?.status))
    .sort((a, b) => b.faixa_pontos - a.faixa_pontos)
  const liberada = aguardando.find((f) => pedeCorrecao(f.brinde?.status, f.brinde?.correcao)) ?? aguardando.at(0)
  const correcao =
    liberada !== undefined && pedeCorrecao(liberada.brinde?.status, liberada.brinde?.correcao)
      ? (liberada.brinde?.correcao ?? null)
      : null
  const imagemLiberada = liberada === undefined ? null : imagemDaFaixa(liberada.faixa_pontos, liberada.imagem_url)

  const faixaDaBarra =
    proxima === null ? null : (
      <div className={cx('pilha')} style={g('8px')}>
        <div className={cx('linha entre peq')}>
          <span>
            {desbloqueadas === 0 ? 'Primeira faixa: ' : 'Próxima faixa: '}
            {proxima.nome === null ? (
              `${String(proxima.pontos)} pts`
            ) : (
              <>
                <b>{proxima.nome}</b> ({proxima.pontos} pts)
              </>
            )}
          </span>
          <b>Faltam {proxima.faltam}</b>
        </div>
        <div
          className={cx('barra')}
          role="progressbar"
          aria-valuenow={progressoAteAFaixa(pontos, proxima.pontos)}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <span style={{ width: `${String(progressoAteAFaixa(pontos, proxima.pontos))}%` }} />
        </div>
      </div>
    )

  return (
    <>
      {cabeca}
      <div className={cx('colunas')}>
        <div className={cx('pilha')} style={g('20px')}>
          <section className={cx('cartao cartao--grande pilha')} style={g('18px')} aria-labelledby="t-saldo">
            <h2 id="t-saldo" className={cx('sr')}>
              Pontos
            </h2>
            {todas ? (
              <>
                <p className={cx('grande num')}>
                  {pontos} <small>pontos</small>
                </p>
                <p className={cx('suave')}>validados na sua cartela</p>
                <div className={cx('aviso aviso--ok')} role="status">
                  <Icone nome="check" />
                  <div>
                    Você atingiu as {lista.length} faixas! Pontos acima de {teto} não geram recompensas adicionais.
                    {perdidos > 0 ? (
                      <p className={cx('mini')}>
                        {perdidos} {perdidos === 1 ? 'ponto passou' : 'pontos passaram'} do limite de {teto} e não{' '}
                        {perdidos === 1 ? 'conta' : 'contam'}.
                      </p>
                    ) : null}
                  </div>
                </div>
              </>
            ) : semCupons ? (
              <>
                <p className={cx('grande num')}>
                  0 <small>pontos</small>
                </p>
                <p className={cx('suave')}>validados na sua cartela</p>
                {faixaDaBarra}
              </>
            ) : (
              <>
                <div className={cx('linha entre')} style={{ alignItems: 'flex-end' }}>
                  <p className={cx('grande num')}>
                    {pontos} <small>pontos</small>
                  </p>
                  {emAnalise > 0 ? <span className={cx('status status--analise')}>+{emAnalise} em análise</span> : null}
                </div>
                <p className={cx('suave')}>validados na sua cartela</p>
                <div className={cx('numeros')}>
                  <div>
                    <b className={cx('num')}>{desbloqueadas}</b>
                    <span>{desbloqueadas === 1 ? 'recompensa desbloqueada' : 'recompensas desbloqueadas'}</span>
                  </div>
                  <div>
                    <b className={cx('num')}>{emAnalise}</b>
                    <span>{emAnalise === 1 ? 'ponto em análise' : 'pontos em análise'}</span>
                  </div>
                  <div>
                    <b className={cx('num')}>{Math.max(0, teto - pontos)}</b>
                    <span>até completar {teto}</span>
                  </div>
                </div>
                {faixaDaBarra}
              </>
            )}
            <Link className={cx('botao botao--destaque')} href="/app/cupom">
              <Icone nome="mais" />
              Cadastrar cupom
            </Link>
          </section>

          {liberada === undefined ? null : (
            <section className={cx('cartao liberado')}>
              {imagemLiberada === null ? (
                <span />
              ) : (
                <img src={imagemLiberada} width={407} height={560} alt="" referrerPolicy="no-referrer" />
              )}
              {correcao === null ? (
                <div>
                  <b>Recompensa desbloqueada!</b>
                  <p className={cx('peq suave')}>
                    Você atingiu a faixa de {liberada.faixa_pontos} pontos: {liberada.nome}. Cadastre o endereço e o
                    celular no seu Perfil para receber em casa, sem custo.
                  </p>
                </div>
              ) : (
                <div>
                  <b>{r.brinde_correcao_selo}</b>
                  <p className={cx('peq')}>
                    {liberada.nome} · faixa de {liberada.faixa_pontos} pontos. <b>{r.brinde_correcao_titulo}</b>{' '}
                    {correcao}
                  </p>
                  <p className={cx('peq suave')}>{r.brinde_correcao_dica}</p>
                </div>
              )}
              <Link className={cx('botao botao--destaque botao--peq')} href="/app/perfil">
                {correcao === null ? r.brinde_completar_perfil : r.brinde_corrigir_perfil}
              </Link>
            </section>
          )}

          <Cartela
            acumulado={pontos}
            emAnalise={emAnalise}
            teto={teto}
            faixas={pontosDasFaixas(faixas)}
            fotos={fotosDasFaixas(faixas)}
          />
        </div>

        <Atividade itens={atividade} />
      </div>
    </>
  )
}
