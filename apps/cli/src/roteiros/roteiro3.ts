/**
 * Roteiro 3 · Resgate (plano v3 §8; S-07: P4, L3, L4; S-05: H4), pela própria CLI, em caixa-preta:
 *
 * 1. participante: `conta criar` → `conta confirmar` → cupom em passos → `cupom enviar` (9 pontos);
 * 2. auditor de teste: `admin entrar` (TOTP) → `moderacao abrir` → `ver` → `foto` → `decidir --aprovar` (o saldo nasce
 *    pelo caminho da moderação, nunca por escrita direta) → `premios criar` (faixa = os pontos do cupom, 1 unidade) →
 *    `premios ativar` (o prêmio nasce inativo, S-07);
 * 3. participante: `cartela` (saldo suficiente) → `resgate pedir` (senha de novo pela entrada padrão, Turnstile de
 *    teste, endereço sintético);
 * 4. logística de teste: `admin entrar` (TOTP) → `logistica conferir` (`solicitado` → `aprovado`) →
 *    `logistica avancar` (→ `separado`) → `logistica avancar --rastreio` (→ `enviado`);
 * 5. participante: `historico resgates` (enviado, com o rastreio) → `conta sair`;
 * 6. limpeza: `premios desativar` do prêmio de teste (com resgate, ele nunca é apagado), e o resto do motor comum.
 *
 * Os comandos `resgate`, `logistica` e `premios` são da frente A (Dia 4): nomes e opções da S-07 e do contrato, num
 * ponto único de ajuste (`CONTRATO_DA_CLI_3`).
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

/** Comandos e opções da frente A que só este roteiro usa (S-07; contrato P4, L3, L4, G5, G7, H4). */
export const CONTRATO_DA_CLI_3 = {
  comandos: {
    premiosCriar: ['premios', 'criar'],
    premiosAtivar: ['premios', 'ativar'],
    premiosDesativar: ['premios', 'desativar'],
    resgatePedir: ['resgate', 'pedir'],
    conferir: ['logistica', 'conferir'],
    avancar: ['logistica', 'avancar'],
    historicoResgates: ['historico', 'resgates'],
  },
  /** 2 Tradicional 473 ml + 1 Limão Sem Açúcar 473 ml = 9 pontos; o prêmio de teste custa exatamente isso. */
  itens: ['trad_473=2', 'limao_sa_473=1'],
  motivoDoAbrir: 'roteiro de aceite 3',
  /** Endereço sintético (CEP da Praça da Sé, sem morador); o logradouro leva a execução, para a varredura de saída. */
  endereco: { cep: '01001000', numero: '100', bairro: 'Centro', cidade: 'São Paulo', uf: 'SP' },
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

function passoAtivarPremio(a: Ator): DefinicaoDoPasso {
  return {
    comando: 'premios ativar',
    chamada: (m) => ({ args: json(CONTRATO_DA_CLI_3.comandos.premiosAtivar, '--id', lido(m, 'premio')), env: a.env }),
    verificar: (r, m) =>
      exigirSucesso(r, (d) =>
        d.ativo === true ? certo(`prêmio ${lido(m, 'premio')} ativo`) : falhou('o prêmio não ficou ativo'),
      ),
  }
}

function passoPedirResgate(p: Ator, e: EntradasDoRoteiro): DefinicaoDoPasso {
  const { cep, numero, bairro, cidade, uf } = CONTRATO_DA_CLI_3.endereco
  return {
    comando: 'resgate pedir',
    chamada: (m) => ({
      args: json(
        CONTRATO_DA_CLI_3.comandos.resgatePedir,
        ...['--premio', lido(m, 'premio'), '--cep', cep, '--numero', numero],
        ...['--logradouro', logradouroDoRoteiro3(e.execucao), '--bairro', bairro, '--cidade', cidade, '--uf', uf],
        ...['--turnstile', e.turnstile],
      ),
      // Reautenticação (S-07): a senha vai de novo, só pela entrada padrão.
      entrada: `${p.persona.senha}\n`,
      env: p.env,
    }),
    verificar: (r) =>
      exigirSucesso(r, (d) => {
        const n = inteiroPositivo(d.id)
        if (n === null || !PROTOCOLO_DO_RESGATE.test(texto(d.protocolo) ?? '')) {
          return falhou('id ou protocolo do resgate fora do contrato')
        }
        const saldo = inteiro(d.saldo_apos)
        if (saldo !== 0) {
          return falhou(`saldo_apos ${JSON.stringify(d.saldo_apos ?? null)}, esperado 0`)
        }
        return certo(`${String(d.protocolo)} solicitado (senha conferida de novo); saldo depois: ${String(saldo)}`)
      }),
    guardar: (d) => ({ resgate: inteiroPositivo(d.id) ?? 0, protocolo_resgate: texto(d.protocolo) ?? '' }),
  }
}

function passoConferir(l: Ator): DefinicaoDoPasso {
  return {
    comando: 'logistica conferir',
    chamada: (m) => ({ args: json(CONTRATO_DA_CLI_3.comandos.conferir, '--id', lido(m, 'resgate')), env: l.env }),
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
    passoAbrir(a, CONTRATO_DA_CLI_3.motivoDoAbrir, CUPOM_ENVIADO, proibidos),
    passoVer(a, e, CUPOM_ENVIADO, 'foto_1', proibidos),
    passoFotoDaModeracao(a, CUPOM_ENVIADO, proibidos),
    passoAprovar(a, CUPOM_ENVIADO, proibidos),
    passoCriarPremio(a, e.execucao),
    passoAtivarPremio(a),
    passoCartela(p, (m) => Number(m.pontos)),
    passoPedirResgate(p, e),
    ...passosDeEntrada(l, e.turnstile),
    passoConferir(l),
    passoAvancar(l, 'separado', null),
    passoAvancar(l, 'enviado', rastreio),
    passoHistoricoResgates(p, rastreio),
    passoSair(p),
  ]
}

/** Desativa o prêmio de teste (com resgate, ele nunca é apagado: S-07), com a sessão do auditor que o criou. */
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
  titulo: 'Resgate',
  equipe: [
    { rotulo: 'auditor', papel: 'auditor' },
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
