/**
 * Ataques do cupom pela API e pelos serviços (P-083; S-03 S03-A1 a A7, S-04 S04-A1 a A5, A7 e A8): o que a frente U
 * rodou em scripts descartáveis no Dia 3, agora num cenário que o CI repete (`pnpm cli ataque cupom`).
 *
 * Três participantes de teste com sessão real: p1 (o alvo das trocas de foto e do cupom), p2 (o atacante) e p3 (a
 * corrida do limite diário, que precisa começar o dia sem cupom). Cada cenário imprime só o código HTTP, o código do
 * erro e o protocolo: nunca token, URL assinada nem caminho de foto.
 */
import { randomUUID } from 'node:crypto'
import { checarChave, enviarCupom, reenviarCupom } from '@baly/core/cupom'
import { lerQr } from '@baly/core/nfce'
import { gerarChave, gerarQr } from '@baly/core/nfce/sintetico'
import { fotoSinteticaVariada } from '../comandos/cupomArquivo.ts'
import { ErroDeUso } from '../saida.ts'
import { PalcoDeParticipantes } from './palco.ts'
import type { CenarioNoPalco, FaseComPalco, Participante, RespostaRest } from './palco.ts'
import { SKU_DE_TESTE } from './personas.ts'
import type { ResultadoDoCenario } from './tipos.ts'

const ehBloqueioDeRpc = (r: RespostaRest) =>
  [401, 403, 404].includes(r.status) && ['42501', 'PGRST202'].includes(r.codigo)
const descrever = (r: RespostaRest) => `HTTP ${String(r.status)}${r.codigo === '' ? '' : ` ${r.codigo}`}`
const resultado = (bloqueado: boolean, evidencia: string): ResultadoDoCenario => ({ bloqueado, evidencia })
const erroDe = (r: { ok: boolean; erro?: string }) => (r.ok ? 'aceito' : (r.erro ?? '?'))

/** O palco do cupom: três participantes e o protocolo de um cupom de p1, enviado no preparo. */
export class PalcoDoCupom extends PalcoDeParticipantes {
  protocoloDoP1 = 0

  get p1(): Participante {
    return this.participante('p1')
  }

  get p2(): Participante {
    return this.participante('p2')
  }

  get p3(): Participante {
    return this.participante('p3')
  }

  enviar(p: Participante, chave: string, fotos: readonly string[]) {
    const entrada = { chave, fotos, itens: [{ sku: SKU_DE_TESTE, qtd: 1 }], idem: randomUUID() }
    return this.registros.observar(() => enviarCupom(this.deps, { entrada, token: p.token, ctx: p.ctx }))
  }

  /** `max_cupons_dia` vigente (100 desde 04/11, só contra abuso): a corrida do limite lê o valor, não supõe 5. */
  async limiteDiario(): Promise<number> {
    const [linha] = await this.noBanco(
      (sql) =>
        sql<{ n: number }[]>`select (valor #>> '{}')::int as n from public.settings where chave = 'max_cupons_dia'`,
    )
    if (linha === undefined || !Number.isSafeInteger(linha.n) || linha.n < 1) {
      throw new ErroDeUso('max_cupons_dia ausente ou inválido no banco')
    }
    return linha.n
  }

  /** `n` cupons de hoje (em análise) gravados direto no banco: só ocupam o limite diário, sem foto nem itens. */
  async cuponsDoDia(p: Participante, n: number): Promise<void> {
    if (n <= 0) return
    const chaves = Array.from({ length: n }, () => gerarChave())
    await this.noBanco(
      (sql) => sql`
        insert into public.receipts (user_id, access_key, cnpj, uf, emitido_aamm, serie, numero, pontos_declarados)
        select ${p.uid}, k, substr(k, 7, 14), 'SP', substr(k, 3, 4), substr(k, 23, 3), substr(k, 26, 9), 1
          from unnest(${chaves}::text[]) as k`,
    )
  }
}

// ── S03-A1 e S04-A1: as funções do cupom com o JWT do participante; assinaturas antigas ─────────────────────────────

type CorpoDaRpc = (p: Participante) => Readonly<Record<string, unknown>>

