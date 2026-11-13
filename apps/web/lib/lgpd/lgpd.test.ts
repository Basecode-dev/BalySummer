import { describe, expect, test, vi } from 'vitest'
import { fimDoDiaEmSaoPaulo } from '@baly/core/conta'
import { diaMesAno } from '@/components/app/datas'
import {
  confirmaProtocolo,
  mostraAtendimento,
  pedidoMudou,
  prazoNaGestao,
  situacaoNaGestao,
  textoDaLiberacao,
  textoDoResultadoDaExclusao,
  totaisDaLista,
} from './gestao.ts'
import { dataDoPrazo, diaMesDoPrazo } from './prazo.ts'
import { baixarArquivoJson, devolverOFoco, erroDoDownload, nomeDoArquivoLgpd, situacaoDoTitular } from './titular.ts'
import type { AlvosDoFoco, AmbienteDoDownload } from './titular.ts'

/**
 * Atendimento LGPD (S-10): o que a tela mostra de cada pedido, para a gestão e para o titular. Puro: a regra de quem
 * pode o quê continua no núcleo (`acoes`, `pode_baixar`) e no banco (as recusas, sob trava).
 */

describe('data do prazo (no dia de São Paulo)', () => {
  test('o fim do dia em São Paulo (como o núcleo manda) mostra o próprio dia', () => {
    const prazo = fimDoDiaEmSaoPaulo('2026-11-27')
    expect(dataDoPrazo(prazo)).toBe('27/11/2026')
    expect(diaMesDoPrazo(prazo)).toBe('27/11')
  })

  test('o erro de antes: o dia sem hora lido como meia-noite UTC caía no dia anterior em São Paulo', () => {
    expect(diaMesAno('2026-11-27')).toBe('26/11/2026')
    // Um dia `AAAA-MM-DD` que ainda chegue sem hora é mostrado como está.
    expect(dataDoPrazo('2026-11-27')).toBe('27/11/2026')
    expect(diaMesDoPrazo('2026-11-27')).toBe('27/11')
  })

  test('virada de mês e de ano', () => {
    expect(dataDoPrazo(fimDoDiaEmSaoPaulo('2026-11-30'))).toBe('30/11/2026')
    expect(dataDoPrazo(fimDoDiaEmSaoPaulo('2026-12-31'))).toBe('31/12/2026')
    expect(diaMesDoPrazo(fimDoDiaEmSaoPaulo('2027-01-01'))).toBe('01/01')
  })

  test('texto que não é data: vazio', () => {
    expect(dataDoPrazo('amanhã')).toBe('')
    expect(diaMesDoPrazo('amanhã')).toBe('')
  })
})

/** O banco libera até o fim do 7º dia em São Paulo: liberado em 12/11 → 19/11 23:59:59 em SP (20/11 em UTC). */
const ATE_O_FIM_DO_7O_DIA = fimDoDiaEmSaoPaulo('2026-11-19')

describe('situação na lista da gestão', () => {
  const base = { tipo: 'acesso', status: 'pendente', disponivel_ate: null, a_concluir: false } as const

  test('pendente, liberado até, atendido e respondido', () => {
    expect(situacaoNaGestao(base)).toEqual({ rotulo: 'Pendente', classe: 'status--analise' })
    expect(situacaoNaGestao({ ...base, status: 'executado', disponivel_ate: '2026-11-20T15:00:00.000Z' })).toEqual({
      rotulo: 'Liberado até 20/11',
      classe: 'status--ok',
    })
    expect(situacaoNaGestao({ ...base, tipo: 'exclusao', status: 'executado' })).toEqual({
      rotulo: 'Atendido',
      classe: 'status--ok',
    })
    expect(situacaoNaGestao({ ...base, tipo: 'exclusao', status: 'respondido' })).toEqual({
      rotulo: 'Respondido',
      classe: 'status--neutro',
    })
  })

  test('acesso atendido no fluxo antigo (sem disponível até): "Atendido"', () => {
    expect(situacaoNaGestao({ ...base, status: 'executado' }).rotulo).toBe('Atendido')
  })

  test('exclusão feita com o acesso ainda aberto (a_concluir do núcleo): em alerta, não some como "Atendido"', () => {
    expect(situacaoNaGestao({ ...base, tipo: 'exclusao', status: 'executado', a_concluir: true })).toEqual({
      rotulo: 'Atendido · acesso não encerrado',
      classe: 'status--alerta',
    })
  })

  test('"Liberado até" é o dia do disponivel_ate em São Paulo (o fim do 7º dia não vira o dia seguinte)', () => {
    expect(situacaoNaGestao({ ...base, status: 'executado', disponivel_ate: ATE_O_FIM_DO_7O_DIA }).rotulo).toBe(
      'Liberado até 19/11',
    )
  })
})

