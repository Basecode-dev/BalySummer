import type { Metadata } from 'next'
import Link from 'next/link'
import { lerEspecificacoesDosBrindes } from '@/components/site/dadosPublicos'
import { montarCartasDosPremios } from '@/components/site/especificacoes'
import { cx } from '@/components/site/estilos'
import { Fileira } from '@/components/site/Fileira'

/**
 * Lista de prêmios: a `premios.html` do colega, com a mesma marcação, classes e textos (decisão do responsável:
 * igual ao colega, ao pé da letra). O que muda: as 8 faixas são dado do serviço, não texto fixo: o nome, a descrição e
 * a foto vêm do que o administrador cadastra (brindes_especificacao, pela leitura pública: sem cookie nem cabeçalho, a
 * página continua estática); sem cadastro, a faixa mostra o nome do Anexo II do regulamento e a arte do colega pela
 * pontuação. O "(modelo aleatório)" do mockup não entra (exemplo; o regulamento diz que a Promotora define a cor).
 */
export const metadata: Metadata = {
  title: { absolute: 'Prêmios · Vai e Volta Baly' },
}

const CORES = ['carta--roxo', 'carta--laranja', 'carta--azul', 'carta--verde'] as const

export default async function Premios() {
  const cartas = montarCartasDosPremios(await lerEspecificacoesDosBrindes())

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
                  {...(carta.daFoto ? { referrerPolicy: 'no-referrer' as const } : {})}
                />
              )}
              <span className={cx('carta__nome')}>{carta.nome}</span>
              {carta.descricao === null ? null : <span className={cx('carta__desc')}>{carta.descricao}</span>}
            </li>
          ))}
        </ul>
        <p className={cx('cartas__nota')} data-anima="subir">
          Uma recompensa por faixa, por CPF. Entrega grátis em até 90 dias. Imagens meramente ilustrativas.
        </p>
        <Link className={cx('botao botao--azul cartas__cta')} data-anima="subir" href="/cadastro">
          Cadastre-se e comece a juntar
        </Link>
      </section>
    </main>
  )
}
