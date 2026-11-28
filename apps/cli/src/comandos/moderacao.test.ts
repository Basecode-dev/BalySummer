import { mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import type { SaidaFicha, SaidaFoto, SaidaVer } from '@baly/core/moderacao'
import { ErroDeUso } from '../saida.ts'
import { pastaDaEquipe } from './adminCli.ts'
import { pastaDeSessoes } from './contaSessao.ts'
import { entradaDoDecidir, lerItensCorrigidos, pastaDaModeracao } from './moderacao.ts'
import { abrirFoto, baixarFoto, limparFotosTemporarias } from './moderacaoFoto.ts'
import {
  chaveCurta,
  fotoParaCli,
  rotuloDoRisco,
  textoDaDecisao,
  textoDaFicha,
  textoDaFoto,
  textoDoVer,
  verParaCli,
} from './moderacaoSaida.ts'

const CHAVE = '35261012ABC34501DE356500100000012310000000141'
const FOTO_ID = 'cccccccc-0000-4000-8000-000000000003'
const CAMINHO = `bbbbbbbb-0000-4000-8000-000000000002/${FOTO_ID}.jpg`
const ORIGEM = 'https://abcdefghij0123456789.supabase.co'
const URL_ASSINADA = `${ORIGEM}/storage/v1/object/sign/cupons/${CAMINHO}?token=eyJhbGciOi.segredo.assinatura`

const cupom: SaidaVer = {
  id: 123,
  protocolo: 'C-123',
  enviado_em: '2026-10-25T13:00:00.000Z',
  emissao: '10/2026',
  chave: CHAVE,
  modelo: 'nfce',
  reenvio_de: null,
  participante: {
    nome: 'Carlos M.',
    cpf: '***.982.247-**',
    uf: 'SP',
    conta_dias: 12,
    email_confirmado_dias: 12,
    cupons_aprovados: 3,
  },
  loja: { cnpj: '12.ABC.345/01DE-35', nome: null, cidade: null, uf: 'SP' },
  risco: 40,
  reservado_ate: '2026-10-25T13:05:00.000Z',
  itens: [
    {
      sku: 'trad',
      nome: 'Baly Tradicional',
      embalagem: '473 ml',
      qtd: 2,
      pontos_unit: 1,
      pontos: 2,
      acima_limite: false,
    },
  ],
  pontos_declarados: 2,
  teto: null,
  fotos: [{ foto_id: FOTO_ID, ordem: 1 }],
  sinais: [{ codigo: 'muitos_itens', gravidade: 'alerta', params: { unidades: 20 } }],
  pagina: { obrigatoria: true, url: null },
  correcao: null,
}

const foto: SaidaFoto = { url: URL_ASSINADA, expira_em: '2026-10-25T13:01:00.000Z' }

describe('S06-V3: a saída da CLI nunca tem URL assinada, caminho, CPF inteiro nem a chave inteira', () => {
  test('ver: chave só com os 6 últimos, no texto e no --json; o resto já vem mascarado do serviço', () => {
    const naCli = verParaCli(cupom)
    expect(naCli.chave).toBe(`…${CHAVE.slice(-6)}`)
    for (const saida of [JSON.stringify(naCli), textoDoVer(naCli)]) {
      expect(saida).not.toContain(CHAVE)
      expect(saida).not.toMatch(/\d{3}\.\d{3}\.\d{3}-\d{2}/)
    }
    expect(textoDoVer(naCli)).toContain('Use o endereço de consulta impresso no cupom.')
    expect(textoDoVer(naCli)).toContain('20 unidades no cupom.')
    expect(textoDoVer(naCli)).toContain('Risco alto · 40')
  })

  test('foto: só "vista" e expira_em; a URL e o caminho nunca saem', () => {
    const naCli = fotoParaCli(FOTO_ID, foto)
    expect(naCli).toEqual({ foto_id: FOTO_ID, vista: true, expira_em: foto.expira_em })
    for (const destino of ['nenhum', 'salva', 'aberta'] as const) {
      const saida = `${JSON.stringify(naCli)}\n${textoDaFoto(naCli, destino)}`
      expect(saida).not.toContain(URL_ASSINADA)
      expect(saida).not.toContain(CAMINHO)
      expect(saida).not.toContain('token=')
      expect(saida).not.toContain('/storage/')
    }
  })

  test('ficha: participante e contas ligadas como o serviço mascarou, com os rótulos do contrato', () => {
    const d: SaidaFicha = {
      participante: {
        nome: 'Carlos M.',
        cpf: '***.982.247-**',
        email: 'carlos@teste.local',
        celular: null,
        conta_dias: 12,
        situacao: 'ativo',
        cupons_aprovados: 3,
      },
      cupons: {
        itens: [
          { protocolo: 'C-123', enviado_em: cupom.enviado_em, status: 'em_analise', pontos: 2, risco: 40, sinais: [] },
        ],
        proximo_cursor: null,
      },
      contas_ligadas: [{ nome: 'Maria L.', ligacao: 'aparelho', situacao: 'sinalizado', cupons_aprovados: 1 }],
    }
    const texto = textoDaFicha(d)
    expect(texto).toContain('Mesmo aparelho')
    expect(texto).toContain('Sinalizada')
    expect(texto).toContain('E-mail: carlos@teste.local · Celular: Não cadastrado')
    expect(texto).not.toMatch(/\d{3}\.\d{3}\.\d{3}-\d{2}/)
  })

  test('chaveCurta e as faixas de risco do contrato', () => {
    expect(chaveCurta(CHAVE)).toBe('…000141')
    expect(rotuloDoRisco(29)).toBe('Risco baixo · 29')
    expect(rotuloDoRisco(30)).toBe('Risco médio · 30')
    expect(rotuloDoRisco(40)).toBe('Risco alto · 40')
  })
})

describe('decidir pela CLI: uma decisão só, por posição ou por opção', () => {
  test.each([
    [['aprovar'], { id: '7', pagina: 'confere' }, { id: 7, decisao: 'aprovar', pagina: 'confere' }, 'aprovar'],
    [['aprovar', 'aprovar'], { id: '7' }, { id: 7, decisao: 'aprovar' }, 'aprovar'],
    [
      ['corrigir'],
      { id: '7', itens: 'trad:2,limao=0' },
      {
        id: 7,
        decisao: 'corrigir',
        itens: [
          { sku: 'trad', qtd_aprovada: 2 },
          { sku: 'limao', qtd_aprovada: 0 },
        ],
      },
      'corrigir',
    ],
    // S-24: a recusa leva o motivo interno (código da lista curta, só da equipe).
    [
      ['reprovar'],
      { id: '7', motivo: 'foto', pagina: 'diverge' },
      { id: 7, decisao: 'reprovar', motivo: 'foto', pagina: 'diverge' },
      'reprovar',
    ],
    [
      [],
      { id: '7', decisao: 'reprovar', motivo: 'fraude' },
      { id: 7, decisao: 'reprovar', motivo: 'fraude' },
      'reprovar',
    ],
    [
      ['reprovar'],
      { id: '7', decisao: 'reprovar', motivo: 'outro' },
      { id: 7, decisao: 'reprovar', motivo: 'outro' },
      'reprovar',
    ],
    [[], { id: '7', decisao: 'aprovar' }, { id: 7, decisao: 'aprovar' }, 'aprovar'],
    [['liberar'], { id: '7' }, { id: 7, decisao: 'liberar' }, 'liberar'],
    [['adiar'], { id: '7' }, { id: 7, decisao: 'liberar', pagina: 'nao_consegui' }, 'liberar'],
  ])('%j %j', (decisoes, valores, entrada, pedida) => {
    expect(entradaDoDecidir(decisoes, valores)).toEqual({ entrada, pedida })
  })

  test.each([
    [[], { id: '7' }],
    [['aprovar', 'reprovar'], { id: '7', motivo: '1' }],
    [['aprovar_tudo'], { id: '7' }],
    [['aprovar'], { id: '7', pagina: 'talvez' }],
    [['adiar'], { id: '7', pagina: 'confere' }],
    [['aprovar'], { id: 'C-7' }],
    [['corrigir'], { id: '7' }],
    // S-24: sem --motivo no reprovar, com o id do motivo antigo ou com um código fora da lista.
    [['reprovar'], { id: '7' }],
    [['reprovar'], { id: '7', motivo: '1' }],
    [['reprovar'], { id: '7', motivo: 'ilegivel' }],
    [[], { id: '7', decisao: 'reprovar' }],
    [['aprovar'], { id: '7', decisao: 'reprovar', motivo: 'foto' }],
    [[], { id: '7', decisao: 'recusar', motivo: 'foto' }],
  ])('recusa %j %j como erro de uso', (decisoes, valores) => {
    expect(() => entradaDoDecidir(decisoes, valores)).toThrow(ErroDeUso)
  })

  test('itens corrigidos fora do formato → erro de uso', () => {
    expect(() => lerItensCorrigidos('trad')).toThrow(ErroDeUso)
    expect(() => lerItensCorrigidos('trad:100')).toThrow(ErroDeUso)
    expect(() => lerItensCorrigidos('TRAD:1')).toThrow(ErroDeUso)
  })

  test('textos de sucesso do contrato (L1492) e os propostos pela S-06', () => {
    expect(textoDaDecisao({ id: 123, status: 'aprovado', pontos_creditados: 4 }, 'aprovar')).toBe(
      'C-123 aprovado · 4 pontos creditados',
    )
    expect(textoDaDecisao({ id: 123, status: 'reprovado', permite_reenvio: false }, 'reprovar')).toBe(
      'C-123 reprovado · participante notificado',
    )
    // S-24: o motivo interno que ficou gravado (só a equipe vê; o participante continua com o genérico).
    expect(
      textoDaDecisao({ id: 123, status: 'reprovado', permite_reenvio: false, motivo_interno: 'foto' }, 'reprovar'),
    ).toBe('C-123 reprovado · participante notificado · motivo interno: Foto ilegível ou cortada')
    expect(textoDaDecisao({ id: 123, status: 'aprovado', pontos_creditados: 2 }, 'corrigir')).toBe(
      'C-123 corrigido · 2 pontos creditados',
    )
    expect(textoDaDecisao({ id: 123, status: 'em_analise' }, 'liberar')).toBe('C-123 devolvido à fila')
  })
})

describe('foto --abrir/--salvar: só baixa do próprio projeto, sem redirecionar, até 3 MB e só JPEG', () => {
  const jpeg = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 0, 0)
  const buscarCom = (corpo: Uint8Array, status = 200) => {
    const chamadas: RequestInit[] = []
    const buscar = (_url: string, opcoes: RequestInit) => {
      chamadas.push(opcoes)
      return Promise.resolve(new Response(corpo, { status }))
    }
    return { buscar, chamadas }
  }

  test('URL do projeto → bytes, com redirect: error', async () => {
    const { buscar, chamadas } = buscarCom(jpeg)
    expect(await baixarFoto(URL_ASSINADA, ORIGEM, buscar)).toEqual(jpeg)
    expect(chamadas[0]?.redirect).toBe('error')
  })

  test('URL de outra origem → recusada sem baixar; a mensagem não repete a URL', async () => {
    const { buscar, chamadas } = buscarCom(jpeg)
    const outra = 'https://atacante.exemplo.test/x.jpg?token=abc'
    await expect(baixarFoto(outra, ORIGEM, buscar)).rejects.toThrow(ErroDeUso)
    await expect(baixarFoto(outra, ORIGEM, buscar)).rejects.not.toThrow(/atacante|token/)
    expect(chamadas).toHaveLength(0)
  })

  test('não JPEG, HTTP de erro ou maior que 3 MB → recusada', async () => {
    await expect(
      baixarFoto(URL_ASSINADA, ORIGEM, buscarCom(Uint8Array.of(0x89, 0x50, 0x4e, 0x47)).buscar),
    ).rejects.toThrow('JPEG')
    await expect(baixarFoto(URL_ASSINADA, ORIGEM, buscarCom(jpeg, 403).buscar)).rejects.toThrow('403')
    const grande = new Uint8Array(3_145_729)
    grande.set(jpeg)
    await expect(baixarFoto(URL_ASSINADA, ORIGEM, buscarCom(grande).buscar)).rejects.toThrow('3 MB')
  })
})

