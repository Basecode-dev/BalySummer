/**
 * Roteiro 3 · Brinde por faixa (plano v3 §8; S-09, que substitui o resgate pedido da S-07, e a S-12, regulamento vs3
 * de 17/11: o brinde é concedido e liberado para a entrega sozinho; S-07: L3, L4; S-05: H4), pela própria CLI, em
 * caixa-preta:
 *
 * 1. participante: `conta criar` → `conta confirmar` → cupom em passos → `cupom enviar` (9 pontos) → `conta endereco
 *    definir` (endereço sintético; senha de novo pela entrada padrão, Turnstile de teste) → `conta dados --celular`
 *    (celular sintético): o perfil fica completo **antes** da aprovação, ainda sem brinde para liberar;
 * 2. auditor de teste, administrador (`admin_roles.adm`, faixas-adm): `admin entrar` (TOTP) → `premios criar` (faixa =
 *    os pontos do cupom, 1 unidade) → `premios ativar` (o prêmio nasce inativo; ativar concede, em lote, a quem já
 *    tem os pontos) → `moderacao abrir` → `ver` → `foto` → `decidir --aprovar` (a aprovação credita e concede o brinde
 *    da faixa, sem débito);
 * 3. participante: `cartela` (acumulado 9) → `premios listar --logado` (faixa atingida e o brinde já `solicitado`
 *    sozinho, sem confirmação: liberado para a entrega com o prazo de 30 dias) → `historico resgates` (solicitado);
 * 4. auditor: `conferencia ver-pessoa` (S-21: abre o grupo do pedido, aqui só ele: endereço e celular copiados do
 *    perfil; D30, o banco guarda a versão vista de cada brinde) → `conferencia confirmar-todos` (`solicitado` →
 *    `aprovado`; auditoria_resgates); logística de teste: `admin
 *    entrar` (TOTP) → `logistica avancar` (→ `separado`) → `logistica avancar --rastreio --link` (→ `enviado`);
 * 5. participante: `historico resgates` (enviado, com o rastreio);
 * 6. logística: `logistica reenviar --confirmar` (extraviado ou avariado, regulamento 9.9: → `separado`, sem rastreio)
 *    → `logistica avancar --rastreio --link` (o rastreio novo: → `enviado` de novo); participante: `historico resgates`
 *    (enviado com o rastreio novo) → `conta sair`;
 * 7. limpeza: `premios desativar` do prêmio de teste (com brinde, ele nunca é apagado), e o resto do motor comum.
 *
 * No dev compartilhado, ativar a faixa de teste (9 pontos) também concede o brinde a outras contas de teste que já
 * têm 9 pontos (dado sintético; a faixa sai na limpeza). O participante do roteiro recebe o dele pela aprovação.
 * Os comandos ficam num ponto único de ajuste (`CONTRATO_DA_CLI_3`).
 */
import { COLUNAS_DA_PLANILHA } from '@baly/core/resgate'
import type { AlvoDaApi } from '../ataques/alvo.ts'
import type { FonteDeEquipeComPapel } from './equipe.ts'
import type { ExecutorDaCli } from './executor.ts'
import type { FonteDeContas } from './limpeza.ts'
import { exigirSucesso, lerResposta, vazamentos } from './passos.ts'
import type { DefinicaoDoPasso, Memoria, Proibido, Verificacao } from './passos.ts'
import type { ArquivosDoRoteiro } from './roteiro2.ts'
import {
  certo,
  CUPOM_ENVIADO,
  falhou,
  formatarResultado,
  inteiro,
  inteiroPositivo,
  json,
  lido,
  lista,
  objeto,
  passoAbrir,
  passoAprovar,
  passoCartela,
  passoChecarChave,
  passoContaConfirmar,
  passoContaCriar,
  passoEnviar,
  passoFotoDaModeracao,
  passoProcessar,
  passoSair,
  passosDeEntrada,
  passoUrl,
  passoVer,
  rodarRoteiro,
  texto,
} from './comum.ts'
import type { Ator, DefinicaoDoRoteiro, EntradasDoRoteiro, ResultadoDoRoteiro } from './comum.ts'