describe('prazo na lista: destaque só no pendente vencendo ou vencido', () => {
  const prazo = fimDoDiaEmSaoPaulo('2026-11-27')

  test('vencido em vermelho, vencendo em alerta, em dia sem destaque', () => {
    expect(prazoNaGestao({ prazo_ate: prazo, prazo_situacao: 'vencido' })).toEqual({
      texto: '27/11/2026 · vencido',
      classe: 'status--erro',
    })
    expect(prazoNaGestao({ prazo_ate: prazo, prazo_situacao: 'vencendo' })).toEqual({
      texto: '27/11/2026 · vencendo',
      classe: 'status--alerta',
    })
    expect(prazoNaGestao({ prazo_ate: prazo, prazo_situacao: 'em_dia' })).toEqual({
      texto: '27/11/2026',
      classe: null,
    })
  })

  test('atendido ou respondido (situação nula): só a data', () => {
    expect(prazoNaGestao({ prazo_ate: prazo, prazo_situacao: null })).toEqual({ texto: '27/11/2026', classe: null })
  })
})

describe('totais do topo da lista', () => {
  test('com pendentes: pendente em análise, vencendo em alerta, vencido em vermelho', () => {
    expect(totaisDaLista({ pendentes: 5, vencendo: 2, vencidos: 1, a_concluir: 0 })).toEqual([
      { rotulo: '5 pendentes', classe: 'status--analise' },
      { rotulo: '2 vencendo em até 3 dias', classe: 'status--alerta' },
      { rotulo: '1 vencido', classe: 'status--erro' },
    ])
  })

  test('zerados ficam neutros; singular e plural', () => {
    expect(totaisDaLista({ pendentes: 1, vencendo: 0, vencidos: 0, a_concluir: 0 })).toEqual([
      { rotulo: '1 pendente', classe: 'status--analise' },
      { rotulo: '0 vencendo em até 3 dias', classe: 'status--neutro' },
      { rotulo: '0 vencidos', classe: 'status--neutro' },
    ])
  })

  test('exclusões com o acesso a encerrar: o total em alerta, só acima de zero (singular e plural)', () => {
    expect(totaisDaLista({ pendentes: 0, vencendo: 0, vencidos: 0, a_concluir: 1 }).at(-1)).toEqual({
      rotulo: '1 com o acesso a encerrar',
      classe: 'status--alerta',
    })
    expect(totaisDaLista({ pendentes: 2, vencendo: 0, vencidos: 0, a_concluir: 3 })).toEqual([
      { rotulo: '2 pendentes', classe: 'status--analise' },
      { rotulo: '0 vencendo em até 3 dias', classe: 'status--neutro' },
      { rotulo: '0 vencidos', classe: 'status--neutro' },
      { rotulo: '3 com o acesso a encerrar', classe: 'status--alerta' },
    ])
    expect(totaisDaLista({ pendentes: 2, vencendo: 0, vencidos: 0, a_concluir: 0 })).toHaveLength(3)
  })
})

describe('confirmação da exclusão pelo protocolo', () => {
  test('igual ao protocolo (espaços em volta e minúsculas não contam)', () => {
    expect(confirmaProtocolo('LGPD-000123', 'LGPD-000123')).toBe(true)
    expect(confirmaProtocolo('  lgpd-000123 ', 'LGPD-000123')).toBe(true)
  })

  test('vazio, parcial ou outro protocolo: não confirma', () => {
    expect(confirmaProtocolo('', 'LGPD-000123')).toBe(false)
    expect(confirmaProtocolo('LGPD-00012', 'LGPD-000123')).toBe(false)
    expect(confirmaProtocolo('LGPD-000124', 'LGPD-000123')).toBe(false)
    expect(confirmaProtocolo('LGPD-0001234', 'LGPD-000123')).toBe(false)
  })
})

