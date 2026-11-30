import { describe, expect, test } from 'vitest'
import type {
  SaidaCorrecaoDePontos,
  SaidaCupomDaEquipe,
  SaidaParticipantesListar,
  SaidaParticipantesVer,
  SaidaReavaliacao,
} from '@baly/core/moderacao'
import { ErroDeUso } from '../saida.ts'
import {
  cupomDaEquipeParaCli,
  entradaDaCorrecao,
  entradaDaLista,
  entradaDaReavaliacao,
  primeiraFoto,
  textoDaCorrecao,
  textoDaLista,
  textoDaPreparacao,
  textoDaPessoa,
  textoDaReavaliacao,
  textoDoCupomDaEquipe,
} from './participantesSaida.ts'

/**
 * S-24: `participantes listar | ver | cupom | foto | reavaliar` pela CLI. A CLI nunca imprime o CPF completo, a URL
 * assinada nem o caminho da foto; a chave da nota sai só com os 6 últimos caracteres, como na moderação.
 */

const CHAVE = '35261012ABC34501DE356500100000012310000000141'
const DONO = 'bbbbbbbb-0000-4000-8000-000000000002'
const FOTO_1 = 'cccccccc-0000-4000-8000-000000000003'
const FOTO_2 = 'cccccccc-0000-4000-8000-000000000004'
const CAMINHO = `${DONO}/${FOTO_1}.jpg`

const lista: SaidaParticipantesListar = {
  itens: [
    {
      id: DONO,
      nome: 'Carlos Alberto Mendes',
      cpf: '***.982.247-**',
      uf: 'SP',
      situacao: 'ativo',
      cadastro_em: '2026-10-20T15:00:00.000Z',
      cupons: 2,
    },
    {
      id: 'bbbbbbbb-0000-4000-8000-000000000007',
      nome: 'Érica Ávila',
      cpf: '***.444.777-**',
      uf: null,
      situacao: 'sinalizado',
      cadastro_em: '2026-10-21T15:00:00.000Z',
      cupons: 0,
    },
  ],
  proximo_cursor: 'bFsiZXJpY2EgYXZpbGEiXQ',
}

const pessoa: SaidaParticipantesVer = {
  participante: lista.itens[0] ?? (undefined as never),
  cupons: {
    itens: [
      {
        id: 125,
        protocolo: 'C-125',
        status: 'reprovado',
        enviado_em: '2026-10-26T13:00:00.000Z',
        decidido_em: '2026-10-26T14:00:00.000Z',
        pontos_declarados: 9,
        pontos_aprovados: null,
        motivo_interno: { codigo: 'foto', texto: 'Foto ilegível ou cortada' },
        reavaliado: false,
      },
      {
        id: 124,
        protocolo: 'C-124',
        status: 'aprovado',
        enviado_em: '2026-10-25T13:00:00.000Z',
        decidido_em: '2026-10-25T14:00:00.000Z',
        pontos_declarados: 6,
        pontos_aprovados: 6,
        motivo_interno: null,
        reavaliado: true,
      },
    ],
    proximo_cursor: null,
  },
}

const AUDITORA = { nome: '[teste] Auditor do roteiro', papel: 'auditor', papel_texto: 'Auditor' } as const

