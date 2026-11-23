import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

/**
 * O regulamento oficial é publicado sem nenhuma alteração (decisão do responsável). A página `/regulamento` transcreve
 * esta versão (vs4, mandada pela Baly em 23/11/2026 em .docx, sha256 c3c414c8…, e convertida para PDF pelo LibreOffice
 * sem mudar o conteúdo; no lugar da vs3 de 17/11): se o regulamento mudar, a transcrição tem de ser refeita e este
 * hash, atualizado junto. Em 23/11 a página renderizada foi conferida contra os 182 parágrafos do .docx (nenhum
 * faltando, nenhum da vs3 sobrando) e os 82 itens numerados (mesmo número).
 */
const SHA256_DO_REGULAMENTO_VS4 = 'af660f20a66fb042c7775cf27df6f32e817b329936cf4738fec23922f4cf0d4b'

const RAIZ = join(import.meta.dirname, '..', '..')
const pagina = () => readFileSync(join(RAIZ, 'app', '(site)', 'regulamento', 'page.tsx'), 'utf8')
/** O texto corrido da página: sem marcação JSX e com os espaços e quebras juntados. */
const textoDaPagina = () => pagina().replace(/\s+/g, ' ')

describe('regulamento oficial publicado', () => {
  test('public/regulamento.pdf é a versão vs4, byte a byte', () => {
    const pdf = readFileSync(join(RAIZ, 'public', 'regulamento.pdf'))
    expect(createHash('sha256').update(pdf).digest('hex')).toBe(SHA256_DO_REGULAMENTO_VS4)
  })

  // vs3 (17/11): os trechos que mudaram em relação à vs2, transcritos sem alteração.
  test('8.1 e 8.7: concessão automática, sem solicitação de resgate; saem o 8.6.1 a 8.6.4', () => {
    const texto = textoDaPagina()
    expect(texto).toContain('8 – DO ACÚMULO DE PONTOS E DA CONCESSÃO AUTOMÁTICA DOS BRINDES')
    expect(texto).toContain(
      'Os pontos acumulados serão utilizados exclusivamente para identificação das faixas de pontuação atingidas ' +
        'pelos participantes, conforme os brindes estabelecidos neste regulamento, não sendo necessária solicitação de ' +
        'resgate.',
    )
    expect(texto).toContain(
      'Os brindes serão concedidos automaticamente após a validação dos documentos fiscais e a confirmação do ' +
        'cumprimento dos requisitos de participação, independentemente de solicitação de resgate.',
    )
    for (const n of ['8.6.1.', '8.6.2.', '8.6.3.', '8.6.4.']) expect(pagina()).not.toContain(`<I n="${n}">`)
    expect(texto).not.toContain('confirmação do resgate')
    expect(pagina()).toContain('<I n="8.11.">')
  })

  test('4.4 e 9.2: os 30 dias contam da confirmação do atingimento da faixa', () => {
    const texto = textoDaPagina()
    expect(texto).toContain(
      'A postagem dos brindes ocorrerá no prazo máximo de 30 (trinta) dias corridos, contado da confirmação do ' +
        'atingimento da respectiva faixa de pontuação, após a validação dos documentos fiscais e dos dados ' +
        'cadastrais, podendo ocorrer após o encerramento da campanha.',
    )
    expect(texto).toContain(
      'A postagem dos brindes será realizada no prazo máximo de 30 (trinta) dias corridos, contado da confirmação do ' +
        'atingimento da respectiva faixa de pontuação, após a validação dos documentos fiscais e dos dados cadastrais ' +
        'do participante.',
    )
  })

  test('4.3 sem prazo; 7.3 (vs4) com o prazo de conferência de 10 dias úteis; saem o 7.3.1 e o 7.4.1', () => {
    expect(textoDaPagina()).toContain(
      'Os documentos fiscais regularmente cadastrados dentro do período de participação poderão ser validados ' +
        'posteriormente, para fins de reconhecimento dos pontos e concessão dos respectivos brindes.',
    )
    expect(textoDaPagina()).toContain(
      'Os documentos fiscais deverão conter informações suficientes para identificar a compra, o estabelecimento ' +
        'emissor, a data de emissão, os produtos adquiridos e suas respectivas quantidades, sendo que o prazo de ' +
        'conferência das notas da Promotora é de 10 dias úteis.',
    )
    expect(textoDaPagina()).not.toContain('10 (dez) dias úteis')
    expect(pagina()).not.toContain('<I n="7.3.1.">')
    expect(pagina()).not.toContain('<I n="7.4.1.">')
  })

  test('4.1 e 6.10 (vs4): enquanto durarem os estoques; cupom com sabor e litragem', () => {
    expect(textoDaPagina()).toContain(
      'será de 05/11/2026 a 28/02/2027, ou enquanto durarem os estoques dos prêmios e brindes.',
    )
    expect(textoDaPagina()).toContain(
      'Cupons fiscais que apresentem apenas descrições genéricas, como “Energético Baly”, sem a identificação do ' +
        'sabor e da litragem, não serão aceitos para fins de pontuação na campanha.',
    )
    const i69 = pagina().indexOf('<I n="6.9.">')
    expect(pagina().indexOf('<I n="6.10.">')).toBeGreaterThan(i69)
    expect(pagina().indexOf('<I n="6.10.">')).toBeLessThan(pagina().indexOf('<h2 id="r7">'))
  })

  test('5.3: o cadastro conforme os campos exigidos pela plataforma', () => {
    expect(textoDaPagina()).toContain(
      'Cada participante deverá realizar seu cadastro utilizando dados pessoais verdadeiros, completos e atualizados, ' +
        'especialmente nome completo, CPF, data de nascimento, endereço, telefone e endereço eletrônico, conforme os ' +
        'campos exigidos pela plataforma.',
    )
  })

  test('9.1, 9.5, 9.6 e 9.11 (vs4): Correios PAC com A.R., as tentativas de entrega e a confirmação pelo A.R.', () => {
    const texto = textoDaPagina()
    expect(texto).toContain(
      'exclusivamente por meio dos Correios do Brasil, na modalidade PAC – Correios, com contratação obrigatória do ' +
        'serviço de Aviso de Recebimento (A.R.) em cada postagem, para fins de confirmação de recebimento pelo ' +
        'participante,',
    )
    expect(texto).toContain(
      'Serão realizadas até 2 (duas) tentativas de entrega por envio. Esgotadas as 3 (três) tentativas de entrega sem ' +
        'sucesso, por qualquer motivo, o participante perderá o direito ao brinde correspondente, não sendo devido ' +
        'reenvio. A Promotora comunicará o participante sobre o insucesso da entrega pelos canais cadastrados, ' +
        'mantendo arquivado o comprovante de A.R. e o histórico de rastreamento do envio.',
    )
    expect(texto).toContain(
      'serão de responsabilidade exclusiva da Promotora, não sendo exigido do participante qualquer pagamento ' +
        'referente a frete, postagem, A.R. ou entrega.',
    )
    expect(texto).toContain(
      'A confirmação de recebimento do brinde pelo participante será comprovada por meio do Aviso de Recebimento ' +
        '(A.R.) contratado junto aos Correios em cada postagem, complementado pelo status &quot;entregue&quot; ' +
        'registrado no sistema de rastreamento dos Correios.',
    )
    // Saem da vs3: a entrega só pelo rastreio (9.10) e o 9.11 das 3 tentativas, que virou o 9.5.
    expect(texto).not.toContain('com base no respectivo código de rastreio')
    expect(texto).not.toContain('Serão realizadas até 3 (três) tentativas')
    for (const n of ['9.4.1.', '9.6.1.', '9.6.2.', '9.12.']) expect(pagina()).not.toContain(`<I n="${n}">`)
    const ordem = ['9.4.', '9.5.', '9.6.', '9.7.', '9.8.', '9.9.', '9.10.', '9.11.'].map((n) =>
      pagina().indexOf(`<I n="${n}">`),
    )
    expect(ordem.every((v, k) => v > 0 && (k === 0 || v > (ordem[k - 1] ?? 0)))).toBe(true)
  })

  test('9.9 e 12 (vs4): saem os envios e o atendimento até 31/03/2027 (9.8 e 12.9 da vs3); sem foro', () => {
    const texto = textoDaPagina()
    expect(texto).toContain(
      'poderão ser postados após o encerramento da campanha, observado o prazo estabelecido no item 9.2. </I>',
    )
    expect(texto).not.toContain('31/03/2027')
    expect(pagina()).toContain('<I n="12.8.">')
    expect(pagina()).not.toContain('<I n="12.9.">')
    expect(texto).not.toContain('Foro da Comarca de Tubarão')
  })

  // 08/11, decisão do responsável: o 13.8 dava sac@baly.com.br como canal da LGPD, e esse não é o SAC da Baly. O item
  // saiu da página (o 13.9 virou 13.8) e o e-mail não aparece em nenhuma tela. A seção 13 (privacidade) vem da política
  // do colega: o regulamento oficial (vs1 a vs4) vai até o item 12 e os anexos, sem e-mail nenhum.
  test('nenhuma tela cita o e-mail sac@baly.com.br, e a seção 13 vai até o 13.8', () => {
    const termos = readFileSync(join(RAIZ, 'app', 'app', 'termos', 'page.tsx'), 'utf8')
    expect(pagina()).not.toContain('sac@baly')
    expect(termos).not.toContain('sac@baly')
    expect(pagina()).toContain('<I n="13.8.">')
    expect(pagina()).not.toContain('<I n="13.9.">')
  })
})
