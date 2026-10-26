import { randomUUID } from 'node:crypto'
import { describe, expect, expectTypeOf, test, vi } from 'vitest'
import type { DbAdmin, RespostaSql } from '../db/dbAdmin.ts'
import { BUCKET_FOTOS, BUCKET_UPLOAD } from './armazem.ts'
import { FUNCOES_SQL_DA_LIMPEZA, LOTE_DA_LIMPEZA, limparFotos } from './limpeza.ts'
import type { StorageDaLimpeza } from './limpeza.ts'

/**
 * P-061 · `job limpar-fotos`: o banco lista (`storage_cleanup_candidates`), o job apaga no Storage pela API e marca o
 * que saiu (`storage_cleanup_done`). Dublês do banco e do Storage, sem rede: o ponta a ponta vem depois do merge da B.
 */

interface Item {
  bucket: string
  path: string
  motivo: string
}
type Args = Readonly<Record<string, unknown>>

const caminho = () => `${randomUUID()}/${randomUUID()}.jpg`
const original = (motivo = 'original_vencido'): Item => ({ bucket: BUCKET_UPLOAD, path: caminho(), motivo })
const orfa = (): Item => ({ bucket: BUCKET_FOTOS, path: caminho(), motivo: 'foto_orfa' })

const okSql = (data: unknown): RespostaSql => ({ data, error: null })
const erroSql = (code: string, message: string): RespostaSql => ({ data: null, error: { code, message } })

/** Storage em memória: um conjunto de caminhos por bucket; `falham` faz a chamada que os contém falhar inteira. */
function storageDublado(arquivos: readonly Item[]) {
  const buckets = new Map<string, Set<string>>()
  for (const { bucket, path } of arquivos) buckets.set(bucket, (buckets.get(bucket) ?? new Set()).add(path))
  const falham = new Set<string>()
  const lancam = new Set<string>()
  const remove = vi.fn((bucket: string, caminhos: string[]) => {
    if (caminhos.some((c) => lancam.has(c))) return Promise.reject(new Error('rede'))
    if (caminhos.some((c) => falham.has(c))) {
      return Promise.resolve({ data: null, error: { name: 'StorageUnknownError', status: 500 } })
    }
    const conjunto = buckets.get(bucket) ?? new Set<string>()
    // Como o Storage: o que não existe é ignorado, sem erro; `data` lista só o que saiu de fato.
    const removidos = caminhos.filter((c) => conjunto.delete(c)).map((name) => ({ name }))
    return Promise.resolve({ data: removidos, error: null })
  })
  const storage: StorageDaLimpeza = {
    from: (bucket) => ({ remove: (caminhos) => remove(bucket, caminhos) }),
  }
  const existe = (item: Item) => buckets.get(item.bucket)?.has(item.path) ?? false
  return { storage, remove, falham, lancam, existe }
}

/** Banco dublado: a lista de candidatos e o `storage_cleanup_done` que marca tudo o que recebe. */
function bancoDublado(candidatos: unknown, done?: (args: Args) => RespostaSql) {
  const rpc = vi.fn((funcao: string, args: Args): Promise<RespostaSql> => {
    if (funcao === FUNCOES_SQL_DA_LIMPEZA.candidatos) return Promise.resolve(okSql(candidatos))
    if (funcao === FUNCOES_SQL_DA_LIMPEZA.concluidos) {
      if (done !== undefined) return Promise.resolve(done(args))
      const itens = args.p_itens
      return Promise.resolve(okSql({ ok: true, marcados: Array.isArray(itens) ? itens.length : 0 }))
    }
    return Promise.resolve(erroSql('42883', 'funcao_nao_dublada'))
  })
  const marcados = () =>
    rpc.mock.calls.filter(([f]) => f === FUNCOES_SQL_DA_LIMPEZA.concluidos).flatMap(([, a]) => a.p_itens as Item[])
  return { rpc, marcados }
}

function montar(itens: readonly Item[], opcoes: { candidatos?: unknown; done?: (args: Args) => RespostaSql } = {}) {
  const banco = bancoDublado(opcoes.candidatos ?? itens, opcoes.done)
  const arm = storageDublado(itens)
  const registrar = vi.fn<(detalhe: string) => void>()
  const deps = { rpc: banco.rpc, storage: arm.storage, registrar }
  return { deps, registrar, ...banco, ...arm }
}