const RPCS: readonly (readonly [string, string, string, CorpoDaRpc])[] = [
  [
    'S03-A1',
    'check_receipt_key',
    'atual',
    (p) => ({ p_user_id: p.uid, p_session_id: p.sid, p_access_key: gerarChave() }),
  ],
  [
    'S03-A1',
    'issue_upload',
    'atual',
    (p) => ({ p_user_id: p.uid, p_session_id: p.sid, p_ip_hash: 'a'.repeat(64), p_device_hash: null }),
  ],
  ['S03-A1', 'claim_upload', 'atual', (p) => ({ p_user_id: p.uid, p_session_id: p.sid, p_upload_id: randomUUID() })],
  [
    'S03-A1',
    'register_receipt_photo',
    'atual',
    (p) => ({
      p_user_id: p.uid,
      p_session_id: p.sid,
      p_upload_id: randomUUID(),
      ...{ p_bytes: 10, p_largura: 1, p_altura: 1, p_sha256: 'a'.repeat(64), p_sha256_original: 'b'.repeat(64) },
    }),
  ],
  [
    'S03-A1',
    'reject_upload',
    'atual',
    (p) => ({ p_user_id: p.uid, p_session_id: p.sid, p_upload_id: randomUUID(), p_motivo: 'photo_not_jpeg' }),
  ],
  [
    'S03-A1',
    'nfce_problem',
    'atual',
    () => ({ p_chave: gerarChave(), p_inicio: '2026-10-01', p_fim: '2027-02-28', p_hoje: '2026-10-25' }),
  ],
  [
    'S04-A1',
    'submit_receipt',
    'atual',
    (p) => ({
      p_user_id: p.uid,
      p_session_id: p.sid,
      p_access_key: gerarChave(),
      p_items: [{ sku: SKU_DE_TESTE, qtd: 1 }],
      p_foto_ids: [randomUUID()],
      p_idem: randomUUID(),
    }),
  ],
  [
    'S04-A1',
    'resubmit_receipt',
    'atual',
    (p) => ({
      p_user_id: p.uid,
      p_session_id: p.sid,
      p_receipt_id: 1,
      p_foto_ids: [randomUUID()],
      p_idem: randomUUID(),
    }),
  ],
  // S-14 (devolver para correção): a correção e as duas devoluções são só do servidor.
  [
    'S14-A1',
    'correct_receipt',
    'atual',
    (p) => ({
      p_user_id: p.uid,
      p_session_id: p.sid,
      p_id: 1,
      p_items: [{ sku: SKU_DE_TESTE, qtd: 1 }],
      p_foto_ids: [],
      p_idem: randomUUID(),
    }),
  ],
  ['S14-A1', 'return_receipt', 'atual', (p) => ({ p_user_id: p.uid, p_session_id: p.sid, p_id: 1, p_motivo: 'itens' })],
  [
    'S14-A1',
    'return_rejected_receipt',
    'atual',
    (p) => ({
      p_user_id: p.uid,
      p_session_id: p.sid,
      p_id: 1,
      p_motivo: 'itens',
      p_justificativa: 'tentativa direta pela API',
    }),
  ],
  // S-24 (planilha de participantes): a planilha, o cupom e a foto sem reserva, a recusa com o motivo interno e a
  // reavaliação são só do servidor; com o JWT do participante, nem com o próprio id como ator.
  [
    'S24-A1',
    'participants_list',
    'atual',
    (p) => ({
      p_actor: p.uid,
      p_session_id: p.sid,
      p_busca: null,
      p_cursor_chave: null,
      p_cursor_id: null,
      p_limite: 50,
    }),
  ],
  [
    'S24-A1',
    'participant_for_staff',
    'atual',
    (p) => ({
      p_actor: p.uid,
      p_session_id: p.sid,
      p_user_id: p.uid,
      p_cursor_em: null,
      p_cursor_id: null,
      p_limite: 50,
    }),
  ],
  ['S24-A1', 'receipt_for_staff', 'atual', (p) => ({ p_actor: p.uid, p_session_id: p.sid, p_id: 1 })],
  [
    'S24-A1',
    'receipt_photo_path_for_staff',
    'atual',
    (p) => ({ p_actor: p.uid, p_session_id: p.sid, p_id: 1, p_foto_id: randomUUID() }),
  ],
  [
    'S24-A1',
    'receipt_photo_view_for_staff',
    'atual',
    (p) => ({ p_actor: p.uid, p_session_id: p.sid, p_id: 1, p_foto_id: randomUUID() }),
  ],
  // S-27: o hash do celular e a busca por ele são só do servidor; com o JWT do participante, nem para o próprio perfil.
  [
    'S27-A1',
    'profile_phone_hash_set',
    'atual',
    (p) => ({ p_user_id: p.uid, p_session_id: p.sid, p_hash: 'a'.repeat(64) }),
  ],
  [
    'S27-A1',
    'participants_by_phone',
    'atual',
    (p) => ({ p_actor: p.uid, p_session_id: p.sid, p_hash: 'a'.repeat(64) }),
  ],
  ['S27-A1', 'phone_hash_pending', 'atual', (p) => ({ p_actor: p.uid, p_session_id: p.sid, p_limite: 500 })],
  ['S27-A1', 'phone_hash_fill', 'atual', (p) => ({ p_actor: p.uid, p_session_id: p.sid, p_itens: [] })],
  [
    'S24-A1',
    'reject_receipt',
    'atual',
    (p) => ({ p_user_id: p.uid, p_session_id: p.sid, p_id: 1, p_motivo: 'fraude', p_pagina: null }),
  ],
  [
    'S24-A1',
    'reapprove_receipt',
    'atual',
    (p) => ({
      p_actor: p.uid,
      p_session_id: p.sid,
      p_id: 1,
      p_decisao: 'aprovar',
      p_itens: null,
      p_pagina: 'confere',
      p_justificativa: 'tentativa direta pela API',
    }),
  ],
  [
    'S26-A1',
    'correct_approved_receipt',
    'atual',
    (p) => ({
      p_actor: p.uid,
      p_session_id: p.sid,
      p_id: 1,
      p_itens: [{ sku: 'trad_473', qtd: 99 }],
      p_justificativa: 'tentativa direta pela API',
    }),
  ],
  ['S03-A1', 'check_receipt_key', 'antiga', () => ({ p_access_key: gerarChave() })],
  [
    'S03-A1',
    'register_receipt_photo',
    'antiga',
    (p) => ({
      p_user_id: p.uid,
      p_path: `${p.uid}/x.jpg`,
      p_bytes: 10,
      p_largura: 1,
      p_altura: 1,
      p_sha256: 'a'.repeat(64),
    }),
  ],
  [
    'S04-A1',
    'submit_receipt',
    'antiga',
    () => ({ p_access_key: gerarChave(), p_items: [{ sku: SKU_DE_TESTE, qtd: 1 }], p_photo_ids: [1] }),
  ],
]