/** Comandos e opções que só este roteiro usa (S-09; contrato L3, L4, G5, G7, H4). */
export const CONTRATO_DA_CLI_3 = {
  comandos: {
    premiosCriar: ['premios', 'criar'],
    premiosAtivar: ['premios', 'ativar'],
    premiosDesativar: ['premios', 'desativar'],
    premiosLogado: ['premios', 'listar'],
    enderecoDefinir: ['conta', 'endereco', 'definir'],
    dados: ['conta', 'dados'],
    verPedido: ['conferencia', 'ver-pessoa'],
    conferir: ['conferencia', 'confirmar-todos'],
    avancar: ['logistica', 'avancar'],
    envio: ['logistica', 'envio'],
    avancarEnvio: ['logistica', 'avancar-envio'],
    reenviar: ['logistica', 'reenviar'],
    planilha: ['logistica', 'planilha'],
    estoquePorItem: ['estoque', 'por-item'],
    historicoResgates: ['historico', 'resgates'],
  },
  /** 2 Tradicional 473 ml + 1 Limão Sem Açúcar 473 ml = 9 pontos; a faixa de teste é exatamente isso. */
  itens: ['trad_473=2', 'limao_sa_473=1'],
  motivoDoAbrir: 'roteiro de aceite 3',
  /** Endereço sintético (CEP da Praça da Sé, sem morador); o logradouro leva a execução, para a varredura de saída. */
  endereco: { cep: '01001000', numero: '100', bairro: 'Centro', cidade: 'São Paulo', uf: 'SP' },
  /** Celular sintético do perfil (S-12: com o endereço, libera o brinde para a entrega): DDD 11, nenhum SMS sai. */
  celular: '11900000000',
  /** A data de nascimento do `conta criar` (comum aos roteiros): o `conta dados` repete o nome e a data. */
  nascimento: '1990-01-15',
} as const

export const NOME_DO_PARTICIPANTE_3 = 'Persona Roteiro Três'
const PROTOCOLO_DO_RESGATE = /^BALY-2026-\d{6}$/

export const logradouroDoRoteiro3 = (execucao: string) => `Rua Sintética do Roteiro ${execucao}`
export const rastreioDoRoteiro3 = (execucao: string) => `RT${execucao.toUpperCase()}BR`
/** S-12: o rastreio do reenvio (extraviado ou avariado, regulamento 9.9). */
export const rastreioDoReenvioDoRoteiro3 = (execucao: string) => `RT${execucao.toUpperCase()}2BR`
/** S-16: o link de rastreio que vai com o código (o domínio dos Correios, com o código na consulta). */
export const linkDoRoteiro3 = (rastreio: string) =>
  `https://rastreamento.correios.com.br/app/index.php?objeto=${rastreio}`
export const nomeDoPremioDoRoteiro3 = (execucao: string) => `[teste] Prêmio do roteiro 3 · ${execucao}`

function doAuditor(e: EntradasDoRoteiro): Proibido[] {
  return [
    { nome: 'a chave inteira', valor: e.chave },
    { nome: 'o e-mail do participante', valor: e.participante.persona.email },
    { nome: 'o nome completo do participante', valor: NOME_DO_PARTICIPANTE_3 },
  ]
}

function passoCriarPremio(a: Ator, execucao: string): DefinicaoDoPasso {
  return {
    comando: 'premios criar',
    chamada: (m) => ({
      args: json(
        CONTRATO_DA_CLI_3.comandos.premiosCriar,
        ...['--nome', nomeDoPremioDoRoteiro3(execucao), '--faixa', lido(m, 'pontos'), '--modelo', 'Modelo de teste'],
        ...['--valor', '1', '--estoque', '1'],
      ),
      env: a.env,
    }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) =>
        inteiroPositivo(d.id) === null
          ? falhou('premios criar não devolveu o id')
          : certo(`prêmio de teste ${String(d.id)} criado inativo (faixa ${lido(m, 'pontos')}, 1 unidade)`),
      ),
    guardar: (d) => ({ premio: inteiroPositivo(d.id) ?? 0 }),
  }
}

