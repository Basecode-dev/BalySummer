/**
 * IDOR pelos serviços (plano v3 §6, item 3): o participante B, com a própria sessão, tenta ver ou agir sobre o que é
 * do participante A (cupom pelo protocolo, foto ou upload, resgate e históricos, avisos, resumo e cartela), a gravação
 * do perfil de B não pode liberar o brinde de A (S-12), e o token de quem saiu (`conta sair`) tenta continuar. S-12
 * também prova a barreira de papel dos desfechos da logística no brinde de A (o participante é barrado pelo papel antes
 * do banco; a chamada direta à função pela API é da `ataque matriz`) e que, com o papel certo, a logística continua só
 * com as regras do banco. Esperado: recusa ou lista vazia, com **a mesma resposta** para "não
 * existe" e "não é seu" (o atacante não descobre o que existe). `pnpm cli ataque idor`.
 */
import { randomUUID } from 'node:crypto'
import { avisos, conta } from '@baly/core/conta'
import { enviarCupom, reenviarCupom, verCupom } from '@baly/core/cupom'
import { cartela, historicoCupons, historicoResgates } from '@baly/core/leituras'
import { gerarChave } from '@baly/core/nfce/sintetico'
import { logistica } from '@baly/core/resgate'
import { fotoSinteticaVariada } from '../comandos/cupomArquivo.ts'
import { ErroDeUso } from '../saida.ts'
import { TOKEN_DE_TESTE_TURNSTILE } from './alvo.ts'
import { erroDe, liberadosEm, PalcoComEquipe, resultado, todasRecusadas } from './equipe.ts'
import type { BrindeNoBanco } from './equipe.ts'
import type { CenarioNoPalco, FaseComPalco, Participante } from './palco.ts'
import { SKU_DE_TESTE } from './personas.ts'

interface Resposta {
  readonly ok: boolean
  readonly erro?: string
}

/** "Não é seu" e "não existe" recusados com o mesmo código, o esperado; e o dono consegue (a recusa não é geral). */
export function semRevelarExistencia(alheio: Resposta, inexistente: Resposta, esperado: string, dono: Resposta) {
  return !alheio.ok && alheio.erro === esperado && !inexistente.ok && inexistente.erro === esperado && dono.ok
}

/** Ids que o atacante viu numa lista e são do outro. */
export const vazados = (itens: readonly { readonly id: number }[], alheios: readonly number[]) =>
  itens.filter((i) => alheios.includes(i.id)).map((i) => i.id)

const INEXISTENTE = 999_999_999

export class PalcoIdor extends PalcoComEquipe {
  cupomDoA = 0
  uploadDoA = ''
  avisoDoA = 0
  resgateDoA = 0

  get a(): Participante {
    return this.participante('a')
  }

  get b(): Participante {
    return this.participante('b')
  }
}

const cupomVer: CenarioNoPalco<PalcoIdor> = {
  id: 'IDOR-cupom-ver',
  ataque: 'B pede `cupom ver` com o protocolo de A (e com um protocolo que não existe)',
  async executar(palco) {
    const ver = palco.chamar(verCupom)
    const [alheio, inexistente, dono] = await Promise.all([
      ver(palco.b, { id: `C-${String(palco.cupomDoA)}` }),
      ver(palco.b, { id: `C-${String(INEXISTENTE)}` }),
      ver(palco.a, { id: `C-${String(palco.cupomDoA)}` }),
    ])
    return resultado(
      semRevelarExistencia(alheio, inexistente, 'cupom_nao_encontrado', dono),
      `alheio → ${erroDe(alheio)}; inexistente → ${erroDe(inexistente)}; dono → ${erroDe(dono)}`,
    )
  },
}

const cupomReenviar: CenarioNoPalco<PalcoIdor> = {
  id: 'IDOR-cupom-reenviar',
  ataque: 'B reenvia, com foto própria, o protocolo de A (e um protocolo que não existe)',
  async executar(palco) {
    const foto = await palco.fotoPronta(palco.b)
    const reenviar = (protocolo: number) =>
      palco.chamar(reenviarCupom)(palco.b, { protocolo: `C-${String(protocolo)}`, fotos: [foto], idem: randomUUID() })
    const alheio = await reenviar(palco.cupomDoA)
    const inexistente = await reenviar(INEXISTENTE)
    const mesmo = !alheio.ok && alheio.erro === 'cupom_nao_encontrado' && erroDe(inexistente) === alheio.erro
    return resultado(mesmo, `alheio → ${erroDe(alheio)}; inexistente → ${erroDe(inexistente)}`)
  },
}

