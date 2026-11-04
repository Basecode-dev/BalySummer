import Link from 'next/link'
import { CAMPANHA, PERIODO, POLITICA_DE_PRIVACIDADE_URL, PROMOTORA, REGULAMENTO_PDF } from './conteudo.ts'
import { lerRegrasDoSite } from './dadosPublicos.ts'
import { LinksLegais } from './LinksLegais.tsx'
import estilos from './site.module.css'

/**
 * Rodapé do site: promotora (cláusula 1), período (4.1), regulamento e, só quando houver o dado, atendimento e
 * privacidade (P-172). Lê o `regras` pelo `publico()` (sem cookie nem cabeçalho: a página continua estática). Se a
 * leitura falhar, o rodapé sai sem o link de atendimento, que é opcional; o resto é fixo.
 */
export async function Rodape() {
  const { suporteUrl } = await lerRegrasDoSite()

  return (
    <footer className={estilos.rodape}>
      <div className={estilos.rodapeConteudo}>
        <p className={estilos.rodapeMarca}>
          <span className={estilos.marcaBaly}>Baly</span>
          <span>Energia Boa Sempre Volta</span>
        </p>
        <nav className={estilos.rodapeColuna} aria-label="A campanha">
          <p className={estilos.rodapeTitulo}>A campanha</p>
          <Link href="/">Início</Link>
          <Link href="/#como-participar">Como participar</Link>
          <Link href="/premios">Brindes</Link>
          <Link href="/#produtos">Produtos</Link>
          <Link href="/#duvidas">Dúvidas</Link>
        </nav>
        <nav className={estilos.rodapeColuna} aria-label="Documentos">
          <p className={estilos.rodapeTitulo}>Documentos</p>
          <Link href="/regulamento">Regulamento</Link>
          <a href={REGULAMENTO_PDF.href}>Regulamento em PDF</a>
          <LinksLegais suporteUrl={suporteUrl} privacidadeUrl={POLITICA_DE_PRIVACIDADE_URL} />
        </nav>
        <nav className={estilos.rodapeColuna} aria-label="Sua conta">
          <p className={estilos.rodapeTitulo}>Sua conta</p>
          <Link href="/cadastro">Cadastre-se</Link>
          <Link href="/entrar">Entrar</Link>
          <Link href="/recuperar-senha">Esqueci minha senha</Link>
        </nav>
      </div>
      <p className={estilos.rodapeLegal}>
        Campanha “{CAMPANHA}”. Compras e cadastros das notas fiscais de {PERIODO.inicio} a {PERIODO.fim}. Promotora:{' '}
        {PROMOTORA.razao}, CNPJ {PROMOTORA.cnpj}, {PROMOTORA.endereco}. Consulte o{' '}
        <Link href="/regulamento">regulamento</Link>.
      </p>
    </footer>
  )
}
