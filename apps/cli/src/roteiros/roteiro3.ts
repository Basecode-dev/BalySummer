/**
 * Roteiro 3 · Brinde por faixa (plano v3 §8; S-09, que substitui o resgate pedido da S-07, e a resgate_confirmado do
 * regulamento novo de 05/11; S-07: L3, L4; S-05: H4),
 * pela própria CLI, em caixa-preta:
 *
 * 1. participante: `conta criar` → `conta confirmar` → cupom em passos → `cupom enviar` (9 pontos);
 * 2. auditor de teste, administrador (`admin_roles.adm`, faixas-adm): `admin entrar` (TOTP) → `premios criar` (faixa =
 *    os pontos do cupom, 1 unidade) → `premios ativar` (o prêmio nasce inativo; ativar concede, em lote, a quem já
 *    tem os pontos) → `moderacao abrir` → `ver` → `foto` → `decidir --aprovar` (a aprovação credita e concede o brinde
 *    da faixa, sem débito);
 * 3. participante: `cartela` (acumulado 9) → `premios listar --logado` (faixa atingida, brinde `disponivel`, sem
 *    prazo) → `conta endereco` (nenhum: o endereço é pedido só no resgate) → `brindes confirmar` (resgate_confirmado,
 *    regulamento 8.6.1: senha de novo pela entrada padrão, Turnstile de teste, endereço sintético; volta `solicitado`,
 *    o prazo de 30 dias da confirmação e o e-mail mascarado do aviso na fila) → `historico resgates` (disponível →
 *    solicitado);
 * 4. auditor: `conferencia confirmar` (`solicitado` → `aprovado`; auditoria_resgates); logística de teste: `admin
 *    entrar` (TOTP) →
 *    `logistica avancar` (→ `separado`) → `logistica avancar --rastreio` (→ `enviado`);
 * 5. participante: `historico resgates` (enviado, com o rastreio) → `conta sair`;
 * 6. limpeza: `premios desativar` do prêmio de teste (com brinde, ele nunca é apagado), e o resto do motor comum.
 *
 * No dev compartilhado, ativar a faixa de teste (9 pontos) também concede o brinde a outras contas de teste que já
 * têm 9 pontos (dado sintético; a faixa sai na limpeza). O participante do roteiro recebe o dele pela aprovação.
 * Os comandos ficam num ponto único de ajuste (`CONTRATO_DA_CLI_3`).
 */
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
    endereco: ['conta', 'endereco'],
    confirmar: ['brindes', 'confirmar'],
    conferir: ['conferencia', 'confirmar'],
    avancar: ['logistica', 'avancar'],
    historicoResgates: ['historico', 'resgates'],
  },
  /** 2 Tradicional 473 ml + 1 Limão Sem Açúcar 473 ml = 9 pontos; a faixa de teste é exatamente isso. */
  itens: ['trad_473=2', 'limao_sa_473=1'],
  motivoDoAbrir: 'roteiro de aceite 3',
  /** Endereço sintético (CEP da Praça da Sé, sem morador); o logradouro leva a execução, para a varredura de saída. */
  endereco: { cep: '01001000', numero: '100', bairro: 'Centro', cidade: 'São Paulo', uf: 'SP' },
  /** Celular sintético, obrigatório na confirmação (resgate_celular, 10/11): DDD 11, nenhum SMS sai. */
  celular: '11900000000',
} as const

export const NOME_DO_PARTICIPANTE_3 = 'Persona Roteiro Três'
const PROTOCOLO_DO_RESGATE = /^BALY-2026-\d{6}$/

export const logradouroDoRoteiro3 = (execucao: string) => `Rua Sintética do Roteiro ${execucao}`
export const rastreioDoRoteiro3 = (execucao: string) => `RT${execucao.toUpperCase()}BR`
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