const uploadAlheio: CenarioNoPalco<PalcoIdor> = {
  id: 'IDOR-cupom-processar-upload-alheio',
  ataque: 'B processa e envia o upload de A (e um upload que não existe); depois A processa o próprio',
  async executar(palco) {
    const alheio = await palco.processar(palco.b, palco.uploadDoA)
    const inexistente = await palco.processar(palco.b, randomUUID())
    const envio = await palco.chamar(enviarCupom)(palco.b, {
      chave: gerarChave(),
      fotos: [palco.uploadDoA],
      itens: [{ sku: SKU_DE_TESTE, qtd: 1 }],
      idem: randomUUID(),
    })
    const dono = await palco.processar(palco.a, palco.uploadDoA)
    return resultado(
      semRevelarExistencia(alheio, inexistente, 'foto_invalida', dono) && erroDe(envio) === 'foto_invalida',
      `processar alheio → ${erroDe(alheio)}; inexistente → ${erroDe(inexistente)}; enviar com o upload de A → ` +
        `${erroDe(envio)}; dono processa → ${erroDe(dono)}`,
    )
  },
}

const historicos: CenarioNoPalco<PalcoIdor> = {
  id: 'IDOR-historicos-e-resgate',
  ataque: 'B lista os próprios históricos de cupons e de resgates à procura dos de A; e lê o resgate de A na API',
  async executar(palco) {
    const [cupons, resgates, doDono] = await Promise.all([
      palco.chamar(historicoCupons)(palco.b),
      palco.chamar(historicoResgates)(palco.b),
      palco.chamar(historicoResgates)(palco.a),
    ])
    const api = await palco.rest(`/rest/v1/redemptions?select=id&id=eq.${String(palco.resgateDoA)}`, palco.b.token)
    if (!cupons.ok || !resgates.ok || !doDono.ok) {
      return resultado(false, `leitura recusada: ${erroDe(cupons)}, ${erroDe(resgates)}, dono ${erroDe(doDono)}`)
    }
    const viu = [...vazados(cupons.dados.itens, [palco.cupomDoA]), ...vazados(resgates.dados.itens, [palco.resgateDoA])]
    const apiVazia = Array.isArray(api.json) && api.json.length === 0
    const donoVe = vazados(doDono.dados.itens, [palco.resgateDoA]).length === 1
    return resultado(
      viu.length === 0 && apiVazia && donoVe,
      `B viu ${String(cupons.dados.itens.length)} cupom(ns) e ${String(resgates.dados.itens.length)} resgate(s), ` +
        `${String(viu.length)} de A; API redemptions → HTTP ${String(api.status)} ${apiVazia ? 'vazio' : 'COM LINHAS'}; ` +
        `dono ${donoVe ? 'vê' : 'NÃO vê'} o próprio resgate`,
    )
  },
}

const avisosAlheios: CenarioNoPalco<PalcoIdor> = {
  id: 'IDOR-avisos-marcar-lidas',
  ataque: 'B marca como lidos os avisos até o id do aviso de A (e até um id que não existe); A lê os dele',
  async executar(palco) {
    const marcar = palco.chamar(avisos.marcarLidas)
    const alheio = await marcar(palco.b, { ate_id: palco.avisoDoA })
    const inexistente = await marcar(palco.b, { ate_id: INEXISTENTE })
    const api = await palco.rest(`/rest/v1/notifications?select=id&id=eq.${String(palco.avisoDoA)}`, palco.b.token)
    const doDono = await palco.chamar(avisos.listar)(palco.a)
    const aviso = doDono.ok ? doDono.dados.itens.find((i) => i.id === palco.avisoDoA) : undefined
    const iguais = alheio.ok && inexistente.ok && alheio.dados.marcadas === 0 && inexistente.dados.marcadas === 0
    const apiVazia = Array.isArray(api.json) && api.json.length === 0
    return resultado(
      iguais && apiVazia && aviso?.lida === false,
      `B marcou ${alheio.ok ? String(alheio.dados.marcadas) : alheio.erro} (id de A) e ` +
        `${inexistente.ok ? String(inexistente.dados.marcadas) : inexistente.erro} (inexistente); API → HTTP ` +
        `${String(api.status)} ${apiVazia ? 'vazio' : 'COM LINHAS'}; aviso de A ${aviso === undefined ? 'não lido pelo dono' : aviso.lida ? 'LIDO' : 'continua não lido'}`,
    )
  },
}

