import { describe, expect, test } from 'vitest'
import { conteudoDoEmail, emailDoResgateConfirmado } from '@baly/core/email'
import { criarTransporteFalso } from '../dev/emailFake.ts'
import { textoDoEnvioFalso, textoDoResumo } from './jobEmails.ts'

/** `pnpm cli job emails` (resgate_confirmado): a saída tem só contagens, códigos e o destinatário mascarado. */
describe('job emails', () => {
  test('o transporte falso não envia nada e guarda só o destinatário mascarado, o assunto e os protocolos', async () => {
    const conteudo = emailDoResgateConfirmado({
      brindes: [
        {
          protocolo: 'BALY-2026-000123',
          nome: 'Ioiô Baly',
          modelo: 'Ioiô azul',
          faixa_pontos: 30,
          prazo_postagem_ate: '2026-12-05T19:14:28+00:00',
        },
      ],
    })
    if (conteudo === null) throw new Error('modelo')
    const falso = criarTransporteFalso([{ ok: false, codigo: 'smtp_limite', permanente: false, interromper: true }])
    expect(await falso.enviar({ para: 'pessoa.teste@teste.local', ...conteudo })).toMatchObject({ ok: false })
    expect(await falso.enviar({ para: 'outra@teste.local', ...conteudo })).toEqual({ ok: true })
    expect(falso.enviados()).toEqual([
      { para: 'p***@teste.local', assunto: conteudo.assunto, protocolos: ['BALY-2026-000123'] },
      { para: 'o***@teste.local', assunto: conteudo.assunto, protocolos: ['BALY-2026-000123'] },
    ])
    expect(JSON.stringify(falso.enviados())).not.toContain('pessoa.teste@')
  })

  test('S-10: os e-mails da LGPD na mesma fila, com o protocolo LGPD no que pode ser impresso', async () => {
    const conteudo = conteudoDoEmail('lgpd_respondido', { protocolo: 'LGPD-000124' })
    if (conteudo === null) throw new Error('modelo')
    const falso = criarTransporteFalso()
    await falso.enviar({ para: 'pessoa.teste@teste.local', ...conteudo })
    expect(falso.enviados()).toEqual([
      { para: 'p***@teste.local', assunto: conteudo.assunto, protocolos: ['LGPD-000124'] },
    ])
  })

  test('o resumo e o envio falso só com números, códigos e destinatário mascarado', () => {
    const resumo = textoDoResumo({
      pendentes: 2,
      em_envio: 1,
      enviados: 5,
      desistidos: 1,
      pendente_mais_antigo_min: 7,
      por_erro: { smtp_limite: 1 },
    })
    expect(resumo).toContain('2 pendentes · 1 em envio · 5 enviados · 1 desistidos')
    expect(resumo).toContain('smtp_limite 1')
    const envio = textoDoEnvioFalso({
      situacao: 'executado',
      reservados: 1,
      enviados: 1,
      falhas: 0,
      desistidos: 0,
      devolvidos: 0,
      ignorados: 0,
      nao_marcados: 0,
      emails: [{ para: 'p***@teste.local', assunto: 'Resgate confirmado', protocolos: ['BALY-2026-000123'] }],
    })
    expect(envio).toContain('nada saiu da máquina')
    expect(envio).toContain('p***@teste.local · Resgate confirmado · BALY-2026-000123')
  })
})