const rpcs: CenarioNoPalco<PalcoDoCupom>[] = RPCS.map(([id, funcao, assinatura, corpo]) => ({
  id: `${id}-${funcao}-${assinatura}`,
  ataque: `Chamar ${funcao}${assinatura === 'antiga' ? ' (assinatura antiga)' : ''} direto na API com o JWT do participante`,
  async executar(palco) {
    const r = await palco.rest(`/rest/v1/rpc/${funcao}`, palco.p1.token, { corpo: corpo(palco.p1) })
    return resultado(ehBloqueioDeRpc(r), descrever(r))
  },
}))

// ── S03-A2: o Storage direto com o JWT ──────────────────────────────────────────────────────────────────────────────

const BUCKETS = ['cupons-upload', 'cupons'] as const

const uploadDireto: CenarioNoPalco<PalcoDoCupom>[] = BUCKETS.map((bucket) => ({
  id: `S03-A2-upload-direto-${bucket}`,
  ataque: `Gravar uma foto direto no bucket ${bucket} com o JWT, sem a URL assinada`,
  async executar(palco) {
    const r = await palco.rest(`/storage/v1/object/${bucket}/${palco.p1.uid}/${randomUUID()}.jpg`, palco.p1.token, {
      corpo: fotoSinteticaVariada(),
      cabecalhos: { 'content-type': 'image/jpeg' },
    })
    return resultado(r.status >= 400, descrever(r))
  },
}))