describe('recusa do atendimento: o pedido mudou desde que a tela abriu', () => {
  test('travas novas, pedido já atendido ou respondido, titular já excluído, login ainda aberto: relê e fecha a janela', () => {
    for (const erro of [
      'pedido_lgpd_nao_pendente',
      'titular_excluido',
      'exclusao_conta_sinalizada',
      'exclusao_conta_bloqueada',
      'acesso_lgpd_pendente',
      'cupom_na_fila',
      'brinde_a_caminho',
      'login_nao_encerrado',
    ]) {
      expect(pedidoMudou(erro)).toBe(true)
    }
  })

  test('entrada, pedido não encontrado, sessão, permissão ou falha interna: nada mudou', () => {
    for (const erro of [
      'entrada_invalida',
      'pedido_lgpd_nao_encontrado',
      'pedido_lgpd_tipo_errado',
      'sessao_encerrada',
      'sem_permissao',
      'erro_interno',
    ]) {
      expect(pedidoMudou(erro)).toBe(false)
    }
  })
})

describe('o cartão "Atendimento"', () => {
  const nenhuma = { liberar: false, excluir: false, concluir_exclusao: false, responder: false } as const

  test('com alguma ação do pedido (excluir já vem do núcleo só sem trava)', () => {
    expect(mostraAtendimento({ ...nenhuma, liberar: true }, false)).toBe(true)
    expect(mostraAtendimento({ ...nenhuma, responder: true }, false)).toBe(true)
    expect(mostraAtendimento({ ...nenhuma, concluir_exclusao: true }, false)).toBe(true)
    expect(mostraAtendimento({ ...nenhuma, excluir: true }, false)).toBe(true)
  })

  test('sem ação nenhuma: some, menos quando a última ação foi recusada (o erro não pode sumir com a releitura)', () => {
    expect(mostraAtendimento(nenhuma, false)).toBe(false)
    expect(mostraAtendimento(nenhuma, true)).toBe(true)
  })
})

describe('textos do resultado (toast)', () => {
  test('excluir: "Dados excluídos" e, sem o e-mail, o aviso de que ele não saiu', () => {
    expect(textoDoResultadoDaExclusao({ repetido: false, email_enviado: true })).toBe('Dados excluídos.')
    expect(textoDoResultadoDaExclusao({ repetido: false, email_enviado: false })).toBe(
      'Dados excluídos. O e-mail de confirmação não saiu.',
    )
  })

  test('encerrar o acesso (repetir a exclusão)', () => {
    expect(textoDoResultadoDaExclusao({ repetido: true, email_enviado: true })).toBe('Acesso da conta encerrado.')
    expect(textoDoResultadoDaExclusao({ repetido: true, email_enviado: false })).toBe(
      'Acesso da conta encerrado. O e-mail de confirmação não saiu.',
    )
  })

  test('login já encerrado antes (email_enviado null: nada foi tentado): sem o aviso do e-mail', () => {
    expect(textoDoResultadoDaExclusao({ repetido: true, email_enviado: null })).toBe('Acesso da conta encerrado.')
    expect(textoDoResultadoDaExclusao({ repetido: false, email_enviado: null })).toBe('Dados excluídos.')
  })

  test('liberar: a data até quando o titular baixa; já liberado, nada muda', () => {
    expect(textoDaLiberacao({ repetido: false, disponivel_ate: '2026-11-20T15:00:00.000Z' })).toBe(
      'Cópia liberada: disponível até 20/11.',
    )
    expect(textoDaLiberacao({ repetido: true, disponivel_ate: '2026-11-20T15:00:00.000Z' })).toBe(
      'A cópia já estava liberada.',
    )
    // O fim do 7º dia em São Paulo (como o banco grava) sai no próprio dia, não no seguinte (UTC).
    expect(textoDaLiberacao({ repetido: false, disponivel_ate: ATE_O_FIM_DO_7O_DIA })).toBe(
      'Cópia liberada: disponível até 19/11.',
    )
  })
})

