import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { REGULAMENTO_PDF } from '@/components/site/conteudo'
import { cx } from '@/components/site/estilos'
import { PedidosLgpdDoSite } from '@/components/site/PedidosLgpdDoSite'

/**
 * Regulamento: o layout da `regulamento.html` do colega (sumário fixo, tipografia da "página séria", âncoras) com o
 * **texto do regulamento oficial** (`public/regulamento.pdf`, a versão "vs2" mandada pela Baly em 10/11, copiada sem
 * alteração; sha256 07c7553ecef086193d1fb824f752c2ecac5c1f0a6c50b62934c91dd10b57457c) transcrito sem alteração: mesma
 * numeração, títulos, parágrafos, alíneas, tabelas e anexos do PDF. Mudou o PDF, muda a transcrição (e o hash). Depois
 * dos anexos, a política de privacidade: a seção 13 do regulamento do colega, palavra por palavra, com a âncora
 * `#privacidade` (decisão do responsável de 04/11). Estática.
 *
 * Única exceção à transcrição (08/11, decisão do responsável): o 13.8 da política de privacidade, que dava como canal
 * da LGPD um e-mail que não é o SAC da Baly, saiu, e o 13.9 virou 13.8. A seção 13 não vem do PDF oficial (vs1 e vs2
 * vão até o item 12 e os anexos, sem e-mail nenhum; conferido em 10/11), então o PDF não tem esse item (P-268).
 * Regulamento novo: o PDF, o hash (`regulamento.test.ts`) e a transcrição são trocados juntos.
 */
export const metadata: Metadata = {
  title: { absolute: 'Regulamento · Vai e Volta Baly' },
}

/** Item numerado: `<p><b>4.1.</b> texto</p>`, como no colega. */
function I({ n, children }: { readonly n: string; readonly children: ReactNode }) {
  return (
    <p>
      <b>{n}</b> {children}
    </p>
  )
}

/** Alínea: `a) texto`. */
function A({ l, children }: { readonly l: string; readonly children: ReactNode }) {
  return (
    <p className={cx('documento__alinea')}>
      <b>{l}</b> {children}
    </p>
  )
}

