import Link from 'next/link'
import { urlHttps } from '@/lib/validacao/url'
import { lerRegrasDoSite } from './dadosPublicos.ts'
import { cx } from './estilos.ts'

/**
 * Rodapé do site, como o do colega (texto e artes dele). As datas marcadas por ele como "Valor vem do serviço regras"
 * vêm do `regras` (pelo `publico()`: sem cookie nem cabeçalho, a página continua estática). O link do atendimento só
 * leva a algum lugar quando o `regras` tem o canal (`suporte_url`, P-172); até lá, o texto aparece sem destino.
 */
export async function Rodape() {
  const { suporteUrl, datas } = await lerRegrasDoSite()
  const suporte = urlHttps(suporteUrl)

  return (
    <footer className={cx('rodape')} data-grupo>
      <div className={cx('rodape__conteudo')}>
        <Link className={cx('rodape__selo')} href="/" data-anima="pop">
          <img src="/img/selo.svg" width={279} height={273} alt="Campanha Vai e Volta Baly — início" />
        </Link>
        <nav className={cx('rodape__links atraso-10')} aria-label="Rodapé" data-anima="subir">
          <b>A campanha</b>
          <Link href="/">Início</Link>
          <Link href="/#como-funciona">Como funciona</Link>
          <Link href="/#premios">Prêmios</Link>
          <Link href="/#produtos">Produtos</Link>
          <Link href="/#duvidas">Dúvidas</Link>
        </nav>
        <nav className={cx('rodape__links atraso-20')} aria-label="Documentos" data-anima="subir">
          <b>Documentos</b>
          <Link href="/regulamento">Regulamento</Link>
          <Link href="/regulamento#privacidade">Política de privacidade</Link>
          {suporte === null ? <a>Atendimento (WhatsApp)</a> : <a href={suporte}>Atendimento (WhatsApp)</a>}
        </nav>
        <div className={cx('rodape__conta atraso-30')} data-anima="subir">
          <b>Sua conta</b>
          <Link className={cx('cta-svg cta-svg--rodape')} href="/cadastro">
            <img src="/img/cta-cadastrese.svg" width={480} height={156} alt="Cadastre-se" />
          </Link>
          <Link className={cx('cta-svg cta-svg--rodape')} href="/entrar">
            <img src="/img/cta-entrar.svg" width={358} height={143} alt="Entrar" />
          </Link>
        </div>
      </div>
      <p className={cx('rodape__legal')}>
        Programa de benefícios “Vai de Baly, Energia Boa Sempre Volta”. Compras e cadastros de{' '}
        <span className={cx('dado')}>{datas.inicio}</span> a <span className={cx('dado')}>{datas.fim}</span>, até as
        23h59 (horário de Brasília). Realização: Bebidas Grassi do Brasil Ltda., CNPJ 01.731.172/0001-06. Consulte o
        regulamento completo. Imagens meramente ilustrativas. © 2026 Baly Brasil.
      </p>
    </footer>
  )
}
