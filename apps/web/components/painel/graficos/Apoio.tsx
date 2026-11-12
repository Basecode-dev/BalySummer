import { px } from '@/components/painel/colega'

/** O estado vazio de um gráfico (lista vazia ou só zeros). */
export function SemDados({ texto = 'Sem dados ainda.' }: { readonly texto?: string | undefined }) {
  return <p className={px('vazio peq')}>{texto}</p>
}

export interface ItemDaLegenda {
  readonly nome: string
  readonly cor: string
}

/**
 * A legenda (a `.legenda` do colega): a chave imita a marca (traço para linha, bloco para barra) e o texto fica na cor
 * do texto, nunca na cor da série.
 */
export function Legenda({
  itens,
  forma,
}: {
  readonly itens: readonly ItemDaLegenda[]
  readonly forma: 'linha' | 'bloco'
}) {
  return (
    <div className={px('legenda')}>
      {itens.map((item) => (
        <span key={item.nome}>
          <i
            aria-hidden="true"
            style={
              forma === 'linha'
                ? { width: 16, height: 3, borderRadius: 2, background: item.cor }
                : { borderRadius: 3, background: item.cor }
            }
          />
          {item.nome}
        </span>
      ))}
    </div>
  )
}

/**
 * A tabela equivalente ao gráfico, só para leitor de tela: todos os valores, sem depender de cor nem de passar o mouse.
 * Quem fica oculto é o `<div>` com a `.sr` do colega, não a tabela: uma `<table>` não encolhe abaixo do conteúdo, e com a
 * `.sr` direto nela a página ganhava rolagem horizontal no celular e espaço em branco no fim.
 */
export function TabelaOculta({
  legenda,
  colunas,
  linhas,
}: {
  readonly legenda: string
  readonly colunas: readonly string[]
  readonly linhas: readonly (readonly string[])[]
}) {
  return (
    <div className={px('sr')}>
      <table>
        <caption>{legenda}</caption>
        <thead>
          <tr>
            {colunas.map((coluna) => (
              <th key={coluna} scope="col">
                {coluna}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {linhas.map((linha) => (
            <tr key={linha[0] ?? ''}>
              {linha.map((celula, i) =>
                i === 0 ? (
                  <th key={colunas[i] ?? i} scope="row">
                    {celula}
                  </th>
                ) : (
                  <td key={colunas[i] ?? i}>{celula}</td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