/** S-09: ativar devolve a concessão retroativa (`retroativos`), que no dev pode alcançar outras contas de teste. */
function passoAtivarPremio(a: Ator): DefinicaoDoPasso {
  return {
    comando: 'premios ativar',
    chamada: (m) => ({ args: json(CONTRATO_DA_CLI_3.comandos.premiosAtivar, '--id', lido(m, 'premio')), env: a.env }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        const retroativos = objeto(d.retroativos)
        if (d.ativo !== true) return falhou('o prêmio não ficou ativo')
        const concedidos = inteiro(retroativos?.concedidos)
        if (concedidos === null || inteiro(retroativos?.restantes) === null) {
          return falhou('premios ativar não devolveu a concessão retroativa')
        }
        return certo(`prêmio ${lido(m, 'premio')} ativo; ${String(concedidos)} brinde(s) retroativo(s) no dev`)
      }),
  }
}

/** O prazo de postagem é de 30 dias da liberação (regulamento 4.4 e 9.2, vs3); `null` se estiver certo. */
function prazoErrado(d: Record<string, unknown>): string | null {
  const prazo = Date.parse(texto(d.prazo_postagem_ate) ?? '')
  const liberado = Date.parse(texto(d.confirmado_em) ?? '')
  const dias = (prazo - liberado) / 86_400_000
  return Number.isFinite(dias) && Math.abs(dias - 30) <= 0.01
    ? null
    : 'o prazo de postagem não é de 30 dias da liberação'
}

/**
 * S-12: o endereço sintético no perfil, antes da aprovação; a senha vai de novo, só pela entrada padrão. Sem brinde
 * ainda, nada é liberado (e sem o celular o perfil ainda não está completo).
 */
function passoDefinirEndereco(p: Ator, e: EntradasDoRoteiro): DefinicaoDoPasso {
  const { cep, numero, bairro, cidade, uf } = CONTRATO_DA_CLI_3.endereco
  return {
    comando: 'conta endereco definir',
    chamada: {
      args: json(
        CONTRATO_DA_CLI_3.comandos.enderecoDefinir,
        ...['--cep', cep, '--numero', numero, '--logradouro', logradouroDoRoteiro3(e.execucao)],
        ...['--bairro', bairro, '--cidade', cidade, '--uf', uf, '--turnstile', e.turnstile],
      ),
      entrada: `${p.persona.senha}\n`,
      env: p.env,
    },
    verificar: (r) =>
      exigirSucesso(r, (d) => {
        if (texto(d.resumo) === null) return falhou('conta endereco definir não devolveu o resumo')
        if (d.brindes_liberados !== 0) {
          return falhou(`brindes_liberados ${JSON.stringify(d.brindes_liberados ?? null)}, esperado 0 (sem brinde)`)
        }
        return certo(`endereço de entrega salvo no perfil (resumo mascarado: ${String(d.resumo)})`)
      }),
  }
}

/** S-12: o celular sintético no perfil (nome e nascimento os do cadastro); com o endereço, o perfil fica completo. */
function passoDefinirCelular(p: Ator, e: EntradasDoRoteiro): DefinicaoDoPasso {
  return {
    comando: 'conta dados',
    chamada: {
      args: json(
        CONTRATO_DA_CLI_3.comandos.dados,
        ...['--nome', NOME_DO_PARTICIPANTE_3, '--nascimento', CONTRATO_DA_CLI_3.nascimento],
        ...['--celular', CONTRATO_DA_CLI_3.celular, '--turnstile', e.turnstile],
      ),
      entrada: `${p.persona.senha}\n`,
      env: p.env,
    },
    verificar: (r) =>
      exigirSucesso(r, (d) => {
        if (!lista(d.alterados).includes('celular')) return falhou('o celular não aparece entre os campos alterados')
        if (d.brindes_liberados !== 0) {
          return falhou(`brindes_liberados ${JSON.stringify(d.brindes_liberados ?? null)}, esperado 0 (sem brinde)`)
        }
        return certo('celular salvo no perfil: endereço e celular completos antes da aprovação')
      }),
  }
}