function Tabela({
  cabecalho,
  linhas,
}: {
  readonly cabecalho: readonly string[]
  readonly linhas: readonly string[][]
}) {
  return (
    <div className={cx('documento__tabela')}>
      <table>
        <thead>
          <tr>
            {cabecalho.map((c) => (
              <th key={c} scope="col">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {linhas.map((linha) => (
            <tr key={linha.join('|')}>
              {linha.map((celula, i) => (
                <td key={`${String(i)}-${celula}`}>{celula}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/**
 * Sumário (navegação da página, como o do colega): os títulos do PDF em caixa normal, para caber no quadro fixo; no
 * texto, os títulos ficam exatamente como no PDF.
 */
const SUMARIO: readonly { readonly href: string; readonly rotulo: string }[] = [
  { href: '#r1', rotulo: '1 – Empresa promotora' },
  { href: '#r2', rotulo: '2 – Natureza da campanha' },
  { href: '#r3', rotulo: '3 – Área de abrangência' },
  { href: '#r4', rotulo: '4 – Períodos da campanha' },
  { href: '#r5', rotulo: '5 – Condições de participação' },
  { href: '#r6', rotulo: '6 – Dos produtos participantes e da pontuação' },
  { href: '#r7', rotulo: '7 – Do cadastramento e da validação dos documentos fiscais' },
  { href: '#r8', rotulo: '8 – Do acúmulo de pontos e do resgate dos brindes' },
  { href: '#r9', rotulo: '9 – Da entrega dos brindes' },
  { href: '#r10', rotulo: '10 – Das condições de elegibilidade e das irregularidades' },
  { href: '#r11', rotulo: '11 – Da proteção de dados pessoais' },
  { href: '#r12', rotulo: '12 – Das disposições gerais' },
  { href: '#anexo', rotulo: 'Anexo I – Relação de produtos participantes' },
  { href: '#anexo-2', rotulo: 'Anexo II – Relação de brindes' },
  { href: '#seus-dados', rotulo: 'Seus dados (LGPD)' },
]

const FAIXAS_8_2 = [
  ['30 pontos', '01 (um) ioiô Baly'],
  ['45 pontos', '01 (um) FD Baly Limão + 01 (um) Energito'],
  ['60 pontos', '01 (um) ioiô Baly'],
  ['75 pontos', '01 (um) FD Baly + 01 (um) Cooler'],
  ['90 pontos', '01 (um) ioiô Baly'],
  ['120 pontos', '01 (um) ioiô Baly'],
  ['150 pontos', '01 (um) ioiô Baly'],
  ['200 pontos', '01 (um) Kit Caixa Baly Verão'],
]

const TRADICIONAIS = [
  ['BALY Tradicional', '250 ml, 473 ml e 2 L'],
  ['BALY Tropical', '250 ml, 473 ml e 2 L'],
  ['BALY Maçã Verde', '250 ml, 473 ml e 2 L'],
  ['BALY Melancia', '250 ml, 473 ml e 2 L'],
  ['BALY Morango e Pêssego', '250 ml, 473 ml e 2 L'],
  ['BALY Coco e Açaí', '250 ml, 473 ml e 2 L'],
  ['BALY Tadaly', '473 ml e 2 L'],
  ['BALY Uva Verde', '250 ml, 473 ml e 2 L'],
  ['BALY Abacaxi com Hortelã', '250 ml, 473 ml e 2 L'],
  ['BALY Amora com Hortelã', '473 ml'],
  ['BALY Freegells', '473 ml'],
  ['BALY Summer Loko', '473 ml'],
  ['BALY Celebre Floripa', '250 ml'],
  ['BALY Celebre Champanhe', '250 ml'],
  ['BALY Celebre Caipirinha', '250 ml'],
  ['BALY Redragon', '473 ml'],
]

const SEM_ACUCAR = [
  ['BALY Tradicional Sem Açúcar', '250 ml, 473 ml, 1 L e 2 L'],
  ['BALY Tropical Sem Açúcar', '250 ml, 473 ml e 1 L'],
  ['BALY Maçã Verde Sem Açúcar', '250 ml, 473 ml e 1 L'],
  ['BALY Melancia Sem Açúcar', '250 ml, 473 ml e 1 L'],
  ['BALY Morango e Pêssego Sem Açúcar', '250 ml, 473 ml e 1 L'],
  ['BALY Coco e Açaí Sem Açúcar', '250 ml, 473 ml e 1 L'],
  ['BALY Uva Verde Sem Açúcar', '250 ml, 473 ml e 1 L'],
  ['BALY Abacaxi com Hortelã Sem Açúcar', '250 ml, 473 ml e 1 L'],
  ['BALY Amora com Hortelã Sem Açúcar', '250 ml e 473 ml'],
  ['BALY Summer Loko Sem Açúcar', '250 ml, 473 ml e 1 L'],
  ['BALY Limão Sem Açúcar', '250 ml, 473 ml e 1 L'],
  ['BALY Jabuticaba Sem Açúcar', '250 ml, 473 ml e 1 L'],
  ['BALY Bergamota Sem Açúcar', '250 ml, 473 ml e 1 L'],
  ['BALY Cereja Sem Açúcar', '250 ml, 473 ml, 1 L e 2 L'],
]

const PRO = [
  ['BALY Pro Tropical', '250 ml', '2'],
  ['BALY Pro Morango e Pêssego', '250 ml', '2'],
  ['BALY Pro Banana', '250 ml', '2'],
]

const FREE = [
  ['BALY Free Tradicional', '473 ml', '2'],
  ['BALY Free Maçã Verde', '473 ml', '2'],
]

const BRINDES_ANEXO_II = [
  ['30 pontos', '01 ioiô BALY'],
  ['45 pontos', '01 FD BALY Limão + 01 Energito'],
  ['60 pontos', '01 ioiô BALY'],
  ['75 pontos', '01 FD BALY + 01 Cooler'],
  ['90 pontos', '01 ioiô BALY'],
  ['120 pontos', '01 ioiô BALY'],
  ['150 pontos', '01 ioiô BALY'],
  ['200 pontos', '01 Kit Caixa Baly Verão'],
]

export default function Regulamento() {
  return (
    <main id="conteudo" className={cx('pagina pagina-seria')}>
      <section className={cx('documento')} data-grupo>
        <div className={cx('documento__conteudo')}>
          <nav className={cx('documento__sumario')} aria-label="Sumário" data-anima="subir">
            <b>Regulamento</b>
            {SUMARIO.map(({ href, rotulo }) => (
              <a key={href} href={href}>
                {rotulo}
              </a>
            ))}
            <a
              className={cx('botao botao--azul botao--pequeno documento__pdf')}
              href={REGULAMENTO_PDF.href}
              download="regulamento-baly-energia-boa-sempre-volta.pdf"
            >
              Baixar PDF
            </a>
          </nav>
          <article className={cx('documento__texto atraso-10')} data-anima="subir">
            <p className={cx('documento__rotulo')}>REGULAMENTO DO PROGRAMA DE PONTOS E RECOMPENSAS</p>
            <h1 className={cx('documento__titulo')}>BALY ENERGIA BOA SEMPRE VOLTA</h1>
            <p className={cx('documento__versao')}>
              Promotora: BEBIDAS GRASSI DO BRASIL LTDA · CNPJ/MF nº: 01.731.172/0001-06 · 05/11/2026 a 28/02/2027
            </p>

            <h2 id="r1">1 – EMPRESA PROMOTORA</h2>
            <p>
              Razão Social: BEBIDAS GRASSI DO BRASIL LTDA
              <br />
              Endereço: RODOVIA BR 101 Número: 3378 Complemento: Km 344
              <br />
              Bairro: SÃO CRISTOVÃO Município: TUBARÃO UF: SC CEP: 88703-105
              <br />
              CNPJ/MF nº: 01.731.172/0001-06
            </p>
            <I n="1.2.">
              A empresa acima identificada, doravante denominada PROMOTORA, será responsável pela realização,
              administração e operacionalização da campanha denominada “BALY ENERGIA BOA SEMPRE VOLTA”, observadas as
              condições estabelecidas neste regulamento.
            </I>

            <h2 id="r2">2 – NATUREZA DA CAMPANHA</h2>
            <I n="2.1.">
              A campanha “BALY ENERGIA BOA SEMPRE VOLTA” consiste em um programa de relacionamento e fidelização de
              consumidores, baseado no acúmulo de pontos decorrentes da aquisição de produtos participantes da marca
              BALY, mediante cadastramento e validação dos respectivos documentos fiscais.
            </I>
            <I n="2.2.">
              Os pontos acumulados pelos participantes serão utilizados para determinar o atingimento das faixas de
              pontuação estabelecidas neste regulamento, conferindo direito às respectivas recompensas, que serão
              disponibilizadas automaticamente na plataforma oficial da campanha, após a validação dos documentos
              fiscais e a confirmação do cumprimento dos requisitos de participação, sendo necessária a confirmação do
              resgate pelo participante para o processamento e envio dos brindes.
            </I>
            <I n="2.3.">
              A campanha não envolverá sorteio, distribuição de números da sorte, concurso, seleção aleatória de
              beneficiários, competição, classificação por desempenho ou escolha discricionária dos participantes
              contemplados.
            </I>
            <I n="2.4.">
              Todos os participantes que cumprirem os requisitos estabelecidos neste regulamento e atingirem as
              respectivas faixas de pontuação terão direito aos brindes correspondentes, observado o limite máximo de
              200 (duzentos) pontos por CPF.
            </I>

            <h2 id="r3">3 – ÁREA DE ABRANGÊNCIA</h2>
            <I n="3.1.">
              A campanha será realizada em todo o território nacional, sendo válida a aquisição dos produtos
              participantes em quaisquer estabelecimentos comerciais, físicos ou virtuais, localizados no Brasil, desde
              que comercializem os produtos elegíveis e emitam documento fiscal válido.
            </I>
            <I n="3.2.">Não será necessária a adesão prévia dos estabelecimentos comerciais à campanha.</I>

            <h2 id="r4">4 – PERÍODOS DA CAMPANHA</h2>
            <I n="4.1.">
              O período de aquisição dos produtos participantes, cadastramento dos documentos fiscais e acumulação de
              pontos será de 05/11/2026 a 28/02/2027.
            </I>
            <I n="4.2.">
              Somente serão aceitos documentos fiscais correspondentes a compras realizadas e cadastradas durante o
              período estabelecido no item 4.1.
            </I>
            <I n="4.3.">
              Os documentos fiscais regularmente cadastrados dentro do período de participação serão analisados e
              validados pela Promotora no prazo de até 10 (dez) dias úteis, contado da data de seu envio na plataforma
              oficial, podendo a validação ocorrer após o encerramento da campanha, desde que observado o prazo
              estabelecido neste regulamento.
            </I>
            <I n="4.4.">
              A postagem dos brindes ocorrerá no prazo máximo de 30 (trinta) dias corridos, contado da confirmação do
              resgate pelo participante na plataforma oficial da campanha, após a validação dos documentos fiscais e dos
              dados cadastrais necessários ao envio, podendo ocorrer após o encerramento da campanha.
            </I>

            <h2 id="r5">5 – CONDIÇÕES DE PARTICIPAÇÃO</h2>
            <I n="5.1.">
              Poderão participar da campanha pessoas físicas, maiores de 18 (dezoito) anos, residentes e domiciliadas no
              território nacional, regularmente inscritas no Cadastro de Pessoas Físicas (CPF), que cumpram
              integralmente as condições estabelecidas neste regulamento.
            </I>
            <I n="5.2.">Para participar, o consumidor deverá:</I>
            <A l="a)">Adquirir produtos Baly participantes durante o período de compras;</A>
            <A l="b)">Guardar o documento fiscal correspondente à aquisição;</A>
            <A l="c)">Acessar o hotsite oficial da campanha, disponível em promobaly.com.br;</A>
            <A l="d)">Realizar seu cadastro ou acessar sua conta, caso já esteja cadastrado;</A>
            <A l="e)">
              Cadastrar o documento fiscal correspondente à compra e fornecer as informações solicitadas pela
              plataforma;
            </A>
            <A l="f)">Aguardar a análise e a validação do documento fiscal;</A>
            <A l="g)">Consultar o saldo de pontos creditados em sua conta;</A>
            <A l="h)">
              Acompanhar a evolução de sua pontuação e o atingimento das faixas de brindes, devendo acessar a plataforma
              oficial da campanha para confirmar o resgate das recompensas disponibilizadas e validar os dados
              necessários à entrega.
            </A>
            <I n="5.3.">
              Para participar da campanha, será obrigatória a realização de cadastro na plataforma oficial, mediante
              informação do CPF e preenchimento integral de todos os campos cadastrais exigidos, incluindo nome
              completo, data de nascimento, endereço completo, telefone e endereço eletrônico (e-mail). O participante
              deverá fornecer informações verdadeiras, completas e atualizadas, sendo indispensável a conclusão do
              cadastro para o envio e a validação dos documentos fiscais e a atribuição dos respectivos pontos.
            </I>
            <I n="5.4.">
              Será permitida apenas uma conta por CPF, sendo os pontos provenientes de diferentes documentos fiscais
              acumulados na respectiva conta.
            </I>
            <I n="5.5.">
              A aquisição dos produtos participantes, isoladamente, não gerará crédito automático de pontos, sendo
              indispensável o cadastramento e a validação do respectivo documento fiscal.
            </I>
            <I n="5.6.">
              A participação na campanha implica ciência e aceitação das condições estabelecidas neste regulamento, sem
              prejuízo dos direitos assegurados pela legislação aplicável.
            </I>

            <h2 id="r6">6 – DOS PRODUTOS PARTICIPANTES E DA PONTUAÇÃO</h2>
            <I n="6.1.">
              Participarão da campanha exclusivamente os produtos da marca BALY relacionados no Anexo I deste
              regulamento, observadas suas respectivas apresentações, sabores e pontuações.
            </I>
            <I n="6.2.">
              Para cada unidade de produto participante efetivamente adquirida, serão atribuídos os pontos
              correspondentes, conforme os seguintes critérios:
            </I>
            <A l="a)">
              01 (um) ponto por unidade: Produtos BALY nas apresentações de 1 litro ou 2 litros, nos sabores
              participantes, inclusive suas versões sem açúcar, exceto Limão e Tradicional.
            </A>
            <A l="b)">
              02 (dois) pontos por unidade: Produtos BALY em lata de 250 ml ou 473 ml, nos sabores participantes,
              inclusive suas versões sem açúcar, exceto Limão e Tradicional; produtos BALY Kids, exceto Limão; e
              produtos das linhas BALY Pro e BALY Free expressamente relacionados no Anexo I.
            </A>
            <A l="c)">
              03 (três) pontos por unidade: Produtos BALY nos sabores Limão ou Tradicional, inclusive BALY Tradicional
              Zero (Sem Açúcar), nas apresentações de 250 ml, 473 ml, 1 litro ou 2 litros, desde que expressamente
              relacionadas no Anexo I; e BALY Kids Limão.
            </A>
            <I n="6.2.1.">
              Prevalecerão as pontuações específicas estabelecidas para determinados produtos, sabores ou versões, não
              sendo permitida a atribuição cumulativa de pontuações distintas para uma mesma unidade adquirida.
            </I>
            <I n="6.3.">
              A pontuação será atribuída por unidade de produto participante efetivamente adquirida, independentemente
              do valor pago pelo consumidor.
            </I>
            <I n="6.4.">
              Os pontos serão creditados após a validação do documento fiscal, considerando os produtos elegíveis e suas
              respectivas quantidades.
            </I>
            <I n="6.5.">
              Na hipótese de um mesmo documento fiscal conter produtos com pontuações distintas, será realizada a soma
              dos pontos correspondentes a todas as unidades elegíveis adquiridas.
            </I>
            <I n="6.6.">
              Cada participante poderá acumular até 200 (duzentos) pontos durante toda a campanha. Ao atingir esse
              limite, será encerrada automaticamente a possibilidade de acumulação de novos pontos, permanecendo
              assegurado o direito aos brindes correspondentes às faixas de pontuação regularmente atingidas.
            </I>
            <I n="6.7.">
              A expressão “sabores participantes” compreenderá exclusivamente os sabores e apresentações relacionados no
              Anexo I, respeitadas as exceções de pontuação estabelecidas neste regulamento.
            </I>
            <I n="6.8.">
              Produtos, sabores e apresentações não relacionados no Anexo I não gerarão pontos, ainda que
              comercializados sob a marca BALY.
            </I>
            <I n="6.9.">
              Caso o cadastramento e a validação de determinado documento fiscal resultem em pontuação que ultrapasse o
              limite máximo de 200 (duzentos) pontos por CPF, serão creditados exclusivamente os pontos necessários para
              completar referido limite, sendo automaticamente desconsiderado o excedente, sem possibilidade de
              transferência, compensação ou aproveitamento posterior.
            </I>

            <h2 id="r7">7 – DO CADASTRAMENTO E DA VALIDAÇÃO DOS DOCUMENTOS FISCAIS</h2>
            <I n="7.1.">
              O participante poderá cadastrar documentos fiscais correspondentes às compras realizadas durante o período
              da campanha, observadas as condições de validação e o limite máximo de 200 (duzentos) pontos por CPF.
            </I>
            <I n="7.2.">
              Cada documento fiscal poderá ser cadastrado uma única vez, sendo vedada sua reutilização,
              independentemente do CPF utilizado.
            </I>
            <I n="7.3.">
              Os documentos fiscais deverão conter informações suficientes para identificar a compra, o estabelecimento
              emissor, a data de emissão, os produtos adquiridos e suas respectivas quantidades.
            </I>
            <I n="7.3.1.">
              Será de exclusiva responsabilidade do participante o correto cadastramento dos documentos fiscais e o
              envio de toda a documentação e das informações solicitadas pela plataforma digital da campanha, devendo
              assegurar que os arquivos estejam completos, legíveis, sem rasuras e em condições adequadas para análise e
              validação. Documentos ilegíveis, incompletos ou que impossibilitem a identificação das informações
              necessárias poderão ser recusados, sendo facultada ao participante a regularização, quando cabível,
              observados os prazos estabelecidos neste regulamento.
            </I>
            <I n="7.4.">
              A Promotora poderá solicitar informações complementares ou a apresentação do documento fiscal original,
              físico ou eletrônico, sempre que necessário para verificar a autenticidade e a regularidade da
              participação.
            </I>
            <I n="7.4.1.">
              A Promotora realizará a análise e a validação dos documentos fiscais cadastrados na plataforma oficial da
              campanha no prazo de até 10 (dez) dias úteis, contado da data de seu envio pelo participante, desde que os
              documentos estejam completos, legíveis e contenham todas as informações necessárias à conferência de sua
              autenticidade e regularidade.
            </I>
            <I n="7.5.">Não serão aceitos documentos fiscais:</I>
            <A l="a)">Emitidos fora do período de aquisição estabelecido neste regulamento;</A>
            <A l="b)">Cancelados, adulterados, falsificados ou considerados inválidos;</A>
            <A l="c)">Já utilizados anteriormente para obtenção de pontos;</A>
            <A l="d)">Que não permitam identificar os produtos participantes;</A>
            <A l="e)">
              Relativos a compras não efetivamente realizadas ou posteriormente canceladas ou devolvidas, quanto aos
              produtos afetados.
            </A>
            <I n="7.6.">
              Os pontos provenientes de diferentes documentos fiscais serão acumulados em uma única conta vinculada ao
              CPF do participante.
            </I>
            <I n="7.7.">
              Na hipótese de identificação de irregularidades, a Promotora poderá suspender a validação do documento
              fiscal e solicitar esclarecimentos, assegurando ao participante a possibilidade de regularização quando
              cabível.
            </I>
            <I n="7.8.">
              Os pontos indevidamente creditados em razão de erro operacional, cancelamento de compra, devolução de
              produtos ou fraude comprovada poderão ser estornados, mediante justificativa e comunicação ao
              participante.
            </I>

            <h2 id="r8">8 – DO ACÚMULO DE PONTOS E DO RESGATE DOS BRINDES</h2>
            <I n="8.1.">
              Os pontos acumulados serão utilizados para identificação das faixas de pontuação atingidas pelos
              participantes, conforme os brindes estabelecidos neste regulamento. Ao atingir cada faixa, o participante
              terá direito à respectiva recompensa, sendo necessário acessar a plataforma oficial da campanha,
              disponível em promobaly.com.br, para confirmar o resgate do brinde e validar os dados necessários à sua
              entrega.
            </I>
            <I n="8.2.">
              Os brindes serão concedidos conforme as faixas de pontuação estabelecidas na tabela a seguir:
            </I>
            <Tabela cabecalho={['PONTOS NECESSÁRIOS', 'RECOMPENSA']} linhas={FAIXAS_8_2} />
            <I n="8.2.1.">
              Os brindes previstos neste regulamento serão disponibilizados de forma cumulativa e progressiva, conforme
              o atingimento das respectivas faixas de pontuação, sendo assegurado ao participante o direito a 01 (um)
              brinde por faixa atingida, independentemente da quantidade de documentos fiscais cadastrados ou da forma
              como os pontos tenham sido acumulados, mediante confirmação do respectivo resgate na plataforma oficial da
              campanha para fins de envio.
            </I>
            <I n="8.2.2.">
              Caso o participante acumule pontuação suficiente para atingir simultaneamente duas ou mais faixas, terá
              direito a todos os brindes correspondentes às faixas alcançadas, inclusive as intermediárias, ainda que
              não tenha registrado anteriormente a pontuação exata de cada faixa.
            </I>
            <I n="8.2.3.">
              Cada faixa de pontuação poderá gerar direito ao respectivo brinde uma única vez por CPF durante toda a
              campanha, não sendo permitida a repetição da concessão de brindes correspondentes a faixas anteriormente
              atingidas.
            </I>
            <I n="8.3.">
              Os ioiôs disponibilizados nas faixas de 30, 60, 90, 120 e 150 pontos serão do mesmo modelo,
              diferenciando-se exclusivamente pelas cores, que serão definidas aleatoriamente pela Promotora, sem
              possibilidade de escolha pelo participante.
            </I>
            <I n="8.4.">
              Cada participante terá direito a 01 (um) ioiô BALY por faixa de pontuação atingida, podendo receber até 05
              (cinco) ioiôs durante toda a campanha.
            </I>
            <I n="8.5.">
              A definição aleatória das cores não implicará sorteio ou seleção de beneficiários, uma vez que todos os
              participantes que atingirem as respectivas faixas terão direito ao mesmo modelo de ioiô, diferenciando-se
              exclusivamente pela cor disponibilizada pela Promotora.
            </I>
            <I n="8.6.">
              Após a validação dos documentos fiscais e a confirmação do atingimento das respectivas faixas de
              pontuação, os brindes serão disponibilizados na conta do participante na plataforma oficial da campanha,
              para confirmação do resgate.
            </I>
            <I n="8.6.1.">
              Para efetivar o resgate, o participante deverá acessar sua conta no hotsite promobaly.com.br, selecionar a
              recompensa disponibilizada e confirmar os dados cadastrais e o endereço para entrega.
            </I>
            <I n="8.6.2.">
              A confirmação do resgate será indispensável para o processamento e a postagem do respectivo brinde, não
              sendo realizado o envio automático sem a manifestação do participante.
            </I>
            <I n="8.6.3.">
              Os brindes correspondentes às faixas de pontuação regularmente atingidas permanecerão disponíveis na
              plataforma oficial da campanha para confirmação do resgate, inclusive após o encerramento do período de
              participação, quando a validação dos documentos fiscais ocorrer posteriormente, observados os prazos e
              procedimentos de comunicação estabelecidos pela Promotora, sem prejuízo dos direitos adquiridos pelos
              participantes.
            </I>
            <I n="8.6.4.">
              Após a confirmação do resgate e a validação dos dados necessários, a Promotora providenciará a postagem do
              brinde, observando o prazo estabelecido no item 9.2.
            </I>
            <I n="8.7.">
              A concessão dos brindes não implicará desconto dos pontos acumulados, que permanecerão registrados na
              conta do participante para acompanhamento de sua evolução até o limite máximo de 200 (duzentos) pontos.
            </I>
            <I n="8.8.">
              Ao atingir 200 (duzentos) pontos, o participante terá direito às 08 (oito) recompensas previstas neste
              regulamento, correspondentes a todas as faixas de pontuação, respeitada a concessão única de cada uma
              delas.
            </I>
            <I n="8.9.">
              Os brindes não poderão ser convertidos em dinheiro, transferidos a terceiros ou substituídos por valores
              em espécie, ressalvados os direitos legalmente assegurados ao consumidor.
            </I>
            <I n="8.10.">
              A descrição detalhada, a composição e as características dos brindes integrarão o Anexo II deste
              regulamento.
            </I>

            <h2 id="r9">9 – DA ENTREGA DOS BRINDES</h2>
            <I n="9.1.">
              Os brindes serão enviados aos participantes por meio dos Correios ou de empresa especializada em serviços
              logísticos, diretamente pela Promotora ou por terceiros contratados, permanecendo a Promotora responsável
              pelo cumprimento das obrigações previstas neste regulamento.
            </I>
            <I n="9.2.">
              A Promotora compromete-se a realizar a postagem dos brindes no prazo máximo de 30 (trinta) dias corridos,
              contado da confirmação do resgate pelo participante na plataforma oficial da campanha, desde que
              concluídas a validação dos documentos fiscais e a confirmação dos dados cadastrais necessários ao envio.
            </I>
            <I n="9.3.">
              Os brindes correspondentes a diferentes faixas de pontuação poderão ser enviados em uma única remessa ou
              em remessas distintas, observados os prazos aplicáveis a cada concessão.
            </I>
            <I n="9.4.">
              O prazo efetivo de entrega dos brindes dependerá dos prazos operacionais e das condições logísticas dos
              Correios ou da empresa especializada responsável pelo transporte, podendo variar conforme a localidade de
              destino e eventuais intercorrências no serviço de entrega, permanecendo a Promotora responsável pelo
              cumprimento das obrigações previstas neste regulamento e na legislação aplicável.
            </I>
            <I n="9.4.1.">
              O compromisso operacional da Promotora será realizar a postagem dos brindes no prazo estabelecido no item
              9.2, não sendo possível garantir uma data específica para o recebimento, uma vez que o transporte e a
              distribuição estarão sujeitos aos prazos e procedimentos da empresa responsável pela entrega.
            </I>
            <I n="9.5.">
              Todas as despesas relacionadas ao envio serão de responsabilidade exclusiva da Promotora, não sendo
              exigido do participante qualquer pagamento referente a frete, postagem ou entrega.
            </I>
            <I n="9.6.">
              Será de exclusiva responsabilidade do participante fornecer, no momento do cadastro, informações pessoais
              verdadeiras, completas e atualizadas, incluindo nome completo, CPF, telefone, endereço eletrônico e
              endereço completo para entrega dos brindes, com CEP, número e complemento, quando aplicável.
            </I>
            <I n="9.6.1.">
              O participante deverá manter seus dados cadastrais e endereço de entrega permanentemente atualizados na
              plataforma oficial da campanha, responsabilizando-se pela exatidão das informações fornecidas.
            </I>
            <I n="9.6.2.">
              A Promotora não será responsável por atrasos ou tentativas frustradas de entrega decorrentes de
              informações incorretas, incompletas ou desatualizadas fornecidas pelo participante, sem prejuízo da adoção
              de medidas razoáveis para regularização e efetiva entrega dos brindes devidos.
            </I>
            <I n="9.7.">
              Caso sejam identificadas inconsistências cadastrais que impeçam a entrega, a Promotora poderá solicitar a
              regularização das informações necessárias, comunicando o participante pelos canais cadastrados.
            </I>
            <I n="9.8.">
              Os brindes correspondentes às faixas atingidas mediante documentos fiscais regularmente cadastrados até
              28/02/2027 poderão ser postados após o encerramento da campanha, observado o prazo estabelecido no item
              9.2.
            </I>
            <I n="9.9.">
              Na hipótese de extravio, avaria ou falha na entrega imputável à operação logística, a Promotora adotará as
              providências necessárias para assegurar o recebimento do brinde devido ao participante, sem custo
              adicional.
            </I>

            <h2 id="r10">10 – DAS CONDIÇÕES DE ELEGIBILIDADE E DAS IRREGULARIDADES</h2>
            <I n="10.1.">
              A participação será permitida exclusivamente aos consumidores que cumprirem os requisitos de elegibilidade
              e as demais condições previstas neste regulamento.
            </I>
            <I n="10.2.">Poderá ser considerada irregular a participação em que seja comprovada:</I>
            <A l="a)">A utilização de documentos fiscais falsos, adulterados ou cancelados;</A>
            <A l="b)">A utilização indevida de documentos fiscais de terceiros, sem comprovação de legitimidade;</A>
            <A l="c)">A criação de cadastros fraudulentos;</A>
            <A l="d)">A manipulação indevida do sistema de pontuação;</A>
            <A l="e)">A utilização de meios tecnológicos fraudulentos para obtenção de pontos ou brindes;</A>
            <A l="f)">
              O fornecimento intencional de informações falsas que comprometam a regularidade da participação.
            </A>
            <I n="10.3.">
              Constatada irregularidade devidamente comprovada, a Promotora poderá cancelar os pontos indevidamente
              atribuídos e os brindes deles decorrentes, mediante justificativa e comunicação ao participante,
              assegurando-lhe a possibilidade de apresentar esclarecimentos e de regularizar eventuais inconsistências
              sanáveis, quando cabível, observados os direitos previstos na legislação aplicável.
            </I>
            <I n="10.4.">
              Eventuais erros materiais ou inconsistências cadastrais passíveis de correção não implicarão
              desclassificação automática, devendo ser oportunizada sua regularização quando possível.
            </I>

            <h2 id="r11">11 – DA PROTEÇÃO DE DADOS PESSOAIS</h2>
            <I n="11.1.">
              Os dados pessoais fornecidos pelos participantes serão tratados pela Promotora para as finalidades
              necessárias à operacionalização da campanha, incluindo cadastro, identificação, validação de documentos
              fiscais, controle de pontuação, identificação das faixas atingidas, disponibilização das recompensas,
              confirmação e processamento dos resgates, envio e entrega dos brindes, prevenção a fraudes e atendimento
              aos participantes.
            </I>
            <I n="11.2.">
              O tratamento dos dados pessoais observará a Lei nº 13.709/2018 – Lei Geral de Proteção de Dados Pessoais
              (LGPD), bem como as demais normas aplicáveis.
            </I>
            <I n="11.3.">
              Os dados poderão ser compartilhados com fornecedores e prestadores de serviços envolvidos na
              operacionalização da campanha, exclusivamente na medida necessária ao cumprimento das respectivas
              finalidades e observadas as exigências legais de segurança e proteção de dados.
            </I>
            <I n="11.4.">
              A utilização de dados pessoais para finalidades publicitárias não necessárias à execução da campanha
              dependerá da existência de base legal adequada, observados os direitos dos titulares.
            </I>
            <I n="11.5.">
              Os participantes poderão exercer os direitos previstos na LGPD por meio dos canais de atendimento
              disponibilizados pela Promotora.
            </I>

            <h2 id="r12">12 – DAS DISPOSIÇÕES GERAIS</h2>
            <I n="12.1.">
              A participação na campanha é voluntária e condicionada ao cumprimento das regras previstas neste
              regulamento.
            </I>
            <I n="12.2.">
              A Promotora será responsável pela administração da campanha, validação dos documentos fiscais, atribuição
              dos pontos, concessão dos brindes e sua efetiva entrega, podendo contratar terceiros para auxiliar na
              operacionalização.
            </I>
            <I n="12.3.">
              Eventuais falhas técnicas ou indisponibilidades temporárias da plataforma deverão ser solucionadas pela
              Promotora, que adotará medidas razoáveis para preservar os direitos dos participantes regularmente
              inscritos.
            </I>
            <I n="12.4.">
              A Promotora poderá corrigir erros materiais e realizar ajustes operacionais necessários à execução da
              campanha, desde que tais alterações não prejudiquem direitos já adquiridos pelos participantes e sejam
              devidamente comunicadas.
            </I>
            <I n="12.5.">
              Os pontos acumulados não possuem valor monetário, não constituem moeda eletrônica e não poderão ser
              convertidos em dinheiro.
            </I>
            <I n="12.6.">
              Após o encerramento do período de cadastramento, em 28/02/2027, não serão aceitos novos documentos fiscais
              para fins de pontuação, ressalvadas situações em que falha comprovadamente atribuível à Promotora tenha
              impedido o cadastramento tempestivo ou a validação regular da participação.
            </I>
            <I n="12.7.">
              Eventuais dúvidas e reclamações relacionadas à campanha deverão ser encaminhadas aos canais oficiais de
              atendimento disponibilizados pela Promotora.
            </I>
            <I n="12.8.">
              Este regulamento estará disponível para consulta no hotsite oficial da campanha, promobaly.com.br, durante
              todo o período de participação.
            </I>
            <I n="12.9.">
              Eventuais controvérsias decorrentes da interpretação ou execução deste regulamento serão submetidas ao
              Foro da Comarca de Tubarão, Estado de Santa Catarina, ressalvadas as hipóteses de competência legal
              obrigatória e o direito do consumidor de recorrer ao foro de seu domicílio, quando assegurado pela
              legislação aplicável.
            </I>

            <hr />
            <h2 id="anexo">ANEXO I – RELAÇÃO DE PRODUTOS PARTICIPANTES</h2>
            <h3>1. BALY ENERGY DRINK – VERSÕES TRADICIONAIS</h3>
            <Tabela cabecalho={['PRODUTO', 'APRESENTAÇÕES']} linhas={TRADICIONAIS} />
            <h3>2. BALY ENERGY DRINK – VERSÕES SEM AÇÚCAR</h3>
            <Tabela cabecalho={['PRODUTO', 'APRESENTAÇÕES']} linhas={SEM_ACUCAR} />
            <h3>3. LINHA BALY PRO</h3>
            <Tabela cabecalho={['PRODUTO', 'APRESENTAÇÃO', 'PONTOS']} linhas={PRO} />
            <h3>4. LINHA BALY FREE</h3>
            <Tabela cabecalho={['PRODUTO', 'APRESENTAÇÃO', 'PONTOS']} linhas={FREE} />
            <h3>5. LINHA BALY KIDS</h3>
            <p>
              Participarão os produtos BALY Kids nos sabores e apresentações elegíveis, conforme relação complementar a
              ser validada pela Promotora, observada a pontuação de 2 pontos para os sabores participantes, exceto
              Limão, e 3 pontos para BALY Kids Limão.
            </p>
            <h3>6. CRITÉRIOS DE PONTUAÇÃO</h3>
            <I n="6.1.">
              Para os produtos que não possuam pontuação específica indicada neste Anexo, serão aplicados os critérios
              previstos no item 6.2 do regulamento, respeitados os sabores, versões e apresentações elegíveis.
            </I>
            <I n="6.2.">
              As versões BALY Tradicional Sem Açúcar, também identificadas como BALY Tradicional Zero, receberão 03
              (três) pontos por unidade, independentemente da apresentação elegível relacionada neste Anexo.
            </I>
            <I n="6.3.">
              A versão BALY Free Tradicional, na apresentação de 473 ml, receberá 02 (dois) pontos por unidade, não se
              confundindo com a versão BALY Tradicional Sem Açúcar.
            </I>
            <I n="6.4.">
              Cada unidade adquirida gerará uma única pontuação, não sendo permitida a soma de pontos decorrentes de
              diferentes critérios aplicáveis ao mesmo produto.
            </I>

            <hr />
            <h2 id="anexo-2">ANEXO II – RELAÇÃO DE BRINDES</h2>
            <Tabela cabecalho={['PONTUAÇÃO', 'BRINDES']} linhas={BRINDES_ANEXO_II} />
            <I n="1.">
              Os ioiôs BALY serão do mesmo modelo, diferenciando-se exclusivamente pelas cores, distribuídas
              aleatoriamente pela Promotora.
            </I>
            <I n="2.">
              Cada participante poderá receber até 05 (cinco) ioiôs BALY, correspondentes às faixas de 30, 60, 90, 120 e
              150 pontos, sendo concedido apenas 01 (um) ioiô por faixa atingida.
            </I>
            <I n="3.">
              As recompensas serão concedidas cumulativamente, sem desconto dos pontos acumulados, respeitado o limite
              máximo de 200 (duzentos) pontos por CPF.
            </I>
            <I n="4.">
              A composição e as características dos demais brindes serão descritas neste Anexo conforme as
              especificações definitivas fornecidas pela Promotora antes do início da campanha.
            </I>

            <hr />
            <span id="privacidade" className={cx('documento__ancora')} aria-hidden="true" />
            <p className={cx('documento__rotulo')}>Política de privacidade</p>
            <h2 id="r13">13. Proteção de dados pessoais</h2>
            <I n="13.1.">
              A Promotora realizará o tratamento de dados pessoais em conformidade com a Lei nº 13.709/2018 (Lei Geral
              de Proteção de Dados Pessoais — LGPD) e demais normas aplicáveis.
            </I>
            <I n="13.2.">
              Os dados pessoais serão tratados para finalidades relacionadas à administração do Programa, incluindo:
            </I>
            <A l="a)">Identificação e autenticação dos participantes;</A>
            <A l="b)">Validação de documentos fiscais e compras;</A>
            <A l="c)">Cálculo e registro da pontuação;</A>
            <A l="d)">Identificação dos benefícios adquiridos;</A>
            <A l="e)">Processamento e entrega das recompensas;</A>
            <A l="f)">Atendimento aos participantes;</A>
            <A l="g)">Prevenção e investigação de fraudes;</A>
            <A l="h)">Cumprimento de obrigações legais e exercício regular de direitos.</A>
            <I n="13.3.">
              Poderão ser tratados dados cadastrais, informações de contato, dados constantes dos documentos fiscais,
              endereço de entrega e registros técnicos necessários à segurança da plataforma.
            </I>
            <I n="13.4.">
              Os dados poderão ser compartilhados com fornecedores de tecnologia, operadores logísticos, prestadores de
              atendimento e outros parceiros necessários à execução do Programa, observadas as obrigações legais e
              contratuais de proteção de dados.
            </I>
            <I n="13.5.">
              O tratamento de dados observará as bases legais pertinentes a cada finalidade, conforme detalhamento no
              aviso de privacidade do Programa.
            </I>
            <I n="13.6.">
              O eventual envio de comunicações publicitárias não essenciais ao Programa observará as exigências legais
              aplicáveis e será apresentado separadamente das condições obrigatórias de participação.
            </I>
            <I n="13.7.">
              Os dados serão mantidos pelo período necessário ao cumprimento das finalidades informadas, às obrigações
              legais e ao exercício regular de direitos, observada a política de retenção aplicável.
            </I>
            <I n="13.8.">
              O aviso de privacidade completo deverá permanecer disponível para consulta no hotsite durante o Programa.
            </I>

            <hr />
            <p className={cx('documento__rotulo')}>Lei Geral de Proteção de Dados</p>
            <h2 id="seus-dados">Seus dados (LGPD)</h2>
            <PedidosLgpdDoSite />
          </article>
        </div>
      </section>
    </main>
  )
}
