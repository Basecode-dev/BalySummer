import { urlHttps } from '@/lib/validacao/url'
import { DUVIDAS } from './conteudo.ts'
import estilos from './site.module.css'

/**
 * Dúvidas frequentes (S4) em `<details>` nativo (abre por teclado e sem JavaScript). Só o que o regulamento diz, com a
 * cláusula. A pergunta do atendimento só aparece quando houver o canal (`suporte_url`, P-172).
 */
export function Duvidas({ suporteUrl }: { readonly suporteUrl: string | null }) {
  const suporte = urlHttps(suporteUrl)
  return (
    <div className={estilos.duvidas}>
      {DUVIDAS.map((d, i) => (
        <details key={d.pergunta} className={estilos.duvida}>
          <summary>
            <span className={estilos.duvidaNumero} aria-hidden="true">
              {String(i + 1).padStart(2, '0')}
            </span>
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
            <span className={estilos.duvidaNumero} aria-hidden="true">
              {String(DUVIDAS.length + 1).padStart(2, '0')}
            </span>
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