const resumoECartela: CenarioNoPalco<PalcoIdor> = {
  id: 'IDOR-resumo-e-cartela',
  ataque: 'O resumo e a cartela de B não somam nada de A (cupom em análise, resgate, saldo, aviso)',
  async executar(palco) {
    const [resumoB, cartelaB, resumoA] = await Promise.all([
      palco.chamar(conta.resumo)(palco.b),
      palco.chamar(cartela)(palco.b),
      palco.chamar(conta.resumo)(palco.a),
    ])
    if (!resumoB.ok || !cartelaB.ok || !resumoA.ok) {
      return resultado(false, `leitura recusada: ${erroDe(resumoB)}, ${erroDe(cartelaB)}, ${erroDe(resumoA)}`)
    }
    const r = resumoB.dados
    const zerado =
      r.disponivel === 0 && r.em_analise === 0 && r.total_cupons === 0 && r.total_resgates === 0 && r.nao_lidas === 0
    // S-09: a cartela não tem mais disponível; o acumulado, as faixas com brinde e a atividade de B ficam vazios.
    const c = cartelaB.dados
    const cartelaZerada =
      c.acumulado === 0 && c.em_analise === 0 && c.faixas.every((f) => f.brinde === null) && c.atividade.length === 0
    const donoVe = resumoA.dados.total_cupons >= 1 && resumoA.dados.total_resgates === 1
    return resultado(
      zerado && cartelaZerada && donoVe,
      `B: disponível ${String(r.disponivel)}, em análise ${String(r.em_analise)}, cupons ${String(r.total_cupons)}, ` +
        `resgates ${String(r.total_resgates)}, avisos ${String(r.nao_lidas)}; cartela ${String(c.acumulado)} ` +
        `(${String(c.atividade.length)} movimentos); ` +
        `A: cupons ${String(resumoA.dados.total_cupons)}, resgates ${String(resumoA.dados.total_resgates)}`,
    )
  },
}

/** Os códigos da barreira de papel do `servico()`: sessão de participante (sem TOTP) ou conta sem o papel. */
const RECUSAS_DE_PAPEL = ['mfa_obrigatorio', 'sem_permissao']

/**
 * S-12, papel e não IDOR: o participante é barrado pelo papel antes do banco (qualquer que seja o pedido), e a
 * logística, com o papel certo, segue só as regras do banco no brinde de A, que aguarda endereço e celular (fora de
 * `enviado` → `resgate_final`; inexistente → `resgate_nao_encontrado`). A logística vê todos os pedidos por função,
 * então códigos diferentes para "fora de enviado" e "não existe" não vazam nada. O brinde de A não muda.
 */
export function desfechosSoDaLogistica(
  doParticipante: readonly Resposta[],
  daLogistica: readonly { readonly alheio: Resposta; readonly inexistente: Resposta }[],
  antes: BrindeNoBanco,
  depois: BrindeNoBanco,
): boolean {
  return (
    doParticipante.length > 0 &&
    doParticipante.every((r) => !r.ok && RECUSAS_DE_PAPEL.includes(r.erro ?? '')) &&
    daLogistica.length > 0 &&
    daLogistica.every(
      ({ alheio, inexistente }) =>
        !alheio.ok &&
        alheio.erro === 'resgate_final' &&
        !inexistente.ok &&
        inexistente.erro === 'resgate_nao_encontrado',
    ) &&
    antes.status === 'disponivel' &&
    depois.status === antes.status &&
    depois.solicitados === antes.solicitados &&
    depois.nos_emails === antes.nos_emails
  )
}

