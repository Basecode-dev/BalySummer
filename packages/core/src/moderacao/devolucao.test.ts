import { describe, expect, test } from 'vitest'
import { falha } from '../nucleo/erros.ts'
import type { CodigoErro } from '../nucleo/erros.ts'
import { codigoDoMotivoSql } from '../nucleo/mapaSql.ts'
import { ehCodigoErro } from '../nucleo/mensagens.ts'
import type { Servico } from '../nucleo/servico.ts'
import {
  argsDe,
  contexto,
  cupomParaRevisao,
  dublesDaModeracao,
  excecaoSql,
  okSql,
  recusaSql,
  TOKEN,
} from './dubles.fixture.ts'
import type { RespostaDublada } from './dubles.fixture.ts'
import {
  criarServicosDaModeracao,
  devolver,
  devolverRecusado,
  FUNCOES_SQL_DA_MODERACAO as F,
  MOTIVOS_DA_DEVOLUCAO,
  TEXTOS_DA_DEVOLUCAO,
  ver,
} from './index.ts'
import { assinadorDublado } from './dubles.fixture.ts'

/**
 * S-14 (devolver para correção, 25/11): os serviços só validam a forma, mandam a sessão (D34) e mapeiam a recusa. As
 * regras (reserva própria, foto vista, uma devolução por cupom, só a gestão no recusado, fim do cadastro) são provadas
 * no pgTAP `046_devolver_para_correcao`.
 */

async function rodar<S, C extends CodigoErro>(
  servico: Servico<S, C>,
  entrada: unknown,
  respostas: Readonly<Record<string, RespostaDublada>> = {},
  opcoes: Parameters<typeof dublesDaModeracao>[1] = {},
) {
  const dubles = dublesDaModeracao(respostas, opcoes)
  const r = await servico(dubles.deps, { entrada, token: TOKEN, ctx: contexto() })
  return { r, ...dubles }
}

const DEVOLVIDO = okSql({ ok: true, id: 123, status: 'devolvido' })

describe('moderacao devolver (S-14)', () => {
  test('auditor ou gestão, com MFA, registro de acesso e a sessão na função (D34)', async () => {
    const { r, ordem, rpc, auditor, sessao } = await rodar(
      devolver,
      { id: 123, motivo: 'itens' },
      { [F.devolver]: DEVOLVIDO },
    )
    expect(r).toEqual({ ok: true, dados: { id: 123, protocolo: 'C-123', status: 'devolvido' } })
    expect(ordem).toEqual(['sessao', 'papel:auditor,gestao', 'acesso:moderacao.devolver', `sql:${F.devolver}`])
    expect(argsDe(rpc, F.devolver)).toEqual({ p_user_id: auditor, p_session_id: sessao, p_id: 123, p_motivo: 'itens' })
  })

  test.each([
    [{ id: 123 }],
    [{ id: 123, motivo: 'outro' }],
    [{ id: 123, motivo: 'itens', texto: 'livre' }],
    [{ id: 123, motivo: 'itens', user_id: 'x' }],
    [{ id: 0, motivo: 'itens' }],
  ])('entrada fora da forma → entrada_invalida, sem chamar o banco (%j)', async (entrada) => {
    const { r, rpc } = await rodar(devolver, entrada, { [F.devolver]: DEVOLVIDO })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.erro).toBe('entrada_invalida')
    expect(rpc).not.toHaveBeenCalled()
  })

  test.each([
    [excecaoSql('receipt_not_claimed'), 'reserva_expirada'],
    [excecaoSql('receipt_not_pending'), 'cupom_ja_decidido'],
    [excecaoSql('photo_not_viewed'), 'foto_nao_vista'],
    [excecaoSql('return_not_allowed'), 'devolucao_nao_permitida'],
    [excecaoSql('return_reason_invalid', '22023'), 'entrada_invalida'],
    [excecaoSql('receipt_not_found', 'P0002'), 'cupom_nao_encontrado'],
    [recusaSql('conflict_of_interest'), 'conflito_interesse'],
    [recusaSql('cadastro_encerrado'), 'cadastro_encerrado'],
    [excecaoSql('owner_restricted', '42501'), 'conta_nao_aprovavel'],
    [excecaoSql('forbidden', '42501'), 'sem_permissao'],
  ])('recusa do banco → %s', async (resposta, codigo) => {
    const { r } = await rodar(devolver, { id: 123, motivo: 'foto' }, { [F.devolver]: resposta })
    expect(r).toEqual({ ok: false, erro: codigo })
  })

  test('resposta de outro cupom ou fora da forma → erro_interno', async () => {
    for (const dado of [
      { ok: true, id: 124, status: 'devolvido' },
      { ok: true, id: 123, status: 'aprovado' },
    ]) {
      const { r } = await rodar(devolver, { id: 123, motivo: 'itens' }, { [F.devolver]: okSql(dado) })
      expect(r).toEqual({ ok: false, erro: 'erro_interno' })
    }
  })

  test('papel recusado → não chama o banco', async () => {
    const { r, rpc } = await rodar(
      devolver,
      { id: 123, motivo: 'itens' },
      { [F.devolver]: DEVOLVIDO },
      { papel: falha('sem_permissao') },
    )
    expect(r).toEqual({ ok: false, erro: 'sem_permissao' })
    expect(rpc).not.toHaveBeenCalled()
  })
})

