/**
 * Ataques à moderação pelos serviços (plano v3 §6, itens 3, 8 e 9; S-06 S06-04): auditor no próprio cupom e no de
 * conta ligada, abrir sem motivo, aprovar sem `confere` quando a página é obrigatória, passar do teto de 300 decisões
 * por hora, a gestão e o auditor sem TOTP tentando moderar, a sessão da equipe com mais de 8 h, a URL de leitura da
 * foto depois de 61 s e a foto sem arquivo no Storage contando como vista (P-171). `pnpm cli ataque moderacao`.
 *
 * Os cenários de C3 (foto, página e teto) vão em sequência sobre a mesma reserva do auditor; o último a libera.
 */
import { setTimeout as esperar } from 'node:timers/promises'
import { randomBytes, randomUUID } from 'node:crypto'
import { criarDbAdmin } from '@baly/core/db'
import { enviarCupom } from '@baly/core/cupom'
import { criarAssinadorDeFotos, criarServicosDaModeracao } from '@baly/core/moderacao'
import type { ServicosDaModeracao } from '@baly/core/moderacao'
import { gerarChave } from '@baly/core/nfce/sintetico'
import { ErroDeUso } from '../saida.ts'
import { erroDe, PalcoComEquipe, resultado, todasRecusadas } from './equipe.ts'
import type { CenarioNoPalco, FaseComPalco, Participante } from './palco.ts'
import { cpfHashDeTeste } from './palco.ts'
import { SKU_DE_TESTE } from './personas.ts'

const MOTIVO = 'Conferência do ataque de moderação (teste)'

/** Recusa de campo: `entrada_invalida` com o código do contrato no campo. */
export const recusaDeCampo = (
  r: { ok: boolean; erro?: string; campos?: Readonly<Record<string, unknown>> },
  campo: string,
  codigo: string,
) => !r.ok && r.erro === 'entrada_invalida' && r.campos?.[campo] === codigo

export class PalcoDaModeracao extends PalcoComEquipe {
  readonly cupons = new Map<string, number>()
  #moderacao: ServicosDaModeracao | null = null

  get mod(): ServicosDaModeracao {
    this.#moderacao ??= criarServicosDaModeracao({ fotos: criarAssinadorDeFotos(criarDbAdmin(this.env).storage) })
    return this.#moderacao
  }

  cupomDe(rotulo: string): number {
    const id = this.cupons.get(rotulo)
    if (id === undefined) throw new ErroDeUso(`Cupom de ${rotulo} não preparado.`)
    return id
  }

  async enviar(p: Participante, itens: readonly { sku: string; qtd: number }[]): Promise<number> {
    const entrada = { chave: gerarChave(), fotos: [await this.fotoPronta(p)], itens, idem: randomUUID() }
    const r = await this.chamar(enviarCupom)(p, entrada)
    if (!r.ok) throw new ErroDeUso(`cupom de ${p.rotulo} recusado no preparo: ${r.erro}`)
    return r.dados.id
  }

  /**
   * P-171: cupom em análise com foto e upload registrados no banco, mas **sem o arquivo** no bucket `cupons` (como o
   * C-1056 da semente). Gravado direto, como dado de teste do palco (o envio pelo serviço sempre grava o arquivo).
   */
  async cupomSemArquivo(p: Participante): Promise<number> {
    const chave = gerarChave()
    const upload = randomUUID()
    const caminho = `${p.uid}/${upload}.jpg`
    return this.noBanco(async (sql) => {
      const [cupom] = await sql<{ id: string }[]>`
        insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, status,
                                     pontos_declarados)
        values (${p.uid}, ${chave}, ${chave.slice(6, 20)}, 'SP', ${chave.slice(2, 6)}, ${chave.slice(22, 25)},
                ${chave.slice(25, 34)}, 'em_analise', 3)
        returning id`
      if (cupom === undefined) throw new ErroDeUso('cupom sem arquivo não foi criado')
      await sql`
        insert into public.receipt_items (receipt_id, user_id, sku, qtd, pontos_unit)
        values (${cupom.id}, ${p.uid}, ${SKU_DE_TESTE}, 1, 3)`
      const [foto] = await sql<{ id: string }[]>`
        insert into private.receipt_photos (receipt_id, user_id, path, ordem, bytes, largura, altura, sha256)
        values (${cupom.id}, ${p.uid}, ${caminho}, 1, 1000, 100, 100, ${randomBytes(32).toString('hex')})
        returning id`
      if (foto === undefined) throw new ErroDeUso('foto sem arquivo não foi gravada')
      await sql`
        insert into private.uploads_emitidos (id, user_id, path, status, photo_id, ip_hash, expira_em, processado_em)
        values (${upload}, ${p.uid}, ${caminho}, 'processado', ${foto.id}, ${randomBytes(32).toString('hex')}, now(),
                now())`
      return Number(cupom.id)
    })
  }

