import { describe, expect, test } from 'vitest'
import { classificar, montarTabelaDePontos, volumeEmMl } from './agruparCatalogo.ts'
import * as conteudo from './conteudo.ts'
import { especificacoesPorPontos } from './especificacoes.ts'
import { errosNaTela } from './respostas.ts'

/** Peças puras do site: tabela de pontos, textos do regulamento e onde cada erro aparece. */

describe('tabela de pontos (catálogo agrupado por linha e sabor)', () => {
  const p = (sku: string, nome: string, embalagem: string, pontos: number, ordem: number) => ({
    sku,
    nome,
    embalagem,
    pontos,
    ordem,
  })

  test('linha e sabor pelo nome (as cinco linhas do Anexo I)', () => {
    expect(classificar('Baly Tradicional')).toStrictEqual({ linha: 'tradicionais', sabor: 'Tradicional' })
    expect(classificar('Baly Freegells')).toStrictEqual({ linha: 'tradicionais', sabor: 'Freegells' })
    expect(classificar('Baly Uva Verde Sem Açúcar')).toStrictEqual({ linha: 'sem_acucar', sabor: 'Uva Verde' })
    expect(classificar('Baly Pro Morango e Pêssego')).toStrictEqual({ linha: 'pro', sabor: 'Morango e Pêssego' })
    expect(classificar('Baly Free Tradicional')).toStrictEqual({ linha: 'free', sabor: 'Tradicional' })
    expect(classificar('Baly Kids (demais sabores)')).toStrictEqual({ linha: 'kids', sabor: 'Demais sabores' })
    expect(classificar('Baly Kids Limão')).toStrictEqual({ linha: 'kids', sabor: 'Limão' })
    expect(classificar('Baly Kids')).toStrictEqual({ linha: 'kids', sabor: 'Baly Kids' })
  })

  test('apresentações da menor para a maior', () => {
    expect(['2 L', '473 ml', '1 L', '250 ml'].sort((a, b) => volumeEmMl(a) - volumeEmMl(b))).toStrictEqual([
      '250 ml',
      '473 ml',
      '1 L',
      '2 L',
    ])
    expect(volumeEmMl('6 × 473 ml')).toBe(473)
    expect(volumeEmMl('caixa')).toBe(Number.POSITIVE_INFINITY)
  })

  test('agrupa na ordem do Anexo I e mostra 3/2/1 ponto por apresentação; o que não existe fica fora', () => {
    const grupos = montarTabelaDePontos([
      p('kids_limao_200', 'Baly Kids Limão', '200 ml', 3, 502),
      p('trop_2l', 'Baly Tropical', '2 L', 1, 106),
      p('trad_250', 'Baly Tradicional', '250 ml', 3, 101),
      p('trop_250', 'Baly Tropical', '250 ml', 2, 104),
      p('trad_sa_1l', 'Baly Tradicional Sem Açúcar', '1 L', 3, 203),
      p('pro_banana_250', 'Baly Pro Banana', '250 ml', 2, 303),
      p('kids_sabores_200', 'Baly Kids (demais sabores)', '200 ml', 2, 501),
      p('trad_2l', 'Baly Tradicional', '2 L', 3, 103),
    ])
    expect(grupos.map((g) => g.linha)).toStrictEqual(['tradicionais', 'sem_acucar', 'pro', 'kids'])
    expect(grupos[0]).toStrictEqual({
      linha: 'tradicionais',
      titulo: 'Baly Energy Drink: versões tradicionais',
      embalagens: ['250 ml', '2 L'],
      sabores: [
        { sabor: 'Tradicional', pontos: { '250 ml': 3, '2 L': 3 } },
        { sabor: 'Tropical', pontos: { '250 ml': 2, '2 L': 1 } },
      ],
    })
    expect(grupos[3]?.sabores).toStrictEqual([
      { sabor: 'Demais sabores', pontos: { '200 ml': 2 } },
      { sabor: 'Limão', pontos: { '200 ml': 3 } },
    ])
  })

  test('catálogo vazio: nenhuma linha', () => {
    expect(montarTabelaDePontos([])).toStrictEqual([])
  })
})

