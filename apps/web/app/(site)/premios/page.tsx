import type { Metadata } from 'next'
import Link from 'next/link'
import { PERIODO, REGRAS_DOS_BRINDES, tituloDaPagina } from '@/components/site/conteudo'
import { lerEspecificacoesDosBrindes } from '@/components/site/dadosPublicos'
import { Faixas } from '@/components/site/Faixas'
import { Fileira } from '@/components/site/Fileira'
import estilos from '@/components/site/site.module.css'

/**
 * Brindes por faixa (S2, versão do regulamento oficial: cláusula 8, 9 e Anexo II). Estática (revalidada a cada 60 s
 * pelo layout); sem estoque e sem "esgotado" (o direito ao brinde não depende disso no regulamento). Os nomes e as
 * regras são os do PDF; do banco vêm só a descrição e a foto de cada faixa, cadastradas pelo administrador
 * (brindes_especificacao), pela leitura pública (sem cookie nem cabeçalho).
 */
export const metadata: Metadata = {
  title: tituloDaPagina('Brindes'),
  description: 'As 8 faixas de pontos e os brindes da campanha, como no regulamento oficial.',
}

export default async function Premios() {
  const especificacoes = await lerEspecificacoesDosBrindes()
  return (
    <main id="conteudo">
      <section className={estilos.faixaTopo} aria-labelledby="titulo-premios">
        <div className={estilos.faixaTopoConteudo}>
          <p className={estilos.rubrica}>Cláusula 8 e Anexo II do regulamento</p>
          <h1 id="titulo-premios" className={estilos.letreiro}>
            Brindes por faixa
          </h1>
          <p className={estilos.subtitulo}>
            Os pontos servem para identificar as faixas atingidas. A cada faixa, o brinde é concedido automaticamente,
            sem pedido de resgate e sem desconto dos pontos.
          </p>
        </div>
      </section>
      <Fileira />
      <section className={estilos.secaoCreme} aria-labelledby="titulo-faixas">
        <div className={estilos.secaoConteudo}>
          <h2 id="titulo-faixas" className="sr-only">
            As 8 faixas
          </h2>
          <Faixas comFoto especificacoes={especificacoes} />
          <p className={estilos.subtitulo}>Imagens meramente ilustrativas.</p>
        </div>
      </section>
      <section className={estilos.secaoAzul} aria-labelledby="titulo-regras-brindes">
        <div className={estilos.secaoConteudoEstreito}>
          <h2 id="titulo-regras-brindes" className={estilos.letreiro}>
            Como funcionam
          </h2>
          <ul className={estilos.listaDeRegras}>
            {REGRAS_DOS_BRINDES.map((regra) => (
              <li key={regra.clausula}>
                {regra.texto} <span className={estilos.clausula}>(Cláusula {regra.clausula}.)</span>
              </li>
            ))}
          </ul>
          <p className={estilos.subtitulo}>
            Compras e cadastros das notas fiscais de {PERIODO.inicio} a {PERIODO.fim}.
          </p>
          <p className={estilos.acoes}>
            <Link className={estilos.botaoGrande} href="/cadastro">
              Cadastre-se e comece a juntar
            </Link>
            <Link className={estilos.botaoGrandeClaro} href="/regulamento">
              Ler o regulamento
            </Link>
          </p>
        </div>
      </section>
    </main>
  )
}
