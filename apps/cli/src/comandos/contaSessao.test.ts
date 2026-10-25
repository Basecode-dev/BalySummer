import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { ErroDeUso } from '../saida.ts'
import { paraImprimir, tokenTurnstile, TOKEN_DE_TESTE_TURNSTILE } from './contaCli.ts'
import {
  apagarSessao,
  contextoDaSessao,
  contextoDoServico,
  gravarSessao,
  lerSessao,
  pastaDeSessoes,
} from './contaSessao.ts'

const pastas: string[] = []
function pastaTemporaria(): string {
  const pasta = mkdtempSync(join(tmpdir(), 'baly-sessoes-'))
  pastas.push(pasta)
  return pasta
}

afterEach(() => {
  for (const pasta of pastas.splice(0)) rmSync(pasta, { recursive: true, force: true })
})

const CONTEXTO = { ip: '2001:db8::1', user_agent: 'teste/1', aparelho: 'aparelho-1' }
const BASE = { versao: 1 as const, email: 'ana@teste.local', user_id: null, contexto: CONTEXTO }

describe('sessões da CLI: %LOCALAPPDATA%\\baly-cli\\sessoes\\<frente>, só contas de teste', () => {
  test('a pasta vem de BALY_CLI_FRENTE (padrão "geral") e recusa nome que escape da pasta', () => {
    expect(pastaDeSessoes({ LOCALAPPDATA: 'C:\\Dados', BALY_CLI_FRENTE: 'roteiro-ab12' })).toBe(
      join('C:\\Dados', 'baly-cli', 'sessoes', 'roteiro-ab12'),
    )
    expect(pastaDeSessoes({ LOCALAPPDATA: 'C:\\Dados' })).toBe(join('C:\\Dados', 'baly-cli', 'sessoes', 'geral'))
    expect(() => pastaDeSessoes({ LOCALAPPDATA: 'C:\\Dados', BALY_CLI_FRENTE: '..\\fora' })).toThrow(ErroDeUso)
  })

  test('grava e lê a sessão; rótulo que escape da pasta e conta que não é de teste são recusados', () => {
    const pasta = pastaTemporaria()
    const sessao = { access_token: 'a', refresh_token: 'r', expira_em: 1 }
    gravarSessao(pasta, 'ana', { ...BASE, sessao })
    expect(lerSessao(pasta, 'ana')).toMatchObject({ ...BASE, sessao })
    expect(lerSessao(pasta, 'outra')).toBeNull()
    expect(() => lerSessao(pasta, '../ana')).toThrow(ErroDeUso)
    expect(() => gravarSessao(pasta, 'real', { ...BASE, email: 'pessoa@gmail.com' })).toThrow(ErroDeUso)
    apagarSessao(pasta, 'ana')
    expect(lerSessao(pasta, 'ana')).toBeNull()
  })

  test('arquivo adulterado (e-mail que não é de teste, campo estranho) não vira sessão', () => {
    const pasta = pastaTemporaria()
    gravarSessao(pasta, 'ana', BASE)
    const texto = readFileSync(join(pasta, 'ana.json'), 'utf8').replace('ana@teste.local', 'ana@gmail.com')
    writeFileSync(join(pasta, 'ana.json'), texto)
    expect(() => lerSessao(pasta, 'ana')).toThrow(ErroDeUso)
    writeFileSync(join(pasta, 'ana.json'), '{ não é json')
    expect(() => lerSessao(pasta, 'ana')).toThrow(ErroDeUso)
  })

  test('contexto: variáveis BALY_CLI_* > arquivo da sessão > sintético (IPv6 de documentação)', () => {
    const gravada = { ...BASE, atualizada_em: '' }
    expect(contextoDaSessao(gravada, {})).toEqual(CONTEXTO)
    expect(contextoDaSessao(gravada, { BALY_CLI_IP: '198.51.100.9', BALY_CLI_APARELHO: 'outro' })).toEqual({
      ...CONTEXTO,
      ip: '198.51.100.9',
      aparelho: 'outro',
    })
    const sintetico = contextoDaSessao(null, {})
    expect(sintetico.ip.startsWith('2001:db8:')).toBe(true)
    expect(contextoDaSessao(null, {}).aparelho).not.toBe(sintetico.aparelho)
  })

  test('só o adaptador cria o IpConfiavel; IP mal formado é erro de uso (nunca um X-Forwarded-For)', () => {
    expect(contextoDoServico(CONTEXTO).ip).toBe('2001:db8::1')
    expect(() => contextoDoServico({ ...CONTEXTO, ip: '1.2.3.4, 5.6.7.8' })).toThrow(ErroDeUso)
  })
})

describe('saída da CLI: nada do adaptador no terminal', () => {
  test('sessão e token do cadastro nunca são impressos', () => {
    expect(
      paraImprimir({ primeiro_nome: 'Ana', sessao: { access_token: 'eyJ…' }, token_cadastro: 'v1:a:b:c' }),
    ).toEqual({ primeiro_nome: 'Ana' })
  })

  test('Turnstile: o informado; nenhum com --sem-turnstile; o de teste só no desenvolvimento', () => {
    const dev = { modo: 'local' as const, ref: null }
    const outro = { modo: 'ligado' as const, ref: 'zzzzzzzzzzzzzzzzzzzz' }
    expect(tokenTurnstile({ turnstile: 't' }, dev as never)).toEqual({ turnstile: 't' })
    expect(tokenTurnstile({ 'sem-turnstile': true, turnstile: 't' }, dev as never)).toEqual({})
    expect(tokenTurnstile({}, dev as never)).toEqual({ turnstile: TOKEN_DE_TESTE_TURNSTILE })
    expect(tokenTurnstile({}, outro as never)).toEqual({})
  })
})