describe('limparFotos (P-061, job limpar-fotos)', () => {
  test('os nomes das funções da frente B e os buckets do cupom', () => {
    expect(FUNCOES_SQL_DA_LIMPEZA).toEqual({
      candidatos: 'storage_cleanup_candidates',
      concluidos: 'storage_cleanup_done',
    })
    expect(LOTE_DA_LIMPEZA).toBeLessThanOrEqual(25)
  })

  test('o storage do dbAdmin cabe na limpeza (o compilador confere)', () => {
    expectTypeOf<DbAdmin['storage']>().toExtend<StorageDaLimpeza>()
  })

  test('P061-01 --ensaiar: só conta por motivo; nada é apagado nem marcado; sem caminho nem bucket na saída', async () => {
    const itens = [original('original_processado'), original(), original(), orfa()]
    const { deps, rpc, remove, existe } = montar(itens)
    const r = await limparFotos(deps, { ensaiar: true, limite: 50 })
    expect(r).toEqual({
      ok: true,
      dados: {
        ensaio: true,
        encontrados: 4,
        por_motivo: { original_processado: 1, original_vencido: 2, foto_orfa: 1 },
        ignorados: 0,
        apagados: 0,
        falhas: 0,
        marcados: 0,
        nao_marcados: 0,
      },
    })
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc).toHaveBeenCalledWith('storage_cleanup_candidates', { p_limite: 50 })
    expect(remove).not.toHaveBeenCalled()
    expect(itens.every(existe)).toBe(true)
    const texto = JSON.stringify(r)
    for (const proibido of ['.jpg', 'cupons', 'http', ...itens.map((i) => i.path.slice(0, 36))]) {
      expect(texto).not.toContain(proibido)
    }
  })

  test('P061-02 --confirmar: apaga cada um no seu bucket pela API e marca exatamente o que saiu', async () => {
    const itens = [original('original_processado'), original(), orfa()]
    const { deps, remove, marcados, existe } = montar(itens)
    const r = await limparFotos(deps, { ensaiar: false })
    expect(r).toEqual({
      ok: true,
      dados: {
        ensaio: false,
        encontrados: 3,
        por_motivo: { original_processado: 1, original_vencido: 1, foto_orfa: 1 },
        ignorados: 0,
        apagados: 3,
        falhas: 0,
        marcados: 3,
        nao_marcados: 0,
      },
    })
    expect(itens.some(existe)).toBe(false)
    expect(remove.mock.calls.map(([bucket]) => bucket).sort()).toEqual([BUCKET_FOTOS, BUCKET_UPLOAD].sort())
    expect(marcados()).toEqual(expect.arrayContaining(itens))
    expect(marcados()).toHaveLength(3)
  })

  test('P061-03 nunca apaga o que o banco não listou (foto de cupom enviado continua no bucket)', async () => {
    const listados = [orfa(), original()]
    const doCupomEnviado: Item = { bucket: BUCKET_FOTOS, path: caminho(), motivo: 'enviado' }
    const banco = bancoDublado(listados)
    const arm = storageDublado([...listados, doCupomEnviado])
    await limparFotos({ rpc: banco.rpc, storage: arm.storage }, { ensaiar: false })
    expect(arm.existe(doCupomEnviado)).toBe(true)
    expect(listados.some(arm.existe)).toBe(false)
    const apagados = arm.remove.mock.calls.flatMap(([, caminhos]) => caminhos)
    expect(apagados).not.toContain(doCupomEnviado.path)
  })

  test('P061-04 lotes pequenos: cada chamada ao Storage e cada marcação com no máximo um lote', async () => {
    const itens = Array.from({ length: LOTE_DA_LIMPEZA * 2 + 5 }, () => original())
    const { deps, remove, rpc, marcados } = montar(itens)
    const r = await limparFotos(deps, { ensaiar: false, limite: 1000 })
    expect(r.ok && r.dados.apagados).toBe(itens.length)
    expect(remove).toHaveBeenCalledTimes(3)
    for (const [, caminhos] of remove.mock.calls) expect(caminhos.length).toBeLessThanOrEqual(LOTE_DA_LIMPEZA)
    const marcacoes = rpc.mock.calls.filter(([f]) => f === 'storage_cleanup_done')
    expect(marcacoes).toHaveLength(3)
    for (const [, args] of marcacoes) expect((args.p_itens as Item[]).length).toBeLessThanOrEqual(LOTE_DA_LIMPEZA)
    expect(marcados()).toHaveLength(itens.length)
  })

  test('P061-05 falha de um arquivo não para o lote nem é marcada; os outros saem e são marcados', async () => {
    const itens = Array.from({ length: LOTE_DA_LIMPEZA + 3 }, () => original())
    const [primeiro, problema] = itens
    if (primeiro === undefined || problema === undefined) throw new Error('itens')
    const { deps, falham, marcados, existe } = montar(itens)
    falham.add(problema.path)
    const r = await limparFotos(deps, { ensaiar: false, limite: 1000 })
    expect(r).toMatchObject({ ok: true, dados: { encontrados: itens.length, apagados: itens.length - 1, falhas: 1 } })
    expect(existe(problema)).toBe(true)
    expect(existe(primeiro)).toBe(false)
    expect(marcados()).not.toContainEqual(problema)
    expect(marcados()).toHaveLength(itens.length - 1)
    // o lote seguinte também foi processado
    expect(itens.slice(LOTE_DA_LIMPEZA).some(existe)).toBe(false)
  })

  test('P061-06 exceção do Storage (rede) conta como falha, sem lançar nem marcar', async () => {
    const itens = [original(), original(), orfa()]
    const [, problema] = itens
    if (problema === undefined) throw new Error('itens')
    const { deps, lancam, marcados } = montar(itens)
    lancam.add(problema.path)
    const r = await limparFotos(deps, { ensaiar: false })
    expect(r).toMatchObject({ ok: true, dados: { apagados: 2, falhas: 1, marcados: 2 } })
    expect(marcados()).not.toContainEqual(problema)
  })

  test('P061-07 item fora da regra é ignorado: bucket estranho, caminho fora do formato, motivo desconhecido', async () => {
    const valido = orfa()
    const estranhos: Item[] = [
      { bucket: 'avatars', path: caminho(), motivo: 'foto_orfa' },
      { bucket: BUCKET_UPLOAD, path: `../${caminho()}`, motivo: 'original_vencido' },
      { bucket: BUCKET_UPLOAD, path: `${randomUUID()}/`, motivo: 'original_vencido' },
      { bucket: BUCKET_UPLOAD, path: `${randomUUID()}/${randomUUID()}.png`, motivo: 'original_vencido' },
      { bucket: BUCKET_UPLOAD, path: `${randomUUID()}/${randomUUID()}/x.jpg`, motivo: 'original_vencido' },
      { bucket: BUCKET_UPLOAD, path: caminho().toUpperCase(), motivo: 'original_vencido' },
      { bucket: BUCKET_UPLOAD, path: caminho(), motivo: 'qualquer' },
      // original_* só no bucket de entrada: no `cupons` ficam as fotos finais
      { bucket: BUCKET_FOTOS, path: caminho(), motivo: 'original_processado' },
      { bucket: BUCKET_FOTOS, path: caminho(), motivo: 'original_vencido' },
    ]
    const candidatos = [...estranhos, valido, { bucket: BUCKET_FOTOS }, 'texto', null, 42]
    const { deps, remove, marcados, existe } = montar([...estranhos, valido], { candidatos })
    const r = await limparFotos(deps, { ensaiar: false })
    expect(r).toMatchObject({ ok: true, dados: { encontrados: 1, ignorados: estranhos.length + 4, apagados: 1 } })
    expect(estranhos.every(existe)).toBe(true)
    expect(remove.mock.calls.flatMap(([, c]) => c)).toEqual([valido.path])
    expect(marcados()).toEqual([valido])
  })

  test('P061-08 o mesmo arquivo listado duas vezes é apagado e marcado uma vez só', async () => {
    const item = original()
    const { deps, remove, marcados } = montar([item], { candidatos: [item, { ...item }] })
    const r = await limparFotos(deps, { ensaiar: false })
    expect(r).toMatchObject({ ok: true, dados: { encontrados: 1, apagados: 1 } })
    expect(remove.mock.calls.flatMap(([, c]) => c)).toEqual([item.path])
    expect(marcados()).toEqual([item])
  })

  test('P061-09 arquivo que já não existe no Storage conta como apagado e é marcado (o job é idempotente)', async () => {
    const jaSaiu = original('original_processado')
    const banco = bancoDublado([jaSaiu])
    const arm = storageDublado([])
    const r = await limparFotos({ rpc: banco.rpc, storage: arm.storage }, { ensaiar: false })
    expect(r).toMatchObject({ ok: true, dados: { apagados: 1, falhas: 0, marcados: 1 } })
    expect(banco.marcados()).toEqual([jaSaiu])
  })

  test('P061-10 limite: padrão 100, inteiro entre 1 e 1000', async () => {
    const casos: [number | undefined, number][] = [
      [undefined, 100],
      [0, 1],
      [-5, 1],
      [5000, 1000],
      [7.9, 7],
    ]
    for (const [limite, esperado] of casos) {
      const { deps, rpc } = montar([])
      await limparFotos(deps, { ensaiar: true, ...(limite === undefined ? {} : { limite }) })
      expect(rpc).toHaveBeenCalledWith('storage_cleanup_candidates', { p_limite: esperado })
    }
  })

  test('P061-11 aceita a lista crua ou { itens } (convenção da B); mais itens que o limite: só o limite', async () => {
    const itens = [original(), orfa(), original()]
    for (const candidatos of [itens, { itens }]) {
      const { deps } = montar(itens, { candidatos })
      expect(await limparFotos(deps, { ensaiar: true })).toMatchObject({ ok: true, dados: { encontrados: 3 } })
    }
    const { deps, remove } = montar(itens)
    const r = await limparFotos(deps, { ensaiar: false, limite: 2 })
    expect(r).toMatchObject({ ok: true, dados: { encontrados: 2, apagados: 2 } })
    expect(remove.mock.calls.flatMap(([, c]) => c)).toHaveLength(2)
  })

  test('P061-14 campo a mais no item (ex.: id) é descartado; a marcação leva só bucket, caminho e motivo', async () => {
    const item = orfa()
    const { deps, marcados } = montar([item], { candidatos: { itens: [{ ...item, id: 7 }], proximo: null } })
    expect(await limparFotos(deps, { ensaiar: false })).toMatchObject({ ok: true, dados: { apagados: 1 } })
    expect(marcados()).toEqual([item])
  })

  test('P061-12 erro ou resposta fora do formato na lista → erro_interno, nada apagado; registro só com SQLSTATE', async () => {
    const item = original()
    for (const resposta of [
      erroSql('42883', `function storage_cleanup_candidates(${item.path}) does not exist`),
      okSql({ ok: false, motivo: 'qualquer' }),
      okSql('texto'),
      okSql({ outros: [item] }),
      okSql(null),
    ]) {
      const arm = storageDublado([item])
      const registrar = vi.fn<(detalhe: string) => void>()
      const rpc = vi.fn(() => Promise.resolve(resposta))
      const r = await limparFotos({ rpc, storage: arm.storage, registrar }, { ensaiar: false })
      expect(r).toEqual({ ok: false, erro: 'erro_interno' })
      expect(arm.remove).not.toHaveBeenCalled()
      expect(arm.existe(item)).toBe(true)
      for (const [detalhe] of registrar.mock.calls) {
        expect(detalhe).not.toContain(item.path.slice(0, 36))
        expect(detalhe).not.toContain('does not exist')
      }
    }
  })

  test('P061-13 falha da marcação: os arquivos já saíram, a falta de marca é contada e o job segue', async () => {
    const itens = Array.from({ length: LOTE_DA_LIMPEZA + 2 }, () => original())
    let chamadas = 0
    const { deps, registrar, existe } = montar(itens, {
      done: (args) => {
        chamadas++
        const n = (args.p_itens as Item[]).length
        // 1º lote: o banco recusa; 2º: marca um a menos do que recebeu
        return chamadas === 1
          ? erroSql('XX000', 'Failing row contains (segredo)')
          : okSql({ ok: true, marcados: n - 1 })
      },
    })
    const r = await limparFotos(deps, { ensaiar: false, limite: 1000 })
    expect(r).toMatchObject({
      ok: true,
      dados: { apagados: itens.length, marcados: 1, nao_marcados: itens.length - 1, falhas: 0 },
    })
    expect(itens.some(existe)).toBe(false)
    expect(chamadas).toBe(2)
    for (const [detalhe] of registrar.mock.calls) expect(detalhe).not.toContain('segredo')
  })
})
