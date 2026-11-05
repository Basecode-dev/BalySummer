import { describe, expect, test } from 'vitest'
import * as conteudo from './conteudo.ts'
import { especificacoesPorPontos, montarCartasDosPremios } from './especificacoes.ts'
import { errosNaTela } from './respostas.ts'

/** Peças puras do site: dados do regulamento, prêmios por faixa e onde cada erro aparece. */

describe('textos do regulamento oficial', () => {
  test('as 8 faixas e brindes como no Anexo II (vs1)', () => {
    expect(conteudo.FAIXAS.map((f) => [f.pontos, f.brinde])).toStrictEqual([
      [30, '01 ioiô BALY'],
      [45, '01 FD BALY Limão + 01 Energito'],
      [60, '01 ioiô BALY'],
      [75, '01 FD BALY + 01 Cooler'],
      [90, '01 ioiô BALY'],
      [120, '01 ioiô BALY'],
      [150, '01 ioiô BALY'],
      [200, '01 Kit Caixa Baly Verão'],
    ])
    expect(conteudo.PERIODO).toStrictEqual({ inicio: '05/11/2026', fim: '28/02/2027' })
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

describe('prêmios por faixa (brindes_especificacao)', () => {
  const FOTO = 'https://abcdefghij0123456789.supabase.co/storage/v1/object/public/premios/45/1b9d6bcd.jpg'

  test('por pontos da faixa: a primeira de cada pontuação, só com nome, descrição ou foto', () => {
    const mapa = especificacoesPorPontos([
      { faixa_pontos: 45, nome: ' Kit Limão ', descricao: '01 FD Baly Limão\n+ 01 Energito', imagem_url: FOTO },
      { faixa_pontos: 45, nome: 'outro', descricao: 'outra', imagem_url: null },
      { faixa_pontos: 30, nome: '  ', descricao: null, imagem_url: null },
      { faixa_pontos: 75, descricao: null, imagem_url: FOTO },
      { faixa_pontos: 90, nome: 'Ioiô azul', descricao: '', imagem_url: null },
    ])
    expect([...mapa.entries()]).toEqual([
      [45, { nome: 'Kit Limão', descricao: '01 FD Baly Limão\n+ 01 Energito', imagemUrl: FOTO }],
      [75, { nome: null, descricao: null, imagemUrl: FOTO }],
      [90, { nome: 'Ioiô azul', descricao: null, imagemUrl: null }],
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
        nome: null,
        descricao: 'Kit',
        imagemUrl: null,
      })
    }
  })

  test('sem cadastro: as 8 faixas com o nome do Anexo II e a arte do colega pela pontuação', () => {
    const cartas = montarCartasDosPremios(new Map())
    expect(cartas.map((c) => [c.pontos, c.nome, c.imagem, c.daFoto])).toStrictEqual([
      [30, '01 ioiô BALY', '/img/premios/lista-ioios.webp', false],
      [45, '01 FD BALY Limão + 01 Energito', '/img/premios/lista-energito.webp', false],
      [60, '01 ioiô BALY', '/img/premios/lista-ioios.webp', false],
      [75, '01 FD BALY + 01 Cooler', '/img/premios/lista-mini-cooler.webp', false],
      [90, '01 ioiô BALY', '/img/premios/lista-ioios.webp', false],
      [120, '01 ioiô BALY', '/img/premios/lista-ioios.webp', false],
      [150, '01 ioiô BALY', '/img/premios/lista-ioios.webp', false],
      [200, '01 Kit Caixa Baly Verão', '/img/premios/lista-frasqueira.webp', false],
    ])
    expect(cartas.every((c) => c.descricao === null)).toBe(true)
    // O texto de exemplo do mockup ("modelo aleatório") não entra: o regulamento diz que a Promotora define a cor.
    expect(JSON.stringify(cartas).toLowerCase()).not.toContain('aleatóri')
  })

  test('com cadastro: o nome, a descrição e a foto do administrador; o que faltar, do regulamento', () => {
    const cartas = montarCartasDosPremios(
      especificacoesPorPontos([
        { faixa_pontos: 45, nome: 'Kit Limão', descricao: '6 latas + Energito', imagem_url: FOTO },
        { faixa_pontos: 75, nome: null, descricao: 'Cooler azul', imagem_url: null },
      ]),
    )
    expect(cartas[1]).toStrictEqual({
      pontos: 45,
      nome: 'Kit Limão',
      descricao: '6 latas + Energito',
      imagem: FOTO,
      daFoto: true,
    })
    expect(cartas[3]).toStrictEqual({
      pontos: 75,
      nome: '01 FD BALY + 01 Cooler',
      descricao: 'Cooler azul',
      imagem: '/img/premios/lista-mini-cooler.webp',
      daFoto: false,
    })
  })
})
