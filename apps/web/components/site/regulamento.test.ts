import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

/**
 * O regulamento oficial é publicado sem nenhuma alteração (decisão do responsável). A página `/regulamento` transcreve
 * esta versão (vs3, mandada pela Baly em 17/11/2026 em .docx e convertida para PDF pelo LibreOffice sem mudar o
 * conteúdo, S-12; no lugar da vs2 de 10/11): se o regulamento mudar, a transcrição tem de ser refeita e este hash,
 * atualizado junto.
 */
const SHA256_DO_REGULAMENTO_VS3 = '3da0ee5a2088393be515ad149f18a783524f27123c51ced069e8187f2cf6b469'

const RAIZ = join(import.meta.dirname, '..', '..')
const pagina = () => readFileSync(join(RAIZ, 'app', '(site)', 'regulamento', 'page.tsx'), 'utf8')
/** O texto corrido da página: sem marcação JSX e com os espaços e quebras juntados. */
const textoDaPagina = () => pagina().replace(/\s+/g, ' ')

describe('regulamento oficial publicado', () => {
  test('public/regulamento.pdf é a versão vs3, byte a byte', () => {
    const pdf = readFileSync(join(RAIZ, 'public', 'regulamento.pdf'))
    expect(createHash('sha256').update(pdf).digest('hex')).toBe(SHA256_DO_REGULAMENTO_VS3)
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

  test('4.3 sem o prazo de 10 dias úteis; saem o 7.3.1 e o 7.4.1', () => {
    expect(textoDaPagina()).toContain(
      'Os documentos fiscais regularmente cadastrados dentro do período de participação poderão ser validados ' +
        'posteriormente, para fins de reconhecimento dos pontos e concessão dos respectivos brindes.',
    )
    expect(textoDaPagina()).not.toContain('10 (dez) dias úteis')
    expect(pagina()).not.toContain('<I n="7.3.1.">')
    expect(pagina()).not.toContain('<I n="7.4.1.">')
  })

  test('5.3: o cadastro conforme os campos exigidos pela plataforma', () => {
    expect(textoDaPagina()).toContain(
      'Cada participante deverá realizar seu cadastro utilizando dados pessoais verdadeiros, completos e atualizados, ' +
        'especialmente nome completo, CPF, data de nascimento, endereço, telefone e endereço eletrônico, conforme os ' +
        'campos exigidos pela plataforma.',
    )
  })

  test('9.1, 9.10 e 9.11 (novos): Correios PAC, entrega pelo rastreio e as 3 tentativas', () => {
    const texto = textoDaPagina()
    expect(texto).toContain('exclusivamente por meio dos Correios do Brasil, na modalidade PAC – Correios')
    expect(texto).toContain(
      'A confirmação de entrega do brinde ao participante será considerada como o status &quot;entregue&quot; ' +
        'registrado no sistema de rastreamento dos Correios, com base no respectivo código de rastreio.',
    )
    expect(texto).toContain(
      'Serão realizadas até 3 (três) tentativas de entrega por envio. Esgotadas as 3 (três) tentativas de entrega sem ' +
        'sucesso, por qualquer motivo, o participante perderá o direito ao brinde correspondente, não sendo devido ' +
        'reenvio. A Promotora comunicará o participante sobre o insucesso da entrega pelos canais cadastrados.',
    )
    for (const n of ['9.4.1.', '9.6.1.', '9.6.2.']) expect(pagina()).not.toContain(`<I n="${n}">`)
    const i99 = pagina().indexOf('<I n="9.9.">')
    expect(pagina().indexOf('<I n="9.10.">')).toBeGreaterThan(i99)
    expect(pagina().indexOf('<I n="9.11.">')).toBeGreaterThan(pagina().indexOf('<I n="9.10.">'))
  })

  test('9.8 e 12.9: envios e atendimento até 31/03/2027; sai o foro', () => {
    const texto = textoDaPagina()
    expect(texto).toContain('sendo que os envios e o atendimento aos participantes serão realizados até 31/03/2027.')
    expect(texto).toContain(
      'O atendimento aos participantes da campanha será prestado até 31/03/2027, prazo em que se encerram os envios ' +
        'dos brindes e o suporte relativo à campanha.',
    )
    expect(texto).not.toContain('Foro da Comarca de Tubarão')
  })

  // 08/11, decisão do responsável: o 13.8 dava sac@baly.com.br como canal da LGPD, e esse não é o SAC da Baly. O item
  // saiu da página (o 13.9 virou 13.8) e o e-mail não aparece em nenhuma tela. A seção 13 (privacidade) vem da política
  // do colega: o regulamento oficial (vs1, vs2 e vs3) vai até o item 12 e os anexos, sem e-mail nenhum.
  test('nenhuma tela cita o e-mail sac@baly.com.br, e a seção 13 vai até o 13.8', () => {
    const termos = readFileSync(join(RAIZ, 'app', 'app', 'termos', 'page.tsx'), 'utf8')
    expect(pagina()).not.toContain('sac@baly')
    expect(termos).not.toContain('sac@baly')
    expect(pagina()).toContain('<I n="13.8.">')
    expect(pagina()).not.toContain('<I n="13.9.">')
  })
})
