import type { Metadata } from 'next'
import Link from 'next/link'
import { lerBrindesDoSite } from '@/components/site/dadosPublicos'
import { montarCartasDosPremios } from '@/components/site/especificacoes'
import { cx } from '@/components/site/estilos'
import { Fileira } from '@/components/site/Fileira'

/**
 * Lista de prêmios: a `premios.html` do colega, com a mesma marcação, classes e textos (decisão do responsável:
 * igual ao colega, ao pé da letra). Cada carta tem os pontos, a foto do brinde (08/11, pedido do responsável: só com o
 * nome ficava feio) e o nome. Nome e foto são dados do serviço: o que o administrador cadastra (brindes_especificacao,
 * pela leitura pública: sem cookie nem cabeçalho, a página continua estática); sem cadastro, o nome do Anexo II e a
 * arte do colega (a mesma da cartela). A descrição fica só no `/app` (Recompensas). O "(modelo aleatório)" do mockup
 * não entra (exemplo; o regulamento diz que a Promotora define a cor).
 */
export const metadata: Metadata = {
  title: { absolute: 'Prêmios · Vai e Volta Baly' },
}

const CORES = ['carta--roxo', 'carta--laranja', 'carta--azul', 'carta--verde'] as const

export default async function Premios() {
  const { nomes, imagens } = await lerBrindesDoSite()
  const cartas = montarCartasDosPremios(nomes, imagens)

  return (
    <main id="conteudo" className={cx('pagina')}>
      <section className={cx('faixa-topo naCarga')}>
        <div className={cx('faixa-topo__conteudo')}>
          <div className={cx('letreiro')} data-anima="subir">
            <span className={cx('letreiro__num')}>Nº 02</span>
            <span className={cx('letreiro__rubrica')}>Recompensas por faixa</span>
            <h1 className={cx('letreiro__titulo')}>Lista de prêmios</h1>
          </div>
          <p className={cx('subtitulo atraso-10')} data-anima="subir">
            Cada faixa de pontos desbloqueia uma recompensa, sem descontar seus pontos. Chegando a 200, você leva as 8.
          </p>
        </div>
      </section>
      <Fileira naCarga atrasoNaCarga={false} />
      <section className={cx('cartas')} data-grupo>
        <ul className={cx('cartas__lista')}>
          {cartas.map((carta, i) => (
            <li key={carta.pontos} className={cx(`carta ${CORES[i % CORES.length] ?? ''}`)} data-anima="subir">
              <span className={cx('carta__pts')}>
                <b>{carta.pontos}</b> pontos
              </span>
              {carta.imagem === null ? null : (
                <img
                  className={cx('carta__foto')}
                  src={carta.imagem}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                />
              )}
              <span className={cx('carta__nome')}>{carta.nome}</span>
            </li>
          ))}
        </ul>
        <p className={cx('cartas__nota')} data-anima="subir">
          Uma recompensa por faixa, por CPF. Frete grátis, com postagem em até 30 dias após a confirmação do resgate.
          Imagens meramente ilustrativas.
        </p>
        <Link className={cx('botao botao--azul cartas__cta')} data-anima="subir" href="/cadastro">
          Cadastre-se e comece a juntar
        </Link>
      </section>
    </main>
  )
}