describe('moderacao foto --abrir: a foto do cupom não fica no %TEMP% (revisão do Dia 5)', () => {
  const jpeg = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 0, 0)
  const pastaTemporaria = () => mkdtempSync(join(tmpdir(), 'baly-teste-foto-'))
  const fotos = (pasta: string) => readdirSync(pasta).filter((n) => n.startsWith('baly-foto-'))

  test('entrega o arquivo ao visualizador e o apaga depois da espera', async () => {
    const pasta = pastaTemporaria()
    try {
      const abertos: string[] = []
      await abrirFoto(jpeg, {
        pasta,
        esperaMs: 0,
        abrir: (arquivo) => {
          abertos.push(arquivo)
          expect(readFileSync(arquivo)).toEqual(Buffer.from(jpeg))
        },
      })
      expect(abertos).toHaveLength(1)
      expect(fotos(pasta)).toEqual([])
    } finally {
      rmSync(pasta, { recursive: true, force: true })
    }
  })

  test('apaga também quando o visualizador falha', async () => {
    const pasta = pastaTemporaria()
    try {
      const falha = () => {
        throw new Error('sem visualizador')
      }
      await expect(abrirFoto(jpeg, { pasta, esperaMs: 0, abrir: falha })).rejects.toThrow('sem visualizador')
      expect(fotos(pasta)).toEqual([])
    } finally {
      rmSync(pasta, { recursive: true, force: true })
    }
  })

  test('varre as sobras de execuções interrompidas (só as nossas, mais velhas que 10 min)', () => {
    const pasta = pastaTemporaria()
    try {
      const velha = join(pasta, 'baly-foto-0123456789abcdef.jpg')
      const nova = join(pasta, 'baly-foto-fedcba9876543210.jpg')
      const alheia = join(pasta, 'outra-foto.jpg')
      for (const arquivo of [velha, nova, alheia]) writeFileSync(arquivo, jpeg)
      const onzeMinutosAtras = (Date.now() - 11 * 60_000) / 1000
      utimesSync(velha, onzeMinutosAtras, onzeMinutosAtras)
      utimesSync(alheia, onzeMinutosAtras, onzeMinutosAtras)
      limparFotosTemporarias(pasta, Date.now())
      expect(readdirSync(pasta).sort()).toEqual(['baly-foto-fedcba9876543210.jpg', 'outra-foto.jpg'])
    } finally {
      rmSync(pasta, { recursive: true, force: true })
    }
  })
})

describe('sessão da moderação', () => {
  test('lê a sessão na pasta da equipe, onde o admin entrar a grava (não na de participante)', () => {
    const fonte = { LOCALAPPDATA: 'C:\Users\teste\AppData\Local', BALY_CLI_FRENTE: 'roteiro2' }
    expect(pastaDaModeracao(fonte)).toBe(pastaDaEquipe(fonte))
    expect(pastaDaModeracao(fonte)).not.toBe(pastaDeSessoes(fonte))
  })
})