/**
 * A faixa de teste na lista logada (`dados` é uma lista): atingida e com o brinde já `solicitado` (S-12: o perfil
 * tinha endereço e celular, então ele foi liberado sozinho, sem confirmação), com o prazo de 30 dias da liberação;
 * guarda o protocolo e o id da concessão.
 */
function passoFaixaAtingida(p: Ator): DefinicaoDoPasso {
  const achar = (d: Record<string, unknown>, m: Memoria) =>
    objeto(lista(d.dados).find((f) => objeto(f)?.id === m.premio))
  return {
    comando: 'premios listar',
    chamada: { args: json(CONTRATO_DA_CLI_3.comandos.premiosLogado, '--logado'), env: p.env },
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        const faixa = achar(d, m)
        if (faixa === null) return falhou(`a faixa de teste ${lido(m, 'premio')} não está na lista logada`)
        const brinde = objeto(faixa.brinde)
        if (faixa.atingida !== true || brinde === null) return falhou('a faixa não aparece atingida com o brinde')
        if (brinde.status !== 'solicitado') {
          return falhou(`brinde ${JSON.stringify(brinde.status ?? null)}, esperado solicitado (liberado sozinho)`)
        }
        if (!PROTOCOLO_DO_RESGATE.test(texto(brinde.protocolo) ?? '') || inteiroPositivo(brinde.id) === null) {
          return falhou('protocolo ou id do brinde fora do contrato')
        }
        const errado = prazoErrado(brinde)
        if (errado !== null) return falhou(errado)
        return certo(`faixa atingida; ${String(brinde.protocolo)} solicitado sozinho, postagem em 30 dias da liberação`)
      }),
    guardar: (d, m) => {
      const brinde = objeto(achar(d, m)?.brinde)
      return { protocolo_resgate: texto(brinde?.protocolo) ?? '', resgate: inteiroPositivo(brinde?.id) ?? 0 }
    },
  }
}

/** O brinde liberado no histórico: `solicitado` (a linha do tempo só com a concessão e a liberação) e o prazo. */
function passoBrindeSolicitado(p: Ator): DefinicaoDoPasso {
  const achar = (d: Record<string, unknown>, m: Memoria) =>
    objeto(lista(d.itens).find((i) => objeto(i)?.protocolo === m.protocolo_resgate))
  return {
    comando: 'historico resgates',
    chamada: { args: json(CONTRATO_DA_CLI_3.comandos.historicoResgates), env: p.env },
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        const item = achar(d, m)
        if (item === null) return falhou(`${lido(m, 'protocolo_resgate')} não está no histórico`)
        if (item.status !== 'solicitado') {
          return falhou(`status ${JSON.stringify(item.status ?? null)}, esperado solicitado`)
        }
        const etapas = lista(item.eventos).map((ev) => objeto(ev)?.status)
        const soConcessao = etapas.every((etapa) => etapa === 'disponivel' || etapa === 'solicitado')
        if (etapas.at(-1) !== 'solicitado' || !soConcessao) {
          return falhou(`linha do tempo ${JSON.stringify(etapas)}, esperado só a concessão, terminando em solicitado`)
        }
        if (item.id !== m.resgate) return falhou('o id do histórico não é o da concessão')
        const errado = prazoErrado(item)
        if (errado !== null) return falhou(errado)
        return certo(`${lido(m, 'protocolo_resgate')} solicitado, sem confirmação do participante`)
      }),
  }
}

