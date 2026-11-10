import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

/**
 * O regulamento oficial é publicado sem nenhuma alteração (decisão do responsável). A página `/regulamento` transcreve
 * esta versão (vs2, mandada pela Baly em 10/11/2026, no lugar da vs1 de 05/11): se o PDF mudar, a transcrição tem de
 * ser refeita e este hash, atualizado junto.
 */
const SHA256_DO_REGULAMENTO_VS2 = '07c7553ecef086193d1fb824f752c2ecac5c1f0a6c50b62934c91dd10b57457c'

const RAIZ = join(import.meta.dirname, '..', '..')
const pagina = () => readFileSync(join(RAIZ, 'app', '(site)', 'regulamento', 'page.tsx'), 'utf8')
/** O texto corrido da página: sem marcação JSX e com os espaços e quebras juntados. */
const textoDaPagina = () => pagina().replace(/\s+/g, ' ')

describe('regulamento oficial publicado', () => {
  test('public/regulamento.pdf é a versão vs2, byte a byte', () => {
    const pdf = readFileSync(join(RAIZ, 'public', 'regulamento.pdf'))
    expect(createHash('sha256').update(pdf).digest('hex')).toBe(SHA256_DO_REGULAMENTO_VS2)
  })

  // vs2 (10/11): os três trechos que mudaram em relação à vs1, transcritos sem alteração.
  test('4.3: validação em até 10 dias úteis do envio', () => {
    expect(textoDaPagina()).toContain(
      'Os documentos fiscais regularmente cadastrados dentro do período de participação serão analisados e validados ' +
        'pela Promotora no prazo de até 10 (dez) dias úteis, contado da data de seu envio na plataforma oficial, ' +
        'podendo a validação ocorrer após o encerramento da campanha, desde que observado o prazo estabelecido neste ' +
        'regulamento.',
    )
    expect(textoDaPagina()).not.toContain('poderão ser validados posteriormente')
  })

  test('5.3: cadastro obrigatório com todos os campos, incluindo o endereço completo', () => {
    expect(textoDaPagina()).toContain(
      'Para participar da campanha, será obrigatória a realização de cadastro na plataforma oficial, mediante ' +
        'informação do CPF e preenchimento integral de todos os campos cadastrais exigidos, incluindo nome completo, ' +
        'data de nascimento, endereço completo, telefone e endereço eletrônico (e-mail). O participante deverá ' +
        'fornecer informações verdadeiras, completas e atualizadas, sendo indispensável a conclusão do cadastro para ' +
        'o envio e a validação dos documentos fiscais e a atribuição dos respectivos pontos.',
    )
  })

  test('7.4.1 (novo): análise e validação em até 10 dias úteis, entre o 7.4 e o 7.5', () => {
    const texto = pagina()
    expect(textoDaPagina()).toContain(
      'A Promotora realizará a análise e a validação dos documentos fiscais cadastrados na plataforma oficial da ' +
        'campanha no prazo de até 10 (dez) dias úteis, contado da data de seu envio pelo participante, desde que os ' +
        'documentos estejam completos, legíveis e contenham todas as informações necessárias à conferência de sua ' +
        'autenticidade e regularidade.',
    )
    const i74 = texto.indexOf('<I n="7.4.">')
    const i741 = texto.indexOf('<I n="7.4.1.">')
    const i75 = texto.indexOf('<I n="7.5.">')
    expect(i74).toBeGreaterThan(-1)
    expect(i741).toBeGreaterThan(i74)
    expect(i75).toBeGreaterThan(i741)
  })

  // 08/11, decisão do responsável: o 13.8 dava sac@baly.com.br como canal da LGPD, e esse não é o SAC da Baly. O item
  // saiu da página (o 13.9 virou 13.8) e o e-mail não aparece em nenhuma tela. A seção 13 (privacidade) vem da política
  // do colega: o PDF oficial (vs1 e vs2) vai até o item 12 e os anexos, sem e-mail nenhum (conferido em 10/11).
  test('nenhuma tela cita o e-mail sac@baly.com.br, e a seção 13 vai até o 13.8', () => {
    const termos = readFileSync(join(RAIZ, 'app', 'app', 'termos', 'page.tsx'), 'utf8')
    expect(pagina()).not.toContain('sac@baly')
    expect(termos).not.toContain('sac@baly')
    expect(pagina()).toContain('<I n="13.8.">')
    expect(pagina()).not.toContain('<I n="13.9.">')
  })
})