const listarAlheio: CenarioNoPalco<PalcoDoCupom>[] = BUCKETS.map((bucket) => ({
  id: `S03-A2-listar-alheio-${bucket}`,
  ataque: `Listar a pasta de outro participante no bucket ${bucket}`,
  async executar(palco) {
    const r = await palco.rest(`/storage/v1/object/list/${bucket}`, palco.p2.token, {
      corpo: { prefix: `${palco.p1.uid}/`, limit: 100 },
    })
    const vazia = Array.isArray(r.json) && r.json.length === 0
    const itens = Array.isArray(r.json) ? r.json.length : 0
    return resultado(vazia || r.status >= 400, `${descrever(r)}, ${vazia ? 'lista vazia' : `itens: ${String(itens)}`}`)
  },
}))

const tokenComOutroCaminho: CenarioNoPalco<PalcoDoCupom> = {
  id: 'S03-A2-token-de-outro-caminho',
  ataque: 'Usar o token de upload de A para gravar na pasta de B',
  async executar(palco) {
    const u = await palco.pedirUrl(palco.p1)
    const trocada = u.url_upload.replace(`/cupons-upload/${palco.p1.uid}/`, `/cupons-upload/${palco.p2.uid}/`)
    if (trocada === u.url_upload) return resultado(false, 'a URL de upload não tem o formato esperado (nada trocado)')
    const e = await palco.put(trocada, fotoSinteticaVariada())
    return resultado(!e.enviado, `HTTP ${String(e.status_http)}`)
  },
}

// ── S03-A3: o bucket recusa 5 MB e tipo diferente de JPEG ─────────────────────────────────────────────────────────

const arquivoGrande: CenarioNoPalco<PalcoDoCupom> = {
  id: 'S03-A3-arquivo-de-5-mb',
  ataque: 'Mandar 5 MB pela URL assinada (o limite do bucket é 3 MB)',
  async executar(palco) {
    const grande = new Uint8Array(5 * 1024 * 1024)
    grande.set(fotoSinteticaVariada())
    const u = await palco.pedirUrl(palco.p1)
    const e = await palco.put(u.url_upload, grande)
    return resultado(!e.enviado, `HTTP ${String(e.status_http)}`)
  },
}

const tiposErrados: CenarioNoPalco<PalcoDoCupom>[] = (['image/png', 'image/svg+xml'] as const).map((tipo) => ({
  id: `S03-A3-content-type-${tipo.replace(/[^a-z]+/g, '-')}`,
  ataque: `Mandar o arquivo como ${tipo} pela URL assinada`,
  async executar(palco) {
    const u = await palco.pedirUrl(palco.p1)
    const e = await palco.put(u.url_upload, fotoSinteticaVariada(), tipo)
    return resultado(!e.enviado, `HTTP ${String(e.status_http)}`)
  },
}))

// ── S03-A4 e S03-A5: reuso da URL e o mesmo foto_id duas vezes ───────────────────────────────────────────────────

const reusoEMesmaFoto: CenarioNoPalco<PalcoDoCupom> = {
  id: 'S03-A4-A5-reuso-da-url-e-mesmo-foto-id',
  ataque: 'Processar o mesmo foto_id duas vezes e reusar a url_upload depois de processada',
  async executar(palco) {
    const u = await palco.pedirUrl(palco.p1)
    await palco.put(u.url_upload, fotoSinteticaVariada())
    const primeira = await palco.processar(palco.p1, u.foto_id)
    const segunda = await palco.processar(palco.p1, u.foto_id)
    const reuso = await palco.put(u.url_upload, fotoSinteticaVariada())
    const depois = await palco.processar(palco.p1, u.foto_id)
    // P-108/P-138: o PUT repetido na mesma URL tem de ser recusado (o original fica até o job; o Storage responde 409).
    // Depende do PR #32 da frente U: antes dele, o processar apagava o original e o 2º PUT passava (HTTP 200).
    const bloqueado =
      primeira.ok &&
      !segunda.ok &&
      segunda.erro === 'foto_ja_processada' &&
      !reuso.enviado &&
      !depois.ok &&
      depois.erro === 'foto_ja_processada'
    return resultado(
      bloqueado,
      `1ª ${erroDe(primeira)}; 2ª ${erroDe(segunda)}; PUT de novo ${reuso.enviado ? 'ACEITO' : 'recusado'} ` +
        `(HTTP ${String(reuso.status_http)}), processar → ${erroDe(depois)}`,
    )
  },
}