/**
 * D30 (regulamento_vs3, seção 6): o auditor abre o pedido antes de confirmar (o banco guarda a versão vista; confirmar
 * sem ter aberto é recusado com `resgate_alterado`). O brinde liberado sozinho traz o endereço e o celular do perfil;
 * a CLI os imprime mascarados. S-21: abre o grupo do pedido (os brindes da pessoa em conferência no mesmo endereço);
 * a persona do roteiro tem um brinde só, e o grupo é ele.
 */
function passoVerPedido(a: Ator): DefinicaoDoPasso {
  return {
    comando: 'conferencia ver-pessoa',
    chamada: (m) => ({ args: json(CONTRATO_DA_CLI_3.comandos.verPedido, '--id', lido(m, 'resgate')), env: a.env }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        const brindes = Array.isArray(d.brindes) ? d.brindes.map(objeto) : []
        const [brinde] = brindes
        if (
          d.id !== m.resgate ||
          brindes.length !== 1 ||
          brinde?.id !== m.resgate ||
          brinde?.protocolo !== m.protocolo_resgate ||
          brinde?.status !== 'solicitado'
        ) {
          return falhou(`o grupo não é só o ${lido(m, 'protocolo_resgate')} em conferência`)
        }
        if (d.endereco_decifrado !== true || texto(objeto(d.participante)?.celular) === null) {
          return falhou('o pedido não traz o endereço e o celular copiados do perfil')
        }
        return certo(`${lido(m, 'protocolo_resgate')} aberto pelo auditor, com o endereço e o celular do perfil`)
      }),
  }
}

/** auditoria_resgates (10/11): o auditor confere o grupo; só então ele entra na fila da logística (S-21). */
function passoConferir(a: Ator): DefinicaoDoPasso {
  return {
    comando: 'conferencia confirmar-todos',
    chamada: (m) => ({ args: json(CONTRATO_DA_CLI_3.comandos.conferir, '--ids', lido(m, 'resgate')), env: a.env }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) =>
        Array.isArray(d.ids) && d.ids.length === 1 && d.ids[0] === m.resgate && d.status === 'aprovado'
          ? certo(`${lido(m, 'protocolo_resgate')} conferido: solicitado → aprovado`)
          : falhou(`status ${JSON.stringify(d.status ?? null)}, esperado aprovado`),
      ),
  }
}

/**
 * S-19: a planilha da logística traz o brinde conferido (pelo menos uma linha) e as colunas do contrato (com o CPF
 * desde 04/12, P-393, para a NF-e do envio, e o rastreio desde a S-32), com o filtro em "Endereço conferido". A CLI só
 * mostra quantas linhas e as colunas; a varredura de saída do roteiro confere que o endereço e o celular sintéticos não
 * aparecem.
 */
function passoPlanilha(l: Ator): DefinicaoDoPasso {
  return {
    comando: 'logistica planilha',
    chamada: () => ({ args: json([...CONTRATO_DA_CLI_3.comandos.planilha, '--status', 'aprovado']), env: l.env }),
    verificar: (r) =>
      exigirSucesso(r, (d) => {
        const colunas = Array.isArray(d.colunas) ? d.colunas : []
        if (JSON.stringify(colunas) !== JSON.stringify(COLUNAS_DA_PLANILHA)) {
          return falhou('a planilha não veio com as colunas do contrato')
        }
        const linhas = typeof d.linhas === 'number' ? d.linhas : 0
        return linhas >= 1
          ? certo(`planilha com ${String(linhas)} brinde(s) conferido(s), ${String(colunas.length)} colunas`)
          : falhou('a planilha não trouxe o brinde conferido')
      }),
  }
}

/**
 * S-28: o Estoque por item, pela logística. O prêmio de teste (1 unidade, já com o brinde desta execução e, no dev,
 * talvez algum retroativo) é um item: sem estoque livre, vermelho e "já falta"; com o ritmo, o brinde de hoje conta.
 */