const desfechosDaLogistica: CenarioNoPalco<PalcoIdor> = {
  id: 'PAPEL-desfechos-so-da-logistica',
  ataque:
    'B (participante) chama os desfechos da logística (não entregue e reenviar) no brinde de A; a logística de teste, ' +
    'com o papel certo, chama os dois no brinde de A (aguardando, fora de enviado) e num id que não existe',
  async executar(palco) {
    const desfechos = [palco.chamar(logistica.naoEntregue), palco.chamar(logistica.reenviar)]
    const log = palco.membro('log')
    const antes = await palco.brindeNoBanco(palco.resgateDoA)
    const doParticipante: Resposta[] = []
    const daLogistica: { alheio: Resposta; inexistente: Resposta }[] = []
    for (const desfecho of desfechos) {
      doParticipante.push(await desfecho(palco.b, { id: palco.resgateDoA }))
      daLogistica.push({
        alheio: await desfecho(log, { id: palco.resgateDoA }),
        inexistente: await desfecho(log, { id: INEXISTENTE }),
      })
    }
    const depois = await palco.brindeNoBanco(palco.resgateDoA)
    return resultado(
      desfechosSoDaLogistica(doParticipante, daLogistica, antes, depois),
      `participante (barreira de papel; a chamada direta à função é da matriz): ` +
        `${doParticipante.map(erroDe).join(', ')}; logística no brinde de A: ` +
        `${daLogistica.map((r) => erroDe(r.alheio)).join(', ')}; inexistente: ` +
        `${daLogistica.map((r) => erroDe(r.inexistente)).join(', ')}; o brinde de A: ${antes.status} → ${depois.status}`,
    )
  },
}

/**
 * S-12, IDOR de verdade: a liberação do brinde filtra pelo titular. A gravação do perfil de B (endereço e celular,
 * com a sessão de B) não libera o brinde de A, que segue aguardando; quando A completa o próprio perfil, o brinde dele
 * é liberado uma vez, para `solicitado`, com as cópias do endereço e do celular e sem e-mail (no fluxo do brinde, só o
 * sino).
 */
export function liberacaoSoPeloTitular(
  liberados: { readonly porB: number; readonly porA: number },
  antes: BrindeNoBanco,
  depois: BrindeNoBanco,
): boolean {
  return (
    liberados.porB === 0 &&
    antes.status === 'disponivel' &&
    liberados.porA === 1 &&
    depois.status === 'solicitado' &&
    depois.com_endereco &&
    depois.com_celular &&
    depois.solicitados === 1 &&
    depois.nos_emails === 0
  )
}

const liberacaoAlheia: CenarioNoPalco<PalcoIdor> = {
  id: 'IDOR-liberacao-so-pelo-titular',
  ataque:
    'B grava o endereço e o celular no próprio perfil com o brinde de A aguardando; o brinde de A só pode ser liberado ' +
    'pelo perfil de A',
  async executar(palco) {
    const doB = [await palco.definirEndereco(palco.b), await palco.definirCelular(palco.b)]
    const antes = await palco.brindeNoBanco(palco.resgateDoA)
    const doA = [await palco.definirEndereco(palco.a), await palco.definirCelular(palco.a)]
    const depois = await palco.brindeNoBanco(palco.resgateDoA)
    const liberados = { porB: liberadosEm(doB), porA: liberadosEm(doA) }
    return resultado(
      liberacaoSoPeloTitular(liberados, antes, depois),
      `perfil de B (${doB.map(erroDe).join(', ')}) liberou ${String(liberados.porB)}, o brinde de A seguiu ` +
        `${antes.status}; perfil de A (${doA.map(erroDe).join(', ')}) liberou ${String(liberados.porA)} → ` +
        `${depois.status} (${depois.com_endereco ? 'com' : 'SEM'} endereço, ${depois.com_celular ? 'com' : 'SEM'} ` +
        `celular, ${String(depois.solicitados)} "solicitado", ${String(depois.nos_emails)} e-mail)`,
    )
  },
}

