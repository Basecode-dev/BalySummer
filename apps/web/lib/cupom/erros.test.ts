import { describe, expect, test } from 'vitest'
import { ehErroDeSessao, passoDoErro } from './erros.ts'
import { linkDoSuporte } from './suporte.ts'

describe('para onde cada recusa do envio leva (K13)', () => {
  test.each([
    ['chave_ja_usada', 'chave'],
    ['chave_fora_periodo', 'chave'],
    ['chave_modelo', 'chave'],
    ['cadastro_encerrado', 'chave'],
    ['limite_campanha', 'chave'],
    ['foto_invalida', 'foto'],
    ['upload_expirado', 'foto'],
    ['reenvio_mesma_foto', 'foto'],
    ['itens_invalidos', 'itens'],
    ['produto_inativo', 'itens'],
    ['limite_diario', 'revisao'],
    ['conta_restrita', 'revisao'],
    ['servico_pausado', 'revisao'],
    ['tente_novamente', 'revisao'],
    ['erro_interno', 'revisao'],
  ])('%s → %s', (erro, passo) => {
    expect(passoDoErro(erro)).toBe(passo)
  })

  test('sessão encerrada → /entrar', () => {
    expect(ehErroDeSessao('nao_autenticado')).toBe(true)
    expect(ehErroDeSessao('sessao_encerrada')).toBe(true)
    expect(ehErroDeSessao('conta_restrita')).toBe(false)
  })
})

describe('link do suporte (F6)', () => {
  test('só HTTPS; a mensagem leva no máximo o protocolo', () => {
    expect(linkDoSuporte('https://wa.me/554800000000', 'C-123')).toBe('https://wa.me/554800000000?text=Protocolo+C-123')
    expect(linkDoSuporte('https://wa.me/554800000000')).toBe('https://wa.me/554800000000')
  })

  test('protocolo fora do formato não entra na mensagem', () => {
    expect(linkDoSuporte('https://wa.me/554800000000', '123.456.789-00')).toBe('https://wa.me/554800000000')
  })

  test('brindes_especificacao: mailto também vale, com o protocolo no assunto', () => {
    expect(linkDoSuporte('mailto:atendimento@baly.com.br')).toBe('mailto:atendimento@baly.com.br')
    expect(linkDoSuporte('mailto:atendimento@baly.com.br', 'BALY-2026-000123')).toBe(
      'mailto:atendimento@baly.com.br?subject=Protocolo+BALY-2026-000123',
    )
  })

  test.each([
    null,
    'http://wa.me/1',
    'javascript:alert(1)',
    'https://u:s@exemplo.test',
    'texto',
    'data:text/html,x',
    'mailto:sem-arroba',
  ])('%s → sem link', (url) => {
    expect(linkDoSuporte(url)).toBeNull()
  })
})