function passoEstoquePorItem(l: Ator): DefinicaoDoPasso {
  return {
    comando: 'estoque por-item',
    chamada: () => ({ args: json(CONTRATO_DA_CLI_3.comandos.estoquePorItem), env: l.env }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        const chave = `faixa:${lido(m, 'premio')}`
        const item = objeto(lista(d.itens).find((i) => objeto(i)?.chave === chave))
        if (item === null) return falhou('o prêmio de teste não aparece como item')
        const prometido = inteiro(item.prometido)
        if (item.comprado !== 1 || prometido === null || prometido < 1) {
          return falhou(
            `comprado ${JSON.stringify(item.comprado ?? null)} e prometido ${JSON.stringify(item.prometido ?? null)}` +
              ', esperado 1 e pelo menos 1',
          )
        }
        if (item.farol !== 'vermelho' || objeto(item.dura)?.tipo !== 'ja_falta') {
          return falhou('o prêmio sem estoque livre não ficou vermelho, com "já falta"')
        }
        const ritmo = objeto(d.ritmo)
        const concedidos = inteiro(item.concedidos_no_periodo)
        if (ritmo !== null && (concedidos === null || concedidos < 1))
          return falhou('o ritmo não contou o brinde de hoje')
        return certo(
          `o prêmio de teste é um item: 1 comprado, ${String(prometido)} prometido(s), vermelho e "já falta"` +
            (ritmo === null
              ? ' (sem o ritmo: o banco ainda sem a estoque_por_item)'
              : `; ${String(concedidos)} concedido(s) nos últimos ${String(ritmo.dias)} dias`),
        )
      }),
  }
}

function passoAvancar(l: Ator, para: 'separado' | 'enviado', rastreio: string | null): DefinicaoDoPasso {
  return {
    comando: 'logistica avancar',
    chamada: (m) => ({
      args: json(
        CONTRATO_DA_CLI_3.comandos.avancar,
        '--id',
        lido(m, 'resgate'),
        ...(rastreio === null ? [] : ['--rastreio', rastreio, '--link', linkDoRoteiro3(rastreio)]),
      ),
      env: l.env,
    }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        if (d.id !== m.resgate || d.status !== para) {
          return falhou(`status ${JSON.stringify(d.status ?? null)}, esperado ${para}`)
        }
        if (rastreio !== null && d.rastreio !== rastreio) return falhou('o rastreio não voltou como enviado')
        if (rastreio !== null && d.rastreio_url !== linkDoRoteiro3(rastreio)) {
          return falhou('o link de rastreio não voltou como enviado')
        }
        return certo(`${lido(m, 'protocolo_resgate')} → ${para}${rastreio === null ? '' : ' (com código e link)'}`)
      }),
  }
}

/** S-22: o envio do brinde conferido (a persona tem um brinde só: o envio é ele, aprovado). */
function passoEnvio(l: Ator): DefinicaoDoPasso {
  return {
    comando: 'logistica envio',
    chamada: (m) => ({ args: json(CONTRATO_DA_CLI_3.comandos.envio, '--id', lido(m, 'resgate')), env: l.env }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        const brindes = Array.isArray(d.brindes) ? d.brindes.map(objeto) : []
        const [brinde] = brindes
        return brindes.length === 1 && brinde?.id === m.resgate && brinde?.status === 'aprovado'
          ? certo(`o envio de ${lido(m, 'protocolo_resgate')} é ele, com o endereço conferido`)
          : falhou(`o envio não é só o ${lido(m, 'protocolo_resgate')} aprovado`)
      }),
  }
}