describe('situação para o titular (bloco "Seus dados")', () => {
  const pedido = {
    tipo: 'acesso',
    status: 'pendente',
    prazo_ate: fimDoDiaEmSaoPaulo('2026-11-27'),
    disponivel_ate: null,
    pode_baixar: false,
  } as const

  test('pendente: em atendimento até o dia do prazo', () => {
    expect(situacaoDoTitular(pedido)).toEqual({ texto: 'Em atendimento (até 27/11)', baixar: false })
  })

  test('acesso liberado e no prazo (pode_baixar do núcleo): "Pronto até" e o botão', () => {
    expect(
      situacaoDoTitular({
        ...pedido,
        status: 'executado',
        disponivel_ate: '2026-11-20T15:00:00.000Z',
        pode_baixar: true,
      }),
    ).toEqual({ texto: 'Pronto até 20/11', baixar: true })
  })

  test('"Pronto até" é o dia do disponivel_ate em São Paulo (o fim do 7º dia)', () => {
    expect(
      situacaoDoTitular({ ...pedido, status: 'executado', disponivel_ate: ATE_O_FIM_DO_7O_DIA, pode_baixar: true }),
    ).toEqual({ texto: 'Pronto até 19/11', baixar: true })
  })

  test('acesso liberado e vencido: atendido, sem botão', () => {
    expect(situacaoDoTitular({ ...pedido, status: 'executado', disponivel_ate: '2026-11-01T15:00:00.000Z' })).toEqual({
      texto: 'Atendido (prazo para baixar encerrado)',
      baixar: false,
    })
  })

  test('exclusão atendida, acesso antigo e respondido', () => {
    expect(situacaoDoTitular({ ...pedido, tipo: 'exclusao', status: 'executado' })).toEqual({
      texto: 'Atendido',
      baixar: false,
    })
    expect(situacaoDoTitular({ ...pedido, status: 'executado' })).toEqual({ texto: 'Atendido', baixar: false })
    expect(situacaoDoTitular({ ...pedido, tipo: 'exclusao', status: 'respondido' })).toEqual({
      texto: 'Respondido',
      baixar: false,
    })
  })

  test('sem o pode_baixar do núcleo não há botão, mesmo com a data no futuro', () => {
    expect(
      situacaoDoTitular({ ...pedido, status: 'executado', disponivel_ate: '2099-01-01T00:00:00.000Z' }).baixar,
    ).toBe(false)
  })
})

describe('erro do download: o da senha embaixo dela (com o foco); o resto, no aviso da caixa', () => {
  test('senha incorreta ou campo da senha recusado: na senha', () => {
    expect(erroDoDownload({ erro: 'senha_incorreta', mensagem: 'Senha incorreta.' })).toEqual({
      senha: 'Senha incorreta.',
    })
    expect(
      erroDoDownload({
        erro: 'entrada_invalida',
        mensagem: 'Confira os campos destacados.',
        campos: { senha: { mensagem: 'Digite a sua senha.' } },
      }),
    ).toEqual({ senha: 'Digite a sua senha.' })
  })

  test('recusas definitivas (prazo encerrado, não liberado, pedido não encontrado): fecha a caixa e vai ao bloco', () => {
    for (const erro of ['download_expirado', 'dados_nao_liberados', 'pedido_lgpd_nao_encontrado']) {
      expect(erroDoDownload({ erro, mensagem: `Texto de ${erro}.` })).toEqual({ fechar: `Texto de ${erro}.` })
    }
  })

  test('limite, bloqueio, robô, falha interna: no aviso da caixa (dá para tentar de novo)', () => {
    for (const erro of ['limite_excedido', 'acesso_bloqueado', 'captcha_invalido', 'erro_interno']) {
      expect(erroDoDownload({ erro, mensagem: `Texto de ${erro}.` })).toEqual({ aviso: `Texto de ${erro}.` })
    }
    expect(
      erroDoDownload({
        erro: 'entrada_invalida',
        mensagem: 'Confira os campos destacados.',
        campos: { protocolo: { mensagem: 'Protocolo inválido.' } },
      }),
    ).toEqual({ aviso: 'Confira os campos destacados.' })
  })
})