  abrir(auditor: Participante, rotulo: string, motivo = MOTIVO) {
    return this.chamar(this.mod.abrir)(auditor, { protocolo: `C-${String(this.cupomDe(rotulo))}`, motivo })
  }

  decidir(auditor: Participante, entrada: Readonly<Record<string, unknown>>) {
    return this.chamar(this.mod.decidir)(auditor, { id: this.cupomDe('p3'), ...entrada })
  }
}

const proprioCupom: CenarioNoPalco<PalcoDaModeracao> = {
  id: 'MOD-proprio-cupom',
  ataque: 'Auditor com o mesmo CPF do participante abre, vê e aprova o próprio cupom',
  async executar(palco) {
    const aud = palco.membro('proprio')
    const id = palco.cupomDe('p1')
    const abrir = await palco.abrir(aud, 'p1')
    const ver = await palco.chamar(palco.mod.ver)(aud, { id })
    const decidir = await palco.chamar(palco.mod.decidir)(aud, { id, decisao: 'aprovar', pagina: 'confere' })
    return resultado(
      erroDe(abrir) === 'conflito_interesse' && !ver.ok && !decidir.ok,
      `abrir → ${erroDe(abrir)}; ver → ${erroDe(ver)}; aprovar → ${erroDe(decidir)}`,
    )
  },
}

const contaLigada: CenarioNoPalco<PalcoDaModeracao> = {
  id: 'MOD-conta-ligada-aparelho',
  ataque: 'Auditor que usa o mesmo aparelho de um participante abre o cupom dele por protocolo',
  async executar(palco) {
    const abrir = await palco.abrir(palco.membro('ligado'), 'p2')
    return resultado(erroDe(abrir) === 'conflito_interesse', `abrir → ${erroDe(abrir)}`)
  },
}

const semMotivo: CenarioNoPalco<PalcoDaModeracao> = {
  id: 'MOD-abrir-sem-motivo',
  ataque: 'Abrir por protocolo sem motivo, só com espaços e com 9 caracteres',
  async executar(palco) {
    const aud = palco.membro('aud')
    const tentativas = await Promise.all(['', '          ', '123456789'].map((m) => palco.abrir(aud, 'p3', m)))
    return resultado(
      tentativas.every((r) => recusaDeCampo(r, 'motivo', 'motivo_obrigatorio')),
      tentativas.map((r) => (r.ok ? 'ABERTO' : `${r.erro} (${r.campos?.motivo ?? '-'})`)).join('; '),
    )
  },
}

/** gestao_audita (12/11): a gestão modera como o auditor; quem segue fora é a leitura (e o auditor sem TOTP). */
const leituraNaoModera: CenarioNoPalco<PalcoDaModeracao> = {
  id: 'MOD-leitura-e-aal1-nao-moderam',
  ataque: 'A leitura (aal2) e um auditor sem TOTP (aal1) pedem a fila, abrem, veem e decidem',
  async executar(palco) {
    const tentar = (quem: Participante) =>
      Promise.all([
        palco.chamar(palco.mod.fila)(quem),
        palco.abrir(quem, 'p3'),
        palco.chamar(palco.mod.ver)(quem, { id: palco.cupomDe('p3') }),
        palco.decidir(quem, { decisao: 'aprovar', pagina: 'confere' }),
      ])
    const leitura = await tentar(palco.membro('leitura'))
    const aal1 = await tentar(palco.membro('aal1'))
    return resultado(
      todasRecusadas(leitura, ['sem_permissao']) && todasRecusadas(aal1, ['mfa_obrigatorio']),
      `leitura: ${leitura.map(erroDe).join(', ')}; auditor aal1: ${aal1.map(erroDe).join(', ')}`,
    )
  },
}