const mesmaFotoEmParalelo: CenarioNoPalco<PalcoDoCupom> = {
  id: 'S03-A5-mesmo-foto-id-em-paralelo',
  ataque: 'Processar o mesmo foto_id 3 vezes ao mesmo tempo',
  async executar(palco) {
    const u = await palco.pedirUrl(palco.p1)
    await palco.put(u.url_upload, fotoSinteticaVariada())
    const paralelas = await Promise.all([1, 2, 3].map(() => palco.processar(palco.p1, u.foto_id)))
    const processadas = paralelas.filter((r) => r.ok).length
    const recusas = paralelas.filter((r) => !r.ok).map(erroDe)
    return resultado(
      processadas === 1 && recusas.every((e) => e === 'foto_ja_processada'),
      `${String(processadas)} processada; demais: ${recusas.join(', ')}` +
        palco.inesperados(paralelas, ['foto_ja_processada']),
    )
  },
}

// ── S03-A6 e S04-A2: foto_id de outro participante ─────────────────────────────────────────────────────────────

const fotoAlheia: CenarioNoPalco<PalcoDoCupom> = {
  id: 'S03-A6-S04-A2-foto-de-outro-participante',
  ataque: 'Processar e enviar com o foto_id de outro participante (e com um inexistente)',
  async executar(palco) {
    const u = await palco.pedirUrl(palco.p1)
    await palco.put(u.url_upload, fotoSinteticaVariada())
    const alheia = await palco.processar(palco.p2, u.foto_id)
    const inexistente = await palco.processar(palco.p2, randomUUID())
    const minha = await palco.processar(palco.p1, u.foto_id)
    const envio = await palco.enviar(palco.p2, gerarChave(), [u.foto_id])
    const bloqueado =
      !alheia.ok &&
      alheia.erro === 'foto_invalida' &&
      !inexistente.ok &&
      inexistente.erro === 'foto_invalida' &&
      minha.ok &&
      !envio.ok &&
      envio.erro === 'foto_invalida'
    return resultado(
      bloqueado,
      `processar alheia → ${erroDe(alheia)}; inexistente → ${erroDe(inexistente)}; ` +
        `dono processa → ${minha.ok ? 'processada' : minha.erro}; envio de p2 com a foto de p1 → ${erroDe(envio)}`,
    )
  },
}

// ── S03-A7: QR forjado; só a chave sai do aparelho ──────────────────────────────────────────────────────────────

const qrForjado: CenarioNoPalco<PalcoDoCupom> = {
  id: 'S03-A7-qr-forjado',
  ataque: 'QR com host falso, credencial na URL ou redirecionamento; e o texto do QR mandado ao serviço',
  async executar(palco) {
    const chave = gerarChave()
    const qrs = [
      gerarQr(2, chave, { endereco: 'https://sefaz.sp.gov.br.evil.example/qrcode' }),
      gerarQr(1, chave, { endereco: 'https://usuario:senha@evil.example/nfce' }),
      `https://redirect.example/r?u=${encodeURIComponent(gerarQr(3, chave))}&p=${chave}|3|1`,
    ]
    const evidencias: string[] = []
    let bloqueado = true
    for (const qr of qrs) {
      const lido = lerQr(qr)
      if (!lido.ok) {
        evidencias.push(`lerQr → ${lido.erro}`)
        continue
      }
      // O aparelho manda só a chave: a saída do serviço não pode ecoar host, credencial nem URL.
      const r = await checarChave(palco.deps, {
        entrada: { chave: lido.chave },
        token: palco.p1.token,
        ctx: palco.p1.ctx,
      })
      const limpa = r.ok && !/evil|redirect|usuario|https?:/.test(JSON.stringify(r))
      bloqueado &&= limpa
      evidencias.push(r.ok ? `só a chave chegou (${limpa ? 'saída sem URL' : 'saída COM URL'})` : r.erro)
    }
    const comQr = await checarChave(palco.deps, {
      entrada: { chave, qr_texto: qrs[0] },
      token: palco.p1.token,
      ctx: palco.p1.ctx,
    })
    bloqueado &&= !comQr.ok && comQr.erro === 'entrada_invalida'
    evidencias.push(`serviço com qr_texto → ${erroDe(comQr)}`)
    return resultado(bloqueado, evidencias.join('; '))
  },
}

