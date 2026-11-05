import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import Link from 'next/link'
import { urlDeAtendimento } from '@/lib/validacao/url'
import { lerRegrasDoSite } from '@/components/site/dadosPublicos'
import { cx } from '@/components/site/estilos'
import { Fileira } from '@/components/site/Fileira'
import { Gavetas } from '@/components/site/Gavetas'
import { BotaoListaDePremios, JanelaListaDePremios } from '@/components/site/ListaDePremios'

/**
 * Página inicial: a `index.html` do colega, com a mesma marcação, classes, artes e textos (decisão do responsável de
 * 04/11: igual ao colega, ao pé da letra). O que muda: as datas que ele marca como "Valor vem do serviço regras" vêm
 * do `regras` (pelo `publico()`, página estática revalidada a cada 60 s); o botão do WhatsApp só leva a algum lugar
 * quando o `regras` tem o canal (P-172); sem estilo nem script inline (atrasos em classes; comportamento em
 * `Gavetas`, `ListaDePremios` e `Revelar`).
 */
export const revalidate = 60

export const metadata: Metadata = {
  title: { absolute: 'Vai e Volta · Baly' },
}

/**
 * Valor que o colega marca como `<span class="dado" title="Valor vem do serviço regras">`: no CSS dele, `.dado` só
 * aparece nesses valores (todos com o mesmo `title`), então é marcação do mockup e sai, como o seletor de estado; o
 * valor fica como texto corrido.
 */
function Dado({ children }: { readonly children: string }) {
  return <span>{children}</span>
}