describe('textos do regulamento oficial', () => {
  test('as 8 faixas e brindes como na cláusula 8.2 e no Anexo II', () => {
    expect(conteudo.FAIXAS.map((f) => [f.pontos, f.brinde])).toStrictEqual([
      [30, '01 ioiô Baly'],
      [45, '01 FD Baly Limão + 01 Energito'],
      [60, '01 ioiô Baly'],
      [75, '01 FD Baly + 01 Cooler'],
      [90, '01 ioiô Baly'],
      [120, '01 ioiô Baly'],
      [150, '01 ioiô Baly'],
      [200, '01 Kit Caixa Baly Verão'],
    ])
    expect(conteudo.LIMITE_DE_PONTOS).toBe(200)
    expect(conteudo.PERIODO).toStrictEqual({ inicio: '05/11/2026', fim: '28/02/2027' })
    expect(conteudo.CAMPANHA).toBe('Baly Energia Boa Sempre Volta')
    expect(conteudo.PROMOTORA.cnpj).toBe('01.731.172/0001-06')
  })

  test('nenhum texto acrescenta regra que o regulamento não tem, nem usa o nome antigo', () => {
    const tudo = JSON.stringify(conteudo).toLowerCase()
    for (const proibido of [
      'aleatóri',
      'sorteio',
      'esgotad',
      'últimas unidades',
      'enquanto durarem',
      'por dia',
      'dias úteis',
      '90 dias',
      'saldo após',
      'raro',
      'vai e volta',
      'vai de baly',
      '2×',
      'acelerador',
    ]) {
      expect(tudo, proibido).not.toContain(proibido)
    }
  })

  test('documentos aceitos vêm do regras: NFC-e e NF-e; sem a leitura, a pergunta some', () => {
    const ambos = conteudo.perguntaDosDocumentos(['nfce', 'nfe'])
    expect(ambos?.resposta).toContain('NFC-e')
    expect(ambos?.resposta).toContain('NF-e (a nota fiscal eletrônica')
    expect(conteudo.perguntaDosDocumentos(['nfce'])?.resposta).not.toContain('NF-e (')
    expect(conteudo.perguntaDosDocumentos([])).toBeNull()
    const perguntas = conteudo.montarDuvidas(['nfce', 'nfe']).map((d) => d.pergunta)
    expect(perguntas.indexOf('Quais documentos fiscais valem?')).toBe(perguntas.indexOf('Onde posso comprar?') + 1)
    expect(conteudo.montarDuvidas([])).toBe(conteudo.DUVIDAS)
  })

  test('privacidade ainda sem documento: nenhum link inventado (P-172)', () => {
    expect(conteudo.POLITICA_DE_PRIVACIDADE_URL).toBeNull()
  })
})

describe('onde cada erro aparece', () => {
  const campos = (c: Record<string, string>) =>
    Object.fromEntries(
      Object.entries(c).map(([k, erro]) => [k, { erro: erro as 'cpf_invalido', mensagem: `t:${erro}` }]),
    )

  test('entrada_invalida: cada campo embaixo do seu; o resumo no aviso', () => {
    expect(
      errosNaTela(
        {
          erro: 'entrada_invalida',
          mensagem: 'Confira os campos destacados.',
          campos: campos({ cpf: 'cpf_invalido' }),
        },
        ['nome', 'cpf'],
      ),
    ).toStrictEqual({ campos: { cpf: 't:cpf_invalido' }, alerta: 'Confira os campos destacados.' })
  })

  test('campo que não está na tela vai para o aviso', () => {
    expect(
      errosNaTela(
        {
          erro: 'entrada_invalida',
          mensagem: 'Confira.',
          campos: campos({ email: 'email_invalido', senha: 'senha_fraca' }),
        },
        ['codigo', 'senha'],
      ),
    ).toStrictEqual({ campos: { senha: 't:senha_fraca' }, alerta: 'Confira. t:email_invalido' })
  })

  test('erro que pertence a um campo (cpf_impedido no CPF) não repete no aviso', () => {
    expect(
      errosNaTela({ erro: 'cpf_impedido', mensagem: 'Este CPF não pode participar.' }, ['cpf'], {
        cpf_impedido: 'cpf',
      }),
    ).toStrictEqual({ campos: { cpf: 'Este CPF não pode participar.' }, alerta: null })
  })

  test('erro geral (limite, captcha, credenciais) só no aviso', () => {
    expect(errosNaTela({ erro: 'limite_excedido', mensagem: 'Muitas tentativas.' }, ['email'])).toStrictEqual({
      campos: {},
      alerta: 'Muitas tentativas.',
    })
  })
})

describe('especificação dos brindes (brindes_especificacao)', () => {
  const FOTO = 'https://abcdefghij0123456789.supabase.co/storage/v1/object/public/premios/45/1b9d6bcd.jpg'

  test('por pontos da faixa: a primeira de cada pontuação, só com descrição ou foto', () => {
    const mapa = especificacoesPorPontos([
      { faixa_pontos: 45, descricao: '01 FD Baly Limão\n+ 01 Energito', imagem_url: FOTO },
      { faixa_pontos: 45, descricao: 'outra', imagem_url: null },
      { faixa_pontos: 30, descricao: null, imagem_url: null },
      { faixa_pontos: 75, descricao: null, imagem_url: FOTO },
    ])
    expect([...mapa.entries()]).toEqual([
      [45, { descricao: '01 FD Baly Limão\n+ 01 Energito', imagemUrl: FOTO }],
      [75, { descricao: null, imagemUrl: FOTO }],
    ])
  })

  test('foto fora do bucket público do Supabase é ignorada (a CSP também não a carregaria)', () => {
    for (const url of [
      'https://evil.example.com/premios/x.jpg',
      'https://abcdefghij0123456789.supabase.co/storage/v1/object/sign/premios/x.jpg',
      'https://abcdefghij0123456789.supabase.co/storage/v1/object/public/cupons/x.jpg',
      'javascript:alert(1)',
    ]) {
      expect(especificacoesPorPontos([{ faixa_pontos: 30, descricao: 'Kit', imagem_url: url }]).get(30)).toEqual({
        descricao: 'Kit',
        imagemUrl: null,
      })
    }
  })
})
