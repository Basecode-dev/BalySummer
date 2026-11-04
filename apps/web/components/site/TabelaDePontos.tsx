import { classes } from '@/components/ui/classes'
import { CRITERIOS_DE_PONTOS } from './conteudo.ts'
import type { GrupoDaTabela } from './agruparCatalogo.ts'
import estilos from './site.module.css'

/** Selo de pontos: número e texto (o estado nunca só por cor). */
function Pontos({ valor }: { readonly valor: number }) {
  return (
    <span
      className={classes(
        estilos.selo,
        valor >= 3 && estilos.selo3,
        valor === 2 && estilos.selo2,
        valor <= 1 && estilos.selo1,
      )}
    >
      {valor} {valor === 1 ? 'ponto' : 'pontos'}
    </span>
  )
}

/** Critérios da cláusula 6.2 e, por linha do Anexo I, a matriz sabor × apresentação com os pontos de cada unidade. */
export function TabelaDePontos({ grupos }: { readonly grupos: readonly GrupoDaTabela[] }) {
  return (
    <div className={estilos.tabelaDePontos}>
      <ul className={estilos.criterios}>
        {CRITERIOS_DE_PONTOS.map((c) => (
          <li key={c.pontos}>
            <Pontos valor={c.pontos} /> <span>{c.texto}</span>
          </li>
        ))}
      </ul>
      {grupos.map((grupo) => (
        <div key={grupo.linha} className={estilos.linhaDeProdutos}>
          <div className={estilos.rolagem}>
            <table className={estilos.tabela}>
              <caption>{grupo.titulo}</caption>
              <thead>
                <tr>
                  <th scope="col">Sabor</th>
                  {grupo.embalagens.map((embalagem) => (
                    <th key={embalagem} scope="col">
                      {embalagem}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {grupo.sabores.map(({ sabor, pontos }) => (
                  <tr key={sabor}>
                    <th scope="row">{sabor}</th>
                    {grupo.embalagens.map((embalagem) => {
                      const valor = pontos[embalagem]
                      return (
                        <td key={embalagem}>
                          {valor === undefined ? (
                            <>
                              <span aria-hidden="true">–</span>
                              <span className="sr-only">não participa</span>
                            </>
                          ) : (
                            <Pontos valor={valor} />
                          )}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  )
}