const cupom: SaidaCupomDaEquipe = {
  id: 123,
  protocolo: 'C-123',
  status: 'reprovado',
  status_texto: 'Reprovado',
  enviado_em: '2026-10-25T13:00:00.000Z',
  emissao: '10/2026',
  chave: CHAVE,
  modelo: 'nfce',
  reenvio_de: null,
  reenviado_como: null,
  participante: {
    id: DONO,
    nome: 'Carlos Alberto Mendes',
    cpf: '***.982.247-**',
    uf: 'SP',
    situacao: 'ativo',
    situacao_texto: 'Ativa',
    conta_dias: 12,
    email_confirmado_dias: 12,
    cupons_aprovados: 3,
    anonimizado: false,
  },
  loja: { cnpj: '12.ABC.345/01DE-35', nome: 'MERCADO FULANO', cidade: 'São Paulo', uf: 'SP' },
  risco: 40,
  sinais: [{ codigo: 'conta_nova', gravidade: 'info', params: {}, texto: 'Conta criada há menos de 3 dias.' }],
  pontos_declarados: 9,
  pontos_aprovados: null,
  pontos_creditados: null,
  corrigido: false,
  itens: [
    {
      sku: 'trad_473',
      nome: 'Baly Tradicional',
      embalagem: '473 ml',
      qtd: 3,
      qtd_aprovada: null,
      pontos_unit: 3,
      pontos: 9,
      acima_limite: false,
    },
  ],
  teto: null,
  fotos: [
    { foto_id: FOTO_2, ordem: 2 },
    { foto_id: FOTO_1, ordem: 1 },
  ],
  pagina: {
    obrigatoria: false,
    url: 'https://www.nfce.fazenda.sp.gov.br/consulta',
    resultado: null,
    resultado_texto: null,
    exigida_na_reavaliacao: false,
  },
  reservado_ate: null,
  correcao: null,
  devolucao: null,
  decidido_por: AUDITORA,
  decidido_em: '2026-10-25T14:00:00.000Z',
  motivo_recusa: 'O cupom não foi aprovado na análise.',
  motivo_interno: { codigo: 'foto', texto: 'Foto ilegível ou cortada' },
  reavaliacao: null,
  historico: [
    {
      em: '2026-10-25T13:00:00.000Z',
      acao: 'cupom_recebido',
      rotulo: 'Cupom recebido',
      autor: { tipo: 'participante', nome: null, papel: null, texto: 'Participante' },
      dados: { pontos: 9 },
    },
    {
      em: '2026-10-25T14:00:00.000Z',
      acao: 'cupom_motivo_interno',
      rotulo: 'Motivo interno da recusa',
      autor: { tipo: 'equipe', nome: AUDITORA.nome, papel: 'auditor', texto: '[teste] Auditor do roteiro (Auditor)' },
      dados: { motivo: 'foto' },
    },
  ],
  pode_reavaliar: true,
  pode_devolver: true,
  correcao_gestao: null,
  pode_corrigir: false,
  correcao_previa: null,
}

describe('participantes listar (S-24)', () => {
  test('uma linha por pessoa: nome, CPF mascarado, UF, situação, cadastro (São Paulo), cupons e o id para o ver', () => {
    expect(textoDaLista(lista).split('\n')).toEqual([
      `Carlos Alberto Mendes · CPF ***.982.247-** · SP · Ativa · desde 20/10/2026 · 2 cupons · id ${DONO}`,
      'Érica Ávila · CPF ***.444.777-** · sem UF · Sinalizada · desde 21/10/2026 · 0 cupons · id bbbbbbbb-0000-4000-8000-000000000007',
      'Mais: --cursor bFsiZXJpY2EgYXZpbGEiXQ',
    ])
    expect(textoDaLista({ itens: [], proximo_cursor: null })).toBe('Nenhum participante encontrado.')
  })

  test('depois de uma busca, a dica do "Mais" repete o termo (o cursor só vale com a mesma busca)', () => {
    const ultima = (texto: string) => texto.split('\n').at(-1)
    expect(ultima(textoDaLista(lista, 'ávila'))).toBe('Mais: --busca "ávila" --cursor bFsiZXJpY2EgYXZpbGEiXQ')
    expect(ultima(textoDaLista(lista, 'ana "maria"'))).toBe(
      'Mais: --busca "ana \\"maria\\"" --cursor bFsiZXJpY2EgYXZpbGEiXQ',
    )
  })

  test('a entrada: busca e cursor só quando vieram (o termo nunca vai para a URL: só existe na CLI e no serviço)', () => {
    expect(entradaDaLista({})).toEqual({})
    expect(entradaDaLista({ busca: 'ávila', cursor: 'abc' })).toEqual({ busca: 'ávila', cursor: 'abc' })
  })
})

describe('participantes ver (S-24)', () => {
  test('a pessoa e os cupons, com o motivo interno e a reavaliação', () => {
    expect(textoDaPessoa(pessoa).split('\n')).toEqual([
      `Carlos Alberto Mendes · CPF ***.982.247-** · SP · Ativa · desde 20/10/2026 · 2 cupons · id ${DONO}`,
      '',
      'Cupons:',
      '  C-125  26/10/2026, 10:00  Reprovado  9 declarados · motivo interno: Foto ilegível ou cortada',
      '  C-124  25/10/2026, 10:00  Aprovado  6 declarados · 6 aprovados · reavaliado pela gestão',
      'Abra um cupom: pnpm cli participantes cupom --protocolo <C-…>',
    ])
  })

  test('sem cupons e com mais páginas', () => {
    const texto = textoDaPessoa({ ...pessoa, cupons: { itens: [], proximo_cursor: 'cA' } })
    expect(texto).toContain('  nenhum')
    expect(texto).toContain('Mais: --cursor cA')
  })
})