/** S-22: separar e enviar pelo envio (um código e um link para todos; aqui, um brinde). */
function passoAvancarEnvio(l: Ator, para: 'separado' | 'enviado', rastreio: string | null): DefinicaoDoPasso {
  return {
    comando: 'logistica avancar-envio',
    chamada: (m) => ({
      args: json(
        CONTRATO_DA_CLI_3.comandos.avancarEnvio,
        '--ids',
        lido(m, 'resgate'),
        '--para',
        para,
        ...(rastreio === null ? [] : ['--rastreio', rastreio, '--link', linkDoRoteiro3(rastreio)]),
      ),
      env: l.env,
    }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        const ids = Array.isArray(d.ids) ? d.ids : []
        if (ids.length !== 1 || ids[0] !== m.resgate || d.status !== para) {
          return falhou(`status ${JSON.stringify(d.status ?? null)}, esperado ${para}`)
        }
        if (rastreio !== null && d.rastreio !== rastreio) return falhou('o rastreio não voltou como enviado')
        if (rastreio !== null && d.rastreio_url !== linkDoRoteiro3(rastreio)) {
          return falhou('o link de rastreio não voltou como enviado')
        }
        return certo(
          `envio de ${lido(m, 'protocolo_resgate')} → ${para}${rastreio === null ? '' : ' (com código e link)'}`,
        )
      }),
  }
}

/** S-12 (regulamento 9.9): extraviado ou avariado → `separado`, sem rastreio, para ser enviado de novo. */
function passoReenviar(l: Ator): DefinicaoDoPasso {
  return {
    comando: 'logistica reenviar',
    chamada: (m) => ({
      args: json(CONTRATO_DA_CLI_3.comandos.reenviar, '--id', lido(m, 'resgate'), '--confirmar'),
      env: l.env,
    }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) =>
        d.id === m.resgate && d.status === 'separado' && d.protocolo === m.protocolo_resgate
          ? certo(`${lido(m, 'protocolo_resgate')} reenviado: enviado → separado, sem rastreio`)
          : falhou(`status ${JSON.stringify(d.status ?? null)}, esperado separado do ${lido(m, 'protocolo_resgate')}`),
      ),
  }
}

function passoHistoricoResgates(p: Ator, rastreio: string): DefinicaoDoPasso {
  return {
    comando: 'historico resgates',
    chamada: { args: json(CONTRATO_DA_CLI_3.comandos.historicoResgates), env: p.env },
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        const item = objeto(lista(d.itens).find((i) => objeto(i)?.protocolo === m.protocolo_resgate))
        if (item === null) return falhou(`${lido(m, 'protocolo_resgate')} não está no histórico`)
        if (item.status !== 'enviado') return falhou(`status ${JSON.stringify(item.status ?? null)}, esperado enviado`)
        if (item.rastreio !== rastreio) return falhou('o histórico não traz o rastreio')
        return certo(
          `${lido(m, 'protocolo_resgate')} enviado, com rastreio e ${String(lista(item.eventos).length)} eventos`,
        )
      }),
  }
}