describe('moderacao devolver-recusado (S-14, só a gestão)', () => {
  const ENTRADA = { protocolo: 'C-937', motivo: 'outra_nota', justificativa: '  participante pediu pelo SAC  ' }

  test('só a gestão; o protocolo vira id e a justificativa vai aparada', async () => {
    const { r, ordem, rpc } = await rodar(devolverRecusado, ENTRADA, {
      [F.devolverRecusado]: okSql({ ok: true, id: 937, status: 'devolvido' }),
    })
    expect(r).toEqual({ ok: true, dados: { id: 937, protocolo: 'C-937', status: 'devolvido' } })
    expect(ordem).toEqual(['sessao', 'papel:gestao', 'acesso:moderacao.devolverRecusado', `sql:${F.devolverRecusado}`])
    expect(argsDe(rpc, F.devolverRecusado)).toMatchObject({
      p_id: 937,
      p_motivo: 'outra_nota',
      p_justificativa: 'participante pediu pelo SAC',
    })
  })

  test.each(['curta', ' '.repeat(12), 'x'.repeat(201)])(
    'justificativa fora de 10 a 200 → motivo_obrigatorio no campo (%s)',
    async (justificativa) => {
      const { r, rpc } = await rodar(devolverRecusado, { ...ENTRADA, justificativa })
      expect(r.ok).toBe(false)
      if (!r.ok) {
        expect(r.erro).toBe('entrada_invalida')
        expect(r.campos).toEqual({ justificativa: 'motivo_obrigatorio' })
      }
      expect(rpc).not.toHaveBeenCalled()
    },
  )

  test.each([
    [excecaoSql('return_not_allowed'), 'devolucao_nao_permitida'],
    [excecaoSql('reason_required', '22023'), 'motivo_obrigatorio'],
    [recusaSql('cadastro_encerrado'), 'cadastro_encerrado'],
    [excecaoSql('owner_restricted', '42501'), 'conta_nao_aprovavel'],
  ])('recusa do banco → %s', async (resposta, codigo) => {
    const { r } = await rodar(devolverRecusado, ENTRADA, { [F.devolverRecusado]: resposta })
    expect(r).toEqual({ ok: false, erro: codigo })
  })
})

describe('moderacao ver: a correção do participante (S-14)', () => {
  test('sem a migração (sem "correcao") e sem devolução: nulo', async () => {
    for (const extra of [{}, { correcao: null }]) {
      const { r } = await rodar(ver, { id: 123 }, { [F.ver]: okSql(cupomParaRevisao(extra)) })
      if (!r.ok) throw new Error(r.erro)
      expect(r.dados.correcao).toBeNull()
    }
  })

  test('corrigido pelo participante: motivo, datas em ISO, pontos e itens de antes, foto nova', async () => {
    const correcao = {
      motivo: 'itens',
      devolvido_em: '2026-11-25T13:00:00.123456+00:00',
      corrigido_em: '2026-11-25T14:30:00+00:00',
      pontos_antes: 2,
      foto_nova: false,
      itens_antes: [{ sku: 'trad', nome: 'Baly Tradicional', embalagem: '473 ml', qtd: 2 }],
    }
    const { r } = await rodar(ver, { id: 123 }, { [F.ver]: okSql(cupomParaRevisao({ correcao })) })
    if (!r.ok) throw new Error(r.erro)
    expect(r.dados.correcao).toEqual({
      ...correcao,
      devolvido_em: '2026-11-25T13:00:00.123Z',
      corrigido_em: '2026-11-25T14:30:00.000Z',
    })
  })
})

describe('motivos da devolução (S-14)', () => {
  test('a lista fechada tem texto para o participante, igual ao do banco (`private.texto_da_devolucao`)', () => {
    expect(MOTIVOS_DA_DEVOLUCAO).toEqual(['itens', 'foto', 'outra_nota'])
    expect(TEXTOS_DA_DEVOLUCAO).toEqual({
      itens: 'Os itens não conferem com o cupom.',
      foto: 'A foto está ilegível ou cortada.',
      outra_nota: 'A foto é de outra nota.',
    })
  })

  test.each([
    ['return_not_allowed', 'devolucao_nao_permitida'],
    ['return_reason_invalid', 'entrada_invalida'],
    ['correction_not_allowed', 'correcao_nao_permitida'],
  ])('código SQL %s → %s, com texto', (sql, contrato) => {
    expect(codigoDoMotivoSql(sql)).toBe(contrato)
    expect(ehCodigoErro(contrato)).toBe(true)
  })

  test('os serviços da moderação incluem os dois da devolução', () => {
    const servicos = criarServicosDaModeracao({ fotos: assinadorDublado().assinador })
    expect(servicos.devolver).toBe(devolver)
    expect(servicos.devolverRecusado).toBe(devolverRecusado)
  })
})
