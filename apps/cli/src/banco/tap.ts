/** Leitura da saída do pgTAP (formato TAP): plano `1..N`, linhas `ok`/`not ok` e diagnósticos com `#`. */

export interface ResultadoTap {
  /** Quantidade de testes declarada em `select plan(N)`, ou `null` se o arquivo não declarou. */
  readonly planejados: number | null
  readonly passaram: number
  /** Cada teste que falhou, com os diagnósticos que o pgTAP imprimiu logo abaixo. */
  readonly falhas: readonly string[]
  /** Verdadeiro só quando há plano, todos os testes planejados rodaram e nenhum falhou ou foi pulado. */
  readonly ok: boolean
}

const PLANO = /^1\.\.(\d+)$/
const TESTE = /^(not )?ok \d+/
// Pular teste é proibido no projeto (CLAUDE.md, regra 8): SKIP e TODO contam como falha.
const PULADO = /#\s*(skip|todo)\b/i

export function interpretarTap(linhas: readonly string[]): ResultadoTap {
  let planejados: number | null = null
  let passaram = 0
  const falhas: string[] = []
  let falhaAberta = false

  for (const linha of linhas.map((l) => l.trimEnd())) {
    const plano = PLANO.exec(linha)
    const teste = TESTE.exec(linha)
    if (plano?.[1] !== undefined) {
      planejados = Number(plano[1])
      falhaAberta = false
    } else if (teste !== null) {
      const falhou = teste[1] !== undefined || PULADO.test(linha)
      if (falhou) falhas.push(linha)
      else passaram++
      falhaAberta = falhou
    } else if (linha.startsWith('#') && falhaAberta) {
      const ultima = falhas.length - 1
      falhas[ultima] = `${falhas[ultima] ?? ''}\n${linha}`
    }
  }

  const ok = planejados !== null && falhas.length === 0 && passaram === planejados
  if (planejados === null) falhas.push('o arquivo não declarou o plano com `select plan(N)`')
  else if (falhas.length === 0 && passaram !== planejados) {
    falhas.push(`o plano previa ${String(planejados)} testes, mas ${String(passaram)} rodaram`)
  }
  return { planejados, passaram, falhas, ok }
}