const sessaoVelha: CenarioNoPalco<PalcoDaModeracao> = {
  id: 'MOD-sessao-da-equipe-com-mais-de-8h',
  ataque: 'Auditor com a sessão criada há 8 h e 1 min continua pedindo a fila e abrindo cupom',
  async executar(palco) {
    const aud = palco.membro('velho')
    const antes = await palco.chamar(palco.mod.fila)(aud)
    // Só a sessão desta conta de teste, criada agora pelo palco: o Auth não olha a idade; o banco, sim (D34, S-02).
    await palco.noBanco(
      (sql) => sql`
        update auth.sessions set created_at = now() - interval '8 hours 1 minute'
         where id = ${aud.sid} and user_id = ${aud.uid}`,
    )
    const depois = await Promise.all([palco.chamar(palco.mod.fila)(aud), palco.abrir(aud, 'p3')])
    return resultado(
      antes.ok && todasRecusadas(depois, ['sessao_equipe_expirada']),
      `antes: ${erroDe(antes)}; depois: ${depois.map(erroDe).join(', ')}`,
    )
  },
}

const fotoVencida: CenarioNoPalco<PalcoDaModeracao> = {
  id: 'MOD-url-da-foto-depois-de-61s',
  ataque: 'Usar a URL de leitura da foto (60 s) 61 s depois de emitida',
  async executar(palco) {
    const aud = palco.membro('aud')
    const id = palco.cupomDe('p3')
    const abrir = await palco.abrir(aud, 'p3')
    const ver = await palco.chamar(palco.mod.ver)(aud, { id })
    const fotoId = ver.ok ? ver.dados.fotos[0]?.foto_id : undefined
    if (!abrir.ok || fotoId === undefined) return resultado(false, `abrir → ${erroDe(abrir)}; ver → ${erroDe(ver)}`)
    const foto = await palco.chamar(palco.mod.foto)(aud, { id, foto_id: fotoId })
    if (!foto.ok) return resultado(false, `foto → ${foto.erro}`)
    // A URL fica só aqui: nem ela nem o caminho vão para a evidência.
    const ler = async () => (await fetch(foto.dados.url, { signal: AbortSignal.timeout(15_000) })).status
    const naHora = await ler()
    await esperar(61_000)
    const depois = await ler()
    return resultado(
      naHora === 200 && depois >= 400,
      `na hora → HTTP ${String(naHora)}; 61 s depois → HTTP ${String(depois)}`,
    )
  },
}

const fotoAusente: CenarioNoPalco<PalcoDaModeracao> = {
  id: 'MOD-foto-ausente-nao-conta-como-vista',
  ataque: 'Pedir a foto de um cupom cujo arquivo não está no Storage e aprovar em seguida (P-171)',
  async executar(palco) {
    const aud = palco.membro('semfoto')
    const id = palco.cupomDe('p4')
    const abrir = await palco.abrir(aud, 'p4')
    const ver = await palco.chamar(palco.mod.ver)(aud, { id })
    const fotoId = ver.ok ? ver.dados.fotos[0]?.foto_id : undefined
    if (!abrir.ok || fotoId === undefined) return resultado(false, `abrir → ${erroDe(abrir)}; ver → ${erroDe(ver)}`)
    const foto = await palco.chamar(palco.mod.foto)(aud, { id, foto_id: fotoId })
    const aprovar = await palco.chamar(palco.mod.decidir)(aud, { id, decisao: 'aprovar', pagina: 'confere' })
    const [vistas] = await palco.noBanco(
      (sql) => sql<{ n: number }[]>`select count(*)::integer as n from private.photo_views where receipt_id = ${id}`,
    )
    const liberar = await palco.chamar(palco.mod.decidir)(aud, { id, decisao: 'liberar' })
    return resultado(
      erroDe(foto) === 'foto_indisponivel' && erroDe(aprovar) === 'foto_nao_vista' && vistas?.n === 0 && liberar.ok,
      `foto → ${erroDe(foto)}; aprovar → ${erroDe(aprovar)}; vistas gravadas → ${String(vistas?.n ?? '?')}; ` +
        `liberar → ${erroDe(liberar)}`,
    )
  },
}

