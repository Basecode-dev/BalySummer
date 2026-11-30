import { describe, expect, test } from 'vitest'
import type { SaidaCupomDoParticipante } from '@baly/core/leituras'
import { cupomParaCli, textoDoCupomDoParticipante } from './cupomVer.ts'

/** S-23: `cupom ver --protocolo` (a tela do cupom pela CLI): nunca imprime a URL nem o caminho da foto. */

const USUARIO = 'bbbbbbbb-0000-4000-8000-000000000002'
const CAMINHO = `${USUARIO}/cccccccc-0000-4000-8000-000000000003.jpg`
const URL_ASSINADA = `https://abcdefghij0123456789.supabase.co/storage/v1/object/sign/cupons/${CAMINHO}?token=eyJhbGciOi.segredo.assinatura`

const recusado: SaidaCupomDoParticipante = {
  id: 123,
  protocolo: 'C-123',
  status: 'reprovado',
  loja: 'FULANO',
  cnpj: '12.ABC.345/01DE-35',
  uf: 'SP',
  emissao: '10/2026',
  serie: '001',
  numero: '000000123',
  enviado_em: '2026-10-25T14:00:00.123Z',
  decidido_em: '2026-10-26T13:00:00.000Z',
  pontos: 0,
  pontos_declarados: 9,
  pontos_aprovados: null,
  pontos_creditados: null,
  corrigido: false,
  itens: [{ sku: 'trad_473', nome: 'Baly Tradicional', embalagem: '473 ml', qtd: 3, qtd_aprovada: null, pontos: 9 }],
  motivo: 'O cupom não foi aprovado na análise.',
  devolucao: null,
  pode_reenviar: false,
  pode_corrigir: false,
  correcao_equipe: null,
  foto_url: URL_ASSINADA,
}

function saidas(d: SaidaCupomDoParticipante): string {
  const naCli = cupomParaCli(d)
  return `${JSON.stringify(naCli)}\n${textoDoCupomDoParticipante(naCli)}`
}

describe('cupom ver (S-23): a URL e o caminho da foto nunca saem, só se ela existe', () => {
  test('--json: foto_url vira "foto: true"; o resto como o serviço devolveu', () => {
    const naCli = cupomParaCli(recusado)
    const esperado: Record<string, unknown> = { ...recusado, foto: true }
    delete esperado.foto_url
    expect(naCli).toEqual(esperado)
    expect(Object.keys(naCli)).not.toContain('foto_url')
  })

  test.each([
    ['com a foto', recusado],
    ['sem a foto', { ...recusado, foto_url: null }],
  ])('%s: nem a URL, nem o token, nem o caminho, no texto e no --json', (_n, d) => {
    const saida = saidas(d)
    expect(saida).not.toContain(URL_ASSINADA)
    expect(saida).not.toContain(CAMINHO)
    expect(saida).not.toContain(USUARIO)
    expect(saida).not.toContain('token=')
    expect(saida).not.toContain('/storage/')
  })

  test('recusado: situação, nota, datas de São Paulo, itens, pontos, o motivo do aviso e a foto', () => {
    const texto = textoDoCupomDoParticipante(cupomParaCli(recusado))
    expect(texto.split('\n')).toEqual([
      'C-123 · Reprovado · FULANO (SP)',
      'Nota: CNPJ 12.ABC.345/01DE-35 · emissão 10/2026 · série 001 · número 000000123',
      'Enviado em 25/10/2026, 11:00 · decidido em 26/10/2026, 10:00',
      'Pontos: 0 (declarados: 9)',
      'Itens:',
      '  3 × Baly Tradicional 473 ml · 9 pontos',
      'Motivo: O cupom não foi aprovado na análise.',
      'Foto: enviada (o link de 60 s não é impresso).',
    ])
  })

  test('sem foto: diz que não está disponível agora', () => {
    expect(textoDoCupomDoParticipante(cupomParaCli({ ...recusado, foto_url: null }))).toContain(
      'Foto: não disponível agora.',
    )
  })

  test('recusado com reenvio: o comando para enviar a nova foto', () => {
    const texto = textoDoCupomDoParticipante(cupomParaCli({ ...recusado, pode_reenviar: true }))
    expect(texto).toContain('Pode enviar de novo: cupom reenviar --protocolo C-123 --foto <foto_id>')
  })

  test('devolvido: o motivo da devolução, o prazo e "Corrigir"; sem loja, o CNPJ', () => {
    const texto = textoDoCupomDoParticipante(
      cupomParaCli({
        ...recusado,
        status: 'devolvido',
        loja: null,
        decidido_em: null,
        motivo: null,
        pode_corrigir: true,
        devolucao: {
          motivo: 'itens',
          texto: 'Os itens não conferem com o cupom.',
          devolvido_em: '2026-10-27T12:00:00.000Z',
          corrigido_em: null,
          ate: '2027-03-01T02:59:59.000Z',
        },
      }),
    )
    const linhas = texto.split('\n')
    expect(linhas[0]).toBe('C-123 · Devolvido para correção · 12.ABC.345/01DE-35 (SP)')
    expect(linhas[2]).toBe('Enviado em 25/10/2026, 11:00')
    expect(texto).toContain(
      'Devolvido para correção em 27/10/2026, 09:00: Os itens não conferem com o cupom. Prazo: 28/02/2027, 23:59.',
    )
    expect(texto).toContain('Corrija: cupom corrigir --protocolo C-123 --item sku=qtd… [--foto <foto_id>]')
    expect(texto).not.toContain('Motivo:')
  })

  test('aprovado com correção: os pontos aprovados e creditados, a quantidade aprovada e a correção já feita', () => {
    const texto = textoDoCupomDoParticipante(
      cupomParaCli({
        ...recusado,
        status: 'aprovado',
        corrigido: true,
        pontos: 6,
        pontos_aprovados: 6,
        pontos_creditados: 4,
        motivo: null,
        itens: [{ sku: 'trad_473', nome: 'Baly Tradicional', embalagem: '473 ml', qtd: 3, qtd_aprovada: 2, pontos: 9 }],
        devolucao: {
          motivo: 'foto',
          texto: 'A foto não está legível.',
          devolvido_em: '2026-10-27T12:00:00.000Z',
          corrigido_em: '2026-10-28T12:00:00.000Z',
          ate: null,
        },
      }),
    )
    expect(texto).toContain('C-123 · Aprovado com correção · FULANO (SP)')
    expect(texto).toContain('Pontos: 6 (declarados: 9 · aprovados: 6 · creditados: 4)')
    expect(texto).toContain('  3 × Baly Tradicional 473 ml · 9 pontos · aprovados: 2')
    expect(texto).toContain('Devolvido para correção em 27/10/2026, 09:00: A foto não está legível.')
    expect(texto).toContain('Corrigido em 28/10/2026, 09:00.')
    expect(texto).not.toContain('Prazo:')
  })
})
