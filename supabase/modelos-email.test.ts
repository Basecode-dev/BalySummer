/**
 * Modelos de e-mail do Auth (`supabase/templates/`, declarados em [auth.email.template.*] do config.toml). O fluxo é só
 * por código de 10 dígitos: cada modelo tem o `{{ .Token }}`, nenhum link (nem `{{ .ConfirmationURL }}`), nenhuma
 * imagem ou recurso externo, nenhum dado da pessoa e os avisos obrigatórios em português.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'
import { MODELOS_DE_EMAIL } from '../apps/cli/src/producao/constantes.ts'

const PASTA = resolve(import.meta.dirname, 'templates')
const ler = (arquivo: string) => readFileSync(resolve(PASTA, arquivo), 'utf8')

/** Variáveis do Auth que o modelo não pode usar: link de login, hash do token, redirecionamento ou dado da pessoa. */
const PROIBIDAS = ['ConfirmationURL', 'TokenHash', 'RedirectTo', 'SiteURL', '.Email', '.NewEmail', '.Data']

describe('modelos de e-mail (supabase/templates)', () => {
  test('existe um arquivo por modelo declarado e nenhum a mais', () => {
    const arquivos = readdirSync(PASTA).filter((nome) => nome.endsWith('.html'))
    expect(arquivos.sort()).toEqual(Object.values(MODELOS_DE_EMAIL).sort())
  })

  for (const [nome, arquivo] of Object.entries(MODELOS_DE_EMAIL)) {
    describe(`${nome} (${arquivo})`, () => {
      const html = ler(arquivo)

      test('traz o código uma vez e nenhuma outra variável do Auth', () => {
        expect(html.split('{{ .Token }}').length - 1).toBe(1)
        expect([...html.matchAll(/\{\{[^}]*\}\}/g)].map((m) => m[0])).toEqual(['{{ .Token }}'])
        for (const proibida of PROIBIDAS) expect(html, proibida).not.toContain(proibida)
      })

      test('sem link, imagem, script, formulário nem recurso externo', () => {
        expect(html).not.toMatch(/<a[\s>]/i)
        expect(html).not.toMatch(/<(img|script|iframe|form|link|object|embed|svg)[\s>]/i)
        expect(html).not.toMatch(/https?:\/\/|\/\/[a-z0-9.-]+\.[a-z]{2,}/i)
        expect(html).not.toMatch(/url\(|@import|src=|href=|<!--/i)
      })

      test('português, acessível e com os avisos obrigatórios', () => {
        expect(html).toMatch(/^<!doctype html>\n<html lang="pt-BR">/)
        expect(html).toMatch(/<meta charset="utf-8" \/>/)
        expect(html).toMatch(/<title>[^<]{5,}<\/title>/)
        expect(html).toMatch(/<h1[^>]*>[^<]{5,}<\/h1>/)
        expect(html).toContain('Baly Energia Boa Sempre Volta')
        expect(html).toContain('10 minutos')
        expect(html).toContain('Não compartilhe este código.')
        expect(html).toContain('A Baly nunca pede esse código')
      })
    })
  }
})
