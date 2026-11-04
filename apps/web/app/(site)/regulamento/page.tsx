import type { Metadata } from 'next'
import { CAMPANHA, PERIODO, PROMOTORA, REGULAMENTO_PDF, tituloDaPagina } from '@/components/site/conteudo'
import { Fileira } from '@/components/site/Fileira'
import estilos from '@/components/site/site.module.css'

/**
 * Regulamento (S5): publica o **PDF oficial sem nenhuma alteração** (`public/regulamento.pdf`, idêntico ao original;
 * S-09, decisão 6). Sem transcrição e sem `<iframe>`/`<object>` (a CSP bloqueia): link direto para abrir e baixar.
 */
export const metadata: Metadata = {
  title: tituloDaPagina('Regulamento'),
  description: `Regulamento oficial da campanha ${CAMPANHA}, em PDF.`,
}

export default function Regulamento() {
  return (
    <main id="conteudo">
      <section className={estilos.faixaTopo} aria-labelledby="titulo-regulamento">
        <div className={estilos.faixaTopoConteudo}>
          <p className={estilos.rubrica}>Programa de pontos e recompensas</p>
          <h1 id="titulo-regulamento" className={estilos.letreiro}>
            Regulamento
          </h1>
          <p className={estilos.subtitulo}>{CAMPANHA}</p>
        </div>
      </section>
      <Fileira />
      <section className={estilos.secaoCreme} aria-labelledby="titulo-documento">
        <div className={estilos.documento}>
          <h2 id="titulo-documento">Regulamento oficial</h2>
          <dl className={estilos.dados}>
            <dt>Campanha</dt>
            <dd>{CAMPANHA}</dd>
            <dt>Período</dt>
            <dd>
              Compras, cadastro das notas fiscais e acúmulo de pontos de {PERIODO.inicio} a {PERIODO.fim}
            </dd>
            <dt>Promotora</dt>
            <dd>
              {PROMOTORA.razao}, CNPJ {PROMOTORA.cnpj}
              <br />
              {PROMOTORA.endereco}
            </dd>
          </dl>
          <p>
            Participar da campanha implica conhecer e aceitar as condições do regulamento (cláusula 5.6). Ele fica
            disponível neste site durante todo o período de participação (cláusula 12.8).
          </p>
          <p className={estilos.acoes}>
            <a className={estilos.botaoGrandeAzul} href={REGULAMENTO_PDF.href}>
              Abrir o regulamento
            </a>
            <a
              className={estilos.botaoGrandeClaro}
              href={REGULAMENTO_PDF.href}
              download="regulamento-baly-energia-boa-sempre-volta.pdf"
            >
              Baixar o PDF
            </a>
          </p>
          <p className={estilos.clausula}>Arquivo em {REGULAMENTO_PDF.tamanho}.</p>
        </div>
      </section>
    </main>
  )
}