describe('participantes cupom (S-24): a chave só com os 6 últimos, nada de URL nem caminho', () => {
  test('--json: tudo do serviço, com a chave encurtada', () => {
    const naCli = cupomDaEquipeParaCli(cupom)
    expect(naCli).toEqual({ ...cupom, chave: '…000141' })
    const saida = `${JSON.stringify(naCli)}\n${textoDoCupomDaEquipe(naCli)}`
    expect(saida).not.toContain(CHAVE)
    expect(saida).not.toContain(CAMINHO)
    expect(saida).not.toContain('/storage/')
    expect(saida).not.toContain('529.982.247')
  })

  test('o texto: situação, pessoa, nota, itens, motivos, quem decidiu, fotos, histórico e o "Reavaliar"', () => {
    const linhas = textoDoCupomDaEquipe(cupomDaEquipeParaCli(cupom)).split('\n')
    expect(linhas).toEqual([
      'C-123 · Reprovado · enviado em 25/10/2026, 10:00',
      `Participante: Carlos Alberto Mendes · CPF ***.982.247-** · SP · Ativa · conta há 12 dias · 3 cupons aprovados · id ${DONO}`,
      'Loja 12.ABC.345/01DE-35 · MERCADO FULANO · São Paulo · SP · emissão 10/2026 · chave …000141 · risco 40',
      'Itens:',
      '  trad_473 Baly Tradicional 473 ml 3 × 3 = 9',
      'Pontos: 9 declarados',
      'Sinais: Conta criada há menos de 3 dias.',
      'Página oficial: opcional · https://www.nfce.fazenda.sp.gov.br/consulta',
      'Decidido por [teste] Auditor do roteiro (Auditor) em 25/10/2026, 11:00',
      'Motivo que o participante vê: O cupom não foi aprovado na análise.',
      'Motivo interno: Foto ilegível ou cortada',
      `Fotos: 1) ${FOTO_1} · 2) ${FOTO_2}`,
      'Histórico:',
      '  25/10/2026, 10:00 · Cupom recebido · Participante',
      '  25/10/2026, 11:00 · Motivo interno da recusa · [teste] Auditor do roteiro (Auditor)',
      'Reavaliar (só a gestão, depois de ver a foto): pnpm cli participantes reavaliar --protocolo C-123 --decisao aprovar --justificativa "…"',
      'Devolver para correção (só a gestão): pnpm cli moderacao devolver-recusado --protocolo C-123 --motivo (itens | foto | outra_nota) --justificativa "…"',
    ])
  })

  test('as dicas seguem o banco: a página exigida pede --pagina confere; sem pode_devolver, sem a dica da devolução', () => {
    const exigida = textoDoCupomDaEquipe(
      cupomDaEquipeParaCli({
        ...cupom,
        pagina: { ...cupom.pagina, resultado: 'diverge', resultado_texto: 'Diverge', exigida_na_reavaliacao: true },
        pode_devolver: false,
      }),
    )
    expect(exigida).toContain(
      'Reavaliar (só a gestão, depois de ver a foto e conferir a página oficial): pnpm cli participantes reavaliar ' +
        '--protocolo C-123 --decisao aprovar --pagina confere --justificativa "…"',
    )
    expect(exigida).not.toContain('devolver-recusado')
    const nenhum = textoDoCupomDaEquipe(cupomDaEquipeParaCli({ ...cupom, pode_reavaliar: false, pode_devolver: false }))
    expect(nenhum).not.toContain('Reavaliar (só a gestão')
    expect(nenhum).not.toContain('devolver-recusado')
  })

  test('reavaliado: a decisão, a justificativa e a recusa desfeita; sem o "Reavaliar"', () => {
    const reavaliado: SaidaCupomDaEquipe = {
      ...cupom,
      status: 'aprovado',
      status_texto: 'Aprovado',
      pontos_aprovados: 9,
      pontos_creditados: 9,
      motivo_recusa: null,
      motivo_interno: null,
      pode_reavaliar: false,
      pode_devolver: false,
      reavaliacao: {
        decisao: 'aprovar',
        decisao_texto: 'Aprovado na reavaliação',
        justificativa: 'a foto confere com os itens',
        por: { nome: 'Gestora G.', papel: 'gestao', papel_texto: 'Gestão' },
        em: '2026-10-26T12:00:00.000Z',
        recusado_por: AUDITORA,
        recusado_em: '2026-10-25T14:00:00.000Z',
        motivo_interno_antes: { codigo: 'foto', texto: 'Foto ilegível ou cortada' },
      },
    }
    const texto = textoDoCupomDaEquipe(cupomDaEquipeParaCli(reavaliado))
    expect(texto).toContain('Pontos: 9 declarados · 9 aprovados · 9 creditados')
    expect(texto).toContain(
      'Aprovado na reavaliação por Gestora G. (Gestão) em 26/10/2026, 09:00: "a foto confere com os itens"',
    )
    expect(texto).toContain(
      'Recusa desfeita: por [teste] Auditor do roteiro (Auditor) em 25/10/2026, 11:00 · motivo interno: Foto ilegível ou cortada',
    )
    expect(texto).not.toContain('Reavaliar (só a gestão')
    expect(texto).not.toContain('devolver-recusado')
    expect(texto).not.toContain('Motivo interno:')
  })

  test('a primeira foto (pela ordem) quando o --foto não vem; sem foto, nenhuma', () => {
    expect(primeiraFoto(cupom)).toBe(FOTO_1)
    expect(primeiraFoto({ ...cupom, fotos: [] })).toBeNull()
  })
})

