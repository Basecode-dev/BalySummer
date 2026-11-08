import { describe, expect, test } from 'vitest'
import * as conteudo from './conteudo.ts'
import { imagensPorPontos, montarCartasDosPremios, nomesPorPontos } from './especificacoes.ts'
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
  test('por pontos da faixa: a primeira de cada pontuação, só os nomes preenchidos', () => {
    const mapa = nomesPorPontos([
      { faixa_pontos: 45, nome: ' Kit Limão ' },
      { faixa_pontos: 45, nome: 'outro' },
      { faixa_pontos: 30, nome: '  ' },
      { faixa_pontos: 75, nome: null },
      { faixa_pontos: 60 },
      { faixa_pontos: 90, nome: 'Ioiô azul' },
    ])
    expect([...mapa.entries()]).toEqual([
      [45, 'Kit Limão'],
      [90, 'Ioiô azul'],
    ])
  })

  test('sem cadastro: as 8 faixas com o nome do Anexo II (vs1) e a arte do colega de cada brinde', () => {
    const cartas = montarCartasDosPremios(new Map())
    const ioio = '/img/premios/lista-ioios.webp'
    expect(cartas).toStrictEqual([
      { pontos: 30, nome: '01 ioiô BALY', imagem: ioio },
      { pontos: 45, nome: '01 FD BALY Limão + 01 Energito', imagem: '/img/premios/lista-energito.webp' },
      { pontos: 60, nome: '01 ioiô BALY', imagem: ioio },
      { pontos: 75, nome: '01 FD BALY + 01 Cooler', imagem: '/img/premios/lista-mini-cooler.webp' },
      { pontos: 90, nome: '01 ioiô BALY', imagem: ioio },
      { pontos: 120, nome: '01 ioiô BALY', imagem: ioio },
      { pontos: 150, nome: '01 ioiô BALY', imagem: ioio },
      { pontos: 200, nome: '01 Kit Caixa Baly Verão', imagem: '/img/premios/lista-frasqueira.webp' },
    ])
    // O texto de exemplo do mockup ("modelo aleatório") não entra: o regulamento diz que a Promotora define a cor.
    expect(JSON.stringify(cartas).toLowerCase()).not.toContain('aleatóri')
  })

  test('com cadastro: o nome do administrador; sem nome na faixa, o do Anexo II', () => {
    const cartas = montarCartasDosPremios(nomesPorPontos([{ faixa_pontos: 45, nome: 'Kit Limão' }]))
    expect(cartas[1]).toMatchObject({ pontos: 45, nome: 'Kit Limão' })
    expect(cartas[3]).toMatchObject({ pontos: 75, nome: '01 FD BALY + 01 Cooler' })
  })

  test('foto: a que o administrador subiu (a primeira de cada pontuação); sem foto, a arte do colega', () => {
    const faixas = [
      {
        faixa_pontos: 45,
        nome: 'Kit Limão',
        imagem_url: 'https://ref.supabase.co/storage/v1/object/public/premios/45.webp',
      },
      {
        faixa_pontos: 45,
        nome: 'outro',
        imagem_url: 'https://ref.supabase.co/storage/v1/object/public/premios/x.webp',
      },
      { faixa_pontos: 75, nome: 'Cooler', imagem_url: null },
      { faixa_pontos: 90, nome: 'Ioiô', imagem_url: '' },
    ]
    const cartas = montarCartasDosPremios(nomesPorPontos(faixas), imagensPorPontos(faixas))
    expect(cartas[1]?.imagem).toBe('https://ref.supabase.co/storage/v1/object/public/premios/45.webp')
    expect(cartas[3]?.imagem).toBe('/img/premios/lista-mini-cooler.webp')
    expect(cartas[4]?.imagem).toBe('/img/premios/lista-ioios.webp')
    expect(cartas[7]?.imagem).toBe('/img/premios/lista-frasqueira.webp')
  })
})
