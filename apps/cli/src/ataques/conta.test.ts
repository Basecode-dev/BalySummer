import { describe, expect, test } from 'vitest'
import {
  faseConta,
  formatoDe,
  jwtForjado,
  OPCAO_DO_VERIFY,
  primeiro429,
  puloDoVerify,
  temposParecidos,
  vereditoDoVerify,
} from './conta.ts'

describe('ataque conta: peças puras', () => {
  test('o 31º /verify só roda no dev e só com a opção explícita (P-143); na pilha local, sempre pulado', () => {
    // Pilha local: o Auth da Supabase CLI não limita o /verify por IP. Pulado mesmo com a opção.
    for (const env of [{}, { [OPCAO_DO_VERIFY]: '1' }]) {
      expect(puloDoVerify({ modo: 'local' }, env)).toMatch(/GOTRUE_RATE_LIMIT_HEADER.*prova.*dev/)
    }
    // Dev: sem a opção, pulado (bloquearia o IP desta máquina); com ela, roda.
    expect(puloDoVerify({ modo: 'ligado' }, {})).toMatch(new RegExp(`${OPCAO_DO_VERIFY}=1`))
    expect(puloDoVerify({ modo: 'ligado' }, { [OPCAO_DO_VERIFY]: 'sim' })).not.toBeNull()
    expect(puloDoVerify({ modo: 'ligado' }, { [OPCAO_DO_VERIFY]: '1' })).toBeNull()
  })

  test('veredito do /verify no dev: 31 respostas sem 429 reprovam; 429 até a 31ª bloqueia', () => {
    const semLimite = vereditoDoVerify(Array.from({ length: 31 }, () => 403))
    expect(semLimite.bloqueado).toBe(false)
    expect(semLimite.evidencia).toBe('31 respostas sem 429 (403)')
    const naHora = vereditoDoVerify([...Array.from({ length: 30 }, () => 403), 429])
    expect(naHora).toEqual({ bloqueado: true, evidencia: '429 na 31ª (antes: 403)' })
    expect(vereditoDoVerify([403, 429]).bloqueado).toBe(true)
  })

  test('JWT forjado: HS256, payload legível e assinatura que muda a cada chamada (segredo sorteado)', () => {
    const [cabecalho = '', corpo = '', assinatura = ''] = jwtForjado({ role: 'anon' }).split('.')
    expect(JSON.parse(Buffer.from(cabecalho, 'base64url').toString())).toEqual({ alg: 'HS256', typ: 'JWT' })
    expect(JSON.parse(Buffer.from(corpo, 'base64url').toString())).toEqual({ role: 'anon' })
    expect(assinatura).toMatch(/^[\w-]{43}$/)
    expect(jwtForjado({ role: 'anon' })).not.toBe(jwtForjado({ role: 'anon' }))
  })

  test('formato da resposta: chaves e tipos, sem os valores; o erro pelo código', () => {
    const a = formatoDe({ ok: true, dados: { token_cadastro: 'x', email: 'a***@teste.local', expira_em: '1' } })
    const b = formatoDe({ ok: true, dados: { email: 'b***@teste.local', expira_em: '2', token_cadastro: 'y' } })
    expect(a).toBe(b)
    expect(a).toBe('ok:email=string,expira_em=string,token_cadastro=string')
    expect(formatoDe({ ok: true, dados: { email: 'a', cpf_em_uso: true } })).not.toBe(a)
    expect(formatoDe({ ok: false, erro: 'cpf_impedido' })).toBe('erro:cpf_impedido')
  })

  test('tempos com folga larga: os dois acima do mínimo e a menos de 2 s um do outro', () => {
    expect(temposParecidos(1010, 1180)).toBe(true)
    expect(temposParecidos(1010, 3100)).toBe(false)
    expect(temposParecidos(120, 1010)).toBe(false)
  })

  test('posição do primeiro 429', () => {
    expect(primeiro429([403, 403, 429])).toBe(3)
    expect(primeiro429(Array.from({ length: 31 }, () => 403))).toBeNull()
  })

  test('a fase cobre os itens do §6 (1, 4, 5 e 6) com ids únicos', () => {
    const ids = faseConta.cenarios.map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const prefixo of ['S01-A1-', 'S01-15-', 'S01-08-', 'S01-A2-', 'S6-1-', 'S01-A6-', 'S6-5-', 'S6-6-']) {
      expect(ids.some((id) => id.startsWith(prefixo))).toBe(true)
    }
  })
})