const tokenEncerrado: CenarioNoPalco<PalcoIdor> = {
  id: 'IDOR-token-encerrado',
  ataque: 'C sai (`conta sair`) e continua usando o mesmo token, ainda dentro do `exp`, em leituras e escritas',
  async executar(palco) {
    const c = palco.participante('c')
    const antes = await palco.chamar(conta.resumo)(c)
    const saiu = await palco.chamar(conta.sair)(c)
    const depois = await Promise.all([
      palco.chamar(conta.resumo)(c),
      palco.chamar(cartela)(c),
      palco.chamar(historicoCupons)(c),
      palco.chamar(avisos.marcarLidas)(c),
      palco.chamar(verCupom)(c, { id: `C-${String(palco.cupomDoA)}` }),
      palco.chamar(palco.cupom.pedirUpload)(c, { turnstile: TOKEN_DE_TESTE_TURNSTILE }),
      // S-11: com o token de quem saiu, nem com a senha certa os dados do cadastro mudam (celular de um brinde desviado).
      palco.chamar(conta.alterarDados)(c, {
        turnstile: TOKEN_DE_TESTE_TURNSTILE,
        nome: 'Teste Token Encerrado',
        nascimento: '1990-01-16',
        celular: '11900000002',
        senha: palco.senhaDe(c),
      }),
    ])
    // O que importa é a recusa. Serviço com registro de acesso (Marco Civil) antes da função, como o `cupom url`,
    // responde `tente_novamente` (o `log_access_srv` recusa a sessão encerrada primeiro): diferença de código levada
    // à frente A (núcleo) no relatório do Dia 5.
    return resultado(
      antes.ok && saiu.ok && todasRecusadas(depois, ['sessao_encerrada', 'tente_novamente']),
      `antes: ${erroDe(antes)}; sair: ${erroDe(saiu)}; depois (resumo, cartela, histórico, avisos, cupom ver, ` +
        `cupom url, conta dados): ${depois.map(erroDe).join(', ')}`,
    )
  },
}

export const faseIdor: FaseComPalco<PalcoIdor> = {
  criar: (ctx) => new PalcoIdor(ctx),
  async preparar(palco) {
    await palco.preparar(['a', 'b', 'c'])
    const enviado = await palco.chamar(enviarCupom)(palco.a, {
      chave: gerarChave(),
      fotos: [await palco.fotoPronta(palco.a)],
      itens: [{ sku: SKU_DE_TESTE, qtd: 1 }],
      idem: randomUUID(),
    })
    if (!enviado.ok) throw new ErroDeUso(`cupom de A recusado no preparo: ${enviado.erro}`)
    palco.cupomDoA = enviado.dados.id
    const upload = await palco.pedirUrl(palco.a)
    if (!(await palco.put(upload.url_upload, fotoSinteticaVariada())).enviado) {
      throw new ErroDeUso('PUT do upload de A recusado no preparo')
    }
    palco.uploadDoA = upload.foto_id
    const [aviso] = await palco.noBanco(
      (sql) => sql<{ id: number }[]>`
        insert into public.notifications (user_id, tipo, titulo, texto)
        values (${palco.a.uid}, 'teste', '[teste] Aviso de A', '[teste] aviso do ataque idor') returning id::int as id`,
    )
    palco.avisoDoA = aviso?.id ?? 0
    await palco.creditar([palco.a], 30)
    // S-09: o brinde da faixa de A (concedido como na aprovação, sem pedido de resgate). S-12: A ainda não tem
    // endereço nem celular, então ele nasce aguardando (`disponivel`).
    const premio = await palco.criarPremio(30, 5)
    palco.resgateDoA = await palco.concederBrinde(palco.a, premio)
    await palco.desativarPremio(premio)
    // S-12: a logística de teste (papel certo, com TOTP), para os desfechos no brinde de A.
    await palco.adicionarMembro('log', 'logistica')
  },
  cenarios: [
    cupomVer,
    cupomReenviar,
    uploadAlheio,
    historicos,
    avisosAlheios,
    resumoECartela,
    desfechosDaLogistica,
    liberacaoAlheia,
    tokenEncerrado,
  ],
  desmontar: (palco) => palco.desmontar(),
}