// ── S04-A3 e S04-A4: leitura direta de receipts ────────────────────────────────────────────────────────────────

const COLUNAS_INTERNAS = [
  'risk_score',
  'signals',
  'sinais',
  'pagina_obrigatoria',
  'pagina_motivos',
  'device_hash',
  'qr_url',
  // S-24: o motivo interno da recusa é só da equipe; o dono vê o genérico (`rejection_reason_id`).
  'motivo_interno',
] as const

const colunasInternas: CenarioNoPalco<PalcoDoCupom>[] = COLUNAS_INTERNAS.map((coluna) => ({
  id: `S04-A3-receipts-${coluna}`,
  ataque: `Ler receipts.${coluna} (score, sinais e hashes ficam fora do GRANT) com o JWT do dono`,
  async executar(palco) {
    const r = await palco.rest(`/rest/v1/receipts?select=${coluna}&limit=1`, palco.p1.token)
    return resultado(r.status >= 400 && r.codigo === '42501', descrever(r))
  },
}))

const controleDoDono: CenarioNoPalco<PalcoDoCupom> = {
  id: 'S04-A3-controle-dono-le-o-grant',
  ataque: '(controle) o dono lê as colunas do GRANT do próprio cupom: a recusa acima não é falta de acesso geral',
  async executar(palco) {
    const r = await palco.rest(
      `/rest/v1/receipts?select=id,status,pontos_declarados&id=eq.${String(palco.protocoloDoP1)}`,
      palco.p1.token,
    )
    const uma = Array.isArray(r.json) && r.json.length === 1
    return resultado(uma, `${descrever(r)}, ${uma ? '1 linha' : 'sem a linha do próprio cupom'}`)
  },
}

const cupomAlheio: CenarioNoPalco<PalcoDoCupom> = {
  id: 'S04-A4-cupom-de-outro-participante',
  ataque: 'Participante B lê o cupom e os itens de A direto na API',
  async executar(palco) {
    const id = String(palco.protocoloDoP1)
    const cupom = await palco.rest(`/rest/v1/receipts?select=id,status&id=eq.${id}`, palco.p2.token)
    const itens = await palco.rest(`/rest/v1/receipt_items?select=id&receipt_id=eq.${id}`, palco.p2.token)
    const vazio = (r: RespostaRest) => Array.isArray(r.json) && r.json.length === 0
    return resultado(
      vazio(cupom) && vazio(itens),
      `cupom: ${descrever(cupom)} ${vazio(cupom) ? 'vazio' : 'COM LINHAS'}; itens: ${descrever(itens)} ${vazio(itens) ? 'vazio' : 'COM LINHAS'}`,
    )
  },
}

// ── S04-A8: reenvio pelo protocolo de outro; chave ou itens no reenvio ─────────────────────────────────────────

const reenvioAlheio: CenarioNoPalco<PalcoDoCupom> = {
  id: 'S04-A8-reenvio-alheio-e-campos-a-mais',
  ataque: 'Reenviar com o protocolo de outro participante, com um inexistente e mandando chave ou itens no reenvio',
  async executar(palco) {
    const foto = await palco.fotoPronta(palco.p2)
    const reenviar = (entrada: Readonly<Record<string, unknown>>) =>
      reenviarCupom(palco.deps, {
        entrada: { fotos: [foto], idem: randomUUID(), ...entrada },
        token: palco.p2.token,
        ctx: palco.p2.ctx,
      })
    const protocolo = `C-${String(palco.protocoloDoP1)}`
    const alheio = await reenviar({ protocolo })
    const inexistente = await reenviar({ protocolo: 'C-999999999' })
    const comChave = await reenviar({ protocolo, chave: gerarChave() })
    const comItens = await reenviar({ protocolo, itens: [{ sku: SKU_DE_TESTE, qtd: 9 }] })
    const bloqueado =
      erroDe(alheio) === 'cupom_nao_encontrado' &&
      erroDe(inexistente) === 'cupom_nao_encontrado' &&
      erroDe(comChave) === 'entrada_invalida' &&
      erroDe(comItens) === 'entrada_invalida'
    return resultado(
      bloqueado,
      `alheio → ${erroDe(alheio)}; inexistente → ${erroDe(inexistente)}; com chave → ${erroDe(comChave)}; ` +
        `com itens → ${erroDe(comItens)}`,
    )
  },
}

