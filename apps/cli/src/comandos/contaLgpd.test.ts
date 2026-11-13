import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import type { SaidaLgpdBaixar } from '@baly/core/conta'
import { ErroDeUso } from '../saida.ts'
import { comandosDaLgpdDaConta, destinoDoArquivoLgpd, gravarArquivoLgpd, textoDosPedidosLgpd } from './contaLgpd.ts'

/** `pnpm cli conta lgpd-pedidos` e `conta baixar-lgpd` (S-10): o arquivo vai para o disco, nunca para o terminal. */

const RAIZ = resolve(import.meta.dirname, '..', '..', '..', '..')
let pasta: string

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'baly-lgpd-'))
})

afterEach(() => {
  rmSync(pasta, { recursive: true, force: true })
})

const ARQUIVO: SaidaLgpdBaixar['arquivo'] = {
  sobre: {
    protocolo: 'LGPD-000123',
    gerado_em: '2026-11-12T13:00:00.000Z',
    campanha: 'Baly Energia Boa Sempre Volta',
    finalidade: 'f',
    origem: 'o',
    observacao: 'x',
    campos_ilegiveis: ['resgates[0].endereco'],
  },
  dados: {
    perfil: {
      nome: 'Persona Teste Sintetica',
      cpf: '12345678909',
      nascimento: '1990-05-20',
      celular: '11987654821',
      uf: 'SP',
      email: 'persona@teste.local',
      email_confirmado_em: null,
      criado_em: null,
      endereco: null,
      endereco_em: null,
    },
    consentimentos: [],
    cupons: [],
    pontos: [],
    saldo: null,
    resgates: [],
    avisos: [],
    pedidos_lgpd: [],
  },
}

describe('conta baixar-lgpd: grava o arquivo e devolve só o caminho e a contagem', () => {
  test('o arquivo tem o conteúdo inteiro; o que volta para imprimir, nenhum dado', () => {
    const destino = join(pasta, 'dados-LGPD-000123.json')
    const r = gravarArquivoLgpd(RAIZ, destino, { arquivo: ARQUIVO })
    expect(r).toEqual({ arquivo: destino, campos_ilegiveis: 1 })
    expect(JSON.parse(readFileSync(destino, 'utf8'))).toEqual(ARQUIVO)
    const impresso = JSON.stringify(r)
    for (const pedaco of ['12345678909', '11987654821', 'persona@teste.local', 'Persona']) {
      expect(impresso).not.toContain(pedaco)
    }
  })

  test('recusa a pasta do projeto (o arquivo não pode ir ao Git) e não sobrescreve outro arquivo', () => {
    expect(() => gravarArquivoLgpd(RAIZ, join(RAIZ, 'dados.json'), { arquivo: ARQUIVO })).toThrow(ErroDeUso)
    expect(() => gravarArquivoLgpd(RAIZ, join(RAIZ, 'apps', 'x.json'), { arquivo: ARQUIVO })).toThrow(
      'fora da pasta do projeto',
    )
    // Nome que começa com `..` continua dentro do projeto (não é subir de pasta).
    expect(() => gravarArquivoLgpd(RAIZ, join(RAIZ, '..dados.json'), { arquivo: ARQUIVO })).toThrow(
      'fora da pasta do projeto',
    )
    expect(() => gravarArquivoLgpd(RAIZ, RAIZ, { arquivo: ARQUIVO })).toThrow('fora da pasta do projeto')
    const existente = join(pasta, 'existente.json')
    writeFileSync(existente, 'antes')
    expect(() => gravarArquivoLgpd(RAIZ, existente, { arquivo: ARQUIVO })).toThrow('nada foi sobrescrito')
    expect(readFileSync(existente, 'utf8')).toBe('antes')
  })

  test('sem --protocolo ou --saida → erro de uso, antes de qualquer sessão ou chamada', async () => {
    const rodar = (args: string[]) => comandosDaLgpdDaConta.baixarLgpd.executar({ raiz: RAIZ, args })
    await expect(rodar(['--saida', join(pasta, 'a.json')])).rejects.toThrow('Informe --protocolo')
    await expect(rodar(['--protocolo', 'LGPD-000123'])).rejects.toThrow('Informe --saida')
  })

  test('destino recusado (no projeto ou já existente) → erro de uso antes do download (não gasta um dos 5 do dia)', async () => {
    const rodar = (args: string[]) => comandosDaLgpdDaConta.baixarLgpd.executar({ raiz: RAIZ, args })
    await expect(rodar(['--protocolo', 'LGPD-000123', '--saida', join(RAIZ, 'dados.json')])).rejects.toThrow(
      'fora da pasta do projeto',
    )
    const existente = join(pasta, 'existente.json')
    writeFileSync(existente, 'antes')
    await expect(rodar(['--protocolo', 'LGPD-000123', '--saida', existente])).rejects.toThrow('nada foi sobrescrito')
    expect(readFileSync(existente, 'utf8')).toBe('antes')
    expect(destinoDoArquivoLgpd(RAIZ, join(pasta, 'novo.json'))).toBe(join(pasta, 'novo.json'))
  })

  test('pasta de --saida que não existe (ou que é arquivo) → erro de uso antes do download', async () => {
    // Senão o erro só apareceria na gravação, depois de o banco contar o download e gravar `baixado_em`.
    const rodar = (args: string[]) => comandosDaLgpdDaConta.baixarLgpd.executar({ raiz: RAIZ, args })
    const semPasta = join(pasta, 'nao-existe', 'dados.json')
    expect(() => destinoDoArquivoLgpd(RAIZ, semPasta)).toThrow('A pasta de --saida não existe')
    await expect(rodar(['--protocolo', 'LGPD-000123', '--saida', semPasta])).rejects.toThrow(ErroDeUso)
    const arquivo = join(pasta, 'um-arquivo')
    writeFileSync(arquivo, 'x')
    expect(() => destinoDoArquivoLgpd(RAIZ, join(arquivo, 'dados.json'))).toThrow('A pasta de --saida não existe')
    expect(() => destinoDoArquivoLgpd(RAIZ, join(arquivo, 'sub', 'dados.json'))).toThrow(
      'A pasta de --saida não existe',
    )
  })
})