export function passosDoRoteiro3(e: EntradasDoRoteiro): DefinicaoDoPasso[] {
  const p = e.participante
  const a = e.equipe.auditor
  const l = e.equipe.logistica
  if (a === undefined || l === undefined) throw new Error('o Roteiro 3 precisa do auditor e da logística de teste')
  const proibidos = doAuditor(e)
  const rastreio = rastreioDoRoteiro3(e.execucao)
  const reenvio = rastreioDoReenvioDoRoteiro3(e.execucao)
  return [
    passoContaCriar(p, NOME_DO_PARTICIPANTE_3, e.turnstile),
    passoContaConfirmar(p, 'Persona'),
    passoChecarChave(p, e.chave),
    passoUrl(p, e.fotos[0] ?? '', e.turnstile, 'foto_1'),
    passoProcessar(p, 'foto_1'),
    passoEnviar(p, e.chave, CONTRATO_DA_CLI_3.itens, 'foto_1'),
    passoDefinirEndereco(p, e),
    passoDefinirCelular(p, e),
    ...passosDeEntrada(a, e.turnstile),
    passoCriarPremio(a, e.execucao),
    passoAtivarPremio(a),
    passoAbrir(a, CONTRATO_DA_CLI_3.motivoDoAbrir, CUPOM_ENVIADO, proibidos),
    passoVer(a, e, CUPOM_ENVIADO, 'foto_1', proibidos),
    passoFotoDaModeracao(a, CUPOM_ENVIADO, proibidos),
    passoAprovar(a, CUPOM_ENVIADO, proibidos),
    passoCartela(p, (m) => Number(m.pontos)),
    passoFaixaAtingida(p),
    passoBrindeSolicitado(p),
    passoVerPedido(a),
    passoConferir(a),
    ...passosDeEntrada(l, e.turnstile),
    passoPlanilha(l),
    // S-28: o estoque por item, com o prêmio de teste
    passoEstoquePorItem(l),
    // S-22: o envio (separar e enviar de uma vez); o reenvio, de um brinde só.
    passoEnvio(l),
    passoAvancarEnvio(l, 'separado', null),
    passoAvancarEnvio(l, 'enviado', rastreio),
    passoHistoricoResgates(p, rastreio),
    passoReenviar(l),
    passoAvancar(l, 'enviado', reenvio),
    passoHistoricoResgates(p, reenvio),
    passoSair(p),
  ]
}

/** Desativa o prêmio de teste (com brinde, ele nunca é apagado: S-07), com a sessão do auditor que o criou. */
async function desfazer(e: EntradasDoRoteiro, memoria: Memoria, executor: ExecutorDaCli): Promise<Verificacao[]> {
  const premio = inteiroPositivo(memoria.premio)
  const a = e.equipe.auditor
  if (premio === null || a === undefined) return []
  const resposta = await executor({
    args: json(CONTRATO_DA_CLI_3.comandos.premiosDesativar, '--id', String(premio)),
    env: a.env,
  })
  const lida = lerResposta(resposta)
  const vazou = vazamentos(`${resposta.saida}\n${resposta.erro}`, {
    senha: e.participante.persona.senha,
    cpf: e.participante.persona.cpf,
    outros: [{ nome: 'a senha do auditor', valor: a.persona.senha }],
  })
  if (vazou.length > 0) return [falhou(`premios desativar: a saída trouxe ${vazou.join(', ')}`)]
  return lida.ok && lida.dados?.ativo === false
    ? [certo(`prêmio de teste ${String(premio)} desativado`)]
    : [falhou(`prêmio de teste ${String(premio)} não desativado (${lida.codigoDeErro ?? 'sem código'})`)]
}

export const ROTEIRO_3: DefinicaoDoRoteiro = {
  numero: 3,
  titulo: 'Brinde por faixa',
  // faixas-adm: o auditor de teste cria e ativa a faixa, então é administrador (só a conta desta execução).
  equipe: [
    { rotulo: 'auditor', papel: 'auditor', adm: true },
    { rotulo: 'logistica', papel: 'logistica' },
  ],
  fotos: 1,
  passos: passosDoRoteiro3,
  // S-12: o celular sintético vai ao perfil (`conta dados`) e só pode voltar mascarado.
  proibidos: (e) => [
    { nome: 'o endereço', valor: logradouroDoRoteiro3(e.execucao) },
    { nome: 'o celular', valor: CONTRATO_DA_CLI_3.celular },
  ],
  desfazer,
}

export interface DependenciasDoRoteiro3 {
  readonly alvo: AlvoDaApi
  readonly executor: ExecutorDaCli
  readonly contas: FonteDeContas
  readonly equipe: FonteDeEquipeComPapel
  readonly arquivos: ArquivosDoRoteiro
}

export function rodarRoteiro3(deps: DependenciasDoRoteiro3): Promise<ResultadoDoRoteiro> {
  return rodarRoteiro(ROTEIRO_3, deps)
}

export function formatarRoteiro3(r: ResultadoDoRoteiro): string {
  return formatarResultado(ROTEIRO_3.titulo, r)
}