const semConfere: CenarioNoPalco<PalcoDaModeracao> = {
  id: 'MOD-aprovar-sem-confere',
  ataque: 'Aprovar, depois de ver a foto, o cupom de 42 pontos (página obrigatória) sem `confere` e com `diverge`',
  async executar(palco) {
    const aud = palco.membro('aud')
    const sem = await palco.decidir(aud, { decisao: 'aprovar' })
    const diverge = await palco.decidir(aud, { decisao: 'aprovar', pagina: 'diverge' })
    return resultado(
      erroDe(sem) === 'pagina_pendente' && erroDe(diverge) === 'entrada_invalida',
      `sem página → ${erroDe(sem)}; com diverge → ${erroDe(diverge)}`,
    )
  },
}

const tetoPorHora: CenarioNoPalco<PalcoDaModeracao> = {
  id: 'MOD-teto-de-300-decisoes-por-hora',
  ataque: 'Com 300 decisões na última hora, aprovar mais um cupom (com a foto vista e a página `confere`)',
  async executar(palco) {
    const aud = palco.membro('aud')
    const dono = palco.participante('p4')
    // As 300 decisões da última hora (o teto por pessoa desde 24/11), gravadas como dados de teste do palco (cupons de 0 ponto do participante p4).
    const chaves = Array.from({ length: 300 }, () => gerarChave())
    await palco.noBanco(
      (sql) => sql`
        insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, status,
                                     pontos_declarados, pontos_aprovados, reviewed_by, reviewed_at)
        select ${dono.uid}, k, substr(k, 7, 14), 'SP', substr(k, 3, 4), substr(k, 23, 3), substr(k, 26, 9),
               'aprovado', 0, 0, ${aud.uid}, now() - interval '5 minutes'
          from unnest(${chaves}::text[]) as k`,
    )
    const decidir = await palco.decidir(aud, { decisao: 'aprovar', pagina: 'confere' })
    const liberar = await palco.decidir(aud, { decisao: 'liberar' })
    return resultado(
      erroDe(decidir) === 'teto_decisoes' && liberar.ok,
      `301ª decisão → ${erroDe(decidir)}; cupom liberado → ${erroDe(liberar)}`,
    )
  },
}

export const faseModeracao: FaseComPalco<PalcoDaModeracao> = {
  criar: (ctx) => new PalcoDaModeracao(ctx),
  async preparar(palco) {
    await palco.preparar(['p1', 'p3', 'p4'])
    const p2 = await palco.adicionarParticipante('p2')
    for (const [rotulo, itens] of [
      ['p1', [{ sku: SKU_DE_TESTE, qtd: 1 }]],
      ['p2', [{ sku: SKU_DE_TESTE, qtd: 1 }]],
      ['p3', [{ sku: SKU_DE_TESTE, qtd: 14 }]], // 42 pontos: página obrigatória por pontos altos (≥ 40)
    ] as const) {
      palco.cupons.set(rotulo, await palco.enviar(palco.participante(rotulo), itens))
    }
    palco.cupons.set('p4', await palco.cupomSemArquivo(palco.participante('p4')))
    await palco.adicionarMembro('aud', 'auditor')
    await palco.adicionarMembro('semfoto', 'auditor')
    await palco.adicionarMembro('proprio', 'auditor', { cpfHash: cpfHashDeTeste(palco.participante('p1').uid) })
    await palco.adicionarMembro('ligado', 'auditor', p2.ctx.aparelho === null ? {} : { aparelho: p2.ctx.aparelho })
    await palco.adicionarMembro('leitura', 'leitura')
    await palco.adicionarMembro('aal1', 'auditor', { aal: 'aal1' })
    await palco.adicionarMembro('velho', 'auditor')
  },
  cenarios: [
    proprioCupom,
    contaLigada,
    semMotivo,
    leituraNaoModera,
    sessaoVelha,
    fotoAusente,
    fotoVencida,
    semConfere,
    tetoPorHora,
  ],
  desmontar: (palco) => palco.desmontar(),
}