describe('conta lgpd-pedidos: situação, prazo, resposta e o comando para baixar', () => {
  test('uma linha por pedido, com o que o titular pode fazer', () => {
    const base = {
      em: '2026-11-10T13:00:00.000Z',
      prazo_ate: '2026-11-26T02:59:59.000Z',
      executado_em: null,
      disponivel_ate: null,
      baixado_em: null,
      resposta_motivo: null,
      pode_baixar: false,
    }
    const texto = textoDosPedidosLgpd({
      itens: [
        { ...base, protocolo: 'LGPD-000126', tipo: 'acesso', status: 'pendente' },
        {
          ...base,
          protocolo: 'LGPD-000125',
          tipo: 'acesso',
          status: 'executado',
          disponivel_ate: '2026-11-18T13:00:00.000Z',
          pode_baixar: true,
        },
        {
          ...base,
          protocolo: 'LGPD-000124',
          tipo: 'acesso',
          status: 'executado',
          disponivel_ate: '2026-11-11T13:00:00.000Z',
        },
        {
          ...base,
          protocolo: 'LGPD-000123',
          tipo: 'exclusao',
          status: 'respondido',
          resposta_motivo: 'obrigacao_legal',
        },
      ],
    })
    expect(texto.split('\n')).toEqual([
      'LGPD-000126 · acesso aos dados · em atendimento · atendemos até 25/11/2026',
      'LGPD-000125 · acesso aos dados · atendido · baixe até 18/11/2026, 10:00: pnpm cli conta baixar-lgpd ' +
        '--protocolo LGPD-000125 --saida <arquivo>',
      'LGPD-000124 · acesso aos dados · atendido · prazo para baixar encerrado',
      'LGPD-000123 · exclusão da conta · respondido · Os dados precisam ser mantidos para cumprir uma obrigação ' +
        'legal ou regulatória da promoção.',
    ])
    expect(textoDosPedidosLgpd({ itens: [] })).toBe('Nenhum pedido LGPD.')
  })
})