describe('participantes reavaliar (S-24, só a gestão)', () => {
  test.each([
    [
      { protocolo: 'C-123', decisao: 'aprovar', justificativa: 'a foto confere' },
      { protocolo: 'C-123', decisao: 'aprovar', justificativa: 'a foto confere' },
    ],
    [
      { protocolo: 'C-123', decisao: 'aprovar', justificativa: 'a foto confere', pagina: 'confere' },
      { protocolo: 'C-123', decisao: 'aprovar', justificativa: 'a foto confere', pagina: 'confere' },
    ],
    [
      { protocolo: 'C-123', decisao: 'corrigir', itens: 'trad_473:2', justificativa: 'só 2 latas no cupom' },
      {
        protocolo: 'C-123',
        decisao: 'corrigir',
        itens: [{ sku: 'trad_473', qtd_aprovada: 2 }],
        justificativa: 'só 2 latas no cupom',
      },
    ],
  ])('%j', (valores, entrada) => {
    expect(entradaDaReavaliacao(valores)).toEqual(entrada)
  })

  test.each([
    [{ decisao: 'aprovar', justificativa: 'a foto confere' }],
    [{ protocolo: 'C-123', justificativa: 'a foto confere' }],
    [{ protocolo: 'C-123', decisao: 'aprovar' }],
    [{ protocolo: 'C-123', decisao: 'reprovar', justificativa: 'a foto confere' }],
    [{ protocolo: 'C-123', decisao: 'corrigir', justificativa: 'a foto confere' }],
    [{ protocolo: 'C-123', decisao: 'aprovar', itens: 'trad_473:2', justificativa: 'a foto confere' }],
    [{ protocolo: 'C-123', decisao: 'aprovar', pagina: 'talvez', justificativa: 'a foto confere' }],
  ])('recusa %j como erro de uso', (valores) => {
    expect(() => entradaDaReavaliacao(valores)).toThrow(ErroDeUso)
  })

  test('o texto do sucesso, com os brindes concedidos na hora', () => {
    const r: SaidaReavaliacao = {
      id: 123,
      protocolo: 'C-123',
      status: 'aprovado',
      pontos_aprovados: 9,
      pontos_creditados: 9,
      brindes_concedidos: 0,
      corrigido: false,
    }
    expect(textoDaReavaliacao(r)).toBe('C-123 aprovado na reavaliação · 9 pontos creditados')
    expect(
      textoDaReavaliacao({ ...r, corrigido: true, pontos_aprovados: 6, pontos_creditados: 6, brindes_concedidos: 1 }),
    ).toBe('C-123 aprovado com correção na reavaliação · 6 pontos creditados · 1 brinde concedido')
  })
})