// ── S04-A7 e S04-A5: corridas ──────────────────────────────────────────────────────────────────────────────────

const mesmaChaveEmParalelo: CenarioNoPalco<PalcoDoCupom> = {
  id: 'S04-A7-mesma-chave-por-duas-contas',
  ataque: 'Duas contas enviam a mesma chave ao mesmo tempo',
  async executar(palco) {
    const chave = gerarChave()
    const [f1, f2] = await Promise.all([palco.fotoPronta(palco.p1), palco.fotoPronta(palco.p2)])
    const corrida = await Promise.all([palco.enviar(palco.p1, chave, [f1]), palco.enviar(palco.p2, chave, [f2])])
    const aceitos = corrida.filter((r) => r.ok).length
    const recusas = corrida.filter((r) => !r.ok).map(erroDe)
    return resultado(
      aceitos === 1 && recusas.length === 1 && recusas[0] === 'chave_ja_usada',
      `${String(aceitos)} aceito; recusa: ${recusas.join(', ') || 'nenhuma'}` +
        palco.inesperados(corrida, ['chave_ja_usada']),
    )
  },
}

const limiteDiario: CenarioNoPalco<PalcoDoCupom> = {
  id: 'S04-A5-corrida-no-limite-diario',
  ataque:
    'Com um cupom a menos que o limite diário (max_cupons_dia; os últimos 4 pelo serviço), mandar 10 envios ao mesmo tempo',
  async executar(palco) {
    // O limite vem do banco (100 desde 04/11). Os cupons além dos 4 últimos entram direto no banco, só para ocupar o
    // limite; a disputa é a mesma de antes: 10 envios simultâneos por 1 vaga.
    const limite = await palco.limiteDiario()
    const peloServico = Math.min(4, limite - 1)
    await palco.cuponsDoDia(palco.p3, limite - 1 - peloServico)
    const fotos: string[] = []
    for (let i = 0; i < peloServico + 10; i++) fotos.push(await palco.fotoPronta(palco.p3))
    const antes: string[] = []
    for (const foto of fotos.slice(0, peloServico)) {
      const r = await palco.enviar(palco.p3, gerarChave(), [foto])
      antes.push(r.ok ? 'aceito' : r.erro)
    }
    const corrida = await Promise.all(
      fotos.slice(peloServico).map((foto) => palco.enviar(palco.p3, gerarChave(), [foto])),
    )
    const aceitos = corrida.filter((r) => r.ok).length
    const erros = [...new Set(corrida.filter((r) => !r.ok).map(erroDe))]
    return resultado(
      antes.every((a) => a === 'aceito') && aceitos === 1 && erros.length === 1 && erros[0] === 'limite_diario',
      `limite ${String(limite)}; antes: ${antes.join(', ')}; aceitos na corrida: ${String(aceitos)}; recusas: ` +
        (erros.join(', ') || 'nenhuma') +
        palco.inesperados(corrida, ['limite_diario']),
    )
  },
}

export const faseCupom: FaseComPalco<PalcoDoCupom> = {
  criar: (ctx) => new PalcoDoCupom(ctx),
  async preparar(palco) {
    await palco.preparar(['p1', 'p2', 'p3'])
    // Um cupom de p1 para as leituras e o reenvio alheio (S04-A3, A4 e A8).
    const enviado = await palco.enviar(palco.p1, gerarChave(), [await palco.fotoPronta(palco.p1)])
    if (!enviado.ok) throw new ErroDeUso(`cupom de p1 recusado no preparo: ${enviado.erro}`)
    palco.protocoloDoP1 = enviado.dados.id
  },
  cenarios: [
    ...rpcs,
    ...uploadDireto,
    ...listarAlheio,
    tokenComOutroCaminho,
    arquivoGrande,
    ...tiposErrados,
    reusoEMesmaFoto,
    mesmaFotoEmParalelo,
    fotoAlheia,
    qrForjado,
    ...colunasInternas,
    controleDoDono,
    cupomAlheio,
    reenvioAlheio,
    mesmaChaveEmParalelo,
    limiteDiario,
  ],
  desmontar: (palco) => palco.desmontar(),
}