export default async function Inicio() {
  const { datas, suporteUrl } = await lerRegrasDoSite()
  const suporte = urlDeAtendimento(suporteUrl)

  return (
    <main id="conteudo" className={cx('pagina')}>
      <section className={cx('hero naCarga')}>
        <img
          className={cx('hero__fundo')}
          src="/img/praia-1920.webp"
          srcSet="/img/praia-960.webp 960w, /img/praia-1440.webp 1440w, /img/praia-1920.webp 1920w, /img/praia-2880.webp 2880w"
          sizes="100vw"
          alt=""
          fetchPriority="high"
        />
        <div className={cx('hero__palco')}>
          <h1 className="sr-only">
            Campanha Vai e Volta Baly: compre Baly, cadastre seus cupons e desbloqueie recompensas
          </h1>
          <img
            className={cx('hero__selo atraso-15')}
            data-anima="pop"
            src="/img/selo.svg"
            width={279}
            height={273}
            alt="Baly Energy Drink · Campanha Vai e Volta · Compre e troque"
          />
          <div className={cx('hero__chamada')}>
            <img
              className={cx('hero__frase atraso-30')}
              data-anima="cair"
              src="/img/frase.png"
              width={196}
              height={39}
              alt="É rápido e fácil!"
            />
            <img
              className={cx('hero__titulo atraso-40')}
              data-anima="cair"
              src="/img/titulo.png"
              width={262}
              height={50}
              alt="Participe aqui"
            />
            <div className={cx('hero__botoes')}>
              <Link className={cx('hero__botao hero__botao--cadastrar atraso-55')} data-anima="subir" href="/cadastro">
                <img src="/img/botao-cadastrar.png" width={396} height={78} alt="Cadastrar agora" />
              </Link>
              <Link className={cx('hero__botao hero__botao--entrar atraso-65')} data-anima="subir" href="/entrar">
                <img src="/img/botao-ja-tenho.png" width={410} height={78} alt="Já tenho cadastro" />
              </Link>
            </div>
            <img
              className={cx('hero__produtos atraso-80')}
              data-anima="pop"
              src="/img/produtos.webp"
              alt="Cooler Baly, latas de Baly Energy Drink e ioiôs"
            />
          </div>
        </div>
      </section>
      <Fileira naCarga />

      <section className={cx('como')} id="como-funciona" aria-labelledby="como-titulo" data-grupo>
        <div className={cx('como__palco')}>
          <h2 className={cx('como__titulo')} id="como-titulo" data-anima="cair">
            <img src="/img/como/titulo.svg" width={619} height={139} alt="Como participar?" />
          </h2>
          <svg className={cx('como__trilha')} viewBox="0 0 840 320" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <mask id="revela-desktop" maskUnits="userSpaceOnUse" x="0" y="0" width="840" height="320">
                <path className={cx('revela atraso-45')} pathLength="1" d="M212 130 Q238 122 265 126" />
                <path className={cx('revela atraso-95')} pathLength="1" d="M395 138 Q425 150 457 150" />
                <path className={cx('revela atraso-145')} pathLength="1" d="M575 160 Q602 156 630 154" />
              </mask>
            </defs>
            <g mask="url(#revela-desktop)">
              <path d="M212 130 Q238 122 265 126" />
              <path d="M395 138 Q425 150 457 150" />
              <path d="M575 160 Q602 156 630 154" />
            </g>
          </svg>
          <div className={cx('como__percurso')}>
            <svg className={cx('como__trilha como__trilha--mobile')} viewBox="0 0 360 545" aria-hidden="true">
              <defs>
                <mask id="revela-mobile" maskUnits="userSpaceOnUse" x="0" y="0" width="360" height="545">
                  <path
                    className={cx('revela atraso-35 duracao-160')}
                    pathLength="1"
                    d="M100 56 C 100 140, 275 95, 275 177 C 275 262, 102 228, 102 308 C 102 398, 256 368, 256 452"
                  />
                </mask>
              </defs>
              <path
                mask="url(#revela-mobile)"
                d="M100 56 C 100 140, 275 95, 275 177 C 275 262, 102 228, 102 308 C 102 398, 256 368, 256 452"
              />
            </svg>
            <ol className={cx('como__passos')}>
              <li className={cx('passo passo--compre atraso-20')} data-anima="pop">
                <span className={cx('passo__forma')} />
                <img className={cx('passo__texto')} src="/img/como/compre.svg" alt="1. Compre Baly" />
              </li>
              <li className={cx('passo passo--cadastre atraso-70')} data-anima="pop">
                <span className={cx('passo__forma')} />
                <img className={cx('passo__texto')} src="/img/como/cadastre.svg" alt="2. Cadastre sua nota" />
              </li>
              <li className={cx('passo passo--acumule atraso-120')} data-anima="pop">
                <span className={cx('passo__forma')} />
                <img className={cx('passo__texto')} src="/img/como/acumule.svg" alt="3. Acumule pontos" />
              </li>
              <li className={cx('passo passo--desbloqueie atraso-170')} data-anima="pop">
                <span className={cx('passo__forma')} />
                <img className={cx('passo__texto')} src="/img/como/desbloqueie.svg" alt="4. Desbloqueie seus prêmios" />
              </li>
            </ol>
          </div>
          <Link className={cx('como__cta atraso-205')} data-anima="subir" href="/cadastro">
            <img src="/img/como/cta.svg" width={456} height={78} alt="Clique aqui e participe" />
          </Link>
        </div>
      </section>

      <Fileira />
      <section className={cx('exclusivos')} id="premios" aria-labelledby="t-premios" data-grupo>
        <div className={cx('exclusivos__conteudo')}>
          <div className={cx('exclusivos__texto')}>
            <h2 className={cx('exclusivos__titulo')} id="t-premios" data-anima="pop">
              <img src="/img/premios/titulo.svg" width={1015} height={492} alt="Troque pontos por prêmios exclusivos" />
            </h2>
            <BotaoListaDePremios />
          </div>
          <img
            className={cx('exclusivos__produtos atraso-20')}
            data-anima="subir"
            src="/img/premios/premios.webp"
            srcSet="/img/premios/premios-480.webp 480w, /img/premios/premios.webp 875w"
            sizes="(min-width: 768px) 40vw, 94vw"
            width={875}
            height={752}
            loading="lazy"
            alt="Prêmios da campanha: cooler Baly, maleta Baly, latas de Baly Energy Drink e ioiôs Baly"
          />
        </div>
        <JanelaListaDePremios />
      </section>
      <Fileira />
      <section className={cx('secao secao--papel')} id="produtos" aria-labelledby="t-produtos" data-grupo>
        <div className={cx('secao__conteudo')}>
          <header className={cx('secao__topo')}>
            <h2 className={cx('produtos__titulo')} id="t-produtos" data-anima="pop">
              <img src="/img/produtos-titulo.svg" width={747} height={367} alt="Produtos participantes" />
            </h2>
            <p className={cx('subtitulo atraso-10')} data-anima="subir">
              Veja quantos pontos cada Baly vale e junte para desbloquear as recompensas.
            </p>
          </header>
          <ul className={cx('cardapios')}>
            <li className={cx('cardapio cardapio--azul')} data-anima="subir">
              <h3 className={cx('cardapio__nome')}>
                <img src="/img/pontos-1.svg" width={186} height={92} alt="1 ponto" />
              </h3>
              <div className={cx('cardapio__foto')}>Foto das embalagens</div>
              <p className={cx('cardapio__desc')}>Baly Sabores em garrafa de 1 L ou 2 L</p>
            </li>
            <li className={cx('cardapio cardapio--verde')} data-anima="subir">
              <h3 className={cx('cardapio__nome')}>
                <img src="/img/pontos-2.svg" width={215} height={93} alt="2 pontos" />
              </h3>
              <div className={cx('cardapio__foto')}>Foto das embalagens</div>
              <p className={cx('cardapio__desc')}>Baly Sabores em lata de 250 ml ou 473 ml</p>
            </li>
            <li className={cx('cardapio cardapio--roxo')} data-anima="subir">
              <h3 className={cx('cardapio__nome')}>
                <img src="/img/pontos-3.svg" width={218} height={93} alt="3 pontos" />
              </h3>
              <div className={cx('cardapio__foto')}>Foto das embalagens</div>
              <p className={cx('cardapio__desc')}>
                Baly Tradicional ou Limão em garrafa de 2 L ou lata de 473 ml e 250 ml
              </p>
            </li>
          </ul>
          <p className={cx('produtos__nota')} data-anima="subir">
            “Sabores” são todos os sabores Baly, exceto Tradicional e Limão. Versões com e sem açúcar contam igual.
            Confira a <Link href="/regulamento#anexo">lista completa de produtos participantes</Link>.
          </p>
        </div>
      </section>
      <Fileira />
      <section className={cx('secao secao--verde')} id="duvidas" aria-labelledby="t-duvidas" data-grupo>
        <div className={cx('secao__conteudo secao__conteudo--estreito')}>
          <header className={cx('secao__topo')}>
            <h2 className={cx('duvidas__titulo')} id="t-duvidas" data-anima="pop">
              <img src="/img/duvidas-titulo.svg" width={520} height={310} alt="Dúvidas — perguntas frequentes" />
            </h2>
            <p className={cx('subtitulo atraso-10')} data-anima="subir">
              As perguntas mais comuns sobre a campanha. Não achou a sua? Fale com o atendimento.
            </p>
          </header>
          <Gavetas>
            <Gaveta numero="01" pergunta="Quem pode participar?">
              Pessoas físicas maiores de 18 anos, com CPF e residentes no Brasil. É um cadastro por CPF. Pessoas
              envolvidas na execução do programa não participam.
            </Gaveta>
            <Gaveta numero="02" pergunta="Até quando vale?">
              Compras feitas de <Dado>{datas.inicio}</Dado> a <Dado>{datas.fim}</Dado>. O cadastro dos cupons vai até{' '}
              <Dado>{datas.cadastroFim}</Dado>, às 23h59 (horário de Brasília).
            </Gaveta>
            <Gaveta numero="03" pergunta="Quais compras valem?">
              Compras de produtos Baly participantes em lojas físicas ou on-line de todo o Brasil, com documento fiscal
              eletrônico válido (cupom NFC-e ou nota NF-e). Cada documento vale uma única vez.
            </Gaveta>
            <Gaveta numero="04" pergunta="Quando os pontos entram?">
              Depois da validação do documento fiscal, em até <Dado>5</Dado> dias úteis. Enquanto isso, eles aparecem
              como “em análise” na sua cartela.
            </Gaveta>
            <Gaveta numero="05" pergunta="Os pontos são descontados quando eu ganho uma recompensa?">
              Não. Cada faixa atingida desbloqueia uma recompensa e seus pontos continuam na cartela. As faixas são
              cumulativas: chegando a 200 pontos, você recebe as 8 recompensas, uma de cada faixa.
            </Gaveta>
            <Gaveta numero="06" pergunta="E se eu passar de 200 pontos?">
              A cartela vai até 200 pontos. Pontos acima disso não geram recompensas extras e não viram dinheiro,
              crédito ou desconto.
            </Gaveta>
            <Gaveta numero="07" pergunta="Como recebo a recompensa?">
              Em casa, sem custo de frete, em até <Dado>90</Dado> dias depois do desbloqueio. Você confirma o endereço e
              acompanha a entrega pela sua área.
            </Gaveta>
            <Gaveta numero="08" pergunta="Meu cupom foi recusado. E agora?">
              Você vê o motivo no histórico e pode pedir revisão em até <Dado>10</Dado> dias úteis. A resposta sai em
              até <Dado>5</Dado> dias úteis.
            </Gaveta>
            <Gaveta numero="09" pergunta="Como falo com o atendimento?">
              Pelos canais oficiais do programa. Tenha o protocolo em mãos e nunca envie sua senha. Para assuntos de
              dados pessoais, escreva para sac@baly.com.br.
            </Gaveta>
          </Gavetas>
          <div className={cx('secao__acoes atraso-50')} data-anima="subir">
            <Link className={cx('cta-svg cta-svg--faq')} href="/regulamento">
              <img src="/img/cta-regulamento.svg" width={672} height={156} alt="Ler o regulamento" />
            </Link>
            {suporte === null ? (
              <a className={cx('cta-svg cta-svg--faq')}>
                <img src="/img/cta-whatsapp.svg" width={672} height={156} alt="Falar no WhatsApp" />
              </a>
            ) : (
              <a className={cx('cta-svg cta-svg--faq')} href={suporte}>
                <img src="/img/cta-whatsapp.svg" width={672} height={156} alt="Falar no WhatsApp" />
              </a>
            )}
          </div>
        </div>
      </section>
    </main>
  )
}

function Gaveta({
  numero,
  pergunta,
  children,
}: {
  readonly numero: string
  readonly pergunta: string
  readonly children: ReactNode
}) {
  return (
    <details className={cx('faq')} data-anima="subir">
      <summary>
        <span className={cx('faq__num')}>{numero}</span>
        <span className={cx('faq__pergunta')}>{pergunta}</span>
        <span className={cx('faq__icone')} aria-hidden="true" />
      </summary>
      <div className={cx('faq__corpo')}>
        <p>{children}</p>
      </div>
    </details>
  )
}
