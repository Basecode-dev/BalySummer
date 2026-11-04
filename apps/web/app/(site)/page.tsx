import type { Metadata } from 'next'
import Link from 'next/link'
import { CAMPANHA, PASSOS, PERIODO } from '@/components/site/conteudo'
import { lerCatalogo, lerRegrasDoSite } from '@/components/site/dadosPublicos'
import { Duvidas } from '@/components/site/Duvidas'
import { Faixas } from '@/components/site/Faixas'
import { Fileira } from '@/components/site/Fileira'
import { TabelaDePontos } from '@/components/site/TabelaDePontos'
import { montarTabelaDePontos } from '@/components/site/agruparCatalogo'
import estilos from '@/components/site/site.module.css'

/**
 * Página inicial (CONTRATO-TELAS S1 a S4 e S6): estática, revalidada a cada 60 s. A tabela de pontos vem do
 * `catalogo` público; faixas, período e dúvidas vêm do regulamento oficial (`components/site/conteudo.ts`). Se o
 * catálogo falhar, a página lança um erro sem dado e a revalidação mantém a última versão boa (guia do front §6.2).
 */
export const revalidate = 60

export const metadata: Metadata = {
  title: { absolute: CAMPANHA },
  description: `Compre Baly, cadastre a nota fiscal e receba brindes a cada faixa de pontos. Compras e cadastros de ${PERIODO.inicio} a ${PERIODO.fim}.`,
}

