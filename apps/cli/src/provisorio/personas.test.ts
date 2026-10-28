import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { gravarSessao } from '../comandos/contaSessao.ts'
import { ErroDeUso } from '../saida.ts'
import { exigirRotulo, listarPersonas, novoRotulo, pastasDoApp, personaDoEmail, resumoDaPersona } from './personas.ts'

const CONTEXTO = { ip: '2001:db8::1', user_agent: 'baly-app-provisorio/1', aparelho: 'aparelho-de-teste' }
const AGORA = Date.parse('2026-10-28T12:00:00Z')

let pasta = ''

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'app-provisorio-'))
})

afterEach(() => {
  rmSync(pasta, { recursive: true, force: true })
})

describe('rótulos', () => {
  test('novo rótulo no formato do tipo; a página só escolhe rótulos desse formato (nada de caminho)', () => {
    expect(novoRotulo('cliente')).toMatch(/^cliente-[0-9a-f]{8}$/)
    expect(exigirRotulo('auditor-0a1b2c3d', 'auditor')).toBe('auditor-0a1b2c3d')
    for (const valor of [null, 'cliente-0a1b2c3d', '../auditor-0a1b2c3d', 'auditor-0A1B2C3D', 'padrao']) {
      expect(() => exigirRotulo(valor, 'auditor')).toThrow(ErroDeUso)
    }
  })

  test('as sessões do app ficam numa frente própria da CLI, com a equipe numa subpasta', () => {
    const pastas = pastasDoApp({ LOCALAPPDATA: 'C:\\Dados' })
    expect(pastas.clientes).toBe(join('C:\\Dados', 'baly-cli', 'sessoes', 'app-provisorio'))
    expect(pastas.equipe).toBe(join(pastas.clientes, 'equipe'))
  })
})

describe('situação da persona', () => {
  const base = { versao: 1 as const, email: 'a@teste.local', user_id: null, contexto: CONTEXTO, atualizada_em: 'x' }

  test('pendente (falta confirmar), ativa, vencida e sem sessão', () => {
    expect(resumoDaPersona('cliente-0a1b2c3d', { ...base, token_cadastro: 't' }, AGORA).situacao).toBe('pendente')
    const sessao = (expira: number) => ({ access_token: 'a', refresh_token: 'r', expira_em: expira })
    expect(resumoDaPersona('r', { ...base, sessao: sessao(AGORA / 1000 + 60) }, AGORA).situacao).toBe('ativa')
    expect(resumoDaPersona('r', { ...base, sessao: sessao(AGORA / 1000 - 60) }, AGORA).situacao).toBe('vencida')
    expect(resumoDaPersona('r', base, AGORA)).toMatchObject({ situacao: 'sem_sessao', tem_senha_guardada: false })
  })
})

describe('listarPersonas', () => {
  test('só os arquivos do tipo pedido; ignora o cofre do TOTP, arquivo estragado e conta que não é de teste', () => {
    gravarSessao(pasta, 'cliente-00000001', { versao: 1, email: 'um@teste.local', user_id: null, contexto: CONTEXTO })
    gravarSessao(pasta, 'auditor-00000002', { versao: 1, email: 'dois@teste.local', user_id: null, contexto: CONTEXTO })
    writeFileSync(join(pasta, 'cliente-00000003.json'), '{estragado')
    writeFileSync(join(pasta, 'cliente-00000004.totp.json'), '{}')
    writeFileSync(
      join(pasta, 'cliente-00000005.json'),
      JSON.stringify({ versao: 1, email: 'real@exemplo.com', user_id: null, contexto: CONTEXTO, atualizada_em: 'x' }),
    )
    writeFileSync(join(pasta, 'padrao.json'), '{}')

    expect(listarPersonas(pasta, 'cliente', AGORA).map((p) => p.rotulo)).toEqual(['cliente-00000001'])
    expect(listarPersonas(pasta, 'auditor', AGORA).map((p) => p.email)).toEqual(['dois@teste.local'])
    expect(personaDoEmail(pasta, 'um@teste.local')).toBe('cliente-00000001')
    expect(personaDoEmail(pasta, 'outro@teste.local')).toBeNull()
  })

  test('pasta que ainda não existe: lista vazia', () => {
    expect(listarPersonas(join(pasta, 'nao-existe'), 'cliente')).toEqual([])
  })

  test('o resumo nunca leva token, senha nem token do cadastro', () => {
    gravarSessao(pasta, 'cliente-00000001', {
      versao: 1,
      email: 'um@teste.local',
      user_id: null,
      contexto: CONTEXTO,
      token_cadastro: 'token-do-cadastro',
      senha_de_teste: 'senha-de-teste-1A',
    })
    const texto = JSON.stringify(listarPersonas(pasta, 'cliente', AGORA))
    expect(texto).not.toContain('token-do-cadastro')
    expect(texto).not.toContain('senha-de-teste-1A')
    expect(texto).toContain('"tem_senha_guardada":true')
  })
})
