/**
 * IDOR pelos serviços (plano v3 §6, item 3): o participante B, com a própria sessão, tenta ver ou agir sobre o que é
 * do participante A (cupom pelo protocolo, foto ou upload, resgate e históricos, a confirmação do resgate do brinde
 * dele, avisos, resumo e cartela), e o token
 * de quem saiu (`conta sair`) tenta continuar. Esperado: recusa ou lista vazia, com **a mesma resposta** para "não
 * existe" e "não é seu" (o atacante não descobre o que existe). `pnpm cli ataque idor`.
 */
import { randomUUID } from 'node:crypto'
import { avisos, conta } from '@baly/core/conta'
import { enviarCupom, reenviarCupom, verCupom } from '@baly/core/cupom'
import { cartela, historicoCupons, historicoResgates } from '@baly/core/leituras'
import { gerarChave } from '@baly/core/nfce/sintetico'
import { fotoSinteticaVariada } from '../comandos/cupomArquivo.ts'
import { ErroDeUso } from '../saida.ts'
import { TOKEN_DE_TESTE_TURNSTILE } from './alvo.ts'
import { erroDe, PalcoComEquipe, resultado, todasRecusadas } from './equipe.ts'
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

/** Estado do brinde de A e quantas vezes o protocolo dele está na fila de e-mails (só contagens). */
async function brindeDoA(palco: PalcoIdor) {
  const [linha] = await palco.noBanco(
    (sql) => sql<{ status: string; nos_emails: number }[]>`
      select d.status,
             (select count(*) from private.email_saida s cross join lateral jsonb_array_elements(s.dados -> 'brindes') b
               where b ->> 'protocolo' = d.protocolo)::int as nos_emails
        from public.redemptions d where d.id = ${palco.resgateDoA}`,
  )
  return linha ?? { status: '?', nos_emails: -1 }
}

const resgateAlheio: CenarioNoPalco<PalcoIdor> = {
  id: 'IDOR-confirmar-resgate-alheio',
  ataque:
    'B confirma o resgate do brinde disponível de A (com a própria senha e um endereço dele) e de um id que não existe',
  async executar(palco) {
    const alheio = await palco.confirmarResgate(palco.b, palco.resgateDoA)
    const inexistente = await palco.confirmarResgate(palco.b, INEXISTENTE)
    const intacto = await brindeDoA(palco)
    const dono = await palco.confirmarResgate(palco.a, palco.resgateDoA)
    const depois = await brindeDoA(palco)
    return resultado(
      semRevelarExistencia(alheio, inexistente, 'resgate_nao_encontrado', dono) &&
        intacto.status === 'disponivel' &&
        intacto.nos_emails === 0 &&
        depois.status === 'solicitado' &&
        depois.nos_emails === 1,
      `alheio ${erroDe(alheio)}, inexistente ${erroDe(inexistente)}; o brinde de A seguiu ${intacto.status} ` +
        `(${String(intacto.nos_emails)} e-mail); dono ${erroDe(dono)} → ${depois.status} (${String(depois.nos_emails)} e-mail)`,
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
    // S-09: o brinde da faixa de A (concedido como na aprovação, sem pedido de resgate).
    const premio = await palco.criarPremio(30, 5)
    palco.resgateDoA = await palco.concederBrinde(palco.a, premio)
    await palco.desativarPremio(premio)
  },
  cenarios: [
    cupomVer,
    cupomReenviar,
    uploadAlheio,
    historicos,
    avisosAlheios,
    resumoECartela,
    resgateAlheio,
    tokenEncerrado,
  ],
  desmontar: (palco) => palco.desmontar(),
}