describe('participantes corrigir-pontos (S-26, só a gestão)', () => {
  const GESTORA = { nome: 'Gestora G.', papel: 'gestao', papel_texto: 'Gestão' } as const

  test('a entrada: os itens viram sku e quantidade; --itens "" zera; a justificativa vai como veio', () => {
    expect(
      entradaDaCorrecao({ protocolo: 'C-123', itens: 'coco_acai_250:30', justificativa: 'a foto mostra 250 ml' }),
    ).toEqual({ protocolo: 'C-123', itens: [{ sku: 'coco_acai_250', qtd: 30 }], justificativa: 'a foto mostra 250 ml' })
    expect(entradaDaCorrecao({ protocolo: 'C-123', itens: '  ', justificativa: 'a foto é de outra nota' })).toEqual({
      protocolo: 'C-123',
      itens: [],
      justificativa: 'a foto é de outra nota',
    })
  })

  test.each([
    ['sem --protocolo', { itens: 'trad_473:2', justificativa: 'a foto mostra 2 latas' }],
    ['sem --itens', { protocolo: 'C-123', justificativa: 'a foto mostra 2 latas' }],
    ['sem --justificativa', { protocolo: 'C-123', itens: 'trad_473:2' }],
    ['itens fora do formato', { protocolo: 'C-123', itens: 'trad_473', justificativa: 'a foto mostra 2 latas' }],
  ])('%s → erro de uso', (_caso, valores) => {
    expect(() => entradaDaCorrecao(valores)).toThrow(ErroDeUso)
  })

  test('o texto do sucesso: os pontos de antes e de depois, o lançamento e os brindes', () => {
    const mais: SaidaCorrecaoDePontos = {
      id: 123,
      protocolo: 'C-123',
      status: 'aprovado',
      direcao: 'mais',
      pontos_antes: 30,
      pontos_depois: 60,
      lancamento: 30,
      brindes_concedidos: 1,
      brindes_cancelados: 0,
      brindes_mantidos: 0,
    }
    expect(textoDaCorrecao(mais)).toBe(
      'C-123 corrigido pela gestão: 30 → 60 pontos · lançamento +30 · 1 brinde(s) concedido(s)',
    )
    expect(
      textoDaCorrecao({
        ...mais,
        status: 'estornado',
        direcao: 'menos',
        pontos_depois: 0,
        lancamento: -30,
        brindes_concedidos: 0,
        brindes_cancelados: 1,
        brindes_mantidos: 1,
      }),
    ).toBe(
      'C-123 corrigido pela gestão: 30 → 0 pontos · lançamento -30 · cupom estornado · 1 brinde(s) cancelado(s) · ' +
        '1 brinde(s) já enviado(s), mantido(s)',
    )
  })

  test('no cupom: a dica só com pode_corrigir; a correção com quem corrigiu, a justificativa e os itens', () => {
    const aprovado: SaidaCupomDaEquipe = { ...cupom, status: 'aprovado', pode_reavaliar: false, pode_devolver: false }
    expect(textoDoCupomDaEquipe({ ...aprovado, pode_corrigir: true })).toContain(
      'pnpm cli participantes corrigir-pontos --protocolo C-123 --itens sku:qtd[,sku:qtd] --justificativa',
    )
    expect(textoDoCupomDaEquipe(aprovado)).not.toContain('corrigir-pontos')
    const texto = textoDoCupomDaEquipe({
      ...aprovado,
      correcao_gestao: {
        direcao: 'mais',
        pontos_antes: 30,
        pontos_depois: 60,
        creditados_antes: 30,
        creditados_depois: 60,
        lancamento: 30,
        brindes_concedidos: 1,
        brindes_cancelados: 0,
        brindes_mantidos: 0,
        itens: [
          { sku: 'coco_acai_250', nome: 'Baly Coco e Açaí', embalagem: '250 ml', qtd: 30, pontos_unit: 2, pontos: 60 },
        ],
        justificativa: 'declarou 2 L; a foto mostra 250 ml',
        por: GESTORA,
        em: '2026-11-30T15:00:00.000Z',
      },
    })
    expect(texto).toContain(
      'Pontos corrigidos por Gestora G. (Gestão) em 30/11/2026, 12:00: 30 → 60 (lançamento +30): "declarou 2 L; a foto mostra 250 ml"',
    )
    expect(texto).toContain('  corrigido: coco_acai_250 Baly Coco e Açaí 250 ml 30 × 2 = 60')
    expect(texto).toContain('  brindes: 1 concedido(s)')
  })
})

describe('participantes preparar-celulares (S-27, só a gestão)', () => {
  test('só as contagens: preparados, os que não abrem e quantos faltam; nunca um número', () => {
    expect(textoDaPreparacao({ gravados: 500, ignorados: 0, faltam: 120 })).toBe(
      '500 celular(es) preparado(s) para a busca · faltam 120',
    )
    expect(textoDaPreparacao({ gravados: 120, ignorados: 2, faltam: 0 })).toBe(
      '120 celular(es) preparado(s) para a busca · 2 cifra(s) que não abrem (registradas, sem o número) · nada mais a preparar',
    )
  })
})