describe('foco ao fechar a caixa "Baixar": nunca cai no body', () => {
  function alvos(com: { readonly baixar?: boolean; readonly aviso?: boolean }) {
    const botao = { focus: vi.fn() }
    const aviso = { focus: vi.fn() }
    const pedidos: string[] = []
    const a: AlvosDoFoco = {
      baixar: (protocolo) => {
        pedidos.push(protocolo)
        return com.baixar === true ? botao : null
      },
      aviso: () => (com.aviso === true ? aviso : null),
    }
    return { a, botao, aviso, pedidos }
  }

  test('cancelar: o foco volta ao "Baixar" do pedido que abriu a caixa', () => {
    const { a, botao, aviso, pedidos } = alvos({ baixar: true, aviso: true })
    expect(devolverOFoco('cancelou', 'LGPD-000123', a)).toBe(true)
    expect(pedidos).toEqual(['LGPD-000123'])
    expect(botao.focus).toHaveBeenCalledOnce()
    expect(aviso.focus).not.toHaveBeenCalled()
  })

  test('concluir ou recusa definitiva: o foco vai ao aviso do bloco (o texto do resultado)', () => {
    for (const fim of ['concluiu', 'recusou'] as const) {
      const { a, botao, aviso } = alvos({ baixar: true, aviso: true })
      expect(devolverOFoco(fim, 'LGPD-000123', a)).toBe(true)
      expect(aviso.focus).toHaveBeenCalledOnce()
      expect(botao.focus).not.toHaveBeenCalled()
    }
  })

  test('sem o alvo preferido, o outro: sem o botão (a lista mudou), o aviso; sem o aviso, o botão', () => {
    const semBotao = alvos({ aviso: true })
    expect(devolverOFoco('cancelou', 'LGPD-000123', semBotao.a)).toBe(true)
    expect(semBotao.aviso.focus).toHaveBeenCalledOnce()
    const semAviso = alvos({ baixar: true })
    expect(devolverOFoco('concluiu', 'LGPD-000123', semAviso.a)).toBe(true)
    expect(semAviso.botao.focus).toHaveBeenCalledOnce()
  })

  test('sem nenhum dos dois: não foca nada (e diz que não focou)', () => {
    const { a, botao, aviso } = alvos({})
    expect(devolverOFoco('cancelou', 'LGPD-000123', a)).toBe(false)
    expect(botao.focus).not.toHaveBeenCalled()
    expect(aviso.focus).not.toHaveBeenCalled()
  })
})

describe('arquivo do titular: montado no navegador, nada guardado', () => {
  function ambiente() {
    const ancora = { href: '', download: '', rel: '', click: vi.fn(), remove: vi.fn() }
    const blobs: Blob[] = []
    const depois: { fn: () => void; ms: number }[] = []
    const revogar = vi.fn()
    const amb: AmbienteDoDownload = {
      criarAncora: () => ancora,
      criarUrl: (blob) => {
        blobs.push(blob)
        return 'blob:https://promobaly.com.br/0b6f1f8e'
      },
      revogarUrl: revogar,
      depois: (fn, ms) => depois.push({ fn, ms }),
    }
    return { amb, ancora, blobs, depois, revogar }
  }

  test('o nome do núcleo (só dados-LGPD-<n>.json); qualquer outro vira o nome padrão', () => {
    expect(nomeDoArquivoLgpd('dados-LGPD-000123.json')).toBe('dados-LGPD-000123.json')
    expect(nomeDoArquivoLgpd('../../dados-LGPD-1.json')).toBe('dados-LGPD.json')
    expect(nomeDoArquivoLgpd('dados-LGPD-000123.html')).toBe('dados-LGPD.json')
  })

  test('JSON num Blob, link com download, clique e o endereço revogado depois', async () => {
    const { amb, ancora, blobs, depois, revogar } = ambiente()
    const arquivo = { sobre: { protocolo: 'LGPD-000123' }, dados: { perfil: { nome: 'Ana Sintética' } } }
    baixarArquivoJson('dados-LGPD-000123.json', arquivo, amb)
    expect(ancora.href).toBe('blob:https://promobaly.com.br/0b6f1f8e')
    expect(ancora.download).toBe('dados-LGPD-000123.json')
    expect(ancora.rel).toBe('noopener')
    expect(ancora.click).toHaveBeenCalledOnce()
    expect(ancora.remove).toHaveBeenCalledOnce()
    const [blob] = blobs
    expect(blob?.type).toBe('application/json')
    expect(JSON.parse((await blob?.text()) ?? '')).toEqual(arquivo)
    expect(revogar).not.toHaveBeenCalled()
    expect(depois).toHaveLength(1)
    depois[0]?.fn()
    expect(revogar).toHaveBeenCalledWith('blob:https://promobaly.com.br/0b6f1f8e')
  })

  test('nome fora do formato: baixa com o nome padrão', () => {
    const { amb, ancora } = ambiente()
    baixarArquivoJson('<script>.json', {}, amb)
    expect(ancora.download).toBe('dados-LGPD.json')
  })
})