export default async function Inicio() {
  const [catalogo, regras] = await Promise.all([lerCatalogo(), lerRegrasDoSite()])
  if (!catalogo.ok) throw new Error('dados_publicos_indisponiveis')
  const grupos = montarTabelaDePontos(catalogo.dados)

  return (
    <main id="conteudo">
      <section className={estilos.hero} aria-labelledby="titulo-campanha">
        <img
          className={estilos.heroFundo}
          src="/img/praia-1920.webp"
          srcSet="/img/praia-960.webp 960w, /img/praia-1440.webp 1440w, /img/praia-1920.webp 1920w, /img/praia-2880.webp 2880w"
          sizes="100vw"
          alt=""
          fetchPriority="high"
        />
        <div className={estilos.heroConteudo}>
          <div className={estilos.heroPainel}>
            <p className={estilos.rubrica}>Campanha de pontos e brindes</p>
            <h1 id="titulo-campanha" className={estilos.heroTitulo}>
              {CAMPANHA}
            </h1>
            <p className={estilos.heroTexto}>
              Compre Baly, cadastre a nota fiscal e receba um brinde a cada faixa de pontos atingida.
            </p>
            <p className={estilos.heroPeriodo}>
              Compras e cadastros de <strong>{PERIODO.inicio}</strong> a <strong>{PERIODO.fim}</strong>
            </p>
            <div className={estilos.heroBotoes}>
              <Link className={estilos.botaoGrande} href="/cadastro">
                Cadastrar agora
              </Link>
              <Link className={estilos.botaoGrandeClaro} href="/entrar">
                Já tenho cadastro
              </Link>
            </div>
          </div>
          <img
            className={estilos.heroProdutos}
            src="/img/produtos.webp"
            width={799}
            height={899}
            alt="Cooler Baly Energia Boa Sempre Volta, latas de Baly e ioiôs Baly"
          />
        </div>
      </section>
      <Fileira />

      <section className={estilos.secaoAmarela} id="como-participar" aria-labelledby="titulo-como">
        <div className={estilos.secaoConteudo}>
          <h2 id="titulo-como" className={estilos.letreiro}>
            Como participar
          </h2>
          <ol className={estilos.passos}>
            {PASSOS.map((passo, i) => (
              <li key={passo.titulo} className={estilos.passo}>
                <span className={estilos.passoNumero} aria-hidden="true">
                  {i + 1}
                </span>
                <h3 className={estilos.passoTitulo}>{passo.titulo}</h3>
                <p>{passo.texto}</p>
              </li>
            ))}
          </ol>
          <p className={estilos.acoes}>
            <Link className={estilos.botaoGrande} href="/cadastro">
              Quero participar
            </Link>
          </p>
        </div>
      </section>
      <Fileira />

      <section className={estilos.secaoLaranja} id="brindes" aria-labelledby="titulo-brindes">
        <div className={estilos.secaoConteudo}>
          <h2 id="titulo-brindes" className={estilos.letreiro}>
            Brindes por faixa
          </h2>
          <p className={estilos.subtitulo}>
            Os brindes são cumulativos: um por faixa atingida, sem desconto dos pontos. Com 200 pontos, você tem direito
            aos 8 brindes.
          </p>
          <Faixas />
          <ul className={estilos.notas}>
            <li>Limite de 200 pontos por CPF em toda a campanha (cláusula 6.6).</li>
            <li>
              Os ioiôs são do mesmo modelo; a cor é definida pela Promotora, sem escolha pelo participante (cláusula
              8.3).
            </li>
            <li>
              Concessão automática, sem pedir resgate, e postagem em até 30 dias corridos depois da confirmação da
              faixa, sem custo de frete (cláusulas 8.7, 9.2 e 9.5).
            </li>
          </ul>
          <p className={estilos.acoes}>
            <Link className={estilos.botaoGrandeAzul} href="/premios">
              Ver os brindes em detalhe
            </Link>
          </p>
        </div>
      </section>
      <Fileira />

      <section className={estilos.secaoCreme} id="produtos" aria-labelledby="titulo-produtos">
        <div className={estilos.secaoConteudo}>
          <h2 id="titulo-produtos" className={estilos.letreiro}>
            Produtos participantes
          </h2>
          <p className={estilos.subtitulo}>
            Pontos por unidade comprada (cláusula 6.2 e Anexo I do regulamento). Produtos, sabores e apresentações fora
            desta lista não geram pontos (cláusula 6.8).
          </p>
          <TabelaDePontos grupos={grupos} />
        </div>
      </section>
      <Fileira />

      <section className={estilos.secaoAzul} id="antes-de-participar" aria-labelledby="titulo-antes">
        <div className={estilos.secaoConteudo}>
          <h2 id="titulo-antes" className={estilos.letreiro}>
            Antes de participar
          </h2>
          <ul className={estilos.quadros}>
            <li className={estilos.quadro}>
              <h3>Quem pode participar</h3>
              <p>
                Pessoas físicas maiores de 18 anos, residentes no Brasil, com CPF. Uma conta por CPF (cláusulas 5.1 e
                5.4).
              </p>
            </li>
            <li className={estilos.quadro}>
              <h3>Período</h3>
              <p>
                Compras, cadastro das notas fiscais e acúmulo de pontos de {PERIODO.inicio} a {PERIODO.fim} (cláusula
                4.1).
              </p>
            </li>
            <li className={estilos.quadro}>
              <h3>Guarde a sua nota fiscal</h3>
              <p>
                A Promotora pode pedir a nota fiscal original para conferir a participação. Cada nota fiscal vale uma
                única vez (cláusulas 5.2, 7.2 e 7.4).
              </p>
            </li>
          </ul>
        </div>
      </section>
      <Fileira />

      <section className={estilos.secaoVerde} id="duvidas" aria-labelledby="titulo-duvidas">
        <div className={estilos.secaoConteudoEstreito}>
          <h2 id="titulo-duvidas" className={estilos.letreiro}>
            Dúvidas frequentes
          </h2>
          <Duvidas suporteUrl={regras.suporteUrl} modelosAceitos={regras.modelosAceitos} />
          <p className={estilos.acoes}>
            <Link className={estilos.botaoGrandeClaro} href="/regulamento">
              Ler o regulamento
            </Link>
            <Link className={estilos.botaoGrande} href="/cadastro">
              Cadastre-se
            </Link>
          </p>
        </div>
      </section>
    </main>
  )
}