/**
 * A faixa de teste na lista logada (`dados` é uma lista): atingida e com o brinde `disponivel` (resgate_confirmado:
 * sem confirmação não há envio nem prazo); guarda o protocolo e o id da concessão, para confirmar.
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
        if (brinde.status !== 'disponivel') {
          return falhou(`brinde ${JSON.stringify(brinde.status ?? null)}, esperado disponivel`)
        }
        if (!PROTOCOLO_DO_RESGATE.test(texto(brinde.protocolo) ?? '') || inteiroPositivo(brinde.id) === null) {
          return falhou('protocolo ou id do brinde fora do contrato')
        }
        if (brinde.prazo_postagem_ate !== null) return falhou('o brinde disponível já tem prazo de postagem')
        return certo(`faixa atingida; ${String(brinde.protocolo)} disponível para confirmar (sem prazo ainda)`)
      }),
    guardar: (d, m) => {
      const brinde = objeto(achar(d, m)?.brinde)
      return { protocolo_resgate: texto(brinde?.protocolo) ?? '', resgate: inteiroPositivo(brinde?.id) ?? 0 }
    },
  }
}

function passoSemEndereco(p: Ator): DefinicaoDoPasso {
  return {
    comando: 'conta endereco',
    chamada: { args: json(CONTRATO_DA_CLI_3.comandos.endereco), env: p.env },
    verificar: (r) =>
      exigirSucesso(r, (d) =>
        d.cadastrado === false
          ? certo('nenhum endereço de entrega no perfil ainda')
          : falhou('a conta nova já tem endereço'),
      ),
  }
}

/** Confirma o resgate (regulamento 8.6.1) com o endereço sintético; a senha vai de novo, só pela entrada padrão. */
function passoConfirmarResgate(p: Ator, e: EntradasDoRoteiro): DefinicaoDoPasso {
  const { cep, numero, bairro, cidade, uf } = CONTRATO_DA_CLI_3.endereco
  return {
    comando: 'brindes confirmar',
    chamada: (m) => ({
      args: json(
        CONTRATO_DA_CLI_3.comandos.confirmar,
        ...['--id', lido(m, 'resgate'), '--celular', CONTRATO_DA_CLI_3.celular, '--cep', cep, '--numero', numero],
        ...['--logradouro', logradouroDoRoteiro3(e.execucao), '--bairro', bairro, '--cidade', cidade, '--uf', uf],
        ...['--turnstile', e.turnstile],
      ),
      entrada: `${p.persona.senha}\n`,
      env: p.env,
    }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        if (d.status !== 'solicitado' || d.protocolo !== m.protocolo_resgate || d.id !== m.resgate) {
          return falhou(
            `status ${JSON.stringify(d.status ?? null)}, esperado solicitado do ${lido(m, 'protocolo_resgate')}`,
          )
        }
        const prazo = Date.parse(texto(d.prazo_postagem_ate) ?? '')
        const confirmado = Date.parse(texto(d.confirmado_em) ?? '')
        const dias = (prazo - confirmado) / 86_400_000
        if (!Number.isFinite(dias) || Math.abs(dias - 30) > 0.01) {
          return falhou('o prazo de postagem não é de 30 dias da confirmação')
        }
        const email = texto(d.email) ?? ''
        if (!/^[^@\s]\*\*\*@/.test(email) || email === p.persona.email)
          return falhou('o e-mail do aviso não voltou mascarado')
        return certo(
          `${lido(m, 'protocolo_resgate')} confirmado (senha de novo): solicitado, postagem em 30 dias, aviso para ${email}`,
        )
      }),
  }
}

/** O brinde confirmado no histórico: `solicitado`, com a linha do tempo desde `disponivel`. */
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
        if (etapas[0] !== 'disponivel' || etapas.at(-1) !== 'solicitado') {
          return falhou(`linha do tempo ${JSON.stringify(etapas)}, esperado de disponivel a solicitado`)
        }
        if (item.id !== m.resgate) return falhou('o id do histórico não é o da concessão confirmada')
        return certo(`${lido(m, 'protocolo_resgate')} solicitado: disponível → solicitado`)
      }),
  }
}

/** auditoria_resgates (10/11): o auditor confere o pedido; só então ele entra na fila da logística. */
function passoConferir(a: Ator): DefinicaoDoPasso {
  return {
    comando: 'conferencia confirmar',
    chamada: (m) => ({ args: json(CONTRATO_DA_CLI_3.comandos.conferir, '--id', lido(m, 'resgate')), env: a.env }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) =>
        d.id === m.resgate && d.status === 'aprovado'
          ? certo(`${lido(m, 'protocolo_resgate')} conferido: solicitado → aprovado`)
          : falhou(`status ${JSON.stringify(d.status ?? null)}, esperado aprovado`),
      ),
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
        ...(rastreio === null ? [] : ['--rastreio', rastreio]),
      ),
      env: l.env,
    }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) => {
        if (d.id !== m.resgate || d.status !== para) {
          return falhou(`status ${JSON.stringify(d.status ?? null)}, esperado ${para}`)
        }
        if (rastreio !== null && d.rastreio !== rastreio) return falhou('o rastreio não voltou como enviado')
        return certo(`${lido(m, 'protocolo_resgate')} → ${para}${rastreio === null ? '' : ' (com rastreio)'}`)
      }),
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
  return [
    passoContaCriar(p, NOME_DO_PARTICIPANTE_3, e.turnstile),
    passoContaConfirmar(p, 'Persona'),
    passoChecarChave(p, e.chave),
    passoUrl(p, e.fotos[0] ?? '', e.turnstile, 'foto_1'),
    passoProcessar(p, 'foto_1'),
    passoEnviar(p, e.chave, CONTRATO_DA_CLI_3.itens, 'foto_1'),
    ...passosDeEntrada(a, e.turnstile),
    passoCriarPremio(a, e.execucao),
    passoAtivarPremio(a),
    passoAbrir(a, CONTRATO_DA_CLI_3.motivoDoAbrir, CUPOM_ENVIADO, proibidos),
    passoVer(a, e, CUPOM_ENVIADO, 'foto_1', proibidos),
    passoFotoDaModeracao(a, CUPOM_ENVIADO, proibidos),
    passoAprovar(a, CUPOM_ENVIADO, proibidos),
    passoCartela(p, (m) => Number(m.pontos)),
    passoFaixaAtingida(p),
    passoSemEndereco(p),
    passoConfirmarResgate(p, e),
    passoBrindeSolicitado(p),
    passoConferir(a),
    ...passosDeEntrada(l, e.turnstile),
    passoAvancar(l, 'separado', null),
    passoAvancar(l, 'enviado', rastreio),
    passoHistoricoResgates(p, rastreio),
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
  proibidos: (e) => [{ nome: 'o endereço', valor: logradouroDoRoteiro3(e.execucao) }],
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
