import { urlDeAtendimento } from '@/lib/validacao/url'
import { montarDuvidas } from './conteudo.ts'
import estilos from './site.module.css'

/**
 * Dúvidas frequentes (S4) em `<details>` nativo (abre por teclado e sem JavaScript). Só o que o regulamento diz, com a
 * cláusula. A pergunta dos documentos vem do `regras.modelos_aceitos`; a do atendimento só aparece quando houver o
 * canal (`suporte_url`, P-172).
 */
export interface PropsDuvidas {
  readonly suporteUrl: string | null
  readonly modelosAceitos: readonly string[]
}

function Numero({ n }: { readonly n: number }) {
  return (
    <span className={estilos.duvidaNumero} aria-hidden="true">
      {String(n).padStart(2, '0')}
    </span>
  )
}

export function Duvidas({ suporteUrl, modelosAceitos }: PropsDuvidas) {
  const suporte = urlDeAtendimento(suporteUrl)
  const duvidas = montarDuvidas(modelosAceitos)
  return (
    <div className={estilos.duvidas}>
      {duvidas.map((d, i) => (
        <details key={d.pergunta} className={estilos.duvida}>
          <summary>
            <Numero n={i + 1} />
            <span className={estilos.duvidaPergunta}>{d.pergunta}</span>
            <span className={estilos.duvidaIcone} aria-hidden="true" />
          </summary>
          <p className={estilos.duvidaResposta}>
            {d.resposta} <span className={estilos.clausula}>(Regulamento, cláusula {d.clausula}.)</span>
          </p>
        </details>
      ))}
      {suporte === null ? null : (
        <details className={estilos.duvida}>
          <summary>
            <Numero n={duvidas.length + 1} />
            <span className={estilos.duvidaPergunta}>Como falo com a Promotora?</span>
            <span className={estilos.duvidaIcone} aria-hidden="true" />
          </summary>
          <p className={estilos.duvidaResposta}>
            Dúvidas e reclamações vão aos canais oficiais de atendimento da Promotora:{' '}
            <a href={suporte} rel="noopener noreferrer">
              atendimento
            </a>
            . <span className={estilos.clausula}>(Regulamento, cláusula 12.7.)</span>
          </p>
        </details>
      )}
    </div>
  )
}
